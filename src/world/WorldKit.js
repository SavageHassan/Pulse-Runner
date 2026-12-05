import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './Materials.js';
import { getLahoreAssets } from './LahoreTextures.js';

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
  const k = `${hex}_${opts.emissive || 0}_${opts.roughness ?? 0.6}`;
  if (!flatMats.has(k)) {
    flatMats.set(k, new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts.roughness ?? 0.6,
      metalness: opts.metalness ?? 0.12,
      emissive: opts.emissive ? hex : 0x000000,
      emissiveIntensity: opts.emissive || 0
    }));
  }
  return flatMats.get(k);
}

/**
 * Authentic Pakistani street blockers (dodge left/right):
 *  - Androon Food Street: Fruit / Chai / Samosa Thela (vendor pushcart)
 *  - Anarkali & Liberty: Parked Green-Yellow Auto-Rickshaw with Truck-Art stripes
 *  - Canal Road & Gulberg: Street Vendor Kiosk / Roadblock Stall
 */
export function buildBlocker(M, beat) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  if (beat === 'flooded' || beat === 'seawall') {
    // Sculpted Parked Pakistani Auto-Rickshaw with 512px Truck-Art painted body!
    g.add(mesh(box(1.58, 0.84, 2.30), assets.truckArt, { y: 0.68 }));
    // Curved green nose fairing & chrome handlebar mudguard
    g.add(mesh(box(1.22, 0.72, 0.62), flatMat(0x0f8a4b), { y: 0.66, z: -1.25 }));
    g.add(mesh(box(0.55, 0.16, 0.55), flatMat(0xffc72c), { y: 0.52, z: -1.48 }));
    // Ribbed dark curved canopy + golden Truck-Art crown (Taj)
    g.add(mesh(box(1.50, 0.74, 1.92), flatMat(0x1e293b), { y: 1.44, z: 0.12 }));
    g.add(mesh(cyl(0.68, 0.68, 1.88, 10), flatMat(0x1e293b), { y: 1.76, z: 0.12, rx: Math.PI / 2 }));
    g.add(mesh(box(1.32, 0.22, 0.28), flatMat(0xffc72c), { y: 2.02, z: -0.68 }));
    g.add(mesh(box(0.76, 0.18, 0.20), flatMat(0xe11d74), { y: 2.18, z: -0.68 }));
    // Glossy windshield & bright headlight facing runner
    g.add(mesh(box(1.26, 0.54, 0.10), M.glass, { y: 1.38, z: -0.88, cast: false }));
    g.add(mesh(sphere(0.16, 10), M.amberLamp, { y: 0.82, z: -1.56, cast: false }));
    // 3 tyres with golden rims
    g.add(mesh(cyl(0.28, 0.28, 0.18, 10), M.rubber, { x: 0, y: 0.28, z: -1.38, rz: Math.PI / 2 }));
    g.add(mesh(cyl(0.30, 0.30, 0.20, 10), M.rubber, { x: -0.78, y: 0.30, z: 0.72, rz: Math.PI / 2 }));
    g.add(mesh(cyl(0.30, 0.30, 0.20, 10), M.rubber, { x: 0.78, y: 0.30, z: 0.72, rz: Math.PI / 2 }));
    g.add(mesh(box(1.66, 0.16, 0.14), chevrons(), { y: 0.24, z: -1.56 }));
  } else if (beat === 'viaduct' || beat === 'surge') {
    // Painted Truck-Art Lahore Street Vendor Kiosk
    g.add(mesh(box(1.90, 1.08, 1.48), assets.truckArt, { y: 0.60 }));
    g.add(mesh(box(1.98, 0.16, 1.56), flatMat(0xffc72c), { y: 1.16 }));
    g.add(mesh(box(1.92, 0.20, 0.16), chevrons(), { y: 0.20, z: -0.78 }));
    g.add(mesh(cyl(0.05, 0.05, 1.2, 8), M.steel, { x: -0.88, y: 1.72, z: -0.64 }));
    g.add(mesh(cyl(0.05, 0.05, 1.2, 8), M.steel, { x: 0.88, y: 1.72, z: -0.64 }));
    g.add(mesh(box(2.12, 0.14, 1.70), assets.awnings[0], { y: 2.32, rx: -0.10 }));
    g.add(mesh(sphere(0.13, 8), M.amberLamp, { y: 2.12, z: -0.64, cast: false }));
    g.add(mesh(cyl(0.16, 0.20, 0.44, 10), flatMat(0xffc72c, { roughness: 0.25, metalness: 0.7 }), { x: -0.45, y: 1.44 }));
    g.add(mesh(box(0.58, 0.28, 0.48), flatMat(0xe11d48), { x: 0.36, y: 1.36 }));
  } else {
    // Sculpted Androon Food Street Fruit & Chai Thela (Pushcart with spoked wheels & mangoes!)
    g.add(mesh(box(1.86, 0.22, 1.58), M.woodDark, { y: 0.64 }));
    g.add(mesh(box(1.76, 0.28, 1.46), M.wood, { y: 0.86 }));
    // Pushcart wooden handles extending out the back
    g.add(mesh(cyl(0.04, 0.04, 0.8, 6), M.woodDark, { x: -0.75, y: 0.76, z: 1.05, rx: Math.PI / 2 }));
    g.add(mesh(cyl(0.04, 0.04, 0.8, 6), M.woodDark, { x: 0.75, y: 0.76, z: 1.05, rx: Math.PI / 2 }));
    // Large wooden spoked wheels (outer rim + hub + cross spokes)
    const wheelRim = new THREE.TorusGeometry(0.36, 0.045, 6, 14);
    for (const sx of [-0.94, 0.94]) {
      for (const sz of [-0.48, 0.48]) {
        g.add(mesh(wheelRim, M.woodDark, { x: sx, y: 0.38, z: sz, ry: Math.PI / 2 }));
        g.add(mesh(box(0.05, 0.68, 0.05), M.wood, { x: sx, y: 0.38, z: sz }));
        g.add(mesh(box(0.05, 0.05, 0.68), M.wood, { x: sx, y: 0.38, z: sz }));
      }
    }
    // Pyramids of vibrant Pakistani mangoes, oranges & watermelons + gleaming brass samovar!
    const mangoMat = flatMat(0xffb703, { roughness: 0.4 });
    const orangeMat = flatMat(0xfb5607, { roughness: 0.45 });
    const melonMat = flatMat(0x16a34a, { roughness: 0.45 });
    for (const [x, y, z] of [[-0.55, 1.12, -0.3], [-0.35, 1.12, -0.3], [-0.45, 1.28, -0.3]]) {
      g.add(mesh(sphere(0.16, 8), mangoMat, { x, y, z }));
    }
    for (const [x, y, z] of [[-0.02, 1.12, -0.25], [0.16, 1.12, -0.25], [0.07, 1.27, -0.25]]) {
      g.add(mesh(sphere(0.15, 8), orangeMat, { x, y, z }));
    }
    g.add(mesh(sphere(0.24, 9), melonMat, { x: 0.56, y: 1.16, z: -0.22 }));
    g.add(mesh(cyl(0.16, 0.22, 0.52, 10), flatMat(0xffc83d, { roughness: 0.22, metalness: 0.78 }), { x: 0.40, y: 1.28, z: 0.38 }));
    // Vibrant striped scalloped bazaar umbrella + warm bulb
    g.add(mesh(cyl(0.045, 0.045, 1.75, 8), M.steel, { y: 1.62 }));
    g.add(mesh(cyl(0.12, 1.28, 0.48, 10), assets.awnings[0], { y: 2.45 }));
    g.add(mesh(sphere(0.12, 8), M.amberLamp, { y: 2.14, z: -0.45, cast: false }));
    g.add(mesh(box(1.88, 0.18, 0.16), chevrons(), { y: 0.22, z: -0.84 }));
  }
  g.scale.set(1.12, 1.16, 1.05);
  g.userData.kind = 'blocker';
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

export function buildCapsule(M) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  // Gleaming Subway Surfers-style embossed golden coin!
  const coin = new THREE.Group();
  const faceMat = assets.coinFace || assets.goldCoin;
  const disc = mesh(cyl(0.16, 0.16, 0.048, 18), [assets.goldCoin, faceMat, faceMat], { rx: Math.PI / 2, cast: false });
  const rim = mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 18), assets.goldCoin, { cast: false });
  coin.add(disc, rim);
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

/** Lush green neem / banyan tree for Canal Road. */
export function buildCanalTree(M, rng) {
  const g = new THREE.Group();
  const h = 3.2 + rng.next() * 1.4;
  g.add(mesh(cyl(0.24, 0.38, h, 8), flatMat(0x5c3d28, { roughness: 0.9 }), { y: h / 2, cast: false }));
  const leafColors = [0x1f7a44, 0x288c4e, 0x186637];
  const c1 = flatMat(leafColors[Math.floor(rng.next() * leafColors.length)], { roughness: 0.85 });
  const c2 = flatMat(0x34a85a, { roughness: 0.85 });
  g.add(mesh(sphere(1.85, 10), c1, { y: h + 1.1, cast: false }));
  g.add(mesh(sphere(1.35, 9), c2, { x: 1.0, y: h + 0.6, z: 0.5, cast: false }));
  g.add(mesh(sphere(1.25, 9), c1, { x: -0.95, y: h + 0.8, z: -0.45, cast: false }));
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

/** Stylish roadside palm tree for Gulberg / Liberty boulevards. */
export function buildPalmTree(M, rng) {
  const g = new THREE.Group();
  const h = 5.0 + rng.next() * 1.4;
  g.add(mesh(cyl(0.16, 0.28, h, 8), flatMat(0x6b4c35, { roughness: 0.9 }), { y: h / 2, cast: false }));
  const frondMat = flatMat(0x1e7f4c, { roughness: 0.8 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const frond = mesh(box(0.42, 0.08, 2.2), frondMat, {
      x: Math.sin(a) * 1.0, y: h + 0.15, z: Math.cos(a) * 1.0, rx: 0.32, ry: a, cast: false
    });
    g.add(frond);
  }
  return g;
}

/** Iconic Badshahi Mosque silhouette for the Lahore horizon (3 marble domes + 4 red minarets). */
export function buildBadshahiMosque(M) {
  const g = new THREE.Group();
  const redStone = flatMat(0x9f3c2d, { roughness: 0.85 });
  const marble = flatMat(0xf5efe6, { roughness: 0.45 });
  const gold = flatMat(0xffc83d, { emissive: 0.6, roughness: 0.3 });

  // Main sandstone sanctuary plinth & facade
  g.add(mesh(box(52, 16, 22), redStone, { y: 8, cast: false }));
  g.add(mesh(box(18, 22, 23), redStone, { y: 11, cast: false }));
  // Three iconic bulbous white marble domes
  g.add(mesh(sphere(9.5, 14), marble, { y: 24, cast: false }));
  g.add(mesh(cyl(0.35, 0.8, 5, 8), gold, { y: 34, cast: false }));
  for (const sx of [-16, 16]) {
    g.add(mesh(sphere(6.2, 12), marble, { x: sx, y: 20, cast: false }));
    g.add(mesh(cyl(0.25, 0.6, 3.5, 8), gold, { x: sx, y: 27, cast: false }));
  }
  // Four corner sandstone minarets with marble cupolas
  for (const sx of [-32, 32]) {
    for (const sz of [-12, 12]) {
      g.add(mesh(cyl(1.8, 2.6, 44, 10), redStone, { x: sx, y: 22, z: sz, cast: false }));
      g.add(mesh(sphere(2.4, 10), marble, { x: sx, y: 45, z: sz, cast: false }));
      g.add(mesh(cyl(0.2, 0.5, 3, 6), gold, { x: sx, y: 48, z: sz, cast: false }));
    }
  }
  return g;
}

/** Iconic Minar-e-Pakistan tower for the Lahore skyline. */
export function buildMinarEPakistan(M) {
  const g = new THREE.Group();
  const stone = flatMat(0xe5ddd0, { roughness: 0.65 });
  const petal = flatMat(0xc4b8a4, { roughness: 0.7 });
  const lamp = flatMat(0xffd15c, { emissive: 1.5, roughness: 0.2 });

  g.add(mesh(cyl(9, 13, 6, 10), petal, { y: 3, cast: false }));
  g.add(mesh(cyl(4.5, 8.5, 12, 10), stone, { y: 12, cast: false }));
  g.add(mesh(cyl(2.2, 4.2, 38, 10), stone, { y: 37, cast: false }));
  g.add(mesh(sphere(3.0, 10), stone, { y: 57, cast: false }));
  g.add(mesh(cyl(0.3, 0.8, 7, 8), lamp, { y: 62, cast: false }));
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

/**
 * Power-up pickup. Shape carries the identity first (ring / shell / arrow /
 * cluster), colour second, so the four read apart for colour-blind players and
 * at speed.
 */
export function buildPowerup(M, kind = 'magnet') {
  const g = new THREE.Group();
  const core = new THREE.Group();

  const colors = {
    magnet: 0xef4444, jetpack: 0x38bdf8, sneakers: 0xa3e635,
    shield: 0x60a5fa, boost: 0xffb24d, rickshaw: 0x22c55e, double: 0xffd400
  };
  const col = colors[kind] || 0xffd400;
  const glowMat = (hex, intensity = 1.4) => new THREE.MeshStandardMaterial({
    color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.25, metalness: 0.35
  });

  if (kind === 'magnet') {
    // Iconic Red & Silver U-shaped Horseshoe Magnet!
    const arch = mesh(new THREE.TorusGeometry(0.32, 0.11, 10, 18, Math.PI), glowMat(0xef4444, 1.1), { y: 0.08, cast: false });
    const legL = mesh(box(0.20, 0.30, 0.20), glowMat(0xef4444, 1.0), { x: -0.32, y: -0.08, cast: false });
    const legR = mesh(box(0.20, 0.30, 0.20), glowMat(0xef4444, 1.0), { x: 0.32, y: -0.08, cast: false });
    const tipL = mesh(box(0.22, 0.14, 0.22), glowMat(0xe2e8f0, 1.2), { x: -0.32, y: -0.26, cast: false });
    const tipR = mesh(box(0.22, 0.14, 0.22), glowMat(0xe2e8f0, 1.2), { x: 0.32, y: -0.26, cast: false });
    core.add(arch, legL, legR, tipL, tipR);
  } else if (kind === 'jetpack') {
    // Twin Emerald & Gold Rocket Jetpack with orange flame cones!
    for (const sx of [-0.18, 0.18]) {
      core.add(mesh(cyl(0.12, 0.13, 0.56, 10), glowMat(0x0ea5e9, 1.1), { x: sx, y: 0.05, cast: false }));
      core.add(mesh(sphere(0.13, 8), glowMat(0xfacc15, 1.4), { x: sx, y: 0.33, cast: false }));
      core.add(mesh(new THREE.ConeGeometry(0.11, 0.30, 8), glowMat(0xf97316, 2.0), { x: sx, y: -0.34, rx: Math.PI, cast: false }));
    }
    core.add(mesh(box(0.42, 0.16, 0.16), glowMat(0xfacc15, 1.0), { y: 0.08, cast: false }));
  } else if (kind === 'sneakers') {
    // Oversized Neon-Lime & White High-Top Super Sneakers!
    core.add(mesh(box(0.32, 0.26, 0.62), glowMat(0x84cc16, 1.2), { y: 0.04, cast: false }));
    core.add(mesh(box(0.36, 0.12, 0.66), glowMat(0xffffff, 1.2), { y: -0.14, cast: false }));
    core.add(mesh(box(0.30, 0.28, 0.30), glowMat(0xa3e635, 1.2), { y: 0.24, z: -0.14, cast: false }));
    core.add(mesh(box(0.46, 0.12, 0.22), glowMat(0xfacc15, 1.5), { y: 0.24, z: -0.14, cast: false }));
  } else if (kind === 'rickshaw') {
    // Miniature Glowing Green & Gold Auto-Rickshaw!
    core.add(mesh(box(0.56, 0.32, 0.72), glowMat(0x16a34a, 1.2), { y: -0.02, cast: false }));
    core.add(mesh(box(0.52, 0.28, 0.54), glowMat(0xfacc15, 1.4), { y: 0.24, z: 0.04, cast: false }));
    core.add(mesh(sphere(0.12, 8), glowMat(0xfff3b0, 2.0), { y: 0.02, z: -0.38, cast: false }));
  } else if (kind === 'shield') {
    // Glowing Cyan Energy Shield Emblem!
    core.add(mesh(new THREE.OctahedronGeometry(0.42, 0), glowMat(0x38bdf8, 1.4), { cast: false }));
    core.add(mesh(new THREE.TorusGeometry(0.46, 0.055, 8, 18), glowMat(0xe0f2fe, 1.8), { cast: false }));
  } else if (kind === 'boost') {
    // Golden Lahore Express Lightning Chevron!
    core.add(mesh(new THREE.ConeGeometry(0.32, 0.72, 6), glowMat(0xffb24d, 1.5), { rx: -Math.PI / 2, cast: false }));
    core.add(mesh(new THREE.TorusGeometry(0.44, 0.05, 8, 16), glowMat(0xfef08a, 1.6), { cast: false }));
  } else {
    // Gleaming 2X Golden Star Medallion!
    core.add(mesh(new THREE.IcosahedronGeometry(0.38, 0), glowMat(0xffd400, 1.5), { cast: false }));
    core.add(mesh(new THREE.TorusGeometry(0.48, 0.05, 8, 18), glowMat(0xfffbeb, 1.6), { cast: false }));
  }

  g.add(core);
  // Bright spinning Subway Surfers pickup halo ring + vertical glowing beam!
  const ringMat = glowMat(col, 1.8);
  const ring = mesh(new THREE.TorusGeometry(0.62, 0.04, 8, 22), ringMat, { rx: Math.PI / 2, y: -0.35, cast: false });
  g.add(ring);
  // Radiant Subway Surfers golden starburst light-rays behind every power-up so it pops from 40m away!
  const burst = new THREE.Group();
  const rayMat = new THREE.MeshBasicMaterial({ color: 0xffe04a, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const ray = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 1.55), rayMat);
    ray.rotation.z = (i * Math.PI) / 6;
    burst.add(ray);
  }
  burst.position.set(0, 0.06, 0.12);
  g.add(burst);
  g.scale.setScalar(0.92);
  g.userData = { kind, core, ring, burst, mat: ringMat };
  return g;
}

export const KIT = {
  buildBlocker, buildLowBarrier, buildOverhead, buildGapEdge, buildTram, buildCapsule,
  buildSurgeWall, buildPowerup,
  buildAwning, buildStall, buildCrates, buildBollard, buildBicycle, buildPuddle, buildSandbags,
  buildColumn, buildWarningLamp, buildCableSpan, buildShopfront, buildMidBuilding, buildGull, buildLighthouse,
  buildCanalTree, buildFootbridge, buildNeonCafe, buildPalmTree, buildBadshahiMosque, buildMinarEPakistan, buildBasantKite
};
