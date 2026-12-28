import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { bakeStatic, hash3 } from './StaticBake.js';
import { broadleafGeometry, columnTreeGeometry } from './Foliage.js';

/**
 * City Set - Proto Series Architectural Scenery Kit for Lahore Streets.
 *
 * Clean, stylized modular low-poly buildings inspired by the BitGem
 * Proto-Series city aesthetic: stepped architectural setbacks, crisp flat
 * roof parapets, recessed framed windows with sills & mullions, cantilevered
 * balconies, AC condenser units, rooftop stairwell shafts & HVAC units,
 * ground-level glazed storefronts, and clean planter boxes.
 */

const geoCache = new Map();
const matCache = new Map();

/**
 * Buildings use plain boxes: a bevelled box is 300 triangles against 12, and at
 * street distance the bevel is under a pixel. Only hedges keep a soft edge.
 */
function box(w, h, d, r = 0) {
  const k = `b_${w}_${h}_${d}_${r >= 0.08}`;
  if (!geoCache.has(k)) {
    geoCache.set(k, r >= 0.08
      ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, Math.min(w, h, d) * 0.32))
      : new THREE.BoxGeometry(w, h, d, w > 8 ? Math.ceil(w / 4) : 1, 1, d > 8 ? Math.ceil(d / 4) : 1));   // long pieces bend with the hills
  }
  return geoCache.get(k);
}
function cyl(rt, rb, h, seg = 10) {
  const k = `c_${rt}_${rb}_${h}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.CylinderGeometry(rt, rb, h, seg));
  return geoCache.get(k);
}
function sph(r, seg = 12) {
  const k = `s_${r}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)));
  return geoCache.get(k);
}
function cone(r, h, seg = 8) {
  const k = `cn_${r}_${h}_${seg}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.ConeGeometry(r, h, seg));
  return geoCache.get(k);
}

function mat(hex, { roughness = 0.72, metalness = 0.06, emissive = 0, emissiveColor = null, opacity = 1 } = {}) {
  const k = `${hex}_${roughness}_${metalness}_${emissive}_${emissiveColor}_${opacity}`;
  if (!matCache.has(k)) {
    matCache.set(k, new THREE.MeshStandardMaterial({
      color: hex,
      roughness,
      metalness,
      emissive: emissive ? (emissiveColor ?? hex) : 0x000000,
      emissiveIntensity: emissive,
      transparent: opacity < 1,
      opacity
    }));
  }
  return matCache.get(k);
}

function add(parent, geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

function addWarmLightPool() {
  // Intentionally disabled: clean City Set - Proto Series sunlit surfaces without yellow ground blobs
}

/** Crisp glazed Mughal tile mosaic accent panel */
let kashikariMat = null;
function getKashikariMat() {
  if (kashikariMat) return kashikariMat;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e7c38a';
  ctx.fillRect(0, 0, 256, 256);

  const step = 64;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      ctx.fillStyle = '#fff8ec';
      ctx.fillRect(x + 4, y + 4, step - 8, step - 8);
      const teal = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = teal ? '#0d9488' : '#0369a1';
      ctx.fillRect(x + 8, y + 8, step - 16, step - 16);
      const cx = x + step / 2;
      const cy = y + step / 2;
      ctx.fillStyle = '#fde047';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillRect(-9, -9, 18, 18);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-9, -9, 18, 18);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  kashikariMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.56, metalness: 0.08 });
  return kashikariMat;
}

/** Crisp white & brass GPO Clock Face texture */
let clockMat = null;
function getClockMat() {
  if (clockMat) return clockMat;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fffdf7';
  ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 8; ctx.stroke();
  ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
    ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
    ctx.stroke();
  }
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64, 28); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(94, 58); ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  clockMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffe4a0, emissiveIntensity: 0.25, roughness: 0.3 });
  return clockMat;
}

const SHUTTERS = [0x2f6f62, 0x8a4b2a, 0x2b5f8a, 0x7a3b3b];

/** Proto-Series clean recessed window row with light sill, crisp frame, cool dark-slate/sky glass & muntins */
function addProtoWindowRow(g, {
  width, y, zFront, cols = 3, winW = 1.25, winH = 1.45,
  frameM, glassM, sillM, acUnit = false, acMat = null
}) {
  for (let c = 0; c < cols; c++) {
    const wx = ((c + 0.5) / cols - 0.5) * (width * 0.78);
    add(g, box(winW + 0.18, winH + 0.16, 0.16, 0.02), frameM, { x: wx, y, z: zFront + 0.03 });
    // Wooden shutters folded back against the wall, and a chajja shading the pane
    if (sillM) {
      const shutterM = mat(SHUTTERS[Math.floor(hash3(width, y, 1) * SHUTTERS.length)], { roughness: 0.74 });
      for (const sx of [-1, 1]) add(g, box(0.26, winH, 0.08), shutterM, { x: wx + sx * (winW / 2 + 0.24), y, z: zFront + 0.07 });
      add(g, box(winW + 0.62, 0.07, 0.46), sillM, { x: wx, y: y + winH / 2 + 0.20, z: zFront + 0.22, rx: 0.22 });
    }
    add(g, box(winW - 0.06, winH - 0.08, 0.19, 0.015), glassM, { x: wx, y, z: zFront + 0.04 });
    add(g, box(0.08, winH - 0.04, 0.22, 0.01), frameM, { x: wx, y, z: zFront + 0.05 });
    add(g, box(winW, 0.07, 0.22, 0.01), frameM, { x: wx, y: y + 0.16, z: zFront + 0.05 });
    add(g, box(winW + 0.30, 0.13, 0.28, 0.02), sillM || frameM, { x: wx, y: y - winH / 2 - 0.05, z: zFront + 0.09 });
    if (acUnit && acMat && c === cols - 1) {
      add(g, box(0.56, 0.38, 0.32, 0.02), acMat, { x: wx + 0.32, y: y - winH / 2 - 0.28, z: zFront + 0.16 });
      add(g, cyl(0.12, 0.12, 0.35, 10), mat(0x334155), { x: wx + 0.24, y: y - winH / 2 - 0.28, z: zFront + 0.17, rx: Math.PI / 2 });
    }
  }
}

/** Rooftop Proto-Series details: penthouse stairwell box, HVAC units, helipad or water tank */
function addProtoRooftop(g, w, h, d, trimM, accentM, variant = 0) {
  const roofFloorM = mat(0x64748b, { roughness: 0.88 });
  const hvacM = mat(0xcbd5e1, { roughness: 0.55, metalness: 0.18 });
  const fanDarkM = mat(0x334155, { roughness: 0.5 });

  add(g, box(w + 0.26, 0.28, d + 0.26, 0.02), trimM, { y: h + 0.14 });
  add(g, box(w - 0.28, 0.16, d - 0.28, 0.01), roofFloorM, { y: h + 0.26 });

  if (variant % 3 === 0) {
    add(g, box(w * 0.36, 1.65, d * 0.40, 0.04), trimM, { x: -w * 0.22, y: h + 1.05, z: -0.2 });
    add(g, box(w * 0.40, 0.22, d * 0.44, 0.02), accentM, { x: -w * 0.22, y: h + 1.95, z: -0.2 });
    add(g, box(1.05, 0.62, 0.88, 0.03), hvacM, { x: w * 0.22, y: h + 0.60, z: 0.3 });
    add(g, cyl(0.30, 0.30, 0.66, 10), fanDarkM, { x: w * 0.22, y: h + 0.62, z: 0.3 });
  } else if (variant % 3 === 1) {
    const sw = w * 0.72;
    const sd = d * 0.72;
    add(g, box(sw, 2.1, sd, 0.05), accentM, { y: h + 1.25 });
    add(g, box(sw + 0.28, 0.24, sd + 0.28, 0.03), trimM, { y: h + 2.38 });
    add(g, box(0.90, 0.54, 0.80, 0.02), hvacM, { x: 0.8, y: h + 2.74, z: -0.3 });
  } else {
    add(g, cyl(0.55, 0.55, 1.20, 12), mat(0x0ea5e9, { roughness: 0.48 }), { x: -w * 0.24, y: h + 0.90, z: -0.3 });
    add(g, box(1.3, 0.48, 1.0, 0.02), hvacM, { x: w * 0.20, y: h + 0.55, z: 0.2 });
    add(g, box(1.4, 0.26, 0.85, 0.02), mat(0x7dd3fc, { roughness: 0.22, metalness: 0.25 }), { x: 0.0, y: h + 0.42, z: 0.8 });
  }
}

/** The arc of a hanging wire between two points, `sag` metres deep. */
function wire(a, b, sag, r = 0.025) {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag * 2;
  return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 8, r, 4);
}

/** What years of living there add to a plain block, grown from a seed: drainpipes, AC units, a dish, wires and washing on the roof. */
function addLivedIn(g, w, h, d, seed) {
  const roll = (n) => hash3(seed, n, w), at = (x, y, z) => new THREE.Vector3(x, y, z);
  const pipeM = mat(0x8f979c, { roughness: 0.42, metalness: 0.75 }), acM = mat(0xe4e2da, { roughness: 0.46, metalness: 0.25 });
  const darkM = mat(0x262a2f, { roughness: 0.6, metalness: 0.4 }), wireM = mat(0x1b1d20, { roughness: 0.7 });
  const front = d / 2;

  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.16);
    add(g, cyl(0.07, 0.07, h - 0.4, 7), pipeM, { x, y: h / 2, z: front + 0.24 });
    for (let y = 2.2; y < h; y += 3) add(g, box(0.24, 0.06, 0.26), darkM, { x, y, z: front + 0.16 });
    // Down the side walls, on brackets
    for (let y = 5.2, n = 0; y < h - 1; y += 3, n++) {
      if (roll(n * 7 + s) < 0.45) continue;
      const z = (roll(n * 5 + s * 3) - 0.5) * d * 0.55, side = s * (w / 2 + 0.36);
      add(g, box(0.44, 0.62, 0.9), acM, { x: side, y, z });
      add(g, cyl(0.24, 0.24, 0.05, 12), darkM, { x: side + s * 0.22, y, z: z - 0.12, rz: Math.PI / 2 });
      add(g, box(0.5, 0.05, 0.7), darkM, { x: side - s * 0.05, y: y - 0.36, z });
    }
  }

  // The tangle over the shop fronts
  for (let i = 0; i < 4; i++) {
    const y = 3.75 + i * 0.09, x = w * (roll(i + 40) - 0.5) * 0.5;
    add(g, wire(at(-w / 2, y, front + 0.42), at(x, y + 0.12, front + 0.46), 0.14 + roll(i + 50) * 0.2), wireM);
    add(g, wire(at(x, y + 0.12, front + 0.46), at(w / 2, y, front + 0.42), 0.14 + roll(i + 60) * 0.2), wireM);
  }

  // Out along the bowl and back along its other face
  const bowl = [0, 0.2, 0.4, 0.56, 0.66], rim = (r, drop) => new THREE.Vector2(r, r * r * 0.55 - drop);
  const dish = new THREE.LatheGeometry([...bowl.map((r) => rim(r, 0.03)), ...bowl.reverse().map((r) => rim(r, 0))], 14);
  const dx = w * (roll(70) < 0.5 ? -0.36 : 0.36);
  add(g, dish, acM, { x: dx, y: h + 1.05, z: front - 0.7, rx: 1.05 });
  add(g, cyl(0.04, 0.05, 0.9, 6), pipeM, { x: dx, y: h + 0.6, z: front - 0.75 });

  const y = h + 1.75, z = front - 0.5, from = -dx * 0.9, to = dx * 0.45, cloth = [0xc8443a, 0xf2ead8, 0x2f7f8f, 0xe0a32e, 0x6a4c93];
  for (const x of [from, to]) add(g, cyl(0.035, 0.035, 1.7, 6), pipeM, { x, y: h + 1.0, z });
  add(g, wire(at(from, y, z), at(to, y, z), 0.12, 0.014), wireM);
  for (let i = 0; i < 4; i++) {
    const t = (i + 0.7) / 4.4, tall = 0.6 + roll(i + 80) * 0.5;
    add(g, box(0.5, Math.round(tall * 10) / 10, 0.03), mat(cloth[Math.floor(roll(i + 90) * cloth.length)], { roughness: 0.95 }),
      { x: from + (to - from) * t, y: y - 0.1 - tall / 2, z, rx: (roll(i + 95) - 0.5) * 0.3 });
  }
}

/** Clean Proto-Series sidewalk planter box with manicured low-poly hedge */
function addProtoPlanter(g, x, z, width = 1.6) {
  const potM = mat(0xd6d3d1, { roughness: 0.82 });
  const hedgeM = mat(0x2e8b57, { roughness: 0.78 });
  const hedgeTopM = mat(0x4ade80, { roughness: 0.76 });
  add(g, box(width, 0.36, 0.66, 0.03), potM, { x, y: 0.40, z });
  add(g, box(width - 0.16, 0.44, 0.50, 0.08), hedgeM, { x, y: 0.70, z });
  add(g, box(width - 0.34, 0.22, 0.36, 0.08), hedgeTopM, { x, y: 0.94, z });
}

/** Stylized BitGem Proto-Series low-poly tree */
const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
function addProtoTree(g, x, z, scale = 1, style = 0) {
  const k = `tree_${style % 2}`;
  if (!geoCache.has(k)) geoCache.set(k, style % 2 === 0 ? broadleafGeometry(2.0, 1.3) : columnTreeGeometry(1.3, 1.0));
  add(g, geoCache.get(k), foliageMat, { x, y: 0.22, z, ry: x * 1.7 + z }).scale.setScalar(scale);
}

// =========================================================================
// 1. GRAND OVERHEAD LANDMARKS (YOU RUN RIGHT THROUGH THEM!)
// =========================================================================

/** Clean Proto-Series Androon Lahore Mughal Gateway Archway */
export function buildDelhiGateArch(M) {
  const g = new THREE.Group();
  const kash = getKashikariMat();
  const sandstone = mat(0xd9744d, { roughness: 0.74 });
  const trim = mat(0xf6efe2, { roughness: 0.62 });
  const gold = mat(0xf59e0b, { emissive: 0.22, roughness: 0.32, metalness: 0.35 });
  const lamp = mat(0xffe082, { emissive: 1.5 });

  const span = 12.6;
  for (const sx of [-1, 1]) {
    add(g, box(2.6, 8.6, 2.8, 0.05), sandstone, { x: sx * (span / 2), y: 4.3 });
    add(g, box(2.05, 6.0, 2.94, 0.02), kash, { x: sx * (span / 2), y: 4.3 });
    add(g, box(3.05, 0.52, 3.2, 0.04), trim, { x: sx * (span / 2), y: 8.75 });
    for (const px of [-0.82, 0.82]) {
      for (const pz of [-0.82, 0.82]) {
        add(g, cyl(0.11, 0.13, 1.7, 8), trim, { x: sx * (span / 2) + px, y: 9.75, z: pz });
      }
    }
    add(g, sph(1.25, 14), trim, { x: sx * (span / 2), y: 11.0 });
    add(g, cyl(0.06, 0.16, 0.9, 8), gold, { x: sx * (span / 2), y: 12.4 });
  }

  add(g, box(span + 1.0, 2.5, 2.3, 0.05), sandstone, { y: 7.45 });
  add(g, box(span - 1.6, 1.65, 2.44, 0.02), kash, { y: 7.45 });
  add(g, box(span + 1.3, 0.38, 2.65, 0.04), trim, { y: 8.8 });
  add(g, box(3.1, 1.5, 2.2, 0.04), sandstone, { x: -4.2, y: 5.7, rz: 0.48 });
  add(g, box(3.1, 1.5, 2.2, 0.04), sandstone, { x: 4.2, y: 5.7, rz: -0.48 });
  add(g, box(4.2, 1.25, 2.55, 0.04), trim, { y: 9.35 });
  add(g, sph(0.95, 12), gold, { y: 10.35 });

  for (const x of [-3.2, 0, 3.2]) {
    add(g, cyl(0.03, 0.03, 0.8, 6), mat(0x2a241e), { x, y: 5.8 });
    add(g, sph(0.22, 8), lamp, { x, y: 5.35 });
  }
  return bakeStatic(g);
}

/** Clean Proto-Series Lahore Canal Road Pedestrian Footbridge */
export function buildCanalBridge(M) {
  const g = new THREE.Group();
  const steel = mat(0x334155, { roughness: 0.45, metalness: 0.35 });
  const green = mat(0x15803d, { roughness: 0.52, metalness: 0.15 });
  const trim = mat(0xf8fafc, { roughness: 0.5 });
  const glow = mat(0xffe082, { emissive: 1.4 });
  const span = 14.8;

  for (const sx of [-1, 1]) {
    add(g, box(1.1, 6.2, 1.75, 0.04), steel, { x: sx * (span / 2), y: 3.1 });
    add(g, box(1.35, 0.42, 2.0, 0.03), trim, { x: sx * (span / 2), y: 6.1 });
  }
  add(g, box(span + 1.4, 0.50, 2.4, 0.04), green, { y: 5.8 });
  add(g, box(span + 1.4, 0.24, 2.55, 0.02), trim, { y: 6.20 });
  add(g, box(span - 2.0, 0.20, 2.4, 0.02), steel, { y: 7.45 });
  for (let i = -5; i <= 5; i++) {
    add(g, box(0.12, 1.4, 0.12), trim, { x: i * 1.15, y: 6.75, z: -1.1, rz: i % 2 ? 0.35 : -0.35 });
    add(g, sph(0.14, 7), glow, { x: i * 1.15, y: 5.5, z: -1.2 });
  }
  return bakeStatic(g);
}

/** Gulberg / MM Alam Modern Neon Portal Arch */
export function buildLibertyNeonArch(M) {
  const g = new THREE.Group();
  const stone = mat(0xe9d3a4, { roughness: 0.75 }), brick = mat(0xa8452f, { roughness: 0.8 }), dark = mat(0x17474e, { roughness: 0.5 });
  const tubes = [mat(0x22d3ee, { emissive: 1.8, roughness: 0.2 }), mat(0xffc93c, { emissive: 1.6, roughness: 0.2 }), mat(0xff6a2b, { emissive: 1.8, roughness: 0.2 })];
  const half = 6.9;
  for (const sx of [-1, 1]) {
    add(g, box(1.5, 0.7, 1.7, 0.04), dark, { x: sx * half, y: 0.35 });
    add(g, box(1.15, 5.2, 1.3, 0.04), brick, { x: sx * half, y: 3.2 });
    for (const y of [0.85, 3.2, 5.6]) add(g, box(1.35, 0.26, 1.5, 0.04), stone, { x: sx * half, y });
    for (const y of [2.0, 4.4]) add(g, box(0.62, 1.6, 1.4, 0.04), stone, { x: sx * half, y });
    add(g, new THREE.SphereGeometry(0.48, 14, 10), stone, { x: sx * half, y: 6.1 });
    add(g, new THREE.ConeGeometry(0.12, 0.7, 8), tubes[1], { x: sx * half, y: 6.85 });
    for (const dx of [-0.36, 0.36]) add(g, box(0.07, 4.3, 0.07), tubes[sx < 0 ? 0 : 2], { x: sx * half + dx, y: 3.2, z: -0.70 });
  }
  // Three neon rainbows over a solid arch, with bulbs along the crown
  const arc = (r, tube, m, z) => {
    const geo = new THREE.TorusGeometry(r, tube, 8, 40, Math.PI);
    geo.scale(1, 0.40, 1);
    add(g, geo, m, { y: 5.7, z });
  };
  arc(half, 0.34, dark, 0);
  tubes.forEach((m, i) => arc(half + 0.22 - i * 0.26, 0.05, m, -0.42));
  for (let i = 1; i < 16; i++) {
    const a = i / 16 * Math.PI;
    add(g, new THREE.SphereGeometry(0.10, 8, 6), tubes[1], { x: Math.cos(a) * (half + 0.5), y: 5.75 + Math.sin(a) * (half + 0.95) * 0.40 });
  }
  return bakeStatic(g);
}

// =========================================================================
// 2. CITY SET - PROTO SERIES ARCHITECTURAL MODULES (SHOPS, TOWERS, PARKS, CROSS-STREETS)
// =========================================================================

const PROTO_PALETTES = [
  { wall: 0xeccf9c, base: 0xc26d4a, trim: 0xfaf3e6, accent: 0x334155, frame: 0xf8fafc, glass: 0x2c5273, canopy: 0xdc5e42 },
  { wall: 0xbfd3d6, base: 0x3b6e8c, trim: 0xfaf3e6, accent: 0x0f766e, frame: 0xf1f5f9, glass: 0x244966, canopy: 0x2a809c },
  { wall: 0xe3ab92, base: 0xa44a3f, trim: 0xfff8f0, accent: 0x475569, frame: 0xffffff, glass: 0x2c4a66, canopy: 0xc44b4f },
  { wall: 0xb7d0ba, base: 0x2f6f62, trim: 0xfdfcf7, accent: 0xd97706, frame: 0xf8fafc, glass: 0x254b63, canopy: 0x2f856d }
];

/** A) City Set - Proto Series Modular Apartment & Ground Shop Block */
export function buildFoodStreetHaveli(M, rng, colorIdx = 0) {
  const g = new THREE.Group();
  const pal = PROTO_PALETTES[colorIdx % PROTO_PALETTES.length];
  const w = 11.4 + (colorIdx % 2) * 1.4;
  const d = 7.4;
  const floors = 2 + (colorIdx % 3); // 2, 3, or 4 clean stories
  const h = 3.8 + floors * 2.9;

  const wallM = mat(pal.wall, { roughness: 0.78 });
  const baseM = mat(pal.base, { roughness: 0.74 });
  const trimM = mat(pal.trim, { roughness: 0.60 });
  const accentM = mat(pal.accent, { roughness: 0.56 });
  const frameM = mat(pal.frame, { roughness: 0.54 });
  const glassM = mat(pal.glass, { roughness: 0.16, metalness: 0.28, emissive: 0.14, emissiveColor: 0x67b7e1 });
  const shopGlassM = mat(0x93c5fd, { roughness: 0.18, metalness: 0.25, emissive: 0.18, emissiveColor: 0x60a5fa });
  const canopyM = mat(pal.canopy, { roughness: 0.62 });
  const acMat = mat(0xe2e8f0, { roughness: 0.55 });

  // Clean Proto-Series podium base + architectural belt course
  add(g, box(w + 0.18, 3.4, d + 0.18, 0.04), baseM, { y: 1.7 });
  add(g, box(w + 0.36, 0.28, d + 0.36, 0.02), trimM, { y: 3.46 });

  const upperH = h - 3.5;
  add(g, box(w, upperH, d, 0.05), wallM, { y: 3.5 + upperH / 2 });

  // Crisp glazed shopfront bays + clean Proto-Series awning + authentic Urdu-English shopfront fascia
  const assets = getLahoreAssets();
  const fasciaM = assets.shopFascias?.[colorIdx % assets.shopFascias.length];
  const jharokhaWood = mat(0x6b3a1e, { roughness: 0.66 });
  const warmLantern = mat(0xffe082, { emissive: 1.5 });
  for (const bx of [-w * 0.28, w * 0.20]) {
    add(g, box(w * 0.36, 2.25, 0.22, 0.02), frameM, { x: bx, y: 1.45, z: d / 2 + 0.06 });
    add(g, box(w * 0.31, 1.92, 0.25, 0.01), shopGlassM, { x: bx, y: 1.45, z: d / 2 + 0.08 });
  }
  add(g, box(w * 0.86, 0.16, 1.35, 0.02), canopyM, { y: 2.74, z: d / 2 + 0.64, rx: 0.14 });
  if (fasciaM) {
    add(g, box(w * 0.58, 0.72, 0.12, 0.02), fasciaM, { y: 3.16, z: d / 2 + 0.18 });
  }
  for (const lx of [-w * 0.32, 0, w * 0.32]) {
    add(g, sph(0.11, 8), warmLantern, { x: lx, y: 2.54, z: d / 2 + 0.92 });
  }

  const cols = w > 12 ? 4 : 3;
  for (let f = 0; f < floors; f++) {
    const wy = 5.15 + f * 2.8;
    if (wy > h - 0.9) break;
    addProtoWindowRow(g, {
      width: w, y: wy, zFront: d / 2, cols, winW: 1.28, winH: 1.40,
      frameM, glassM, sillM: trimM, acUnit: f === 1, acMat
    });
    if (f > 0) add(g, box(w + 0.22, 0.16, d + 0.22, 0.02), trimM, { y: wy - 1.38 });
    // Authentic carved Pakistani wooden Jharokha balcony overhang on first residential floor
    if (f === 0) {
      add(g, box(w * 0.44, 0.18, 0.95, 0.02), trimM, { y: wy - 0.92, z: d / 2 + 0.48 });
      add(g, box(w * 0.44, 0.56, 0.10, 0.01), jharokhaWood, { y: wy - 0.54, z: d / 2 + 0.92 });
      for (let bx = -w * 0.16; bx <= w * 0.16 + 0.01; bx += w * 0.08) {
        add(g, box(0.08, 0.58, 0.12, 0.01), trimM, { x: bx, y: wy - 0.54, z: d / 2 + 0.93 });
      }
    }
    // Side-wall windows on EVERY floor so buildings facing down the avenue never look blank
    for (const sx of [-w / 2 - 0.02, w / 2 + 0.02]) {
      for (const sz of [-1.45, 0.85]) {
        add(g, box(0.14, 1.38, 1.48, 0.02), frameM, { x: sx, y: wy, z: sz });
        add(g, box(0.18, 1.10, 1.22, 0.01), glassM, { x: sx, y: wy, z: sz });
        add(g, box(0.24, 0.12, 1.60, 0.01), trimM, { x: sx * 1.01, y: wy - 0.72, z: sz });
      }
    }
  }

  addProtoRooftop(g, w, h, d, trimM, accentM, colorIdx);
  addLivedIn(g, w, h, d, colorIdx + 1);
  addProtoPlanter(g, -w * 0.34, d / 2 + 0.48, 1.8);
  addProtoPlanter(g, w * 0.34, d / 2 + 0.48, 1.8);
  return bakeStatic(g);
}

/** B) City Set - Proto Series Multi-Story Commercial Office Skyscraper (with Curtain Glass + Helipad/HVAC) */
export function buildProtoOfficeTower(M, variant = 0) {
  const g = new THREE.Group();
  const bodyColors = [0xd9c3a0, 0xc48a68, 0xe3d6bd, 0xaebfb8];
  const glassColors = [0x265c87, 0x165e5e, 0x22498a, 0x2f5373];
  const trimM = mat(0xf1e7d4, { roughness: 0.52 });
  const bodyM = mat(bodyColors[variant % bodyColors.length], { roughness: 0.70 });
  const lobbyM = mat(0x6a4a3a, { roughness: 0.62 });
  const glassM = mat(glassColors[variant % glassColors.length], {
    roughness: 0.16, metalness: 0.34, emissive: 0.12, emissiveColor: 0x38bdf8
  });

  const w = 11.6;
  const d = 8.4;
  const h1 = 15.0 + (variant % 3) * 3.5;

  // Ground-level commercial lobby + crisp architectural glass bays & mullions + entry canopy
  add(g, box(w + 0.25, 3.6, d + 0.25, 0.04), lobbyM, { y: 1.8 });
  add(g, box(w * 0.72, 2.45, 0.22, 0.02), glassM, { y: 1.5, z: d / 2 + 0.06 });
  for (const mx of [-w * 0.24, 0, w * 0.24]) {
    add(g, box(0.28, 2.65, 0.30, 0.02), trimM, { x: mx, y: 1.55, z: d / 2 + 0.08 });
  }
  add(g, box(w * 0.76, 0.22, 0.30, 0.02), trimM, { y: 2.78, z: d / 2 + 0.08 });
  add(g, box(w * 0.44, 0.22, 1.65, 0.02), trimM, { y: 2.95, z: d / 2 + 0.85 });

  // Main Proto-Series tower core + vertical structural mullions + horizontal floor slabs
  add(g, box(w, h1 - 3.6, d, 0.04), bodyM, { y: 3.6 + (h1 - 3.6) / 2 });

  const floors = Math.floor((h1 - 4.4) / 3.0);
  for (let f = 0; f < floors; f++) {
    const fy = 5.1 + f * 3.0;
    add(g, box(w + 0.24, 0.22, d + 0.24, 0.02), trimM, { y: fy - 1.35 });
    // Continuous curtain-wall window bands wrapping ALL 4 facades (front/back & both side walls)
    add(g, box(w * 0.86, 1.75, d + 0.16, 0.02), glassM, { y: fy });
    add(g, box(w + 0.16, 1.75, d * 0.78, 0.02), glassM, { y: fy });
  }
  // Vertical concrete pilasters on front/back and side walls
  for (const px of [-w * 0.44, -w * 0.15, w * 0.15, w * 0.44]) {
    add(g, box(0.46, h1 - 3.4, d + 0.22, 0.02), trimM, { x: px, y: 3.6 + (h1 - 3.4) / 2 });
  }
  for (const pz of [-d * 0.36, 0, d * 0.36]) {
    add(g, box(w + 0.22, h1 - 3.4, 0.44, 0.02), trimM, { z: pz, y: 3.6 + (h1 - 3.4) / 2 });
  }

  // Upper stepped skyscraper setback + 4-sided curtain glass + Helipad or Spire
  const sw = w * 0.72;
  const sd = d * 0.72;
  const h2 = 5.4 + (variant % 2) * 2.4;
  add(g, box(sw, h2, sd, 0.04), bodyM, { y: h1 + h2 / 2 });
  add(g, box(sw * 0.84, h2 * 0.55, sd + 0.14, 0.02), glassM, { y: h1 + h2 * 0.48 });
  add(g, box(sw + 0.14, h2 * 0.55, sd * 0.76, 0.02), glassM, { y: h1 + h2 * 0.48 });
  add(g, box(sw + 0.34, 0.30, sd + 0.34, 0.02), trimM, { y: h1 + h2 + 0.15 });

  if (variant % 2 === 0) {
    // Stylized yellow-ring rooftop helipad + spire
    add(g, cyl(2.3, 2.3, 0.14, 16), mat(0x475569, { roughness: 0.75 }), { y: h1 + h2 + 0.34 });
    add(g, cyl(2.0, 2.0, 0.16, 16), mat(0xfacc15, { roughness: 0.45 }), { y: h1 + h2 + 0.35 });
    add(g, cyl(1.75, 1.75, 0.18, 16), mat(0x475569, { roughness: 0.75 }), { y: h1 + h2 + 0.36 });
  } else {
    add(g, cyl(0.10, 0.24, 4.2, 8), trimM, { y: h1 + h2 + 2.2 });
    add(g, sph(0.22, 8), mat(0xef4444, { emissive: 1.6 }), { y: h1 + h2 + 4.35 });
  }

  addLivedIn(g, w, h1, d, variant + 20);
  addProtoPlanter(g, -w * 0.36, d / 2 + 0.55, 2.0);
  addProtoPlanter(g, w * 0.36, d / 2 + 0.55, 2.0);
  return bakeStatic(g);
}

/** C) City Set - Proto Series Urban Green Pocket Park (Manicured Lawn, Stone Walkways, Stylized Trees, Hedges & Benches) */
export function buildProtoParkBlock(M, rng) {
  const g = new THREE.Group();
  const w = 13.6;
  const d = 14.0;
  const yFloor = 0.24;

  const curbM = mat(0xe2e8f0, { roughness: 0.76 });
  const grassM = mat(0x4fb952, { roughness: 0.86 });
  const grassDarkM = mat(0x3ea348, { roughness: 0.86 });
  const pathM = mat(0xd6dee8, { roughness: 0.80 });
  const woodM = mat(0x9a5b32, { roughness: 0.72 });
  const hedgeM = mat(0x288446, { roughness: 0.78 });
  const waterM = mat(0x38bdf8, { roughness: 0.18, metalness: 0.35, emissive: 0.12, emissiveColor: 0x0ea5e9 });

  // Crisp concrete park border apron & raised lawn bed
  add(g, box(w, 0.14, d, 0.02), curbM, { y: yFloor - 0.04, z: -d / 2 + 4.2 });
  add(g, box(w - 0.6, 0.12, d - 0.6, 0.02), grassM, { y: yFloor + 0.02, z: -d / 2 + 4.2 });
  // Alternate subtle lawn mowing stripe
  add(g, box(w * 0.42, 0.13, d - 1.2, 0.01), grassDarkM, { y: yFloor + 0.025, z: -d / 2 + 4.2 });

  // Clean stone park walkways & central circular plaza fountain
  add(g, box(2.4, 0.15, d - 0.4, 0.02), pathM, { y: yFloor + 0.03, z: -d / 2 + 4.2 });
  add(g, box(w - 0.6, 0.15, 2.4, 0.02), pathM, { y: yFloor + 0.03, z: -1.8 });
  add(g, cyl(2.2, 2.35, 0.42, 14), curbM, { x: 0, y: yFloor + 0.22, z: -1.8 });
  add(g, cyl(1.85, 1.85, 0.45, 14), waterM, { x: 0, y: yFloor + 0.24, z: -1.8 });
  add(g, cyl(0.32, 0.45, 1.1, 10), curbM, { x: 0, y: yFloor + 0.72, z: -1.8 });

  // Stylized low-poly Proto-Series trees (5 trees framing the park)
  addProtoTree(g, -4.4, 2.2, 1.12, 0);
  addProtoTree(g, 4.4, 2.0, 1.05, 1);
  addProtoTree(g, -4.6, -5.6, 1.25, 1);
  addProtoTree(g, 4.2, -6.2, 1.18, 0);
  addProtoTree(g, 0.2, -8.0, 1.32, 0);

  // Clean trimmed boxwood hedges along the street frontage
  for (const hx of [-3.6, 3.6]) {
    add(g, box(3.8, 0.68, 0.72, 0.08), hedgeM, { x: hx, y: yFloor + 0.36, z: 3.6 });
  }

  // Authentic woven Pakistani Charpai benches & terracotta Matka water pots beside the fountain
  const ropeM = mat(0xd4a359, { roughness: 0.84 });
  const clayM = mat(0xb45309, { roughness: 0.72 });
  for (const [bx, bz, ry] of [[-2.5, -0.2, 0], [2.5, -3.5, Math.PI]]) {
    add(g, box(1.75, 0.09, 0.86, 0.02), woodM, { x: bx, y: yFloor + 0.42, z: bz, ry });
    add(g, box(1.52, 0.11, 0.68, 0.01), ropeM, { x: bx, y: yFloor + 0.42, z: bz, ry });
    for (const [lx, lz] of [[-0.76, -0.34], [0.76, -0.34], [-0.76, 0.34], [0.76, 0.34]]) {
      add(g, cyl(0.045, 0.032, 0.42, 8), woodM, { x: bx + lx, y: yFloor + 0.21, z: bz + lz });
    }
  }
  add(g, cyl(0.12, 0.18, 0.38, 10), clayM, { x: 1.65, y: yFloor + 0.22, z: -0.3 });
  add(g, sph(0.24, 10), clayM, { x: 1.65, y: yFloor + 0.46, z: -0.3 });

  // Background park-edge apartment tower deep inside the block (at z = -12) so sightlines stay wide & lush
  const bgTower = buildProtoOfficeTower(M, 1);
  bgTower.scale.setScalar(0.85);
  bgTower.position.set(0, 0, -14.5);
  g.add(bgTower);
  return bakeStatic(g);
}

/** D) City Set - Proto Series Real Perpendicular 2-Lane Cross-Street with Zebra Crosswalk, Side-Street Buildings & Pakistani Road Gantry Signs */
export function buildProtoCrossStreet(M, variant = 0) {
  const g = new THREE.Group();
  const roadM = mat(0x54565c, { roughness: 0.85 });
  const stripeM = mat(0xf8fafc, { roughness: 0.5 });
  const swM = mat(0xc2b6a1, { roughness: 0.82 });
  const curbM = mat(0xb9ad99, { roughness: 0.75 });
  const poleM = mat(0x334155, { roughness: 0.45, metalness: 0.45 });
  const assets = getLahoreAssets();
  const pakSignM = assets.pakRoadSigns?.[variant % assets.pakRoadSigns.length];

  const roadW = 8.4;
  const roadLen = 50.0;
  // Side avenue extends smoothly across the sidewalk (z = +8.55 meets main kerb at 3.55m) back into city (-41.45)
  add(g, box(roadW, 0.15, roadLen, 0.01), roadM, { y: 0.165, z: -roadLen / 2 + 8.55 });

  // Zebra crosswalk bars right across the main sidewalk path where pedestrians cross the side street
  for (let cx = -3.0; cx <= 3.0; cx += 1.2) {
    add(g, box(0.62, 0.03, 2.2, 0.01), stripeM, { x: cx, y: 0.255, z: 6.4 });
  }
  // White dashed center lane divider receding down the cross-street
  for (let cz = 2.6; cz >= -38; cz -= 4.2) {
    add(g, box(0.18, 0.03, 2.0, 0.01), stripeM, { y: 0.255, z: cz });
  }

  // Flanking sidewalks & modern corner traffic signals + streetlights
  for (const sx of [-1, 1]) {
    add(g, box(2.8, 0.24, roadLen - 4.4, 0.02), swM, { x: sx * (roadW / 2 + 1.5), y: 0.12, z: -(roadLen - 4.4) / 2 + 4.2 });
    add(g, box(0.32, 0.28, roadLen - 4.4, 0.02), curbM, { x: sx * (roadW / 2 + 0.16), y: 0.14, z: -(roadLen - 4.4) / 2 + 4.2 });

    // Corner urban streetlamp / signal pole on the outer sidewalk corner
    add(g, cyl(0.10, 0.13, 4.8, 8), poleM, { x: sx * (roadW / 2 + 0.55), y: 2.4, z: 4.9 });
    add(g, box(0.42, 1.05, 0.36, 0.02), poleM, { x: sx * (roadW / 2 + 0.55), y: 4.3, z: 4.9 });
    add(g, sph(0.11, 8), mat(sx < 0 ? 0x22c55e : 0xef4444, { emissive: 1.8 }), { x: sx * (roadW / 2 + 0.55), y: 4.45, z: 5.1 });
  }

  // Authentic Pakistani Green & White Bilingual Highway Directional Sign mounted at intersection corner!
  if (pakSignM) {
    add(g, box(2.8, 1.05, 0.12, 0.02), pakSignM, { x: -(roadW / 2 + 0.65), y: 3.65, z: 5.05, ry: -0.28 });
    add(g, box(2.9, 1.15, 0.08, 0.02), poleM, { x: -(roadW / 2 + 0.65), y: 3.65, z: 4.98, ry: -0.28 });
  }

  // Stylized Proto-Series buildings & trees flanking deep down the side street!
  const b1 = buildFoodStreetHaveli(M, null, (variant + 1) % 4);
  b1.rotation.y = Math.PI / 2;
  b1.position.set(-10.2, 0, -10.5);
  const b2 = buildProtoOfficeTower(M, variant % 4);
  b2.rotation.y = -Math.PI / 2;
  b2.position.set(10.4, 0, -12.5);
  const b3 = buildFoodStreetHaveli(M, null, (variant + 3) % 4);
  b3.rotation.y = Math.PI / 2;
  b3.position.set(-10.2, 0, -25.0);
  const b4 = buildFoodStreetHaveli(M, null, (variant + 2) % 4);
  b4.rotation.y = -Math.PI / 2;
  b4.position.set(10.2, 0, -27.0);

  g.add(b1, b2, b3, b4);
  addProtoTree(g, -5.6, -4.0, 0.95, 0);
  addProtoTree(g, 5.6, -4.5, 0.95, 1);
  addProtoTree(g, -5.6, -18.5, 1.05, 1);
  addProtoTree(g, 5.6, -19.5, 1.05, 0);
  return bakeStatic(g);
}

/** E) Wazir Khan Kashikari Pavilion & Minaret Landmark (Clean Proto-Series Proportions) */
export function buildWazirKhanMinaret(M) {
  const g = new THREE.Group();
  const kash = getKashikariMat();
  const sandstone = mat(0xc96c45, { roughness: 0.74 });
  const marble = mat(0xfaf5eb, { roughness: 0.50 });
  const gold = mat(0xf59e0b, { emissive: 0.25, roughness: 0.28, metalness: 0.45 });
  const woodM = mat(0x5c2c16, { roughness: 0.68 });
  const warmRecess = mat(0x8c4424, { roughness: 0.72 });
  const glowGlass = mat(0x93c5fd, { emissive: 0.22, emissiveColor: 0x60a5fa, roughness: 0.25 });

  add(g, box(9.4, 7.6, 6.2, 0.05), sandstone, { y: 3.8 });
  add(g, box(7.2, 6.2, 6.32, 0.02), kash, { y: 3.8 });
  add(g, box(3.6, 5.0, 0.36, 0.03), marble, { y: 2.6, z: 3.05 });
  add(g, box(2.8, 4.5, 0.42, 0.02), warmRecess, { y: 2.45, z: 3.08 });
  add(g, box(2.2, 2.75, 0.46, 0.02), woodM, { y: 1.5, z: 3.10 });
  add(g, box(2.2, 1.1, 0.46, 0.02), glowGlass, { y: 3.75, z: 3.10 });
  add(g, box(9.8, 0.48, 6.6, 0.04), marble, { y: 7.85 });

  add(g, cyl(1.22, 1.50, 12.6, 8), sandstone, { x: 2.2, y: 6.3, z: 0.1 });
  add(g, cyl(1.28, 1.42, 4.8, 8), kash, { x: 2.2, y: 7.0, z: 0.1 });
  add(g, cyl(1.58, 1.32, 0.44, 8), marble, { x: 2.2, y: 12.6, z: 0.1 });
  add(g, cyl(0.98, 0.98, 1.25, 8), sandstone, { x: 2.2, y: 13.4, z: 0.1 });
  add(g, sph(1.18, 14), marble, { x: 2.2, y: 14.3, z: 0.1 });
  add(g, cyl(0.06, 0.14, 0.90, 8), gold, { x: 2.2, y: 15.6, z: 0.1 });

  add(g, cyl(0.58, 0.64, 1.0, 8), marble, { x: -2.2, y: 8.4, z: 0.4 });
  add(g, sph(0.92, 12), marble, { x: -2.2, y: 9.2, z: 0.4 });
  add(g, cyl(0.05, 0.11, 0.6, 8), gold, { x: -2.2, y: 10.25, z: 0.4 });
  addProtoPlanter(g, -3.4, 3.6, 1.8);
  addProtoPlanter(g, 3.4, 3.6, 1.8);
  return bakeStatic(g);
}

/** F) Proto-Series Cozy Neighborhood Cafe / Bakery Corner Building */
export function buildChaiDhaba(M) {
  const g = new THREE.Group();
  const cream = mat(0xf6ebd6, { roughness: 0.74 });
  const teal = mat(0x1f6f78, { roughness: 0.58 });
  const slate = mat(0x334155, { roughness: 0.62 });
  const trim = mat(0xffffff, { roughness: 0.55 });
  const glassM = mat(0x2c4a66, { roughness: 0.18, metalness: 0.25, emissive: 0.14, emissiveColor: 0x67b7e1 });
  const shopGlow = mat(0x93c5fd, { emissive: 0.18, emissiveColor: 0x60a5fa, roughness: 0.22 });
  const canopy = mat(0xd97706, { roughness: 0.60 });

  const w = 11.4, h = 7.4, d = 7.0;
  add(g, box(w + 0.18, 3.2, d + 0.18, 0.04), teal, { y: 1.6 });
  add(g, box(w + 0.32, 0.24, d + 0.32, 0.02), trim, { y: 3.26 });
  add(g, box(w, h - 3.3, d, 0.04), cream, { y: 3.3 + (h - 3.3) / 2 });

  add(g, box(7.8, 2.05, 0.22, 0.02), trim, { y: 1.52, z: d / 2 + 0.04 });
  add(g, box(7.4, 1.72, 0.25, 0.01), shopGlow, { y: 1.52, z: d / 2 + 0.06 });
  for (const mx of [-1.8, 0, 1.8]) {
    add(g, box(0.08, 1.72, 0.27), slate, { x: mx, y: 1.52, z: d / 2 + 0.07 });
  }

  addProtoWindowRow(g, {
    width: w, y: 5.2, zFront: d / 2, cols: 4, winW: 1.25, winH: 1.38,
    frameM: trim, glassM, sillM: teal, acUnit: true, acMat: mat(0xe2e8f0)
  });

  add(g, box(8.4, 0.16, 1.55, 0.02), canopy, { y: 2.74, z: d / 2 + 0.72, rx: 0.14 });
  const assets = getLahoreAssets();
  if (assets.shopFascias?.[0]) {
    add(g, box(6.8, 0.72, 0.12, 0.02), assets.shopFascias[0], { y: 3.16, z: d / 2 + 0.18 });
  }
  addProtoRooftop(g, w, h, d, trim, teal, 2);
  addLivedIn(g, w, h, d, 9);
  addProtoPlanter(g, -3.6, d / 2 + 0.48, 1.8);
  addProtoPlanter(g, 3.6, d / 2 + 0.48, 1.8);
  return bakeStatic(g);
}

/** G) Clean Proto-Series Mall Road Clock Tower / Municipal Hall */
export function buildMallRoadGPO(M) {
  const g = new THREE.Group();
  const redBrick = mat(0xb84a39, { roughness: 0.74 });
  const darkBrick = mat(0x7c2d12, { roughness: 0.76 });
  const cream = mat(0xfbf5ea, { roughness: 0.58 });
  const frameM = mat(0xf8fafc, { roughness: 0.55 });
  const glassM = mat(0x2c4a66, { roughness: 0.20, metalness: 0.24, emissive: 0.15, emissiveColor: 0x60a5fa });
  const gold = mat(0xf59e0b, { emissive: 0.22, metalness: 0.45 });

  add(g, box(10.8, 7.2, 6.4, 0.05), redBrick, { y: 3.6 });
  for (const px of [-4.6, -2.1, 2.1, 4.6]) {
    add(g, box(0.38, 7.2, 6.54, 0.02), cream, { x: px, y: 3.6 });
  }
  add(g, box(11.3, 0.46, 6.8, 0.04), cream, { y: 7.42 });

  for (const x of [-3.35, -1.1, 1.1, 3.35]) {
    add(g, box(1.30, 2.35, 0.22, 0.02), cream, { x, y: 1.5, z: 3.18 });
    add(g, box(1.02, 2.05, 0.25, 0.01), glassM, { x, y: 1.5, z: 3.20 });
    add(g, box(1.26, 1.50, 0.22, 0.02), frameM, { x, y: 5.1, z: 3.18 });
    add(g, box(0.98, 1.22, 0.25, 0.01), glassM, { x, y: 5.1, z: 3.20 });
  }

  add(g, box(3.8, 5.2, 3.8, 0.05), redBrick, { y: 10.0 });
  add(g, box(4.2, 0.38, 4.2, 0.04), cream, { y: 12.7 });
  add(g, cyl(0.98, 0.98, 0.16, 16), getClockMat(), { y: 10.4, z: 1.95, rx: Math.PI / 2 });
  add(g, sph(1.9, 14), darkBrick, { y: 13.7 });
  add(g, cyl(0.08, 0.24, 1.2, 8), gold, { y: 15.9 });

  for (const sx of [-4.2, 4.2]) {
    add(g, cyl(0.72, 0.82, 1.9, 8), redBrick, { x: sx, y: 8.5, z: 0.7 });
    add(g, sph(0.84, 10), darkBrick, { x: sx, y: 9.7, z: 0.7 });
  }
  return bakeStatic(g);
}

/** H) Proto-Series Boutique Storefront / Anarkali Corner */
export function buildAnarkaliBazaar(M) {
  const g = new THREE.Group();
  const wallM = mat(0xe8d5c4, { roughness: 0.76 });
  const baseM = mat(0x9d3f4c, { roughness: 0.72 });
  const trimM = mat(0xfff9f2, { roughness: 0.58 });
  const accentM = mat(0xd97706, { roughness: 0.54 });
  const frameM = mat(0xffffff, { roughness: 0.55 });
  const glassM = mat(0x2c4a66, { roughness: 0.18, metalness: 0.24, emissive: 0.15, emissiveColor: 0x67b7e1 });
  const canopyM = mat(0xbe123c, { roughness: 0.62 });

  const w = 11.4, h = 9.4, d = 7.0;
  add(g, box(w + 0.18, 3.3, d + 0.18, 0.04), baseM, { y: 1.65 });
  add(g, box(w + 0.32, 0.24, d + 0.32, 0.02), trimM, { y: 3.36 });
  add(g, box(w, h - 3.4, d, 0.05), wallM, { y: 3.4 + (h - 3.4) / 2 });

  addProtoWindowRow(g, {
    width: w, y: 5.1, zFront: d / 2, cols: 4, winW: 1.22, winH: 1.32,
    frameM, glassM, sillM: trimM, acUnit: true, acMat: mat(0xe2e8f0)
  });
  addProtoWindowRow(g, {
    width: w, y: 7.7, zFront: d / 2, cols: 4, winW: 1.22, winH: 1.26,
    frameM, glassM, sillM: trimM
  });

  add(g, box(w * 0.84, 0.16, 1.40, 0.02), canopyM, { y: 2.74, z: d / 2 + 0.68, rx: 0.16 });
  const assets = getLahoreAssets();
  if (assets.shopFascias?.[1]) {
    add(g, box(6.8, 0.72, 0.12, 0.02), assets.shopFascias[1], { y: 3.16, z: d / 2 + 0.18 });
  }
  addProtoRooftop(g, w, h, d, trimM, accentM, 1);
  addLivedIn(g, w, h, d, 14);
  addProtoPlanter(g, -3.5, d / 2 + 0.48, 1.8);
  addProtoPlanter(g, 3.5, d / 2 + 0.48, 1.8);
  return bakeStatic(g);
}

// =========================================================================
// 3. ILLUMINATED LAHORE CANAL ROAD SCENERY
// =========================================================================

export function buildCanalWaterStrip(M, { length = 48 } = {}) {
  const g = new THREE.Group();
  const waterMat = getLahoreAssets().canalWater;
  const bankMat = mat(0x3ba64e, { roughness: 0.84 });

  add(g, box(2.6, 0.35, length, 0.02), bankMat, { x: 0, y: 0.12, z: length / 2 });
  add(g, box(10.2, 0.18, length, 0.01), waterMat, { x: -6.2, y: -0.15, z: length / 2 });
  add(g, box(3.4, 0.45, length, 0.02), bankMat, { x: -12.4, y: 0.15, z: length / 2 });

  const boatColors = [0xff4d6d, 0xffc83d, 0xf97316, 0x22d3ee, 0xfff3b0];
  for (let i = 0; i < 8; i++) {
    const col = boatColors[i % boatColors.length];
    const bx = -2.8 - ((i * 2.1) % 6.2);
    const bz = 4 + i * 5.8;
    add(g, cone(0.38, 0.48, 4), mat(col, { emissive: 1.3, roughness: 0.3 }), { x: bx, y: 0.18, z: bz });
  }
  return bakeStatic(g, { keep: [waterMat] });
}

export function buildFairyLitTree(M, rng) {
  const g = new THREE.Group();
  add(g, broadleafGeometry(2.9 + rng.next() * 1.2, 1.9, rng.chance(0.5) ? 0x28994f : 0x3aa552), foliageMat);
  return g;
}

// =========================================================================
// 4. GULBERG / MM ALAM MODERN PROTO-SERIES OFFICES & TOWERS
// =========================================================================

export function buildMMAlamPlaza(M) {
  return buildProtoOfficeTower(M, 0);
}

export function buildNeonTower(M, variant = 0) {
  return buildProtoOfficeTower(M, variant + 1);
}

export const LAHORE_SCENERY = {
  buildDelhiGateArch,
  buildCanalBridge,
  buildLibertyNeonArch,
  buildFoodStreetHaveli,
  buildProtoOfficeTower,
  buildProtoParkBlock,
  buildProtoCrossStreet,
  buildWazirKhanMinaret,
  buildChaiDhaba,
  buildMallRoadGPO,
  buildAnarkaliBazaar,
  buildCanalWaterStrip,
  buildFairyLitTree,
  buildMMAlamPlaza,
  buildNeonTower
};
