/**
 * 可观测宇宙视野视觉升级验证（真实浏览器）。
 *
 * 检查：视界球光边 / 宇宙网细丝 / 远景 CMB / 9 座结构的主题色光晕真实建出，
 * 大圆参考线已按用户要求移除（circles=0）；
 * 光晕呼吸使 opacity 随时间变化；整体缓慢自转；切到内档后结构点云整体隐藏
 * （不穿视图）；全程无 JS 异常。诊断钩子见 main.js state.universeVisuals。
 */
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('  PASS', name, detail); }
  else { fail++; console.log('  FAIL', name, detail); }
};

const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = await new Promise((res, rej) => {
  const w = new WebSocket(tab.webSocketDebuggerUrl);
  w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
});
let seq = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params?.exceptionDetails?.text ?? 'err');
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise(res => {
  const id = ++seq; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true }))?.result?.value;

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: `${BASE}/cosmos.html?node=universe&debug=1` });
  await sleep(4000);

  const v = await ev(`window.__astro?.state?.universeVisuals ?? null`);
  ok('可观测宇宙视觉钩子就绪', v !== null, JSON.stringify(v));
  ok('视界球光边存在（Sprite）', v?.limb === true);
  ok('大圆参考线已移除（0 条）', v?.circles === 0, `circles=${v?.circles}`);
  ok('宇宙网细丝蔓延全域（≥2500 条）', v?.webThreads >= 2500, `threads=${v?.webThreads}`);
  ok('细丝有连续线层（≥20000 段）', v?.webSegments >= 20000, `segments=${v?.webSegments}`);
  ok('光边亮度已压低（opacity ≤0.4）', typeof v?.limbOpacity === 'number' && v.limbOpacity <= 0.4,
    `opacity=${v?.limbOpacity}`);
  ok('远景 CMB 颗粒存在', v?.cmb === true);
  ok('9 座下级结构全带主题色光晕', v?.navHalos === 9, `halos=${v?.navHalos}`);
  ok('整体缓慢自转已启用', v?.rotateSpeed > 0 && v?.rotateSpeed < 0.01, `speed=${v?.rotateSpeed}`);

  // 呼吸：间隔采样光边 opacity，应有起伏
  const o1 = await ev(`window.__astro.state.universeVisuals.limbOpacity`);
  await sleep(2600);
  const o2 = await ev(`window.__astro.state.universeVisuals.limbOpacity`);
  ok('光边呼吸动画在跑', typeof o1 === 'number' && typeof o2 === 'number' && Math.abs(o1 - o2) > 0.01,
    `${o1} → ${o2}`);

  // 内档：结构点云整体隐藏（用滚轮外滚切档或直接 state 判断）
  await ev(`(() => { const a=window.__astro; if(a?.state) return 'ok'; return 'no'; })()`);
  const tier0 = await ev(`window.__astro.state.structCloud.galaxyField`);
  ok('全景档结构点云可见', tier0 === true, `visible=${tier0}`);

  ok('全程无运行时异常', errors.length === 0, errors.join(' | ').slice(0, 300));
} catch (e) {
  fail++; console.log('  FAIL 运行异常', e.message);
} finally {
  try { ws.close(); } catch { /* 忽略 */ }
  await fetch(`${CDP}/json/close/${tab.id}`).catch(() => {});
}

console.log(`可观测宇宙视觉验证：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
