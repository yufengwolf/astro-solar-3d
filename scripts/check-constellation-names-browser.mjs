/**
 * 真实浏览器验证星座视角的中英文星名：
 *  中文 → 心宿二 / 尾宿八（中国传统星官名）
 *  英文 → Antares / Shaula（英文 proper 名）
 * 用法：需先启动 _serve.mjs 与 headless Chrome(:9222)
 */
const CDP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:8123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(lang) {
  const url = `${BASE}/cosmos.html?node=sco&lang=${lang}&debug=1`;
  const t = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let seq = 0; const pend = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((r) => {
    const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  await sleep(6000);
  const r = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      lang: new URLSearchParams(location.search).get('lang'),
      labels: [...document.querySelectorAll('#bodyNav .bn-name')]
        .map(e => e.textContent.trim()).filter(Boolean).slice(0, 12),
      state: window.__astro?.state?.celestial?.abbr ?? null,
      bodyCount: window.__astro?.state?.visibleBodies?.length ?? null,
      extraStarLabels: document.querySelectorAll('#bodyLabels .bl-item[data-id^="starlabel:"]').length
    })`,
    returnByValue: true,
  });
  await ws.close();
  await fetch(`${CDP}/json/close/${t.id}`);
  return JSON.parse(r.result.value);
}

const zh = await open('zh-CN');
const en = await open('en');
console.log('中文:', JSON.stringify(zh));
console.log('英文:', JSON.stringify(en));

const zhText = zh.labels.join(' ');
const enText = en.labels.join(' ');
let bad = 0;
if (!zhText.includes('心宿二')) { console.error('[!] 中文菜单无「心宿二」'); bad++; }
if (/Antares|Shaula/.test(zhText)) { console.error('[!] 中文菜单混入英文星名'); bad++; }
if (!enText.includes('Antares')) { console.error('[!] 英文菜单无「Antares」'); bad++; }
if (/心宿二|尾宿八/.test(enText)) { console.error('[!] 英文菜单混入中文星名'); bad++; }
// 单星座页现在还在真实星点旁标注更多恒星（天蝎座 4 颗），不只有可点锚点。
for (const [lang, r] of [['中文', zh], ['英文', en]]) {
  if (r.extraStarLabels < 4) { console.error(`[!] ${lang}单座星名标注过少: ${r.extraStarLabels}`); bad++; }
}
if (bad) { console.error(`失败 ${bad} 项`); process.exit(1); }
console.log('中英文星名浏览器验证通过');
