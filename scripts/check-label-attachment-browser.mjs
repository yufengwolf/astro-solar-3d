/**
 * 名字贴体验证（真实 Chrome CDP）。
 *
 * 反复修不好的根因：标签里的 .bl-dot 会被用户当成天体标记，但旧版 CSS
 * 没有 .bl-item.flip 样式——标签被避让到天体左侧时圆点仍在左端（远离天体
 * 的一侧），引线却从右端出发，圆点到天体隔着整个标签宽度 + 偏移，长名字
 * 能到 100px 以上。另外标签宽度是字符估算的，引线起点与标签边缘差 10px。
 *
 * 本脚本验证：
 *  A. 每个可见标签的锚点圆点与引线起点重合（≤2px）；
 *  B. 圆点位于标签靠近天体的一端（flip 时在右端），不再指向反方向；
 *  C. 圆点到天体真实屏幕点的距离有上限（小天体个位数像素，大球体也不过远）；
 *  D. 缩放（滚轮 / 档位切换）之后仍然成立。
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
const evalJSON = async (t, expression) => {
  const r = await t.send('Runtime.evaluate', { expression, returnByValue: true });
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v || {};
};

const EVAL = `(() => {
  const els=[...document.querySelectorAll('.bl-item')];
  const lines=[...document.querySelectorAll('.bl-lead')];
  const rows=els.map((el,i)=>{
    if(el.style.display==='none')return null;
    const ln=lines[i];
    if(ln?.style.display==='none'||!ln)return null;
    const dot=el.querySelector('.bl-dot')?.getBoundingClientRect();
    const r=el.getBoundingClientRect();
    if(!dot)return null;
    const dcx=dot.x+dot.width/2, dcy=dot.y+dot.height/2;
    const x1=+ln.getAttribute('x1'), y1=+ln.getAttribute('y1');
    const x2=+ln.getAttribute('x2'), y2=+ln.getAttribute('y2');
    return {
      name:el.querySelector('.bl-name')?.textContent,
      flip:el.classList.contains('flip'),
      dotCenter:[+dcx.toFixed(1),+dcy.toFixed(1)],
      labelRect:[+r.x.toFixed(1),+r.y.toFixed(1),+r.width.toFixed(1),+r.height.toFixed(1)],
      lineStart:[x1,y1], lineEnd:[x2,y2],
      dotToLineStart:+Math.hypot(x1-dcx,y1-dcy).toFixed(2),
      dotToBody:+Math.hypot(x2-dcx,y2-dcy).toFixed(1),
      bodyX:x2,
    };
  }).filter(Boolean);
  return JSON.stringify({rows});
})()`;

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label} — ${detail}`); }
};

function verify(tag, d) {
  const rows = d.rows || [];
  console.log(`\n=== ${tag}：${rows.length} 个可见标签 ===`);
  check(`${tag} 有足够可见标签`, rows.length >= 5, `${rows.length}`);
  const badStart = rows.filter(r => r.dotToLineStart > 2);
  check(`${tag} 圆点与引线起点重合（≤2px）`, badStart.length === 0,
    badStart.slice(0, 3).map(r => `${r.name}:${r.dotToLineStart}`).join(' '));
  const badSide = rows.filter(r => {
    const [x, , w] = r.labelRect;
    const center = x + w / 2;
    // 圆点必须在靠近天体的一侧：flip 标签圆点在右半，非 flip 在左半
    return r.flip ? r.dotCenter[0] <= center : r.dotCenter[0] >= center;
  });
  check(`${tag} 圆点位于靠近天体的一端`, badSide.length === 0,
    badSide.slice(0, 3).map(r => `${r.name}:flip=${r.flip}`).join(' '));
  const badFar = rows.filter(r => r.dotToBody > 45);
  check(`${tag} 圆点到天体不隔远（≤45px）`, badFar.length === 0,
    badFar.slice(0, 3).map(r => `${r.name}:${r.dotToBody}`).join(' '));
  const max = Math.max(0, ...rows.map(r => r.dotToBody));
  console.log(`  圆点→天体最大距离 ${max}px`);
}

for (const page of ['saturn', 'solar', 'galaxy']) {
  const t = await openTab(`${BASE}/${page}.html?debug=1`);
  const d = await evalJSON(t, EVAL);
  verify(page, d);
  check(`${page} 无 JS 异常`, t.errors.length === 0, t.errors.slice(0, 2).join(' | '));

  // D. 缩放后复测：银河系页有档位，其他页用滚轮拉近
  if (page === 'galaxy') {
    await t.send('Runtime.evaluate', { expression: 'window.__astro.setTierInstant(2)' });
  } else {
    await t.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 380, y: 240, deltaX: 0, deltaY: -420 });
  }
  await new Promise(r => setTimeout(r, 1400));
  const d2 = await evalJSON(t, EVAL);
  verify(`${page} 缩放后`, d2);

  await fetch(`${CDP}/json/close/${t.tab.id}`); t.ws.close();
}

console.log(`\n总计 ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
