/**
 * 天球投影星座视角工厂 —— 把 src/data/constellations.js 的 88 星座数据
 * 变成 main.js 能直接渲染的 system 配置。
 *
 * 这不是物理三维结构：星座里的恒星彼此相距几十到几千光年，在真实三维空间里
 * 根本不构成图案。这里模拟的是「站在地球抬头看天空」——所有星按 J2000 方向
 * 投影到同一个天球上，连线是 Stellarium 的传统星图约定。
 *
 * 坐标约定（与银河系页的 kpc 场景完全不同，本页专用）：
 *  · 天球半径 = CELESTIAL_RADIUS 场景单位；太阳在原点（球心）。
 *  · 方向向量：ra=0,dec=0 → +X；ra=90°,dec=0 → +Z；dec=+90° → +Y。
 *  · 相机在球心内侧一点，朝该星座平均方向看出去——看到的就是夜空图案。
 *
 * 复用 main.js 渲染内核、信息卡、点击拾取、导航；不新增 HTML / Vite 入口。
 */
import {
  CONSTELLATIONS, CELESTIAL_RADIUS,
} from '../data/constellations.js';
import { byId, isEnglish } from '../universe.js';

const BY_ID = new Map(CONSTELLATIONS.map((c) => [c.id, c]));
export const CONSTEL_BY_ID = BY_ID;
export const isConstellationNode = (id) => BY_ID.has(id);
/** 全天星空分组节点：不是 88 座之一，单独由 makeAllSkyView 渲染 */
export const ALL_SKY_ID = 'allsky';

/** 由 HIP 反查所属星座（供信息卡「查看星座」按钮用） */
const HIP_TO_CONSTEL = new Map();
for (const c of CONSTELLATIONS) {
  for (const s of c.stars) HIP_TO_CONSTEL.set(s.hip, c.id);
}
export function constellationOfHip(hip) { return HIP_TO_CONSTEL.get(Number(hip)) ?? null; }

/** 由星名反查（中英文都收；心宿二 / Antares 等无 hip 字段的 def 用） */
const NAME_TO_CONSTEL = new Map();
for (const c of CONSTELLATIONS) {
  for (const s of c.stars) {
    if (s.name) NAME_TO_CONSTEL.set(s.name.toLowerCase(), c.id);
    if (s.zhName) NAME_TO_CONSTEL.set(s.zhName, c.id);
  }
}
export function constellationOfName(name) {
  if (!name) return null;
  const key = String(name).toLowerCase();
  return NAME_TO_CONSTEL.get(key)
    ?? NAME_TO_CONSTEL.get(key.replace(/（.*$/, '').trim())  // 「心宿二（天蝎座 α）」
    ?? null;
}

/** 由 def 反查星座节点 id：优先 HIP，其次英文名，最后中文名 */
export function constellationOfDef(def) {
  if (!def) return null;
  const hip = def.hip ?? def.hipId ?? (typeof def.id === 'string' && /^hip_\d+$/.test(def.id)
    ? Number(def.id.slice(4)) : null);
  const byHip = constellationOfHip(hip);
  if (byHip) return byHip;
  const byName = constellationOfName(def.nameEn) ?? constellationOfName(def.name);
  if (byName) return byName;
  // 银河系页的恒星名形如「心宿二（天蝎座 α）」：从括号里的星座中文名反查。
  // 只在明确出现「XX座」时才匹配，避免把「仙女座星系」误判为星座成员。
  const m = /（([^）]*座)/.exec(def.name ?? '');
  if (m) {
    const zh = m[1];
    const hit = CONSTELLATIONS.find((c) => c.zh === zh);
    if (hit) return hit.id;
  }
  // 兜底：按 J2000 坐标做角距配准。星表里同方向 <0.15° 视为同一颗——
  // 这是权威观测数据之间的几何匹配，不依赖显示名称。
  if (Number.isFinite(def.ra) && Number.isFinite(def.dec)) {
    const ra = def.ra, dec = def.dec;
    let best = null, bestCos = Math.cos(0.15 * Math.PI / 180);
    for (const c of CONSTELLATIONS) {
      for (const s of c.stars) {
        const cosAng = Math.sin(dec * Math.PI / 180) * Math.sin(s.dec * Math.PI / 180)
          + Math.cos(dec * Math.PI / 180) * Math.cos(s.dec * Math.PI / 180)
            * Math.cos((ra - s.ra) * Math.PI / 180);
        if (cosAng > bestCos) { bestCos = cosAng; best = c.id; }
      }
    }
    if (best) return best;
  }
  return null;
}

/** 天球方向（单位向量），ra/dec 单位度 */
export function celestialDirection(raDeg, decDeg) {
  const ra = raDeg * Math.PI / 180, dec = decDeg * Math.PI / 180;
  return [
    Math.cos(dec) * Math.cos(ra),
    Math.sin(dec),
    Math.cos(dec) * Math.sin(ra),
  ];
}

/** 星等 → 显示半径：亮星稍大，暗星仍可见；不是物理半径 */
function starDisplaySize(mag) {
  return Math.max(0.55, 2.6 - 0.28 * mag);
}

/** 光谱型粗略色温（仅供识别，不冒充测光） */
export function spectralColor(spect) {
  const s = (spect || '').trim().toUpperCase();
  if (s.startsWith('O')) return 0x9bb0ff;
  if (s.startsWith('B')) return 0xaabfff;
  if (s.startsWith('A')) return 0xcad7ff;
  if (s.startsWith('F')) return 0xf8f7ff;
  if (s.startsWith('G')) return 0xfff4ea;
  if (s.startsWith('K')) return 0xffd2a1;
  if (s.startsWith('M')) return 0xffcc6f;
  return 0xffffff;
}

// HYG bayer 缩写 → 希腊字母（中文语境下不用英文缩写，更不用拼音）。
const BAYER_GREEK = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η',
  The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ',
  Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ',
  Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};
const SUPERSCRIPT = { 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵' };

/** 拜耳名中文写法：Alp → α，Gam-2 → γ²；前缀取中文星座名 */
function bayerZh(bayer, zhConstellation) {
  const m = /^([A-Za-z]+)(?:-(\d))?$/.exec(bayer || '');
  if (!m || !BAYER_GREEK[m[1]]) return '';
  const letter = BAYER_GREEK[m[1]];
  const seq = m[2] ? SUPERSCRIPT[m[2]] ?? m[2] : '';
  return `${zhConstellation} ${letter}${seq}`;
}

/**
 * 星名按语言走不同体系，不混用：
 *  · 英文 → 英文正式名（Antares / Rigel），否则拜耳缩写 + 星座缩写。
 *  · 中文 → 中国传统星官名（心宿二 / 井宿八 / 北斗五），否则中文拜耳名
 *    （半人马座 α）——中国古星官只覆盖北天与部分南天，南天新星座无传统名，
 *    不编造也不用拼音，回退到规范的中文拜耳写法。
 */
export function starLabel(star, c, en) {
  if (en) {
    if (star.name) return star.name;
    if (star.bayer) return `${star.bayer} ${c.abbr}`;
    return `HIP ${star.hip}`;
  }
  if (star.zhName) return star.zhName;
  const bz = bayerZh(star.bayer, c.zh);
  if (bz) return bz;
  return `HIP ${star.hip}`;
}

/**
 * 星座的代表星：连线端点 + 最亮的几颗。只供深链生成器选择「值得单独
 * 深链」的星；座内全部成员在视角页里都可点选，暗星只是默认不标名。
 * 导出给 scripts/gen-deeplinks.mjs 复用：单星深链只能指向真正可点的星，
 * 生成器与页面共用同一判定，不会随数据版本漂移。
 */
export function anchorStarsOf(c) {
  const edgeHips = new Set(c.edges.flat());
  return c.stars.filter((s) => edgeHips.has(s.hip) || s.mag <= 2.2);
}

/**
 * 给星座里更多恒星标名：按星等从亮到暗取前 limit 颗有正式名/拜耳名的星，
 * 位置就是真实星点在天球上的投影（main.js 用 skyLabels 纯文字层绘制，
 * 不造 3D 假亮点、不进左菜单）。excludeHips 里的星已有可点锚点+标签，跳过。
 */
function extraStarLabels(c, excludeHips, en, R, limit, maxMag) {
  return c.stars
    .filter((s) => !excludeHips.has(s.hip) && s.mag <= maxMag && (s.bayer || s.name || s.zhName))
    .sort((a, b) => a.mag - b.mag)
    .slice(0, limit)
    .map((s) => ({
      id: `starlabel:hip_${s.hip}`,
      name: starLabel(s, c, en),
      position: celestialDirection(s.ra, s.dec).map((v) => v * R),
      kind: 'star',
      offOverride: 5,
    }));
}

/**
 * 天球经纬网：赤纬圈（0/±30/±60°）+ 赤经圈（每 30°）。
 * 纯视觉参照——从球心看星座本来就没有视差，没有网格时转头像在拖一张贴纸。
 * 半径比星点球面略远，且不写深度，不会盖住星点或连线。
 */
function celestialGrid(R) {
  const segs = [];
  const r = R * 1.004;
  const arc = (pointAt, steps) => {
    for (let i = 0; i < steps; i++) {
      segs.push([pointAt(i / steps), pointAt((i + 1) / steps)]);
    }
  };
  for (const dec of [-60, -30, 0, 30, 60]) {
    arc((t) => celestialDirection(t * 360, dec).map((v) => v * r), 72);
  }
  for (let ra = 0; ra < 360; ra += 30) {
    arc((t) => celestialDirection(ra, -80 + t * 160).map((v) => v * r), 32);
  }
  return segs;
}

/**
 * 黄道大圆：黄道面相对赤道面倾斜 ε=23.44°，两平面交于春分点方向（+X）。
 * 把 dec=0 的赤道点绕 X 轴转 ε 即得黄道点。仅作天球仪的立体参照。
 */
function eclipticGrid(R) {
  const eps = 23.4393 * Math.PI / 180;
  const segs = [];
  const r = R * 1.006;
  const N = 120;
  const pointAt = (t) => {
    const [x, y, z] = celestialDirection(t * 360, 0); // 赤道大圆
    // 绕 +X 轴旋转 eps：y' = y cosε - z sinε, z' = y sinε + z cosε
    return [x * r, (y * Math.cos(eps) - z * Math.sin(eps)) * r,
      (y * Math.sin(eps) + z * Math.cos(eps)) * r];
  };
  for (let i = 0; i < N; i++) segs.push([pointAt(i / N), pointAt((i + 1) / N)]);
  return segs;
}

/* ------------------------------------------------------------------ *
 * 星座「身份感」派生数据（纯数学，不改权威连线）
 *
 * Stellarium modern_iau 的连线本身很稀疏（天秤 7 段、小犬 1 段），只把
 * 这几百条线画出来像工程图，不像星座。这里从同一份星表派生出三样东西：
 *  · skeleton / heroes：真正构成图案的骨架星与招牌亮星，用于分级渲染；
 *  · hull：骨架星在切面上的凸包，聚焦时铺一层羽化柔光「星域」；
 *  · hue / season：稳定的身份色与最佳观测月份，用于身份卡。
 * 不新增星、不新增连线、不编造神话形象——只是把已有数据讲得更清楚。
 * ------------------------------------------------------------------ */

function hull2D(points) {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 星座上中天在午夜前后的月份：太阳运行到该座对面时整夜可见 */
function bestSeason(center, zh) {
  const ra = ((Math.atan2(center[2], center[0]) * 180 / Math.PI) + 360) % 360;
  const sunRa = (ra / 15 + 12) % 24;              // 太阳需在星座反向
  const m = ((Math.floor(3 + sunRa / 2) - 1) % 12) + 1;
  const m2 = m % 12 + 1;
  const label = zh ? `约 ${m}—${m2} 月` : `around ${MONTH_EN[m - 1]}–${MONTH_EN[m2 - 1]}`;
  return { month: m, label };
}

/** id → 稳定色相（0..1），同一座每次打开颜色一致，不让天空像霓虹灯 */
function constellationHue(id) {
  let h = 2166136261;
  for (const ch of id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 1000) / 1000;
}

function focusProfile(c, center) {
  const edgeHips = new Set(c.edges.flat());
  const skeleton = c.stars.filter((s) => edgeHips.has(s.hip) || s.mag <= 3.2);
  const byMag = (a, b) => a.mag - b.mag;
  const named = c.stars.filter((s) => (s.name || s.bayer || s.zhName) && s.mag <= 3.4);

  // 招牌星优先取「有正式名/拜耳名的亮星」，再补最亮的连线端点，最多 5 颗。
  // 天秤座只有 2 颗亮星，就只展示 2 颗——稀疏是真实星空的性质，不靠造假填满。
  const heroes = [];
  for (const s of [...named.sort(byMag), ...skeleton.filter((s) => edgeHips.has(s.hip)).sort(byMag)]) {
    if (heroes.length >= 5) break;
    if (!heroes.some((h) => h.hip === s.hip)) heroes.push(s);
  }

  // 切面凸包：中心方向上建正交基，把骨架方向投到平面取外包络。
  // 用纯数组运算，保持本模块在 Node 验证脚本里可直接 import。
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const cDir = norm(center);
  const up = Math.abs(cDir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(up, cDir));
  const v = norm(cross(cDir, u));
  const proj = skeleton.map((s) => {
    const d = celestialDirection(s.ra, s.dec);
    return { x: dot(d, u), y: dot(d, v) };
  });
  const hullPoints = hull2D(proj);
  let hull = hullPoints.map((p) => norm(add(add(cDir, u, p.x), v, p.y)));
  if (hull.length < 3) {
    // 只有 1 条边的星座（小犬/猎犬/显微镜…）：用骨架最大角距画一个柔光小圆，
    // 至少让「这一片属于谁」看得出来，但绝不新增连线。
    const spread = Math.max(0.12, ...proj.map((p) => Math.hypot(p.x, p.y) * 0.8));
    hull = Array.from({ length: 16 }, (_, i) => {
      const a = i / 16 * Math.PI * 2;
      return norm(add(add(cDir, u, Math.cos(a) * spread), v, Math.sin(a) * spread));
    });
  }

  return {
    heroes: heroes.map((s) => ({
      hip: s.hip,
      zh: starLabel(s, c, false),
      en: starLabel(s, c, true),
      mag: s.mag,
      bayer: s.bayer || '',
      color: spectralColor(s.spect),
      direction: celestialDirection(s.ra, s.dec),
    })),
    hull,
    skeleton: skeleton.map((s) => s.hip),
    hue: constellationHue(c.id),
    season: bestSeason(center, true),
    seasonEn: bestSeason(center, false).label,
    memberCount: c.stars.length,
    lineCount: c.edges.length,
  };
}

export function makeConstellationView(nodeId) {
  const c = BY_ID.get(nodeId);
  if (!c) throw new Error(`未知星座: ${nodeId}`);
  const en = isEnglish();
  const R = CELESTIAL_RADIUS;

  const byHip = new Map(c.stars.map((s) => [s.hip, s]));

  // 星座成员全部做成可点选、带光晕的天体：用户进来看的是「这座星座」，
  // 不是几颗孤立锚点。以前的暗星只进背景点云、点不中也查不到归属；现在
  // 座内每一颗 HYG 星都有自己的球体/光晕、信息卡与左侧菜单条目。
  // 仍按星等区分亮度；名字只给亮星与连线端点，暗星靠点选或菜单查看。
  const edgeHips = new Set(c.edges.flat());
  const bodies = c.stars.map((s) => {
    const dir = celestialDirection(s.ra, s.dec);
    const pos = dir.map((v) => v * R);
    const size = starDisplaySize(s.mag) * 0.55;   // 缩小点径，保留亮暗差别
    return {
      id: `hip_${s.hip}`,
      name: starLabel(s, c, en),
      nameEn: starLabel(s, c, true),
      star: true,
      pointOnly: true,
      fixedSize: size,
      glowSize: size * 3.2,
      size,
      color: spectralColor(s.spect),
      celestialPos: pos,
      // 归属写进 def：信息卡/反查不再靠名字猜测，天体不再是孤立点。
      constellationId: c.id,
      navGroup: '星座成员',
      info: {
        星座: c.zh,
        星表编号: `HIP ${s.hip}`,
        赤经: `${(s.ra / 15).toFixed(4)} h`,
        赤纬: `${s.dec >= 0 ? '+' : ''}${s.dec.toFixed(4)}°`,
        视星等: s.mag.toFixed(2),
        光谱型: s.spect || '—',
        说明: '天球投影位置（不考虑真实距离）；星座归属来自 HYG v3.7 权威星表。',
      },
      noLabel: s.mag > 3.2 && !edgeHips.has(s.hip),
      infoEn: {
        Constellation: c.en,
        'Catalogue ID': `HIP ${s.hip}`,
        'Right ascension': `${(s.ra / 15).toFixed(4)} h`,
        Declination: `${s.dec >= 0 ? '+' : ''}${s.dec.toFixed(4)}°`,
        Magnitude: s.mag.toFixed(2),
        'Spectral type': s.spect || '—',
        Note: 'Sky-projection position (true direction, no distance); membership from HYG v3.7.',
      },
    };
  });

  // 座内成员全部可点选，背景点云留空（避免同一颗星画两遍）。
  const bodyHips = new Set(bodies.map((b) => Number(b.id.slice(4))));
  const faintPoints = [];
  const faintColors = [];

  // 连线：Stellarium 折线路径已经转成 HIP 边对；只用本星座亮星。
  const lineSegments = [];
  for (const [a, b] of c.edges) {
    const sa = byHip.get(a), sb = byHip.get(b);
    if (!sa || !sb) continue;
    lineSegments.push([
      celestialDirection(sa.ra, sa.dec).map((v) => v * R * 0.999),
      celestialDirection(sb.ra, sb.dec).map((v) => v * R * 0.999),
    ]);
  }

  // 取景方向：连线两端点的平均方向（比所有星平均更贴近"图案中心"）
  const anchorHips = new Set();
  for (const [a, b] of c.edges) { anchorHips.add(a); anchorHips.add(b); }
  const anchors = [...anchorHips].map((h) => byHip.get(h)).filter(Boolean);
  const ref = anchors.length ? anchors : c.stars;
  let cx = 0, cy = 0, cz = 0;
  for (const s of ref) {
    const d = celestialDirection(s.ra, s.dec);
    cx += d[0]; cy += d[1]; cz += d[2];
  }
  const len = Math.hypot(cx, cy, cz) || 1;
  const center = [cx / len, cy / len, cz / len];

  // 图案角半径：用所有锚点相对 center 的最大夹角估算（供取景/调试用）
  let maxAng = 0;
  for (const s of ref) {
    const d = celestialDirection(s.ra, s.dec);
    const dot = Math.max(-1, Math.min(1, d[0] * center[0] + d[1] * center[1] + d[2] * center[2]));
    maxAng = Math.max(maxAng, Math.acos(dot));
  }
  const patternRadius = R * Math.sin(Math.min(maxAng + 0.06, 1.2));

  // 相机在球心（原点），朝星座中心方向看——这就是「站在地球抬头看天空」。
  // explicit 让 cameraPose 直接使用这里的位姿，不做 normalize×dist 的轨道页摆位。
  const target = center.map((v) => v * R);

  return {
    id: nodeId,
    label: en ? c.en : c.zh,
    hasSun: false,
    starfield: true,
    // 天球专用：main.js 识别后走 celestialPos 定位而不是公转轨道
    celestial: {
      center, radius: R, patternRadius, abbr: c.abbr,
      constellationId: c.id, count: c.stars.length,
      members: bodies.length, edges: c.edges.length,
    },
    camera: {
      explicit: true,
      position: [0, 0, 0],
      target,
      maxZoom: R * 0.02,
    },
    extent: R * 0.01,   // 避免 farPlane 被星座跨度撑大；球半径 100 足够近
    // 相机贴着球心：禁止 OrbitControls 的 dolly（滚轮改走"翻到前一/后一星座"）
    lockCamera: true,
    scale: { distanceMode: 'linear' },
    lineSegments,
    celestialGrid: celestialGrid(R),
    faintStars: { positions: faintPoints, colors: faintColors, count: faintPoints.length / 3 },
    bodies,
    // 暗星没有自己的常驻标签；有正式名/拜耳名的仍在真实星点旁标出。
    // 排除的是「已经贴着球体显示名字」的亮星，避免同一颗星两个标签。
    skyLabels: extraStarLabels(c,
      new Set(bodies.filter((b) => !b.noLabel).map((b) => Number(b.id.slice(4)))),
      en, R, 16, 4.5),
    intro: en
      ? `Sky view of ${c.en}. Star positions are true J2000 directions projected onto the celestial sphere; line pattern follows Stellarium's IAU western tradition (a convention, not physical structure). Distances are not to scale.`
      : `${c.zh}天球视角：星点是真实 J2000 方向在天球上的投影，连线来自 Stellarium 西方传统星图（约定，非物理结构）。星点远近不代表真实距离。`,
    introSource: 'HYG v3.7 + Stellarium modern_iau',
  };
}

/**
 * 全天星空「天球仪」：把整片星空做成一个可旋转的 3D 球体模型。
 *
 * 与 makeConstellationView（相机锁在球心、转头看单个星座）不同：
 * 这里相机站在球外看向球心，88 座连线 + 全部 mag<=6.5 星点 + 星座名
 * 贴在球面上；一层深蓝不透明球壳给出实体轮廓并遮挡背面，赤道/黄道网格
 * 强化立体结构。拖拽 = OrbitControls 绕球心转相机（视觉上就是在转这个球），
 * 滚轮可拉近拉远但有 min/max 限制，不会钻进球里。
 *
 * 数据仍来自同一份 HYG v3.7 + Stellarium modern_iau；不新增外部资料。
 * 星座名标签走 system.skyLabels（纯文字 DOM 覆盖层），不造假的 3D 天体亮点。
 */
export function makeAllSkyView() {
  const en = isEnglish();
  const R = CELESTIAL_RADIUS;

  // 全部肉眼星（按 HIP 去重），只画点；亮星另外做可点击锚点。
  const allStars = new Map();
  for (const c of CONSTELLATIONS) {
    for (const s of c.stars) if (!allStars.has(s.hip)) allStars.set(s.hip, s);
  }
  const faintPositions = [];
  const faintColors = [];
  const hipToPoint = new Map();
  for (const s of allStars.values()) {
    hipToPoint.set(s.hip, faintPositions.length / 3);
    faintPositions.push(...celestialDirection(s.ra, s.dec).map((v) => v * R));
    const col = spectralColor(s.spect);
    const k = Math.max(0.3, Math.min(1, 1.05 - (s.mag - 1) * 0.11));
    faintColors.push(((col >> 16) & 255) / 255 * k, ((col >> 8) & 255) / 255 * k, (col & 255) / 255 * k);
  }

  // 最亮的几十颗星保留名字与点击：全天 88 座全标星名会糊成一片。
  const bodies = [];
  for (const s of allStars.values()) {
    if (s.mag > 1.5) continue;
    const c = BY_ID.get(HIP_TO_CONSTEL.get(s.hip)) ?? CONSTELLATIONS[0];
    const size = starDisplaySize(s.mag) * 0.55;
    bodies.push({
      id: `hip_${s.hip}`,
      name: starLabel(s, c, en),
      nameEn: starLabel(s, c, true),
      star: true,
      pointOnly: true,
      fixedSize: size,
      glowSize: size * 3.2,
      size,
      color: spectralColor(s.spect),
      celestialPos: celestialDirection(s.ra, s.dec).map((v) => v * R),
      constellationId: c.id,
      info: {
        星座: c.zh, 星表编号: `HIP ${s.hip}`,
        赤经: `${(s.ra / 15).toFixed(4)} h`, 赤纬: `${s.dec >= 0 ? '+' : ''}${s.dec.toFixed(4)}°`,
        视星等: s.mag.toFixed(2), 光谱型: s.spect || '—',
        说明: '天球投影位置（真实方向，不代表距离）；星座归属来自 HYG v3.7。',
      },
      infoEn: {
        Constellation: c.en, 'Catalogue ID': `HIP ${s.hip}`,
        'Right ascension': `${(s.ra / 15).toFixed(4)} h`,
        Declination: `${s.dec >= 0 ? '+' : ''}${s.dec.toFixed(4)}°`,
        Magnitude: s.mag.toFixed(2), 'Spectral type': s.spect || '—',
        Note: 'Sky-projection direction (true J2000, no distance); membership from HYG v3.7.',
      },
    });
  }

  // 88 座名字：放在该座连线端点的平均方向上（图案中心），纯文字、不加假亮点。
  // 同一中心也用于「左栏点星座 → 当前天球聚焦」：只转视线/转球，不换页。
  const centers = {};
  const skyLabels = CONSTELLATIONS.map((c) => {
    const byHip = new Map(c.stars.map((s) => [s.hip, s]));
    const hips = new Set(c.edges.flat());
    const ref = [...hips].map((h) => byHip.get(h)).filter(Boolean);
    const src = ref.length ? ref : c.stars;
    let x = 0, y = 0, z = 0;
    for (const s of src) {
      const [a, b, d] = celestialDirection(s.ra, s.dec);
      x += a; y += b; z += d;
    }
    const len = Math.hypot(x, y, z) || 1;
    centers[c.id] = [x / len, y / len, z / len];
    return {
      id: `constel:${c.id}`,
      name: en ? c.en : c.zh,
      position: centers[c.id].map((v) => v * R),
      href: `cosmos.html?node=${c.id}`,
      constel: c.id,
    };
  });

  // 每座再多标几颗有名字的亮星：位置就是上面 faintStars 里的真实星点，
  // 文字层只写名字，不造 3D 亮点；已有可点锚点的亮星不重复标。
  const bodyHips = new Set(bodies.map((b) => Number(b.id.slice(4))));
  const starSkyLabels = new Map();
  for (const c of CONSTELLATIONS) {
    for (const sl of extraStarLabels(c, bodyHips, en, R, 6, 3.5)) {
      if (!starSkyLabels.has(sl.id)) starSkyLabels.set(sl.id, { ...sl, constel: c.id });
    }
  }

  // 连线：88 座全部 Stellarium 边对，一次画完。lineOwner 记录每段归属，
  // 聚焦某座时只重画这一座的边，其余星图压暗但不消失（仍是「同一片天」）。
  const lineSegments = [];
  const lineOwner = [];
  for (const c of CONSTELLATIONS) {
    const byHip = new Map(c.stars.map((s) => [s.hip, s]));
    for (const [a, b] of c.edges) {
      const sa = byHip.get(a), sb = byHip.get(b);
      if (!sa || !sb) continue;
      lineOwner.push(c.id);
      lineSegments.push([
        celestialDirection(sa.ra, sa.dec).map((v) => v * R * 0.999),
        celestialDirection(sb.ra, sb.dec).map((v) => v * R * 0.999),
      ]);
    }
  }

  // 聚焦索引：中心方向 + 本座连线段号 + 本座成员在星点云里的点号。
  // 全部是索引/方向，不复制几何；main.js 据此在当前天球上高亮与转镜。
  const constelFocus = {};
  for (const c of CONSTELLATIONS) {
    constelFocus[c.id] = {
      center: centers[c.id],
      lines: lineSegments.map((_, i) => i).filter((i) => lineOwner[i] === c.id),
      stars: c.stars.map((s) => hipToPoint.get(s.hip)).filter((i) => i != null),
      profile: focusProfile(c, centers[c.id]),
    };
  }

  // 天球仪相机：站在球外看向球心。用略偏 +Y/+Z 的斜俯角看，能同时看到
  // 赤道环与黄道环的倾角，球体轮廓立体；不是正对赤道的正投影。
  const camDist = R * 2.55;
  const camDir = [0.12, 0.34, 1];
  const camLen = Math.hypot(...camDir);
  const camPos = camDir.map((v) => v / camLen * camDist);

  return {
    id: ALL_SKY_ID,
    label: en ? 'All-sky View' : '全天星空',
    hasSun: false,
    starfield: true,
    globe: {
      radius: R,
      shellOpacity: 0.92,
      shellColor: 0x0a1430,
    },
    celestial: {
      center: [0, 0, 0], radius: R, patternRadius: R,
      abbr: 'ALL', count: allStars.size, edges: lineSegments.length,
    },
    camera: {
      explicit: true, fov: 45, position: camPos, target: [0, 0, 0],
      maxZoom: camDist * 2.1, minZoom: R * 1.35,
    },
    // 与卫星系统同款「取景范围」下拉：球外天球仪 ↔ 球心沉浸视角。
    // 每档自带相机/FOV/模式，main.js 的 applyView() 负责运行时切换。
    views: [
      {
        id: 'globe', label: '天球仪（球外）', mode: 'globe', fov: 45,
        camera: {
          explicit: true, position: camPos, target: [0, 0, 0],
          maxZoom: camDist * 2.1, minZoom: R * 1.35,
        },
      },
      {
        id: 'inside', label: '球心视角', mode: 'inside', fov: 65,
        camera: { explicit: true, position: [0, 0, 0], target: [R, 0, 0], maxZoom: R * 0.02 },
      },
    ],
    extent: R * 0.01,
    // globe 模式不用 lockCamera：交给 OrbitControls 绕球心转相机。
    // 仅单星座页（makeConstellationView）仍锁球心转头。
    scale: { distanceMode: 'linear' },
    lineSegments,
    constelFocus,
    celestialGrid: celestialGrid(R),
    eclipticGrid: eclipticGrid(R),
    faintStars: { positions: faintPositions, colors: faintColors, count: allStars.size },
    bodies,
    skyLabels: [...skyLabels, ...starSkyLabels.values()],
    intro: en
      ? 'Two views in one page: a rotatable 3D celestial globe (drag to spin, scroll to zoom) and an inside-the-sphere view (stand at Earth and turn your head). 8,870 naked-eye stars (HYG v3.7, J2000 directions), 88 IAU constellations, named stars, and celestial equator / ecliptic rings. Switch with the "View" dropdown. Constellation lines follow Stellarium’s western charting convention, not physical links.'
      : '双视角全天星空：右上角「取景范围」可切换「天球仪（球外）」与「球心视角」。天球仪可拖拽转动整球、滚轮缩放；球心视角站在地球中心自由转头看天。8870 颗肉眼星按 J2000 真实方向投影，88 IAU 星座与更多亮星标名，附赤道/黄道环。连线是 Stellarium 西方传统星图约定，不是物理结构。',
    introSource: 'HYG v3.7 + Stellarium modern_iau',
  };
}

export default makeConstellationView;
