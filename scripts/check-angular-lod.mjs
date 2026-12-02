/**
 * 角尺寸 LOD 的纯数学验证（无浏览器 / 无 WebGL）。
 *
 * 覆盖 #165 核心断言：
 *  1. 阈值边界：9R 特写 / 12R 起淡出 / 60R 退化为点，边界精确；
 *  2. 淡出单调：opacity 在 12R~60R 之间严格单调递减，端点 1→0；
 *  3. 每帧单星特写唯一：只有角尺寸最大的一颗显球面，其余保持点；
 *  4. 球面→点过渡：同一天体随相机拉远按 closeup→sphere→fading→point 依次演进；
 *  5. 与特写帧自洽：closeupDistance(9R) 落在 closeup 模式、ratio=9；
 *  6. 批量判定：逐天体按各自距离判定，不搞一刀切。
 */
import {
  angularRatio,
  lodStateFor,
  selectAngularPortrait,
  lodStatesForBodies,
  lodSummary,
  LOD_MODES,
} from '../src/angular-lod.js';
import { CLOSEUP_FACTOR, FULL_FACTOR, REVEAL_FACTOR } from '../src/zoom-ladder.js';
import { closeupDistance, bodyPixelHeight, FOV_DEG } from '../src/view-presets.js';
import { compressRadius, compressRadiusSun } from '../src/compress-coord.js';

let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

console.log('\n=== 1. 阈值常量与角尺寸比 ===');
check('阈值 9/12/60', CLOSEUP_FACTOR === 9 && FULL_FACTOR === 12 && REVEAL_FACTOR === 60,
  `${CLOSEUP_FACTOR}/${FULL_FACTOR}/${REVEAL_FACTOR}`);
check('angularRatio(0.1, 0.9) = 9', Math.abs(angularRatio(0.1, 0.9) - 9) < 1e-12);
check('半径无效 → Infinity', angularRatio(0, 1) === Infinity && angularRatio(-1, 1) === Infinity);
check('负距离 → Infinity', angularRatio(0.1, -1) === Infinity);

console.log('\n=== 2. 模式边界精确 ===');
const m1 = lodStateFor(0.1, 0.89);   // 8.9R
const m2 = lodStateFor(0.1, 0.9);    // 9R
const m3 = lodStateFor(0.1, 1.19);   // 11.9R
const m4 = lodStateFor(0.1, 1.2);    // 12R
const m5 = lodStateFor(0.1, 5.99);   // 59.9R
const m6 = lodStateFor(0.1, 6.0);    // 60R
check('8.9R → closeup', m1.mode === LOD_MODES.CLOSEUP, m1.mode);
check('9R → closeup（特写边界归入 closeup）', m2.mode === LOD_MODES.CLOSEUP, m2.mode);
check('11.9R → sphere', m3.mode === LOD_MODES.SPHERE, m3.mode);
check('12R → sphere（opacity=1，仍全不透明）', m4.mode === LOD_MODES.SPHERE, m4.mode);
check('12.1R → fading', lodStateFor(0.1, 1.21).mode === LOD_MODES.FADING,
  lodStateFor(0.1, 1.21).mode);
check('59.9R → fading', m5.mode === LOD_MODES.FADING, m5.mode);
check('60R → point', m6.mode === LOD_MODES.POINT, m6.mode);
check('closeup/sphere 不透明', m1.opacity === 1 && m2.opacity === 1 && m3.opacity === 1);
check('point 透明度 0 + 球体隐藏', m6.opacity === 0 && !m6.sphereVisible && m6.pointVisible);

console.log('\n=== 3. 淡出单调递减（12R→60R）===');
let prev = 1.1, monotonic = true;
for (let r = 12; r <= 60; r += 0.5) {
  const o = lodStateFor(0.1, 0.1 * r).opacity;
  if (o > prev + 1e-12) { monotonic = false; break; }
  prev = o;
}
check('opacity 严格单调递减', monotonic);
check('12R 起点 opacity=1', Math.abs(lodStateFor(0.1, 1.2).opacity - 1) < 1e-12);
check('60R 终点 opacity=0', Math.abs(lodStateFor(0.1, 6.0).opacity) < 1e-12);
check('36R 中点 opacity≈0.5', Math.abs(lodStateFor(0.1, 3.6).opacity - 0.5) < 1e-9,
  `→ ${lodStateFor(0.1, 3.6).opacity.toFixed(4)}`);

console.log('\n=== 4. 每帧单星特写唯一 ===');
const cands = [
  { id: 'sun', radius: 0.1, distance: 0.5 },    // 5R —— 角尺寸最大
  { id: 'proxima', radius: 0.06, distance: 3.0 }, // 50R —— 也在 reveal 内但角尺寸小
  { id: 'sirius', radius: 0.08, distance: 20 },   // 250R —— 超出 reveal
];
check('选中角尺寸最大者 = sun', selectAngularPortrait(cands) === 'sun',
  `→ ${selectAngularPortrait(cands)}`);
check('全部超出 reveal → null', selectAngularPortrait([
  { id: 'a', radius: 0.1, distance: 20 },
]) === null);
check('visible:false 被跳过', selectAngularPortrait([
  { id: 'hidden', radius: 0.1, distance: 0.5, visible: false },
  { id: 'shown', radius: 0.1, distance: 1.0 },
]) === 'shown');
check('候选为空 → null', selectAngularPortrait([]) === null);

console.log('\n=== 5. 球面→点演进序列 ===');
const sunR = compressRadius(695700);
const seq = [3, 10, 20, 30, 60, 120].map((r) => lodStateFor(sunR, sunR * r).mode);
check('模式序列 closeup→sphere→fading→point',
  JSON.stringify(seq) === JSON.stringify(['closeup', 'sphere', 'fading', 'fading', 'point', 'point']),
  seq.join(' → '));

console.log('\n=== 6. 与特写帧自洽（9R 特写不变量）===');
for (const km of [6371, 695700, 3390, 24622]) {
  const r = compressRadius(km);
  const d = closeupDistance(r);
  const st = lodStateFor(r, d);
  check(`半径 ${km}km 的特写帧 ratio≈9 且 closeup`,
    Math.abs(st.ratio - 9) < 1e-9 && st.mode === LOD_MODES.CLOSEUP,
    `ratio=${st.ratio.toFixed(3)} mode=${st.mode}`);
}

console.log('\n=== 7. 批量判定：逐天体而非一刀切 ===');
const earthR = compressRadius(6371);
// 远近悬殊：太阳系内特写 + 4.24 光年外的比邻星（压缩后约 14 场景单位）。
// 关键：同帧内近处天体显球面、远处恒星仍是点，绝不按统一距离一刀切。
const proximaR = compressRadiusSun(0.12);
const bodies = [
  { id: 'sun', radius: sunR, pos: [0, 0, 0] },
  { id: 'earth', radius: earthR, pos: [0.2, 0, 0] },
  { id: 'proxima', radius: proximaR, pos: [14, 0, 0] },
];
// 相机贴近地球（距地球 0.02 ≈ 1.3R，距比邻星 ~13.8 单位 ≈ 数百 R）
const nearEarth = lodStatesForBodies(bodies, [0.22, 0, 0]);
check('地球特写态 closeup', nearEarth.get('earth').mode === LOD_MODES.CLOSEUP,
  `ratio=${nearEarth.get('earth').ratio.toFixed(2)}`);
check('同帧比邻星仍是 point（不被一刀切放大）', nearEarth.get('proxima').mode === LOD_MODES.POINT,
  `ratio=${nearEarth.get('proxima').ratio.toFixed(1)}`);
const summary = lodSummary(nearEarth);
check('汇总统计：近处球面 + 远处点', summary.sphereVisible === 2 && summary.point === 1,
  JSON.stringify(summary));

console.log('\n=== 8. 屏幕像素高度（LOD 的视觉锚点）===');
const pxAt9R = bodyPixelHeight(earthR, 9 * earthR, 900, FOV_DEG);
check('9R 特写地球占屏高约 1/4（225px）', pxAt9R > 200 && pxAt9R < 250,
  `→ ${pxAt9R.toFixed(1)}px`);
check('60R 处占屏高骤降到约 1/16', bodyPixelHeight(earthR, 60 * earthR, 900, FOV_DEG) < 40,
  `→ ${bodyPixelHeight(earthR, 60 * earthR, 900, FOV_DEG).toFixed(1)}px`);

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
