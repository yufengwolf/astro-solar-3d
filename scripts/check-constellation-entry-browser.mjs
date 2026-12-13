/**
 * 星座入口端到端验证（真实 Chrome）：
 *  1. 全天星空左栏列出 88 座星座，点击直达对应星座视角；
 *  2. 球面上的星座名同样可点击；
 *  3. 目标星座页全部成员星都是可点选天体（不是几个孤立锚点），
 *     左栏按「星座成员」列出，信息卡带星座归属。
 * 用法：先启动 _serve.mjs + headless Chrome(:9222)，再 npm run check:constel-entry
 */
import { createRequire } from 'node:module';
import { CONSTELLATIONS } from '../src/data/constellations.js';
import { celestialDirection } from '../src/systems/constellation.js';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
ws.addEventListener('message', (e) => {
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
const goto = async (url, ms = 5000) => {
  await send('Page.navigate', { url });
  await sleep(ms);
};
const waitUrl = async (needle, timeout = 25000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const u = await ev('location.href');
    if (typeof u === 'string' && u.includes(needle)) return u;
    await sleep(300);
  }
  return await ev('location.href');
};
const waitHook = async (id, timeout = 25000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const got = await ev(`window.__astro?.state?.celestial?.constellationId ?? null`);
    if (got === id) return true;
    await sleep(300);
  }
  return false;
};
const sco = CONSTELLATIONS.find((c) => c.id === 'sco');
const centerOf = (c) => {
  const byHip = new Map(c.stars.map((s) => [s.hip, s]));
  const hips = new Set(c.edges.flat());
  const ref = [...hips].map((h) => byHip.get(h)).filter(Boolean);
  let x = 0, y = 0, z = 0;
  for (const s of (ref.length ? ref : c.stars)) {
    const [a, b, d] = celestialDirection(s.ra, s.dec);
    x += a; y += b; z += d;
  }
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
};

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });

  // ---------- 全天星空：左栏星座索引 + 球面可点标签 ----------
  await goto(`${BASE}/cosmos.html?node=allsky&debug=1`, 6000);
  ok('无运行时异常', errors.length === 0, errors.join(' | ').slice(0, 300));

  const allSky = await evJSON(`(() => {
    const rows = [...document.querySelectorAll('#bodyNav .bn-item[data-constellation]')];
    const labels = [...document.querySelectorAll('#bodyLabels .bl-item[data-id^="constel:"]')];
    const groups = [...document.querySelectorAll('#bodyNav .bn-group')].map(e => e.textContent.trim());
    return {
      rows: rows.length,
      first: rows[0]?.querySelector('.bn-name')?.textContent.trim(),
      scoName: document.querySelector('#bodyNav [data-constellation="sco"] .bn-name')?.textContent.trim(),
      labels: labels.length,
      clickable: labels.length > 0 && labels.every(e => getComputedStyle(e).cursor === 'pointer'),
      groups,
      hook: !!window.__astro,
    };
  })()`);
  ok('调试钩子就绪', allSky.hook === true);
  ok('左栏列出 88 座星座 + 全景退出项', allSky.rows === 89, `实际 ${allSky.rows}`);
  ok('星座名按中文显示', allSky.first === '全景·退出聚焦' && allSky.scoName === sco.zh,
    `首项=${allSky.first} 天蝎=${allSky.scoName}`);
  ok('左栏分组是星座优先、亮星在后',
    allSky.groups[0]?.startsWith('星座') && allSky.groups[1]?.startsWith('亮星'),
    allSky.groups.join(' / '));
  ok('球面 88 个星座名均可点击', allSky.labels === 88 && allSky.clickable,
    `labels=${allSky.labels} cursor=${allSky.clickable}`);

  // 点击左栏「天蝎座」→ 当前天球聚焦，不跳到平面单座页
  const clicked = await ev(`(() => {
    const el = document.querySelector('#bodyNav [data-constellation="sco"]');
    if (!el) return false;
    el.click(); return true;
  })()`);
  ok('左栏星座行可点击', clicked === true);
  await sleep(800);
  const u1 = await ev('location.href');
  ok('点击星座不换页', u1.includes('node=allsky') && !u1.includes('node=sco'), u1.slice(-80));

  const dest = await evJSON(`(() => {
    const s = window.__astro?.state;
    const visibleCon = [...document.querySelectorAll('#bodyLabels .bl-item[data-id^="constel:"]')]
      .filter(e => e.style.display !== 'none').map(e => e.dataset.constellation);
    const activeRows = [...document.querySelectorAll('#bodyNav .bn-item.active')]
      .map(e => e.dataset.constellation);
    return {
      focus: s?.constellationFocus ?? null,
      card: (() => {
        const el = document.getElementById('constelCard');
        return el ? {
          show: el.classList.contains('show'),
          name: el.querySelector('.cc-name')?.textContent,
          heroes: el.querySelector('.cc-heroes')?.textContent,
          season: el.querySelector('.cc-season')?.textContent,
        } : null;
      })(),
      camera: s?.camera ?? null,
      viewMode: s?.viewMode,
      node: new URLSearchParams(location.search).get('node'),
      visibleCon, activeRows,
      lines: s?.constellationLines,
      faintPoints: s?.celestial?.count,
    };
  })()`);
  ok('调试钩子报告当前聚焦', dest.focus?.id === 'sco', JSON.stringify(dest.focus));
  ok('不跳页且仍在全天星空', dest.node === 'allsky', `node=${dest.node}`);
  ok('权威边一条不少（渲染层只去掉重复边）',
    dest.focus.sourceLines === sco.edges.length && dest.focus.lines > 0,
    `source=${dest.focus.sourceLines}/${sco.edges.length} drawn=${dest.focus.lines}`);
  ok('主星分级：招牌星 + 全部成员点',
    dest.focus.heroes === 5 && dest.focus.points === sco.stars.length,
    `heroes=${dest.focus.heroes} members=${dest.focus.points}/${sco.stars.length}`);
  ok('星座星域已贴在球面上（非平面弦）',
    dest.focus.region === true && dest.focus.regionTris > 100 && dest.focus.regionHull >= 3,
    `tris=${dest.focus.regionTris} hull=${dest.focus.regionHull}`);
  ok('星座身份卡展示归属信息',
    dest.card?.show === true && dest.card.name === sco.zh
      && dest.card.heroes.includes('心宿二') && /\d+—\d+ 月/.test(dest.card.season),
    JSON.stringify(dest.card));
  ok('底图星图被压暗', dest.focus.baseOpacity <= 0.2, `opacity=${dest.focus.baseOpacity}`);
  const c = centerOf(sco);
  const camLen = Math.hypot(...dest.camera);
  const dot = (dest.camera[0] * c[0] + dest.camera[1] * c[1] + dest.camera[2] * c[2]) / camLen;
  ok('球外相机转到该座正对镜头', dest.viewMode === 'globe' && dot > 0.98,
    `dot=${dot.toFixed(4)} dist=${camLen.toFixed(1)}`);
  ok('标签只保留聚焦星座', dest.visibleCon.length === 1 && dest.visibleCon[0] === 'sco',
    dest.visibleCon.join('/'));
  ok('左栏高亮当前星座', dest.activeRows.length === 1 && dest.activeRows[0] === 'sco',
    dest.activeRows.join('/'));

  // 全景行 = 退出聚焦，恢复原相机位姿
  const cleared = await evJSON(`(() => {
    document.querySelector('#bodyNav [data-constellation=""]').click();
    const s = window.__astro.state;
    return { focus: s.constellationFocus, dist: Math.hypot(...s.camera) };
  })()`);
  ok('全景行退出聚焦', cleared.focus?.id === null && cleared.focus.baseOpacity === 0.52
      && cleared.focus.cardVisible === false,
    JSON.stringify(cleared.focus));
  ok('退出后恢复球外全景距离', Math.abs(cleared.dist - 255) < 3, `dist=${cleared.dist.toFixed(1)}`);

  // ---------- 球面星座名标签：点它同样只在当前天球聚焦 ----------
  const targetId = await ev(`(() => {
    const el = [...document.querySelectorAll('#bodyLabels .bl-item[data-id^="constel:"]')]
      .find(e => e.style.display !== 'none');
    if (!el) return null;
    el.click(); return el.dataset.constellation;
  })()`);
  ok('球面星座名可点击', typeof targetId === 'string' && targetId.length > 0, `target=${targetId}`);
  await sleep(800);
  const afterLabel = await evJSON(`(() => ({
    focus: window.__astro.state.constellationFocus,
    node: new URLSearchParams(location.search).get('node'),
  }))()`);
  ok('球面标签聚焦对应星座且不换页',
    afterLabel.focus?.id === targetId && afterLabel.node === 'allsky', JSON.stringify(afterLabel));

  // Esc 也能退出聚焦
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(300);
  const afterEsc = await ev(`window.__astro.state.constellationFocus.id`);
  ok('Esc 退出星座聚焦', afterEsc === null, `id=${afterEsc}`);

  // 球心视角同样只转头聚焦，不换页、不飞离球心
  await goto(`${BASE}/cosmos.html?node=allsky&view=inside&debug=1`, 6000);
  const inside = await evJSON(`(() => {
    document.querySelector('#bodyNav [data-constellation="sco"]').click();
    const s = window.__astro.state;
    return { focus: s.constellationFocus, camera: s.camera, target: s.target,
      node: new URLSearchParams(location.search).get('node') };
  })()`);
  const insideC = centerOf(sco);
  const tLen = Math.hypot(...inside.target);
  const tDot = (inside.target[0] * insideC[0] + inside.target[1] * insideC[1]
    + inside.target[2] * insideC[2]) / tLen;
  ok('球心视角聚焦不换页', inside.focus?.id === 'sco' && inside.node === 'allsky', JSON.stringify(inside.focus));
  ok('球心相机留在原点、只转头',
    Math.hypot(...inside.camera) < 0.01 && Math.abs(tLen - 100) < 0.5 && tDot > 0.98,
    `cam=${Math.hypot(...inside.camera).toFixed(3)} targetLen=${tLen.toFixed(1)} dot=${tDot.toFixed(4)}`);
  // 天秤：权威边有重复段，渲染去重但数据保留（不篡改星图）
  await goto(`${BASE}/cosmos.html?node=allsky&debug=1`, 6000);
  const libra = await evJSON(`(() => {
    document.querySelector('#bodyNav [data-constellation="lib"]').click();
    const s = window.__astro.state;
    return { focus: s.constellationFocus,
      card: document.querySelector('#constelCard .cc-name')?.textContent };
  })()`);
  ok('重复边只画一次但数据不丢',
    libra.focus?.sourceLines === 7 && libra.focus?.lines === 6,
    `source=${libra.focus?.sourceLines} drawn=${libra.focus?.lines}`);
  ok('稀疏星座也有完整身份卡', libra.card === '天秤座', `card=${libra.card}`);

  // 英文界面同样给身份卡，不出现中文/英文混排
  await goto(`${BASE}/cosmos.html?node=allsky&lang=en&debug=1`, 6000);
  const enCard = await evJSON(`(() => {
    document.querySelector('#bodyNav [data-constellation="lib"]').click();
    const el = document.getElementById('constelCard');
    return {
      name: el?.querySelector('.cc-name')?.textContent,
      kicker: el?.querySelector('.cc-kicker')?.textContent,
      season: el?.querySelector('.cc-season')?.textContent,
    };
  })()`);
  ok('英文身份卡完整', enCard.name === 'Libra'
      && enCard.kicker === 'CONSTELLATION IDENTITY' && /around/.test(enCard.season),
    JSON.stringify(enCard));
  ok('全程无运行时异常', errors.length === 0, errors.join(' | ').slice(0, 300));
} catch (e) {
  fail++; console.log('  FAIL 脚本异常', e.message);
} finally {
  try { ws.close(); } catch {}
  await fetch(`${CDP}/json/close/${tab.id}`).catch(() => {});
}
console.log(`\n星座入口浏览器验证：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
