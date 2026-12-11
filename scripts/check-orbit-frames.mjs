/**
 * 轨道参考面自检：规则卫星叠加轴倾角、不规则卫星保持黄道面。
 *
 * 背景（2026-12-11）：用户发现土星光环与近土卫星轨道 visibly 不共面。
 * 根因是 JPL 的规则卫星 i 相对赤道面/拉普拉斯面，而场景把 inc 一律
 * 当作相对 XZ（黄道）面渲染，环却按 26.73° 轴倾倾斜，两者交叉。
 * 本脚本验证 mk()/bodies.js 的参考面换算链路：
 *  1. 核心规则卫星（CORE_MOON_FRAMES）拿到父行星轴倾角 frameTilt；
 *  2. 被捕获的不规则卫星（土卫八/九、希玛利亚群、北欧群…）保持 ecliptic；
 *  3. 扩展卫星的 frame 字段透传，equatorial/Laplace 才叠加轴倾角；
 *  4. 用 THREE 矩阵模拟 bodies.js 的旋转，验证规则卫星轨道面与环面
 *     夹角恰为 inc，不规则卫星相对黄道面夹角恰为 inc（区别处理生效）。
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
  const tilt = (def.orbit.frameTilt ?? 0) * DEG;
  if (tilt) {
    group.rotation.order = 'ZYX';
    group.rotation.set(0, (def.orbit.node ?? 0) * DEG, tilt);
  } else {
    group.rotation.y = (def.orbit.node ?? 0) * DEG;
  }
  plane.rotation.x = (def.orbit.inc ?? 0) * DEG;
  if (def.orbit.argPeri) plane.rotation.y = def.orbit.argPeri * DEG;
  group.add(plane);
  group.updateMatrixWorld(true);
  return new THREE.Vector3(0, 1, 0).transformDirection(plane.matrixWorld);
}

/** 环面法线：与 bodies.js 的 ring.rotation(-π/2, -tilt, 0) 一致 */
function ringNormal(tiltDeg) {
  return new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), tiltDeg * DEG);
}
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

console.log('== 4. 轨道面几何：规则卫星与环共面 ==');
const saturnRingN = ringNormal(REAL.saturn.axialTilt);
for (const id of PARENT_OF.saturn) {
  const def = mk(id, id, { parent: 'saturn' });
  const n = orbitNormal(def);
  const angle = angleDeg(n, saturnRingN);
  near(angle, def.orbit.inc, 1e-6, `${id} 轨道面↔环面夹角`);
  ok(angle < 2, `${id} 轨道面贴近环面（${angle.toFixed(3)}° < 2°）`);
}
// 土卫八/九保持黄道面参考：与环面明显不共面（区别处理）
for (const id of ['iapetus', 'phoebe']) {
  const def = mk(id, id, { parent: 'saturn' });
  const angle = angleDeg(orbitNormal(def), saturnRingN);
  ok(angle > 20, `${id} 不规则卫星保持黄道面参考（与环面 ${angle.toFixed(1)}°）`);
  near(angleDeg(orbitNormal(def), new THREE.Vector3(0, 1, 0)), def.orbit.inc, 1e-6,
    `${id} 相对黄道夹角仍为 inc`);
}
// 天王星规则卫星：叠加 97.77° 轴倾后与天王星环面/赤道面共面
const uranusRingN = ringNormal(REAL.uranus.axialTilt);
for (const id of PARENT_OF.uranus) {
  const def = mk(id, id, { parent: 'uranus' });
  near(angleDeg(orbitNormal(def), uranusRingN), def.orbit.inc, 1e-6, `${id} 天王星规则卫星共面`);
}

console.log('== 5. 逆行表达不被破坏 ==');
for (const id of ['triton', 'phoebe', 'ananke', 'carme', 'pasiphae', 'sinope']) {
  const parent = id === 'triton' ? 'neptune' : id === 'phoebe' ? 'saturn' : 'jupiter';
  const def = mk(id, id, { parent });
  ok(def.orbit.inc > 90, `${id} 仍为逆行 (inc=${def.orbit.inc})`);
  ok(def.orbit.periodDays > 0, `${id} 周期为正`);
  // 叠加参考面后角动量方向仍在黄道面反向半球
  ok(orbitNormal(def).y < 0, `${id} 轨道面法线仍指向黄道面下方`);
}

console.log(`\n全部通过：${checks} 项断言`);
