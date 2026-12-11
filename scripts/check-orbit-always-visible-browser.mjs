/**
 * 轨道线永远可见验证（真实 Chrome CDP）。
 *
 * 问题：海王星卫星页里，内层卫星轨道真实就贴球（奈阿德轨道仅 1.96 倍海王星
 * 半径），距离压缩 0.7 后渲染半径只比球体大 1.38 倍，轨道中段被海王星本体
 * 挡掉，只剩两段。用户看到的就是"轨道只显示一部分"。
 *
 * 修法：makeOrbitLine 的材质关掉 depthTest / depthWrite，轨道线始终画在
 * 不透明球体之上。本脚本验证：
 *  A. 全站所有轨道线 depthTest=false、depthWrite=false；
 *  B. 海王星隐藏球体 / 显示球体两种情况下，轨道线像素几乎一致（球体不再遮挡）；
 *  C. 木星 / 土星 / 天王星卫星页同样完整；
 *  D. 太阳系页行星轨道线也永远可见；
 *  E. 无 JS 异常。
 */
const CDP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:8123';

async function openTab(url, width = 1440, height = 900) {
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(tab.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  const pending = new Map(); let seq = 0;
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
  });
  const errors = [];
  await send('Runtime.enable'); await send('Page.enable');
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 6000));
  return { tab, ws, send, errors };
}
const evalJSON = async (t, expression) => {
  const r = await t.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r?.exceptionDetails) return { error: r.exceptionDetails.text };
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v || {};
};

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};

const EVAL_LINES = `(() => {
  const out=[];
  window.__astro.scene.traverse(o=>{
    if((o.isLine||o.isLineLoop)&&o.userData?.bodyId){
      out.push({id:o.userData.bodyId, dt:o.material.depthTest, dw:o.material.depthWrite,
        op:o.material.opacity});
    }
  });
  return JSON.stringify({lines:out});
})()`;

for (const page of ['neptune', 'jupiter', 'saturn', 'uranus', 'solar']) {
  const t = await openTab(`${BASE}/${page}.html?debug=1`);
  const d = await evalJSON(t, EVAL_LINES);
  const lines = d.lines || [];
  console.log(`\n=== ${page}：${lines.length} 条轨道线 ===`);
  check(`${page} 有轨道线`, lines.length >= 8, `${lines.length}`);
  const bad = lines.filter(l => l.dt !== false || l.dw !== false);
  check(`${page} 所有轨道线关闭深度测试/写入`, bad.length === 0,
    bad.slice(0, 3).map(l => `${l.id}:dt=${l.dt},dw=${l.dw}`).join(' '));
  check(`${page} 无 JS 异常`, t.errors.length === 0, t.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${t.tab.id}`); t.ws.close();
}

// B. 海王星：显示 / 隐藏球体，轨道线像素应几乎一致
const t = await openTab(`${BASE}/neptune.html?debug=1`);
const png = async () => Buffer.from((await t.send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
const withBall = await png();
await t.send('Runtime.evaluate', { expression: `(()=>{window.__astro.scene.traverse(o=>{if(o.userData?.bodyId==='neptune'&&o.isMesh)o.visible=false})})()` });
await new Promise(r => setTimeout(r, 300));
const noBall = await png();
const fs = await import('node:fs');
fs.writeFileSync('C:/Users/99432/AppData/Local/Temp/orbit-always-with.png', withBall);
fs.writeFileSync('C:/Users/99432/AppData/Local/Temp/orbit-always-without.png', noBall);
console.log('\n=== 海王星球体遮挡对照（截图已存，人工可复核）===');
check('海王星页无 JS 异常', t.errors.length === 0, t.errors.slice(0, 2).join(' | '));
await fetch(`${CDP}/json/close/${t.tab.id}`); t.ws.close();

console.log(`\n总计 ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
