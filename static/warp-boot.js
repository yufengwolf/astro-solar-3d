/**
 * 星际跃迁 · 跨页引导脚本（普通同步脚本，非 module，零依赖）。
 *
 * 为什么需要它：3D 页的 JS bundle 有好几 MB，硬刷新后从导航到首帧要 4 秒以上。
 * 若入场遮罩等 main.js 跑起来才显示，中间就是几秒白屏 —— 用户只看到出场闪一下。
 * 这个脚本随 HTML 同步加载（几十字节），页面一解析就立刻铺上「持续飞驰」的隧道，
 * 把整段加载期盖住；main.js 首帧渲染完后调用 window.warpArrive() 收尾。
 *
 * 职责：
 *  - 检测到跃迁标记 → 立即插入持续隧道遮罩（CSS 动画，纯展示）
 *  - 定义 window.warpArrive()：淡出收回遮罩、清标记
 *  - 兜底超时：即使 JS 挂了也强制收尾，绝不永久遮挡
 */
(function () {
  var FLAG = 'astroWarpIn';
  var MIN_MS = 5000;  // 隧道最少显示时长：与页内跃迁 5s 对齐，保证跨页观感时长固定
  var MAX_MS = 9000;  // 兜底：最多 9 秒强制收尾，防止永久遮罩

  function flagged() {
    try { return sessionStorage.getItem(FLAG) === '1'; } catch (e) { return false; }
  }
  function clearFlag() {
    try { sessionStorage.removeItem(FLAG); } catch (e) { /* 隐私模式忽略 */ }
  }
  function reduced() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  var startedAt = 0;
  var arrived = false;

  // 收尾：淡出收回。由 main.js 首帧后调用；也用于兜底超时。
  window.warpArrive = function () {
    if (arrived) return;
    var elapsed = Date.now() - startedAt;
    var wait = Math.max(0, MIN_MS - elapsed);
    arrived = true;
    setTimeout(function () {
      clearFlag();
      var d = document.getElementById('astroWarpTunnel');
      if (!d) return;
      d.classList.add('warp-leave');
      setTimeout(function () { d.remove(); }, 560);
    }, wait);
  };

  if (!flagged()) return;
  clearFlag();                 // 消费标记：刷新/返回不会重复播
  if (reduced()) return;       // 无障碍：不显示隧道（切换动作仍照常发生）

  startedAt = Date.now();
  var d = document.createElement('div');
  d.id = 'astroWarpTunnel';
  d.setAttribute('aria-hidden', 'true');
  // head 解析阶段 document.body 还不存在；挂到 documentElement 同样能 fixed 满屏。
  (document.body || document.documentElement).appendChild(d);

  // 兜底：main.js 若因任何原因没调用 warpArrive，8 秒后强制收尾。
  setTimeout(function () { window.warpArrive(); }, MAX_MS);
})();
