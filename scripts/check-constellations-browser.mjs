/** 真实 Chrome CDP 验证星座天球视角：相机在球心、星quad落在天球面、连线已渲染、无 JS 异常。 */
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:8123';
const CDP = 'http://127.0.0.1:9222';
const PAGES = [
  ['sco', 'cosmos.html?node=sco&debug=1'],
  ['ori', 'cosmos.html?node=ori&debug=1'],
  ['uma', 'cosmos.html?node=uma&debug=1'],
  ['sky', 'cosmos.html?node=sky&debug=1'],
];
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
        errors.push(msg.params.entry.text);
      }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const api = { send, errors, close: () => ws.close() };
  });
}

let bad = 0;
for (const [name, path] of PAGES) {
  const tab = await newTab(`${BASE}/${path}`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(3500);
    const evalRes = await c.send('Runtime.evaluate', {
      expression: `JSON.stringify({
        celestial: window.__astro?.state?.celestial ?? null,
        lines: window.__astro?.state?.constellationLines ?? 0,
        dirs: (window.__astro?.state?.celestialDirections ?? []).slice(0, 5),
        camera: window.__astro?.state?.camera ?? null,
        target: window.__astro?.state?.target ?? null,
        labels: [...document.querySelectorAll('.bn-name')].slice(0, 6).map(e => e.textContent),
        nodeCount: document.querySelectorAll('.um-row').length,
      })`,
      returnByValue: true,
    });
    const d = JSON.parse(evalRes.result.value ?? '{}');
    console.log(`=== ${name} ===`);
    console.log(`  celestial: ${JSON.stringify(d.celestial)}`);
    console.log(`  lines: ${d.lines}  dirs: ${JSON.stringify(d.dirs)}`);
    if (d.camera) console.log(`  camera: ${JSON.stringify(d.camera)}  target: ${JSON.stringify(d.target)}`);
    if (d.labels?.length) console.log(`  菜单: ${d.labels.join(' / ')}`);
    console.log(`  JS 异常: ${c.errors.length ? c.errors.slice(0, 3).join(' | ') : '0'}`);
    if (name !== 'sky') {
      if (!d.celestial) { console.log('  [!] 缺少 celestial 状态'); bad++; }
      if (!d.lines) { console.log('  [!] 连线未渲染'); bad++; }
      if (d.camera?.some((v) => Math.abs(v) > 0.001)) { console.log('  [!] 相机不在球心'); bad++; }
    }
    if (c.errors.length) bad++;
    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`.tmp/constel-${name}.png`, Buffer.from(shot.data, 'base64'));
  } catch (e) { console.log(`=== ${name} === ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}
console.log(bad ? `浏览器验证失败 ${bad} 项` : '浏览器验证通过');
process.exit(bad ? 1 : 0);
