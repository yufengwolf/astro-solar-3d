/**
 * 角尺寸驱动的精细 LOD（纯数学，无 Three.js / 无 DOM，供 Node 直接断言）。
 *
 * 这是任务 #165 的核心：把 #164 的粗粒度「按相机距离一刀切」升级为
 * **逐天体按自身角尺寸（相机距离 ÷ 天体半径，即 d/R）判定**。
 *
 * 设计依据（docs/unified-coordinate-and-anchor.md §5）：
 *   球面 → 淡出 → 点 → 视野外，全部由真实角尺寸物理驱动，
 *   复用 zoom-ladder.js 已验证的阈值，不新造第二套尺度。
 *
 * 阈值语义（R = 天体场景半径，d = 相机到该天体的场景距离）：
 *   d/R < 9           特写（closeup）——球面不透明，物体占屏高约 1/4
 *   9 ≤ d/R < 12      球面（sphere）——完全不透明
 *   12 ≤ d/R < 60     淡出（fading）——球体透明度 1→0（portraitOpacity）
 *   d/R ≥ 60          点（point）——球体隐藏，发光天体退化为恒定占屏的光晕点
 *
 * 为什么用场景坐标而非真实光年：
 *   view-presets.js 的 closeupDistance(radius) = 9 × 场景半径，
 *   所以特写帧在场景坐标下 d/R 天然 = 9，与 zoom-ladder 阈值完全自洽。
 *   若改用真实光年距离，压缩函数会把两者错开，反而丢失这个不变量。
 *
 * 与 zoom-ladder 的关系：
 *   portraitOpacity(dLy, radiusLy) 内部只算 ratio = d/r 后做线性映射，
 *   与单位无关，因此这里直接传 (distance, radius) 场景值即可复用。
 */

import {
  CLOSEUP_FACTOR,
  FULL_FACTOR,
  REVEAL_FACTOR,
  portraitOpacity,
} from './zoom-ladder.js';

/** LOD 模式的稳定标识（供场景层 switch 与测试断言） */
export const LOD_MODES = Object.freeze({
  CLOSEUP: 'closeup',
  SPHERE: 'sphere',
  FADING: 'fading',
  POINT: 'point',
});

/** 天体角尺寸比：d/R。半径无效或距离为负时视为无穷远（退化成点）。 */
export function angularRatio(radius, distance) {
  if (!(radius > 0) || !(Number.isFinite(distance)) || distance < 0) return Infinity;
  return distance / radius;
}

/**
 * 单个天体的角尺寸 LOD 状态。
 *
 * @param {number} radius 天体场景半径
 * @param {number} distance 相机到该天体的场景距离
 * @param {object} [opts]
 * @param {number} [opts.closeupFactor=9]
 * @param {number} [opts.fullFactor=12]
 * @param {number} [opts.revealFactor=60]
 * @returns {{mode:string, ratio:number, opacity:number, sphereVisible:boolean, pointVisible:boolean}}
 *          sphereVisible —— 球体是否需要渲染（opacity 仍 > 0）
 *          pointVisible  —— 是否已退化到点阈值（发光天体据此画恒定占屏光晕）
 */
export function lodStateFor(radius, distance, opts = {}) {
  const closeup = opts.closeupFactor ?? CLOSEUP_FACTOR;
  const full = opts.fullFactor ?? FULL_FACTOR;
  const reveal = opts.revealFactor ?? REVEAL_FACTOR;
  const ratio = angularRatio(radius, distance);

  let mode;
  // 边界用相对容差包住：closeupDistance() 返回恰好 9R，但 distance/radius 的
  // 浮点运算常得 9.000000000000002，裸比较会错判成 sphere，导致特写帧状态抖动。
  const eps = 1e-9;
  if (ratio <= closeup * (1 + eps)) mode = LOD_MODES.CLOSEUP;
  else if (ratio <= full * (1 + eps)) mode = LOD_MODES.SPHERE;  // 12R opacity=1，仍全不透明
  else if (ratio < reveal) mode = LOD_MODES.FADING;
  else mode = LOD_MODES.POINT;

  // 复用 zoom-ladder 的淡出曲线：12R→1，60R→0，中间线性。
  const opacity = portraitOpacity(distance, radius);

  return {
    mode,
    ratio,
    opacity,
    sphereVisible: opacity > 1e-3,
    pointVisible: ratio >= reveal,
  };
}

/**
 * 每帧只留角尺寸最大（d/R 最小）的一颗显球面特写，其余保持点态。
 * 与 zoom-ladder.selectStarPortrait 同一不变量：防止极端相机位置出现两个球面穿模。
 *
 * @param candidates [{id, radius, distance, visible?}]
 * @returns {string|null} 应显示球面的天体 id
 */
export function selectAngularPortrait(candidates, opts = {}) {
  const reveal = opts.revealFactor ?? REVEAL_FACTOR;
  let best = null;
  let bestRatio = Infinity;
  for (const c of candidates) {
    if (!c || c.visible === false) continue;
    const ratio = angularRatio(c.radius, c.distance);
    if (ratio < bestRatio && ratio < reveal) {
      bestRatio = ratio;
      best = c;
    }
  }
  return best ? best.id : null;
}

/**
 * 批量判定：把每个天体的世界坐标与相机位置代入角尺寸判定。
 *
 * @param bodies [{id, radius, pos:[x,y,z]|null}]  pos=null 表示动态天体未提供位置
 * @param cameraPos [x,y,z]
 * @returns {Map<string, {mode,ratio,opacity,sphereVisible,pointVisible}>}
 */
export function lodStatesForBodies(bodies, cameraPos, opts = {}) {
  const states = new Map();
  for (const b of bodies) {
    if (!b?.pos) {
      states.set(b?.id, { mode: LOD_MODES.POINT, ratio: Infinity, opacity: 0, sphereVisible: false, pointVisible: true });
      continue;
    }
    const dx = b.pos[0] - cameraPos[0];
    const dy = b.pos[1] - cameraPos[1];
    const dz = b.pos[2] - cameraPos[2];
    const distance = Math.hypot(dx, dy, dz);
    states.set(b.id, lodStateFor(b.radius, distance, opts));
  }
  return states;
}

/** 汇总统计，供调试钩子 / 测试断言一眼看出当前 LOD 分布 */
export function lodSummary(states) {
  const summary = { closeup: 0, sphere: 0, fading: 0, point: 0, sphereVisible: 0, pointVisible: 0 };
  for (const s of states.values()) {
    if (summary[s.mode] != null) summary[s.mode]++;
    if (s.sphereVisible) summary.sphereVisible++;
    if (s.pointVisible) summary.pointVisible++;
  }
  return summary;
}
