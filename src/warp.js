/**
 * 星际跃迁（warp）效果。
 *
 * 两块能力，视觉语言一致（都是从画面中心向外飞驰的星光）：
 *
 *  1. 页内跃迁 —— WebGL ShaderPass（径向 zoom blur），挂在 composer 末尾。
 *     时长默认 5 秒，强度包络 0→1→0，在「峰值那一帧」由调用方执行真实的
 *     档位/相机切换：此刻画面最模糊，跳变完全不可见，用户只看到穿越后清晰落定。
 *     shader 做了星空化处理：像素级噪声扰动打破纯径向的机械感，RGB 色散让
 *     白光拉成彩色光条，更接近真实星光曝光而非程序化的放射线。
 *
 *  2. 跨页跃迁 —— 纯 DOM/CSS 遮罩。层级跳转走 location.href 整页刷新，
 *     WebGL 动画无法跨页延续，所以用一层「星系整体移动」隧道：星云团块
 *     平移旋转 + 柔和不规则放射光条 + 中心辉光。用 sessionStorage 传
 *     「刚跃迁过来」的标记。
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

      vec2 dir = vUv - uCenter;
      float dist = length(dir);
      vec2 nrm = dist > 0.0001 ? dir / dist : vec2(0.0);

      // 噪声扰动：用像素位置做伪随机，给每个光条一个轻微的角度偏转，
      // 打破纯径向的机械感——真实星光是散射的，不会每根都正对中心。
      float n = fract(sin(dot(vUv * 13.0, vec2(127.1, 311.7))) * 43758.5453);
      float ang = (n - 0.5) * uStrength * 0.55;
      float ca = cos(ang), sa = sin(ang);
      vec2 jdir = vec2(nrm.x * ca - nrm.y * sa, nrm.x * sa + nrm.y * ca);

      // 沿扰动方向回退采样：更靠中心的亮点被拉到外侧，形成星光从中心向外
      // 飞驰的光条。关键：用「加法叠加」而非平均——平均会把稀疏亮点稀释到
      // 看不见（一根亮线穿过采样点只有 1~2 个亮，平均后亮度剩 1/N）。
      // 加法让每个亮点贡献一次拖尾，暗背景贡献≈0，不会整屏糊成灰雾。
      //
      // RGB 色散：三通道用不同拉伸量，白光被拉成「蓝端短、红端长」的彩色
      // 光条，像镜头色差，比纯白线条更接近真实星空曝光。
      vec3 streak = vec3(0.0);
      const int N = 18;
      for (int i = 1; i < N; i++) {                  // i=0 是原位，由 base 保留
        float t = float(i) / float(N - 1);          // 0..1
        float w = (1.0 - t) * 0.34;                  // 拖尾从近到远渐弱
        float sr = 1.0 - uStrength * (0.66 + 0.12 * t) * t;  // 红端拉长
        float sg = 1.0 - uStrength * 0.62 * t;                // 绿居中
        float sb = 1.0 - uStrength * (0.58 - 0.12 * t) * t;  // 蓝端收短
        streak.r += texture2D(tDiffuse, uCenter + jdir * dist * sr).r * w;
        streak.g += texture2D(tDiffuse, uCenter + jdir * dist * sg).g * w;
        streak.b += texture2D(tDiffuse, uCenter + jdir * dist * sb).b * w;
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
    duration: 5,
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
    const d = Math.max(0.2, Number(opts.duration) || 5);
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
// 3. 跨页跃迁：出场遮罩 + 随 HTML 同步加载的持续隧道（见 warp-boot.js）
// ---------------------------------------------------------------------------
//
// 时序（关键：入场不能等几 MB 的 JS bundle，否则加载期是几秒白屏）：
//   旧页 navigateWithWarp → 出场光条拉长(560ms) → 导航
//   → 新页 HTML 一到，warp-boot.js 同步插入「持续飞驰」隧道（掩盖整个加载期）
//   → main.js 首帧渲染完调用 window.warpArrive() → 隧道淡出收回(560ms)
//
// 用户观感固定：出场 + 持续飞驰 + 落定，中间加载多久都被隧道盖住。
const VEIL_ID = 'astroWarpVeil';
const FLAG = 'astroWarpIn';
const OUT_MS = 560;   // 出场：光条拉长冲出屏幕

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

/** 出场动画完成后导航到 url，并留下标记让新页的 warp-boot.js 铺持续隧道。 */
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
 * 首帧渲染完成后收尾隧道。main.js 在 animate() 跑过第一帧后调用。
 * 真正实现在 warp-boot.js 定义的 window.warpArrive（用了 MIN 时长与兜底）。
 */
export function warpArrive() {
  try { window.warpArrive?.(); } catch { /* ignore */ }
}
