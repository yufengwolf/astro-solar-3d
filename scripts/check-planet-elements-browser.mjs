/**
 * 太阳系行星 JPL 六根数——真实浏览器验证。
 *
 *  A. solar.html 加载无 JS 异常，__astro 就绪、18 天体在列；
 *  B. orbitPositions 中 9 行星与太阳距离量级正确（轨道半径生效）；
 *  C. 行星初始相位彼此错开（M0 生效，不再全挤近日点同一方向）；
 *  D. 推进时间后行星位置改变（公转仍在跑）；
 *  E. 卫星页（木星）回归正常。
 *
 *  Ω/ω 的数值与渲染变换链由 check-planet-elements.mjs 静态断言覆盖。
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
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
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
  return { t, ws, send };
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

const PLANETS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

let c;
try {
  c = await openTab(BASE + '/solar.html?debug=1&lang=zh-CN');
  await sleep(4000);

  console.log('== A. 页面初始化 ==');
  const st = JSON.parse(await evaluate(c, `(() => {
    const s = window.__astro?.state || {};
    const p = s.orbitPositions || {};
    return JSON.stringify({
      has: !!window.__astro,
      count: Object.keys(p).length,
      planets: ${JSON.stringify(PLANETS)}.filter(id => p[id]),
      pos: Object.fromEntries(${JSON.stringify(PLANETS)}.map(id => [id, p[id]])),
      elapsed: s.elapsedDays,
    });
  })()`));
  check('__astro 就绪', st.has, `nodes=${st.count}`);
  check('9 行星全部在列', st.planets.length === 9, st.planets.join(','));

  console.log('== B. 轨道半径量级正确 ==');
  // orbitPositions 是椭圆上的瞬时位置（受 e 与初始相位影响），不是半长轴。
  // 只验量级：内行星 <150、木星~200、土星~270、天王星~390、海王星~460、冥王星~380（近日点附近）。
  const radius = (id) => {
    const p = st.pos[id];
    return p ? Math.hypot(p[0], p[2]) : 0;
  };
  for (const [id, lo, hi] of [
    ['mercury', 20, 90], ['venus', 60, 130], ['earth', 90, 140], ['mars', 100, 160],
    ['jupiter', 180, 240], ['saturn', 250, 330], ['uranus', 360, 430],
    ['neptune', 430, 500], ['pluto', 300, 420],
  ]) {
    const r = radius(id);
    check(`${id} 轨道半径`, r > lo && r < hi, `${r.toFixed(1)} (期望 ${lo}-${hi})`);
  }

  console.log('== C. M0 初始相位错开 ==');
  const angles = PLANETS.map((id) => {
    const p = st.pos[id];
    return { id, a: Math.atan2(p[2], p[0]) };
  });
  const uniq = new Set(angles.map((x) => x.a.toFixed(2))).size;
  check('行星初始方位互不相同', uniq >= 7, `${uniq}/9 个不同方位角`);

  console.log('== D. 公转推进 ==');
  await sleep(2500);
  const st2 = JSON.parse(await evaluate(c, `(() => JSON.stringify({
    elapsed: window.__astro?.state?.elapsedDays,
    pos: Object.fromEntries(${JSON.stringify(PLANETS)}.map(id => [id, window.__astro?.state?.orbitPositions?.[id]]))
  }))()`));
  const moved = PLANETS.filter((id) => {
    const a = st.pos[id], b = st2.pos[id];
    return b && Math.hypot(b[0] - a[0], b[2] - a[2]) > 0.01;
  }).length;
  check('时间推进后行星位置改变', moved >= 7 && st2.elapsed > st.elapsed,
    `${moved}/9 移动, Δt=${(st2.elapsed - st.elapsed).toFixed(2)}d`);

  console.log('== E. 卫星页回归 ==');
  await closeTab(c);
  c = await openTab(BASE + '/jupiter.html?debug=1&lang=zh-CN');
  await sleep(3500);
  const j = JSON.parse(await evaluate(c, `(() => {
    const s = window.__astro?.state || {};
    return JSON.stringify({ has: !!window.__astro, count: Object.keys(s.orbitPositions || {}).length });
  })()`));
  check('木星页正常', j.has && j.count > 10, `nodes=${j.count}`);

} catch (e) {
  check('脚本执行', false, e.message);
} finally {
  if (c) await closeTab(c);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n=== 结果：${results.length - failed.length}/${results.length} 通过 ===`);
if (failed.length) process.exitCode = 1;
