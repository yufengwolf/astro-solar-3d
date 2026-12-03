/**
 * 真实 Chrome CDP 验证「层级导航（↑↓）也有相机飞行衔接」。
 *
 * 用户核心诉求：回到分层页面后，银河系→太阳系不该是「星场放一会儿突然切页」，
 * 而应「慢慢飞向/放大太阳那个点再进入」；上浮反向同理。
 *
 * 验证点：
 *  A. 银河系页点层级下钻按钮 → warp 进入 fly 模式，相机持续移动（飞向太阳点）
 *  B. 导航条上浮按钮（↑）→ warp 进入 fly 模式，相机持续拉远（当前层级缩成点）
 *  C. 全程 t 单调、无 JS 异常、末帧切页正确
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

/** 采样一次飞行：返回 samples + 是否导航 */
async function sampleFlight(c, wantPage) {
  const samples = [];
  let navigated = false;
  const t0 = Date.now();
  for (let i = 0; i < 120; i++) {
    await sleep(60);
    let s;
    try {
      s = await ev(c, `JSON.stringify({
        url: location.pathname + location.search,
        warp: window.__astro?.state?.warp || null,
        warpFlying: window.__astro?.state?.warpFlying,
        cam: window.__astro?.state?.camera || null,
        target: window.__astro?.state?.target || null,
      })`);
    } catch { navigated = true; break; }
    const d = JSON.parse(s);
    if (d.url.includes(wantPage)) { navigated = true; break; }
    if (d.warpFlying && d.warp?.active) {
      samples.push({ t: d.warp.t, dir: d.warp.direction, cam: d.cam, target: d.target });
    }
  }
  return { samples, navigated, ms: Date.now() - t0 };
}

/** 累计相机位移 + 到 target 距离变化 */
function camStats(samples) {
  let move = 0;
  const cams = samples.map((x) => x.cam).filter(Boolean);
  for (let i = 1; i < cams.length; i++) {
    const a = cams[i - 1], b = cams[i];
    move += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const distOf = (s) => {
    if (!s.cam || !s.target) return null;
    return Math.hypot(s.cam[0] - s.target[0], s.cam[1] - s.target[1], s.cam[2] - s.target[2]);
  };
  const d0 = distOf(samples[0]), d1 = distOf(samples[samples.length - 1]);
  return { move, d0, d1 };
}

// ---------- A. 银河系 → 太阳系：层级下钻按钮带飞行 ----------
{
  console.log('\n=== A. 银河系 → 太阳系：层级导航栏下钻 ===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2600);

    // 点层级导航里的「太阳系」下钻链接（a[data-warp] href=solar.html）。
    // 注意 ↓ 按钮在银河系页是多子节点下拉，点它只展开菜单、不导航。
    const clicked = await ev(c, `(() => {
      const a = [...document.querySelectorAll('a[data-warp]')]
        .find((x) => (x.getAttribute('href') || '').includes('solar.html'));
      if (a) { a.click(); return a.getAttribute('href'); }
      return null;
    })()`);
    console.log(`  点击下钻链接: ${clicked}`);
    check(clicked, '找到并点击层级下钻链接（→太阳系）');

    const { samples, navigated } = await sampleFlight(c, 'solar.html');
    console.log(`  飞行采样 ${samples.length} 帧`);
    check(samples.length >= 5, `下钻飞行有足够采样（${samples.length} 帧）`);
    check(samples[0]?.dir === 1, `下钻方向 = +1（${samples[0]?.dir}）`);
    const ts = samples.map((x) => x.t);
    check(ts.every((v, i) => i === 0 || v >= ts[i - 1] - 1e-6), '下钻进度 t 单调递增');
    const st = camStats(samples);
    console.log(`  相机累计位移 ${st.move.toFixed(2)} 单位`);
    check(st.move > 0.5, `下钻相机持续飞向目标（位移 ${st.move.toFixed(2)}，非静止）`);
    check(navigated, '飞行末帧导航到太阳系页');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- B. 太阳系 → 银河系：层级上浮按钮带拉远飞行 ----------
{
  console.log('\n=== B. 太阳系 → 银河系：层级导航栏上浮 ===');
  const tab = await newTab(`${BASE}/solar.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2600);

    const clicked = await ev(c, `(() => {
      const btns = [...document.querySelectorAll('.un-btn')];
      const up = btns.find((b) => b.textContent.includes('↑'));
      if (up) { up.click(); return up.textContent.trim(); }
      return null;
    })()`);
    console.log(`  点击上浮按钮: ${clicked}`);
    check(clicked, '找到并点击层级上浮按钮（↑）');

    const { samples, navigated } = await sampleFlight(c, 'galaxy.html');
    console.log(`  飞行采样 ${samples.length} 帧`);
    check(samples.length >= 5, `上浮飞行有足够采样（${samples.length} 帧）`);
    check(samples[0]?.dir === -1, `上浮方向 = -1（${samples[0]?.dir}）`);
    const st = camStats(samples);
    console.log(`  相机累计位移 ${st.move.toFixed(2)}，到 target 距离 ${st.d0?.toFixed(2)} → ${st.d1?.toFixed(2)}`);
    check(st.move > 0.5, `上浮相机持续拉远（位移 ${st.move.toFixed(2)}，非静止）`);
    check(st.d1 > st.d0, `上浮让层级缩成点（相机距离 ${st.d0?.toFixed(1)} → ${st.d1?.toFixed(1)} 增大）`);
    check(navigated, '飞行末帧导航到银河系页');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

writeFileSync('.tmp/level-nav-warp-check.txt', `bad=${bad}\n`);
console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
