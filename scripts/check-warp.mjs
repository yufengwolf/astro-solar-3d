/**
 * 纯静态自检：星际跃迁的接线完整性（不依赖浏览器）。
 * 校验 warp.js 模块、CSS 遮罩关键帧、main.js / nav.js 的所有触发点接好。
 */
import { readFileSync } from 'node:fs';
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

console.log('=== warp.js 模块契约 ===');
const warp = read('src/warp.js');
has(warp, /export function createWarp/, '导出 createWarp 页内跃迁控制器');
has(warp, /export function navigateWithWarp/, '导出 navigateWithWarp 跨页出场');
has(warp, /export function warpArrive/, '导出 warpArrive 首帧收尾');
has(warp, /uStrength/, '径向光条 shader 有强度 uniform');
has(warp, /onPeak/, '峰值回调机制（真实切换发生在画面最模糊帧）');
has(warp, /pass\.enabled = false/, '非激活时 pass 关闭（零开销）');
has(warp, /prefers-reduced-motion/, '尊重 prefers-reduced-motion');
has(warp, /sessionStorage/, '跨页用 sessionStorage 传递入场标记');
has(warp, /duration: 5/, '页内跃迁默认时长 5 秒');
has(warp, /fract\(sin\(dot\(/, 'shader 有像素噪声（颗粒门控断续）');
has(warp, /flowAng/, 'shader 有涡旋星流场（打破纯径向机械感）');
has(warp, /streak\.r \+=/, 'shader 有 RGB 色散（白光拉成彩色星轨）');

console.log('=== main.js 接线 ===');
const main = read('src/main.js');
has(main, /import \{ createWarp, navigateWithWarp, warpArrive \} from '\.\/warp\.js'/, '导入 warp 模块');
has(main, /const warp = createWarp\(composer\)/, 'composer 末尾挂接 warp pass');
has(main, /warp\.update\(dtSec\)/, '动画循环驱动跃迁包络');
has(main, /warpArrive\(\)/, '首帧渲染后收尾跨页隧道');
has(main, /function warpToTier/, '一键跃迁到目标档位');
has(main, /warp\.start\(\{[^}]*onPeak: land/, 'selectBody 定位在峰值帧执行');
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

console.log('=== 跨页持续隧道（硬刷新替代）===');
const boot = read('static/warp-boot.js');
has(boot, /window\.warpArrive = function/, 'boot 定义首帧收尾函数 warpArrive');
has(boot, /document\.getElementById\('astroWarpTunnel'\)/, 'boot 同步插入持续隧道');
has(boot, /MIN_MS/, '隧道有最短展示时长（观感固定）');
has(boot, /MAX_MS/, '兜底超时，绝不永久遮挡');
has(boot, /sessionStorage\.removeItem\(FLAG\)/, '标记即时消费，刷新不重播');
// 所有 HTML 都要同步加载引导脚本，才能在 JS bundle 前铺隧道
import { readdirSync } from 'node:fs';
const htmls = readdirSync(join(root, 'src')).filter((f) => f.endsWith('.html'));
let htmlWithBoot = 0;
for (const h of htmls) if (/warp-boot\.js/.test(read(join('src', h)))) htmlWithBoot++;
ok(htmlWithBoot === htmls.length, `${htmlWithBoot}/${htmls.length} 个页面同步加载 warp-boot.js`);
const indexHtml = read('src/index.html');
const homeCards = (indexHtml.match(/class="home-card"/g) || []).length;
const homeWarp = (indexHtml.match(/class="home-card" data-warp/g) || []).length;
ok(homeWarp === homeCards && homeCards >= 9, `首页 ${homeWarp}/${homeCards} 个卡片都走跃迁`);

console.log('=== style.css 遮罩 ===');
const css = read('src/style.css');
has(css, /#astroWarpVeil/, '出场遮罩样式存在');
has(css, /@keyframes starBurstOut/, '出场星点爆散关键帧');
has(css, /@keyframes starBurstIn/, '入场星点收回关键帧');
has(css, /#astroWarpTunnel/, '持续隧道样式存在');
has(css, /@keyframes galaxyDrift/, '星系整体移动关键帧（星云团块平移旋转）');
has(css, /@keyframes starFly/, '星场持续外飞关键帧（星点飞掠）');
has(css, /#astroWarpTunnel\.warp-leave/, '隧道收尾淡出动画');
has(css, /radial-gradient\(circle 0\.9px at/, '星场层用 radial-gradient 星点（非放射线）');
has(css, /radial-gradient\(circle at 22% 30%/, '星系移动层含多个星云团块');
has(css, /prefers-reduced-motion: reduce/, '无障碍关闭遮罩动画');

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
