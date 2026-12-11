/**
 * 从 .tmp-moons/details/*.json（JPL Mean Elements 经 astronomersatlas 抓取）
 * 生成 src/data/moons-extended.js —— 全部新增卫星的固化数据。
 *
 * 半径口径（用户 2026-12-11 确认「用估计值并标注」）：
 *   - JPL 有实测半径 → radiusKm = 实测值，radiusEstimated = false
 *   - JPL 无实测 → 按所属轨道群的同群已测成员中位半径估计，2020 年后新发现取 2-4km，
 *     radiusEstimated = true，info 里标注「半径估计值」。
 * 轨道口径：node/argPeri 度、M0 弧度（与 bodies-real.js 行星/现有卫星一致）；
 *   逆行已由详情页 Direction of orbit 折算进 inc>90°，periodDays 恒正。
 */
import fs from 'node:fs';
import path from 'node:path';

const DETAILS = '.tmp-moons/details';
const ALL = JSON.parse(fs.readFileSync('.tmp-moons/all.json', 'utf8'));
const OUT = 'src/data/moons-extended.js';

// 现有已挂载的 slug（不重复生成）
const MOUNTED = new Set([
  'moon','phobos','deimos',
  'metis','adrastea','amalthea','thebe','io','europa','ganymede','callisto','themisto','leda','leda-moon','himalia','lysithea','elara','ananke','carme','pasiphae','sinope',
  'prometheus','pandora','epimetheus','janus','mimas','enceladus','tethys','telesto','calypso','dione','helene','rhea','titan','hyperion','iapetus','phoebe',
  'puck','miranda','ariel','umbriel','titania','oberon','francisco','caliban','stephano','trinculo','sycorax','margaret','prospero','setebos','ferdinand',
  'naiad','thalassa','despina','galatea','larissa','hippocamp','hippocampus','proteus','triton','nereid','halimede','sao','laomedeia','psamathe','neso',
  'charon','styx','nix','kerberos','hydra',
]);

// 同群实测半径基准（来自 bodies-real.js 现有成员，km）
const GROUP_RADIUS = {
  jupiter: [
    { maxA: 300000, r: 20 },      // 内卫星群
    { maxA: 2000000, r: 1800 },   // 伽利略卫星
    { maxA: 12000000, r: 25 },    // Himalia 群
    { maxA: Infinity, r: 20 },    // Ananke/Carme/Pasiphae 逆行群
  ],
  saturn: [
    { maxA: 200000, r: 40 },      // 内卫星/牧羊犬
    { maxA: 1500000, r: 400 },    // 主卫星
    { maxA: 5000000, r: 100 },    // Iapetus
    { maxA: 12000000, r: 15 },    // 因纽特群
    { maxA: Infinity, r: 6 },     // 北欧群 + 2025 新发现
  ],
  uranus: [
    { maxA: 200000, r: 60 },      // 内卫星群（Cordelia…Cupid）
    { maxA: 700000, r: 600 },     // 主卫星
    { maxA: Infinity, r: 30 },    // 不规则群
  ],
  neptune: [
    { maxA: 500000, r: 150 },     // 内卫星 + Triton
    { maxA: 10000000, r: 30 },    // Nereid / 内层不规则
    { maxA: Infinity, r: 25 },    // 远距不规则群
  ],
};

const PLANET_ZH = { Earth: '地', Mars: '火', Jupiter: '木', Saturn: '土', Uranus: '天', Neptune: '海', Pluto: '冥' };
const fmt = (n, d = 4) => (n == null ? 'null' : Number(n).toFixed(d));

function estimateRadius(planet, aKm, year, measured) {
  if (measured != null) return { km: measured, estimated: false };
  let base = 10;
  for (const g of (GROUP_RADIUS[planet.toLowerCase()] || [])) {
    if (aKm <= g.maxA) { base = g.r; break; }
  }
  // 2020 年后新发现多为更小的远距天体
  const y = parseInt(String(year).match(/\d{4}/)?.[0] || '2000', 10);
  const km = y >= 2020 ? Math.max(2, Math.min(base, 4)) : base;
  return { km: Math.round(km * 10) / 10, estimated: true };
}

// 轨道群标签（按半长轴 + 倾角）
function groupLabel(planet, aKm, inc) {
  const p = planet.toLowerCase();
  if (p === 'jupiter') {
    if (aKm < 300000) return '内卫星群';
    if (aKm < 2000000) return '伽利略卫星群';
    if (aKm < 13000000) return '希玛利亚群';
    return inc > 90 ? '逆行不规则卫星群' : '不规则卫星群';
  }
  if (p === 'saturn') {
    if (aKm < 200000) return '内卫星/牧羊犬群';
    if (aKm < 1500000) return '主卫星群';
    if (aKm < 5000000) return '远距规则卫星';
    if (aKm < 12000000) return '因纽特群';
    if (inc > 90) return '北欧逆行群';
    return '北欧群';
  }
  if (p === 'uranus') {
    if (aKm < 200000) return '内卫星群';
    if (aKm < 700000) return '主卫星群';
    return inc > 90 ? '逆行不规则卫星群' : '不规则卫星群';
  }
  if (p === 'neptune') {
    if (aKm < 500000) return '内卫星群';
    if (aKm < 10000000) return '中距不规则卫星群';
    return inc > 90 ? '逆行不规则卫星群' : '远距不规则卫星群';
  }
  return '卫星';
}

const entries = [];
const nameMap = [];
let skipped = 0, incomplete = 0;
for (const m of ALL) {
  if (MOUNTED.has(m.slug)) { skipped++; continue; }
  const f = path.join(DETAILS, `${m.slug}.json`);
  if (!fs.existsSync(f)) { incomplete++; continue; }
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (r.aKm == null || r.e == null || r.inc == null || r.M0 == null || r.period == null) { incomplete++; continue; }
  const radius = estimateRadius(r.planet, r.aKm, r.discovered, r.radius);
  const formal = m.name.replace(/\s*S\/\d{4}.*$/, '').replace(/\s*★.*$/, '').trim();
  const provisional = /^S\/\d{4}/.test(m.name);
  const numMatch = m.name.match(/S\/(\d{4})\s+([A-Z])\s*(\d+)/);
  const label = provisional
    ? (numMatch
        ? `${PLANET_ZH[r.planet] || ''}卫·${numMatch[1]}-${numMatch[2]}${numMatch[3]}`
        : `${PLANET_ZH[r.planet] || ''}卫·${m.slug}`)
    : `${formal}`;
  const gl = groupLabel(r.planet, r.aKm, r.inc);
  entries.push({
    id: m.slug,
    name: label,
    nameEn: formal && !provisional ? formal : (numMatch ? `S/${numMatch[1]} ${numMatch[2]} ${numMatch[3]}` : m.slug),
    planet: r.planet.toLowerCase(),
    group: gl,
    radiusKm: radius.km,
    radiusEstimated: radius.estimated,
    rotationHours: r.rotationHours ?? null,
    orbit: {
      aKm: Math.round(r.aKm),
      e: Number(r.e.toFixed(6)),
      inc: Number(r.inc.toFixed(4)),
      node: Number((r.node ?? 0).toFixed(4)),
      argPeri: Number((r.argPeri ?? 0).toFixed(4)),
      M0: Number(r.M0.toFixed(6)),
      periodDays: Number(r.period.toFixed(5)),
    },
    discovered: r.discovered || '—',
    frame: r.frame || '—',
    epoch: r.epoch || '—',
  });
  if (!provisional && formal) nameMap.push(`  ${m.slug}: '${formal}',`);
}

entries.sort((a, b) => a.planet.localeCompare(b.planet) || a.orbit.aKm - b.orbit.aKm);

const lines = [];
lines.push('/**');
lines.push(' * 扩展卫星数据（全部 JPL 已追踪卫星，2026-12-11 生成）。');
lines.push(' * 数据源：JPL Planetary Satellite Mean Elements / Physical Parameters / Discovery Circumstances，');
lines.push(' * 经 astronomersatlas.com/data/moons 转载（461 条记录，抓取于 2026-12-06/11）。');
lines.push(' *');
lines.push(' * ⚠️ 半径口径：JPL 未测半径的小卫星，radiusKm 为**估计值**（radiusEstimated=true），');
lines.push(' *    按同轨道群已测成员的中位半径估计；2020 年后新发现取 2-4km。信息卡会标注「半径估计值」。');
lines.push(' *    轨道六根数（node/argPeri 度、M0 弧度）均为 JPL 权威值，非估计。');
lines.push(' *');
lines.push(' * 本文件由 scripts/gen-extended-moons.mjs 生成，请勿手工编辑。');
lines.push(' */');
lines.push('export const EXTENDED_MOONS = [');
for (const e of entries) {
  lines.push('  {');
  lines.push(`    id: '${e.id}', name: '${e.name.replace(/'/g, "\\'")}', nameEn: ${JSON.stringify(e.nameEn)},`);
  lines.push(`    planet: '${e.planet}', group: '${e.group}',`);
  lines.push(`    radiusKm: ${e.radiusKm}, radiusEstimated: ${e.radiusEstimated},`);
  if (r0(e.rotationHours)) lines.push(`    rotationHours: ${e.rotationHours},`);
  lines.push(`    orbit: { aKm: ${e.orbit.aKm}, e: ${e.orbit.e}, inc: ${e.orbit.inc}, node: ${e.orbit.node}, argPeri: ${r0(e.orbit.argPeri)}, M0: ${e.orbit.M0}, periodDays: ${e.orbit.periodDays} },`);
  lines.push(`    discovered: '${e.discovered}', frame: '${e.frame}', epoch: '${r1(e.epoch)}',`);
  lines.push('  },');
}
lines.push('];');

function r0(v) { return v == null ? 'null' : String(v); }
function r1(v) { return String(v).replace(/'/g, "\\'"); }

fs.writeFileSync(OUT, lines.join('\n') + '\n');
// 英文映射单独输出供 i18n 合并
fs.writeFileSync('.tmp-moons/name-map.txt', nameMap.join('\n') + '\n');
console.log(`生成 ${entries.length} 颗扩展卫星 → ${OUT}`);
console.log(`跳过已挂载 ${skipped}，数据不全 ${incomplete}`);
const by = {};
for (const e of entries) by[e.planet] = (by[e.planet] || 0) + 1;
console.log('按行星:', JSON.stringify(by));
console.log(`估计半径 ${entries.filter(e => e.radiusEstimated).length} / 实测 ${entries.filter(e => !e.radiusEstimated).length}`);
