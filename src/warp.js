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
 *  2. 跨页跃迁 —— 层级跳转走 location.href 整页刷新，WebGL 无法跨页延续。
 *     全程**只有一段动画**：出场时当前 3D 星场按同一条三段式包络完整飞驰
 *     5 秒（加速→满速→减速落定），末帧才导航。动画期间后台 fetch 预热目标
 *     页的 HTML/JS/CSS，让导航后几乎瞬间出首帧。入场**不再播第二段动画**，
 *     warp-boot.js 只用一层静态深蓝遮罩盖住极短的加载尾巴，首帧即淡出，
 *     自然露出新层级内容——不出现「动画放两遍」或「播完干等」。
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

// 跨页出场包络：加速 → 满速保持到末帧。出场是「冲出去」，不该减速落定；
// 末帧仍是满速飞驰，切页瞬间被高速星轨掩盖，自然过渡到新层级内容。
function exitEnvelope(t) {
  if (t < ACCEL_END) return smooth(t / ACCEL_END);
  return 1;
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
    mode: 'warp',          // 'warp' 页内三段式 / 'exit' 跨页加速冲出
    onPeak: null,
    onDone: null,
  };

  function start(opts = {}) {
    const d = Math.max(0.2, Number(opts.duration) || 5);
    S.duration = d;
    S.peakAt = clamp01(opts.peakAt ?? CRUISE_END);
    S.intensity = clamp01(opts.intensity ?? 1);
    S.mode = 'warp';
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

    // 页内三段式落定；跨页出场加速后满速保持到末帧（冲出去不减速）。
    const strength = S.mode === 'exit' ? exitEnvelope(t) : envelope(t);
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

  /**
   * 跨页出场：当前 3D 星场完整飞驰一段时间（默认 5 秒），末帧由 onDone 导航。
   * 这是跨页跃迁唯一的一段动画——不再有入场的第二段。
   * 返回是否成功启动（已在跃迁中则拒绝，避免叠加）。
   */
  function pulse(seconds = 5, onDone = null) {
    if (REDUCED()) { try { onDone?.(); } catch { /* ignore */ } return false; }
    if (S.active) return false;   // 不打断正在进行的页内跃迁
    S.active = true;
    S.t = 0;
    S.mode = 'exit';
    S.duration = Math.max(0.2, seconds);
    S.peakAt = 2;              // 出场不切档
    S.intensity = 1;
    S.onPeak = null;
    S.onDone = onDone ?? (() => field.hide());
    field.update(0.0001, 1 / 60, camera);
    return true;
  }

  activeWarp = { pulse };

  const strengthNow = () => (S.active
    ? +(S.mode === 'exit' ? exitEnvelope(S.t) : envelope(S.t)).toFixed(3)
    : 0);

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
// 2. 跨页跃迁：唯一的 5 秒出场动画 + 后台预热 + 静态遮罩收尾（见 warp-boot.js）
// ---------------------------------------------------------------------------
//
// 时序：
//   旧页 navigateWithWarp → 当前 3D 星场完整飞驰 5 秒（加速→满速），
//   同时后台 fetch 目标页 HTML + JS + CSS 预热浏览器缓存；
//   → 末帧 onDone 才导航 → 新页 warp-boot.js 只铺一层静态深蓝遮罩盖住
//   极短加载尾巴，main.js 首帧后立刻淡出，自然露出新层级内容。
//   全程只有出场那一段动画，没有第二段，也没有静止等待。
const FLAG = 'astroWarpIn';
const OUT_MS = 5000;

/** 后台预热目标页资源：HTML 里的 modulepreload / stylesheet 全部 fetch 进缓存。 */
function prewarm(url) {
  if (typeof fetch !== 'function') return;
  fetch(url, { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.text() : null))
    .then((html) => {
      if (!html) return null;
      const base = new URL(url, location.href);
      const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
        .map((m) => new URL(m[1], base).href);
      return Promise.all(assets.map((u) => fetch(u, { credentials: 'same-origin' }).catch(() => {})));
    })
    .catch(() => { /* 预热失败不影响导航，只是首帧慢一点 */ });
}

/**
 * 出场：当前 3D 星空完整飞驰 5 秒（唯一一段动画），末帧才导航。
 * 动画期间预热目标页资源，让导航后几乎瞬间出首帧。
 */
export function navigateWithWarp(url) {
  if (!url) return;
  if (REDUCED()) { location.href = url; return; }
  try { sessionStorage.setItem(FLAG, '1'); } catch { /* 隐私模式下忽略 */ }
  prewarm(url);
  let navigated = false;
  const go = () => {
    if (navigated) return;
    navigated = true;
    location.href = url;
  };
  // 星场未就绪/已在跃迁中也要能导航：退化为立即跳转。
  try {
    if (!activeWarp?.pulse(OUT_MS / 1000, go)) go();
  } catch { go(); }
}

/** 首帧渲染完成后收尾静态遮罩。main.js 在 animate() 跑过首帧后调用。 */
export function warpArrive() {
  try { window.warpArrive?.(); } catch { /* ignore */ }
}
