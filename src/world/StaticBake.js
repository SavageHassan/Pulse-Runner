import * as THREE from 'three';
import { surfaceDetail, glassRooms, pbrParts, ROOM } from './SurfaceDetail.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Collapse a static prop into a few meshes: one matte, one glass, and one per
 * material that has to stay itself (textured, transparent or a real light).
 *
 * Shading that would otherwise need textures or lights is baked into vertex
 * colours here: walls darken toward the pavement, and each window pane fades
 * from sky reflection at the top to a dark interior, with a few lit rooms.
 */
const _col = new THREE.Color();
const _sky = new THREE.Color(0xa9d3ee);
const _lit = new THREE.Color(0xffd58a);

let matte = null;
let glass = null;
let painted = null;
let lights = null;
function sharedMats() {
  if (!matte) {
    matte = surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0 }));
    glass = glassRooms(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.35, envMapIntensity: 1.1 }));
  }
  return { matte, glass };
}

/** Repeatable 0..1 value from a position, so a building looks the same every time it is built. */
export function hash3(x, y, z) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function bakeColors(geo, base, isGlass) {
  const p = geo.getAttribute('position');
  const cols = new Float32Array(p.count * 3);
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const h = Math.max(0.01, max.y - min.y);
  // Shop bays and curtain walls are not single rooms, so only pane-sized glass lights up.
  const pane = h < 2 && max.x - min.x < 2.2 && max.z - min.z < 2.2;
  const chance = hash3(min.x, min.y, min.z);
  const lit = pane && chance > 0.80;
  const room = !isGlass ? 0 : lit ? ROOM.lit : !pane ? ROOM.curtain : chance > 0.42 ? ROOM.night : 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    _col.copy(base);
    if (isGlass) {
      const t = (y - min.y) / h;
      if (lit) _col.lerp(_lit, 0.55 + 0.35 * t);
      else _col.multiplyScalar(0.62 + 0.38 * t).lerp(_sky, 0.10 + 0.42 * t * t);
    } else {
      _col.multiplyScalar(0.70 + 0.30 * THREE.MathUtils.smoothstep(y, 0, 3.2));
    }
    _col.r += room;
    _col.toArray(cols, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

/** Merged lamps share one material: make each glow in its own vertex colour, not white. */
export function glowOwnColor(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;');
  };
  return mat;
}

/**
 * Merge the meshes under `root` that already share a material, leaving everything
 * else alone. For props whose exact materials matter; animated parts must not be
 * under `root` yet.
 */
export function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || Array.isArray(o.material)) return;
    const key = [o.material.uuid, o.castShadow, !!o.userData.noOutline, Object.keys(o.geometry.attributes).sort()].join();
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(o);
  });
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const geos = list.map((o) => (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone())
      .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
    const m = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(geos, false), list[0].material);
    m.castShadow = list[0].castShadow;
    m.receiveShadow = list[0].receiveShadow;
    Object.assign(m.userData, list[0].userData);
    for (const o of list) o.removeFromParent();
    for (const g of geos) g.dispose();
    root.add(m);
  }
  return root;
}

/** `keep` lists materials that change at runtime and so must survive as themselves; `smooth` is painted metal, without brick or plaster. */
export function bakeStatic(root, { singleMesh = false, shadow = false, keep = [], smooth = false } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const buckets = new Map();
  const push = (mat, geo) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(geo); };
  const mats = sharedMats();
  const body = !smooth ? mats.matte : (painted ||= pbrParts(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 })));

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.material) return;
    const m = obj.material;
    const geo = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    geo.applyMatrix4(rel.multiplyMatrices(inv, obj.matrixWorld));
    const own = keep.includes(m) || m.map || m.transparent;
    const lamp = !own && (m.emissiveIntensity || 0) > 0.4 && m.emissive?.getHex();
    const allowed = own ? ['position', 'normal', 'uv'] : ['position', 'normal', 'color', 'aPbr'];
    for (const k of Object.keys(geo.attributes)) if (!allowed.includes(k)) geo.deleteAttribute(k);
    if (own) { push(m, geo); return; }
    if (lamp) {
      geo.deleteAttribute('aPbr');   // every lamp of a prop in one draw, each with its own colour and strength
      const n = geo.attributes.position.count, cols = new Float32Array(n * 3);
      _col.copy(m.emissive).multiplyScalar(m.emissiveIntensity);
      for (let i = 0; i < n; i++) _col.toArray(cols, i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      push(lights ||= glowOwnColor(new THREE.MeshStandardMaterial({ color: 0x3a3a3a, emissive: 0xffffff, vertexColors: true, roughness: 0.4 })), geo);
      return;
    }
    const isGlass = (m.metalness || 0) >= 0.2 && (m.roughness ?? 1) < 0.3;
    if (!m.vertexColors) bakeColors(geo, m.color, isGlass);
    const pane = isGlass && !singleMesh && !smooth;
    if (pane) geo.deleteAttribute('aPbr');
    else if (!geo.attributes.aPbr) {   // already there on something baked before
      const look = new Float32Array(geo.attributes.position.count * 2);
      for (let i = 0; i < look.length; i += 2) { look[i] = Math.max(0.05, m.roughness ?? 0.86); look[i + 1] = m.metalness ?? 0; }
      geo.setAttribute('aPbr', new THREE.BufferAttribute(look, 2));
    }
    push(pane ? mats.glass : body, geo);
  });

  root.clear();
  for (const [mat, geos] of buckets) {
    const mesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(geos, false), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    root.add(mesh);
    for (const g of geos) g.dispose();
  }
  return root;
}
