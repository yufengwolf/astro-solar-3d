import { mountUniverseNav, mountLadder } from '../nav.js';

// 左侧作品导航由 yufeng 的 rail.css / rail.js 远程提供（单一来源）

// ---------- 启动 ----------
const boot = () => {
  mountUniverseNav();
  mountLadder();
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
