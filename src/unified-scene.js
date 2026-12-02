/**
 * 统一场景框架 —— 阶段二架构级重写的核心运行时。
 *
 * 设计见 docs/unified-coordinate-and-anchor.md。
 *
 * 核心目标：替代「每层级独立页面、每页新建 Scene/Camera/Renderer」的割裂结构，
 * 封装**单一** THREE.Scene / Camera / Renderer / OrbitControls / 后处理，
 * 把所有天体（太阳系 + 银河系）统一挂载到同一场景，由单一相机连续缩放导航。
 *
 * 层级不再是页面边界，而是相机取景预设：
 * - 从地球视角缩小 → 太阳系尺度 → 银河系尺度，是同一条连续缩放链
 * - 天体按角尺寸自然显隐（复用 backdrop.js 的视锥可见性判定）
 * - 所有天体在同一坐标系，不存在跨页销毁相机
 *
 * 挂载策略：
 * - 绝对定位天体（银河系恒星/深空天体/银心）：group.position 直接设为注册表 pos
 * - 轨道天体（太阳系行星/彗星）：挂到父天体 anchor 下，每帧按开普勒方程更新位置
 * - 太阳 = 统一场景原点 [0,0,0]，同时是太阳系天体的父级和点光源位置
 *
 * 复用而非重造：createBody（bodies.js）、solveKepler/orbitPoint、
 * 后处理（EffectComposer/OutlinePass/UnrealBloomPass）、OrbitControls 全部沿用。
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { createBody, solveKepler, orbitPoint } from './bodies.js';
import { createCometParts, updateComet, updateCometViewport, cometGlobals } from './comet.js';
import { createWarp } from './warp.js';
import { pointWorldSize } from './backdrop.js';
import { lodStateFor, lodSummary, LOD_MODES } from './angular-lod.js';
import {
  buildViewFrames,
  zoomDistance,
  frameAtDistance,
  nearestFrameId,
  frameForBody,
  buildFocusPath,
  viaFrameFor,
  stepFrame,
  lodForDistance,
} from './view-presets.js';

const DEG = Math.PI / 180;
const loadTexture = new THREE.TextureLoader();

// 发光天体：角尺寸退化成点后仍保留恒定占屏的光晕（它们是远景锚点，不能消失）。
// 不发光天体（行星/彗星/普通 body）：退化成点后球体隐藏，符合「太阳系缩小后其他行星不可见」。
const EMISSIVE_KINDS = new Set(['star', 'galaxy-center', 'nebula', 'cluster', 'blackhole']);
// 光晕在特写/球面态的原始尺寸倍数（与挂载循环里 makeStarHalo 的默认值一致）
const HALO_BASE_FACTOR = 6;

/**
 * 创建统一场景框架。
 *
 * @param {object} registry 由 buildSceneRegistry() 返回的统一场景注册表
 * @param {object} [opts]
 * @param {HTMLElement} [opts.container] 渲染容器（默认 document.body）
 * @param {number} [opts.fov=45] 相机视场角
 * @returns {object} 统一场景实例，暴露 scene/camera/controls/composer/animate/resize/dispose
 */
export function createUnifiedScene(registry, opts = {}) {
  const container = opts.container ?? document.body;
  const fov = opts.fov ?? 45;

  // ---------- 基础三件套（单一，全局唯一）----------
  // 远裁剪面：统一场景跨度极大（太阳半径 0.098 ~ 可观测宇宙 60000），
  // 用 logarithmicDepthBuffer 解决跨数量级 z-fighting。
  const farPlane = 1e8;
  // 近裁剪面必须远小于最小特写距离（地球半径 0.015 → 特写距离 0.135），
  // 否则太阳系天体全部被裁掉，只剩远景光晕——画面看着像空场。
  // 跨 1e-5 ~ 1e8 共 13 个数量级，靠 logarithmicDepthBuffer 消除 z-fighting。
  const nearPlane = 1e-5;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    fov,
    window.innerWidth / window.innerHeight,
    nearPlane,
    farPlane
  );

  const renderer = new THREE.WebGL1Renderer({ logarithmicDepthBuffer: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);
  container.style.overflow = 'hidden';

  updateCometViewport(camera, window.innerHeight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.75;
  controls.screenSpacePanning = false;
  // 缩放完全由 view-presets 的连续对数缩放接管（onWheel），否则 OrbitControls
  // 的 dolly 会和取景距离互拽；平移也关闭，target 始终由聚焦锚点决定。
  controls.enableZoom = false;
  controls.enablePan = false;

  // ---------- 后处理（单一 composer）----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const outlinePass = new OutlinePass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    scene,
    camera
  );
  outlinePass.edgeStrength = 3;
  outlinePass.edgeGlow = 1;
  outlinePass.visibleEdgeColor.set(0xffffff);
  outlinePass.hiddenEdgeColor.set(0x190a05);
  composer.addPass(outlinePass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight), 1, 0.4, 0.85
  );
  bloomPass.threshold = 1;
  bloomPass.radius = 0.9;
  composer.addPass(bloomPass);

  // ---------- 星际跃迁层 ----------
  const warp = createWarp(scene, camera, controls);

  // ---------- 取景预设与连续缩放状态（#164）----------
  // 一条按距离递增的取景帧链，把「层级」降级为相机位姿：
  //   地球特写(0.13) → 行星际(1.6) → 太阳系(15) → 太阳邻域(40) →
  //   银河系局部(171) → 银河系(832) → 本星系群(2942) → 宇宙(69054)
  // 滚轮在链上做连续对数缩放，帧间对 target 平滑插值，实现
  // 「从地球慢慢缩小变成太阳系视角」的连续形变，而不是跨页硬切。
  const frames = buildViewFrames(registry);
  const urlFrame = typeof location !== 'undefined'
    ? new URLSearchParams(location.search).get('frame') : null;
  const initialFrame = frames.find((f) => f.id === urlFrame)
    ?? frames.find((f) => f.id === 'solar-system')
    ?? frames[0];
  const view = {
    distance: initialFrame.distance,
    frame: initialFrame,          // 连续插值出的当前取景帧（随滚轮变化）
    focusFrame: initialFrame,     // 导航目标帧（goToFrame/focusOn 设定，飞行落定后保持）
    initialized: false,
    targetPositions: {},
  };

  /** 解析各 targetId 的当前世界位置：轨道天体取 anchor 世界坐标，绝对天体取注册表 pos */
  function resolveTargetPositions() {
    // 除帧链锚点外，还要解析当前导航目标（body:mars 这类特写帧的 targetId 不在链上）
    const ids = new Set(frames.map((f) => f.targetId));
    if (view.focusFrame?.targetId) ids.add(view.focusFrame.targetId);
    for (const id of ids) {
      const node = nodes.get(id);
      if (node?.anchor) {
        const v = new THREE.Vector3();
        node.anchor.getWorldPosition(v);
        view.targetPositions[id] = [v.x, v.y, v.z];
      } else {
        const entry = registry.byId.get(id);
        if (entry?.pos) view.targetPositions[id] = [...entry.pos];
      }
    }
    return view.targetPositions;
  }

  /** 当前视线方向：相机 → target 的单位向量（保留用户拖拽的视角，缩放不强行转向） */
  function currentDir() {
    return camera.position.clone().sub(controls.target).normalize().negate();
  }

  // ---------- #165 精细 LOD：逐天体按角尺寸判定（不复刻一刀切）----------
  const lodStates = new Map();
  let lodSummaryCache = { closeup: 0, sphere: 0, fading: 0, point: 0, sphereVisible: 0, pointVisible: 0 };
  const _lodWorld = new THREE.Vector3();

  /**
   * 每帧更新：对每个天体算「相机到它的真实距离 ÷ 它自身半径」，按角尺寸决定
   * 球面 → 淡出 → 点 → 隐藏。这是 #165 的核心，取代 #164 按统一 view.distance
   * 一刀切的做法：
   *   - 发光天体（恒星/银心/星云/黑洞）超 60R 退化为恒定占屏光晕点，永不消失；
   *   - 不发光天体（行星/彗星）超 60R 球体隐藏 —— 对应「太阳系缩小后其他行星不可见」；
   *   - 淡出区间（12R~60R）改 material.opacity 平滑过渡，不硬切。
   * 轨道线是辅助线，仍按粗粒度距离阈值显隐（与球面角尺寸无关）。
   */
  function applyLod() {
    const lineLod = lodForDistance(frames, view.distance);
    const viewportH = window.innerHeight;
    lodStates.clear();

    for (const [id, n] of nodes) {
      // 世界位置：轨道天体取 anchor（每帧公转更新），绝对天体取 group（含银盘慢转）
      if (n.anchor && n.def?.orbit) {
        n.anchor.getWorldPosition(_lodWorld);
      } else if (n.group) {
        n.group.getWorldPosition(_lodWorld);
      } else {
        continue;
      }
      const distance = camera.position.distanceTo(_lodWorld);
      const state = lodStateFor(n.lodRadius, distance);
      lodStates.set(id, { ...state, distance });

      // 球体：淡出区间透明化，退化成点则隐藏
      if (n.mesh) {
        if (state.mode === LOD_MODES.FADING) {
          n.mesh.material.transparent = true;
          n.mesh.material.opacity = state.opacity;
          n.mesh.material.depthWrite = false;
          n.mesh.visible = true;
        } else if (state.mode === LOD_MODES.POINT) {
          n.mesh.visible = false;
        } else {
          n.mesh.material.transparent = false;
          n.mesh.material.opacity = 1;
          n.mesh.material.depthWrite = true;
          n.mesh.visible = true;
        }
      }

      // 光晕：发光天体退化成点后保持恒定占屏亮点（远景锚点不能消失），
      // 否则回到原始尺寸。这样「缩小到银河系仍看得见太阳/比邻星」自然成立。
      if (n.emissive && n.halo) {
        if (state.pointVisible) {
          const px = pointWorldSize(distance, fov, viewportH, 4);
          n.halo.scale.set(px, px, 1);
        } else {
          n.halo.scale.set(n.haloBaseSize, n.haloBaseSize, 1);
        }
        n.halo.visible = true;
      }

      // 轨道线：粗粒度距离阈值，尊重 showLine 配置
      if (n.orbitLine) {
        n.orbitLine.visible = lineLod.orbitLines && n.def?.orbit?.showLine !== false;
      }
    }

    // 太阳的独立显示球（sunMesh）与 sun 节点同步 LOD，避免拉远后仍是实心球
    const sunState = lodStates.get('sun');
    if (sunState && sunMesh) {
      if (sunState.mode === LOD_MODES.FADING) {
        sunMesh.material.transparent = true;
        sunMesh.material.opacity = sunState.opacity;
        sunMesh.visible = true;
      } else if (sunState.mode === LOD_MODES.POINT) {
        sunMesh.visible = false;
      } else {
        sunMesh.material.transparent = false;
        sunMesh.material.opacity = 1;
        sunMesh.visible = true;
      }
    }

    lodSummaryCache = lodSummary(lodStates);
    return lodSummaryCache;
  }

  /** 首次启动时把相机摆到初始取景帧 */
  function initView() {
    if (view.initialized) return;
    const positions = resolveTargetPositions();
    const frame = frameAtDistance(frames, view.distance, positions);
    view.frame = frame;
    controls.target.set(...frame.target);
    camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(...frame.dir), -view.distance);
    camera.lookAt(controls.target);
    camera.updateProjectionMatrix();
    view.initialized = true;
    applyLod();
  }

  /**
   * 每帧跟随 target：轨道天体在公转，只平移相机与 target 保持相对偏移，
   * 不重置用户拖拽出来的视线方向。这使得「从地球缩小到太阳系」时
   * target 从地球平滑滑向太阳，画面连续形变，没有锚点跳变。
   */
  function followTarget() {
    const positions = resolveTargetPositions();
    let target;
    if (view.focusFrame?.id?.startsWith('body:')) {
      // 天体特写：必须跟随该天体（如火星在公转），不能用帧链插值的锚点，
      // 否则飞行刚落定镜头就飘回地球，天体跑出画面。
      target = positions[view.focusFrame.targetId] ?? [0, 0, 0];
      view.frame = { ...view.focusFrame, target, distance: view.distance };
    } else {
      const frame = frameAtDistance(frames, view.distance, positions);
      view.frame = frame;
      target = frame.target;
    }
    const offset = camera.position.clone().sub(controls.target);
    controls.target.set(...target);
    camera.position.copy(controls.target).add(offset);
    return view.frame;
  }

  /** 滚轮连续缩放：改距离 + 跟随插值 target，保留当前视线方向 */
  function onWheel(e) {
    e.preventDefault();
    if (warp.active) {
      // 用户主动打断飞行：以飞行当前位姿的距离作为新起点，避免跳变
      view.distance = camera.position.distanceTo(controls.target);
      warp.abort();
    }
    const dir = currentDir();
    const positions = resolveTargetPositions();
    view.distance = zoomDistance(view.distance, e.deltaY, frames);
    const frame = frameAtDistance(frames, view.distance, positions);
    view.frame = frame;
    // 用户主动滚轮 = 离开「聚焦天体特写」，回到连续取景链
    view.focusFrame = null;
    controls.target.set(...frame.target);
    camera.position.copy(controls.target).addScaledVector(dir, -view.distance);
    camera.lookAt(controls.target);
    applyLod();
  }
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  // ---------- 光照 ----------
  // 统一场景中太阳在原点：用 PointLight 居中照明，太阳系天体受光。
  // 银河系天体（恒星/深空）用自发光材质（MeshBasicMaterial），不受此光影响。
  scene.add(new THREE.AmbientLight(0x222222, 6));

  const sunDef = registry.byId.get('sun');
  const sunRadius = sunDef?.radius ?? 0.1;
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(sunRadius, 32, 20),
    new THREE.MeshStandardMaterial({
      emissive: 0xfff88f,
      emissiveIntensity: 1.9,
    })
  );
  sunMesh.userData.bodyId = 'sun';
  sunMesh.position.set(0, 0, 0);
  scene.add(sunMesh);

  // 点光源在太阳位置，照亮太阳系天体。
  // 强度按统一场景的压缩比例缩放：原页轨道 34~663 单位用 1200，
  // 这里轨道 0.2~6 单位（缩小约 65 倍）→ 衰减 65^1.4 ≈ 430 倍，
  // 故强度取 1200/430 ≈ 2.8；再留 bloom 余量取 2.4，否则画面全白过曝。
  const pointLight = new THREE.PointLight(0xfdffd3, 2.4, 20, 1.4);
  pointLight.castShadow = true;
  pointLight.shadow.mapSize.width = 1024;
  pointLight.shadow.mapSize.height = 1024;
  scene.add(pointLight);

  // ---------- 天体挂载 ----------
  const nodes = new Map();        // id → createBody 返回的节点
  const raycastTargets = [];      // 拾取目标列表
  const cometNodes = [];          // 含彗尾的天体（尾巴挂 scene 根）
  const galaxyGroup = new THREE.Group(); // 银河系天体整体（可慢转）
  scene.add(galaxyGroup);

  /** 给恒星天体加自发光核 + 加法混合光晕 */
  function makeStarHalo(color, size) {
    const mat = new THREE.SpriteMaterial({
      color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.8,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(size, size, 1);
    return sprite;
  }

  for (const entry of registry.bodies) {
    const def = entry.render;
    def.id = entry.id;
    def.name = entry.name;
    def.size = entry.radius;
    // 关键：轨道要素在 entry.orbit，不在 entry.render。createBody 依赖 def.orbit
    // 建轨道面/轨道线，动画循环也靠 n.def.orbit 每帧解开普勒方程更新位置。
    // 漏掉这一行会让所有行星停在原点（叠在太阳里），画面表现为太阳过曝全白。
    def.orbit = entry.orbit;

    const node = createBody(def);

    // 彗星：彗发与尾巴挂 scene 根（世界坐标背离太阳）
    if (def.comet && node.mesh) {
      node.comet = createCometParts(def, node.mesh);
      scene.add(node.comet.coma);
      scene.add(node.comet.coma2);
      scene.add(node.comet.ion);
      scene.add(node.comet.dust);
      cometNodes.push(node);
    }

    // 挂载位置：轨道天体挂父 anchor，绝对天体挂 galaxyGroup
    if (entry.orbit && entry.parent && nodes.has(entry.parent)) {
      const parentNode = nodes.get(entry.parent);
      parentNode.anchor.add(node.group);
    } else if (entry.id === 'sun') {
      // 太阳本身已在 scene 根（sunMesh），其 anchor 供行星挂载
      // createBody 为太阳建的 group 也挂 scene 根
      scene.add(node.group);
    } else {
      // 绝对定位天体：设位置，挂 galaxyGroup（随银盘慢转）
      node.group.position.set(entry.pos[0], entry.pos[1], entry.pos[2]);
      galaxyGroup.add(node.group);
    }

    // 恒星锚点：自发光核 + 光晕
    if (entry.kind === 'star' || entry.kind === 'galaxy-center' || entry.kind === 'nebula' || entry.kind === 'cluster' || entry.kind === 'blackhole') {
      if (node.mesh) {
        const boost = def.starBoost ?? 1.6;
        const c = new THREE.Color(def.color ?? 0xffffff).multiplyScalar(boost);
        node.mesh.material = new THREE.MeshBasicMaterial({ color: c });
        node.mesh.material.toneMapped = false;
        const halo = makeStarHalo(def.color ?? 0xffffff, def.glowSize ?? (entry.radius ?? 1) * 6);
        halo.userData.bodyId = entry.id;
        if (def.haloOpacity != null) halo.material.opacity = def.haloOpacity;
        node.group.add(halo);
        node.halo = halo;
      }
    }

    // 拾取目标
    if (node.mesh) {
      node.mesh.userData.bodyId = entry.id;
      raycastTargets.push(node.mesh);
    }
    if (node.halo) {
      node.halo.userData.bodyId = entry.id;
      raycastTargets.push(node.halo);
    }
    if (node.pick) {
      raycastTargets.push(node.pick);
    }

    // createBody 把轨道线直接 add 到 plane，返回值未暴露；这里记录引用供 LOD 显隐
    if (node.plane) {
      node.orbitLine = node.plane.children.find(
        (c) => c.isLine || c.isLineLoop || c.isLineSegments
      ) ?? null;
    }

    // #165 精细 LOD 元数据：每个天体按自身半径 + 相机距离独立判定，不再一刀切。
    node.lodRadius = entry.radius;
    node.emissive = EMISSIVE_KINDS.has(entry.kind);
    node.haloBaseSize = def.glowSize ?? (entry.radius ?? 1) * HALO_BASE_FACTOR;
    node.entryKind = entry.kind;

    nodes.set(entry.id, node);
  }

  // ---------- 动画循环 ----------
  let elapsedDays = 0;
  let last = performance.now();
  let running = false;

  // 鼠标 NDC（供拾取），由 setMouse 注入
  const mouseNDC = new THREE.Vector2(0, 0);

  function animate() {
    if (!running) return;
    const now = performance.now();
    const dtSec = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dtDays = dtSec * 30; // 时间流速：30 天/秒（与太阳系页一致）
    elapsedDays += dtDays;

    // 公转：解开普勒方程
    for (const [id, n] of nodes) {
      const d = n.def;
      if (d.orbit) {
        const T = d.orbit.periodDays;
        if (T) {
          const M = (2 * Math.PI * elapsedDays) / T + (d.orbit.M0 ?? 0);
          const E = solveKepler(M, d.orbit.e ?? 0);
          const p = orbitPoint(d.orbit.a, d.orbit.e ?? 0, E);
          n._E = E;
          if (n.mesh) n.mesh.position.set(p.x, 0, p.z);
          else if (n.model) n.model.position.set(p.x, 0, p.z);
          n.anchor.position.set(p.x, 0, p.z);
        }
      }
      // 自转
      if (n.mesh && d.rotationHours) {
        n.mesh.rotateY(((2 * Math.PI) / (d.rotationHours / 24)) * dtDays);
      }
      if (n.atmosphere && d.atmosphereRotateHours) {
        n.atmosphere.rotateY(((2 * Math.PI) / (d.atmosphereRotateHours / 24)) * dtDays);
      }
    }

    // 彗尾
    cometGlobals.uTime.value = now / 1000;
    for (const n of cometNodes) {
      updateComet(n, new THREE.Vector3(0, 0, 0), 1);
    }

    // 银河系慢转
    galaxyGroup.rotation.y += dtSec * 0.006;

    // 太阳自转
    sunMesh.rotateY(((2 * Math.PI) / (609.12 / 24)) * dtDays);

    // 跃迁（飞行过渡期间相机由 warp 接管）
    warp.update(dtSec);

    // 取景跟随：飞行期间不干预相机位姿；否则每帧跟随插值后的 target，
    // 让「从地球缩小到太阳系」是连续形变，且保留用户拖拽出的视线方向。
    if (!warp.flying && view.initialized) {
      followTarget();
    }

    // #165：每帧按相机真实位姿重算逐天体角尺寸 LOD（轨道天体在公转、相机在缩放，
    // 距离每帧都变，必须每帧更新，不能在滚轮/落位时才算）。拾取紧随其后用最新结果。
    if (view.initialized) applyLod();

    // 拾取描边（只拾取可见对象：被 LOD 隐藏的远处行星不响应点击）
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mouseNDC, camera);
    const visibleTargets = raycastTargets.filter((o) => o.visible && o.parent?.visible !== false);
    const hits = raycaster.intersectObjects(visibleTargets, false);
    outlinePass.selectedObjects = hits.length ? [hits[0].object] : [];

    // controls 更新（跃迁飞行期间让路）
    if (!warp.flying) {
      controls.update();
    }

    requestAnimationFrame(animate);
    composer.render();
  }

  // ---------- 鼠标注入（供拾取）----------
  function setMouse(clientX, clientY) {
    mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;
  }

  // ---------- 尺寸调整 ----------
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    outlinePass.resolution.set(w, h);
    bloomPass.resolution.set(w, h);
    updateCometViewport(camera, h);
  }

  /**
   * 沿取景帧链飞行：每段用 warp.flyTo 做真实相机位姿插值 + 星场飞驰，
   * 段间用 onDone 链式衔接，上一段终点即下一段起点，位姿连续无跳变。
   * 目标随公转/自转移动时用 resolve 每帧重算终点，镜头一路追着飞。
   */
  function flyFrames(path, onDone) {
    let i = 0;
    const next = () => {
      if (i >= path.length) { onDone?.(); return; }
      const frame = path[i++];

      // 终点 target 每帧重算：轨道天体在公转，银河系整体在慢转
      const targetNow = () => {
        const node = nodes.get(frame.targetId);
        if (node?.anchor) {
          const v = new THREE.Vector3();
          node.anchor.getWorldPosition(v);
          return v;
        }
        const entry = registry.byId.get(frame.targetId);
        return entry?.pos
          ? new THREE.Vector3(entry.pos[0], entry.pos[1], entry.pos[2])
          : new THREE.Vector3();
      };
      const poseFor = (t) => ({
        pos: t.clone().addScaledVector(new THREE.Vector3(...frame.dir), -frame.distance),
        target: t,
      });
      const currentDist = camera.position.distanceTo(controls.target);
      const dirSign = frame.distance < currentDist ? 1 : -1;

      let settled = false;
      const settle = () => {
        if (settled) return;          // REDUCED 下 flyTo 会自己调 onDone，防止重复推进
        settled = true;
        view.distance = frame.distance;
        view.frame = frame;
        view.focusFrame = frame;   // 飞行落定：记住导航目标，不被帧链插值覆盖
        applyLod();
        next();
      };

      const started = warp.flyTo({
        to: poseFor(targetNow()),
        resolve: () => poseFor(targetNow()),
        seconds: 2.6,
        direction: dirSign,
        onDone: settle,
      });
      if (!started) {
        // 无障碍 / warp 未就绪：直接落位到该帧，保证导航仍然可用
        const pose = poseFor(targetNow());
        controls.target.copy(pose.target);
        camera.position.copy(pose.pos);
        camera.lookAt(controls.target);
        settle();
      }
    };
    next();
  }

  // ---------- 公开 API ----------
  const api = {
    scene,
    camera,
    renderer,
    controls,
    composer,
    outlinePass,
    bloomPass,
    warp,
    nodes,
    registry,
    galaxyGroup,
    sunMesh,
    raycastTargets,

    /** 启动渲染循环（首次启动时摆好初始取景位姿） */
    start() {
      if (running) return;
      running = true;
      last = performance.now();
      initView();
      animate();
    },

    /** 停止渲染循环 */
    stop() {
      running = false;
    },

    /** 注入鼠标位置（供拾取） */
    setMouse,

    /** 拾取屏幕坐标处的天体 id（点击聚焦用；跳过被 LOD 隐藏的对象） */
    pickAt(clientX, clientY) {
      setMouse(clientX, clientY);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouseNDC, camera);
      const visibleTargets = raycastTargets.filter(
        (o) => o.visible && o.parent?.visible !== false
      );
      const hits = raycaster.intersectObjects(visibleTargets, false);
      return hits.length ? (hits[0].object.userData.bodyId ?? null) : null;
    },

    /** 尺寸调整 */
    resize,

    /** 获取天体节点 */
    getNode(id) {
      return nodes.get(id) ?? null;
    },

    /**
     * 聚焦到某天体（#164 核心）：先退回共同祖先视角，再飞向目标特写。
     * 地球→火星：太阳系全景 → 火星特写；
     * 地球→比邻星：太阳邻域（太阳成点、比邻星可见）→ 比邻星特写。
     */
    focusOn(id) {
      const targetFrame = frameForBody(registry, id);
      if (!targetFrame) return false;
      const currentDist = camera.position.distanceTo(controls.target);
      const via = viaFrameFor(frames, currentDist, targetFrame.distance,
        { toEntry: registry.byId.get(id) });
      const path = buildFocusPath(frames, currentDist, targetFrame, { via });
      flyFrames(path);
      return true;
    },

    /** 飞到指定取景帧（层级导航按钮用） */
    goToFrame(frameId) {
      const frame = frames.find((f) => f.id === frameId);
      if (!frame) return false;
      flyFrames([frame]);
      return true;
    },

    /** 上钻/下钻一档：direction +1 放大下钻 / -1 缩小上浮 */
    step(direction) {
      const currentDist = camera.position.distanceTo(controls.target);
      const id = stepFrame(frames, currentDist, direction);
      return id ? api.goToFrame(id) : false;
    },

    /** 取景状态调试钩子（供 check 脚本断言） */
    get viewState() {
      return {
        distance: view.distance,
        cameraDistance: camera.position.distanceTo(controls.target),
        // 导航目标帧优先：聚焦火星后，即使帧链插值落在地球特写附近，
        // 也要如实报告 body:mars，不能被 followTarget 的插值冲掉。
        frameId: view.focusFrame?.id ?? view.frame?.id ?? nearestFrameId(frames, view.distance),
        tier: view.focusFrame?.base?.tier ?? view.frame?.base?.tier ?? null,
        target: view.frame?.target ? [...view.frame.target] : null,
        camPos: camera.position.toArray(),
        // #164 粗粒度取景 LOD（轨道线/行星开关，兼容既有断言）
        lod: lodForDistance(frames, view.distance),
        // #165 精细角尺寸 LOD：汇总 + 逐天体状态（CDP 断言显隐用）
        angularLod: { ...lodSummaryCache },
        bodyLod: Object.fromEntries(
          [...lodStates].map(([id, s]) => [id, {
            mode: s.mode,
            ratio: Number.isFinite(s.ratio) ? Number(s.ratio.toFixed(3)) : 'Infinity',
            opacity: Number(s.opacity.toFixed(4)),
            sphereVisible: s.sphereVisible,
            pointVisible: s.pointVisible,
            distance: Number(s.distance.toFixed(4)),
          }])
        ),
      };
    },

    /** 全部取景帧（供 UI 渲染档位菜单） */
    frames,

    /** 销毁：释放资源 */
    dispose() {
      running = false;
      renderer.dispose();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    },
  };

  // 窗口尺寸变化
  window.addEventListener('resize', resize);

  return api;
}
