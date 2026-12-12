/**
 * 名字贴真实 3D 球体 —— 真实像素端到端验证（非自证）。
 *
 * 背景：旧版 check-label-center 用 labelProbe.anchorX 和 .bl-anchor.cx 比对，
 * 两者由同一行代码写入，天然相等，属于自证；真正的问题是 canvas 被 body
 * padding-left:236px 推到 x=236，球画在屏幕 x+236，标签写在 x，恒差 236px，
 * 自证脚本永远发现不了。
 *
 * 本脚本不信任任何 JS 探针数值，改从两张真实截图取像素：
 *   A. 隐藏所有 DOM 标签/引线 → 在 PNG 里找太阳球体的高亮核心像素质心 = 真实球心；
 *   B. 显示标签 → 读「太阳」标签框的屏幕矩形（DOM layout）= 名字实际位置。
 * 断言：
 *   1. 真实球心与 camera 投影的太阳球心投影误差 < 2px（坐标系统一）；
 *   2. 名字框近端到真实球心距离 ≈ 球半径 + 小间隙（紧贴球体边缘，非 236px 外）；
 *   3. 不再存在 .bl-anchor 假亮点 DOM 元素；
 *   4. 多档太阳系/卫星页都成立，缩放不引入固定大偏移。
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

async function openTab(url) {
  const tab = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(tab.webSocketDebuggerUrl);
    w.addEventListener('open', () => res(w)); w.addEventListener('error', rej);
  });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', e => {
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
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 6500));
  return { tab, ws, send };
}
const evalJSON = async (t, expression) => {
  const r = await t.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.result?.subtype === 'error') return { err: r.result.description };
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v || {};
};
const shot = async (t) => {
  const r = await t.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  return Buffer.from(r.data, 'base64');
};
const close = async (t) => {
  try { await fetch(`${CDP}/json/close/${t.tab.id}`); } catch {}
  t.ws.close();
};

// PNG 解码：只取无透明度的 8-bit RGB/RGBA，手工 zlib inflate + 反滤波。
// 避免引入依赖（项目无 pngjs），只需支持 Chrome CDP 截图 (RGBA8, filter 类型 0~4)。
function decodePNG(buf) {
  let p = 8, w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p); const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG ${bitDepth}/${colorType}`);
  const bpp = colorType === 6 ? 4 : 3;
  const raw = require('zlib').inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  let rp = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++]; const row = raw.subarray(rp, rp + stride); rp += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      cur[x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
const px = (img, x, y) => {
  const i = y * img.w * img.bpp + x * img.bpp;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

// 在截图里找真实太阳球体：取「黄白色高亮像素」的最大连通块质心。
// 背景恒星也是亮点，但都是 1~3px 的小块；太阳是几十像素的致密团，
// 靠连通块面积区分，绝不用 JS 探针坐标去框定搜索区（那是自证）。
function findSunCore(img) {
  const W = img.w, H = img.h;
  const flag = new Uint8Array(W * H);
  for (let y = 60; y < H - 30; y++) {
    for (let x = 200; x < W - 10; x++) {
      const [r, g, b] = px(img, x, y);
      if (r > 245 && g > 232 && b > 175 && r >= g && g >= b) flag[y * W + x] = 1;
    }
  }
  let best = null;
  const seen = new Uint8Array(W * H);
  for (let i = 0; i < flag.length; i++) {
    if (!flag[i] || seen[i]) continue;
    const stack = [i]; seen[i] = 1;
    let n = 0, sx = 0, sy = 0, minx = W, maxx = 0, miny = H, maxy = 0;
    while (stack.length) {
      const j = stack.pop(); const y = (j / W) | 0, x = j - y * W;
      n++; sx += x; sy += y;
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      // 4 邻域
      if (x > 0 && flag[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; stack.push(j - 1); }
      if (x < W - 1 && flag[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; stack.push(j + 1); }
      if (y > 0 && flag[j - W] && !seen[j - W]) { seen[j - W] = 1; stack.push(j - W); }
      if (y < H - 1 && flag[j + W] && !seen[j + W]) { seen[j + W] = 1; stack.push(j + W); }
    }
    if (!best || n > best.n) best = { x: +(sx / n).toFixed(2), y: +(sy / n).toFixed(2), n, spanX: maxx - minx, spanY: maxy - miny };
  }
  return best && best.n >= 40 ? best : null;
}

async function checkPage(label, url, expectSun = true) {
  console.log(`\n[${label}] ${url}`);
  const t = await openTab(url);
  const errs = await evalJSON(t, `JSON.stringify({hook: !!window.__astro})`);
  ok('调试钩子就绪', errs.hook === true, JSON.stringify(errs));
  // 冻结公转时钟：读坐标/截图两帧间天体不移动
  await t.send('Runtime.evaluate', { expression: 'window.__astro && window.__astro.freezeClock(true)' });
  await new Promise(r => setTimeout(r, 250));

  // 无 DOM 标签的纯 3D 截图 → 真实球体像素
  await t.send('Runtime.evaluate', { expression: `
    document.getElementById('bodyLabels').style.display='none';
    document.getElementById('bodyLabelLeads').style.display='none';
  ` });
  await new Promise(r => setTimeout(r, 250));
  const bareShot = await shot(t);
  const bareImg = decodePNG(bareShot);
  const sunPx = findSunCore(bareImg);
  if (expectSun) {
    ok('截图中定位到真实太阳球体', !!sunPx, JSON.stringify(sunPx));
  }

  // 恢复标签，读太阳标签框矩形 + 探针投影 + 假亮点是否存在
  await t.send('Runtime.evaluate', { expression: `
    document.getElementById('bodyLabels').style.display='';
    document.getElementById('bodyLabelLeads').style.display='';
  ` });
  await new Promise(r => setTimeout(r, 250));
  const info = await evalJSON(t, `(() => {
    const A = window.__astro;
    const probe = (A.labelProbe?.() || []).find(p => p.id === 'sun') || null;
    const el = document.querySelector('.bl-item[data-id=sun]');
    const rect = el ? el.getBoundingClientRect() : null;
    return {
      probe,
      labelRect: rect ? {left:+rect.left.toFixed(2), right:+rect.right.toFixed(2),
        top:+rect.top.toFixed(2), bottom:+rect.bottom.toFixed(2)} : null,
      fakeAnchors: document.querySelectorAll('.bl-anchor').length,
      canvasLeft: A.renderer.domElement.getBoundingClientRect().left,
    };
  })()`);
  ok('canvas 已对齐视口左边 (left=0)', Math.abs(info.canvasLeft - 0) < 1, `left=${info.canvasLeft}`);
  ok('假亮点 .bl-anchor 已彻底移除', info.fakeAnchors === 0, `count=${info.fakeAnchors}`);
  if (expectSun) {
    ok('太阳标签存在', !!info.labelRect, JSON.stringify(info.labelRect));
    ok('太阳探针存在', !!info.probe, JSON.stringify(info.probe));
  } else {
    const generic = await evalJSON(t, `JSON.stringify({
      labels: document.querySelectorAll('.bl-item').length,
      probes: (window.__astro.labelProbe?.()||[]).length,
    })`);
    ok('卫星页名字标签正常渲染', generic.labels > 0 && generic.probes > 0, JSON.stringify(generic));
  }

  if (expectSun && sunPx && info.probe && info.labelRect) {
    // 1. 真实球心像素 vs 投影球心：坐标系统一的核心断言
    const dx = Math.abs(sunPx.x - info.probe.bodyX);
    const dy = Math.abs(sunPx.y - info.probe.bodyY);
    ok('真实球心像素 == 投影球心 (<2px)', dx < 2 && dy < 2,
      `像素(${sunPx.x},${sunPx.y}) 投影(${info.probe.bodyX},${info.probe.bodyY}) Δ=(${dx.toFixed(2)},${dy.toFixed(2)})`);
    // 2. 名字框贴球皮：近端到球心距离 ≈ pxR + 小间隙 (3~12px)
    const near = Math.min(Math.abs(info.labelRect.left - sunPx.x), Math.abs(info.labelRect.right - sunPx.x));
    const gap = near - info.probe.pxR;
    ok('名字框贴真实球皮 (gap 3~12px)', gap >= 3 && gap <= 12,
      `near=${near.toFixed(2)} pxR=${info.probe.pxR} gap=${gap.toFixed(2)}`);
  }
  await close(t);
}

try {
  await checkPage('太阳系首页', `${BASE}/solar.html?debug=1`, true);
  await checkPage('太阳系放大档', `${BASE}/solar.html?debug=1&tier=2`, true);
  await checkPage('地球-月球系统', `${BASE}/earth-moon.html?debug=1`, false);
} catch (e) {
  console.error('EXCEPTION', e);
  fail++;
}
console.log(`\n==== ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail ? 1 : 0);
