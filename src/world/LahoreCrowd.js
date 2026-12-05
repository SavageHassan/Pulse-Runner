import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { BAKED_WOMAN_GLB_B64 } from './BakedCrowdGlb.js';
import { BAKED_PLAYER_GLB_B64 } from './BakedPlayerGlb.js';

const _crowdTemplates = { man: null, woman: null };
const _pendingBystanders = [];

const _crowdListeners = [];
const _pendingPlaceholders = [];
function _flushPlaceholders() {
  if (!_crowdTemplates.man && !_crowdTemplates.woman) return;
  while (_pendingPlaceholders.length) {
    const g = _pendingPlaceholders.pop();
    const role = g.userData?.npcRole || 'chaiwala';
    const s = NPC_STYLES[role] || NPC_STYLES.chaiwala;
    const real = _makeRealBystander(role, s);
    if (!real) continue;
    while (g.children.length) g.remove(g.children[0]);
    real.scale.multiplyScalar(s.scale || 1.0);
    g.add(real);
  }
}
export function onCrowdModelsReady(fn) { if (_crowdTemplates.man || _crowdTemplates.woman) fn(); _crowdListeners.push(fn); }
let _crowdPreloadStarted = false;

function _b64ToBuf(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

export function preloadCrowdModels() {
  if (_crowdPreloadStarted) return;
  _crowdPreloadStarted = true;
  const loader = new GLTFLoader();
  const parseOne = (key, b64) => {
    if (!b64) return;
    try {
      loader.parse(_b64ToBuf(b64), '', (gltf) => {
        if (!gltf?.scene) return;
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const h = box.max.y - box.min.y;
        if (h > 0.1 && Number.isFinite(h)) root.scale.multiplyScalar(1.62 / h);
        root.updateMatrixWorld(true);
        const box2 = new THREE.Box3().setFromObject(root);
        root.position.y -= box2.min.y;
        _crowdTemplates[key] = root;
        // Immediately upgrade every fallback bystander already spawned on the sidewalks to the real 3D Poly Pizza model!
        for (let i = _pendingBystanders.length - 1; i >= 0; i--) {
          const item = _pendingBystanders[i];
          const mesh = _makeRealBystander(item.role, item.style);
          if (mesh && item.group) {
            while (item.group.children.length) item.group.remove(item.group.children[0]);
            mesh.scale.multiplyScalar(item.style.scale || 1.0);
            item.group.add(mesh);
            _pendingBystanders.splice(i, 1);
          }
        }
        
        _flushPlaceholders();
        for (const fn of _crowdListeners) { try { fn(); } catch {} }
      }, () => {});
    } catch {}
  };
  parseOne('woman', BAKED_WOMAN_GLB_B64);
  parseOne('man', BAKED_PLAYER_GLB_B64);
}
preloadCrowdModels();

function _makeRealBystander(styleKey, style) {
  const isWoman = styleKey === 'shopper0' || styleKey === 'shopper1';
  const tpl = isWoman ? (_crowdTemplates.woman || _crowdTemplates.man) : (_crowdTemplates.man || _crowdTemplates.woman);
  if (!tpl) return null;
  const out = new THREE.Group();
  tpl.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(tpl.matrixWorld).invert();
  tpl.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const clonedMats = mats.map((m) => {
      if (!m || !m.clone) return m;
      const cm = m.clone();
      const nm = (cm.name || '').toLowerCase();
      if (nm.includes('purple') || nm.includes('shirt') || nm.includes('top') || nm.includes('dress') || nm.includes('sweater') || nm.includes('jacket')) {
        cm.color?.setHex(style.kurta);
      } else if (nm.includes('lightblue') || nm.includes('pants') || nm.includes('legs') || nm.includes('jeans') || nm.includes('skirt')) {
        cm.color?.setHex(style.shalwar);
      } else if (nm.includes('skin')) {
        cm.color?.setHex(style.skin);
      } else if (nm.includes('hair')) {
        cm.color?.setHex(style.hair);
      }
      return cm;
    });
    // Convert SkinnedMesh -> pure static THREE.Mesh so Track.js Object3D.clone(true) NEVER teleports meshes to (0,0,0)!
    const mesh = new THREE.Mesh(o.geometry, Array.isArray(o.material) ? clonedMats : clonedMats[0]);
    const rel = new THREE.Matrix4().multiplyMatrices(invRoot, o.matrixWorld);
    mesh.applyMatrix4(rel);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    out.add(mesh);
  });
  return out;
}


/**
 * Pooled Animated Side-Standing Lahori Characters & Street Micro-Stories.
 *
 * Strictly positioned on the brick sidewalks (outside the 3 playable lanes) so
 * they bring Lahore's streets to life without ever obscuring obstacle reading.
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
function cyl(rt, rb, h, seg = 8) {
  const k = `cy_${rt}_${rb}_${h}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.CylinderGeometry(rt, rb, h, seg));
  return geoCache.get(k);
}
function sph(r, seg = 10) {
  const k = `sp_${r}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)));
  return geoCache.get(k);
}
function torus(r, tube, seg = 12) {
  const k = `tr_${r}_${tube}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.TorusGeometry(r, tube, 6, seg));
  return geoCache.get(k);
}

function mat(hex, { roughness = 0.72, metalness = 0.05, emissive = 0 } = {}) {
  const k = `${hex}_${roughness}_${metalness}_${emissive}`;
  if (!matCache.has(k)) {
    matCache.set(k, new THREE.MeshStandardMaterial({
      color: hex, roughness, metalness,
      emissive: emissive ? hex : 0x000000,
      emissiveIntensity: emissive
    }));
  }
  return matCache.get(k);
}

function part(parent, geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

const NPC_STYLES = {
  chaiwala: { kurta: 0xf4ead5, shalwar: 0xe6dcc5, vest: 0x6b3f23, scarf: 0xd97706, skin: 0xd99b72, hair: 0x1e1815, scale: 1.0, cap: 0xf8fafc },
  uncle:    { kurta: 0xdbeafe, shalwar: 0xf1f5f9, vest: 0x1e293b, scarf: 0xb45309, skin: 0xd2946b, hair: 0x475569, scale: 1.04, mustache: true },
  shopper0: { kurta: 0xe11d48, shalwar: 0xfdf2f8, vest: null,     scarf: 0xfacc15, skin: 0xe4aa82, hair: 0x1c1512, scale: 0.96, dupatta: true },
  shopper1: { kurta: 0x0d9488, shalwar: 0xf0fdfa, vest: null,     scarf: 0xf43f5e, skin: 0xdda077, hair: 0x1e1612, scale: 0.97, dupatta: true },
  shopper2: { kurta: 0x7c3aed, shalwar: 0xf5f3ff, vest: 0xf59e0b, scarf: 0x22d3ee, skin: 0xd89c74, hair: 0x1b1512, scale: 1.0 },
  kid:      { kurta: 0xf59e0b, shalwar: 0x1e3a8a, vest: null,     scarf: 0xef4444, skin: 0xe4ab84, hair: 0x1a1410, scale: 0.72 }
};

/**
 * Build a stylized, expressive Lahori sidewalk NPC with animated head & waving arm.
 */
export function buildLahoreNPC(role = 'shopper0') {
  const _s = NPC_STYLES[role] || NPC_STYLES.chaiwala;
  const _realMesh = _makeRealBystander(role, _s);
  if (_realMesh) {
    const g = new THREE.Group();
    _realMesh.scale.multiplyScalar(_s.scale || 1.0);
    g.add(_realMesh);
    g.userData.isCrowd = true;
    g.userData.phase = Math.random() * Math.PI * 2;
    g.userData.styleKey = role;
    return g;
  }

  const st = NPC_STYLES[role] || NPC_STYLES.shopper0;
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'npcBody';
  g.add(body);

  const skinM = mat(st.skin);
  const kurtaM = mat(st.kurta);
  const shalwarM = mat(st.shalwar);
  const hairM = mat(st.hair, { roughness: 0.65 });
  const shoeM = mat(0x27272a, { roughness: 0.85 });

  // Legs (Shalwar) + shoes
  for (const sx of [-0.11, 0.11]) {
    part(body, rbox(0.16, 0.68, 0.17, 0.05), shalwarM, { x: sx, y: 0.36 });
    part(body, rbox(0.15, 0.10, 0.24, 0.04), shoeM, { x: sx, y: 0.05, z: 0.04 });
  }

  // Long Kameez / Kurta tunic
  part(body, rbox(0.42, 0.74, 0.26, 0.08), kurtaM, { y: 0.94 });

  // Waistcoat (for chaiwala / uncle) or draped Dupatta/Shawl
  if (st.vest) {
    part(body, rbox(0.44, 0.44, 0.28, 0.06), mat(st.vest), { y: 1.07 });
  }
  if (st.scarf) {
    const scM = mat(st.scarf, { roughness: 0.6 });
    part(body, rbox(0.46, 0.10, 0.30, 0.04), scM, { y: 1.28 });
    if (st.dupatta) {
      part(body, rbox(0.14, 0.52, 0.06, 0.02), scM, { x: 0.16, y: 1.02, z: -0.16, rz: -0.08 });
    }
  }

  // Head group (turns toward player as they sprint past!)
  const head = new THREE.Group();
  head.name = 'npcHead';
  head.position.set(0, 1.48, 0);
  body.add(head);
  part(head, sph(0.155, 10), skinM, { y: 0.02 });
  // Hair cap
  part(head, sph(0.16, 10), hairM, { y: 0.06, z: -0.02 });
  // Eyes
  part(head, sph(0.022, 6), mat(0x18181b), { x: -0.055, y: 0.03, z: 0.135 });
  part(head, sph(0.022, 6), mat(0x18181b), { x: 0.055, y: 0.03, z: 0.135 });

  if (st.cap) {
    part(head, cyl(0.15, 0.155, 0.12, 10), mat(st.cap), { y: 0.13 });
  }
  if (st.mustache) {
    part(head, rbox(0.12, 0.028, 0.03, 0.01), hairM, { y: -0.03, z: 0.15 });
  }

  // Left arm (relaxed) + Right arm pivot (waves/cheers when player passes!)
  part(body, rbox(0.12, 0.48, 0.12, 0.05), kurtaM, { x: -0.27, y: 1.02, rz: 0.12 });
  part(body, sph(0.055, 7), skinM, { x: -0.30, y: 0.76 });

  const armR = new THREE.Group();
  armR.name = 'npcArmR';
  armR.position.set(0.26, 1.24, 0);
  body.add(armR);
  part(armR, rbox(0.12, 0.46, 0.12, 0.05), kurtaM, { y: -0.22 });
  part(armR, sph(0.055, 7), skinM, { y: -0.46 });

  // Ground contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 12),
    new THREE.MeshBasicMaterial({ color: 0x140d08, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.23;
  g.add(shadow);

  body.position.y = 0.22; // stands cleanly on top of the brick sidewalk!
  g.scale.setScalar(st.scale);
  g.userData = { isCrowd: true, phase: Math.random() * Math.PI * 2, baseY: 0.22 };
  _pendingBystanders.push({ group: g, role, style: _s });
  return g;
}

/**
 * Authentic Food Street outdoor chai table + 2 seated diners + glowing lantern.
 */
export function buildFoodStreetTable() {
  const g = new THREE.Group();
  // Lahore Food Street wooden table + glowing brass lantern + steaming chai cups (zero boxy diners!)
  part(g, rbox(1.15, 0.08, 0.72, 0.02), mat(0x7c4a26, { roughness: 0.75 }), { y: 0.74 });
  for (const sx of [-0.48, 0.48]) {
    for (const sz of [-0.28, 0.28]) {
      part(g, cyl(0.03, 0.03, 0.72, 6), mat(0x523118), { x: sx, y: 0.36, z: sz });
    }
  }
  part(g, cyl(0.11, 0.14, 0.26, 8), mat(0xffc83d, { roughness: 0.25, metalness: 0.7 }), { x: -0.22, y: 0.91 });
  part(g, cyl(0.045, 0.035, 0.11, 8), mat(0xfef3c7), { x: 0.16, y: 0.84, z: 0.1 });
  part(g, cyl(0.045, 0.035, 0.11, 8), mat(0xfef3c7), { x: 0.28, y: 0.84, z: -0.1 });
  part(g, sph(0.09, 8), mat(0xffe066, { emissive: 0.9 }), { x: 0, y: 0.92 });
  return g;
}

export function buildCD70Bike(tankHex = 0xdc2626) {
  const g = new THREE.Group();
  const y0 = 0.22; // parked cleanly on sidewalk edge
  const tyreM = mat(0x18181b, { roughness: 0.9 });
  const chromeM = mat(0xd4d4d8, { roughness: 0.22, metalness: 0.85 });
  const tankM = mat(tankHex, { roughness: 0.32, metalness: 0.35 });
  const seatM = mat(0x1f2937, { roughness: 0.85 });
  const lampM = mat(0xfff3c4, { emissive: 1.4 });

  // Front & rear tyres + chrome rims
  for (const z of [-0.62, 0.62]) {
    part(g, torus(0.30, 0.06, 12), tyreM, { y: y0 + 0.32, z, ry: Math.PI / 2 });
    part(g, cyl(0.12, 0.12, 0.12, 8), chromeM, { y: y0 + 0.32, z, rz: Math.PI / 2 });
  }
  // Frame, engine block & shiny chrome exhaust pipe
  part(g, rbox(0.24, 0.34, 0.56, 0.05), chromeM, { y: y0 + 0.42, z: 0.02 });
  part(g, cyl(0.055, 0.065, 1.05, 8), chromeM, { x: 0.16, y: y0 + 0.34, z: 0.22, rx: Math.PI / 2 });
  // Signature CD-70 fuel tank + long black seat
  part(g, rbox(0.28, 0.24, 0.54, 0.08), tankM, { y: y0 + 0.74, z: -0.22 });
  part(g, rbox(0.26, 0.14, 0.68, 0.05), seatM, { y: y0 + 0.70, z: 0.34 });
  // Front forks, handlebars & round headlamp
  part(g, cyl(0.035, 0.035, 0.68, 6), chromeM, { y: y0 + 0.66, z: -0.52, rx: 0.28 });
  part(g, cyl(0.025, 0.025, 0.62, 6), chromeM, { y: y0 + 0.96, z: -0.44, rz: Math.PI / 2 });
  part(g, sph(0.11, 8), lampM, { y: y0 + 0.84, z: -0.64 });

  g.rotation.z = 0.08; // resting casually on its side kickstand!
  return g;
}

/**
 * Recessed dark arched Androon Lahore Gali (side alleyway) connecting adjacent havelis.
 */
export function buildGaliAlley() {
  const g = new THREE.Group();
  const darkWall = mat(0x3a2218, { roughness: 0.9 });
  const sandstone = mat(0xc46d42, { roughness: 0.78 });
  const wood = mat(0x4a2614, { roughness: 0.78 });
  const lamp = mat(0xffd470, { emissive: 2.0 });

  // Deep shadow recess so the alley feels like it continues into the Walled City
  part(g, rbox(3.4, 7.2, 2.2, 0.02), darkWall, { y: 3.6, z: -1.4 });
  // Connecting upper arched bridge & wooden balcony over the alley entrance
  part(g, rbox(3.8, 2.6, 2.6, 0.04), sandstone, { y: 5.9, z: 0.4 });
  part(g, rbox(3.0, 1.3, 0.7, 0.04), wood, { y: 6.1, z: 1.85 });
  // Warm hanging lantern inside the alley mouth
  part(g, sph(0.16, 8), lamp, { y: 4.1, z: 0.9 });
  return g;
}

export const LAHORE_CROWD = {
  buildLahoreNPC,
  buildFoodStreetTable,
  buildCD70Bike,
  buildGaliAlley
};
