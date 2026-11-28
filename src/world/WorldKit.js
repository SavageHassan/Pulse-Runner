import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './Materials.js';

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

export function buildBlocker(M, beat) {
  const g = new THREE.Group();
  if (beat === 'viaduct' || beat === 'surge') {
    // maintenance barrier: steel frame + hazard panel
    g.add(mesh(box(1.9, 1.5, 0.28), chevrons(), { y: 0.75 }));
    g.add(mesh(box(0.14, 1.0, 0.14), M.steel, { x: -0.85, y: 0.5 }));
    g.add(mesh(box(0.14, 1.0, 0.14), M.steel, { x: 0.85, y: 0.5 }));
    g.add(mesh(sphere(0.1, 8), M.amberLamp, { y: 1.62, cast: false }));
  } else if (beat === 'flooded' || beat === 'seawall') {
    // sandbag stack
    for (let r = 0; r < 3; r++) {
      const n = 3 - r;
      for (let i = 0; i < n; i++) {
        g.add(mesh(box(0.62, 0.3, 0.5), r % 2 ? M.concreteDark : M.concrete, {
          x: (i - (n - 1) / 2) * 0.64, y: 0.16 + r * 0.3, z: (r % 2 ? 0.04 : -0.04), rz: (i - 1) * 0.04
        }));
      }
    }
    g.add(mesh(box(1.9, 0.14, 0.3), M.hazLow, { y: 1.02 }));
  } else {
    // market: stacked crates + a strapped bundle
    g.add(mesh(box(0.9, 0.9, 0.9), M.wood, { x: -0.45, y: 0.45 }));
    g.add(mesh(box(0.9, 0.9, 0.9), M.woodDark, { x: 0.45, y: 0.45, ry: 0.12 }));
    g.add(mesh(box(0.8, 0.7, 0.8), M.wood, { x: -0.3, y: 1.25, ry: -0.18 }));
    g.add(mesh(box(1.86, 0.2, 0.22), chevrons(), { y: 0.12, z: 0.5 }));
    g.add(mesh(box(1.0, 0.1, 0.95), M.canvasTeal, { x: 0.45, y: 0.95 }));
  }
  g.userData.kind = 'blocker';
  return g;
}

export function buildLowBarrier(M, beat) {
  const g = new THREE.Group();
  // Knee height on the courier: clearly something you hurdle, never duck.
  g.add(mesh(box(2.0, 0.42, 0.36), beat === 'market' ? M.wood : M.concreteDark, { y: 0.21 }));
  g.add(mesh(box(2.06, 0.12, 0.44), M.hazLow, { y: 0.47 }));          // bright cap = jump
  g.add(mesh(box(2.06, 0.1, 0.1), chevrons(), { y: 0.06, z: 0.24 }));
  g.add(mesh(box(0.12, 0.26, 0.12), M.steel, { x: -0.95, y: 0.13, z: 0.25 }));
  g.add(mesh(box(0.12, 0.26, 0.12), M.steel, { x: 0.95, y: 0.13, z: 0.25 }));
  g.userData.kind = 'low';
  return g;
}

export function buildOverhead(M, beat) {
  const g = new THREE.Group();
  // Bar height is set from the courier, not picked by eye. The courier runs
  // at ~1.45 m and its slide pose drops under ~0.7 m, so the underside of the
  // bar sits at 1.00 m: unmistakably below head height, so you cannot run
  // through it, and comfortably above the slide, so you always fit under it.
  const y = 1.15;
  g.add(mesh(box(2.3, 0.3, 0.3), M.hazOver, { y }));                   // the bar you slide under
  g.add(mesh(box(2.4, 0.1, 0.42), chevrons(), { y: y - 0.2 }));
  g.add(mesh(box(0.18, 1.15, 0.18), M.metal, { x: -1.1, y: 0.57 }));
  g.add(mesh(box(0.18, 1.15, 0.18), M.metal, { x: 1.1, y: 0.57 }));
  g.add(mesh(sphere(0.09, 8), M.amberLamp, { x: -1.1, y: 1.38, cast: false }));
  g.add(mesh(sphere(0.09, 8), M.amberLamp, { x: 1.1, y: 1.38, cast: false }));
  if (beat === 'market' || beat === 'flooded') {
    g.add(mesh(box(2.2, 0.06, 1.0), M.canvasStripe, { y: y + 0.4, rx: -0.12, cast: false }));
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
  const core = mesh(cyl(0.11, 0.11, 0.3, 8), M.capsule, { rx: Math.PI / 2, cast: false });
  g.add(core);
  const ring = mesh(new THREE.TorusGeometry(0.21, 0.02, 6, 14), M.seaGlass, { cast: false });
  g.add(ring);
  g.userData.kind = 'capsule';
  g.userData.spin = [core, ring];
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
  g.userData.lamp = lamp;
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

export function buildShopfront(M, rng, h = 5.5) {
  const g = new THREE.Group();
  const w = 3.4 + rng.next() * 1.6;
  const body = M.building[Math.floor(rng.next() * M.building.length)];
  // Buildings do not cast shadows. They line both sides of a narrow street, so
  // with a low sun they put the entire playable deck in shade and the track
  // stopped being readable. Props and the courier still cast, which is what
  // actually grounds things.
  g.add(mesh(box(w, h, 3.2), body, { y: h / 2, cast: false }));
  g.add(mesh(box(w + 0.3, 0.4, 3.4), M.tile, { y: h + 0.2, cast: false }));
  // lit shopfront glass
  g.add(mesh(box(w * 0.74, 1.9, 0.12), M.windows, { y: 1.3, z: 1.66, cast: false }));
  g.add(mesh(box(w * 0.82, 0.42, 0.2), M.shopfront[Math.floor(rng.next() * M.shopfront.length)], { y: 2.5, z: 1.66, cast: false }));
  // hanging sign board, projecting over the street
  if (rng.chance(0.65)) {
    const sign = mesh(box(0.9, 0.62, 0.08), M.sign, { x: (rng.next() - 0.5) * w * 0.5, y: 3.0, z: 2.25, ry: Math.PI / 2, cast: false });
    g.add(sign);
    g.add(mesh(box(0.05, 0.05, 0.75), M.metalDark, { x: sign.position.x, y: 3.35, z: 1.95, cast: false }));
  }
  // upper windows + shutters
  for (let i = 0; i < 2; i++) {
    g.add(mesh(box(0.8, 1.0, 0.1), M.windows, { x: -w / 4 + i * (w / 2), y: 3.7, z: 1.63, cast: false }));
    g.add(mesh(box(0.92, 0.14, 0.16), M.metal, { x: -w / 4 + i * (w / 2), y: 4.3, z: 1.64, cast: false }));
  }
  // rooftop clutter breaks the flat skyline
  if (rng.chance(0.6)) g.add(mesh(box(0.8, 0.6, 0.8), M.metal, { x: (rng.next() - 0.5) * w * 0.5, y: h + 0.6, cast: false }));
  if (rng.chance(0.5)) g.add(mesh(cyl(0.12, 0.12, 1.4, 7), M.metalDark, { x: (rng.next() - 0.5) * w * 0.6, y: h + 1.0, cast: false }));
  if (rng.chance(0.5)) g.add(mesh(box(w * 0.5, 0.08, 0.5), M.canvasTeal, { y: 3.1, z: 1.8, cast: false }));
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
  g.userData.lamp = lamp;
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
  const spec = {
    magnet: { geo: () => new THREE.TorusGeometry(0.26, 0.085, 10, 18), color: 0x8fd3c7 },
    shield: { geo: () => new THREE.OctahedronGeometry(0.34, 0), color: 0x9fd0ff },
    boost: { geo: () => new THREE.ConeGeometry(0.26, 0.6, 10), color: 0xffb24d },
    double: { geo: () => new THREE.IcosahedronGeometry(0.3, 0), color: 0xffd400 }
  }[kind] || { geo: () => new THREE.OctahedronGeometry(0.3, 0), color: 0xffffff };

  const mat = new THREE.MeshStandardMaterial({
    color: spec.color, emissive: spec.color, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.2
  });
  const core = new THREE.Mesh(spec.geo(), mat);
  if (kind === 'boost') core.rotation.x = -Math.PI / 2;
  core.castShadow = false;
  g.add(core);

  // containment ring so every power-up shares a family silhouette
  const ring = mesh(new THREE.TorusGeometry(0.46, 0.022, 6, 22), mat, { rx: Math.PI / 2, cast: false });
  g.add(ring);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 10, 8),
    new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.1, depthWrite: false })
  );
  g.add(halo);

  g.userData = { kind, core, ring, halo, mat };
  return g;
}

export const KIT = {
  buildBlocker, buildLowBarrier, buildOverhead, buildGapEdge, buildTram, buildCapsule,
  buildSurgeWall, buildPowerup,
  buildAwning, buildStall, buildCrates, buildBollard, buildBicycle, buildPuddle, buildSandbags,
  buildColumn, buildWarningLamp, buildCableSpan, buildShopfront, buildMidBuilding, buildGull, buildLighthouse
};
