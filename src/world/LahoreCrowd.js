import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { softShadowMaterial } from './SoftShadow.js';
import { bakeStatic, glowOwnColor, mergeByMaterial } from './StaticBake.js';
import { buildPatang } from './Patang.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { WORK, restVendor } from './Vendor.js';

let _crowdAssets = null;
let _crowdPromise = null;
const _readyCbs = [];

function parseGlbB64(loader, b64) {
  return new Promise((resolve, reject) => {
    try {
      const bin = atob(b64);
      const len = bin.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      loader.parse(bytes.buffer, '', resolve, reject);
    } catch (e) { reject(e); }
  });
}

function normalizeRigTemplate(scene, idleClip, targetH = 1.62) {
  scene.updateMatrixWorld(true);
  if (idleClip) {
    const tmpMixer = new THREE.AnimationMixer(scene);
    tmpMixer.clipAction(idleClip).reset().play();
    tmpMixer.update(0.01);
  }
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const h = box.max.y - box.min.y;
  if (h > 0.1 && Number.isFinite(h)) {
    scene.scale.multiplyScalar(targetH / h);
    scene.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(scene);
    if (Number.isFinite(box2.min.y)) scene.position.y -= box2.min.y;
  }
  scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
      if (o.isSkinnedMesh) {
        // Measured once in the idle pose; the margin covers a stride or a raised arm.
        o.computeBoundingSphere();
        o.boundingSphere.radius *= 1.4;
      }
    }
  });
}

/** The clips carry the body along as they play, and it jumped back at every loop: the game moves people, the clip only their limbs. */
export function stayPut(clip) {
  const t = clip.tracks.find((k) => k.name === 'Hips.position');
  if (!t) return clip;
  const v = t.values, last = v.length - 3, span = t.times[t.times.length - 1] - t.times[0] || 1;
  const gone = [v[last] - v[0], 0, v[last + 2] - v[2]];
  for (let i = 0; i <= last; i += 3) {
    const k = (t.times[i / 3] - t.times[0]) / span;
    v[i] -= gone[0] * k;
    v[i + 2] -= gone[2] * k;
  }
  return clip;
}

/** Drop animation tracks for bones the crowd rigs do not have (fingers, eyes). */
function trimClip(clip, scene) {
  const names = new Set();
  scene.traverse((o) => names.add(o.name));
  return stayPut(new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => names.has(t.name.split('.')[0]))));
}

/**
 * A walk made from the run: every joint pulled part-way back to its standing
 * pose. The rig pack ships no walk, and a slowed sprint looks like a sprint.
 */
function walkFromRun(run, idle, keep = 0.5) {
  const rest = new Map(idle.tracks.map((t) => [t.name, t]));
  const a = new THREE.Quaternion();
  const b = new THREE.Quaternion();
  const clip = run.clone();
  for (const t of clip.tracks) {
    const r = rest.get(t.name);
    if (!r) continue;
    const n = t.getValueSize();
    for (let i = 0; i < t.values.length; i += n) {
      if (t.ValueTypeName === 'quaternion') {
        a.fromArray(r.values, 0).slerp(b.fromArray(t.values, i), keep).toArray(t.values, i);
      } else {
        for (let k = 0; k < n; k++) t.values[i + k] = r.values[k] + (t.values[i + k] - r.values[k]) * keep;
      }
    }
  }
  return clip;
}

export function onCrowdModelsReady(cb) {
  if (typeof cb !== 'function') return;
  if (_crowdAssets) { cb(_crowdAssets); return; }
  _readyCbs.push(cb);
}

function loadCrowdUrl(loader, url) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 30000);
    try {
      loader.load(url, (g) => { clearTimeout(timer); resolve(g); }, undefined, () => { clearTimeout(timer); resolve(null); });
    } catch { clearTimeout(timer); resolve(null); }
  });
}

export function preloadCrowdModels() {
  if (_crowdAssets) return Promise.resolve(_crowdAssets);
  if (_crowdPromise) return _crowdPromise;
  if (typeof atob !== 'function') return Promise.resolve(null);
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('./draco/');
  loader.setDRACOLoader(draco);
  _crowdPromise = Promise.all([
    loadCrowdUrl(loader, './models/crowd/man_a.glb'),
    loadCrowdUrl(loader, './models/crowd/man_b.glb'),
    loadCrowdUrl(loader, './models/crowd/woman.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_m_idle.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_m_run.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_m_pose.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_f_idle.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_f_run.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_f_pose.glb')
  ]).then(async ([sherryG, bilalG, zaraG, mIdleG, mRunG, mPoseG, fIdleG, fRunG, fPoseG]) => {
    if (sherryG?.scene && zaraG?.scene && mIdleG?.animations?.[0] && fIdleG?.animations?.[0]) {
      const men = (c) => c && trimClip(c, sherryG.scene);
      const women = (c) => c && trimClip(c, zaraG.scene);
      const mIdle = men(mIdleG.animations[0]);
      const mWalk = men(mRunG?.animations?.[0]) || mIdle;
      const mWave = men(mPoseG?.animations?.[0]) || mIdle;
      const fIdle = women(fIdleG.animations[0]);
      const fWalk = women(fRunG?.animations?.[0]) || fIdle;
      const fWave = women(fPoseG?.animations?.[0]) || fIdle;
      normalizeRigTemplate(sherryG.scene, mIdle, 1.66);
      if (bilalG?.scene) normalizeRigTemplate(bilalG.scene, mIdle, 1.66);
      normalizeRigTemplate(zaraG.scene, fIdle, 1.60);
      _crowdAssets = {
        isRpm: true,
        maleScenes: [sherryG.scene, bilalG?.scene || sherryG.scene],
        womanScene: zaraG.scene,
        clipsM: { walk: walkFromRun(mWalk, mIdle), run: mWalk, idle: mIdle, wave: mWave },
        clipsF: { walk: walkFromRun(fWalk, fIdle), idle: fIdle, wave: fWave }
      };
    } else {
      // Dynamic imports keep ~2.9 MB of base64 out of the main bundle; this is
      // already an async path, so nothing about the sequencing changes.
      const [playerB64, womanB64] = await Promise.all([
        import('./BakedPlayerGlb.js').then((m) => m.BAKED_PLAYER_GLB_B64).catch(() => null),
        import('./BakedCrowdGlb.js').then((m) => m.BAKED_WOMAN_GLB_B64).catch(() => null)
      ]);
      const [playerGltf, womanGltf] = await Promise.all([
        parseGlbB64(loader, playerB64),
        parseGlbB64(loader, womanB64)
      ]);
      const anims = playerGltf.animations || [];
      const pick = (rx) => anims.find((c) => rx.test(c.name)) || null;
      const walk = pick(/walk/i);
      const idle = pick(/idle_neutral/i) || pick(/idle$/i) || pick(/idle/i);
      const wave = pick(/wave/i) || pick(/interact/i) || idle;
      normalizeRigTemplate(playerGltf.scene, idle, 1.64);
      normalizeRigTemplate(womanGltf.scene, idle, 1.60);
      _crowdAssets = {
        isRpm: false,
        playerScene: playerGltf.scene,
        womanScene: womanGltf.scene,
        clips: { walk, idle, wave }
      };
    }
    while (_readyCbs.length) {
      try { _readyCbs.shift()(_crowdAssets); } catch { /* ignore listener errors */ }
    }
    return _crowdAssets;
  }).catch(() => null);
  return _crowdPromise;
}

if (typeof window !== 'undefined' && typeof atob === 'function') {
  preloadCrowdModels();
}

/**
 * Organically Sculpted, Animated Pakistani Desi Sidewalk Crowd & Roadside Rerhi Stalls.
 *
 * Uses LatheGeometry contoured human anatomy, TubeGeometry draped Dupattas/shawls,
 * ExtrudeGeometry Khussa footwear & Jinnah caps, woven fabric bump shading, and compact
 * vertex-color geometry merging for crisp 60fps rendering.
 *
 * Grounding contract: all models use bottom-center pivot (y = 0), so Track.js (y = 0.22
 * sidewalks) and Game.js (y = 0 road shoulder) place every foot & tire flush on surface.
 */

const geoCache = new Map();
const matCache = new Map();

function rbox(w, h, d, r = 0.04) {
  const k = `rb_${w}_${h}_${d}_${r}`;
  if (!geoCache.has(k)) {
    geoCache.set(k, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.42)));
  }
  return geoCache.get(k);
}
function cyl(rt, rb, h, seg = 10) {
  const k = `cy_${rt}_${rb}_${h}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.CylinderGeometry(rt, rb, h, seg));
  return geoCache.get(k);
}
function sph(r, seg = 12) {
  const k = `sp_${r}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.SphereGeometry(r, seg, Math.max(8, seg - 2)));
  return geoCache.get(k);
}
function torus(r, tube, seg = 14) {
  const k = `tr_${r}_${tube}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.TorusGeometry(r, tube, 7, seg));
  return geoCache.get(k);
}
function lathe(key, pts, seg = 14) {
  const k = `lt_${key}_${seg}`;
  if (!geoCache.has(k)) {
    geoCache.set(k, new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y)), seg));
  }
  return geoCache.get(k);
}

function mat(hex, { roughness = 0.72, metalness = 0.05, emissive = 0, side = THREE.FrontSide } = {}) {
  const k = `${hex}_${roughness}_${metalness}_${emissive}_${side}`;
  if (!matCache.has(k)) {
    matCache.set(k, new THREE.MeshStandardMaterial({
      color: hex, roughness, metalness, side,
      emissive: emissive ? hex : 0x000000,
      emissiveIntensity: emissive
    }));
  }
  return matCache.get(k);
}

function part(parent, geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
  m.castShadow = false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

const _roleMatCache = new Map();
let _sharedNpcShadowGeo = null;
let _sharedNpcShadowMat = null;
const _compactMats = {
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.08 }),
  gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.68 }),
  glow: glowOwnColor(new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.25 }))
};

function compactStaticGroup(g) {
  g.updateMatrixWorld(true);
  const buckets = { matte: [], gloss: [], glow: [] };
  const keep = [];
  const tmpMat = new THREE.Matrix4();
  for (const child of [...g.children]) {
    if (!child.isMesh || !child.geometry || !child.material) { keep.push(child); continue; }
    const m = child.material;
    if (Array.isArray(m) || m.map || m.transparent) { keep.push(child); continue; }
    const geo = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    for (const attr of Object.keys(geo.attributes)) {
      if (attr !== 'position' && attr !== 'normal') geo.deleteAttribute(attr);
    }
    tmpMat.copy(child.matrix);
    geo.applyMatrix4(tmpMat);
    const n = geo.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    const c = m.color || new THREE.Color(0xffffff);
    for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const em = (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.1 && m.emissiveIntensity > 0.3);
    const key = em ? 'glow' : ((m.metalness || 0) >= 0.45 ? 'gloss' : 'matte');
    buckets[key].push(geo);
    g.remove(child);
  }
  for (const [k, geos] of Object.entries(buckets)) {
    if (!geos.length) continue;
    const merged = geos.length === 1 ? geos[0] : BufferGeometryUtils.mergeGeometries(geos, false);
    if (merged) {
      const m = new THREE.Mesh(merged, _compactMats[k]);
      m.castShadow = false;
      m.receiveShadow = false;
      g.add(m);
    }
  }
  return mergeByMaterial(g);
}

/** Merge vertex-colored sculpted primitives into 1 optimized mesh per articulated limb/group */
function pushColoredPart(bucket, geo, hex, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  if (!g.hasAttribute('uv')) {
    const cnt = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
  }
  if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  bucket.push(g);
}

let npcClothMat = null;
let npcSkinMat = null;
function getSharedNpcMats() {
  const { clothBumpTex } = getLahoreAssets().charDetail || {};
  if (!npcClothMat) {
    npcClothMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.72, metalness: 0.04,
      bumpMap: clothBumpTex || null, bumpScale: 0.012
    });
  }
  if (!npcSkinMat) {
    npcSkinMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.58, metalness: 0.03
    });
  }
  return { clothMat: npcClothMat, skinMat: npcSkinMat };
}

function buildMergedMesh(bucket, material) {
  const geo = BufferGeometryUtils.mergeGeometries(bucket, false);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

// Shared anatomical geometries cached once
let sharedNpcGeos = null;
function getSharedNpcGeos() {
  if (sharedNpcGeos) return sharedNpcGeos;

  // Contoured anatomical skull-jaw head profile
  const headGeo = lathe('skull', [
    [0.004, -0.140], [0.068, -0.125], [0.112, -0.075], [0.132, -0.015],
    [0.136, 0.045], [0.122, 0.105], [0.075, 0.148], [0.004, 0.162]
  ], 16);

  // Roomy pleated Shalwar leg tapering down to tailored ankle cuff cleanly inside Kameez hem
  const shalwarGeo = lathe('shalwar', [
    [0.044, -0.71], [0.058, -0.58], [0.086, -0.34], [0.088, -0.10], [0.078, 0.04], [0.01, 0.05]
  ], 12);

  // Sculpted Pakistani Khussa shoe (sole + upturned embroidered nose)
  const khussaShape = new THREE.Shape();
  khussaShape.moveTo(-0.056, -0.075);
  khussaShape.quadraticCurveTo(-0.062, 0.04, -0.046, 0.125);
  khussaShape.quadraticCurveTo(0, 0.175, 0.046, 0.125);
  khussaShape.quadraticCurveTo(0.062, 0.04, 0.056, -0.075);
  khussaShape.quadraticCurveTo(0, -0.095, -0.056, -0.075);
  const khussaGeo = new THREE.ExtrudeGeometry(khussaShape, { depth: 0.048, bevelEnabled: true, bevelThickness: 0.010, bevelSize: 0.008, bevelSegments: 2 });
  khussaGeo.rotateX(Math.PI / 2);

  // Sculpted tapered sleeve & hand
  const sleeveGeo = lathe('sleeve', [
    [0.044, -0.37], [0.050, -0.22], [0.060, -0.06], [0.064, 0.02], [0.01, 0.04]
  ], 12);
  const forearmGeo = lathe('forearm', [
    [0.032, -0.14], [0.040, -0.04], [0.044, 0.02], [0.01, 0.03]
  ], 10);

  // Male & Female sculpted Kameez/Kurta silhouettes
  const maleTorsoGeo = lathe('maleTorso', [
    [0.01, -0.22], [0.225, -0.20], [0.215, -0.08], [0.195, 0.08],
    [0.212, 0.24], [0.236, 0.42], [0.205, 0.51], [0.078, 0.56], [0.01, 0.57]
  ], 16);
  const femaleTorsoGeo = lathe('femaleTorso', [
    [0.01, -0.24], [0.238, -0.22], [0.218, -0.08], [0.176, 0.10],
    [0.198, 0.28], [0.212, 0.43], [0.185, 0.51], [0.074, 0.55], [0.01, 0.56]
  ], 16);

  // Waistcoat (Waskat) shell slightly wider than male torso
  const vestGeo = lathe('waskat', [
    [0.01, 0.00], [0.212, 0.02], [0.208, 0.14], [0.224, 0.30], [0.246, 0.45], [0.205, 0.52], [0.095, 0.55], [0.01, 0.55]
  ], 16);

  // Draped Dupatta shoulder shawl curve hugging torso cleanly outside Kameez surface
  const dupCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.155, 1.35, 0.015),
    new THREE.Vector3(-0.142, 1.18, 0.146),
    new THREE.Vector3(0.0, 1.07, 0.166),
    new THREE.Vector3(0.142, 1.18, 0.142),
    new THREE.Vector3(0.162, 1.34, 0.005),
    new THREE.Vector3(0.150, 1.15, -0.132),
    new THREE.Vector3(0.140, 0.84, -0.144)
  ]);
  const dupattaGeo = new THREE.TubeGeometry(dupCurve, 26, 0.025, 8, false);
  dupattaGeo.scale(1.04, 0.96, 1.0);

  // Authentic curved Karakul Jinnah Cap silhouette
  const jinnahShape = new THREE.Shape();
  jinnahShape.moveTo(-0.082, 0);
  jinnahShape.lineTo(-0.074, 0.115);
  jinnahShape.quadraticCurveTo(0, 0.145, 0.074, 0.115);
  jinnahShape.lineTo(0.082, 0);
  jinnahShape.closePath();
  const jinnahGeo = new THREE.ExtrudeGeometry(jinnahShape, { depth: 0.23, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 2 });
  jinnahGeo.translate(0, 0, -0.115);

  // Curved TubeGeometry handlebar mustache
  const stacheCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.056, -0.044, 0.105),
    new THREE.Vector3(-0.028, -0.052, 0.124),
    new THREE.Vector3(0, -0.046, 0.128),
    new THREE.Vector3(0.028, -0.052, 0.124),
    new THREE.Vector3(0.056, -0.044, 0.105)
  ]);
  const stacheGeo = new THREE.TubeGeometry(stacheCurve, 14, 0.011, 7, false);

  sharedNpcGeos = {
    headGeo, shalwarGeo, khussaGeo, sleeveGeo, forearmGeo,
    maleTorsoGeo, femaleTorsoGeo, vestGeo, dupattaGeo, jinnahGeo, stacheGeo
  };
  return sharedNpcGeos;
}

const NPC_STYLES = {
  chaiwala: { kurta: 0xf4ead5, shalwar: 0xe6dcc5, vest: 0x6b3f23, scarf: 0xd97706, skin: 0xd99b72, hair: 0x1e1815, scale: 1.02, capType: 'pakol', mustache: true },
  uncle:    { kurta: 0xdbeafe, shalwar: 0xf1f5f9, vest: 0x1e293b, scarf: 0xb45309, skin: 0xd2946b, hair: 0x64748b, scale: 1.05, capType: 'jinnah', mustache: true, beard: true },
  shopper0: { kurta: 0xe11d48, shalwar: 0xfdf2f8, vest: null,     scarf: 0xfacc15, skin: 0xe4aa82, hair: 0x1c1512, scale: 0.96, female: true, dupatta: true, capType: 'headscarf' },
  shopper1: { kurta: 0x0d9488, shalwar: 0xf0fdfa, vest: null,     scarf: 0xf43f5e, skin: 0xdda077, hair: 0x1e1612, scale: 0.97, female: true, dupatta: true, capType: 'headscarf' },
  shopper2: { kurta: 0x6d28d9, shalwar: 0xf5f3ff, vest: 0xf59e0b, scarf: 0x22d3ee, skin: 0xd89c74, hair: 0x1b1512, scale: 1.01, capType: 'sindhi' },
  kid:      { kurta: 0xf59e0b, shalwar: 0x1e3a8a, vest: null,     scarf: 0xef4444, skin: 0xe4ab84, hair: 0x1a1410, scale: 0.74, capType: 'kufi' }
};

// Order matches the `_part` vertex attribute baked into public/models/crowd/*.glb.
const CROWD_PARTS = ['head', 'top', 'bottom', 'footwear', 'body', 'hair', 'headwear', 'beard', 'glasses', 'eye'];
const _roleTemplates = new Map();

// Each role comes in a few outfits, so two uncles on one street are not twins
const OUTFITS = {
  chaiwala: [{}, { kurta: 0x8f9a86, shalwar: 0x7f8a77, vest: 0x2f3b34 }, { kurta: 0xb9a07a, shalwar: 0xa89069, vest: 0x3a2618 }],
  uncle: [{}, { kurta: 0xeae4d6, shalwar: 0xe4dccb, vest: 0x4a3222 }, { kurta: 0x6e7f8f, shalwar: 0x637381, vest: 0x15181c }],
  shopper0: [{}, { kurta: 0x7a1f5c, shalwar: 0xe7c9a0, scarf: 0xe7b85a }, { kurta: 0xd8782a, shalwar: 0xf3e6cc, scarf: 0x8e2430 }],
  shopper1: [{}, { kurta: 0x1f4f8f, shalwar: 0xe9eef4, scarf: 0xdfe6ee }, { kurta: 0x2f6b3a, shalwar: 0xe8dfc4, scarf: 0xe0c34a }],
  shopper2: [{}, { kurta: 0x3a4a5e, shalwar: 0x344253, vest: null, capType: 'kufi' }, { kurta: 0x7c2f2a, shalwar: 0xe8dccb, vest: 0x2b2320, capType: 'pakol' }],
  kid: [{}, { kurta: 0x2c7fb8, shalwar: 0xf0ece2 }, { kurta: 0x3d9a5b, shalwar: 0xece5d6 }]
};
let _outfitTurn = 0;
const sstep = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Turn a stock avatar into someone from Lahore: loose shalwar, knee-length
 * kameez, waistcoat, cap or dupatta. Everything joins the avatar's single mesh
 * and skeleton, so a dressed pedestrian is still one draw call.
 */
function dressLahori(geo, bones, st) {
  const A = (n) => geo.getAttribute(n), P = A('position'), N = A('normal'), part = A('_part'), UV = A('uv'), SI = A('skinIndex'), SW = A('skinWeight');
  const id = Object.fromEntries(CROWD_PARTS.map((p, i) => [p, i])), n = P.count;
  const bone = (name) => Math.max(0, bones.findIndex((b) => b.name === name));
  const pos = [], nor = [], uv = [], si = [], sw = [], col = [];
  const tone = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
  const cloth = tone(st.kurta, st.female ? 1.7 : 1.35), legs = tone(st.shalwar, 1.15), skin = new THREE.Color(0xffffff).lerp(new THREE.Color(st.skin), 0.35).multiplyScalar(1.25), vest = st.vest != null && tone(st.vest, 1.2);

  // The palest thread of the stock shirt: plain cloth to sew new pieces from
  let pale = 0, best = -1;
  const waist = { rx: 0, zf: -1, zb: 1 }, skull = { rx: 0, zf: -1, zb: 1 };
  let crown = 0;
  for (let i = 0; i < n; i++) if (part.getX(i) === id.head) crown = Math.max(crown, P.getY(i));
  const brow = crown - 0.085;
  for (let i = 0; i < n; i++) {
    const p = Math.round(part.getX(i)), x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(x);
    if (p === id.top && y > 1.15 && y < 1.3 && ax < 0.12 && z > best) { best = z; pale = i; }
    if ((p === id.top && Math.abs(y - 1.05) < 0.05 && ax < 0.24) || (p === id.bottom && y > 0.80)) { waist.rx = Math.max(waist.rx, ax); waist.zf = Math.max(waist.zf, z); waist.zb = Math.min(waist.zb, z); }
    if ((p === id.head || p === id.hair) && Math.abs(y - brow) < 0.025 && z > -0.13) { skull.rx = Math.max(skull.rx, Math.min(0.095, ax)); skull.zf = Math.max(skull.zf, z); skull.zb = Math.min(skull.zb, z); }
  }
  const u0 = UV.getX(pale), v0 = UV.getY(pale);
  for (let i = 0; i < n; i++) {
    const p = Math.round(part.getX(i));
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i), c = _white, plain = false;
    if (p === id.bottom) {
      c = legs; plain = true;
      if (!st.female) { const puff = 0.032 * sstep(y, 0.10, 0.28) * (1 - sstep(y, 0.55, 0.72)); x += N.getX(i) * puff; z += N.getZ(i) * puff; }
    } else if (p === id.top) {
      c = cloth;
      if (vest && Math.abs(x) < 0.172 && !(z > 0.02 && Math.abs(x) < 0.030 && y > 1.30)) { c = vest; const k = 0.006; x += N.getX(i) * k; z += N.getZ(i) * k; }
    } else if (p === id.head || p === id.body) c = skin;
    else if (p === id.headwear) c = tone(st.scarf);
    pos.push(x, y, z); nor.push(N.getX(i), N.getY(i), N.getZ(i));
    uv.push(plain ? u0 : UV.getX(i), plain ? v0 : UV.getY(i));
    for (let k = 0; k < 4; k++) { si.push(SI.getComponent(i, k)); sw.push(SW.getComponent(i, k)); }
    col.push(c.r, c.g, c.b);
  }
  // Thighs under the kameez are never seen, and would poke through it mid-stride
  const hidden = (i) => !st.female && Math.round(part.getX(i)) === id.bottom && P.getY(i) > 0.68;
  const index = [], G = geo.index.array;
  for (let i = 0; i < G.length; i += 3) if (!(hidden(G[i]) && hidden(G[i + 1]) && hidden(G[i + 2]))) index.push(G[i], G[i + 1], G[i + 2]);

  // Elliptical rings {y, rx, zf, zb}, skinned by `weigh(angle, y)` -> [[bone, weight], ...]
  const loft = (rows, color, weigh, { from = 0, to = Math.PI * 2, seg = 24 } = {}) => {
    const base = pos.length / 3, c = tone(color, 1.15), p = [], ix = [];
    rows.forEach((r, j) => {
      for (let i = 0; i <= seg; i++) {
        const a = from + (to - from) * (i / seg);
        p.push(Math.sin(a) * r.rx, r.y + (r.dy ? r.dy(a) : 0), (r.zf + r.zb) / 2 + Math.cos(a) * (r.zf - r.zb) / 2);
        const w = weigh(a, r.y);
        for (let k = 0; k < 4; k++) { si.push(w[k]?.[0] || 0); sw.push(w[k]?.[1] || 0); }
        uv.push(u0, v0);
        col.push(c.r, c.g, c.b);
        if (i < seg && j < rows.length - 1) { const q = j * (seg + 1) + i; ix.push(q, q + seg + 1, q + 1, q + 1, q + seg + 1, q + seg + 2); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    pos.push(...p); nor.push(...g.attributes.normal.array); index.push(...ix.map((q) => q + base));
  };
  const grow = (r, k, y, dy) => { const c = (r.zf + r.zb) / 2, h = ((r.zf - r.zb) / 2) * k; return { y, rx: r.rx * k, zf: c + h, zb: c - h, dy }; };
  const onHead = () => [[bone('Head'), 1]];

  if (!st.female && waist.rx > 0) {
    // Kameez tail: hangs from the hips, swept along by whichever thigh is under it
    const legL = bone('LeftUpLeg'), legR = bone('RightUpLeg'), hips = bone('Hips');
    const w = { rx: waist.rx + 0.034, zf: waist.zf + 0.034, zb: waist.zb - 0.034 };
    loft([grow(w, 0.80, 1.13), grow(w, 0.93, 1.06), grow(w, 0.98, 0.97), grow(w, 1.02, 0.86), grow(w, 1.10, 0.74), grow(w, 1.17, 0.62), grow(w, 1.19, 0.55), grow(w, 1.12, 0.555)], st.kurta, (a, y) => {
      const leg = sstep(1.0 - y, 0, 0.36) * 0.80, l = sstep(Math.sin(a), -0.6, 0.6);
      return [[hips, 1 - leg], [legL, leg * l], [legR, leg * (1 - l)]];
    });
  }
  const s = { rx: skull.rx + 0.010, zf: skull.zf + 0.010, zb: skull.zb - 0.012 };
  if (st.capType === 'pakol') {
    loft([grow(s, 1.02, brow - 0.004), grow(s, 1.16, brow + 0.006), grow(s, 1.20, brow + 0.022), grow(s, 1.14, brow + 0.038), grow(s, 1.0, brow + 0.040)], 0x8a6c49, onHead);
    loft([grow(s, 1.02, brow + 0.036), grow(s, 1.04, brow + 0.072), grow(s, 0.92, brow + 0.088), grow(s, 0.02, brow + 0.092)], 0x9a7b56, onHead);
  } else if (st.capType === 'jinnah') {
    loft([grow(s, 1.02, brow - 0.006), grow(s, 1.02, brow + 0.085), grow(s, 0.94, brow + 0.104), grow(s, 0.02, brow + 0.100)], 0x1a1a1d, onHead);
  } else if (st.capType === 'sindhi') {
    loft([grow(s, 1.02, brow), grow(s, 1.03, brow + 0.026)], 0xf0c040, onHead);
    loft([grow(s, 1.02, brow + 0.026), grow(s, 1.0, brow + 0.076), grow(s, 0.86, brow + 0.096), grow(s, 0.02, brow + 0.100)], 0xa81d24, onHead);
  } else if (st.capType === 'kufi') {
    loft([grow(s, 1.02, brow + 0.010), grow(s, 1.0, brow + 0.070), grow(s, 0.84, brow + 0.092), grow(s, 0.02, brow + 0.098)], 0xf4f1e8, onHead);
  } else if (st.capType === 'headscarf') {
    // Dupatta over the hair, open around the face and falling onto the shoulders
    const chest = bone('Spine2'), head = bone('Head'), hood = { rx: skull.rx + 0.022, zf: skull.zf - 0.018, zb: skull.zb - 0.045 };
    loft([
      grow(hood, 0.10, brow + 0.120), grow(hood, 0.55, brow + 0.108), grow(hood, 0.88, brow + 0.072), grow(hood, 1.02, brow + 0.010), grow(hood, 1.04, brow - 0.080),
      grow(hood, 0.98, brow - 0.150), { y: brow - 0.205, rx: 0.098, zf: 0.075, zb: -0.115 }, { y: brow - 0.250, rx: 0.120, zf: 0.09, zb: -0.125 }, { y: brow - 0.285, rx: 0.150, zf: 0.10, zb: -0.140 }
    ], st.scarf, (a, y) => { const k = sstep(y, brow - 0.27, brow - 0.13); return [[head, k], [chest, 1 - k]]; }, { from: 0.62, to: Math.PI * 2 - 0.62 });
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(index);
  return out;
}
const _white = new THREE.Color(0xffffff);

/** One dressed template per role and outfit; pedestrians share its geometry. */
function crowdRoleTemplate(key, st, baseScene) {
  if (_roleTemplates.has(key)) return _roleTemplates.get(key);
  const scene = skeletonClone(baseScene);
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.geometry = dressLahori(o.geometry, o.skeleton.bones, st);
    if (!o.material.vertexColors) { o.material.vertexColors = true; o.material.side = THREE.DoubleSide; }
  });
  _roleTemplates.set(key, scene);
  return scene;
}

const _v = Array.from({ length: 4 }, () => new THREE.Vector3()), _q = Array.from({ length: 3 }, () => new THREE.Quaternion());

/** Swing `bone` so its child points along a world direction. */
export function aim(bone, child, dir, k) {
  const [from, to] = _v, [turn, world, parent] = _q;
  bone.getWorldPosition(from);
  child.getWorldPosition(to).sub(from).normalize();
  turn.setFromUnitVectors(to, dir);
  bone.getWorldQuaternion(world).premultiply(turn);
  bone.parent.getWorldQuaternion(parent).invert();
  bone.quaternion.slerp(world.premultiply(parent), k);
  bone.updateMatrixWorld(true);
}

/**
 * What a bystander makes of a chase coming past.
 * @param {{dz: number, gap: number, temper: number, shock: boolean}} o metres ahead of
 *   the runner, metres to the side, 0..1 personality, runner just stumbled or fell.
 */
export function crowdMood({ dz, gap, temper, shock }) {
  if (dz > 16 || dz < -7) return 'calm';
  if (shock) return 'gasp';
  if (dz < 8 && gap < 3.6) return 'startle';       // close enough to be run into
  if (temper < 0.34) return 'cheer';
  if (temper < 0.6) return dz < 6 ? 'point' : 'watch';
  return 'watch';
}

/** Turn, look, step back, cheer, point or gasp as the runner passes. */
export function reactCrowd(npc, dt, t, { playerX, playerZ, shock }) {
  const u = npc.userData, dz = u.worldZ - playerZ, dx = playerX - (u.baseX ?? npc.position.x);
  const mood = crowdMood({ dz, gap: Math.abs(dx), temper: (u.phase || 0) / (Math.PI * 2), shock });
  if (mood !== u.mood) { u.mood = mood; u.moodT = 0; }
  u.moodT += dt;
  u.care = (u.care || 0) + ((mood === 'calm' ? 0 : 1) - (u.care || 0)) * Math.min(1, dt * 6);
  // Step back from the kerb with a small hop, then drift back once it is safe
  const back = mood === 'startle' ? 0.6 : 0;
  u.stepBack = (u.stepBack || 0) + (back - (u.stepBack || 0)) * Math.min(1, dt * (back ? 9 : 1.6));
  npc.position.x = (u.baseX ?? npc.position.x) - Math.sign(dx) * u.stepBack;
  const hop = mood === 'startle' || mood === 'gasp' ? Math.max(0, Math.sin(Math.min(1, u.moodT / 0.32) * Math.PI)) * 0.10
    : mood === 'cheer' ? Math.abs(Math.sin(t * 7 + u.phase)) * 0.07 : 0;
  npc.position.y = (u.standY ?? npc.position.y) + hop;
  const toRunner = Math.atan2(dx, -dz);
  if (u.care > 0.02) {
    const turn = Math.atan2(Math.sin(toRunner - npc.rotation.y), Math.cos(toRunner - npc.rotation.y));
    u.turned = (u.turned || 0) + (turn * 0.75 * u.care - (u.turned || 0)) * Math.min(1, dt * 7);
    npc.rotation.y += u.turned;
  } else u.turned = 0;
  return mood;
}

/** Arms and head, applied over the animation clip once it has played. */
export function poseCrowd(npc, t, { playerX, playerZ }) {
  const u = npc.userData, k = u.care || 0;
  if (k < 0.02 || !u.bones) return;
  npc.updateMatrixWorld(true);
  const b = u.bones, dir = _v[2], h = _v[3];
  const reach = (S, x, y, z, k2) => {   // direction in the pedestrian's own frame
    dir.set(x * (S === 'Left' ? 1 : -1), y, z).normalize().applyQuaternion(npc.getWorldQuaternion(_q[2]));
    aim(b[`${S}Arm`], b[`${S}ForeArm`], dir, k2);
  };
  const fore = (S, x, y, z, k2) => {
    dir.set(x * (S === 'Left' ? 1 : -1), y, z).normalize().applyQuaternion(npc.getWorldQuaternion(_q[2]));
    aim(b[`${S}ForeArm`], b[`${S}Hand`], dir, k2);
  };
  const wave = Math.sin(t * 11 + u.phase) * 0.35;
  if (u.mood === 'gasp') for (const S of ['Left', 'Right']) { reach(S, 0.75, 0.35, 0.55, k); fore(S, -0.75, 0.85, 0.05, k); }        // hands to the head
  else if (u.mood === 'startle') for (const S of ['Left', 'Right']) { reach(S, 0.45, -0.25, 0.8, k); fore(S, 0.1, 0.85, 0.5, k); }   // palms out
  else if (u.mood === 'cheer') for (const S of ['Left', 'Right']) { reach(S, 0.5, 0.95, 0.2, k); fore(S, 0.15 + wave, 1, 0.1, k); }
  else if (u.mood === 'point') {
    b.Head.getWorldPosition(h);
    dir.set(playerX - h.x, 0.1, playerZ - h.z).normalize();
    aim(b.RightArm, b.RightForeArm, dir, k);
    dir.set(playerX - h.x, 0.1, playerZ - h.z).normalize();
    aim(b.RightForeArm, b.RightHand, dir, k);
  }
  // Eyes follow the runner, as far as a neck will turn
  const want = Math.atan2(playerX - npc.position.x, playerZ - u.worldZ) - npc.rotation.y;
  const yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(want), Math.cos(want))));
  _q[0].setFromAxisAngle(dir.set(0, 1, 0), yaw * k * 0.8);
  b.Head.getWorldQuaternion(_q[1]).premultiply(_q[0]);
  b.Head.quaternion.copy(b.Head.parent.getWorldQuaternion(_q[2]).invert().multiply(_q[1]));
}

function _buildRiggedCrowdNPC(role, stock) {
  const outfits = OUTFITS[role] || [{}], pick = _outfitTurn++ % outfits.length, st = { ...stock, ...outfits[pick] };
  const g = new THREE.Group();
  let baseScene;
  if (_crowdAssets.isRpm) {
    if (st.female) baseScene = _crowdAssets.womanScene;
    else baseScene = _crowdAssets.maleScenes[role === 'kid' ? 1 : 0];
  } else {
    baseScene = st.female ? _crowdAssets.womanScene : _crowdAssets.playerScene;
  }
  const model = skeletonClone(_crowdAssets.isRpm ? crowdRoleTemplate(`${role}${pick}`, st, baseScene) : baseScene);
  const { clothBumpTex, ajrakTex } = getLahoreAssets().charDetail || {};

  // Cache recolored materials globally per role across all NPC instances
  if (!_roleMatCache.has(role)) _roleMatCache.set(role, new Map());
  const roleMats = _roleMatCache.get(role);
  if (!_crowdAssets.isRpm) model.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const isHead = /head/i.test(node.name);
    const isLegs = /legs/i.test(node.name);
    const isFeet = /feet/i.test(node.name);
    const handle = (m) => {
      const cacheKey = `${baseScene.uuid}_${m.name || m.uuid}_${isHead}_${isLegs}_${isFeet}`;
      if (roleMats.has(cacheKey)) return roleMats.get(cacheKey);
      const c = m.clone();
      c.roughness = 0.68;
      c.metalness = 0.04;
      if (st.female) {
        if (m.name === 'Red') { c.color.setHex(st.kurta); if (clothBumpTex) { c.bumpMap = clothBumpTex; c.bumpScale = 0.014; } }
        else if (m.name === 'LimeGreen') { c.color.setHex(st.shalwar); if (clothBumpTex) { c.bumpMap = clothBumpTex; c.bumpScale = 0.012; } }
        else if (m.name === 'Gold') c.color.setHex(st.scarf || 0xfacc15);
        else if (m.name === 'Skin') { c.color.setHex(st.skin); c.roughness = 0.56; }
        else if (m.name === 'Brown') c.color.setHex(isHead ? st.hair : 0x5c3419);
      } else {
        if (m.name === 'Purple') { c.color.setHex(st.kurta); if (clothBumpTex) { c.bumpMap = clothBumpTex; c.bumpScale = 0.014; } }
        else if (m.name === 'LightBlue') { c.color.setHex(st.shalwar); if (clothBumpTex) { c.bumpMap = clothBumpTex; c.bumpScale = 0.014; } }
        else if (m.name === 'White') c.color.setHex(isFeet ? 0x5c3419 : st.kurta);
        else if (m.name === 'Skin') { c.color.setHex(isLegs ? st.shalwar : st.skin); c.roughness = 0.56; }
        else if (m.name === 'Hair' || m.name === 'Eyebrows') c.color.setHex(st.hair);
      }
      roleMats.set(cacheKey, c);
      return c;
    };
    node.material = Array.isArray(node.material) ? node.material.map(handle) : handle(node.material);
    node.castShadow = false;
    node.receiveShadow = false;
  });

  // Attach Pakistani cap / headscarf / dupatta accessories onto skeleton bones
  let headBone = null;
  let chestBone = null;
  model.traverse((o) => {
    if (!o.isBone) return;
    if (o.name === 'Head') headBone = o;
    else if (o.name === 'Chest' || (o.name === 'Torso' && !chestBone)) chestBone = o;
  });

  const tmpScale = new THREE.Vector3();
  if (headBone && !_crowdAssets.isRpm) {
    headBone.getWorldScale(tmpScale);
    const invH = 1 / Math.max(0.0005, tmpScale.x);
    const hg = new THREE.Group();
    hg.scale.setScalar(invH);
    hg.position.set(0, 0.19 * invH, 0);
    if (st.capType === 'pakol') {
      part(hg, cyl(0.140, 0.146, 0.085, 14), mat(0x9a7b56, { roughness: 0.8 }), { y: 0.05 });
      part(hg, torus(0.142, 0.030, 14), mat(0x7c5f3d, { roughness: 0.85 }), { y: 0.015, rx: Math.PI / 2 });
    } else if (st.capType === 'jinnah') {
      part(hg, cyl(0.125, 0.132, 0.13, 14), mat(0x18181b, { roughness: 0.72 }), { y: 0.055, sx: 0.85, sz: 1.15 });
    } else if (st.capType === 'sindhi') {
      part(hg, cyl(0.135, 0.142, 0.10, 14), mat(0xb91c1c, { roughness: 0.7 }), { y: 0.05 });
      part(hg, cyl(0.139, 0.143, 0.04, 14), mat(0xfacc15, { roughness: 0.45 }), { y: 0.025 });
    } else if (st.capType === 'kufi') {
      part(hg, cyl(0.128, 0.136, 0.075, 14), mat(0xf8fafc, { roughness: 0.65 }), { y: 0.04 });
    } else if (st.capType === 'headscarf') {
      part(hg, torus(0.125, 0.020, 14), mat(st.scarf || 0xfacc15, { roughness: 0.65 }), { y: 0.01, rx: Math.PI / 2 - 0.15 });
    }
    if (st.mustache) {
      part(hg, rbox(0.088, 0.018, 0.024, 0.006), mat(st.hair), { y: -0.20, z: 0.132 });
    }
    headBone.add(hg);
  }
  if (chestBone && !_crowdAssets.isRpm && (st.dupatta || st.scarf)) {
    chestBone.getWorldScale(tmpScale);
    const invC = 1 / Math.max(0.0005, tmpScale.x);
    const cg = new THREE.Group();
    cg.scale.setScalar(invC);
    cg.position.set(0, 0.08 * invC, 0);
    const scarfKey = `scarf_${st.scarf || 0xfacc15}`;
    let scM = matCache.get(scarfKey);
    if (!scM) {
      scM = new THREE.MeshStandardMaterial({
        color: st.scarf || 0xfacc15,
        map: ajrakTex || null,
        roughness: 0.68
      });
      matCache.set(scarfKey, scM);
    }
    part(cg, torus(0.125, 0.030, 14), scM, { y: 0.03, rx: Math.PI / 2 + 0.18, sz: 0.92 });
    if (st.dupatta) {
      part(cg, rbox(0.10, 0.44, 0.03, 0.01), scM, { x: 0.11, y: -0.14, z: -0.13, rx: 0.14 });
    }
    chestBone.add(cg);
  }

  model.scale.multiplyScalar(st.scale);
  g.add(model);

  if (!_sharedNpcShadowGeo) _sharedNpcShadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
  if (!_sharedNpcShadowMat) _sharedNpcShadowMat = softShadowMaterial(0.5);
  const shadow = new THREE.Mesh(_sharedNpcShadowGeo, _sharedNpcShadowMat);
  shadow.scale.setScalar(st.scale);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  g.add(shadow);

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  const clipSet = _crowdAssets.isRpm
    ? (st.female ? _crowdAssets.clipsF : _crowdAssets.clipsM)
    : _crowdAssets.clips;
  if (clipSet.walk) {
    actions.walk = mixer.clipAction(clipSet.walk);
    actions.walk.setLoop(THREE.LoopRepeat, Infinity);
    actions.walk.timeScale = _crowdAssets.isRpm ? 0.58 : 0.95;
    actions.walk.play();
    actions.walk.time = Math.random() * clipSet.walk.duration;
  }
  if (clipSet.wave) {
    actions.wave = mixer.clipAction(clipSet.wave);
    actions.wave.setLoop(THREE.LoopRepeat, Infinity);
  }
  if (clipSet.run) {
    actions.run = mixer.clipAction(clipSet.run);
    actions.run.timeScale = 1.25;
  }
  if (clipSet.idle) {
    actions.idle = mixer.clipAction(clipSet.idle);
  }
  mixer.update(0.01);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });

  g.userData = {
    bones: bones.RightForeArm ? bones : null,
    isCrowd: true,
    isRiggedCrowd: true,
    role,
    mixer,
    actions,
    activeAction: actions.walk || null,
    phase: Math.random() * Math.PI * 2,
    size: st.scale,
    baseY: 0
  };
  return g;
}

export function cloneCrowdProp(proto) {
  if (proto?.userData?.isRiggedCrowd) {
    return buildLahoreNPC(proto.userData.role || 'shopper0');
  }
  return proto.clone(true);
}

/**
 * Build an animated Pakistani pedestrian — uses the real rigged 3D character GLB
 * when preloaded, with articulated Shalwar Kameez geometry as instant fallback.
 * Bottom-center pivot sits cleanly at y = 0.00.
 */
export function buildLahoreNPC(role = 'shopper0') {
  const st = NPC_STYLES[role] || NPC_STYLES.shopper0;
  if (_crowdAssets) {
    return _buildRiggedCrowdNPC(role, st);
  }
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'npcBody';
  g.add(body);

  const geos = getSharedNpcGeos();
  const { clothMat, skinMat } = getSharedNpcMats();
  const { ajrakTex } = getLahoreAssets().charDetail || {};

  // ---- 1. Articulated Shalwar Legs + Sculpted Khussa Shoes (touching y = 0 at stance) ----
  const shoeHex = 0x5c3419;
  const trimHex = st.scarf || 0xfacc15;
  for (const [sx, legName] of [[-0.105, 'npcLegL'], [0.105, 'npcLegR']]) {
    const leg = new THREE.Group();
    leg.name = legName;
    leg.position.set(sx, 0.78, 0);
    const parts = [];
    pushColoredPart(parts, geos.shalwarGeo, st.shalwar, { sx: 1.0, sy: 1.0, sz: 1.06 });
    pushColoredPart(parts, geos.khussaGeo, shoeHex, { y: -0.722, z: 0.025 });
    pushColoredPart(parts, sph(0.022, 8), trimHex, { y: -0.715, z: 0.165, sx: 0.9, sy: 0.75, sz: 1.3 });
    leg.add(buildMergedMesh(parts, clothMat));
    body.add(leg);
  }

  // ---- 2. Contoured Kameez Torso + Ban Collar + Button Placket + Waskat Waistcoat ----
  const torsoParts = [];
  const torsoGeo = st.female ? geos.femaleTorsoGeo : geos.maleTorsoGeo;
  pushColoredPart(torsoParts, torsoGeo, st.kurta, { y: 0.80, sx: 1.0, sy: 1.0, sz: 0.65 });
  // Mandarin Ban collar + vertical Kurta front button placket
  pushColoredPart(torsoParts, cyl(0.080, 0.088, 0.062, 14), st.kurta, { y: 1.375, sz: 0.92 });
  pushColoredPart(torsoParts, cyl(0.072, 0.080, 0.055, 12), trimHex, { y: 1.385, sz: 0.92 });
  pushColoredPart(torsoParts, rbox(0.044, 0.24, 0.024, 0.008), trimHex, { y: 1.21, z: 0.132 });
  for (let b = 0; b < 3; b++) {
    pushColoredPart(torsoParts, sph(0.010, 6), 0xfff8dc, { y: 1.29 - b * 0.065, z: 0.145 });
  }
  if (st.vest) {
    pushColoredPart(torsoParts, geos.vestGeo, st.vest, { y: 0.82, sx: 1.02, sy: 1.0, sz: 0.69 });
    // Lapel accent & pocket square
    pushColoredPart(torsoParts, rbox(0.056, 0.042, 0.024, 0.008), trimHex, { x: 0.105, y: 1.18, z: 0.148 });
    for (let b = 0; b < 3; b++) {
      pushColoredPart(torsoParts, sph(0.011, 6), 0xfacc15, { y: 1.15 - b * 0.085, z: 0.158 });
    }
  }
  body.add(buildMergedMesh(torsoParts, clothMat));

  // Sculpted Textured Pakistani Dupatta / Shoulder Scarf (for women & dressed elders)
  if (st.dupatta) {
    const dupMat = new THREE.MeshStandardMaterial({
      color: st.scarf || 0xfacc15,
      map: ajrakTex || null,
      roughness: 0.66,
      bumpMap: clothMat.bumpMap || null,
      bumpScale: 0.014
    });
    part(body, geos.dupattaGeo, dupMat);
  } else if (st.scarf && !st.vest) {
    const scParts = [];
    pushColoredPart(scParts, torus(0.095, 0.028, 14), st.scarf, { y: 1.35, rx: Math.PI / 2 + 0.18, sz: 0.85 });
    body.add(buildMergedMesh(scParts, clothMat));
  }

  // ---- 3. Anatomical Sculpted Head, Neck, Nose, Ears, Eyes, Hair & Authentic Caps ----
  const head = new THREE.Group();
  head.name = 'npcHead';
  head.position.set(0, 1.43, 0);
  body.add(head);

  const headParts = [];
  // Neck + Anatomical Jaw/Cranium + Ears + Sculpted Nose + Warm Eyes & Brows
  pushColoredPart(headParts, cyl(0.054, 0.066, 0.11, 12), st.skin, { y: 0.02 });
  pushColoredPart(headParts, geos.headGeo, st.skin, { y: 0.155, sx: 1.0, sy: 1.0, sz: 1.08 });
  pushColoredPart(headParts, sph(0.026, 8), st.skin, { x: -0.132, y: 0.150, z: -0.005, sx: 0.55, sy: 1.25, sz: 0.72 });
  pushColoredPart(headParts, sph(0.026, 8), st.skin, { x: 0.132, y: 0.150, z: -0.005, sx: 0.55, sy: 1.25, sz: 0.72 });
  // Sculpted nose bridge & tip
  pushColoredPart(headParts, cyl(0.010, 0.020, 0.056, 6), st.skin, { y: 0.145, z: 0.142, rx: -0.28 });
  // Eyes (white sclera + dark iris) & eyebrows
  for (const sx of [-0.048, 0.048]) {
    pushColoredPart(headParts, sph(0.020, 8), 0xf8fafc, { x: sx, y: 0.174, z: 0.124, sx: 1.15, sy: 0.72, sz: 0.65 });
    pushColoredPart(headParts, sph(0.012, 8), 0x181412, { x: sx, y: 0.174, z: 0.135 });
    pushColoredPart(headParts, rbox(0.040, 0.011, 0.014, 0.004), st.hair, { x: sx, y: 0.198, z: 0.128, rz: sx * -1.4 });
  }
  // Subtle natural mouth
  pushColoredPart(headParts, rbox(0.044, 0.011, 0.014, 0.004), 0x9b5748, { y: 0.095, z: 0.132 });

  // Natural Hair & Pakistani Headgear (cleanly above eyebrows so eyes remain crisp, zero skull/scarf overlap)
  if (st.capType === 'headscarf') {
    const scarfHex = st.scarf || 0xfacc15;
    // Sleek dark hair framing forehead cleanly above eyebrows + outer draped Pakistani headscarf + low bun
    pushColoredPart(headParts, sph(0.132, 14), st.hair, { y: 0.222, z: -0.016, sx: 1.01, sy: 0.86, sz: 1.04 });
    pushColoredPart(headParts, sph(0.142, 14), scarfHex, { y: 0.214, z: -0.036, sx: 1.05, sy: 0.96, sz: 1.10 });
    pushColoredPart(headParts, sph(0.068, 10), st.hair, { y: 0.122, z: -0.152, sx: 1.05, sy: 1.14, sz: 0.96 });
    pushColoredPart(headParts, rbox(0.20, 0.15, 0.052, 0.02), scarfHex, { y: 0.052, z: -0.104, rx: 0.18 });
  } else {
    // Full contoured hairline crowning top & temples cleanly above eyebrows
    pushColoredPart(headParts, sph(0.136, 14), st.hair, { y: 0.218, z: -0.022, sx: 1.02, sy: 0.90, sz: 1.06 });
    if (st.capType === 'pakol') {
      pushColoredPart(headParts, cyl(0.144, 0.150, 0.088, 16), 0x9a7b56, { y: 0.286, z: -0.01 });
      pushColoredPart(headParts, torus(0.146, 0.032, 16), 0x7c5f3d, { y: 0.250, z: -0.01, rx: Math.PI / 2 });
    } else if (st.capType === 'jinnah') {
      pushColoredPart(headParts, geos.jinnahGeo, 0x18181b, { y: 0.252, z: -0.005 });
    } else if (st.capType === 'sindhi') {
      pushColoredPart(headParts, cyl(0.136, 0.144, 0.105, 16), 0xb91c1c, { y: 0.282, z: -0.01 });
      pushColoredPart(headParts, cyl(0.140, 0.144, 0.044, 16), 0xfacc15, { y: 0.259, z: -0.01 });
    } else if (st.capType === 'kufi') {
      pushColoredPart(headParts, cyl(0.134, 0.140, 0.082, 16), 0xf8fafc, { y: 0.278, z: -0.01 });
    }
  }
  if (st.mustache) {
    pushColoredPart(headParts, geos.stacheGeo, st.hair, { y: 0.162, z: 0.024 });
  }
  if (st.beard) {
    pushColoredPart(headParts, cyl(0.095, 0.056, 0.085, 12), st.hair, { y: 0.068, z: 0.056, rx: 0.18 });
  }
  head.add(buildMergedMesh(headParts, skinMat));

  // ---- 4. Sculpted Shoulders, Sleeves, Forearms & Contoured Hands (angled naturally clear of Kameez) ----
  for (const [sx, armName] of [[-0.248, 'npcArmL'], [0.248, 'npcArmR']]) {
    const arm = new THREE.Group();
    arm.name = armName;
    arm.position.set(sx, 1.30, 0);
    arm.rotation.z = sx < 0 ? -0.085 : 0.085;
    const armParts = [];
    pushColoredPart(armParts, sph(0.062, 10), st.vest || st.kurta, { y: -0.01 });
    pushColoredPart(armParts, geos.sleeveGeo, st.kurta, { y: -0.03 });
    pushColoredPart(armParts, geos.forearmGeo, st.skin, { y: -0.37 });
    pushColoredPart(armParts, sph(0.042, 8), st.skin, { y: -0.515, sx: 0.85, sy: 1.18, sz: 0.72 });
    arm.add(buildMergedMesh(armParts, clothMat));
    body.add(arm);
  }

  // Ground contact shadow disc (flush at y = 0.015 so zero hovering!)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.33, 14),
    new THREE.MeshBasicMaterial({ color: 0x140d08, transparent: true, opacity: 0.30, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  g.add(shadow);

  body.position.y = 0;
  g.scale.setScalar(st.scale);
  g.userData = { isCrowd: true, phase: Math.random() * Math.PI * 2, baseY: 0, role };
  return g;
}

/**
 * Hand-painted Food Cart Shop ("Rerhi") Signboard Material
 */
const marqueeCache = new Map();
function getCartMarqueeMat(kind) {
  if (marqueeCache.has(kind)) return marqueeCache.get(kind);
  const meta = {
    samosa:   { title: 'SAMOSA SHOP',  urdu: 'گرم سموسہ', sub: 'HOT & CRISPY', bg: '#b91c1c', accent: '#facc15' },
    chai:     { title: 'KADAK CHAI',   urdu: 'کڑک چائے',   sub: 'DOODH PATTI',  bg: '#0f766e', accent: '#fde047' },
    charkhi:  { title: 'SHAHI PATANG', urdu: 'شاہی پتنگ',  sub: 'BASANT KITES', bg: '#be185d', accent: '#38bdf8' },
    golgappa: { title: 'GOL GAPPAY',   urdu: 'گول گپے',   sub: 'KHATTA MEETHA', bg: '#047857', accent: '#fbbf24' }
  }[kind] || { title: 'FOOD CART', urdu: 'لاہور', sub: 'LAHORE', bg: '#b91c1c', accent: '#facc15' };

  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = meta.bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = meta.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(meta.title, 128, 38);
  ctx.fillStyle = meta.accent;
  ctx.font = 'bold 20px "Noto Nastaliq Urdu", sans-serif';
  ctx.fillText(meta.urdu, 128, 74);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({
    map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.42
  });
  marqueeCache.set(kind, m);
  return m;
}

/**
 * Authentic 3D Pakistani Street Pushcart ("Rerhi") + Animated Sculpted Owner
 * Grounding pivot at y = 0.00 (tires & vendor Khussa shoes rest cleanly on floor).
 */
let _stallGlass = null, _lootRingGeo = null, _lootRingMat = null;

/** The thing on the ledge that gets stolen, a little larger than life so it reads at speed. */
function buildLoot(kind) {
  const g = new THREE.Group(), steel = mat(0xe2e8f0, { roughness: 0.24, metalness: 0.78 });
  if (kind === 'samosa') {
    const crust = mat(0xf0a02f, { roughness: 0.5, emissive: 0.25 });
    part(g, cyl(0.20, 0.15, 0.03, 18), steel, { y: 0.015 });
    for (const [x, y, z, r] of [[-0.08, 0.10, 0.03, 0.2], [0.08, 0.10, 0.05, 0.9], [0, 0.10, -0.09, 1.5], [0, 0.22, 0.01, 0.5]]) part(g, cyl(0.014, 0.105, 0.14, 4), crust, { x, y, z, ry: r });
  } else if (kind === 'chai') {
    const tea = mat(0xb8733a, { roughness: 0.3, emissive: 0.2 }), rim = mat(0xf7efe0, { roughness: 0.3 });
    part(g, cyl(0.21, 0.21, 0.025, 18), steel, { y: 0.013 });
    for (const [x, z] of [[-0.085, 0.03], [0.085, 0.03], [0, -0.09]]) {
      part(g, cyl(0.070, 0.052, 0.17, 12), tea, { x, y: 0.11, z });
      part(g, torus(0.070, 0.008, 14), rim, { x, y: 0.195, z, rx: Math.PI / 2 });
    }
  } else if (kind === 'charkhi') {
    const thread = mat(0xff2f86, { roughness: 0.55, emissive: 0.2 }), wood = mat(0x8a5527, { roughness: 0.62 });
    part(g, cyl(0.10, 0.10, 0.24, 18), thread, { y: 0.15, rz: Math.PI / 2 });
    for (const s of [-1, 1]) {
      part(g, cyl(0.15, 0.15, 0.02, 20), wood, { x: s * 0.13, y: 0.15, rz: Math.PI / 2 });
      part(g, cyl(0.018, 0.022, 0.16, 10), wood, { x: s * 0.21, y: 0.15, rz: Math.PI / 2 });
    }
  } else {
    const puri = mat(0xe8ad4a, { roughness: 0.45, emissive: 0.22 });
    part(g, cyl(0.21, 0.16, 0.05, 18), steel, { y: 0.025 });
    for (const [x, y, z] of [[-0.09, 0.09, 0.05], [0.09, 0.09, 0.05], [0, 0.09, -0.09], [0, 0.10, 0.06], [0, 0.19, 0]]) part(g, sph(0.075, 10), puri, { x, y, z, sy: 0.85 });
  }
  bakeStatic(g);
  return g;
}

/** What the owner works with. `R` and `L` follow his hands (business end down -y); the reel stays on the counter. */
function buildTools(kind) {
  const g = new THREE.Group(), steel = mat(0xe2e8f0, { roughness: 0.24, metalness: 0.78 });
  if (kind === 'samosa') {
    part(g, cyl(0.012, 0.012, 0.40, 8), steel, { y: -0.16 });
    part(g, cyl(0.075, 0.06, 0.02, 14), steel, { y: -0.36 });
    return { R: g };
  }
  if (kind === 'chai') {
    const pot = mat(0xc9ced6, { roughness: 0.28, metalness: 0.8 });
    part(g, sph(0.10, 14), pot, { y: -0.12, sy: 0.85 });
    part(g, cyl(0.012, 0.026, 0.14, 8), pot, { x: 0.12, y: -0.09, rz: -0.9 });
    part(g, torus(0.07, 0.010, 14), mat(0x2b2b30), { y: -0.05 });
    const L = new THREE.Group();
    part(L, cyl(0.045, 0.036, 0.09, 12), mat(0xb8733a, { roughness: 0.3 }), { y: 0.03, z: 0.07 });
    const stream = new THREE.Group();
    part(stream, cyl(0.007, 0.010, 1, 6), mat(0xb8733a, { roughness: 0.25 }));
    return { R: g, L, stream };
  }
  if (kind === 'golgappa') {
    part(g, cyl(0.13, 0.09, 0.025, 16), steel, { y: 0.03, z: 0.08 });
    for (const x of [-0.05, 0.05]) part(g, sph(0.045, 8), mat(0xe8ad4a, { roughness: 0.45 }), { x, y: 0.07, z: 0.08 });
    return { L: g };
  }
  const thread = mat(0xf2b417, { roughness: 0.55 }), wood = mat(0x8a5527, { roughness: 0.62 });
  part(g, cyl(0.07, 0.07, 0.18, 6), thread, { rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    part(g, cyl(0.10, 0.10, 0.015, 18), wood, { x: s * 0.095, rz: Math.PI / 2 });
    part(g, cyl(0.013, 0.013, 0.12, 8), wood, { x: s * 0.16, rz: Math.PI / 2 });
  }
  return { reel: g };
}

export function buildRerhiStall(kind = 'samosa', sideSign = -1) {
  const g = new THREE.Group();
  const y0 = 0; // true ground contact! (Track.js places on 0.22 sidewalk; Game.js openingStall places on 0.00 asphalt)
  const themes = {
    samosa:   { body: 0xdc2626, trim: 0xfacc15, awnA: 0xdc2626, npc: 'chaiwala' },
    chai:     { body: 0x0f766e, trim: 0xfde047, awnA: 0x0f766e, npc: 'chaiwala' },
    charkhi:  { body: 0xdb2777, trim: 0x38bdf8, awnA: 0xdb2777, npc: 'shopper2' },
    golgappa: { body: 0x059669, trim: 0xfbbf24, awnA: 0x059669, npc: 'uncle' }
  };
  const th = themes[kind] || themes.samosa;

  const { truckArt } = getLahoreAssets();
  const bodyM = truckArt || mat(th.body, { roughness: 0.44, metalness: 0.14 });
  const paintM = mat(th.body, { roughness: 0.42, metalness: 0.16 });
  const trimM = mat(th.trim, { roughness: 0.38, metalness: 0.22 });
  const steel = mat(0xe2e8f0, { roughness: 0.24, metalness: 0.78 });
  const rubber = mat(0x18181b, { roughness: 0.85, metalness: 0.05 });
  const glassM = _stallGlass ||= new THREE.MeshStandardMaterial({
    color: 0xe0f2fe, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.34, depthWrite: false
  });
  const awnA = mat(th.awnA, { roughness: 0.62 });
  const awnB = mat(0xfffbeb, { roughness: 0.62 });
  const brass = mat(0xffc83d, { roughness: 0.24, metalness: 0.78 });

  // 1. Dual-tone truck-art painted metal cart base & stainless service counter
  part(g, rbox(1.16, 0.72, 2.08, 0.05), paintM, { y: y0 + 0.56 });
  part(g, rbox(1.18, 0.44, 1.96, 0.03), bodyM, { y: y0 + 0.60 });
  part(g, rbox(1.22, 0.14, 2.14, 0.03), trimM, { y: y0 + 0.28 });
  part(g, rbox(1.26, 0.10, 2.18, 0.03), steel, { y: y0 + 0.94 });
  if (kind !== 'charkhi') part(g, rbox(0.34, 0.07, 1.88, 0.02), trimM, { x: -sideSign * 0.74, y: y0 + 0.88 });

  // 4 Sturdy pneumatic tires touching y = 0
  for (const sx of [-0.58, 0.58]) {
    for (const sz of [-0.72, 0.72]) {
      part(g, cyl(0.24, 0.24, 0.14, 14), rubber, { x: sx, y: y0 + 0.24, z: sz, rz: Math.PI / 2 });
      part(g, cyl(0.13, 0.13, 0.16, 10), steel, { x: sx, y: y0 + 0.24, z: sz, rz: Math.PI / 2 });
    }
  }

  // 2. Glass Showcase Cabinet
  const caseX = -sideSign * 0.20;
  part(g, rbox(0.62, 0.52, 1.38, 0.02), glassM, { x: caseX, y: y0 + 1.24, z: 0.05 });
  part(g, rbox(0.64, 0.04, 1.40, 0.01), steel, { x: caseX, y: y0 + 1.50, z: 0.05 });
  part(g, rbox(0.08, 0.04, 1.28, 0.01), mat(0xffe082, { emissive: 1.8 }), { x: caseX, y: y0 + 1.47, z: 0.05 });

  // 3. Detailed Food / Craft Props inside showcase
  if (kind === 'samosa') {
    part(g, rbox(0.46, 0.04, 0.62, 0.01), steel, { x: caseX, y: y0 + 1.01, z: -0.22 });
    const samM = mat(0xf59e0b, { roughness: 0.42, emissive: 0.15 });
    for (const [oz, oy, ox] of [[-0.36, 1.10, -0.06], [-0.22, 1.10, 0.08], [-0.14, 1.10, -0.08], [-0.24, 1.22, 0.0]]) {
      part(g, cyl(0.02, 0.11, 0.14, 4), samM, { x: caseX + ox, y: y0 + oy, z: oz });
    }
    for (const fz of [0.22, 0.46]) {
      part(g, cyl(0.09, 0.065, 0.18, 10), paintM, { x: caseX, y: y0 + 1.08, z: fz });
      part(g, rbox(0.11, 0.10, 0.11, 0.01), samM, { x: caseX, y: y0 + 1.20, z: fz });
    }
    part(g, cyl(0.09, 0.08, 0.12, 8), mat(0x16a34a), { x: sideSign * 0.28, y: y0 + 1.04, z: 0.45 });
  } else if (kind === 'chai') {
    part(g, cyl(0.19, 0.23, 0.48, 12), brass, { x: caseX, y: y0 + 1.23, z: -0.18 });
    for (const oz of [0.18, 0.36, 0.54]) {
      part(g, cyl(0.055, 0.045, 0.11, 8), mat(0xfef3c7), { x: caseX, y: y0 + 1.05, z: oz });
    }
  } else if (kind === 'charkhi') {
    // Charkhis: string wound on wooden reels, laid out by colour
    const wood = mat(0x8a5527, { roughness: 0.62 });
    [[0xd6145f, -0.42], [0xf2b417, -0.10], [0x0e8f86, 0.22], [0xe85d1f, 0.54]].forEach(([hex, z]) => {
      const reel = new THREE.Group(), thread = mat(hex, { roughness: 0.55 });
      part(reel, cyl(0.075, 0.075, 0.20, 20), thread, { rz: Math.PI / 2 });
      for (let i = 0; i < 6; i++) part(reel, new THREE.TorusGeometry(0.076, 0.006, 5, 18), thread, { x: -0.075 + i * 0.03, ry: Math.PI / 2 });
      for (const sx of [-1, 1]) {
        part(reel, cyl(0.105, 0.105, 0.016, 20), wood, { x: sx * 0.108, rz: Math.PI / 2 });
        part(reel, cyl(0.013, 0.017, 0.15, 10), wood, { x: sx * 0.19, rz: Math.PI / 2 });
      }
      reel.position.set(caseX, y0 + 1.10, z);
      g.add(reel);
    });
    // Stock pinned up under the awning, out over the street
    ['rani', 'firoza', 'sabz', 'rani'].forEach((palette, i) => {
      const k = buildPatang(0.27, palette);
      k.position.set(-sideSign * (0.60 + (i % 2) * 0.04), y0 + 2.14, -0.72 + i * 0.48);
      k.rotation.set(0.05, -sideSign * Math.PI / 2, (i % 2 ? 1 : -1) * 0.10);
      g.add(k);
    });
    const back = buildPatang(0.30, 'firoza');
    back.position.set(sideSign * 0.42, y0 + 1.72, 0.92); back.rotation.set(-0.1, -sideSign * 0.9, 0.12);
    g.add(back);
  } else {
    part(g, sph(0.22, 10), mat(0xb45309, { roughness: 0.38 }), { x: caseX, y: y0 + 1.15, z: -0.22 });
    for (let i = 0; i < 4; i++) {
      part(g, sph(0.075, 8), mat(0xf59e0b), { x: caseX + (i % 2 ? 0.08 : -0.08), y: y0 + 1.04 + Math.floor(i / 2) * 0.09, z: 0.18 + (i % 2) * 0.16 });
    }
  }

  // 4. Striped Roof Awning & Bilingual Marquee Signboard
  for (const sx of [-0.52, 0.52]) {
    for (const sz of [-0.94, 0.94]) {
      part(g, cyl(0.030, 0.032, 1.62, 8), steel, { x: sx, y: y0 + 1.75, z: sz });
    }
  }
  for (let i = 0; i < 5; i++) {
    part(g, rbox(1.64, 0.08, 0.46, 0.02), i % 2 === 0 ? awnA : awnB, {
      x: -sideSign * 0.08, y: y0 + 2.52, z: -0.92 + i * 0.46
    });
  }
  const signM = getCartMarqueeMat(kind);
  part(g, rbox(1.38, 0.52, 0.10, 0.02), signM, { x: -sideSign * 0.08, y: y0 + 2.80, z: -0.88 });
  part(g, rbox(0.10, 0.52, 1.68, 0.02), signM, { x: -sideSign * 0.82, y: y0 + 2.74, z: 0 });

  // The owner's work spot at the near end of the counter
  const wx = sideSign * 0.04;
  if (kind === 'samosa') {
    const iron = mat(0x2b2b30, { roughness: 0.5, metalness: 0.7 });
    part(g, cyl(0.25, 0.14, 0.12, 18), iron, { x: wx, y: WORK.y + 0.06, z: WORK.z });
    part(g, cyl(0.225, 0.225, 0.01, 18), mat(0xc9861a, { roughness: 0.12 }), { x: wx, y: WORK.y + 0.117, z: WORK.z });
    for (const [ox, oz] of [[-0.09, 0.05], [0.10, 0.02], [0.01, -0.10], [0.02, 0.12]]) part(g, cyl(0.012, 0.055, 0.06, 4), mat(0xe39a2d, { roughness: 0.5 }), { x: wx + ox, y: WORK.y + 0.14, z: WORK.z + oz, ry: ox * 20 });
  } else if (kind === 'golgappa') {
    part(g, lathe('matka', [[0.01, 0], [0.13, 0.02], [0.20, 0.12], [0.17, 0.22], [0.11, 0.26], [0.13, 0.30]], 18), mat(0xa8552b, { roughness: 0.8 }), { x: wx - 0.03, y: WORK.y, z: WORK.z });
  } else if (kind === 'chai') {
    for (const ox of [0.27, -0.27]) part(g, cyl(0.045, 0.036, 0.09, 10), glassM, { x: wx + ox, y: WORK.y + 0.05, z: WORK.z + 0.06 });
  }

  bakeStatic(g);

  // 5. What gets stolen: the real thing, set out on the street-side ledge in a ring of light
  const prop = buildLoot(kind);
  prop.position.set(-sideSign * 0.80, 1.0, 0);
  prop.name = 'snatchProp';
  const ring = new THREE.Mesh(
    _lootRingGeo ||= new THREE.TorusGeometry(0.30, 0.028, 8, 28).rotateX(Math.PI / 2),
    _lootRingMat ||= new THREE.MeshBasicMaterial({ color: 0xffe04a })
  );
  ring.position.copy(prop.position);
  ring.name = 'snatchRing';

  // 5b. Dedicated Shahi Gudda display kite for opening heist!
  let heistKite = null;
  if (kind === 'charkhi') {
    heistKite = buildPatang(0.40);
    heistKite.position.set(-sideSign * 0.72, y0 + 1.24, -0.28);
    heistKite.rotation.set(-0.12, sideSign < 0 ? 0.95 : -0.95, 0.06);
    heistKite.name = 'heistKite';
    g.add(heistKite);
  }

  // 6. Sculpted Animated Shop Owner standing flush on ground beside counter + tailored apron
  const vendor = buildLahoreNPC(th.npc);
  const tools = buildTools(kind);
  if (tools.reel) tools.reel.position.set(sideSign * 0.04, WORK.y + 0.22, WORK.z - 0.02);

  g.add(prop, ring, vendor, ...Object.values(tools));
  g.userData = { prop, ring, vendor, heistKite, kind, side: sideSign, tools };
  restVendor(g);
  // Built before the people had loaded: swap the stand-in for the real shopkeeper once they are here
  if (!vendor.userData.isRiggedCrowd) onCrowdModelsReady(() => {
    vendor.removeFromParent();
    g.add(g.userData.vendor = buildLahoreNPC(th.npc));
    restVendor(g);
  });
  return g;
}

/**
 * Authentic Food Street outdoor chai table set: table with Ajrak runner, stools, brass samovar & detailed lantern.
 */
export function buildFoodStreetTable() {
  const g = new THREE.Group();
  const { ajrakTex } = getLahoreAssets().charDetail || {};
  const wood = mat(0x7c4a26, { roughness: 0.72 });
  const darkWood = mat(0x4b2c15, { roughness: 0.78 });
  const cloth = new THREE.MeshStandardMaterial({
    color: 0xdc2626, map: ajrakTex || null, roughness: 0.65
  });
  const brass = mat(0xfacc15, { roughness: 0.24, metalness: 0.74 });
  const copper = mat(0xc2410c, { roughness: 0.30, metalness: 0.65 });
  const glass = mat(0xfef08a, { emissive: 1.4, roughness: 0.15 });

  // Main wooden tabletop & sturdy apron frame
  part(g, rbox(1.18, 0.07, 0.76, 0.02), wood, { y: 0.74 });
  part(g, rbox(1.08, 0.09, 0.66, 0.015), darkWood, { y: 0.67 });
  // Woven Ajrak table runner draped down both ends
  part(g, rbox(0.46, 0.025, 0.80, 0.01), cloth, { y: 0.785 });
  part(g, rbox(0.46, 0.18, 0.03, 0.01), cloth, { y: 0.69, z: 0.39 });
  part(g, rbox(0.46, 0.18, 0.03, 0.01), cloth, { y: 0.69, z: -0.39 });
  for (const sx of [-0.48, 0.48]) {
    for (const sz of [-0.28, 0.28]) {
      part(g, cyl(0.036, 0.028, 0.72, 8), darkWood, { x: sx, y: 0.36, z: sz });
    }
  }
  // Two low wooden chai stools ("Moorah" / Pirhi) tucked neatly on sides
  for (const sz of [-0.56, 0.56]) {
    part(g, rbox(0.36, 0.055, 0.32, 0.02), wood, { y: 0.42, z: sz });
    for (const lx of [-0.13, 0.13]) {
      for (const lz of [-0.11, 0.11]) {
        part(g, cyl(0.022, 0.018, 0.42, 6), darkWood, { x: lx, y: 0.21, z: sz + lz });
      }
    }
  }
  // Copper teapot, brass kettle & clay kulhad cups
  part(g, cyl(0.09, 0.12, 0.22, 10), copper, { x: -0.28, y: 0.88, z: -0.06 });
  part(g, cyl(0.03, 0.06, 0.06, 8), brass, { x: -0.28, y: 1.01, z: -0.06 });
  part(g, cyl(0.044, 0.034, 0.10, 8), mat(0xfef3c7), { x: 0.24, y: 0.83, z: 0.14 });
  part(g, cyl(0.044, 0.034, 0.10, 8), mat(0xfef3c7), { x: 0.34, y: 0.83, z: -0.12 });
  // Structured brass table lantern (base, glowing glass chimney, vented brass cap)
  part(g, cyl(0.08, 0.10, 0.04, 10), brass, { x: 0.04, y: 0.80, z: 0.02 });
  part(g, cyl(0.065, 0.065, 0.14, 10), glass, { x: 0.04, y: 0.89, z: 0.02 });
  part(g, cyl(0.02, 0.09, 0.07, 10), brass, { x: 0.04, y: 0.99, z: 0.02 });
  return compactStaticGroup(g);
}

/**
 * Traditional Pakistani woven wooden Charpai / roadside chai bench with bolster cushions.
 */
export function buildChaiBench() {
  const g = new THREE.Group();
  const frameWood = mat(0x6b3f20, { roughness: 0.72 });
  const legWood = mat(0x4a2912, { roughness: 0.78 });
  const ropeMat = mat(0xd9b382, { roughness: 0.86 });
  const bolsterMat = mat(0xb91c1c, { roughness: 0.66 });
  const trimGold = mat(0xfacc15, { roughness: 0.42 });

  // Woven seat deck & wooden rails
  part(g, rbox(0.88, 0.065, 1.82, 0.02), ropeMat, { y: 0.46 });
  for (const sx of [-0.45, 0.45]) {
    part(g, rbox(0.08, 0.09, 1.94, 0.02), frameWood, { x: sx, y: 0.46 });
  }
  for (const sz of [-0.93, 0.93]) {
    part(g, rbox(0.98, 0.09, 0.08, 0.02), frameWood, { y: 0.46, z: sz });
  }
  for (const sx of [-0.44, 0.44]) {
    for (const sz of [-0.90, 0.90]) {
      part(g, cyl(0.045, 0.032, 0.46, 8), legWood, { x: sx, y: 0.23, z: sz });
    }
  }
  // Cylindrical crimson bolster pillow (Gao-Takia) with golden end tassels
  part(g, cyl(0.11, 0.11, 0.62, 12), bolsterMat, { y: 0.59, z: -0.68, rz: Math.PI / 2 });
  part(g, cyl(0.112, 0.112, 0.05, 12), trimGold, { x: -0.28, y: 0.59, z: -0.68, rz: Math.PI / 2 });
  part(g, cyl(0.112, 0.112, 0.05, 12), trimGold, { x: 0.28, y: 0.59, z: -0.68, rz: Math.PI / 2 });
  return compactStaticGroup(g);
}

/**
 * Curved Mughal terracotta street planter pot with layered lush greenery.
 */
export function buildStreetPlanter() {
  const g = new THREE.Group();
  const pot = mat(0xb4532a, { roughness: 0.72 }), rim = mat(0x9a3c19, { roughness: 0.68 });
  const teal = mat(0x0f8f8a, { roughness: 0.5 }), cream = mat(0xfff0c9, { roughness: 0.6 });
  const leaves = [mat(0x1c7a3c, { roughness: 0.8 }), mat(0x2f9e4b, { roughness: 0.78 }), mat(0x57b84f, { roughness: 0.76 })];
  const blooms = [mat(0xff8a1f, { roughness: 0.7 }), mat(0xffcb2e, { roughness: 0.7 }), mat(0xe8412c, { roughness: 0.7 })];
  part(g, cyl(0.42, 0.28, 0.58, 18), pot, { y: 0.29 });
  part(g, cyl(0.46, 0.44, 0.10, 18), rim, { y: 0.57 });
  part(g, cyl(0.31, 0.34, 0.06, 18), rim, { y: 0.03 });
  part(g, cyl(0.394, 0.352, 0.15, 18), teal, { y: 0.34 });
  part(g, cyl(0.38, 0.38, 0.04, 14), mat(0x3e2723, { roughness: 0.95 }), { y: 0.60 });
  for (let i = 0; i < 10; i++) {   // hand-painted dots round the band
    const a = i * Math.PI / 5;
    part(g, sph(0.035, 6), cream, { x: Math.sin(a) * 0.372, y: 0.34, z: Math.cos(a) * 0.372 });
  }
  part(g, sph(0.27, 10), leaves[0], { y: 0.80 });
  for (let i = 0; i < 26; i++) {   // leaves fan out from the middle, flowers sit on their tips
    const a = i * 2.4, up = 0.25 + 0.75 * (i / 25), r = 0.40 * Math.sqrt(1 - up * up * 0.8);
    const x = Math.sin(a) * r, z = Math.cos(a) * r, y = 0.70 + up * 0.44;
    part(g, sph(0.15, 7), leaves[i % 3], { x: x * 0.85, y: y - 0.02, z: z * 0.85, rx: 0.9 * (1 - up), ry: a, sx: 0.62, sy: 0.30, sz: 1.25 });
    if (i % 2) part(g, sph(0.062, 7), blooms[(i >> 1) % 3], { x: x * 1.12, y: y + 0.07, z: z * 1.12, sy: 0.72 });
  }
  return compactStaticGroup(g);
}

const _cg125TexMats = new Map();
function _getCG125TankDecalMat(tankHex) {
  const key = `tank_${tankHex}`;
  if (_cg125TexMats.has(key)) return _cg125TexMats.get(key);
  if (typeof document === 'undefined') {
    const fallback = mat(tankHex, { roughness: 0.24, metalness: 0.55 });
    _cg125TexMats.set(key, fallback);
    return fallback;
  }
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d');
  const hexStr = '#' + (tankHex >>> 0).toString(16).padStart(6, '0');
  const isRed = ((tankHex >> 16) & 255) > ((tankHex & 255) + 40);
  // Base gloss tank color
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, isRed ? '#ef233c' : '#2b2d34');
  grad.addColorStop(0.55, hexStr);
  grad.addColorStop(1, isRed ? '#8b0000' : '#0f1115');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);
  // Classic CG 125 angled racing stripe (white + gold/silver)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(512, 82);
  ctx.lineTo(512, 108);
  ctx.lineTo(0, 152);
  ctx.closePath();
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 150);
  ctx.lineTo(512, 106);
  ctx.lineTo(512, 122);
  ctx.lineTo(0, 166);
  ctx.closePath();
  ctx.fillStyle = isRed ? '#fbbf24' : '#ef4444';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(32, 114);
  ctx.lineTo(480, 72);
  ctx.lineTo(480, 80);
  ctx.lineTo(32, 121);
  ctx.closePath();
  ctx.fillStyle = isRed ? '#111827' : '#d1d5db';
  ctx.fill();
  ctx.restore();
  // HONDA badge + wing mark
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 4;
  ctx.font = 'italic 900 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('HONDA', 256, 62);
  ctx.fillText('HONDA', 256, 62);
  // Subtle wing lines under text
  ctx.fillStyle = isRed ? '#fde68a' : '#f8fafc';
  ctx.fillRect(156, 86, 200, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.22,
    metalness: 0.42
  });
  _cg125TexMats.set(key, m);
  return m;
}

function _getCG125SideBadgeMat(tankHex) {
  const key = `side_${tankHex}`;
  if (_cg125TexMats.has(key)) return _cg125TexMats.get(key);
  if (typeof document === 'undefined') {
    const fallback = mat(tankHex, { roughness: 0.26, metalness: 0.50 });
    _cg125TexMats.set(key, fallback);
    return fallback;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const hexStr = '#' + (tankHex >>> 0).toString(16).padStart(6, '0');
  const isRed = ((tankHex >> 16) & 255) > ((tankHex & 255) + 40);
  ctx.fillStyle = hexStr;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = isRed ? '#fbbf24' : '#ef4444';
  ctx.fillRect(14, 18, 228, 10);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CG 125', 128, 72);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('SPECIAL EDITION', 128, 104);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.24,
    metalness: 0.45
  });
  _cg125TexMats.set(key, m);
  return m;
}

function _getPunjabPlateMat() {
  const key = 'plate_leb125';
  if (_cg125TexMats.has(key)) return _cg125TexMats.get(key);
  if (typeof document === 'undefined') {
    const fallback = mat(0xf8fafc, { roughness: 0.55 });
    _cg125TexMats.set(key, fallback);
    return fallback;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);
  // Green Punjab header bar
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, 256, 32);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PUNJAB', 128, 22);
  // Border
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);
  // Number
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 48px sans-serif';
  ctx.fillText('LEB 125', 128, 86);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.1 });
  _cg125TexMats.set(key, m);
  return m;
}

/** Iconic Pakistani Honda CG 125 motorcycle — spoked chrome wheels flush on y = 0 */
export function buildCD70Bike(tankHex = 0xdc2626) {
  const g = new THREE.Group();
  const y0 = 0; // Track.js places bikes on 0.22 sidewalks
  const wheelY = y0 + 0.305; // tire radius 0.255 + tube 0.050 = 0.305 -> flush on y = 0
  const frontZ = -0.58;
  const rearZ = 0.56;

  // Materials
  const tyreM = mat(0x141619, { roughness: 0.92, metalness: 0.04 });
  const frameM = mat(0x18181b, { roughness: 0.48, metalness: 0.38 });
  const seatM = mat(0x1a1d22, { roughness: 0.86, metalness: 0.05 });
  const rubberM = mat(0x1e2024, { roughness: 0.92, metalness: 0.02 });
  const chromeM = mat(0xe4e4e7, { roughness: 0.16, metalness: 0.92 });
  const aluM = mat(0xa8b0b8, { roughness: 0.34, metalness: 0.72 });
  const darkMetalM = mat(0x3f444c, { roughness: 0.42, metalness: 0.65 });
  const tankM = mat(tankHex, { roughness: 0.22, metalness: 0.50 });
  const tankDecalM = _getCG125TankDecalMat(tankHex);
  const sideBadgeM = _getCG125SideBadgeMat(tankHex);
  const plateM = _getPunjabPlateMat();
  const lampM = mat(0xfff8dc, { emissive: 1.55, roughness: 0.15 });
  const tailM = mat(0xef4444, { emissive: 1.15, roughness: 0.25 });
  const amberM = mat(0xf59e0b, { emissive: 0.85, roughness: 0.25 });
  const dialM = mat(0x1e293b, { roughness: 0.3, metalness: 0.5 });

  // ── 1. Spoked Chrome Wheels (front & rear) ──
  for (const z of [frontZ, rearZ]) {
    const isRear = z > 0;
    const tubeR = isRear ? 0.050 : 0.044;
    // Deep tread rubber tire
    part(g, torus(0.255, tubeR, 14), tyreM, { y: wheelY, z, ry: Math.PI / 2 });
    // Shiny chrome rim band
    part(g, torus(0.214, 0.015, 12), chromeM, { y: wheelY, z, ry: Math.PI / 2 });
    // Brake drum hub + backing plate
    part(g, cyl(isRear ? 0.082 : 0.072, isRear ? 0.082 : 0.072, 0.092, 12), aluM, { y: wheelY, z, rz: Math.PI / 2 });
    part(g, cyl(0.022, 0.022, 0.18, 8), chromeM, { y: wheelY, z, rz: Math.PI / 2 });
    // 10 crisp wire spokes (5 radial pairs)
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI;
      part(g, cyl(0.0045, 0.0045, 0.425, 4), chromeM, {
        x: (i % 2 === 0 ? 0.012 : -0.012),
        y: wheelY,
        z,
        rx: ang
      });
    }
    // Rear sprocket disc on left side
    if (isRear) {
      part(g, cyl(0.095, 0.095, 0.012, 12), darkMetalM, { x: -0.056, y: wheelY, z, rz: Math.PI / 2 });
    }
  }

  // ── 2. Curved Chrome Fenders (Front & Rear Mudguards) ──
  const fender = (r, tube, arc) => new THREE.TorusGeometry(r, tube, 7, 14, arc).rotateZ((Math.PI - arc) / 2).rotateY(Math.PI / 2);   // centred over the wheel
  part(g, fender(0.318, 0.036, Math.PI * 0.62), chromeM, { y: wheelY + 0.008, z: frontZ, rx: 0.22 });
  part(g, fender(0.322, 0.044, Math.PI * 0.70), chromeM, { y: wheelY + 0.012, z: rearZ, rx: 0.42 });
  // Front fender stays
  for (const sx of [-0.072, 0.072]) {
    part(g, cyl(0.007, 0.007, 0.28, 5), chromeM, { x: sx, y: wheelY + 0.14, z: frontZ + 0.12, rx: -0.58 });
  }

  // ── 3. Double-Cradle Black Steel Frame & Swingarm ──
  // Steering head tube
  part(g, cyl(0.028, 0.028, 0.22, 8), frameM, { y: y0 + 0.77, z: -0.37, rx: 0.42 });
  // Front downtube
  part(g, cyl(0.018, 0.018, 0.46, 6), frameM, { y: y0 + 0.50, z: -0.25, rx: 0.52 });
  // Lower engine cradle bars
  for (const sx of [-0.075, 0.075]) {
    part(g, cyl(0.013, 0.013, 0.48, 6), frameM, { x: sx, y: y0 + 0.27, z: -0.02, rx: Math.PI / 2 });
    // Rear swingarm arms
    part(g, rbox(0.022, 0.036, 0.42, 0.006), frameM, { x: sx * 1.12, y: wheelY + 0.005, z: 0.36 });
  }
  // Subframe rails under seat
  for (const sx of [-0.088, 0.088]) {
    part(g, cyl(0.013, 0.013, 0.56, 6), frameM, { x: sx, y: y0 + 0.62, z: 0.32, rx: Math.PI / 2 + 0.08 });
  }
  // Kickstand / side stand touching ground (leans slightly left)
  part(g, cyl(0.009, 0.007, 0.30, 5), frameM, { x: -0.11, y: y0 + 0.145, z: 0.10, rz: 0.26, rx: 0.22 });

  // ── 4. Iconic Upright Air-Cooled 125cc OHV Engine ──
  // Lower crankcase
  part(g, rbox(0.20, 0.19, 0.30, 0.045), aluM, { y: y0 + 0.36, z: -0.02 });
  // Clutch cover (right) & stator cover (left)
  part(g, cyl(0.095, 0.095, 0.055, 12), aluM, { x: 0.10, y: y0 + 0.34, z: -0.01, rz: Math.PI / 2 });
  part(g, cyl(0.082, 0.082, 0.050, 12), aluM, { x: -0.10, y: y0 + 0.34, z: 0.01, rz: Math.PI / 2 });
  // Upright cylinder barrel + 6 stacked cooling fins
  part(g, cyl(0.068, 0.072, 0.19, 10), aluM, { y: y0 + 0.51, z: -0.10, rx: -0.10 });
  for (let i = 0; i < 6; i++) {
    const finW = 0.175 + (i >= 4 ? 0.018 : 0);
    const finD = 0.145 + (i >= 4 ? 0.020 : 0);
    part(g, rbox(finW, 0.012, finD, 0.004), darkMetalM, {
      y: y0 + 0.44 + i * 0.028,
      z: -0.10 - i * 0.003,
      rx: -0.10
    });
  }
  // Chrome OHV rocker cover
  part(g, rbox(0.14, 0.042, 0.13, 0.014), chromeM, { y: y0 + 0.61, z: -0.12, rx: -0.10 });
  // Carburetor + intake manifold
  part(g, cyl(0.036, 0.036, 0.10, 8), aluM, { y: y0 + 0.51, z: 0.02, rx: Math.PI / 2 });
  // Kickstarter (right) + gear lever (left) + twin footpegs
  part(g, cyl(0.009, 0.009, 0.21, 5), chromeM, { x: 0.135, y: y0 + 0.39, z: 0.12, rx: -0.45 });
  part(g, rbox(0.065, 0.020, 0.024, 0.006), rubberM, { x: 0.165, y: y0 + 0.47, z: 0.16 });
  for (const sx of [-0.155, 0.155]) {
    part(g, cyl(0.016, 0.016, 0.11, 6), rubberM, { x: sx, y: y0 + 0.27, z: 0.08, rz: Math.PI / 2 });
  }
  // Full chrome chain guard (left rear)
  part(g, rbox(0.042, 0.125, 0.52, 0.02), chromeM, { x: -0.095, y: wheelY + 0.03, z: 0.34 });

  // ── 5. Full-Length Sweeping Chrome Exhaust Pipe & Muffler ──
  // Header downpipe from cylinder front port
  part(g, cyl(0.024, 0.024, 0.36, 8), chromeM, { x: 0.095, y: y0 + 0.44, z: -0.22, rx: 0.35, rz: -0.18 });
  // Mid elbow under engine right side
  part(g, cyl(0.024, 0.026, 0.36, 8), chromeM, { x: 0.135, y: y0 + 0.27, z: 0.04, rx: Math.PI / 2 });
  // Iconic long tapered CG 125 chrome silencer muffler
  part(g, cyl(0.048, 0.034, 0.62, 12), chromeM, { x: 0.152, y: y0 + 0.31, z: 0.48, rx: Math.PI / 2 - 0.09 });
  // Exhaust heat shield plate
  part(g, rbox(0.016, 0.070, 0.36, 0.006), aluM, { x: 0.194, y: y0 + 0.32, z: 0.36, rx: -0.09 });
  // Dark exhaust tip opening
  part(g, cyl(0.026, 0.026, 0.03, 10), frameM, { x: 0.152, y: y0 + 0.335, z: 0.785, rx: Math.PI / 2 - 0.09 });

  // ── 6. Twin Rear Chrome Shock Absorbers ──
  for (const sx of [-0.118, 0.118]) {
    part(g, cyl(0.017, 0.017, 0.34, 8), chromeM, { x: sx, y: y0 + 0.49, z: 0.48, rx: -0.34 });
    // Upper chrome shroud
    part(g, cyl(0.028, 0.028, 0.12, 8), chromeM, { x: sx, y: y0 + 0.56, z: 0.44, rx: -0.34 });
    // Lower coil-spring sleeve rings
    for (let s = 0; s < 4; s++) {
      part(g, torus(0.022, 0.0055, 8), frameM, {
        x: sx,
        y: y0 + 0.39 + s * 0.028,
        z: 0.525 - s * 0.010,
        rx: Math.PI / 2 - 0.34
      });
    }
  }

  // ── 7. Sculpted CG 125 Fuel Tank + HONDA Racing Decal ──
  part(g, rbox(0.255, 0.215, 0.49, 0.072), tankM, { y: y0 + 0.755, z: -0.14, rx: -0.06 });
  // Side decal plates with authentic HONDA + white/gold CG 125 stripes
  const decalGeo = new THREE.PlaneGeometry(0.39, 0.145);
  part(g, decalGeo, tankDecalM, { x: -0.130, y: y0 + 0.755, z: -0.14, ry: -Math.PI / 2, rx: -0.06 });
  part(g, decalGeo, tankDecalM, { x: 0.130, y: y0 + 0.755, z: -0.14, ry: Math.PI / 2, rx: -0.06 });
  // Chrome fuel cap on top of tank
  part(g, cyl(0.036, 0.038, 0.022, 10), chromeM, { y: y0 + 0.87, z: -0.17, rx: -0.06 });

  // ── 8. Glossy Side Battery Covers ("CG 125" Badge) ──
  part(g, rbox(0.23, 0.145, 0.24, 0.028), tankM, { y: y0 + 0.585, z: 0.16 });
  const sideGeo = new THREE.PlaneGeometry(0.20, 0.105);
  part(g, sideGeo, sideBadgeM, { x: -0.118, y: y0 + 0.585, z: 0.16, ry: -Math.PI / 2 });
  part(g, sideGeo, sideBadgeM, { x: 0.118, y: y0 + 0.585, z: 0.16, ry: Math.PI / 2 });

  // ── 9. Quilted Flat-Top Black Seat & Chrome Grab Rail ──
  part(g, rbox(0.235, 0.115, 0.56, 0.044), seatM, { y: y0 + 0.705, z: 0.36 });
  // Subtle ribbed stitching ridges across seat top
  for (let r = 0; r < 5; r++) {
    part(g, rbox(0.195, 0.014, 0.028, 0.006), rubberM, { y: y0 + 0.762, z: 0.16 + r * 0.095 });
  }
  // Chrome rear passenger grab rail
  for (const sx of [-0.115, 0.115]) {
    part(g, cyl(0.011, 0.011, 0.32, 6), chromeM, { x: sx, y: y0 + 0.735, z: 0.58, rx: Math.PI / 2 - 0.12 });
  }
  part(g, cyl(0.011, 0.011, 0.235, 6), chromeM, { y: y0 + 0.755, z: 0.735, rz: Math.PI / 2 });

  // ── 10. Telescopic Front Forks, Headlight, Gauges, Handlebars & Mirrors ──
  for (const sx of [-0.072, 0.072]) {
    // Upper chrome stanchion
    part(g, cyl(0.017, 0.017, 0.36, 8), chromeM, { x: sx, y: y0 + 0.68, z: -0.45, rx: 0.42 });
    // Black rubber fork gaiter boot
    part(g, cyl(0.026, 0.024, 0.11, 8), rubberM, { x: sx, y: y0 + 0.56, z: -0.50, rx: 0.42 });
    // Lower brushed aluminum slider leg down to axle
    part(g, cyl(0.022, 0.021, 0.27, 8), aluM, { x: sx, y: y0 + 0.41, z: -0.54, rx: 0.42 });
  }
  // Upper & lower triple-clamp yokes
  part(g, rbox(0.18, 0.026, 0.065, 0.008), aluM, { y: y0 + 0.84, z: -0.39, rx: 0.42 });
  part(g, rbox(0.18, 0.026, 0.065, 0.008), frameM, { y: y0 + 0.68, z: -0.45, rx: 0.42 });
  // Classic round chrome headlight bucket + bright glass lens
  part(g, cyl(0.088, 0.070, 0.105, 14), chromeM, { y: y0 + 0.80, z: -0.54, rx: Math.PI / 2 });
  part(g, sph(0.078, 12), lampM, { y: y0 + 0.80, z: -0.59, sz: 0.45 });
  // Front amber turn signals on chrome stalks
  for (const sx of [-0.145, 0.145]) {
    part(g, cyl(0.007, 0.007, 0.07, 5), chromeM, { x: sx * 0.8, y: y0 + 0.78, z: -0.53, rz: Math.PI / 2 });
    part(g, rbox(0.044, 0.030, 0.032, 0.01), amberM, { x: sx, y: y0 + 0.78, z: -0.53 });
  }
  // Dual analog speedometer & tachometer chrome cups
  for (const sx of [-0.046, 0.046]) {
    part(g, cyl(0.038, 0.034, 0.056, 10), chromeM, { x: sx, y: y0 + 0.905, z: -0.47, rx: -0.48 });
    part(g, cyl(0.031, 0.031, 0.008, 10), dialM, { x: sx, y: y0 + 0.928, z: -0.456, rx: -0.48 });
  }
  // Swept chrome handlebars + black rubber grips + brake/clutch levers
  part(g, cyl(0.013, 0.013, 0.56, 8), chromeM, { y: y0 + 0.96, z: -0.35, rz: Math.PI / 2 });
  for (const sx of [-0.26, 0.26]) {
    // Handlebar riser sweep back
    part(g, cyl(0.012, 0.012, 0.10, 6), chromeM, { x: sx * 0.96, y: y0 + 0.955, z: -0.32, rx: Math.PI / 2, ry: sx > 0 ? -0.35 : 0.35 });
    // Ribbed black rubber grip
    part(g, cyl(0.019, 0.019, 0.11, 8), rubberM, { x: sx * 1.08, y: y0 + 0.955, z: -0.30, rx: Math.PI / 2, ry: sx > 0 ? -0.35 : 0.35 });
    // Lever blade
    part(g, rbox(0.012, 0.010, 0.095, 0.003), aluM, { x: sx * 0.88, y: y0 + 0.945, z: -0.37, ry: sx > 0 ? 0.2 : -0.2 });
    // Rear-view mirror stem + round chrome mirror head
    part(g, cyl(0.0055, 0.0055, 0.19, 5), chromeM, { x: sx * 0.78, y: y0 + 1.045, z: -0.34, rz: sx > 0 ? -0.22 : 0.22 });
    part(g, cyl(0.044, 0.044, 0.014, 10), chromeM, { x: sx * 0.88, y: y0 + 1.135, z: -0.34, rx: Math.PI / 2 });
  }

  // ── 11. Rear Taillight, Turn Signals & Punjab License Plate ──
  part(g, rbox(0.095, 0.062, 0.055, 0.012), frameM, { y: y0 + 0.655, z: 0.77 });
  part(g, rbox(0.078, 0.046, 0.022, 0.008), tailM, { y: y0 + 0.655, z: 0.796 });
  for (const sx of [-0.11, 0.11]) {
    part(g, cyl(0.006, 0.006, 0.06, 5), chromeM, { x: sx * 0.8, y: y0 + 0.655, z: 0.75, rz: Math.PI / 2 });
    part(g, rbox(0.040, 0.026, 0.028, 0.008), amberM, { x: sx, y: y0 + 0.655, z: 0.75 });
  }
  // White/green Punjab license plate ("LEB 125")
  const plateGeo = new THREE.PlaneGeometry(0.16, 0.088);
  part(g, plateGeo, plateM, { y: y0 + 0.56, z: 0.845, rx: -0.26 });

  g.rotation.z = 0.06;
  return compactStaticGroup(g);
}

export function buildGaliAlley() {
  const g = new THREE.Group();
  const y0 = 0.22;
  const plaster = mat(0xf6d59f, { roughness: 0.70 });
  const terracotta = mat(0xd97706, { roughness: 0.68 });
  const trim = mat(0xfff7e6, { roughness: 0.60 });
  const wood = mat(0x6b2f16, { roughness: 0.68 });
  const courtyard = mat(0xd99b66, { roughness: 0.74 });
  const glassGlow = mat(0xfef08a, { emissive: 0.5, roughness: 0.25 });
  const bush = mat(0x16a34a, { roughness: 0.80 });
  const lamp = mat(0xffe082, { emissive: 2.1 });

  for (const sx of [-1.45, 1.45]) {
    part(g, rbox(0.55, 5.2, 1.6, 0.05), plaster, { x: sx, y: y0 + 2.6, z: 0.4 });
    part(g, rbox(0.68, 0.34, 1.75, 0.04), trim, { x: sx, y: y0 + 5.1, z: 0.4 });
    part(g, cyl(0.24, 0.18, 0.42, 8), terracotta, { x: sx, y: y0 + 0.21, z: 1.45 });
    part(g, sph(0.28, 8), bush, { x: sx, y: y0 + 0.52, z: 1.45 });
  }
  part(g, rbox(2.7, 5.0, 0.55, 0.04), courtyard, { y: y0 + 2.5, z: -1.1 });
  part(g, rbox(1.9, 2.5, 0.62, 0.04), wood, { y: y0 + 1.25, z: -1.04 });
  part(g, rbox(1.5, 0.85, 0.62, 0.04), glassGlow, { y: y0 + 3.45, z: -1.04 });
  part(g, rbox(2.5, 0.32, 0.72, 0.04), trim, { y: y0 + 4.55, z: -1.0 });
  part(g, rbox(3.6, 2.3, 2.2, 0.06), terracotta, { y: y0 + 6.1, z: 0.2 });
  part(g, rbox(3.9, 0.38, 2.5, 0.05), trim, { y: y0 + 7.35, z: 0.2 });
  part(g, rbox(2.5, 1.15, 0.65, 0.04), wood, { y: y0 + 5.85, z: 1.42 });
  for (const lx of [-0.75, 0, 0.75]) {
    part(g, sph(0.14, 8), lamp, { x: lx, y: y0 + 4.45 - Math.abs(lx) * 0.12, z: 1.15 });
  }
  return compactStaticGroup(g);
}

export const LAHORE_CROWD = {
  reactCrowd, poseCrowd, aim,
  buildLahoreNPC,
  cloneCrowdProp,
  buildRerhiStall,
  buildFoodStreetTable,
  buildChaiBench,
  buildStreetPlanter,
  buildCD70Bike,
  buildGaliAlley
};
