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

    // 出场期间检查当前 3D 星场加速脉冲
    await sleep(120);
    const out = JSON.parse(await ev(c, `JSON.stringify({
      warp: window.__astro?.state?.warp || null,
      flag: sessionStorage.getItem('astroWarpIn'),
    })`));
    console.log(`  出场: ${JSON.stringify(out)}`);
    check(out.warp && out.warp.active === true, '旧页当前 3D 星场加速（pulse 激活）');
    check(out.flag === '1', 'sessionStorage 入场标记已设置');

    // 高频轮询新页 canvas 星场：JS bundle 加载阶段就该看到 #astroWarpField
    let fieldSeen = false; let fieldAtMs = 0; let fieldReady = ''; let goneAtMs = 0;
    const envSamples = [];
    const t0 = Date.now();
    for (let i = 0; i < 160; i++) {
      await sleep(70);
      let s;
      try {
        s = await ev(c, `JSON.stringify({
          url: location.pathname,
          field: !!document.getElementById('astroWarpField'),
          ready: document.readyState,
          p: window.__warpBoot ? window.__warpBoot.progress : null,
          env: window.__warpBoot ? window.__warpBoot.env : null,
        })`);
      } catch { continue; }  // 导航瞬间执行上下文销毁，跳过
      const d = JSON.parse(s);
      if (d.field && !fieldSeen) {
        fieldSeen = true; fieldAtMs = Date.now() - t0; fieldReady = d.ready;
        console.log(`  canvas 星场出现: +${fieldAtMs}ms  readyState=${d.ready}  url=${d.url}`);
        const shot = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.tmp/warp-tunnel.png', Buffer.from(shot.data, 'base64'));
      }
      if (d.field && d.p !== null) envSamples.push({ p: d.p, env: d.env });
      if (d.url.includes('galaxy') && fieldSeen && !d.field) { goneAtMs = Date.now() - t0; break; }
    }
    check(fieldSeen, '新页同步引导脚本插入了 canvas 透视星场（不等 JS bundle）');
    check(fieldSeen && fieldReady !== 'complete', `canvas 星场在 JS 加载完成前出现（readyState=${fieldReady}，早于首帧）`);
    // 5 秒必须全是动画：起步加速 → 中段满速平台 → 末段减速淡出，无静止等待。
    const early = envSamples.find((x) => x.p > 0.03 && x.p < 0.16);
    const cruise = envSamples.filter((x) => x.p >= 0.25 && x.p <= 0.65);
    const late = envSamples.find((x) => x.p > 0.82 && x.p < 0.98);
    check(early && early.env < 0.8, `起步是加速段（env=${early ? early.env.toFixed(2) : 'n/a'}）`);
    check(cruise.length >= 3 && cruise.every((x) => x.env === 1), `中段满速平台持续飞驰（${cruise.length} 次采样 env=1）`);
    check(late && late.env < 0.8, `末段是减速淡出段（env=${late ? late.env.toFixed(2) : 'n/a'}）`);
    console.log(`  canvas 星场存活 ${goneAtMs - fieldAtMs}ms（动画时长约 5 秒）`);
    check(goneAtMs - fieldAtMs >= 3500 && goneAtMs - fieldAtMs <= 6000, 'canvas 星场按 5 秒动画弧线自然收尾（非到点干等）');

    // 最终：canvas 移除、无残留
    await sleep(1200);
    const final = await ev(c, `JSON.stringify({
      url: location.pathname,
      field: !!document.getElementById('astroWarpField'),
      flag: sessionStorage.getItem('astroWarpIn'),
      nav: document.querySelector('.universe-nav')?.id || '',
    })`);
    const f = JSON.parse(final);
    console.log(`  最终: ${final}`);
    check(f.url.includes('galaxy'), '导航到银河系页');
    check(!f.field, 'canvas 星场最终清除、无残留');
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
    const flag = await ev(c, `sessionStorage.getItem('astroWarpIn')`);
    check(flag === '1', '首页卡片点击设置入场标记（走跃迁）');

    let fieldSeen = false;
    for (let i = 0; i < 80; i++) {
      await sleep(70);
      let s;
      try { s = await ev(c, `!!document.getElementById('astroWarpField')`); } catch { continue; }
      if (s) { fieldSeen = true; break; }
    }
    check(fieldSeen, '首页跳转同样铺 canvas 星场');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
