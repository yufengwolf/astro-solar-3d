/**
 * 统一场景入口 —— 阶段二架构级重写的验证入口。
 *
 * 单一 HTML 入口 + 单一 JS 入口，加载太阳系 + 银河系所有天体到
 * 同一场景，由单一相机连续缩放导航。替代此前每层级独立页面的结构。
 *
 * 导航（#164）：
 *  - 滚轮：连续对数缩放（地球特写 ↔ 太阳系 ↔ 太阳邻域 ↔ 银河系 ↔ 宇宙）
 *  - 点击天体：先退回共同祖先视角，再飞行聚焦到该天体特写
 *  - ← / →：上浮 / 下钻一个取景帧
 *  - ?frame=<帧id>：直接指定初始取景（如 earth-closeup / solar-system / milky-way）
 */

import { buildSceneRegistry } from '../scene-registry.js';
import { createUnifiedScene } from '../unified-scene.js';

// 构建统一场景注册表：合并太阳系 + 银河系所有天体，坐标统一转换
const registry = buildSceneRegistry();

// 创建统一场景：单一 Scene / Camera / Renderer / Controls / 后处理
const us = createUnifiedScene(registry);

// 鼠标移动注入拾取（悬停描边由 unified-scene 内部处理）
const dom = us.renderer.domElement;
dom.addEventListener('pointermove', (e) => {
  us.setMouse(e.clientX, e.clientY);
});

// 点击天体 → 层级飞行聚焦（地球→火星先回太阳系视角，再飞向火星）
dom.addEventListener('click', (e) => {
  const bodyId = us.pickAt(e.clientX, e.clientY);
  if (bodyId) us.focusOn(bodyId);
});

// 键盘层级导航：← 上浮（缩小）/ → 下钻（放大）
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === '+' || e.key === '=') {
    e.preventDefault();
    us.step(1);
  } else if (e.key === 'ArrowLeft' || e.key === '-' || e.key === '_') {
    e.preventDefault();
    us.step(-1);
  }
});

// 启动渲染循环
us.start();

// 暴露到全局供调试 / 真实浏览器验证
window.__unified = us;
window.__registry = registry;

console.log('[unified] 统一场景已启动');
console.log('[unified] 天体总数:', registry.bodies.length);
console.log('[unified] 太阳位置:', registry.sunPos);
console.log('[unified] 银心位置:', registry.galaxyCenterPos);
console.log('[unified] 取景帧链:', us.frames.map((f) => f.id).join(' → '));
console.log('[unified] 初始取景:', us.viewState.frameId, '距离', us.viewState.distance.toFixed(3));
