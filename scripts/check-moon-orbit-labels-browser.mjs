/**
 * 卫星轨道线 / 俯视分组视图 / 标签 LOD 与引线验证（真实 Chrome CDP）。
 * 覆盖 A-D 四项：
 *   A. 四颗巨行星的每颗卫星都有可见轨道线（按群透明度，不再只画内卫星）；
 *   B. ?view= 切换到俯视机位，相机方向接近 TOP_VIEW 且 frameTo 存在；
 *   C. 全景档占屏过小的卫星不再挂名字，聚焦后名字重新出现；
 *   D. 每条可见引线终点都落在对应天体的真实屏幕点附近（不再是水平短线）。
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
  await send('Runtime.enable');
  await send('Page.enable');
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 6500));
  return { tab, ws, send, errors };
}

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};

const EVAL_LINES = `(() => {
  const st = window.__astro?.state;
  if (!st) return JSON.stringify({ noState: true });
  let lines = 0;
  window.__astro.scene.traverse((o) => { if (o.isLineLoop) lines++; });
  return JSON.stringify({ lines, bodies: Object.keys(st.orbitPositions).length });
})()`;

const EVAL_VISIBLE_LINES = `(() => {
  let total = 0, visible = 0;
  window.__astro.scene.traverse((o) => {
    if (!o.isLineLoop) return;
    total++;
    if (o.visible) visible++;
  });
  return JSON.stringify({ total, visible });
})()`;

const EVAL_CAMERA = `(() => {
  const st = window.__astro.state;
  const c = st.camera, t = st.target;
  const v = [c[0]-t[0], c[1]-t[1], c[2]-t[2]];
  const l = Math.hypot(...v) || 1;
  return JSON.stringify({ dir: v.map(x => x/l), dist: l, target: t,
    selected: st.selected, following: st.following });
})()`;

const EVAL_LABELS = `(() => {
  const st = window.__astro.state;
  const W = innerWidth, H = innerHeight;
  const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x/l); };
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const fwd = norm(st.target.map((x,i) => x-st.camera[i]));
  const right = norm(cross(fwd,[0,1,0]));
  const up = cross(right,fwd);
  const th = Math.tan(45*Math.PI/360);
  const pts = Object.values(st.orbitPositions).map(p => {
    const rel = p.map((x,i) => x-st.camera[i]);
    const z = dot(rel,fwd); if (z<=0) return null;
    return { x:(dot(rel,right)/(z*th*(W/H))*0.5+0.5)*W,
             y:(-dot(rel,up)/(z*th)*0.5+0.5)*H };
  }).filter(Boolean);
  const rows = [];
  for (const el of document.querySelectorAll('#bodyLabels .bl-item')) {
    if (el.style.display === 'none') continue;
    const line = document.querySelectorAll('#bodyLabelLeads .bl-lead')[[...document.querySelectorAll('#bodyLabels .bl-item')].indexOf(el)];
    if (!line || line.style.display === 'none') { rows.push({ noLead: true }); continue; }
    const x2 = Math.round(parseFloat(line.getAttribute('x2')));
    const y2 = Math.round(parseFloat(line.getAttribute('y2')));
    let best = Infinity;
    for (const p of pts) best = Math.min(best, Math.hypot(p.x-x2, p.y-y2));
    rows.push({ gap: Math.round(best) });
  }
  return JSON.stringify({ visible: rows.length, noLead: rows.filter(r=>r.noLead).length,
    maxGap: rows.length ? Math.max(...rows.map(r=>r.gap||0)) : 0,
    selected: st.selected, following: st.following, camera: st.camera, target: st.target });
})()`;

// A. 轨道线
console.log('=== A. 新增卫星轨道线 ===');
for (const [page, minBodies] of [['jupiter', 110], ['saturn', 280], ['uranus', 25], ['neptune', 14]]) {
  const tab = await openTab(`${BASE}/${page}.html?debug=1`);
  const r = await tab.send('Runtime.evaluate', { expression: EVAL_LINES, returnByValue: true });
  const d = JSON.parse(r.result.value || '{}');
  check(`${page} 每个绕转天体都有轨道线`, !d.noState && d.lines >= d.bodies - 1 && d.bodies >= minBodies,
    JSON.stringify(d));
  check(`${page} 无 JS 异常`, tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}

// B. 俯视机位（每颗巨行星各测一个群组分视图）
console.log('\n=== B. 俯视 / 群组分视图 ===');
const EXPECT = [0.05, 1, 0.12];
const normExp = EXPECT.map(x => x / Math.hypot(...EXPECT));
for (const [page, view, wantLines] of [
  ['jupiter', 'retro', 88], ['saturn', 'norse', 36],
  ['uranus', 'irregular', 1], ['neptune', 'retro', 1],
]) {
  const tab = await openTab(`${BASE}/${page}.html?view=${view}&debug=1`);
  const r = await tab.send('Runtime.evaluate', { expression: EVAL_CAMERA, returnByValue: true });
  const d = JSON.parse(r.result.value || '{}');
  const angle = d.dir ? Math.acos(Math.min(1, Math.max(-1, dot(d.dir, normExp)))) * 180 / Math.PI : 999;
  check(`${page} ?view=${view} 相机落在俯视机位`, angle < 2, `angle=${angle.toFixed(2)}° ${JSON.stringify(d)}`);
  check(`${page} ?view=${view} 相机距离有限`, Number.isFinite(d.dist) && d.dist > 0, String(d.dist));
  const lr = await tab.send('Runtime.evaluate', { expression: EVAL_VISIBLE_LINES, returnByValue: true });
  const lines = JSON.parse(lr.result.value || '{}');
  check(`${page} ?view=${view} 只显示该群轨道线`, lines.visible === wantLines,
    `want=${wantLines} ${JSON.stringify(lines)}`);
  check(`${page} ?view=${view} 无 JS 异常`, tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}
function dot(a, b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }

// C + D. 标签 LOD 与引线
console.log('\n=== C+D. 标签 LOD / 引线 ===');
for (const [page, focus] of [['saturn', 'saturn'], ['jupiter', 'jupiter']]) {
  const tab = await openTab(`${BASE}/${page}.html?view=all&debug=1`);
  const wide = JSON.parse((await tab.send('Runtime.evaluate', { expression: EVAL_LABELS, returnByValue: true })).result.value || '{}');
  check(`${page} 全景档收起过小卫星名字`, wide.visible <= 12, JSON.stringify(wide));
  check(`${page} 全景档引线都指向天体`, wide.noLead === 0 && wide.maxGap <= 14, JSON.stringify(wide));

  await tab.send('Runtime.evaluate', { expression: `window.__astro.selectBody('${focus}')`, returnByValue: true });
  await new Promise(r => setTimeout(r, 4500));
  const near = JSON.parse((await tab.send('Runtime.evaluate', { expression: EVAL_LABELS, returnByValue: true })).result.value || '{}');
  check(`${page} 聚焦 ${focus} 后名字恢复`, near.visible > wide.visible,
    `${wide.visible} → ${near.visible} ${JSON.stringify(near)}`);
  check(`${page} 聚焦后引线仍指向天体`, near.noLead === 0 && near.maxGap <= 14, JSON.stringify(near));
  check(`${page} 无 JS 异常`, tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
