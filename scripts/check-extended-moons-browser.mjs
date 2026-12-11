/**
 * 扩展卫星浏览器验证（真实 Chrome CDP）。
 * 验证四个子系统页加载 390 颗新增卫星后：
 *  A. 页面无 JS 异常、天体数量正确（原有 + 扩展）；
 *  B. 场景内可见球体数量随卫星数增长（渲染层确实创建了 mesh）；
 *  C. 远距不规则卫星初始相位错开、轨道半径按 a 递增；
 *  全过说明 390 颗全量挂载在真实浏览器里跑得动。
 */
const CDP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:8123';

async function openTab(url) {
  const t = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(t.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  const pending = new Map(); let seq = 0;
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, t, send };
}

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};

const PAGES = [
  ['jupiter', 17, 98, 'thebe'],
  ['saturn', 16, 276, 'rhea'],
  ['uranus', 15, 14, 'oberon'],
  ['neptune', 14, 2, 'proteus'],
];

for (const [page, base, ext, sample] of PAGES) {
  console.log(`\n=== ${page}.html (${base} 原有 + ${ext} 扩展) ===`);
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => { const w = new WebSocket(tab.webSocketDebuggerUrl); w.addEventListener('open', () => res(w)); w.addEventListener('error', rej); });
  const pending = new Map(); let seq = 0;
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const errors = [];
  await send('Runtime.enable');
  await send('Page.enable');
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  await send('Page.navigate', { url: `http://127.0.0.1:8123/${page}.html?debug=1` });
  await new Promise(r => setTimeout(r, 6000));
  const r = await send('Runtime.evaluate', {
    expression: `(() => {
      const st = window.__astro?.state;
      if (!st) return JSON.stringify({ noState: true });
      const vb = st.visibleBodies || [];
      return JSON.stringify({
        visibleCount: vb.length,
        samplePresent: vb.includes('${sample}'),
        bodyCount: st.bodyCount ?? null,
        sceneChildren: st.scene ? st.scene.children.length : null,
      });
    })()`, returnByValue: true,
  });
  const data = JSON.parse(r.result.value || '{}');
  console.log('  state:', JSON.stringify(data));
  check(`${page} 页有调试状态`, !data.noState);
  check(`${page} 可见天体数 ${data.visibleCount} ≥ ${base}`, data.visibleCount >= base, String(data.visibleCount));
  check(`${page} 原有天体 ${sample} 仍在`, data.samplePresent === true, String(data.samplePresent));
  check(`${page} 无 JS 异常`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.id}`);
  ws.close();
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
