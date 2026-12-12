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
has(warp, /export async function navigateWithWarp/, '导出 navigateWithWarp 跨页出场');
has(warp, /export function warpArrive/, '导出 warpArrive 首帧收尾');
has(warp, /import \{ createWarpField \} from '\.\/warp-field\.js'/, '接入真实 3D 星场飞驰层');
has(warp, /activeWarp\?\.pulse\(OUT_MS \/ 1000, go, direction\)/, '跨页出场调用当前 3D 星场完整飞驰并在末帧导航（带方向）');
has(warp, /onPeak/, '峰值回调机制（真实切换发生在画面最模糊帧）');
has(warp, /prefers-reduced-motion/, '尊重 prefers-reduced-motion');
has(warp, /sessionStorage/, '跨页用 sessionStorage 传递入场标记');
has(warp, /duration: 5/, '页内跃迁默认时长 5 秒');
has(warp, /const ACCEL_END = 0\.18/, '页内包络有起步加速段');
has(warp, /const CRUISE_END = 0\.72/, '页内包络有满速巡航段（切档点）');
has(warp, /function envelope\(t\)/, '页内用三段式包络驱动整 5 秒动画');
has(warp, /S\.mode === 'exit' \|\| S\.mode === 'fly'[\s\S]*?exitEnvelope\(t\) : reverseEnvelope\(t\)[\s\S]*?: envelope\(t\)/, '页内三段落定 / 跨页正放加速冲出 / 反向跳回倒放减速，三选一包络');
has(warp, /function exitEnvelope\(t\)/, '出场专用包络：加速后满速保持、不减速');
has(warp, /function prewarm\(url\)/, '动画期间后台预热目标页资源');
has(warp, /matchAll/, '预热解析 HTML 里的 JS/CSS 引用');
has(warp, /const OUT_MS = 5000/, '跨页出场完整 5 秒（唯一动画）');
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
has(main, /import \{[^}]*createWarp[^}]*navigateWithWarp[^}]*warpArrive[^}]*setLevelFlightResolver[^}]*\} from '\.\/warp\.js'/, '导入 warp 模块（含层级飞行解析器）');
has(main, /const warp = createWarp\(scene, camera, controls\)/, '用 scene/camera/controls 挂接 3D 星场（飞行过渡需插值 target）');
has(main, /warp\.update\(dtSec\)/, '动画循环驱动跃迁包络');
has(main, /warpArrive\(\)/, '首帧渲染后收尾 canvas 星场');
has(main, /function warpToTier/, '一键跃迁到目标档位');
ok(!/onPeak: land/.test(main), 'selectBody 点击天体定位不播跃迁动画（直接定位，仅进入下一层才跃迁）');
const warpStarts = main.match(/warp\.start\(\{[^}]*\}\)/g) || [];
ok(warpStarts.length >= 1 && warpStarts.every((s) => /duration: 5/.test(s)), `${warpStarts.length} 处 warp.start 都显式走 5 秒（不再被短时长覆盖）`);
has(main, /warp\.active\) return/, '跃迁中吞掉重复滚轮');
has(main, /warp: warp\.state/, 'debug 暴露 warp 状态');
has(main, /warpTo: \(i\) => warpToTier\(i\)/, 'debug 暴露跃迁测试钩子');
has(main, /selectBody\(id, \{ close: true, warp: false \}\)/, '深链即时到位不播跃迁');
const navHref = (main.match(/navigateWithWarp\(/g) || []).length;
ok(navHref >= 6, `main.js 有 ${navHref} 处走跨页跃迁（下钻/跳页/语言除外）`);

console.log('=== 飞行过渡（跨页下钻相机飞行）===');
has(warp, /function flyProgress\(t\)/, '单调进度曲线 flyProgress（加速→巡航→减速，t=1 抵达）');
has(warp, /flyFrom: null/, '状态含飞行起点 flyFrom');
has(warp, /flyTo: null/, '状态含飞行终点 flyTo');
has(warp, /flyResolve: null/, '状态含动态终点解析 flyResolve');
has(warp, /function flyTo\(opts/, '控制器暴露 flyTo 方法');
has(warp, /S\.mode = 'fly'/, 'flyTo 设 mode=fly');
has(warp, /camera\.position\.lerpVectors\(S\.flyFrom\.pos, S\.flyTo\.pos, p\)/, '飞行期间按 flyProgress 插值相机位置');
has(warp, /controls\.target\.lerpVectors\(S\.flyFrom\.target, S\.flyTo\.target, p\)/, '飞行期间按 flyProgress 插值 controls.target');
has(warp, /camera\.lookAt\(controls\.target\)/, '飞行期间相机始终看向移动中的目标');
has(warp, /get flying\(\) \{ return S\.active && S\.mode === 'fly'; \}/, '暴露 flying 标志供 main.js 让路');
has(warp, /activeWarp = \{[\s\S]*?pulse,[\s\S]*?flyTo,[\s\S]*?getPose:/, '跨页出口暴露 pulse / flyTo / getPose（记录边轨迹起点）');
has(warp, /export async function navigateWithWarp\(url, flyTo/, 'navigateWithWarp 接受飞行终点参数');
has(warp, /const flight = flyTo\s*\?\?[\s\S]*?levelFlightResolver[\s\S]*?: null\)/, '飞行终点取显式参数或层级解析器');
has(warp, /flight\s*\?\s*activeWarp\?\.flyTo\?\.\(\{ \.\.\.flight, onDone: go, direction \}\)\s*:\s*activeWarp\?\.pulse/, '有飞行终点走 flyTo（带方向），否则走 pulse');
has(warp, /export function setLevelFlightResolver/, '层级飞行解析器可注入（层级导航也有相机衔接）');
has(main, /function flyTargetFor\(def, id\)/, 'main.js 计算飞行终点位姿（天体世界坐标 + 相机偏移）');
has(main, /obj\.getWorldPosition\(wp\)/, '飞行终点取目标天体真实世界坐标');
has(main, /dir\.normalize\(\)\.multiplyScalar\(followDistance\(def\)\)/, '飞行终点偏移复用 followDistance 取景公式');
has(main, /navigateWithWarp\(\s*universeHref\(e\.def\.stellarSystem \?\? e\.def\.id\) \?\? e\.def\.childSystem,\s*flyTargetFor\(e\.def, e\.id\)/, '菜单下钻走飞行过渡');
has(main, /navigateWithWarp\(\s*universeHref\(def\.stellarSystem \?\? def\.id\) \?\? def\.childSystem,\s*flyTargetFor\(def, def\.id\)/, '信息卡下钻走飞行过渡');
has(main, /navigateWithWarp\(sunChild, flyTargetFor\(sunDef, 'sun'\), 1, true\)/, '滚轮最内档下钻走飞行过渡并询问确认');
has(main, /if \(follow && !warp\.flying\) updateFollow\(dtSec\)/, '飞行期间让路 updateFollow');
has(main, /if \(flying && !warp\.flying\)/, '飞行期间让路 flying lerp');
has(main, /if \(warp\.flying\) \{/, '飞行期间让路 controls.update 与天球分支');

console.log('=== 跃迁方向区分（下钻放大 / 向上回缩小）===');
has(field, /function update\(strength, dtSec, cam, dir = 1\)/, '星场 update 接受方向参数 dir');
has(field, /const speed = \(55 \+ 340 \* strength\) \* Math\.min\(dtSec, 0\.05\) \* dir/, '飞行速度乘 dir：方向决定星点冲近或退远');
has(field, /if \(z < -FAR\) \{/, '向上回：星点越过远端回收到近端（缩小感）');
has(field, /writeStar\(i, dir > 0 \? tail : -tail\)/, '拖尾方向随 dir 翻转');
has(warp, /direction: 1,/, '状态含跃迁方向 direction');
has(warp, /function pulse\(seconds = 5, onDone = null, direction = 1\)/, 'pulse 接受方向参数');
has(warp, /S\.direction = opts\.direction \?\? 1/, 'start/flyTo 设置方向');
has(warp, /export async function navigateWithWarp\(url, flyTo, direction = 1, ask = false\)/, 'navigateWithWarp 接受方向与滚轮确认参数');
has(main, /navigateWithWarp\(zoomOutUrl, null, -1, true\)/, '滚轮向上回（zoomOutUrl）传 direction=-1 且请求确认');

console.log('=== nav.js 接线 ===');
const nav = read('src/nav.js');
has(nav, /import \{ navigateWithWarp \} from '\.\/warp\.js'/, '导入跨页跃迁');
has(nav, /a\[data-warp\]/, '层级 <a> 点击统一拦截');
has(nav, /navigateWithWarp\(a\.href, null, dir\)/, '通用拦截按层级链判断方向（上/下）');
has(nav, /navigateWithWarp\(href\(up\), null, -1\)/, '向上回传 direction=-1 缩小');
has(nav, /navigateWithWarp\(href\(c\), null, 1\)/, '向下钻传 direction=1 放大');
has(nav, /navigateWithWarp\(href\(kids\[0\]\), null, 1\)/, '单子向下钻传 direction=1');
const dataWarp = (nav.match(/dataset\.warp = '1'/g) || []).length;
ok(dataWarp >= 4, `${dataWarp} 类层级链接标记 data-warp`);
ok(!/location\.href = href\(/.test(nav), '层级按钮不再直接 location.href');

console.log('=== 跨页入场静态遮罩（无第二段动画）===');
const boot = read('static/warp-boot.js');
has(boot, /window\.warpArrive = function/, 'boot 定义首帧收尾函数 warpArrive');
has(boot, /createElement\('div'\)/, '入场只创建静态遮罩 div，非 canvas');
has(boot, /astroWarpVeil/, '静态遮罩有稳定 id');
has(boot, /var FADE_MS = 220/, '首帧后快速淡出（220ms）');
has(boot, /warp-fade/, '触发 CSS 淡出类');
has(boot, /MAX_MS/, '兜底超时，绝不永久遮挡');
has(boot, /sessionStorage\.removeItem\(FLAG\)/, '标记即时消费，刷新不重播');
ok(!/canvas|requestAnimationFrame|envelope|createRadialGradient|MIN_MS|warpBoot/.test(boot), '入场已彻底移除第二段动画（无 canvas/星场/时间线包络）');
// 所有 HTML 都要同步加载引导脚本，才能在 JS bundle 前铺静态遮罩
const htmls = readdirSync(join(root, 'src')).filter((f) => f.endsWith('.html'));
let htmlWithBoot = 0;
for (const h of htmls) if (/warp-boot\.js/.test(read(join('src', h)))) htmlWithBoot++;
ok(htmlWithBoot === htmls.length, `${htmlWithBoot}/${htmls.length} 个页面同步加载 warp-boot.js`);
const indexHtml = read('src/index.html');
const homeCards = (indexHtml.match(/class="home-card"/g) || []).length;
const homeWarp = (indexHtml.match(/class="home-card" data-warp/g) || []).length;
// 首页卡片数：加回全天星空入口后为 9（中间曾因移除重复银河系为 8）。
// 只要求「全部走跃迁」且不少于 8，避免后续增删卡片误报。
ok(homeWarp === homeCards && homeCards >= 8, `首页 ${homeWarp}/${homeCards} 个卡片都走跃迁`);

console.log('=== style.css ===');
const css = read('src/style.css');
has(css, /#astroWarpVeil/, '静态遮罩样式存在');
has(css, /#astroWarpVeil\.warp-fade \{ opacity: 0; \}/, '首帧后淡出到透明');
has(css, /prefers-reduced-motion: reduce/, '无障碍关闭遮罩');
ok(!/repeating-conic-gradient|astroWarpField|astroWarpTunnel|createRadialGradient/.test(css), '已清除全部第二段动画 CSS（canvas 星场/放射线/隧道）');

console.log('=== 正反跃迁互为逆过程 ===');
has(warp, /function reverseEnvelope\(t\) \{ return exitEnvelope\(1 - clamp01\(t\)\); \}/, '上浮星场包络 = 下钻包络倒放（满速起步→减速落定）');
has(warp, /function reverseFlyProgress\(t\) \{ return 1 - flyProgress\(1 - clamp01\(t\)\); \}/, '上浮相机节奏 = 下钻进度曲线倒放');
has(warp, /const forward = forwardDir\(S\.direction\)/, '飞行/出场按方向选正放或倒放');
has(warp, /p = forward \? flyProgress\(t\) : reverseFlyProgress\(t\)/, '相机插值用倒放进度');
has(warp, /forwardDir\(S\.direction\) \? 0\.0001 : 1/, '倒放首帧即满速（不重新加速）');
has(warp, /export function recordWarpEdge/, '下钻记录边轨迹（起点/终点位姿）');
has(warp, /export function getReverseEdge/, '上浮取回对应下钻边用于倒放');
has(warp, /if \(flight && forwardDir\(direction\)\)/, '只有下钻记录，上浮不覆盖记忆');
has(warp, /getPose: \(\) => \(\{/, '暴露当前相机位姿供记录');
has(main, /getReverseEdge/, 'main.js 解析器接入倒放轨迹');
has(main, /warpPageKey/, '目标 url 归一化：debug/lang 噪声不影响下钻飞行终点匹配');
has(main, /setFromUnitVectors\(tDir, fDir\)/, '上浮角度旋转 = 下钻旋转的逆');
has(main, /revDist[\s\S]*?curDist \* 6/, '上浮终点距离钳制在 1.5~6 倍，避免过冲后反复缩放');
has(main, /没有下钻记忆[\s\S]*?cam\.distanceTo\(tgt\) \* 4/, '无边轨迹时温和拉远 4× 兜底');

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
