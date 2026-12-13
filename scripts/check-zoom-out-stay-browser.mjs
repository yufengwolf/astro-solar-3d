/**
 * 滚轮缩到系统边界、选「停留当前视野」后的行为（真实 Chrome + CDP）。
 *
 * 用户反馈：土星等系统默认视角缩到最外就弹「回太阳系？」，取消后继续滚轮
 * 完全无效，只能切到「全部卫星」视角。本检查确认取消后外边界被放宽、
 * 后续滚轮真的能继续拉远、不重复弹窗，往回缩后恢复提示。
 *
 * 前置：_serve.mjs (:8123) + headless Chrome (:9222)
 */
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') {
    errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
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
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.result?.subtype === 'error') throw new Error(r.result.description);
  return r.result?.value;
};
const state = () => ev(`(() => {
  const s = window.__astro?.state;
  if (!s) return null;
  const c = s.camera, t = s.target;
  return {
    d: Math.hypot(c[0]-t[0], c[1]-t[1], c[2]-t[2]),
    max: s.zoomBounds.max, base: s.zoomBounds.base, stay: s.zoomBounds.stay,
    href: location.href,
    confirm: !!document.querySelector('.nav-confirm-overlay'),
  };
})()`);
const wheel = (n, deltaY) => ev(`(() => {
  const c = document.querySelector('canvas');
  for (let i = 0; i < ${n}; i++) {
    c.dispatchEvent(new WheelEvent('wheel', { deltaY: ${deltaY}, bubbles: true, cancelable: true }));
  }
  return true;
})()`);
const clickStay = () => ev(`(() => {
  const b = document.querySelector('.nav-confirm-stay');
  if (!b) return false;
  b.click(); return true;
})()`);

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: `${BASE}/saturn.html?debug=1` });
  await sleep(5500);
  const s0 = await state();
  ok('土星页调试状态就绪', !!s0, JSON.stringify(s0));

  await wheel(40, 120); await sleep(800);
  const s1 = await state();
  ok('缩到边界弹出跨层确认', s1.confirm === true, `d=${s1.d?.toFixed(1)} max=${s1.max}`);
  ok('边界处相机确实到顶', s1.d >= s1.max * 0.98, `d=${s1.d?.toFixed(1)} max=${s1.max}`);

  ok('可点「停留当前视野」', await clickStay() === true);
  await sleep(400);
  const s2 = await state();
  ok('取消后外边界被放宽', s2.max > s1.max * 1.5 && s2.stay === true,
    `max ${s1.max} -> ${s2.max} stay=${s2.stay}`);

  await wheel(20, 120); await sleep(800);
  const s3 = await state();
  ok('取消后滚轮可继续缩小', s3.d > s2.d * 1.5, `d ${s2.d?.toFixed(1)} -> ${s3.d?.toFixed(1)}`);
  ok('不再重复弹跨层确认', s3.confirm === false);
  ok('没有误跳转到太阳系', s3.href.includes('node=saturn') === false
    && s3.href.includes('saturn.html'), s3.href);

  await wheel(40, -120); await sleep(800);
  const s4 = await state();
  ok('往回缩后恢复提示能力', s4.stay === false && s4.d < s2.base * 0.85,
    `d=${s4.d?.toFixed(1)} base=${s2.base} stay=${s4.stay}`);

  await wheel(48, 120); await sleep(800);
  const s5 = await state();
  ok('新一轮越界重新提示', s5.confirm === true,
    JSON.stringify({ d: s5.d, max: s5.max, stay: s5.stay, confirm: s5.confirm }));

  ok('全程无运行时异常', errors.length === 0, errors.join(' | ').slice(0, 300));
} catch (e) {
  ok('脚本执行完成', false, e.message);
} finally {
  ws.close();
  await fetch(`${CDP}/json/close/${tab.id}`);
}
console.log(`滚轮越界停留验证：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
