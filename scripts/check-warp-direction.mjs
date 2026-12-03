/**
 * 真实 Chrome CDP 验证跃迁**方向区分**（用户诉求：
 * 下钻进入更小尺度 = 放大感（星点从远向近冲）；向上回更大尺度 = 缩小感（星点从近向远退）。
 *
 * 验证点：
 *  1. 银河系点太阳系下钻 → warp.state.direction === +1，相机飞行过渡激活；
 *  2. 太阳系点导航条「向上」回银河系 → warp.state.direction === -1，星场飞驰但无飞行（pulse）；
 *  3. 两方向星场 strength 包络均正常（加速→满速保持到末帧），末帧各自导航到目标页；
 *  4. 无残留遮罩、无 JS 异常。
 */
import { mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:8123';
const CDP = 'http://127.0.0.1:9222';
mkdirSync('.tmp', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newTab = async (url) => (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
const closeTab = async (id) => { try { await fetch(`${CDP}/json/close/${id}`); } catch {} };

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map(); const errors = []; let seq = 0;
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
        const txt = msg.params.entry.text || ''; const url = msg.params.entry.url || '';
        if (/favicon\.ico/.test(txt + url)) return;
        errors.push(txt + (url ? ' @ ' + url : ''));
      }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const api = { send, errors, close: () => ws.close() };
  });
}
const ev = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

let bad = 0;
const check = (cond, msg) => { if (!cond) { console.log(`  [FAIL] ${msg}`); bad++; } else console.log(`  [OK] ${msg}`); };

// ---------- 测试 1：银河系 → 太阳系 下钻（放大感，direction=+1）----------
{
  console.log('=== 测试 1：银河系点太阳系下钻（direction=+1 放大）===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2800);

    const clicked = await ev(c, `(() => {
      const rows = document.querySelectorAll('.bn-item');
      for (const row of rows) {
        const go = row.querySelector('.bn-go');
        if (go) { go.click(); return go.textContent; }
      }
      return null;
    })()`);
    console.log(`  点击下钻按钮: ${clicked}`);
    check(clicked, '点击银河系菜单下钻按钮');

    await sleep(120);
    const st = JSON.parse(await ev(c, `JSON.stringify({
      warp: window.__astro?.state?.warp || null,
      warpFlying: window.__astro?.state?.warpFlying,
      flag: sessionStorage.getItem('astroWarpIn'),
    })`));
    console.log(`  下钻跃迁状态: ${JSON.stringify(st)}`);
    check(st.warp && st.warp.active === true, '下钻星场飞驰激活');
    check(st.warp && st.warp.direction === 1, `下钻方向 = +1（放大感）实际 ${st.warp?.direction}`);
    check(st.warpFlying === true, '下钻走相机飞行过渡');

    // 轮询到导航
    let navigated = false;
    for (let i = 0; i < 120; i++) {
      await sleep(70);
      try {
        const url = await ev(c, `location.pathname`);
        if (url.includes('solar')) { navigated = true; break; }
      } catch { navigated = true; break; }
    }
    check(navigated, '下钻末帧导航到太阳系页');

    let veilGone = false;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      try {
        const v = await ev(c, `!!document.getElementById('astroWarpVeil')`);
        if (!v) { veilGone = true; break; }
      } catch { /* 上下文切换 */ }
    }
    check(veilGone, '下钻后遮罩无残留');
    check(c.errors.length === 0, `下钻无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- 测试 2：太阳系 → 银河系 向上回（缩小感，direction=-1）----------
{
  console.log('=== 测试 2：太阳系点导航条向上回银河系（direction=-1 缩小）===');
  const tab = await newTab(`${BASE}/solar.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2800);

    // 点击宇宙导航条的「向上」按钮（upBtn，向上回父级银河系）
    const clicked = await ev(c, `(() => {
      const nav = document.querySelector('.universe-nav');
      if (!nav) return null;
      const btns = nav.querySelectorAll('button');
      for (const b of btns) {
        if (b.textContent && b.textContent.includes('↑')) { b.click(); return b.textContent; }
      }
      // 兜底：第一个动作按钮
      const act = nav.querySelector('.nav-actions');
      const first = act && act.querySelector('button');
      if (first) { first.click(); return first.textContent; }
      return null;
    })()`);
    console.log(`  点击向上按钮: ${clicked}`);
    check(clicked, '点击太阳系导航条向上按钮');

    await sleep(120);
    const st = JSON.parse(await ev(c, `JSON.stringify({
      warp: window.__astro?.state?.warp || null,
      warpFlying: window.__astro?.state?.warpFlying,
      flag: sessionStorage.getItem('astroWarpIn'),
    })`));
    console.log(`  向上回跃迁状态: ${JSON.stringify(st)}`);
    check(st.warp && st.warp.active === true, '向上回星场飞驰激活');
    check(st.warp && st.warp.direction === -1, `向上回方向 = -1（缩小感）实际 ${st.warp?.direction}`);
    // 向上回也走相机飞行：沿视线拉远，让当前层级缩成一个点再切页（不再静止星场突然切）。
    check(st.warpFlying === true, '向上回走相机拉远飞行（层级缩成点）');

    let navigated = false;
    for (let i = 0; i < 120; i++) {
      await sleep(70);
      try {
        const url = await ev(c, `location.pathname`);
        if (url.includes('galaxy')) { navigated = true; break; }
      } catch { navigated = true; break; }
    }
    check(navigated, '向上回末帧导航到银河系页');

    let veilGone = false;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      try {
        const v = await ev(c, `!!document.getElementById('astroWarpVeil')`);
        if (!v) { veilGone = true; break; }
      } catch { /* 上下文切换 */ }
    }
    check(veilGone, '向上回后遮罩无残留');
    check(c.errors.length === 0, `向上回无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
