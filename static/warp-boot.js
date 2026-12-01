/**
 * 星际跃迁 · 跨页入场 canvas 透视星场（普通同步脚本，非 module，零依赖）。
 *
 * 为什么需要它：3D 页的 JS bundle 有好几 MB，硬刷新后从导航到首帧要 4 秒以上。
 * 入场若等 main.js 跑起来才显示，中间就是几秒白屏。这个脚本随 HTML 同步加载，
 * 页面一解析就用 canvas 铺一段「与站点同款」的透视星场——星点沿视线从远向近
 * 高速掠过、近大远小、拖成长轨，盖住加载期。
 *
 * 视觉语言与页内 warp-field.js 一致：深蓝底、白/淡蓝星点、1/z 透视、近长远短。
 *
 * 时序（关键）：星场按 TOTAL=5000ms 的时间线播放**一条完整动画弧线**：
 *   0~18% 加速 → 18~72% 满速飞驰 → 72~100% 减速并淡出，5 秒整自然结束。
 * main.js 首帧后调用的 warpArrive() 只是「允许在 5 秒点落定」的开关，
 * 不再用 setTimeout 干等——那样会出现「效果放完、干等时间到才结束」的怪异感。
 * 首帧若慢于 5 秒，则维持低速飞驰直到首帧就绪，避免露出未渲染的页面。
 */
(function () {
  var FLAG = 'astroWarpIn';
  var TOTAL = 5000;    // 完整动画时长：与页内跃迁 5s 对齐，观感固定
  var MAX_MS = 9000;   // 兜底：加载极慢时最多 9 秒强制收尾，绝不永久遮挡
  var ACCEL_END = 0.18;   // 0 ~ 0.9s   起步加速
  var CRUISE_END = 0.72;  // 0.9 ~ 3.6s 满速飞驰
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
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function smooth(x) { var t = clamp01(x); return t * t * (3 - 2 * t); }

  // 与页内 warp.js 同一条包络：加速 → 满速巡航 → 减速落定。
  // 整 5 秒都在动，中段有满速平台，末段边减速边淡出，没有静止等待段。
  function envelope(p) {
    if (p < ACCEL_END) return smooth(p / ACCEL_END);
    if (p < CRUISE_END) return 1;
    return smooth((1 - clamp01(p)) / (1 - CRUISE_END));
  }

  var startedAt = 0;
  var arrived = false;
  var raf = 0;

  // 首帧渲染完成后调用：只标记「可以落定」，不在这里 setTimeout 等待。
  // 动画进度完全由 frame() 里的 elapsed/TOTAL 决定，走满 5 秒即自然结束。
  window.warpArrive = function () {
    if (arrived) return;
    arrived = true;
  };

  if (!flagged()) return;
  clearFlag();                 // 消费标记：刷新/返回不会重复播
  if (reduced()) return;       // 无障碍：不显示星场（切换动作仍照常发生）

  startedAt = performance.now();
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

    var p = (now - startedAt) / TOTAL;   // 动画进度 0..1（可超过 1）
    var env = envelope(p);               // 动画强度：加速→满速→减速
    var alpha = p >= CRUISE_END ? smooth((1 - clamp01(p)) / (1 - CRUISE_END)) : 1;

    // 走满 5 秒：首帧已就绪则落定；否则维持低速飞驰等首帧，避免白屏。
    if (p >= 1) {
      if (arrived) { finish(); return; }
      env = 0.22; alpha = 1;
    }

    // 先清空再画：末段 alpha<1 时才能真正透出下面的新场景（否则半透明叠加
    // 在旧的不透明像素上，永远糊着一层底）。
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(8,13,34,' + alpha + ')';
    ctx.fillRect(0, 0, W, H);

    // 中心微弱辉光
    var glow = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.min(W, H) * 0.55);
    glow.addColorStop(0, 'rgba(190,220,255,' + (0.16 * alpha) + ')');
    glow.addColorStop(1, 'rgba(120,170,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 飞驰速度与拖尾长度都随包络变化：起步慢而短 → 满速长轨 → 减速收短。
    var step = (30 + 400 * env) * dt;
    for (var i = 0; i < N; i++) {
      var z = stars[i * 4 + 2] + step;
      if (z > FAR) seed(i, NEAR + (z - FAR));  // 回收到远端，重掷方向
      stars[i * 4 + 2] = z;

      var u = stars[i * 4], v = stars[i * 4 + 1], b = stars[i * 4 + 3];
      var head = project(u, v, z);
      // 尾端取「来向」：深度更小 → 投影更靠中心 → 拖尾从中心向外，近处自然拉得更长。
      var tail = project(u, v, Math.max(NEAR, z - (8 + 46 * env)));
      if (head[0] < -60 || head[0] > W + 60 || head[1] < -60 || head[1] > H + 60) continue;

      // head[2] 是扩散进程 f：越近 f 越大，星点越亮越粗、拖尾越长
      var f = head[2];
      ctx.strokeStyle = 'rgba(205,225,255,' + ((0.10 + 0.72 * f) * b * alpha) + ')';
      ctx.lineWidth = Math.min(2.4, 0.4 + f * 2);
      ctx.beginPath();
      ctx.moveTo(tail[0], tail[1]);
      ctx.lineTo(head[0], head[1]);
      ctx.stroke();

      // 星点核心
      ctx.fillStyle = 'rgba(255,255,255,' + ((0.3 + 0.7 * f) * b * alpha) + ')';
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

  // 只读调试状态：供自动化实测确认 5 秒全程是动画弧线、无静止等待段。
  window.__warpBoot = {
    get progress() { return clamp01((performance.now() - startedAt) / TOTAL); },
    get env() { return envelope((performance.now() - startedAt) / TOTAL); },
    get arrived() { return arrived; },
  };

  raf = requestAnimationFrame(frame);
  // 兜底：加载极慢（9 秒）时强制允许落定，绝不永久遮挡页面
  setTimeout(function () { window.warpArrive(); }, MAX_MS);
})();
