/**
 * 通用「大尺度结构」背景点云 —— 只画结构，不画天体。
 *
 * 上一版给每个可点击成员撒 900 个点，形成一颗白色「绒球」：
 *   · 本星系群页里银河系、仙女座、三角座、大小麦哲伦云长得一模一样，
 *     而且每个都被画成横跨几万光年的大球；
 *   · 可观测宇宙 / 拉尼亚凯亚 / 室女座页的每个结点也是同一颗绒球。
 * 在 1000 万光年乃至 930 亿光年的视野里，一个星系本来就只是像素级的
 * 一个点，把它画成球是数量级错误，也完全体现不出宇宙的空旷。
 *
 * 现在成员本体交给 main.js 的 star mesh + halo：按真实直径给不同的
 * 颜色、亮度与大小，一律是点；身份由名字标签、左侧菜单和信息卡用文字点出。
 * 这里只负责「宇宙网纤维 / 空洞 / 稀薄场星系」这类**结构**：
 *   · 宇宙 / 超星系团层：保留纤维网，结点只是纤维汇聚处一小撮暗点，
 *     密度、范围、颜色按成员自身数据变化，不再有统一的白球；
 *   · 星系群 / 星系团 / 单个星系层：星系之间本来就是近乎全黑的空间，
 *     只留极稀疏的暗场星系点与寥寥几颗更暗的伴星系。
 *
 * 纯程序化，无外部贴图 / 数据文件，静态部署与离线都能用。
 */
import * as THREE from 'three';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 文字精灵已移除（原用于可观测宇宙视界球标注，用户要求去掉场景内文字）。 */
function randn(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

let _discTex = null;
function discTexture() {
  if (_discTex) return _discTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.8)');
  grd.addColorStop(0.65, 'rgba(255,255,255,0.16)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  _discTex = new THREE.CanvasTexture(c);
  return _discTex;
}

/** 视界球边缘光环贴图：中心全透明，只有靠近外沿的一圈柔光。
 *  做成一个始终面向相机的 Sprite，叠在视界球正中，就是干净的 Fresnel 边，
 *  不会像 BackSide 球那样把整个盘面均匀提亮成实心球。 */
let _ringTex = null;
function ringTexture() {
  if (_ringTex) return _ringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  // 多层低透明度过渡：外沿只留一层薄而软的光，不再是一条高饱和霓虹环。
  grd.addColorStop(0.0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.88, 'rgba(255,255,255,0)');
  grd.addColorStop(0.945, 'rgba(255,255,255,0.014)');
  grd.addColorStop(0.97, 'rgba(255,255,255,0.05)');
  grd.addColorStop(0.986, 'rgba(255,255,255,0.15)');
  grd.addColorStop(0.996, 'rgba(255,255,255,0.30)');
  grd.addColorStop(0.999, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  _ringTex = new THREE.CanvasTexture(c);
  return _ringTex;
}

// 每类的调色板：[纤维冷色, 弥散背景色]，线性 RGB 三元组。
// 结点不再用统一暖白，而是取成员自己的 color。
const PALETTE = {
  universe: [[0.28, 0.48, 1.00], [0.30, 0.31, 0.56]],
  supercluster: [[0.34, 0.60, 1.00], [0.32, 0.33, 0.58]],
  cluster: [[0.50, 0.66, 1.00], [0.34, 0.38, 0.60]],
  group: [[0.54, 0.70, 1.00], [0.32, 0.36, 0.56]],
  galaxy: [[0.46, 0.64, 1.00], [0.34, 0.34, 0.56]],
  void: [[0.40, 0.54, 0.86], [0.26, 0.30, 0.48]],
};

/** 锚点兼容两种写法：坐标数组，或 { pos, color, weight } */
function normAnchor(a) {
  if (Array.isArray(a)) return { pos: a, rgb: [0.82, 0.86, 1], weight: 0.5 };
  const hex = a.color ?? 0xffffff;
  return {
    pos: a.pos ?? [0, 0, 0],
    rgb: [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255],
    weight: Math.max(0, Math.min(1, a.weight ?? 0.5)),
  };
}

/**
 * @param {object} cfg
 * @param {string} cfg.kind        universe | supercluster | cluster | group | galaxy
 * @param {number} cfg.seed        随机种子，保证每一层画面稳定可复现
 * @param {Array}  cfg.anchors     可点击成员：坐标数组或 { pos, color, weight }
 * @param {number} cfg.pointSize   全景档点大小（场景单位）
 * @param {number} cfg.radius      背景点云的整体半径
 * @param {boolean} [cfg.shell]    可观测宇宙专属：再以一层稀疏星点球壳表示「视界球」边界，
 *                                  并在球内体积填充稀薄场星系（center-on-observer 的 465 亿光年球）
 * @param {number} [cfg.shellRadius]    球壳半径（默认 = cfg.radius）
 * @param {number[]} [cfg.shellColor]   球壳星点颜色（线性 RGB，默认偏冷星光白）
 * @param {number} [cfg.shellDensity]   球壳星点数（默认 6500）
 * @param {number} [cfg.shellThickness] 球壳厚度（默认 = shellRadius×0.035）
 * @param {number} [cfg.volumeDensity]  球内场星系数（默认 1500）
 */
export function buildCosmosField(cfg) {
  const kind = cfg.kind ?? 'group';
  const rng = mulberry32(cfg.seed ?? 1);
  const anchors = (cfg.anchors ?? []).map(normAnchor)
    .filter((a) => Array.isArray(a.pos) && a.pos.length >= 3);
  const radius = cfg.radius ?? 15;
  const [filamentCol, hazeCol] = PALETTE[kind] ?? PALETTE.group;
  // 不同上层结构用不同生成规则：宇宙是网、超星系团是引力流域、
  // 星系团是中心密集 + 外围链、星系群/星系页是近乎空的场。
  // 以前所有上层页共用同一张两两互联的纤维网，才会「长得一样」。
  const shape = cfg.shape ?? (kind === 'universe' || kind === 'supercluster' ? 'web' : 'void');
  const isWeb = shape !== 'void';

  const pos = [];
  const col = [];
  const linePos = [], lineCol = [];
  const wantsWebLines = !!cfg.shell;   // 可观测宇宙：细丝补一层极淡连续线
  let webThreads = 0;   // 宇宙网细丝计数，供浏览器验收钩子读取
  const push = (x, y, z, c, bright) => {
    pos.push(x, y, z);
    col.push(
      Math.min(1, c[0] * bright),
      Math.min(1, c[1] * bright),
      Math.min(1, c[2] * bright),
    );
  };
  // 一小撮暗点：立方根分布让中心略密，外缘迅速散开
  const clump = (centre, n, spread, c, bright) => {
    for (let i = 0; i < n; i++) {
      const r = Math.cbrt(rng()) * spread;
      const u = rng() * 2 - 1;
      const phi = rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      push(
        centre[0] + r * s * Math.cos(phi),
        centre[1] + r * u * 0.55,
        centre[2] + r * s * Math.sin(phi),
        c, bright * (0.55 + rng() * 0.75),
      );
    }
  };
  // 纤维：两点之间一条略弯的二次曲线，沿线撒点并给横向散射。
  // bend 可单独收窄：宇宙网的细丝要比上层结构的粗股更贴着两点连线。
  const filament = (a, b, n, width, c, bright, bend = radius * 0.12) => {
    const mx = (a[0] + b[0]) / 2 + randn(rng) * bend;
    const my = (a[1] + b[1]) / 2 + randn(rng) * bend * 0.5;
    const mz = (a[2] + b[2]) / 2 + randn(rng) * bend;
    const smooth = (t) => {
      const q = 1 - t;
      return [
        q * q * a[0] + 2 * q * t * mx + t * t * b[0],
        q * q * a[1] + 2 * q * t * my + t * t * b[1],
        q * q * a[2] + 2 * q * t * mz + t * t * b[2],
      ];
    };
    for (let i = 0; i < n; i++) {
      const p = smooth(rng());
      push(
        p[0] + randn(rng) * width,
        p[1] + randn(rng) * width * 0.5,
        p[2] + randn(rng) * width,
        c, bright * (0.35 + rng() * 0.7),
      );
    }
    // 点列负责星系团块感，连续线负责「丝」的形态；两者都极暗，只在近看时显形。
    if (wantsWebLines) {
      const lc = c.map((v) => Math.min(1, v * bright * 0.65));
      let prev = smooth(0);
      const segs = 8;
      for (let s = 1; s <= segs; s++) {
        const cur = smooth(s / segs);
        linePos.push(...prev, ...cur);
        lineCol.push(...lc, ...lc);
        prev = cur;
      }
    }
  };

  if (shape === 'web') {
    // 宇宙网：纤维是唯一的主角。结点只表现为「纤维在这里汇聚得略密」，
    // 不再是 900 点的大白球；密度 / 范围 / 颜色随成员真实尺度变化。
    // 可观测宇宙页专门加大纤维密度 / 亮度、收窄丝宽并叠加按成员主题色的
    // 结节光晕——旧版 2100 点 + 宽 0.55 被均匀体积填充淹没，看上去就是
    // 一颗均匀撒点的暗蓝球，看不出「网」和「空洞」。
    const isUniverse = !!cfg.shell;
    const n = Math.max(2, anchors.length);
    const dist = (a, b) => Math.hypot(
      a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2],
    );
    if (isUniverse) {
      // 宇宙页不再画「9 个点两两相连」的示意图。真实宇宙网是分级的：
      // 大结点之间由一串更小结点接力，细丝在结点处汇成股，股外还有更暗的
      // 短须和空洞。这里先撒出约 600 个层级结点（含蔓延全球的背景网），再让
      // 每个结点只接最近的少数邻居，得到大量短而暗的丝，而不是 9 条醒目的直线。
      const web = anchors.map((a) => ({ pos: a.pos.slice(), anchor: true }));
      const addKnot = (p, field = false) => web.push({
        pos: [p[0], p[1], p[2]], anchor: false, field,
      });
      const lerp3 = (a, b, t) => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ];
      const jitter = (p, s) => [
        p[0] + randn(rng) * s,
        p[1] + randn(rng) * s * 0.55,
        p[2] + randn(rng) * s,
      ];
      // 1) 大结点之间不直接连线，而是沿最近邻方向铺一串中继结点；
      //    端点收紧、中段散开，自然形成「纤维在这里汇成股」。
      for (let i = 0; i < n; i++) {
        const near = anchors.map((a, j) => ({ j, d: dist(anchors[i], a) }))
          .filter((o) => o.j !== i).sort((a, b) => a.d - b.d).slice(0, 3);
        for (const o of near) {
          if (o.j <= i) continue;
          const d = o.d;
          const steps = Math.max(3, Math.min(7, Math.round(d * 0.65)));
          for (let s = 1; s < steps; s++) {
            const t = s / steps;
            const env = Math.sin(Math.PI * t);
            addKnot(jitter(lerp3(anchors[i].pos, anchors[o.j].pos, t), radius * 0.05 * env));
          }
        }
        // 2) 向视界方向伸出几股更暗的细丝，同样用中继结点打散长直线。
        for (let s = 0; s < 3; s++) {
          const ang = (i / n + s / 3) * Math.PI * 2 + rng() * 0.35;
          const far = [Math.cos(ang) * radius, randn(rng) * radius * 0.1, Math.sin(ang) * radius];
          for (let m = 1; m <= 4; m++) {
            const t = m / 5;
            addKnot(jitter(lerp3(anchors[i].pos, far, t), radius * 0.045 * Math.sin(Math.PI * t)));
          }
        }
        // 3) 结点周围的本地小结点：把「一个亮点」拆成一簇更暗的细丝汇聚处。
        for (let j = 0; j < 15; j++) {
          const r = 0.9 + Math.cbrt(rng()) * 3.0;
          const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
          addKnot([
            anchors[i].pos[0] + r * s * Math.cos(phi),
            anchors[i].pos[1] + r * u * 0.55,
            anchors[i].pos[2] + r * s * Math.sin(phi),
          ]);
        }
      }
      // 4) 少量场结点维持空洞之间的稀薄联系，不能均匀铺满。
      for (let i = 0; i < 32; i++) {
        const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        const r = Math.cbrt(rng()) * radius * 0.72;
        addKnot([r * s * Math.cos(phi), r * u, r * s * Math.sin(phi)]);
      }

      const webDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      // 5) 背景稀疏网：在整个视界球体积内撒 24 个小团，每团 4~8 个结点；
      //    团内成网眼、团间用中继结点搭短桥。这样细丝蔓延到球面各方向，
      //    9 座大结构仍因本地结点最多而最密，团与团之间仍留有空。
      const bgCentres = [];
      for (let i = 0; i < 24; i++) {
        const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        const r = Math.cbrt(rng()) * radius * 0.9;
        const p = [r * s * Math.cos(phi), r * u, r * s * Math.sin(phi)];
        bgCentres.push(p);
        addKnot(p, true);
        const members = 4 + Math.floor(rng() * 5);
        for (let j = 0; j < members; j++) {
          addKnot(jitter(p, 0.6 + rng() * 1.6), true);
        }
      }
      for (let i = 0; i < bgCentres.length; i++) {
        const near = bgCentres.map((p, j) => ({ j, d: webDist(p, bgCentres[i]) }))
          .filter((o) => o.j !== i).sort((p, q) => p.d - q.d).slice(0, 2);
        for (const o of near) {
          if (o.j <= i) continue;
          for (let s = 1; s < 3; s++) {
            const t = s / 3;
            addKnot(jitter(lerp3(bgCentres[i], bgCentres[o.j], t),
              0.55 * Math.sin(Math.PI * t)), true);
          }
        }
      }

      // 每个结点接最近 4 个邻居；距离阈值略收紧，加密的是短丝，不会把空洞抹平。
      for (let i = 0; i < web.length; i++) {
        const a = web[i];
        const near = web.map((b, j) => ({ j, d: webDist(a.pos, b.pos) }))
          .filter((o) => o.j !== i).sort((p, q) => p.d - q.d).slice(0, 4);
        for (const o of near) {
          if (o.j <= i || o.d > radius * 0.45) continue;
          const b = web[o.j];
          if (a.anchor && b.anchor) continue;   // 大结点之间只走中继链
          const touch = a.anchor || b.anchor;
          const field = a.field || b.field;
          const bend = Math.min(0.9, o.d * 0.16);
          const count = Math.round(14 + o.d * 7);
          // 背景网的丝更细更暗：铺满球体的同时，9 座大结构仍是密度最高的结点。
          const bright = (touch ? 0.34 : field ? 0.12 : 0.20) * (0.7 + rng() * 0.65);
          filament(a.pos, b.pos, count, touch ? 0.11 : field ? 0.055 : 0.075,
            filamentCol, bright, bend);
          webThreads++;
          // 约 45% 的边再叠一根错位细丝：近看是分叉，远看汇成一股。
          if (rng() < 0.45) {
            const off = (p) => [p[0] + randn(rng) * 0.18, p[1] + randn(rng) * 0.1, p[2] + randn(rng) * 0.18];
            filament(off(a.pos), off(b.pos), Math.round(count * 0.55), 0.05,
              filamentCol, bright * 0.5, bend);
            webThreads++;
          }
        }
        // 短须：锚点 5 根、主体结点 2~3 根、背景结点 1~2 根，按密度分级。
        const whiskers = a.anchor ? 5
          : a.field ? (rng() < 0.5 ? 2 : 1)
            : (rng() < 0.6 ? 3 : 2);
        for (let w = 0; w < whiskers; w++) {
          const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
          const len = (a.anchor ? 1.4 : 0.7) + rng() * (a.anchor ? 2.0 : 1.3);
          const end = [
            a.pos[0] + len * s * Math.cos(phi),
            a.pos[1] + len * u * 0.6,
            a.pos[2] + len * s * Math.sin(phi),
          ];
          const wb = a.field ? 0.07 : 0.11;
          filament(a.pos, end, 10 + Math.round(rng() * 10), 0.05,
            filamentCol, wb + rng() * wb, Math.min(0.45, len * 0.22));
          webThreads++;
        }
      }
    } else {
      const linkCount = 1600;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          filament(anchors[i].pos, anchors[j].pos,
            Math.round(linkCount / ((n * (n - 1)) / 2)), 0.55, filamentCol, 0.62);
        }
        const ang = (i / n) * Math.PI * 2 + rng() * 0.6;
        const far = [Math.cos(ang) * radius, randn(rng) * 1.2, Math.sin(ang) * radius];
        filament(anchors[i].pos, far, Math.round(linkCount / (n * 2)), 0.75, filamentCol, 0.46);
      }
    }
    for (const a of anchors) {
      // 宇宙页结节：内层保持成员主题色的致密核，外层罩一圈更亮的冷白晕，
      // 让 9 个下级结构在纤维网里一眼可辨，又不还原成「大白绒球」。
      clump(a.pos, isUniverse ? 70 + Math.round(a.weight * 190) : 48 + Math.round(a.weight * 130),
        (isUniverse ? 0.38 : 0.45) + a.weight * 0.65, a.rgb, isUniverse ? 0.72 : 0.36);
      if (isUniverse) clump(a.pos, 90, 0.95 + a.weight * 0.7, filamentCol, 0.3);
    }
    clump([0, 0, 0], isUniverse ? 120 : 260, 5.0, hazeCol, isUniverse ? 0.07 : 0.14);
  } else if (shape === 'flow') {
    // 拉尼亚凯亚：星系的运动轨迹都朝「巨引源」汇聚，所以是一束束
    // 弯向同一处的流域线，而不是各向同性的网。
    const sink = [-2.4, 0.4, 3.6];
    for (const a of anchors) {
      for (let k = 0; k < 3; k++) {
        const via = [
          (a.pos[0] + sink[0]) / 2 + randn(rng) * 2.0,
          (a.pos[1] + sink[1]) / 2 + randn(rng) * 0.7,
          (a.pos[2] + sink[2]) / 2 + randn(rng) * 2.0,
        ];
        filament(a.pos, via, 130, 0.42, filamentCol, 0.42);
        filament(via, sink, 190, 0.36, filamentCol, 0.55);
      }
      clump(a.pos, 44 + Math.round(a.weight * 90), 0.5 + a.weight * 0.6, a.rgb, 0.28);
    }
    clump(sink, 420, 2.6, hazeCol, 0.16);
  } else if (shape === 'cluster') {
    // 星系团：一个致密的中央团，外围成员由星系链连到中心，越外越稀。
    clump([0, 0, 0], 900, 2.4, hazeCol, 0.20);
    for (const a of anchors) {
      filament([0, 0, 0], a.pos, 260, 0.50, filamentCol, 0.46);
      clump(a.pos, 36 + Math.round(a.weight * 80), 0.6 + a.weight * 0.7, a.rgb, 0.26);
    }
    for (let i = 0; i < 6; i++) {
      const ang = rng() * Math.PI * 2;
      filament([0, 0, 0], [Math.cos(ang) * radius, randn(rng) * 1.2, Math.sin(ang) * radius],
        150, 0.7, filamentCol, 0.30);
    }
  } else {
    // 星系群 / 单个星系：不画纤维，更不画盘。
    // 每个成员周围只留十几颗更暗的伴星系，暗示「星系成群」而不是「星系是个球」。
    for (const a of anchors) {
      clump(a.pos, 12 + Math.round(a.weight * 22), 1.6, a.rgb, 0.16);
    }
  }

  // ===== 主点云：结构（网/流/团/空洞）+ 球内体积填充 =====
  // 体积填充放在主点云里（随距离正常衰减），让球壳与内部网在「同一套
  // 尺度语言」里——壳内的稀薄场星系把球心和球壳连成一片巨大的空间感。
  if (cfg.shell) {
    // 可观测宇宙：球内均匀场星系既是「空间感」，也是上一版把纤维网淹没成
    // 实心球的元凶。这里大幅减量、压暗，并让亮度随「红移」渐变——靠近
    // 观察者（球心，距离小）偏暖，靠近视界球壳（距离大）偏冷，形成
    // 由内到外的冷暖色带，而不是一整片同色噪点。
    const volN = cfg.volumeDensity ?? 520;
    const warm = [0.92, 0.66, 0.42], cool = [0.34, 0.50, 0.96];
    for (let i = 0; i < volN; i++) {
      const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const r = Math.cbrt(rng()) * radius * 0.92;
      // 红移 0（球心）→ 1（视界）：亮度低而集中，避免重新糊成实心球
      const z = r / radius;
      const col = [
        warm[0] * (1 - z) + cool[0] * z,
        warm[1] * (1 - z) + cool[1] * z,
        warm[2] * (1 - z) + cool[2] * z,
      ];
      push(r * s * Math.cos(phi), r * u, r * s * Math.sin(phi), col, 0.05 + rng() * 0.09);
    }
  } else {
    // 极稀疏的场星系，给空洞一点深度：亮度低到只有在黑底上才隐约可见
    const fieldN = shape === 'void' ? 150 : (shape === 'cluster' ? 380 : 460);
    for (let i = 0; i < fieldN; i++) {
      const r = Math.pow(rng(), 0.6) * radius * 1.15;
      const ang = rng() * Math.PI * 2;
      push(
        Math.cos(ang) * r, randn(rng) * radius * 0.12, Math.sin(ang) * r,
        hazeCol, 0.05 + rng() * 0.14,
      );
    }
  }

  const mainGeo = new THREE.BufferGeometry();
  mainGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  mainGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mainField = new THREE.Points(mainGeo, new THREE.PointsMaterial({
    size: cfg.pointSize ?? 0.18,
    map: discTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    toneMapped: false,
  }));
  if (cfg.shell) {
    mainField.name = 'universe:web';
    mainField.userData.webThreads = webThreads;
  }

  const group = new THREE.Group();
  group.name = 'galaxyField';
  group.add(mainField);

  if (linePos.length) {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineCol, 3));
    const webLines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.26,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    webLines.name = 'universe:web-lines';
    webLines.userData.webSegments = linePos.length / 6;
    group.add(webLines);
  }

  // ===== 可观测宇宙专属：星点「视界球壳」+ 半透明边界球 =====
  // 关键：球壳星点用「固定屏幕尺寸 + 不受距离衰减」，否则远在半径 15 处的点
  // 又暗又小，整层壳几乎看不见（上一版就是这个病根）。这样「视界球」在任意
  // 缩放档位都是一圈清晰明亮的星光，背景再叠一层极淡的边界球强化球的形体。
  if (cfg.shell) {
    const SR = cfg.shellRadius ?? radius;
    const shellCol = cfg.shellColor ?? [0.70, 0.82, 1.0];
    const shellN = cfg.shellDensity ?? 9000;
    const shellThick = cfg.shellThickness ?? SR * 0.045;
    const sp = [], sc = [];
    const pushShell = (x, y, z, c, b) => {
      sp.push(x, y, z);
      sc.push(Math.min(1, c[0] * b), Math.min(1, c[1] * b), Math.min(1, c[2] * b));
    };
    // 壳点冷暖渐变：银道面（|lat| 小，靠近我们所在盘面）偏暖白，
    // 两极与高处偏冷蓝——让球有「上下」和 redshift 方向感，
    // 不再是整片同色噪点。仍保留随机明暗起伏。
    const shellWarm = [1.0, 0.82, 0.62], shellCool = [0.46, 0.68, 1.0];
    for (let i = 0; i < shellN; i++) {
      const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const r = SR + randn(rng) * shellThick;
      const latMix = Math.min(1, Math.abs(u) * 1.3);      // 0 赤道暖 → 1 两极冷
      const c = [
        shellWarm[0] * (1 - latMix) + shellCool[0] * latMix,
        shellWarm[1] * (1 - latMix) + shellCool[1] * latMix,
        shellWarm[2] * (1 - latMix) + shellCool[2] * latMix,
      ];
      pushShell(r * s * Math.cos(phi), r * u, r * s * Math.sin(phi), c,
        0.34 + rng() * 0.42);
    }
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    shellGeo.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    const shellPts = new THREE.Points(shellGeo, new THREE.PointsMaterial({
      size: 2.6,                    // 固定屏幕尺寸：无论远近，「视界球」都清晰可见
      map: discTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: false,
      toneMapped: false,
    }));
    shellPts.userData.shell = true;  // main.js 缩放时跳过它，保持固定尺寸
    group.add(shellPts);

    // 半透明边界球：additive + BackSide，边缘(limb)自然增亮 = 可观测宇宙视界
    const bc = cfg.shellBubble ?? [0.50, 0.62, 1.0];
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(SR, 48, 32),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(bc[0], bc[1], bc[2]),
        transparent: true,
        opacity: 0.022,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    bubble.name = 'universe:bubble';
    group.add(bubble);

    // ── 视界球边缘柔光 ──
    // 用「始终面向相机的环形渐变 Sprite」做边缘光，中心透明、只在外沿留一圈
    // 低亮度过渡。绝不能用 BackSide 球壳——那会把整个盘面铺亮成实心球。
    // 两层叠加：外层是几乎看不见的弥散晕，内层是一根更细的冷色轮廓线。
    const rim = new THREE.Sprite(new THREE.SpriteMaterial({
      map: ringTexture(), color: 0x7394d8,
      transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      toneMapped: false,
    }));
    rim.scale.setScalar(SR * 2.01);
    rim.name = 'universe:limb';
    group.add(rim);
    const rim2 = new THREE.Sprite(new THREE.SpriteMaterial({
      map: ringTexture(), color: 0xaebfe4,
      transparent: true, opacity: 0.18,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      toneMapped: false,
    }));
    rim2.scale.setScalar(SR * 1.985);
    rim2.name = 'universe:limb2';
    group.add(rim2);

    // 大圆参考线（赤道 / 经线 / 黄道）已按用户要求移除：可观测宇宙不需要天球坐标线。
    // ── 远景 CMB 颗粒：球外一层极淡暖冷噪点，暗示视界之外的微波背景 ──
    const cmbN = cfg.cmbDensity ?? 1800;
    const cp = [], cc = [];
    for (let i = 0; i < cmbN; i++) {
      const u = rng() * 2 - 1, phi = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const r = SR * (1.18 + rng() * 0.5);
      const warmP = rng() > 0.62;
      const col = warmP ? [0.9, 0.55, 0.36] : [0.36, 0.56, 1.0];
      const b = 0.18 + rng() * 0.3;
      cp.push(r * s * Math.cos(phi), r * u, r * s * Math.sin(phi));
      cc.push(col[0] * b, col[1] * b, col[2] * b);
    }
    const cmbGeo = new THREE.BufferGeometry();
    cmbGeo.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    cmbGeo.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
    const cmb = new THREE.Points(cmbGeo, new THREE.PointsMaterial({
      size: 1.8, sizeAttenuation: false, map: discTexture(),
      vertexColors: true, transparent: true, opacity: 0.7,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    cmb.userData.shell = true;
    cmb.name = 'universe:cmb';
    group.add(cmb);
  }

  return group;
}
