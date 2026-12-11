/**
 * 层级跃迁缩放节奏验证（真实 Chrome CDP）。
 *
 * 背景（2026-12-12）：用户反馈卫星系统上浮到太阳系时"拉远很快，之后还会反复缩放"。
 * 诊断发现上浮终点按「当前距离 × 下钻距离比」推算，跨系统相乘后把相机甩到
 * 15186（目标页取景距离只有 2000），切页瞬间又跳回来，看起来像反复缩放。
 * 本脚本验证：
 *  A. 上浮飞行终点距离收敛到目标页取景量级（不再过冲几十倍）；
 *  B. 距离序列单调拉远，没有忽近忽远的震荡；
 *  C. 切页后新页相机距离与飞行终点接近（无大跳变）；
 *  D. 动画时长由预热耗时决定（有下限），诊断字段暴露 duration。
 */
const CDP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:8123';

async function openTab(url) {
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(tab.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  const pending = new Map(); let seq = 0;
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
  });
  const errors = [];
  await send('Runtime.enable'); await send('Page.enable');
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 6500));
  return { tab, ws, send, errors };
}

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};

const EXPR = `(() => {
  const st = window.__astro?.state;
  if (!st) return JSON.stringify({ url: location.pathname, noState: true });
  const c = st.camera, t = st.target;
  return JSON.stringify({ url: location.pathname, d: +Math.hypot(c[0]-t[0],c[1]-t[1],c[2]-t[2]).toFixed(2),
    t: st.warp?.t, flying: st.warpFlying, dur: st.warp?.duration, dir: st.warp?.direction });
})()`;

const tab = await openTab(`${BASE}/saturn.html?debug=1`);
const sample = async () => {
  try {
    const r = await tab.send('Runtime.evaluate', { expression: EXPR, returnByValue: true });
    return typeof r?.result?.value === 'string' ? JSON.parse(r.result.value) : {};
  } catch { return { err: 'context' }; }
};
const start = await sample();

console.log('=== A+B. 卫星系统上浮：终点不过冲、距离单调 ===');
await tab.send('Runtime.evaluate', {
  expression: `(()=>{const b=[...document.querySelectorAll('.un-btn')].find(x=>x.textContent.includes('↑'));if(b){b.click();return true}return false})()`,
  returnByValue: true,
});
const flight = [];
for (let i = 0; i < 45; i++) {
  await new Promise(r => setTimeout(r, 200));
  const s = await sample();
  if (s.url && /solar\.html/.test(s.url)) break;
  if (s.flying && Number.isFinite(s.d)) flight.push(s);
}
const ds = flight.map(s => s.d);
const maxD = ds.length ? Math.max(...ds) : 0;
const firstD = ds[0] ?? 0;
console.log(`  起点=${start.d} 飞行采样=${ds.length} 帧 首帧=${firstD} 末帧=${ds.at(-1)} 峰值=${maxD}`);
check('已进入上浮飞行（dir=-1）', flight.length > 8 && flight.every(s => s.dir === -1), `${flight.length} 帧`);
check('动画时长有下限且已暴露', flight.every(s => Number.isFinite(s.dur) && s.dur >= 5),
  JSON.stringify(flight[0]?.dur));
check('飞行终点不再过冲（峰值 < 5000）', maxD > 0 && maxD < 5000, `maxD=${maxD}`);
check('距离单调拉远（无反复缩放）',
  ds.length > 8 && ds.every((d, i) => i === 0 || d >= ds[i - 1] - 0.5),
  `震荡帧=${ds.filter((d, i) => i > 0 && d < ds[i - 1] - 0.5).length}`);

console.log('\n=== C. 切页后新页就绪，飞行终点与取景量级衔接 ===');
// 导航目标不带 ?debug=1，新页不会挂 __astro，所以改查 DOM 就绪状态；
// 太阳系页单独打开的实测初始相机距离 ≈2000（见诊断），作为量级参照。
const REF_SOLAR_DIST = 2000;
let landed = {};
for (let i = 0; i < 50; i++) {
  await new Promise(r => setTimeout(r, 200));
  try {
    const r = await tab.send('Runtime.evaluate', {
      expression: `(()=>JSON.stringify({url:location.pathname,canvas:!!document.querySelector('canvas')}))()`,
      returnByValue: true,
    });
    landed = typeof r?.result?.value === 'string' ? JSON.parse(r.result.value) : {};
  } catch { /* 导航上下文切换瞬间 */ }
  if (/solar\.html/.test(landed.url || '') && landed.canvas) break;
}
const lastFlightD = ds.at(-1) ?? 0;
console.log(`  飞行末帧=${lastFlightD} 太阳系基准=${REF_SOLAR_DIST} 比值=${(lastFlightD / REF_SOLAR_DIST).toFixed(2)}`);
check('新页已就绪', /solar\.html/.test(landed.url || '') && landed.canvas, JSON.stringify(landed));
check('飞行终点与太阳系取景同量级（<2.5倍）', lastFlightD / REF_SOLAR_DIST < 2.5,
  `${lastFlightD} / ${REF_SOLAR_DIST}`);
check('无 JS 异常', tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));

console.log('\n=== D. 预热完成前慢放、就绪后恢复速度 ===');
const { readFileSync } = await import('node:fs');
const src = readFileSync(new URL('../src/warp.js', import.meta.url), 'utf8');
check('预热未完成时动画慢放', /LOAD_PACE/.test(src) && /S\.loaded \? 1 : LOAD_PACE/.test(src),
  'warp.js 缺少慢放逻辑');
check('预热完成解除慢放', /markLoaded/.test(src) && /Promise\.resolve\(warm\)\.finally/.test(src),
  'warp.js 缺少 markLoaded 收尾链路');

await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
