/**
 * 首页卡片配图生成器（真实 Chrome + CDP）。
 * 用法：先启动 _serve.mjs + headless Chrome(:9222)，然后
 *   node scripts/capture-home-cards.mjs <输出目录> [id1,id2,...]
 * 默认输出 .tmp/cards；挑好视角后再跑一次输出到 static/cards。
 * 截图只保留 3D 画面，隐藏所有 DOM 浮层，避免缩略图里堆一坨 UI。
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:8123';
const OUT = process.argv[2] || '.tmp/cards';
const ONLY = process.argv[3] ? new Set(process.argv[3].split(',')) : null;
const ZOOM_OVERRIDE = process.env.CARD_ZOOM ? Number(process.env.CARD_ZOOM) : null;

// [文件名, 页面路径, 相机距离系数（<1 更近）]
// 视角经真实 Chrome 截图逐张比对后选定：太阳系取内太阳系（太阳+行星+小行星带最有辨识度），
// 其余系统取默认/主卫星档，再把相机拉近到主体够大但轨道仍完整。
const SHOTS = [
  ['allsky', 'cosmos.html?node=allsky', 1],
  ['solar', 'solar.html?view=inner', 1],
  ['earth-moon', 'earth-moon.html', 0.55],
  ['mars', 'mars.html', 0.45],
  ['jupiter', 'jupiter.html?view=galilean', 0.55],
  ['saturn', 'saturn.html?view=major', 0.55],
  ['uranus', 'uranus.html?view=major', 0.45],
  ['neptune', 'neptune.html?view=triton', 0.45],
  ['pluto', 'pluto.html?view=charon', 0.55],
];

const HIDE_UI = `
  (() => {
    const css = document.createElement('style');
    css.id = 'card-shot-clean';
    css.textContent = [
      '#bodyNav', '#planetInfo', '#scaleBar', '#universeNav', '#universeMap',
      '#gui-container', '#followBadge', '#bodyLabels', '#bodyLabelLeads',
      '.lang-toggle', '.constel-identity', '.cc-card', '#constelCard',
      '#rail', '.rail', '.side-rail', '.aurora'
    ].join(',') + '{display:none !important}';
    document.head.appendChild(css);
    document.body.style.paddingLeft = '0';
    return true;
  })()
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = await new Promise((res, rej) => {
  const w = new WebSocket(tab.webSocketDebuggerUrl);
  w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
});
let seq = 0; const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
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

mkdirSync(OUT, { recursive: true });
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 800, height: 450, deviceScaleFactor: 1, mobile: false,
});
await send('Page.bringToFront');

for (const [id, path, zoom = 1] of SHOTS) {
  if (ONLY && !ONLY.has(id)) continue;
  const debugUrl = `${BASE}/${path}${path.includes('?') ? '&' : '?'}debug=1`;
  await send('Page.navigate', { url: debugUrl });
  await sleep(1200);
  // 等场景钩子出现；非 debug 页没有钩子，靠兜底等待即可。
  for (let i = 0; i < 30; i++) {
    if (await ev('!!window.__astro') === true) break;
    await sleep(300);
  }
  await sleep(2600);
  const k = ZOOM_OVERRIDE ?? zoom;
  if (k !== 1) {
    await ev(`(() => {
      const a = window.__astro;
      if (!a?.camera) return false;
      const p = a.camera.position;
      p.x *= ${k}; p.y *= ${k}; p.z *= ${k};
      a.camera.lookAt(0, 0, 0);
      return true;
    })()`);
    await sleep(500);
  }
  await ev(HIDE_UI);
  await sleep(500);
  const shot = await send('Page.captureScreenshot', {
    format: 'jpeg', quality: 88, captureBeyondViewport: false,
  });
  const file = `${OUT}/${id}.jpg`;
  writeFileSync(file, Buffer.from(shot.data, 'base64'));
  console.log(id, '->', file);
}

ws.close();
await fetch(`${CDP}/json/close/${tab.id}`);
