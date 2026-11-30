/**
 * 星座视角数据构建：从 astro-catalog-db 的 HYG 权威表提取 88 星座亮星，
 * 并用 Stellarium 的传统星图连线连接成图案，同时注入中国传统星名。
 *
 * 数据性质（务必区分）：
 *  · 恒星位置/星等/光谱 = HYG v3.7（Hipparcos/Yale/Gliese）—— 观测事实。
 *  · 星座归属 con = HYG 的 IAU 88 星座分区 —— 权威边界。
 *  · 连线 = Stellarium skycultures/modern_iau/index.json 的 lines
 *           —— 西方传统星图约定，IAU 不定义连线，非观测事实。
 *  · zhName = Stellarium skycultures/chinese/star_names.zh_CN.fab 的
 *            HIP ↔ 中国星官名（心宿二 / 井宿八 / 北河三 等）——文化命名约定。
 *
 * 用法：node scripts/fetch-constellations.mjs [--offline]
 *  默认从上游下载并缓存到 scripts/cache/；--offline 只用缓存。
 *  连线/星名缺失不会编造：连线为空的星座自检会报出，无中国星名的星 zhName 为空。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SQLITE = path.resolve(ROOT, '../../astro-catalog-db/data/db/astro.sqlite');
const CACHE = path.join(ROOT, 'scripts/cache/stellarium-modern-iau-index.json');
const ZH_CACHE = path.join(ROOT, 'scripts/cache/stellarium-chinese-star-names.fab');
const OUT = path.join(ROOT, 'src/data/constellations.js');
const PY = 'C:/Users/99432/.venv/Scripts/python.exe';

const MAG_LIMIT = 6.5;
// Stellarium 新版把连线内联在 skycultures/modern_iau/index.json 的
// constellations[].lines（折线路径数组）里，不再提供独立 constellationship.fab。
const INDEX_URL =
  'https://api.github.com/repos/Stellarium/stellarium/contents/' +
  'skycultures/modern_iau/index.json?ref=master';
const ZH_URL =
  'https://api.github.com/repos/Stellarium/stellarium/contents/' +
  'skycultures/chinese/star_names.zh_CN.fab?ref=master';

// IAU 88 星座：缩写 → [中文名, 英文名]（《天文学名词》标准译名）
export const CONSTEL_NAMES = {
  And: ['仙女座', 'Andromeda'], Ant: ['唧筒座', 'Antlia'], Aps: ['天燕座', 'Apus'],
  Aql: ['天鹰座', 'Aquila'], Aqr: ['宝瓶座', 'Aquarius'], Ara: ['天坛座', 'Ara'],
  Ari: ['白羊座', 'Aries'], Aur: ['御夫座', 'Auriga'], Boo: ['牧夫座', 'Boötes'],
  Cae: ['雕具座', 'Caelum'], Cam: ['鹿豹座', 'Camelopardalis'], Cnc: ['巨蟹座', 'Cancer'],
  CVn: ['猎犬座', 'Canes Venatici'], CMa: ['大犬座', 'Canis Major'],
  CMi: ['小犬座', 'Canis Minor'], Cap: ['摩羯座', 'Capricornus'],
  Car: ['船底座', 'Carina'], Cas: ['仙后座', 'Cassiopeia'], Cen: ['半人马座', 'Centaurus'],
  Cep: ['仙王座', 'Cepheus'], Cet: ['鲸鱼座', 'Cetus'], Cha: ['蝘蜓座', 'Chamaeleon'],
  Cir: ['圆规座', 'Circinus'], Col: ['天鸽座', 'Columba'], Com: ['后发座', 'Coma Berenices'],
  CrA: ['南冕座', 'Corona Australis'], CrB: ['北冕座', 'Corona Borealis'],
  Crv: ['乌鸦座', 'Corvus'], Crt: ['巨爵座', 'Crater'], Cru: ['南十字座', 'Crux'],
  Cyg: ['天鹅座', 'Cygnus'], Del: ['海豚座', 'Delphinus'], Dor: ['剑鱼座', 'Dorado'],
  Dra: ['天龙座', 'Draco'], Equ: ['小马座', 'Equuleus'], Eri: ['波江座', 'Eridanus'],
  For: ['天炉座', 'Fornax'], Gem: ['双子座', 'Gemini'], Gru: ['天鹤座', 'Grus'],
  Her: ['武仙座', 'Hercules'], Hor: ['时钟座', 'Horologium'], Hya: ['长蛇座', 'Hydra'],
  Hyi: ['水蛇座', 'Hydrus'], Ind: ['印第安座', 'Indus'], Lac: ['蝎虎座', 'Lacerta'],
  Leo: ['狮子座', 'Leo'], LMi: ['小狮座', 'Leo Minor'], Lep: ['天兔座', 'Lepus'],
  Lib: ['天秤座', 'Libra'], Lup: ['豺狼座', 'Lupus'], Lyn: ['天猫座', 'Lynx'],
  Lyr: ['天琴座', 'Lyra'], Men: ['山案座', 'Mensa'], Mic: ['显微镜座', 'Microscopium'],
  Mon: ['麒麟座', 'Monoceros'], Mus: ['苍蝇座', 'Musca'], Nor: ['矩尺座', 'Norma'],
  Oct: ['南极座', 'Octans'], Oph: ['蛇夫座', 'Ophiuchus'], Ori: ['猎户座', 'Orion'],
  Pav: ['孔雀座', 'Pavo'], Peg: ['飞马座', 'Pegasus'], Per: ['英仙座', 'Perseus'],
  Phe: ['凤凰座', 'Phoenix'], Pic: ['绘架座', 'Pictor'], Psc: ['双鱼座', 'Pisces'],
  PsA: ['南鱼座', 'Piscis Austrinus'], Pup: ['船尾座', 'Puppis'], Pyx: ['罗盘座', 'Pyxis'],
  Ret: ['网罟座', 'Reticulum'], Sge: ['天箭座', 'Sagitta'], Sgr: ['人马座', 'Sagittarius'],
  Sco: ['天蝎座', 'Scorpius'], Scl: ['玉夫座', 'Sculptor'], Sct: ['盾牌座', 'Scutum'],
  Ser: ['巨蛇座', 'Serpens'], Sex: ['六分仪座', 'Sextans'], Tau: ['金牛座', 'Taurus'],
  Tel: ['望远镜座', 'Telescopium'], Tri: ['三角座', 'Triangulum'],
  TrA: ['南三角座', 'Triangulum Australe'], Tuc: ['杜鹃座', 'Tucana'],
  UMa: ['大熊座', 'Ursa Major'], UMi: ['小熊座', 'Ursa Minor'],
  Vel: ['船帆座', 'Vela'], Vir: ['室女座', 'Virgo'], Vol: ['飞鱼座', 'Volans'],
  Vul: ['狐狸座', 'Vulpecula'],
};

export const CELESTIAL_RADIUS = 100;

// 从 Stellarium modern_iau index.json 解析折线 → 边对。
// lines 形如 [[677,3092,5447,9640], [113726,116631,...]]，
// 每段是连续的 HIP 路径，相邻两点组成一条连线（不跨段连接）。
function parseIndex(raw) {
  const json = JSON.parse(raw);
  if (!Array.isArray(json.constellations)) throw new Error('index.json 缺少 constellations 数组');
  const out = {};
  for (const c of json.constellations) {
    const m = /^CON\s+\S+\s+(\S+)$/.exec(c.id || '');
    if (!m) continue;
    const abbr = m[1];
    const edges = [];
    for (const path of c.lines || []) {
      for (let i = 0; i + 1 < path.length; i++) {
        if (path[i] !== path[i + 1]) edges.push([path[i], path[i + 1]]);
      }
    }
    out[abbr] = edges;
  }
  return out;
}

// GitHub API 的 contents 返回 base64；用 Python + 代理拉（Node fetch 在本机代理下不稳）。
function downloadText(url) {
  const code = `
import urllib.request, json, base64, sys
url = ${JSON.stringify(url)}
proxy = urllib.request.ProxyHandler({'https': 'http://127.0.0.1:63536'})
op = urllib.request.build_opener(proxy)
req = urllib.request.Request(url, headers={'User-Agent': 'astro-build'})
d = json.load(op.open(req, timeout=40))
sys.stdout.write(base64.b64decode(d['content']).decode('utf8'))
`;
  return execFileSync(PY, ['-c', code], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function getCached(cachePath, url, offline, validate) {
  if (fs.existsSync(cachePath)) return fs.readFileSync(cachePath, 'utf8');
  if (offline) throw new Error('离线模式且缓存不存在：' + cachePath);
  const raw = downloadText(url);
  validate(raw);
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, raw, 'utf8');
  return raw;
}

function getIndex(offline) {
  return getCached(CACHE, INDEX_URL, offline, (raw) => {
    if (!Array.isArray(JSON.parse(raw).constellations)) throw new Error('index.json 缺少 constellations 数组');
  });
}

// Stellarium chinese/star_names.zh_CN.fab：每行 `HIP|_("中文名") 置信度`。
// 一颗星可能有多个名字（心宿二 / 大火），优先取「X宿N」式的星官名，
// 其次取第一个不含问号的名字（问号 = 上游存疑）。
function parseChineseNames(raw) {
  const map = new Map();
  const re = /(\d+)\|_\("([^"]+)"\)/g;
  let m;
  while ((m = re.exec(raw))) {
    const hip = Number(m[1]);
    const name = m[2];
    if (!map.has(hip)) map.set(hip, []);
    map.get(hip).push(name);
  }
  const pick = (arr) => {
    const official = arr.find((n) => /宿[一二三四五六七八九十]/.test(n) && !n.includes('?'));
    if (official) return official;
    // Stellarium 用尾部 ? 标记「星名存疑」（置信度=2），不是名字的一部分；
    // 展示时去掉问号，避免界面上出现「四辅四?」这种不伦不类的标签。
    const clean = (n) => n.replace(/[?？]+$/, '').trim();
    return clean(arr.find((n) => !n.includes('?')) ?? arr[0]);
  };
  const out = new Map();
  for (const [hip, arr] of map) out.set(hip, pick(arr));
  return out;
}

function getChineseNames(offline) {
  return parseChineseNames(getCached(ZH_CACHE, ZH_URL, offline, (raw) => {
    if (!/(\d+)\|_\("/.test(raw)) throw new Error('中国星名文件不是 fab 格式');
  }));
}

function readHyg() {
  const code = `
import sqlite3, json
con = sqlite3.connect(${JSON.stringify(SQLITE)})
rows = con.execute("""
  SELECT hip, proper, bayer, con, ra, dec, mag, spect
  FROM hyg_raw
  WHERE con != '' AND hip != '' AND cast(mag as real) <= ${MAG_LIMIT}
  ORDER BY con, cast(mag as real)
""").fetchall()
print(json.dumps(rows, ensure_ascii=False))
`;
  return JSON.parse(execFileSync(PY, ['-c', code], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
}

function build(rows, edgesByAbbr, zhNames) {
  const byHip = new Map();
  const constellations = {};
  for (const [hip, proper, bayer, abbr, ra, dec, mag, spect] of rows) {
    if (!CONSTEL_NAMES[abbr]) continue;
    const rec = {
      hip: Number(hip),
      con: abbr,   // 遍历时 abbr 就是这颗星的 HYG con
      name: proper || '',
      zhName: zhNames.get(Number(hip)) || '',
      bayer: bayer || '',
      ra: +(Number(ra) * 15).toFixed(6),
      dec: Number(dec),
      mag: Number(mag),
      spect: spect || '',
    };
    byHip.set(rec.hip, rec);
    (constellations[abbr] ??= []).push(rec);
  }

  const out = [];
  for (const [abbr, list] of Object.entries(constellations)) {
    // 连线端点允许跨星座边界：Stellarium 的图案会在相邻星座「借」一颗亮星
    // （如船尾座/罗盘座共用 HIP 39429，飞马座四边形角上的 Alpheratz 归仙女座）。
    // 端点只要在本 mag 阈值的 HYG 亮星全集里即可；不在本星座 stars 里的端点
    // 仍要补进 stars，否则画面上连线会指向一个不存在的点。
    const edges = [];
    for (const [a, b] of edgesByAbbr[abbr] ?? []) {
      if (!byHip.has(a) || !byHip.has(b)) continue;
      edges.push([a, b]);
      for (const hip of [a, b]) {
        if (!list.some((s) => s.hip === hip)) list.push(byHip.get(hip));
      }
    }
    list.sort((x, y) => x.mag - y.mag);
    const [zh, en] = CONSTEL_NAMES[abbr];
    out.push({
      id: abbr.toLowerCase(), abbr, zh, en,
      stars: list, edges,
      memberCount: list.filter((s) => s.con === abbr).length,
      borrowedCount: list.filter((s) => s.con !== abbr).length,
      source: 'HYG v3.7 (positions) + Stellarium modern_iau (lines)',
    });
  }
  out.sort((a, b) => a.abbr.localeCompare(b.abbr));

  const header = `/**
 * 星座视角数据 —— 自动生成，请勿手改。
 * 生成脚本：scripts/fetch-constellations.mjs
 *
 * 数据性质：
 *  · stars = HYG v3.7 权威观测星表（J2000 RA/Dec、V 星等、光谱型），
 *    只收 mag <= ${MAG_LIMIT} 的肉眼可见星，按 con 字段归入 IAU 88 星座。
 *  · edges = Stellarium skycultures/modern_iau/index.json 的 constellations[].lines
 *    （折线路径转成的 HIP 边对）——西方传统星图约定，非观测事实，
 *    IAU 只定义星座边界、不定义连线图案。
 *  · ra 已由小时制 ×15 转为十进制度。
 *  · stars[].con 是 HYG 给出的真实星座归属；跨星座连线的端点会被并入
 *    stars（con 不同），用 memberCount/borrowedCount 区分，不冒充该星座成员。
 *  · stars[].zhName = Stellarium chinese/star_names.zh_CN.fab 的中国星官名；
 *    空串表示上游无对应记录，展示层必须回退到拜耳名，不能编造。
 *  · CELESTIAL_RADIUS 是投影球半径（场景单位），不代表真实距离。
 */
export const CELESTIAL_RADIUS = ${CELESTIAL_RADIUS};

export const CONSTELLATIONS = `;
  fs.writeFileSync(OUT, header + JSON.stringify(out) + ';\n', 'utf8');

  const totalStars = out.reduce((s, c) => s + c.stars.length, 0);
  const totalEdges = out.reduce((s, c) => s + c.edges.length, 0);
  const noLines = out.filter((c) => c.edges.length === 0).map((c) => c.abbr);
  const zhCount = out.reduce((s, c) => s + c.stars.filter((x) => x.zhName).length, 0);
  console.log(`星座数: ${out.length} / 88`);
  console.log(`亮星数: ${totalStars}（有中国星名 ${zhCount}）`);
  console.log(`连线段: ${totalEdges}`);
  console.log(`无连线: ${noLines.join(', ') || '无'}`);
  console.log(`输出: ${OUT}`);
}

const offline = process.argv.includes('--offline');
Promise.all([getIndex(offline), getChineseNames(offline)])
  .then(([raw, zhNames]) => build(readHyg(), parseIndex(raw), zhNames))
  .catch((e) => { console.error(e); process.exit(1); });
