/**
 * 扩展卫星 def 生成器。
 * 从 src/data/moons-extended.js 的 JPL 数据生成 main.js 可直接渲染的 def，
 * 供各行星子系统用 `...generateMoons('jupiter')` 展开进 bodies 数组。
 *
 * 设计要点（390 颗全量）：
 *   - 所有卫星都画轨道线：六根数齐全却不画环，看起来就像「只有名字和点」。
 *     远距不规则群数量多，按群压低透明度，靠群组分视图再看清具体结构。
 *   - 半径用 JPL 实测或按群估计（ moons-extended.js 已标注 radiusEstimated ）。
 *   - cameraOffset 随轨道半径对数缩放，保证点击远距天体时相机有合理取景。
 *   - info 自动生成，半径标注「估计」字样，避免把估计值当实测呈现。
 */
import { EXTENDED_MOONS } from '../data/moons-extended.js';
import { mk } from './mk.js';

const GROUP_COLORS = {
  '内卫星群': 0xa8b4c0, '内卫星/牧羊犬群': 0xb0a89a,
  '主卫星群': 0xb8b0a4, '伽利略卫星群': 0xc8b8a0, '远距规则卫星': 0x9aa8b8,
  '希玛利亚群': 0x9c9691, '因纽特群': 0x8fa8a0, '北欧群': 0x8f9caa, '北欧逆行群': 0x9a8fa8,
  '中距不规则卫星群': 0x8fa0a8, '不规则卫星群': 0x93909a, '远距不规则卫星群': 0x8f8a9a,
  '逆行不规则卫星群': 0xa08f9a, '卫星': 0x9aa6b8,
};

// 轨道线透明度按群分级：内卫星线少可以亮，逆行不规则群 200+ 条必须压暗，
// 否则全景档叠成一片灰白。仍然是真实轨道，只是视觉权重不同。
const GROUP_LINE_OPACITY = {
  '内卫星群': 0.34, '内卫星/牧羊犬群': 0.32,
  '主卫星群': 0.26, '伽利略卫星群': 0.3, '远距规则卫星': 0.16,
  '希玛利亚群': 0.13, '因纽特群': 0.12, '北欧群': 0.1, '北欧逆行群': 0.07,
  '中距不规则卫星群': 0.09, '不规则卫星群': 0.08, '远距不规则卫星群': 0.08,
  '逆行不规则卫星群': 0.07, '卫星': 0.12,
};

const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const fmtPeriod = (d) => d >= 365 ? `${(d / 365.25).toFixed(2)} 年` : d >= 1 ? `${d.toFixed(2)} 天` : `${(d * 24).toFixed(1)} 小时`;

/** 生成一个扩展卫星的 def */
function moonDef(m) {
  const color = GROUP_COLORS[m.group] ?? 0x9aa6b8;
  const lineOpacity = GROUP_LINE_OPACITY[m.group] ?? 0.1;
  const retro = m.orbit.inc > 90;
  const radiusText = `${m.radiusKm} km${m.radiusEstimated ? '（估计值）' : ''}`;
  const info = {
    类型: `${m.group}${retro ? ' · 逆行' : ''}`,
    平均半径: radiusText,
    轨道半长轴: `${fmtInt(m.orbit.aKm)} km`,
    偏心率: m.orbit.e.toFixed(4),
    轨道倾角: `${m.orbit.inc.toFixed(2)}°${retro ? '（逆行）' : ''}`,
    公转周期: fmtPeriod(m.orbit.periodDays),
    发现: m.discovered || '—',
    参考平面: m.frame || '—',
    历元: m.epoch || '—',
    简介: `JPL 已追踪卫星。${m.radiusEstimated ? 'JPL 未公布实测半径，此处按同轨道群典型值估计，仅供视觉参考。' : '半径取自 JPL 实测值。'}`,
  };
  // 轨道半长轴对数缩放的相机偏移：近距卫星 3，远距 10+
  const aM = m.orbit.aKm / 1e6;
  const cameraOffset = Math.min(12, Math.max(3, 3 + Math.log10(1 + aM) * 2.4));
  return mk(m.id, m.name, {
    color, parent: m.planet,
    orbit: {
      showLine: true,
      opacity: lineOpacity,
      color: retro ? 0xa88f9c : color,
      group: m.group,
      // JPL 表头标注的参考面：equatorial / Laplace 需叠加父行星轴倾角，
      // ecliptic（不规则群）保持相对黄道面的原始朝向。
      frame: m.frame,
    },
    cameraOffset: Number(cameraOffset.toFixed(1)),
    info,
  });
}

/** 生成某行星的全部扩展卫星 def */
export function generateMoons(planet) {
  return EXTENDED_MOONS.filter((m) => m.planet === planet).map(moonDef);
}

/** 扩展卫星的英文映射（供 i18n 使用） */
export function extendedNameMap() {
  const out = {};
  for (const m of EXTENDED_MOONS) if (m.nameEn && !/^S\//.test(m.nameEn)) out[m.id] = m.nameEn;
  return out;
}

/** 各行星扩展卫星数量（供自检/文案） */
export function extendedCounts() {
  const out = {};
  for (const m of EXTENDED_MOONS) out[m.planet] = (out[m.planet] || 0) + 1;
  return out;
}
