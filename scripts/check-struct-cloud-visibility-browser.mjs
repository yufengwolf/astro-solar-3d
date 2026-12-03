/**
 * 真实 Chrome CDP 验证「结构背景层按档位裁剪可见性」：
 * 解决「星点穿视图 / 可观测宇宙球体挂到拉尼亚及以下 / 拉尼亚结构一直往下显示」。
 *
 * 根因：宇宙层级页的结构背景层（宇宙网 / 拉尼亚流域 / 星系团 / 可观测宇宙
 * 视界球壳+边界球 / 2MRS / 深空星表）原先只调点尺寸、从不按档位裁剪可见性，
 * 缩到远小于跨度的内档时退化成尺度错乱的零散星点「穿视图」。
 *
 * 修复：structCloudVisible(i) 要求 TIERS[i].spanLy >= TIERS[0].spanLy * 0.5，
 * 即仅全景档(i=0)显示，内档(i>=1)整体隐藏，只留通用星场背景与可点击锚点。
 *
 * 验证点：
 *  A. 可观测宇宙页(universe)：全景档 galaxyField/视界球可见；切到内档整体隐藏；切回恢复
 *  B. 拉尼亚凯亚页(laniakea)：全景档结构可见；切到内档隐藏；切回恢复
 *  C. 银河系本地星场页(galaxy)：无 galaxy.kind，structCloud.hasKind=false，不受裁剪影响
 *  D. 全程无 JS 异常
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
    const pending = new Map(); const errors = []; let seq = 0;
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
        const txt = msg.params.entry.text || ''; const url = msg.params.entry.url || '';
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
const ev = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

let bad = 0;
const check = (cond, msg) => { if (!cond) { console.log(`  [FAIL] ${msg}`); bad++; } else console.log(`  [OK] ${msg}`); };

/** 读取当前结构背景层可见性快照 */
const readStruct = (c) => ev(c, `JSON.stringify(window.__astro.state.structCloud)`);

/** 触发跃迁到指定档位并等待切档完成（warpTo 播 5s 动画，峰值切档） */
async function warpToTierAndWait(c, tier) {
  await ev(c, `window.__astro.warpTo(${tier})`);
  // 跃迁 5s，峰值在中段切档；多等一段确保落定
  await sleep(6500);
}

// ---------- A. 可观测宇宙页 ----------
{
  console.log('\n=== A. 可观测宇宙页：视界球只在全景档显示 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=universe&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(4500); // 等 3D 场景 + 异步点云加载

    const s0 = JSON.parse(await readStruct(c));
    console.log(`  全景档 structCloud: ${JSON.stringify(s0)}`);
    check(s0.hasKind === true, '可观测宇宙页 galaxy.kind 存在（结构背景层生效）');
    check(s0.galaxyField === true, '全景档 galaxyField（含视界球壳+边界球）可见');

    // 切到内档（tier 1，跨度降 10×，远小于结构跨度）
    await warpToTierAndWait(c, 1);
    const s1 = JSON.parse(await readStruct(c));
    console.log(`  内档 structCloud: ${JSON.stringify(s1)}`);
    check(s1.galaxyField === false, '内档 galaxyField 整体隐藏（视界球不再穿视图）');

    // 切回全景档
    await warpToTierAndWait(c, 0);
    const s0b = JSON.parse(await readStruct(c));
    check(s0b.galaxyField === true, '切回全景档 galaxyField 恢复可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- B. 拉尼亚凯亚页 ----------
{
  console.log('\n=== B. 拉尼亚凯亚页：流域结构只在全景档显示 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=laniakea&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(4500);

    const s0 = JSON.parse(await readStruct(c));
    console.log(`  全景档 structCloud: ${JSON.stringify(s0)}`);
    check(s0.hasKind === true, '拉尼亚凯亚页 galaxy.kind 存在');
    check(s0.galaxyField === true, '全景档 galaxyField（拉尼亚流域）可见');

    await warpToTierAndWait(c, 2); // 切到更内档
    const s2 = JSON.parse(await readStruct(c));
    console.log(`  内档 structCloud: ${JSON.stringify(s2)}`);
    check(s2.galaxyField === false, '内档 galaxyField 隐藏（拉尼亚结构不再往下穿视图）');

    await warpToTierAndWait(c, 0);
    const s0b = JSON.parse(await readStruct(c));
    check(s0b.galaxyField === true, '切回全景档 galaxyField 恢复可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- C. 银河系本地星场页：不受裁剪影响 ----------
{
  console.log('\n=== C. 银河系本地星场页：结构裁剪不介入 ===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(4500);

    const s0 = JSON.parse(await readStruct(c));
    console.log(`  银河系页 structCloud: ${JSON.stringify(s0)}`);
    check(s0.hasKind === false, '银河系页无 galaxy.kind（走 buildMilkyWayHaze，不裁剪）');
    check(s0.galaxyField === true, '银河系页 galaxyField（银盘辉光）始终可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

writeFileSync('.tmp/struct-cloud-visibility-check.txt', `bad=${bad}\n`);
console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
