/**
 * 统一场景注册表 —— 阶段二架构级重写：把各 system 的 bodies 配置
 * 转换为统一坐标条目，合并到同一场景数据源。
 *
 * 设计见 docs/unified-coordinate-and-anchor.md。
 *
 * 核心职责：
 * 1. 合并多 system 的 bodies（太阳系 + 银河系，后续扩展行星子系统）
 * 2. 用 compress-coord.js 的统一压缩函数计算所有天体的场景坐标与半径
 * 3. 处理 parent/child 层级（太阳系天体挂太阳，太阳为统一场景原点）
 * 4. 输出统一场景注册表，供 unified-scene.js 挂载渲染
 *
 * 坐标统一约定（重要）：
 * - 统一场景以 **太阳** 为原点 [0, 0, 0]。
 * - 银河系天体的 galaxyPos 来自 galacticToScene(l,b,d)，是「银心为原点」
 *   的绝对坐标（结果 = SUN_GALACTIC_POS + 方向×d）。统一场景中取
 *   相对太阳的方向：normalizeVec(galaxyPos − SUN_GALACTIC_POS)，
 *   距离用 compressDistance(dLy)。
 *   · 太阳自身 galaxyPos = SUN_GALACTIC_POS → 相对方向为零 → 原点。
 *   · 银心 sagA galaxyPos = [0,0,0] → 相对方向 = normalizeVec(−SUN_GALACTIC_POS)。
 * - 太阳系轨道天体：轨道距离用线性缩放 SOLAR_SCALE（AU→场景单位），
 *   保持太阳系内部真实比例。太阳系整体作为 group 挂在太阳下，
 *   相机从银河系拉远时自然缩小成点，无层级割裂。
 *   轨道天体位置每帧按开普勒方程动态计算，注册表只存轨道要素。
 *
 * 两类天体：
 * - 绝对定位天体：有绝对场景坐标 pos，直接挂场景根。
 * - 轨道天体：有轨道要素 orbit，位置相对父天体动态计算。
 */

import solarSystem from './systems/solar.js';
import galaxySystem from './systems/galaxy.js';
import {
  COMPRESSION,
  SOLAR_SCALE,
  compressDistance,
  compressRadius,
  compressRadiusSun,
  AU_KM,
  AU_TO_LY,
  SUN_RADIUS_KM,
} from './compress-coord.js';
import { SUN_GALACTIC_POS } from './coord/galactic.js';

// ---------- 向量工具 ----------
function normalizeVec(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-15) return [0, 0, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}
function scaleVec(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

// 太阳到银心的真实距离（光年）≈ 8.2 kpc × 3261.56
const SUN_TO_GALAXY_CENTER_LY = 8.2 * 3261.56;

/**
 * 计算天体的统一场景半径。
 * 优先级：realRadiusKm → radiusSun → fixedSize。
 * minSizeUnits 作为下限兜底（彗核等本就该小到几乎不可见）。
 */
function computeRadius(def) {
  if (def.realRadiusKm != null) {
    const r = compressRadius(def.realRadiusKm);
    return Math.max(r, def.minSizeUnits ?? 0);
  }
  if (def.radiusSun != null) {
    return compressRadiusSun(def.radiusSun);
  }
  // 只有 fixedSize（深空天体展示物、黑洞锚点等）：保留为兜底显示尺寸
  return def.fixedSize ?? 0.07;
}

/**
 * 构建统一场景注册表。
 *
 * @returns {object} 注册表对象：
 *   bodies    —— 所有天体条目数组
 *   byId      —— id → 条目映射
 *   systems   —— 参与的系统列表
 *   origin    —— 统一场景原点天体 id（'sun'）
 *   sunPos    —— 太阳场景位置（[0,0,0]）
 *   galaxyCenterPos —— 银心场景位置
 *   compression —— 当前压缩参数快照
 */
export function buildSceneRegistry() {
  const bodies = [];
  const byId = new Map();

  // ---- 太阳：统一场景原点 ----
  const sunDef = galaxySystem.bodies.find((b) => b.id === 'sun');
  const sunEntry = {
    id: 'sun',
    name: sunDef.name,
    systemId: 'galaxy',
    kind: 'star',
    parent: null,
    pos: [0, 0, 0],
    radius: computeRadius(sunDef),
    realRadiusKm: SUN_RADIUS_KM,
    dLy: 0,
    orbit: null,
    render: {
      color: sunDef.color,
      glowSize: sunDef.glowSize,
      radiusSun: sunDef.radiusSun,
      childSystem: sunDef.childSystem,
      childSystemLabel: sunDef.childSystemLabel,
      size: 0,
    },
    navGroup: sunDef.navGroup,
    info: sunDef.info,
  };
  bodies.push(sunEntry);
  byId.set('sun', sunEntry);

  // ---- 银心 sagA：方向 = normalizeVec(−SUN_GALACTIC_POS)，距离 = compressDistance(太阳到银心光年) ----
  const sagADef = galaxySystem.bodies.find((b) => b.id === 'sagA');
  let galaxyCenterPos = null;
  if (sagADef) {
    const dir = normalizeVec([-SUN_GALACTIC_POS[0], -SUN_GALACTIC_POS[1], -SUN_GALACTIC_POS[2]]);
    const dist = compressDistance(SUN_TO_GALAXY_CENTER_LY);
    galaxyCenterPos = scaleVec(dir, dist);
    const sagAEntry = {
      id: 'sagA',
      name: sagADef.name,
      systemId: 'galaxy',
      kind: 'galaxy-center',
      parent: null,
      pos: galaxyCenterPos,
      // 黑洞锚点：银河系尺度上用固定显示尺寸，近景展示物由 deepSky 决定
      radius: sagADef.fixedSize ?? 1.1,
      realRadiusKm: null,
      dLy: SUN_TO_GALAXY_CENTER_LY,
      orbit: null,
      render: {
        color: sagADef.color,
        glowSize: sagADef.glowSize,
        deepSky: sagADef.deepSky,
        size: 0,
      },
      navGroup: sagADef.navGroup,
      info: sagADef.info,
    };
    bodies.push(sagAEntry);
    byId.set('sagA', sagAEntry);
  }

  // ---- 其他银河系天体：galaxyPos 是银心为原点的绝对坐标，减去太阳位置得相对方向 ----
  for (const def of galaxySystem.bodies) {
    if (def.id === 'sun' || def.id === 'sagA') continue;
    // galaxyPos = SUN_GALACTIC_POS + 方向×d（银心为原点），减太阳位置得相对方向
    const relDir = normalizeVec([
      def.galaxyPos[0] - SUN_GALACTIC_POS[0],
      def.galaxyPos[1] - SUN_GALACTIC_POS[1],
      def.galaxyPos[2] - SUN_GALACTIC_POS[2],
    ]);
    const dist = compressDistance(def.dLy ?? 0);
    const pos = scaleVec(relDir, dist);
    const kind = def.deepSky?.kind || (def.star ? 'star' : 'body');
    const entry = {
      id: def.id,
      name: def.name,
      nameEn: def.nameEn,
      systemId: 'galaxy',
      kind,
      parent: null,
      pos,
      radius: computeRadius(def),
      realRadiusKm: def.realRadiusKm ?? null,
      dLy: def.dLy ?? 0,
      orbit: null,
      render: {
        color: def.color,
        glowSize: def.glowSize,
        deepSky: def.deepSky,
        radiusSun: def.radiusSun,
        pointOnly: def.pointOnly,
        pointKind: def.pointKind,
        haloOpacity: def.haloOpacity,
        starBoost: def.starBoost,
        size: 0,
      },
      navGroup: def.navGroup,
      childSystem: def.childSystem,
      childSystemLabel: def.childSystemLabel,
      childSystemShort: def.childSystemShort,
      info: def.info,
    };
    bodies.push(entry);
    byId.set(def.id, entry);
  }

  // ---- 太阳系天体：轨道天体，parent = sun ----
  // 轨道距离用线性缩放 SOLAR_SCALE（AU→场景单位），保持太阳系内部真实比例。
  // 不能用统一幂律压缩：1 AU = 1.58e-5 ly，p_d=0.35 压缩后仅 0.016，
  // 小于太阳半径 0.098，地球会陷进太阳。线性缩放下地球轨道=0.2，
  // 是太阳半径的 2 倍，比例协调；太阳系整体挂太阳下，相机拉远时自然缩小成点。
  // 轨道下限：太阳半径用全局幂律压缩（0.098），水星轨道线性缩放后 0.077 < 太阳半径，
  // 水星会陷进太阳。给轨道半长轴设下限 sunRadius×1.15，只影响水星（地球 0.2 已超下限）。
  const sunRadius = sunEntry.radius;
  const minOrbit = sunRadius * 1.15;
  for (const def of solarSystem.bodies) {
    const orbit = def.orbit;
    let orbitA = null;
    let dLy = null;
    if (orbit) {
      const aAU = orbit.aAU != null ? orbit.aAU : (orbit.aKm ?? 0) / AU_KM;
      orbitA = Math.max(aAU * SOLAR_SCALE, minOrbit);
      dLy = aAU * AU_TO_LY;
    }
    const entry = {
      id: def.id,
      name: def.name,
      systemId: 'solar',
      kind: def.comet ? 'comet' : 'planet',
      parent: 'sun',
      pos: null, // 动态计算，不存绝对位置
      radius: computeRadius(def),
      realRadiusKm: def.realRadiusKm ?? null,
      dLy,
      orbit: orbit
        ? {
          a: orbitA,
          e: orbit.e ?? 0,
          inc: orbit.inc ?? 0,
          node: orbit.node ?? 0,
          argPeri: orbit.argPeri ?? 0,
          M0: orbit.M0 ?? 0,
          periodDays: orbit.periodDays ?? null,
          color: orbit.color,
          opacity: orbit.opacity,
          showLine: orbit.showLine !== false,
        }
        : null,
      render: {
        texture: def.texture,
        bump: def.bump,
        bumpScale: def.bumpScale,
        color: def.color,
        atmosphere: def.atmosphere,
        atmosphereRotateHours: def.atmosphereRotateHours,
        ring: def.ring,
        comet: def.comet,
        model: def.model,
        tilt: def.tilt,
        rotationHours: def.rotationHours,
        size: 0,
      },
      childSystem: def.childSystem,
      navGroup: def.navGroup,
      info: def.info,
    };
    // 近日点下限：太阳半径在统一场景中被压缩得较小，但高偏心率彗星
    // 的近日点仍可能陷进太阳。收渲染用偏心率（真实值保留在 eReal）。
    if (entry.orbit && entry.orbit.a > 0) {
      const perihelion = entry.orbit.a * (1 - entry.orbit.e);
      if (perihelion < sunRadius * 1.1 && entry.orbit.e > 0) {
        entry.orbit.e = Math.max(0, 1 - (sunRadius * 1.1) / entry.orbit.a);
      }
    }
    bodies.push(entry);
    byId.set(def.id, entry);
  }

  // ---- 统一设置 render.size = radius ----
  for (const entry of bodies) {
    entry.render.size = entry.radius;
  }

  return {
    bodies,
    byId,
    systems: [
      { id: 'solar', label: solarSystem.label },
      { id: 'galaxy', label: galaxySystem.label },
    ],
    origin: 'sun',
    sunPos: [0, 0, 0],
    galaxyCenterPos,
    compression: { ...COMPRESSION },
  };
}

// ---------- 便捷查询 ----------

/** 按 id 查条目 */
export function getBody(registry, id) {
  return registry.byId.get(id) ?? null;
}

/** 所有轨道天体（位置动态计算） */
export function orbitalBodies(registry) {
  return registry.bodies.filter((b) => b.orbit);
}

/** 所有绝对定位天体（位置固定） */
export function absoluteBodies(registry) {
  return registry.bodies.filter((b) => !b.orbit);
}

/** 获取某天体的所有直接子天体 */
export function childrenOf(registry, parentId) {
  return registry.bodies.filter((b) => b.parent === parentId);
}

/**
 * 计算天体到统一场景原点（太阳）的场景距离。
 * 轨道天体取轨道半长轴，绝对天体取 pos 模长。
 */
export function sceneDistanceToOrigin(entry) {
  if (entry.orbit?.a != null) return entry.orbit.a;
  return Math.hypot(entry.pos[0], entry.pos[1], entry.pos[2]);
}
