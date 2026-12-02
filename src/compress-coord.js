/**
 * 统一压缩坐标体系 —— 阶段二架构级重写的核心数学基础。
 *
 * 设计见 docs/unified-coordinate-and-anchor.md。
 *
 * 核心思想：真实物理量（距离光年、半径 km）跨度达 10¹⁰~10¹⁹ 倍，
 * 线性映射无法同时容纳近处特写与宏观全景。采用全局幂律压缩：
 *   距离：D_scene(d) = A_d · d^p_d
 *   半径：r_scene(r) = A_r · r^p_r
 * p<1 的幂律在双对数坐标下是直线，天然保持跨尺度次序，
 * 且让角尺寸随距离平滑变化，符合「慢慢缩小」的感知。
 *
 * 方向真源复用 src/coord/galactic.js（银道坐标换算），本模块只处理距离/半径压缩。
 *
 * ⚠ 全局唯一：所有系统共用这套压缩参数，禁止各系统自定不同的压缩幂——
 * 这正是此前「坐标割裂」（太阳系 AU 压缩 vs 银河系 kpc 坐标）的根源。
 */

import {
  galacticToScene, equatorialToGalactic, LY_PER_KPC,
} from './coord/galactic.js';

// ---------- 物理常数 ----------
export const AU_KM = 149597870.7;
export const SUN_RADIUS_KM = 695700;
export const LY_M = 9.4607304725808e15;
/** 1 AU ≈ 1.5813e-5 光年 */
export const AU_TO_LY = AU_KM / LY_M;

// ---------- 全局压缩参数（标定后固定，全局唯一）----------
// 标定依据（跨层级尺度协调）：
//   · 可观测宇宙跨度 9.3e10 ly → ~60000 场景单位（A_d）
//   · 地球半径 6371 km → ~0.015 场景单位（A_r），由此太阳半径 ≈0.1、
//     海王星轨道 ≈0.757，太阳半径 < 水星轨道，比例协调不陷进太阳。
//   · p_d=0.35 / p_r=0.40：p_r 略大于 p_d，让近处天体特写时有足够尺寸。
export const COMPRESSION = {
  distancePower: 0.35,  // p_d：距离压缩幂指数
  radiusPower: 0.40,    // p_r：半径压缩幂指数
  distanceScale: 8.7,   // A_d：距离缩放常数
  radiusScale: 0.00045, // A_r：半径缩放常数
  minRadius: 0.0005,    // 半径下限（场景单位），兜住极端小的天体
};

/**
 * 太阳系轨道距离的线性缩放因子（AU → 场景单位）。
 *
 * 为什么太阳系轨道距离不用统一幂律压缩：
 * 幂律 D=A·d^p 为宏观宇宙（光年~亿光年）标定。1 AU = 1.58e-5 光年，
 * 在 p_d=0.35 下压缩后仅 0.016，小于太阳半径 0.098——地球会陷进太阳。
 * 这是幂律的固有限制：无法同时满足 AU 级与宇宙级。
 *
 * 解决方案：太阳系轨道距离用线性缩放，保持太阳系内部真实比例。
 * 太阳系整体作为 group 挂在太阳（统一场景原点）下，相机从银河系
 * 拉远到太阳系时，太阳系 group 自然缩小成点——不存在层级割裂，
 * 因为所有天体都在单一场景中，轨道偏移只是太阳位置上的偏移量。
 *
 * 标定：SOLAR_SCALE=0.2 使地球轨道=0.2（太阳半径的 2 倍，不陷进太阳），
 * 阋神星轨道=13.57 < 比邻星 14.42（距离次序与真实一致）。
 */
export const SOLAR_SCALE = 0.2;

/**
 * 标定全局压缩常数。
 *
 * 标定策略：让最大层（可观测宇宙）跨度映射到 targetMax 场景单位，
 * 参考天体（地球）半径映射到 targetRef 场景单位。这样各层级在统一场景中
 * 的相对次序与感知连续都由这组常数保证。
 *
 * @param {number[]} allSpanLy 所有层级的真实跨度（光年）
 * @param {number} refRadiusKm 参考天体真实半径（km，通常取地球 6371）
 * @param {number} [targetMax=60000] 最大层跨度映射到的场景距离
 * @param {number} [targetRef=6.4] 参考天体半径映射到的场景半径
 * @returns {object} 标定后的压缩参数副本
 */
export function calibrateCompression(allSpanLy, refRadiusKm, targetMax = 60000, targetRef = 6.4) {
  const maxSpan = Math.max(...allSpanLy.filter((v) => v > 0), 1);
  COMPRESSION.distanceScale = targetMax / Math.pow(maxSpan, COMPRESSION.distancePower);
  COMPRESSION.radiusScale = targetRef / Math.pow(Math.max(refRadiusKm, 1), COMPRESSION.radiusPower);
  return { ...COMPRESSION };
}

/**
 * 距离压缩：真实距离(光年) → 场景距离。
 * 幂律压缩，保持跨尺度次序（A 比 B 远 → 压缩后 A 仍比 B 远）。
 */
export function compressDistance(dLy) {
  const d = Math.max(dLy, 1e-15);
  return COMPRESSION.distanceScale * Math.pow(d, COMPRESSION.distancePower);
}

/**
 * 半径压缩：真实半径(km) → 场景半径。
 * 幂律压缩 + 下限兜底，避免极端小天体不可见。
 */
export function compressRadius(radiusKm) {
  const r = Math.max(radiusKm, 1e-9);
  return Math.max(
    COMPRESSION.radiusScale * Math.pow(r, COMPRESSION.radiusPower),
    COMPRESSION.minRadius
  );
}

/**
 * 由半径Sun（相对太阳半径的倍数）计算场景半径。
 * 银河系恒星常用 radiusSun 表达真实大小。
 */
export function compressRadiusSun(radiusSun) {
  return compressRadius(radiusSun * SUN_RADIUS_KM);
}

/**
 * 方向换算：银道坐标 (l, b) → 单位方向向量（场景坐标方向）。
 * 复用 coord/galactic.js 唯一真源，只取方向不取距离。
 */
export function directionToScene(l, b) {
  return galacticToScene(l, b, 1);
}

/**
 * 由银道坐标 + 距离 → 统一场景坐标。
 * 方向用真实银道坐标（唯一真源），距离用统一压缩函数。
 *
 * @param {number} l 银经（度）
 * @param {number} b 银纬（度）
 * @param {number} dLy 真实距离（光年）
 * @returns {[number, number, number]} 场景坐标 [x, y, z]
 */
export function scenePosFromGalactic(l, b, dLy) {
  const dir = directionToScene(l, b);
  const dist = compressDistance(dLy);
  return [dir[0] * dist, dir[1] * dist, dir[2] * dist];
}

/**
 * 由已有的 galaxyPos（kpc 坐标）+ 光年距离 → 统一场景坐标。
 *
 * galaxyPos 是 galacticToScene(l, b, dKpc) 的结果，方向已确定；
 * 这里只取方向、用统一压缩函数重算距离，保证跨层级一致。
 *
 * @param {[number, number, number]} galaxyPos kpc 坐标 [x, y, z]
 * @param {number} dLy 真实距离（光年）
 * @returns {[number, number, number]} 场景坐标
 */
export function scenePosFromGalaxyPos(galaxyPos, dLy) {
  const dKpc = Math.hypot(galaxyPos[0], galaxyPos[1], galaxyPos[2]);
  if (dKpc < 1e-12) return [0, 0, 0];
  const dir = [galaxyPos[0] / dKpc, galaxyPos[1] / dKpc, galaxyPos[2] / dKpc];
  const dist = compressDistance(dLy);
  return [dir[0] * dist, dir[1] * dist, dir[2] * dist];
}

/**
 * 由赤道坐标 + 距离 → 统一场景坐标。
 * 先转银道坐标，再复用 scenePosFromGalactic。
 *
 * @param {number} raDeg 赤经（度，J2000）
 * @param {number} decDeg 赤纬（度，J2000）
 * @param {number} dLy 真实距离（光年）
 * @returns {[number, number, number]} 场景坐标
 */
export function scenePosFromEquatorial(raDeg, decDeg, dLy) {
  const [l, b] = equatorialToGalactic(raDeg, decDeg);
  return scenePosFromGalactic(l, b, dLy);
}

/**
 * 反向：场景距离 → 真实距离（光年）。
 * 用于比例尺 UI 显示「当前视野对应多少光年」。
 */
export function decompressDistance(sceneDist) {
  if (sceneDist <= 0) return 0;
  return Math.pow(sceneDist / COMPRESSION.distanceScale, 1 / COMPRESSION.distancePower);
}

/**
 * 反向：场景半径 → 真实半径（km）。
 */
export function decompressRadius(sceneRadius) {
  if (sceneRadius <= 0) return 0;
  return Math.pow(sceneRadius / COMPRESSION.radiusScale, 1 / COMPRESSION.radiusPower);
}
