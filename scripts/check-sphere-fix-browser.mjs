/**
 * 验证两步修复「拉尼亚凯亚等宇宙层级页的球体问题」：
 *
 * 第一步：宇宙层级页关闭 skyPoints 装饰星壳
 *   - skyPoints（半径 120 球壳，2400 点）是给本地页（太阳系/银河系）做远景
 *     背景的装饰层，在宇宙层级页（galaxy.kind 存在）尺度错乱，形成与真实
 *     结构无关的球壳。修复后宇宙层级页不应存在 skyPoints。
 *
 * 第二步：调整成熟包筛选方式，不独立成球
 *   - deep:cf4 / deep:2mpp 原用球体积筛选（dx²+dy²+dz² ≤ r²），径向密度
 *     集中在边缘桶，视觉上自成球体。修复后筛选半径缩到 0.45 倍 + 降点数/
 *     透明度，径向密度应更均匀（不再集中在边缘桶）。
 *
 * 验证点：
 *  A. 拉尼亚凯亚页：skyPoints 不存在；galaxyField 网状结构可见；无 JS 异常
 *  B. 拉尼亚凯亚页：deep:cf4 / deep:2mpp 径向密度不集中在边缘（<60%）
 *  C. 可观测宇宙页：skyPoints 不存在；galaxyField 可见；无 JS 异常
 *  D. 银河系本地页：skyPoints 仍存在（本地页不受影响）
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
 * 在页面内遍历场景，收集指定名称的 Points 对象的统计信息：
 * 返回 { name, count, bbox: {min,max,center,radius}, radialBuckets: [10] }
 * radialBuckets 是径向密度直方图（10 桶，从中心到边缘）。
 */
const collectCloudStats = async (c, name) => {
  const code = `(() => {
    const scene = window.__astro?.scene;
    if (!scene) return null;
    let obj = null;
    scene.traverse((o) => { if (o.isPoints && o.name === ${JSON.stringify(name)}) obj = o; });
    if (!obj) return null;
    const pos = obj.geometry.attributes.position;
    const n = pos.count;
    const arr = pos.array;
    let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
    for (let i=0;i<n;i++){
      const x=arr[i*3],y=arr[i*3+1],z=arr[i*3+2];
      if(x<minX)minX=x; if(y<minY)minY=y; if(z<minZ)minZ=z;
      if(x>maxX)maxX=x; if(y>maxY)maxY=y; if(z>maxZ)maxZ=z;
    }
    const cx=(minX+maxX)/2, cy=(minY+maxY)/2, cz=(minZ+maxZ)/2;
    const rx=(maxX-minX)/2, ry=(maxY-minY)/2, rz=(maxZ-minZ)/2;
    const radius=Math.hypot(rx,ry,rz);
    // 径向密度直方图（以包围球中心为原点）
    const buckets=new Array(10).fill(0);
    for(let i=0;i<n;i++){
      const x=arr[i*3]-cx, y=arr[i*3+1]-cy, z=arr[i*3+2]-cz;
      const d=Math.hypot(x,y,z);
      const idx=Math.min(9, Math.floor(d/radius*10));
      buckets[idx]++;
    }
    const total=buckets.reduce((a,b)=>a+b,0);
    const edge = buckets.slice(6).reduce((a,b)=>a+b,0)/total;
    return { name: obj.name, count: n, bbox:{minX,minY,minZ,maxX,maxY,maxZ,center:{x:cx,y:cy,z:cz},rx,ry,rz,radius}, radialBuckets: buckets.map(v=>v/total), edgeRatio: edge };
  })()`;
  return await ev(c, code);
};

/** 检查场景中是否存在指定名称的对象 */
const hasObject = async (c, name) => {
  const code = `(() => {
    const scene = window.__astro?.scene;
    if (!scene) return false;
    let found = false;
    scene.traverse((o) => { if (found) return; if (o.isPoints && o.name === ${JSON.stringify(name)}) found = true; });
    return found;
  })()`;
  return await ev(c, code);
};

/** 检查 galaxyField 是否存在且可见（通过 structCloud 状态 + fieldPoints） */
const checkGalaxyField = async (c) => {
  const code = `(() => {
    const st = window.__astro?.state;
    if (!st) return { exists: false, visible: false, count: 0 };
    const sc = st.structCloud;
    return {
      exists: sc?.hasKind === true,
      visible: sc?.galaxyField === true,
      count: st.fieldPoints ?? 0,
    };
  })()`;
  return await ev(c, code);
};

// ---------- A. 拉尼亚凯亚页 ----------
{
  console.log('\n=== A. 拉尼亚凯亚页：skyPoints 不存在 + galaxyField 可见 + 无异常 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=laniakea&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(6000); // 等 3D 场景 + 异步点云加载（CF4/2M++ 数据较大）

    // skyPoints 不应存在
    const skyExists = await hasObject(c, ''); // skyPoints 没有 name，用另一种方式
    // skyPoints 没有 name，需要按特征识别：半径 120、2400 点的 Points
    const skyCheck = await ev(c, `(() => {
      const scene = window.__astro?.scene;
      if (!scene) return { found: false };
      // skyPoints 是无 name 的 Points，特征：2400 点，半径~120
      let found = null;
      scene.traverse((o) => {
        if (found) return;
        if (!o.isPoints || o.name) return;
        const pos = o.geometry?.attributes?.position;
        if (!pos || pos.count !== 2400) return;
        found = o;
      });
      if (!found) return { found: false };
      const pos = found.geometry.attributes.position;
      const arr = pos.array;
      let maxR = 0;
      for (let i=0;i<pos.count;i++) {
        const x=arr[i*3],y=arr[i*3+1],z=arr[i*3+2];
        const r=Math.hypot(x,y,z);
        if(r>maxR)maxR=r;
      }
      return { found: true, maxR };
    })()`);
    check(!skyCheck.found, `宇宙层级页不创建 skyPoints 装饰星壳${skyCheck.found ? '（maxR=' + skyCheck.maxR.toFixed(1) + '，仍存在！）' : ''}`);

    // galaxyField 应存在且可见
    const gf = await checkGalaxyField(c);
    console.log(`  galaxyField: ${JSON.stringify(gf)}`);
    check(gf.exists, '拉尼亚凯亚页 galaxyField 存在');
    check(gf.visible, '拉尼亚凯亚页 galaxyField 可见（网状/流域结构）');
    check(gf.count > 10000, `galaxyField 点数足够（${gf.count} > 10000）`);

    // 检查 JS 异常
    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- B. 拉尼亚凯亚页：深空星表径向密度 ----------
{
  console.log('\n=== B. 拉尼亚凯亚页：deep:cf4 / deep:2mpp 不独立成球 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=laniakea&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(6000);

    const cf4 = await collectCloudStats(c, 'deep:cf4');
    if (cf4) {
      console.log(`  deep:cf4: count=${cf4.count}, rx=${cf4.bbox.rx.toFixed(2)}, ry=${cf4.bbox.ry.toFixed(2)}, rz=${cf4.bbox.rz.toFixed(2)}, edgeRatio=${cf4.edgeRatio.toFixed(2)}`);
      console.log(`    radialBuckets: ${cf4.radialBuckets.map(v => v.toFixed(2)).join(', ')}`);
      check(cf4.edgeRatio < 0.60, `deep:cf4 径向密度边缘占比 < 60%（实际 ${(cf4.edgeRatio * 100).toFixed(1)}%），不再独立成球`);
      check(cf4.count <= 2000, `deep:cf4 点数降低（${cf4.count} <= 2000）`);
    } else {
      check(false, 'deep:cf4 存在（应加载）');
    }

    const mp2 = await collectCloudStats(c, 'deep:2mpp');
    if (mp2) {
      console.log(`  deep:2mpp: count=${mp2.count}, rx=${mp2.bbox.rx.toFixed(2)}, ry=${mp2.bbox.ry.toFixed(2)}, rz=${mp2.bbox.rz.toFixed(2)}, edgeRatio=${mp2.edgeRatio.toFixed(2)}`);
      console.log(`    radialBuckets: ${mp2.radialBuckets.map(v => v.toFixed(2)).join(', ')}`);
      check(mp2.edgeRatio < 0.60, `deep:2mpp 径向密度边缘占比 < 60%（实际 ${(mp2.edgeRatio * 100).toFixed(1)}%），不再独立成球`);
      check(mp2.count <= 2000, `deep:2mpp 点数降低（${mp2.count} <= 2000）`);
    } else {
      check(false, 'deep:2mpp 存在（应加载）');
    }

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- C. 可观测宇宙页 ----------
{
  console.log('\n=== C. 可观测宇宙页：skyPoints 不存在 + galaxyField 可见 + 无异常 ===');
  const tab = await newTab(`${BASE}/cosmos.html?node=universe&debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(6000);

    const skyCheck = await ev(c, `(() => {
      const scene = window.__astro?.scene;
      if (!scene) return { found: false };
      let found = null;
      scene.traverse((o) => {
        if (found) return;
        if (!o.isPoints || o.name) return;
        const pos = o.geometry?.attributes?.position;
        if (!pos || pos.count !== 2400) return;
        found = o;
      });
      if (!found) return { found: false };
      return { found: true };
    })()`);
    check(!skyCheck.found, '可观测宇宙页不创建 skyPoints 装饰星壳');

    const gf = await checkGalaxyField(c);
    console.log(`  galaxyField: ${JSON.stringify(gf)}`);
    check(gf.exists, '可观测宇宙页 galaxyField 存在');
    check(gf.visible, '可观测宇宙页 galaxyField 可见');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

// ---------- D. 银河系本地页：skyPoints 仍存在 ----------
{
  console.log('\n=== D. 银河系本地页：skyPoints 仍存在（不受影响） ===');
  const tab = await newTab(`${BASE}/galaxy.html?debug=1`);
  let c;
  try {
    c = await connect(tab.webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await sleep(4500);

    const skyCheck = await ev(c, `(() => {
      const scene = window.__astro?.scene;
      if (!scene) return { found: false };
      let found = null;
      scene.traverse((o) => {
        if (found) return;
        if (!o.isPoints || o.name) return;
        const pos = o.geometry?.attributes?.position;
        if (!pos || pos.count !== 2400) return;
        found = o;
      });
      if (!found) return { found: false };
      return { found: true };
    })()`);
    check(skyCheck.found, '银河系本地页 skyPoints 仍存在（本地页远景背景不受影响）');

    check(c.errors.length === 0, `无 JS 异常${c.errors.length ? ': ' + c.errors.slice(0, 2).join(' | ') : ''}`);
  } catch (e) { console.log(`  ERROR ${e.message}`); bad++; }
  finally { c?.close(); await closeTab(tab.id); }
}

writeFileSync('.tmp/sphere-fix-verify.txt', `bad=${bad}\n`);
console.log(`\n=== 汇总：${bad === 0 ? '全部通过' : bad + ' 项失败'} ===`);
process.exit(bad ? 1 : 0);
