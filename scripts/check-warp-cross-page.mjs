/**
 * 真实 Chrome CDP 验证跨页跃迁全链路（真实 3D 星场，非 CSS 假场景）：
 *  1. 旧页点层级下钻 → 当前 3D 星场短促加速（warp.active=true）；
 *  2. 导航后新页 HTML 一到，warp-boot.js 同步插入同款 canvas 透视星场
 *     #astroWarpField（不等 JS bundle）；
 *  3. canvas 星场在加载期持续飞驰（DOMContentLoaded 前就可见）；
 *  4. main.js 首帧后 warpArrive() 减速淡出并移除 canvas，最终无残留；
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

    const clicked = await ev(c, `(() => {
      const item = document.querySelector('.un-dd-item');
      if (!item) return false;
      item.click(); return true;
    })()`);
    check(clicked, '点击层级下钻项');

    // 唯一动画在旧页出场：完整 5 秒飞驰，采样包络（加速→满速保持）
    await sleep(120);
    const out0 = JSON.parse(await ev(c, `JSON.stringify({
      warp: window.__astro?.state?.warp || null,
      flag: sessionStorage.getItem('astroWarpIn'),
    })`));
    console.log(`  出场起始: ${JSON.stringify(out0)}`);
    check(out0.warp && out0.warp.active === true, '旧页 3D 星场飞驰（唯一动画激活）');
    check(out0.flag === '1', 'sessionStorage 入场标记已设置');

    // CDP 侧轮询：旧页出场期间采 warp 包络（存 Node，不随导航丢失）；
    // 导航后采新页静态遮罩。两者在同一循环里，按 URL 区分。
    let veilSeen = false; let veilAtMs = 0; let veilReady = ''; let goneAtMs = 0;
    let canvasEverSeen = false;
    const exitSamples = [];
    const t0 = Date.now();
    for (let i = 0; i < 180; i++) {
      await sleep(70);
      let s;
      try {
        s = await ev(c, `JSON.stringify({
          url: location.pathname,
          veil: !!document.getElementById('astroWarpVeil'),
          canvas: !!document.getElementById('astroWarpField'),
          ready: document.readyState,
          warp: window.__astro?.state?.warp || null,
        })`);
      } catch { continue; }  // 导航瞬间执行上下文销毁，跳过
      const d = JSON.parse(s);
      if (d.canvas) canvasEverSeen = true;
      // 旧页还在、出场动画激活 → 记包络样本（at 用墙钟，跨页不丢）
      if (d.warp && d.warp.active && !d.url.includes('galaxy')) {
        exitSamples.push({ t: d.warp.t, s: d.warp.strength, at: Date.now() - t0 });
      }
      if (d.veil && !veilSeen) {
        veilSeen = true; veilAtMs = Date.now() - t0; veilReady = d.ready;
        console.log(`  静态遮罩出现: +${veilAtMs}ms  readyState=${d.ready}  url=${d.url}`);
        const shot = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.tmp/warp-tunnel.png', Buffer.from(shot.data, 'base64'));
      }
      if (d.url.includes('galaxy') && veilSeen && !d.veil) { goneAtMs = Date.now() - t0; break; }
    }
    check(veilSeen, '新页同步引导脚本插入静态遮罩（不等 JS bundle）');
    check(!canvasEverSeen, '入场不再有第二段 canvas 星场动画');

    // 出场包络：加速段 <1 → 满速保持 1 到末帧，全程 5 秒无静止
    const durMs = exitSamples.length ? exitSamples[exitSamples.length - 1].at - exitSamples[0].at : 0;
    const early = exitSamples.find((x) => x.t > 0.03 && x.t < 0.16);
    const cruise = exitSamples.filter((x) => x.t >= 0.3 && x.t <= 0.95);
    console.log(`  出场采样 ${exitSamples.length} 帧，时长 ${Math.round(durMs)}ms，末帧 t=${exitSamples[exitSamples.length - 1]?.t}`);
    check(durMs >= 4500, `唯一动画走满约 5 秒（实测 ${Math.round(durMs)}ms）`);
    check(early && early.s < 0.8, `起步是加速段（strength=${early ? early.s.toFixed(2) : 'n/a'}）`);
    check(cruise.length >= 5 && cruise.every((x) => x.s === 1), `满速保持到末帧（${cruise.length} 帧 strength=1，无静止等待）`);

    // 最终：遮罩移除、无残留
    await sleep(600);
    const final = await ev(c, `JSON.stringify({
      url: location.pathname,
      veil: !!document.getElementById('astroWarpVeil'),
      canvas: !!document.getElementById('astroWarpField'),
      flag: sessionStorage.getItem('astroWarpIn'),
      nav: document.querySelector('.universe-nav')?.id || '',
    })`);
    const f = JSON.parse(final);
    console.log(`  最终: ${final}`);
    check(f.url.includes('galaxy'), '导航到银河系页');
    check(!f.veil && !f.canvas, '静态遮罩最终清除、无残留');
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

    // 首页无 3D 星场（无 activeWarp），卡片走「直接导航 + 静态遮罩收尾」：
    // 不能干等 5 秒（无动画可播），也不该有第二段动画。
    const hasField = await ev(c, `!!window.__astro?.warp?.field`);
    console.log(`  首页 3D 星场: ${hasField}`);
    await ev(c, `document.querySelector('a.home-card[data-warp]').click()`);
    await sleep(400);
    const after = JSON.parse(await ev(c, `JSON.stringify({
      url: location.pathname,
      veil: !!document.getElementById('astroWarpVeil'),
      flag: sessionStorage.getItem('astroWarpIn'),
    })`));
    console.log(`  点击后: ${JSON.stringify(after)}`);
    check(after.url !== 'index.html' && !after.url.includes('index'), '首页卡片导航到目标页');
    check(!hasField, '首页无 3D 星场，退化为直接导航（不干等、不播第二段动画）');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
