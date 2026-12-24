import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './Materials.js';
import { bakeStatic, mergeByMaterial } from './StaticBake.js';
import { buildGoody } from './Goodies.js';
import { broadleafGeometry, palmGeometry } from './Foliage.js';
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

/** Every warning lamp on the street shares this, so Track can flash them all at once. */
export const WARN_GLOW = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff8a00, emissiveIntensity: 1.2, roughness: 0.3 });

const JUMPABLE_CARS = VEHICLE_TYPES.filter((t) => t !== 'truck' && t !== 'monsterTruck');
let blockerSeq = 0;

/**
 * Randomized Lahore traffic blockers (from the 7 requested Sketchfab vehicle classes):
 *  - 5 jumpable cars (WagonR, Alto, Civic, Mehran, Honda City 2017): jump onto roofs or clear over!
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
  const red = flatMat(0xdc3522, { roughness: 0.42 }), white = flatMat(0xfaf6ea, { roughness: 0.42 });
  const leg = flatMat(0x1d4f57, { roughness: 0.5 }), bag = flatMat(0xb99a66, { roughness: 0.95 });
  g.add(mesh(box(2.14, 0.15, 0.30), M.hazLow, { y: 0.76 }));
  g.add(mesh(box(2.04, 0.26, 0.10, 0), chevrons(), { y: 0.53, z: -0.04 }));
  for (let i = 0; i < 7; i++) g.add(mesh(box(0.28, 0.15, 0.08, 0), i % 2 ? white : red, { x: (i - 3) * 0.285, y: 0.25, z: -0.10 }));
  for (const sx of [-0.80, 0.80]) {
    // Folding legs, with a sandbag across the foot bar to hold them down
    for (const s of [-1, 1]) g.add(mesh(box(0.09, 0.80, 0.07, 0), leg, { x: sx, y: 0.38, z: s * 0.17, rx: s * -0.36 }));
    g.add(mesh(box(0.09, 0.05, 0.62, 0), leg, { x: sx, y: 0.05 }));
    g.add(mesh(box(0.40, 0.13, 0.20, 0.06), bag, { x: sx, y: 0.13, z: 0.16, ry: 0.12 * sx }));
    g.add(mesh(cyl(0.05, 0.06, 0.06, 10), leg, { x: sx, y: 0.86 }));
    g.add(mesh(sphere(0.075, 10), WARN_GLOW, { x: sx, y: 0.93, cast: false }));
  }
  for (const sx of [-1.02, 1.02]) trafficCone(g, sx, -0.36);
  bakeStatic(g, { shadow: true, smooth: true, keep: [M.hazLow, WARN_GLOW] });
  g.userData.kind = 'low';
  return g;
}

function trafficCone(g, x, z) {
  const orange = flatMat(0xff5e1a, { roughness: 0.4 }), white = flatMat(0xfffdf5, { roughness: 0.35 });
  g.add(mesh(box(0.36, 0.05, 0.36, 0), flatMat(0x23272e), { x, y: 0.03, z }));
  g.add(mesh(cyl(0.035, 0.14, 0.50, 14), orange, { x, y: 0.30, z }));
  // Reflective collars follow the taper of the cone
  g.add(mesh(cyl(0.084, 0.108, 0.10, 14), white, { x, y: 0.27, z }));
  g.add(mesh(cyl(0.056, 0.072, 0.06, 14), white, { x, y: 0.41, z }));
}

let bazaarSign = null;
function bazaarSignMat() {
  if (bazaarSign) return bazaarSign;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#0f5f66'; x.fillRect(0, 0, 512, 96);
  x.strokeStyle = '#ffd24a'; x.lineWidth = 7; x.strokeRect(7, 7, 498, 82);
  x.fillStyle = '#ff7a2f';
  for (const cx of [44, 468]) for (let i = 0; i < 8; i++) { x.beginPath(); x.arc(cx + Math.cos(i * Math.PI / 4) * 15, 48 + Math.sin(i * Math.PI / 4) * 15, 9, 0, 7); x.fill(); }
  x.fillStyle = '#ffe9a8';
  for (const cx of [44, 468]) { x.beginPath(); x.arc(cx, 48, 10, 0, 7); x.fill(); }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 40px "Avenir Next",system-ui,sans-serif'; x.fillText('BAZAAR', 172, 51);
  x.font = '700 46px "Noto Nastaliq Urdu","Geeza Pro",serif'; x.fillText('\u0628\u0627\u0632\u0627\u0631', 350, 44);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (bazaarSign = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
}

export function buildOverhead(M, beat) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const y = 1.38, post = flatMat(0x0f766e, { roughness: 0.4 }), gold = flatMat(0xf5b52e, { roughness: 0.3, metalness: 0.4 });
  g.add(mesh(box(2.34, 0.40, 0.34), M.hazOver, { y }));
  const sign = mesh(plane(2.16, 0.36), bazaarSignMat(), { y, z: -0.176, ry: Math.PI, cast: false });
  g.add(sign);
  g.add(mesh(box(2.42, 0.12, 0.44), chevrons(), { y: y - 0.22 }));
  for (const x of [-1.14, 1.14]) {
    g.add(mesh(cyl(0.08, 0.09, 2.30, 12), post, { x, y: 1.15 }));
    g.add(mesh(cyl(0.13, 0.18, 0.22, 12), post, { x, y: 0.11 }));
    for (const ry of [0.26, 0.98, 1.84]) g.add(mesh(cyl(0.11, 0.11, 0.05, 12), gold, { x, y: ry }));
    g.add(mesh(sphere(0.10, 12), gold, { x, y: 2.36 }));
    g.add(mesh(cyl(0.004, 0.05, 0.16, 8), gold, { x, y: 2.48 }));
  }
  // Striped canopy with a scalloped edge and a string of marigolds under it
  g.add(mesh(box(2.58, 0.10, 1.25), assets.awnings[1], { y: y + 0.72, rx: -0.16, cast: false }));
  const flaps = [flatMat(0xf3ead0), flatMat(0xd9482b), flatMat(0xf5b52e)];
  for (let i = 0; i < 10; i++) g.add(mesh(cyl(0.129, 0.129, 0.03, 10), flaps[i % 3], { x: (i - 4.5) * 0.258, y: y + 0.55, z: -0.63, rx: Math.PI / 2, cast: false }));
  const petals = [flatMat(0xff9f1c, { roughness: 0.8 }), flatMat(0xffd23f, { roughness: 0.8 })];
  for (let i = 0; i <= 20; i++) {
    const u = (i % 10) / 10;
    g.add(mesh(sphere(0.045, 5), petals[i % 2], { x: (i / 10 - 1) * 1.08, y: y + 0.46 - Math.sin(u * Math.PI) * 0.17, z: -0.24, cast: false }));
  }
  for (const x of [-1.14, 0, 1.14]) g.add(mesh(sphere(0.10, 10), M.amberLamp, { x, y: y + 0.28, z: -0.24, cast: false }));
  bakeStatic(g, { shadow: true, smooth: true, keep: [M.hazOver] });
  g.userData.kind = 'over';
  return g;
}

export function buildGapEdge(M) {
  // The deck hole itself is cut by the floor builder; this is the warning frame.
  const g = new THREE.Group();
  const red = flatMat(0xdc3522, { roughness: 0.42 }), white = flatMat(0xfaf6ea, { roughness: 0.42 });
  for (const z of [-1.1, 1.1]) g.add(mesh(box(2.1, 0.12, 0.18), M.hazEdge, { z, y: 0.06, cast: false }));
  for (const x of [-1.0, 1.0]) {
    for (let i = 0; i < 4; i++) g.add(mesh(cyl(0.07, 0.07, 0.13, 12), i % 2 ? white : red, { x, y: 0.12 + i * 0.13, z: -1.1 }));
    g.add(mesh(sphere(0.085, 10), WARN_GLOW, { x, y: 0.66, z: -1.1, cast: false }));
    trafficCone(g, x, 1.1);
  }
  g.add(mesh(box(2.0, 0.1, 2.0), M.slate ?? M.concreteDark, { y: -1.2, cast: false }));
  bakeStatic(g, { smooth: true, keep: [M.hazEdge, WARN_GLOW] });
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

/** Every coin on the street, drawn in two calls. Track fills the matrices. */
export function buildCoinField(max) {
  const assets = getLahoreAssets();
  const { sideGeo, faceGeo } = getCoinGeos();
  return [[sideGeo, assets.goldCoin], [faceGeo, assets.coinFace || assets.goldCoin]].map(([geo, mat]) => {
    const m = new THREE.InstancedMesh(geo, mat, max);
    m.frustumCulled = false;
    m.count = 0;
    return m;
  });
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
  const post = flatMat(0x17474e, { roughness: 0.45 }), gold = flatMat(0xf5b52e, { roughness: 0.3, metalness: 0.4 });
  g.add(mesh(cyl(0.15, 0.20, 0.16, 12), post, { y: 0.08 }));
  g.add(mesh(cyl(0.05, 0.065, 1.75, 12), post, { y: 0.95 }));
  for (const y of [0.20, 0.72, 1.24]) g.add(mesh(cyl(0.085, 0.085, 0.05, 12), gold, { y }));
  // Traffic from the side: a warning triangle over two lamps that flash
  g.add(mesh(cyl(0.40, 0.40, 0.05, 3), flatMat(0xd9301f, { roughness: 0.4 }), { y: 1.86, z: -0.07, rx: Math.PI / 2, ry: Math.PI }));
  g.add(mesh(cyl(0.29, 0.29, 0.06, 3), flatMat(0xffe27a, { roughness: 0.4 }), { y: 1.86, z: -0.08, rx: Math.PI / 2, ry: Math.PI }));
  g.add(mesh(box(0.05, 0.17, 0.03, 0), flatMat(0x1b1b1b), { y: 1.91, z: -0.12 }));
  g.add(mesh(sphere(0.032, 8), flatMat(0x1b1b1b), { y: 1.77, z: -0.12 }));
  g.add(mesh(box(0.50, 0.20, 0.12), flatMat(0x20262d), { y: 1.44, z: -0.04 }));
  for (const x of [-0.13, 0.13]) g.add(mesh(sphere(0.078, 12), WARN_GLOW, { x, y: 1.44, z: -0.10, cast: false }));
  return bakeStatic(g, { shadow: true, smooth: true, keep: [WARN_GLOW] });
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
  const m = new THREE.Mesh(
    broadleafGeometry(3.0 + rng.next() * 1.2, 1.9, [0x1f7a44, 0x288c4e, 0x3a9148][Math.floor(rng.next() * 3)]),
    flatMat(0xffffff, { vertexColors: true, roughness: 0.88, metalness: 0 })
  );
  m.castShadow = false;
  m.receiveShadow = false;
  g.add(m);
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

/** Roadside palm with arching, folded fronds (one mesh). */
export function buildPalmTree(M, rng) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(
    palmGeometry(5.0 + rng.next() * 1.4, (rng.next() - 0.5) * 0.7),
    flatMat(0xffffff, { vertexColors: true, roughness: 0.82, metalness: 0 })
  );
  m.castShadow = false;
  m.receiveShadow = false;
  g.add(m);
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

/** Power-up pickup: the model from the menus, in a ring of light. */
export function buildPowerup(M, kind = 'magnet') {
  const g = new THREE.Group();
  const core = new THREE.Group();

  const colors = {
    magnet: 0x2dd4bf, jetpack: 0x38bdf8, sneakers: 0xa3e635,
    shield: 0x60a5fa, boost: 0xffb24d, rickshaw: 0x22c55e, cycle: 0xf43f5e, hyper: 0xa855f7, double: 0xffd400, patang: 0xe11d74, chirag: 0xffa726
  };
  const col = colors[kind] || 0xffd400;

  const fxPart = (geo, mat, opts = {}) => {
    const m = mesh(geo, mat, { cast: false, receive: false, ...opts });
    m.userData.noOutline = true;
    return m;
  };

  core.add(...buildGoody(kind).children);
  mergeByMaterial(core);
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
  g.userData = { kind, core, ring, orbit, beam, burst, mat: ringMat };
  return g;
}

/**
 * City Set - Proto Series modular stylized city building block:
 * crisp matte stucco/concrete setbacks, recessed dark-slate window grids with
 * light frames & sills, cantilevered balconies, rooftop stair shafts & HVAC units.
 */
export function buildCartoonTownBlock(M, rng, tier = 0) {
  const g = new THREE.Group();
  const pick = (a) => a[Math.floor(rng.next() * a.length)];
  const wallMat = flatMat(pick([0xeed7b0, 0xe3c9a4, 0xf0c9ae, 0xcfdccb, 0xe9dcc6, 0xdcb08c, 0xc98f6e]), { roughness: 0.78 });
  const baseMat = flatMat(pick([0xb85a43, 0x3b6e8c, 0x2f6f62, 0x8a5a44, 0xa8553a, 0x1e4e68]), { roughness: 0.72 });
  const trimMat = flatMat(0xf4ead8, { roughness: 0.58 });
  const shutterMat = flatMat(pick([0x2f6f62, 0x8a4b2a, 0x2b5f8a, 0x7a3b3b]), { roughness: 0.72 });
  const glassMat = flatMat(0x2a4f6d, { roughness: 0.12, metalness: 0.5 });
  const roofMat = flatMat(0x6b6660, { roughness: 0.86 });
  const steelMat = flatMat(0xcbd5e1, { roughness: 0.52 });
  // Seen from 25 m and beyond, always from the street side: plain boxes, no rear wall detail.
  const put = (w, h, d, mat, x, y, z, rx = 0) => g.add(mesh(box(w, h, d, 0), mat, { x, y, z, rx, cast: false }));

  const w = 7.2 + rng.next() * 4.2;
  const d = 6.8 + rng.next() * 3.6;
  const h = (tier > 0 ? 14.0 : 8.0) + rng.next() * (tier > 0 ? 11.5 : 6.8);
  const podiumH = 3.2;
  const front = d / 2;

  put(w + 0.18, podiumH, d + 0.18, baseMat, 0, podiumH / 2, 0);
  put(w + 0.38, 0.26, d + 0.38, trimMat, 0, podiumH + 0.12, 0);
  put(w, h - podiumH, d, wallMat, 0, podiumH + (h - podiumH) / 2, 0);
  put(w + 0.50, 0.30, d + 0.50, trimMat, 0, h, 0);
  put(w - 0.16, 0.10, d - 0.16, roofMat, 0, h + 0.18, 0);
  // Parapet with corner posts rather than a flat lid
  for (const s of [-1, 1]) {
    put(w + 0.1, 0.62, 0.16, wallMat, 0, h + 0.44, s * (d / 2 - 0.04));
    put(0.16, 0.62, d, wallMat, s * (w / 2 - 0.04), h + 0.44, 0);
    for (const t of [-1, 1]) put(0.42, 0.95, 0.42, trimMat, s * w / 2, h + 0.55, t * d / 2);
  }

  const floors = Math.max(1, Math.floor((h - podiumH - 0.8) / 2.65));
  const cols = w > 8.6 ? 4 : 3;
  const sideCols = d > 8.4 ? 3 : 2;
  const jharokha = rng.chance(0.6) ? Math.floor(rng.next() * cols) : -1;
  for (let f = 0; f < floors; f++) {
    const wy = podiumH + 1.50 + f * 2.65;
    if (wy > h - 1.05) break;
    if (f > 0) put(w + 0.18, 0.12, d + 0.18, trimMat, 0, wy - 1.28, 0);
    for (let c = 0; c < cols; c++) {
      const wx = ((c + 0.5) / cols - 0.5) * (w * 0.80);
      if (c === jharokha) {
        // Projecting jharokha bay stacked up the facade
        put(1.7, 2.0, 0.9, shutterMat, wx, wy, front + 0.42);
        put(1.34, 1.05, 0.96, glassMat, wx, wy + 0.16, front + 0.42);
        put(1.95, 0.14, 1.15, trimMat, wx, wy - 1.02, front + 0.45);
        put(1.95, 0.12, 1.20, trimMat, wx, wy + 1.04, front + 0.48, 0.12);
        continue;
      }
      put(1.16, 1.40, 0.14, trimMat, wx, wy, front + 0.03);
      put(0.90, 1.14, 0.18, glassMat, wx, wy, front + 0.045);
      put(0.07, 1.14, 0.21, trimMat, wx, wy, front + 0.05);
      put(1.34, 0.12, 0.30, trimMat, wx, wy - 0.76, front + 0.10);
      put(1.40, 0.07, 0.48, baseMat, wx, wy + 0.82, front + 0.22, 0.2);
      for (const s of [-1, 1]) put(0.24, 1.14, 0.08, shutterMat, wx + s * 0.72, wy, front + 0.06);
      if (rng.chance(0.14)) put(0.72, 0.44, 0.40, steelMat, wx, wy - 1.05, front + 0.24);
    }
    for (let c = 0; c < sideCols; c++) {
      const wz = ((c + 0.5) / sideCols - 0.5) * (d * 0.74);
      for (const s of [-1, 1]) {
        put(0.14, 1.32, 1.24, trimMat, s * (w / 2 + 0.03), wy, wz);
        put(0.18, 1.06, 0.98, glassMat, s * (w / 2 + 0.045), wy, wz);
        put(0.42, 0.07, 1.40, baseMat, s * (w / 2 + 0.20), wy + 0.76, wz);
      }
    }
  }

  // Ground floor: shop openings under a run of awnings
  for (let c = 0; c < 3; c++) {
    const wx = ((c + 0.5) / 3 - 0.5) * w * 0.92;
    put(w * 0.25, 2.1, 0.2, glassMat, wx, 1.35, front + 0.08);
    put(w * 0.28, 0.12, 1.3, c % 2 ? trimMat : shutterMat, wx, 2.68, front + 0.65, 0.2);
  }

  // Roof: stair head, water tank on legs, and a small dome on some of the tall ones
  const sx = (rng.next() - 0.5) * w * 0.3;
  put(w * 0.36, 2.5, d * 0.40, wallMat, sx, h + 1.45, -d * 0.12);
  put(w * 0.40, 0.18, d * 0.44, trimMat, sx, h + 2.78, -d * 0.12);
  if (tier > 0 && rng.chance(0.4)) {
    g.add(mesh(sphere(w * 0.17, 12), flatMat(0xe9d9b8, { roughness: 0.5 }), { x: sx, y: h + 2.95, z: -d * 0.12, cast: false }));
    g.add(mesh(cyl(0.02, 0.10, 0.9, 6), flatMat(0xd4a017, { roughness: 0.4 }), { x: sx, y: h + 2.95 + w * 0.17 + 0.35, z: -d * 0.12, cast: false }));
  }
  const tx = sx > 0 ? -w * 0.30 : w * 0.30;
  g.add(mesh(cyl(0.62, 0.62, 1.3, 10), flatMat(rng.chance(0.5) ? 0x2f86c1 : 0x3a3f47, { roughness: 0.5 }), { x: tx, y: h + 1.35, z: d * 0.18, cast: false }));
  put(1.2, 0.5, 1.2, steelMat, tx, h + 0.45, d * 0.18);

  return bakeStatic(g, { singleMesh: true });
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
  const trunk = buildGoody('boxtruck');
  trunk.userData.loot.removeFromParent();
  mergeByMaterial(trunk);
  trunk.position.y = 0.5;
  g.add(trunk);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.045, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.80, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.06;
  ring.userData.noOutline = true;
  g.add(ring);

  const glowCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.54, 0.78, 1.55, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  glowCol.position.y = 0.78;
  glowCol.userData.noOutline = true;
  g.add(glowCol);

  g.userData.ring = ring;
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
  buildBlocker, buildLowBarrier, buildOverhead, buildGapEdge, buildTram, buildCoinField,
  buildSurgeWall, buildPowerup, buildMysteryBox, buildWordLetter, setWordLetterFace,
  buildAwning, buildStall, buildCrates, buildBollard, buildBicycle, buildPuddle, buildSandbags,
  buildColumn, buildWarningLamp, buildCableSpan, buildShopfront, buildMidBuilding, buildGull, buildLighthouse,
  buildCanalTree, buildFootbridge, buildNeonCafe, buildPalmTree, buildBadshahiMosque, buildMinarEPakistan, buildBasantKite,
  buildCartoonTownBlock, buildCitySilhouette
};
