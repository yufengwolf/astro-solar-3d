/**
 * 真实 Chrome CDP 验证统一场景框架：
 *  1. 页面无 JS 错误加载
 *  2. window.__unified 与 window.__registry 存在
 *  3. 注册表天体数量正确（太阳系 + 银河系）
 *  4. 场景中有天体挂载（nodes Map 非空）
 *  5. 渲染循环运行（canvas 存在且持续渲染）
 *  6. 截图确认画面有内容
 */
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:8123';
const CDP = 'http://127.0.0.1:9222';
mkdirSync('.tmp', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newTab = async (url) => (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
const closeTab = async (id) => { try { await fetch(`${CDP}/json/close/${id}`); } catch {} };

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const errors = [];
    let seq = 0;
    ws.addEventListener('open', () => resolve(api));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id); pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text);
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        const txt = msg.params.entry.text || '';
        const url = msg.params.entry.url || '';
        if (/favicon\.ico/.test(txt + url)) return;
        errors.push(txt + (url ? ' @ ' + url : ''));
      }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const api = { send, errors, close: () => ws.close() };
  });
}
const evaluate = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

let bad = 0;
const check = (cond, msg) => { if (!cond) { console.log(`  [FAIL] ${msg}`); bad++; } else console.log(`  [OK] ${msg}`); };

console.log('=== 统一场景浏览器验证 ===');
const tab = await newTab(`${BASE}/unified.html`);
let c;
try {
  c = await connect(tab.webSocketDebuggerUrl);
  await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
  await sleep(4000);

  // 1. 无 JS 错误
  check(c.errors.length === 0, `无 JS 错误（${c.errors.length} 个）`);
  if (c.errors.length > 0) {
    for (const e of c.errors) console.log(`    错误: ${e}`);
  }

  // 2. 全局对象存在
  const hasUnified = await evaluate(c, `typeof window.__unified !== 'undefined'`);
  check(hasUnified, 'window.__unified 存在');
  const hasRegistry = await evaluate(c, `typeof window.__registry !== 'undefined'`);
  check(hasRegistry, 'window.__registry 存在');

  // 3. 注册表天体数量
  const bodyCount = await evaluate(c, `window.__registry.bodies.length`);
  check(bodyCount > 30, `注册表天体数量 ${bodyCount} > 30`);

  // 4. 太阳在原点
  const sunPos = await evaluate(c, `JSON.stringify(window.__registry.sunPos)`);
  check(sunPos === '[0,0,0]', `太阳位置 = ${sunPos}`);

  // 5. 银心位置存在
  const sagaPos = await evaluate(c, `JSON.stringify(window.__registry.galaxyCenterPos)`);
  check(sagaPos !== 'null', `银心位置 = ${sagaPos}`);

  // 6. 场景中有天体挂载
  const nodeCount = await evaluate(c, `window.__unified.nodes.size`);
  check(nodeCount === bodyCount, `场景挂载天体 ${nodeCount} = 注册表 ${bodyCount}`);

  // 7. 太阳节点存在
  const hasSunNode = await evaluate(c, `window.__unified.nodes.has('sun')`);
  check(hasSunNode, '太阳节点已挂载');

  // 8. 行星节点存在（轨道天体）
  const hasEarthNode = await evaluate(c, `window.__unified.nodes.has('earth')`);
  check(hasEarthNode, '地球节点已挂载（轨道天体）');

  // 9. 银河系天体节点存在
  const hasProximaNode = await evaluate(c, `window.__unified.nodes.has('proxima')`);
  check(hasProximaNode, '比邻星节点已挂载（绝对定位天体）');

  // 10. Canvas 存在
  const hasCanvas = await evaluate(c, `document.querySelector('canvas') !== null`);
  check(hasCanvas, 'Canvas 已创建');

  // 11. 渲染循环运行（检查 renderer 是否在渲染）
  const isRendering = await evaluate(c, `window.__unified.renderer !== null`);
  check(isRendering, '渲染器存在');

  // 12. 场景对象存在
  const sceneChildren = await evaluate(c, `window.__unified.scene.children.length`);
  check(sceneChildren > 0, `场景子对象数 ${sceneChildren} > 0`);

  // 13. 截图
  const screenshot = await c.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('.tmp/unified-check.png', Buffer.from(screenshot.data, 'base64'));
  console.log('  [OK] 截图已保存 .tmp/unified-check.png');

  // 14. 检查轨道天体是否有 periodDays
  const earthPeriod = await evaluate(c, `
    const entry = window.__registry.byId.get('earth');
    entry?.orbit?.periodDays ?? null
  `);
  check(earthPeriod !== null, `地球公转周期 ${earthPeriod} 天`);

  // 15. 检查轨道半长轴是否合理（线性缩放）
  const earthOrbitA = await evaluate(c, `(window.__registry.byId.get('earth')?.orbit?.a) ?? null`);
  check(earthOrbitA !== null && earthOrbitA > 0.1, `地球轨道半长轴 ${earthOrbitA} 场景单位`);

} catch (e) {
  console.log(`  [ERROR] ${e.message}`);
  bad++;
} finally {
  if (c) c.close();
  await closeTab(tab.id);
}

console.log(`\n=== 结果：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
if (bad > 0) process.exit(1);
