/**
 * 取景预设与连续缩放导航的纯数学验证（无浏览器 / 无 WebGL）。
 *
 * 覆盖用户三条核心诉求的数学等价断言：
 *  1. 帧链从地球特写连续铺到可观测宇宙，距离严格递增（不存在断层）；
 *  2. 连续缩放 + 帧间插值：任意小步长下 target / camPos 无跳变；
 *  3. 天体聚焦路径：地球→火星先经过太阳系全景，行星→比邻星经过太阳邻域。
 */
// 注意：不使用 buildSceneRegistry()——solar.js 含 Vite 静态资源导入（/images/*.jpg），
// Node 无法直接加载。这里用 compress-coord 的真实压缩函数构造等价注册表，
// 验证目标（view-presets 的取景数学）不受影响。
import {
  compressRadius,
  compressRadiusSun,
  compressDistance,
  SUN_RADIUS_KM,
  SOLAR_SCALE,
} from '../src/compress-coord.js';
import {
  buildViewFrames,
  zoomDistance,
  frameAtDistance,
  nearestFrameId,
  frameForBody,
  buildFocusPath,
  viaFrameFor,
  stepFrame,
  lodForDistance,
  closeupDistance,
  spanForDistance,
  distanceForSpan,
  bodyPixelHeight,
  FOV_DEG,
} from '../src/view-presets.js';

let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const scale = (v, s) => v.map((x) => x * s);

// 与 scene-registry.js 一致的真实压缩值（来自 check-registry.mjs 已验证的标定）
const registry = {
  byId: new Map([
    ['sun', { id: 'sun', name: '太阳', kind: 'star', radius: compressRadius(SUN_RADIUS_KM), orbit: null, pos: [0, 0, 0] }],
    ['earth', { id: 'earth', name: '地球', kind: 'planet', systemId: 'solar', parent: 'sun', radius: compressRadius(6371), orbit: { a: 1 * SOLAR_SCALE }, pos: null }],
    ['mars', { id: 'mars', name: '火星', kind: 'planet', systemId: 'solar', parent: 'sun', radius: compressRadius(3390), orbit: { a: 1.524 * SOLAR_SCALE }, pos: null }],
    ['neptune', { id: 'neptune', name: '海王星', kind: 'planet', systemId: 'solar', parent: 'sun', radius: compressRadius(24622), orbit: { a: 30.07 * SOLAR_SCALE }, pos: null }],
    ['proxima', { id: 'proxima', name: '比邻星', kind: 'star', radius: compressRadiusSun(0.154), orbit: null,
      pos: scale(norm([0.7, -0.6, 0.38]), compressDistance(4.24)) }],
    ['sagA', { id: 'sagA', name: '银心', kind: 'galaxy-center', radius: 1.1, orbit: null, pos: null }],
  ]),
};
// buildViewFrames 需要 sagA 有 pos 时才以其为远景 target；这里给一个等价的银心位置
const sunToCenter = scale(norm([0.7, -0.6, 0.38]), compressDistance(8.2 * 3261.56));
registry.byId.get('sagA').pos = sunToCenter;

const frames = buildViewFrames(registry);

// target 当前世界位置：绝对天体取 pos，轨道天体取 orbit.a 简化为 [a,0,0]
const positions = {};
for (const f of frames) {
  const e = registry.byId.get(f.targetId);
  if (!e) continue;
  positions[f.targetId] = e.orbit
    ? [e.orbit.a, 0, 0]
    : [...e.pos];
}

console.log('\n=== 1. 取景帧链 ===');
console.log('  帧链:', frames.map((f) => `${f.id}(${f.distance.toFixed(2)})`).join(' → '));
check('帧链非空', frames.length >= 8, `${frames.length} 帧`);
let strictlyIncreasing = true;
for (let i = 1; i < frames.length; i++) {
  if (!(frames[i].distance > frames[i - 1].distance)) { strictlyIncreasing = false; break; }
}
check('距离严格递增', strictlyIncreasing);
const tiers = new Set(frames.map((f) => f.tier));
check('层级覆盖完整', ['body', 'system', 'neighborhood', 'galaxy', 'group', 'universe'].every((t) => tiers.has(t)),
  [...tiers].join(','));
check('首帧是地球特写', frames[0].id === 'earth-closeup');
check('末帧是可观测宇宙', frames[frames.length - 1].id === 'universe');
check('dir 均为单位向量', frames.every((f) => Math.abs(Math.hypot(...f.dir) - 1) < 1e-9));

console.log('\n=== 2. 连续对数缩放 ===');
const d0 = frames[0].distance;
const z1 = zoomDistance(d0, 10, frames);
const z2 = zoomDistance(z1, 10, frames);
check('deltaY>0 距离增大', z1 > d0, `${d0.toFixed(4)} → ${z1.toFixed(4)}`);
check('连续缩放单调', z2 > z1);
check('小步长变化小', z1 / d0 < 1.1, `倍率 ${(z1 / d0).toFixed(3)}`);
const zin1 = zoomDistance(z1, -10, frames);
check('deltaY<0 距离减小', zin1 < z1);
check('缩放可逆', Math.abs(zin1 - d0) < 1e-9, `${zin1.toFixed(6)} vs ${d0.toFixed(6)}`);
const maxD = frames[frames.length - 1].distance * 1.6;
const huge = zoomDistance(maxD, 1e6, frames);
check('缩放上限 clamp', huge <= maxD + 1e-6, `${huge.toFixed(0)} ≤ ${maxD.toFixed(0)}`);
const minD = frames[0].distance * 0.2;
const tiny = zoomDistance(minD, -1e6, frames);
check('缩放下限 clamp', tiny >= minD - 1e-9);

console.log('\n=== 3. 帧间插值无跳变（核心：从地球连续缩小到太阳系）===');
const sample = [];
for (let d = frames[0].distance * 0.5; d < frames[2].distance * 1.5; d *= 1.03) {
  sample.push({ d, frame: frameAtDistance(frames, d, positions) });
}
let maxTargetJump = 0, maxCamJump = 0;
for (let i = 1; i < sample.length; i++) {
  const a = sample[i - 1].frame, b = sample[i].frame;
  const tj = Math.hypot(b.target[0] - a.target[0], b.target[1] - a.target[1], b.target[2] - a.target[2]);
  const cj = Math.hypot(b.camPos[0] - a.camPos[0], b.camPos[1] - a.camPos[1], b.camPos[2] - a.camPos[2]);
  maxTargetJump = Math.max(maxTargetJump, tj);
  maxCamJump = Math.max(maxCamJump, cj);
}
check('target 插值无跳变', maxTargetJump < 0.3,
  `3% 步长下最大跳变 ${maxTargetJump.toFixed(4)} 场景单位`);
check('camPos 连续', maxCamJump < 1.5,
  `3% 步长下最大位移 ${maxCamJump.toFixed(4)}`);
check('camPos = target − dir×distance', sample.every(({ d, frame }) => {
  const expect = frame.target.map((v, k) => v - frame.dir[k] * d);
  return Math.hypot(...expect.map((v, k) => v - frame.camPos[k])) < 1e-9;
}));
const atEarth = frameAtDistance(frames, frames[0].distance, positions);
check('地球特写帧 target = 地球', Math.hypot(
  atEarth.target[0] - positions.earth[0],
  atEarth.target[1] - positions.earth[1],
  atEarth.target[2] - positions.earth[2]
) < 1e-9);
const atSolar = frameAtDistance(frames, frames[2].distance, positions);
check('太阳系帧 target = 太阳', Math.hypot(...atSolar.target) < 1e-9);

console.log('\n=== 4. 天体聚焦路径（地球→火星先回太阳系）===');
const earthFrame = frameForBody(registry, 'earth');
const marsFrame = frameForBody(registry, 'mars');
const proxFrame = frameForBody(registry, 'proxima');
check('地球特写帧生成', !!earthFrame && earthFrame.targetId === 'earth');
check('特写距离 = 9R', Math.abs(earthFrame.distance - closeupDistance(registry.byId.get('earth').radius)) < 1e-9,
  `${earthFrame.distance.toFixed(4)}`);
const viaEM = viaFrameFor(frames, earthFrame.distance, marsFrame.distance,
  { toEntry: registry.byId.get('mars') });
check('地球→火星共同祖先 = 太阳系全景', viaEM === 'solar-system', `→ ${viaEM}`);
const pathEM = buildFocusPath(frames, earthFrame.distance, marsFrame, { via: viaEM });
check('地球→火星路径含中转帧', pathEM.length === 2 && pathEM[0].id === 'solar-system' && pathEM[1].id === 'body:mars',
  pathEM.map((f) => f.id).join(' → '));
const viaEP = viaFrameFor(frames, earthFrame.distance, proxFrame.distance,
  { toEntry: registry.byId.get('proxima') });
check('地球→比邻星共同祖先 = 太阳邻域', viaEP === 'solar-neighborhood', `→ ${viaEP}`);
const pathEP = buildFocusPath(frames, earthFrame.distance, proxFrame, { via: viaEP });
check('地球→比邻星路径含太阳邻域', pathEP[0]?.id === 'solar-neighborhood',
  pathEP.map((f) => f.id).join(' → '));

console.log('\n=== 5. 层级导航与 LOD ===');
check('nearestFrameId 精确定位', nearestFrameId(frames, frames[4].distance) === frames[4].id);
check('stepFrame +1 下钻', stepFrame(frames, frames[2].distance, 1) === frames[3].id);
check('stepFrame -1 上浮', stepFrame(frames, frames[2].distance, -1) === frames[1].id);
check('stepFrame 边界返回 null', stepFrame(frames, frames[0].distance, -1) === null);
const lodNear = lodForDistance(frames, frames[2].distance);
const lodFar = lodForDistance(frames, frames[3].distance * 2);
check('太阳系内有轨道线', lodNear.orbitLines && lodNear.planetBodies);
check('拉远后轨道线消失', !lodFar.orbitLines, `distance=${(frames[3].distance * 2).toFixed(0)}`);
check('拉远后行星隐藏', !lodFar.planetBodies);
check('恒星锚点始终显示', lodFar.starHalos);

console.log('\n=== 6. 角度/像素换算 ===');
check('跨度↔距离互逆', Math.abs(distanceForSpan(spanForDistance(123, FOV_DEG)) - 123) < 1e-9);
const earth = registry.byId.get('earth');
const px = bodyPixelHeight(earth.radius, earthFrame.distance, 900);
check('特写天体占屏高约 1/4', px > 150 && px < 350, `${px.toFixed(0)}px / 900px`);
const pxFar = bodyPixelHeight(earth.radius, frames[3].distance, 900);
check('拉远后地球 < 2px', pxFar < 2, `${pxFar.toFixed(4)}px`);

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
