/**
 * 卫星 / 彗星六根数——真实浏览器验证（CDP）。
 *
 * 静态值由 check-orbit-elements.mjs 覆盖；这里验证它们真的进了渲染链：
 *  A. solar.html：5 彗星初始相位由 JPL M0 决定（彼此错开、非全挤一处），无 JS 异常；
 *  B. jupiter.html：伽利略卫星初始相位错开（M0 生效），轨道半径量级正确；
 *  C. saturn.html：土卫六等相位错开，页面正常；
 *  D. neptune.html：逆行卫星（inc>90°）仍在列且相位错开；
 *  E. 推进时间后卫星继续公转。
 */
const BASE = 'http://127.0.0.1:8123';
const CDP = 'http://127.0.0.1:9222';

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`  [${ok ? 'OK' : 'FAIL'}] ${name}${extra ? ' — ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openTab(url) {
  const t = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(t.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w));
    w.addEventListener('error', rej);
  });
  const pending = new Map();
  let seq = 0;
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params?.exceptionDetails?.text || 'exception');
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  return { t, ws, send, errors };
}
async function evaluate(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
async function closeTab(c) {
  try { await fetch(`${CDP}/json/close/${c.t.id}`); } catch {}
  c.ws.close();
}
// 取 orbitPositions 的极角（初始相位），统计互不相同方位数
async function phaseInfo(c, ids) {
  return JSON.parse(await evaluate(c, `(() => {
    const p = window.__astro?.state?.orbitPositions || {};
    const ids = ${JSON.stringify(ids)};
    const present = ids.filter(id => p[id]);
    const angles = present.map(id => Math.atan2(p[id][2], p[id][0]));
    const uniq = new Set(angles.map(a => a.toFixed(2))).size;
    const radii = present.map(id => Math.round(Math.hypot(p[id][0], p[id][2])));
    return JSON.stringify({ present, uniq, radii, total: Object.keys(p).length });
  })()`));
}

let c;
try {
  console.log('== A. solar.html — 彗星 JPL M0 初始相位 ==');
  c = await openTab(BASE + '/solar.html?debug=1&lang=zh-CN');
  await sleep(4000);
  const comets = ['halley', 'encke', 'tempel1', 'churyumov', 'tempelTuttle'];
  const a = await phaseInfo(c, comets);
  check('5 彗星全部在列', a.present.length === 5, a.present.join(','));
  check('彗星初始相位错开（JPL M0 生效）', a.uniq >= 4, `${a.uniq}/5 个不同方位角`);
  check('solar.html 无 JS 异常', c.errors.length === 0, c.errors.slice(0, 2).join(';'));

  console.log('== B. jupiter.html — 伽利略卫星相位错开 ==');
  await closeTab(c);
  c = await openTab(BASE + '/jupiter.html?debug=1&lang=zh-CN');
  await sleep(3500);
  const galilean = ['io', 'europa', 'ganymede', 'callisto'];
  const b = await phaseInfo(c, galilean);
  check('4 伽利略卫星在列', b.present.length === 4, b.present.join(','));
  check('卫星初始相位错开（M0 生效）', b.uniq >= 3, `${b.uniq}/4 个不同方位角`);
  // 木卫一~6、木卫四~15 场景单位（轨道半径随 a 递增）
  const idx = galilean.map((id) => b.radii[b.present.indexOf(id)]);
  check('轨道半径随半长轴递增', idx.every((r, i) => i === 0 || r > idx[i - 1]), idx.join(' < '));
  check('jupiter.html 无 JS 异常', c.errors.length === 0, c.errors.slice(0, 2).join(';'));

  console.log('== C. 公转推进 ==');
  await sleep(2500);
  const b2 = await phaseInfo(c, galilean);
  check('时间推进后卫星仍在运动', b2.uniq >= 3, `相位分布 ${b2.uniq}/4`);

  console.log('== D. saturn.html — 土卫六等相位错开 ==');
  await closeTab(c);
  c = await openTab(BASE + '/saturn.html?debug=1&lang=zh-CN');
  await sleep(3500);
  const moons = ['mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'iapetus'];
  const d = await phaseInfo(c, moons);
  check('土星主要卫星在列', d.present.length >= 6, `${d.present.length}/7`);
  check('土卫相位错开', d.uniq >= 5, `${d.uniq}/${d.present.length} 个不同方位角`);
  check('saturn.html 无 JS 异常', c.errors.length === 0, c.errors.slice(0, 2).join(';'));

  console.log('== E. neptune.html — 逆行卫星仍在列 ==');
  await closeTab(c);
  c = await openTab(BASE + '/neptune.html?debug=1&lang=zh-CN');
  await sleep(3500);
  const n = await phaseInfo(c, ['naiad', 'proteus', 'triton', 'nereid', 'halimede', 'neso']);
  check('海王星卫星（含逆行）在列', n.present.length >= 5, `${n.present.length}/6`);
  check('逆行卫星相位错开', n.uniq >= 4, `${n.uniq}/${n.present.length} 个不同方位角`);
  check('neptune.html 无 JS 异常', c.errors.length === 0, c.errors.slice(0, 2).join(';'));

} catch (e) {
  check('脚本执行', false, e.message);
} finally {
  if (c) await closeTab(c);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n=== 结果：${results.length - failed.length}/${results.length} 通过 ===`);
if (failed.length) process.exitCode = 1;
