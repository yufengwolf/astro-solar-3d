/**
 * 星座天球视角自检：
 *  1. 88 星座数据完整（中文名/英文名/亮星/连线）
 *  2. 每颗星的 ra/dec 在合法范围；连线端点都能在本星座找到 HIP
 *  3. 天球方向是单位向量、相机在球心、target 指向星座中心
 *  4. 生产工厂 makeConstellationView 能直接产出可渲染配置
 *  5. 信息卡反查：心宿二 / 天狼星 / 北极星等能找到正确星座
 *
 * 用法：npm run check:constellations
 */
import {
  CONSTELLATIONS, CELESTIAL_RADIUS,
} from '../src/data/constellations.js';
import {
  makeAllSkyView, makeConstellationView, isConstellationNode,
  constellationOfName, constellationOfHip, constellationOfDef,
  celestialDirection, spectralColor,
} from '../src/systems/constellation.js';
import { NODES, byId } from '../src/universe.js';

let problems = 0;
const fail = (m) => { problems++; console.log('   [!] ' + m); };
const ok = (m) => console.log('   · ' + m);

if (CONSTELLATIONS.length !== 88) fail(`星座数应为 88，实际 ${CONSTELLATIONS.length}`);
const ids = new Set();
let totalStars = 0, totalEdges = 0;

for (const c of CONSTELLATIONS) {
  if (ids.has(c.id)) fail(`星座 id 重复: ${c.id}`);
  ids.add(c.id);
  if (!c.zh || !c.en || !c.abbr) fail(`${c.id} 缺中文/英文/缩写名`);
  if (c.stars.length === 0) fail(`${c.id} 没有亮星`);
  if (c.edges.length === 0) fail(`${c.id} 没有连线（Stellarium 数据缺失？）`);

  const hips = new Set(c.stars.map((s) => s.hip));
  let zhCount = 0;
  for (const s of c.stars) {
    if (typeof s.zhName === 'string') zhCount++;
    else fail(`${c.id} HIP ${s.hip} 缺 zhName 字段`);
    // 中国星名必须是汉字开头（含 CJK 扩展区，如 𫓧锧），不允许英文或拼音混入
    if (s.zhName && !/^\p{Script=Han}/u.test(s.zhName)) {
      fail(`${c.id} HIP ${s.hip} 中国星名不是汉字: ${s.zhName}`);
    }
    if (!Number.isInteger(s.hip) || s.hip <= 0) fail(`${c.id} 非法 HIP: ${s.hip}`);
    if (!(s.ra >= 0 && s.ra < 360)) fail(`${c.id} HIP ${s.hip} ra 越界: ${s.ra}`);
    if (!(s.dec >= -90 && s.dec <= 90)) fail(`${c.id} HIP ${s.hip} dec 越界: ${s.dec}`);
    if (!(s.mag > -2 && s.mag < 10)) fail(`${c.id} HIP ${s.hip} 星等异常: ${s.mag}`);
    const d = celestialDirection(s.ra, s.dec);
    const len = Math.hypot(...d);
    if (Math.abs(len - 1) > 1e-9) fail(`${c.id} HIP ${s.hip} 方向非单位向量: ${len}`);
  }
  for (const [a, b] of c.edges) {
    if (!hips.has(a) || !hips.has(b)) fail(`${c.id} 连线端点不在星表: ${a}-${b}`);
  }
  if (zhCount !== c.stars.length) fail(`${c.id} zhName 字段覆盖不全: ${zhCount}/${c.stars.length}`);
  totalStars += c.stars.length;
  totalEdges += c.edges.length;

  // 生产工厂：必须能直接产出可渲染配置
  try {
    const sys = makeConstellationView(c.id);
    // 座内全部成员都是可点选天体：用户进来看星座，不是看几个孤立锚点。
    const expectBodies = c.stars.length;
    if (!Array.isArray(sys.bodies) || sys.bodies.length !== expectBodies) {
      fail(`${c.id} 工厂 bodies 数量不符: ${sys.bodies?.length}/${expectBodies}`);
    }
    if (sys.celestial?.constellationId !== c.id || sys.celestial?.members !== expectBodies) {
      fail(`${c.id} 星座成员元数据缺失: ${JSON.stringify(sys.celestial)}`);
    }
    if (!Array.isArray(sys.lineSegments) || sys.lineSegments.length !== c.edges.length) {
      fail(`${c.id} 工厂连线数量不符: ${sys.lineSegments.length}/${c.edges.length}`);
    }
    if (sys.faintStars?.count + sys.bodies.length !== c.stars.length) {
      fail(`${c.id} 星点拆分不守恒: ${sys.faintStars?.count}+${sys.bodies.length}/${c.stars.length}`);
    }
    if (sys.camera?.explicit !== true) fail(`${c.id} 相机未用 explicit 位姿`);
    if (sys.camera.position.some((v) => v !== 0)) fail(`${c.id} 相机不在球心`);
    const tl = Math.hypot(...sys.camera.target);
    if (Math.abs(tl - CELESTIAL_RADIUS) > 1e-6) fail(`${c.id} 视线目标不在天球面: ${tl}`);
    if (sys.lockCamera !== true) fail(`${c.id} 未锁定相机推拉`);
    for (const b of sys.bodies) {
      const r = Math.hypot(...b.celestialPos);
      if (Math.abs(r - CELESTIAL_RADIUS) > 1e-4) fail(`${c.id} ${b.id} 未落在天球面: ${r}`);
      if (b.constellationId !== c.id) fail(`${c.id} ${b.id} 缺星座归属`);
    }
  } catch (e) { fail(`${c.id} 工厂抛错: ${e.message}`); }

  if (!isConstellationNode(c.id)) fail(`${c.id} 未注册为星座节点`);
  const node = byId(c.id);
  if (!node || node.parent !== 'sky') fail(`${c.id} 层级节点缺失或 parent 不是 sky`);
}

// 全天星空：88 个星座名标签都带入口，点击直达对应星座天球视角
const allSky = makeAllSkyView();
const conLinks = (allSky.skyLabels ?? []).filter((l) => l.id?.startsWith('constel:') && l.constel);
if (conLinks.length !== 88) fail(`全天星空星座入口应为 88，实际 ${conLinks.length}`);
for (const l of conLinks) {
  if (l.href !== `cosmos.html?node=${l.constel}`) fail(`${l.constel} 星座入口 href 错误: ${l.href}`);
}
// 聚焦索引：每座都有中心方向、连线段号、成员点号；左栏点击只改当前天球
const focusMap = allSky.constelFocus ?? {};
if (Object.keys(focusMap).length !== 88) fail(`全天星空聚焦索引应为 88，实际 ${Object.keys(focusMap).length}`);
for (const c of CONSTELLATIONS) {
  const f = focusMap[c.id];
  if (!f) { fail(`${c.id} 缺聚焦索引`); continue; }
  if (!Array.isArray(f.center) || Math.abs(Math.hypot(...f.center) - 1) > 1e-9) {
    fail(`${c.id} 聚焦中心非单位方向: ${f.center}`);
  }
  if (f.lines.length !== c.edges.length) fail(`${c.id} 聚焦连线段数不符: ${f.lines.length}/${c.edges.length}`);
  if (f.stars.length !== c.stars.length) fail(`${c.id} 聚焦成员点数不符: ${f.stars.length}/${c.stars.length}`);
}

// 信息卡反查（真实星名 → 星座）
const cases = [
  ['Antares', 'sco'], ['Sirius', 'cma'], ['Polaris', 'umi'],
  ['Spica', 'vir'], ['Vega', 'lyr'], ['Betelgeuse', 'ori'],
  ['Deneb', 'cyg'], ['Altair', 'aql'], ['Regulus', 'leo'],
];
for (const [name, expect] of cases) {
  const got = constellationOfName(name);
  if (got !== expect) fail(`${name} 反查得到 ${got}，期望 ${expect}`);
}
if (constellationOfHip(80763) !== 'sco') fail('HIP 80763（心宿二）反查不是天蝎座');
if (constellationOfDef({ nameEn: 'Antares', name: '心宿二' }) !== 'sco') fail('def 反查心宿二失败');
if (constellationOfDef({ id: 'hip_80763' }) !== 'sco') fail('HIP def 反查心宿二失败');
// 银河系页真实 def：中文名带星座标注 / 或只有中文名，靠坐标兜底
if (constellationOfDef({ name: '心宿二（天蝎座 α）', ra: 247.3519, dec: -26.4319 }) !== 'sco') fail('银河系页心宿二反查失败');
if (constellationOfDef({ name: '北极星（勾陈一）', ra: 37.9542, dec: 89.2642 }) !== 'umi') fail('北极星坐标反查失败');
if (constellationOfDef({ name: '天狼星', ra: 101.2872, dec: -16.7161 }) !== 'cma') fail('天狼星坐标反查失败');
ok(`反查用例 ${cases.length + 2} 项通过`);

// 中国传统星名抽查（英文模式走英文 proper，中文模式必须走星官名）
const zhCases = [
  ['sco', 80763, '心宿二'],   // Antares
  ['ori', 27989, '参宿四'],   // Betelgeuse
  ['gem', 31681, '井宿三'],   // Alhena
  ['uma', 62956, '北斗五'],   // Alioth
];
for (const [id, hip, expect] of zhCases) {
  const star = CONSTELLATIONS.find((c) => c.id === id).stars.find((s) => s.hip === hip);
  if (!star || star.zhName !== expect) fail(`${id} HIP ${hip} 中国星名应为 ${expect}，实际 ${star?.zhName}`);
}
ok(`中国星名用例 ${zhCases.length} 项通过`);

if (spectralColor('M1Ib') === spectralColor('B0V')) fail('光谱配色未区分 O/B 与 M');

const skyNode = NODES.find((n) => n.id === 'sky');
if (!skyNode || skyNode.parent !== 'milkyway') fail('sky 分组节点未挂在 milkyway 下');
if (NODES.filter((n) => !n.parent).length !== 1) fail('注册表单根约束被破坏');

console.log(`星座视角校验通过：${CONSTELLATIONS.length} 星座 / ${totalStars} 颗亮星 / ${totalEdges} 段连线 / ${NODES.length} 节点`);
if (problems) {
  console.log(`失败 ${problems} 项`);
  process.exit(1);
}
