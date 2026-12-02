/**
 * 真实 Chrome CDP 验证 #164 取景预设与连续缩放导航：
 *  1. 初始取景帧链存在、初始位姿正确
 *  2. 滚轮连续缩放：距离单调变化、帧间 target 无跳变
 *  3. 点击聚焦：地球→火星先经过太阳系全景中转（warp.flying 期间相机真实移动）
 *  4. 层级导航 step(±1)
 *  5. LOD：拉远后轨道线/行星隐藏
 *  6. ?frame= 深链直接指定初始取景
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
const evaluate = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + JSON.stringify(r.result));
  return r.result.value;
};

let bad = 0;
const check = (cond, msg) => { if (!cond) { console.log(`  [FAIL] ${msg}`); bad++; } else console.log(`  [OK] ${msg}`); };

console.log('=== #164 取景导航浏览器验证 ===');
const tab = await newTab(`${BASE}/unified.html`);
let c;
try {
  c = await connect(tab.webSocketDebuggerUrl);
  await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
  await sleep(4000);

  check(c.errors.length === 0, `无 JS 错误（${c.errors.length} 个）`);
  if (c.errors.length) for (const e of c.errors) console.log(`    ${e}`);

  // 1. 取景帧链
  const frames = await evaluate(c, `window.__unified.frames.map(f => ({id:f.id,d:f.distance}))`);
  check(frames.length >= 8, `取景帧链 ${frames.length} 帧`);
  check(frames[0].id === 'earth-closeup' && frames.at(-1).id === 'universe',
    `帧链 ${frames[0].id} → ${frames.at(-1).id}`);
  let inc = true;
  for (let i = 1; i < frames.length; i++) if (!(frames[i].d > frames[i - 1].d)) inc = false;
  check(inc, '帧链距离严格递增');

  // 2. 近裁剪面必须小于最小特写距离，否则太阳系天体全被裁掉
  const clip = await evaluate(c, `
    ({ near: window.__unified.camera.near, far: window.__unified.camera.far })
  `);
  check(clip.near < 0.01, `近裁剪面 ${clip.near} < 最小特写距离 0.135`);
  check(clip.far > 60000, `远裁剪面 ${clip.far} 覆盖可观测宇宙`);

  // 2b. 初始位姿
  const v0 = await evaluate(c, `window.__unified.viewState`);
  check(v0.frameId === 'solar-system', `初始取景 = ${v0.frameId}`);
  check(Math.abs(v0.distance - v0.cameraDistance) < 0.01,
    `取景距离与相机距离一致 ${v0.distance.toFixed(3)} / ${v0.cameraDistance.toFixed(3)}`);

  // 3. 滚轮连续缩放（派发真实 wheel 事件）
  const wheeled = await evaluate(c, `
    (() => {
      const canvas = document.querySelector('canvas');
      const before = window.__unified.viewState;
      for (let i = 0; i < 6; i++) {
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      }
      const after = window.__unified.viewState;
      return { before, after };
    })()
  `);
  check(wheeled.after.distance > wheeled.before.distance,
    `滚轮外缩距离增大 ${wheeled.before.distance.toFixed(3)} → ${wheeled.after.distance.toFixed(3)}`);
  check(Math.abs(wheeled.after.distance - wheeled.after.cameraDistance) < 0.01,
    '缩放后取景距离与相机距离仍一致');

  // 4. 连续缩放穿越多帧：从太阳系一路外缩到银河系
  const zoomFar = await evaluate(c, `
    (() => {
      const canvas = document.querySelector('canvas');
      for (let i = 0; i < 30; i++) {
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      }
      return window.__unified.viewState;
    })()
  `);
  check(zoomFar.distance > frames[5].d, `30 格外缩进入银河系尺度 ${zoomFar.distance.toFixed(1)}`);
  check(!zoomFar.lod.orbitLines && !zoomFar.lod.planetBodies, '拉远后轨道线与行星已隐藏（LOD）');

  // 5. 连续缩放回来：target 不跳变
  const zoomBack = await evaluate(c, `
    (() => {
      const canvas = document.querySelector('canvas');
      let maxJump = 0, prev = window.__unified.viewState.target;
      for (let i = 0; i < 40; i++) {
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
        const t = window.__unified.viewState.target;
        const jump = Math.hypot(t[0]-prev[0], t[1]-prev[1], t[2]-prev[2]);
        if (jump > maxJump) maxJump = jump;
        prev = t;
      }
      return { maxJump, state: window.__unified.viewState };
    })()
  `);
  check(zoomBack.maxJump < 5, `连续内缩 target 最大单步跳变 ${zoomBack.maxJump.toFixed(3)} 场景单位`);

  // 6. 层级导航：先回到中间帧（太阳系），再 step(-1) 上浮到行星际
  await evaluate(c, `window.__unified.goToFrame('solar-system')`);
  await sleep(3200);
  const stepped = await evaluate(c, `
    (() => {
      const before = window.__unified.viewState.frameId;
      const ok1 = window.__unified.step(-1);
      return { before, ok1 };
    })()
  `);
  check(stepped.before === 'solar-system', `导航起点 = ${stepped.before}`);
  check(stepped.ok1 === true, 'step(-1) 层级导航已触发');

  // 7. 等待上浮飞行落定，检查取景帧变化
  await sleep(3200);
  const afterStep = await evaluate(c, `window.__unified.viewState`);
  check(afterStep.frameId === 'planetary' || Math.abs(afterStep.distance - frames[1].d) < 0.2,
    `层级导航落定到行星际 ${afterStep.frameId}（距离 ${afterStep.distance.toFixed(3)}）`);

  // 8. 点击聚焦：地球→火星先经过太阳系中转（用 focusOn 直接触发）
  await evaluate(c, `window.__unified.goToFrame('earth-closeup')`);
  await sleep(3400);
  const atEarth = await evaluate(c, `window.__unified.viewState`);
  check(atEarth.frameId === 'earth-closeup', `飞到地球特写 ${atEarth.frameId}`);

  // 触发地球→火星，立即抓飞行状态（第一段应是太阳系全景中转）
  const flight = await evaluate(c, `
    (() => {
      const ok = window.__unified.focusOn('mars');
      return {
        ok,
        flying: window.__unified.warp.flying,
        direction: window.__unified.warp.state.direction,
        distance: window.__unified.viewState.distance,
      };
    })()
  `);
  check(flight.ok && flight.flying, `focusOn('mars') 触发飞行（flying=${flight.flying}）`);
  // 第一段是从地球特写退回太阳系全景 = 视野变大 = -1（上浮缩小），
  // 第二段从太阳系飞向火星特写才是 +1（下钻放大）。
  check(flight.direction === -1, `第一段中转方向 = -1 上浮缩小（${flight.direction}）`);

  // 飞行中途抓拍：相机应已在移动（远离地球特写距离）
  await sleep(1800);
  const midFlight = await evaluate(c, `window.__unified.viewState.cameraDistance`);
  check(midFlight > atEarth.distance * 2,
    `飞行中途相机已拉远 ${atEarth.distance.toFixed(3)} → ${midFlight.toFixed(3)}（先回太阳系视角）`);

  // 等待两段飞行（中转 + 火星特写）落定
  await sleep(4200);
  const atMars = await evaluate(c, `
    (() => {
      const st = window.__unified.viewState;
      const node = window.__unified.nodes.get('mars');
      const p = new (window.__unified.camera.position.constructor)();
      node.anchor.getWorldPosition(p);
      return {
        state: st,
        targetGap: Math.hypot(st.target[0]-p.x, st.target[1]-p.y, st.target[2]-p.z),
      };
    })()
  `);
  check(atMars.state.frameId === 'body:mars', `最终聚焦火星 ${atMars.state.frameId}`);
  check(atMars.state.distance < frames[2].d, `火星特写距离 ${atMars.state.distance.toFixed(4)} < 太阳系全景`);
  check(atMars.targetGap < 0.01, `相机 target 跟随火星（偏差 ${atMars.targetGap.toFixed(6)}）`);

  // 8b. 关键回归断言：轨道天体必须真的在轨道上（不能堆在原点）
  const orbits = await evaluate(c, `
    (() => {
      const u = window.__unified;
      const V = u.camera.position.constructor;
      const read = (id) => { const v = new V(); u.nodes.get(id).anchor.getWorldPosition(v); return Math.hypot(v.x,v.y,v.z); };
      return { earth: read('earth'), mars: read('mars'), neptune: read('neptune') };
    })()
  `);
  check(orbits.earth > 0.1 && orbits.earth < 0.3,
    `地球在轨道上（距原点 ${orbits.earth.toFixed(3)} ≈ 0.2）`);
  check(orbits.mars > 0.2 && orbits.mars < 0.4,
    `火星在轨道上（距原点 ${orbits.mars.toFixed(3)} ≈ 0.305）`);
  check(orbits.neptune > 5 && orbits.neptune < 7,
    `海王星在轨道上（距原点 ${orbits.neptune.toFixed(3)} ≈ 6）`);

  // 9. 截图
  const screenshot = await c.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('.tmp/view-nav-check.png', Buffer.from(screenshot.data, 'base64'));
  console.log('  [OK] 截图已保存 .tmp/view-nav-check.png');

  await closeTab(tab.id);
  const tab2 = await newTab(`${BASE}/unified.html?frame=earth-closeup`);
  const c2 = await connect(tab2.webSocketDebuggerUrl);
  await c2.send('Runtime.enable'); await c2.send('Page.enable');
  await sleep(3500);
  const deep = await evaluate(c2, `window.__unified.viewState`);
  check(deep.frameId === 'earth-closeup', `?frame= 深链初始取景 = ${deep.frameId}`);
  check(deep.lod.planetBodies && deep.lod.orbitLines, '地球特写档 LOD 显示行星与轨道线');
  c2.close();
  await closeTab(tab2.id);

} catch (e) {
  console.log(`  [ERROR] ${e.message}`);
  bad++;
} finally {
  if (c) c.close();
}

console.log(`\n=== 结果：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
if (bad > 0) process.exit(1);
