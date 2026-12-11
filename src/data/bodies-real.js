/**
 * 真实天体物理参数
 *
 * 数据源优先级：
 *   1. NASA/JPL SSD《Planetary Satellite Mean Elements》(ssd.jpl.nasa.gov/sats/elem/sep.html)
 *      —— 全部卫星的 a/e/i/node/ω/M/周期取自此表（经 astronomersatlas 转载）
 *   2. NASA/JPL SBDB API (ssd-api.jpl.nasa.gov/sbdb.api)
 *      —— 彗星与矮行星的 Ω/ω/近日点时刻，由此推出 node/argPeri/M0
 *   3. PDS Ring-Moon Systems Node Vital Statistics 表（pds-rings.seti.org）
 *      —— 规则卫星的半径/自转等精确值
 *   4. 各天体 Wikipedia 条目（半径/尺寸）
 *
 * 单位约定：
 *   radiusKm            平均半径（km）
 *   rotationHours       自转周期（小时），负值 = 相对公转方向反向自转（金星、天王星）
 *   axialTilt           自转轴倾角（度）
 *   orbit.aAU           轨道半长轴（天文单位），行星用
 *   orbit.aKm           轨道半长轴（km），卫星用
 *   orbit.e             轨道偏心率（0 = 正圆）
 *   orbit.inc           轨道倾角（度）；行星与被捕获的不规则卫星相对黄道面，
 *                        规则卫星相对中心天体赤道面／拉普拉斯面（见 CORE_MOON_FRAMES）
 *   orbit.node          升交点经度 Ω（度），J2000 黄道坐标系；缺省 0
 *   orbit.argPeri       近日点幅角 ω（度）= ϖ − Ω；决定椭圆长轴在天球上的朝向
 *   orbit.M0            J2000 历元平近点角（弧度）= L − ϖ；决定第 0 天的相位
 *   orbit.periodDays    公转周期（天），**始终取正**
 *
 * ⚠️ 轨道要素来源（2026-12-11 两次升级）：
 *   行星：8 大行星 + 冥王星的 a/e/i/L/ϖ/Ω 取自 JPL《Keplerian Elements for
 *   Approximate Positions of the Major Planets》(1800–2050 表, J2000 黄道面)，
 *   再由 L−ϖ 得 M0、ϖ−Ω 得 argPeri。1800–2050 内日心经度误差 <600″。
 *   卫星：70 颗的 node=Ω、argPeri=ω、M=M0 取自 JPL Planetary Satellite Mean
 *   Elements（历元 2000-01-01.5，部分不规则卫星为 2020-01-01.0）；M0 由度转弧度。
 *   彗星/矮行星：Ω/ω/过近日点时刻取自 JPL SBDB，M0 按各自历元推进到 J2000 求得。
 *   所有轨道的 node/argPeri 单位为度、M0 为弧度；参考面（黄道/拉普拉斯/赤道）
 *   各自不同属正常，画面只需真实朝向与错开相位，不作精确星历预报。
 *
 * ⚠️ 逆行的表达方式（重要）：
 *   逆行完全由 `orbit.inc > 90°` 表示 —— 渲染时轨迹面会翻过 180°，
 *   运动方向随之反转。periodDays 必须保持正值；若再取负会二次反转，反而变成顺行。
 */

export const AU_KM = 149597870.7;

export const REAL = {
  sun: { radiusKm: 696340, rotationHours: 609.12, axialTilt: 7.25 },

  // ---------------- 行星 ----------------
  // 轨道要素：JPL Approximate Positions of the Major Planets (1800–2050, J2000 黄道)
  // node=Ω, argPeri=ω=ϖ−Ω, M0=L−ϖ（弧度）。旧值只有 a/e/i、node 被 mk.js 强制归零。
  mercury: {
    radiusKm: 2439.7, rotationHours: 1407.6, axialTilt: 0.034,
    orbit: { aAU: 0.38709927, e: 0.20563593, inc: 7.00497902,
      node: 48.33076593, argPeri: 29.12703035, M0: 3.050705, periodDays: 87.969 },
  },
  venus: {
    radiusKm: 6051.8, rotationHours: -5832.5, axialTilt: 177.36,
    orbit: { aAU: 0.72333566, e: 0.00677672, inc: 3.39467605,
      node: 76.67984255, argPeri: 54.92262463, M0: 0.879238, periodDays: 224.701 },
  },
  earth: {
    radiusKm: 6371.0, rotationHours: 23.9345, axialTilt: 23.44,
    orbit: { aAU: 1.00000261, e: 0.01671123, inc: -0.00001531,
      node: 0, argPeri: 102.93768193, M0: 6.240021, periodDays: 365.256 },
  },
  mars: {
    radiusKm: 3389.5, rotationHours: 24.6229, axialTilt: 25.19,
    orbit: { aAU: 1.52371034, e: 0.09339410, inc: 1.84969142,
      node: 49.55953891, argPeri: 286.49683150, M0: 0.338423, periodDays: 686.980 },
  },
  jupiter: {
    radiusKm: 69911, rotationHours: 9.9250, axialTilt: 3.13,
    orbit: { aAU: 5.20288700, e: 0.04838624, inc: 1.30439695,
      node: 100.47390909, argPeri: 274.25457074, M0: 0.343271, periodDays: 4332.59 },
  },
  saturn: {
    radiusKm: 58232, rotationHours: 10.656, axialTilt: 26.73,
    orbit: { aAU: 9.53667594, e: 0.05386179, inc: 2.48599187,
      node: 113.66242448, argPeri: 338.93645383, M0: 5.538896, periodDays: 10759.2 },
  },
  uranus: {
    radiusKm: 25362, rotationHours: -17.24, axialTilt: 97.77,
    orbit: { aAU: 19.18916464, e: 0.04725744, inc: 0.77263783,
      node: 74.01692503, argPeri: 96.93735127, M0: 2.483321, periodDays: 30688.5 },
  },
  neptune: {
    radiusKm: 24622, rotationHours: 16.11, axialTilt: 28.32,
    orbit: { aAU: 30.06992276, e: 0.00859048, inc: 1.77004347,
      node: 131.78422574, argPeri: 273.18053653, M0: 4.536376, periodDays: 60182 },
  },
  pluto: {
    radiusKm: 1188.3, rotationHours: -153.29, axialTilt: 122.53,
    orbit: { aAU: 39.48211675, e: 0.24882730, inc: 17.14001206,
      node: 110.30393684, argPeri: 113.76497945, M0: 0.259358, periodDays: 90560 },
  },

  // ---------------- 矮行星（冥王星见上） ----------------
  // 公转周期一律按开普勒第三定律由半长轴推得（P = a^1.5 年），与行星口径一致
  ceres: {
    radiusKm: 473, rotationHours: 9.074, axialTilt: 4,
    orbit: { aAU: 2.7655, e: 0.0785, inc: 10.59, node: 80.2, argPeri: 73.3, M0: 0.094094, periodDays: 1681.6 },
  },
  makemake: {
    radiusKm: 715, rotationHours: 22.83,
    orbit: { aAU: 45.43, e: 0.1613, inc: 28.98, node: 79.3, argPeri: 297, M0: 2.433966, periodDays: 111842 },
  },
  haumea: {
    radiusKm: 780, rotationHours: 3.915,
    orbit: { aAU: 43.116, e: 0.1964, inc: 28.19, node: 122, argPeri: 241, M0: 3.30193, periodDays: 103398 },
  },
  eris: {
    radiusKm: 1163, rotationHours: 378,
    orbit: { aAU: 67.864, e: 0.4340, inc: 44.04, node: 36, argPeri: 151, M0: 3.406323, periodDays: 204200 },
  },

  // ---------------- 彗星 ----------------
  // 轨道要素取自 NASA NSSDC Comet Fact Sheet / 编号彗星表（近日点历元）。
  // 注意两点：
  //   1. 彗星轨道受行星摄动与非引力效应（喷流反冲）影响，要素随历元变化，这里的量级可靠但不作精确预报。
  //   2. 逆行同样用 inc>90° 表达（哈雷 162.26°、坦普尔-塔特尔 162.49°），周期一律取正。
  // periodDays 由半长轴经开普勒第三定律推得（P = a^1.5 年 × 365.25），与行星、矮行星口径一致。
  // M0 = 起始时刻的平近点角（弧度），仅用于让各彗星初始相位错开，不影响轨道本身。
  halley: {
    radiusKm: 5.5, rotationHours: 52.8, // 核约 11×8 km；自转约 2.2 天
    orbit: { aAU: 17.83414, e: 0.9671, inc: 162.2627, node: 59.1, argPeri: 112, M0: 1.151167, periodDays: 27511 },
  },
  encke: {
    radiusKm: 2.4, rotationHours: 11.08,
    orbit: { aAU: 2.21473, e: 0.8482, inc: 11.7789, node: 334, argPeri: 187, M0: 5.114508, periodDays: 1204 },
  },
  tempel1: {
    radiusKm: 2.9, rotationHours: 40.7,
    orbit: { aAU: 3.13933, e: 0.5119, inc: 10.502, node: 68.8, argPeri: 179, M0: 0.190738, periodDays: 2031 },
  },
  churyumov: { // 67P/丘留莫夫-格拉西缅科，罗塞塔号探测目标
    radiusKm: 2.1, rotationHours: 12.4,
    orbit: { aAU: 3.4570, e: 0.6412, inc: 7.04, node: 50.1, argPeri: 12.8, M0: 3.602567, periodDays: 2352 },
  },
  tempelTuttle: { // 狮子座流星雨母体
    radiusKm: 1.8,
    orbit: { aAU: 10.337, e: 0.9055, inc: 162.49, node: 235, argPeri: 173, M0: 0.349159, periodDays: 12137 },
  },

  // ---------------- 卫星 ----------------
  moon: {
    radiusKm: 1737.4, rotationHours: 655.72,
    orbit: { aKm: 384400, e: 0.0549, inc: 5.145, node: 125.08, argPeri: 318.15, M0: 2.360907, periodDays: 27.322 },
  },
  phobos: {
    radiusKm: 11.267, rotationHours: 7.653,
    orbit: { aKm: 9376, e: 0.0151, inc: 1.075, node: 169.2, argPeri: 216.3, M0: 3.310890, periodDays: 0.3189 },
  },
  deimos: {
    radiusKm: 6.2, rotationHours: 30.30,
    orbit: { aKm: 23463, e: 0.00033, inc: 1.788, node: 54.3, argPeri: 0, M0: 3.577925, periodDays: 1.2624 },
  },
  io: {
    radiusKm: 1821.6, rotationHours: 42.46,
    orbit: { aKm: 421700, e: 0.0041, inc: 0.05, node: 0, argPeri: 49.1, M0: 5.775294, periodDays: 1.769 },
  },
  europa: {
    radiusKm: 1560.8, rotationHours: 85.22,
    orbit: { aKm: 671034, e: 0.0090, inc: 0.47, node: 184, argPeri: 45, M0: 6.028367, periodDays: 3.551 },
  },
  ganymede: {
    radiusKm: 2634.1, rotationHours: 171.71,
    orbit: { aKm: 1070412, e: 0.0013, inc: 0.20, node: 58.5, argPeri: 198.3, M0: 5.668829, periodDays: 7.155 },
  },
  callisto: {
    radiusKm: 2410.3, rotationHours: 400.54,
    orbit: { aKm: 1882709, e: 0.0074, inc: 0.192, node: 309.1, argPeri: 43.8, M0: 1.525418, periodDays: 16.689 },
  },
  mimas: {
    radiusKm: 198.2, rotationHours: 22.61,
    orbit: { aKm: 185539, e: 0.0196, inc: 1.566, node: 66.2, argPeri: 160.4, M0: 4.804891, periodDays: 0.942 },
  },
  enceladus: {
    radiusKm: 252.1, rotationHours: 32.89,
    orbit: { aKm: 237948, e: 0.0047, inc: 0.009, node: 0, argPeri: 119.5, M0: 0.994838, periodDays: 1.370 },
  },
  tethys: {
    radiusKm: 531.0, rotationHours: 45.31,
    orbit: { aKm: 294619, e: 0.0001, inc: 1.09, node: 273, argPeri: 335.3, M0: 0.000000, periodDays: 1.888 },
  },
  dione: {
    radiusKm: 561.4, rotationHours: 65.69,
    orbit: { aKm: 377396, e: 0.0022, inc: 0.028, node: 0, argPeri: 116, M0: 3.700098, periodDays: 2.737 },
  },
  rhea: {
    radiusKm: 763.8, rotationHours: 108.43,
    orbit: { aKm: 527108, e: 0.0010, inc: 0.35, node: 133.7, argPeri: 44.3, M0: 0.549779, periodDays: 4.518 },
  },
  titan: {
    radiusKm: 2574.7, rotationHours: 382.69,
    orbit: { aKm: 1221870, e: 0.0288, inc: 0.33, node: 78.6, argPeri: 78.3, M0: 0.204204, periodDays: 15.945 },
  },
  iapetus: {
    radiusKm: 734.5, rotationHours: 1903.7,
    orbit: { aKm: 3560820, e: 0.0286, inc: 15.47, node: 86.5, argPeri: 254.5, M0: 1.305506, periodDays: 79.32 },
  },
  miranda: {
    radiusKm: 235.8, rotationHours: 33.92,
    orbit: { aKm: 129900, e: 0.0013, inc: 4.34, node: 100.9, argPeri: 154.8, M0: 1.274090, periodDays: 1.413 },
  },
  ariel: {
    radiusKm: 578.9, rotationHours: 60.48,
    orbit: { aKm: 190900, e: 0.0012, inc: 0.04, node: 0, argPeri: 9.6, M0: 3.377212, periodDays: 2.520 },
  },
  umbriel: {
    radiusKm: 584.7, rotationHours: 99.46,
    orbit: { aKm: 266000, e: 0.0039, inc: 0.13, node: 174.8, argPeri: 183.4, M0: 4.415683, periodDays: 4.144 },
  },
  titania: {
    radiusKm: 788.4, rotationHours: 208.94,
    orbit: { aKm: 435910, e: 0.0011, inc: 0.08, node: 29.5, argPeri: 184, M0: 1.188569, periodDays: 8.706 },
  },
  oberon: {
    radiusKm: 761.4, rotationHours: 323.11,
    orbit: { aKm: 583520, e: 0.0014, inc: 0.07, node: 76.8, argPeri: 132.2, M0: 2.506293, periodDays: 13.463 },
  },
  triton: {
    radiusKm: 1353.4, rotationHours: -141.05,
    // 逆行：由倾角 156.865° 表达（>90° 即逆行）。周期保持正值。
    orbit: { aKm: 354759, e: 0.000016, inc: 156.865, node: 177.7, argPeri: 0, M0: 1.099557, periodDays: 5.877 },
  },
  charon: {
    radiusKm: 606.0, rotationHours: 153.29,
    orbit: { aKm: 19591, e: 0.0002, inc: 0.08, node: 0, argPeri: 0, M0: 5.307546, periodDays: 6.387 },
  },

  // ---------------- 木星：内卫星（PDS Rings-Moon Node）----------------
  // 轨道都在木星赤道面上，倾角不足 1.1°，因此它们确实几乎共面。
  metis: {
    radiusKm: 21.5, rotationHours: 7.075,
    orbit: { aKm: 127979, e: 0.0002, inc: 0.06, node: 0, argPeri: 0, M0: 2.897247, periodDays: 0.2948 },
  },
  adrastea: {
    radiusKm: 8.2, rotationHours: 7.159,
    orbit: { aKm: 128980, e: 0.0015, inc: 0.03, node: 0, argPeri: 0, M0: 3.743731, periodDays: 0.2983 },
  },
  amalthea: {
    radiusKm: 83.5, rotationHours: 11.957,
    orbit: { aKm: 181366, e: 0.0032, inc: 0.374, node: 282.9, argPeri: 180.1, M0: 5.420993, periodDays: 0.4982 },
  },
  thebe: {
    radiusKm: 49.3, rotationHours: 16.188,
    orbit: { aKm: 221890, e: 0.0175, inc: 1.076, node: 340.4, argPeri: 26.6, M0: 3.178245, periodDays: 0.6745 },
  },

  // ---------------- 木星：不规则卫星（JPL Mean Elements, Ref 47）----------------
  // 轨道远、偏心大、倾角大；Ananke/Carme/Pasiphae/Sinope 四颗是**逆行**（inc > 90°）。
  themisto: {   // 独立的一颗，倾角 44.3°，不属于任何群
    radiusKm: 4.5, rotationHours: 3119.2,
    orbit: { aKm: 7397000, e: 0.257, inc: 44.3, node: 202.7, argPeri: 236.3, M0: 5.045747, periodDays: 129.968 },
  },
  leda: {       // 希玛利亚群（顺行，倾角约 28°）
    radiusKm: 10, rotationHours: 5767.8,
    orbit: { aKm: 11145200, e: 0.162, inc: 28.2, node: 216.9, argPeri: 271.3, M0: 4.059636, periodDays: 240.326 },
  },
  himalia: {
    radiusKm: 85, rotationHours: 5997.8,
    orbit: { aKm: 11439000, e: 0.160, inc: 28.4, node: 64.2, argPeri: 321.1, M0: 1.366593, periodDays: 249.909 },
  },
  lysithea: {
    radiusKm: 18, rotationHours: 6204.1,
    orbit: { aKm: 11699100, e: 0.117, inc: 27.7, node: 9.2, argPeri: 48.3, M0: 5.733407, periodDays: 258.504 },
  },
  elara: {
    radiusKm: 43, rotationHours: 6213.3,
    orbit: { aKm: 11710700, e: 0.212, inc: 27.8, node: 112.8, argPeri: 129.9, M0: 6.054547, periodDays: 258.886 },
  },
  ananke: {     // 阿南刻群（逆行）
    radiusKm: 14.5, rotationHours: -14954.6,
    orbit: { aKm: 21029500, e: 0.238, inc: 147.6, node: 13.7, argPeri: 78.8, M0: 4.742060, periodDays: 623.110 },
  },
  carme: {      // 卡梅群（逆行，倾角高达 164.6°）
    radiusKm: 23, rotationHours: -17262.7,
    orbit: { aKm: 23139200, e: 0.261, inc: 164.6, node: 115.5, argPeri: 6.5, M0: 4.529129, periodDays: 719.281 },
  },
  pasiphae: {   // 帕西法厄群（逆行），偏心率 0.412，近日点 13.8M km、远日点 33.1M km
    radiusKm: 30, rotationHours: -17626.1,
    orbit: { aKm: 23463200, e: 0.412, inc: 148.3, node: 315.7, argPeri: 172.8, M0: 4.874705, periodDays: 734.422 },
  },
  sinope: {
    radiusKm: 19, rotationHours: -17870.3,
    orbit: { aKm: 23679300, e: 0.262, inc: 157.3, node: 308, argPeri: 354.3, M0: 2.747148, periodDays: 744.595 },
  },

  // ---------------- 土星：牧羊犬卫星 / 共轨道卫星（PDS + Porco 2004）----------------
  prometheus: {   // F 环牧羊犬内侧
    radiusKm: 42.1, rotationHours: 14.712,
    orbit: { aKm: 139380, e: 0.0022, inc: 0.008, node: 0, argPeri: 341.9, M0: 2.363176, periodDays: 0.613 },
  },
  pandora: {      // F 环牧羊犬外侧
    radiusKm: 40.7, rotationHours: 15.096,
    orbit: { aKm: 141720, e: 0.0042, inc: 0.050, node: 0, argPeri: 217.9, M0: 2.162463, periodDays: 0.629 },
  },
  janus: {        // 与土卫十一对共同轨道，每约 4 年互换位置
    radiusKm: 89, rotationHours: 16.68,
    orbit: { aKm: 151460, e: 0.0068, inc: 0.163, node: 159.9, argPeri: 11.1, M0: 1.949533, periodDays: 0.695 },
  },
  epimetheus: {
    radiusKm: 58.1, rotationHours: 16.656,
    orbit: { aKm: 151422, e: 0.0098, inc: 0.335, node: 189.8, argPeri: 96.3, M0: 3.441789, periodDays: 0.694 },
  },
  telesto: {      // 土卫三的前方特洛伊卫星（L4）
    radiusKm: 12.5, rotationHours: 45.312,
    orbit: { aKm: 294619, e: 0.0002, inc: 1.19, node: 242.1, argPeri: 66.2, M0: 6.283185, periodDays: 1.888 },
  },
  calypso: {      // 土卫三的后方特洛伊卫星（L5）
    radiusKm: 10.7, rotationHours: 45.312,
    orbit: { aKm: 294629, e: 0.0005, inc: 1.56, node: 326.6, argPeri: 221.6, M0: 0.000000, periodDays: 1.888 },
  },
  helene: {       // 土卫四的前方特洛伊卫星（L4）
    radiusKm: 17.6, rotationHours: 65.688,
    orbit: { aKm: 377396, e: 0.007, inc: 0.21, node: 260.8, argPeri: 194.3, M0: -1.125737, periodDays: 2.737 },
  },
  hyperion: {     // 自转混沌（取 ~13 天近似值），形状极不规则
    radiusKm: 133, rotationHours: 312,
    orbit: { aKm: 1481010, e: 0.123, inc: 0.43, node: 87.1, argPeri: 214, M0: 2.145010, periodDays: 21.28 },
  },
  phoebe: {       // 诺尔斯群，逆行，倾角 151.78°；可能是被捕获的柯伊伯带天体
    radiusKm: 106.5, rotationHours: -13207.2,
    orbit: { aKm: 12929400, e: 0.164, inc: 151.78, node: 192.7, argPeri: 240.3, M0: 5.375614, periodDays: 550.30 },
  },

  // ---------------- 天王星：Puck + 不规则卫星（JPL Mean Elements, Ref 43）----------------
  puck: {
    radiusKm: 81, rotationHours: 18.283,
    orbit: { aKm: 86004, e: 0.00039, inc: 0.321, node: 216.1, argPeri: 0, M0: 0.874410, periodDays: 0.7618 },
  },
  francisco: {    // 逆行，天王星不规则卫星中轨道最小的一颗
    radiusKm: 11, rotationHours: -6408,
    orbit: { aKm: 4275700, e: 0.144, inc: 146.8, node: 101.9, argPeri: 137.6, M0: 5.033530, periodDays: 267 },
  },
  caliban: {
    radiusKm: 36, rotationHours: -13920,
    orbit: { aKm: 7167000, e: 0.200, inc: 141.4, node: 174.9, argPeri: 349.7, M0: 4.209734, periodDays: 580 },
  },
  stephano: {
    radiusKm: 16, rotationHours: -16248,
    orbit: { aKm: 7951400, e: 0.235, inc: 143.6, node: 193.3, argPeri: 17.1, M0: 2.869321, periodDays: 677 },
  },
  trinculo: {     // 倾角 167.1°，几乎贴着天王星公转的反方向
    radiusKm: 9, rotationHours: -17976,
    orbit: { aKm: 8502600, e: 0.220, inc: 167.1, node: 196.5, argPeri: 162.2, M0: 0.970403, periodDays: 749 },
  },
  sycorax: {      // 天王星最大的不规则卫星
    radiusKm: 75, rotationHours: -30864,
    orbit: { aKm: 12193200, e: 0.520, inc: 157.0, node: 267.1, argPeri: 25.4, M0: 5.796238, periodDays: 1286 },
  },
  margaret: {     // 天王星唯一**顺行**的不规则卫星（i = 60.5°）
    radiusKm: 10, rotationHours: 39720,
    orbit: { aKm: 14425000, e: 0.642, inc: 60.5, node: 0.9, argPeri: 90.7, M0: 2.022837, periodDays: 1655 },
  },
  prospero: {
    radiusKm: 25, rotationHours: -47376,
    orbit: { aKm: 16221000, e: 0.441, inc: 149.4, node: 324.5, argPeri: 180.4, M0: 3.448771, periodDays: 1974 },
  },
  setebos: {
    radiusKm: 24, rotationHours: -53160,
    orbit: { aKm: 17519800, e: 0.579, inc: 153.9, node: 244.7, argPeri: 356.1, M0: 2.583087, periodDays: 2215 },
  },
  ferdinand: {    // 已知最外侧天王星卫星（~2.04 千万 km）
    radiusKm: 10, rotationHours: -66912,
    orbit: { aKm: 20421400, e: 0.395, inc: 169.2, node: 223.9, argPeri: 166.9, M0: 3.007202, periodDays: 2788 },
  },

  // ---------------- 海王星：内卫星 + 不规则卫星 ----------------
  // 内卫星被 Triton 的引力强烈扰动，倾角/偏心率彼此差异很大。
  naiad: {
    radiusKm: 33, rotationHours: 7.056,
    orbit: { aKm: 48224, e: 0.0047, inc: 4.691, node: 38.7, argPeri: 144.5, M0: 0.106465, periodDays: 0.294 },
  },
  thalassa: {
    radiusKm: 41, rotationHours: 7.464,
    orbit: { aKm: 50074, e: 0.0018, inc: 0.135, node: 124.7, argPeri: 223.6, M0: 0.052360, periodDays: 0.311 },
  },
  despina: {
    radiusKm: 75, rotationHours: 8.04,
    orbit: { aKm: 52526, e: 0.0004, inc: 0.068, node: 0, argPeri: 182.1, M0: 6.180211, periodDays: 0.335 },
  },
  galatea: {
    radiusKm: 88, rotationHours: 10.296,
    orbit: { aKm: 61953, e: 0.0001, inc: 0.034, node: 0, argPeri: 113.9, M0: 0.209440, periodDays: 0.429 },
  },
  larissa: {
    radiusKm: 97, rotationHours: 13.32,
    orbit: { aKm: 73548, e: 0.0012, inc: 0.205, node: 317.4, argPeri: 222, M0: 3.754203, periodDays: 0.555 },
  },
  hippocampus: {
    radiusKm: 17.4, rotationHours: 22.8,
    orbit: { aKm: 105284, e: 0.0005, inc: 0.0641, node: 4, argPeri: 323.3, M0: 5.625196, periodDays: 0.950 },
  },
  proteus: {      // 海王星第二大卫星，形状明显不规则
    radiusKm: 210, rotationHours: 26.928,
    orbit: { aKm: 117646, e: 0.0005, inc: 0.075, node: 355.5, argPeri: 357.2, M0: 5.190609, periodDays: 1.122 },
  },
  nereid: {       // 偏心率 0.751，太阳系偏心率最大的卫星之一
    radiusKm: 178, rotationHours: 8643.1,
    orbit: { aKm: 5513818, e: 0.7507, inc: 7.09, node: 319.5, argPeri: 296.8, M0: 5.558874, periodDays: 360.13 },
  },
  halimede: {     // 逆行
    radiusKm: 31, rotationHours: -45096,
    orbit: { aKm: 16590500, e: 0.521, inc: 119.6, node: 198.5, argPeri: 157.9, M0: 2.370157, periodDays: 1879 },
  },
  sao: {          // 顺行
    radiusKm: 20, rotationHours: 70056,
    orbit: { aKm: 22239900, e: 0.296, inc: 50.2, node: 41.8, argPeri: 93.5, M0: 3.115413, periodDays: 2919 },
  },
  laomedeia: {    // 顺行
    radiusKm: 20, rotationHours: 76032,
    orbit: { aKm: 23499900, e: 0.419, inc: 36.9, node: 57.6, argPeri: 146.2, M0: 4.330162, periodDays: 3168 },
  },
  psamathe: {     // 逆行
    radiusKm: 19, rotationHours: -219576,
    orbit: { aKm: 47646600, e: 0.413, inc: 127.8, node: 302.9, argPeri: 148.2, M0: 3.197443, periodDays: 9149 },
  },
  neso: {         // 逆行，已知距海王星最远的卫星（~5 千万 km，接近希尔球边缘）
    radiusKm: 30, rotationHours: -235320,
    orbit: { aKm: 49897800, e: 0.455, inc: 128.4, node: 55.4, argPeri: 89.8, M0: 0.240855, periodDays: 9805 },
  },

  // ---------------- 冥王星：小卫星（JPL / Wikipedia）----------------
  // 与卡戎成 1:3.16 / 1:3.89 / 1:5.04 / 1:5.98 的近共振链；轨道近圆且几乎共面。
  styx: {
    radiusKm: 5.5, rotationHours: 483.877,
    orbit: { aKm: 42656, e: 0.00579, inc: 0.81, node: 0, argPeri: 322.5, M0: 6.250024, periodDays: 20.16155 },
  },
  nix: {
    radiusKm: 19, rotationHours: 596.511,
    orbit: { aKm: 48694, e: 0.00204, inc: 0.195, node: 0, argPeri: 31.4, M0: 5.902704, periodDays: 24.85463 },
  },
  kerberos: {
    radiusKm: 6, rotationHours: 772.021,
    orbit: { aKm: 57783, e: 0.00328, inc: 0.389, node: 314.3, argPeri: 32.1, M0: 4.818854, periodDays: 32.16756 },
  },
  hydra: {
    radiusKm: 19, rotationHours: 916.842,
    orbit: { aKm: 64738, e: 0.00586, inc: 0.242, node: 114.3, argPeri: 139.3, M0: 5.846853, periodDays: 38.20177 },
  },
};

/**
 * 核心卫星轨道参考面（JPL Planetary Satellite Mean Elements 表头标注）。
 *
 * 未列出的卫星默认 `ecliptic`：i 相对黄道面。
 * 列出的卫星 i 相对**中心天体赤道面**（或近似共面的拉普拉斯面）。
 * ⚠️ 渲染主视图统一以黄道面为基准（见 bodies.js）：本表与 mk() 生成的
 * frameTilt 只作为真实物理信息保留、供信息卡标注，不参与渲染朝向——
 * 叠加轴倾角会让土星卫星整片倾斜、天王星卫星竖成一条线。
 *
 * 注意`不规则卫星单独处理`：希玛利亚群、土卫九/土卫八、北欧/因纽特群、
 * 海王星外卫星群、木星逆行群等都是被捕获天体，JPL 给的是黄道面参考，
 * 一律不在此表中，渲染时保持原样。
 */
export const CORE_MOON_FRAMES = Object.fromEntries([
  // 木星内卫星 + 伽利略卫星：i 相对木星赤道面（轴倾 3.13°）
  'metis', 'adrastea', 'amalthea', 'thebe', 'io', 'europa', 'ganymede', 'callisto',
  // 土星内卫星/牧羊犬 + 主卫星：i 相对拉普拉斯面（≈赤道面，轴倾 26.73°）
  // 土卫八 i=15.47°、土卫九 i=151.78° 是黄道面参考，故意不列
  'prometheus', 'pandora', 'janus', 'epimetheus', 'mimas', 'enceladus', 'tethys',
  'telesto', 'calypso', 'dione', 'helene', 'rhea', 'titan', 'hyperion',
  // 天王星内卫星：i 相对赤道面/拉普拉斯面（轴倾 97.77°）
  'miranda', 'ariel', 'umbriel', 'titania', 'oberon', 'puck',
  // 海王星内卫星 + 逆行的海卫一：i 相对赤道面（轴倾 28.32°）
  // 海卫二 i=7.09° 及更外的不规则群是黄道面参考，故意不列
  'naiad', 'thalassa', 'despina', 'galatea', 'larissa', 'hippocampus', 'proteus', 'triton',
  // 冥王星卫星：与卡戎共面（冥王星轴倾 122.53°）
  'charon', 'styx', 'nix', 'kerberos', 'hydra',
  // 火星卫星：i 相对火星赤道面（轴倾 25.19°）
  'phobos', 'deimos',
].map((id) => [id, 'equatorial']));
