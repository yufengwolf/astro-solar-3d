/**
 * 真实 Chrome CDP 验证星际跃迁：
 *  1. 页内跃迁强度包络 0→峰→0，档位切换发生在峰值帧（tierIndex 在强度>0.9 时已变）；
 *  2. 峰值附近抓帧，确认光条着色器确实在渲染（uStrength>0、pass 生效）；
 *  3. 跨页跃迁：点层级下钻按钮，出场遮罩出现且 sessionStorage 标记被设置。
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
    const pending = new Map();
    const errors = [];
    let seq = 0;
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
        const txt = msg.params.entry.text || '';
        const url = msg.params.entry.url || '';
        if (/favicon\.ico/.test(txt + url)) return;   // 浏览器默认请求，与代码无关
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
const evaluate = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

let bad = 0;
const check = (cond, msg) => { if (!cond) { console.log(`  [FAIL] ${msg}`); bad++; } else console.log(`  [OK] ${msg}`); };

// ---------- 测试 1：页内档位跃迁 ----------
{
  console.log('=== 测试1：页内档位跃迁（galaxy 页 tier 0 → 2）===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(3000);

    const before = JSON.parse(await evaluate(c, `JSON.stringify(window.__astro.state)`));
    console.log(`  起始 tierIndex=${before.tierIndex}  warp=${JSON.stringify(before.warp)}`);
    check(before.warp && before.warp.active === false, '初始无跃迁、pass 关闭');

    // 触发跃迁到 tier 2，同时以 60ms 间隔采样包络（内部用 rAF 推进）
    await evaluate(c, `window.__samples = [];
      window.__astro.warpTo(2);
      (function sample(){
        const s = window.__astro.state;
        window.__samples.push({ t: s.warp.t, strength: s.warp.strength, active: s.warp.active, tier: s.tierIndex, at: performance.now() });
        if (s.warp.active) requestAnimationFrame(sample);
      })();`);

    let shotTaken = false;
    for (let i = 0; i < 100; i++) {
      await sleep(60);
      const s = JSON.parse(await evaluate(c, `JSON.stringify(window.__astro.state.warp)`));
      if (!shotTaken && s.strength > 0.75 && s.active) {
        const shot = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync('.tmp/warp-peak.png', Buffer.from(shot.data, 'base64'));
        shotTaken = true;
        console.log(`  峰值截图: strength=${s.strength} t=${s.t}`);
      }
      if (!s.active) break;
    }
    const samples = JSON.parse(await evaluate(c, `JSON.stringify(window.__samples)`));
    const peak = Math.max(...samples.map((s) => s.strength));
    // 找到档位由 0 变为 2 的那一帧，检查此刻的强度是否已在峰值平台（>=0.9）。
    const switchSample = samples.find((s) => s.tier === 2);
    const after = JSON.parse(await evaluate(c, `JSON.stringify(window.__astro.state)`));
    console.log(`  采样数=${samples.length}  最大强度=${peak}  切档帧=${JSON.stringify(switchSample)}`);
    console.log(`  结束时 tierIndex=${after.tierIndex}  warp=${JSON.stringify(after.warp)}`);
    check(peak > 0.85, '光条强度达到峰值（>0.85）');
    check(samples.some((s) => s.strength < 0.1) && samples[samples.length - 1].strength < 0.05, '强度回落到 0（包络完整）');
    // 5 秒必须全是动画：中段有满速平台，不是「一闪而过再干等」。
    const cruise = samples.filter((s) => s.t >= 0.25 && s.t <= 0.65);
    check(cruise.length >= 8 && cruise.every((s) => s.strength === 1), `中段满速平台持续飞驰（${cruise.length} 帧强度=1）`);
    const durMs = samples.length ? samples[samples.length - 1].at - samples[0].at : 0;
    check(durMs >= 4500, `整段动画走满约 5 秒（实测 ${Math.round(durMs)}ms）`);
    check(switchSample && switchSample.strength >= 0.9, '档位切换发生在满速帧（>=0.9）');
    check(after.tierIndex === 2, '最终落到目标档位 tier 2');
    check(after.warp.active === false, '跃迁结束后 pass 关闭');
    check(shotTaken, '抓到峰值帧截图');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- 测试 2：跨页跃迁出场（当前 3D 星场加速脉冲）----------
{
  console.log('=== 测试2：跨页跃迁（下钻触发当前 3D 星场加速脉冲）===');
  const tab = await newTab(`${BASE}/cosmos.html?node=localgroup&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(3000);

    // 点击下钻前星场隐藏；点击后 pulse 让当前 3D 星场可见飞行，并写下入场标记。
    // 用 setTimeout 兜底导航前采样（pulse 600ms 后才 location.href）。
    await evaluate(c, `window.__probe = () => ({
      warp: window.__astro.state.warp,
      flag: sessionStorage.getItem('astroWarpIn'),
    });`);
    const before = JSON.parse(await evaluate(c, `JSON.stringify(window.__probe())`));
    check(before.warp.active === false, '出场前星场静止');

    const clicked = await evaluate(c, `(() => {
      const item = document.querySelector('.un-dd-item');
      if (!item) return { ok:false, reason:'no dropdown item' };
      item.click();
      return { ok:true, text:item.textContent };
    })()`);
    console.log(`  下钻项: ${JSON.stringify(clicked)}`);
    check(clicked.ok, '找到并点击了层级下钻项');
    await sleep(120);
    const probe = JSON.parse(await evaluate(c, `JSON.stringify(window.__probe())`));
    console.log(`  点击后: ${JSON.stringify(probe)}`);
    check(probe.warp.active === true, '出场时当前 3D 星场加速（pulse 激活）');
    check(probe.flag === '1', 'sessionStorage 入场标记已设置');
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
