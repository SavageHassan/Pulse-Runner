import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { buildStreetTile } from './StreetKit.js';
import { getLahoreAssets } from './LahoreTextures.js';

/**
 * Sculpted Lahore street vehicles (Truck-Art Auto-Rickshaws & Vans),
 * ornate streetlamps with glowing fairy-light garlands, and traffic signals.
 */

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function cyl(rt, rb, h, seg = 10, x = 0, y = 0, z = 0, rx = 0, rz = 0) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function tint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

let vMat = null;
function vertexMat() {
  if (!vMat) {
    vMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.42, metalness: 0.2, envMapIntensity: 0.95
    });
  }
  return vMat;
}

let railDeckGeo = null;
export function buildRailTile(M) {
  const assets = getLahoreAssets();
  if (!railDeckGeo) {
    railDeckGeo = new THREE.BoxGeometry(2.34, 0.32, 6.02);
    railDeckGeo.translate(0, -0.16, 0);
  }
  const mat = assets.railTrack || new THREE.MeshStandardMaterial({ color: 0x7d7263, roughness: 0.78 });
  const mesh = new THREE.Mesh(railDeckGeo, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.userData.noOutline = true;
  return mesh;
}

/**
 * Ornate Lahore streetlamp + graceful sagging overhead fairy-light & Basant bunting garland.
 */
export function buildCatenaryMast(M, { side = 1, height = 6.2 } = {}) {
  const g = new THREE.Group();

  // Ornate emerald-iron Lahore streetlamp post with Mughal gold finial
  const postParts = [];
  postParts.push(tint(cyl(0.24, 0.34, 0.55, 8, 0, 0.27, 0), 0x1e3832));
  postParts.push(tint(cyl(0.09, 0.13, height, 8, 0, height / 2, 0), 0x18302b));
  const reach = 2.0;
  postParts.push(tint(box(reach, 0.10, 0.10, -side * (reach / 2), height - 0.35, 0), 0x18302b));
  postParts.push(tint(cyl(0.18, 0.10, 0.32, 8, -side * (reach - 0.1), height - 0.55, 0), 0xe6a832));
  postParts.push(tint(cyl(0.06, 0.18, 0.32, 8, 0, height + 0.15, 0), 0xffc83d));

  const mast = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(postParts, false), vertexMat());
  mast.castShadow = true;
  g.add(mast);

  // Glowing golden Mughal street lantern globe
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4, emissive: 0xffb830, emissiveIntensity: 2.4, roughness: 0.2
  });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), bulbMat);
  globe.position.set(-side * (reach - 0.1), height - 0.88, 0);
  g.add(globe);

  // Graceful sagging overhead fairy-light & Basant pennant garland across the street
  const spanW = 11.4;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, height - 0.45, 0),
    new THREE.Vector3(-side * spanW * 0.5, height - 1.25, 0),
    new THREE.Vector3(-side * spanW, height - 0.45, 0)
  ]);
  const wire = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 12, 0.025, 5, false),
    new THREE.MeshBasicMaterial({ color: 0x262930 })
  );
  wire.userData.noOutline = true;
  g.add(wire);

  // Alternating glowing fairy-light bulbs & colourful Basant flags along the curve
  const flagParts = [];
  const bulbParts = [];
  const colors = [0xff3366, 0xffc83d, 0x22d3ee, 0xf97316, 0xa855f7, 0x22c55e];
  for (let i = 1; i <= 11; i++) {
    const t = i / 12;
    const pt = curve.getPoint(t);
    flagParts.push(tint(box(0.42, 0.38, 0.04, pt.x, pt.y - 0.24, 0), colors[i % colors.length]));
    if (i % 2 === 1) {
      const bGeo = new THREE.SphereGeometry(0.09, 6, 5);
      bGeo.translate(pt.x, pt.y - 0.05, 0);
      bulbParts.push(bGeo);
    }
  }
  const flags = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(flagParts, false), vertexMat());
  flags.userData.noOutline = true;
  g.add(flags);

  const bulbs = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(bulbParts, false), bulbMat);
  bulbs.userData.noOutline = true;
  g.add(bulbs);

  return g;
}

/** Lahore roadside traffic signal. */
export function buildSignal(M) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(cyl(0.08, 0.11, 4.4, 8, 0, 2.2, 0), M.metalDark);
  post.castShadow = true;
  g.add(post);

  const head = new THREE.Mesh(box(0.52, 1.32, 0.40, 0, 4.05, 0), M.metalDark);
  g.add(head);

  const makeLight = (y, hex, intensity) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 8, 6),
      new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.2 })
    );
    m.position.set(0, y, -0.21);
    return m;
  };
  const red = makeLight(4.45, 0xff3b30, 1.6);
  const amber = makeLight(4.05, 0xffb830, 2.5);
  const green = makeLight(3.65, 0x22c55e, 1.2);
  g.add(red, amber, green);

  amber.name = 'signalAmber';
  return g;
}

/**
 * Sculpted Oncoming Pakistani Truck-Art Auto-Rickshaw / Suzuki Van.
 * Uses high-res 512px painted Truck-Art side panels, curved nose, golden crown, and twin headlights.
 */
const VEHICLE_ACCENTS = [
  { hood: 0x0f8a4b, crown: 0xffc72c, trim: 0xe11d74, roof: 0x1e293b },
  { hood: 0x0284c7, crown: 0xfacc15, trim: 0xf43f5e, roof: 0xf8fafc },
  { hood: 0xd97706, crown: 0x22d3ee, trim: 0xe11d48, roof: 0x18181b },
  { hood: 0xb91c1c, crown: 0xfde047, trim: 0x14b8a6, roof: 0x1e293b }
];

export function buildTrainCar(M, { livery = 0, length = 5.4 } = {}) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  const assets = getLahoreAssets();
  const pal = VEHICLE_ACCENTS[livery % VEHICLE_ACCENTS.length];
  const L = Math.min(5.4, Math.max(3.8, length));
  const W = 1.94;

  // Textured Pakistani Truck-Art painted hull (floral medallions + geometric borders!)
  const hullMat = (livery % 2 === 0 && assets.trainArt) ? assets.trainArt : assets.truckArt;
  const hullBox = new THREE.Mesh(new THREE.BoxGeometry(W, 1.48, L * 0.82), hullMat);
  hullBox.position.set(0, 1.06, 0.28);
  hullBox.castShadow = true;
  body.add(hullBox);

  const parts = [];
  // Chassis & yellow-black bumper
  parts.push(tint(box(W + 0.08, 0.26, L + 0.12, 0, 0.34, 0), 0x1c2028));
  parts.push(tint(box(W + 0.14, 0.18, 0.16, 0, 0.36, -L / 2 - 0.04), pal.crown));

  // Sculpted tapered front nose hood (classic Auto-Rickshaw / Bolan cab face!)
  parts.push(tint(box(W - 0.16, 1.04, L * 0.26, 0, 0.98, -L * 0.38), pal.hood));
  parts.push(tint(box(W - 0.44, 0.30, 0.28, 0, 0.78, -L * 0.50), pal.crown));

  // Rounded dark canopy roof with ribbed framing
  parts.push(tint(box(W - 0.10, 0.88, L * 0.84, 0, 2.02, 0.14), pal.roof));
  parts.push(tint(cyl(W * 0.44, W * 0.44, L * 0.82, 12, 0, 2.40, 0.14, Math.PI / 2, 0), pal.roof));

  // Iconic Ornate Pakistani Truck-Art Golden Crown (Taj) on top of the cab!
  parts.push(tint(box(W - 0.18, 0.28, 0.42, 0, 2.74, -L * 0.26), pal.crown));
  parts.push(tint(box(W - 0.52, 0.22, 0.26, 0, 2.94, -L * 0.26), pal.trim));
  parts.push(tint(box(0.36, 0.24, 0.20, 0, 3.10, -L * 0.26), pal.crown));

  // Glossy angled windshield + side chrome mirrors
  parts.push(tint(box(W - 0.28, 0.68, 0.12, 0, 1.98, -L * 0.34), 0x1b364d));
  parts.push(tint(box(0.14, 0.22, 0.12, -W / 2 - 0.12, 1.88, -L * 0.30), pal.crown));
  parts.push(tint(box(0.14, 0.22, 0.12, W / 2 + 0.12, 1.88, -L * 0.30), pal.crown));

  // Sturdy wheels with golden hubcaps
  const wheelZ = L * 0.32;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(tint(cyl(0.34, 0.34, 0.24, 12, sx * (W / 2 - 0.04), 0.34, sz * wheelZ, 0, Math.PI / 2), 0x16181d));
      parts.push(tint(cyl(0.18, 0.18, 0.26, 8, sx * (W / 2 - 0.04), 0.34, sz * wheelZ, 0, Math.PI / 2), pal.crown));
    }
  }

  const shell = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts, false), vertexMat());
  shell.castShadow = true;
  body.add(shell);

  // Twin bright oncoming headlights + blinking roof hazard lamp
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfffbe0, emissive: 0xffe484, emissiveIntensity: 3.0, roughness: 0.12
  });
  const hazMat = new THREE.MeshStandardMaterial({
    color: 0xff9f1c, emissive: 0xff7b00, emissiveIntensity: 2.5, roughness: 0.2
  });
  for (const sx of [-0.58, 0.58]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), headMat);
    hl.position.set(sx, 0.92, -L * 0.51);
    body.add(hl);
  }
  const roofLamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), hazMat);
  roofLamp.position.set(0, 3.24, -L * 0.26);
  body.add(roofLamp);

  body.scale.set(1.08, 1.24, 1.06);
  g.add(body);
  g.userData = { kind: 'tram', body, lamps: [roofLamp] };
  return g;
}

export function buildPlatform(M, { length = 24, side = 1 } = {}) {
  const g = new THREE.Group();
  const parts = [];
  parts.push(tint(box(3.8, 0.95, length, side * 1.9, 0.48, length / 2), 0xb89a78));
  parts.push(tint(box(0.28, 0.98, length, side * 0.14, 0.49, length / 2), 0xfacc15));
  for (let z = 3; z < length; z += 6) {
    parts.push(tint(cyl(0.12, 0.14, 4.2, 8, side * 2.1, 2.8, z), 0x166534));
  }
  parts.push(tint(box(4.2, 0.24, length, side * 2.1, 5.0, length / 2), 0x9f3c2d));
  parts.push(tint(box(4.4, 0.16, length, side * 2.1, 4.85, length / 2), 0xfacc15));
  const mesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts, false), vertexMat());
  g.add(mesh);
  return g;
}

export const RAIL = { buildRailTile, buildCatenaryMast, buildSignal, buildTrainCar, buildPlatform };
