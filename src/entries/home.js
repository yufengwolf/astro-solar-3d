import { mountUniverseNav, mountLadder } from '../nav.js';
import { warpArrive } from '../warp.js';

// 左侧作品导航由 yufeng 的 rail.css / rail.js 远程提供（单一来源）

// ---------- 启动 ----------
const boot = () => {
  mountUniverseNav();
  mountLadder();
  // 首页没有 3D 主循环，没人替它收尾跃迁遮罩。跃迁回首页时 warp-boot.js
  // 铺的静态遮罩会一直挂到 9 秒兜底才淡出——这就是「回主页卡顿」。
  // DOM 已就绪、卡片图已在首屏，直接收尾。不用 requestAnimationFrame：
  // 后台/隐藏 tab 会节流 rAF，遮罩又会退回 9 秒兜底。
  warpArrive();
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
