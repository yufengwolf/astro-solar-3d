import * as THREE from 'three';
import * as dat from 'dat.gui';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createBody, solveKepler, orbitPoint, setCurrentExaggeration } from './bodies.js';
import { applyScale, frameRadius, setBodyExaggeration } from './scale.js';
import {
  ALL_SKY_ID, CONSTEL_BY_ID, constellationOfDef,
} from './systems/constellation.js';
import { createCometParts, updateComet, updateCometViewport, cometGlobals } from './comet.js';
import { buildCosmosField } from './cosmos-field.js';
import { buildGalaxyPortrait } from './galaxy-portrait.js';
import {
  createStarPortrait, portraitRadius, portraitOpacity, selectStarPortrait,
  UNITS_PER_LY, starRadiusLy, starRadiusUnits,
  closeupDistanceLy, revealDistanceLy, effectiveSpanLy,
} from './star-portrait.js';
import {
  projectToNdc, pointWorldSize, backdropOptions, continuousZoom,
  DEFAULT_ZOOM_RATIO,
} from './backdrop.js';
import {
  resolveCurrentId, parentHref, childHref,
  href as universeHref, isEnglish as isEnglishLang,
  byId as universeById, label as universeLabel,
} from './universe.js';
import { CATALOGS } from './data/catalogs.js';
import { OPENNGC_META } from './data/openngc.js';
import { SUN_GALACTIC_POS } from './coord/galactic.js';
import { periodText as periodTextOf } from './orbit-tree.js';
import { mountUniverseNav } from './nav.js';
import { resolveBody, bodyHref, carryParams, currentPageFile } from './deeplinks.js';
import { orbitAngle, coRotate } from './follow.js';
import {
  createWarp, navigateWithWarp, warpArrive, setLevelFlightResolver, setNavigateConfirm,
  getReverseEdge, warpPageKey,
} from './warp.js';
import {
  t, distText, tierLabel, tierShort, spanText, systemName, groupName,
  viewName, infoKey, infoValue, bodyName, shortName,
} from './i18n.js';

const DEG = Math.PI / 180;

// ---------- 银河系恒星点云（定性示意）----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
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
  grd.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  _discTex = new THREE.CanvasTexture(c);
  return _discTex;
}

// 恒星光晕：真实恒星/星系的柔光精灵，也是宇宙层级页透明拾热区的载体。
// 注意：这不是「名字贴体」那轮删掉的标签标记 sprite；名字相关一律走 DOM 标签层。
// 2026-12-12 曾被误删（只删了定义、4 处调用还在），导致银河系与全部宇宙层级页
// 在 start() 抛 ReferenceError 而整体空白，务必保留。
function makeStarHalo(color, size) {
  const mat = new THREE.SpriteMaterial({
    map: discTexture(),
    color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  return s;
}

// ---------- 深空天体「放大展示物」 ----------
// 银河系尺度上它们只是一个点；从左侧菜单聚焦后，才在原地放大显示出"长什么样"。
// 全部用 canvas / 几何体程序生成，不依赖外部图片，离线与静态部署都能用：
//   星云 / 超新星遗迹 → 程序绘制的彩色星云图片（billboard 精灵）
//   球状星团          → 密集点云球
//   恒星级黑洞        → 暗球 + 倾斜的发光吸积环
function makeNebulaTexture(def) {
  const ds = def.deepSky;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const rng = mulberry32(ds.seed ?? 7);
  const pal = ds.palette ?? ['255,120,160', '120,160,255', '255,200,140'];
  g.clearRect(0, 0, 256, 256);
  // 注意：这里绝对不能用 'lighter'。之前 52 团云气用 lighter 逐像素相加，
  // 中心 RGB 与 alpha 都累加到饱和，再配 bloom 直接烧成一个纯白球，
  // 星云该有的粉/蓝/金层次全没了。普通 source-over 叠加只会让颜色互相覆盖、
  // 趋向中间色，天然保持"这是一张彩色照片"的观感。
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 64; i++) {
    const x = 128 + randn(rng) * 46;
    const y = 128 + randn(rng) * 40;
    const r = 16 + rng() * 56;
    const col = pal[Math.floor(rng() * pal.length)];
    const a = 0.10 + rng() * 0.18;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(${col},${a})`);
    grd.addColorStop(0.55, `rgba(${col},${a * 0.42})`);
    grd.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // 暗尘带：挖掉几条斜向的云气，制造 M42 / 三叶星云那种明暗纤维结构，
  // 免得整张图只是一团均匀渐变。
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 7; i++) {
    const x = 128 + randn(rng) * 58;
    const y = 128 + randn(rng) * 52;
    const r = 14 + rng() * 34;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(0,0,0,${0.35 + rng() * 0.4})`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  // 中心亮核（恒星形成区 / 遗迹脉冲星）：小而暖，不做成整块死白
  const core = g.createRadialGradient(128, 128, 0, 128, 128, 30);
  core.addColorStop(0, 'rgba(255,246,225,0.42)');
  core.addColorStop(0.4, 'rgba(255,232,198,0.16)');
  core.addColorStop(1, 'rgba(255,225,190,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, 256, 256);
  // 前景恒星：少量锐利亮点，避免整张图糊成一片雾
  for (let i = 0; i < 90; i++) {
    const x = rng() * 256, y = rng() * 256;
    const s = 0.4 + rng() * 1.1;
    g.fillStyle = `rgba(255,252,242,${0.25 + rng() * 0.55})`;
    g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
  }
  // 圆形羽化遮罩：Sprite 贴图是正方形，若边缘 alpha 不为 0 会看到明显的方形硬边。
  // 用 destination-in 把四角擦干净，让星云自然融进黑色背景。
  g.globalCompositeOperation = 'destination-in';
  const mask = g.createRadialGradient(128, 128, 40, 128, 128, 128);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.7, 'rgba(0,0,0,0.96)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = mask;
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'source-over';
  return new THREE.CanvasTexture(c);
}

function makeClusterShowcase(def) {
  const rng = mulberry32(def.deepSky.seed ?? 11);
  const n = 1200;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // 立方根分布 → 中心密、边缘疏，像真实球状星团
    const r = Math.cbrt(rng()) * 0.42;
    const u = rng() * 2 - 1;
    const phi = rng() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    pos[i * 3] = r * s * Math.cos(phi);
    pos[i * 3 + 1] = r * u;
    pos[i * 3 + 2] = r * s * Math.sin(phi);
    const t = rng();
    col[i * 3] = 1.0;
    col[i * 3 + 1] = 0.82 + t * 0.18;
    col[i * 3 + 2] = 0.6 + t * 0.35;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.035,
    map: discTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  }));
  const grp = new THREE.Group();
  grp.add(pts);
  grp.add(makeStarHalo(0xffdc9a, 0.5));  // 中心 unresolved 的柔光核
  return grp;
}

function makeBlackHoleShowcase(def) {
  const grp = new THREE.Group();
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 32, 20),
    new THREE.MeshBasicMaterial({ color: 0x05060c }),
  );
  grp.add(ball);
  // 吸积盘：用顶点色做「内缘炽白 → 外缘熄灭」的连续径向渐变。
  // 外缘颜色归零，在加法混合下等于完全透明，所以不会出现分层同心环那种
  // 一圈圈硬边（看起来像靶子 / 塑料甜甜圈）。再叠一点角度方向的亮度差，
  // 模拟朝向观察者运动一侧的多普勒增亮。
  const diskLayer = (inner, outer, hot, opacity) => {
    const geo = new THREE.RingGeometry(inner, outer, 128, 1);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const a = new THREE.Color(hot);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const t = THREE.MathUtils.clamp((Math.hypot(x, y) - inner) / (outer - inner), 0, 1);
      const k = Math.pow(1 - t, 1.5);
      const beam = 0.74 + 0.26 * Math.cos(Math.atan2(y, x) + Math.PI / 2);
      col[i * 3] = a.r * k * beam;
      col[i * 3 + 1] = a.g * k * beam;
      col[i * 3 + 2] = a.b * k * beam;
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, transparent: true,
      opacity, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
  };
  const disk = new THREE.Group();
  disk.add(diskLayer(0.19, 0.60, 0xffc98a, 0.9));  // 主体盘
  disk.add(diskLayer(0.19, 0.30, 0xfff8e8, 0.95)); // 内缘炽白亮线
  disk.rotation.x = -Math.PI / 2.7;  // 略微倾斜，看得出是个盘而不是圆
  grp.add(disk);
  grp.add(makeStarHalo(0xffb066, 0.42));
  return grp;
}

// 生成一个"放大展示物"，默认隐藏；聚焦到该天体时才显示
function makeDeepSkyShowcase(def) {
  const kind = def.deepSky?.kind ?? 'nebula';
  let obj;
  if (kind === 'cluster') obj = makeClusterShowcase(def);
  else if (kind === 'blackhole') obj = makeBlackHoleShowcase(def);
  else {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeNebulaTexture(def),
      transparent: true,
      depthWrite: false,
      // 星云是"一张图片"，必须用普通混合：AdditiveBlending 会把云气颜色直接
      // 加到背景上，几十团叠加后必然烧成一片死白，看不到任何层次。
      blending: THREE.NormalBlending,
      toneMapped: false,
    }));
    sp.scale.set(0.85, 0.85, 1);
    obj = sp;
  }
  obj.visible = false;
  // 记录基准尺寸：切比例尺档位时所有「示意尺寸」要按 10^-tier 同比缩小，
  // 才能让它们在画面里占屏恒定，而不是随相机贴近被放大成满屏大球。
  obj.userData.baseScale = obj.isSprite ? 0.85 : 1;
  return obj;
}

// 按配置生成银河系「形态辉光（haze）」：真实 4 旋臂密度场 + 本地（猎户）支臂 + 核球 + 指数盘 + 银晕。
// 这是一层**定性语境辉光**——真实恒星由 HYG / Gaia 等 starfield 目录提供（见 catalogs.js），
// 本层只勾勒银盘与旋臂的密度走势，不抢真实星点。
//
// 几何：对数螺旋臂 r = r0·exp(b·θ)，b = 1/tan(pitch)。相位经调校，使太阳（盘面方位≈160.5°、
// R≈8.2 kpc）落在两条主旋臂之间的本地（猎户）支臂里，而非叠在主臂亮带上——这修正了原先
// 把太阳画在「主旋臂 A 中心线」的错误。2 条主旋臂（英仙 / 盾牌-半人马，最亮最密）+
// 2 条次旋臂（人马 / 矩尺）+ 一条以太阳为锚点的短本地支臂；中心核球 + 指数盘（老星暗背景）+ 银晕。
function buildMilkyWayHaze(g, scaleKpc) {
  const rng = mulberry32(g.seed ?? 1337);
  const diskR = g.diskRadiusKpc ?? 15;
  const thick = g.thicknessKpc ?? 0.6;
  const r0 = 2.0;                                   // 旋臂起始半径(kpc)，从核球外缘伸出
  const rEnd = diskR;                                // 旋臂延伸到银盘边缘
  const lnSpan = Math.log(rEnd / r0);
  const pitch = (g.armPitchDeg ?? 12) * DEG;         // 俯仰角：越小越卷；真实银臂约 12°
  const b = 1 / Math.tan(pitch);                     // 对数螺旋缠绕系数
  const bulgeN = g.bulgeStars ?? 4000;
  const haloN = g.haloStars ?? 2500;
  const diskN = g.diskStars ?? 12000;

  // 4 条旋臂：2 主 + 2 次。相位经调校使太阳（R≈8.2kpc, 方位≈160.5°）位于两主臂之间。
  // 计算：tangent 臂在 R=8.2 处的方位 = phase + b·ln(8.2/r0) = phase + 20.1°；
  // 令主臂在 R=8.2 的方位落在 115.5°/295.5°（与太阳各差 45°），反推 phase≈95.4°/275.4°；
  // 另两条（人马/矩尺次臂）取对角 185.4°/5.4°。
  const arms = [
    { phase: 95.4 * DEG,  major: true,  n: g.majorArmStars ?? 9000, bright: 1.45, width: 0.085, radial: 0.5,  hii: 0.22 },
    { phase: 185.4 * DEG, major: true,  n: g.majorArmStars ?? 9000, bright: 1.45, width: 0.085, radial: 0.5,  hii: 0.22 },
    { phase: 275.4 * DEG, major: false, n: g.minorArmStars ?? 6000, bright: 0.82, width: 0.06,  radial: 0.34, hii: 0.20 },
    { phase: 5.4 * DEG,   major: false, n: g.minorArmStars ?? 6000, bright: 0.82, width: 0.06,  radial: 0.34, hii: 0.20 },
  ];

  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const push = (x, y, z, cr, cg, cb, bright) => {
    pos.push(x * scaleKpc, y * scaleKpc, z * scaleKpc);
    c.setRGB(Math.min(1, cr * bright), Math.min(1, cg * bright), Math.min(1, cb * bright));
    col.push(c.r, c.g, c.b);
  };
  // 恒星配色：hii 控制粉红 HII 结比例（旋臂更高，贴近真实星系的絮状红星点串）。
  // 各色保留「低次要通道」饱和度——加法混合会叠白，纯度不够就洗成一片白。
  const colorFor = (u, hii) => {
    if (u < hii) return [1.0, 0.16, 0.30, 1.15 + rng() * 0.45];   // HII 粉红星云
    if (u < 0.62) return [0.16, 0.42, 1.0, 0.95 + rng() * 0.35];  // 年轻蓝星
    if (u < 0.82) return [0.24, 0.92, 0.78, 0.9 + rng() * 0.3];   // 青白
    return [1.0, 0.72, 0.34, 0.9 + rng() * 0.3];                  // 黄白(老星)
  };

  // —— 4 条对数螺旋臂 ——
  for (const arm of arms) {
    for (let s = 0; s < arm.n; s++) {
      const t = rng();                              // 沿臂 0(内)→1(外)
      const r = r0 * Math.exp(t * lnSpan);
      const theta = arm.phase + b * Math.log(r / r0);
      const ang = theta + randn(rng) * arm.width;   // 角向散射 = 旋带粗细
      const rr = r + randn(rng) * arm.radial;        // 径向散射 = 旋带厚度
      const x = Math.cos(ang) * rr;
      const z = Math.sin(ang) * rr;
      const y = randn(rng) * thick * Math.exp(-r / (diskR * 0.5));
      const [cr, cg, cb, br] = colorFor(rng(), arm.hii);
      push(x, y, z, cr, cg, cb, br * arm.bright);
    }
  }
  // —— 本地（猎户）支臂：以太阳为锚点的短分支，介于人马臂与英仙臂之间，
  //     中等密度、偏蓝（年轻恒星形成区），让太阳不坐在完全空荡的臂间 ——
  {
    const n = g.localSpurStars ?? 2500;
    const rSun = Math.hypot(SUN_GALACTIC_POS[0], SUN_GALACTIC_POS[2]);        // ≈8.2
    const aSun = Math.atan2(SUN_GALACTIC_POS[2], SUN_GALACTIC_POS[0]);        // ≈2.80 rad
    for (let s = 0; s < n; s++) {
      const t = rng();
      const r = rSun + (t - 0.3) * 4.0;                  // 从太阳内外延伸一点
      const ang = aSun + (t - 0.5) * 0.5 + randn(rng) * 0.06;
      const rr = Math.max(2, r + randn(rng) * 0.3);
      const x = Math.cos(ang) * rr;
      const z = Math.sin(ang) * rr;
      const y = randn(rng) * thick * 0.8 * Math.exp(-r / (diskR * 0.5));
      const [cr, cg, cb, br] = colorFor(rng(), 0.30);
      push(x, y, z, cr, cg, cb, br * 0.95);
    }
  }
  // —— 臂间指数盘：老星偏黄红，暗淡背景，仅补银盘「身体」，绝不抢旋臂 ——
  for (let d = 0; d < diskN; d++) {
    const r = Math.pow(rng(), 0.6) * diskR;
    const ang = rng() * Math.PI * 2;
    const rad = r + randn(rng) * 0.6;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const y = randn(rng) * thick * Math.exp(-r / (diskR * 0.6));
    push(x, y, z, 0.85, 0.55, 0.38, 0.16 + rng() * 0.12);
  }
  // —— 核球（中心密集的暖色椭球）——
  for (let bb = 0; bb < bulgeN; bb++) {
    const r = Math.pow(rng(), 0.5) * 3.0;
    const theta = Math.acos(2 * rng() - 1);
    const phi = 2 * Math.PI * rng();
    const x = r * Math.sin(theta) * Math.cos(phi);
    const y = r * Math.cos(theta) * 0.7;
    const z = r * Math.sin(theta) * Math.sin(phi);
    push(x, y, z, 1.0, 0.84, 0.6, 1.0 + rng() * 0.4);
  }
  // —— 银晕（稀疏、偏暗的球壳）——
  for (let h = 0; h < haloN; h++) {
    const r = (0.4 + rng()) * diskR * 1.3;
    const theta = Math.acos(2 * rng() - 1);
    const phi = 2 * Math.PI * rng();
    const x = r * Math.sin(theta) * Math.cos(phi);
    const y = r * Math.cos(theta) * 0.5;
    const z = r * Math.sin(theta) * Math.sin(phi);
    push(x, y, z, 0.8, 0.85, 1.0, 0.4 + rng() * 0.3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: g.pointSize ?? 1.3,
    map: discTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: false,   // 固定屏幕像素大小：总览档（相机离盘面 ~17kpc）也能看清旋臂，
    toneMapped: false,   // 关掉 ACES 色调映射，保留旋臂的蓝/粉/青/黄真实色彩，不被洗成一片白
  });
  return new THREE.Points(geo, mat);
}

// 银盘柔光：一层加法辉光盘 + 中心核球辉光，给星系一个发光的"身体"，提升整体观感。
// 总览档让「银河系」一眼可辨（盘 + 亮核），分类目录点云（HYG/OpenNGC）按档淡出后不会盖过结构。
function makeGalaxyGlow(diskR) {
  const group = new THREE.Group();
  const disk = new THREE.Sprite(new THREE.SpriteMaterial({
    map: discTexture(), color: 0xffe2bd, transparent: true,
    opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  disk.scale.set(diskR * 3.0, diskR * 0.85, 1);
  group.add(disk);
  const bulge = new THREE.Sprite(new THREE.SpriteMaterial({
    map: discTexture(), color: 0xfff1da, transparent: true,
    opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  bulge.scale.set(diskR * 1.1, diskR * 1.1, 1);
  group.add(bulge);
  return group;
}

// 远景星系：只是远处一个模糊的小点（椭圆辉光），无细节、不可交互
function makeDistantGalaxy(def) {
  const mat = new THREE.SpriteMaterial({
    map: discTexture(), color: def.color ?? 0xffffff, transparent: true,
    opacity: def.opacity ?? 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  const sz = def.size ?? 1.4;
  const stretch = def.stretch ?? 0.45;
  s.scale.set(sz, sz * stretch, 1);
  s.position.set(def.pos[0], def.pos[1], def.pos[2]);
  return s;
}

/**
 * 算出某个"取景范围"下的相机位姿（不改动任何状态，纯计算，便于切换视角时复用）。
 * @param {object} system
 * @param {THREE.PerspectiveCamera} camera 只读用 fov
 * @param {string} [frameTo] 覆盖 system.camera.frameTo
 * @returns {{pos: THREE.Vector3, target: THREE.Vector3, maxDistance: number}}
 */
function cameraPose(system, camera, frameTo, camOverride) {
  // 多视角的每一档可自带相机参数（全天星空：球外 / 球心），未指定才用页面默认。
  const cam = camOverride ?? system.camera ?? {};
  const radius = frameRadius(system, frameTo);

  // 天球视角：相机就在球心（原点），朝星座中心方向看出去。
  // 这是「站在地球抬头看天」的唯一正确摆位——不能从球外看进来。
  if (cam.explicit) {
    return {
      pos: new THREE.Vector3(...cam.position),
      target: new THREE.Vector3(...(cam.target ?? [0, 0, 0])),
      maxDistance: cam.maxZoom ?? radius * 3,
    };
  }

  // 统一用系统默认倾斜机位（cam.position，约 23° 倾角），保留立体纵深感。
  // 视角预设只切换取景范围 frameTo，不再指定机位方向。
  const dir = new THREE.Vector3(...(cam.position ?? [0, 0.45, 1]));
  if (dir.lengthSq() === 0) dir.set(0, 0.45, 1);
  dir.normalize();

  const dist = (radius / Math.tan((camera.fov * DEG) / 2)) * (cam.fitMargin ?? 1.25);

  // 拉远上限：至少能看到最外侧轨道，否则远距不规则卫星永远进不了画面
  let farthest = 0;
  for (const b of system.bodies) if (b.orbit?.a) farthest = Math.max(farthest, b.orbit.a);

  return {
    pos: dir.multiplyScalar(dist),
    target: new THREE.Vector3(...(cam.target ?? [0, 0, 0])),
    maxDistance: Math.max(cam.maxZoom ?? 0, farthest * 1.35, dist * 3),
  };
}

/**
 * 立即把相机摆到某个取景范围（不带动画）。
 */
function fitCamera(system, camera, controls, frameTo) {
  const pose = cameraPose(system, camera, frameTo);
  camera.position.copy(pose.pos);
  controls.target.copy(pose.target);
  // 天球仪：相机在球外，下限不能钻进球壳（否则看到的是球内壁/背面）。
  if (system.globe) {
    controls.minDistance = system.camera.minZoom;
  } else {
    controls.minDistance = Math.max(0.05, system.bodies[0].size * 0.3);
  }
  controls.maxDistance = pose.maxDistance;
  return pose;
}

/**
 * 把当前放大倍数应用到已构建的天体节点（仅改 scale / 重建环几何体，不重建球几何体）。
 * 中心天体 def.size 未变，其 scale 也随之保持；仅次级天体变大。
 */
function applyExaggerationToNodes(nodes, factor) {
  for (const n of nodes) {
    const s = n.def.size;
    if (n.mesh) n.mesh.scale.setScalar(s);
    if (n.atmosphere) n.atmosphere.scale.setScalar((s + 0.1) / s);
    if (n.ring) {
      const inner = n.def.ring.innerRadius ?? s * (n.def.ring.innerScale ?? 1.24);
      const outer = n.def.ring.outerRadius ?? s * (n.def.ring.outerScale ?? 2.27);
      n.ring.geometry.dispose();
      n.ring.geometry = new THREE.RingGeometry(inner, outer, 64);
    }
    if (n.model && n._baseScale) n.model.scale.setScalar(n._baseScale * factor);
  }
}

/**
 * 统一的场景启动器。
 * system = {
 *   id, label, hasSun, background, camera, timeScale, scale,
 *   sun:{texture,intensity}, bodies:[...], asteroids:[...]
 * }
 */

// HYG / Gaia 等星表在本地邻域（太阳附近）完整度最高、点最密，叠加混合后会在
// 太阳周围糊出一团过曝亮斑。按各点到太阳场景坐标的距离(kpc)做平滑亮度衰减：
// 近处大幅压暗、远处保持原样。只改亮度不改位置，不影响任何几何 / 定位 / 深链。
function dimStarfieldNearSun(col, pos) {
  const sx = SUN_GALACTIC_POS[0], sy = SUN_GALACTIC_POS[1], sz = SUN_GALACTIC_POS[2];
  const NEAR = 1.0, FAR = 5.0, MIN = 0.4; // kpc；NEAR 内压到 MIN，FAR 外不衰减
  const out = new Float32Array(col.length);
  for (let i = 0; i < col.length; i += 3) {
    const dx = pos[i] - sx, dy = pos[i + 1] - sy, dz = pos[i + 2] - sz;
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let w = 1;
    if (r < NEAR) w = MIN;
    else if (r < FAR) w = MIN + (1 - MIN) * ((r - NEAR) / (FAR - NEAR));
    out[i] = col[i] * w; out[i + 1] = col[i + 1] * w; out[i + 2] = col[i + 2] * w;
  }
  return out;
}

export function start(system) {
  // 全天星空双视角的运行时状态：'globe'（球外天球仪）/ 'inside'（球心转头）。
  // 其余页面保持 'normal'。所有 globe 专属分支都走 globeView()，切档时改
  // viewMode 即可，不改动 system.globe 常量，也不会污染单星座页。
  let viewMode = system.globe ? 'globe' : (system.celestial ? 'inside' : 'normal');
  const globeView = () => viewMode === 'globe' && !!system.globe;
  const insideView = () => viewMode === 'inside';
  // 全天星空的「当前视野聚焦星座」：只改本页相机与高亮，绝不换页。
  let focusedConstellation = null;
  let constelFocusPrev = null;
  let globeShell = null, globeRim = null;

  // 当前页面在宇宙层级树里的位置。导航条、滚轮「上浮 / 下钻」边界全部从这里取，
  // 不再依赖每个 system 各自硬编码的 parentSystem / zoomOutTo / childSystem。
  const currentNodeId = resolveCurrentId();

  // ---------- 天体级直达外链：?body=<ID> / #<ID> ----------
  // 打开链接即聚焦该天体、显示信息卡，并让镜头跟着它继续公转，不需要再点菜单。
  // ID 可以是全局短名（earth）、跨页消歧名（jupiter:jupiter）或中文名（地球）。
  const deepParams = new URLSearchParams(location.search);
  const rawBody = deepParams.get('body') || deepParams.get('focus') || location.hash.slice(1);
  const deepBody = resolveBody(rawBody);
  if (deepParams.get('embed') === '1') document.body.classList.add('embed');
  // 链接给错页面时自动纠正（/solar?body=europa → /jupiter?body=europa），
  // lang / embed / scale 等参数原样透传。
  if (deepBody && deepBody.page !== currentPageFile()) {
    location.replace(bodyHref(deepBody.key, carryParams(['body', 'focus'])));
    return;
  }

  // 安全网：无太阳的子系统里，没有 parent 的天体就是中心天体，不该带公转轨道。
  // （REAL 里地球/木星等都存着绕日轨道，漏写 noOrbit 会让整个系统飞出画面。）
  for (const def of system.bodies) {
    if (!system.hasSun && !system.barycentric && !def.parent && def.orbit) {
      console.warn(`[start] ${def.id} 是子系统中心天体却带有轨道，已忽略；如需保留请显式配置`);
      delete def.orbit;
    }
  }

  applyScale(system);

  // ---------- 基础三件套 ----------
  // 远裁剪面必须随系统尺度变化：不规则卫星轨道可达上万场景单位，
  // 固定 20000 的 far 会让"+不规则卫星"取景档下整屏天体被裁掉。
  let farthestOrbit = 0;
  for (const b of system.bodies) if (b.orbit?.a) farthestOrbit = Math.max(farthestOrbit, b.orbit.a);
  const homeDistRaw =
    (frameRadius(system, system.camera?.frameTo ?? 'auto') / Math.tan((45 * DEG) / 2)) *
    (system.camera?.fitMargin ?? 1.25);
  const farPlane = Math.max(20000, (farthestOrbit + homeDistRaw) * 3);

  const scene = new THREE.Scene();
  // 全天星空用更宽的视场，一眼能看到多座星座；其余页面保持 45° 不变。
  const camera = new THREE.PerspectiveCamera(
    system.camera?.fov ?? 45, window.innerWidth / window.innerHeight, farPlane * 1e-5, farPlane
  );

  const homeTarget = system.camera?.target ?? [0, 0, 0];

  // 对数深度缓冲：近裁剪面远小于 far 时避免 z-fighting
  const renderer = new THREE.WebGL1Renderer({ logarithmicDepthBuffer: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  // ⚠️ canvas 必须相对视口 (0,0) 定位，不能待在 body 的 normal flow 里：
  // body 有 padding-left: var(--rail-w)=236px（首页左导航占位），static 的 canvas
  // 会被推到 x=236，但相机投影 / 标签投影 / 射线拾取全部按窗口 (0,0) 算——
  // 于是真实球体画在屏幕 x+236，名字锚点却写在 x，恒差一个 rail 宽度，
  // 这正是「亮点永远贴不到球体上」的根因。改 fixed left/top:0 后三者坐标统一。
  Object.assign(renderer.domElement.style, {
    position: 'fixed', left: '0', top: '0', zIndex: '1',
  });
  document.body.appendChild(renderer.domElement);
  // 3D 页面不需要页面级滚动（菜单 / 比例尺 / 地图抽屉都是 fixed），
  // 关掉可避免个别平台把 canvas 溢出算成滚动条，滚轮也能全部交给相机。
  document.body.style.overflow = 'hidden';
  // 彗尾是点云，点大小要按画布高度与 fov 换算成像素；窗口变化时必须重算
  updateCometViewport(camera, window.innerHeight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.75;
  controls.screenSpacePanning = false;

  // 滚轮缩到系统边界会问「回上层？」。用户选「停留当前视野」后，不能再把
  // 相机钉死在 controls.maxDistance——否则继续滚动完全无效，只能切到
  // 「全部卫星」视角换一个更远的初始机位（用户实际反馈的问题）。
  // 取消一次 = 本次外滚不再提示，并把外边界逐级放宽到远裁剪面内；
  // 用户往回滚到基准距离的 85% 以内才恢复提示。
  let zoomOutStay = false;
  let zoomOutBaseMax = controls.maxDistance;
  const zoomOutHardMax = farPlane * 0.9;
  function resetZoomOutStay(base = controls.maxDistance) {
    zoomOutStay = false;
    zoomOutBaseMax = base;
  }
  function extendZoomOutCeiling(first = false) {
    const target = Math.min(
      zoomOutHardMax,
      Math.max(controls.maxDistance, zoomOutBaseMax) * (first ? 2.2 : 1.6),
    );
    if (target > controls.maxDistance * 1.01) {
      controls.maxDistance = target;
      if (!TIERS) {
        camera.far = Math.max(camera.far, target * 2);
        camera.updateProjectionMatrix();
      }
    }
    zoomOutStay = true;
  }

  // 天球视角：相机固定在球心，只能「转头」看不同方向（OrbitControls 的
  // rotate 是绕 target 转相机，会把相机移出球心，所以整个禁掉，用下面的
  // 独立拖拽直接改视线方向 target）。
  let skyDrag = null;
  // 单星座页（lockCamera）始终锁球心；全天星空则两个视角共用这套转头拖拽，
  // 但只有切到「球心视角」时才接管指针，球外天球仪仍交给 OrbitControls。
  if (system.lockCamera || system.globe) {
    // 初始档位：单星座页锁球心（禁 OrbitControls）；全天星空默认球外天球仪，
    // 交给 OrbitControls；切到球心视角时由 applyView() 再禁用。
    controls.enabled = !system.lockCamera;
    const R = system.celestial.radius;
    const dom = renderer.domElement;
    let dragging = false, lastX = 0, lastY = 0, moved = 0;
    let vx = 0, vy = 0;   // 惯性角速度（弧度/帧）

    // 转动视线。THREE.Spherical: theta 绕 +Y 从 +Z 转向 +X，phi 从 +Y 往下。
    // 相机在原点朝 target 看：theta 增大 → 天空向屏幕右移；phi 增大 → 天空上移。
    // 所以「抓住天空拖」= 向右拖加 theta、向下拖减 phi（两者同向跟手）。
    const turn = (dTheta, dPhi) => {
      const sph = new THREE.Spherical().setFromVector3(controls.target.clone().normalize());
      sph.theta += dTheta;
      // 离极点留 7° 余量：贴近 ±Y 时 lookAt 的默认 up 会突然翻转画面。
      sph.phi = Math.max(0.12, Math.min(Math.PI - 0.12, sph.phi + dPhi));
      controls.target.setFromSpherical(sph).multiplyScalar(R);
    };
    // 灵敏度按当前 fov 与画布高度自适应：拖一屏约转 1.5 个视场角。
    // 旧的固定 0.004 rad/px 在 50° fov 下拖 100px 就转 23°，星座一拖就飞出去。
    const speed = () => (camera.fov * Math.PI / 180) / Math.max(400, window.innerHeight) * 1.5;

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !insideView()) return;
      dragging = true; moved = 0;
      lastX = e.clientX; lastY = e.clientY;
      vx = vy = 0;
      dom.setPointerCapture?.(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!dragging || !insideView()) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved < 4) return;   // 死区：点星点时先别转，避免信息卡误触
      const dt = dx * speed(), dp = -dy * speed();
      turn(dt, dp);
      vx = dt; vy = dp;
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      dom.releasePointerCapture?.(e.pointerId);
    };
    dom.addEventListener('pointerup', endDrag);
    dom.addEventListener('pointercancel', endDrag);
    // 触控板双指缩放也禁掉：视角跨度固定，转动即可看完整幅图案。
    dom.addEventListener('wheel', (e) => { if (insideView()) e.preventDefault(); }, { passive: false });

    skyDrag = {
      stop() { vx = vy = 0; },
      inertia() {
        if (dragging || (Math.abs(vx) < 1e-5 && Math.abs(vy) < 1e-5)) return;
        turn(vx, vy);
        vx *= 0.92; vy *= 0.92;   // 松手后缓慢停下，与其他页的 damping 手感一致
      },
    };
  }

  // ---------- 取景范围（多视角）----------
  // 一颗行星的内层卫星与远距不规则卫星轨道可相差上百倍，同屏必然顾此失彼。
  // system.views 定义若干"框到哪一层"的预设，GUI 下拉切换。
  const views = system.views ?? [];
  fitCamera(system, camera, controls, system.camera?.frameTo ?? 'auto');
  resetZoomOutStay(controls.maxDistance);
  let homePosition = camera.position.toArray();

  // ---------- 后处理 ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const outlinePass = new OutlinePass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    scene,
    camera
  );
  outlinePass.edgeStrength = 3;
  outlinePass.edgeGlow = 1;
  outlinePass.visibleEdgeColor.set(0xffffff);
  outlinePass.hiddenEdgeColor.set(0x190a05);
  composer.addPass(outlinePass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight), 1, 0.4, 0.85
  );
  bloomPass.threshold = 1;
  bloomPass.radius = 0.9;
  composer.addPass(bloomPass);

  // 星际跃迁：真实 3D 星场飞驰层，叠加在当前场景上（非跃迁时整层隐藏）。
  // 传入 scene/camera，星点在相机本地空间沿视线从远向近掠过，近大远小由透视给出。
  // 传入 controls：跨页下钻的飞行过渡需要插值它的 target，飞行期间临时接管相机。
  const warp = createWarp(scene, camera, controls);

  // 跨页入场隧道由 warp-boot.js 随 HTML 同步铺好（掩盖 JS 加载期）；
  // 这里在首帧渲染完成后调用 warpArrive() 收尾，见 animate() 的 _warpFirstFrame。

  // ---------- 光照 ----------
  scene.add(new THREE.AmbientLight(0x222222, 6));

  let sunMesh = null;
  let sunMat = null;
  if (system.hasSun) {
    const sunConf = system.sun ?? {};
    sunMat = new THREE.MeshStandardMaterial({
      emissive: 0xfff88f,
      emissiveMap: new THREE.TextureLoader().load(sunConf.texture),
      emissiveIntensity: sunConf.intensity ?? 1.9,
    });
    sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(system.scale?.sunUnits ?? 18, 32, 20),
      sunMat
    );
    sunMesh.userData.bodyId = 'sun';
    scene.add(sunMesh);

    const pointLight = new THREE.PointLight(0xfdffd3, 1200, 400, 1.4);
    pointLight.castShadow = true;
    pointLight.shadow.mapSize.width = 1024;
    pointLight.shadow.mapSize.height = 1024;
    scene.add(pointLight);
  } else {
    const dir = new THREE.DirectionalLight(0xffffff, 2.6);
    dir.position.set(1, 0.45, 0.9).multiplyScalar(200);
    dir.castShadow = false; // 默认阴影相机仅 ±5，行星尺度下会出现接缝伪影
    scene.add(dir);
    const fill = new THREE.DirectionalLight(0x8899bb, 0.5);
    fill.position.set(-1, -0.3, -0.6).multiplyScalar(200);
    scene.add(fill);
  }

  if (system.background) {
    scene.background = new THREE.CubeTextureLoader().load(system.background);
  }

  // ---------- 构建天体 ----------
  const nodes = [];
  const byId = new Map();
  // 多层恒星系统的惯性系子框架：见下方 build 与 animate 里的说明。
  const inertialChildren = [];
  const _frameVec = new THREE.Vector3();
  const deepSkyShowcases = new Map();  // id → 放大展示物（默认隐藏，聚焦时显示）
  const starPortraits = new Map();     // id → 恒星近景球（默认隐藏，镜头贴近才显示）
  // 银盘尺度的背景对象：聚焦深空天体特写时要整体藏掉，否则近距离下
  // sizeAttenuation 会把每个恒星点放大成满屏彩色圆斑。
  let galaxyField = null;
  // 可观测宇宙视界球光边的缓存引用（getObjectByName 只查一次，呼吸动画每帧用）
  let universeRim = null, universeRim2 = false;
  let galaxyGlow = null;
  let portrait = null;
  const distantGalaxyObjs = [];
  // 银河系：所有恒星点 + 锚点天体挂在一个 group 下，整体缓慢自转（聚焦时冻结）
  const galaxyGroup = system.galaxy ? new THREE.Group() : null;
  if (galaxyGroup) scene.add(galaxyGroup);
  for (const def of system.bodies) {
    const node = createBody(def);
    // 彗星：彗发作为子节点挂在核上；两条尾巴必须挂到 scene 根——
    // 尾巴要在**世界坐标**里始终背离太阳，挂在随轨道面倾斜/旋转的 plane 下无法定向。
    if (def.comet && node.mesh) {
      node.comet = createCometParts(def, node.mesh);
      // 彗发与尾巴都挂 scene 根：前者要用绝对场景单位，后者要在世界坐标里背离太阳
      scene.add(node.comet.coma);
      scene.add(node.comet.coma2);
      scene.add(node.comet.ion);
      scene.add(node.comet.dust);
    }
    if (def.parent && byId.has(def.parent)) {
      if (def.inertialParent) {
        // 层级恒星系统：父层的 group/plane 带着 Ω / i / ω 旋转。若把子层
        // group 直接挂到父 anchor，子层的轨道要素会被父层旋转一起带偏，
        // 三合 / 四合星的层级几何就画错了。改挂到一个不旋转的惯性 frame：
        // frame 每帧只跟随父质心的世界坐标，子层自己的 Ω / i / ω 仍在
        // 同一个全局天球参考系里施加。
        const frame = new THREE.Group();
        (galaxyGroup || scene).add(frame);
        frame.add(node.group);
        node.childFrame = frame;
        node.parentId = def.parent;
        inertialChildren.push(node);   // 展开器按父先于子的顺序生成
      } else {
        byId.get(def.parent).anchor.add(node.group);
      }
    } else {
      (galaxyGroup || scene).add(node.group);
    }
    // 银河系里的天体用 galaxyPos（千秒差距）定位，而非公转轨道
    if (def.galaxyPos && system.galaxy) {
      const k = system.galaxy.scaleKpc ?? 1;
      node.group.position.set(def.galaxyPos[0] * k, def.galaxyPos[1] * k, def.galaxyPos[2] * k);
    }
    // 星座天球视角：位置是真实 J2000 方向在天球上的投影，不是物理距离。
    if (def.celestialPos && system.celestial) {
      node.group.position.set(def.celestialPos[0], def.celestialPos[1], def.celestialPos[2]);
    }
    // 恒星锚点：核自发光（提亮以触发 bloom）+ 加法混合光晕
    if (def.star && node.mesh) {
      if (def.noStarGlow) {
        // 行星 / 恒星系统（system 类，如「太阳系」）在宇宙层级里绝不该发光成
        // 一颗恒星亮点——否则 cosmos.html?node=milkyway 等上层页会冒出带「太阳系」
        // 标签的亮黄白点。这里只保留一个暗淡、去饱和的小锚点 + 可点击热区，
        // 不挂加法光晕、不触发 bloom、不加恒星球体。身份靠标签与信息卡表达。
        const c = new THREE.Color(def.color ?? 0x9aa6b8)
          .multiplyScalar(def.barycenter ? 0.18 : 0.26);
        node.mesh.material = new THREE.MeshBasicMaterial({ color: c });
        node.mesh.material.toneMapped = false;
        // 可观测宇宙页的 9 座下级结构：核心仍是暗点，但罩一圈按各自主题色
        // 上色的低强度光晕，让「这是哪里、能点进去哪座」一眼可辨。
        // 尺寸克制（~1-2 场景单位）+ opacity 0.5，不回到 22 颗叠成白球的旧病。
        if (def.navHalo && !def.barycenter) {
          const h = makeStarHalo(def.navHalo.color, def.navHalo.size);
          h.material.opacity = 0.5;
          node.group.add(h);
          node.navHalo = h;
        }
        // 质心连球壳描边都去掉：纯暗色小点靠标签/热区定位，彻底不像天体。
        if (def.barycenter) node.mesh.material.wireframe = true;
      } else {
        // 真实恒星 / 星系：核自发光（提亮以触发 bloom）+ 加法混合光晕
        const boost = def.starBoost ?? 1.6;
        const c = new THREE.Color(def.color ?? 0xffffff).multiplyScalar(boost);
        node.mesh.material = new THREE.MeshBasicMaterial({ color: c });
        node.mesh.material.toneMapped = false;
        node.halo = makeStarHalo(def.color ?? 0xffffff, def.glowSize ?? (def.fixedSize ?? 1) * 6);
        node.halo.userData.bodyId = def.id;
        // 聚星成员 / 白矮星等与主星共用 J2000 坐标：多片加法混合光晕叠在同一点
        // 会烧成一团白斑。这里只压亮度，不挪动坐标（坐标准确性是硬约束）。
        if (def.haloOpacity != null) node.halo.material.opacity = def.haloOpacity;
        node.group.add(node.halo);
      }
      // 宇宙层级页的成员只有 1~4px，直接点几乎点不中。挂一个全透明的
      // 拾取精灵当热区：画面上看不见，但鼠标仍能选中，点的视觉尺寸不被撑大。
      if (def.pickSize) {
        const pick = makeStarHalo(def.color ?? 0xffffff, def.pickSize);
        // 关键：AdditiveBlending 在 premultipliedAlpha 下用 gl.ONE/gl.ONE，
        // 会**忽略 opacity**，光设 opacity=0 照样画出一块纯白圆盘，再被 bloom
        // 放大成几百像素的光斑。colorWrite=false 才真正不写颜色缓冲：
        // 画面完全不可见、bloom 也看不到它，但对象仍在 Raycaster 的目标里。
        pick.material.colorWrite = false;
        pick.material.opacity = 0;
        pick.visible = false;
        pick.userData.bodyId = def.id;
        node.group.add(pick);
        node.pick = pick;
      }
    }
    // 深空天体：挂一个默认隐藏的"放大展示物"，只有聚焦到它时才显示。
    // 银河系尺度上它仍然只是那个 0.07 的点，不会把星系画面撑满。
    if (def.deepSky) {
      node.deepSky = true;
      const showcase = makeDeepSkyShowcase(def);
      node.group.add(showcase);
      deepSkyShowcases.set(def.id, showcase);
    }
    // 太阳系以外的普通恒星：远景仍是上面那个 0.07 的点；镜头真正靠近时，
    // 才在同一世界坐标浮出一颗「类太阳」球体（光球贴图 + 色球 / 日冕）。
    // 星云 / 星团 / 黑洞走各自的 deepSky 展示物，不重复挂球。
    // radiusSun 是硬门槛：cosmos.html 的星系锚点同样带 star:true（为了复用
    // 自发光点材质），但它们是星系不是恒星，绝不能放大成一颗球。
    if (def.star && !def.deepSky && Number.isFinite(def.radiusSun)) {
      const p = createStarPortrait(def);
      node.group.add(p.group);
      starPortraits.set(def.id, { ...p, def, node });
    }
    nodes.push(node);
    byId.set(def.id, node);
  }

  // 天球经纬网：赤纬圈 + 赤经圈，极淡。仅作转头时的空间参照——
  // 球心视角没有视差，没有参照物时星图看起来像一张平移的贴纸。
  if (system.celestialGrid?.length) {
    const pts = [];
    for (const [a, b] of system.celestialGrid) pts.push(...a, ...b);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const grid = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: 0x7d93c4, transparent: true, opacity: 0.14,
      toneMapped: false, depthWrite: false,
    }));
    grid.frustumCulled = false;
    grid.name = 'celestial:grid';
    scene.add(grid);
  }

  // 天球仪球壳（globe）：半径略小于星点球，不透明深蓝 + 写深度。
  // 作用有二：① 给出球体实体轮廓，让"星空"看起来是一个可转的 3D 球；
  // ② 遮住背面星点/连线/网格（它们的深度 > 前表面），转到哪看到哪半球。
  // 星点在 R、连线 R*0.999、网格 R*1.004 都在壳外，正面照常可见。
  if (system.globe) {
    const R = system.globe.radius;
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.994, 96, 64),
      new THREE.MeshBasicMaterial({
        color: system.globe.shellColor ?? 0x0a1430,
        toneMapped: false,
      })
    );
    shell.name = 'globe:shell';
    globeShell = shell;
    scene.add(shell);
    // 边缘辉光：BackSide 球壳只在球的"外圈"露出，制造柔和的天球轮廓光。
    // 用加法混合、低于 bloom 阈值的亮度，避免烧成白边。
    const rim = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.008, 96, 64),
      new THREE.ShaderMaterial({
        uniforms: { glowColor: { value: new THREE.Color(0x3f6fc4) } },
        vertexShader: `varying vec3 vN; varying vec3 vV;
          void main(){ vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position,1.0);
            vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 glowColor; varying vec3 vN; varying vec3 vV;
          void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
            gl_FragColor = vec4(glowColor * f, f * 0.55); }`,
        transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.FrontSide, toneMapped: false,
      })
    );
    rim.name = 'globe:rim';
    globeRim = rim;
    scene.add(rim);
  }

  // 黄道网格：相对赤道倾斜 23.44°，暖金色区别于赤道的冷蓝，强化球体立体感。
  if (system.eclipticGrid?.length) {
    const pts = [];
    for (const [a, b] of system.eclipticGrid) pts.push(...a, ...b);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const ecl = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: 0xe0b868, transparent: true, opacity: 0.42,
      toneMapped: false, depthWrite: false,
    }));
    ecl.frustumCulled = false;
    ecl.name = 'globe:ecliptic';
    scene.add(ecl);
  }

  // 星座天球连线：Stellarium 传统星图的 HIP 边对，已由工厂转成天球上的
  // 世界坐标点对。不做物理轨道线：这是星图约定，纯几何、不参与拾取/bloom。
  let constellationLines = null;
  let constellationFaint = null;
  let focusLineOverlay = null, focusPointOverlay = null;
  let focusRegionMesh = null, focusArcGroup = null, focusStarOverlay = null;
  if (system.lineSegments?.length) {
    const pts = [];
    for (const [a, b] of system.lineSegments) pts.push(...a, ...b);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x8fa8d8, transparent: true, opacity: 0.55,
      toneMapped: false, depthWrite: false,
    });
    constellationLines = new THREE.LineSegments(geo, mat);
    constellationLines.frustumCulled = false;
    constellationLines.name = 'constellation:lines';
    scene.add(constellationLines);
  }
  // 同星座的暗星：只画点、不标名、不可拾取，避免几十个标签糊成一片。
  if (system.faintStars?.count) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(system.faintStars.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(system.faintStars.colors, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({
      size: 1.5, sizeAttenuation: false, vertexColors: true,
      transparent: true, opacity: 0.55, depthWrite: false,
      toneMapped: false, fog: false,
    }));
    pts.frustumCulled = false;
    pts.name = 'constellation:faint';
    scene.add(pts);
    constellationFaint = pts;
  }

  // 背景点云：银河系用专用旋臂生成器；上级层级（星系群 / 超星系团 / 宇宙网）
  // 用通用的纤维－结点生成器，并把可点击锚点作为亮结点喂进去。
  // 深空点云（OpenNGC 等）：渲染后留作可点击拾取目标；refreshTargets 也需引用，故提到外层作用域
  let deepSkyCloud = null;
  let catalogClouds = [];
  let twoMrsCloud = null;
  const deepClouds = [];
  if (system.galaxy) {
    galaxyField = system.galaxy.kind
      ? buildCosmosField(system.galaxy)
      : buildMilkyWayHaze(system.galaxy, system.galaxy.scaleKpc ?? 1);
    (galaxyGroup || scene).add(galaxyField);
    // 天体目录星场：按 src/data/catalogs.js 注册表加载所有启用的 starfield 目录
    // （当前 HYG；OpenNGC / Gaia 预留）。坐标全部来自 src/coord/galactic.js 唯一真源，
    // 与银河系形态辉光同源同尺度（银心原点、kpc），作为真实恒星填满银盘。
    // 深空点云（OpenNGC 等）：渲染后留作可点击拾取目标（deepSkyCloud 在外层作用域声明）
    if (galaxyGroup && system.galaxy.catalogs) {
      // 仅「银河系本地星场页」渲染天体目录点云（HYG 恒星形成区恒星 + OpenNGC
      // 深空）。上层 cosmos 层级页（宇宙网 / 超星系团 / 星系团 / 本星系群 / 星系
      // 肖像 / 恒星系统）一律跳过：那些页面的 galaxyGroup 是宇宙纤维场 / 形态辉光，
      // 把「太阳系周边恒星球」塞进去尺度错乱。标记见各 system.galaxy.catalogs。
      for (const cat of Object.values(CATALOGS)) {
        if (!cat.enabled || !cat.data || cat.data.count <= 0) continue;
        const catGeo = new THREE.BufferGeometry();
        catGeo.setAttribute('position', new THREE.Float32BufferAttribute(cat.data.pos, 3));
        if (cat.kind === 'starfield') {
          // 本地邻域（太阳附近）HYG/Gaia 点最密，叠加混合易过曝：按到太阳距离平滑压暗。
          const dimCol = dimStarfieldNearSun(cat.data.col, cat.data.pos);
          catGeo.setAttribute('color', new THREE.Float32BufferAttribute(dimCol, 3));
          const catMat = new THREE.PointsMaterial({
            size: 0.8, sizeAttenuation: false, vertexColors: true,
            transparent: true, opacity: 0.8, depthWrite: false,
            blending: THREE.NormalBlending, toneMapped: false, fog: false,
          });
          const catPoints = new THREE.Points(catGeo, catMat);
          catPoints.frustumCulled = false;
          catPoints.name = 'catalog:' + (cat.label || 'starfield');
          catPoints.userData.baseOpacity = 0.8;
          catalogClouds.push(catPoints);
          galaxyGroup.add(catPoints);
        } else if (cat.kind === 'deepsky') {
          // 深空天体（星云/星团/星系）：按类型着色的点云，环绕太阳按壳层摆放。
          // 不做逐体网格（~1.4 万颗会爆 draw call），点云 + 射线按索引命中弹信息卡。
          catGeo.setAttribute('color', new THREE.Float32BufferAttribute(cat.data.col, 3));
          const catMat = new THREE.PointsMaterial({
            size: 1.4, sizeAttenuation: false, vertexColors: true,
            transparent: true, opacity: 0.92, depthWrite: false,
            blending: THREE.NormalBlending, toneMapped: false, fog: false,
          });
          const catPoints = new THREE.Points(catGeo, catMat);
          catPoints.frustumCulled = false;
          catPoints.name = 'catalog:' + (cat.label || 'deepsky');
          catPoints.userData.isDeepSky = true;
          catPoints.userData.catalog = cat;
          catPoints.userData.baseOpacity = 0.92;
          catalogClouds.push(catPoints);
          galaxyGroup.add(catPoints);
          deepSkyCloud = catPoints;
        }
      }
    }
    // 2MRS Table 3 全量成员星系点云：只取「本页 18 个真实成员群」各自的
    // 成员星系，用与锚点相同的中心 / 归一化比例摆放。这不是太阳周边恒星球，
    // 也不是以中心为球心的球壳——每颗点都是实测银道坐标 + 所属群实测距离，
    // 因此自然聚成若干真实方向上的团块。
    if (system.galaxy.twoMrs) {
      // 1.1 MB 的 Table 3 全量数据按需加载：只有需要它的上层结构页才下载，
      // 不让 solar.html / galaxy.html 等页面白背这个体积。
      import('./data/2mrs.js').then(({
        TWO_MRS_MEMBER_POS, TWO_MRS_MEMBER_V, TWO_MRS_MEMBER_GROUP,
        TWO_MRS_MEMBER_COUNT,
      }) => {
        const { center, groupIdx, scale } = system.galaxy.twoMrs;
        const wanted = new Set(groupIdx);
        const hit = [];
        for (let i = 0; i < TWO_MRS_MEMBER_COUNT; i++) {
          if (wanted.has(TWO_MRS_MEMBER_GROUP[i])) hit.push(i);
        }
        // 局部体积很大时等距抽稀，避免上千个点把导航锚点盖住
        const step = Math.max(1, Math.ceil(hit.length / 6000));
        const keep = [];
        for (let i = 0; i < hit.length; i += step) keep.push(hit[i]);
        if (!keep.length) return;
        const posArr = new Float32Array(keep.length * 3);
        const colArr = new Float32Array(keep.length * 3);
        for (let k = 0; k < keep.length; k++) {
          const i = keep[k], j = i * 3;
          posArr[k * 3] = (TWO_MRS_MEMBER_POS[j] - center[0]) * scale;
          posArr[k * 3 + 1] = (TWO_MRS_MEMBER_POS[j + 1] - center[1]) * scale;
          posArr[k * 3 + 2] = (TWO_MRS_MEMBER_POS[j + 2] - center[2]) * scale;
          // 视向速度越大 → 越远越暖，只作微弱的真实物理量区分
          const q = Math.min(1, TWO_MRS_MEMBER_V[i] / 16000);
          colArr[k * 3] = 0.44 + 0.40 * q;
          colArr[k * 3 + 1] = 0.64 + 0.12 * q;
          colArr[k * 3 + 2] = 0.92 - 0.30 * q;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        const mat = new THREE.PointsMaterial({
          size: 1.05, sizeAttenuation: false, vertexColors: true,
          transparent: true, opacity: 0.55, depthWrite: false,
          blending: THREE.NormalBlending, toneMapped: false, fog: false,
        });
        twoMrsCloud = new THREE.Points(geo, mat);
        twoMrsCloud.frustumCulled = false;
        twoMrsCloud.name = '2mrs:member-galaxies';
        twoMrsCloud.userData.baseOpacity = 0.55;
        twoMrsCloud.visible = structCloudVisible();
        (galaxyGroup || scene).add(twoMrsCloud);
      }).catch(() => { /* 点云只是背景层，加载失败不影响导航与信息卡 */ });
    }
    // 深度星表点云：CF4 / 2M++ / HCBG GRB / Gaia GCNS。
    // 各源全量数据按源拆成独立分包，只有本页声明要用的源才动态下载；每颗点
    // 都是实测天球坐标 + 实测距离模数 / 红移 / 视差，不是程序生成的装饰点。
    // cosmos 页按「结构真实中心 + 本层跨度」取局部体积并归一化；galaxy 页的
    // GCNS 本来就是银心原点 kpc 坐标，直接用（native），再交给按档淡入逻辑。
    if (system.galaxy.deepClouds?.length) {
      import('./data/deep/registry.js').then(({ DEEP_LOADERS, DEEP_SOURCES }) => {
        for (const cfg of system.galaxy.deepClouds) {
          const loader = DEEP_LOADERS[cfg.id];
          const def = DEEP_SOURCES[cfg.id];
          if (!loader || !def) continue;
          loader().then((mod) => {
            const { POS, AUX, COUNT } = mod;
            const center = cfg.center ?? [0, 0, 0];
            const scale = cfg.scale ?? 1;
            const r2 = (cfg.maxKpc ?? Infinity) ** 2;
            const hit = [];
            for (let i = 0; i < COUNT; i++) {
              const j = i * 3;
              if (!cfg.native) {
                const dx = POS[j] - center[0], dy = POS[j + 1] - center[1], dz = POS[j + 2] - center[2];
                if (dx * dx + dy * dy + dz * dz > r2) continue;
              }
              hit.push(i);
            }
            // 数据全量入库，这里只等距抽稀控制 GPU 点数（不做「最近 N 个」，
            // 否则会围成球壳；等距抽样保留整体各向异性结构）。
            const step = Math.max(1, Math.ceil(hit.length / (cfg.maxPoints ?? 4000)));
            const keep = [];
            for (let i = 0; i < hit.length; i += step) keep.push(hit[i]);
            if (!keep.length) return;
            const posArr = new Float32Array(keep.length * 3);
            const colArr = new Float32Array(keep.length * 3);
            const base = new THREE.Color(def.color);
            const stride = def.auxStride ?? 1;
            for (let k = 0; k < keep.length; k++) {
              const i = keep[k], j = i * 3;
              posArr[k * 3] = (POS[j] - (cfg.native ? 0 : center[0])) * scale;
              posArr[k * 3 + 1] = (POS[j + 1] - (cfg.native ? 0 : center[1])) * scale;
              posArr[k * 3 + 2] = (POS[j + 2] - (cfg.native ? 0 : center[2])) * scale;
              // 用真实物理量（DM / Vcmb / Plx / z）做微弱冷暖区分，只是让层次可读
              const q = AUX && AUX.length
                ? Math.min(1, Math.abs(AUX[i * stride]) / (def.auxMax ?? 1))
                : 0.5;
              colArr[k * 3] = Math.min(1, base.r * (0.72 + 0.42 * q));
              colArr[k * 3 + 1] = Math.min(1, base.g * (0.82 + 0.20 * q));
              colArr[k * 3 + 2] = Math.min(1, base.b * (1.0 - 0.18 * q));
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
            const op = cfg.opacity ?? 0.6;
            const mat = new THREE.PointsMaterial({
              size: cfg.size ?? 1.05, sizeAttenuation: false, vertexColors: true,
              transparent: true, opacity: op, depthWrite: false,
              blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
            });
            const cloud = new THREE.Points(geo, mat);
            cloud.frustumCulled = false;
            cloud.name = `deep:${cfg.id}`;
            cloud.userData.baseOpacity = op;
            // 宇宙层级页的深度星表云属结构背景层，按当前档位裁剪可见性；
            // 银河系本地页的 native 目录云交给 updateCatalogCloudFade 按档淡入。
            if (system.galaxy?.kind) cloud.visible = structCloudVisible();
            (galaxyGroup || scene).add(cloud);
            deepClouds.push(cloud);
            // 银河系本地页：与 HYG / OpenNGC 一样按比例尺淡入，总览档别盖住旋臂
            if (cfg.native) catalogClouds.push(cloud);
          }).catch(() => { /* 背景点云加载失败不影响导航 */ });
        }
      }).catch(() => { /* 注册表加载失败不影响导航 */ });
    }
    // 银盘柔光是盘状星系专属；宇宙网加一层大椭圆辉光只会糊掉黑洞洞的空洞
    if (system.galaxy.glow !== false) {
      galaxyGlow = makeGalaxyGlow(system.galaxy.diskRadiusKpc ?? 15);
      (galaxyGroup || scene).add(galaxyGlow);
    }
    // 星系自己的页面：画出它自己的形态（高倾角尘环 / 絮状多臂 / 不规则棒…）。
    // 上级视野里它仍只是一个点 —— 这里不画，那里才画，才不会夸大尺度。
    if (system.galaxy.portrait) {
      portrait = buildGalaxyPortrait(system.galaxy.portrait);
      if (portrait) (galaxyGroup || scene).add(portrait.group);
    }
  }

  // ---------- 远景星空：与相机同心、方向固定的天球星点 ----------
  // 银盘点云是「盘内恒星」：镜头贴到某颗恒星再把视线转向盘外时，45° 视锥里
  // 可能一颗都不剩，画面整片变黑（实测拖拽 94° 后可见天体 8→2）。这层球壳
  // 代表更远、方向固定的星空：任何视角都有星点，转镜头时按方向切换，仍是
  // 三维透视，而不是一张贴在屏幕上的静态背景图。
  //
  // 这层装饰星壳半径固定 120，只适合本地页（太阳系 / 银河系）的尺度。宇宙
  // 层级页（galaxy.kind 存在：宇宙 / 超星系团 / 星系团 / 本星系群 / 星系）
  // 的结构本身就以「结构中心为原点、本层跨度归一化」排布在 ±17 单位的结构
  // 坐标空间，半径 120 的星壳既不在结构坐标空间内、也和真实结构尺度错乱，
  // 会在画面上叠出一层和真实网状结构无关的球壳——正是被反复投诉的「球体」。
  // 宇宙层级页不创建它。
  let skyPoints = null;
  if ((system.scaleTiers || system.starfield) && !system.galaxy?.kind) {
    const N = 2400;
    const skyRng = mulberry32(20261110);
    const skyPos = new Float32Array(N * 3);
    const skyCol = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = skyRng() * 2 - 1;
      const phi = skyRng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const R = 120;                  // 落在 camera.far = 200 之内
      skyPos[i * 3] = R * s * Math.cos(phi);
      skyPos[i * 3 + 1] = R * u;
      skyPos[i * 3 + 2] = R * s * Math.sin(phi);
      const b = 0.30 + skyRng() * 0.48;
      skyCol[i * 3] = b * (0.86 + skyRng() * 0.14);
      skyCol[i * 3 + 1] = b * (0.90 + skyRng() * 0.10);
      skyCol[i * 3 + 2] = b;
    }
    const skyGeo = new THREE.BufferGeometry();
    skyGeo.setAttribute('position', new THREE.Float32BufferAttribute(skyPos, 3));
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyCol, 3));
    skyPoints = new THREE.Points(skyGeo, new THREE.PointsMaterial({
      size: 1.3, sizeAttenuation: false, vertexColors: true,
      transparent: true, opacity: 0.85, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    }));
    skyPoints.frustumCulled = false;
    scene.add(skyPoints);
  }

  // 远景星系（背景点缀，静态不随银盘自转，纯视觉、不可交互）
  if (system.otherGalaxies?.length) {
    for (const og of system.otherGalaxies) {
      const dg = makeDistantGalaxy(og);
      scene.add(dg);
      distantGalaxyObjs.push(dg);
    }
  }

  // 太阳的世界坐标：彗尾要背离它。总览里太阳就在原点；无太阳的系统退回光照方向。
  const sunPos = new THREE.Vector3(...(system.camera?.target ?? [0, 0, 0]));

  // ---------- 小行星带 ----------
  const asteroids = [];
  for (const belt of system.asteroids ?? []) {
    const loader = new GLTFLoader();
    loader.load(
      belt.path,
      (gltf) => {
        gltf.scene.traverse((child) => {
          if (!child.isMesh) return;
          const per = Math.max(1, Math.round(belt.count / 12));
          for (let i = 0; i < per; i++) {
            const a = child.clone();
            const r = THREE.MathUtils.randFloat(belt.min, belt.max);
            const ang = Math.random() * Math.PI * 2;
            a.position.set(r * Math.cos(ang), THREE.MathUtils.randFloat(-3, 3), r * Math.sin(ang));
            a.scale.setScalar(THREE.MathUtils.randFloat(0.8, 1.2));
            scene.add(a);
            asteroids.push(a);
          }
        });
      },
      undefined,
      (err) => console.error('小行星加载失败:', belt.path, err)
    );
  }

  // ---------- 控制面板 ----------
  const settings = {
    timeScale: system.timeScale ?? 1, // 天 / 秒
    sunIntensity: system.sun?.intensity ?? 1.9,
    followMotion: true, // 选中天体后：时间继续走，镜头跟着目标一起公转
  };

  // 紧凑界面判定：竖屏窄屏或横屏手机，与 style.css 的断点保持一致。
  // 桌面也能手动折叠左侧栏，这里只决定「默认是否收起」。
  const compactUI = () => window.innerWidth <= 760 ||
    (window.innerHeight <= 520 && window.innerWidth <= 960);

  // ---------- 跟随镜头状态 ----------
  // follow 保存「相机相对选中天体的偏移」，而不是绝对相机坐标：天体每帧沿轨道
  // 移动，把偏移加到它当前的世界坐标上就是新相机位置，飞行途中也不会飞到空点。
  let follow = null;
  const followBadge = document.createElement('div');
  followBadge.id = 'followBadge';
  followBadge.style.display = 'none';
  document.body.appendChild(followBadge);

  const gui = new dat.GUI({ autoPlace: false });
  // 移动端默认收起控制面板：手机上右上角那一大块会盖住大半个屏幕
  if (compactUI()) { try { gui.close(); } catch (_) {} }
  const guiContainer = document.getElementById('gui-container');
  if (guiContainer) guiContainer.appendChild(gui.domElement);
  // 双星周期可以从 2.87 天到 467 年，固定 200 天/秒的上限会让长周期系统
  // 几分钟都走不完一圈。上限按系统自身倍率的 8 倍放宽，仍保留 200 的地板。
  const timeCtrl = gui.add(settings, 'timeScale', 0, system.timeScaleMax ?? 200).name(t('timeScale'));
  gui.add(settings, 'followMotion').name(t('followMotion')).onChange(() => {
    refreshPause();
    if (follow && selected) {
      updateFollowBadge(selected);
      const box = document.getElementById('planetInfo');
      if (box && box.style.display !== 'none') showInfo(selected);
    }
  });
  // dat.GUI 自带 "Close Controls / Open Controls"：清空 DOM 原文，
  // 视觉文案全部交给 CSS 伪元素（按 html[lang] 切换）。它在展开/收起时会
  // 重写文本，所以用 observer 持续清空，避免英文混进中文界面或读屏内容。
  const guiClose = gui.domElement.querySelector('.close-button');
  if (guiClose) {
    guiClose.classList.add('localized');
    const clearGuiText = () => { if (guiClose.textContent.trim()) guiClose.textContent = ''; };
    clearGuiText();
    new MutationObserver(clearGuiText).observe(guiClose, {
      childList: true, characterData: true, subtree: true,
    });
  }

  // ---------- 视觉放大（仅放大天体尺寸，轨道比例不变）----------
  // 默认 1 = 物理推导尺寸（严谨模式）。调大可让原本不足 1 像素的小卫星清晰可见。
  // 中心天体（无轨道者）不参与放大，避免高倍率下膨胀到吞掉自家卫星轨道。
  settings.bodyExaggeration = system.scale?.bodyExaggeration ?? 1;
  gui.add(settings, 'bodyExaggeration', 1, 15, 0.5)
    .name(t('bodyExaggeration'))
    .onChange((v) => {
      setBodyExaggeration(system, v);
      applyExaggerationToNodes(nodes, v);
      setCurrentExaggeration(v);
    });

  // 彗尾强度：彗星只在接近太阳时才活动，长周期彗星在远日点要"等很久"才亮起来。
  // 这个滑块只放大尾巴的长度与亮度，不改变活动规律（仍严格按 1/r² 随日心距变化）。
  if (system.bodies.some((b) => b.comet)) {
    settings.tailGain = 1;
    gui.add(settings, 'tailGain', 0.5, 3, 0.1).name(t('tailGain'));
  }

  // 左下角「视觉放大 ×N（比例不变）」角标已按需求彻底移除：
  // 它既挡视野又对理解 3D 画面没有帮助，放大倍数仍可在右上角控制面板里看到。
  if (views.length > 1) {
    const labels = views.map((v) => viewName(v.label));
    // 默认选中与 camera.frameTo 对应的那一档（views[0] 不一定就是默认视角）；
    // 支持 ?view=<id> 直接指定初始档位（截图 / 嵌入 iframe 时想停在某个范围）
    const want = new URLSearchParams(location.search).get('view');
    // body 直达时忽略 view：applyView 会把 selected 清空并开始飞行，
    // 覆盖掉下面刚做好的天体聚焦。聚焦本身已经把相机放到该天体旁，无需再取景。
    const byUrl = want && !deepBody ? views.findIndex((v) => v.id === want) : -1;
    const defId = byUrl >= 0 ? byUrl
      : views.findIndex((v) => v.frameTo === (system.camera?.frameTo ?? 'auto'));
    settings.view = labels[Math.max(0, defId)];
    // applyView 依赖后面才声明的 flyPos/flyTarget，放到下一轮再飞，避免 TDZ
    if (byUrl >= 0) setTimeout(() => applyView(byUrl), 0);
    gui.add(settings, 'view', labels).name(t('viewRange')).onChange((label) => {
      const i = labels.indexOf(label);
      if (i >= 0) applyView(i);
    });
  }
  if (system.hasSun) {
    gui.add(settings, 'sunIntensity', 1, 10).name(t('sunIntensity')).onChange((v) => {
      sunMat.emissiveIntensity = v;
    });
  }

  // ---------- 拾取与信息卡 ----------
  const raycaster = new THREE.Raycaster();
  // 深空点云是点云，需放宽 Points 射线阈值（场景单位=kpc，0.6 即约 0.6 kpc 内可命中）
  raycaster.params.Points.threshold = 0.6;
  const mouse = new THREE.Vector2();
  let raycastTargets = [];
  function refreshTargets() {
    raycastTargets = [];
    for (const n of nodes) {
      // 深空天体在银河系尺度上只是一个点：刻意不参与 3D 拾取，
      // 入口统一放在左侧菜单（用户点的就是菜单），也避免误点/描边干扰
      if (n.deepSky) continue;
      if (n.mesh) raycastTargets.push(n.mesh);
      if (n.atmosphere) raycastTargets.push(n.atmosphere);
      if (n.ring) raycastTargets.push(n.ring);
      // 彗核只有几个像素，靠彗发提供可点击的面积；尾巴不参与拾取，
      // 否则巨大的锥体会挡住后面天体的点击，且描边效果会很怪
      if (n.comet) raycastTargets.push(n.comet.coma);
      if (n.halo) raycastTargets.push(n.halo);
      if (n.pick) raycastTargets.push(n.pick);   // 宇宙层级页的透明点击热区
      if (n.model) n.model.traverse((c) => { if (c.isMesh) raycastTargets.push(c); });
    }
    if (sunMesh) raycastTargets.push(sunMesh);
    if (deepSkyCloud) raycastTargets.push(deepSkyCloud); // 深空点云：射线按 point index 命中
  }
  refreshTargets();
  setTimeout(refreshTargets, 1500); // glb 异步加载完成后再刷新

  const infoById = new Map();
  for (const def of system.bodies) infoById.set(def.id, def);
  // 太阳不在 system.bodies 里（单独建的 sunMesh），但也要纳入"可点选/可聚焦"清单
  if (system.hasSun) {
    infoById.set('sun', { id: 'sun', name: '太阳', size: system.scale?.sunUnits ?? 18 });
  }

  // 矮行星 id 集合：用于左侧菜单的类型着色（避免逐个解析 info 文本）
  const DWARF = new Set(['ceres', 'pluto', 'haumea', 'makemake', 'eris']);
  function bodyType(b) {
    if (b.barycenter) return 'barycenter';
    if (b.deepSky) {
      if (b.deepSky.kind === 'cluster') return 'cluster';
      if (b.deepSky.kind === 'blackhole') return 'blackhole';
      return 'nebula';
    }
    if (b.comet) return 'comet';
    if (b.navGroup === '系外行星系统') return 'exoplanet';
    if (b.navGroup === '疏散星团') return 'opencluster';
    // 层级恒星系统成员的物理类别（白矮星 / 黑洞 / 环双星行星）。
    if (b.bodyKind === 'blackhole') return 'blackhole';
    if (b.bodyKind === 'whitedwarf') return 'pulsar';
    if (b.bodyKind === 'planet') return 'exoplanet';
    // 点天体按物理类别着色：脉冲星/白矮星、聚星成员、恒星级黑洞。
    // 它们仍带 star:true 复用自发光点材质，但菜单圆点与名字标签要能区分。
    if (b.pointOnly && b.pointKind === 'pulsar') return 'pulsar';
    if (b.pointOnly && b.pointKind === 'member') return 'member';
    if (b.pointOnly && b.pointKind === 'blackhole') return 'blackhole';
    if (b.barycenter) return 'barycenter';
    if (b.star) return 'star';
    if (b.parent) return 'moon';
    if (DWARF.has(b.id)) return 'dwarf';
    return 'planet';
  }

  // 取某天体的聚焦目标对象（mesh / glb 模型 / 彗发 / 太阳）
  function focusObjectOf(id) {
    if (system.hasSun && id === 'sun') return sunMesh;
    const n = byId.get(id);
    if (!n) return null;
    return n.mesh || n.model || (n.comet && n.comet.coma) || null;
  }

  // 左侧菜单选中高亮
  const navRows = new Map();
  const navGroups = new Map();   // 分组标题 → DOM，切档时整组为空就隐藏
  const labelRows = new Map();   // 天体名字标签：id → { el, line, node, w, h }
  let labelLayer = null;
  let leadLayer = null;          // 引线 SVG：与标签一一对应，画到天体真实屏幕点
  function highlightNav(id) {
    for (const [rid, row] of navRows) row.classList.toggle('active', rid === id);
    for (const [rid, row] of labelRows) {
      row.el.classList.toggle('active', rid === id);
      row.line.classList.toggle('active', rid === id);
    }
  }

  // ---------- 比例尺分档（仅银河系页启用）----------
  // 核心机制：世界坐标（真实相对位置）永远不动，相机距离按 10× 递减；
  // 同时把所有「示意尺寸」（锚点球、光晕、展示物）也按 10× 递减，
  // 于是占屏大小恒定，而天体间的角距离逐档放大 —— 大档看远处结构，
  // 小档近处恒星才一个个分离出来。背景点云始终保留，只把点大小钳成屏幕像素。
  const TIERS = system.scaleTiers ?? null;
  let currentTier = 0;
  const tierFocus = new THREE.Vector3(0, 0, 0);
  const tierCamDist = (i) =>
    (TIERS[i].radiusKpc / Math.tan((camera.fov * DEG) / 2)) * (system.camera?.fitMargin ?? 1.25);

  // 所有示意尺寸随档位同比缩小；当前激活的展示物额外放大一点，便于在背景里辨认
  function applyTierScale(i) {
    if (!TIERS) return;
    // 严格 10^-i 会让占屏恒定，但全景档的深空点本来就只有 0.33% 屏高，
    // 到小档仍是 3px 的针尖，等于「什么都看不见」。用 0.8 次幂让它逐档
    // 缓慢变大（占屏 ∝ 10^0.2i，第 4 档约 6 倍），既看得清又绝不会膨胀成大球。
    const f = Math.pow(10, -i * 0.8);
    // 银河系的恒星锚点例外：严格 10^-i 同比缩小 = 占屏尺寸恒定。上面那个
    // 0.8 次幂会让点逐档膨胀（第 5 档约 6 倍），1 万光年档里挤在太阳附近的
    // 十几个恒星光晕就会叠成一团白斑。锚点在任何档位都该只是「一个点」，
    // 真正的球面交给 star-portrait 在 1 光年内单独显形。
    const fPoint = Math.pow(10, -i);
    for (const [, node] of byId) {
      const k = (node.def?.star && node.def?.fixedSize) ? fPoint : f;
      if (node.mesh) node.mesh.scale.setScalar((node.def?.size ?? 0.07) * k);
      if (node.halo) node.halo.scale.setScalar((node.def?.glowSize ?? 0.4) * k);
      if (node.pick) node.pick.scale.setScalar((node.def?.pickSize ?? 0.6) * k);
    }
    for (const [, sc] of deepSkyShowcases) {
      // 聚焦时只略放大（1.6×）便于辨认，不再 3× 铺满；移动端再收 0.7×，
      // 否则星云 sprite 在窄屏里占比过大（这正是之前「星云还是过大」的主因之一）。
      const boost = (sc.visible ? 2.2 : 1) * (compactUI() ? 0.7 : 1);
      sc.scale.setScalar((sc.userData.baseScale ?? 1) * f * boost);
      sc.traverse((o) => { if (o.isPoints) o.material.size = 0.035 * f * boost; });
    }
  }

  // 每档只显示「距离尺度匹配」的天体：太远的在画面外，太近的与太阳重合。
  // 窗口刻意留重叠，切档时天体渐次出现/退场，不会整屏跳变。
  function updateTierVisibility(i, spanOverride = null) {
    if (!TIERS) return;
    // 跟随态一律交给 updateBackdropVisibility() 的**视锥**判定：不再按「到焦点
    // 的距离 <= 视野跨度」裁天体。三维空间里 1 光年视野同样能看见 100 光年外
    // 的天体，距离窗口正是「小尺度只剩一个孤点」的根因。
    if (follow) return;
    const span = spanOverride ?? TIERS[i].spanLy;
    const visibleGroups = new Set();
    const forceId = selected?.id ?? null;
    // 宇宙层级页（universe/supercluster/cluster/group/galaxy，有 galaxy.kind）
    // 的所有天体——导航锚点、2MRS 真实成员、深空成员——全部在结构坐标空间
    // （±17 单位）里排布，是「宇宙地图上的点」而非该尺度下的真实天体。内档
    // （视野远小于结构跨度）时相机贴进几光年，这些球体会以巨大尺寸穿视图，
    // 正是「拉尼亚球体一直往下显示」的根因。因此内档整体隐藏所有天体
    // （除被选中的），只留通用星场背景。全景档则全部显示。
    // 银河系/太阳系等本地页无 galaxy.kind，structScoped 恒为 true，行为不变。
    const structScoped = structCloudVisible(i);
    for (const [sid, node] of byId) {
      let show;
      if (!structScoped) {
        // 宇宙层级页内档：结构点云隐藏，但锚点天体是「宇宙地图上的导航标记」，
        // 必须始终可见（暗淡小点），否则自由视角切到内档后视野里一个天体都没有。
        // 被选中的天体同样放行。
        show = sid === forceId || !!node.def?.navAnchor;
      } else {
        const dLy = node.def?.dLy;
        // 下限取视野的 0.5%：比这更近的天体在该档里必然与太阳/彼此重合，
        // 显示出来只会误导（例如 10 万光年档列出 4 光年的比邻星）。
        // 点天体不设**距离上限**：空间是三维的，1 光年视野里照样看得见
        // 100 光年乃至 16 万光年外的天体，按「离焦点多远」裁掉它们正是
        // 「背景只剩孤零零一个点」的根因。3D 可见性仍由视锥判定收口。
        const pointOnly = node.def?.pointOnly === true;
        show = sid === forceId
          || dLy == null
          || dLy === 0
          || (dLy >= span * 0.005 && (pointOnly || dLy <= span * 1.5));
      }
      if (node.group) node.group.visible = show;
      const row = navRows.get(sid);
      if (row) {
        row.style.display = show ? '' : 'none';
        if (show && row.dataset.group) visibleGroups.add(row.dataset.group);
      }
    }
    for (const [name, el] of navGroups) {
      el.style.display = visibleGroups.has(name) ? '' : 'none';
    }
  }

  // 分类目录点云（HYG/OpenNGC）本质是「以太阳为原点的邻域星表」，若在全景档全亮，
  // 会盖过银河系结构、让本页看起来像「太阳系周边」而非「银河系」。这里按比例尺分档
  // 淡出：总览档(0)完全隐藏，越放大到本地邻域档位越清晰——既让本页一眼是银河，
  // 又保留真实星表作为缩放下钻细节。
  function updateCatalogCloudFade(i) {
    if (!catalogClouds.length) return;
    const FADE = [0.0, 0.3, 0.55, 0.75, 0.9, 1.0];
    const f = FADE[Math.min(i, FADE.length - 1)] ?? 1.0;
    for (const c of catalogClouds) {
      const base = c.userData.baseOpacity ?? 0.85;
      c.material.opacity = base * f;
      c.visible = f > 0.01;
    }
  }

  // 结构背景层（宇宙网 / 拉尼亚流域 / 星系团 / 可观测宇宙视界球）的可见性：
  // 这些点云按整层跨度（±base）铺开，只在「视野至少覆盖结构跨度一半」的
  // 全景档显示。一旦缩到内档（视野远小于结构跨度），它们就退化成尺度错乱
  // 的零散星点「穿视图」——可观测宇宙视界球壳以固定屏幕尺寸把整屏包住，
  // 拉尼亚流域也一直挂到更小的档位。内档只留通用星场背景与可点击锚点。
  // 银河系本地星场页（无 galaxy.kind，走 buildMilkyWayHaze）不在此列。
  function structCloudVisible(tierIdx = currentTier) {
    if (!system.galaxy?.kind || !TIERS) return true;
    const structSpan = TIERS[0].spanLy;
    return TIERS[tierIdx].spanLy >= structSpan * 0.5;
  }

  // 基于**当前实际相机距离**判断结构层是否显示，供每帧的 updateBackdropVisibility
  // 使用。为什么不能直接用 structCloudVisible(currentTier)：架构有两条缩放路径——
  // 自由视角切档走 applyTier（currentTier 正确），但**跟随态连续缩放**走
  // continuousZoom + flyFocusTo，不经过 applyTier，currentTier 永远停在切档前的
  // 值，structCloudVisible 会恒返回 true，结构天体与结构点云一直按视锥挂屏，
  // 正是「拉尼亚球体一直往下显示」的根因。
  //
  // 为什么用**场景单位**的相机距离、而不是 focusDistanceLy()：UNITS_PER_LY
  // （1/3261.56）是本地/太阳系尺度的换算，给恒星半径用；宇宙层级页的结构是
  // 归一化到 ±17 场景单位的，整个拉尼亚凯亚（真实数亿光年）被压进 34 个单位。
  // 用本地换算把相机距离折算成"光年"再去比 TIERS[0].spanLy（真实宇宙跨度，
  // 数亿光年），量级差好几个数量级，会恒为 false——连全景档都判成结构不可见。
  //
  // 数学等价性：makeTiers 里 spanLy 与 radiusKpc 都按 10^-i 缩放，所以
  // structCloudVisible 的阈值「spanLy >= structSpan×0.5」（只放行 tier0）
  // 等价于相机距离「dUnits >= tierCamDist(0)×0.5」。用场景单位比较，自由视角
  // 切档与跟随态连续缩放都走同一套档位数学，飞行过渡中也按当前真实距离裁剪。
  function structScopeActive() {
    if (!system.galaxy?.kind || !TIERS) return true;
    const dUnits = camera.position.distanceTo(controls.target);
    return dUnits >= tierCamDist(0) * 0.5;
  }

  function applyTier(i, opts = {}) {
    if (!TIERS) return;
    i = Math.max(0, Math.min(TIERS.length - 1, i));
    currentTier = i;
    const dist = tierCamDist(i);
    if (opts.focus) tierFocus.copy(opts.focus);
    else if (i === 0) tierFocus.set(0, 0, 0);
    else {
      // 焦点必须取「太阳此刻的真实世界坐标」：galaxyGroup 在全景档会缓慢自转，
      // 直接用静态 sunPos 会差出几十光年，在小档（视野仅几光年）里天体全跑出画面。
      scene.updateMatrixWorld(true);
      // 银河系档聚焦太阳，宇宙各层聚焦该层的「观察原点」子节点（我们所在的链）。
      const focusNode = byId.get(system.tierFocusId ?? 'sun');
      if (focusNode?.group) focusNode.group.getWorldPosition(tierFocus);
      else tierFocus.set(...(system.sunPos ?? [0, 0, 0]));
    }
    // 跟随中切档（滚轮跨 10×）：焦点必须是目标天体「此刻」的位置，
    // 不能用静态观察原点，否则镜头会被甩回太阳附近。
    if (follow) {
      scene.updateMatrixWorld(true);
      follow.object.getWorldPosition(tierFocus);
    }
    // 未跟随时保留小档冻结；跟随中时间照常推进，镜头会一直咬住目标。
    refreshPause();

    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() === 0) dir.set(0, 0.62, 1);
    dir.normalize();
    const dest = tierFocus.clone().add(dir.multiplyScalar(dist));
    if (opts.instant) {
      controls.target.copy(tierFocus);
      camera.position.copy(dest);
      camera.lookAt(tierFocus);
      flying = false;
    } else {
      flyPos.copy(dest);
      flyTarget.copy(tierFocus);
      flying = true;
      isMoving = false;
      isZoomingOut = false;
    }

    // 每档独立 near/far。renderer 已开 logarithmicDepthBuffer，近到 1e-7 也不 z-fighting。
    camera.near = Math.max(1e-7, TIERS[i].radiusKpc * 1e-4);
    camera.far = 200;
    camera.updateProjectionMatrix();
    controls.minDistance = dist * 0.08;   // 允许一路缩到 base/10，跨满 10× 才切内档
    controls.maxDistance = dist * 2.0;    // 往外退到 2× 即到顶切外档（zoomOutTo 约定）
    // 默认每次滚轮只缩 0.95 倍，跨 10× 要滚 ~45 格，手感太钝。
    controls.zoomSpeed = 2.5;   // 每格 0.95^2.5 ≈ 0.88：内滚约 15 格、外滚约 5 格

    applyTierScale(i);
    updateTierVisibility(i);
    updateCatalogCloudFade(i);
    updateScaleBarUI(i);

    // 背景层永不隐藏：小档把银盘点云切成固定 1.6px 的屏幕空间星点，
    // 既不随相机贴近膨胀成 bokeh 球，又能一直看到银河系的星光。
    if (galaxyField) {
      // 背景点云可能是单 Points（银盘/普通宇宙网）或一个 Group
      // （可观测宇宙：主点云 + 独立的星点视界球壳 + 半透明边界球）。
      // 遍历其中所有 Points，跳过标记为 shell 的视界球壳——它用固定屏幕尺寸，
      // 不能切回透视，否则离相机远的壳点会缩成看不见。
      const wantAtten = i === 0;
      const baseSize = system.galaxy?.pointSize ?? 0.2;
      galaxyField.traverse((o) => {
        if (!o.isPoints) return;
        if (o.userData.shell) return;
        const m = o.material;
        if (m.sizeAttenuation !== wantAtten) {
          m.sizeAttenuation = wantAtten;
          m.needsUpdate = true;
        }
        m.size = wantAtten ? baseSize : 1.6;
      });
    }
    // 结构背景层按自身跨度裁剪可见性：只在全景档显示，内档整体隐藏，
    // 避免宇宙网 / 拉尼亚流域 / 可观测宇宙视界球在更小尺度「穿视图」。
    if (system.galaxy?.kind) {
      const showStruct = structCloudVisible(i);
      if (galaxyField) galaxyField.visible = showStruct;
      if (twoMrsCloud) twoMrsCloud.visible = showStruct;
      for (const c of deepClouds) c.visible = showStruct;
    }
    // 银盘整体柔光是 15 kpc 尺度的东西，小档只会糊满屏；点云本身仍保留。
    if (galaxyGlow) galaxyGlow.visible = i === 0;
    // 星系肖像：盘面贴图只在前两档显示，再放大就只留恒星颗粒（贴图会糊成一片）；
    // 盘内点同样钳成屏幕空间像素，避免近距离膨胀成彩色光斑。
    if (portrait) {
      const atten = i === 0;
      const R = portrait.config.radius;
      const sizes = [R * 0.0055, R * 0.010];
      const fixed = [1.6, 2.4];
      portrait.diskPointLayers.forEach((layer, k) => {
        const m = layer.material;
        if (m.sizeAttenuation !== atten) { m.sizeAttenuation = atten; m.needsUpdate = true; }
        m.size = atten ? sizes[k] : fixed[k];
      });
      portrait.disc.visible = i <= 1;
      portrait.disc.material.opacity = i === 0 ? 1 : 0.42;
    }
    // 大小麦哲伦云在 5~6 万光年外，只有全景档该看见；否则 10 光年视野的
    // 角落会挂着一颗几万光年外的模糊光斑，破坏尺度感。
    for (const dg of distantGalaxyObjs) dg.visible = i === 0;
  }

  // 一键跃迁到目标档位：播放径向光条，在强度峰值（画面最模糊）那一帧
  // 执行真实的切档。用户看到的是「穿越 → 清晰落定」，而非瞬间跳变或
  // 对着一个不动的小点慢慢放大。跃迁进行中忽略新的切档请求，避免叠加。
  function warpToTier(next, extraOpts = {}) {
    next = Math.max(0, Math.min(TIERS ? TIERS.length - 1 : 0, next));
    if (warp.active || next === currentTier) return false;
    warp.start({
      duration: 5,
      onPeak: () => applyTier(next, { instant: true, ...extraOpts }),
    });
    return true;
  }

  // 深空天体的放大展示物：同一时刻只显示一个。背景与周围天体一概不隐藏，
  // 靠上面的屏幕空间尺寸钳制解决「近距离变成大白球」的问题。
  function setActiveShowcase(id) {
    for (const [sid, sc] of deepSkyShowcases) sc.visible = (sid === id);
    applyTierScale(currentTier);
  }

  // ---------- 恒星近景：真实半径 + 三维视锥背景 + 连续缩放 ----------
  // 球半径就是真实半径（R☉ = 7.3535e-8 光年），不再是 0.05 光年的示意封顶。
  // 于是「大尺度只能是点」「一帧最多一颗球」都由物理尺度自动成立。
  //
  // 关键修正：空间是三维的。相机贴在 9R 处时，几百光年外的天体**仍然在视锥里**，
  // 只要视线方向对得上就能当背景看到。旧实现按「到焦点的距离 <= 视野跨度」裁天体，
  // 把三维星空削成一个空壳，再靠「按邻居距离自动跳档」补背景，方向整个错了。
  // 现在背景靠四件事：视锥判定、按各自距离反算屏幕像素、自动挑背景方位、连续缩放。
  const _portraitWp = new THREE.Vector3();
  const _focusWp = new THREE.Vector3();
  const _bodyWp = new THREE.Vector3();
  const _portraitCandidates = [];
  /** 恒星特写态：{ defId, radiusLy, minLy, maxLy, backdrops, backdropIndex }。
   *  星云 / 星团等非恒星聚焦同样享受视锥背景，只是没有 9R 特写与方位轮换。 */
  let closeup = null;
  let lastVisibilitySpan = 0;  // 上次刷新比例尺文案时的视野跨度
  let lastNear = -1;
  let backdropCount = 0;       // 当前视锥内的天体数（含焦点本身）

  const _ndcCam = [0, 0, 0];
  const _ndcTarget = [0, 0, 0];
  const _ndcPoint = [0, 0, 0];
  const _ndcUp = [0, 1, 0];
  function viewAspect() {
    return Math.max(0.4, window.innerWidth / Math.max(1, window.innerHeight));
  }
  /** 世界坐标 → NDC。用 backdrop.js 的显式相机基，不依赖渲染前的矩阵刷新时序。 */
  function projectBody(wp) {
    _ndcCam[0] = camera.position.x; _ndcCam[1] = camera.position.y; _ndcCam[2] = camera.position.z;
    _ndcTarget[0] = controls.target.x; _ndcTarget[1] = controls.target.y; _ndcTarget[2] = controls.target.z;
    _ndcPoint[0] = wp.x; _ndcPoint[1] = wp.y; _ndcPoint[2] = wp.z;
    return projectToNdc(_ndcCam, _ndcTarget, _ndcUp, _ndcPoint,
      camera.fov, viewAspect(), 1.02);
  }

  /**
   * 跟随态的可见性 = 视锥，而不是「离焦点多远」。
   * 1 光年视野里照样看得见 100 / 550 光年外的天体；旋转镜头，入画的背景随之变化。
   */
  function updateBackdropVisibility() {
    // 自由视角也要按视锥刷新：退出跟随后，远处天体不会因为「档位距离窗口」
    // 被整体清空，星空始终是三维的；转镜头时入画集合随之变化。
    if (!TIERS) return 0;
    // 不再每帧强制全场景矩阵更新：下面每个 body 的 getWorldPosition 自带向上
    // 刷新其父链，composer.render() 渲染前也会统一更新一次。去掉这行可省掉每帧
    // 一次 O(全场景) 的矩阵重算（银河场有上千点），是真实 GPU 上的卡顿源。
    //
    // 宇宙层级页内档时所有天体整体隐藏（除选中/跟随）：导航锚点、2MRS 真实
    // 成员、深空成员全部在结构坐标空间（±17 单位）里排布，是「宇宙地图上的
    // 点」而非该尺度下的真实天体。内档相机贴进几光年视野时，这些球体会以巨大
    // 尺寸穿视图——此前这里只做纯视锥判定，每帧覆盖掉 updateTierVisibility
    // 的档位裁剪，且只门控 navAnchor/无距离天体，漏掉了有真实 dLy 的 2MRS
    // 成员（tier1 时仍 18 个可见），正是「拉尼亚球体一直往下显示」的根因。
    //
    // 更关键的是：结构是否可见必须用**当前实际视野跨度**（structScopeActive）
    // 而非档位索引。架构有两条缩放路径——自由视角切档走 applyTier（currentTier
    // 正确），但**跟随态连续缩放**走 continuousZoom + flyFocusTo，不经过
    // applyTier，currentTier 永远停在切档前的值，structCloudVisible(currentTier)
    // 会恒返回 true，结构天体与结构点云一直按视锥挂屏。改用实时跨度后，无论
    // 走哪条路径、飞行过渡中，都能按当前真实视野正确裁剪。
    // 非层级页（银河系/太阳系，无 galaxy.kind）structScoped 恒为 true，
    // 行为与纯视锥完全一致，不受影响。
    const forceId = selected?.id ?? null;
    const followId = follow?.id ?? null;
    const structScoped = system.galaxy?.kind ? structScopeActive() : true;
    let count = 0;
    for (const [id, node] of byId) {
      node.group.getWorldPosition(_bodyWp);
      const inFrame = projectBody(_bodyWp).inFrame;
      let show;
      if (id === forceId || id === followId) {
        // 选中/跟随的天体始终放行，只受视锥收口。
        show = inFrame;
      } else if (structScoped === false) {
        // 宇宙层级页内档：结构**点云**隐藏，但**锚点天体**是「宇宙地图上的
        // 导航标记」，必须始终可见（作为暗淡小点），否则放大后视野里一个天体
        // 都没有，正是用户反馈的「放大后没有天体」。锚点已去光晕、压低亮度，
        // 不会穿视图。只有结构点云（galaxyField/2MRS/深空云）才在内档隐藏。
        show = !!node.def?.navAnchor ? inFrame : false;
      } else {
        show = inFrame;
      }
      node.group.visible = show;
      if (show) count++;
      // 跟随态左侧菜单保留全部条目：拖视角时菜单不闪，且随时能点去别的天体。
      // 自由态仍沿用各档自己的菜单过滤，不在这里改写。
      if (follow) {
        const row = navRows.get(id);
        if (row) row.style.display = '';
      }
    }
    if (follow) for (const [, el] of navGroups) el.style.display = '';
    // 结构点云可见性同步：跟随态连续缩放不经过 applyTier，结构点云
    // （galaxyField / twoMrsCloud / deepClouds）的可见性此前只在 applyTier
    // 里设置，跟随态下永不更新，内档仍整层挂屏。这里每帧按实时跨度同步，
    // 与天体可见性基于同一判断，避免两层不同步。
    if (system.galaxy?.kind) {
      const showStruct = structScoped;
      if (galaxyField) galaxyField.visible = showStruct;
      if (twoMrsCloud) twoMrsCloud.visible = showStruct;
      for (const c of deepClouds) c.visible = showStruct;
    }
    backdropCount = count;
    return count;
  }

  /**
   * 所有锚点按**自身到相机的距离**反算世界尺寸，于是每颗都是恒定屏幕像素的点：
   * 近处的球由 star-portrait 接管，550 光年外的太阳也还是一枚清晰亮点，
   * 不会因为「统一按焦点距离缩放」被压成 1/550 像素而消失。
   */
  function applyFocusAnchorScale() {
    const H = Math.max(1, window.innerHeight);
    for (const [id, node] of byId) {
      node.group.getWorldPosition(_bodyWp);
      const D = camera.position.distanceTo(_bodyWp);
      const px = pointWorldSize(D, camera.fov, H, 1);
      // 太阳是大家最能认出来的方向锚：在背景里稍亮一点，心宿二特写时
      // 「远远看到太阳」不只是数据成立，画面里也找得到。
      const boost = (id === 'sun' && follow?.id !== 'sun') ? 1.7 : 1;
      if (node.mesh) node.mesh.scale.setScalar(Math.max(px * 1.5 * boost, 1e-18));
      if (node.halo) node.halo.scale.setScalar(Math.max(px * 7 * boost, 1e-18));
      if (node.pick) node.pick.scale.setScalar(Math.max(px * 20, 1e-18));
    }
  }

  /** 点天体没有球面可以贴脸看：最小取 1e-4 光年（约 6 AU），再近只剩浮点噪声。 */
  const POINT_MIN_LY = 1e-4;

  /** 连续缩放的光年上下限：恒星 9R 特写、点天体、普通跟随各用自己的一组。 */
  function zoomBounds() {
    return {
      minLy: closeup?.minLy ?? (selected?.pointOnly ? POINT_MIN_LY : 1e-9),
      maxLy: closeup?.maxLy ?? 1e5,
    };
  }

  /** 连续缩放的相机距离上下限（OrbitControls.update 会 clamp，必须同步放宽）。 */
  function setContinuousZoomRange() {
    if (!TIERS) return;
    const { minLy, maxLy } = zoomBounds();
    controls.minDistance = Math.max(1e-15, minLy * UNITS_PER_LY);
    controls.maxDistance = maxLy * UNITS_PER_LY * 1.3;
  }

  /** 相机到焦点（跟随目标）的距离，光年。 */
  function focusDistanceLy() {
    return camera.position.distanceTo(controls.target) / UNITS_PER_LY;
  }

  /** 用真实三维坐标算出若干「让最多远处天体入画」的视线方向。 */
  function buildBackdrops(def, obj) {
    scene.updateMatrixWorld(true);
    obj.getWorldPosition(_focusWp);
    const bodies = [];
    for (const [id, node] of byId) {
      if (id === def.id || !node.group) continue;
      node.group.getWorldPosition(_bodyWp);
      bodies.push({
        id,
        pos: [_bodyWp.x, _bodyWp.y, _bodyWp.z],
        // 太阳 / 银心是大家最认得出的方向锚，权重略高，让默认背景不是随机星点
        weight: (id === 'sun' || id === 'sagA') ? 2.4 : (node.def?.deepSky ? 1.6 : 1),
      });
    }
    return backdropOptions([_focusWp.x, _focusWp.y, _focusWp.z], bodies, {
      fovDeg: camera.fov, aspect: viewAspect(), limit: 6, coreId: 'sun',
    });
  }

  /** 视线方向 → 相机站位向量（站在背景群反方向，略微抬高视线，画面更有纵深）。 */
  function standDirection(b) {
    const v = new THREE.Vector3(-b[0], -b[1], -b[2]);
    if (v.lengthSq() < 1e-20) v.set(0, 0.42, 1);
    v.normalize();
    v.y += 0.16;
    return v.normalize();
  }

  /** 平滑飞到某个尺度：交给 updateFollow 的指数收敛，方向仍尊重用户拖拽。 */
  function flyFocusTo(ly) {
    if (!follow) return;
    const dUnits = Math.max(1e-15, ly * UNITS_PER_LY);
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-30) dir.set(0, 0.42, 1);
    follow.want.copy(dir.normalize().multiplyScalar(dUnits));
    isMoving = true;
  }

  // 「换个背景」按钮与方位轮换函数已移除：背景方位只在进入特写时于后台
  // 随机挑选一次，之后视角完全交给鼠标。旧实现每次点击都把相机强行摆回某个
  // 预设方位（camera.position / follow.offset / follow.want 全被覆写），用户拖出来的方向会被覆盖，
  // 观感上就是「视野被锁住」。

  function updateStarPortraits(dtSec) {
    // 注意：不能因为 starPortraits.size 为 0 就整体 return。拉尼亚凯亚等宇宙
    // 层级页没有恒星特写（starPortraits 为空），但每帧的可见性刷新
    // （updateBackdropVisibility / applyFocusAnchorScale / 近裁剪面 / 比例尺）
    // 必须照常执行——此前这里 `if (!starPortraits.size || !TIERS) return;`
    // 让这些页每帧完全跳过可见性刷新，结构天体/点云永远挂屏，正是
    // 「拉尼亚球体一直往下显示」的根因之一。恒星特写逻辑单独用条件包裹。
    if (!TIERS) return;
    if (starPortraits.size) {
      const dCamLy = focusDistanceLy();
      const span = effectiveSpanLy(dCamLy, camera.fov);
      _portraitCandidates.length = 0;
      for (const [id, p] of starPortraits) {
        if (!p.node.group.visible) {
          _portraitCandidates.push({ id, dLy: Infinity, radiusLy: 0, dUnits: Infinity, visible: false });
          continue;
        }
        p.node.group.getWorldPosition(_portraitWp);
        const dUnits = camera.position.distanceTo(_portraitWp);
        _portraitCandidates.push({
          id, dUnits,
          dLy: dUnits / UNITS_PER_LY,
          radiusLy: starRadiusLy(p.def.radiusSun),
          visible: true,
        });
      }
      const winner = selectStarPortrait(_portraitCandidates, span);
      for (const c of _portraitCandidates) {
        const p = starPortraits.get(c.id);
        if (c.id !== winner) { p.group.visible = false; continue; }
        const a = portraitOpacity(c.dLy, c.radiusLy);
        if (a < 0.01) { p.group.visible = false; continue; }
        p.group.visible = true;
        p.group.scale.setScalar(portraitRadius(p.def.radiusSun, c.dUnits, UNITS_PER_LY));
        p.sphere.material.opacity = a;
        p.sphere.rotation.y += dtSec * 0.05;   // 光球缓慢自转，特写里不至于死板
        // 加法混合下 opacity 不可靠，色球 / 日冕直接按可见阈值开关
        p.rim.visible = p.corona.visible = a > 0.15;
      }
    }

    // 跟随态与自由态都按视锥刷新背景与屏幕空间点尺寸：旋转视角会改变入画集合，
    // 退出跟随后天体也不会被「档位距离窗口」整体清空。
    // 这部分每帧必须执行，与是否有恒星特写无关。
    updateBackdropVisibility();
    applyFocusAnchorScale();
    // 近裁剪面跟着取景尺度走，而不是钉死在 1e-10：9R 特写时它是 1e-9 量级，
    // 回到宏观档位自动放大，far/near 比不再长期悬在 1e11，远景星点不会被深度精度吃掉。
    if (TIERS) {
      const dUnits = Math.max(1e-12, camera.position.distanceTo(controls.target));
      // near 必须跟着取景尺度走，不能钉死在 1e-9：比邻星 / 南门二这类小恒星的
      // 特写距离只有 1e-10~3e-11 单位，1e-9 的硬下限会把整颗球裁在近裁剪面之外
      // （JS 里 group.visible=true，画面上却根本看不到球）。renderer 已开
      // logarithmicDepthBuffer，near 取 1e-13 量级也不会损失背景深度精度。
      const near = Math.max(1e-13, dUnits * 0.01);
      if (Math.abs(near - lastNear) > near * 0.05) {
        camera.near = near;
        camera.far = 200;
        camera.updateProjectionMatrix();
        lastNear = near;
      }
    }
    // 比例尺文案按真实视野刷新（节流），不再驱动任何可见性 / 跳档逻辑。
    const span = effectiveSpanLy(focusDistanceLy(), camera.fov);
    if (!lastVisibilitySpan || Math.abs(span - lastVisibilitySpan) > lastVisibilitySpan * 0.03) {
      lastVisibilitySpan = span;
      updateScaleBarUI(currentTier, span);
      updateBackdropUI();
    }
  }

  /** 聚焦恒星（菜单 / 3D 拾取 / 外链 / hash 共用）：一次性把镜头放到 9×真实半径，
   *  让球从第一帧就显形，方位挑一个「远处天体落进画面」的方向。
   *  这里只是**取景动作**，不是常驻的「特写模式」：不再强跳最内档，也不再把
   *  近裁剪面 / 缩放范围钉死，之后视角完全交给鼠标，随时可拖、可缩、可退出。 */
  function setStarCloseup(def, obj) {
    if (!TIERS || !starPortraits.has(def.id)) return;
    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    const closeLy = closeupDistanceLy(def.radiusSun);
    const backdrops = buildBackdrops(def, obj);
    // 后台随机选一个背景方位，界面不暴露按钮、也不允许手动轮换。
    // 只在得分最高的前 3 个方位里随机：低分方位可能只入画 1~2 个天体，
    // 转过去就是一片黑，达不到「远处天体一直在星空里」的效果。
    const pool = Math.min(3, backdrops.length);
    const roll = backdrops.length > 1
      ? Math.floor(Math.random() * backdrops.length) % pool : 0;
    const backdropIndex = (backdrops[roll]?.ids?.length ?? 0) >= 4 ? roll : 0;
    const radiusU = starRadiusUnits(def.radiusSun);
    closeup = {
      defId: def.id,
      radiusLy: starRadiusLy(def.radiusSun),
      // 球退化成一个点的距离：超过它就没理由再把镜头锁在这颗星上（滚轮松绑用）。
      revealLy: revealDistanceLy(def.radiusSun),
      minLy: closeLy * 0.45,
      maxLy: 1e5,                  // 兜底：一路连续缩回 10 万光年才退出
      backdrops,
      backdropIndex,
    };

    const closeU = closeLy * UNITS_PER_LY;
    controls.enableZoom = false;  // 滚轮改由 continuousZoom 接管，避免双重 dolly
    setContinuousZoomRange();     // 统一的连续缩放范围，不为特写另设 clamp
    controls.minDistance = Math.max(controls.minDistance, radiusU * 1.25); // 不允许钻进球里
    lastNear = -1;                // 下一帧按当前取景距离重算近裁剪面

    const b = closeup.backdrops[closeup.backdropIndex]?.dir ?? [0, 0.42, 1];
    const want = standDirection(b).multiplyScalar(closeU);
    controls.target.copy(wp);
    camera.position.copy(wp).add(want);
    camera.lookAt(wp);
    if (follow) {
      follow.want.copy(want);
      follow.offset.copy(want);
      follow.lastPos.copy(wp);
    }
    lastVisibilitySpan = effectiveSpanLy(closeLy, camera.fov);
    updateBackdropVisibility();
    applyFocusAnchorScale();
    updateScaleBarUI(currentTier, lastVisibilitySpan);
    updateBackdropUI();
  }

  // （setPointFocus 已移除：点击统一只做「定位」，不再按距离自动切档；见 selectBody）

  // 选中并飞向某个天体（菜单点击 / 3D 拾取共用）
  // 统一策略：点击 = 在「当前尺度」下把镜头对准该天体的位置（定位），不切档、不自动进近照。
  // 近照（恒星 9R 球面特写 / 太阳系·聚星系统下钻）改为信息卡里的按钮按需进入（见 showInfo）。
  function selectBody(id, opts = {}) {
    const def = infoById.get(id);
    const obj = focusObjectOf(id);
    if (!def || !obj) return;
    selected = def;
    // 全天页点了一颗不属于当前聚焦星座的亮星：退出星座聚焦，避免高亮错位。
    if (system.id === ALL_SKY_ID && focusedConstellation
        && def.constellationId !== focusedConstellation) clearConstellationFocus();
    if (TIERS) closeup = null;   // 换天体时清掉上一颗的特写态；点击只做定位，不自动进近照
    setActiveShowcase(id);
    highlightNav(id);
    // 星座页的天体不是孤立点：点选立刻给出归属信息（无需等跟随飞行落地）。
    if (TIERS || system.celestial) showInfo(def);

    // 真正的相机定位放到跃迁峰值帧执行：光条拉到最亮、画面最模糊时切过去，
    // 用户看到「跃迁 → 清晰落定在该天体」，而不是镜头平移或瞬间跳变。
    const land = () => {
      if (system.celestial && def.celestialPos) {
        // 天球视角：相机永远在球心 / 球外，点星只转视线，绝不飞进天球内部
        // （focusOn 那套公转页跟随会把星座图案拆散）。
        if (globeView()) {
          const dir = new THREE.Vector3(...def.celestialPos).normalize();
          controls.target.set(0, 0, 0);
          camera.position.copy(dir.multiplyScalar(camera.position.length()));
          camera.lookAt(controls.target);
        } else {
          skyDrag?.stop();
          camera.position.set(0, 0, 0);
          controls.target.set(...def.celestialPos);
          camera.lookAt(controls.target);
        }
        return;
      }
      if (TIERS) {
        const wp = new THREE.Vector3();
        obj.getWorldPosition(wp);
        // 定位：保持当前档位（尺度不变），仅把焦点移到该天体 —— 仍身处银河系，只是看清楚它在哪
        beginFollow(def, obj, null, 'keep');
        applyTier(currentTier, { instant: true, focus: wp });
      } else {
        focusOn(def, obj);
      }
    };
    // 点击天体只是定位、并未真正进入下一层，不播跃迁动画：直接定位。
    // 只有进入下一层（navigateWithWarp）才走跃迁 / 飞行过渡。
    land();
  }

  // 进入某座星座：只在「非全天页」的信息卡里使用——那是换到单座天球视角。
  // 点击属于主动导航，不弹跨层确认；语言随当前界面带过去。
  function goConstellation(id) {
    if (!id || !CONSTEL_BY_ID.has(id)) return;
    navigateWithWarp(`cosmos.html?node=${encodeURIComponent(id)}${isEnglishLang() ? '&lang=en' : ''}`);
  }

  // ---------- 全天星空：在当前天球上聚焦某座星座（不换页） ----------
  // 用户要的是「左边的星座列表 = 当前这片天空的索引」：点它把镜头转到
  // 该座方向、压暗其它星图、只高亮这一座的连线与成员星。旧的平面单座页
  // 仍可通过信息卡按钮进入，但左栏/球面标签不再触发换页。
  function disposeFocusObject(obj) {
    if (!obj) return;
    scene.remove(obj);
    obj.traverse?.((n) => {
      n.geometry?.dispose();
      const m = n.material;
      if (Array.isArray(m)) m.forEach((one) => one.dispose());
      else m?.dispose();
    });
  }

  // 星座身份卡：把「这是谁」直接写在画面上，而不是让用户从 88 个名字里猜。
  // 内容全部来自同一份 HYG + Stellarium 数据，不编造神话故事。
  function ensureConstellationCard() {
    let card = document.getElementById('constelCard');
    if (card) return card;
    card = document.createElement('div');
    card.id = 'constelCard';
    card.innerHTML = '<div class="cc-kicker"></div><div class="cc-name"></div>'
      + '<div class="cc-latin"></div><div class="cc-row"><span class="cc-key cc-hero-key"></span>'
      + '<span class="cc-val cc-heroes"></span></div>'
      + '<div class="cc-row"><span class="cc-key cc-season-key"></span>'
      + '<span class="cc-val cc-season"></span></div>'
      + '<div class="cc-row"><span class="cc-key cc-scale-key"></span>'
      + '<span class="cc-val cc-scale"></span></div>'
      + '<div class="cc-note"></div><button class="cc-exit"></button>';
    document.body.appendChild(card);
    card.querySelector('.cc-exit').addEventListener('click', () => clearConstellationFocus());
    return card;
  }
  function fillConstellationCard(id) {
    const card = ensureConstellationCard();
    const c = CONSTEL_BY_ID.get(id);
    const meta = id && system.constelFocus?.[id];
    if (!c || !meta) { card.classList.remove('show'); return; }
    const en = isEnglishLang();
    const p = meta.profile;
    const q = (sel) => card.querySelector(sel);
    q('.cc-kicker').textContent = en ? 'CONSTELLATION IDENTITY' : '星座身份';
    q('.cc-name').textContent = en ? c.en : c.zh;
    q('.cc-latin').textContent = en ? c.zh : `${c.en} · ${c.abbr}`;
    q('.cc-hero-key').textContent = en ? 'Key stars' : '招牌亮星';
    const heroNames = p.heroes.slice(0, 3).map((h) => en ? h.en : h.zh).join(' · ');
    q('.cc-heroes').textContent = p.heroes.length > 3
      ? `${heroNames}${en ? ' (+' + (p.heroes.length - 3) + ')' : ' 等'}`
      : heroNames;
    q('.cc-season-key').textContent = en ? 'Best seen' : '最佳观测';
    q('.cc-season').textContent = en ? p.seasonEn : p.season.label;
    q('.cc-scale-key').textContent = en ? 'Chart' : '星图';
    q('.cc-scale').textContent = en
      ? `${p.lineCount} lines · ${p.memberCount} stars`
      : `${p.lineCount} 段连线 · ${p.memberCount} 颗成员`;
    q('.cc-note').textContent = en
      ? 'Chart lines follow the western IAU tradition; the stars are not physically connected.'
      : '连线是西方传统星图约定，恒星之间并不真的相连。';
    q('.cc-exit').textContent = en ? 'Exit focus ×' : '退出聚焦 ×';
    card.classList.add('show');
  }

  // 柔光星域：以招牌星切面凸包为轮廓，中心亮、边缘透明。
  // 一段线只有 1~2 条的星座（天秤/小犬）也能有一整片「自己的天」。
  function buildFocusRegion(meta, R) {
    const hull = meta.profile.hull;
    if (hull.length < 3) return null;
    const radius = R * 0.9968;                 // 球壳 0.994R 之外、连线 0.999R 之内
    // 关键：凸包三角扇若直接连直线，整片三角形是球内的弦，会被不透明球壳挡住。
    // 递归细分到球面（边角 <0.06rad），才算真正「贴在天上」。
    const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
    const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const centerV = { p: norm(meta.center), a: 0.72 };
    const hullV = hull.map((p) => ({ p: norm(p), a: 0 }));
    const pos = [], colors = [];
    const emit = (a, b, c) => {
      for (const v of [a, b, c]) {
        pos.push(v.p[0] * radius, v.p[1] * radius, v.p[2] * radius);
        colors.push(v.a, v.a, v.a);   // 加法混合下，黑色 = 透明；用顶点色做羽化，避开自定义 shader
      }
    };
    const mid = (a, b) => ({
      p: norm(a.p.map((x, i) => (x + b.p[i]) / 2)), a: (a.a + b.a) / 2,
    });
    const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot3(a.p, b.p))));
    const subdivide = (a, b, c, depth) => {
      if (depth === 0 || Math.max(ang(a, b), ang(b, c), ang(c, a)) < 0.06) {
        emit(a, b, c); return;
      }
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      subdivide(a, ab, ca, depth - 1);
      subdivide(ab, b, bc, depth - 1);
      subdivide(ca, bc, c, depth - 1);
      subdivide(ab, bc, ca, depth - 1);
    };
    for (let i = 0; i < hullV.length; i++) {
      subdivide(centerV, hullV[i], hullV[(i + 1) % hullV.length], 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const tone = new THREE.Color().setHSL(0.50 + meta.profile.hue * 0.26, 0.86, 0.64);
    const mat = new THREE.MeshBasicMaterial({
      color: tone, vertexColors: true, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    // 轮廓：填充很淡，光靠颜色看不出「地盘」；沿凸包加一圈细柔光，
    // 稀疏星座也能一眼看出这一片归谁，而不必虚构更多连线。
    const ringPts = hull.map((p) => {
      const l = Math.hypot(...p) || 1;
      return new THREE.Vector3(p[0] / l * R * 0.9985, p[1] / l * R * 0.9985, p[2] / l * R * 0.9985);
    });
    const ring = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ringPts, true, 'catmullrom', 0.2),
        hull.length * 4, R * 0.0012, 4, true),
      new THREE.MeshBasicMaterial({
        color: tone, transparent: true, opacity: 0.34,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }),
    );
    ring.frustumCulled = false;
    const group = new THREE.Group();
    group.name = 'constellation:focus-region';
    group.add(mesh, ring);
    return group;
  }

  // 球面大圆弧：原来是两点直连的弦，看着像工程图；改成沿球面弯曲的双层发光弧。
  // 权威边对一条不增、一条不减，只是画法更像传统星图。
  function buildFocusArcs(meta, R) {
    if (!meta.lines.length) return null;
    const group = new THREE.Group();
    group.name = 'constellation:focus-arcs';
    const drawn = new Set();
    const tone = new THREE.Color().setHSL(0.50 + meta.profile.hue * 0.26, 0.82, 0.72);
    const core = new THREE.MeshBasicMaterial({
      color: 0xe6f9ff, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const halo = new THREE.MeshBasicMaterial({
      color: tone, transparent: true, opacity: 0.13,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    for (const i of meta.lines) {
      const [a, b] = system.lineSegments[i];
      // 星图数据里存在重复边（天秤的顶边就是两条），不画两遍，否则过曝成白杠。
      const key = [a, b].map((p) => p.map((x) => x.toFixed(3)).join(',')).sort().join('|');
      if (drawn.has(key)) continue;
      drawn.add(key);
      const va = new THREE.Vector3(...a).normalize();
      const vb = new THREE.Vector3(...b).normalize();
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        pts.push(va.clone().lerp(vb, k / 8).normalize().multiplyScalar(R * 0.9995));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, R * 0.0024, 4, false), core));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, R * 0.0070, 4, false), halo));
    }
    group.userData.arcCount = drawn.size;
    return group;
  }

  // 主星分级：招牌亮星 8~12px 带光晕，其余成员只有细小暗点。
  // 之前把 88 颗星一律画成 3.4px 白点，正是「亮了一堆也没感觉」的原因。
  let focusGlowTexture = null;
  function focusPointTexture() {
    if (focusGlowTexture) return focusGlowTexture;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    focusGlowTexture = new THREE.CanvasTexture(cv);
    return focusGlowTexture;
  }
  function buildFocusStars(meta, R) {
    const group = new THREE.Group();
    group.name = 'constellation:focus-stars';
    const makePoints = (pos, col, size, opacity) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (col) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        size, sizeAttenuation: false, vertexColors: !!col,
        color: col ? 0xffffff : 0x9fc4ff, map: focusPointTexture(),
        transparent: true, opacity,
        blending: THREE.AdditiveBlending, depthWrite: false,
        toneMapped: false, fog: false,
      }));
      pts.frustumCulled = false;
      group.add(pts);
      return pts;
    };

    // 普通成员：细小冷蓝点，只做底衬，不再和大牌亮星抢注意力。
    const mp = [];
    const src = system.faintStars?.positions ?? [];
    for (const i of meta.stars) {
      mp.push(src[i * 3] * 1.0005, src[i * 3 + 1] * 1.0005, src[i * 3 + 2] * 1.0005);
    }
    if (mp.length) makePoints(mp, null, 2.2, 0.38);

    // 招牌亮星：内核 + 大光晕两层，按星等调节大小、按光谱型着色。
    const hp = [], hc = [];
    for (const h of meta.profile.heroes) {
      const d = h.direction, k = R * 1.002;
      hp.push(d[0] * k, d[1] * k, d[2] * k);
      hc.push(((h.color >> 16) & 255) / 255, ((h.color >> 8) & 255) / 255, (h.color & 255) / 255);
    }
    if (hp.length) {
      makePoints(hp, hc, 19, 0.16);   // 柔光晕
      makePoints(hp, hc, 7.5, 0.95);  // 亮核
    }
    group.userData.memberCount = mp.length / 3;
    group.userData.heroCount = hp.length / 3;
    return group;
  }

  function clearFocusOverlay() {
    for (const o of [focusLineOverlay, focusPointOverlay, focusRegionMesh, focusArcGroup, focusStarOverlay]) {
      disposeFocusObject(o);
    }
    focusLineOverlay = null;
    focusPointOverlay = null;
    focusRegionMesh = null;
    focusArcGroup = null;
    focusStarOverlay = null;
  }
  function applyFocusHighlight(id) {
    clearFocusOverlay();
    fillConstellationCard(id);
    if (constellationLines) constellationLines.material.opacity = id ? 0.10 : 0.52;
    if (constellationFaint) constellationFaint.material.opacity = id ? 0.09 : 0.55;
    const meta = id && system.constelFocus?.[id];
    if (!meta) return;
    const R = system.globe?.radius ?? system.celestial?.radius ?? 100;
    focusRegionMesh = buildFocusRegion(meta, R);
    focusArcGroup = buildFocusArcs(meta, R);
    focusStarOverlay = buildFocusStars(meta, R);
    for (const o of [focusRegionMesh, focusArcGroup, focusStarOverlay]) if (o) scene.add(o);
  }
  function syncConstellationNav() {
    for (const row of document.querySelectorAll('#bodyNav .bn-item[data-constellation]')) {
      row.classList.toggle('active', row.dataset.constellation === (focusedConstellation ?? ''));
    }
  }
  function focusConstellation(id) {
    const meta = system.constelFocus?.[id];
    if (!meta) return;
    if (!focusedConstellation) {
      constelFocusPrev = { pos: camera.position.clone(), target: controls.target.clone() };
    }
    focusedConstellation = id;
    applyFocusHighlight(id);
    syncConstellationNav();
    skyDrag?.stop();
    const dir = new THREE.Vector3(...meta.center).normalize();
    if (globeView()) {
      controls.target.set(0, 0, 0);
      const R = system.globe?.radius ?? 100;
      const d = Math.max(controls.minDistance, Math.min(controls.maxDistance, R * 2));
      camera.position.copy(dir.multiplyScalar(d));
    } else {
      camera.position.set(0, 0, 0);
      controls.target.copy(dir.multiplyScalar(system.celestial?.radius ?? 100));
    }
    camera.lookAt(controls.target);
  }
  function clearConstellationFocus() {
    if (!focusedConstellation) return;
    focusedConstellation = null;
    applyFocusHighlight(null);
    syncConstellationNav();
    skyDrag?.stop();
    if (constelFocusPrev) {
      camera.position.copy(constelFocusPrev.pos);
      controls.target.copy(constelFocusPrev.target);
      constelFocusPrev = null;
    }
    camera.lookAt(controls.target);
  }

  // 构建左侧天体快捷菜单：列出当前系统所有天体，点击即切到对应视角
  function buildBodyNav() {
    const nav = document.createElement('div');
    nav.id = 'bodyNav';
    nav.className = 'body-nav';

    const head = document.createElement('div');
    head.className = 'bn-head';
    const title = document.createElement('div');
    title.className = 'bn-title';
    title.textContent = systemName(system.label ?? system.id);
    head.appendChild(title);
    // 折叠按钮全尺寸可用：桌面也能收起左侧栏把 3D 主屏让出来；
    // 手机（竖屏/横屏）默认收起，只留标题栏，点一下展开。
    const bnToggle = document.createElement('button');
    bnToggle.type = 'button';
    bnToggle.className = 'bn-toggle';
    const syncBnToggle = () => {
      const collapsed = nav.classList.contains('collapsed');
      bnToggle.textContent = collapsed ? t('navExpand') : t('navCollapse');
      bnToggle.setAttribute('aria-label', bnToggle.textContent);
    };
    bnToggle.onclick = (e) => { e.stopPropagation(); nav.classList.toggle('collapsed'); syncBnToggle(); };
    head.appendChild(bnToggle);
    // 上级 / 跨层级导航统一交给顶部的宇宙导航条（面包屑 + 上下级 + 宇宙地图）。
    // 这里不再塞只认 parentSystem 的返回按钮 —— 那正是「太阳系回不去银河系」的根因。
    nav.appendChild(head);
    if (compactUI()) nav.classList.add('collapsed');
    syncBnToggle();
    // 星系肖像页：用一句话点出这个星系的真实形态，和画面互相印证
    if (system.portraitCaption) {
      const cap = document.createElement('div');
      cap.className = 'bn-caption';
      cap.textContent = system.portraitCaption;
      nav.appendChild(cap);
    }

    const list = document.createElement('div');
    list.className = 'bn-list';
    // 全天星空左栏是「当前天球的星座索引」：点击只在当前 3D 天球上聚焦、
    // 高亮该座，不跳转到旧的平面单座页。亮星退到第二组，不再抢占首屏。
    if (system.id === ALL_SKY_ID) {
      const head = document.createElement('div');
      head.className = 'bn-group';
      head.textContent = t('navConstellations', CONSTEL_BY_ID.size);
      list.appendChild(head);
      // 全景 = 退出聚焦，回到进入时的相机位姿。
      const all = document.createElement('div');
      all.className = 'bn-item type-constellation overview';
      all.dataset.constellation = '';
      const allDot = document.createElement('span');
      allDot.className = 'bn-dot';
      const allName = document.createElement('span');
      allName.className = 'bn-name';
      allName.textContent = t('navAllSkyOverview');
      all.append(allDot, allName);
      all.onclick = () => clearConstellationFocus();
      list.appendChild(all);
      for (const [id, c] of CONSTEL_BY_ID) {
        const row = document.createElement('div');
        row.className = 'bn-item type-constellation';
        row.dataset.constellation = id;
        const dot = document.createElement('span');
        dot.className = 'bn-dot';
        const name = document.createElement('span');
        name.className = 'bn-name';
        name.textContent = isEnglishLang() ? c.en : c.zh;
        const abbr = document.createElement('span');
        abbr.className = 'bn-dist';
        abbr.textContent = c.abbr;
        row.append(dot, name, abbr);
        row.onclick = () => focusConstellation(id);
        list.appendChild(row);
      }
      const starHead = document.createElement('div');
      starHead.className = 'bn-group';
      starHead.textContent = t('navBrightStars', system.bodies.length);
      list.appendChild(starHead);
    }
    const entries = [];
    if (system.hasSun) entries.push({ id: 'sun', name: t('nameSun'), type: 'sun' });
    for (const b of system.bodies) entries.push({ id: b.id, name: bodyName(b), type: bodyType(b), def: b });

    let lastGroup = null;
    for (const e of entries) {
      // 分组标题（银河系深空天体按类型分组；其它系统页无 navGroup，行为完全不变）
      const grp = e.def?.navGroup ?? null;
      if (grp && grp !== lastGroup) {
        const h = document.createElement('div');
        h.className = 'bn-group';
        h.textContent = groupName(grp);
        list.appendChild(h);
        navGroups.set(grp, h);
        lastGroup = grp;
      }
      const row = document.createElement('div');
      row.className = 'bn-item type-' + e.type;
      row.dataset.group = grp ?? '';
      const dot = document.createElement('span');
      dot.className = 'bn-dot';
      const name = document.createElement('span');
      name.className = 'bn-name';
      name.textContent = e.name;
      row.appendChild(dot);
      row.appendChild(name);
      // 菜单里标出距离：层级页的焦点节点 dLy=0（相对本页中心），但它在
      // COSMIC_REAL 里有真实的「到银河系距离」，由 cosmos.js 写进 distanceText。
      // 因此不能只看 dLy > 0，否则拉尼亚凯亚 / 室女座这几行会空着没有光年数字。
      if (e.def?.distanceText != null || (e.def?.dLy != null && e.def.dLy > 0)) {
        const dist = document.createElement('span');
        dist.className = 'bn-dist';
        dist.textContent = e.def.distanceText ?? distText(e.def.dLy);
        row.appendChild(dist);
      }
      row.onclick = () => selectBody(e.id);
      // 有下钻入口的天体：行内标签直达（行星→"卫星系"，太阳→"太阳系"等，可用 childSystemLabel 覆盖）
      if (e.def && e.def.childSystem) {
        const go = document.createElement('span');
        go.className = 'bn-go';
        const goLabel = systemName(e.def.childSystemShort ?? e.def.childSystemLabel ?? t('childGo'));
        go.textContent = goLabel;
        go.title = t('childTitle', goLabel);
        go.onclick = (ev) => {
          ev.stopPropagation();
          // 下钻走飞行过渡：镜头在出场动画期间真实飞向该天体的世界坐标，
          // t=1 恰好抵达瞬间导航，用户看到「一路飞过去并落定」而非突然跳页。
          navigateWithWarp(
            universeHref(e.def.stellarSystem ?? e.def.id) ?? e.def.childSystem,
            flyTargetFor(e.def, e.id)
          );
        };
        row.appendChild(go);
      }
      list.appendChild(row);
      navRows.set(e.id, row);
    }
    nav.appendChild(list);
    // 本页叠加了哪些真实星表：把来源明写在菜单底部，避免「看着像随机点」。
    const srcLabels = system.galaxy?.dataSources;
    if (srcLabels?.length) {
      const cap = document.createElement('div');
      cap.className = 'bn-caption';
      cap.textContent = `${isEnglishLang() ? 'Catalogs' : '数据来源'}：${srcLabels.join(' · ')}`;
      cap.title = isEnglishLang()
        ? 'Every point in this view comes from a published astronomical catalog with measured coordinates and distances.'
        : '本页点云均来自公开星表的实测坐标与距离，不是程序生成的装饰点。';
      nav.appendChild(cap);
    }
    document.body.appendChild(nav);
  }

  let selected = null;
  let isMoving = false;
  let isZoomingOut = false;
  let paused = false;
  const homeVec = new THREE.Vector3(...homePosition);

  // ---------- AU 级恒星系统：真实互绕的时间控件 ----------
  // 长周期双星（如北河二 467 年）默认倍率会让一圈约 24 秒走完；这里额外给
  // 暂停与 ×2 / ÷2，方便把「两颗星确实在动、且始终分居质心两侧」看清楚。
  let clockPaused = false;
  let clockNowEl = null;
  let clockRateEl = null;
  let clockFrame = 0;
  if (system.orbitClock) {
    const bar = document.createElement('div');
    bar.id = 'orbitClock';
    bar.className = 'orbit-clock';
    bar.title = t('orbitClockTitle');

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'oc-btn oc-play';
    play.textContent = t('orbitClockPause');
    play.onclick = () => {
      clockPaused = !clockPaused;
      play.textContent = t(clockPaused ? 'orbitClockPlay' : 'orbitClockPause');
      bar.classList.toggle('paused', clockPaused);
    };

    const now = document.createElement('span');
    now.className = 'oc-now';
    const period = document.createElement('span');
    period.className = 'oc-period';
    period.textContent = t('orbitClockPeriod',
      system.orbitClock.shortestText ?? system.orbitClock.periodText);
    period.title = t('orbitClockPeriodHint', system.orbitClock.periodText);
    const rate = document.createElement('span');
    rate.className = 'oc-rate';

    // 多层级系统的成员数与层数：先把「这是几合星」说清楚，避免再被画成双星。
    const multi = document.createElement('span');
    multi.className = 'oc-multi';
    multi.textContent = t('orbitClockMultiplicity',
      system.orbitClock.multiplicity ?? 2, system.orbitClock.levelCount ?? 1);

    const setRateValue = (next) => {
      settings.timeScale = Math.min(system.timeScaleMax ?? 200, Math.max(0, next));
      rate.textContent = t('orbitClockRate', Math.round(settings.timeScale * 100) / 100);
      timeCtrl.updateDisplay();
    };
    const setRate = (factor) => setRateValue(settings.timeScale * factor);
    const slow = document.createElement('button');
    slow.type = 'button';
    slow.className = 'oc-btn';
    slow.textContent = '÷2';
    slow.title = t('orbitClockRate', '');
    slow.onclick = () => setRate(0.5);
    const fast = document.createElement('button');
    fast.type = 'button';
    fast.className = 'oc-btn';
    fast.textContent = '×2';
    fast.onclick = () => setRate(2);

    // 层级速率：每层周期差可达 5 个数量级（北河二 0.814 天 ↔ 1.4 万年），
    // 一套倍率不可能同时看清。按钮把时间基准切到指定层，一圈仍约 24 秒。
    const levelBtns = [];
    const levels = system.orbitClock.levels ?? [];
    if (levels.length > 1) {
      const box = document.createElement('span');
      box.className = 'oc-levels';
      levels.forEach((lv, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'oc-btn oc-level' + (i === 0 ? ' active' : '');
        btn.textContent = t('orbitClockLevel', i + 1);
        btn.title = t('orbitClockLevelTitle',
          (isEnglishLang() ? lv.labelEn : lv.labelZh),
          periodTextOf(lv.periodDays));
        btn.onclick = () => {
          setRateValue(lv.timeScale);
          for (const b of levelBtns) b.classList.toggle('active', b === btn);
        };
        levelBtns.push(btn);
        box.appendChild(btn);
      });
      bar.append(multi, box);
    } else {
      bar.append(multi);
    }

    // 跨层显示压缩开关：切回严格线性时内层会缩成点，这是真实尺度；
    // 用 URL 参数保存，便于分享与自动化验证。
    const scaleBtn = document.createElement('button');
    scaleBtn.type = 'button';
    scaleBtn.className = 'oc-btn oc-scale';
    scaleBtn.textContent = t(system.orbitClock.realScale
      ? 'orbitClockCompressed' : 'orbitClockReal');
    scaleBtn.title = t('orbitClockScaleTitle');
    scaleBtn.onclick = () => {
      const u = new URL(window.location.href);
      if (system.orbitClock.realScale) u.searchParams.delete('scale');
      else u.searchParams.set('scale', 'real');
      window.location.href = u.toString();
    };

    bar.append(play, now, period, rate, slow, fast, scaleBtn);
    document.body.appendChild(bar);
    clockNowEl = now;
    clockRateEl = rate;
    rate.textContent = t('orbitClockRate', Math.round(settings.timeScale * 100) / 100);
  }

  // ---------- 跟随镜头：时间不停，镜头跟着选中的天体走 ----------
  /** 统一决定时间是否冻结：跟随时默认继续推进，关掉开关才退回冻结观察。 */
  function refreshPause() {
    paused = follow ? !settings.followMotion : (TIERS ? currentTier > 0 : false);
  }

  function updateFollowBadge(def) {
    followBadge.textContent = t('following', bodyName(def), settings.followMotion) + '  ✕';
    followBadge.classList.toggle('paused', !settings.followMotion);
    followBadge.style.display = '';
  }

  /** 取景距离：小卫星按半径、彗星按尾长；菜单聚焦与外链即时聚焦共用一套公式。 */
  function followDistance(def) {
    const tailUnits = def.comet ? (def.comet.ionTailUnits ?? 100) : 0;
    // 深空展示物（星云/星团/黑洞）没有 size 字段，原来的 Math.max(undefined*8, ...)
    // 算出 NaN，相机飞到无穷，星云 sprite 直接糊满整屏——这正是「星云过大」的根因。
    // 按类型给一个能完整看见、又不铺满视野的视距。
    let base = def.cameraOffset ?? (def.size != null ? def.size * 8 : null);
    if (base == null) {
      if (def.deepSky?.kind === 'nebula') base = 3.4;
      else if (def.deepSky?.kind === 'cluster') base = 3.0;
      else if (def.deepSky?.kind === 'blackhole') base = 3.6;
      else base = 2;
    }
    return Math.max(base, tailUnits * 0.35, 2);
  }

  /**
   * 建立跟随。want 是期望的「相机 - 天体」偏移（世界坐标）；
   * mode = fly（飞近）/ instant（外链即时到位）/ keep（档位页保留当前取景距离）。
   */
  function beginFollow(def, object, want, mode = 'fly') {
    const wp = new THREE.Vector3();
    object.getWorldPosition(wp);
    const current = camera.position.clone().sub(wp);
    const target = (mode === 'keep' || !want) ? current.clone() : want.clone();
    follow = {
      id: def.id,
      object,
      want: target,
      offset: mode === 'fly' ? current.clone() : target.clone(),
      lastPos: wp.clone(),
      lastAngle: orbitAngle(wp),
    };
    isMoving = mode === 'fly';
    isZoomingOut = false;
    flying = false;
    if (TIERS) {
      // 滚轮缩放交给 continuousZoom：关掉 OrbitControls 自带的 dolly，
      // 同时放宽它的 min/max clamp，否则 update() 会把连续缩放拽回档位窗口。
      controls.enableZoom = false;
      setContinuousZoomRange();
    }
    refreshPause();
    updateFollowBadge(def);
    return wp;
  }

  function stopFollow() {
    const wasCloseup = !!closeup;
    // 退出前记下视野跨度：旧实现无条件 applyTier(0, instant)，把镜头从 9R
    // 特写一步拽回 10 万光年全景（相机、target、near、可见性全变）。
    const keepSpan = effectiveSpanLy(focusDistanceLy(), camera.fov);
    follow = null;
    isMoving = false;
    closeup = null;
    lastVisibilitySpan = 0;
    lastNear = -1;
    backdropCount = 0;
    controls.enableZoom = true;
    followBadge.style.display = 'none';
    refreshPause();
    // 从恒星特写退出 = 原地松绑。near / 锚点尺寸 / 可见性现在每帧都按当前
    // 视野自适应，不需要靠 applyTier 恢复；旧实现那样做会把相机瞬移到档位距离
    // （实测 0.09 ly → 1.67 ly），观感就是「一退出画面就跳、视野被锁住」。
    if (wasCloseup && TIERS) {
      const d = camera.position.distanceTo(controls.target);
      controls.minDistance = Math.max(1e-12, d * 0.02);
      controls.maxDistance = Math.max(d * 200, 60);
      let best = 0, bestD = Infinity;
      TIERS.forEach((tier, i) => {
        const dd = Math.abs(Math.log10(
          Math.max(keepSpan, 1e-15) / Math.max(tier.spanLy, 1e-15)));
        if (dd < bestD) { bestD = dd; best = i; }
      });
      currentTier = best;             // 只同步比例尺档位标签，不动相机
      updateScaleBarUI(best, keepSpan);
    }
    updateBackdropUI();
  }

  const _followPos = new THREE.Vector3();
  function updateFollow(dtSec) {
    if (!follow) return;
    follow.object.getWorldPosition(_followPos);

    // 方位角：目标几乎在原点（太阳 / 中心天体）时保持上一帧角度，
    // 免得 atan2 在原点附近的数值噪声把镜头甩飞。
    const planar = Math.hypot(_followPos.x, _followPos.z);
    const angle = planar > 1e-6 ? orbitAngle(_followPos) : follow.lastAngle;

    // 1) 先跟「上一帧写进去的偏移」比对，判断用户是否拖拽 / 缩放过镜头。
    //    必须在共转之前比：共转本身就会改变偏移，拿它比对会误判成用户操作。
    const before = follow.offset.clone();
    const actual = camera.position.clone().sub(follow.lastPos);
    // 阈值必须随取景尺度收缩：太阳系页相机偏移上百单位，0.01 足够滤掉阻尼噪声；
    // 但恒星特写时整段偏移只有 1e-8~1e-11 单位（老人星 1.44e-8、比邻星 3e-11），
    // 拖动 1° 改变的 offset 约 offset×0.017——老人星 ~2.4e-10、比邻星 ~5e-13，
    // 若再套一个 1e-9 的绝对下限，这些真实拖拽都会被误判成「用户没动」，
    // 镜头被每帧弹回原处，表现就是「看得见球却拖不动 / 锁死」。所以下限也随尺度走。
    const eps = Math.min(0.01, before.length() * 0.002);
    const userMoved = actual.distanceTo(before) > eps;
    if (userMoved) before.copy(actual);

    // 2) 共转：天体绕中心转过多少，相机偏移也转过多少。于是中心光源始终留在
    //    相机背后同一侧（不会公转半圈后看到黑面），星空与其它天体相对流动。
    const rOff = coRotate(before, follow.lastAngle, angle);
    const rWant = coRotate(follow.want, follow.lastAngle, angle);
    follow.offset.set(rOff.x, rOff.y, rOff.z);
    follow.want.set(rWant.x, rWant.y, rWant.z);
    follow.lastAngle = angle;

    if (userMoved) {
      // 尊重用户手动调整过的取景方向。飞行中只改方向、距离仍继续收敛，
      // 否则 OrbitControls 的阻尼残留会被误判成「用户接管」而让飞行半途停下。
      if (isMoving) {
        const reach = Math.max(follow.want.length(), 1e-6);
        const len = follow.offset.length();
        if (len > 1e-9) follow.want.copy(follow.offset).multiplyScalar(reach / len);
      } else {
        follow.want.copy(follow.offset);
      }
    }

    // 3) 飞行只在「相对偏移」上插值：目标天体怎么跑都不会脱靶。
    //    指数收敛与帧率无关——固定 lerp(0.06) 在低帧率 / 软件渲染下要飞十几秒。
    if (isMoving) {
      const k = 1 - Math.exp(-Math.max(dtSec, 1e-3) * 3.5);
      follow.offset.lerp(follow.want, k);
      const reach = Math.max(follow.want.length(), 1e-6);
      if (follow.offset.distanceTo(follow.want) < reach * 0.01) {
        follow.offset.copy(follow.want);
        isMoving = false;
        // 用户主动收起过信息卡就别在落地时又弹回来。
        if (selected && !infoDismissed) showInfo(selected);
      }
    }

    // 4) 落到本帧天体位置：target 与 camera 同步平移，OrbitControls 的
    //    spherical 由两者之差重算，镜头朝向只随共转变化。
    controls.target.copy(_followPos);
    camera.position.copy(_followPos).add(follow.offset);
    follow.lastPos.copy(_followPos);
    if (TIERS) tierFocus.copy(_followPos); // 滚轮切档时焦点不退回静态原点
  }

  // 群组分视图只切换相机机位 / 取景目标，绝不隐藏任何轨道线。
  // 用户明确要求：视图只是视角的区别，所有轨道始终绘制；视野外看不到的
  // 自然看不到，视野内的（包括更内层的卫星）无论如何都应该可见。
  // （旧实现按 orbitGroup 把其他群的 orbitLine.visible=false，切视角就"丢轨道"，已移除。）

  // 视角切换：飞向新位姿，同时更新"返回基准点"，保证关闭信息卡后回到当前视角
  const flyPos = new THREE.Vector3();
  const flyTarget = new THREE.Vector3();
  let flying = false;
  function applyView(idx) {
    stopFollow();
    // 球外/球心是两套相机约定；切档前先退出星座聚焦，避免旧位姿污染新视角。
    if (focusedConstellation) clearConstellationFocus();
    const view = views[idx] ?? {};
    const prevMode = viewMode;
    viewMode = view.mode ?? (system.globe ? 'globe' : system.celestial ? 'inside' : 'normal');
    if (view.fov) {
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
      updateCometViewport(camera, window.innerHeight);
    }
    if (system.globe) {
      const on = globeView();
      if (globeShell) globeShell.visible = on;
      if (globeRim) globeRim.visible = on;
      controls.enabled = on;
    }
    const pose = cameraPose(system, camera, view.frameTo, view.camera);
    // 视角切换尽量保留用户正在看的天空方位，别突然翻到另一半球。
    const R = system.celestial?.radius ?? 100;
    if (insideView()) {
      // 球外 → 球心：镜头从原球外方向钻进球心，仍朝刚才面对的那片天。
      const dir = prevMode === 'globe'
        ? camera.position.clone().normalize()
        : controls.target.clone().normalize();
      pose.pos.set(0, 0, 0);
      pose.target.copy(dir.lengthSq() > 1e-6 ? dir.multiplyScalar(R) : new THREE.Vector3(R, 0, 0));
    } else if (globeView() && prevMode === 'inside') {
      // 球心 → 球外：从刚才的视线方向退到球外，看到的是同一面天空。
      const dir = controls.target.clone().normalize();
      if (dir.lengthSq() > 1e-6) pose.pos.copy(dir.multiplyScalar(pose.pos.length()));
    }
    controls.minDistance = globeView()
      ? (view.camera?.minZoom ?? system.camera?.minZoom ?? 0.05)
      : insideView() ? 0 : Math.max(0.05, system.bodies[0].size * 0.3);
    controls.maxDistance = pose.maxDistance;
    resetZoomOutStay(pose.maxDistance);
    homePosition = pose.pos.toArray();
    homeVec.copy(pose.pos);
    flyPos.copy(pose.pos);
    flyTarget.copy(pose.target);
    // 球外 ↔ 球心是两种投影，飞行插值中途会穿过球壳/远离球心、投影全错。
    // 模式切换直接落位；同模式内的取景档（卫星系统那些）仍保留飞行过渡。
    if (viewMode !== prevMode) {
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      camera.lookAt(controls.target);
      flying = false;
    } else {
      flying = true;
    }
    selected = null;
    isMoving = false;
    isZoomingOut = false;
    setActiveShowcase(null);
    const box = document.getElementById('planetInfo');
    if (box) box.style.display = 'none';
  }

  function showInfo(def) {
    const box = document.getElementById('planetInfo');
    const nameEl = document.getElementById('planetName');
    const detailEl = document.getElementById('planetDetails');
    if (!box || !nameEl || !detailEl) return;
    nameEl.innerText = bodyName(def);
    // 英文模式：字段名/值都本地化；没有英文译名的长描述（简介、类型等）直接跳过，
    // 宁可少几行，也不让中文段落混进英文界面。
    let detail = Object.entries(def.info ?? {})
      .map(([k, v]) => {
        const key = infoKey(k);
        const val = infoValue(v);
        return key == null || val == null ? null : `${key}: ${val}`;
      })
      .filter(Boolean)
      .join('\n');
    if (settings.bodyExaggeration > 1) {
      detail += (detail ? '\n' : '') + t('infoZoom', settings.bodyExaggeration);
    }
    // 恒星：写出真实半径。特写时 showInfo() 往往比下一帧的 updateStarPortraits()
    // 先跑，此时球的 visible 还是 false，不能拿它当「现在是一个点」的判据。
    if (def.radiusSun != null) {
      detail += (detail ? '\n' : '') + t('starRadius', def.radiusSun);
      const inCloseup = !!closeup && closeup.defId === def.id && follow?.id === def.id
        && focusDistanceLy() <= revealDistanceLy(def.radiusSun) * 1.2;
      detail += '\n' + t(inCloseup ? 'starCloseupNote' : 'starCloseupHint');
    }
    // 点天体（脉冲星 / 白矮星 / 聚星成员）：明确告诉用户「这里就是一个点」，
    // 并把三维视锥里还有多少远处天体写出来 —— 背景不是空壳。
    if (def.pointOnly) {
      detail += (detail ? '\n' : '') + t('pointBodyNote');
      detail += '\n' + t('backdropNote', Math.max(0, backdropCount - 1));
    }
    if (closeup && closeup.defId === def.id) {
      detail += '\n' + t('backdropNote', Math.max(0, backdropCount - 1));
      // 点名一个最有代表性的背景天体（优先太阳）。心宿二的信息卡会写
      // 「背景锚点：太阳（约 550 光年）」，把三维背景这件事讲清楚。
      const ids = closeup.backdrops[closeup.backdropIndex]?.ids ?? [];
      const anchorId = ids.includes('sun') ? 'sun' : ids[0];
      const anchor = anchorId && infoById.get(anchorId);
      const anchorNode = anchorId && byId.get(anchorId);
      const meNode = byId.get(def.id);
      if (anchor && anchorNode && meNode && anchorId !== def.id) {
        scene.updateMatrixWorld(true);
        const a = new THREE.Vector3(), m = new THREE.Vector3();
        anchorNode.group.getWorldPosition(a);
        meNode.group.getWorldPosition(m);
        detail += '\n' + t('backdropAnchor', bodyName(anchor), distText(a.distanceTo(m) / UNITS_PER_LY));
      }
    }
    if (follow) detail += (detail ? '\n' : '') + t('followingNote', settings.followMotion);
    detailEl.innerText = detail;
    // 有卫星系统的天体：信息卡里给出"进入卫星系统"按钮，点行星即可下钻
    const oldBtn = box.querySelector('.child-btn');
    if (oldBtn) oldBtn.remove();
    if (def.childSystem) {
      const btn = document.createElement('button');
      btn.className = 'child-btn';
      const goLabel = t('childBtn', systemName(def.childSystemLabel ?? bodyName(def)));
      btn.textContent = goLabel;
      btn.onclick = () => {
        // 下钻走飞行过渡：镜头真实飞向该天体的世界坐标，落定瞬间导航。
        navigateWithWarp(
          universeHref(def.stellarSystem ?? def.id) ?? def.childSystem,
          flyTargetFor(def, def.id)
        );
      };
      box.querySelector('.planet-info-content').appendChild(btn);
    }
    // 星座天球视角：能在 HYG 权威星表里按 HIP / 星名找到归属的恒星，
    // 给一个「查看星座」入口。跳过去只改页面，不动当前 3D 状态。
    const constelId = constellationOfDef(def);
    if (constelId) {
      const cn = (CONSTEL_BY_ID.get(constelId) ?? {});
      const label = isEnglishLang() ? cn.en : cn.zh;
      const cBtn = document.createElement('button');
      cBtn.className = 'child-btn';
      cBtn.textContent = t('constellationBtn', label ?? constelId);
      cBtn.onclick = () => {
        // 全天页仍在当前天球上聚焦；其它页才跳到单座天球视角。
        if (system.id === ALL_SKY_ID) focusConstellation(constelId);
        else goConstellation(constelId);
      };
      box.querySelector('.planet-info-content').appendChild(cBtn);
    }
    // 有真实球面特写的恒星：信息卡给「查看近照」按钮，点在原位放大看球（背景仍在），
    // 不再像以前那样一点击就自动跳 9R 特写。与「点击只定位」统一：近照是用户主动选择。
    if (!def.childSystem && starPortraits.has(def.id)) {
      const cBtn = document.createElement('button');
      cBtn.className = 'child-btn';
      cBtn.textContent = t('closeupBtn');
      cBtn.onclick = () => { const o = focusObjectOf(def.id); if (o) setStarCloseup(def, o); };
      box.querySelector('.planet-info-content').appendChild(cBtn);
    }
    box.style.display = 'block';
    infoDismissed = false;   // 用户选了新天体，允许镜头落地时重新展开信息卡
  }

  // ---------- OpenNGC 深空点云点击：按 point index 取元数据弹信息卡 ----------
  // 深空天体不做逐体网格（~1.4 万颗），只渲染成点云；射线命中后用 hits[0].index
  // 定位到具体天体，构造一个轻量 def 直接喂给 showInfo（仅展示，不飞行/不切档）。
  function pad2(n) { return String(n).padStart(2, '0'); }
  function raToHMS(raDeg) {
    let h = raDeg / 15;
    const hh = Math.floor(h); const m = Math.floor((h - hh) * 60); const s = ((h - hh) * 60 - m) * 60;
    return `${pad2(hh)}:${pad2(m)}:${s.toFixed(1)}`;
  }
  function decToDMS(decDeg) {
    const sgn = decDeg < 0 ? '-' : '+'; const a = Math.abs(decDeg);
    const d = Math.floor(a); const m = Math.floor((a - d) * 60); const s = ((a - d) * 60 - m) * 60;
    return `${sgn}${pad2(d)}:${pad2(m)}:${s.toFixed(1)}`;
  }
  function makeOpenNgcDef(i) {
    const meta = OPENNGC_META;
    if (!meta || i < 0 || i >= meta.ids.length) return null;
    const id = meta.ids[i];
    const cat = meta.cat ? meta.cat[i] : 10;
    const catZh = (meta.catZh && meta.catZh[cat]) || '其他';
    const mag = meta.mag ? meta.mag[i] : -99;
    const dist = meta.dist ? meta.dist[i] : -1;
    const ra = meta.ra ? meta.ra[i] : NaN;
    const dec = meta.dec ? meta.dec[i] : NaN;
    const l = meta.lb ? meta.lb[i * 2] : NaN;
    const b = meta.lb ? meta.lb[i * 2 + 1] : NaN;
    const common = meta.common ? meta.common[i] : '';
    const info = {};
    info['类型'] = catZh;
    info['视星等'] = isFinite(mag) && mag > -90 ? mag.toFixed(1) : '—';
    info['赤经'] = isFinite(ra) ? raToHMS(ra) : '—';
    info['赤纬'] = isFinite(dec) ? decToDMS(dec) : '—';
    info['银道坐标'] = (isFinite(l) && isFinite(b))
      ? `银经 = ${l.toFixed(1)}°，银纬 = ${b.toFixed(1)}°` : '—';
    if (dist > 0) {
      const ly = dist * 3.26156e6; // Mpc → 光年
      const distFmt = dist < 0.01 ? dist.toFixed(4) : dist.toFixed(2);
      info['距离'] = `~ ${Math.round(ly).toLocaleString('en-US')} ly (${distFmt} Mpc)`;
    } else {
      info['距离'] = 'n/a';
    }
    if (common) info['别名'] = common;
    info['简介'] = `OpenNGC 收录的深空天体（${id}）。方向为真实赤经赤纬换算的银道坐标；距离目录未逐体给出，按壳层近似摆放，仅供方向参考。`;
    return { id: 'openngc:' + id, name: common || id, nameEn: id, info };
  }
  function handleDeepSkyPick(i) {
    const def = makeOpenNgcDef(i);
    if (!def) return;
    selected = def;
    showInfo(def);
  }
  // 关闭信息卡 = 纯 UI 收起，绝不动 3D 状态。
  // 旧实现在这里调用 setActiveShowcase(null) + stopFollow()，结果用户只是想
  // 收起一张卡片，镜头却从恒星 9R 特写瞬间跳回 10 万光年全景（实测跟随、
  // 档位、相机、近裁剪面、可见天体等 11 项状态全变）。退出聚焦改为显式动作：
  // Esc 或点击「跟随中」角标 → exitFocus()。
  let infoDismissed = false;
  function closeInfo() {
    infoDismissed = true;
    const box = document.getElementById('planetInfo');
    if (box) box.style.display = 'none';
  }
  function exitFocus() {
    infoDismissed = true;
    const box = document.getElementById('planetInfo');
    if (box) box.style.display = 'none';
    setActiveShowcase(null);
    stopFollow();
    // 未聚焦时保留当前宏观档位；若刚才是恒星特写，stopFollow 已按当前视野
    // 就近恢复档位与 near / 锚点尺寸 / 可见性窗口。
    if (TIERS) return;
    isZoomingOut = true;
    controls.target.set(...homeTarget);
  }
  window.closeInfo = closeInfo;
  window.exitFocus = exitFocus;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (focusedConstellation) clearConstellationFocus();
    else if (follow || selected) exitFocus();
  });
  followBadge.title = document.documentElement.lang === 'zh-CN'
    ? '点击或按 Esc 退出聚焦' : 'Click or press Esc to exit focus';
  followBadge.style.cursor = 'pointer';
  followBadge.addEventListener('click', () => { if (follow || selected) exitFocus(); });

  function focusOn(def, object) {
    const box = document.getElementById('planetInfo');
    if (box) box.style.display = 'none';
    const worldPos = new THREE.Vector3();
    object.getWorldPosition(worldPos);
    controls.target.copy(worldPos);
    camera.lookAt(worldPos);

    // 不再冻结全场：时间继续推进，相机改为追踪「天体 + 相对偏移」。
    // 落点从绝对坐标换成相对偏移后，飞行途中天体一直在跑也不会飞到空点，
    // 落地后镜头继续跟着它绕中心运动，其它天体和背景都保持动态。
    const dir = camera.position.clone().sub(worldPos);
    if (dir.lengthSq() < 1e-12) dir.set(0, 0.42, 1);
    dir.normalize().multiplyScalar(followDistance(def));
    beginFollow(def, object, dir, 'fly');
  }

  /**
   * 计算跨页下钻的飞行终点位姿：目标天体的世界坐标 + 相机偏移。
   * 复用聚焦取景的同一套公式（世界坐标 + followDistance 偏移），保证飞行
   * 落点与「点进去之后聚焦」的位姿一致，导航后目标页已聚焦该天体，观感连续。
   * 返回 { to, resolve }：to 是初始终点；resolve 每帧重算终点——银河系自转时
   * 天体世界坐标在变，镜头一路追着飞，末帧精确落定在它当时的位置上。
   */
  function flyTargetFor(def, id) {
    const obj = id ? focusObjectOf(id) : null;
    if (!obj || !def) return null;
    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    const dir = camera.position.clone().sub(wp);
    if (dir.lengthSq() < 1e-12) dir.set(0, 0.42, 1);
    dir.normalize().multiplyScalar(followDistance(def));
    const to = { pos: wp.clone().add(dir), target: wp.clone() };
    const resolve = () => {
      obj.getWorldPosition(wp);
      // 偏移方向保持起飞时的方向（不随自转旋转），只让镜头追着天体位置走。
      return { pos: wp.clone().add(dir), target: wp.clone() };
    };
    return { to, resolve };
  }

  // ---------- 跨层导航确认弹窗 ----------
  // 进入下一级 / 返回上一级都先问一次，避免滚轮缩放时不小心跨层。
  // 「本次不再提示」是内存态：刷新即重置，不写 localStorage。
  let navigateMuted = false;
  let navConfirmEl = null;
  function targetLevelName(url, dir) {
    try {
      const u = new URL(url, location.href);
      const id = resolveCurrentId(u.search, u.pathname);
      if (id) {
        const node = universeById(id);
        const n = node ? universeLabel(node) : null;
        if (n) return n;
      }
    } catch { /* 非法 url 忽略 */ }
    // 文件名兜底：solar.html → 太阳系
    const file = (url.split('?')[0] || '').split('/').pop().replace(/\.html$/, '');
    const FALLBACK = {
      solar: isEnglishLang() ? 'the Solar System' : '太阳系',
      galaxy: isEnglishLang() ? 'the Milky Way' : '银河系',
      index: isEnglishLang() ? 'Home' : '首页',
      earthmoon: isEnglishLang() ? 'the Earth–Moon system' : '地月系统',
      jupiter: isEnglishLang() ? 'the Jovian system' : '木星系统',
      saturn: isEnglishLang() ? 'the Saturn system' : '土星系统',
      uranus: isEnglishLang() ? 'the Uranian system' : '天王星系统',
      neptune: isEnglishLang() ? 'the Neptunian system' : '海王星系统',
    };
    if (FALLBACK[file]) return FALLBACK[file];
    return isEnglishLang() ? (dir > 0 ? 'the next level' : 'the previous level')
      : (dir > 0 ? '下一层' : '上一层');
  }
  function askNavigate(url, dir) {
    if (navigateMuted) return Promise.resolve(true);
    // 弹窗已开着就忽略后续滚轮/点击，避免连滚出一叠对话框
    if (navConfirmEl) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (navConfirmEl) { navConfirmEl.remove(); navConfirmEl = null; }
        document.removeEventListener('keydown', onKey);
        // 选「停留」= 用户只想继续看本系统。放宽外边界并抑制重复提示，
        // 让接下来的滚轮真的能把镜头拉远，而不是卡在 maxDistance 上。
        if (!ok && dir < 0) extendZoomOutCeiling(true);
        resolve(ok);
      };
      const name = targetLevelName(url, dir);
      const enter = dir > 0;
      const overlay = document.createElement('div');
      overlay.className = 'nav-confirm-overlay';
      const box = document.createElement('div');
      box.className = 'nav-confirm-box';
      const title = document.createElement('div');
      title.className = 'nav-confirm-title';
      title.textContent = enter ? t('confirmEnterTitle', name) : t('confirmExitTitle', name);
      const body = document.createElement('div');
      body.className = 'nav-confirm-body';
      body.textContent = enter ? t('confirmEnterBody') : t('confirmExitBody');
      const actions = document.createElement('div');
      actions.className = 'nav-confirm-actions';
      const stay = document.createElement('button');
      stay.className = 'nav-confirm-stay';
      stay.textContent = t('confirmStay');
      stay.onclick = () => done(false);
      const go = document.createElement('button');
      go.className = 'nav-confirm-go';
      go.textContent = t('confirmGo', name);
      go.onclick = () => done(true);
      actions.appendChild(stay); actions.appendChild(go);
      const muteRow = document.createElement('label');
      muteRow.className = 'nav-confirm-mute';
      const mute = document.createElement('input');
      mute.type = 'checkbox';
      mute.onchange = () => { navigateMuted = mute.checked; };
      muteRow.appendChild(mute);
      muteRow.appendChild(document.createTextNode(' ' + t('confirmMute')));
      box.appendChild(title); box.appendChild(body); box.appendChild(actions); box.appendChild(muteRow);
      overlay.appendChild(box);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) done(false); });
      document.body.appendChild(overlay);
      navConfirmEl = overlay;
      const onKey = (e) => {
        if (e.key === 'Escape') done(false);
        else if (e.key === 'Enter') done(true);
      };
      document.addEventListener('keydown', onKey);
      go.focus();
    });
  }
  setNavigateConfirm(askNavigate);

  /**
   * 层级导航的飞行终点解析器（下钻放大 / 上浮缩成点）。
   *
   * nav.js 的 ↑↓/面包屑/地图、以及滚轮上浮都只传 url，不传飞行终点。
   * 过去它们走纯星场出场，相机静止 5 秒后突然切页——用户明确反馈
   * 「效果放一会儿突然切换」。注入本解析器后，navigateWithWarp 出场时
   * 自动向当前页要相机终点，让层级跳转也像点天体下钻一样有连续镜头：
   *
   *  - 下钻 (dir>0)：在当前页找「代表目标层级」的那个天体点，飞向它并放大，
   *    末帧抵达瞬间切页。银河系→太阳系就是飞向太阳那个点。
   *  - 上浮 (dir<0)：相机从当前位姿沿视线拉远到很远，让当前整个层级在
   *    出场动画里慢慢缩成一个点，末帧切到上一层级。
   *
   * 找不到代表天体则返回 null → warp.js 退化为原星场 pulse，不影响首页等
   * 无对应点的跳转。
   */
  setLevelFlightResolver((url, dir) => {
    // 目标 url 折算到层级节点 id。debug/lang/embed 等噪声 query 必须先丢掉，
    // 否则「银河系→太阳系?debug=1」匹配不到 childSystem='solar.html'，
    // 会退化成静止星场后突然切页。
    const want = warpPageKey(url);
    let targetNode = null;
    try {
      const node = new URL(url, location.href).searchParams.get('node');
      targetNode = resolveCurrentId(node ? '?node=' + encodeURIComponent(node) : '',
        '/' + want.split('?')[0]);
    } catch { /* 相对/非法 url 忽略 */ }

    if (dir > 0) {
      // 下钻：优先找 childSystem 指向目标 url 的天体（银河系页太阳→solar.html、
      // 宇宙页锚点→cosmos.html?node=xxx），其次找 id 恰为目标节点的天体。
      let def = null;
      let defId = null;
      for (const [id, d] of infoById) {
        if ((d.childSystem && warpPageKey(d.childSystem) === want)
          || (d.stellarSystem && warpPageKey(d.stellarSystem) === want)) {
          def = d; defId = id; break;
        }
      }
      if (!def && targetNode) {
        def = infoById.get(targetNode) ?? null;
        defId = targetNode;
      }
      if (!def) return null;
      return flyTargetFor(def, defId);
    }

    // 上浮 (dir<0)：把当初「目标页 → 当前页」那次下钻的相机轨迹倒放。
    // 下钻是 A 的广角 → A 里 B 代表点的特写（距离 ÷ratio、视线转 Δq）；
    // 倒放就是当前页广角 → 距离 ×ratio、视线转 Δq⁻¹，星场包络也由
    // warp.js 反过来播。这样 A→B 与 B→A 真的是同一段动画的正反播放。
    const tgt = controls.target.clone();
    const cam = camera.position.clone();
    const edge = getReverseEdge(location.href, url);
    if (edge?.fromPose?.pos && edge?.toPose?.pos) {
      const vec = (p) => new THREE.Vector3(...p);
      const fp = vec(edge.fromPose.pos);
      const ft = vec(edge.fromPose.target ?? edge.fromPose.pos);
      const tp = vec(edge.toPose.pos);
      const tt = vec(edge.toPose.target ?? edge.toPose.pos);
      const fDist = fp.distanceTo(ft);
      const tDist = tp.distanceTo(tt);
      const fDir = fp.sub(ft).normalize();
      const tDir = tp.sub(tt).normalize();
      if (fDist > 1e-9 && tDist > 1e-9 && fDir.lengthSq() > 0 && tDir.lengthSq() > 0) {
        const curDir = cam.clone().sub(tgt);
        if (curDir.lengthSq() < 1e-12) curDir.set(0, 0.42, 1);
        curDir.normalize();
        // 下钻把 fDir 转到 tDir；倒放把当前视线按同一个旋转的逆转回去。
        const back = new THREE.Quaternion().setFromUnitVectors(tDir, fDir);
        const revDir = curDir.applyQuaternion(back).normalize();
        // 终点距离参考当初下钻起点（父页广角）的 fDist，但限制在当前距离的
        // 1.5~6 倍：旧轨迹可能记录的是父页放大/偏远视角，直接照搬仍会过冲，
        // 切页时猛地跳回来，看起来就是反复缩放。
        const curDist = cam.distanceTo(tgt);
        const revDist = Math.min(Math.max(fDist, curDist * 1.5), curDist * 6);
        const revPos = tgt.clone().addScaledVector(revDir, revDist);
        return { to: { pos: revPos, target: tgt } };
      }
    }

    // 没有下钻记忆（直接打开页面 / 跨会话）时退化为等比拉远，仍保证缩成点。
    const toCam = cam.clone().sub(tgt);
    if (toCam.lengthSq() < 1e-12) toCam.set(0, 0.42, 1);
    toCam.normalize();
    // 无轨迹记忆时按当前距离温和拉远 4 倍。不能用 controls.maxDistance：
    // 卫星系统为了容纳远距不规则卫星，maxDistance 本身就比上层页取景大几倍，
    // 拿它当终点会再次过冲，切页时跳回来像反复缩放。
    const far = cam.distanceTo(tgt) * 4;
    return { to: { pos: tgt.clone().addScaledVector(toCam, far), target: tgt } };
  });

  window.addEventListener('mousemove', (e) => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  // 3D 拾取 + 「单击空白退出聚焦」。进入天体特写后相机被跟随态接管，过去只能
  // 一直往外滚 30+ 格缩到 10 万光年才自动解锁；现在单击画面空白处（没点中
  // 任何天体、且鼠标几乎没移动，即不是拖拽转视角）就立刻恢复自由视野。
  const UI_HIT_SELECTOR = '#bodyNav, #planetInfo, #scaleBar, #universeNav, ' +
    '#universeMap, #gui-container, #bodyLabels, #constelCard, .lang-toggle, #followBadge';
  let blankDown = null;
  window.addEventListener('mousedown', (e) => {
    if (e.target && e.target.closest && e.target.closest(UI_HIT_SELECTOR)) return;
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(raycastTargets, false);
    const id = hits.length ? hits[0].object.userData.bodyId : null;
    if (id) { blankDown = null; selectBody(id); return; }
    // 深空点云（OpenNGC）：命中时用 point index 取元数据，直接弹信息卡（不飞行、不切档）
    if (hits.length && hits[0].object.userData.isDeepSky && hits[0].index != null) {
      blankDown = null;
      handleDeepSkyPick(hits[0].index);
      return;
    }
    blankDown = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('mouseup', (e) => {
    if (!blankDown) return;
    const moved = Math.hypot(e.clientX - blankDown.x, e.clientY - blankDown.y);
    blankDown = null;
    if (moved > 6) return;               // 这是拖拽转视角，不能误退出
    // 单击空白 = 一键退出聚焦：全天页先退出星座聚焦，其它页退出跟随。
    if (focusedConstellation) clearConstellationFocus();
    else if (follow || selected) exitFocus();
  });

  // ---------- 动画：真实时间驱动的开普勒运动 ----------
  let elapsedDays = 0;
  let last = performance.now();

  let _warpFrame = 0;
  function animate() {
    const now = performance.now();
    const dtSec = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dtDays = (paused || clockPaused) ? 0 : dtSec * settings.timeScale; // 本帧推进的真实天数
    elapsedDays += dtDays;
    if (clockNowEl && (++clockFrame & 7) === 0) {
      const y = elapsedDays / 365.25;
      clockNowEl.textContent = t('orbitClockYear',
        y >= 100 ? Math.round(y).toLocaleString('en-US') : y.toFixed(2));
      if (clockRateEl) {
        clockRateEl.textContent = t('orbitClockRate', Math.round(settings.timeScale * 100) / 100);
      }
    }

    for (const n of nodes) {
      const d = n.def;

      // 公转：解开普勒方程，近日点快、远日点慢
      if (d.orbit) {
        const T = d.orbit.periodDays;
        const M = (2 * Math.PI * elapsedDays) / T + (d.orbit.M0 ?? 0);
        const E = solveKepler(M, d.orbit.e ?? 0);
        const p = orbitPoint(d.orbit.a, d.orbit.e ?? 0, E);
        n._E = E; // 彗尾要用偏近点角算真实日心距
        if (n.mesh) n.mesh.position.set(p.x, 0, p.z);
        else if (n.model) n.model.position.set(p.x, 0, p.z);
        n.anchor.position.set(p.x, 0, p.z);
      }

      // 自转：周期取负即逆行（金星、天王星）
      if (n.mesh && d.rotationHours) {
        n.mesh.rotateY(((2 * Math.PI) / (d.rotationHours / 24)) * dtDays);
      }
      if (n.model && d.rotationHours) {
        n.model.rotateY(((2 * Math.PI) / (d.rotationHours / 24)) * dtDays);
      }
      // 大气层单独周期：云层相对地表缓慢漂移；金星大气"超级旋转"仅约 4 天
      if (n.atmosphere && d.atmosphereRotateHours) {
        n.atmosphere.rotateY(((2 * Math.PI) / (d.atmosphereRotateHours / 24)) * dtDays);
      }
    }

    // 层级恒星系统的惯性子框架：所有成员的轨道局部位置本帧已写进
    // mesh / anchor，这里按「父先于子」的顺序把每个 frame 摆到父质心的
    // 世界坐标，然后立刻刷新该子树的矩阵，供下一层读取世界位置。
    // scene 根节点无旋转缩放，因此 world 坐标可直接当 frame.position 用。
    if (inertialChildren.length) {
      scene.updateMatrixWorld(true);
      for (const n of inertialChildren) {
        const p = byId.get(n.parentId);
        if (!p) continue;
        (p.mesh ?? p.anchor).getWorldPosition(_frameVec);
        n.childFrame.position.copy(_frameVec);
        n.childFrame.updateMatrixWorld(true);
      }
    }

    // 彗发 / 彗尾：依赖本帧刚写好的位置与偏近点角，必须排在公转更新之后
    cometGlobals.uTime.value = performance.now() / 1000; // 驱动彗尾湍流缓慢漂移
    for (const n of nodes) {
      if (n.comet) updateComet(n, sunPos, settings.tailGain ?? 1);
    }

    // 银河系整体缓慢自转：全景档常驻；跟随中连小档也放开——镜头每帧咬住目标
    // 并随它共转，刚体自转不会把近邻恒星甩出画面，反而是更自然的动态背景。
    if (galaxyGroup && !paused && (!TIERS || currentTier === 0 || follow)) {
      galaxyGroup.rotation.y += dtSec * (system.galaxy?.rotateSpeed ?? 0.006);
    }

    // 可观测宇宙：视界球光边与导航锚点光晕做极慢呼吸，静止画面也有生命感。
    // 只改 opacity，不改几何/相机，不影响拾取与档位；paused 时冻结。
    if (system.universeNodeId === 'universe' && galaxyField && !paused) {
      // 约 11 秒一个周期，慢到不抢画面，又能让静止视图有轻微生命感。
      const breath = 0.5 + 0.5 * Math.sin(performance.now() * 0.00055);
      if (universeRim === null && galaxyField.getObjectByName) {
        universeRim = galaxyField.getObjectByName('universe:limb') ?? false;
        universeRim2 = galaxyField.getObjectByName('universe:limb2') ?? false;
      }
      // 低亮度、窄幅呼吸：光边存在但不抢宇宙网，采样间隔内仍有可检出的起伏。
      if (universeRim) universeRim.material.opacity = 0.12 + breath * 0.20;
      if (universeRim2) universeRim2.material.opacity = 0.06 + breath * 0.12;
    }

    if (sunMesh) sunMesh.rotateY(((2 * Math.PI) / (609.12 / 24)) * dtDays);

    for (const a of asteroids) {
      a.rotation.y += 0.0001;
      const c = Math.cos(0.0001 * settings.timeScale * 0.02);
      const s = Math.sin(0.0001 * settings.timeScale * 0.02);
      const x = a.position.x, z = a.position.z;
      a.position.x = x * c + z * s;
      a.position.z = z * c - x * s;
    }

    // 星际跃迁包络：峰值帧的 onPeak 会做真实档位/相机切换，必须排在
    // updateFollow / controls.update 之前，让本帧其余逻辑看到切换后的位姿。
    warp.update(dtSec);

    // 跟随镜头：天体位置已按本帧时间更新，先把相机与 controls.target 同步过去，
    // 再做拾取 / 标签投影，避免慢一帧。飞行中的收敛也在 updateFollow 内完成。
    // 飞行过渡期间由 warp 接管相机位姿，这里让路，避免与位姿插值互拽。
    if (follow && !warp.flying) updateFollow(dtSec);

    // 悬停描边
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(raycastTargets, false);
    outlinePass.selectedObjects = hits.length ? [hits[0].object] : [];

    // 相机飞行：视角切换 / 关闭信息卡后返回基准点（跟随与聚焦飞行已在上面处理）
    // 飞行过渡期间由 warp 接管相机位姿，这里的 lerp 让路，避免互相拽动。
    if (flying && !warp.flying) {
      camera.position.lerp(flyPos, 0.05);
      controls.target.lerp(flyTarget, 0.05);
      // 收敛阈值必须随档位缩放：固定 0.5 对全景档（相机距 50）没问题，
      // 但最内档相机距只有 ~5e-4，等于第一帧就判定"飞到了"，镜头根本没到位。
      const eps = TIERS
        ? Math.max(1e-7, tierCamDist(currentTier) * 0.01)
        : Math.max(0.5, flyPos.length() * 0.004);
      if (camera.position.distanceTo(flyPos) < eps) flying = false;
    } else if (isZoomingOut) {
      camera.position.lerp(homeVec, 0.05);
      if (camera.position.distanceTo(homeVec) < 1) isZoomingOut = false;
    }

    if (skyPoints) skyPoints.position.copy(camera.position); // 天球以相机为中心 = 无限远
    if (warp.flying) {
      // 飞行过渡期间相机位姿与朝向已由 warp.update 写入（含 camera.lookAt），
      // 跳过 controls.update() 与天球分支：阻尼 / min-max clamp / 球心归零
      // 都会与位姿插值互拽，破坏「一路飞过去并落定」的观感。
    } else if (system.celestial && !globeView()) {
      // 球心视角（单星座页 + 全天星空第二档）：相机固定在球心，OrbitControls
      // 的 update() 会把它拉回 target 周围（实测漂到 target×0.98），整个跳过；
      // 视线方向由 pointermove 直接改 controls.target。切换视角的飞行动画期间
      // 不强行归零，否则从球外飞进来的过程会瞬间跳到球心。
      skyDrag?.inertia();
      if (!(flying && !warp.flying)) camera.position.set(0, 0, 0);
      camera.lookAt(controls.target);
    } else {
      // 天球仪（globe）：相机在球外，OrbitControls 绕球心转 = 视觉上转动整球。
      controls.update();
    }
    updateStarPortraits(dtSec);  // 相机位姿定下来后再判恒星近景显隐与球径
    updateLabels();   // 相机/天体动完再投影，标签才不会慢一帧

    requestAnimationFrame(animate);
    composer.render();
    // 首帧真正画完后收尾跨页隧道：此时画面已就位，收回遮罩不会露出空白。
    if (++_warpFrame === 2) warpArrive();
  }
  // ---------- 天体名字标签（世界坐标投影到屏幕，跟着天体走）----------
  // 全站启用：银河系是一堆无名彩点，太阳系/卫星系统是一串行星与卫星，
  // 就地标注都比"去左边菜单里找"直观。用 DOM 层 + 每帧投影，而不是
  // CSS2DRenderer：能同时跟随轨道运动 / 档位可见性，做屏幕空间避让，
  // 也不必和 composer 后处理抢渲染层。
  function buildBodyLabels() {
    if (new URLSearchParams(location.search).has('debug')) labelProbe = [];
    leadLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    leadLayer.id = 'bodyLabelLeads';
    document.body.appendChild(leadLayer);
    labelLayer = document.createElement('div');
    labelLayer.id = 'bodyLabels';
    document.body.appendChild(labelLayer);

    const add = (id, node, def, typeOverride) => {
      if (def.noLabel) return;   // 星座图里的暗星：不标名，靠左侧菜单查
      const short = shortName(bodyName(def));
      // 宇宙层级页：点小到几乎看不见，所以第二行用文字点出类型与真实直径
      const note = def.labelNote ?? null;
      const el = document.createElement('div');
      el.setAttribute('data-id', id);
      const type = typeOverride ?? bodyType(def);
      el.className = 'bl-item type-' + type + (note ? ' with-note' : '');
      // 按成员自身配色，免得所有星系的标签都是同一种暖黄、又「长得一样」
      if (def.labelColor) el.style.setProperty('--bl-color', def.labelColor);
      const text = document.createElement('span');
      text.className = 'bl-text';
      const name = document.createElement('span');
      name.className = 'bl-name';
      name.textContent = short;
      text.appendChild(name);
      if (note) {
        const sub = document.createElement('span');
        sub.className = 'bl-note';
        sub.textContent = note;
        text.appendChild(sub);
      }
      el.appendChild(text);
      labelLayer.appendChild(el);
      // 名字直接贴真实 3D 球体：不再画任何 DOM 假亮点。
      // 之前用 .bl-anchor 假圆点冒充天体，圆点钉在标签旁、真实球体因 canvas
      // 被 body padding 推到 x+236，用户看到的「天体亮点」根本不是球体本身。
      // 现在 canvas 与投影统一坐标，球在哪，名字就贴在哪。
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', 'bl-lead');
      line.style.display = 'none';
      leadLayer.appendChild(line);
      // 宽度只在构建时量一次（不是每帧），避让和引线都用真实值。
      // 之前按字符估算，中文宽度偏大 10px 左右，导致引线起点落在标签外面、
      // 圆点与天体之间凭空多出一段空隙。
      const w = Math.max(20, el.getBoundingClientRect().width);
      // 全景档所有近邻恒星都投影到太阳附近，卫星系统内卫星群也挤成一团：
      // 避让时优先保留中心天体 / 锚点与有名有姓的深空天体，普通成员让位。
      // 非银河系页里「无 orbit 且无 parent」的就是该子系统中心天体（木星、地球…）。
      const central = id === 'sun' || id === 'sagA' ||
        (!TIERS && !def.orbit && !def.parent);
      const weight = central ? -1
        : (type === 'nebula' || type === 'cluster' || type === 'blackhole') ? 0
        : type === 'star' ? 2 : 1;
      labelRows.set(id, { el, line, node, w, h: note ? 30 : 18, weight });
    };

    for (const [id, node] of byId) add(id, node, node.def);
    // 全天星空：88 个星座名是纯文字标注，不是天体——不造假的 3D 亮点/锚点。
    // 用无网格 Object3D 承载天球上的图案中心位置，复用同一套投影与避让。
    for (const sl of system.skyLabels ?? []) {
      const el = document.createElement('div');
      el.setAttribute('data-id', sl.id);
      // kind:'star' 是贴着真实星点的星名；其余是星座图案名。两者都是纯文字。
      el.className = 'bl-item type-' + (sl.kind === 'star' ? 'star' : 'constellation');
      // 球面上的星座名与左栏同一行为：在当前天球上聚焦该座，不换页。
      if (sl.constel) {
        el.dataset.constellation = sl.constel;
        el.title = isEnglishLang() ? `Focus ${sl.name}` : `聚焦${sl.name}`;
        el.addEventListener('click', (e) => { e.stopPropagation(); focusConstellation(sl.constel); });
      }
      const text = document.createElement('span');
      text.className = 'bl-text';
      const name = document.createElement('span');
      name.className = 'bl-name';
      name.textContent = sl.name;
      text.appendChild(name);
      el.appendChild(text);
      labelLayer.appendChild(el);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', 'bl-lead bl-lead-constel');
      line.style.display = 'none';
      leadLayer.appendChild(line);
      const anchor = new THREE.Object3D();
      anchor.position.set(...sl.position);
      scene.add(anchor);
      labelRows.set(sl.id, {
        el, line, node: { group: anchor },
        w: Math.max(20, el.getBoundingClientRect().width), h: 18,
        weight: 0, offOverride: sl.offOverride ?? 4,
        constel: sl.constel ?? null,
      });
    }
    // 太阳在 hasSun 的系统里是单独建的 sunMesh，不在 system.bodies / byId 中，
    // 这里补一个伪 node，让它也能有名字标签（左侧菜单早就单独列了它）。
    if (system.hasSun && sunMesh && !byId.has('sun')) {
      const def = infoById.get('sun');
      add('sun', { group: sunMesh, mesh: sunMesh, def }, def, 'sun');
    }
  }

  const _labelV = new THREE.Vector3();
  // 仅调试：每帧记录每个标签的圆点/球心/球半径，供 CDP 精确量测锚点误差。
  let labelProbe = null;
  // 名字策略：视野内的天体一律标名，不因天体太小而隐藏（否则看到一堆轨道却
  // 不知有没有天体）。名字重叠时靠贪心避让只留一个，且按「离相机近的优先」，
  // 于是换一个视角、近的天体变了，显示的名字也跟着变。
  function updateLabels() {
    if (!labelLayer) return;
    const hide = (row) => {
      row.el.style.display = 'none';
      row.line.style.display = 'none';
    };
    // renderer 要到 composer.render() 才刷新 matrixWorldInverse；这里在渲染前
    // 投影，必须自己刷一次，否则标签永远慢一帧、拖动时会甩在天体后面。
    camera.updateMatrixWorld();
    const W = window.innerWidth, H = window.innerHeight;
    // 只有银河系页有分档缩放；其它系统页的球体尺寸不随档位变化
    const f = TIERS ? Math.pow(10, -currentTier * 0.8) : 1;
    const tanHalf = Math.tan((camera.fov * DEG) / 2);
    const items = [];
    for (const [id, row] of labelRows) {
      const n = row.node;
      // updateTierVisibility 会把不匹配档位的 group 整体隐藏，标签跟着收起
      if (n.group && !n.group.visible) { hide(row); continue; }
      // 全天页聚焦某座时，标签层只留下这一座的星座名和成员星名，
      // 否则 88 座名字会盖住被高亮的图案。全景时全部照常显示。
      if (focusedConstellation) {
        const cid = row.constel ?? n.def?.constellationId ?? null;
        if (cid !== focusedConstellation) { hide(row); continue; }
      }
      // 必须投影「天体本体」而不是 group：group 是轨道 pivot，公转时位置由
      // n.mesh.position / n.model.position 更新，group 本身一直停在原点附近。
      const obj = n.mesh || n.model || n.anchor || n.group;
      obj.getWorldPosition(_labelV);
      // 天球仪：球壳会遮住背面天体，DOM 标签层却不受 3D 深度影响——
      // 手动剔除背面标签，否则转到某半球时会看到球背面透出来的名字。
      // 球心在原点、星点在半径 R 的球面上：P·Cam > R² 即前半球可见。
      if (globeView() && _labelV.dot(camera.position) <
          system.globe.radius * system.globe.radius * 0.96) {
        hide(row);
        continue;
      }
      const dCam = _labelV.distanceTo(camera.position);
      _labelV.project(camera);
      if (_labelV.z > 1 || _labelV.z < -1 ||
          Math.abs(_labelV.x) > 1.05 || Math.abs(_labelV.y) > 1.05) {
        hide(row);
        continue;
      }
      // 银河系天体用示意光晕直径 glowSize；太阳系/卫星系统用真实球体半径 def.size。
      // pxR 只用来把名字推到球体边缘，不再作为隐藏依据。
      const baseR = n.def?.glowSize ?? n.def?.size ?? 0.4;
      const worldR = TIERS ? baseR * f * 0.5 : baseR;
      const pxR = dCam > 0 ? (worldR / (dCam * tanHalf)) * (H * 0.5) : 0;
      // 深空展示物 / 彗发比核大得多：名字要按它们的外沿外移，别压在图上。
      const sc = deepSkyShowcases.get(id);
      const showcaseR = sc && sc.visible ? 46 : (n.def?.comet ? 24 : 0);
      const isAnchor = !!closeup && id === 'sun'
        && closeup.backdrops[closeup.backdropIndex]?.ids.includes('sun');
      const bodyX = (_labelV.x * 0.5 + 0.5) * W;
      const bodyY = (-_labelV.y * 0.5 + 0.5) * H;
      // 名字紧贴真实 3D 球体边缘：偏移 = 球的屏幕半径 + 一个固定小间隙。
      // 这样远景 1~3px 的球，名字就在它边上 7~9px；近景大球名字贴着球皮；
      // 缩放时随 pxR 连续变化，绝不出现「越缩越远」的固定大空隙。
      // 上限 42px：特写时球可能占几百像素，没必要把名字推那么远，贴球皮即可。
      const sphereR = Math.max(pxR, showcaseR);
      // 星座名是文字标注（无实体球），贴图案中心 4px 即可；天体仍按球皮贴。
      const off = row.offOverride ?? Math.max(7, Math.min(42, sphereR + 5));
      row.el.classList.toggle('backdrop-anchor', isAnchor);
      items.push({
        id, row, off, pxR, sphereR, bodyX, bodyY, dCam,
        sy: bodyY - row.h * 0.5,
        // 选中/锚点最优先，其次中心天体，再按离相机由近到远——近的先把位置占了
        pri: id === `constel:${focusedConstellation}` ? -4
          : id === selected?.id ? -3 : (isAnchor ? -2 : row.weight < 0 ? -1 : 0),
      });
    }
    // 贪心避让：选中 > 锚点 > 中心天体 > 离相机近的优先；同级按距离升序、再按纵坐标。
    // 重叠的后来者收起。换视角后"近"的集合变了，显示的名字也随之不同。
    items.sort((a, b) => a.pri - b.pri || a.dCam - b.dCam || a.sy - b.sy);
    const placed = [];
    // 左侧菜单 z-index 12 会盖住标签层（10）；把它当成一个已占用矩形，
    // 免得名字从菜单边缘露出半截。一次只读，且所有 DOM 写入都在后面。
    const navEl = document.querySelector('.body-nav');
    if (navEl) {
      const r = navEl.getBoundingClientRect();
      placed.push({ x1: r.left - 4, y1: r.top - 2, x2: r.right + 4, y2: r.bottom + 2 });
    }
    // 顶部宇宙导航条同样是不可盖住的 UI 区域
    const uniEl = document.querySelector('.universe-nav');
    if (uniEl) {
      const r = uniEl.getBoundingClientRect();
      placed.push({ x1: r.left - 4, y1: r.top - 2, x2: r.right + 4, y2: r.bottom + 2 });
    }
    for (const it of items) {
      const { id, row, off, pxR, sphereR, bodyX, bodyY, sy } = it;
      // 一个位置放不下就换位置，而不是直接把名字丢掉。候选从"紧贴天体"开始，
      // 依次右/左、上下错开一行；都放不下才收起（此时由更远的天体让位）。
      const dxR = off, dxL = -off - row.w;
      const stepY = row.h + 3;
      const cands = [
        [dxR, 0], [dxL, 0],
        [dxR, -stepY], [dxR, stepY], [dxL, -stepY], [dxL, stepY],
      ];
      let put = null;
      for (const [dx, dy] of cands) {
        const x = bodyX + dx, y = sy + dy;
        if (x < -40 || x + row.w > W - 8 || y < 4 || y + row.h > H - 8) continue;
        const box = { x1: x, y1: y, x2: x + row.w, y2: y + row.h };
        const clash = placed.some((p) =>
          box.x1 < p.x2 + 1 && box.x2 + 1 > p.x1 && box.y1 < p.y2 + 1 && box.y2 + 1 > p.y1);
        if (!clash) { put = { x, y, box, flip: dx < 0 }; break; }
      }
      if (!put) { hide(row); continue; }
      placed.push(put.box);
      row.el.style.display = '';
      row.el.classList.toggle('flip', put.flip);
      row.el.style.transform = `translate(${Math.round(put.x)}px, ${Math.round(put.y)}px)`;
      // 引线从球心连到标签框靠近天体那一侧的边缘中点。名字已按 pxR 贴球皮，
      // 这条线通常只有几个像素，仅当避让把名字挪开时才变长、提示归属。
      const ex = put.flip ? Math.round(put.x) + row.w : Math.round(put.x);
      const ey = put.y + row.h * 0.5;
      // 真值探针：bodyX/Y 是天体世界坐标投影（canvas 已对齐视口，故等于屏幕坐标），
      // labelNear = 标签框靠近球心一侧的边缘 X，textGap = 名字框到球皮的像素间隙。
      // 验证脚本用「截图里的真实球体像素中心」而非本探针自证，探针仅辅助定位。
      if (labelProbe) labelProbe.push({
        id,
        name: row.el.querySelector('.bl-name')?.textContent,
        bodyX: +bodyX.toFixed(2), bodyY: +bodyY.toFixed(2),
        labelX: +ex.toFixed(2), labelY: +ey.toFixed(2),
        pxR: +pxR.toFixed(2), sphereR: +sphereR.toFixed(2), off,
        textGap: +(Math.abs(ex - bodyX) - sphereR).toFixed(2),
      });
      const dx = ex - bodyX, dy = ey - bodyY;
      const len = Math.hypot(dx, dy);
      if (len < 2) { row.line.style.display = 'none'; continue; }
      row.line.setAttribute('x1', bodyX.toFixed(2));
      row.line.setAttribute('y1', bodyY.toFixed(2));
      row.line.setAttribute('x2', ex.toFixed(2));
      row.line.setAttribute('y2', ey.toFixed(2));
      row.line.style.display = '';
    }
  }

  // ---------- 左侧天体快捷菜单 + 顶部宇宙导航 + 底部比例尺条 + 名字标签（注入式）----------
  buildBodyNav();
  if (system.id === ALL_SKY_ID) syncConstellationNav();
  buildBodyLabels();
  // 面包屑 / 上下级 / 宇宙地图：所有页面统一挂载，位置完全由注册表驱动
  mountUniverseNav({ currentId: currentNodeId });

  let scaleBar = null;
  function buildScaleBar() {
    // 比例尺只保留「− 当前尺度 ＋」三个元素，固定在右下角当参考。
    // 6 档按钮、说明文字、「换个背景」按钮、折叠胶囊全部去掉：它们把主屏
    // 中间整条挡住，在手机上占地比 3D 画面还多。
    if (!TIERS || TIERS.length < 2) return;
    const bar = document.createElement('div');
    bar.id = 'scaleBar';
    bar.className = 'scale-bar';
    const compact = document.createElement('div');
    compact.className = 'sb-compact';
    const sbMinus = document.createElement('button');
    sbMinus.type = 'button';
    sbMinus.className = 'sb-minus';
    sbMinus.textContent = '−';          // 缩小：往更大尺度切一档
    sbMinus.title = t('scaleMinus');
    sbMinus.setAttribute('aria-label', t('scaleMinus'));
    const sbNow = document.createElement('span');
    sbNow.className = 'sb-now';
    const sbPlus = document.createElement('button');
    sbPlus.type = 'button';
    sbPlus.className = 'sb-plus';
    sbPlus.textContent = '+';           // 放大：往更小尺度切一档
    sbPlus.title = t('scalePlus');
    sbPlus.setAttribute('aria-label', t('scalePlus'));
    const stepTier = (dir) => {
      // 点加减时若正跟随某天体，先退出聚焦再切宏观档位。
      if (follow) stopFollow();
      const next = Math.max(0, Math.min(TIERS.length - 1, currentTier + dir));
      if (next === currentTier) return;
      // 一键跃迁：光条穿越到目标档位；跃迁进行中不重复触发。
      if (!warpToTier(next)) applyTier(next, { instant: true });
    };
    sbMinus.onclick = (e) => { e.stopPropagation(); stepTier(-1); };
    sbPlus.onclick = (e) => { e.stopPropagation(); stepTier(1); };
    compact.append(sbMinus, sbNow, sbPlus);
    bar.appendChild(compact);
    document.body.appendChild(bar);
    scaleBar = bar;
  }
  // 背景方位不再有 UI：进入特写时后台随机选一次，用户不能也不需要手动切换。
  // 保留这个空函数，是为了不改动散落在 stopFollow / setStarCloseup 等处的调用点。
  function updateBackdropUI() { /* intentionally empty */ }
  function updateScaleBarUI(i, spanOverride = null) {
    if (!scaleBar) return;
    // 特写时显示真实视野跨度，宏观档位时显示档位短标签。
    const now = scaleBar.querySelector('.sb-now');
    if (now) now.textContent = spanOverride != null ? spanText(spanOverride) : tierShort(TIERS[i]);
  }
  buildScaleBar();

  // 从手机旋转/放大到桌面时，把移动端默认收起的左侧栏展开（桌面可再手动折叠）。
  let _wasCompact = compactUI();
  window.addEventListener('resize', () => {
    const compact = compactUI();
    if (_wasCompact && !compact) {
      document.getElementById('bodyNav')?.classList.remove('collapsed');
    }
    _wasCompact = compact;
  });

  // 深链必须等首帧把开普勒轨道位置写进 group 后再取世界坐标：
  // 否则 getWorldPosition() 还是 (0,0,0)，相机会被推到太阳表面、整屏糊成黄色（实测过）。
  requestAnimationFrame(() => {
  // ---------- ?body=<id> / #<id> / ?focus=<id> / ?scale=<spanLy> 深链 ----------
  // 银河系页：?scale= 直接定位档位（用于博客 iframe 与逐档截图）；
  // 指定天体则自动切到它所属档位并把观察焦点移过去，背景与其它天体照常保留。
  // deepBody 解析出的是页内 ID；cosmos 页的动态成员没进注册表，按原样走 focus 兜底。
  const params = new URLSearchParams(location.search);
  const focusId = deepBody ? deepBody.id
    : (params.get('body') || params.get('focus') || location.hash.slice(1));
  const scaleParam = params.get('scale');

  // 星座天球视角的单星深链（?body=hip_<HIP>）：只把视线转到该星方向。
  // 绝不能走 focusInstant()/TIERS 那套——那是公转页的规矩，会把相机从球心
  // 飞到天体旁边并启动跟随；天球页相机必须锁在原点，否则投影图案整个散掉。
  let constelFocused = false;
  if (system.celestial && /^hip_\d+$/.test(String(focusId ?? ''))) {
    const def = infoById.get(focusId);
    if (def?.celestialPos) {
      skyDrag?.stop();
      if (globeView()) {
        // 天球仪：把相机沿该星方向摆到球外、看向球心 = 转动球体让该星正对镜头。
        const dir = new THREE.Vector3(...def.celestialPos).normalize();
        controls.target.set(0, 0, 0);
        camera.position.copy(dir.multiplyScalar(camera.position.length()));
        camera.lookAt(controls.target);
      } else {
        controls.target.set(def.celestialPos[0], def.celestialPos[1], def.celestialPos[2]);
        camera.position.set(0, 0, 0);
        camera.lookAt(controls.target);
      }
      selected = def;
      setActiveShowcase(focusId);
      showInfo(def);
      constelFocused = true;
    }
  }

  // 即时到位（不走相机飞行）：外链打开或改 hash 时要立刻看到天体，而不是等几秒飞过去。
  // 复现「点击该天体后」的界面：相机对准、镜头随行、菜单高亮、信息卡展开。
  function focusInstant(id) {
    const def = infoById.get(id);
    const obj = focusObjectOf(id);
    if (!def || !obj) return false;
    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    controls.target.copy(wp);
    // 与 focusOn 同一套取景距离：旧的固定 2 单位比地球本体还小，
    // 相机贴在球内部反而什么都看不见；彗星还要按彗尾长度退开。
    const offset = followDistance(def);
    // 站在天体「朝中心天体」的一侧、略偏切向与上方：中心光源落在相机背后，
    // 看到的是被照亮的一面，而且太阳不会进入画面把它糊满。
    // 不能用「当前相机位置 - 天体」当方向，轨道相位不同结果不可控（实测会贴进太阳）。
    const radial = wp.clone();
    let dir;
    if (radial.lengthSq() < 1e-6) {
      dir = new THREE.Vector3(...(system.camera?.position ?? [-0.83, 0.55, 0.06])).normalize();
    } else {
      radial.normalize();
      const tangent = new THREE.Vector3().crossVectors(radial, new THREE.Vector3(0, 1, 0));
      if (tangent.lengthSq() < 1e-6) tangent.set(1, 0, 0);
      dir = radial.clone().multiplyScalar(-0.55)
        .addScaledVector(tangent.normalize(), 0.6)
        .add(new THREE.Vector3(0, 0.42, 0))
        .normalize();
    }
    const want = dir.multiplyScalar(offset);
    camera.position.copy(wp).add(want);
    camera.lookAt(wp);
    selected = def;
    beginFollow(def, obj, want, 'instant');
    setActiveShowcase(id);
    highlightNav(id);
    showInfo(def);
    return true;
  }

  if (TIERS) {
    let initTier = 0;
    if (scaleParam) {
      const found = TIERS.findIndex((t) => String(t.spanLy) === scaleParam || t.short === scaleParam);
      if (found >= 0) initTier = found;
    }
    let focusWp = null;
    if (focusId && infoById.has(focusId)) {
      const def = infoById.get(focusId);
      if (!scaleParam) initTier = currentTier;  // 无显式 ?scale= 时只定位到当前尺度，不自动跳近照
      const obj = focusObjectOf(focusId);
      if (obj) {
        scene.updateMatrixWorld(true);
        focusWp = new THREE.Vector3();
        obj.getWorldPosition(focusWp);
      }
    }
    applyTier(initTier, { instant: true, focus: focusWp ?? undefined });
    if (focusId && infoById.has(focusId) && focusWp) {
      const def = infoById.get(focusId);
      selected = def;
      const obj = focusObjectOf(focusId);
      if (obj) {
        // 统一入口：深链 / hash 也只做「定位」，近照交给信息卡按钮（与点击行为一致）
        beginFollow(def, obj, null, 'keep');
      }
      setActiveShowcase(focusId);
      highlightNav(focusId);
      showInfo(def);
    }
  } else if (focusId && !constelFocused) {
    focusInstant(focusId);
  }

  // 同一页面内改 hash 即可切换天体（iframe 里无需刷新页面），同样即时到位
  window.addEventListener('hashchange', () => {
    const id = resolveBody(location.hash)?.id ?? location.hash.slice(1);
    if (!id || !infoById.has(id)) return;
    const def = infoById.get(id);
    if (system.celestial && def?.celestialPos) {
      skyDrag?.stop();
      if (globeView()) {
        const dir = new THREE.Vector3(...def.celestialPos).normalize();
        controls.target.set(0, 0, 0);
        camera.position.copy(dir.multiplyScalar(camera.position.length()));
        camera.lookAt(controls.target);
      } else {
        controls.target.set(...def.celestialPos);
        camera.position.set(0, 0, 0);
        camera.lookAt(controls.target);
      }
      selected = def;
      showInfo(def);
      return;
    }
    // hash 变化 / 深链即时到位：不播跃迁，避免分享链接打开时先模糊一秒。
    if (TIERS) selectBody(id, { close: true, warp: false });
    else focusInstant(id);
  });
  });

  // ---------- 滚轮：跨 10× 自动切档 + 现有 zoomOutTo 边界 ----------
  // 卫星/行星系统页行为完全不变；银河系页由 animate() 在 controls.update() 后判档。
  // 上浮 / 下钻边界一律从宇宙层级注册表推导：
  // 太阳系 → 银河系 → 本星系群 → 室女座 → 拉尼亚凯亚 → 宇宙，任意一层都能继续走。
  // 旧字段只作为页面未被注册表收录时的兜底。
  const zoomInUrl = childHref(currentNodeId);
  const zoomOutUrl = parentHref(currentNodeId)
    ?? system.parentSystem?.url ?? system.zoomOutTo?.url;
  window.addEventListener('wheel', (e) => {
    if (system.celestial) return;  // 天球视角：跨度固定，滚轮不切档/不缩放
    if (e.target && e.target.closest && e.target.closest('#bodyNav, #scaleBar')) return;
    // OrbitControls 的 wheel 监听挂在 canvas（target 阶段），本监听挂在 window
    // （冒泡阶段），执行到这里时 dolly 已完成，读到的相机距离就是本帧真实值。
    // 判定必须在事件里同步做且瞬间切档：若交给动画帧 + 飞行动画，飞行 lerp 会把
    // dolly 抵消，相机距离永远到不了边界（实测缩小到顶 60 次都没切回上一档）。
    // 跃迁进行中吞掉滚轮：OrbitControls 仍会 dolly，但不再重复触发切档/跳页，
    // 否则一次穿越会被连续滚轮打断、叠加成多次跳变。
    if (warp.active) return;
    const d = camera.position.distanceTo(controls.target);
    // 用户往回缩到基准机位内侧，视为新一轮观察：恢复跨层确认。
    if (zoomOutStay && e.deltaY < 0 && d < zoomOutBaseMax * 0.85) {
      resetZoomOutStay(zoomOutBaseMax);
    }
    if (TIERS) {
      // 跟随态：固定倍率的连续对数缩放。缩放跟「周围有没有邻居」完全无关 ——
      // 三维背景里的远处天体一直都在，1 / 10 / 100 光年想停就停，不跳档。
      if (follow) {
        const { minLy, maxLy } = zoomBounds();
        const dLy = focusDistanceLy();
        // 恒星特写：球已退化成一个点，就没理由再把镜头锁在这颗星上。
        // 再往外滚一格即原地松绑（约 3 格，和星云 / 黑洞一致）；旧实现必须
        // 一路缩到 10 万光年（22+ 格）才解锁，正是「只有恒星像被锁住」的根因。
        if (e.deltaY > 0 && closeup && dLy >= closeup.revealLy * 1.5) {
          stopFollow(); return;
        }
        // 一路缩回 10 万光年全景后，退出跟随交给宏观 6 档浏览
        if (e.deltaY > 0 && dLy >= maxLy * 0.995) { stopFollow(); return; }
        flyFocusTo(continuousZoom(dLy, e.deltaY, {
          minLy, maxLy, ratio: DEFAULT_ZOOM_RATIO,
        }));
        return;
      }
      const base = tierCamDist(currentTier);
      if (e.deltaY < 0 && d <= base / 10) {
        if (currentTier < TIERS.length - 1) warpToTier(currentTier + 1);
        else {
          // 最内档继续放大 → 下钻到下一级（银河系→太阳系、本星系群→银河系…）
          const sunDef = infoById.get('sun');
          const sunChild = zoomInUrl ?? sunDef?.childSystem;
          if (sunChild) {
            // 下钻走飞行过渡：镜头真实飞向太阳（下一级系统的中心），落定瞬间导航。
            navigateWithWarp(sunChild, flyTargetFor(sunDef, 'sun'), 1, true);
          }
        }
      } else if (e.deltaY > 0 && d >= controls.maxDistance * 0.985) {
        // 往外滚到本档最外边界才切回上一档，沿用既有 zoomOutTo「到顶即退出」约定。
        if (currentTier > 0) warpToTier(currentTier - 1);
        else if (zoomOutUrl) {
          if (zoomOutStay) extendZoomOutCeiling(false);
          else navigateWithWarp(zoomOutUrl, null, -1, true);
        }
      }
      return;
    }
    if (zoomOutUrl && d >= controls.maxDistance * 0.985 && e.deltaY > 0) {
      if (zoomOutStay) extendZoomOutCeiling(false);
      else navigateWithWarp(zoomOutUrl, null, -1, true);
    }
  }, { passive: true });

  // ?debug=1 暴露只读状态，供真实浏览器 / CDP 验证跟随镜头；默认不挂到 window。
  if (new URLSearchParams(location.search).has('debug')) {
    window.__astro = {
      get state() {
        return {
          paused,
          elapsedDays,
          // AU 级双星页：CDP 用 orbitPositions 逐帧比对，确认两星确实在动
          // 且始终分居质心两侧（不是静态摆位、也不是一颗绕静止主星）。
          orbitClock: system.orbitClock ?? null,
          orbitPairs: system.orbitPairs ?? [],
          // 层级恒星系统：逐 body 的显示系数与 parent 链，供 CDP 验证
          // 惯性子框架、跨层压缩与 ?scale=real 开关确实接到了渲染层。
          orbitDisplay: Object.fromEntries([...byId]
            .filter(([, n]) => n.def?.orbit)
            .map(([id, n]) => [id, n.def.orbit.displayScale ?? 1])),
          orbitTree: (system.bodies ?? [])
            .filter((b) => b.parent)
            .map((b) => ({
              id: b.id, parent: b.parent,
              inertial: b.inertialParent === true,
              depth: b.hierarchyDepth ?? null,
            })),
          clockPaused,
          // 含不带 orbit 的根质心：层级质心守恒需要它的世界坐标当基准。
          orbitPositions: Object.fromEntries([...byId]
            .map(([id, n]) => {
              const v = new THREE.Vector3();
              (n.mesh ?? n.anchor).getWorldPosition(v);
              return [id, v.toArray()];
            })),
          selected: selected?.id ?? null,
          following: follow?.id ?? null,
          followMotion: settings.followMotion,
          // 星际跃迁：CDP 用 active/strength/t 验证峰值切档与光条强度包络
          warp: warp.state,
          // 飞行过渡：CDP 用 warpFlying 确认跨页下钻进入相机飞行模式（区别于纯星场出场）
          warpFlying: warp.flying,
          camera: camera.position.toArray(),
          target: controls.target.toArray(),
          zoomBounds: {
            max: +controls.maxDistance.toFixed(2),
            base: +zoomOutBaseMax.toFixed(2),
            stay: zoomOutStay,
          },
          // 恒星近景 LOD：真实浏览器 / CDP 用来验证「大档零球、特写唯一球」
          portraitCount: starPortraits.size,
          tierIndex: currentTier,
          portraitSpanLy: effectiveSpanLy(focusDistanceLy(), camera.fov),
          focusDistanceLy: focusDistanceLy(),
          closeup: closeup ? {
            defId: closeup.defId,
            backdropIndex: closeup.backdropIndex,
            backdrops: closeup.backdrops.map((b) => ({ ids: b.ids, core: b.core, score: b.score })),
          } : null,
          // 星座天球视角：确认「相机在球心、星按方向投影、连线已渲染」
          celestial: system.celestial ?? null,
          // 全天星空双视角：当前档位 + FOV + 球壳可见性 + 相机到球心距离
          viewMode,
          fov: +camera.fov.toFixed(1),
          globe: system.globe ? {
            shell: !!globeShell && globeShell.visible,
            rim: !!globeRim && globeRim.visible,
            eclipticSegments: (scene.getObjectByName('globe:ecliptic')?.geometry?.attributes?.position?.count ?? 0) / 2,
            camDist: +camera.position.length().toFixed(2),
            minDistance: +controls.minDistance.toFixed(2),
          } : null,
          constellationLines: constellationLines
            ? constellationLines.geometry.attributes.position.count / 2 : 0,
          // 全天页的当前星座聚焦：id + 高亮覆盖层规模 + 底图压暗程度
          constellationFocus: {
            id: focusedConstellation,
            lines: focusArcGroup?.userData.arcCount ?? 0,
            sourceLines: focusedConstellation
              ? system.constelFocus[focusedConstellation]?.lines?.length ?? 0 : 0,
            points: focusStarOverlay?.userData.memberCount ?? 0,
            region: !!focusRegionMesh,
            regionTris: focusRegionMesh?.children?.[0]?.geometry?.attributes?.position?.count / 3 ?? 0,
            regionOpacity: focusRegionMesh?.children?.[0]?.material?.opacity ?? null,
            regionHull: focusedConstellation
              ? system.constelFocus[focusedConstellation]?.profile?.hull?.length ?? 0 : 0,
            heroes: focusedConstellation
              ? system.constelFocus[focusedConstellation]?.profile?.heroes?.length ?? 0 : 0,
            cardVisible: document.getElementById('constelCard')?.classList.contains('show') ?? false,
            baseOpacity: constellationLines
              ? +constellationLines.material.opacity.toFixed(2) : null,
          },
          celestialDirections: system.celestial
            ? [...byId.entries()].map(([id, n]) => ({
                id,
                pos: n.group.position.toArray().map((v) => +v.toFixed(4)),
              }))
            : [],
          zoomMode: follow ? 'continuous' : 'tiers',
          backdropDir: closeup?.backdrops[closeup.backdropIndex]?.dir ?? null,
          backdropCount,
          // 焦点 1 光年以外、仍落在视锥里的天体：验证「小尺度也有三维背景」
          distantVisible: (() => {
            if (!follow) return [];
            scene.updateMatrixWorld(true);
            follow.object.getWorldPosition(_focusWp);
            const out = [];
            for (const [id, n] of byId) {
              if (!n.group.visible) continue;
              n.group.getWorldPosition(_bodyWp);
              const dLy = _bodyWp.distanceTo(_focusWp) / UNITS_PER_LY;
              if (dLy > 1) out.push({ id, dLy: +dLy.toFixed(3), ndc: projectBody(_bodyWp) });
            }
            return out.sort((a, b) => a.dLy - b.dLy);
          })(),
          cameraNear: camera.near,
          fieldPoints: (galaxyField
            ? (() => { let n = 0; galaxyField.traverse((o) => { if (o.isPoints) n += o.geometry.attributes.position.count; }); return n; })()
            : 0),
          // 可观测宇宙视觉验收：光边 / 细丝 / CMB 与主题色光晕是否建出来。
          // circles 保留为 0 断言——大圆参考线已按用户要求移除。
          // 呼吸动画直接改 opacity，可被采样。
          universeVisuals: (() => {
            if (system.universeNodeId !== 'universe' || !galaxyField) return null;
            const find = (n) => galaxyField.getObjectByName(n) ?? null;
            let circles = 0;
            galaxyField.traverse((o) => { if (o.name === 'universe:great-circle') circles++; });
            return {
              limb: !!find('universe:limb'),
              limbOpacity: find('universe:limb')?.material?.opacity ?? null,
              circles,
              webThreads: find('universe:web')?.userData?.webThreads ?? 0,
              webSegments: find('universe:web-lines')?.userData?.webSegments ?? 0,
              cmb: !!find('universe:cmb'),
              navHalos: [...byId.values()].filter((n) => !!n.navHalo).length,
              rotateSpeed: system.galaxy?.rotateSpeed ?? 0,
            };
          })(),
          // 目录点云（HYG 星场 / OpenNGC 深空）按名字前缀识别：本该只出现在
          // 银河系本地星场页。上层 cosmos 页此数组应为空，用来验证点球不再串场。
          catalogClouds: (galaxyGroup
            ? galaxyGroup.children
              .filter((o) => o.isPoints && o.name && o.name.startsWith('catalog:'))
              .map((o) => ({ name: o.name, count: o.geometry.attributes.position.count }))
            : []),
          // 上层结构页的 2MRS 真实成员星系点数；银河系/太阳系页应为 0
          twoMrsPoints: twoMrsCloud ? twoMrsCloud.geometry.attributes.position.count : 0,
          deepClouds: deepClouds.map((c) => ({ name: c.name, count: c.geometry.attributes.position.count })),
          // 结构背景层可见性：宇宙层级页的结构点云（宇宙网 / 拉尼亚流域 / 星系团 /
          // 可观测宇宙视界球 / 2MRS / 深空星表）只在全景档显示，内档整体隐藏。
          // 供浏览器验证「星点不再穿视图、视界球不再挂到更小档位」。
          structCloud: {
            hasKind: !!system.galaxy?.kind,
            galaxyField: galaxyField ? galaxyField.visible : null,
            twoMrs: twoMrsCloud ? twoMrsCloud.visible : null,
            deep: deepClouds.map((c) => c.visible),
          },
          visibleBodies: [...byId.entries()]
            .filter(([, n]) => n.group.visible).map(([id]) => id),
          visiblePortraits: [...starPortraits.values()].filter((p) => p.group.visible).length,
          closeups: [...starPortraits.entries()]
            .filter(([, p]) => p.group.visible)
            .map(([id, p]) => ({
              id,
              radius: p.group.scale.x,
              radiusLy: p.group.scale.x / UNITS_PER_LY,
              opacity: p.sphere.material.opacity,
            })),
        };
      },
      // 跃迁测试钩子（仅调试）：主动触发到目标档位的跃迁，供 CDP 验证峰值切档
      warpTo: (i) => warpToTier(i),
      // 瞬时切档钩子（仅调试）：跳过跃迁动画直接落定到目标档，供 CDP 确定性验证
      // 各档位可见性。warpTo() 是动画，sleep 不足会读到旧档，验证不可信。
      setTierInstant: (i) => applyTier(i, { instant: true }),
      // 模拟用户点击天体（仅调试）：进入跟随态，供 CDP 验证跟随态连续缩放下
      // 结构天体/点云是否仍挂屏——这是「拉尼亚球体一直往下显示」的真实路径。
      selectBody: (id) => selectBody(id),
      // 模拟跟随态下滚轮连续缩放（仅调试）：直接驱动 flyFocusTo 缩到指定光年。
      flyFocusTo: (ly) => flyFocusTo(ly),
      // 立即设置跟随距离（仅调试）：绕过 flyFocusTo 的 lerp 动画，直接把
      // follow.offset/want 设到指定光年并停止 isMoving。诊断脚本用它确定性
      // 验证「视野缩到几光年」时结构天体/点云是否还挂屏，不依赖动画帧收敛。
      // 必须同时更新 camera.position / controls.target / follow.lastPos，否则
      // 下一帧 updateFollow 会检测到 userMoved（相机位置与 offset 不一致），
      // 把 offset 覆盖回相机当前偏移，距离又回到原值。
      setFollowDistanceInstant: (ly) => {
        if (!follow) return false;
        const dUnits = Math.max(1e-15, ly * UNITS_PER_LY);
        const wp = new THREE.Vector3();
        follow.object.getWorldPosition(wp);
        const dir = follow.offset.clone();
        if (dir.lengthSq() < 1e-30) dir.set(0, 0.42, 1);
        dir.normalize().multiplyScalar(dUnits);
        follow.offset.copy(dir);
        follow.want.copy(dir);
        follow.lastPos.copy(wp);
        controls.target.copy(wp);
        camera.position.copy(wp).add(dir);
        camera.lookAt(wp);
        isMoving = false;
        return true;
      },
      // 暴露场景（仅调试）：供 CDP 遍历整个 scene，dump 所有可见的 mesh/sprite/points，
      // 不依赖 visibleBodies（那只统计 byId 锚点），找出其他渲染球体的路径。
      scene,
      renderer,
      camera,
      // 仅调试：冻结公转时钟，让「读坐标→截图」两帧间天体不移动，做同帧像素验证。
      freezeClock: (on = true) => { clockPaused = !!on; },
      labelProbe: () => labelProbe?.slice() ?? null,
      // OpenNGC 深空点云（仅调试）：暴露 pick(i) 让 CDP 直接验证「点中深空点 → 信息卡」链路
      openngc: {
        count: OPENNGC_META.ids.length,
        catZh: OPENNGC_META.catZh,
        meta: OPENNGC_META,
        makeDef: makeOpenNgcDef,
        pick: handleDeepSkyPick,
      },
    };
  }

  animate();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    updateCometViewport(camera, window.innerHeight);
  });

  return { scene, camera, renderer, nodes, settings };
}
