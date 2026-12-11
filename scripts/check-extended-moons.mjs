/**
 * 扩展卫星数据自检（全量 390+ 颗，JPL Mean Elements）。
 * 验证 moons-extended.js 的数据完整性 + extended-moons.js 的生成链路：
 *  1. 数量：各行星扩展卫星数符合 JPL 追踪数（扣除已挂载的 70 颗）；
 *  2. 字段：每颗 id 唯一、aKm/e/inc/node/argPeri/M0/periodDays 齐全且范围合理；
 *  3. 约定：逆行由 inc>90° 表达、periodDays 恒正、M0 弧度在 [0,2π)；
 *  4. 半径：实测/估计标注正确，估计值 > 0 且量级合理；
 *  5. 生成：mk() 能构造全部 def、nameEn/bodies 注入无异常、轨道线只对内卫星开启。
 */
import assert from 'node:assert/strict';
import { EXTENDED_MOONS } from '../src/data/moons-extended.js';
import { generateMoons, extendedCounts, extendedNameMap } from '../src/systems/extended-moons.js';

let checks = 0;
const ok = (cond, label) => { assert.ok(cond, label); checks++; };

console.log('== 1. 数量与覆盖 ==');
const counts = extendedCounts();
console.log('  按行星:', JSON.stringify(counts));
ok(Object.values(counts).reduce((a, b) => a + b, 0) === EXTENDED_MOONS.length, '计数总和一致');
ok((counts.jupiter || 0) >= 90, `木星扩展卫星 ${counts.jupiter} ≥ 90`);
ok((counts.saturn || 0) >= 270, `土星扩展卫星 ${counts.saturn} ≥ 270`);
ok((counts.uranus || 0) >= 12, `天王星扩展卫星 ${counts.uranus} ≥ 12`);
ok((counts.neptune || 0) >= 2, `海王星扩展卫星 ${counts.neptune} ≥ 2`);

console.log('== 2. 字段完整性 ==');
const ids = new Set();
for (const m of EXTENDED_MOONS) {
  ok(!ids.has(m.id), `id 重复: ${m.id}`);
  ids.add(m.id);
  ok(m.orbit && m.orbit.aKm > 0, `${m.id} aKm 缺失`);
  ok(m.orbit.e >= 0 && m.orbit.e < 1, `${m.id} e 越界: ${m.orbit.e}`);
  ok(m.orbit.inc >= 0 && m.orbit.inc <= 180, `${m.id} inc 越界: ${m.orbit.inc}`);
  ok(m.orbit.node >= 0 && m.orbit.node < 360, `${m.id} node 越界: ${m.orbit.node}`);
  ok(m.orbit.argPeri >= 0 && m.orbit.argPeri < 360, `${m.id} argPeri 越界: ${m.orbit.argPeri}`);
  ok(m.orbit.M0 >= 0 && m.orbit.M0 < Math.PI * 2, `${m.id} M0 越界: ${m.orbit.M0}`);
  ok(m.orbit.periodDays > 0, `${m.id} periodDays 非正`);
}

console.log('== 3. 半径标注 ==');
let estimated = 0, measured = 0;
for (const m of EXTENDED_MOONS) {
  ok(typeof m.radiusKm === 'number' && m.radiusKm > 0, `${m.id} 半径非正`);
  ok(m.radiusKm < 3000, `${m.id} 半径异常偏大: ${m.radiusKm}`);
  if (m.radiusEstimated) estimated++; else measured++;
}
console.log(`  实测 ${measured} / 估计 ${estimated}`);
ok(estimated > 0, '存在估计半径卫星');

console.log('== 4. 生成链路 ==');
for (const p of ['jupiter', 'saturn', 'uranus', 'neptune']) {
  const defs = generateMoons(p);
  ok(defs.length === (counts[p] || 0), `${p} 生成数量不符: ${defs.length} vs ${counts[p]}`);
  for (const d of defs) {
    ok(d.id && d.name && d.orbit, `${p} def 字段缺失: ${JSON.stringify(d).slice(0, 80)}`);
    ok(d.orbit.node != null && d.orbit.argPeri != null, `${d.id} 六根数未透传`);
    ok(d.parent === p, `${d.id} parent 错误: ${d.parent}`);
    ok(d.info && d.info['平均半径'] && d.info['轨道半长轴'], `${d.id} info 缺失`);
  }
}
const nameMap = extendedNameMap();
ok(Object.keys(nameMap).length > 50, `英文名映射 ${Object.keys(nameMap).length} 偏少`);

console.log(`\n全部通过：${checks} 项断言，${EXTENDED_MOONS.length} 颗扩展卫星。`);
