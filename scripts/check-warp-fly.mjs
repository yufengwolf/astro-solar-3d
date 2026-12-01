/**
 * 真实 Chrome CDP 验证跨页下钻的**相机飞行过渡**（用户核心诉求：
 * 点银河系里的太阳系，镜头慢慢飞过去、全程可见，而非突然跳页）。
 *
 * 验证点：
 *  1. 银河系页点太阳系下钻 → warp 进入 fly 模式（flying=true，mode=fly）；
 *  2. 飞行全程 5 秒星场飞驰（strength 用 exitEnvelope：加速→满速保持到末帧）；
 *  3. 相机位置在飞行期间**持续移动**（从起点真实飞向太阳世界坐标，非静止）；
 *  4. 飞行进度 t 单调递增到 1，末帧导航到太阳系页；
 *  5. 新页加载完成、无残留遮罩、无 JS 异常。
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

// ---------- 测试：银河系 → 太阳系 飞行过渡 ----------
{
  console.log('=== 银河系点太阳系：相机飞行过渡实测 ===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(2800); // 等银河系 3D 场景与 warp 就绪

    // 记录起飞前相机位置（飞行起点参照）
    const before = JSON.parse(await ev(c, `JSON.stringify({
      cam: window.__astro?.state?.camera || null,
      warp: window.__astro?.state?.warp || null,
    })`));
    console.log(`  起飞前相机: ${JSON.stringify(before.cam)}  warp: ${JSON.stringify(before.warp)}`);
    check(before.cam, '银河系页相机状态可读（debug 钩子挂载）');

    // 点击菜单里太阳的「下钻」按钮（bn-go，对应 sun.childSystem=solar.html）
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

    // 飞行期间轮询采样：warp 状态 + 相机位置 + 进度
    await sleep(120);
    const flyStart = JSON.parse(await ev(c, `JSON.stringify({
      warp: window.__astro?.state?.warp || null,
      warpFlying: window.__astro?.state?.warpFlying,
      cam: window.__astro?.state?.camera || null,
      flag: sessionStorage.getItem('astroWarpIn'),
    })`));
    console.log(`  飞行起始: ${JSON.stringify(flyStart)}`);
    check(flyStart.warpFlying === true, '进入飞行过渡（warpFlying=true）');
    check(flyStart.warp && flyStart.warp.active === true, '飞行期间星场飞驰激活（warp.active=true）');
    check(flyStart.flag === '1', 'sessionStorage 入场标记已设置');

    // CDP 侧轮询：飞行全程采样 warp 包络 + 相机位置（存 Node，不随导航丢失）
    const flySamples = [];
    const t0 = Date.now();
    let navigated = false;
    for (let i = 0; i < 170; i++) {
      await sleep(70);
      let s;
      try {
        s = await ev(c, `JSON.stringify({
          url: location.pathname,
          warp: window.__astro?.state?.warp || null,
          warpFlying: window.__astro?.state?.warpFlying,
          cam: window.__astro?.state?.camera || null,
          target: window.__astro?.state?.target || null,
        })`);
      } catch { 
        // 导航瞬间执行上下文销毁，记录已导航
        navigated = true; break; 
      }
      const d = JSON.parse(s);
      // 旧页还在、飞行激活 → 记样本
      if (d.warpFlying && d.warp && d.warp.active && !d.url.includes('solar')) {
        flySamples.push({
          t: d.warp.t, s: d.warp.strength,
          cam: d.cam, at: Date.now() - t0,
        });
      }
      if (d.url.includes('solar')) { navigated = true; break; }
    }

    console.log(`  飞行采样 ${flySamples.length} 帧，时长 ${flySamples.length ? Math.round(flySamples[flySamples.length - 1].at - flySamples[0].at) : 0}ms`);
    check(flySamples.length >= 5, `飞行全程有足够采样（${flySamples.length} 帧）`);

    // 飞行进度 t 单调递增
    const ts = flySamples.map((x) => x.t);
    const monotonic = ts.every((v, i) => i === 0 || v >= ts[i - 1] - 1e-6);
    check(monotonic, `飞行进度 t 单调递增（${ts[0]?.toFixed(2)} → ${ts[ts.length - 1]?.toFixed(2)}）`);
    check(ts[ts.length - 1] >= 0.9, `飞行推进到接近末帧（末帧 t=${ts[ts.length - 1]?.toFixed(2)}）`);

    // 星场包络：加速段 <1 → 满速保持到末帧（exitEnvelope）
    const early = flySamples.find((x) => x.t > 0.03 && x.t < 0.16);
    const cruise = flySamples.filter((x) => x.t >= 0.3 && x.t <= 0.95);
    check(early && early.s < 0.8, `起步是加速段（strength=${early ? early.s.toFixed(2) : 'n/a'}）`);
    check(cruise.length >= 5 && cruise.every((x) => x.s === 1), `满速保持到末帧（${cruise.length} 帧 strength=1）`);

    // 相机在飞行期间持续移动（核心诉求：看到整个飞行过程）
    const camMoves = flySamples.filter((x) => x.cam).map((x) => x.cam);
    let totalMove = 0;
    for (let i = 1; i < camMoves.length; i++) {
      const a = camMoves[i - 1], b = camMoves[i];
      if (a && b) totalMove += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    console.log(`  相机飞行累计位移: ${totalMove.toFixed(3)} 场景单位`);
    check(totalMove > 0.5, `相机在飞行期间持续移动（累计 ${totalMove.toFixed(2)} 单位，非静止）`);

    // 末帧导航到太阳系页
    check(navigated, '飞行末帧导航到太阳系页');
    // 轮询等待新页静态遮罩淡出移除（首帧渲染 + 220ms 淡出 + 移除，链路约 1s+）
    let veilGone = false;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      try {
        const v = await ev(c, `!!document.getElementById('astroWarpVeil')`);
        if (!v) { veilGone = true; break; }
      } catch { /* 上下文切换中 */ }
    }
    const final = JSON.parse(await ev(c, `JSON.stringify({
      url: location.pathname,
      veil: !!document.getElementById('astroWarpVeil'),
      flag: sessionStorage.getItem('astroWarpIn'),
      nav: document.querySelector('.universe-nav')?.id || '',
    })`));
    console.log(`  最终: ${JSON.stringify(final)}`);
    check(final.url.includes('solar'), '导航到太阳系页');
    check(veilGone, '静态遮罩已淡出移除、无残留');
    check(final.flag === null, '跃迁标记已消费');
    check(final.nav === 'universeNav', '新页导航条已挂载（首帧完成）');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
