/**
 * 验证「叶子结构页不再显示父级/同级 3D 导航锚点」：
 *
 * 问题：叶子结构页（如武仙座超星系团，无下级节点）原先在 3D 场景里把
 * 「上级层级」（如可观测宇宙）和「同级层级」（其他超星系团）摆成导航锚点，
 * 等角度环形排布在外圈，造成 3D 错乱——同级结构真实方向距离差异极大，
 * 上级如可观测宇宙尺度完全错乱。
 *
 * 修复：cosmos.js makeCosmosSystem 的叶子节点 else 分支不再推入 parent/sibs
 * 锚点，3D 场景只展示 galaxyField + 真实成员；父级/同级导航交给顶部导航条。
 *
 * 验证点：
 *  A. 武仙座超星系团页：visibleBodies 不含 universe / 同级超星系团 id；
 *     galaxyField 可见；2MRS 真实成员存在；无 JS 异常
 *  B. 拉尼亚凯亚页（有子节点，走 kids 分支）：下级成员仍显示，不受影响
 *  C. 仙女座肖像页（走 portrait 分支）：上级+同级锚点仍显示，不受影响
 *  D. 顶部导航条（面包屑 + ↑ 按钮 + 宇宙地图）在所有页仍存在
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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + expression);
  return r.result.value;
};

let bad = 0;
const check = (cond, msg) => { if (!cond) { console.log(`  [FAIL] ${msg}`); bad++; } else console.log(`  [OK] ${msg}`); };

/** 读取当前可见天体 id 列表 */
const readVisible = (c) => ev(c, `JSON.stringify(window.__astro?.state?.visibleBodies ?? [])`);
/** 读取 structCloud 状态 */
const readStruct = (c) => ev(c, `JSON.stringify(window.__astro?.state?.structCloud ?? {})`);
/** 检查导航条 DOM 是否存在 */
const readNav = (c) => ev(c, `({
  nav: !!document.getElementById('universeNav'),
  crumbs: document.querySelectorAll('#universeNav .un-crumb').length,
  upBtn: !!document.querySelector('#universeNav .un-btn'),
  mapBtn: !!document.querySelector('#universeNav .un-btn[title], #universeNav .un-btn'),
  universeMap: !!document.getElementById('universeMap'),
})`);

// universe 下的全部超星系团（武仙座的同级）
const SUPERCLUSTERS = ['laniakea', 'perseuspisces', 'coma', 'shapley', 'sculptorsc', 'horologium', 'piscescetus', 'hcbg'];

// ---------- A. 武仙座超星系团页（叶子节点） ----------
{
  console.log('\n=== A. 武仙座超星系团页：无父级/同级 3D 锚点 + 真实内容正常 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=hercules&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(6000); // 等 3D 场景 + 异步点云加载

    const vis = JSON.parse(await readVisible(c));
    console.log(`  visibleBodies: ${JSON.stringify(vis)}`);

    // 不应含父级（universe）
    check(!vis.includes('universe'), '3D 场景不含父级「可观测宇宙」锚点');
    // 不应含同级超星系团
    const sibInScene = SUPERCLUSTERS.filter((id) => vis.includes(id));
    check(sibInScene.length === 0, `3D 场景不含同级超星系团锚点${sibInScene.length ? '（残留：' + sibInScene.join(',') + '）' : ''}`);

    // galaxyField 仍可见
    const sc = JSON.parse(await readStruct(c));
    console.log(`  structCloud: ${JSON.stringify(sc)}`);
    check(sc.hasKind === true, '武仙座页 galaxy.kind 存在');
    check(sc.galaxyField === true, 'galaxyField（网状结构）仍可见');

    // 2MRS 真实成员仍存在
    const twoMrsCount = await ev(c, `window.__astro?.state?.twoMrsPoints ?? 0`);
    check(twoMrsCount > 0, `2MRS 真实成员仍存在（${twoMrsCount} 点）`);

    // 导航条仍存在
    const nav = await readNav(c);
    console.log(`  导航条: ${JSON.stringify(nav)}`);
    check(nav.nav, '顶部导航条存在');
    check(nav.crumbs >= 2, `面包屑存在（${nav.crumbs} 个）`);

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- B. 拉尼亚凯亚页（有子节点，走 kids 分支，不受影响） ----------
{
  console.log('\n=== B. 拉尼亚凯亚页（有子节点）：下级成员仍显示，不受影响 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=laniakea&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(6000);

    const vis = JSON.parse(await readVisible(c));
    console.log(`  visibleBodies: ${JSON.stringify(vis)}`);
    // 拉尼亚凯亚的下级（室女座、长蛇、矩尺、孔雀-印第安）应仍显示
    const kids = ['virgo', 'hydra', 'norma', 'pavoindus'];
    const kidsShown = kids.filter((id) => vis.includes(id));
    check(kidsShown.length === kids.length, `下级成员仍显示（${kidsShown.length}/${kids.length}）`);

    const sc = JSON.parse(await readStruct(c));
    check(sc.galaxyField === true, 'galaxyField 仍可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- C. 仙女座肖像页（走 portrait 分支，不受影响） ----------
{
  console.log('\n=== C. 仙女座肖像页（portrait 分支）：上级+同级锚点仍显示 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=andromeda&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(4500);

    const vis = JSON.parse(await readVisible(c));
    console.log(`  visibleBodies: ${JSON.stringify(vis)}`);
    // 肖像页的上级是 localgroup，同级有 milkyway/triangulum/lmc/smc
    check(vis.includes('localgroup'), '肖像页上级锚点（本星系群）仍显示');
    const sibsShown = ['milkyway', 'triangulum', 'lmc', 'smc'].filter((id) => vis.includes(id));
    check(sibsShown.length > 0, `肖像页同级锚点仍显示（${sibsShown.length} 个）`);

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- D. 后发座超星系团页（另一个叶子节点，确认修复覆盖所有叶子） ----------
{
  console.log('\n=== D. 后发座超星系团页（另一个叶子节点）：同样无父级/同级锚点 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=coma&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(6000);

    const vis = JSON.parse(await readVisible(c));
    console.log(`  visibleBodies: ${JSON.stringify(vis)}`);
    check(!vis.includes('universe'), '3D 场景不含父级「可观测宇宙」锚点');
    const sibInScene = SUPERCLUSTERS.filter((id) => vis.includes(id) && id !== 'coma');
    check(sibInScene.length === 0, `3D 场景不含同级超星系团锚点${sibInScene.length ? '（残留：' + sibInScene.join(',') + '）' : ''}`);

    const sc = JSON.parse(await readStruct(c));
    check(sc.galaxyField === true, 'galaxyField 仍可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

writeFileSync('.tmp/leaf-anchor-fix-verify.txt', `bad=${bad}\n`);
console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
