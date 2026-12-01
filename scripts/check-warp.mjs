/**
 * 纯静态自检：星际跃迁的接线完整性（不依赖浏览器）。
 * 校验 warp.js / warp-field.js 模块、canvas 星场引导脚本、main.js / nav.js 触发点。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

let bad = 0;
const ok = (cond, msg) => {
  if (cond) console.log(`  [OK] ${msg}`);
  else { console.log(`  [FAIL] ${msg}`); bad++; }
};
const has = (s, re, msg) => ok(re.test(s), msg);

console.log('=== warp.js / warp-field.js 模块契约 ===');
const warp = read('src/warp.js');
const field = read('src/warp-field.js');
has(warp, /export function createWarp/, '导出 createWarp 页内跃迁控制器');
has(warp, /export function navigateWithWarp/, '导出 navigateWithWarp 跨页出场');
has(warp, /export function warpArrive/, '导出 warpArrive 首帧收尾');
has(warp, /import \{ createWarpField \} from '\.\/warp-field\.js'/, '接入真实 3D 星场飞驰层');
has(warp, /activeWarp\?\.pulse\(/, '跨页出场调用当前 3D 星场短脉冲加速');
has(warp, /onPeak/, '峰值回调机制（真实切换发生在画面最模糊帧）');
has(warp, /prefers-reduced-motion/, '尊重 prefers-reduced-motion');
has(warp, /sessionStorage/, '跨页用 sessionStorage 传递入场标记');
has(warp, /duration: 5/, '页内跃迁默认时长 5 秒');
has(warp, /const ACCEL_END = 0\.18/, '页内包络有起步加速段');
has(warp, /const CRUISE_END = 0\.72/, '页内包络有满速巡航段（切档点）');
has(warp, /function envelope\(t\)/, '页内用三段式包络驱动整 5 秒动画');
has(warp, /const strength = envelope\(t\)/, '每帧动画强度走三段式包络');
ok(!/t < S\.peakAt\s*\n\s*\? smooth/.test(warp), '已移除「到峰值就立刻回落」的对称包络');
ok(!/ShaderPass|WarpShader|fragmentShader/.test(warp), '已移除屏幕空间假拖尾 shader');
has(field, /new THREE\.LineSegments/, '3D 星场用线段拉出星轨');
has(field, /\(FAR - NEAR\)/, '星点沿视线从远向近掠过并回收');
has(field, /tailLen/, '星轨近长远短');
has(field, /AdditiveBlending/, '星场加色叠在当前场景上');
has(field, /lines\.visible = false/, '非跃迁时星场隐藏（零开销）');
has(field, /lines\.quaternion\.copy\(cam\.quaternion\)/, '星场随当前相机视线方向');

console.log('=== main.js 接线 ===');
const main = read('src/main.js');
has(main, /import \{ createWarp, navigateWithWarp, warpArrive \} from '\.\/warp\.js'/, '导入 warp 模块');
has(main, /const warp = createWarp\(scene, camera\)/, '用 scene/camera 挂接 3D 星场');
has(main, /warp\.update\(dtSec\)/, '动画循环驱动跃迁包络');
has(main, /warpArrive\(\)/, '首帧渲染后收尾 canvas 星场');
has(main, /function warpToTier/, '一键跃迁到目标档位');
has(main, /warp\.start\(\{[^}]*onPeak: land/, 'selectBody 定位在峰值帧执行');
const warpStarts = main.match(/warp\.start\(\{[^}]*\}\)/g) || [];
ok(warpStarts.length >= 2 && warpStarts.every((s) => /duration: 5/.test(s)), `${warpStarts.length} 处 warp.start 都显式走 5 秒（不再被短时长覆盖）`);
has(main, /warp\.active\) return/, '跃迁中吞掉重复滚轮');
has(main, /warp: warp\.state/, 'debug 暴露 warp 状态');
has(main, /warpTo: \(i\) => warpToTier\(i\)/, 'debug 暴露跃迁测试钩子');
has(main, /selectBody\(id, \{ close: true, warp: false \}\)/, '深链即时到位不播跃迁');
const navHref = (main.match(/navigateWithWarp\(/g) || []).length;
ok(navHref >= 6, `main.js 有 ${navHref} 处走跨页跃迁（下钻/跳页/语言除外）`);

console.log('=== nav.js 接线 ===');
const nav = read('src/nav.js');
has(nav, /import \{ navigateWithWarp \} from '\.\/warp\.js'/, '导入跨页跃迁');
has(nav, /a\[data-warp\]/, '层级 <a> 点击统一拦截');
const dataWarp = (nav.match(/dataset\.warp = '1'/g) || []).length;
ok(dataWarp >= 4, `${dataWarp} 类层级链接标记 data-warp`);
ok(!/location\.href = href\(/.test(nav), '层级按钮不再直接 location.href');

console.log('=== 跨页 canvas 星场（硬刷新替代）===');
const boot = read('static/warp-boot.js');
has(boot, /window\.warpArrive = function/, 'boot 定义首帧收尾函数 warpArrive');
has(boot, /createElement\('canvas'\)/, 'boot 同步创建 canvas 透视星场');
has(boot, /astroWarpField/, 'canvas 星场有稳定 id');
has(boot, /FAR \/ zz - 1/, 'canvas 星场用 1/z 透视投影');
has(boot, /var TOTAL = 5000/, 'canvas 星场完整动画时长 5 秒');
has(boot, /var ACCEL_END = 0\.18/, 'canvas 包络有起步加速段');
has(boot, /var CRUISE_END = 0\.72/, 'canvas 包络有满速巡航段');
has(boot, /function envelope\(p\)/, 'canvas 星场按时间线播放完整动画弧线');
has(boot, /var p = \(now - startedAt\) \/ TOTAL/, '动画进度由时间线直接驱动');
has(boot, /var step = \(30 \+ 400 \* env\)/, '飞驰速度随包络变化（加速/满速/减速）');
has(boot, /var alpha = p >= CRUISE_END/, '末段边减速边淡出');
has(boot, /MAX_MS/, '兜底超时，绝不永久遮挡');
has(boot, /sessionStorage\.removeItem\(FLAG\)/, '标记即时消费，刷新不重播');
has(boot, /ctx\.clearRect/, '每帧清空画布，淡出能真正透出新场景');
ok(!/leaving|leaveT|Math\.max\(0, MIN_MS - elapsed\)/.test(boot), '已移除「动画放完 setTimeout 干等时间到」逻辑');
// 所有 HTML 都要同步加载引导脚本，才能在 JS bundle 前铺星场
const htmls = readdirSync(join(root, 'src')).filter((f) => f.endsWith('.html'));
let htmlWithBoot = 0;
for (const h of htmls) if (/warp-boot\.js/.test(read(join('src', h)))) htmlWithBoot++;
ok(htmlWithBoot === htmls.length, `${htmlWithBoot}/${htmls.length} 个页面同步加载 warp-boot.js`);
const indexHtml = read('src/index.html');
const homeCards = (indexHtml.match(/class="home-card"/g) || []).length;
const homeWarp = (indexHtml.match(/class="home-card" data-warp/g) || []).length;
ok(homeWarp === homeCards && homeCards >= 9, `首页 ${homeWarp}/${homeCards} 个卡片都走跃迁`);

console.log('=== style.css ===');
const css = read('src/style.css');
has(css, /#astroWarpField/, 'canvas 星场容器样式存在');
has(css, /prefers-reduced-motion: reduce/, '无障碍关闭星场');
ok(!/repeating-conic-gradient|astroWarpVeil|astroWarpTunnel/.test(css), '已清除全部 CSS 假场景（放射线/爆散星点）');

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
