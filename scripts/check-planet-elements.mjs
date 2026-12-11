/**
 * 行星轨道要素（JPL 1800–2050 J2000 六根数）自检。
 *
 * 验证：
 *  1. 9 天体（8 行星 + 冥王星）a/e/i 与 JPL 表一致；
 *  2. node=Ω、argPeri=ϖ−Ω、M0=L−ϖ 与 JPL 表换算一致；
 *  3. mk() 不再把 node 强制归零，且 opts.orbit 显示项仍可覆写；
 *  4. 渲染层 bodies.js 支持 node/inc/argPeri 变换链、main.js 用 M0 求初始相位；
 *  5. 矮行星/彗星/卫星也有完整六根数（见 check-orbit-elements.mjs 详检）；
 *     mk() 透传这些权威值（solar.js 不再硬编码覆盖 node/M0）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { REAL, AU_KM } from '../src/data/bodies-real.js';
import { mk } from '../src/systems/mk.js';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');

// JPL Keplerian Elements for Approximate Positions of the Major Planets
// (1800 AD – 2050 AD 表, J2000 黄道面)。列: a[au] e I[deg] L[deg] ϖ[deg] Ω[deg]
const JPL = {
  mercury: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
  venus:   [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
  earth:   [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
  mars:    [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
  jupiter: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
  saturn:  [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
  uranus:  [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503],
  neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
  pluto:   [39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684],
};
const norm360 = (x) => ((x % 360) + 360) % 360;
const near = (a, b, eps, label) =>
  assert.ok(Math.abs(a - b) < eps, `${label}: ${a} vs ${b} (Δ=${Math.abs(a - b)})`);

console.log('== 1. 行星 a/e/i 与 JPL 表一致 ==');
for (const [id, [a, e, inc]] of Object.entries(JPL)) {
  const o = REAL[id].orbit;
  near(o.aAU, a, 1e-7, `${id}.aAU`);
  near(o.e, e, 1e-7, `${id}.e`);
  near(o.inc, inc, 1e-7, `${id}.inc`);
}

console.log('== 2. node/argPeri/M0 换算一致 ==');
for (const [id, [, , , L, peri, node]] of Object.entries(JPL)) {
  const o = REAL[id].orbit;
  const expectedOmega = norm360(node);
  const expectedW = norm360(peri - node);
  const expectedM0 = norm360(L - peri) * Math.PI / 180;
  near(norm360(o.node), expectedOmega, 1e-5, `${id}.node`);
  near(norm360(o.argPeri), expectedW, 1e-5, `${id}.argPeri`);
  near(o.M0, expectedM0, 1e-5, `${id}.M0`);
  assert.ok(o.M0 >= 0 && o.M0 < Math.PI * 2, `${id}.M0 越界: ${o.M0}`);
}

console.log('== 3. mk() 透传真实 node，且 opts 仍可覆写 ==');
for (const id of Object.keys(JPL)) {
  const def = mk(id, id);
  near(def.orbit.node, REAL[id].orbit.node, 1e-9, `mk(${id}).node`);
  assert.equal(def.orbit.argPeri, REAL[id].orbit.argPeri, `${id}.argPeri 未透传`);
  assert.equal(def.orbit.M0, REAL[id].orbit.M0, `${id}.M0 未透传`);
}
const overridden = mk('jupiter', '木星', { orbit: { color: 0xff0000, opacity: 0.5 } });
near(overridden.orbit.node, JPL.jupiter[5], 1e-9, 'opts 覆写后 node 仍保留');
assert.equal(overridden.orbit.color, 0xff0000, 'opts.color 未覆写');
assert.equal(overridden.orbit.opacity, 0.5, 'opts.opacity 未覆写');

console.log('== 4. 渲染链支持 node/inc/argPeri/M0 ==');
const bodiesSrc = read('src/bodies.js');
assert.match(bodiesSrc, /rotation\.y\s*=\s*\(def\.orbit\.node\s*\?\?\s*0\)\s*\*\s*DEG/, 'bodies.js 未用 orbit.node');
assert.match(bodiesSrc, /rotation\.x\s*=\s*\(def\.orbit\.inc\s*\?\?\s*0\)\s*\*\s*DEG/, 'bodies.js 未用 orbit.inc');
assert.match(bodiesSrc, /def\.orbit\.argPeri/, 'bodies.js 未支持 argPeri');
const mainSrc = read('src/main.js');
assert.match(mainSrc, /d\.orbit\.M0\s*\?\?\s*0/, 'main.js 未用 M0 求初始相位');
const mkSrc = read('src/systems/mk.js');
assert.ok(!/\.\.\.r\.orbit[^}]*,\s*node:\s*0/.test(mkSrc), 'mk.js 仍把 node:0 放在 ...r.orbit 之后覆盖');

console.log('== 5. 矮行星/彗星/卫星六根数经 mk() 透传 ==');
for (const id of ['ceres', 'eris', 'halley', 'moon', 'io', 'titan']) {
  const o = REAL[id].orbit;
  const def = mk(id, id);
  assert.equal(def.orbit.node, o.node, `${id}.node 未透传`);
  assert.equal(def.orbit.argPeri, o.argPeri, `${id}.argPeri 未透传`);
  assert.equal(def.orbit.M0, o.M0, `${id}.M0 未透传`);
}
// solar.js 停止硬编码 node/M0，避免覆盖 bodies-real.js 的权威值
const halleySrc = read('src/systems/solar.js');
assert.ok(!/node:\s*\d+,\s*M0:/.test(halleySrc), 'solar.js 仍有硬编码 node/M0 覆盖权威值');

console.log('== 6. 数据源注释 ==');
const realSrc = read('src/data/bodies-real.js');
assert.match(realSrc, /Keplerian Elements[\s\S]*Approximate Positions/, '缺少 JPL 来源注释');
assert.match(realSrc, /argPeri\s+近日点幅角/, '缺少 argPeri 字段说明');

console.log(`\n全部通过：${Object.keys(JPL).length} 个行星六根数 + 字段透传 + 渲染链 + 回归检查。`);
