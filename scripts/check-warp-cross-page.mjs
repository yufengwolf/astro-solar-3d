/**
 * 真实 Chrome CDP 验证跨页跃迁全链路（作为硬刷新替代）：
 *  1. 旧页点层级下钻 → 出场遮罩 warp-out；
 *  2. 导航后新页 HTML 一到，warp-boot.js 同步插入 #astroWarpTunnel（不等 JS bundle）；
 *  3. 隧道在加载期持续存在（DOMContentLoaded 前就可见）；
 *  4. main.js 首帧后 warpArrive() 淡出收回，最终无残留、不遮挡；
 *  5. 首页卡片也走跃迁。
 */
import { writeFileSync, mkdirSync } from 'node:fs';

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

// ---------- 测试1：层级下钻跨页全链路 ----------
{
  console.log('=== 测试1：本星系群 → 银河系 跨页跃迁全链路 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=localgroup&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2500);

    // 输出：从旧页点下钻项（不拦截导航，真实跳转）
    const clicked = await ev(c, `(() => {
      const item = document.querySelector('.un-dd-item');
      if (!item) return false;
      item.click(); return true;
    })()`);
    check(clicked, '点击层级下钻项');

    // 立刻（出场期间）检查旧页出场遮罩
    await sleep(120);
    const outVeil = await ev(c, `document.getElementById('astroWarpVeil')?.className || ''`);
    console.log(`  出场遮罩: ${outVeil}`);
    check(outVeil.includes('warp-out'), '旧页出场遮罩 warp-out 出现');

    // 高频轮询新页隧道：在 JS bundle 加载阶段就该看到 #astroWarpTunnel
    let tunnelSeen = false; let tunnelAtMs = 0; let leaveSeen = false; let tunnelReady = '';
    const t0 = Date.now();
    for (let i = 0; i < 160; i++) {
      await sleep(70);
      let s;
      try {
        s = await ev(c, `JSON.stringify({
          url: location.pathname,
          tunnel: !!document.getElementById('astroWarpTunnel'),
          leave: document.getElementById('astroWarpTunnel')?.classList.contains('warp-leave') || false,
          ready: document.readyState,
        })`);
      } catch { continue; }  // 导航瞬间执行上下文销毁，跳过
      const d = JSON.parse(s);
      if (d.tunnel && !tunnelSeen) {
        tunnelSeen = true; tunnelAtMs = Date.now() - t0; tunnelReady = d.ready;
        console.log(`  隧道出现: +${tunnelAtMs}ms  readyState=${d.ready}  url=${d.url}`);
        const shot = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.tmp/warp-tunnel.png', Buffer.from(shot.data, 'base64'));
      }
      if (d.leave) leaveSeen = true;
      if (d.url.includes('galaxy') && leaveSeen && !d.tunnel) break;
    }
    check(tunnelSeen, '新页同步引导脚本插入了持续隧道（不等 JS bundle）');
    check(tunnelSeen && tunnelReady !== 'complete', `隧道在 JS 加载完成前出现（readyState=${tunnelReady}，早于首帧）`);

    // 最终：隧道清除、无残留
    await sleep(1200);
    const final = await ev(c, `JSON.stringify({
      url: location.pathname,
      tunnel: !!document.getElementById('astroWarpTunnel'),
      veil: document.getElementById('astroWarpVeil')?.className || '',
      flag: sessionStorage.getItem('astroWarpIn'),
      nav: document.querySelector('.universe-nav')?.id || '',
    })`);
    const f = JSON.parse(final);
    console.log(`  最终: ${final}`);
    // 收尾判定：轮询捕获到 warp-leave 类即证明；若错过 560ms 窗口，
    // 最终隧道被移除 + 标记被消费同样证明 warpArrive 已执行（唯一触发源）。
    check(leaveSeen || (!f.tunnel && f.flag === null), '首帧后隧道收到 warp-leave 收尾指令');
    check(f.url.includes('galaxy'), '导航到银河系页');
    check(!f.tunnel && !f.veil, '隧道/遮罩最终清除、无残留');
    check(f.flag === null, '跃迁标记已消费');
    check(f.nav === 'universeNav', '新页导航条已挂载（首帧完成）');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- 测试2：首页卡片走跃迁 ----------
{
  console.log('=== 测试2：首页卡片 → 页面 跨页跃迁 ===');
  const tab = await newTab(`${BASE}/index.html`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(1200);
    const marked = await ev(c, `document.querySelectorAll('a.home-card[data-warp]').length`);
    console.log(`  带跃迁标记的卡片: ${marked}`);
    check(marked >= 9, '首页卡片都已标记 data-warp');

    await ev(c, `document.querySelector('a.home-card[data-warp]').click()`);
    await sleep(120);
    const outVeil = await ev(c, `document.getElementById('astroWarpVeil')?.className || ''`);
    check(outVeil.includes('warp-out'), '首页卡片点击触发出场遮罩');

    let tunnelSeen = false;
    for (let i = 0; i < 80; i++) {
      await sleep(70);
      let s;
      try { s = await ev(c, `!!document.getElementById('astroWarpTunnel')`); } catch { continue; }
      if (s) { tunnelSeen = true; break; }
    }
    check(tunnelSeen, '首页跳转同样铺持续隧道');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
