/**
 * 星际跃迁 · 跨页入场 canvas 透视星场（普通同步脚本，非 module，零依赖）。
 *
 * 为什么需要它：3D 页的 JS bundle 有好几 MB，硬刷新后从导航到首帧要 4 秒以上。
 * 入场若等 main.js 跑起来才显示，中间就是几秒白屏。这个脚本随 HTML 同步加载，
 * 页面一解析就用 canvas 铺一段「与站点同款」的透视星场——星点沿视线从远向近
 * 高速掠过、近大远小、拖成长轨，盖住加载期；main.js 首帧后 warpArrive() 减速淡出。
 *
 * 视觉语言与页内 warp-field.js 一致：深蓝底、白/淡蓝星点、1/z 透视、近长远短。
 */
(function () {
  var FLAG = 'astroWarpIn';
  var MIN_MS = 5000;   // 星场最少飞驰时长：与页内跃迁 5s 对齐，观感固定
  var MAX_MS = 9000;   // 兜底：最多 9 秒强制收尾，绝不永久遮挡
  var N = 900;         // 星点数（canvas 2D，够密且流畅）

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
  var raf = 0;
  var leaving = false;
  var leaveT = 0;
  var speed = 1;          // 飞驰速度倍率，落定时衰减到 0
  var opacity = 1;

  // 收尾：减速淡出。由 main.js 首帧后调用；也用于兜底超时。
  window.warpArrive = function () {
    if (arrived) return;
    var elapsed = Date.now() - startedAt;
    var wait = Math.max(0, MIN_MS - elapsed);
    arrived = true;
    setTimeout(function () {
      clearFlag();
      leaving = true;
    }, wait);
  };

  if (!flagged()) return;
  clearFlag();                 // 消费标记：刷新/返回不会重复播
  if (reduced()) return;       // 无障碍：不显示星场（切换动作仍照常发生）

  startedAt = Date.now();
  var cv = document.createElement('canvas');
  cv.id = 'astroWarpField';
  cv.setAttribute('aria-hidden', 'true');
  (document.body || document.documentElement).appendChild(cv);
  var ctx = cv.getContext('2d');

  var W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  // 星点：u/v 为「视锥内方向」（-1..1，屏幕比例），z 为深度（越大越近）。
  // 关键：星点均匀分布在视锥内——任意深度都有星点落在屏幕，近处稀疏远处密，
  // 而不是用世界单位导致中段星点全飞出画面。飞近（z 增大）时 u/v 固定，
  // 投影按 1/z 放大 → 星点从中心向四周辐射散开、近大远小。
  var NEAR = 6, FAR = 220;
  var stars = new Float32Array(N * 4); // u, v, z, brightness
  function seed(i, z) {
    stars[i * 4] = (Math.random() * 2 - 1);
    stars[i * 4 + 1] = (Math.random() * 2 - 1);
    stars[i * 4 + 2] = z;
    stars[i * 4 + 3] = 0.45 + Math.random() * 0.55;
  }
  for (var i = 0; i < N; i++) seed(i, NEAR + Math.random() * (FAR - NEAR));

  // 视锥投影：u/v 是固定方向（-1..1），随星点飞近（z 增大）从中心向外扩散。
  // f = 扩散进程：z=FAR 时 0（中心），z=NEAR 时 1（铺满并溢出屏幕）。
  // z 在视锥内均匀分布，f 用「线性为主 + 轻微 1/z 加速」，让星点始终均匀铺满
  // 屏幕、近处略快地冲出边缘，而不是全挤在中心。
  function project(u, v, z) {
    var zz = Math.max(NEAR, Math.min(FAR, z));
    var lin = (FAR - zz) / (FAR - NEAR);             // 线性 0..1
    var persp = (FAR / zz - 1) / (FAR / NEAR - 1);   // 1/z 加速 0..1
    var f = lin * 0.75 + persp * 0.25;               // 混合：均匀铺满 + 近处加速
    var scale = f * 1.25;
    return [W / 2 + u * (W / 2) * scale, H / 2 + v * (H / 2) * scale, f];
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    if (leaving) {
      // 落定：速度指数衰减、透明度线性淡出
      speed *= 0.88;
      leaveT += dt;
      opacity = Math.max(0, 1 - leaveT / 0.56);
      if (opacity <= 0.001) { finish(); return; }
    }

    // 深蓝底（与站点同款）
    ctx.fillStyle = 'rgba(8,13,34,' + (leaving ? opacity : 1) + ')';
    ctx.fillRect(0, 0, W, H);

    // 中心微弱辉光
    var glow = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.min(W, H) * 0.55);
    glow.addColorStop(0, 'rgba(190,220,255,' + (0.16 * opacity) + ')');
    glow.addColorStop(1, 'rgba(120,170,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    var step = (40 + 260 * speed) * dt;
    for (var i = 0; i < N; i++) {
      var z = stars[i * 4 + 2] + step;
      if (z > FAR) seed(i, NEAR + (z - FAR));  // 回收到远端，重掷方向
      stars[i * 4 + 2] = z;

      var u = stars[i * 4], v = stars[i * 4 + 1], b = stars[i * 4 + 3];
      var head = project(u, v, z);
      // 尾端取「来向」：深度更小 → 投影更靠中心 → 拖尾从中心向外，近处自然拉得更长。
      var tail = project(u, v, Math.max(NEAR, z - (14 + 34 * speed)));
      if (head[0] < -60 || head[0] > W + 60 || head[1] < -60 || head[1] > H + 60) continue;

      // head[2] 是扩散进程 f：越近 f 越大，星点越亮越粗、拖尾越长
      var f = head[2];
      ctx.strokeStyle = 'rgba(205,225,255,' + ((0.10 + 0.72 * f) * b * opacity) + ')';
      ctx.lineWidth = Math.min(2.4, 0.4 + f * 2);
      ctx.beginPath();
      ctx.moveTo(tail[0], tail[1]);
      ctx.lineTo(head[0], head[1]);
      ctx.stroke();

      // 星点核心
      ctx.fillStyle = 'rgba(255,255,255,' + ((0.3 + 0.7 * f) * b * opacity) + ')';
      var r = Math.min(2.6, 0.5 + f * 2.1);
      ctx.beginPath();
      ctx.arc(head[0], head[1], r, 0, 6.2832);
      ctx.fill();
    }

    raf = requestAnimationFrame(frame);
  }

  function finish() {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    clearFlag();
    if (cv.parentNode) cv.parentNode.removeChild(cv);
  }

  raf = requestAnimationFrame(frame);
  setTimeout(function () { window.warpArrive(); }, MAX_MS);
})();
