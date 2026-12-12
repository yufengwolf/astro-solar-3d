/**
 * 宇宙层级页/银河系页启动回归（真实 Chrome，不靠源码自证）。
 *
 * 背景：commit cb57521 在删除「名字贴体」用的 3D 标记 sprite 时，误删了
 * makeStarHalo 的**函数定义**，但保留 4 处调用。太阳系页不走该分支照常显示，
 * 银河系 + 全部 cosmos.html?node=* 页在 start() 抛 ReferenceError，整页空白。
 * 旧检查没有覆盖这些页的启动异常，所以全绿却没发现。
 *
 * 本脚本逐页检查：无 ReferenceError、调试钩子存在、canvas 存在、可见标签 > 0。
 */
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';

const PAGES = [
  ['银河系', `${BASE}/galaxy.html?debug=1`],
  ['可观测宇宙', `${BASE}/cosmos.html?node=universe&debug=1`],
  ['拉尼亚凯亚', `${BASE}/cosmos.html?node=laniakea&debug=1`],
  ['室女座', `${BASE}/cosmos.html?node=virgo&debug=1`],
  ['本星系群', `${BASE}/cosmos.html?node=localgroup&debug=1`],
  ['银河系（宇宙层级）', `${BASE}/cosmos.html?node=milkyway&debug=1`],
];

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('  PASS', name, detail); }
  else { fail++; console.log('  FAIL', name, detail); }
};

async function openTab(url) {
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(tab.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  let seq = 0; const pending = new Map(); const errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'unknown');
    }
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 5500));
  return { tab, ws, errors, send };
}
const evalJSON = async (t, expression) => {
  const r = await t.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.result?.subtype === 'error') return { err: r.result.description };
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v || {};
};

for (const [name, url] of PAGES) {
  console.log('PAGE', name, url);
  let t;
  try {
    t = await openTab(url);
    const info = await evalJSON(t, `JSON.stringify({
      hook: !!window.__astro,
      canvas: document.querySelectorAll('canvas').length,
      labels: [...document.querySelectorAll('#bodyLabels .bl-item')].filter(e => e.style.display !== 'none').length,
      title: document.title,
    })`);
    ok(`${name} 无运行时异常`, t.errors.length === 0, t.errors.join(' | ').slice(0, 240));
    ok(`${name} 调试钩子就绪`, info.hook === true, JSON.stringify(info));
    ok(`${name} canvas 存在`, info.canvas >= 1, JSON.stringify(info));
    ok(`${name} 标签实际显示`, info.labels > 0, `labels=${info.labels}`);
  } catch (e) {
    ok(`${name} 打开成功`, false, e.message);
  } finally {
    if (t) { try { await fetch(`${CDP}/json/close/${t.tab.id}`); } catch {} t.ws.close(); }
  }
}
console.log(`结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
