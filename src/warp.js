/**
 * 星际跃迁（warp）效果。
 *
 * 两块能力，视觉语言一致（都是从画面中心向外飞驰的星光）：
 *
 *  1. 页内跃迁 —— WebGL ShaderPass（径向 zoom blur），挂在 composer 末尾。
 *     强度包络 0→1→0，在「峰值那一帧」由调用方执行真实的档位/相机切换：
 *     此刻画面最模糊，跳变完全不可见，用户只看到穿越后清晰落定。
 *
 *  2. 跨页跃迁 —— 纯 DOM/CSS 遮罩。层级跳转走 location.href 整页刷新，
 *     WebGL 动画无法跨页延续，所以用一层放射光条遮罩：出场拉长→导航→
 *     入场收回。用 sessionStorage 传「刚跃迁过来」的标记。
 *
 * 设计约束：
 *  - 非激活时 pass.enabled = false，零开销，不影响静态画面与性能。
 *  - 尊重 prefers-reduced-motion：关闭后所有跃迁立即完成（仍执行 onPeak）。
 *  - 不认识任何具体天体/系统，纯视觉 + 回调，便于复用。
 */
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const REDUCED = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// 1. 页内径向跃迁 shader
// ---------------------------------------------------------------------------
export const WarpShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0 },        // 0..1 跃迁强度
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uCenter;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength < 0.002) { gl_FragColor = base; return; }

      // 沿「当前像素 → 画面中心」方向回退采样：更靠中心的亮点被拉到外侧，
      // 形成星光从中心向外飞驰的光条（经典 zoom blur / warp 效果）。
      // 关键：用「加法叠加」而非平均——平均会把稀疏亮点稀释到看不见
      // （一根亮线穿过 14 个采样点只有 1~2 个亮，平均后亮度剩 1/7）。
      // 加法让每个亮点贡献一次拖尾，暗背景贡献≈0，不会整屏糊成灰雾。
      vec2 dir = vUv - uCenter;
      vec3 streak = vec3(0.0);
      const int N = 18;
      for (int i = 1; i < N; i++) {                  // i=0 是原位，由 base 保留
        float t = float(i) / float(N - 1);          // 0..1
        float w = (1.0 - t) * 0.34;                  // 拖尾从近到远渐弱
        float scale = 1.0 - uStrength * 0.62 * t;   // 回退量随强度增大
        streak += texture2D(tDiffuse, uCenter + dir * scale).rgb * w;
      }
      vec3 outColor = base.rgb + streak * uStrength;
      gl_FragColor = vec4(outColor, base.a);
    }
  `,
};

// ---------------------------------------------------------------------------
// 2. 页内跃迁状态机
// ---------------------------------------------------------------------------
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/**
 * @param {EffectComposer} composer 已含 RenderPass/Outline/Bloom 的 composer
 * @returns 控制器
 */
export function createWarp(composer) {
  const pass = new ShaderPass(WarpShader);
  pass.enabled = false;
  composer.addPass(pass);   // 必须最后：把前面所有层（含 bloom）一起做径向拖尾

  const S = {
    active: false,
    t: 0,
    duration: 1.6,
    peakAt: 0.5,
    intensity: 1,
    peaked: false,
    onPeak: null,
    onDone: null,
  };

  const apply = (strength) => {
    pass.uniforms.uStrength.value = strength;
    pass.enabled = strength > 0.002;
  };

  function start(opts = {}) {
    const d = Math.max(0.2, Number(opts.duration) || 1.6);
    S.duration = d;
    S.peakAt = clamp01(opts.peakAt ?? 0.5);
    S.intensity = clamp01(opts.intensity ?? 1);
    S.onPeak = opts.onPeak ?? null;
    S.onDone = opts.onDone ?? null;
    S.t = 0;
    S.peaked = false;

    if (REDUCED()) {
      // 无障碍：跳过动画，但保证 onPeak 的语义动作照常发生。
      apply(0);
      S.active = false;
      try { S.onPeak?.(); } finally { S.onDone?.(); }
      return;
    }
    S.active = true;
    apply(0.0001);
  }

  function abort() {
    if (!S.active) return;
    S.active = false;
    S.onPeak = null;
    S.onDone = null;
    apply(0);
  }

  function update(dtSec) {
    if (!S.active) return;
    S.t += Math.max(0, Math.min(dtSec, 0.1)) / S.duration;
    const t = S.t;

    // 包络：加速段 0→1，减速段 1→0，都用 smoothstep 让加减速平滑。
    const strength = t < S.peakAt
      ? smooth(t / S.peakAt)
      : smooth((1 - t) / (1 - S.peakAt));
    apply(strength * S.intensity);

    // 峰值那一帧执行真实切换：强度=1，画面最模糊，跳变不可见。
    if (!S.peaked && t >= S.peakAt) {
      S.peaked = true;
      try { S.onPeak?.(); } catch (err) { console.error('[warp] onPeak', err); }
    }
    if (t >= 1) {
      S.active = false;
      apply(0);
      const done = S.onDone;
      S.onDone = null;
      try { done?.(); } catch (err) { console.error('[warp] onDone', err); }
    }
  }

  return {
    pass,
    start,
    abort,
    update,
    get active() { return S.active; },
    get strength() { return pass.uniforms.uStrength.value; },
    get state() {
      return { active: S.active, strength: +pass.uniforms.uStrength.value.toFixed(3), t: +S.t.toFixed(3) };
    },
  };
}

// ---------------------------------------------------------------------------
// 3. 跨页跃迁：DOM 放射光条遮罩
// ---------------------------------------------------------------------------
const VEIL_ID = 'astroWarpVeil';
const FLAG = 'astroWarpIn';
const OUT_MS = 560;   // 出场：光条拉长冲出屏幕
const IN_MS = 720;    // 入场：光条从中心收回

function veil() {
  let v = document.getElementById(VEIL_ID);
  if (!v) {
    v = document.createElement('div');
    v.id = VEIL_ID;
    v.setAttribute('aria-hidden', 'true');
    document.body.appendChild(v);
  }
  return v;
}

/** 出场动画完成后导航到 url。与 prefers-reduced-motion 兼容。 */
export function navigateWithWarp(url) {
  if (!url) return;
  if (REDUCED()) { location.href = url; return; }
  try { sessionStorage.setItem(FLAG, '1'); } catch { /* 隐私模式下忽略 */ }
  const v = veil();
  v.classList.remove('warp-in');
  // 强制回流，确保连续两次跳转都能重启动画
  void v.offsetWidth;
  v.classList.add('warp-out');
  let done = false;
  const go = () => { if (done) return; done = true; location.href = url; };
  v.addEventListener('animationend', go, { once: true });
  setTimeout(go, OUT_MS + 160);   // 兜底：动画事件丢失也必须导航
}

/**
 * 入场动画：若检测到是跃迁过来的（sessionStorage 标记），播放遮罩收回。
 * 应在 start() 里、DOM 就绪后调用。返回是否播放。
 */
export function playWarpIn() {
  let flagged = false;
  try { flagged = sessionStorage.getItem(FLAG) === '1'; } catch { /* ignore */ }
  if (!flagged) return false;
  try { sessionStorage.removeItem(FLAG); } catch { /* ignore */ }
  if (REDUCED()) return false;

  const v = veil();
  v.classList.remove('warp-out');
  void v.offsetWidth;
  v.classList.add('warp-in');
  const clear = () => v.classList.remove('warp-in');
  v.addEventListener('animationend', clear, { once: true });
  setTimeout(clear, IN_MS + 160);
  return true;
}
