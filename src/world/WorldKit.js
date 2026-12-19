import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './Materials.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { buildParkedVehicle, VEHICLE_TYPES } from './RailKit.js';

/**
 * Modular Harborline construction kit.
 *
 * Every builder returns a THREE.Object3D made only of engine-native geometry,
 * so nothing is downloaded and nothing can be a missing reference. Geometry is
 * cached and shared; builders are called by the segment pool, not per frame.
 *
 * Silhouette rules used throughout:
 *   lane blocker  = tall solid mass, dark warm body + black/amber hazard chevrons
 *   low barrier   = knee-height slab with a bright amber cap  -> jump
 *   overhead bar  = horizontal beam at head height with lamps -> slide
 *   gap           = missing deck with amber edge markers      -> jump
 *   moving hazard = tram body with flashing amber lamps       -> change lane
 */
const geoCache = new Map();

/**
 * Every prop box is bevelled. A 2-3 mm rounded edge is the single cheapest
 * thing that stops primitive geometry reading as programmer art: it catches a
 * highlight along every silhouette instead of dying into a hard facet.
 */
function box(w, h, d, radius) {
  const r = radius ?? Math.min(0.055, Math.min(w, h, d) * 0.26);
  const k = `b${w},${h},${d},${r.toFixed(3)}`;
  if (!geoCache.has(k)) {
    geoCache.set(k, r > 0.004
      ? new RoundedBoxGeometry(w, h, d, 2, r)
      : new THREE.BoxGeometry(w, h, d));
  }
  return geoCache.get(k);
}
function cyl(rt, rb, h, seg = 10) {
  const k = `c${rt},${rb},${h},${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.CylinderGeometry(rt, rb, h, seg));
  return geoCache.get(k);
}
function plane(w, h) {
  const k = `p${w},${h}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.PlaneGeometry(w, h));
  return geoCache.get(k);
}
function sphere(r, seg = 10) {
  const k = `s${r},${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)));
  return geoCache.get(k);
}
export function disposeKitGeometry() { for (const g of geoCache.values()) g.dispose(); geoCache.clear(); }

const mesh = (geo, mat, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, receive = true } = {}) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
};

/** Hazard chevron decal strip, drawn once and shared. */
let chevronMat = null;
function chevrons() {
  if (chevronMat) return chevronMat;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 32;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1a1a1a'; ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#ffb24d';
  for (let i = -1; i < 8; i++) {
    ctx.beginPath();
    const x = i * 18;
    ctx.moveTo(x, 32); ctx.lineTo(x + 10, 32); ctx.lineTo(x + 22, 0); ctx.lineTo(x + 12, 0);
    ctx.closePath(); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1);
  chevronMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
  return chevronMat;
}

// =========================================================== obstacles =====

const flatMats = new Map();
function flatMat(hex, opts = {}) {
  const k = `${hex}_${opts.emissive || 0}_${opts.emissiveColor || 0}_${opts.roughness ?? 0.6}_${opts.metalness ?? 0.12}_${!!opts.vertexColors}`;
  if (!flatMats.has(k)) {
    flatMats.set(k, new THREE.MeshStandardMaterial({
      color: hex,
      vertexColors: !!opts.vertexColors,
      roughness: opts.roughness ?? 0.6,
      metalness: opts.metalness ?? 0.12,
      emissive: opts.emissive ? (opts.emissiveColor ?? hex) : 0x000000,
      emissiveIntensity: opts.emissive || 0
    }));
  }
  return flatMats.get(k);
}

const JUMPABLE_CARS = VEHICLE_TYPES.filter((t) => t !== 'truck' && t !== 'monsterTruck');
let blockerSeq = 0;

/**
 * Randomized Lahore traffic blockers (from the 7 requested Sketchfab vehicle classes):
 *  - 5 jumpable cars (WagonR, Gypsy, Kizashi, Mehran, Honda City 2017): jump onto roofs or clear over!
 *  - 2 tall non-jumpable trucks (Cargo Box Truck, Monster Truck): MUST dodge lanes or crash!
 */
export function buildBlocker(M, beat) {
  const g = new THREE.Group();
  const seq = blockerSeq++;
  const colorIdx = (seq * 3 + Math.floor(Math.random() * 5)) % 6;

  let vehicleType;
  if (beat === 'market') {
    // Early bazaar: mostly jumpable cars + occasional towering truck to teach both mechanics
    vehicleType = (seq % 6 === 4)
      ? (seq % 12 === 4 ? 'truck' : 'monsterTruck')
      : JUMPABLE_CARS[(seq + Math.floor(Math.random() * JUMPABLE_CARS.length)) % JUMPABLE_CARS.length];
  } else {
    vehicleType = VEHICLE_TYPES[(seq + Math.floor(Math.random() * VEHICLE_TYPES.length)) % VEHICLE_TYPES.length];
  }

  const car = buildParkedVehicle(M, vehicleType, colorIdx);
  g.add(car);
  g.userData.kind = 'blocker';
  g.userData.vehicleType = car.userData.vehicleType;
  g.userData.clearHeight = car.userData.clearHeight;
  g.userData.roofY = car.userData.roofY;
  g.userData.jumpable = car.userData.jumpable;
  g.userData.halfLength = car.userData.halfLength;
  return g;
}

export function buildLowBarrier(M, beat) {
  const g = new THREE.Group();
  g.add(mesh(box(2.08, 0.42, 0.28), chevrons(), { y: 0.50 }));
  g.add(mesh(box(2.14, 0.15, 0.36), M.hazLow, { y: 0.76 }));
  g.add(mesh(box(0.14, 0.78, 0.38), M.metalDark, { x: -0.88, y: 0.39 }));
  g.add(mesh(box(0.14, 0.78, 0.38), M.metalDark, { x: 0.88, y: 0.39 }));
  const coneMat = flatMat(0xff5e1a, { roughness: 0.4 });
  const stripeMat = flatMat(0xffffff, { roughness: 0.4 });
  for (const sx of [-0.96, 0.96]) {
    g.add(mesh(cyl(0.05, 0.19, 0.50, 10), coneMat, { x: sx, y: 0.25, z: -0.28 }));
    g.add(mesh(cyl(0.09, 0.13, 0.10, 10), stripeMat, { x: sx, y: 0.30, z: -0.28 }));
  }
  g.userData.kind = 'low';
  return g;
}

export function buildOverhead(M, beat) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const y = 1.38;
  g.add(mesh(box(2.34, 0.40, 0.34), M.hazOver, { y }));
  g.add(mesh(box(2.42, 0.12, 0.44), chevrons(), { y: y - 0.22 }));
  g.add(mesh(cyl(0.09, 0.10, 2.35, 8), flatMat(0x0f766e), { x: -1.14, y: 1.18 }));
  g.add(mesh(cyl(0.09, 0.10, 2.35, 8), flatMat(0x0f766e), { x: 1.14, y: 1.18 }));
  // Vibrant striped bazaar canopy overhead
  g.add(mesh(box(2.58, 0.10, 1.25), assets.awnings[1], { y: y + 0.72, rx: -0.16, cast: false }));
  for (const x of [-1.14, 0, 1.14]) {
    g.add(mesh(sphere(0.12, 8), M.amberLamp, { x, y: y + 0.28, z: -0.24, cast: false }));
  }
  g.userData.kind = 'over';
  return g;
}

export function buildGapEdge(M) {
  // The deck hole itself is cut by the floor builder; this is the warning frame.
  const g = new THREE.Group();
  g.add(mesh(box(2.1, 0.12, 0.18), M.hazEdge, { z: -1.1, y: 0.06, cast: false }));
  g.add(mesh(box(2.1, 0.12, 0.18), M.hazEdge, { z: 1.1, y: 0.06, cast: false }));
  g.add(mesh(box(0.16, 0.5, 0.16), M.steel, { x: -1.0, y: 0.25, z: -1.1 }));
  g.add(mesh(box(0.16, 0.5, 0.16), M.steel, { x: 1.0, y: 0.25, z: -1.1 }));
  g.add(mesh(box(2.0, 0.1, 2.0), M.slate ?? M.concreteDark, { y: -1.2, cast: false }));
  g.userData.kind = 'gap';
  return g;
}

export function buildTram(M) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.add(mesh(box(2.0, 2.0, 7.0), M.tram, { y: 1.3 }));
  body.add(mesh(box(2.06, 0.7, 6.0), M.glass, { y: 1.9, cast: false }));
  body.add(mesh(box(2.1, 0.22, 7.1), M.metalDark, { y: 0.3 }));
  body.add(mesh(sphere(0.14, 8), M.amberLamp, { y: 2.45, z: -3.4, cast: false }));
  body.add(mesh(sphere(0.14, 8), M.amberLamp, { y: 2.45, z: 3.4, cast: false }));
  body.add(mesh(box(1.4, 0.16, 0.16), M.hazEdge, { y: 0.55, z: -3.55, cast: false }));
  g.add(body);
  g.userData.kind = 'tram';
  g.userData.body = body;
  return g;
}

let _coinSideGeo = null;
let _coinFaceGeo = null;
function getCoinGeos() {
  if (!_coinSideGeo) {
    const prep = (g) => {
      const ng = g.index ? g.toNonIndexed() : g.clone();
      for (const a of Object.keys(ng.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') ng.deleteAttribute(a);
      return ng;
    };
    const body = cyl(0.16, 0.16, 0.048, 16, 1, true);
    body.rotateX(Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.16, 0.022, 6, 16);
    _coinSideGeo = BufferGeometryUtils.mergeGeometries([prep(body), prep(rim)], false);

    const f1 = new THREE.CircleGeometry(0.158, 16);
    f1.translate(0, 0, 0.025);
    const f2 = new THREE.CircleGeometry(0.158, 16);
    f2.rotateY(Math.PI);
    f2.translate(0, 0, -0.025);
    _coinFaceGeo = BufferGeometryUtils.mergeGeometries([prep(f1), prep(f2)], false);
  }
  return { sideGeo: _coinSideGeo, faceGeo: _coinFaceGeo };
}

export function buildCapsule(M) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const { sideGeo, faceGeo } = getCoinGeos();
  const coin = new THREE.Group();
  const faceMat = assets.coinFace || assets.goldCoin;
  const sideM = new THREE.Mesh(sideGeo, assets.goldCoin);
  const faceM = new THREE.Mesh(faceGeo, faceMat);
  sideM.castShadow = faceM.castShadow = false;
  coin.add(sideM, faceM);
  g.add(coin);
  g.userData.kind = 'capsule';
  g.userData.spin = [coin];
  return g;
}

// =============================================================== props =====

export function buildAwning(M, rng) {
  const g = new THREE.Group();
  const w = 2.6 + rng.next() * 1.4;
  g.add(mesh(plane(w, 1.6), rng.chance(0.5) ? M.canvasStripe : M.canvasTeal, { y: 2.6, rx: -1.0, cast: false }));
  g.add(mesh(box(0.1, 1.2, 0.1), M.metal, { x: -w / 2 + 0.1, y: 2.0 }));
  g.add(mesh(box(0.1, 1.2, 0.1), M.metal, { x: w / 2 - 0.1, y: 2.0 }));
  g.add(mesh(box(w, 0.12, 0.12), M.woodDark, { y: 3.1 }));
  return g;
}

export function buildStall(M, rng) {
  const g = new THREE.Group();
  g.add(mesh(box(2.4, 0.9, 1.2), M.woodDark, { y: 0.45 }));
  g.add(mesh(box(2.5, 0.1, 1.3), M.wood, { y: 0.95 }));
  for (let i = 0; i < 4; i++) {
    g.add(mesh(sphere(0.12 + rng.next() * 0.06, 7), rng.chance(0.5) ? M.tile : M.seaGlass,
      { x: -0.9 + i * 0.6, y: 1.08, z: (rng.next() - 0.5) * 0.4 }));
  }
  g.add(mesh(plane(2.6, 1.4), M.canvasStripe, { y: 2.2, rx: -0.9, cast: false }));
  g.add(mesh(box(0.1, 1.3, 0.1), M.metal, { x: -1.2, y: 1.6 }));
  g.add(mesh(box(0.1, 1.3, 0.1), M.metal, { x: 1.2, y: 1.6 }));
  return g;
}

export function buildCrates(M, rng) {
  const g = new THREE.Group();
  const n = 2 + Math.floor(rng.next() * 3);
  for (let i = 0; i < n; i++) {
    const s = 0.5 + rng.next() * 0.35;
    g.add(mesh(box(s, s, s), rng.chance(0.5) ? M.wood : M.woodDark,
      { x: (rng.next() - 0.5) * 0.9, y: s / 2 + (i > 1 ? s * 0.9 : 0), z: (rng.next() - 0.5) * 0.9, ry: rng.next() }));
  }
  return g;
}

export function buildBollard(M) {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.11, 0.13, 0.95, 8), chevrons(), { y: 0.48 }));
  g.add(mesh(cyl(0.14, 0.14, 0.08, 8), M.metalDark, { y: 0.95 }));
  return g;
}

export function buildBicycle(M) {
  const g = new THREE.Group();
  const wheel = new THREE.TorusGeometry(0.33, 0.035, 5, 14);
  g.add(mesh(wheel, M.rubber, { x: -0.5, y: 0.34, ry: Math.PI / 2 }));
  g.add(mesh(wheel, M.rubber, { x: 0.5, y: 0.34, ry: Math.PI / 2 }));
  g.add(mesh(box(0.95, 0.06, 0.05), M.metal, { y: 0.58, rz: 0.08 }));
  g.add(mesh(box(0.05, 0.4, 0.05), M.metal, { x: 0.45, y: 0.75 }));
  g.add(mesh(box(0.36, 0.05, 0.05), M.metalDark, { x: 0.45, y: 0.95 }));
  g.add(mesh(box(0.26, 0.08, 0.14), M.woodDark, { x: -0.4, y: 0.78 }));
  g.rotation.z = -0.06;
  return g;
}

export function buildPuddle(M, rng) {
  const s = 1.2 + rng.next() * 1.6;
  return mesh(plane(s, s * 0.7), M.water, { y: 0.012, rx: -Math.PI / 2, cast: false });
}

export function buildSandbags(M, rng) {
  const g = new THREE.Group();
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3 - r; i++) {
      g.add(mesh(box(0.6, 0.26, 0.45), r ? M.concreteDark : M.concrete,
        { x: (i - (2 - r) / 2) * 0.62, y: 0.14 + r * 0.26, rz: (rng.next() - 0.5) * 0.1 }));
    }
  }
  return g;
}

export function buildColumn(M) {
  const g = new THREE.Group();
  g.add(mesh(box(1.5, 7.5, 1.5), M.concreteDark, { y: 3.75, cast: false }));
  g.add(mesh(box(1.9, 0.4, 1.9), M.concrete, { y: 7.6, cast: false }));
  g.add(mesh(box(1.7, 0.35, 1.7), M.concrete, { y: 0.18 }));
  g.add(mesh(box(1.52, 0.5, 1.52), chevrons(), { y: 0.75 }));
  return g;
}

export function buildWarningLamp(M) {
  const g = new THREE.Group();
  g.add(mesh(box(0.1, 1.5, 0.1), M.metal, { y: 0.75 }));
  const lamp = mesh(sphere(0.13, 8), M.amberLamp, { y: 1.6, cast: false });
  g.add(lamp);
  lamp.name = 'warnLamp';
  return g;
}

export function buildCableSpan(M, width = 10, sag = 0.5) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-width / 2, 0, 0),
    new THREE.Vector3(0, -sag, 0),
    new THREE.Vector3(width / 2, 0, 0)
  ]);
  const geo = new THREE.TubeGeometry(curve, 10, 0.028, 5, false);
  return mesh(geo, M.metalDark, { cast: false, receive: false });
}

export function buildShopfront(M, rng, h = 6.8) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const w = 4.0 + rng.next() * 1.8;
  const facadeMat = assets.facades[Math.floor(rng.next() * assets.facades.length)];
  const trimMat = flatMat(0x7a341d, { roughness: 0.7 });
  const woodMat = flatMat(0x522a16, { roughness: 0.72 });
  const marbleMat = flatMat(0xfdf6e9, { roughness: 0.45 });

  // Main multi-story Mughal Haveli building with painted arched-window facade!
  g.add(mesh(box(w, h, 3.6), facadeMat, { y: h / 2, cast: false }));
  // Ornate Mughal cornice & rooftop parapet
  g.add(mesh(box(w + 0.32, 0.38, 3.8), trimMat, { y: h + 0.19, cast: false }));

  // Sculpted rooftop Mughal dome (Chhatri) on alternating buildings!
  if (rng.chance(0.55)) {
    g.add(mesh(cyl(0.95, 1.05, 0.55, 10), trimMat, { y: h + 0.65, z: 0.6, cast: false }));
    g.add(mesh(sphere(1.05, 12), marbleMat, { y: h + 1.25, z: 0.6, cast: false }));
    g.add(mesh(cyl(0.05, 0.14, 0.7, 6), flatMat(0xffc83d, { emissive: 0.6 }), { y: h + 2.35, z: 0.6, cast: false }));
  }

  // Vibrant scalloped striped bazaar awning projecting over the sidewalk
  const awnMat = assets.awnings[Math.floor(rng.next() * assets.awnings.length)];
  g.add(mesh(box(w * 0.92, 0.12, 1.35), awnMat, { y: 2.72, z: 2.32, rx: 0.28, cast: false }));

  // Hand-painted Lahore Bazaar shop signboard ("LAHORE CHAI", "FOOD STREET", "ANARKALI", "DESI SWEETS")
  const signMat = assets.signs[Math.floor(rng.next() * assets.signs.length)];
  g.add(mesh(box(w * 0.86, 0.92, 0.18), signMat, { y: 3.45, z: 1.92, cast: false }));

  // Carved wooden Mughal Jharoka balcony overhanging the upper floor
  g.add(mesh(box(w * 0.54, 1.45, 0.68), woodMat, { y: 5.15, z: 2.02, cast: false }));
  g.add(mesh(box(w * 0.42, 0.86, 0.12), M.windows, { y: 5.18, z: 2.38, cast: false }));
  g.add(mesh(box(w * 0.64, 0.22, 0.86), trimMat, { y: 5.98, z: 2.04, cast: false }));

  // Glowing warm hanging lantern beneath awning
  g.add(mesh(sphere(0.15, 8), M.amberLamp, { x: (rng.next() - 0.5) * w * 0.45, y: 2.32, z: 2.65, cast: false }));
  return g;
}

function mergeColoredSpecs(specs, { roughness = 0.82, metalness = 0.05, emissive = 0 } = {}) {
  const geos = [];
  const tmpM = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  for (const s of specs) {
    const ng = s.geo.index ? s.geo.toNonIndexed() : s.geo.clone();
    for (const a of Object.keys(ng.attributes)) if (a !== 'position' && a !== 'normal') ng.deleteAttribute(a);
    pos.set(s.x || 0, s.y || 0, s.z || 0);
    euler.set(s.rx || 0, s.ry || 0, s.rz || 0);
    quat.setFromEuler(euler);
    scl.set(s.sx ?? 1, s.sy ?? 1, s.sz ?? 1);
    tmpM.compose(pos, quat, scl);
    ng.applyMatrix4(tmpM);
    col.setHex(s.color);
    const n = ng.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = col.r; cols[i * 3 + 1] = col.g; cols[i * 3 + 2] = col.b; }
    ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geos.push(ng);
  }
  const merged = geos.length === 1 ? geos[0] : BufferGeometryUtils.mergeGeometries(geos, false);
  const mat = flatMat(0xffffff, { vertexColors: true, roughness, metalness, emissive });
  const m = new THREE.Mesh(merged, mat);
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}

/** Lush green neem / banyan tree for Canal Road. */
export function buildCanalTree(M, rng) {
  const g = new THREE.Group();
  const h = 3.2 + rng.next() * 1.4;
  const leafColors = [0x1f7a44, 0x288c4e, 0x186637];
  const c1 = leafColors[Math.floor(rng.next() * leafColors.length)];
  g.add(mergeColoredSpecs([
    { geo: cyl(0.24, 0.38, h, 8), color: 0x5c3d28, y: h / 2 },
    { geo: sphere(1.85, 10), color: c1, y: h + 1.1 },
    { geo: sphere(1.35, 9), color: 0x34a85a, x: 1.0, y: h + 0.6, z: 0.5 },
    { geo: sphere(1.25, 9), color: c1, x: -0.95, y: h + 0.8, z: -0.45 }
  ], { roughness: 0.86, metalness: 0.04 }));
  return g;
}

/** Iconic yellow-and-green Lahore Canal Road pedestrian footbridge arching over the street. */
export function buildFootbridge(M) {
  const g = new THREE.Group();
  const green = flatMat(0x15803d, { roughness: 0.5, metalness: 0.25 });
  const gold = flatMat(0xfacc15, { roughness: 0.4, metalness: 0.25 });
  const span = 14.5;
  // Side support piers
  for (const sx of [-1, 1]) {
    g.add(mesh(box(0.95, 5.8, 1.3), green, { x: sx * (span / 2), y: 2.9, cast: false }));
    g.add(mesh(box(1.15, 0.45, 1.45), gold, { x: sx * (span / 2), y: 5.5, cast: false }));
  }
  // Overhead walkway deck & bright yellow-green steel truss railing
  g.add(mesh(box(span + 1.2, 0.42, 2.2), green, { y: 5.55, cast: false }));
  g.add(mesh(box(span + 1.2, 0.22, 2.3), gold, { y: 5.95, cast: false }));
  g.add(mesh(box(span + 1.2, 0.16, 2.25), green, { y: 6.85, cast: false }));
  // Glowing bridge lights
  for (const x of [-4, 0, 4]) {
    g.add(mesh(sphere(0.16, 8), M.amberLamp, { x, y: 5.25, z: -1.1, cast: false }));
  }
  return g;
}

/** Modern glowing neon café building for Gulberg / MM Alam Night Strip. */
export function buildNeonCafe(M, rng) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const w = 4.6 + rng.next() * 1.8;
  const h = 7.6 + rng.next() * 2.4;
  const cafeMat = assets.neonCafes[Math.floor(rng.next() * assets.neonCafes.length)];
  g.add(mesh(box(w, h, 3.8), cafeMat, { y: h / 2, cast: false }));
  const neonPalette = [0xf43f5e, 0x22d3ee, 0xfbbf24, 0xa855f7];
  const neonMat = flatMat(neonPalette[Math.floor(rng.next() * neonPalette.length)], { emissive: 2.4, roughness: 0.2 });
  g.add(mesh(box(w + 0.2, 0.22, 4.0), neonMat, { y: h + 0.11, cast: false }));
  return g;
}

/** Stylish roadside palm tree for Gulberg / Liberty boulevards with arched tapered fronds (merged into 1 mesh). */
export function buildPalmTree(M, rng) {
  const g = new THREE.Group();
  const h = 5.0 + rng.next() * 1.4;
  const segs = 5;
  const segH = h / segs;
  const bend = (rng.next() - 0.5) * 0.25;
  const specs = [];
  for (let s = 0; s < segs; s++) {
    const t0 = s / segs;
    const t1 = (s + 1) / segs;
    const rBot = 0.29 - t0 * 0.12;
    const rTop = 0.29 - t1 * 0.12;
    const ox = Math.sin(t0 * Math.PI * 0.6) * bend;
    specs.push({ geo: cyl(rTop, rBot, segH + 0.05, 8), color: s % 2 === 0 ? 0x78553a : 0x5c3e28, x: ox, y: (s + 0.5) * segH, rz: bend * 0.06 });
  }
  const crownX = Math.sin(Math.PI * 0.6) * bend;
  for (let c = 0; c < 4; c++) {
    const ca = (c / 4) * Math.PI * 2;
    specs.push({ geo: sphere(0.14, 7), color: 0x4a2e16, x: crownX + Math.cos(ca) * 0.18, y: h - 0.12, z: Math.sin(ca) * 0.18 });
  }
  const tiers = [
    { count: 6, pitch: 0.25, scale: 1.05, yOff: 0.06, col: 0x1f8a52 },
    { count: 4, pitch: -0.22, scale: 0.82, yOff: 0.24, col: 0x2ea362 }
  ];
  const mPivot = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();
  const mFinal = new THREE.Matrix4();
  const vPos = new THREE.Vector3();
  const qRot = new THREE.Quaternion();
  const eRot = new THREE.Euler();
  const vScl = new THREE.Vector3(1, 1, 1);
  const frondBucket = [];
  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const a = (i / tier.count) * Math.PI * 2 + (tier.yOff * 2.1);
      eRot.set(tier.pitch, a, 0, 'YXZ');
      qRot.setFromEuler(eRot);
      vPos.set(crownX, h + tier.yOff, 0);
      mPivot.compose(vPos, qRot, vScl);
      const frParts = [
        { geo: box(0.32 * tier.scale, 0.06, 0.82 * tier.scale, 0.02), z: 0.44 * tier.scale, rx: -0.14, col: tier.col },
        { geo: box(0.24 * tier.scale, 0.05, 0.82 * tier.scale, 0.02), y: -0.12 * tier.scale, z: 1.15 * tier.scale, rx: 0.28, col: tier.col },
        { geo: box(0.13 * tier.scale, 0.04, 0.66 * tier.scale, 0.015), y: -0.44 * tier.scale, z: 1.72 * tier.scale, rx: 0.66, col: 0x2ea362 }
      ];
      for (const fp of frParts) {
        const ng = fp.geo.index ? fp.geo.toNonIndexed() : fp.geo.clone();
        for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k);
        eRot.set(fp.rx || 0, 0, 0);
        qRot.setFromEuler(eRot);
        vPos.set(0, fp.y || 0, fp.z || 0);
        mLocal.compose(vPos, qRot, vScl);
        mFinal.multiplyMatrices(mPivot, mLocal);
        ng.applyMatrix4(mFinal);
        const col = new THREE.Color(fp.col);
        const n = ng.getAttribute('position').count;
        const cols = new Float32Array(n * 3);
        for (let vi = 0; vi < n; vi++) { cols[vi * 3] = col.r; cols[vi * 3 + 1] = col.g; cols[vi * 3 + 2] = col.b; }
        ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        frondBucket.push(ng);
      }
    }
  }
  const baseMesh = mergeColoredSpecs(specs, { roughness: 0.82, metalness: 0.04 });
  const baseGeo = baseMesh.geometry;
  const allPalmGeos = [baseGeo, ...frondBucket];
  const merged = BufferGeometryUtils.mergeGeometries(allPalmGeos, false);
  const palmMesh = new THREE.Mesh(merged, baseMesh.material);
  palmMesh.castShadow = false;
  palmMesh.receiveShadow = true;
  g.add(palmMesh);
  return g;
}

/** Iconic Badshahi Mosque silhouette for the Lahore horizon (merged into 1 mesh). */
export function buildBadshahiMosque(M) {
  const g = new THREE.Group();
  const specs = [
    { geo: box(52, 16, 22), color: 0x9f3c2d, y: 8 },
    { geo: box(18, 22, 23), color: 0x9f3c2d, y: 11 },
    { geo: sphere(9.5, 14), color: 0xf5efe6, y: 24 },
    { geo: cyl(0.35, 0.8, 5, 8), color: 0xffc83d, y: 34 }
  ];
  for (const sx of [-16, 16]) {
    specs.push({ geo: sphere(6.2, 12), color: 0xf5efe6, x: sx, y: 20 });
    specs.push({ geo: cyl(0.25, 0.6, 3.5, 8), color: 0xffc83d, x: sx, y: 27 });
  }
  for (const sx of [-32, 32]) {
    for (const sz of [-12, 12]) {
      specs.push({ geo: cyl(1.8, 2.6, 44, 10), color: 0x9f3c2d, x: sx, y: 22, z: sz });
      specs.push({ geo: sphere(2.4, 10), color: 0xf5efe6, x: sx, y: 45, z: sz });
      specs.push({ geo: cyl(0.2, 0.5, 3, 6), color: 0xffc83d, x: sx, y: 48, z: sz });
    }
  }
  g.add(mergeColoredSpecs(specs, { roughness: 0.72, metalness: 0.08 }));
  return g;
}

/** Iconic Minar-e-Pakistan tower for the Lahore skyline (merged into 2 meshes). */
export function buildMinarEPakistan(M) {
  const g = new THREE.Group();
  g.add(mergeColoredSpecs([
    { geo: cyl(9, 13, 6, 10), color: 0xc4b8a4, y: 3 },
    { geo: cyl(4.5, 8.5, 12, 10), color: 0xe5ddd0, y: 12 },
    { geo: cyl(2.2, 4.2, 38, 10), color: 0xe5ddd0, y: 37 },
    { geo: sphere(3.0, 10), color: 0xe5ddd0, y: 57 }
  ], { roughness: 0.65, metalness: 0.06 }));
  g.add(mesh(cyl(0.3, 0.8, 7, 8), flatMat(0xffd15c, { emissive: 1.5, roughness: 0.2 }), { y: 62, cast: false }));
  return g;
}

/** Colourful floating Basant Kite (Patang) with tail. */
export function buildBasantKite(M, hex = 0xff4d6d) {
  const g = new THREE.Group();
  const mat = flatMat(hex, { emissive: 0.45, roughness: 0.5 });
  const diamond = mesh(box(1.1, 1.1, 0.05), mat, { rz: Math.PI / 4, cast: false });
  const tail = mesh(box(0.14, 1.5, 0.04), flatMat(0xfacc15, { emissive: 0.35 }), { y: -1.35, cast: false });
  g.add(diamond, tail);
  g.userData.wings = [diamond, tail];
  return g;
}

export function buildMidBuilding(M, rng) {
  const g = new THREE.Group();
  const h = 7 + rng.next() * 16;
  const w = 5 + rng.next() * 7;
  const body = M.building[Math.floor(rng.next() * M.building.length)];
  g.add(mesh(box(w, h, 6 + rng.next() * 5), body, { y: h / 2, cast: false }));
  g.add(mesh(box(w + 0.4, 0.5, 6.6), M.tile, { y: h + 0.25, cast: false }));
  // A full-height lit window panel on the street-facing side, plus a setback
  // tower on some blocks so the skyline is not a row of equal slabs.
  const d = 3 + rng.next() * 2.5;
  g.add(mesh(box(w * 0.88, h * 0.82, 0.12), M.windows, { y: h * 0.5, z: d, cast: false }));
  if (rng.chance(0.45)) {
    const th = 3 + rng.next() * 7;
    const tw = w * (0.45 + rng.next() * 0.25);
    g.add(mesh(box(tw, th, 4), body, { x: (rng.next() - 0.5) * w * 0.3, y: h + th / 2, cast: false }));
    g.add(mesh(box(tw * 0.8, th * 0.6, 0.1), M.windows, { x: 0, y: h + th * 0.5, z: 2.05, cast: false }));
  }
  if (rng.chance(0.4)) {
    g.add(mesh(box(1.0, 1.6, 1.0), M.metal, { x: (rng.next() - 0.5) * w * 0.6, y: h + 0.9, cast: false }));
  }
  if (rng.chance(0.35)) {
    g.add(mesh(cyl(0.09, 0.09, 3.2, 6), M.metalDark, { x: (rng.next() - 0.5) * w * 0.5, y: h + 1.6, cast: false }));
  }
  return g;
}

export function buildGull(M) {
  const g = new THREE.Group();
  g.add(mesh(box(0.34, 0.12, 0.14), M.concrete, { cast: false }));
  const l = mesh(box(0.5, 0.04, 0.16), M.concrete, { x: -0.3, cast: false });
  const r = mesh(box(0.5, 0.04, 0.16), M.concrete, { x: 0.3, cast: false });
  g.add(l, r);
  g.userData.wings = [l, r];
  return g;
}

export function buildLighthouse(M) {
  const g = new THREE.Group();
  g.add(mesh(cyl(2.0, 3.0, 22, 12), M.concrete, { y: 11, cast: false }));
  g.add(mesh(cyl(2.2, 2.2, 2.0, 12), M.terracottaDark ? M.tile : M.concrete, { y: 23, cast: false }));
  const lamp = mesh(cyl(1.5, 1.5, 2.4, 10), M.amberLamp, { y: 24.4, cast: false });
  g.add(lamp);
  g.add(mesh(cyl(0.3, 1.8, 2.4, 10), M.metalDark, { y: 26.6, cast: false }));
  lamp.name = 'warnLamp';
  return g;
}

/**
 * The Surge — the thing chasing the courier.
 *
 * Hard-won shape note: a solid wall behind the runner is invisible, because
 * the chase camera sits behind the runner too — anything between them just
 * blacks out the screen. So the Surge is built from parts that occupy the
 * edges of the frame instead of the middle of it:
 *
 *   flood   a near-flat foam sheet washing forward across the road, seen at
 *           the bottom of the screen, which never occludes the way ahead
 *   crest   a translucent curling lip that arcs in from above as it closes
 *   wake    debris and spray overtaking the runner down both sides
 *
 * The result is readable at phone scale and never hides a hazard or a lane.
 */
export function buildSurgeWall(M) {
  const g = new THREE.Group();

  const foamMat = new THREE.MeshStandardMaterial({
    color: 0xe4f4ef, emissive: 0x9ad8cb, emissiveIntensity: 1.1,
    roughness: 0.4, transparent: true, opacity: 0.95, depthWrite: false
  });

  // Alpha ramp so the flood fades in from behind instead of arriving as a
  // straight-edged rectangle sliding across the road.
  const ramp = document.createElement('canvas');
  ramp.width = 4; ramp.height = 128;
  {
    const ctx = ramp.getContext('2d');
    const grd = ctx.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0.0, '#000000');   // far edge, transparent
    grd.addColorStop(0.28, '#8a8a8a');
    grd.addColorStop(0.72, '#ffffff');
    grd.addColorStop(1.0, '#ffffff');   // leading edge, solid
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 4, 128);
  }
  const rampTex = new THREE.CanvasTexture(ramp);
  rampTex.wrapS = rampTex.wrapT = THREE.ClampToEdgeWrapping;

  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x163034, roughness: 0.18, metalness: 0.5,
    transparent: true, opacity: 0.9, depthWrite: false,
    alphaMap: rampTex
  });

  // ---- flood sheet -------------------------------------------------------
  const flood = new THREE.Group();
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(30, 26, 1, 1), waterMat);
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(0, 0.07, -13);
  flood.add(sheet);
  // Broken foam at the leading lip. This is the part the player actually
  // reads as "the water is at my heels", so it is big, bright and irregular.
  //
  // It is merged into ONE mesh: as 44 separate transparent spheres it was
  // 44 draw calls of overdraw every frame and showed up directly in the soak
  // test's slow-frame count.
  const edge = new THREE.Group();
  const foamParts = [];
  const place = (geo, x, y, z) => {
    const g2 = geo.clone();
    g2.translate(x, y, z);
    foamParts.push(g2);
  };
  for (let i = 0; i < 26; i++) {
    place(sphere(0.62 + (i % 5) * 0.26, 8), -12 + i * 0.95, 0.18 + (i % 3) * 0.26, Math.sin(i * 1.9) * 0.8);
  }
  for (let i = 0; i < 18; i++) {
    place(sphere(0.4 + (i % 3) * 0.18, 7), -11 + i * 1.3, 0.1, -1.9 + Math.cos(i * 1.4) * 0.6);
  }
  const foamMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(foamParts, false), foamMat);
  foamMesh.castShadow = false;
  edge.add(foamMesh);
  flood.add(edge);
  g.add(flood);

  // ---- overhead crest ----------------------------------------------------
  const crest = new THREE.Group();
  const lip = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.4, 30, 18, 1, true, 0, Math.PI * 1.15),
    waterMat
  );
  lip.rotation.set(0, 0, Math.PI / 2);
  lip.position.set(0, 0, 0);
  crest.add(lip);
  const crestParts = [];
  for (let i = 0; i < 18; i++) {
    const g2 = sphere(0.85 + (i % 3) * 0.3, 8).clone();
    g2.translate(-13 + i * 1.55, -1.4 + Math.sin(i * 1.3) * 0.6, 2.6 + Math.cos(i * 1.7) * 0.6);
    crestParts.push(g2);
  }
  const crestFoam = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(crestParts, false), foamMat);
  crestFoam.castShadow = false;
  crest.add(crestFoam);
  const lamps = [];
  for (const x of [-8, -3, 3, 8]) {
    const l = mesh(sphere(0.26, 8), M.amberLamp, { x, y: -2.2, z: 2.2, cast: false });
    crest.add(l);
    lamps.push(l);
  }
  crest.visible = false;
  g.add(crest);

  // ---- overtaking wake ---------------------------------------------------
  const wake = new THREE.Group();
  const debris = [];
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1;
    const d = mesh(box(0.55, 0.55, 0.55), i % 3 ? M.woodDark : M.wood, {
      x: side * (4.2 + (i % 3) * 1.1), y: 0.6 + (i % 4) * 0.9, z: -4 - i * 1.4, cast: false
    });
    wake.add(d);
    debris.push({ obj: d, side, speed: 7 + (i % 5) * 3, offset: i * 1.4 });
  }
  g.add(wake);

  g.userData = { flood, sheet, edge, crest, lamps, debris, wake, foamMat, waterMat };
  return g;
}

let puGlowTex = null;
function getPowerupGlowTex() {
  if (puGlowTex) return puGlowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const cx = 64, cy = 64;
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.48)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // Subtle 4-point star flare
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4);
    const sg = ctx.createLinearGradient(-56, 0, 56, 0);
    sg.addColorStop(0, 'rgba(255,255,255,0)');
    sg.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(-56, -3, 112, 6);
  }
  ctx.restore();
  puGlowTex = new THREE.CanvasTexture(c);
  puGlowTex.colorSpace = THREE.SRGBColorSpace;
  return puGlowTex;
}

function extrudeCached(key, buildShape, opts) {
  if (!geoCache.has(key)) {
    const g = new THREE.ExtrudeGeometry(buildShape(), opts);
    g.center();
    geoCache.set(key, g);
  }
  return geoCache.get(key);
}

/**
 * Power-up pickup. Each of the 7 power-ups is a distinct multi-part sculpted
 * 3D icon with metallic/glossy PBR contrast and clean additive glow FX.
 */
export function buildPowerup(M, kind = 'magnet') {
  const g = new THREE.Group();
  const core = new THREE.Group();

  const colors = {
    magnet: 0x2dd4bf, jetpack: 0x38bdf8, sneakers: 0xa3e635,
    shield: 0x60a5fa, boost: 0xffb24d, rickshaw: 0x22c55e, cycle: 0xf43f5e, hyper: 0xa855f7, double: 0xffd400
  };
  const col = colors[kind] || 0xffd400;

  const paint = (hex, { metal = 0.25, rough = 0.28, em = 0.28, emHex = hex } = {}) =>
    new THREE.MeshStandardMaterial({
      color: hex, metalness: metal, roughness: rough,
      emissive: emHex, emissiveIntensity: em, envMapIntensity: 1.15
    });
  const chrome = (hex = 0xe2e8f0) =>
    new THREE.MeshStandardMaterial({
      color: hex, metalness: 0.88, roughness: 0.16, envMapIntensity: 1.35
    });
  const glow = (hex, intensity = 1.6, opacity = 1) => {
    const m = new THREE.MeshStandardMaterial({
      color: hex, emissive: hex, emissiveIntensity: intensity,
      roughness: 0.2, metalness: 0.1,
      transparent: opacity < 1, opacity
    });
    return m;
  };
  const fxPart = (geo, mat, opts = {}) => {
    const m = mesh(geo, mat, { cast: false, receive: false, ...opts });
    m.userData.noOutline = true;
    return m;
  };

  let flames = null;
  let tassels = null;

  if (kind === 'magnet') {
    // Sculpted Candy-Red & Brushed-Chrome Horseshoe Magnet with pulsing cyan field arcs
    const redMat = paint(0xef4444, { metal: 0.35, rough: 0.22, em: 0.32 });
    const silverMat = chrome(0xf1f5f9);
    const goldMat = chrome(0xfbbf24);

    const arch = mesh(new THREE.TorusGeometry(0.32, 0.115, 14, 24, Math.PI), redMat, { y: 0.08, cast: false });
    const legGeo = cyl(0.115, 0.115, 0.28, 14);
    const tipGeo = cyl(0.122, 0.118, 0.16, 14);
    const collarGeo = new THREE.TorusGeometry(0.12, 0.024, 8, 16);

    for (const sx of [-0.32, 0.32]) {
      core.add(mesh(legGeo, redMat, { x: sx, y: -0.06, cast: false }));
      core.add(mesh(tipGeo, silverMat, { x: sx, y: -0.28, cast: false }));
      core.add(mesh(collarGeo, goldMat, { x: sx, y: -0.19, rx: Math.PI / 2, cast: false }));
    }
    // Electric field arcs jumping between poles
    const arcMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false
    });
    core.add(fxPart(new THREE.TorusGeometry(0.24, 0.022, 8, 18, Math.PI * 0.78), arcMat, {
      y: -0.34, rz: Math.PI * 1.11
    }));
    core.add(fxPart(new THREE.TorusGeometry(0.15, 0.018, 8, 16, Math.PI * 0.72), arcMat, {
      y: -0.33, rz: Math.PI * 1.14
    }));
  } else if (kind === 'jetpack') {
    // Enchanted Sheesh Mahal Flying Carpet pickup with Hall-of-Mirrors mosaic weave, gold trim & 4 swaying corner tassels
    const assets = getLahoreAssets();
    const goldMat = chrome(0xfacc15);
    const rubyTrim = paint(0xbe123c, { metal: 0.25, rough: 0.35, em: 0.35 });
    const mirrorGemMat = glow(0x38bdf8, 1.35);

    const rug = new THREE.Group();
    const stripGeo = box(0.70, 0.042, 0.22, 0.014);
    const edgeGeo = box(0.76, 0.052, 0.055, 0.018);
    const sideRailGeo = box(0.055, 0.048, 0.96, 0.018);
    const zSlices = [-0.35, -0.175, 0, 0.175, 0.35];
    const yWave = [0.045, 0.012, -0.018, 0.018, 0.055];
    const rWave = [-0.24, -0.10, 0.04, 0.14, 0.26];
    for (let i = 0; i < zSlices.length; i++) {
      rug.add(mesh(stripGeo, assets.flyingCarpet, { y: yWave[i], z: zSlices[i], rx: rWave[i], cast: false }));
    }
    rug.add(mesh(edgeGeo, goldMat, { y: 0.06, z: -0.46, rx: -0.22, cast: false }));
    rug.add(mesh(edgeGeo, goldMat, { y: 0.07, z: 0.46, rx: 0.24, cast: false }));
    for (const sx of [-0.36, 0.36]) {
      rug.add(mesh(sideRailGeo, rubyTrim, { x: sx, y: 0.02, cast: false }));
    }
    // Luminous mirror jewel at carpet heart
    rug.add(fxPart(new THREE.OctahedronGeometry(0.085, 0), mirrorGemMat, { y: 0.055, sx: 1.0, sy: 0.45, sz: 1.0 }));

    // 4 dangling corner golden tassels
    tassels = [];
    const cordGeo = cyl(0.016, 0.028, 0.15, 8);
    const beadGeo = sphere(0.032, 8);
    for (const [tx, ty, tz] of [[-0.36, 0.04, -0.45], [0.36, 0.04, -0.45], [-0.36, 0.05, 0.45], [0.36, 0.05, 0.45]]) {
      const tp = new THREE.Group();
      tp.position.set(tx, ty, tz);
      tp.add(mesh(beadGeo, rubyTrim, { cast: false }));
      tp.add(mesh(cordGeo, goldMat, { y: -0.085, cast: false }));
      rug.add(tp);
      tassels.push(tp);
    }
    rug.rotation.set(0.32, 0.42, -0.14);
    core.add(rug);
  } else if (kind === 'sneakers') {
    // Sculpted Winged High-Top Super Sneaker
    const upperMat = paint(0x65a30d, { metal: 0.18, rough: 0.34, em: 0.28 });
    const collarMat = paint(0xa3e635, { metal: 0.2, rough: 0.3, em: 0.38 });
    const soleMat = paint(0xf8fafc, { metal: 0.1, rough: 0.28, em: 0.18 });
    const airPodMat = glow(0x22d3ee, 1.5);
    const wingMat = chrome(0xfde047);

    // Sculpted sole + cyan air-cushion heel
    core.add(mesh(box(0.32, 0.10, 0.66, 0.045), soleMat, { y: -0.18, cast: false }));
    core.add(mesh(box(0.33, 0.055, 0.22, 0.02), airPodMat, { y: -0.18, z: 0.16, cast: false }));
    // Tapered shoe body & rounded toe cap
    core.add(mesh(box(0.28, 0.20, 0.44, 0.06), upperMat, { y: -0.04, z: 0.06, cast: false }));
    core.add(mesh(sphere(0.14, 14), soleMat, { y: -0.08, z: -0.20, cast: false }));
    core.add(mesh(box(0.27, 0.12, 0.20, 0.06), upperMat, { y: -0.06, z: -0.14, cast: false }));
    // High-top ankle cuff + tongue
    core.add(mesh(cyl(0.135, 0.145, 0.24, 14), collarMat, { y: 0.14, z: 0.14, cast: false }));
    core.add(mesh(box(0.18, 0.18, 0.08, 0.03), soleMat, { y: 0.14, z: 0.02, rx: -0.22, cast: false }));

    // Swept extruded golden speed wings on both sides!
    const wingGeo = extrudeCached('pu_wing', () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.lineTo(0.34, 0.18);
      s.lineTo(0.24, 0.04);
      s.lineTo(0.32, 0.01);
      s.lineTo(0.18, -0.07);
      s.lineTo(0.24, -0.11);
      s.lineTo(0, -0.09);
      s.closePath();
      return s;
    }, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });

    for (const sx of [-1, 1]) {
      const w = mesh(wingGeo, wingMat, { x: sx * 0.18, y: 0.14, z: 0.14, ry: sx > 0 ? -0.45 : Math.PI + 0.45, rz: 0.22, cast: false });
      core.add(w);
    }
    core.rotation.y = 0.45;
  } else if (kind === 'rickshaw') {
    // Iconic Miniature Pakistani Truck-Art Auto-Rickshaw!
    const greenBody = paint(0x16a34a, { metal: 0.35, rough: 0.24, em: 0.25 });
    const goldCanopy = paint(0xfacc15, { metal: 0.3, rough: 0.28, em: 0.32 });
    const magentaTrim = paint(0xec4899, { metal: 0.25, rough: 0.28, em: 0.4 });
    const tireMat = paint(0x1e293b, { metal: 0.1, rough: 0.7, em: 0 });
    const rimMat = chrome(0xf1f5f9);
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.12, metalness: 0.4, transparent: true, opacity: 0.78 });

    // Lower chassis & front cowling
    core.add(mesh(box(0.56, 0.24, 0.76, 0.06), greenBody, { y: -0.08, cast: false }));
    core.add(mesh(box(0.38, 0.26, 0.26, 0.06), greenBody, { y: 0.04, z: -0.34, rx: -0.22, cast: false }));
    // Magenta + Gold Truck-Art side panels
    core.add(mesh(box(0.59, 0.09, 0.56, 0.02), magentaTrim, { y: -0.06, z: 0.08, cast: false }));
    core.add(mesh(box(0.58, 0.06, 0.62, 0.02), goldCanopy, { y: 0.04, z: 0.05, cast: false }));
    // Arched Canopy Roof & Pillars
    core.add(mesh(cyl(0.29, 0.29, 0.62, 16), goldCanopy, { y: 0.26, z: 0.04, rx: Math.PI / 2, cast: false }));
    for (const sx of [-0.24, 0.24]) {
      core.add(mesh(cyl(0.022, 0.022, 0.32, 8), rimMat, { x: sx, y: 0.14, z: -0.20, cast: false }));
      core.add(mesh(cyl(0.022, 0.022, 0.32, 8), rimMat, { x: sx, y: 0.14, z: 0.30, cast: false }));
    }
    // Windshield + Glowing Headlight + Handlebars
    core.add(mesh(box(0.36, 0.20, 0.03, 0.01), glassMat, { y: 0.20, z: -0.28, rx: -0.24, cast: false }));
    core.add(fxPart(sphere(0.075, 10), glow(0xfff3b0, 2.2), { y: -0.02, z: -0.47 }));
    core.add(mesh(box(0.38, 0.035, 0.035, 0.015), rimMat, { y: 0.16, z: -0.24, cast: false }));
    // 3 Wheels (1 front, 2 rear)
    const wheelPositions = [[0, -0.24, -0.34], [-0.28, -0.24, 0.22], [0.28, -0.24, 0.22]];
    for (const [wx, wy, wz] of wheelPositions) {
      core.add(mesh(cyl(0.13, 0.13, 0.08, 14), tireMat, { x: wx, y: wy, z: wz, rz: Math.PI / 2, cast: false }));
      core.add(mesh(cyl(0.07, 0.07, 0.09, 10), rimMat, { x: wx, y: wy, z: wz, rz: Math.PI / 2, cast: false }));
    }
    core.rotation.y = 0.38;
  } else if (kind === 'cycle') {
    // Sculpted Crimson & Gold Lahore BMX / Street Parkour Cycle pickup!
    const frameMat = paint(0xf43f5e, { metal: 0.45, rough: 0.22, em: 0.35 });
    const goldMat = chrome(0xfacc15);
    const tireMat = paint(0x1e293b, { metal: 0.1, rough: 0.72, em: 0 });
    const rimMat = chrome(0xf1f5f9);
    const wheelGeo = new THREE.TorusGeometry(0.22, 0.042, 10, 22);
    const rimGeo = new THREE.TorusGeometry(0.16, 0.016, 8, 18);

    // Front & Rear Spoked Wheels
    for (const wx of [-0.34, 0.34]) {
      core.add(mesh(wheelGeo, tireMat, { x: wx, y: -0.14, cast: false }));
      core.add(mesh(rimGeo, rimMat, { x: wx, y: -0.14, cast: false }));
      core.add(mesh(cyl(0.035, 0.035, 0.07, 10), goldMat, { x: wx, y: -0.14, rx: Math.PI / 2, cast: false }));
      core.add(mesh(box(0.025, 0.32, 0.02), rimMat, { x: wx, y: -0.14, cast: false }));
      core.add(mesh(box(0.32, 0.025, 0.02), rimMat, { x: wx, y: -0.14, cast: false }));
    }
    // Diamond Frame Tubes + Fork + Handlebars + Saddle
    core.add(mesh(cyl(0.028, 0.028, 0.48, 8), frameMat, { x: 0.02, y: 0.10, rz: 1.44, cast: false })); // top tube
    core.add(mesh(cyl(0.030, 0.030, 0.48, 8), frameMat, { x: 0.10, y: -0.02, rz: -0.78, cast: false })); // down tube
    core.add(mesh(cyl(0.028, 0.028, 0.42, 8), frameMat, { x: -0.14, y: 0.02, rz: 0.25, cast: false })); // seat tube
    core.add(mesh(cyl(0.028, 0.028, 0.44, 8), goldMat, { x: 0.28, y: 0.06, rz: 0.34, cast: false })); // front fork
    core.add(mesh(box(0.18, 0.055, 0.10, 0.02), tireMat, { x: -0.19, y: 0.24, cast: false })); // saddle
    core.add(mesh(cyl(0.024, 0.024, 0.34, 8), rimMat, { x: 0.21, y: 0.27, rx: Math.PI / 2, cast: false })); // handlebars
    core.add(fxPart(sphere(0.065, 10), glow(0xfff3b0, 2.0), { x: 0.34, y: 0.18 })); // headlamp
    core.rotation.y = 0.42;
  } else if (kind === 'shield') {
    // Sculpted Heater Shield Crest with silver rim & glowing cyan energy chevron
    const armorMat = paint(0x1d4ed8, { metal: 0.65, rough: 0.22, em: 0.28 });
    const rimMat = chrome(0xe0f2fe);
    const coreGlowMat = glow(0x38bdf8, 1.8);

    const shieldGeo = extrudeCached('pu_shield_crest', () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0.44);
      s.lineTo(0.34, 0.34);
      s.quadraticCurveTo(0.36, -0.08, 0, -0.46);
      s.quadraticCurveTo(-0.36, -0.08, -0.34, 0.34);
      s.closePath();
      return s;
    }, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 3 });

    const rimGeo = extrudeCached('pu_shield_rim', () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0.49);
      s.lineTo(0.39, 0.38);
      s.quadraticCurveTo(0.41, -0.09, 0, -0.52);
      s.quadraticCurveTo(-0.41, -0.09, -0.39, 0.38);
      s.closePath();
      return s;
    }, { depth: 0.055, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2 });

    core.add(mesh(rimGeo, rimMat, { cast: false }));
    core.add(mesh(shieldGeo, armorMat, { cast: false }));
    core.add(mesh(new THREE.OctahedronGeometry(0.16, 0), coreGlowMat, { z: 0.08, cast: false }));
    core.add(mesh(new THREE.OctahedronGeometry(0.16, 0), coreGlowMat, { z: -0.08, cast: false }));
  } else if (kind === 'boost') {
    // Sculpted 3D Beveled Lightning Bolt inside a glowing turbo ring
    const boltMat = paint(0xf59e0b, { metal: 0.5, rough: 0.18, em: 0.85, emHex: 0xffb24d });
    const boltEdgeMat = chrome(0xfef08a);

    const boltGeo = extrudeCached('pu_bolt', () => {
      const s = new THREE.Shape();
      s.moveTo(0.08, 0.48);
      s.lineTo(-0.24, 0.02);
      s.lineTo(-0.02, 0.02);
      s.lineTo(-0.14, -0.48);
      s.lineTo(0.24, -0.02);
      s.lineTo(0.02, -0.02);
      s.closePath();
      return s;
    }, { depth: 0.11, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 2 });

    core.add(mesh(boltGeo, boltMat, { cast: false }));
    core.add(mesh(new THREE.TorusGeometry(0.46, 0.036, 10, 24), boltEdgeMat, { rx: 0.25, cast: false }));
  } else if (kind === 'hyper') {
    // Sculpted Character Signature Core: Neon violet-cyan plasma crystal inside gyroscopic gold rings
    const crystalMat = paint(0xa855f7, { metal: 0.35, rough: 0.16, em: 0.95, emHex: 0xc084fc });
    const innerMat = glow(0x38bdf8, 1.9);
    const gyroMat = chrome(0xfde047);
    core.add(mesh(new THREE.OctahedronGeometry(0.32, 0), crystalMat, { sy: 1.35, cast: false }));
    core.add(mesh(new THREE.OctahedronGeometry(0.18, 0), innerMat, { cast: false }));
    core.add(mesh(new THREE.TorusGeometry(0.42, 0.026, 8, 24), gyroMat, { rx: 0.65, ry: 0.3, cast: false }));
    core.add(mesh(new THREE.TorusGeometry(0.42, 0.026, 8, 24), gyroMat, { rx: -0.65, ry: 0.9, cast: false }));
  } else {
    // Gleaming Gold 2X Multiplier Medallion with extruded 3D "2X" emblem!
    const goldMat = chrome(0xfacc15);
    const faceMat = paint(0xd97706, { metal: 0.7, rough: 0.2, em: 0.35, emHex: 0xffb24d });
    const textMat = glow(0xfffbeb, 1.5);

    core.add(mesh(cyl(0.44, 0.44, 0.11, 24), goldMat, { rx: Math.PI / 2, cast: false }));
    core.add(mesh(cyl(0.36, 0.36, 0.125, 24), faceMat, { rx: Math.PI / 2, cast: false }));

    const twoGeo = extrudeCached('pu_two', () => {
      const s = new THREE.Shape();
      // Stylized bold "2"
      s.moveTo(-0.16, 0.12);
      s.lineTo(-0.10, 0.20);
      s.lineTo(0.12, 0.20);
      s.lineTo(0.17, 0.11);
      s.lineTo(0.17, 0.02);
      s.lineTo(-0.04, -0.12);
      s.lineTo(0.17, -0.12);
      s.lineTo(0.17, -0.20);
      s.lineTo(-0.17, -0.20);
      s.lineTo(-0.17, -0.11);
      s.lineTo(0.05, 0.04);
      s.lineTo(0.05, 0.11);
      s.lineTo(-0.07, 0.11);
      s.lineTo(-0.10, 0.06);
      s.closePath();
      return s;
    }, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2 });

    const xGeo = extrudeCached('pu_x', () => {
      const s = new THREE.Shape();
      s.moveTo(-0.13, 0.12); s.lineTo(-0.06, 0.12); s.lineTo(0, 0.04);
      s.lineTo(0.06, 0.12); s.lineTo(0.13, 0.12); s.lineTo(0.05, 0);
      s.lineTo(0.13, -0.12); s.lineTo(0.06, -0.12); s.lineTo(0, -0.04);
      s.lineTo(-0.06, -0.12); s.lineTo(-0.13, -0.12); s.lineTo(-0.05, 0);
      s.closePath();
      return s;
    }, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2 });

    for (const sz of [-0.075, 0.075]) {
      const dir = sz > 0 ? 1 : -1;
      core.add(mesh(twoGeo, textMat, { x: dir * -0.11, y: 0, z: sz, ry: dir > 0 ? 0 : Math.PI, cast: false }));
      core.add(mesh(xGeo, textMat, { x: dir * 0.13, y: -0.02, z: sz, ry: dir > 0 ? 0 : Math.PI, cast: false }));
    }
  }

  g.add(core);

  // Clean tilted orbital ring + ground pedestal ring + soft additive glow aura (all noOutline!)
  const ringMat = new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const ring = fxPart(new THREE.TorusGeometry(0.60, 0.028, 8, 28), ringMat, { rx: Math.PI / 2, y: -0.46 });
  g.add(ring);

  const orbitMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const orbit = fxPart(new THREE.TorusGeometry(0.56, 0.013, 8, 28), orbitMat, { rx: 0.95, rz: 0.45 });
  g.add(orbit);

  const beamMat = new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: 0.11, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const beam = fxPart(new THREE.CylinderGeometry(0.36, 0.56, 1.55, 16, 1, true), beamMat, { y: 0.30 });
  g.add(beam);

  const burstMat = new THREE.MeshBasicMaterial({
    map: getPowerupGlowTex(), color: col, transparent: true, opacity: 0.65,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const burst = fxPart(new THREE.PlaneGeometry(1.48, 1.48), burstMat, { y: 0.04, z: -0.06 });
  g.add(burst);

  g.scale.setScalar(1.0);
  g.userData = { kind, core, ring, orbit, beam, burst, flames, tassels, mat: ringMat };
  return g;
}

/**
 * City Set - Proto Series modular stylized city building block:
 * crisp matte stucco/concrete setbacks, recessed dark-slate window grids with
 * light frames & sills, cantilevered balconies, rooftop stair shafts & HVAC units.
 */
export function buildCartoonTownBlock(M, rng, tier = 0) {
  const g = new THREE.Group();
  const wallPalette = [0xf2e3c9, 0xe6eff5, 0xf2d9cc, 0xdceae4, 0xede6dc, 0xe8e2f4];
  const basePalette = [0xb85a43, 0x3b6e8c, 0x2f6f62, 0x475569, 0xa8553a, 0x1e4e68];
  const wCol = wallPalette[Math.floor(rng.next() * wallPalette.length)];
  const bCol = basePalette[Math.floor(rng.next() * basePalette.length)];

  const wallMat = flatMat(wCol, { roughness: 0.78 });
  const baseMat = flatMat(bCol, { roughness: 0.72 });
  const trimMat = flatMat(0xf8fafc, { roughness: 0.58 });
  const winFrameMat = flatMat(0xf1f5f9, { roughness: 0.55 });
  const winGlassMat = flatMat(0x285578, { roughness: 0.12, metalness: 0.52, emissive: 0.40, emissiveColor: 0x7dd3fc });
  const roofMat = flatMat(0x475569, { roughness: 0.86 });
  const hvacMat = flatMat(0xcbd5e1, { roughness: 0.52 });
  const goldMat = flatMat(0xfacc15, { roughness: 0.34, metalness: 0.6 });

  const w = 7.2 + rng.next() * 4.2;
  const d = 6.8 + rng.next() * 3.6;
  const h = (tier > 0 ? 14.0 : 8.0) + rng.next() * (tier > 0 ? 11.5 : 6.8);

  // Podium base + crisp concrete belt + main tower mass + stepped attic setback
  const podiumH = 3.2;
  g.add(mesh(box(w + 0.18, podiumH, d + 0.18, 0.04), baseMat, { y: podiumH / 2, cast: false }));
  g.add(mesh(box(w + 0.38, 0.26, d + 0.38, 0.04), trimMat, { y: podiumH + 0.12, cast: false }));
  g.add(mesh(box(w, h - podiumH, d, 0.04), wallMat, { y: podiumH + (h - podiumH) / 2, cast: false }));
  g.add(mesh(box(w + 0.44, 0.34, d + 0.44, 0.04), trimMat, { y: h + 0.17, cast: false }));
  g.add(mesh(box(w - 0.16, 0.20, d - 0.16, 0.03), roofMat, { y: h + 0.36, cast: false }));

  // Full-height 4-sided window grids + sills + AC boxes + mid-rise stringcourses
  const floors = Math.max(1, Math.floor((h - podiumH - 0.8) / 2.65));
  const colsZ = w > 8.6 ? 4 : 3;
  const colsX = d > 8.4 ? 3 : 2;
  for (let f = 0; f < floors; f++) {
    const wy = podiumH + 1.50 + f * 2.65;
    if (wy > h - 1.05) break;
    if (f > 0 && f % 3 === 0) {
      g.add(mesh(box(w + 0.24, 0.18, d + 0.24, 0.02), baseMat, { y: wy - 1.25, cast: false }));
    }
    for (let c = 0; c < colsZ; c++) {
      const wx = ((c + 0.5) / colsZ - 0.5) * (w * 0.78);
      for (const szSign of [1, -1]) {
        const fz = szSign * (d / 2 + 0.03);
        const gz = szSign * (d / 2 + 0.045);
        const sillZ = szSign * (d / 2 + 0.08);
        g.add(mesh(box(1.16, 1.36, 0.14, 0.02), winFrameMat, { x: wx, y: wy, z: fz, cast: false }));
        g.add(mesh(box(0.90, 1.10, 0.18, 0.02), winGlassMat, { x: wx, y: wy, z: gz, cast: false }));
        g.add(mesh(box(1.28, 0.12, 0.24, 0.02), trimMat, { x: wx, y: wy - 0.74, z: sillZ, cast: false }));
      }
    }
    for (let c = 0; c < colsX; c++) {
      const wz = ((c + 0.5) / colsX - 0.5) * (d * 0.74);
      for (const sxSign of [-1, 1]) {
        const fx = sxSign * (w / 2 + 0.03);
        const gx = sxSign * (w / 2 + 0.045);
        const sillX = sxSign * (w / 2 + 0.08);
        g.add(mesh(box(0.14, 1.32, 1.24, 0.02), winFrameMat, { x: fx, y: wy, z: wz, cast: false }));
        g.add(mesh(box(0.18, 1.06, 0.98, 0.02), winGlassMat, { x: gx, y: wy, z: wz, cast: false }));
        g.add(mesh(box(0.24, 0.12, 1.36, 0.02), trimMat, { x: sillX, y: wy - 0.72, z: wz, cast: false }));
      }
    }
    if (f % 2 === 1 && rng.chance(0.5)) {
      const acSide = (f % 4 === 1) ? -1 : 1;
      g.add(mesh(box(0.32, 0.42, 0.72, 0.02), hvacMat, {
        x: acSide * (w / 2 + 0.14), y: wy - 0.42, z: (rng.next() - 0.5) * d * 0.35, cast: false
      }));
    }
  }

  // Cantilevered Proto-Series balconies on both main faces
  if (rng.chance(0.75)) {
    const by = Math.min(h - 2.0, podiumH + 2.2);
    g.add(mesh(box(w * 0.52, 0.18, 1.05, 0.02), trimMat, { y: by, z: d / 2 + 0.48, cast: false }));
    g.add(mesh(box(w * 0.52, 0.56, 0.08, 0.02), baseMat, { y: by + 0.36, z: d / 2 + 0.96, cast: false }));
    if (floors >= 4) {
      const by2 = by + 5.3;
      if (by2 < h - 1.5) {
        g.add(mesh(box(1.05, 0.18, d * 0.46, 0.02), trimMat, { x: w / 2 + 0.48, y: by2, cast: false }));
        g.add(mesh(box(0.08, 0.54, d * 0.46, 0.02), baseMat, { x: w / 2 + 0.96, y: by2 + 0.35, cast: false }));
      }
    }
  }

  // Rooftop stepped stairwell shaft with windows, water tank, & Lahore details
  if (rng.chance(0.60)) {
    const sw = w * 0.54;
    const sd = d * 0.56;
    const sh = 2.6 + rng.next() * 2.8;
    const sx = (rng.next() - 0.5) * w * 0.18;
    g.add(mesh(box(sw, sh, sd, 0.04), baseMat, { x: sx, y: h + sh / 2 + 0.35, cast: false }));
    g.add(mesh(box(sw + 0.28, 0.24, sd + 0.28, 0.03), trimMat, { x: sx, y: h + sh + 0.42, cast: false }));
    g.add(mesh(box(sw + 0.08, 0.90, sd * 0.44, 0.02), winGlassMat, { x: sx, y: h + sh * 0.54 + 0.35, cast: false }));
    if (tier > 0 && rng.chance(0.5)) {
      g.add(mesh(sphere(Math.min(sw, sd) * 0.34, 10), goldMat, { x: sx, y: h + sh + 0.55, cast: false }));
    }
  } else {
    g.add(mesh(box(1.5, 0.78, 1.15, 0.03), hvacMat, { x: -w * 0.18, y: h + 0.78, z: 0.2, cast: false }));
    g.add(mesh(cyl(0.58, 0.58, 1.25, 10), flatMat(0x0ea5e9, { roughness: 0.42 }), { x: w * 0.22, y: h + 1.00, z: -0.2, cast: false }));
    g.add(mesh(box(1.75, 0.10, 1.05, 0.02), winGlassMat, { x: 0, y: h + 0.56, z: d * 0.18, rx: -0.32, cast: false }));
  }

  // Bake into 2 merged draw calls (matte + glass) so the full Proto-Series skyline stays ultra-fast
  g.updateMatrixWorld(true);
  const matteParts = [];
  const glassParts = [];
  for (const obj of g.children) {
    if (!obj.isMesh || !obj.geometry || !obj.material) continue;
    const geo = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    if (geo.hasAttribute('uv')) geo.deleteAttribute('uv');
    geo.applyMatrix4(obj.matrix);
    const c = obj.material.color;
    const n = geo.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    if (obj.material === winGlassMat) glassParts.push(geo);
    else matteParts.push(geo);
  }
  g.clear();
  if (matteParts.length) {
    g.add(new THREE.Mesh(
      BufferGeometryUtils.mergeGeometries(matteParts, false),
      flatMat(0xffffff, { vertexColors: true, roughness: 0.76 })
    ));
  }
  if (glassParts.length) {
    g.add(new THREE.Mesh(
      BufferGeometryUtils.mergeGeometries(glassParts, false),
      winGlassMat
    ));
  }
  return g;
}

/** Atmospheric outer skyline silhouette tower for the city perimeter ring. */
export function buildCitySilhouette(rng) {
  const g = new THREE.Group();
  const w = 10 + rng.next() * 14;
  const d = 10 + rng.next() * 14;
  const h = 24 + rng.next() * 34;
  const silMat = flatMat(0x36495e, { roughness: 0.88 });
  const trimMat = flatMat(0x64748b, { roughness: 0.82 });
  const bandGlass = flatMat(0x38bdf8, { emissive: 0.45, emissiveColor: 0x7dd3fc, roughness: 0.25 });
  g.add(mesh(box(w, h, d, 0.06), silMat, { y: h / 2, cast: false }));
  g.add(mesh(box(w + 0.35, 0.45, d + 0.35, 0.04), trimMat, { y: h + 0.22, cast: false }));
  // Glowing skyline window ribbon bands on upper stories so horizon never feels empty
  const bandCount = Math.max(2, Math.floor((h - 8) / 7.5));
  for (let b = 0; b < bandCount; b++) {
    const by = 9 + b * 7.2;
    if (by > h - 2.2) break;
    g.add(mesh(box(w + 0.12, 0.95, d + 0.12, 0.02), bandGlass, { y: by, cast: false }));
  }
  if (rng.chance(0.55)) {
    const topW = w * 0.62;
    const topH = 6 + rng.next() * 12;
    g.add(mesh(box(topW, topH, d * 0.62, 0.04), silMat, { y: h + topH / 2, cast: false }));
    g.add(mesh(box(topW + 0.2, 0.55, d * 0.62 + 0.2, 0.02), bandGlass, { y: h + topH - 1.2, cast: false }));
  }
  return g;
}

const _wordFaceCache = new Map();
let _mysteryBadgeMat = null;

function getMysteryBadgeMat() {
  if (_mysteryBadgeMat) return _mysteryBadgeMat;
  let tex = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, '#ec4899');
    grad.addColorStop(0.75, '#9d174d');
    grad.addColorStop(1, '#701a75');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    // Truck-art diamond frame
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 112, 112);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(64, 14); ctx.lineTo(114, 64); ctx.lineTo(64, 114); ctx.lineTo(14, 64); ctx.closePath();
    ctx.stroke();
    ctx.font = '900 76px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#451a03';
    ctx.strokeText('?', 64, 68);
    ctx.fillStyle = '#fde047';
    ctx.fillText('?', 64, 68);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  _mysteryBadgeMat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.25,
    roughness: 0.28,
    metalness: 0.15
  });
  return _mysteryBadgeMat;
}

function getWordLetterFaceMat(letter = 'L') {
  const key = String(letter || 'L').toUpperCase();
  if (_wordFaceCache.has(key)) return _wordFaceCache.get(key);
  let tex = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 128);
    grad.addColorStop(0, '#34d399');
    grad.addColorStop(0.58, '#059669');
    grad.addColorStop(0.88, '#065f46');
    grad.addColorStop(1, '#facc15');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Ornate Truck-Art inner golden ring & petals
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(128, 128, 112, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '900 156px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 18;
    ctx.strokeStyle = '#78350f';
    ctx.strokeText(key, 128, 136);
    ctx.fillStyle = '#fef9c3';
    ctx.fillText(key, 128, 134);

    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
  }
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    emissive: 0xfbbf24,
    emissiveIntensity: 0.28,
    roughness: 0.22,
    metalness: 0.18
  });
  _wordFaceCache.set(key, mat);
  return mat;
}

export function buildMysteryBox() {
  const g = new THREE.Group();
  const bodyMat = flatMat(0x06b6d4, { roughness: 0.34, metalness: 0.15, emissive: 0.14, emissiveColor: 0x0891b2 });
  const ribbonMat = flatMat(0xfacc15, { roughness: 0.25, metalness: 0.55, emissive: 0.32, emissiveColor: 0xf59e0b });
  const trimMat = flatMat(0xe11d48, { roughness: 0.32, emissive: 0.18, emissiveColor: 0xbe123c });
  const badgeMat = getMysteryBadgeMat();

  const crate = mesh(box(0.92, 0.92, 0.92, 0.08), bodyMat, { y: 0.46, cast: true });
  g.add(crate);
  // Truck-art magenta lid & corner bands
  g.add(mesh(box(0.98, 0.14, 0.98, 0.04), trimMat, { y: 0.88, cast: false }));
  g.add(mesh(box(0.96, 0.16, 0.24, 0.03), ribbonMat, { y: 0.46, cast: false }));
  g.add(mesh(box(0.24, 0.16, 0.96, 0.03), ribbonMat, { y: 0.46, cast: false }));
  g.add(mesh(box(0.26, 0.96, 0.26, 0.04), ribbonMat, { y: 0.48, cast: false }));
  // Glowing '?' emblem decals on all 4 vertical sides
  const emblemGeo = new THREE.PlaneGeometry(0.58, 0.58);
  for (const [x, z, ry] of [[0, 0.47, 0], [0, -0.47, Math.PI], [0.47, 0, Math.PI / 2], [-0.47, 0, -Math.PI / 2]]) {
    const face = new THREE.Mesh(emblemGeo, badgeMat);
    face.position.set(x, 0.46, z);
    face.rotation.y = ry;
    face.userData.noOutline = true;
    g.add(face);
  }
  // Ornate brass front lockplate & corner rivets
  const brassMat = flatMat(0xfde047, { roughness: 0.18, metalness: 0.85, emissive: 0.25, emissiveColor: 0xf59e0b });
  const lockPlate = mesh(box(0.24, 0.20, 0.06, 0.02), brassMat, { y: 0.72, z: 0.48, cast: false });
  const lockKey = mesh(cyl(0.03, 0.03, 0.08, 10), flatMat(0x0f172a, { roughness: 0.3 }), { y: 0.71, z: 0.50, rx: Math.PI / 2, cast: false });
  g.add(lockPlate, lockKey);
  for (const sx of [-0.44, 0.44]) {
    for (const sz of [-0.44, 0.44]) {
      g.add(mesh(cyl(0.045, 0.045, 0.05, 8), brassMat, { x: sx, y: 0.96, z: sz, cast: false }));
    }
  }
  // Dual glowing Aura: base golden halo + elevated cyan energy ring + soft glow column
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.045, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.80, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.06;
  ring.userData.noOutline = true;
  g.add(ring);

  const auraRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(0.68, 0.028, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  auraRing2.position.y = 0.52;
  auraRing2.rotation.x = 0.42;
  auraRing2.userData.noOutline = true;
  g.add(auraRing2);

  const glowCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.54, 0.78, 1.55, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  glowCol.position.y = 0.78;
  glowCol.userData.noOutline = true;
  g.add(glowCol);

  g.userData.ring = ring;
  g.userData.auraRing2 = auraRing2;
  g.userData.glowCol = glowCol;
  g.userData.isMysteryBox = true;
  return g;
}

export function buildWordLetter(letter = 'L') {
  const g = new THREE.Group();
  const rimMat = flatMat(0xfacc15, { emissive: 0.42, emissiveColor: 0xd97706, roughness: 0.22, metalness: 0.72 });
  const rim = mesh(cyl(0.56, 0.56, 0.14, 24), rimMat, { rx: Math.PI / 2, cast: true });
  g.add(rim);

  const faceGeo = new THREE.CircleGeometry(0.49, 24);
  const fMat = getWordLetterFaceMat(letter);
  const front = new THREE.Mesh(faceGeo, fMat);
  front.position.set(0, 0, 0.075);
  front.userData.noOutline = true;
  const back = new THREE.Mesh(faceGeo, fMat);
  back.position.set(0, 0, -0.075);
  back.rotation.y = Math.PI;
  back.userData.noOutline = true;
  g.add(front, back);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.65, 0.032, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ring.userData.noOutline = true;
  g.add(ring);

  g.userData.faces = [front, back];
  g.userData.ring = ring;
  g.userData.letter = letter;
  return g;
}

export function setWordLetterFace(obj, letter) {
  if (!obj) return;
  const fMat = getWordLetterFaceMat(letter);
  if (obj.userData?.faces) {
    for (const f of obj.userData.faces) f.material = fMat;
  }
  obj.userData.letter = letter;
}

export const KIT = {
  buildBlocker, buildLowBarrier, buildOverhead, buildGapEdge, buildTram, buildCapsule,
  buildSurgeWall, buildPowerup, buildMysteryBox, buildWordLetter, setWordLetterFace,
  buildAwning, buildStall, buildCrates, buildBollard, buildBicycle, buildPuddle, buildSandbags,
  buildColumn, buildWarningLamp, buildCableSpan, buildShopfront, buildMidBuilding, buildGull, buildLighthouse,
  buildCanalTree, buildFootbridge, buildNeonCafe, buildPalmTree, buildBadshahiMosque, buildMinarEPakistan, buildBasantKite,
  buildCartoonTownBlock, buildCitySilhouette
};
