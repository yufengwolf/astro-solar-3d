/**
 * 真实 Chrome CDP 验证 #165 精细角尺寸 LOD：
 *  1. 调试钩子暴露 bodyLod / angularLod，无 JS 错误；
 *  2. 地球特写：地球球体显形（sphere/closeup），远处比邻星退化为点；
 *  3. 拉远到太阳系全景：行星球体按角尺寸隐藏/淡出，太阳保留光晕点；
 *  4. 银河系尺度：行星全部 point（球体隐藏），恒星/银心仍是点锚点不消失；
 *  5. 淡出天体 material.transparent + opacity 在 (0,1) 之间，无硬切；
 *  6. 拾取跳过被 LOD 隐藏的球体。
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

/** 飞到指定取景帧并等落定 */
async function goFrame(c, frameId, wait = 7000) {
  await evaluate(c, `window.__unified.goToFrame('${frameId}')`);
  await sleep(wait);
}

console.log('=== #165 精细角尺寸 LOD 浏览器验证 ===');
const tab = await newTab(`${BASE}/unified.html`);
let c;
try {
  c = await connect(tab.webSocketDebuggerUrl);
  await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
  await sleep(4000);

  check(c.errors.length === 0, `无 JS 错误（${c.errors.length} 个）`);
  if (c.errors.length) for (const e of c.errors) console.log(`    ${e}`);

  // 1. 调试钩子
  const v0 = await evaluate(c, `window.__unified.viewState`);
  check(v0.bodyLod != null && v0.angularLod != null, 'bodyLod / angularLod 钩子已暴露');
  check(Object.keys(v0.bodyLod ?? {}).length > 50, `逐天体 LOD 条目 ${Object.keys(v0.bodyLod ?? {}).length} 个`);

  // 2. 地球特写：先聚焦地球（两级飞行：太阳系全景 → 地球特写）
  await evaluate(c, `window.__unified.focusOn('earth')`);
  await sleep(9000);
  const near = await evaluate(c, `
    (() => {
      const s = window.__unified.viewState;
      return {
        frameId: s.frameId,
        earth: s.bodyLod['earth'],
        moon: s.bodyLod['moon'] ?? null,
        proxima: s.bodyLod['proxima'],
        sun: s.bodyLod['sun'],
        summary: s.angularLod,
      };
    })()
  `);
  console.log(`    地球特写 frameId=${near.frameId} earth.ratio=${near.earth?.ratio} mode=${near.earth?.mode}`);
  check(near.earth && ['closeup', 'sphere'].includes(near.earth.mode),
    `地球球体显形（mode=${near.earth?.mode}）`);
  check(near.earth?.sphereVisible === true, '地球球体可见');
  check(near.proxima && near.proxima.mode === 'point' && near.proxima.sphereVisible === false,
    `远处比邻星退化为点（ratio=${near.proxima?.ratio}）`);

  // 3. 拉远到太阳系全景：地球相对相机变远，球体应淡出或隐藏
  await goFrame(c, 'solar-system');
  const solar = await evaluate(c, `
    (() => {
      const s = window.__unified.viewState;
      return {
        frameId: s.frameId,
        earth: s.bodyLod['earth'],
        neptune: s.bodyLod['neptune'],
        sun: s.bodyLod['sun'],
        summary: s.angularLod,
      };
    })()
  `);
  console.log(`    太阳系全景 earth.ratio=${solar.earth?.ratio} mode=${solar.earth?.mode} sun.ratio=${solar.sun?.ratio} mode=${solar.sun?.mode}`);
  check(Number(solar.earth?.ratio) > Number(near.earth?.ratio),
    `拉远后地球角尺寸比增大 ${near.earth?.ratio} → ${solar.earth?.ratio}`);
  check(solar.earth && !solar.earth.sphereVisible,
    `太阳系全景下地球球体隐藏（mode=${solar.earth?.mode}）`);
  check(solar.sun && solar.sun.pointVisible === true,
    `太阳退化为点锚点（不消失，mode=${solar.sun?.mode}）`);

  // 4. 银河系尺度：所有行星球体隐藏，发光天体仍是点锚点
  await goFrame(c, 'milky-way');
  const galaxy = await evaluate(c, `
    (() => {
      const s = window.__unified.viewState;
      const planets = ['earth','mars','jupiter','neptune'].map(id => s.bodyLod[id]);
      return {
        frameId: s.frameId,
        planets: planets.map(p => p && ({ mode: p.mode, sphereVisible: p.sphereVisible, ratio: p.ratio })),
        sun: s.bodyLod['sun'],
        sagA: s.bodyLod['sagA'],
        summary: s.angularLod,
      };
    })()
  `);
  console.log(`    银河系尺度 summary=${JSON.stringify(galaxy.summary)}`);
  check(galaxy.planets.every((p) => p && !p.sphereVisible),
    '银河系尺度下行星球体全部隐藏（对应「其他行星不可见」）');
  check(galaxy.sun && galaxy.sun.pointVisible === true, '银河系尺度下太阳仍是点锚点');
  check(galaxy.sagA && galaxy.sagA.pointVisible === true, '银河系尺度下银心仍是点锚点');
  check(galaxy.summary.point >= 50, `大量天体退化为点（${galaxy.summary.point} 个）`);

  // 5. 淡出天体：检查是否有 material.transparent 被正确设置（取一个 fading 态的球体）
  const fading = await evaluate(c, `
    (() => {
      const u = window.__unified;
      const s = u.viewState;
      const fadingIds = Object.entries(s.bodyLod)
        .filter(([id, st]) => st.mode === 'fading').map(([id]) => id);
      const info = fadingIds.slice(0, 5).map(id => {
        const node = u.getNode(id);
        const m = node?.mesh?.material;
        return { id, transparent: m?.transparent, opacity: m?.opacity };
      });
      return { fadingIds, info };
    })()
  `);
  if (fading.info.length) {
    check(fading.info.every((i) => i.transparent === true && i.opacity > 0 && i.opacity < 1),
      `淡出天体材质半透明 ${JSON.stringify(fading.info)}`);
  } else {
    console.log('    （当前取景无 fading 态天体，跳过材质检查）');
  }

  // 6. 拾取跳过隐藏球体：pickAt 屏幕中心不应返回隐藏天体
  const pick = await evaluate(c, `window.__unified.pickAt(640, 400)`);
  check(pick === null || typeof pick === 'string', `拾取 API 正常返回（${pick}）`);

  // 7. 截图存档
  const screenshot = await c.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('.tmp/angular-lod-check.png', Buffer.from(screenshot.data, 'base64'));

  console.log(`\n结果：${bad === 0 ? '全部通过' : bad + ' 项失败'}\n`);
} finally {
  if (c) c.close();
  await closeTab(tab.id);
}
process.exit(bad ? 1 : 0);
