/**
 * 首页 8 张大卡片文案 ↔ 链接一致性（真实浏览器，中英双语）。
 *
 * 背景：commit d1c861b 从 index.html 删掉重复的银河系大卡片（9→8），
 * 却漏删 i18n.js 里按数组下标取文案的银河系条目。applyStaticI18n 随后
 * 把"银河系"写进地月卡、把"地月系统"写进火星卡……最后一张冥王星卡
 * 显示"海王星系统"。本检查按 href 逐卡比对实际渲染出的名字，不依赖源码自证。
 */
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/99432/code/size-of-space/package.json');
const WebSocket = require('ws');
const CDP = 'http://127.0.0.1:9222', BASE = 'http://127.0.0.1:8123';

const EXPECT = {
  zh: {
    allsky: '全天星空', solar: '太阳系总览', 'earth-moon': '地月系统', mars: '火星系统',
    jupiter: '木星系统', saturn: '土星系统', uranus: '天王星系统',
    neptune: '海王星系统', pluto: '冥王星系统',
  },
  en: {
    allsky: 'All-sky View', solar: 'Solar System Overview', 'earth-moon': 'Earth–Moon System', mars: 'Mars System',
    jupiter: 'Jupiter System', saturn: 'Saturn System', uranus: 'Uranus System',
    neptune: 'Neptune System', pluto: 'Pluto System',
  },
};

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
  await send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, 2200));
  return { tab, ws, send };
}
const evalJSON = async (t, expression) => {
  const r = await t.send('Runtime.evaluate', { expression, returnByValue: true });
  const v = r?.result?.value;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return {}; } }
  return v || {};
};

for (const lang of ['zh', 'en']) {
  console.log('LANG', lang);
  let t;
  try {
    t = await openTab(`${BASE}/index.html?lang=${lang}`);
    const cards = await evalJSON(t, `JSON.stringify([...document.querySelectorAll('.home-card')].map(c => {
      const u = new URL(c.getAttribute('href') || '', location.href);
      return {
        href: u.searchParams.get('node') || u.pathname.split('/').pop().replace(/\\.html$/, ''),
        name: c.querySelector('.hc-name')?.textContent || '',
        text: c.textContent || '',
        img: c.querySelector('.hc-media img')?.getAttribute('src') || '',
        imgReady: !!c.querySelector('.hc-media img')?.complete
          && (c.querySelector('.hc-media img')?.naturalWidth ?? 0) > 0,
        imgBox: (() => {
          const r = c.querySelector('.hc-media')?.getBoundingClientRect();
          return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
        })(),
      };
    }))`);
    const want = EXPECT[lang];
    ok(`${lang} 卡片数量 9`, cards.length === 9, `实际 ${cards.length}`);
    ok(`${lang} 卡片 href 集合正确`,
      cards.map(c => c.href).sort().join(',') === Object.keys(want).sort().join(','),
      cards.map(c => c.href).join(','));
    for (const c of cards) {
      ok(`${lang} ${c.href} 文案匹配链接`, c.name === want[c.href], `name="${c.name}" expect="${want[c.href]}"`);
      ok(`${lang} ${c.href} 配图存在且已加载`,
        c.img.includes(`cards/${c.href}.jpg`) && c.imgReady,
        `src=${c.img} ready=${c.imgReady}`);
      ok(`${lang} ${c.href} 配图区域有尺寸`,
        !!c.imgBox && c.imgBox.w > 100 && c.imgBox.h >= 120,
        JSON.stringify(c.imgBox));
    }
    const stale = lang === 'zh' ? '银河系' : 'Milky Way';
    ok(`${lang} 卡片无残留${stale}文案`, !cards.some(c => c.text.includes(stale)),
      cards.filter(c => c.text.includes(stale)).map(c => c.href).join(','));
  } catch (e) {
    ok(`${lang} 打开首页成功`, false, e.message);
  } finally {
    if (t) { try { await fetch(`${CDP}/json/close/${t.tab.id}`); } catch {} t.ws.close(); }
  }
}
console.log(`结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
