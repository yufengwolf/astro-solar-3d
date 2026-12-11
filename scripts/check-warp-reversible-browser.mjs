/**
 * 真实 Chrome CDP 验证「正反跃迁互为逆过程」。
 *
 * 用户诉求：本星系群→银河系 与 银河系→本星系群，跃迁动画应当完全倒放。
 * 验证 A→B 下钻后立刻 B→A 上浮时：
 *   1. 下钻记录了相机边轨迹（起点 / 终点位姿）；
 *   2. 下钻星场强度加速（0→满速）、相机距离缩小；
 *   3. 上浮星场强度减速（满速→0）、相机距离放大；
 *   4. 上浮拉远倍数钳制在 1.5~6 倍（2026-12-12 起）：严格取倒数会跨系统
 *      过冲到目标页取景距离的几十倍，切页时跳回像反复缩放。
 */
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:8123';
const CDP = 'http://127.0.0.1:9222';
// 默认验证银河系↔太阳系；可用环境变量换成本星系群↔银河系等任意相邻层级。
const START = process.env.WARP_START || 'galaxy.html?debug=1';
const DOWN = process.env.WARP_DOWN || 'solar.html';
const UP = process.env.WARP_UP || 'galaxy.html';
const keyOf = (u) => {
  const [file, qs = ''] = u.split('?');
  const node = new URLSearchParams(qs).get('node');
  return file + (node ? '?node=' + node : '');
};
mkdirSync('.tmp', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newTab = async (url) => (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
const closeTab = async (id) => { try { await fetch(`${CDP}/json/close/${id}`); } catch { /* ignore */ } };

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

const dist = (s) => (s.cam && s.target
  ? Math.hypot(s.cam[0] - s.target[0], s.cam[1] - s.target[1], s.cam[2] - s.target[2])
  : null);

async function sampleFlight(c, wantPage) {
  const samples = [];
  let navigated = false;
  for (let i = 0; i < 130; i++) {
    await sleep(55);
    let d;
    try {
      d = JSON.parse(await ev(c, `JSON.stringify({
        url: location.pathname + location.search,
        warp: window.__astro?.state?.warp || null,
        flying: window.__astro?.state?.warpFlying,
        cam: window.__astro?.state?.camera || null,
        target: window.__astro?.state?.target || null,
      })`));
    } catch { navigated = true; break; }
    if (d.url.includes(wantPage)) { navigated = true; break; }
    if (d.warp?.active && d.flying) samples.push(d);
  }
  return { samples, navigated };
}

const tab = await newTab(`${BASE}/${START}`);
let c;
try {
  c = await connect(tab.webSocketDebuggerUrl);
  await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
  // 等 3D 场景就绪再点：bundle 很大，早点击 activeWarp 尚未挂载会退化成立即跳转。
  for (let i = 0; i < 100; i++) {
    const ok = await ev(c, `!!(window.__astro?.state && document.querySelector('a[data-warp]'))`)
      .catch(() => false);
    if (ok) break;
    await sleep(150);
  }
  await sleep(500);

  // ---------- 下钻：银河系 → 太阳系 ----------
  console.log(`\n=== 下钻 ${START.split('?')[0]} → ${DOWN} ===`);
  const clicked = await ev(c, `(() => {
    const a = [...document.querySelectorAll('a[data-warp]')]
      .find((x) => (x.getAttribute('href') || '').includes('${DOWN}'));
    if (a) {
      a.href += (a.href.includes('?') ? '&' : '?') + 'debug=1';
      a.click();
      return a.href;
    }
    return null;
  })()`);
  check(clicked, `点击下钻链接（→${DOWN}）`);
  const down = await sampleFlight(c, DOWN.split('?')[0]);
  console.log(`  采样 ${down.samples.length} 帧 / 已导航 ${down.navigated}`);
  check(down.samples.length >= 8, `下钻飞行有足够采样（${down.samples.length}）`);
  check(down.samples.every((s) => s.warp.direction === 1), '下钻方向恒为 +1');
  const downStrength = down.samples.map((s) => s.warp.strength);
  check(downStrength[0] < downStrength[downStrength.length - 1],
    `下钻星场加速（${downStrength[0]} → ${downStrength[downStrength.length - 1]}）`);
  const downDist = down.samples.map(dist);
  check(downDist[0] > downDist[downDist.length - 1],
    `下钻相机飞近（${downDist[0]?.toFixed(2)} → ${downDist[downDist.length - 1]?.toFixed(2)}）`);
  check(down.navigated, `下钻末帧导航到 ${DOWN}`);

  const edges = JSON.parse(await ev(c, `sessionStorage.getItem('astroWarpEdges') || '[]'`));
  const edge = edges.find((e) => e.from === keyOf(START) && e.to === keyOf(DOWN));
  check(!!edge, `下钻记录了 ${keyOf(START)}→${keyOf(DOWN)} 的边轨迹`);
  const df = edge ? Math.hypot(
    edge.fromPose.pos[0] - edge.fromPose.target[0],
    edge.fromPose.pos[1] - edge.fromPose.target[1],
    edge.fromPose.pos[2] - edge.fromPose.target[2]) : 0;
  const dt = edge ? Math.hypot(
    edge.toPose.pos[0] - edge.toPose.target[0],
    edge.toPose.pos[1] - edge.toPose.target[1],
    edge.toPose.pos[2] - edge.toPose.target[2]) : 0;
  const ratio = df / dt;
  console.log(`  记录的下钻缩小倍数 = ${ratio.toFixed(2)}`);
  check(ratio > 1.05, '下钻确实是缩小（起点距离 > 终点距离）');

  // ---------- 上浮：太阳系 → 银河系（应倒放同一条轨迹） ----------
  console.log(`\n=== 上浮 ${DOWN} → ${UP}（倒放）===`);
  // 等目标页 3D 场景真正就绪：bundle 很大，早点击会退化为立即跳转。
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      ready = await ev(c, `!!(window.__astro?.state && document.querySelector('.un-btn'))`);
    } catch { ready = false; }
    if (ready) break;
    await sleep(150);
  }
  check(ready, '目标页 3D 场景已就绪');
  await sleep(600);
  const upClicked = await ev(c, `(() => {
    const b = [...document.querySelectorAll('.un-btn')].find((x) => x.textContent.includes('↑'));
    if (b) { b.click(); return b.textContent.trim(); }
    return null;
  })()`);
  check(upClicked, '点击上浮按钮（↑）');
  const up = await sampleFlight(c, UP.split('?')[0]);
  console.log(`  采样 ${up.samples.length} 帧 / 已导航 ${up.navigated}`);
  check(up.samples.length >= 8, `上浮飞行有足够采样（${up.samples.length}）`);
  check(up.samples.every((s) => s.warp.direction === -1), '上浮方向恒为 -1');
  const upStrength = up.samples.map((s) => s.warp.strength);
  check(upStrength[0] > upStrength[upStrength.length - 1],
    `上浮星场倒放减速（${upStrength[0]} → ${upStrength[upStrength.length - 1]}）`);
  const upDist = up.samples.map(dist);
  check(upDist[0] < upDist[upDist.length - 1],
    `上浮相机拉远（${upDist[0]?.toFixed(2)} → ${upDist[upDist.length - 1]?.toFixed(2)}）`);
  const upRatio = upDist[upDist.length - 1] / upDist[0];
  console.log(`  上浮放大倍数 = ${upRatio.toFixed(2)}（下钻缩小倍数 ${ratio.toFixed(2)}）`);
  check(upRatio >= 1.45 && upRatio <= 6.1,
    `上浮拉远倍数钳制在 1.5~6 倍、不过冲（实测 ${upRatio.toFixed(2)}，下钻倍数 ${ratio.toFixed(2)}）`);
  check(up.navigated, `上浮末帧导航到 ${UP}`);
  check(c.errors.length === 0,
    `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
} catch (e) {
  console.log(`  ERROR ${e.message}`);
  bad++;
} finally {
  c?.close();
  await closeTab(tab.id);
}

writeFileSync('.tmp/warp-reversible-check.txt', `bad=${bad}\n`);
console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
