/**
 * 轨道参考面浏览器验证（真实 Chrome CDP）：静态断言之外，再核对实际渲染矩阵。
 *  A. 土星环面相对黄道面倾斜 ≈26.73°；
 *  B. 核心规则卫星轨道线与环面夹角 ≈ 其 inc（<2°）；
 *  C. 不规则卫星（土卫八/九）保持黄道面参考，与环面明显不共面；
 *  D. 木星/天王星规则卫星与各自赤道面共面；
 *  E. 卫星本体世界坐标仍落在其轨道面上（整组倾斜，轨道线没和位置脱节）。
 */
const CDP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:8123';

async function openTab(url) {
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(tab.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  const pending = new Map(); let seq = 0;
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
  });
  const errors = [];
  await send('Runtime.enable'); await send('Page.enable');
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 6000));
  return { tab, ws, send, errors };
}

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};
const evalJSON = async (tab, expression) => {
  const r = await tab.send('Runtime.evaluate', { expression, returnByValue: true });
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v && typeof v === 'object' ? v : {};
};

// 用 matrixWorld 左上 3x3 变换方向，避免依赖页面里的 THREE 全局变量
const EVAL = `(() => {
  const scene = window.__astro?.scene, st = window.__astro?.state;
  if (!scene || !st) return JSON.stringify({ noScene: true });
  scene.updateMatrixWorld(true);
  const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x/l); };
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const dir = (obj, v) => { const e = obj.matrixWorld.elements; return norm([
    e[0]*v[0]+e[4]*v[1]+e[8]*v[2],
    e[1]*v[0]+e[5]*v[1]+e[9]*v[2],
    e[2]*v[0]+e[6]*v[1]+e[10]*v[2]]);
  };
  const angle = (a,b) => Math.acos(Math.min(1, Math.max(-1, Math.abs(dot(a,b))))) * 180 / Math.PI;
  const bodyNormal = {}; const lines = [];
  let ringNormal = null;
  scene.traverse(o => {
    const id = o.userData && o.userData.bodyId;
    if (o.isMesh && o.geometry?.type === 'RingGeometry' && id) ringNormal = dir(o, [0,0,1]);
    if (!o.isLineLoop || !id) return;
    const n = dir(o, [0,0,1]); // EllipseCurve 在局部 XY 面，+Z 即面法线（符号无关）
    const p = st.orbitPositions[id];
    const center = st.orbitPositions[window.__astro.state.selected] || [0,0,0];
    bodyNormal[id] = n;
    if (p) {
      const rel = [p[0], p[1], p[2]];
      const d = Math.abs(dot(n, norm(rel)));
      lines.push({ id, a: o.geometry.boundingSphere?.radius || 1,
        planeOffset: d, gap: d / (Math.hypot(...rel) || 1) });
    }
  });
  return JSON.stringify({ ringNormal, bodyNormal, lines,
    ringTilt: ringNormal ? Math.acos(Math.max(-1, Math.min(1, ringNormal[1]))) * 180/Math.PI : null,
    selected: st.selected, bodies: st.orbitPositions ? Object.keys(st.orbitPositions).length : 0 });
})()`;

const angleOf = (d, id, normal) => {
  const n = d.bodyNormal?.[id];
  return n ? Math.acos(Math.min(1, Math.max(-1, Math.abs(
    n[0]*normal[0]+n[1]*normal[1]+n[2]*normal[2])))) * 180 / Math.PI : null;
};

const SATURN_INC = { mimas: 1.566, enceladus: 0.009, tethys: 1.09, dione: 0.028,
  rhea: 0.35, titan: 0.33, hyperion: 0.43, telesto: 1.19, calypso: 1.56, helene: 0.21,
  prometheus: 0.008, pandora: 0.05, janus: 0.163, epimetheus: 0.335 };

console.log('=== A-C. 土星环面 / 规则卫星 / 不规则卫星 ===');
{
  const tab = await openTab(`${BASE}/saturn.html?debug=1&view=all`);
  const d = await evalJSON(tab, EVAL);
  check('页面状态可读', !d.noScene && d.bodies > 250, JSON.stringify({ noScene: d.noScene, bodies: d.bodies }));
  check('土星环面相对黄道面倾斜 ≈26.73°', d.ringTilt != null && Math.abs(d.ringTilt - 26.73) < 0.6,
    `ringTilt=${d.ringTilt}`);
  const ring = d.ringNormal || [];
  let worst = 0, worstId = '';
  for (const [id, inc] of Object.entries(SATURN_INC)) {
    const a = angleOf(d, id, ring);
    if (a == null) { check(`${id} 轨道线存在`, false, 'missing'); continue; }
    if (a > worst) { worst = a; worstId = id; }
    check(`${id} 轨道面与环面夹角 ≈inc ${inc}°`, Math.abs(a - inc) < 0.8, `angle=${a.toFixed(3)}°`);
  }
  console.log(`  最大偏差：${worstId} ${worst.toFixed(3)}°`);
  for (const id of ['iapetus', 'phoebe']) {
    const a = angleOf(d, id, ring);
    check(`${id} 不规则卫星与环面不共面（黄道面参考）`, a != null && a > 15, `angle=${a?.toFixed(2)}°`);
  }
  const bad = (d.lines || []).filter(l => l.gap > 0.03);
  check('所有卫星本体仍落在其轨道面上', (d.lines || []).length > 250 && bad.length === 0,
    `偏移异常 ${bad.length} 颗: ${JSON.stringify(bad.slice(0, 3))}`);
  check('土星页无 JS 异常', tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}

console.log('\n=== D. 木星 / 天王星规则卫星 ===');
for (const [page, center, incMap] of [
  ['jupiter', 3.13, { io: 0.05, europa: 0.47, ganymede: 0.2, callisto: 0.192, metis: 0.06, thebe: 1.076 }],
  ['uranus', 97.77, { miranda: 4.34, ariel: 0.04, umbriel: 0.13, titania: 0.08, oberon: 0.07, cordelia: 0.2 }],
]) {
  const tab = await openTab(`${BASE}/${page}.html?debug=1&view=all`);
  const d = await evalJSON(tab, EVAL);
  // 赤道面法线 = Rz(轴倾角)·+Y
  const t = center * Math.PI / 180;
  const eqN = [-Math.sin(t), Math.cos(t), 0];
  for (const [id, inc] of Object.entries(incMap)) {
    const a = angleOf(d, id, eqN);
    check(`${page}/${id} 轨道面与赤道面夹角 ≈inc ${inc}°`, a != null && Math.abs(a - inc) < 0.8,
      `angle=${a?.toFixed(3)}°`);
  }
  const bad = (d.lines || []).filter(l => l.gap > 0.03);
  check(`${page} 卫星本体在轨道面上`, (d.lines || []).length > 10 && bad.length === 0,
    `偏移异常 ${bad.length}`);
  check(`${page} 无 JS 异常`, tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
