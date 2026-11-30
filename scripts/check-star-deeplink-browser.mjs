/**
 * 真实 Chrome CDP 验证：星座锚点星单星深链 + 天球拖拽方向 / 惯性。
 *
 * 前置：dist 已构建、_serve.mjs 在 8123、Chrome 带 --remote-debugging-port=9222。
 * 检查三件事：
 *   1) ?body=hip_<HIP> 在星座页落地时，相机仍锁球心、视线正对该星、信息卡展开；
 *   2) go.html?body=hip_<HIP> 能反查公开清单跳到正确星座页；
 *   3) 拖拽是「抓住天空」：向右拖 theta 增、向下拖 phi 减，且松手有惯性。
 */
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:8123';
const CDP = 'http://127.0.0.1:9222';
mkdirSync('.tmp', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newTab = async (url) => (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
const closeTab = async (id) => { try { await fetch(`${CDP}/json/close/${id}`); } catch { /* 已关闭 */ } };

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
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text);
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        const entry = msg.params.entry;
        // Chrome 会自动请求 /favicon.ico，站点本来就没这个文件，与功能无关。
        if (!/favicon\.ico/i.test(entry.url ?? entry.text ?? '')) errors.push(entry.text);
      }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const api = { send, errors, close: () => ws.close() };
  });
}

const state = async (c) => {
  const r = await c.send('Runtime.evaluate', {
    expression: 'JSON.stringify(window.__astro?.state ?? {})', returnByValue: true,
  });
  return JSON.parse(r.result.value ?? '{}');
};
const normAngle = (d) => Math.atan2(Math.sin(d), Math.cos(d));
const thetaOf = (t) => Math.atan2(t[0], t[2]);
const phiOf = (t) => Math.acos(Math.max(-1, Math.min(1, t[1] / Math.hypot(...t))));

let bad = 0;
const fail = (m) => { console.log('  [!] ' + m); bad++; };

// ---------- 1) 单星深链落地 ----------
{
  const tab = await newTab(`${BASE}/cosmos.html?node=sco&body=hip_80763&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(3500);
    const s = await state(c);
    const star = (s.celestialDirections ?? []).find((x) => x.id === 'hip_80763');
    console.log('=== 单星深链 ?body=hip_80763（心宿二）===');
    console.log(`  selected=${s.selected} camera=${JSON.stringify(s.camera)} target=${JSON.stringify(s.target)}`);
    if (s.selected !== 'hip_80763') fail(`选中天体应为 hip_80763，实际 ${s.selected}`);
    if (!s.camera?.every((v) => Math.abs(v) < 0.001)) fail('相机被移出球心');
    if (!star) fail('目标星未渲染到 celestialDirections');
    else {
      const dot = (s.target[0] * star.pos[0] + s.target[1] * star.pos[1] + s.target[2] * star.pos[2])
        / (Math.hypot(...s.target) * Math.hypot(...star.pos));
      console.log(`  视线与心宿二方向点积=${dot.toFixed(6)}`);
      if (!(dot > 0.999)) fail(`视线未对准目标星（dot=${dot}）`);
    }
    const info = await c.send('Runtime.evaluate', {
      expression: "document.querySelector('.planet-info-content')?.innerText ?? ''", returnByValue: true,
    });
    const text = info.result.value ?? '';
    if (!text.includes('心宿二')) fail('信息卡未展开目标星');
    if (c.errors.length) fail(`JS 异常: ${c.errors.slice(0, 3).join(' | ')}`);
    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync('.tmp/star-deeplink.png', Buffer.from(shot.data, 'base64'));
  } catch (e) { fail(`深链页异常: ${e.message}`); }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- 2) go.html 反查裸 ID ----------
{
  const tab = await newTab(`${BASE}/go.html?body=hip_80763`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Page.enable');
    await sleep(1500);
    const r = await c.send('Runtime.evaluate', {
      expression: 'location.pathname + location.search', returnByValue: true,
    });
    const href = r.result.value ?? '';
    console.log('=== go.html 裸 ID 跳转 ===');
    console.log(`  落地: ${href}`);
    if (!href.includes('cosmos.html') || !href.includes('body=hip_80763')) {
      fail(`裸 ID 未跳到星座页: ${href}`);
    }
  } catch (e) { fail(`go.html 异常: ${e.message}`); }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- 3) 拖拽方向 + 惯性 ----------
{
  const tab = await newTab(`${BASE}/cosmos.html?node=sco&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(3000);
    const before = await state(c);
    const drag = async (x0, y0, x1, y1) => {
      await c.send('Input.dispatchMouseEvent', {
        type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1,
      });
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        await c.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: x0 + (x1 - x0) * i / steps,
          y: y0 + (y1 - y0) * i / steps,
          button: 'left', buttons: 1,
        });
      }
      await c.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1,
      });
    };

    console.log('=== 天球拖拽 ===');
    await drag(400, 300, 520, 300);          // 向右拖
    const afterRight = await state(c);
    const dTheta = normAngle(thetaOf(afterRight.target) - thetaOf(before.target));
    console.log(`  向右拖 120px: Δtheta=${dTheta.toFixed(4)} rad（应为正 = 天空跟手向右）`);
    if (!(dTheta > 0)) fail(`向右拖方向反了: Δtheta=${dTheta}`);

    const beforeDown = await state(c);
    await drag(400, 300, 400, 420);          // 向下拖
    const afterDown = await state(c);
    const dPhi = phiOf(afterDown.target) - phiOf(beforeDown.target);
    console.log(`  向下拖 120px: Δphi=${dPhi.toFixed(4)} rad（应为负 = 天空跟手向下）`);
    if (!(dPhi < 0)) fail(`向下拖方向反了: Δphi=${dPhi}`);

    await sleep(600);
    const afterInertia = await state(c);
    const drift = Math.abs(thetaOf(afterInertia.target) - thetaOf(afterDown.target))
      + Math.abs(phiOf(afterInertia.target) - phiOf(afterDown.target));
    console.log(`  松手后 600ms 惯性位移=${drift.toFixed(4)} rad`);
    if (!(drift > 0)) fail('松手后没有惯性（与其他页面 damping 手感不一致）');

    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync('.tmp/star-drag.png', Buffer.from(shot.data, 'base64'));
    if (c.errors.length) fail(`JS 异常: ${c.errors.slice(0, 3).join(' | ')}`);
  } catch (e) { fail(`拖拽页异常: ${e.message}`); }
  finally { c?.close(); await closeTab(tab.id); }
}

console.log(bad ? `浏览器验证失败 ${bad} 项` : '浏览器验证通过：单星深链 2 项 + 拖拽方向/惯性 3 项');
process.exit(bad ? 1 : 0);
