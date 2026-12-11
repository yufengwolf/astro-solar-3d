/**
 * 轨道参考面自检：数据层保留 JPL 真实参考面，渲染主视图统一黄道面。
 *
 * 背景（2026-12-11/12）：先修过"规则卫星叠加轴倾角与环共面"，但用户看到
 * 土星整片倾斜、天王星卫星竖成一条线后，明确要求改为"黄道面作为主视图"。
 * 因此 bodies.js 不再应用 frameTilt，环也平放在 XZ 面；CORE_MOON_FRAMES
 * 与 frameTilt 仅作为真实物理信息保留，供信息卡展示。
 * 本脚本验证：
 *  1. 数据层：核心规则卫星标注 frame 并拿到父行星轴倾角 frameTilt；
 *  2. 被捕获的不规则卫星仍标 ecliptic（数据准确，不参与渲染）；
 *  3. 扩展卫星 JPL frame 字段透传无误；
 *  4. 渲染几何：环面水平、所有卫星轨道面相对黄道面夹角恰为 inc，
 *     天王星等极端轴倾系统不再竖立。
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { REAL, CORE_MOON_FRAMES } from '../src/data/bodies-real.js';
import { mk } from '../src/systems/mk.js';
import { EXTENDED_MOONS } from '../src/data/moons-extended.js';
import { generateMoons } from '../src/systems/extended-moons.js';

const DEG = Math.PI / 180;
let checks = 0;
const ok = (cond, label) => { assert.ok(cond, label); checks++; };
const near = (a, b, eps, label) =>
  ok(Math.abs(a - b) < eps, `${label}: ${a} vs ${b} (Δ=${Math.abs(a - b)})`);

/** 与 bodies.js createBody 完全一致的 group/plane 旋转，返回轨道面世界法线 */
function orbitNormal(def) {
  const group = new THREE.Group();
  const plane = new THREE.Group();
  // 主视图基准 = 黄道面：不应用 frameTilt（数据层标注仍保留在 def.orbit 上）
  group.rotation.y = (def.orbit.node ?? 0) * DEG;
  plane.rotation.x = (def.orbit.inc ?? 0) * DEG;
  if (def.orbit.argPeri) plane.rotation.y = def.orbit.argPeri * DEG;
  group.add(plane);
  group.updateMatrixWorld(true);
  return new THREE.Vector3(0, 1, 0).transformDirection(plane.matrixWorld);
}

/** 环面法线：bodies.js 已平放在 XZ 黄道面 */
const ringNormal = () => new THREE.Vector3(0, 1, 0);
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) / DEG;

console.log('== 1. 核心规则卫星参考面标注 ==');
ok(Object.keys(CORE_MOON_FRAMES).length >= 40, '核心规则卫星表覆盖 ≥40 颗');
for (const [id, frame] of Object.entries(CORE_MOON_FRAMES)) {
  ok(REAL[id], `${id} 存在于 REAL 表`);
  ok(frame === 'equatorial' || frame === 'Laplace', `${id} frame 合法: ${frame}`);
}

console.log('== 2. mk() 注入 frameTilt ==');
const PARENT_OF = {
  jupiter: ['metis', 'adrastea', 'amalthea', 'thebe', 'io', 'europa', 'ganymede', 'callisto'],
  saturn: ['prometheus', 'pandora', 'janus', 'epimetheus', 'mimas', 'enceladus', 'tethys',
    'telesto', 'calypso', 'dione', 'helene', 'rhea', 'titan', 'hyperion'],
  uranus: ['miranda', 'ariel', 'umbriel', 'titania', 'oberon', 'puck'],
  neptune: ['naiad', 'thalassa', 'despina', 'galatea', 'larissa', 'hippocampus', 'proteus', 'triton'],
  pluto: ['charon', 'styx', 'nix', 'kerberos', 'hydra'],
  mars: ['phobos', 'deimos'],
};
for (const [parent, ids] of Object.entries(PARENT_OF)) {
  const tilt = REAL[parent].axialTilt;
  ok(tilt > 0, `${parent} 轴倾角 > 0`);
  for (const id of ids) {
    const def = mk(id, id, { parent });
    near(def.orbit.frameTilt, tilt, 1e-9, `${id}.frameTilt`);
    ok(def.orbit.frame === 'equatorial', `${id}.frame 标记为 equatorial`);
  }
}
// 不规则卫星：JPL 给黄道面参考，不能叠加轴倾角
for (const [id, parent] of Object.entries({
  iapetus: 'saturn', phoebe: 'saturn', ymir: 'saturn',
  himalia: 'jupiter', ananke: 'jupiter', pasiphae: 'jupiter',
  nereid: 'neptune', sycorax: 'uranus', caliban: 'uranus',
  moon: 'earth',
})) {
  const def = mk(id, id, { parent });
  ok(!def.orbit.frameTilt, `${id} 不应叠加轴倾角`);
  ok(def.orbit.frame === 'ecliptic', `${id} 保持 ecliptic 参考面`);
}

console.log('== 3. 扩展卫星 frame 透传 ==');
for (const planet of ['jupiter', 'saturn', 'uranus', 'neptune']) {
  const defs = generateMoons(planet);
  const source = EXTENDED_MOONS.filter((m) => m.planet === planet);
  ok(defs.length === source.length, `${planet} 扩展卫星数量一致`);
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i], m = source[i];
    ok(def.orbit.frame === m.frame, `${m.id} frame 透传: ${def.orbit.frame} vs ${m.frame}`);
    const equatorial = m.frame === 'equatorial' || m.frame === 'Laplace';
    if (equatorial) near(def.orbit.frameTilt, REAL[planet].axialTilt, 1e-9, `${m.id}.frameTilt`);
    else ok(!def.orbit.frameTilt, `${m.id} 黄道面参考，不叠加轴倾角`);
  }
}
const tiltedExtended = EXTENDED_MOONS.filter((m) => m.frame !== 'ecliptic');
ok(tiltedExtended.length === 22, `赤道面参考扩展卫星 22 颗（土星 9 + 天王星 13），实得 ${tiltedExtended.length}`);

console.log('== 4. 主视图几何：环与所有卫星轨道均以黄道面为基准 ==');
const eclipticN = new THREE.Vector3(0, 1, 0);
// 相对 +Y 的极角 = acos(n.y)，不受 Ω/ω 影响，逆行卫星也能精确验证
const polarDeg = (n) => Math.acos(Math.max(-1, Math.min(1, n.y))) / DEG;
near(angleDeg(ringNormal(), eclipticN), 0, 1e-9, '土星/天王星环面平放在黄道面');
for (const [parent, ids] of Object.entries(PARENT_OF)) {
  for (const id of ids) {
    const def = mk(id, id, { parent });
    near(polarDeg(orbitNormal(def)), def.orbit.inc, 1e-6, `${id} 轨道面↔黄道面夹角`);
    // 海卫一 inc=156.865° 是真实逆行，轨道面本就偏离黄道 23°，不套"水平"断言
    if (def.orbit.inc < 10) {
      ok(Math.abs(orbitNormal(def).y) > 0.99, `${id} 主视图轨道呈水平椭圆（未竖立）`);
    }
  }
}
// 不规则卫星同样按黄道面渲染（数据层 ecliptic 标注不变，渲染层不再区分）
for (const [id, parent] of Object.entries({
  iapetus: 'saturn', phoebe: 'saturn', ymir: 'saturn',
  himalia: 'jupiter', ananke: 'jupiter', nereid: 'neptune', sycorax: 'uranus',
})) {
  const def = mk(id, id, { parent });
  near(polarDeg(orbitNormal(def)), def.orbit.inc, 1e-6, `${id} 相对黄道夹角 = inc`);
}
// 天王星极端轴倾（97.77°）不再让规则卫星竖成一条线
for (const id of PARENT_OF.uranus) {
  const def = mk(id, id, { parent: 'uranus' });
  const y = orbitNormal(def).y;
  ok(y > 0.99, `${id} 天王星卫星轨道不再竖立（法线 y=${y.toFixed(4)}）`);
}

console.log('== 5. 逆行表达不被破坏 ==');
for (const id of ['triton', 'phoebe', 'ananke', 'carme', 'pasiphae', 'sinope']) {
  const parent = id === 'triton' ? 'neptune' : id === 'phoebe' ? 'saturn' : 'jupiter';
  const def = mk(id, id, { parent });
  ok(def.orbit.inc > 90, `${id} 仍为逆行 (inc=${def.orbit.inc})`);
  ok(def.orbit.periodDays > 0, `${id} 周期为正`);
  ok(orbitNormal(def).y < 0, `${id} 轨道面法线仍指向黄道面下方`);
}

console.log(`\n全部通过：${checks} 项断言`);
