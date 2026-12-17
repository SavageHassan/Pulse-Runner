import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { upgradeCharacterMaterials } from './CharacterRealism.js';
import { BAKED_PLAYER_GLB_B64 } from './BakedPlayerGlb.js';
import { BAKED_WOMAN_GLB_B64 } from './BakedCrowdGlb.js';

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
      o.frustumCulled = false;
    }
  });
}

export function onCrowdModelsReady(cb) {
  if (typeof cb !== 'function') return;
  if (_crowdAssets) { cb(_crowdAssets); return; }
  _readyCbs.push(cb);
}

function loadCrowdUrl(loader, url) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 10000);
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
    loadCrowdUrl(loader, './models/characters/sherry_hero.glb'),
    loadCrowdUrl(loader, './models/characters/bilal_hoodie.glb'),
    loadCrowdUrl(loader, './models/characters/ustad_rpm.glb'),
    loadCrowdUrl(loader, './models/characters/zara_rpm.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_m_idle.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_m_run.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_m_pose.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_f_idle.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_f_run.glb'),
    loadCrowdUrl(loader, './models/anims/rpm_f_pose.glb')
  ]).then(async ([sherryG, bilalG, ustadG, zaraG, mIdleG, mRunG, mPoseG, fIdleG, fRunG, fPoseG]) => {
    if (sherryG?.scene && zaraG?.scene && mIdleG?.animations?.[0] && fIdleG?.animations?.[0]) {
      const mIdle = mIdleG.animations[0];
      const mWalk = mRunG?.animations?.[0] || mIdle;
      const mWave = mPoseG?.animations?.[0] || mIdle;
      const fIdle = fIdleG.animations[0];
      const fWalk = fRunG?.animations?.[0] || fIdle;
      const fWave = fPoseG?.animations?.[0] || fIdle;
      normalizeRigTemplate(sherryG.scene, mIdle, 1.66);
      if (bilalG?.scene) normalizeRigTemplate(bilalG.scene, mIdle, 1.66);
      if (ustadG?.scene) normalizeRigTemplate(ustadG.scene, mIdle, 1.68);
      normalizeRigTemplate(zaraG.scene, fIdle, 1.60);
      _crowdAssets = {
        isRpm: true,
        maleScenes: [sherryG.scene, bilalG?.scene || sherryG.scene],
        elderScene: ustadG?.scene || sherryG.scene,
        womanScene: zaraG.scene,
        clipsM: { walk: mWalk, idle: mIdle, wave: mWave },
        clipsF: { walk: fWalk, idle: fIdle, wave: fWave }
      };
    } else {
      const [playerGltf, womanGltf] = await Promise.all([
        parseGlbB64(loader, BAKED_PLAYER_GLB_B64),
        parseGlbB64(loader, BAKED_WOMAN_GLB_B64)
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
  glow: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.25 })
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
  return g;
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

function _buildRiggedCrowdNPC(role, st) {
  const g = new THREE.Group();
  let baseScene;
  if (_crowdAssets.isRpm) {
    if (st.female) baseScene = _crowdAssets.womanScene;
    else if (st.beard) baseScene = _crowdAssets.elderScene;
    else baseScene = _crowdAssets.maleScenes[(role.charCodeAt(role.length - 1) || 0) % _crowdAssets.maleScenes.length];
  } else {
    baseScene = st.female ? _crowdAssets.womanScene : _crowdAssets.playerScene;
  }
  const model = skeletonClone(baseScene);
  if (_crowdAssets.isRpm) upgradeCharacterMaterials(model, {});
  const { clothBumpTex, ajrakTex } = getLahoreAssets().charDetail || {};

  // Cache recolored materials globally per role across all NPC instances
  if (!_roleMatCache.has(role)) _roleMatCache.set(role, new Map());
  const roleMats = _roleMatCache.get(role);
  model.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const isHead = /head/i.test(node.name);
    const isLegs = /legs/i.test(node.name);
    const isFeet = /feet/i.test(node.name);
    const handle = (m) => {
      const cacheKey = `${baseScene.uuid}_${m.name || m.uuid}_${isHead}_${isLegs}_${isFeet}`;
      if (roleMats.has(cacheKey)) return roleMats.get(cacheKey);
      const c = m.clone();
      if (_crowdAssets.isRpm) {
        const mn = (m.name || '').toLowerCase();
        if (mn.includes('outfit_top') && st.kurta) c.color.lerp(new THREE.Color(st.kurta), 0.55);
        else if (mn.includes('outfit_bottom') && st.shalwar) c.color.lerp(new THREE.Color(st.shalwar), 0.55);
        else if (mn.includes('skin') && st.skin) c.color.lerp(new THREE.Color(st.skin), 0.30);
        else if (mn.includes('hair') && st.hair) c.color.lerp(new THREE.Color(st.hair), 0.45);
        roleMats.set(cacheKey, c);
        return c;
      }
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

  if (!_sharedNpcShadowGeo) _sharedNpcShadowGeo = new THREE.CircleGeometry(0.32, 12);
  if (!_sharedNpcShadowMat) _sharedNpcShadowMat = new THREE.MeshBasicMaterial({ color: 0x140d08, transparent: true, opacity: 0.28, depthWrite: false });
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
  if (clipSet.idle) {
    actions.idle = mixer.clipAction(clipSet.idle);
  }
  mixer.update(0.01);

  g.userData = {
    isCrowd: true,
    isRiggedCrowd: true,
    role,
    mixer,
    actions,
    activeAction: actions.walk || null,
    phase: Math.random() * Math.PI * 2,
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
  const glassM = new THREE.MeshStandardMaterial({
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
  part(g, rbox(0.34, 0.07, 1.88, 0.02), trimM, { x: -sideSign * 0.74, y: y0 + 0.88 });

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
  const propHex = kind === 'samosa' ? 0xffb703 : kind === 'chai' ? 0xfb8500 : kind === 'charkhi' ? 0xff006e : 0x06d6a0;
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
    part(g, cyl(0.15, 0.15, 0.32, 10), mat(0xff006e, { emissive: 0.2 }), { x: caseX, y: y0 + 1.15, z: -0.20 });
    part(g, cyl(0.14, 0.14, 0.28, 10), mat(0xfacc15, { emissive: 0.2 }), { x: caseX, y: y0 + 1.13, z: 0.25 });
    part(g, rbox(0.46, 0.46, 0.03, 0.01), mat(0xfacc15, { emissive: 0.3 }), { x: sideSign * 0.12, y: y0 + 1.48, z: 0.55, rz: Math.PI / 4 });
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

  // 5. Snatch beacon overhanging street edge
  const prop = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24, 0),
    new THREE.MeshStandardMaterial({ color: propHex, emissive: propHex, emissiveIntensity: 0.95, roughness: 0.2 })
  );
  prop.position.set(-sideSign * 1.18, 1.12, 0);
  prop.name = 'snatchProp';
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.038, 8, 22),
    new THREE.MeshBasicMaterial({ color: 0xffe04a })
  );
  ring.position.set(-sideSign * 1.18, 1.12, 0);
  ring.name = 'snatchRing';

  // 5b. Dedicated Shahi Gudda display kite for opening heist!
  let heistKite = null;
  if (kind === 'charkhi') {
    heistKite = new THREE.Group();
    const kiteGold = mat(0xfacc15, { emissive: 0.35, roughness: 0.28 });
    const kiteBorder = mat(0xec4899, { emissive: 0.20, roughness: 0.35 });
    const ribM = mat(0x78350f, { roughness: 0.6 });
    part(heistKite, rbox(0.56, 0.56, 0.025, 0.01), kiteGold, { rz: Math.PI / 4 });
    part(heistKite, rbox(0.62, 0.055, 0.032, 0.01), kiteBorder, { y: 0.20, rz: Math.PI / 4 });
    part(heistKite, rbox(0.055, 0.62, 0.032, 0.01), kiteBorder, { y: -0.20, rz: Math.PI / 4 });
    part(heistKite, cyl(0.014, 0.014, 0.72, 6), ribM, { z: 0.02 });
    part(heistKite, cyl(0.014, 0.014, 0.72, 6), ribM, { z: 0.02, rz: Math.PI / 2 });
    part(heistKite, rbox(0.08, 0.36, 0.016, 0.005), mat(0xef4444, { emissive: 0.15 }), { x: -0.08, y: -0.52, rz: 0.14 });
    part(heistKite, rbox(0.08, 0.36, 0.016, 0.005), mat(0x38bdf8, { emissive: 0.15 }), { x: 0.08, y: -0.52, rz: -0.14 });
    heistKite.position.set(-sideSign * 0.72, y0 + 1.24, -0.28);
    heistKite.rotation.set(-0.18, sideSign < 0 ? 0.52 : -0.52, 0.06);
    heistKite.name = 'heistKite';
    g.add(heistKite);
  }

  // 6. Sculpted Animated Shop Owner standing flush on ground beside counter + tailored apron
  const vendor = buildLahoreNPC(th.npc);
  const vBody = vendor.getObjectByName('npcBody');
  if (vBody) {
    part(vBody, rbox(0.39, 0.52, 0.26, 0.04), mat(0xffffff, { roughness: 0.64 }), { y: 0.94, z: 0.03 });
  }
  vendor.position.set(-sideSign * 0.96, 0, -0.92);
  vendor.rotation.y = sideSign < 0 ? Math.PI * 0.78 : -Math.PI * 0.78;
  vendor.name = 'rerhiVendor';

  g.add(prop, ring, vendor);
  g.userData = { prop, ring, vendor, heistKite };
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
  const potMat = mat(0xb4532a, { roughness: 0.72 });
  const rimMat = mat(0x9a3c19, { roughness: 0.68 });
  const soilMat = mat(0x3e2723, { roughness: 0.95 });
  const leafDark = mat(0x15803d, { roughness: 0.78 });
  const leafBright = mat(0x22c55e, { roughness: 0.74 });

  part(g, cyl(0.42, 0.28, 0.58, 14), potMat, { y: 0.29 });
  part(g, cyl(0.46, 0.44, 0.10, 14), rimMat, { y: 0.57 });
  part(g, cyl(0.38, 0.38, 0.04, 12), soilMat, { y: 0.58 });
  part(g, sph(0.36, 10), leafDark, { y: 0.80 });
  part(g, sph(0.26, 9), leafBright, { x: -0.18, y: 0.94, z: 0.12 });
  part(g, sph(0.24, 9), leafBright, { x: 0.18, y: 0.90, z: -0.10 });
  part(g, sph(0.22, 9), leafDark, { x: 0.02, y: 1.06, z: 0.04 });
  return compactStaticGroup(g);
}

/** Iconic Pakistani Honda CD-70 motorcycle — rubber tires flush on y = 0 */
export function buildCD70Bike(tankHex = 0xdc2626) {
  const g = new THREE.Group();
  const y0 = 0; // Track.js places bikes on 0.22 sidewalks
  const tyreM = mat(0x18181b, { roughness: 0.9 });
  const chromeM = mat(0xd4d4d8, { roughness: 0.22, metalness: 0.85 });
  const tankM = mat(tankHex, { roughness: 0.32, metalness: 0.35 });
  const seatM = mat(0x1f2937, { roughness: 0.85 });
  const lampM = mat(0xfff3c4, { emissive: 1.4 });

  for (const z of [-0.62, 0.62]) {
    part(g, torus(0.30, 0.06, 12), tyreM, { y: y0 + 0.35, z, ry: Math.PI / 2 });
    part(g, cyl(0.12, 0.12, 0.12, 8), chromeM, { y: y0 + 0.35, z, rz: Math.PI / 2 });
  }
  part(g, rbox(0.24, 0.34, 0.56, 0.05), chromeM, { y: y0 + 0.42, z: 0.02 });
  part(g, cyl(0.055, 0.065, 1.05, 8), chromeM, { x: 0.16, y: y0 + 0.34, z: 0.22, rx: Math.PI / 2 });
  part(g, rbox(0.28, 0.24, 0.54, 0.08), tankM, { y: y0 + 0.74, z: -0.22 });
  part(g, rbox(0.26, 0.14, 0.68, 0.05), seatM, { y: y0 + 0.70, z: 0.34 });
  part(g, cyl(0.035, 0.035, 0.68, 6), chromeM, { y: y0 + 0.66, z: -0.52, rx: 0.28 });
  part(g, cyl(0.025, 0.025, 0.62, 6), chromeM, { y: y0 + 0.96, z: -0.44, rz: Math.PI / 2 });
  part(g, sph(0.11, 8), lampM, { y: y0 + 0.84, z: -0.64 });

  g.rotation.z = 0.08;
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
  buildLahoreNPC,
  cloneCrowdProp,
  buildRerhiStall,
  buildFoodStreetTable,
  buildChaiBench,
  buildStreetPlanter,
  buildCD70Bike,
  buildGaliAlley
};
