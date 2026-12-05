import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getLahoreAssets } from './LahoreTextures.js';

/**
 * Complete Architectural Scenery Kit for Lahore Streets.
 *
 * Replaces repetitive boxes with 12 distinct, recognizable Lahore landmarks &
 * building archetypes inspired by Fort Road Food Street, Wazir Khan Mosque /
 * Delhi Gate, Mall Road GPO, Illuminated Lahore Canal, and MM Alam Road.
 */

const geoCache = new Map();
const matCache = new Map();

function box(w, h, d, r = 0.04) {
  const k = `b_${w}_${h}_${d}_${r}`;
  if (!geoCache.has(k)) {
    geoCache.set(k, r > 0.005 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.35)) : new THREE.BoxGeometry(w, h, d));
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

function mat(hex, { roughness = 0.68, metalness = 0.08, emissive = 0, emissiveColor = null, opacity = 1 } = {}) {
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

let lightPoolMat = null;
function addWarmLightPool(parent, width = 5.4, zOffset = 2.95) {
  if (!lightPoolMat) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    g.addColorStop(0, 'rgba(255, 224, 140, 0.42)');
    g.addColorStop(0.55, 'rgba(255, 185, 80, 0.16)');
    g.addColorStop(1, 'rgba(255, 160, 60, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    lightPoolMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, 3.2), lightPoolMat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, 0.24, zOffset);
  parent.add(m);
}

/** Procedural Kashikari (Wazir Khan Mosque style) glazed tile texture */
let kashikariMat = null;
function getKashikariMat() {
  if (kashikariMat) return kashikariMat;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e2a743';
  ctx.fillRect(0, 0, 256, 256);
  // Tile mosaic panels in turquoise, cobalt, saffron & crimson
  for (let y = 12; y < 256; y += 64) {
    for (let x = 12; x < 256; x += 64) {
      ctx.fillStyle = '#fff5d6';
      ctx.fillRect(x, y, 44, 48);
      ctx.fillStyle = (x + y) % 128 === 0 ? '#0d9488' : '#1d4ed8';
      ctx.fillRect(x + 5, y + 5, 34, 38);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.arc(x + 22, y + 24, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e11d48';
      ctx.beginPath(); ctx.arc(x + 22, y + 24, 4, 0, Math.PI * 2); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  kashikariMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.12 });
  return kashikariMat;
}

/** Procedural white & gold GPO Clock Face texture */
let clockMat = null;
function getClockMat() {
  if (clockMat) return clockMat;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fffbeb';
  ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 8; ctx.stroke();
  ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
    ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
    ctx.stroke();
  }
  // Clock hands
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64, 28); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(94, 58); ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  clockMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffe4a0, emissiveIntensity: 0.45, roughness: 0.3 });
  return clockMat;
}

// =========================================================================
// 1. GRAND OVERHEAD LANDMARKS (YOU RUN RIGHT THROUGH THEM!)
// =========================================================================

/** Iconic Androon Lahore / Delhi Gate Mughal Archway spanning the whole street! */
export function buildDelhiGateArch(M) {
  const g = new THREE.Group();
  const kash = getKashikariMat();
  const sandstone = mat(0xc45c38, { roughness: 0.78 });
  const cream = mat(0xf7ead2, { roughness: 0.65 });
  const gold = mat(0xffc83d, { emissive: 0.6, roughness: 0.3, metalness: 0.5 });
  const lamp = mat(0xffe082, { emissive: 2.2 });

  const span = 12.6;
  // Twin grand sandstone & Kashikari-tiled gate piers flanking the boulevard
  for (const sx of [-1, 1]) {
    add(g, box(2.6, 8.6, 2.8), sandstone, { x: sx * (span / 2), y: 4.3 });
    add(g, box(2.2, 6.8, 2.95), kash, { x: sx * (span / 2), y: 4.4 });
    // Crowned Mughal Chhatri dome pavilion atop each pier!
    add(g, box(2.9, 0.45, 3.1), cream, { x: sx * (span / 2), y: 8.8 });
    for (const px of [-0.85, 0.85]) {
      for (const pz of [-0.85, 0.85]) {
        add(g, cyl(0.12, 0.14, 1.8, 6), cream, { x: sx * (span / 2) + px, y: 9.8, z: pz });
      }
    }
    add(g, sph(1.35, 12), cream, { x: sx * (span / 2), y: 11.1 });
    add(g, cyl(0.06, 0.18, 1.0, 6), gold, { x: sx * (span / 2), y: 12.6 });
  }

  // Grand overhead gateway lintel & scalloped Mughal arch spandrel (clear y > 5.4m!)
  add(g, box(span + 1.0, 2.6, 2.4), sandstone, { y: 7.4 });
  add(g, box(span - 1.4, 2.0, 2.55), kash, { y: 7.4 });
  // Angled Mughal arch shoulders framing the road opening
  add(g, box(3.2, 1.6, 2.3), sandstone, { x: -4.2, y: 5.7, rz: 0.48 });
  add(g, box(3.2, 1.6, 2.3), sandstone, { x: 4.2, y: 5.7, rz: -0.48 });
  // Central ornate crest & golden finial
  add(g, box(4.2, 1.4, 2.6), cream, { y: 9.2 });
  add(g, sph(1.1, 10), gold, { y: 10.3 });

  // Hanging warm brass lanterns under the gateway
  for (const x of [-3.2, 0, 3.2]) {
    add(g, cyl(0.03, 0.03, 0.8, 6), mat(0x2a241e), { x, y: 5.8 });
    add(g, sph(0.24, 8), lamp, { x, y: 5.35 });
  }
  return g;
}

/** Iconic Illuminated Lahore Canal Road Bridge */
export function buildCanalBridge(M) {
  const g = new THREE.Group();
  const green = mat(0x15803d, { roughness: 0.45, metalness: 0.25 });
  const gold = mat(0xfacc15, { roughness: 0.35, metalness: 0.3 });
  const glow = mat(0xffe082, { emissive: 2.2 });
  const span = 14.8;

  for (const sx of [-1, 1]) {
    add(g, box(1.1, 6.2, 1.8), green, { x: sx * (span / 2), y: 3.1 });
    add(g, box(1.3, 0.4, 2.0), gold, { x: sx * (span / 2), y: 6.1 });
  }
  // Curved arched steel truss spanning the road
  add(g, box(span + 1.4, 0.48, 2.4), green, { y: 5.8 });
  add(g, box(span + 1.4, 0.24, 2.55), gold, { y: 6.22 });
  add(g, box(span - 2.0, 0.22, 2.4), green, { y: 7.45 });
  // Diagonal truss struts + glowing golden bridge lights
  for (let i = -5; i <= 5; i++) {
    add(g, box(0.14, 1.4, 0.14), gold, { x: i * 1.15, y: 6.75, z: -1.1, rz: i % 2 ? 0.35 : -0.35 });
    add(g, sph(0.15, 7), glow, { x: i * 1.15, y: 5.5, z: -1.2 });
  }
  return g;
}

/** Dramatic Gulberg / MM Alam Modern Neon Portal Arch */
export function buildLibertyNeonArch(M) {
  const g = new THREE.Group();
  const dark = mat(0x141926, { roughness: 0.4, metalness: 0.5 });
  const cyan = mat(0x22d3ee, { emissive: 2.6, roughness: 0.2 });
  const pink = mat(0xf43f5e, { emissive: 2.6, roughness: 0.2 });
  const span = 13.8;

  for (const sx of [-1, 1]) {
    add(g, box(0.9, 7.6, 1.2), dark, { x: sx * (span / 2), y: 3.8 });
    add(g, box(0.22, 7.4, 1.3), sx < 0 ? cyan : pink, { x: sx * (span / 2 - sx * 0.42), y: 3.8 });
  }
  add(g, box(span + 1.0, 0.9, 1.3), dark, { y: 7.4 });
  add(g, box(span + 0.6, 0.22, 1.4), cyan, { y: 7.95 });
  add(g, box(span - 0.6, 0.18, 1.4), pink, { y: 6.9 });
  return g;
}

// =========================================================================
// 2. FIVE COMPLETELY DISTINCT LAHORE HERITAGE & BAZAAR BUILDINGS
// =========================================================================

/** A) Vividly painted tall Fort Road Food Street Haveli (Saffron / Magenta / Emerald / Brick) */
const HAVELI_PALETTES = [
  { wall: 0xd98a6c, trim: 0xfdf3e3, wood: 0x6b422a, awning: 0 }, // Sun-washed Lahore Terracotta
  { wall: 0xe8bc7d, trim: 0xfff8eb, wood: 0x6e472c, awning: 1 }, // Warm Sandstone Ochre
  { wall: 0x5fa89e, trim: 0xfff3d6, wood: 0x573824, awning: 2 }, // Pastel Mughal Turquoise
  { wall: 0xd67c84, trim: 0xfef4e8, wood: 0x633b27, awning: 0 }  // Soft Fort Road Rose
];

export function buildFoodStreetHaveli(M, rng, colorIdx = 0) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const pal = HAVELI_PALETTES[colorIdx % HAVELI_PALETTES.length];
  const w = 5.8 + (colorIdx % 2) * 0.6;
  const h = 8.4 + (colorIdx % 3) * 1.8; // Tall 3-4 story varied heights!
  const wallM = mat(pal.wall, { roughness: 0.72 });
  const trimM = mat(pal.trim, { roughness: 0.65 });
  const woodM = mat(pal.wood, { roughness: 0.72 });
  const glowWin = mat(0xffcf70, { emissive: 0.32, roughness: 0.45 });

  // Main tall narrow haveli tower
  add(g, box(w, h, 3.8), wallM, { y: h / 2 });
  // Carved cream cornice bands separating stories
  add(g, box(w + 0.28, 0.24, 4.0), trimM, { y: 3.1 });
  add(g, box(w + 0.28, 0.24, 4.0), trimM, { y: 6.1 });
  add(g, box(w + 0.38, 0.42, 4.1), trimM, { y: h + 0.2 });

  // Full studio-painted Androon Lahore Haveli front elevation panel (crisp hand-painted arches, jharoka & food stall!)
  if (assets.haveliArt) {
    add(g, box(w - 0.12, h - 0.3, 0.08, 0.01), assets.haveliArt[colorIdx % assets.haveliArt.length], { y: h / 2, z: 1.92 });
  }
  // Ground-floor striped awning & projecting Lahore sign
  add(g, box(w * 0.94, 0.14, 1.45), assets.awnings[pal.awning], { y: 2.65, z: 2.52, rx: 0.26 });
  add(g, box(w * 0.86, 0.82, 0.18), assets.signs[colorIdx % assets.signs.length], { y: 3.55, z: 2.02 });

  // Projecting carved wooden Mughal Jharoka balconies (2nd & 3rd floor!)
  add(g, box(w * 0.72, 0.24, 0.75), woodM, { y: 4.2, z: 2.22 });

  add(g, box(w * 0.82, 0.22, 1.02), trimM, { y: 5.92, z: 2.28 });

  if (h > 9.0) {
    // Upper 3rd-story balcony + terracotta wooden shutters
    add(g, box(w * 0.56, 1.5, 0.65), woodM, { y: 7.9, z: 2.18 });
    add(g, box(w * 0.42, 0.88, 0.12), glowWin, { y: 7.92, z: 2.52 });
    add(g, box(w * 0.66, 0.20, 0.82), trimM, { y: 8.75, z: 2.20 });
  }

  // Warm outdoor restaurant lantern under awning
  add(g, sph(0.16, 8), mat(0xffe082, { emissive: 2.2 }), { y: 2.25, z: 2.85 });
  addWarmLightPool(g, w * 0.95, 2.85);
  return g;
}

/** B) Wazir Khan Mosque-inspired Kashikari Tiled Facade + Towering Octagonal Minaret (14.5m tall!) */
export function buildWazirKhanMinaret(M) {
  const g = new THREE.Group();
  const kash = getKashikariMat();
  const sandstone = mat(0xd17c42, { roughness: 0.75 });
  const marble = mat(0xfdf7eb, { roughness: 0.42 });
  const gold = mat(0xffc83d, { emissive: 0.65, roughness: 0.25, metalness: 0.5 });

  // Grand Kashikari-tiled courtyard wall & recessed arched iwan
  add(g, box(6.4, 7.8, 4.0), sandstone, { y: 3.9 });
  add(g, box(4.8, 6.8, 4.15), kash, { y: 4.0 });
  add(g, box(2.6, 4.6, 0.4), mat(0x3a1c12), { y: 2.4, z: 1.98 });
  add(g, box(5.8, 0.45, 4.3), marble, { y: 8.0 });

  // Towering octagonal Kashikari minaret rising 14.5m!
  add(g, cyl(1.15, 1.45, 12.2, 8), kash, { x: 1.6, y: 6.1, z: 0.2 });
  add(g, cyl(1.55, 1.25, 0.45, 8), marble, { x: 1.6, y: 12.2, z: 0.2 });
  add(g, cyl(0.95, 0.95, 1.3, 8), sandstone, { x: 1.6, y: 13.0, z: 0.2 });
  add(g, sph(1.15, 12), marble, { x: 1.6, y: 14.0, z: 0.2 });
  add(g, cyl(0.05, 0.14, 0.9, 6), gold, { x: 1.6, y: 15.3, z: 0.2 });

  // Side miniature cupola dome
  add(g, sph(0.95, 10), marble, { x: -1.6, y: 9.0, z: 0.4 });
  add(g, cyl(0.04, 0.12, 0.6, 6), gold, { x: -1.6, y: 10.1, z: 0.4 });
  return g;
}

/** C) Low 2-story Open-Front Lahore Chai & Samosa Dhaba (breaks up tall skyline!) */
export function buildChaiDhaba(M) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const cream = mat(0xf3dfc1, { roughness: 0.78 });
  const teal = mat(0x0f766e, { roughness: 0.6 });
  const wood = mat(0x6b3f23, { roughness: 0.8 });
  const brass = mat(0xffc83d, { roughness: 0.25, metalness: 0.75 });
  const lamp = mat(0xffe082, { emissive: 2.3 });

  // Compact 4.6m-high dhaba shop
  add(g, box(6.2, 4.4, 3.6), cream, { y: 2.2 });
  addWarmLightPool(g, 6.2, 2.95);
  add(g, box(5.6, 0.35, 4.0), teal, { y: 4.55 });
  // Open illuminated counter + gleaming brass chai samovar
  add(g, box(4.4, 2.4, 0.25), mat(0xf5be58, { emissive: 0.28 }), { y: 1.5, z: 1.78 });
  add(g, box(4.2, 1.0, 0.8), wood, { y: 0.55, z: 2.15 });
  add(g, cyl(0.24, 0.30, 0.75, 10), brass, { x: -1.1, y: 1.42, z: 2.18 });
  // Huge bright "LAHORE CHAI" hand-painted signboard on the roof!
  add(g, box(4.8, 1.35, 0.22), assets.signs[0], { y: 5.4, z: 1.85 });
  // Striped veranda awning + hanging warm bulbs + outdoor stools
  add(g, box(5.4, 0.12, 1.8), assets.awnings[0], { y: 3.15, z: 2.65, rx: 0.22 });
  for (const x of [-1.8, 0, 1.8]) {
    add(g, sph(0.14, 8), lamp, { x, y: 2.75, z: 3.1 });
  }
  return g;
}

/** D) Grand Red-Brick Mall Road GPO / Heritage Clock Tower Building (13m tall!) */
export function buildMallRoadGPO(M) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const redBrick = mat(0xb54434, { roughness: 0.76 });
  const darkBrick = mat(0x8a2e22, { roughness: 0.8 });
  const cream = mat(0xfbf1de, { roughness: 0.65 });
  const gold = mat(0xffc83d, { emissive: 0.5, metalness: 0.5 });

  // Wide grand red-brick Indo-Saracenic wing
  add(g, box(7.4, 6.8, 4.2), redBrick, { y: 3.4 });
  if (assets.mallGpoArt) add(g, box(7.2, 6.6, 0.12, 0.01), assets.mallGpoArt, { y: 3.4, z: 2.12 });
  add(g, box(7.8, 0.42, 4.4), cream, { y: 7.0 });
  // Arched ground colonnade windows
  for (const x of [-2.4, -0.8, 0.8, 2.4]) {
    add(g, box(1.05, 2.4, 0.2), mat(0xffe099, { emissive: 0.6 }), { x, y: 1.5, z: 2.08 });
    add(g, box(1.15, 1.5, 0.2), mat(0xffe099, { emissive: 0.5 }), { x, y: 4.8, z: 2.08 });
  }

  // Iconic Central Clock Tower & Grand Dome (just like Lahore GPO on Mall Road!)
  add(g, box(3.4, 4.8, 3.4), redBrick, { y: 9.4 });
  add(g, box(3.7, 0.35, 3.7), cream, { y: 11.8 });
  // Crisp white & gold working-style clock face facing the road!
  add(g, cyl(0.95, 0.95, 0.16, 16), getClockMat(), { y: 9.8, z: 1.75, rx: Math.PI / 2 });
  // Grand ribbed colonial-Mughal dome + finial
  add(g, sph(1.85, 14), darkBrick, { y: 12.8 });
  add(g, cyl(0.1, 0.28, 1.3, 8), gold, { y: 15.1 });

  // Flanking corner turret domes
  for (const sx of [-3.1, 3.1]) {
    add(g, cyl(0.75, 0.85, 2.0, 8), redBrick, { x: sx, y: 8.1, z: 0.8 });
    add(g, sph(0.88, 10), darkBrick, { x: sx, y: 9.4, z: 0.8 });
  }
  return g;
}

/** E) Bustling Anarkali Textile & Kite Bazaar with Hanging Colorful Drapes */
export function buildAnarkaliBazaar(M) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const facade = assets.anarkaliArt || assets.facades[1];
  const w = 6.4, h = 6.6;
  addWarmLightPool(g, 6.4, 2.95);

  add(g, box(w, h, 3.6), facade, { y: h / 2 });
  add(g, box(w + 0.3, 0.32, 3.8), mat(0x9d174d), { y: h + 0.16 });
  add(g, box(w * 0.9, 1.0, 0.2), assets.signs[2], { y: 3.35, z: 1.92 });
  add(g, box(w * 0.95, 0.12, 1.5), assets.awnings[2], { y: 2.55, z: 2.52, rx: 0.28 });

  // Bright hanging textile/dupatta fabric drapes swaying along the shopfront!
  const drapeColors = [0xf43f5e, 0xfacc15, 0x22d3ee, 0xa855f7, 0x22c55e];
  for (let i = 0; i < 5; i++) {
    add(g, box(0.62, 1.65, 0.08), mat(drapeColors[i], { roughness: 0.65 }), {
      x: -1.9 + i * 0.95, y: 1.55, z: 2.38
    });
  }
  // Rooftop Basant kite banner pole
  add(g, cyl(0.05, 0.05, 2.4, 6), mat(0x334155), { x: 1.6, y: h + 1.2, z: 1.2 });
  add(g, box(0.95, 0.95, 0.06), mat(0xff3366, { emissive: 0.5 }), { x: 1.6, y: h + 2.3, z: 1.2, rz: Math.PI / 4 });
  return g;
}

// =========================================================================
// 3. ILLUMINATED LAHORE CANAL ROAD SCENERY
// =========================================================================

/** Shimmering Lahore Canal water channel with glowing floating paper-boat lanterns! */
export function buildCanalWaterStrip(M, { length = 48 } = {}) {
  const g = new THREE.Group();
  const waterMat = mat(0x0b4f5c, { roughness: 0.12, metalness: 0.45, emissive: 0.18, emissiveColor: 0x062c36 });
  const bankMat = mat(0x226b3a, { roughness: 0.85 });

  // Lush grassy canal embankment + shimmering water channel running alongside the road
  add(g, box(2.4, 0.35, length), bankMat, { x: 0, y: 0.1, z: length / 2 });
  add(g, box(9.5, 0.18, length), waterMat, { x: -5.8, y: -0.15, z: length / 2 });
  add(g, box(3.0, 0.45, length), bankMat, { x: -11.5, y: 0.15, z: length / 2 });

  // Glowing floating Jashn-e-Baharan paper-boat lanterns on the Canal!
  const boatColors = [0xff4d6d, 0xffc83d, 0xf97316, 0x22d3ee, 0xfff3b0];
  for (let i = 0; i < 8; i++) {
    const col = boatColors[i % boatColors.length];
    const bx = -2.8 - ((i * 2.1) % 6.2);
    const bz = 4 + i * 5.8;
    add(g, cone(0.42, 0.52, 4), mat(col, { emissive: 2.2, roughness: 0.3 }), { x: bx, y: 0.18, z: bz });
  }
  return g;
}

/** Lush fairy-lit Banyan / Neem tree lining Lahore Canal Road */
export function buildFairyLitTree(M, rng) {
  const g = new THREE.Group();
  const h = 3.6 + rng.next() * 1.4;
  add(g, cyl(0.28, 0.45, h, 8), mat(0x523420, { roughness: 0.9 }), { y: h / 2 });
  const c1 = mat(0x1b7a3d, { roughness: 0.82 });
  const c2 = mat(0x2ea04e, { roughness: 0.82 });
  add(g, sph(2.2, 10), c1, { y: h + 1.2 });
  add(g, sph(1.6, 9), c2, { x: 1.2, y: h + 0.7, z: 0.6 });
  add(g, sph(1.5, 9), c1, { x: -1.1, y: h + 0.9, z: -0.5 });

  // Warm golden fairy-light bulbs sparkling in the tree branches!
  const bulb = mat(0xffe082, { emissive: 2.4 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(g, sph(0.13, 6), bulb, { x: Math.cos(a) * 1.9, y: h + 0.8 + (i % 2) * 0.7, z: Math.sin(a) * 1.9 });
  }
  return g;
}

// =========================================================================
// 4. GULBERG / MM ALAM ROAD NIGHT STRIP ARCHITECTURE
// =========================================================================

/** Dramatic Multi-Level MM Alam Plaza with electric-blue LED columns & golden marquee */
export function buildMMAlamPlaza(M) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const dark = mat(0x161c2e, { roughness: 0.45, metalness: 0.3 });
  const blueLed = mat(0x2563eb, { emissive: 2.4, roughness: 0.2 });
  const goldBox = mat(0xfbbf24, { emissive: 1.8, roughness: 0.25 });
  const redAwning = mat(0xdc2626, { emissive: 0.4, roughness: 0.5 });

  // Tall 11m sleek modern commercial plaza
  add(g, box(6.4, 10.6, 4.2), dark, { y: 5.3 });
  add(g, box(5.8, 9.6, 0.2), assets.neonCafes[0], { y: 5.0, z: 2.08 });
  // Towering vertical royal-blue LED architectural fins (straight from MM Alam photo!)
  add(g, box(0.45, 11.4, 0.8), blueLed, { x: -3.1, y: 5.7, z: 2.0 });
  add(g, box(0.45, 11.4, 0.8), blueLed, { x: 3.1, y: 5.7, z: 2.0 });
  // Projecting glowing golden marquee cube + glowing red boutique awning
  add(g, box(2.4, 1.35, 1.3), goldBox, { x: -1.4, y: 3.4, z: 2.6 });
  add(g, box(2.6, 0.85, 1.2), redAwning, { x: 1.6, y: 2.9, z: 2.55, rx: 0.2 });
  addWarmLightPool(g, 6.6, 3.05);
  return g;
}

/** Tall Gulberg Neon Billboard Tower */
export function buildNeonTower(M, variant = 0) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();
  const dark = mat(0x1a2033, { roughness: 0.48, metalness: 0.35 });
  const neonColors = [0xf43f5e, 0x22d3ee, 0xa855f7];
  const neon = mat(neonColors[variant % neonColors.length], { emissive: 2.6, roughness: 0.2 });
  const h = 12.0 + (variant % 2) * 2.5;

  add(g, box(6.2, h, 4.0), dark, { y: h / 2 });
  addWarmLightPool(g, 6.2, 2.95);
  add(g, box(4.6, h - 1.2, 0.2), assets.neonCafes[(variant + 1) % assets.neonCafes.length], { y: h / 2, z: 2.02 });
  // Tall glowing vertical billboard projecting toward the street!
  add(g, box(0.28, 5.4, 1.6), neon, { x: -2.6, y: 6.2, z: 2.35 });
  add(g, box(5.2, 0.26, 4.2), neon, { y: h + 0.13 });
  return g;
}

export const LAHORE_SCENERY = {
  buildDelhiGateArch,
  buildCanalBridge,
  buildLibertyNeonArch,
  buildFoodStreetHaveli,
  buildWazirKhanMinaret,
  buildChaiDhaba,
  buildMallRoadGPO,
  buildAnarkaliBazaar,
  buildCanalWaterStrip,
  buildFairyLitTree,
  buildMMAlamPlaza,
  buildNeonTower
};
