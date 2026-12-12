/**
 * 全天星空「天球仪」端到端验证（真实 Chrome）。
 *
 * 断言：无运行时异常；HYG 8870 星点 + Stellarium 838 条星座连线全部进场；
 * 88 个星座名 + 更多恒星名标签已生成；球壳/边缘辉光/黄道环已渲染；
 * 球外天球仪拖拽转动/滚轮缩放不钻壳，背面标签剔除；取景范围下拉可切到球心视角，
 * 球心模式相机锁原点、拖拽转头、切回球外恢复；?view=inside 深链直达。
 */
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('  PASS', name, detail); }
  else { fail++; console.log('  FAIL', name, detail); }
};

const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = await new Promise((res, rej) => {
  const w = new WebSocket(tab.webSocketDebuggerUrl);
  w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
});
let seq = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') {
    errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'unknown');
  }
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id); pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq; pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.result?.subtype === 'error') throw new Error(r.result.description);
  return r.result?.value;
};
const evJSON = async (expression) => JSON.parse(await ev(`JSON.stringify(${expression})`));

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE}/cosmos.html?node=allsky&debug=1` });
  await new Promise(r => setTimeout(r, 5500));

  ok('无运行时异常', errors.length === 0, errors.join(' | ').slice(0, 300));
  const info = await evJSON(`(() => {
    const A = window.__astro;
    const faint = A?.scene?.getObjectByName('constellation:faint');
    const labels = [...document.querySelectorAll('#bodyLabels .bl-item.type-constellation')];
    return {
      hook: !!A,
      state: A?.state || null,
      faintPoints: faint?.geometry?.attributes?.position?.count ?? 0,
      totalConLabels: labels.length,
      visibleConLabels: labels.filter(e => e.style.display !== 'none').length,
      starLabels: document.querySelectorAll('#bodyLabels .bl-item[data-id^="starlabel:"]').length,
      visibleStarLabels: [...document.querySelectorAll('#bodyLabels .bl-item[data-id^="starlabel:"]')]
        .filter(e => e.style.display !== 'none').length,
      viewOptions: [...document.querySelectorAll('.dg select')].flatMap(s => [...s.options].map(o => o.text)),
      totalLabels: document.querySelectorAll('#bodyLabels .bl-item').length,
    };
  })()`);
  ok('调试钩子就绪', info.hook === true);
  ok('天球半径为 100', info.state?.celestial?.radius === 100, JSON.stringify(info.state?.celestial));
  ok('8870 颗肉眼星全部渲染', info.state?.celestial?.count === 8870 && info.faintPoints === 8870,
    `state=${info.state?.celestial?.count} points=${info.faintPoints}`);
  ok('838 条星座连线全部渲染', info.state?.celestial?.edges === 838 && info.state?.constellationLines === 838,
    `state=${info.state?.celestial?.edges} lines=${info.state?.constellationLines}`);
  ok('88 个星座名标签已生成', info.totalConLabels === 88, `实际 ${info.totalConLabels}`);
  ok('背面标签已剔除（可见 < 88）', info.visibleConLabels < 88 && info.visibleConLabels > 3,
    `可见 ${info.visibleConLabels}`);
  ok('亮星名字标签共存', info.totalLabels > info.totalConLabels, `total=${info.totalLabels}`);
  ok('每座星座标出更多恒星', info.starLabels >= 200 && info.visibleStarLabels > 20,
    `总 ${info.starLabels} / 可见 ${info.visibleStarLabels}`);
  ok('双视角下拉含两档', info.viewOptions.includes('天球仪（球外）') && info.viewOptions.includes('球心视角'),
    info.viewOptions.join(' / '));

  // 天球仪：球壳 / 边缘辉光 / 黄道环 / 球外相机
  const g = info.state?.globe;
  ok('天球仪模式启用', !!g, JSON.stringify(g));
  ok('不透明球壳已渲染（遮挡背面）', g?.shell === true);
  ok('边缘辉光已渲染', g?.rim === true);
  ok('黄道环已渲染', g?.eclipticSegments >= 120, `黄道段=${g?.eclipticSegments}`);
  const R = info.state?.celestial?.radius ?? 100;
  ok('相机站在球外', g?.camDist > R * 1.5 && g?.camDist < R * 6, `camDist=${g?.camDist}`);
  ok('相机不能钻进球壳', g?.minDistance >= R * 1.3, `minDistance=${g?.minDistance}`);

  // 拖拽 = 绕球心转相机（视觉上转动整球）：相机位置应改变，朝向仍锁球心。
  const camBefore = (await evJSON('window.__astro.state.camera'));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 720, y: 450, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 720 + i * 30, y: 450 - i * 12, button: 'left', buttons: 1 });
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 960, y: 354, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise(r => setTimeout(r, 900));
  const camAfter = (await evJSON('window.__astro.state.camera'));
  const camMoved = Math.hypot(camAfter[0] - camBefore[0], camAfter[1] - camBefore[1], camAfter[2] - camBefore[2]);
  ok('拖拽可转动整个球体', camMoved > 5, `相机位移 ${camMoved.toFixed(2)}`);
  const camDistAfter = Math.hypot(camAfter[0], camAfter[1], camAfter[2]);
  ok('转动后仍在球外、朝向球心', Math.abs(camDistAfter - g.camDist) < R * 0.3,
    `dist ${camDistAfter.toFixed(1)} vs ${g.camDist}`);

  // 滚轮缩放：拉近后相机距离变小，但不小于 minDistance。
  const distBefore = g.camDist;
  for (let i = 0; i < 5; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: -240 });
  }
  await new Promise(r => setTimeout(r, 900));
  const zoomed = await evJSON(`(() => { const c = window.__astro.state.camera;
    return { dist: Math.hypot(c[0],c[1],c[2]), min: window.__astro.state.globe.minDistance }; })()`);
  ok('滚轮可拉近球体', zoomed.dist < distBefore - 3, `dist ${distBefore} → ${zoomed.dist.toFixed(1)}`);
  ok('缩放不会钻进球壳', zoomed.dist >= zoomed.min - 0.5, `dist=${zoomed.dist.toFixed(1)} min=${zoomed.min}`);

  // ---------- 双视角：GUI 下拉切换 ----------
  const setView = async (keyword) => evJSON(`(() => {
    const s = [...document.querySelectorAll('.dg select')]
      .find(e => [...e.options].some(o => o.text.includes('${keyword}')));
    if (!s) return false;
    const opt = [...s.options].find(o => o.text.includes('${keyword}'));
    s.value = opt.value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const viewState = () => evJSON(`(() => { const s = window.__astro.state;
    return { mode: s.viewMode, fov: s.fov, dist: Math.hypot(...s.camera),
      targetLen: Math.hypot(...s.target), shell: s.globe?.shell }; })()`);

  ok('可在下拉中选球心视角', await setView('球心视角') === true);
  await new Promise(r => setTimeout(r, 900));
  const inside = await viewState();
  ok('切到球心视角', inside.mode === 'inside', JSON.stringify(inside));
  ok('球心视角相机锁在原点', inside.dist < 0.01, `dist=${inside.dist}`);
  ok('球心视角恢复宽视场', inside.fov === 65, `fov=${inside.fov}`);
  ok('球心视角隐藏球壳', inside.shell === false);
  ok('视线指向天球面', Math.abs(inside.targetLen - R) < R * 0.1, `targetLen=${inside.targetLen}`);

  const tBefore = (await evJSON('window.__astro.state.target'));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 720, y: 450, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 6; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 720 + i * 30, y: 450 + i * 8, button: 'left', buttons: 1 });
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: 498, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise(r => setTimeout(r, 800));
  const tAfter = (await evJSON('window.__astro.state.target'));
  const tMoved = Math.hypot(tAfter[0] - tBefore[0], tAfter[1] - tBefore[1], tAfter[2] - tBefore[2]);
  ok('球心视角拖拽可转头', tMoved > 5, `target 位移 ${tMoved.toFixed(2)}`);

  ok('可切回天球仪', await setView('天球仪') === true);
  await new Promise(r => setTimeout(r, 900));
  const back = await viewState();
  ok('切回球外模式', back.mode === 'globe' && back.shell === true, JSON.stringify(back));
  ok('切回球外恢复机位与视场', back.dist > R * 1.5 && back.fov === 45, `dist=${back.dist} fov=${back.fov}`);

  // ---------- ?view=inside 深链直达 ----------
  await send('Page.navigate', { url: `${BASE}/cosmos.html?node=allsky&view=inside&debug=1` });
  await new Promise(r => setTimeout(r, 5000));
  const deep = await viewState();
  ok('?view=inside 深链直达球心视角', deep.mode === 'inside' && deep.dist < 0.01, JSON.stringify(deep));
  ok('全程无运行时异常', errors.length === 0, errors.join(' | ').slice(0, 300));
} catch (e) {
  ok('检查流程完成', false, e.message);
} finally {
  try { await fetch(`${CDP}/json/close/${tab.id}`); } catch {}
  ws.close();
}
console.log(`结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
