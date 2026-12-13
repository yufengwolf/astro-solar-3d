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
 *     下钻（如银河系点「太阳系」）额外带**飞行终点**：相机在出场动画期间
 *     沿单调进度曲线从当前位姿真实飞向目标天体的世界坐标，t=1 恰好抵达
 *     瞬间导航——用户看到「镜头一路飞过去并落定」，而不是星场在静态相机
 *     前飞驰、末帧突然跳页。
 *
 *  3. 正反互逆：下钻时把这条边的相机起点/终点存进 sessionStorage；从子层
 *     跳回父层时取出同一条边**倒放**——缩放倍数取倒数、视线旋转取逆矩阵、
 *     星场包络由「加速→满速」翻成「满速→减速」、飞行节奏也倒过来。于是
 *     本星系群→银河系 与 银河系→本星系群 是同一段动画的正反播放。
 *
 * 设计约束：
 *  - 星场非激活时整层隐藏，零开销，不影响静态画面与性能。
 *  - 尊重 prefers-reduced-motion：关闭后所有跃迁立即完成（仍执行 onPeak）。
 *  - 不认识任何具体天体/系统，纯视觉 + 回调，便于复用。
 */
import * as THREE from 'three';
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

// 飞行落点进度曲线：单调 0→1，加速 → 匀速巡航 → 减速落定，t=1 恰好抵达终点。
// 与 envelope（强度曲线）形状一致但单调递增，供相机位姿插值使用——
// 起步慢、中段快、末段慢下来正好停在目标天体上，读作「慢慢飞过去并落定」。
function flyProgress(t) {
  if (t < ACCEL_END) {
    // 加速段：smoothstep 从 0 起，覆盖 20% 行程
    return 0.2 * smooth(t / ACCEL_END);
  }
  if (t < CRUISE_END) {
    // 巡航段：匀速，从 20% 线性推进到 80%
    const u = (t - ACCEL_END) / (CRUISE_END - ACCEL_END);
    return 0.2 + 0.6 * u;
  }
  // 减速段：smoothstep 落到 1，覆盖最后 20% 行程
  const u = (t - CRUISE_END) / (1 - CRUISE_END);
  return 0.8 + 0.2 * smooth(u);
}

// 倒放包络：上浮（dir<0）必须把下钻那 5 秒逐帧倒过来播。
// 下钻强度 = 加速→满速保持；倒过来 = 满速起步→减速落定。
// 注意 exitEnvelope 在 t=1 时为 1、t=0 时为 0，所以 reverse 要取 1-t。
function reverseEnvelope(t) { return exitEnvelope(1 - clamp01(t)); }
// 倒放进度：相机仍是从「自己的起点」飞到「自己的终点」(p: 0→1)，
// 但节奏要倒过来，所以是 1 - flyProgress(1-t)，不是 flyProgress(1-t)。
function reverseFlyProgress(t) { return 1 - flyProgress(1 - clamp01(t)); }
const forwardDir = (dir) => (dir ?? 1) >= 0;

// 模块级持有当前控制器，供跨页出场调用 pulse()（当前场景加速冲出去）。
let activeWarp = null;

// 层级导航的飞行终点解析器：nav.js / 滚轮上浮等只传 url 的跳转，出场时回调
// 当前页注入的解析器，把「飞向目标点 / 拉远缩成点」的相机终点交给 flyTo，
// 让层级跳转也像点天体下钻一样有连续镜头衔接，而不是静止星场后突然切页。
// 首页等无 3D 场景的页面不注入 → 解析器为 null → 自动退化为原 pulse 星场。
let levelFlightResolver = null;
export function setLevelFlightResolver(fn) { levelFlightResolver = fn; }

// 跨层导航确认器：main.js 注入一个 async (url, direction) => boolean。
// 只在「滚轮缩放到边界」这种无意识跨层时询问（调用方传 ask=true）；
// 点击按钮 / 面包屑 / ↑↓ / 宇宙地图 / 天体下钻都是主动行为，直接放行不打扰。
// 返回 false 表示用户选择「停留当前视野」，取消导航；未注入时放行。
let navigateConfirm = null;
export function setNavigateConfirm(fn) { navigateConfirm = fn; }

// ---------------------------------------------------------------------------
// 层级跃迁的「边轨迹」记忆：下钻时把相机从哪飞到哪记下来，反向跳回时按同一
// 条轨迹倒放（缩放倍数取倒数、角度旋转取逆），让 A→B 与 B→A 真的是逆过程。
// 只存 sessionStorage：刷新 / 关标签即失效，不污染长期状态。
// ---------------------------------------------------------------------------
const EDGE_KEY = 'astroWarpEdges';
const EDGE_MAX = 12;
const EDGE_TTL = 10 * 60 * 1000;

/** 层级 url 归一化：只认页面文件 + cosmos 的 node 参数，忽略 lang/debug 等噪声。 */
export function warpPageKey(u) {
  try {
    const a = new URL(u, location.href);
    const file = a.pathname.split('/').pop() || 'index.html';
    const node = a.searchParams.get('node');
    return file + (node ? '?node=' + encodeURIComponent(node) : '');
  } catch { return String(u); }
}
function readEdges() {
  try {
    const raw = sessionStorage.getItem(EDGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list.filter((e) => e && e.at > now - EDGE_TTL);
  } catch { return []; }
}
function writeEdges(list) {
  try { sessionStorage.setItem(EDGE_KEY, JSON.stringify(list.slice(-EDGE_MAX))); } catch { /* 隐私模式忽略 */ }
}
/** 记下一条下钻边：fromPage → toPage 的相机起点 / 终点位姿。 */
export function recordWarpEdge(fromUrl, toUrl, fromPose, toPose) {
  if (!fromPose || !toPose) return;
  const at = Date.now();
  const from = warpPageKey(fromUrl);
  const to = warpPageKey(toUrl);
  if (from === to) return;
  const list = readEdges().filter((e) => !(e.from === from && e.to === to));
  list.push({ at, from, to, fromPose, toPose });
  writeEdges(list);
}
/** 找用于倒放的下钻边：当前在 curPage，要回 tgtPage → 取当初 tgtPage→curPage 那条。 */
export function getReverseEdge(curUrl, tgtUrl) {
  const cur = warpPageKey(curUrl);
  const tgt = warpPageKey(tgtUrl);
  const list = readEdges();
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].from === tgt && list[i].to === cur) return list[i];
  }
  return null;
}
/** 诊断钩子：把倒放决定暴露给 CDP 验证（无需解析 sessionStorage）。 */
export function getWarpEdges() { return readEdges(); }

/**
 * @param {THREE.Scene} scene
 * @param {THREE.PerspectiveCamera} camera
 * @param {object} [controls] OrbitControls（飞行过渡需要插值它的 target；
 *        传入后飞行期间会临时接管相机，避免阻尼/clamp 与位姿插值互拽）
 * @returns 控制器
 */
export function createWarp(scene, camera, controls) {
  const field = createWarpField(scene, camera);

  const S = {
    active: false,
    t: 0,
    duration: 5,
    peakAt: 0.5,
    intensity: 1,
    peaked: false,
    mode: 'warp',          // 'warp' 页内三段式 / 'exit' 跨页加速冲出 / 'fly' 跨页飞向目标
    onPeak: null,
    onDone: null,
    flyFrom: null,         // 飞行起点 { pos, target }（世界坐标）
    flyTo: null,           // 飞行终点 { pos, target }（世界坐标）
    flyResolve: null,      // 可选：每帧重算终点的函数，返回 { pos, target }
    direction: 1,          // 跃迁方向：+1 下钻放大 / -1 向上回缩小
    // 跨页动画在目标页预热完成前慢放，加载越久慢放越久；预热完成恢复正常
    // 节奏收尾。总时长因此跟着加载时间走，而不是固定播完后干等。
    loaded: true,
  };
  const LOAD_PACE = 0.35;

  function start(opts = {}) {
    const d = Math.max(0.2, Number(opts.duration) || 5);
    S.duration = d;
    S.peakAt = clamp01(opts.peakAt ?? CRUISE_END);
    S.intensity = clamp01(opts.intensity ?? 1);
    S.mode = 'warp';
    S.loaded = true;       // 页内跃迁与加载无关，不慢放
    S.direction = opts.direction ?? 1;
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
    // 倒放的第一帧就是满速（下钻的最后一帧），不能从 0 起步。
    field.update(forwardDir(S.direction) ? 0.0001 : 1, 1 / 60, camera, S.direction);
  }

  /** 目标页预热完成：解除慢放，恢复正常速度走完最后一段。 */
  function markLoaded() { S.loaded = true; }

  function abort() {
    if (!S.active) return;
    S.active = false;
    S.onPeak = null;
    S.onDone = null;
    field.hide();
  }

  function update(dtSec) {
    if (!S.active) return;
    // 目标页还在预热时按 LOAD_PACE 慢放，加载一好立刻恢复正常速度收尾。
    // 这样动画时长随加载时间伸缩：加载久则一路慢慢拉近/拉远，播完就切页，
    // 不会"快速播完 → 干等 → 跳变"。
    const pace = S.loaded ? 1 : LOAD_PACE;
    S.t += Math.max(0, Math.min(dtSec, 0.1)) * pace / S.duration;
    const t = S.t;

    // 页内三段式落定；跨页出场/飞行加速后满速保持到末帧（冲出去不减速）。
    // 向上回是下钻的倒放：满速起步、逐帧减速落定，所以包络要取 1-t。
    const forward = forwardDir(S.direction);
    const strength =
      S.mode === 'exit' || S.mode === 'fly'
        ? (forward ? exitEnvelope(t) : reverseEnvelope(t))
        : envelope(t);
    field.update(strength * S.intensity, dtSec, camera, S.direction);

    // 飞行过渡：相机沿单调进度曲线从起点位姿真实飞向终点位姿，t=1 恰好抵达。
    // 飞行期间由 warp 临时接管相机（main.js 跳过 controls.update()），
    // 位姿插值不被 OrbitControls 的阻尼/clamp 互拽。
    // 终点支持动态解析（resolve）：目标天体若随场景自转，每帧重算终点，
    // 镜头一路追着移动的目标飞，末帧精确落定。
    if (S.mode === 'fly' && S.flyFrom && S.flyTo) {
      if (typeof S.flyResolve === 'function') {
        const to = S.flyResolve();
        if (to) S.flyTo = { pos: to.pos, target: to.target ?? to.pos };
      }
      const p = forward ? flyProgress(t) : reverseFlyProgress(t);
      camera.position.lerpVectors(S.flyFrom.pos, S.flyTo.pos, p);
      if (controls) {
        controls.target.lerpVectors(S.flyFrom.target, S.flyTo.target, p);
        // 飞行期间跳过 controls.update()，相机朝向靠这里维持，始终看向移动中的目标。
        camera.lookAt(controls.target);
      }
    }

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
  function pulse(seconds = 5, onDone = null, direction = 1) {
    if (REDUCED()) { try { onDone?.(); } catch { /* ignore */ } return false; }
    if (S.active) return false;   // 不打断正在进行的页内跃迁
    S.active = true;
    S.t = 0;
    S.mode = 'exit';
    S.loaded = false;      // 跨页出场：等目标页预热完成后再恢复正常速度
    S.direction = direction;
    S.duration = Math.max(0.2, seconds);
    S.peakAt = 2;              // 出场不切档
    S.intensity = 1;
    S.onPeak = null;
    S.onDone = onDone ?? (() => field.hide());
    // 上浮倒放：满速起步，逐帧减速；下钻：从 0 加速。
    field.update(forwardDir(S.direction) ? 0.0001 : 1, 1 / 60, camera, S.direction);
    return true;
  }

  /**
   * 飞行过渡（跨页下钻专用）：在出场动画的 5 秒内，让相机沿单调进度曲线
   * 从当前位姿真实飞向目标天体的世界坐标，t=1 恰好抵达瞬间导航。
   * 与 pulse 的区别：pulse 只有星场飞驰、相机不动；flyTo 额外做相机位姿插值，
   * 用户看到「镜头一路飞过去并落定」。星场飞驰照常（强度用 exitEnvelope）。
   *
   * @param {object} opts
   * @param {{pos: THREE.Vector3, target?: THREE.Vector3}} opts.to 终点位姿（世界坐标）
   * @param {Function} [opts.resolve] 可选，每帧重算终点（目标随场景自转时用）
   * @param {Function} [opts.onDone] t=1 抵达瞬间的回调（导航）
   * @param {number} [opts.seconds] 飞行时长，默认 5
   * @returns 是否成功启动
   */
  function flyTo(opts = {}) {
    if (REDUCED()) { try { opts.onDone?.(); } catch { /* ignore */ } return false; }
    if (S.active) return false;   // 不打断正在进行的跃迁
    if (!opts.to || !opts.to.pos) return false;
    // 起点取当前真实位姿，保证从用户眼前的位置起飞。
    S.flyFrom = {
      pos: camera.position.clone(),
      target: controls ? controls.target.clone() : camera.position.clone(),
    };
    S.flyTo = {
      pos: opts.to.pos.clone(),
      target: (opts.to.target ?? opts.to.pos).clone(),
    };
    S.flyResolve = opts.resolve ?? null;
    S.loaded = false;      // 跨页飞行：等目标页预热完成后再恢复正常速度
    S.direction = opts.direction ?? 1;
    S.active = true;
    S.t = 0;
    S.mode = 'fly';
    S.duration = Math.max(0.2, Number(opts.seconds) || 5);
    S.peakAt = 2;              // 飞行不切档
    S.intensity = 1;
    S.onPeak = null;
    S.onDone = opts.onDone ?? (() => field.hide());
    // 上浮倒放：满速起步，逐帧减速；下钻：从 0 加速。
    field.update(forwardDir(S.direction) ? 0.0001 : 1, 1 / 60, camera, S.direction);
    return true;
  }

  activeWarp = {
    pulse,
    flyTo,
    markLoaded,
    get active() { return S.active; },
    /** 供 navigateWithWarp 记下本次下钻的起点位姿（飞行起点就是当前位姿）。 */
    getPose: () => ({
      pos: camera.position.clone(),
      target: controls ? controls.target.clone() : camera.position.clone(),
    }),
  };

  const strengthNow = () => (S.active
    ? +(S.mode === 'exit' || S.mode === 'fly'
      ? (forwardDir(S.direction) ? exitEnvelope(S.t) : reverseEnvelope(S.t))
      : envelope(S.t)).toFixed(3)
    : 0);

  return {
    field,
    start,
    abort,
    update,
    pulse,
    flyTo,
    get active() { return S.active; },
    get flying() { return S.active && S.mode === 'fly'; },
    get strength() { return strengthNow(); },
    get state() {
      return {
        active: S.active, strength: strengthNow(), t: +S.t.toFixed(3),
        direction: S.direction, duration: +S.duration.toFixed(2),
      };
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

/** 后台预热目标页资源：HTML 里的 modulepreload / stylesheet 全部 fetch 进缓存。
 *  首页的共享侧栏 rail.js 是 JS 动态注入的远程脚本（qr-art 同款 async 加载），
 *  静态正则抓不到，需显式补上——否则跃迁回首页后侧栏还要现场远程下载。
 *  跨域资源用 no-cors + omit，避免 same-origin 凭据触发 CORS 失败。
 *  返回 Promise，调用方据预热耗时动态调整出场动画时长——加载越久，动画放得越慢。 */
function prewarm(url) {
  if (typeof fetch !== 'function') return Promise.resolve();
  return fetch(url, { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.text() : null))
    .then((html) => {
      if (!html) return null;
      const base = new URL(url, location.href);
      const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
        .map((m) => new URL(m[1], base).href);
      // 首页 rail.js 由内联脚本动态写入 s.src="...rail.js"，正则匹配不到属性，
      // 但字符串里确有该 URL，直接按源取出来预热。
      if (/yufeng-8x3\.pages\.dev\/rail\.js/.test(html)) {
        for (const m of html.matchAll(/["'](https:\/\/yufeng-8x3\.pages\.dev\/rail\.(?:js|css))["']/g)) {
          assets.push(m[1]);
        }
      }
      const warm = (u) => {
        let cross = false;
        try { cross = new URL(u, location.href).origin !== location.origin; } catch { /* 忽略 */ }
        return fetch(u, cross
          ? { mode: 'no-cors', credentials: 'omit' }
          : { credentials: 'same-origin' }).catch(() => {});
      };
      return Promise.all(assets.map(warm));
    })
    .catch(() => { /* 预热失败不影响导航，只是首帧慢一点 */ });
}

/**
 * 出场：当前 3D 星空完整飞驰 5 秒（唯一一段动画），末帧才导航。
 * 动画期间预热目标页资源，让导航后几乎瞬间出首帧。
 *
 * 若传入 flyTo，则升级为**飞行过渡**：相机在出场动画期间沿单调进度曲线
 * 从当前位姿真实飞向 flyTo 的目标天体世界坐标，t=1 恰好抵达瞬间导航，
 * 用户看到「镜头一路飞过去并落定」。
 *
 * @param {string} url 目标页地址
 * @param {object} [flyTo] 可选飞行终点 { to, resolve, seconds }
 * @param {number} [direction] 跃迁方向：+1 下钻放大（默认）/ -1 向上回缩小
 * @param {boolean} [ask] 是否在导航前弹确认框；仅滚轮缩放越界时传 true。
 *                        按钮 / 面包屑 / ↑↓ / 地图 / 下钻都是主动行为，默认 false 直接放行。
 */
export async function navigateWithWarp(url, flyTo, direction = 1, ask = false) {
  if (!url) return;
  // 跨层确认：只在滚轮缩放到边界（ask=true）时问一次，避免误触回退。
  // 按钮点击属于主动行为，直接放行，不打断。
  // 用户选「停留当前视野」则整个跃迁中止；未注入确认器时放行。
  if (ask && typeof navigateConfirm === 'function') {
    let ok = true;
    try { ok = await navigateConfirm(url, direction); } catch { ok = true; }
    if (!ok) return;
  }
  if (REDUCED()) { location.href = url; return; }
  try { sessionStorage.setItem(FLAG, '1'); } catch { /* 隐私模式下忽略 */ }
  const warm = prewarm(url);
  // 预热没完成前动画按 LOAD_PACE 慢放：加载越久，镜头拉近/拉远越从容；
  // 资源就绪立刻恢复正常速度收尾，动画播完即切页，不会播完干等或跳变。
  // 预热失败也要解除慢放，否则动画会一直拖到 5/0.35≈14 秒。
  Promise.resolve(warm).finally(() => activeWarp?.markLoaded?.());
  let navigated = false;
  const go = () => {
    if (navigated) return;
    navigated = true;
    location.href = url;
  };
  // 星场未就绪/已在跃迁中也要能导航：退化为立即跳转。
  try {
    // 飞行终点优先级：调用方显式传入 > 当前页注入的层级解析器 > 无（纯星场）。
    // 层级导航（↑↓/面包屑/地图/滚轮上浮）只传 url，这里自动向当前页要终点：
    //   下钻 → 飞向目标层级在当前页的代表天体点并放大；
    //   上浮 → 相机沿视线拉远，让当前层级缩成一个点。
    // 首页等无 3D 场景未注入解析器 → flight=null → 退化为原 pulse。
    // direction 贯穿：下钻 +1 放大，向上回 -1 缩小。
    const flight = flyTo
      ?? (typeof levelFlightResolver === 'function'
        ? levelFlightResolver(url, direction)
        : null);
    // 下钻时记下这条边，反向跳回时 main.js 的解析器据此倒放同一条轨迹。
    if (flight && forwardDir(direction)) {
      try {
        const pose = activeWarp?.getPose?.();
        if (pose) {
          recordWarpEdge(
            location.href, url,
            { pos: pose.pos.toArray(), target: pose.target.toArray() },
            {
              pos: flight.to.pos.toArray(),
              target: (flight.to.target ?? flight.to.pos).toArray(),
            },
          );
        }
      } catch { /* 记忆失败不影响跃迁本身 */ }
    }
    const started = flight
      ? activeWarp?.flyTo?.({ ...flight, onDone: go, direction })
      : activeWarp?.pulse(OUT_MS / 1000, go, direction);
    if (!started) go();
  } catch { go(); }
}

/** 首帧渲染完成后收尾静态遮罩。main.js 在 animate() 跑过首帧后调用。 */
export function warpArrive() {
  try { window.warpArrive?.(); } catch { /* ignore */ }
}
