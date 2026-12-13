/**
 * 界面语言与单位。
 *
 * 原则：默认中文，界面里不出现「ly / kpc」这类读者看不懂的英文缩写；
 * km、AU、M42、X 射线、JPL 等基础常识或天体编号属于专名，中英两版都保留。
 * 切换到英文时，界面文案、单位、比例尺、天体名一起切，不混排。
 *
 * 语言优先级：?lang=en > localStorage > 中文。切换后刷新页面，
 * 所有动态 UI（菜单 / 标签 / 比例尺 / 信息卡 / 控制面板）会按新语言重建。
 */

const STORE_KEY = 'astro-lang';
const CJK = /[\u4e00-\u9fff]/;   // 不带 g：test() 才不会因 lastIndex 累积而误判

function readLang() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || q === 'zh') return q;
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch { /* 隐私模式下 localStorage 可能不可用 */ }
  return 'zh';
}

let lang = readLang();

export const isEn = () => lang === 'en';
export const currentLang = () => lang;

export function setLang(v) {
  lang = v === 'en' ? 'en' : 'zh';
  try { localStorage.setItem(STORE_KEY, lang); } catch { /* 忽略 */ }
  // 保留 ?focus= / ?scale= / ?view= 深链，避免切语言时丢失当前位置
  const u = new URL(location.href);
  if (lang === 'en') u.searchParams.set('lang', 'en');
  else u.searchParams.delete('lang');
  location.href = u.toString();
}

// ---------- 界面文案 ----------
const UI = {
  zh: {
    langButton: '英文',
    langTitle: '切换为英文界面',
    timeScale: '时间流速(天/秒)',
    bodyExaggeration: '视觉放大 ×',
    tailGain: '彗尾强度 ×',
    viewRange: '取景范围',
    sunIntensity: '太阳亮度',
    closeGui: '收起控制面板',
    badge: (n) => `视觉放大 ×${n}（仅放大天体尺寸，轨道比例不变）`,
    infoZoom: (n) => `视觉放大: ×${n}（天体尺寸已放大，轨道比例不变）`,
    back: (s) => `← ${s}`,
    childGo: '卫星系',
    childGoShort: '进入',
    childTitle: (s) => `进入${s}`,
    childBtn: (s) => `进入${s} →`,
    closeupBtn: '查看近照 →',
    constellationBtn: (s) => `查看${s} →`,
    navConstellations: (n) => `星座（${n}）`,
    navAllSkyOverview: '全景·退出聚焦',
    navBrightStars: (n) => `亮星（${n}）`,
    constellationMembers: (n) => `星座成员（${n}）`,
    nameSun: '太阳',
    scaleLabel: '比例尺 · 一格 = ',
    scaleHint: '滚轮每跨 10× 自动切一档 · 也可直接点击',
    focusScaleHint: '滚轮连续缩放不跳档 · 背景是三维的，拖动旋转即可换一批远星',
    tierTitle: (label) => `切到${label}视野`,
    unitLy: '光年',
    unitKpc: '千秒差距',
    morphLabel: '形态',
    viewLabel: '视野',
    // 跟随镜头：选中天体后镜头随行、时间照常推进
    followMotion: '跟随运动',
    following: (n, on) => on ? `跟随中 · ${n}` : `已暂停 · ${n}`,
    followingNote: (on) => on
      ? '镜头跟随中：随该天体一同公转，时间与背景照常运行'
      : '时间已暂停：镜头锁定该天体，全场静止',
    // 恒星近景：放大后才出现的「类太阳」球体
    starRadius: (r) => `半径：约 ${r} 倍太阳半径（真实物理尺度，非示意球）`,
    starCloseupHint: '现在是「一个点」：继续放大到几十倍恒星半径，球面与日冕才会显形',
    starCloseupNote: '真实尺度特写：往外连续缩放，远处天体始终留在三维背景里',
    pointBodyNote: '点天体：银河系尺度上它就是一个点，已按距离自动切到合适比例尺；名字是它的标识',
    backdropNote: (n) => `三维背景：视野内还有 ${n} 个天体，最近的也在几光年外`,
    backdropAnchor: (name, d) => `背景锚点：${name}（约 ${d} 外，此刻也在画面里）`,
    backdropBtn: (i, total, n) => `换个背景 ${i}/${total} · 视野内 ${n} 个天体`,
    focusSpan: (s) => `当前视野 · ${s}`,
    // AU 级恒星系统页：真实互绕的时间控件
    orbitClockYear: (y) => `模拟 +${y}`,
    orbitClockPeriod: (p) => `最快一层 ${p}`,
    orbitClockPeriodHint: (p) => `当前时间基准为周期最短的一层（一圈约 24 秒）；最外层周期为 ${p}，可用「层 N」按钮切换`,
    orbitClockPause: '暂停',
    orbitClockPlay: '继续',
    orbitClockRate: (r) => `${r} 天/秒`,
    orbitClockTitle: '每一层按真实六根数求解 · 两成员绕本层共同质心互绕',
    orbitClockMultiplicity: (n, k) => `${n} 合星 · ${k} 层轨道`,
    orbitClockLevel: (i) => `层 ${i}`,
    orbitClockLevelTitle: (label, p) => `按「${label}」的周期 ${p} 走完一圈约 24 秒`,
    orbitClockReal: '真实比例',
    orbitClockCompressed: '层级压缩',
    orbitClockScaleTitle: '切换跨层级显示压缩 / 严格线性比例（物理根数不变）',
    // 宇宙层级导航
    navRoot: '宇宙遨游',
    navHome: '星图首页',
    navMap: '宇宙地图',
    navMapTitle: '打开宇宙层级地图',
    navUp: '上一级',
    navDown: '下一级',
    navDownList: '选择下一级',
    navExpand: '展开',
    navCollapse: '收起',
    scaleExpand: '比例尺',
    scaleCollapse: '收起',
    scaleMinus: '缩小尺度',
    scalePlus: '放大尺度',
    navAtRoot: '已在最外层',
    navNoChild: '已是最小尺度',
    navCurrent: '当前位置',
    navHint: '点任一层级直达 · 滚轮向外也能上浮',
    navClose: '关闭',
    mapTitle: '宇宙层级地图',
    mapDesc: '从可观测宇宙一路到行星卫星系统，点任意节点直接前往',
    mapHere: '你在这里',
    mapLegendFull: '完整三维页',
    mapLegendGeneric: '层级总览页',
    mapLegendPlanned: '通用视图 · 待细化',
    ladderTitle: '从宇宙到卫星系统',
    ladderDesc: '沿这条链任意上下遨游，每一层都能直达',
    levelSuffix: '尺度',
    // 跨层确认弹窗
    confirmEnterTitle: (name) => `进入${name}？`,
    confirmEnterBody: '继续下钻到下一层天体系统，当前视野将被切换。',
    confirmExitTitle: (name) => `返回${name}？`,
    confirmExitBody: '继续上浮到上一层，当前视野将被切换。',
    confirmStay: '留在当前视野',
    confirmGo: (name) => `前往${name}`,
    confirmMute: '本次不再提示',
    brand: '御风 YUFENG',
  },
  en: {
    langButton: 'Chinese',
    langTitle: 'Switch to Chinese',
    timeScale: 'Time speed (days/s)',
    bodyExaggeration: 'Visual size ×',
    tailGain: 'Comet tail ×',
    viewRange: 'View',
    sunIntensity: 'Sun brightness',
    closeGui: 'Close Controls',
    badge: (n) => `Visual size ×${n} (bodies only; orbit scale unchanged)`,
    infoZoom: (n) => `Visual size: ×${n} (bodies only; orbit scale unchanged)`,
    back: (s) => `← ${s}`,
    childGo: 'Moons',
    childGoShort: 'Enter',
    childTitle: (s) => `Enter ${s}`,
    childBtn: (s) => `Enter ${s} →`,
    closeupBtn: 'View close-up →',
    constellationBtn: (s) => `View ${s} →`,
    navConstellations: (n) => `Constellations (${n})`,
    navAllSkyOverview: 'Full sky (exit focus)',
    navBrightStars: (n) => `Bright stars (${n})`,
    constellationMembers: (n) => `Members (${n})`,
    nameSun: 'Sun',
    scaleLabel: 'Scale · one step = ',
    scaleHint: 'Scroll 10× to switch tier · or click a step',
    focusScaleHint: 'Continuous zoom, no scale skipping · the sky is 3D: drag to bring other distant stars into the background',
    tierTitle: (label) => `View: ${label}`,
    unitLy: 'ly',
    unitKpc: 'kpc',
    morphLabel: 'Morphology',
    viewLabel: 'Field of view',
    // Tracking camera: follow the selected body while time keeps running
    followMotion: 'Track motion',
    following: (n, on) => on ? `Tracking · ${n}` : `Paused · ${n}`,
    followingNote: (on) => on
      ? 'Camera tracking: follows this body along its orbit; time keeps running'
      : 'Time paused: camera locked on this body, everything is still',
    // Close-up star portrait
    starRadius: (r) => `Radius: ~${r} solar radii (true physical size, not a sketch)`,
    starCloseupHint: 'Still a point: zoom in to within a few dozen stellar radii to reveal the photosphere and corona',
    starCloseupNote: 'True-scale close-up: zoom out continuously; distant bodies stay in the 3D background',
    pointBodyNote: 'Point-only body: it really is a single dot at this scale; the view auto-selected a fitting zoom, and its name is the identifier',
    backdropNote: (n) => `3D backdrop: ${n} other bodies share this view, the nearest several light-years away`,
    backdropAnchor: (name, d) => `Backdrop anchor: ${name}, ~${d} away and still in this view`,
    backdropBtn: (i, total, n) => `Change backdrop ${i}/${total} · ${n} bodies in view`,
    focusSpan: (s) => `View · ${s}`,
    // Time controls on AU-scale stellar-system pages
    orbitClockYear: (y) => `Elapsed +${y}`,
    orbitClockPeriod: (p) => `Fastest level ${p}`,
    orbitClockPeriodHint: (p) => `Time is paced by the shortest-period level (one orbit in ~24 s); the outermost period is ${p}. Use the L buttons to switch.`,
    orbitClockPause: 'Pause',
    orbitClockPlay: 'Play',
    orbitClockRate: (r) => `${r} d/s`,
    orbitClockTitle: 'Real elements per level · each pair orbits its own barycentre',
    orbitClockMultiplicity: (n, k) => `${n} stars · ${k} levels`,
    orbitClockLevel: (i) => `L${i}`,
    orbitClockLevelTitle: (label, p) => `Pace by ${label} (${p}) — one orbit in ~24 s`,
    orbitClockReal: 'True scale',
    orbitClockCompressed: 'Compressed',
    orbitClockScaleTitle: 'Toggle inter-level compression / true linear scale (physical elements unchanged)',
    // Cosmic hierarchy navigation
    navRoot: 'Cosmic Atlas',
    navHome: 'Atlas home',
    navMap: 'Cosmic map',
    navMapTitle: 'Open the cosmic hierarchy map',
    navUp: 'Up one level',
    navDown: 'Down one level',
    navDownList: 'Choose a child level',
    navExpand: 'Expand',
    navCollapse: 'Collapse',
    scaleExpand: 'Scale bar',
    scaleCollapse: 'Collapse',
    scaleMinus: 'Zoom out',
    scalePlus: 'Zoom in',
    navAtRoot: 'Outermost level',
    navNoChild: 'Smallest scale',
    navCurrent: 'You are here',
    navHint: 'Click any level to jump · scroll out to rise one level',
    navClose: 'Close',
    mapTitle: 'Cosmic hierarchy map',
    mapDesc: 'From the observable universe down to moon systems — click any node to travel',
    mapHere: 'You are here',
    mapLegendFull: 'Full 3D page',
    mapLegendGeneric: 'Level overview',
    mapLegendPlanned: 'Generic view · to be detailed',
    ladderTitle: 'From the universe to moon systems',
    ladderDesc: 'Travel freely up and down this chain; every level is one click away',
    levelSuffix: 'scale',
    confirmEnterTitle: (name) => `Enter ${name}?`,
    confirmEnterBody: 'Continue drilling into the next level. Your current view will be switched.',
    confirmExitTitle: (name) => `Return to ${name}?`,
    confirmExitBody: 'Continue rising to the previous level. Your current view will be switched.',
    confirmStay: 'Stay here',
    confirmGo: (name) => `Go to ${name}`,
    confirmMute: "Don't ask again this session",
    brand: 'YUFENG',
  },
};

export function t(key, ...args) {
  const v = UI[lang][key];
  return typeof v === 'function' ? v(...args) : (v ?? key);
}

// ---------- 距离与比例尺 ----------
export function distText(dLy) {
  const num = dLy < 10 ? dLy.toFixed(1) : Math.round(dLy).toLocaleString('en-US');
  return num + (isEn() ? ' ly' : ' 光年');
}

export function tierLabel(tier) {
  if (!isEn()) return tier.label;
  // 上级层级页的档位（亿光年 / 百万光年…）自带更合适的英文简写
  return tier.labelEn ?? (tier.spanLy.toLocaleString('en-US') + ' ly');
}

export function tierShort(tier) {
  if (!isEn()) return tier.short;
  if (tier.shortEn) return tier.shortEn;
  const n = tier.spanLy;
  return n >= 1000 ? `${n / 1000}k ly` : `${n} ly`;
}

/**
 * 聚焦特写时比例条显示的「当前真实视野」。恒星特写只有几百万公里~几十 AU，
 * 用「光年」会写成 0.0000005 光年，完全不可读；小于 1 光年时自动降级到 AU / 公里。
 */
export function spanText(ly) {
  if (!Number.isFinite(ly) || ly <= 0) return '—';
  const en = isEn();
  const fmt = (v) => {
    const a = Math.abs(v);
    if (a >= 1000) return Math.round(v).toLocaleString('en-US');
    if (a >= 10) return v.toFixed(0);
    if (a >= 1) return v.toFixed(1);
    return Number(v.toPrecision(2)).toString();
  };
  if (ly >= 1) return `${fmt(ly)} ${en ? 'ly' : '光年'}`;
  const au = ly * 63241.077;
  if (au >= 0.1) return `${fmt(au)} ${en ? 'AU' : '天文单位'}`;
  const km = ly * 9.4607304725808e12;
  if (km >= 1e8) return `${fmt(km / 1e8)} ${en ? '×10⁸ km' : '亿公里'}`;
  if (km >= 1e4) return `${fmt(km / 1e4)} ${en ? '×10⁴ km' : '万公里'}`;
  return `${fmt(km)} ${en ? 'km' : '公里'}`;
}

// ---------- 系统 / 分组 / 视角 ----------
const SYSTEM_EN = {
  '太阳系': 'Solar System', '太阳系总览': 'Solar System', '银河系': 'Milky Way',
  '地月系统': 'Earth–Moon System', '火星系统': 'Mars System', '木星系统': 'Jupiter System',
  '土星系统': 'Saturn System', '天王星系统': 'Uranus System',
  '海王星系统': 'Neptune System', '冥王星系统': 'Pluto System',
  '卫星系': 'Moons', '卫星系统': 'Moon system',
  '双星系统': 'Binary system',
  '天狼星双星': 'Sirius A / B', '南门二双星': 'Alpha Centauri A / B',
  '南河三双星': 'Procyon A / B', '波江座 40 B/C 双星': '40 Eridani B / C',
  '五车二 Aa/Ab 双星': 'Capella Aa / Ab', '北河二 A/B 双星': 'Castor A / B',
  '开普勒 16 环双星系统': 'Kepler-16 A / B + b', '大陵五食双星': 'Algol Aa1 / Aa2',
  '天鹅座 X-1 双星': 'Cygnus X-1', 'V404 天鹅座双星': 'V404 Cygni',
};
const GROUP_EN = {
  '定位锚点': 'Anchors', '星云与遗迹': 'Nebulae & Remnants',
  '致密天体': 'Compact Objects', '球状星团': 'Globular Clusters',
  '邻近恒星': 'Nearby Stars', '疏散星团': 'Open Clusters',
  '系外行星系统': 'Exoplanet Systems',
  '亮星与超巨星': 'Bright Stars & Supergiants',
  '星座成员': 'Constellation Members',
  '特超巨星': 'Hypergiants & LBVs',
  '聚星系统成员': 'Multiple-star Members',
  '双星成员': 'Binary members', '系统质心': 'Barycentre',
  '环双星行星': 'Circumbinary planet',
  '下级层级': 'Child levels', '上级层级': 'Parent level', '同级层级': 'Sibling levels',
};
const VIEW_EN = {
  '内卫星': 'Inner moons', '伽利略卫星': 'Galilean moons',
  '+希玛利亚群': '+ Himalia group', '+远距不规则卫星': '+ Distant irregulars',
  '海卫一': 'Triton', '内层小卫星': 'Inner small moons', '+不规则卫星': '+ Irregular moons',
  '冥卫一': 'Charon', '五颗卫星全览': 'All five moons',
  '牧羊犬·中层卫星': 'Shepherds & mid moons', '主卫星（至土卫六）': 'Main moons (to Titan)',
  '至土卫八': 'Out to Iapetus', '+逆行的土卫九': '+ Retrograde Phoebe',
  '内太阳系（至火星）': 'Inner system (to Mars)', '八大行星区': 'Eight planets',
  '柯伊伯带（至冥王星）': 'Kuiper belt (to Pluto)', '含阋神星（全部）': 'All (incl. Eris)',
  '五大卫星': 'Five major moons', '不规则·近群': 'Near irregulars',
  '+不规则卫星全览': '+ All irregular moons',
  // 卫星群分组视图（默认倾斜机位，群名补全英文）
  '希玛利亚群': 'Himalia group',
  '逆行不规则群': 'Retrograde irregulars',
  '全部卫星': 'All moons',
  '因纽特群': 'Inuit group',
  '北欧群': 'Norse group',
  '北欧逆行群': 'Norse retrograde group',
  '远距不规则群': 'Distant irregulars',
  // 全天星空双视角
  '天球仪（球外）': 'Celestial globe (outside)', '球心视角': 'Inside the sphere',
};
const INFO_KEY_EN = {
  '类型': 'Type', '距离': 'Distance', '银道坐标': 'Galactic coordinates', '简介': 'Notes',
  '赤经': 'Right ascension', '赤纬': 'Declination', '别名': 'Alias',
  '平均半径': 'Mean radius', '核半径': 'Nucleus radius', '直径': 'Diameter',
  '轨道半长轴': 'Semi-major axis', '偏心率': 'Eccentricity', '轨道倾角': 'Inclination',
  '公转周期': 'Orbital period', '自转周期': 'Rotation period', '质量': 'Mass',
  '位置': 'Position', '视星等': 'Apparent magnitude', '光谱型': 'Spectral type',
  '星座': 'Constellation', '星表编号': 'Catalogue ID',
  '发现': 'Discovered', '备注': 'Notes', '卫星数': 'Moons', '尺度': 'Scale',
  '形态': 'Morphology', '半径': 'Radius', '所属系统': 'System',
  '坐标来源': 'Coordinates source', '绕质心半长轴': 'Barycentric semi-major axis',
  '轨道数据': 'Orbit data', '所属层级': 'Hierarchy level', '层级深度': 'Level depth',
  '系统': 'System', '相对半长轴': 'Relative semi-major axis',
  '层级压缩': 'Inter-level compression', '数据精度': 'Data quality',
  '成员质量': 'Component masses', '在上一层的轨道': 'Orbit in parent level',
};

export const systemName = (s) => (isEn() ? (SYSTEM_EN[s] ?? s) : s);
export const groupName = (g) => (isEn() ? (GROUP_EN[g] ?? g) : g);
export const viewName = (v) => (isEn() ? (VIEW_EN[v] ?? v) : v);
export const infoKey = (k) => (isEn() ? (INFO_KEY_EN[k] ?? null) : k);

/** 信息卡的值：中文模式兜底把 kpc/ly 中文化；英文模式把单位英文化，
 *  仍含中文的长描述（简介等）返回 null，由调用方跳过，避免英文界面混中文。 */
export function infoValue(v) {
  let s = String(v);
  if (!isEn()) return s.replace(/kpc/g, t('unitKpc')).replace(/\bly\b/g, t('unitLy'));
  s = s.replace(/约/g, '~').replace(/光年/g, 'ly').replace(/千秒差距/g, 'kpc')
    .replace(/银经/g, 'l').replace(/银纬/g, 'b')
    .replace(/天文单位/g, 'AU').replace(/公里|千米/g, 'km')
    .replace(/（/g, '(').replace(/）/g, ')').replace(/：/g, ': ')
    .replace(/，/g, ', ').replace(/、/g, ', ');
  return CJK.test(s) ? null : s;
}

// ---------- 天体名（英文模式全量覆盖，缺省回退去掉括号的中文名） ----------
const NAME_EN = {
  sun: 'Sun', sagA: 'Sagittarius A*',
  mercury: 'Mercury', venus: 'Venus', earth: 'Earth', moon: 'Moon',
  mars: 'Mars', ceres: 'Ceres', jupiter: 'Jupiter', saturn: 'Saturn',
  uranus: 'Uranus', neptune: 'Neptune', pluto: 'Pluto',
  haumea: 'Haumea', makemake: 'Makemake', eris: 'Eris',
  halley: '1P/Halley', encke: '2P/Encke', tempel1: '9P/Tempel 1',
  churyumov: '67P/Churyumov–Gerasimenko', tempelTuttle: '55P/Tempel–Tuttle',
  metis: 'Metis', adrastea: 'Adrastea', amalthea: 'Amalthea', thebe: 'Thebe',
  io: 'Io', europa: 'Europa', ganymede: 'Ganymede', callisto: 'Callisto',
  themisto: 'Themisto', leda: 'Leda', himalia: 'Himalia', lysithea: 'Lysithea',
  elara: 'Elara', ananke: 'Ananke', carme: 'Carme', pasiphae: 'Pasiphae', sinope: 'Sinope',
  phobos: 'Phobos', deimos: 'Deimos',
  naiad: 'Naiad', thalassa: 'Thalassa', despina: 'Despina', galatea: 'Galatea',
  larissa: 'Larissa', hippocampus: 'Hippocamp', proteus: 'Proteus', triton: 'Triton',
  nereid: 'Nereid', halimede: 'Halimede', sao: 'Sao', laomedeia: 'Laomedeia',
  psamathe: 'Psamathe', neso: 'Neso',
  charon: 'Charon', styx: 'Styx', nix: 'Nix', kerberos: 'Kerberos', hydra: 'Hydra',
  prometheus: 'Prometheus', pandora: 'Pandora', epimetheus: 'Epimetheus', janus: 'Janus',
  mimas: 'Mimas', enceladus: 'Enceladus', tethys: 'Tethys', telesto: 'Telesto',
  calypso: 'Calypso', dione: 'Dione', helene: 'Helene', rhea: 'Rhea', titan: 'Titan',
  hyperion: 'Hyperion', iapetus: 'Iapetus', phoebe: 'Phoebe',
  puck: 'Puck', miranda: 'Miranda', ariel: 'Ariel', umbriel: 'Umbriel',
  titania: 'Titania', oberon: 'Oberon', francisco: 'Francisco', caliban: 'Caliban',
  stephano: 'Stephano', trinculo: 'Trinculo', sycorax: 'Sycorax', margaret: 'Margaret',
  prospero: 'Prospero', setebos: 'Setebos', ferdinand: 'Ferdinand',
  proxima: 'Proxima Centauri', alphaCen: 'Alpha Centauri', barnard: "Barnard's Star",
  sirius: 'Sirius', procyon: 'Procyon', altair: 'Altair', vega: 'Vega', pollux: 'Pollux',
  arcturus: 'Arcturus', capella: 'Capella', aldebaran: 'Aldebaran', canopus: 'Canopus',
  polaris: 'Polaris', betelgeuse: 'Betelgeuse', antares: 'Antares', rigel: 'Rigel',
  hyades: 'Hyades', pleiades: 'Pleiades (M45)', m7: 'Ptolemy Cluster (M7)',
  m6: 'Butterfly Cluster (M6)', peg51: '51 Pegasi', kepler452: 'Kepler-452',
  m42: 'Orion Nebula (M42)', m8: 'Lagoon Nebula (M8)', m20: 'Trifid Nebula (M20)',
  m16: 'Eagle Nebula (M16)', ngc3372: 'Carina Nebula (NGC 3372)',
  m1: 'Crab Nebula (M1)', cygx1: 'Cygnus X-1', omegaCen: 'Omega Centauri',
  tuc47: '47 Tucanae', m22: 'M22',
};

export function bodyName(def) {
  if (!isEn()) return def.name;
  // 注册表驱动的通用层级页自带英文名；旧系统继续走静态映射表
  return def.nameEn ?? NAME_EN[def.id] ?? def.name.replace(/（[^）]*）/g, '').trim();
}
/** 标签里省略括号后缀，菜单保留全名 */
export const shortName = (name) => name.replace(/（[^）]*）/g, '').trim();

// ---------- 首页静态文案 ----------
const HOME = {
  zh: {
    title: '宇宙遨游 · 3D 交互可视化',
    h1: '宇宙 3D 交互可视化',
    desc: '从可观测宇宙一路下钻到行星卫星系统，也能从任意一层向上浮回去，层级之间完全互通。太阳系与 7 个卫星系统按 JPL / PDS 真实轨道参数构建，大尺度结构为定性示意。每页顶部都有层级导航与宇宙地图，支持「视觉放大 ×N」、多取景视角与全屏。',
    footer1: '所有页面：轨道比例真实 · 天体尺寸可「视觉放大 ×N」· 多取景视角 · 支持全屏（移动端自动横屏）',
    footer2: '基于 Three.js · 数据取自 JPL / PDS · MIT 许可',
    go: '进入 →',
    // 按卡片 href 定位，不按数组下标：2026-12-04 删掉重复的银河系卡片后，
    // 下标式映射让后续每张卡片都错拿上一层的文案（地月卡显示"银河系"）。
    cards: {
      allsky: ['全天星空', '全天星空', '从地球抬头看到的整片天空：8870 颗肉眼星 + IAU 88 星座。拖拽随意转向，南北半球都能看到。'],
      solar: ['恒星与行星', '太阳系总览', '太阳 + 八大行星 + 小行星带 / 柯伊伯带。行星半径与轨道距离经幂律压缩，便于同屏观察（想看近真实比例请进各子系统）。'],
      'earth-moon': ['潮汐锁定', '地月系统', '地球位于原点只自转，月球公转 + 自转并始终以同一面朝向地球（潮汐锁定）。'],
      mars: ['两颗小卫星', '火星系统', '火星 + 火卫一 / 火卫二（三维模型）。轨道完全按真实比例呈现，卫星本体放大以便观察。'],
      jupiter: ['伽利略四卫', '木星系统', '17 颗卫星：内卫星、伽利略四卫（木卫一至木卫四）、以及远距不规则逆行卫星。提供 4 档取景预设。'],
      saturn: ['壮观环系', '土星系统', '壮观光环 + 16 颗卫星：牧羊犬卫星、共轨的土卫十/十一、特洛伊卫星，以及逆行的土卫九。'],
      uranus: ['侧躺自转', '天王星系统', '轴倾角 97.77°，几乎是「躺着」自转，卫星系统随之竖立。15 颗卫星，9 颗里 8 颗逆行。'],
      neptune: ['远距卫星', '海王星系统', '14 颗卫星全部呈现：逆行的海卫一、偏心率 0.75 的海卫二，以及远至希尔球边缘的不规则卫星。'],
      pluto: ['双矮行星', '冥王星系统', '冥王星 + 卡戎（双矮行星系统，质心在冥王星之外）+ 4 颗小卫星的近共振链。'],
    },
  },
  en: {
    title: 'Cosmic Atlas · 3D Visualization',
    h1: 'Solar System · Milky Way · Universe in 3D',
    desc: 'Travel from the observable universe down to moon systems — and back up from any level. Every page has a hierarchy breadcrumb and a cosmic map. The Solar System and seven moon systems use real JPL / PDS orbital elements; large-scale structure is qualitative. Visual size boost, preset views and fullscreen are available throughout.',
    footer1: 'All pages: true orbit scale · adjustable visual size · preset views · fullscreen (auto landscape on mobile)',
    footer2: 'Built with Three.js · data from JPL / PDS · MIT license',
    go: 'Enter →',
    cards: {
      allsky: ['All-sky', 'All-sky View', 'The whole sky as seen from Earth: 8,870 naked-eye stars and all 88 IAU constellations. Drag to look anywhere, north or south.'],
      solar: ['Solar System', 'Solar System Overview', 'Sun + eight planets + asteroid / Kuiper belts. Radii and orbit distances use a power-law compression so everything fits on one screen (open a moon system for near-true proportions).'],
      'earth-moon': ['Earth · Moon', 'Earth–Moon System', 'Earth sits at the origin and only spins; the Moon orbits, spins, and always shows the same face (tidal locking).'],
      mars: ['Mars', 'Mars System', 'Mars + Phobos / Deimos (GLB models). Orbits at true relative scale; moon bodies are enlarged to stay visible.'],
      jupiter: ['Jupiter', 'Jupiter System', '17 moons: inner group, the four Galilean moons, and distant retrograde irregulars. Four preset views.'],
      saturn: ['Saturn', 'Saturn System', 'Spectacular rings + 16 moons: shepherds, co-orbital Janus/Epimetheus, trojans, and retrograde Phoebe.'],
      uranus: ['Uranus', 'Uranus System', 'Axial tilt 97.77° — it spins on its side, and the moon system stands upright with it. 15 moons, 8 of 9 inner ones retrograde.'],
      neptune: ['Neptune', 'Neptune System', 'All 14 moons: retrograde Triton, eccentric Nereid (e = 0.75), and irregulars out to the Hill sphere.'],
      pluto: ['Pluto', 'Pluto System', 'Pluto + Charon (a double dwarf system, barycenter outside Pluto) + four small moons in a near-resonant chain.'],
    },
  },
};

const PAGE_TITLES = {
  'index.html': ['太阳系 3D 交互可视化', 'Solar System 3D Visualization'],
  'solar.html': ['太阳系总览', 'Solar System Overview'],
  'galaxy.html': ['银河系', 'Milky Way'],
  'earth-moon.html': ['地月系统', 'Earth–Moon System'],
  'mars.html': ['火星系统', 'Mars System'],
  'jupiter.html': ['木星系统', 'Jupiter System'],
  'saturn.html': ['土星系统', 'Saturn System'],
  'uranus.html': ['天王星系统', 'Uranus System'],
  'neptune.html': ['海王星系统', 'Neptune System'],
  'pluto.html': ['冥王星系统', 'Pluto System'],
};

function applyStaticI18n() {
  document.documentElement.lang = isEn() ? 'en' : 'zh-CN';
  let file = location.pathname.split('/').pop() || 'index.html';
  // Cloudflare Pages 支持 /solar 这类无扩展名地址，补上后缀才能命中标题表
  if (!file.includes('.')) file += '.html';
  const pt = PAGE_TITLES[file];
  if (pt) document.title = pt[isEn() ? 1 : 0];

  const H = HOME[lang];
  const h1 = document.querySelector('.home-header h1');
  const d = document.querySelector('.home-header p');
  const f = document.querySelector('.home-footer');
  if (h1) h1.textContent = H.h1;
  if (d) d.textContent = H.desc;
  if (f) {
    // 页脚两行用 <br> 分隔，保留结构
    f.innerHTML = '';
    f.append(document.createTextNode(H.footer1), document.createElement('br'),
      document.createTextNode(H.footer2));
  }
  document.querySelectorAll('.home-card').forEach((card) => {
    // 文案按目标页绑定，避免增删卡片后按下标错位（见 HOME.cards 注释）。
    const href = (card.getAttribute('href') || '').split(/[?#]/)[0];
    const key = card.getAttribute('data-i18n-card')
      || href.split('/').pop().replace(/\.html$/, '');
    const c = H.cards[key];
    if (!c) return;
    const sub = card.querySelector('.hc-sub');
    const name = card.querySelector('.hc-name');
    const desc = card.querySelector('.hc-desc');
    const go = card.querySelector('.hc-go');
    if (sub) sub.textContent = c[0];
    if (name) name.textContent = c[1];
    if (desc) desc.textContent = c[2];
    if (go) go.textContent = H.go;
  });

  // 通用 data-i18n 钩子：侧栏品牌、顶栏 wordmark、收起按钮等
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.getAttribute('data-i18n-title'));
    el.setAttribute('aria-label', t(el.getAttribute('data-i18n-title')));
  });
}

function mountLangToggle() {
  if (document.getElementById('langToggle')) return;
  const btn = document.createElement('button');
  btn.id = 'langToggle';
  btn.className = 'lang-toggle';
  btn.type = 'button';
  btn.textContent = t('langButton');
  btn.title = t('langTitle');
  btn.setAttribute('aria-label', t('langTitle'));
  btn.onclick = () => setLang(isEn() ? 'zh' : 'en');
  // 主页无顶栏：语言按钮挂进标题区右侧 .home-actions；
  // 3D 页无此容器，保持 fixed 右上角。
  const host = document.querySelector('.home-actions');
  if (host) host.appendChild(btn);
  else document.body.appendChild(btn);
}

// Node 自检脚本会放一个极简 document 桩来 import 太阳系配置；
// 必须确认这是完整的浏览器文档，否则 applyStaticI18n 会在桩上崩溃。
const hasRealDOM = typeof document !== 'undefined'
  && !!document.documentElement
  && typeof document.addEventListener === 'function';
if (hasRealDOM) {
  const boot = () => { applyStaticI18n(); mountLangToggle(); };
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
