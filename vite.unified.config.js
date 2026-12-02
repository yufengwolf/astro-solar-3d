import { makeConfig } from './vite.base.js';

// 单独构建统一场景入口：只重建 dist/unified.html 及其所需资源
export default makeConfig('unified');
