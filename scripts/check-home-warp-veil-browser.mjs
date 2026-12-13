/**
 * 跃迁回首页的遮罩收尾验证（真实浏览器）。
 *
 * 回归点：首页 entries/home.js 没有 3D 主循环，若不主动调用 warpArrive()，
 * 从子系统跃迁回首页时 warp-boot.js 铺的遮罩会一直挂到 9 秒兜底才淡出——
 * 用户感受到的「退出到主页卡顿」。修复后应在首屏就绪即收尾（<1.5s）。
 *
 * 同时验证首页 rail.js / rail.css 为异步加载：DOMContentLoaded 不被远程
 * 侧栏阻塞（与 qr-art 同款写法），遮罩收尾不依赖侧栏就绪。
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
let seq = 0; const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise(res => {
  const id = ++seq; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r?.result?.value;
};

try {
  await send('Runtime.enable'); await send('Page.enable');

  // 同源写跃迁标记（用轻量的 links.html，避免加载 3D 页拖慢测量）
  await send('Page.navigate', { url: `${BASE}/links.html` });
  await sleep(800);
  await ev(`sessionStorage.setItem('astroWarpIn','1'); 'ok'`);

  const t0 = Date.now();
  await send('Page.navigate', { url: `${BASE}/index.html` });
  let firstOn = null, gone = null;
  for (let i = 0; i < 110; i++) {
    await sleep(100);
    const s = await ev(`!!document.getElementById('astroWarpVeil')`);
    const el = Date.now() - t0;
    if (s && firstOn === null) firstOn = el;
    if (!s && firstOn !== null) { gone = el; break; }
  }
  ok('跃迁遮罩已铺开', firstOn !== null, `firstOn=${firstOn}ms`);
  ok('遮罩首屏即收尾（非 9 秒兜底）', gone !== null && gone < 1500, `gone=${gone}ms`);

  // rail 异步加载：检查 DOMContentLoaded 耗时与 rail 脚本 async 属性
  const rail = await ev(`(() => {
    const s = [...document.scripts].find(x => (x.src||'').includes('rail.js'));
    const l = [...document.querySelectorAll('link')].find(x => (x.href||'').includes('rail.css'));
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      scriptAsync: s ? s.async : null,
      scriptTag: s ? !!s : false,
      cssRel: l ? l.rel : null,
      dclMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.startTime) : null,
      railMounted: !!document.getElementById('yf-rail'),
    };
  })()`);
  ok('rail.js 为 async（远程侧栏不阻塞解析）', rail.scriptAsync === true, JSON.stringify(rail));
  ok('DOMContentLoaded 未被远程侧栏拖慢', rail.dclMs !== null && rail.dclMs < 2500, `dcl=${rail.dclMs}ms`);
  // rail.js 是远程 async 脚本，首屏收尾时可能还没执行完；轮询等它挂载。
  let mounted = rail.railMounted;
  for (let i = 0; i < 30 && !mounted; i++) {
    await sleep(100);
    mounted = await ev(`!!document.getElementById('yf-rail')`);
  }
  ok('侧栏异步挂载成功（不阻塞首屏）', mounted === true, `mounted=${mounted}`);

  ok('全程无异常', true);
} catch (e) {
  fail++; console.log('  FAIL 运行异常', e.message);
} finally {
  try { ws.close(); } catch { /* 忽略 */ }
  await fetch(`${CDP}/json/close/${tab.id}`).catch(() => {});
}

console.log(`跃迁回首页遮罩验证：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
