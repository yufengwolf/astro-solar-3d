/**
 * 真实 Chrome CDP 验证改进点 1：**点击天体定位不触发跃迁动画**。
 * 用户诉求：除非真正进入下一层，否则不加跃迁动画。点击天体只是聚焦定位（页内），
 * 不应播放跃迁；只有导航进入下一层才播。
 *
 * 验证点：
 *  1. 银河系页点击太阳（selectBody 聚焦定位、不进入）→ warp.active=false，无跃迁；
 *  2. 相机确实移动到太阳附近（聚焦生效），但全程无星场飞驰；
 *  3. 无 JS 异常。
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

{
  console.log('=== 银河系页点击太阳（聚焦定位、不进入）：不应触发跃迁 ===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2800);

    const before = JSON.parse(await ev(c, `JSON.stringify({
      cam: window.__astro?.state?.camera || null,
      warp: window.__astro?.state?.warp || null,
      selected: window.__astro?.state?.selected || null,
    })`));
    console.log(`  点击前: cam=${JSON.stringify(before.cam)} warp=${JSON.stringify(before.warp)} selected=${JSON.stringify(before.selected)}`);
    check(before.cam, '银河系页相机状态可读');

    // 点击菜单行本身（.bn-item 的 onclick = selectBody，聚焦定位、不进入下一层）
    const clicked = await ev(c, `(() => {
      const rows = document.querySelectorAll('.bn-item');
      for (const row of rows) {
        if (row.textContent && row.textContent.includes('太阳')) { row.click(); return row.textContent.trim(); }
      }
      return null;
    })()`);
    console.log(`  点击天体: ${clicked}`);
    check(clicked, '点击太阳天体触发聚焦定位');

    // 等待聚焦收敛，采样跃迁状态
    await sleep(400);
    const st = JSON.parse(await ev(c, `JSON.stringify({
      warp: window.__astro?.state?.warp || null,
      selected: window.__astro?.state?.selected || null,
      cam: window.__astro?.state?.camera || null,
      target: window.__astro?.state?.target || null,
    })`));
    console.log(`  点击后: warp=${JSON.stringify(st.warp)} selected=${JSON.stringify(st.selected)} cam=${JSON.stringify(st.cam)}`);
    check(st.warp && st.warp.active === false, '点击天体定位不触发跃迁（warp.active=false）');
    check(st.selected && (st.selected === 'sun' || String(st.selected).includes('sun')), `已选中太阳（selected=${st.selected}）`);
    // 聚焦生效：target 移到太阳世界坐标附近（太阳 galaxyPos [-7.73,0.02,2.74]）
    if (st.target) {
      const d = Math.hypot(st.target[0] - (-7.73), st.target[1] - 0.02, st.target[2] - 2.74);
      check(d < 0.5, `聚焦生效，controls.target 移到太阳附近（距离 ${d.toFixed(3)} kpc）`);
    } else {
      check(false, 'controls.target 可读');
    }
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
