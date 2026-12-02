/**
 * 相机取景预设与连续缩放导航（纯数学 + 数据，无 Three.js / 无 DOM）。
 *
 * 阶段二架构重写的核心机制之一。统一场景把「层级」从页面边界降级为相机取景预设：
 *   - 一条按相机距离递增排列的取景帧链，从「地球特写」一路铺到「可观测宇宙」；
 *   - 滚轮在链上做**连续对数缩放**（不是跳档），帧间对 target / 视线方向做平滑插值，
 *     所以「从地球慢慢缩小变成太阳系视角」是同一个画面的连续形变，不是硬切；
 *   - 天体聚焦先拉远到共同祖先帧（如地球→火星先回太阳系全景），再飞向目标特写，
 *     对应用户明确要求的「先变成太阳系视角再聚焦火星」。
 *
 * 与既有模块的复用关系：
 *   - 缩放倍率沿用 backdrop.js 的 DEFAULT_ZOOM_RATIO = 2.4（不同尺度手感一致）；
 *   - 特写距离沿用 zoom-ladder.js 的 CLOSEUP_FACTOR = 9（天体约占屏高 1/4）；
 *   - 坐标全部来自 scene-registry.js（统一压缩坐标），本模块不自己换算物理单位；
 *   - 镜头飞行由 warp.js 的 flyTo 执行，本模块只产出位姿路径，不碰动画。
 *
 * 约定：dir 是「从相机指向 target」的单位视线方向，相机位置 = target − dir × distance
 * （与 backdrop.js 的 `相机站在焦点 - dir*d 处看向焦点` 完全一致）。
 */

import { DEFAULT_ZOOM_RATIO } from './backdrop.js';
import { compressDistance } from './compress-coord.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const ZERO = [0, 0, 0];

const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const lerp3 = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-15 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
};
const len3 = (v) => Math.hypot(v[0], v[1], v[2]);

/** 相机视场角（与 unified-scene 的 PerspectiveCamera fov 一致） */
export const FOV_DEG = 45;
const tanHalf = (fov = FOV_DEG) => Math.tan((fov * Math.PI) / 360);

/** 相机距离 → 画面垂直跨度（场景单位） */
export function spanForDistance(distance, fov = FOV_DEG) {
  return 2 * Math.max(0, distance) * tanHalf(fov);
}

/** 画面垂直跨度 → 所需相机距离（场景单位） */
export function distanceForSpan(span, fov = FOV_DEG) {
  return Math.max(0, span) / (2 * tanHalf(fov));
}

/** 天体特写距离：d ≈ 9R，天体占屏高约 1/4（复用 zoom-ladder 的 CLOSEUP_FACTOR） */
export function closeupDistance(radius, factor = 9) {
  return Math.max(radius * factor, 0.02);
}

/** 天体在给定相机距离下的屏幕像素高度（用于 LOD，viewportH 为视口高度像素） */
export function bodyPixelHeight(radius, distance, viewportH = 900, fov = FOV_DEG) {
  if (!(distance > 0) || !(radius > 0)) return 0;
  // 用直径（2R）算占屏像素高：9R 特写下应约为视口高的 1/4。
  return (2 * radius / spanForDistance(distance, fov)) * viewportH;
}

// ---------------------------------------------------------------------------
// 1. 取景帧链
// ---------------------------------------------------------------------------

/**
 * 根据统一场景注册表生成取景帧链（距离严格递增）。
 *
 * 每帧字段：
 *   id          帧标识
 *   labelZh/En  档位名（UI 显示）
 *   targetId    聚焦天体 id（真实世界位置由调用方每帧解析）
 *   distance    相机到 target 的场景距离
 *   dir         视线方向（单位向量）
 *   tier        层级类型：body / system / neighborhood / galaxy / group / universe
 *
 * 距离来源全部取注册表的真实数据 + compress-coord 的统一压缩函数：
 *   - 太阳系内部用 SOLAR_SCALE 线性缩放后的轨道半长轴
 *   - 太阳以外用 compressDistance(真实光年)
 * 所以帧链本身就是「统一压缩坐标」的直接映射，不引入第二套尺度。
 */
export function buildViewFrames(registry) {
  const at = (id) => registry?.byId?.get(id);
  const sun = at('sun');
  const earth = at('earth');
  const mars = at('mars');
  const neptune = at('neptune');
  const proxima = at('proxima');

  // 远景锚点恒为太阳（统一场景原点）：我们就是在太阳观测银河系与宇宙。
  // 若远景 target 用银心（离太阳约 308 场景单位），从太阳系缩到银河系时
  // target 会从 [0,0,0] 跳到银心，画面突然平移——正是要消除的「层级割裂感」。
  // 银心仍在视锥内（银河系帧视野跨度约 690 > 308），不会消失。
  const FAR_TARGET = 'sun';

  const earthR = earth?.radius ?? 0.015;
  const earthOrbit = earth?.orbit?.a ?? 0.2;
  const marsOrbit = mars?.orbit?.a ?? 0.2 * 1.524;
  const neptuneOrbit = neptune?.orbit?.a ?? 0.2 * 30.07;
  const proximaDist = proxima?.pos ? len3(proxima.pos) : compressDistance(4.24);
  const galaxySpan = compressDistance(1e5);      // 银河系全景跨度（光年→场景）
  const groupSpan = compressDistance(1e7);       // 本星系群
  const universeSpan = compressDistance(9.3e10); // 可观测宇宙

  // 视线方向：近景斜俯视（看到行星与轨道面），远景逐渐抬高（看到银盘结构）。
  // 各帧方向接近而非正交，插值时镜头只做轻微旋转，不会在缩放中翻转天球。
  const NEAR = [0.30, 0.22, 1];
  const MID = [0.32, 0.30, 1];
  const FAR = [0.42, 0.38, 1];

  const raw = [
    {
      id: 'earth-closeup', labelZh: '地球特写', labelEn: 'Earth closeup',
      targetId: 'earth', distance: closeupDistance(earthR), dir: NEAR, tier: 'body',
    },
    {
      id: 'planetary', labelZh: '行星际', labelEn: 'Interplanetary',
      targetId: 'sun', distance: earthOrbit * 8, dir: NEAR, tier: 'system',
    },
    {
      id: 'solar-system', labelZh: '太阳系全景', labelEn: 'Solar system',
      targetId: 'sun', distance: neptuneOrbit * 2.5, dir: MID, tier: 'system',
    },
    {
      // 这一帧是「太阳系→银河系」的关键中间态：行星缩成点，太阳仍可见，
      // 比邻星（4.24 ly，压缩后约 14 场景单位）落进视锥当背景。
      id: 'solar-neighborhood', labelZh: '太阳邻域', labelEn: 'Solar neighbourhood',
      targetId: 'sun', distance: proximaDist * 2.8, dir: MID, tier: 'neighborhood',
    },
    {
      id: 'milky-way-local', labelZh: '银河系局部', labelEn: 'Local Milky Way',
      targetId: 'sun', distance: galaxySpan * 0.35, dir: FAR, tier: 'galaxy',
    },
    {
      id: 'milky-way', labelZh: '银河系全景', labelEn: 'Milky Way',
      targetId: FAR_TARGET, distance: galaxySpan * 1.7, dir: FAR, tier: 'galaxy',
    },
    {
      id: 'local-group', labelZh: '本星系群', labelEn: 'Local Group',
      targetId: FAR_TARGET, distance: groupSpan * 1.2, dir: FAR, tier: 'group',
    },
    {
      id: 'universe', labelZh: '可观测宇宙', labelEn: 'Observable Universe',
      targetId: FAR_TARGET, distance: universeSpan * 1.15, dir: FAR, tier: 'universe',
    },
  ];

  const frames = raw.map((f) => ({ ...f, dir: norm3(f.dir) }));
  // 防御：若数据异常导致距离不递增，强制单调（取前一帧 × 1.5），
  // 保证二分定位与对数插值永远成立。
  for (let i = 1; i < frames.length; i++) {
    if (!(frames[i].distance > frames[i - 1].distance)) {
      frames[i].distance = frames[i - 1].distance * 1.5;
    }
  }
  return frames;
}

// ---------------------------------------------------------------------------
// 2. 连续对数缩放
// ---------------------------------------------------------------------------

/**
 * 滚轮连续缩放：deltaY > 0 往外缩（距离增大、视野变大），< 0 往内放大。
 * 每格固定倍率、与周围有没有天体无关——和 backdrop.js 的 continuousZoom 同一手感，
 * 只是作用对象从「光年跨度」换成「统一场景距离」。
 */
export function zoomDistance(distance, deltaY, frames, options = {}) {
  const ratio = Math.max(1.01, Number(options.ratio) || DEFAULT_ZOOM_RATIO);
  const unit = Math.max(1, Number(options.deltaUnit) || 100);
  const step = clamp((Number(deltaY) || 0) / unit, -1, 1);
  const min = (frames[0]?.distance ?? 0.1) * 0.2;
  const max = (frames[frames.length - 1]?.distance ?? 1e5) * 1.6;
  const cur = clamp(Number(distance) || min, min, max);
  return clamp(cur * Math.pow(ratio, step), min, max);
}

/**
 * 按当前距离在帧链上插值出完整取景位姿。
 *
 * @param frames 取景帧链（距离严格递增）
 * @param distance 当前相机距离
 * @param targetPositions { id → [x,y,z] }，由调用方提供各 targetId 的当前世界位置
 *        （轨道天体每帧变动，必须现取；绝对天体取注册表 pos）
 * @returns {{distance, target, dir, base, next, u, index, id}}
 *          base/next 为相邻两帧，u 为平滑插值系数（0=base，1=next）
 */
export function frameAtDistance(frames, distance, targetPositions = {}) {
  if (!Array.isArray(frames) || !frames.length) return null;

  const min = frames[0].distance * 0.2;
  const max = frames[frames.length - 1].distance * 1.6;
  const d = clamp(Number(distance) || min, min, max);

  let i = 0;
  while (i < frames.length - 1 && frames[i + 1].distance < d) i++;
  const a = frames[i];
  const b = frames[Math.min(i + 1, frames.length - 1)];

  // 对数插值：每格滚轮走相同的「比例」，而不是相同的绝对距离，
  // 这样 0.1→1 和 100→1000 的手感完全一致。
  let u = 0;
  if (b !== a && b.distance > a.distance) {
    u = clamp(
      (Math.log(d) - Math.log(a.distance)) / (Math.log(b.distance) - Math.log(a.distance)),
      0, 1
    );
  }
  const s = smooth(u);

  const pa = targetPositions[a.targetId] ?? ZERO;
  const pb = targetPositions[b.targetId] ?? pa;
  const target = lerp3(pa, pb, s);
  const dir = norm3(lerp3(a.dir, b.dir, s));

  return {
    distance: d,
    target,
    dir,
    base: a,
    next: b,
    u: s,
    index: i,
    id: s < 0.5 ? a.id : b.id,
    camPos: target.map((v, k) => v - dir[k] * d),
  };
}

/** 当前距离落在哪一帧（用于 UI 档位显示，不做插值） */
export function nearestFrameId(frames, distance) {
  if (!frames?.length) return null;
  let best = frames[0];
  let bestGap = Infinity;
  for (const f of frames) {
    const gap = Math.abs(Math.log(distance / f.distance));
    if (gap < bestGap) { bestGap = gap; best = f; }
  }
  return best.id;
}

// ---------------------------------------------------------------------------
// 3. 天体聚焦 / 层级导航路径
// ---------------------------------------------------------------------------

/**
 * 为某天体生成特写帧（用于点选天体后的飞行终点）。
 * 半径取注册表统一压缩后的真实半径，特写距离 = 9R。
 */
export function frameForBody(registry, id) {
  const entry = registry?.byId?.get(id);
  if (!entry) return null;
  const d = closeupDistance(entry.radius);
  return {
    id: `body:${id}`,
    labelZh: entry.name,
    labelEn: entry.nameEn ?? entry.name,
    targetId: id,
    distance: d,
    dir: norm3(d > 2 ? [0.42, 0.38, 1] : [0.30, 0.22, 1]),
    tier: 'body',
  };
}

/**
 * 构造「先拉远到共同祖先、再聚焦目标」的飞行路径。
 *
 * 用户明确要求：地球→火星不是直接横移，而是先退回太阳系全景视角，
 * 再从太阳系视角飞向火星特写。这里用 via 帧实现：
 *   起点和终点都在 via 帧的「内侧」（比 via 更近）且明显不同 → 插入 via 中转。
 * 同理，行星→比邻星插入 solar-neighborhood，太阳系→银河系也走该中间态。
 *
 * @returns 帧数组（至少含终点帧），每帧可直接交给 warp.flyTo
 */
export function buildFocusPath(frames, fromDistance, toFrame, options = {}) {
  const viaId = options.via ?? null;
  const path = [];
  if (viaId && toFrame) {
    const via = frames.find((f) => f.id === viaId);
    if (via) {
      const fromInside = fromDistance < via.distance * 0.85;
      const toInside = toFrame.distance < via.distance * 0.85;
      const fromFar = Math.abs(Math.log(fromDistance / via.distance)) > 0.35;
      const toFar = Math.abs(Math.log(toFrame.distance / via.distance)) > 0.35;
      if (fromInside && toInside && fromFar && toFar) path.push(via);
    }
  }
  if (toFrame) path.push(toFrame);
  return path;
}

/**
 * 为两个天体聚焦之间的跳转自动挑选共同祖先中转帧。
 * 规则：取两目标特写距离中较大者所在帧的上一帧作为「退出来看全局」的视角。
 */
export function viaFrameFor(frames, fromDistance, toFrameDistance, options = {}) {
  const toEntry = options.toEntry ?? null;
  // 目标在太阳系内（行星/彗星，parent=sun）→ 共同祖先取「太阳系全景」：
  //   用户从地球去火星，先退回能看到全部行星的太阳系视角，再飞向火星。
  // 目标在太阳系外（邻近恒星/深空天体）→ 取「太阳邻域」：
  //   先退到太阳成点、比邻星可见的中间态，再飞向目标。
  const solarChild = toEntry && (toEntry.systemId === 'solar' || toEntry.parent === 'sun');
  const viaId = solarChild ? 'solar-system' : 'solar-neighborhood';
  const via = frames.find((f) => f.id === viaId);
  if (!via) return frames[0]?.id ?? null;
  // 起点或终点本来就在 via 视野之外（更远），说明用户已站在更大视野，无需再拉远
  if (fromDistance >= via.distance * 0.85 || toFrameDistance >= via.distance * 0.85) return null;
  return viaId;
}

/**
 * 层级导航：从当前距离找相邻帧（方向 +1 下钻放大 / -1 向上回缩小）。
 * 返回目标帧 id；已到边界返回 null。
 */
export function stepFrame(frames, distance, direction) {
  if (!frames?.length) return null;
  const current = nearestFrameId(frames, distance);
  const idx = frames.findIndex((f) => f.id === current);
  const next = idx + (direction > 0 ? 1 : -1);
  return next >= 0 && next < frames.length ? frames[next].id : null;
}

// ---------------------------------------------------------------------------
// 4. 连续缩放期间的 LOD 阈值（配套「太阳系缩成点」的观感）
// ---------------------------------------------------------------------------

/**
 * 由当前相机距离推导显隐状态。这是「从太阳系拉远时行星先缩成点、轨道线再消失」
 * 的轻量判定，避免远处还挂着密密麻麻的轨道线把太阳系画成一团。
 *
 * 注意：真正精细的 LOD（角尺寸驱动的恒星球体显隐）在 #165 用 zoom-ladder.js
 * 的 portraitOpacity 做；这里只做相机导航配套的两档粗粒度开关。
 */
export function lodForDistance(frames, distance) {
  const solar = frames.find((f) => f.id === 'solar-system');
  const hood = frames.find((f) => f.id === 'solar-neighborhood');
  const solarD = solar?.distance ?? 15;
  const hoodD = hood?.distance ?? 40;
  return {
    // 轨道线在太阳系全景之外一倍处消失
    orbitLines: distance < solarD * 1.6,
    // 行星球体在行星本体不足 2px 时隐藏（约太阳邻域帧）
    planetBodies: distance < hoodD * 1.1,
    // 恒星/深空光晕始终显示（它们本就是远景锚点）
    starHalos: true,
  };
}
