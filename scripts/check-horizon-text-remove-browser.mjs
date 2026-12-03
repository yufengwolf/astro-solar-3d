/**
 * 验证「可观测宇宙页移除视界文字标注」：
 *
 * 问题：可观测宇宙页在视界球壳球顶加了一行「视界 / Horizon」文字精灵，
 * 用户要求移除场景内不应该有的文字。
 *
 * 修复：cosmos-field.js 移除视界标注文字精灵的创建代码，以及不再被调用的
 * makeTextSprite 函数。视界球壳（星点球壳）和半透明边界球保留。
 *
 * 验证点：
 *  A. 可观测宇宙页：galaxyField 组内无文字精灵（允许合法的锚点光晕 Sprite，
 *     即 64×64 圆盘贴图 + userData.bodyId）；视界球壳（Points）存在；
 *     边界球（Mesh）存在；galaxyField 可见；无 JS 异常
 *  B. 拉尼亚凯亚页：不受影响，galaxyField 正常，无文字精灵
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

/**
 * 统计场景内 galaxyField 组内的 Sprite 情况。
 *
 * galaxyField 组里合法的 Sprite 是锚点天体光晕：使用 64×64 圆盘贴图
 * （discTexture）且带 userData.bodyId。原「视界 / Horizon」文字精灵使用
 * 按文字宽度动态生成的 CanvasTexture（尺寸非 64×64）且无 bodyId。
 * 因此判定「无文字精灵」= 不存在「贴图尺寸 ≠ 64×64 或无 bodyId」的 Sprite。
 */
const countFieldSprites = async (c) => ev(c, `(() => {
  const scene = window.__astro?.scene;
  if (!scene) return null;
  // galaxyField 是 buildCosmosField 返回的 Group，已命名 'galaxyField'
  let fieldGroup = null;
  scene.traverse((o) => {
    if (fieldGroup) return;
    if (o.isGroup && o.name === 'galaxyField') fieldGroup = o;
  });
  if (!fieldGroup) {
    // 兜底：按含 shell 标记 Points 的 Group 识别（兼容未命名场景）
    scene.traverse((o) => {
      if (fieldGroup) return;
      if (!o.isGroup) return;
      let hasShellPoints = false;
      o.traverse((child) => { if (child.isPoints && child.userData?.shell) hasShellPoints = true; });
      if (hasShellPoints) fieldGroup = o;
    });
  }
  if (!fieldGroup) return { found: false, sprites: 0, textSprites: 0, spriteNames: [] };
  let sprites = 0;
  let textSprites = 0;
  const spriteNames = [];
  fieldGroup.traverse((o) => {
    if (!o.isSprite) return;
    sprites++;
    const name = o.name || '(unnamed)';
    spriteNames.push(name);
    // 文字精灵特征：贴图为 CanvasTexture 且尺寸非 64×64，或没有 bodyId
    const tex = o.material?.map;
    const isDisc = tex && tex.isCanvasTexture && tex.image && tex.image.width === 64 && tex.image.height === 64;
    const hasBodyId = !!o.userData?.bodyId;
    if (!isDisc || !hasBodyId) textSprites++;
  });
  return { found: true, sprites, textSprites, spriteNames };
})()`);

/** 统计场景内各类对象数量（辅助参考） */
const countSceneObjects = async (c) => ev(c, `(() => {
  const scene = window.__astro?.scene;
  if (!scene) return null;
  let sprites = 0, points = 0, meshes = 0;
  scene.traverse((o) => {
    if (o.isSprite) sprites++;
    if (o.isPoints) points++;
    if (o.isMesh) meshes++;
  });
  return { sprites, points, meshes };
})()`);

// ---------- A. 可观测宇宙页 ----------
{
  console.log('\n=== A. 可观测宇宙页：无文字精灵 + 视界球壳/边界球保留 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=universe&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(5000);

    const fieldSprites = await countFieldSprites(c);
    console.log(`  galaxyField 组内 Sprite: ${JSON.stringify(fieldSprites)}`);
    check(fieldSprites.found && fieldSprites.textSprites === 0, `galaxyField 组内无文字精灵（共 ${fieldSprites.sprites} 个 Sprite，其中文字精灵 ${fieldSprites.textSprites} 个${fieldSprites.spriteNames.length ? '：' + fieldSprites.spriteNames.join(',') : ''}）`);

    const objs = await countSceneObjects(c);
    console.log(`  场景对象统计: ${JSON.stringify(objs)}`);
    check(objs.points > 0, `视界球壳等 Points 仍存在（${objs.points} 个 Points 对象）`);
    check(objs.meshes > 0, `半透明边界球等 Mesh 仍存在（${objs.meshes} 个 Mesh 对象）`);

    // galaxyField 仍可见
    const sc = JSON.parse(await ev(c, `JSON.stringify(window.__astro?.state?.structCloud ?? {})`));
    console.log(`  structCloud: ${JSON.stringify(sc)}`);
    check(sc.galaxyField === true, 'galaxyField（含视界球壳+边界球）仍可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- B. 拉尼亚凯亚页：不受影响 ----------
{
  console.log('\n=== B. 拉尼亚凯亚页：不受影响，无文字精灵 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=laniakea&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(5000);

    const fieldSprites = await countFieldSprites(c);
    console.log(`  galaxyField 组内 Sprite: ${JSON.stringify(fieldSprites)}`);
    check(fieldSprites.found && fieldSprites.textSprites === 0, `拉尼亚凯亚页 galaxyField 组内也无文字精灵（共 ${fieldSprites.sprites} 个 Sprite，其中文字精灵 ${fieldSprites.textSprites} 个）`);

    const sc = JSON.parse(await ev(c, `JSON.stringify(window.__astro?.state?.structCloud ?? {})`));
    check(sc.galaxyField === true, 'galaxyField（拉尼亚流域）仍可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

writeFileSync('.tmp/horizon-text-remove-verify.txt', `bad=${bad}\n`);
console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
