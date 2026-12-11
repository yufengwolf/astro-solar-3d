import { REAL, CORE_MOON_FRAMES } from '../data/bodies-real.js';
import { EXTENDED_MOONS } from '../data/moons-extended.js';

// 扩展卫星（JPL 全量）与核心 REAL 合并为一个查找表，
// 让 mk() 对两类天体一视同仁。核心表优先，扩展表补齐。
const ALL_REAL = { ...REAL };
for (const m of EXTENDED_MOONS) {
  if (!ALL_REAL[m.id]) {
    ALL_REAL[m.id] = {
      radiusKm: m.radiusKm,
      rotationHours: m.rotationHours ?? 0,
      axialTilt: 0,
      orbit: { ...m.orbit },
    };
  }
}

/**
 * 用真实物理参数生成一个天体定义。
 * opts 可覆盖任何字段；opts.orbit 会与真实轨道参数合并（用于设 showLine / opacity / color）。
 *
 * ⚠ opts.noOrbit —— 必须显式声明，否则会踩坑：
 * REAL 里地球/火星/木星…都带「绕日轨道 aAU」。在子系统里它们是中心天体，
 * 若不声明 noOrbit，就会带着 1 AU 量级的半长轴绕原点公转，整个系统飞出画面。
 */
export function mk(id, name, opts = {}) {
  const r = ALL_REAL[id];
  if (!r) throw new Error(`未知天体: ${id}`);

  const base = {
    id,
    name,
    realRadiusKm: r.radiusKm,
    rotationHours: r.rotationHours,
    tilt: r.axialTilt,
  };

  if (r.orbit && !opts.noOrbit) {
    // 透传真实升交点经度 Ω：行星已升级为 JPL J2000 六根数（node/argPeri/M0）。
    // 卫星未定义 node 时仍为 0，行为不变。opts.orbit 只覆写颜色/透明度等显示项。
    base.orbit = { node: 0, ...r.orbit, showLine: true, ...(opts.orbit || {}) };

    // JPL 参考面标注：equatorial / Laplace 的 i 相对中心天体赤道面。
    // 主视图统一以黄道面为基准（bodies.js 不应用 frameTilt），此处保留
    // 真实参考面与轴倾角仅供信息卡标注；将来若加"赤道面视图"可直接启用。
    const frame = base.orbit.frame ?? CORE_MOON_FRAMES[id] ?? 'ecliptic';
    base.orbit.frame = frame;
    if (frame === 'equatorial' || frame === 'Laplace') {
      const parentTilt = ALL_REAL[opts.parent]?.axialTilt ?? 0;
      if (parentTilt) base.orbit.frameTilt = parentTilt;
    }
  }

  const { orbit, noOrbit, ...rest } = opts;
  return { ...base, ...rest };
}
