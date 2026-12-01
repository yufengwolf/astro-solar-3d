/**
 * 星际跃迁 · 跨页入场「静态遮罩」（普通同步脚本，非 module，零依赖）。
 *
 * 跃迁只有一段动画：旧页的 3D 星场完整飞驰 5 秒（见 warp.js）。本脚本不做
 * 任何第二段动画——只在 HTML 一到时铺一层静态深蓝遮罩，盖住导航到首帧之间
 * 极短的加载尾巴（目标页资源已由出场动画期间后台预热），main.js 首帧后
 * warpArrive() 立刻淡出，自然露出新层级内容。
 *
 * 绝不 setTimeout 干等固定时长：遮罩存活时间完全由首帧就绪决定。
 */
(function () {
  var FLAG = 'astroWarpIn';
  var MAX_MS = 9000;   // 兜底：加载极慢时最多 9 秒强制收尾，绝不永久遮挡
  var FADE_MS = 220;   // 首帧就绪后的淡出时长

  function flagged() {
    try { return sessionStorage.getItem(FLAG) === '1'; } catch (e) { return false; }
  }
  function clearFlag() {
    try { sessionStorage.removeItem(FLAG); } catch (e) { /* 隐私模式忽略 */ }
  }
  function reduced() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  var arrived = false;
  var fadeTimer = 0;
  var veil = null;

  // 首帧渲染完成后调用：立即开始淡出，不等待任何固定时长。
  // 注意：页面无跃迁标记时 veil 为 null（本函数仍会被 main.js 无条件调用），需守卫。
  window.warpArrive = function () {
    if (arrived) return;
    arrived = true;
    clearTimeout(fadeTimer);
    if (veil) veil.classList.add('warp-fade');   // 触发 CSS 淡出
    fadeTimer = setTimeout(finish, FADE_MS);
  };

  if (!flagged()) return;
  clearFlag();                 // 消费标记：刷新/返回不会重复播
  if (reduced()) return;       // 无障碍：不显示遮罩（切换动作仍照常发生）

  veil = document.createElement('div');
  veil.id = 'astroWarpVeil';
  veil.setAttribute('aria-hidden', 'true');
  (document.body || document.documentElement).appendChild(veil);

  function finish() {
    clearTimeout(fadeTimer);
    if (veil && veil.parentNode) veil.parentNode.removeChild(veil);
  }

  // 兜底：加载极慢（9 秒）时强制收尾，绝不永久遮挡页面
  setTimeout(function () { window.warpArrive(); }, MAX_MS);
})();
