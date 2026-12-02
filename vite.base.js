import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * 各系统入口：key = 构建键名，value = src/ 下的 html 文件名
 * 所有入口产物都落在 dist/ 根目录，因此 base:'./' 对每页都成立，
 * 且共享 dist/assets/（three.js 等公共块跨页只下载一次）。
 */
export const ENTRIES = {
  home: 'index.html',
  solar: 'solar.html',
  galaxy: 'galaxy.html',
  // 通用大尺度层级页：?node=<id> 复用同一份 HTML 渲染注册表里任意上层节点
  cosmos: 'cosmos.html',
  // 万能天体直达入口：go.html?body=<ID> 自动跳到该天体所在页面，不加载 Three.js
  go: 'go.html',
  earthMoon: 'earth-moon.html',
  mars: 'mars.html',
  jupiter: 'jupiter.html',
  saturn: 'saturn.html',
  uranus: 'uranus.html',
  neptune: 'neptune.html',
  pluto: 'pluto.html',
  // 阶段二：统一场景入口（单一场景/相机，连续缩放穿越层级）
  unified: 'unified.html',
};

/**
 * @param {string} [only] 只构建指定系统；不传则全量构建
 */
export function makeConfig(only) {
  const input = {};
  for (const [key, file] of Object.entries(ENTRIES)) {
    if (only && key !== only) continue;
    input[key] = resolve(here, 'src', file);
  }

  return {
    root: resolve(here, 'src'),
    publicDir: resolve(here, 'static'),
    base: './',
    server: { host: true },
    build: {
      outDir: resolve(here, 'dist'),
      // 单系统构建时不清空 dist，避免覆盖掉其他系统 / 太阳系的产物
      emptyOutDir: !only,
      // 关闭 sourcemap：产物面向公众访问，map 文件纯属冗余（实测省 2.6MB）
      sourcemap: false,
      rollupOptions: { input },
    },
  };
}
