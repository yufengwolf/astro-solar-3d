/**
 * 名字贴球心验证（真实 Chrome CDP）。
 *
 * 反复修不好的根因：旧版把装饰圆点 .bl-dot 放在标签框内（距框边 9px），
 * 圆点到球心恒有 off+9px 的固定像素偏移。近距离球大（pxR 大）时圆点落在
 * 球体内部看着贴合；缩小后球只剩 1~3px，圆点还在球心外 ~16px，看起来
 * 「越缩越远」。用户看穿了这点：唯一可靠的是锚点直接钉在球心。
 *
 * 本脚本验证新实现：
 *  1. 锚点 .bl-anchor 的 cx/cy == 天体世界坐标的屏幕投影（误差 < 0.02px）；
 *  2. 引线 .bl-lead 起点 == 锚点（直连球心，不再收短半径）；
 *  3. 标签框避让到任意侧/任意档位，锚点都不跟着偏移；
 *  4. 太阳系 0~7 档 + 卫星页滚轮缩放，全程误差为 0。
 */
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';

async function openTab(url) {
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(tab.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  let seq = 0; const pending = new Map(); const errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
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
  await new Promise(r => setTimeout(r, 6500));
  return { tab, ws, send, errors };
}
const evalJSON = async (t, expression) => {
  const r = await t.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.result?.subtype === 'error') return { err: r.result.description };
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v || {};
};

// 从真实 DOM 量：锚点圆心 vs 探针记录的球心投影 vs 引线起点
const EVAL = `(() => {
  const A = window.__astro; if (!A) return JSON.stringify({err:'no hook'});
  const probe = A.labelProbe?.() || [];
  const byId = Object.fromEntries(probe.map(p => [p.id, p]));
  const itemById = {};
  for (const el of document.querySelectorAll('.bl-item')) itemById[el.getAttribute('data-id')] = el;
  // 引线无 data-id，但与 anchor 同序创建（add 时 dot 紧接 line），用下标取。
  const anchors = [...document.querySelectorAll('.bl-anchor')];
  const lines = [...document.querySelectorAll('.bl-lead')];
  const rows = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i], ln = lines[i];
    const id = a.getAttribute('data-id');
    const el = itemById[id];
    if (!a || a.style.display === 'none' || !el || el.style.display === 'none') continue;
    const ax = +a.getAttribute('cx'), ay = +a.getAttribute('cy');
    const p = byId[id] || {};
    const x1 = +ln?.getAttribute('x1'), y1 = +ln?.getAttribute('y1');
    rows.push({
      name: el.querySelector('.bl-name')?.textContent,
      anchor: [ax, ay],
      body: [p.bodyX, p.bodyY],
      lineStart: [x1, y1],
      flip: el.classList.contains('flip'),
      anchorToBody: +Math.hypot(ax - (p.bodyX ?? ax), ay - (p.bodyY ?? ay)).toFixed(3),
      lineToAnchor: +Math.hypot(x1 - ax, y1 - ay).toFixed(3),
    });
  }
  return JSON.stringify({rows});
})()`;

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};
function verify(tag, d, minRows = 5) {
  if (d.err) { check(`${tag} 无 JS 异常`, false, d.err); return; }
  const rows = d.rows || [];
  console.log(`\n=== ${tag}：${rows.length} 个可见标签 ===`);
  check(`${tag} 有足够可见标签`, rows.length >= minRows, `${rows.length}`);
  const badAnchor = rows.filter(r => r.anchorToBody > 0.02);
  check(`${tag} 锚点==球心投影（≤0.02px，任意缩放）`, badAnchor.length === 0,
    badAnchor.slice(0, 4).map(r => `${r.name}:${r.anchorToBody}`).join(' '));
  const badLine = rows.filter(r => r.lineToAnchor > 0.02);
  check(`${tag} 引线起点==球心锚点（直连）`, badLine.length === 0,
    badLine.slice(0, 4).map(r => `${r.name}:${r.lineToAnchor}`).join(' '));
  const maxA = Math.max(0, ...rows.map(r => r.anchorToBody));
  console.log(`  锚点→球心最大误差 ${maxA}px；flip 标签 ${rows.filter(r=>r.flip).length} 个`);
}

// A. 太阳系 0~7 档：档位切换不改变锚点与球心的重合
{
  const t = await openTab(`${BASE}/solar.html?debug=1`);
  let d = await evalJSON(t, EVAL);
  verify('太阳系档0', d, 12);
  for (let tier = 1; tier <= 7; tier++) {
    const r = await evalJSON(t, `(()=>{try{window.__astro.setTierInstant(${tier});return JSON.stringify({ok:true})}catch(e){return JSON.stringify({ok:false})}})()`);
    if (!r.ok) break;
    await new Promise(r => setTimeout(r, 400));
    d = await evalJSON(t, EVAL);
    verify(`太阳系档${tier}`, d, 12);
  }
  check('太阳系无 JS 异常', t.errors.length === 0, t.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${t.tab.id}`); t.ws.close();
}

// B. 卫星页：近距 -> 滚轮拉远 -> 锚点仍与球心重合
for (const page of ['saturn', 'neptune']) {
  const t = await openTab(`${BASE}/${page}.html?debug=1`);
  let d = await evalJSON(t, EVAL);
  verify(`${page} 默认`, d);
  await t.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: 900 });
  await new Promise(r => setTimeout(r, 1200));
  d = await evalJSON(t, EVAL);
  verify(`${page} 拉远后`, d);
  check(`${page} 无 JS 异常`, t.errors.length === 0, t.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${t.tab.id}`); t.ws.close();
}

console.log(`\n总计 ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
