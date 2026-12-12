/**
 * 卫星轨道线 / 分组视图 / 名字贴体与引线验证（真实 Chrome CDP）。
 * 覆盖 A-E 五项：
 *   A. 四颗巨行星的每颗卫星都有可见轨道线（按群透明度，不再只画内卫星）；
 *   B. ?view= 只切取景范围，相机保持默认倾斜机位（约 23°，有立体感），轨道线全显；
 *   C+D. 全景档大量标名、引线终点落在天体真实屏幕点附近、换视角显示不同名字；
 *   E. 跨层确认只在滚轮缩放到边界时弹（返回 / 停留 / 本次不再提示），按钮点击主动导航不弹。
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
// CDP evaluate 结果安全转对象：导航中/异常时 result.value 可能是非字符串对象。
const evalJSON = async (tab, expression) => {
  const r = await tab.send('Runtime.evaluate', { expression, returnByValue: true });
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  if (v && typeof v === 'object') return v;
  return {};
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
  // 球心投影真值：从 labelProbe 取 bodyX/bodyY（canvas 已对齐视口，等于屏幕坐标），
  // 对比 orbitPositions 投影，验证名字锚定的就是真实轨道天体本身。
  // 旧版读 .bl-anchor.cx/cy —— 那是画在标签旁的假亮点，已被移除。
  // 探针每帧 push，多帧累积；按 id 取最后一条才是本帧真值。
  const probe = window.__astro.labelProbe?.() || [];
  const lastById = new Map();
  for (const p0 of probe) lastById.set(p0.id, p0);
  const shown = new Set([...document.querySelectorAll('#bodyLabels .bl-item')]
    .filter(e => e.style.display !== 'none').map(e => e.getAttribute('data-id')));
  for (const p0 of lastById.values()) {
    if (!shown.has(p0.id)) continue;
    const ax = p0.bodyX, ay = p0.bodyY;
    if (!Number.isFinite(ax) || !Number.isFinite(ay)) continue;
    let best = Infinity;
    for (const p of pts) best = Math.min(best, Math.hypot(p.x-ax, p.y-ay));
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

// B. 默认倾斜机位（每颗巨行星各测一个群组分视图）——视图只切取景，机位恒定、轨道线全显
console.log('\n=== B. 默认倾斜机位 / 群组分视图（轨道线全显）===');
const EXPECT = [0, 0.42, 1]; // 各卫星系统 camera.position，约 23° 倾角
const normExp = EXPECT.map(x => x / Math.hypot(...EXPECT));
for (const [page, view] of [
  ['jupiter', 'retro'], ['saturn', 'norse'],
  ['uranus', 'irregular'], ['neptune', 'retro'],
]) {
  const tab = await openTab(`${BASE}/${page}.html?view=${view}&debug=1`);
  const r = await tab.send('Runtime.evaluate', { expression: EVAL_CAMERA, returnByValue: true });
  const d = JSON.parse(r.result.value || '{}');
  const angle = d.dir ? Math.acos(Math.min(1, Math.max(-1, dot(d.dir, normExp)))) * 180 / Math.PI : 999;
  check(`${page} ?view=${view} 相机落在默认倾斜机位`, angle < 2, `angle=${angle.toFixed(2)}° ${JSON.stringify(d)}`);
  check(`${page} ?view=${view} 相机距离有限`, Number.isFinite(d.dist) && d.dist > 0, String(d.dist));
  const lr = await tab.send('Runtime.evaluate', { expression: EVAL_VISIBLE_LINES, returnByValue: true });
  const lines = JSON.parse(lr.result.value || '{}');
  check(`${page} ?view=${view} 切换后轨道线仍全部可见`, lines.visible === lines.total && lines.total > 0,
    JSON.stringify(lines));
  check(`${page} ?view=${view} 无 JS 异常`, tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}
function dot(a, b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }

// C + D. 名字大量显示、紧贴天体、引线准确
console.log('\n=== C+D. 名字大量显示 / 贴体引线 ===');
for (const [page, focus] of [['saturn', 'saturn'], ['jupiter', 'jupiter']]) {
  const tab = await openTab(`${BASE}/${page}.html?view=all&debug=1`);
  const wide = JSON.parse((await tab.send('Runtime.evaluate', { expression: EVAL_LABELS, returnByValue: true })).result.value || '{}');
  check(`${page} 全景档大量显示卫星名字（≥20）`, wide.visible >= 20, JSON.stringify(wide));
  check(`${page} 全景档锚点贴球心`, wide.noLead === 0 && wide.maxGap <= 14, JSON.stringify(wide));

  // 聚焦中心天体后仍正常显示、无异常
  await tab.send('Runtime.evaluate', { expression: `window.__astro.selectBody('${focus}')`, returnByValue: true });
  await new Promise(r => setTimeout(r, 4500));
  const near = JSON.parse((await tab.send('Runtime.evaluate', { expression: EVAL_LABELS, returnByValue: true })).result.value || '{}');
  check(`${page} 聚焦 ${focus} 后锚点仍贴球心`, near.noLead === 0 && near.maxGap <= 14, JSON.stringify(near));
  check(`${page} 无 JS 异常`, tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();
}

// C2. 换视角显示不同名字（近的优先 → 取景变了换一批）
console.log('\n=== C2. 换视角切换显示的名字 ===');
{
  const EVAL_NAMES = `(() => [...document.querySelectorAll('#bodyLabels .bl-item')]
    .filter(e => e.style.display !== 'none')
    .map(e => e.textContent.trim()).sort().join('|'))()`;
  const t1 = await openTab(`${BASE}/saturn.html?view=all&debug=1`);
  const t2 = await openTab(`${BASE}/saturn.html?view=major&debug=1`);
  const n1 = (await t1.send('Runtime.evaluate', { expression: EVAL_NAMES, returnByValue: true })).result.value || '';
  const n2 = (await t2.send('Runtime.evaluate', { expression: EVAL_NAMES, returnByValue: true })).result.value || '';
  check('全景与分组视图显示的名字集合不同', n1 && n2 && n1 !== n2,
    `all=${n1.split('|').length} major=${n2.split('|').length}`);
  await fetch(`${CDP}/json/close/${t1.tab.id}`); t1.ws.close();
  await fetch(`${CDP}/json/close/${t2.tab.id}`); t2.ws.close();
}

// E. 跨层导航确认弹窗（进入 + 返回 + 本次不再提示）
console.log('\n=== E. 跨层确认（仅滚轮越界弹，按钮免确认）===');
{
  const tab = await openTab(`${BASE}/jupiter.html?debug=1`);
  const expr = `(() => ({ has: !!document.querySelector('.nav-confirm-overlay'),
    title: document.querySelector('.nav-confirm-title')?.textContent || '',
    stay: document.querySelector('.nav-confirm-stay')?.textContent || '',
    go: document.querySelector('.nav-confirm-go')?.textContent || '',
    mute: !!document.querySelector('.nav-confirm-mute'), url: location.href }))()`;
  // 返回：滚轮缩到最外
  for (let i = 0; i < 40; i++) await tab.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 500 });
  await new Promise(r => setTimeout(r, 1000));
  const back = await evalJSON(tab, expr);
  check('返回上层弹确认框', back.has && /返回/.test(back.title), JSON.stringify(back));
  check('弹窗含"留在当前视野"/"前往"/"不再提示"', back.stay && back.go && back.mute, JSON.stringify(back));
  // 点"留在当前视野" → 不跳页
  await tab.send('Runtime.evaluate', { expression: `document.querySelector('.nav-confirm-stay')?.click()`, returnByValue: true });
  await new Promise(r => setTimeout(r, 700));
  const stayed = await evalJSON(tab, expr);
  check('选"留在当前视野"不跳页', /jupiter\.html/.test(stayed.url) && !stayed.has, JSON.stringify(stayed));
  check('E 组返回流程无 JS 异常', tab.errors.length === 0, tab.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab.tab.id}`); tab.ws.close();

  // "本次不再提示"：新开页 → 弹窗勾 mute → 停留 → 再缩到最外不应再弹
  const tab2 = await openTab(`${BASE}/jupiter.html?debug=1`);
  for (let i = 0; i < 40; i++) await tab2.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 500 });
  await new Promise(r => setTimeout(r, 900));
  await tab2.send('Runtime.evaluate', { expression: `(()=>{const m=document.querySelector('.nav-confirm-mute input');if(m){m.checked=true;m.onchange();}document.querySelector('.nav-confirm-stay')?.click();})()`, returnByValue: true });
  await new Promise(r => setTimeout(r, 400));
  for (let i = 0; i < 40; i++) await tab2.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 500 });
  await new Promise(r => setTimeout(r, 900));
  const muted = await evalJSON(tab2, expr);
  check('勾选"本次不再提示"后不再弹窗', !muted.has, JSON.stringify(muted));
  check('E 组静音流程无 JS 异常', tab2.errors.length === 0, tab2.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab2.tab.id}`); tab2.ws.close();

  // 按钮点击 = 主动行为：太阳系页点"下一级"下拉里的木星系统，应直接导航、不弹确认框
  const tab3 = await openTab(`${BASE}/solar.html?debug=1`);
  const clicked = await tab3.send('Runtime.evaluate', { expression: `(()=>{const b=[...document.querySelectorAll('.un-dd-item')].find(e=>e.textContent.includes('木星系统'));if(b){b.click();return true}return false})()`, returnByValue: true });
  await new Promise(r => setTimeout(r, 900));
  const clickState = await evalJSON(tab3, expr);
  check('点击下钻项不弹确认框', clicked.result?.value === true && !clickState.has, JSON.stringify(clickState));
  // 飞行过渡要几秒才真正导航，轮询等待 URL 变化（最多 10s）
  let landed = clickState;
  for (let i = 0; i < 20 && !/jupiter\.html/.test(landed.url || ''); i++) {
    await new Promise(r => setTimeout(r, 500));
    landed = await evalJSON(tab3, expr);
  }
  check('点击下钻直接前往目标页', /jupiter\.html/.test(landed.url || ''), landed.url || '');
  check('E 组按钮导航无 JS 异常', tab3.errors.length === 0, tab3.errors.slice(0, 2).join(' | '));
  await fetch(`${CDP}/json/close/${tab3.tab.id}`); tab3.ws.close();
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
