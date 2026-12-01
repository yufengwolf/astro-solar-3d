/**
 * 星际跃迁（warp）效果。
 *
 * 核心原则：跃迁 = 「当前这片真实星空本身加速冲过来」，不是叠一层 CSS 假场景。
 *
 *  1. 页内跃迁 —— 真实 3D 星场飞驰层（warp-field.js）：星点沿视线从远向近
 *     高速掠过相机，近大远小由透视天然给出，每颗星拖成长轨（近长远短）。
 *     该层叠加在当前 3D 场景之上，被既有 bloom 一起处理，读作「从当前位置
 *     冲进星海」。时长默认 5 秒，且**整 5 秒都是动画**：加速(0~18%) →
 *     满速飞驰(18~72%) → 减速落定(72~100%)，没有任何「动画放完干等时间到」
 *     的空档。真实档位/相机切换在满速段结束那一帧执行，用户只看到穿越后
 *     继续减速、清晰落定，看不到跳变。
 *
 *  2. 跨页跃迁 —— 层级跳转走 location.href 整页刷新，WebGL 无法跨页延续：
 *     · 出场：调用当前页的 3D 星场做一次短脉冲加速（pulse），即「从当前位置
 *       加速冲出去」，随即导航；
 *     · 入场：新页 HTML 一到，warp-boot.js 同步铺一段同款 canvas 透视星场
 *       （1/z 投影、星点拉成长轨、深蓝底白星点），盖住 JS bundle 加载期；
 *     · 落定：main.js 首帧后 warpArrive() 让 canvas 星场减速淡出，露出新场景。
 *
 * 设计约束：
 *  - 星场非激活时整层隐藏，零开销，不影响静态画面与性能。
 *  - 尊重 prefers-reduced-motion：关闭后所有跃迁立即完成（仍执行 onPeak）。
 *  - 不认识任何具体天体/系统，纯视觉 + 回调，便于复用。
 */
import { createWarpField } from './warp-field.js';

const REDUCED = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// 1. 页内跃迁状态机（驱动 3D 星场飞驰层）
// ---------------------------------------------------------------------------
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

// 5 秒完整动画弧线：起步加速 → 满速飞驰巡航 → 减速落定。
// 关键：中段有一段满速平台（不是一到峰值就立刻回落），让 5 秒全程都在动，
// 而不是「1 秒放完效果 + 4 秒静止等待」。
const ACCEL_END = 0.18;   // 0 ~ 0.9s   加速
const CRUISE_END = 0.72;  // 0.9 ~ 3.6s 满速飞驰（峰值切档点）
function envelope(t) {
  if (t < ACCEL_END) return smooth(t / ACCEL_END);
  if (t < CRUISE_END) return 1;
  return smooth((1 - clamp01(t)) / (1 - CRUISE_END));
}

// 模块级持有当前控制器，供跨页出场调用 pulse()（当前场景加速冲出去）。
let activeWarp = null;

/**
 * @param {THREE.Scene} scene
 * @param {THREE.PerspectiveCamera} camera
 * @returns 控制器
 */
export function createWarp(scene, camera) {
  const field = createWarpField(scene, camera);

  const S = {
    active: false,
    t: 0,
    duration: 5,
    peakAt: 0.5,
    intensity: 1,
    peaked: false,
    onPeak: null,
    onDone: null,
  };

  function start(opts = {}) {
    const d = Math.max(0.2, Number(opts.duration) || 5);
    S.duration = d;
    S.peakAt = clamp01(opts.peakAt ?? CRUISE_END);
    S.intensity = clamp01(opts.intensity ?? 1);
    S.onPeak = opts.onPeak ?? null;
    S.onDone = opts.onDone ?? null;
    S.t = 0;
    S.peaked = false;

    if (REDUCED()) {
      // 无障碍：跳过动画，但保证 onPeak 的语义动作照常发生。
      field.hide();
      S.active = false;
      try { S.onPeak?.(); } finally { S.onDone?.(); }
      return;
    }
    S.active = true;
    field.update(0.0001, 1 / 60, camera);
  }

  function abort() {
    if (!S.active) return;
    S.active = false;
    S.onPeak = null;
    S.onDone = null;
    field.hide();
  }

  function update(dtSec) {
    if (!S.active) return;
    S.t += Math.max(0, Math.min(dtSec, 0.1)) / S.duration;
    const t = S.t;

    // 三段式包络：整段 5 秒都在动，中段满速巡航，末段才减速落定。
    const strength = envelope(t);
    field.update(strength * S.intensity, dtSec, camera);

    // 满速段结束那一帧执行真实切换：强度=1、飞得最快，跳变完全不可见；
    // 切换后还有一段减速飞驰作为「落定」，不是切完就干等。
    if (!S.peaked && t >= S.peakAt) {
      S.peaked = true;
      try { S.onPeak?.(); } catch (err) { console.error('[warp] onPeak', err); }
    }
    if (t >= 1) {
      S.active = false;
      field.hide();
      const done = S.onDone;
      S.onDone = null;
      try { done?.(); } catch (err) { console.error('[warp] onDone', err); }
    }
  }

  /** 跨页出场：当前 3D 星场做一次短促加速冲出，随即由调用方导航。 */
  function pulse(seconds = 0.6) {
    if (REDUCED()) return;
    if (S.active) return;   // 不打断正在进行的页内跃迁
    S.active = true;
    S.t = 0;
    S.duration = Math.max(0.2, seconds);
    S.peakAt = 0.42;
    S.intensity = 1;
    S.onPeak = null;
    S.onDone = () => field.hide();
    field.update(0.0001, 1 / 60, camera);
  }

  activeWarp = { pulse };

  const strengthNow = () => (S.active ? +envelope(S.t).toFixed(3) : 0);

  return {
    field,
    start,
    abort,
    update,
    pulse,
    get active() { return S.active; },
    get strength() { return strengthNow(); },
    get state() {
      return { active: S.active, strength: strengthNow(), t: +S.t.toFixed(3) };
    },
  };
}

// ---------------------------------------------------------------------------
// 2. 跨页跃迁：短脉冲出场 + 随 HTML 同步的 canvas 透视星场（见 warp-boot.js）
// ---------------------------------------------------------------------------
//
// 时序：
//   旧页 navigateWithWarp → 当前 3D 星场短促加速 pulse(600ms) → 导航
//   → 新页 HTML 一到，warp-boot.js 同步铺「同款 canvas 透视星场」按 5 秒
//     时间线完整播放（加速→满速→减速→淡出），盖住加载期；
//   → main.js 首帧后 warpArrive() 只是「允许落定」的开关，不再靠 setTimeout
//     干等时间到，动画本身走完 5 秒即自然结束。
const FLAG = 'astroWarpIn';
const OUT_MS = 600;

/** 出场：让当前 3D 星空加速冲出去，再导航，并留标记让新页铺 canvas 星场。 */
export function navigateWithWarp(url) {
  if (!url) return;
  if (REDUCED()) { location.href = url; return; }
  try { sessionStorage.setItem(FLAG, '1'); } catch { /* 隐私模式下忽略 */ }
  try { activeWarp?.pulse(OUT_MS / 1000); } catch { /* 星场未就绪也要能导航 */ }
  setTimeout(() => { location.href = url; }, OUT_MS);
}

/** 首帧渲染完成后收尾 canvas 星场。main.js 在 animate() 跑过首帧后调用。 */
export function warpArrive() {
  try { window.warpArrive?.(); } catch { /* ignore */ }
}
