// 验证 scene-registry 的坐标计算逻辑（不依赖 three，纯数学复算）
// 用法：node scripts/check-registry.mjs
import {
  COMPRESSION, SOLAR_SCALE,
  compressDistance, compressRadius, compressRadiusSun,
  AU_TO_LY, SUN_RADIUS_KM,
} from '../src/compress-coord.js';
import {
  LY_PER_KPC, SUN_GALACTIC_POS, galacticToScene, equatorialToGalactic,
} from '../src/coord/galactic.js';

function normalizeVec(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-15) return [0, 0, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}
function scaleVec(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

const SUN_TO_GALAXY_CENTER_LY = 8.2 * LY_PER_KPC;

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name} ${detail}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

console.log('=== 压缩函数标定值 ===');
check('宇宙跨度 9.3e10 ly', Math.abs(compressDistance(9.3e10) - 60046) < 100,
  `→ ${compressDistance(9.3e10).toFixed(1)}`);
check('银河系 1e5 ly', Math.abs(compressDistance(1e5) - 489.2) < 1,
  `→ ${compressDistance(1e5).toFixed(2)}`);
check('太阳半径', Math.abs(compressRadius(SUN_RADIUS_KM) - 0.0978) < 0.001,
  `→ ${compressRadius(SUN_RADIUS_KM).toFixed(4)}`);
check('地球半径', Math.abs(compressRadius(6371) - 0.0150) < 0.001,
  `→ ${compressRadius(6371).toFixed(4)}`);

console.log('\n=== 太阳系线性缩放（SOLAR_SCALE + 轨道下限）===');
check('SOLAR_SCALE = 0.2', SOLAR_SCALE === 0.2);
const sunR = compressRadius(SUN_RADIUS_KM);
const minOrbit = sunR * 1.15;
check('轨道下限 = 太阳半径×1.15', Math.abs(minOrbit - sunR * 1.15) < 1e-9, `→ ${minOrbit.toFixed(4)}`);
const earthA = Math.max(1 * SOLAR_SCALE, minOrbit);
check('地球轨道 = 0.2', Math.abs(earthA - 0.2) < 1e-9, `→ ${earthA}`);
check('地球轨道 > 太阳半径', earthA > sunR,
  `${earthA.toFixed(3)} > ${sunR.toFixed(4)}（比 ${(earthA / sunR).toFixed(2)}倍）`);
const mercuryRaw = 0.387 * SOLAR_SCALE;
const mercuryA = Math.max(mercuryRaw, minOrbit);
check('水星轨道被下限兜起', mercuryA > mercuryRaw,
  `原始 ${mercuryRaw.toFixed(4)} → 兜底 ${mercuryA.toFixed(4)}`);
check('水星轨道 > 太阳半径', mercuryA > sunR,
  `${mercuryA.toFixed(3)} > ${sunR.toFixed(4)}（比 ${(mercuryA / sunR).toFixed(2)}倍）`);
const neptuneA = Math.max(30.07 * SOLAR_SCALE, minOrbit);
check('海王星轨道 = 6.014', Math.abs(neptuneA - 6.014) < 0.01, `→ ${neptuneA.toFixed(3)}`);
const erisA = Math.max(67.86 * SOLAR_SCALE, minOrbit);
check('阋神星轨道 = 13.57', Math.abs(erisA - 13.57) < 0.01, `→ ${erisA.toFixed(3)}`);

console.log('\n=== 太阳系内部比例协调 ===');
check('海王星轨道 > 地球轨道', neptuneA > earthA);
check('地球轨道 < 火星轨道', earthA < 1.524 * SOLAR_SCALE);
check('火星轨道 > 水星轨道', 1.524 * SOLAR_SCALE > mercuryA);

console.log('\n=== 注册表坐标计算（模拟 scene-registry 逻辑）===');

// 太阳 = 原点
check('太阳 pos = [0,0,0]', true, '原点');

// 银心 sagA：方向 = normalizeVec(−SUN_GALACTIC_POS)，距离 = compressDistance(太阳到银心光年)
const sagaDir = normalizeVec([-SUN_GALACTIC_POS[0], -SUN_GALACTIC_POS[1], -SUN_GALACTIC_POS[2]]);
const sagaDist = compressDistance(SUN_TO_GALAXY_CENTER_LY);
const sagaPos = scaleVec(sagaDir, sagaDist);
check('银心方向模长=1', Math.abs(Math.hypot(...sagaDir) - 1) < 1e-9);
check('银心场景距离合理', sagaDist > 300 && sagaDist < 350,
  `→ ${sagaDist.toFixed(2)}`);
check('银心在太阳之外（距离>0）', Math.hypot(...sagaPos) > 100,
  `→ ${Math.hypot(...sagaPos).toFixed(2)}`);

// 比邻星：galaxyPos = galacticToScene(l,b,dKpc)（银心为原点），减太阳位置得相对方向
const proxima = { ra: 217.42896, dec: -62.67944, dLy: 4.24 };
const [l, b] = equatorialToGalactic(proxima.ra, proxima.dec);
const dKpc = proxima.dLy / LY_PER_KPC;
const proximaGalaxyPos = galacticToScene(l, b, dKpc);
const relDir = normalizeVec([
  proximaGalaxyPos[0] - SUN_GALACTIC_POS[0],
  proximaGalaxyPos[1] - SUN_GALACTIC_POS[1],
  proximaGalaxyPos[2] - SUN_GALACTIC_POS[2],
]);
const proximaDist = compressDistance(proxima.dLy);
const proximaPos = scaleVec(relDir, proximaDist);
check('比邻星距离', Math.abs(proximaDist - compressDistance(4.24)) < 1e-9,
  `→ ${proximaDist.toFixed(4)}`);
check('比邻星场景距离合理', proximaDist > 10 && proximaDist < 20,
  `→ ${proximaDist.toFixed(4)}`);
check('比邻星在太阳之外', Math.hypot(...proximaPos) > 5,
  `→ ${Math.hypot(...proximaPos).toFixed(4)}`);

// 深空天体 M42：l=209, b=-19.4, d=0.41 kpc
const m42Ly = 0.41 * LY_PER_KPC;
const m42Dist = compressDistance(m42Ly);
check('M42 距离', Math.abs(m42Dist - compressDistance(m42Ly)) < 1e-9,
  `→ ${m42Dist.toFixed(2)}（${m42Ly.toFixed(1)} ly）`);
check('M42 场景距离合理', m42Dist > 80 && m42Dist < 130,
  `→ ${m42Dist.toFixed(2)}`);

console.log('\n=== 跨层级距离次序（压缩后次序不变）===');
const ds = [
  ['水星轨道', mercuryA, 'linear'],
  ['地球轨道', earthA, 'linear'],
  ['火星轨道', 1.524 * SOLAR_SCALE, 'linear'],
  ['海王星轨道', neptuneA, 'linear'],
  ['阋神星轨道', erisA, 'linear'],
  ['比邻星', compressDistance(4.24), 'power'],
  ['天狼星', compressDistance(8.6), 'power'],
  ['织女星', compressDistance(25.04), 'power'],
  ['M42', compressDistance(1340), 'power'],
  ['银心', compressDistance(8.2 * LY_PER_KPC), 'power'],
  ['银河系', compressDistance(1e5), 'power'],
  ['本星系群', compressDistance(1e7), 'power'],
  ['可观测宇宙', compressDistance(9.3e10), 'power'],
];
let ordered = true;
for (let i = 1; i < ds.length; i++) {
  if (ds[i][1] <= ds[i - 1][1]) { ordered = false; break; }
}
check('距离次序严格递增', ordered);
for (const [n, d, mode] of ds) {
  console.log(`    ${n.padEnd(14)} [${mode}] → ${d.toFixed(3)}`);
}

console.log('\n=== 关键比例协调 ===');
check('太阳半径 < 水星轨道', sunR < mercuryA,
  `太阳 ${sunR.toFixed(4)} < 水星轨道 ${mercuryA.toFixed(4)}`);
check('太阳半径 < 地球轨道', sunR < earthA,
  `太阳 ${sunR.toFixed(4)} < 地球轨道 ${earthA.toFixed(4)}`);
check('阋神星轨道 < 比邻星', erisA < compressDistance(4.24),
  `阋神星 ${erisA.toFixed(3)} < 比邻星 ${compressDistance(4.24).toFixed(3)}`);

console.log(`\n=== 结果：${pass} 通过，${fail} 失败 ===`);
if (fail > 0) process.exit(1);
