/**
 * 卫星 / 彗星 / 矮行星轨道六根数自检（JPL 权威值）。
 *
 * 背景：2026-12-11 行星升级后，用户要求「卫星和彗星也补上轨道六根数」。
 * 本脚本验证 bodies-real.js 里所有绕转天体（除太阳）都带完整 node/argPeri/M0：
 *  1. 70 颗卫星：node=Ω、argPeri=ω、M0=M(度→弧度) 与 JPL Planetary Satellite
 *     Mean Elements 发布值一致（历元 2000-01-01.5 / 部分不规则为 2020-01-01.0）；
 *  2. 5 颗彗星 + 4 颗矮行星：node=Ω、argPeri=ω 取自 JPL SBDB，M0 由过近日点
 *     时刻 tp 推进到 J2000 历元求得；
 *  3. mk() 把权威值透传给渲染层，solar.js 不再硬编码 node/M0 覆盖；
 *  4. 逆行卫星仍由 inc>90° 表达、periodDays 恒正；字段单位/范围合理。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { REAL } from '../src/data/bodies-real.js';
import { mk } from '../src/systems/mk.js';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const D2R = Math.PI / 180;
const near = (a, b, eps, label) =>
  assert.ok(Math.abs(a - b) < eps, `${label}: ${a} vs ${b} (Δ=${Math.abs(a - b)})`);

// JPL Planetary Satellite Mean Elements（经 astronomersatlas.com 转载，值与源发布一致）
// [Ω(deg), ω(deg), M(deg)]；frame 仅作记录（Laplace/equatorial/ecliptic），渲染统一相对父天体
const SAT = {
  moon:[125.08,318.15,135.27], phobos:[169.2,216.3,189.7], deimos:[54.3,0,205],
  metis:[0,0,166], adrastea:[0,0,214.5], amalthea:[282.9,180.1,310.6], thebe:[340.4,26.6,182.1],
  io:[0,49.1,330.9], europa:[184,45,345.4], ganymede:[58.5,198.3,324.8], callisto:[309.1,43.8,87.4],
  themisto:[202.7,236.3,289.1], leda:[216.9,271.3,232.6], himalia:[64.2,321.1,78.3],
  lysithea:[9.2,48.3,328.5], elara:[112.8,129.9,346.9], ananke:[13.7,78.8,271.7],
  carme:[115.5,6.5,259.5], pasiphae:[315.7,172.8,279.3], sinope:[308,354.3,157.4],
  prometheus:[0,341.9,135.4], pandora:[0,217.9,123.9], epimetheus:[189.8,96.3,197.2], janus:[159.9,11.1,111.7],
  mimas:[66.2,160.4,275.3], enceladus:[0,119.5,57], tethys:[273,335.3,0], telesto:[242.1,66.2,360],
  calypso:[326.6,221.6,0], dione:[0,116,212], helene:[260.8,194.3,-64.5], rhea:[133.7,44.3,31.5],
  titan:[78.6,78.3,11.7], hyperion:[87.1,214,122.9], iapetus:[86.5,254.5,74.8], phoebe:[192.7,240.3,308],
  puck:[216.1,0,50.1], miranda:[100.9,154.8,73], ariel:[0,9.6,193.5], umbriel:[174.8,183.4,253],
  titania:[29.5,184,68.1], oberon:[76.8,132.2,143.6],
  francisco:[101.9,137.6,288.4], caliban:[174.9,349.7,241.2], stephano:[193.3,17.1,164.4],
  trinculo:[196.5,162.2,55.6], sycorax:[267.1,25.4,332.1], margaret:[0.9,90.7,115.9],
  prospero:[324.5,180.4,197.6], setebos:[244.7,356.1,148], ferdinand:[223.9,166.9,172.3],
  naiad:[38.7,144.5,6.1], thalassa:[124.7,223.6,3], despina:[0,182.1,354.1], galatea:[0,113.9,12],
  larissa:[317.4,222,215.1], hippocampus:[4,323.3,322.3], proteus:[355.5,357.2,297.4],
  triton:[177.7,0,63], nereid:[319.5,296.8,318.5], halimede:[198.5,157.9,135.8],
  sao:[41.8,93.5,178.5], laomedeia:[57.6,146.2,248.1], psamathe:[302.9,148.2,183.2], neso:[55.4,89.8,13.8],
  charon:[0,0,304.1], styx:[0,322.5,358.1], nix:[0,31.4,338.2], kerberos:[314.3,32.1,276.1], hydra:[114.3,139.3,335],
};

// JPL SBDB: [Ω, ω, M0@J2000(弧度)]。彗星/矮行星由 tp 推进到 J2000，精度 1e-5 rad
const SMALL = {
  halley:[59.1,112,1.151167], encke:[334,187,5.114508], tempel1:[68.8,179,0.190738],
  churyumov:[50.1,12.8,3.602567], tempelTuttle:[235,173,0.349159],
  ceres:[80.2,73.3,0.094094], haumea:[122,241,3.301930],
  makemake:[79.3,297,2.433966], eris:[36,151,3.406323],
};

console.log('== 1. 70 颗卫星六根数与 JPL Mean Elements 一致 ==');
assert.equal(Object.keys(SAT).length, 70, '卫星权威表应有 70 项');
for (const [id, [node, argPeri, M]] of Object.entries(SAT)) {
  const o = REAL[id]?.orbit;
  assert.ok(o, `${id} 缺 orbit`);
  near(o.node, node, 1e-9, `${id}.node`);
  near(o.argPeri, argPeri, 1e-9, `${id}.argPeri`);
  near(o.M0, M * D2R, 1e-6, `${id}.M0`);
  assert.ok(o.aKm > 0 && o.periodDays > 0, `${id} aKm/periodDays 必须为正`);
}

console.log('== 2. 5 彗星 + 4 矮行星六根数与 JPL SBDB 一致 ==');
for (const [id, [node, argPeri, M0]] of Object.entries(SMALL)) {
  const o = REAL[id]?.orbit;
  assert.ok(o, `${id} 缺 orbit`);
  near(o.node, node, 1e-9, `${id}.node`);
  near(o.argPeri, argPeri, 1e-9, `${id}.argPeri`);
  near(o.M0, M0, 1e-5, `${id}.M0`);
  assert.ok(o.aAU > 0 && o.periodDays > 0, `${id} aAU/periodDays 必须为正`);
}

console.log('== 3. 所有绕转天体字段完整（除太阳共 88 个）==');
const orbitIds = Object.entries(REAL).filter(([, v]) => v.orbit).map(([id]) => id);
assert.equal(orbitIds.length, 88, `绕转天体应为 88 个，实际 ${orbitIds.length}`);
for (const id of orbitIds) {
  const o = REAL[id].orbit;
  for (const k of ['node', 'argPeri', 'M0']) {
    assert.ok(Number.isFinite(o[k]), `${id}.${k} 缺失或非数值`);
  }
  assert.ok(o.node >= 0 && o.node <= 360, `${id}.node 越界 ${o.node}`);
  assert.ok(o.argPeri >= 0 && o.argPeri < 360, `${id}.argPeri 越界 ${o.argPeri}`);
  assert.ok(o.M0 > -Math.PI && o.M0 < Math.PI * 3, `${id}.M0 越界 ${o.M0}`);
}

console.log('== 4. mk() 透传权威六根数 ==');
for (const id of Object.keys(SAT).slice(0, 8)) {
  const def = mk(id, id);
  near(def.orbit.node, REAL[id].orbit.node, 1e-9, `mk(${id}).node`);
  near(def.orbit.argPeri, REAL[id].orbit.argPeri, 1e-9, `mk(${id}).argPeri`);
  near(def.orbit.M0, REAL[id].orbit.M0, 1e-9, `mk(${id}).M0`);
}
const styled = mk('titan', '土卫六', { orbit: { opacity: 0.3, color: 0xffd700 } });
near(styled.orbit.node, SAT.titan[0], 1e-9, '显示项覆写后 node 仍保留');
assert.equal(styled.orbit.opacity, 0.3, '显示项 opacity 未生效');

console.log('== 5. 逆行表达与显示样式 ==');
// 逆行卫星靠 inc>90°，periodDays 不取负
for (const id of ['ananke', 'carme', 'pasiphae', 'sinope', 'phoebe', 'triton', 'halimede', 'psamathe', 'neso']) {
  const o = REAL[id]?.orbit;
  if (!o) continue;
  assert.ok(o.inc > 90, `${id} 应为逆行 (inc>90°)`);
  assert.ok(o.periodDays > 0, `${id} 逆行不应把周期取负`);
}
const solarSrc = read('src/systems/solar.js');
assert.ok(!/node:\s*\d+,\s*M0:/.test(solarSrc), 'solar.js 仍有硬编码 node/M0 覆盖权威值');
const bodiesSrc = read('src/bodies.js');
assert.match(bodiesSrc, /def\.orbit\.argPeri/, 'bodies.js 未支持 argPeri');
assert.match(bodiesSrc, /orbit\.node\s*\?\?\s*0/, 'bodies.js 未用 node');

console.log('== 6. 数据源注释 ==');
const realSrc = read('src/data/bodies-real.js');
assert.match(realSrc, /Planetary Satellite Mean Elements/, '缺少卫星数据源注释');
assert.match(realSrc, /SBDB API/, '缺少 SBDB 数据源注释');
assert.match(realSrc, /M0 为弧度/, '缺少单位说明');

console.log(`\n全部通过：${Object.keys(SAT).length} 卫星 + ${Object.keys(SMALL).length} 彗星/矮行星六根数，共 ${orbitIds.length} 绕转天体字段完整。`);
