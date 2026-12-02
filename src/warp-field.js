/**
 * 星际跃迁 · 真实 3D 星场飞驰层。
 *
 * 设计目标：跃迁不是叠一层 CSS 假场景，而是「当前这片星空本身加速冲过来」。
 * 做法：在相机本地空间里放一组星点，沿视线方向（-Z 为前）飞行；
 * 近大远小由透视投影天然给出，每颗星用一条线段从「当前位置」拖到「来向」，
 * 于是近处的星拉成长轨、远处的星还是点——像飞船穿过真实星海。
 * 飞行方向由 dir 区分：+1 下钻放大（星点从远向近冲，扑面感），
 * -1 向上回缩小（星点从近向远退，拉远感），上下级跃迁据此区分。
 *
 * 该层叠加在当前 3D 场景之上（AdditiveBlending），非跃迁时完全隐藏、零开销。
 * 坐标全部在相机本地系，因此无论当前在哪个档位/视角，都是「从当前位置往前冲」。
 */
import * as THREE from 'three';

const NEAR = 4;     // 星点飞到这么近就回收到远端（避免穿过近平面）
const FAR = 170;    // 星点起始距离（相机前方）
const SPREAD = 300; // 星点在 x/y 上的半幅（覆盖 FAR 处视锥，形成隧道四壁）

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {THREE.Scene} scene
 * @param {THREE.PerspectiveCamera} camera
 * @returns 控制器：update(strength, dtSec, camera) / hide() / dispose()
 */
export function createWarpField(scene, camera) {
  const N = 1400;
  const rng = mulberry32(20261201);

  // 每颗星：本地 x/y（固定），z（沿视线深度，跃迁时递增朝相机飞），亮度。
  const stars = new Float32Array(N * 4); // x, y, z, brightness
  for (let i = 0; i < N; i++) {
    stars[i * 4] = (rng() * 2 - 1) * SPREAD;
    stars[i * 4 + 1] = (rng() * 2 - 1) * SPREAD;
    stars[i * 4 + 2] = -NEAR - rng() * (FAR - NEAR); // 相机前方为负 z
    stars[i * 4 + 3] = 0.45 + rng() * 0.55;
  }

  // 每颗星一条线段：头（当前位置）→ 尾（来向，z 更负）。2 顶点/星。
  const positions = new Float32Array(N * 6);
  const colors = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) {
    const b = stars[i * 4 + 3];
    // 头亮尾暗：拖尾朝消失点渐隐
    colors[i * 6] = b; colors[i * 6 + 1] = b * 0.97; colors[i * 6 + 2] = b;     // 头（白）
    colors[i * 6 + 3] = 0; colors[i * 6 + 4] = 0; colors[i * 6 + 5] = 0;       // 尾（黑=渐隐）
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0,
    depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    toneMapped: false, fog: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 9999;
  lines.visible = false;
  scene.add(lines);

  const _v = new THREE.Vector3();

  /** 写入一颗星的头尾顶点（本地坐标）。tailLen 随强度与距离变化。 */
  function writeStar(i, tailLen) {
    const x = stars[i * 4], y = stars[i * 4 + 1], z = stars[i * 4 + 2];
    positions[i * 6] = x; positions[i * 6 + 1] = y; positions[i * 6 + 2] = z;      // 头
    positions[i * 6 + 3] = x; positions[i * 6 + 4] = y; positions[i * 6 + 5] = z - tailLen; // 尾（更远）
  }

  /**
   * 每帧由 warp 控制器调用。strength 0..1，dtSec 帧时长。
   * dir：跃迁方向。+1 下钻放大（星点从远向近冲，扑面感）；
   *      -1 向上回缩小（星点从近向远退，拉远感）。上下级跃迁据此区分。
   */
  function update(strength, dtSec, cam, dir = 1) {
    if (strength < 0.002) { lines.visible = false; mat.opacity = 0; return; }
    lines.visible = true;
    mat.opacity = Math.min(1, strength * 1.15);

    // 飞驰速度：强度越高越快。dir 决定星点朝相机冲（放大）还是向远处退（缩小）。
    const speed = (55 + 340 * strength) * Math.min(dtSec, 0.05) * dir;
    for (let i = 0; i < N; i++) {
      let z = stars[i * 4 + 2] + speed;
      if (dir > 0) {
        // 下钻：星点越过近平面，回收到远端，从中心涌出（冲过来）。
        if (z > -NEAR) {
          z -= (FAR - NEAR);
          stars[i * 4] = (rng() * 2 - 1) * SPREAD;
          stars[i * 4 + 1] = (rng() * 2 - 1) * SPREAD;
        }
      } else {
        // 向上回：星点越过远端，回收到近端，从近处涌出向远退（拉远）。
        if (z < -FAR) {
          z += (FAR - NEAR);
          stars[i * 4] = (rng() * 2 - 1) * SPREAD;
          stars[i * 4 + 1] = (rng() * 2 - 1) * SPREAD;
        }
      }
      stars[i * 4 + 2] = z;
      const d = -z;
      // 拖尾长度随距离与强度变化。dir>0 尾在来向（远），dir<0 尾在来向（近）。
      const tail = Math.min(d * 0.5, (3 + 22 / Math.max(4, d)) * strength * 6);
      writeStar(i, dir > 0 ? tail : -tail);
    }
    geo.attributes.position.needsUpdate = true;

    // 跟随相机位姿：本层在本地相机空间，父级 scene 为 identity，
    // 直接复制相机 world 位姿即可让星点始终朝当前视线正前方飞。
    cam.getWorldPosition(_v);
    lines.position.copy(_v);
    lines.quaternion.copy(cam.quaternion);
  }

  function hide() { lines.visible = false; mat.opacity = 0; }

  function dispose() {
    scene.remove(lines);
    geo.dispose();
    mat.dispose();
  }

  return { update, hide, dispose, lines };
}
