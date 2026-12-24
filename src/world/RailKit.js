import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowOwnColor, mergeByMaterial } from './StaticBake.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { cloneDropInProp } from './ModelRegistry.js';

/**
 * Contoured 7-Vehicle Traffic & Blocker Kit:
 *   0: 2013 Suzuki WagonR       (jumpable onto/over, roofY: 1.56m)
 *   1: Suzuki Alto 660          (jumpable onto/over, roofY: 1.48m)
 *   2: Honda Civic 2017         (jumpable onto/over, roofY: 1.38m)
 *   3: Suzuki Mehran            (jumpable onto/over, roofY: 1.36m)
 *   4: Honda City 2017          (jumpable onto/over, roofY: 1.40m)
 *   5: Heavy Cargo Box Truck    (NON-jumpable, clearHeight: 3.20m)
 *   6: Lifted Monster Truck     (NON-jumpable, clearHeight: 3.05m)
 *
 * Plus ornate streetlamps with glowing fairy-light garlands and traffic signals.
 */

const rboxCache = new Map();
function rboxGeo(w, h, d, r = 0.04) {
  const k = `${w}_${h}_${d}_${r}`;
  if (!rboxCache.has(k)) {
    rboxCache.set(k, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.36)));
  }
  return rboxCache.get(k);
}

/**
 * Contoured longitudinal 3D car-hull loft generator (`-Z` front -> `+Z` rear).
 * Produces smooth automotive tumblehome, fender flare crowns, and raked windshields.
 * Each section: { z, yb, yw, yr, wb, ww, wr, crown }
 */
const loftCache = new Map();
function carLoftGeo(key, sections) {
  if (loftCache.has(key)) return loftCache.get(key);

  const ringPoints = (s) => {
    const c = s.crown ?? 0.035;
    const ch = Math.max(0.01, (s.yr - s.yw) * 0.14);
    const sc = Math.max(0.01, (s.yw - s.yb) * 0.12);
    return [
      [0, s.yb],
      [s.wb * 0.72, s.yb],
      [s.wb, s.yb + sc],
      [s.ww, s.yw - sc * 0.4],
      [s.ww * 0.985, s.yw],
      [s.wr + (s.ww - s.wr) * 0.18, s.yr - ch],
      [s.wr * 0.72, s.yr + c * 0.55],
      [0, s.yr + c],
      [-s.wr * 0.72, s.yr + c * 0.55],
      [-(s.wr + (s.ww - s.wr) * 0.18), s.yr - ch],
      [-s.ww * 0.985, s.yw],
      [-s.ww, s.yw - sc * 0.4],
      [-s.wb, s.yb + sc],
      [-s.wb * 0.72, s.yb]
    ];
  };

  const rings = sections.map((s) => ({ z: s.z, pts: ringPoints(s) }));
  const nPts = rings[0].pts.length;
  const pos = [];
  const uv = [];
  const idx = [];

  for (let r = 0; r < rings.length; r++) {
    const { z, pts } = rings[r];
    const vCoord = r / Math.max(1, rings.length - 1);
    for (let k = 0; k <= nPts; k++) {
      const p = pts[k % nPts];
      pos.push(p[0], p[1], z);
      uv.push(k / nPts, vCoord);
    }
  }

  const stride = nPts + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < nPts; k++) {
      const a = r * stride + k;
      const b = r * stride + (k + 1);
      const c = (r + 1) * stride + (k + 1);
      const d = (r + 1) * stride + k;
      idx.push(a, b, c, a, c, d);
    }
  }

  // Front cap (-Z outward)
  const s0 = sections[0];
  const fCenterIdx = pos.length / 3;
  pos.push(0, (s0.yb + s0.yr) * 0.5, s0.z);
  uv.push(0.5, 0.5);
  for (let k = 0; k < nPts; k++) {
    idx.push(fCenterIdx, k + 1, k);
  }

  // Rear cap (+Z outward)
  const sN = sections[sections.length - 1];
  const rCenterIdx = pos.length / 3;
  pos.push(0, (sN.yb + sN.yr) * 0.5, sN.z);
  uv.push(0.5, 0.5);
  const lastBase = (rings.length - 1) * stride;
  for (let k = 0; k < nPts; k++) {
    idx.push(rCenterIdx, lastBase + k, lastBase + k + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  loftCache.set(key, geo);
  return geo;
}

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, Math.ceil(d / 4));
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

const matCache = new Map();
function pbr(hex, { roughness = 0.36, metalness = 0.25, emissive = 0, emissiveColor = null, transparent = false, opacity = 1, clearcoat = 0, envMapIntensity = null } = {}) {
  const effRough = clearcoat > 0 ? Math.min(roughness, 0.18) : roughness;
  const effMetal = clearcoat > 0 ? Math.max(metalness, 0.42) : metalness;
  const envInt = envMapIntensity ?? (clearcoat > 0 ? 1.52 : 1.22);
  const k = `${hex}_${effRough}_${effMetal}_${emissive}_${emissiveColor}_${transparent}_${opacity}_${envInt}`;
  if (!matCache.has(k)) {
    const m = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: effRough,
      metalness: effMetal,
      emissive: emissive ? (emissiveColor ?? hex) : 0x000000,
      emissiveIntensity: emissive,
      transparent,
      opacity,
      envMapIntensity: envInt
    });
    matCache.set(k, m);
  }
  return matCache.get(k);
}

const texMatCache = new Map();
function getFasciaTextureMat(brand) {
  if (texMatCache.has(brand)) return texMatCache.get(brand);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#182234';
  for (let y = 6; y < 128; y += 12) ctx.fillRect(4, y, 248, 5);

  if (brand === 'wagonr') {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#cbd5e1'); g.addColorStop(1, '#64748b');
    ctx.fillStyle = g;
    ctx.fillRect(10, 20, 236, 15);
    ctx.fillRect(10, 56, 236, 15);
    ctx.fillRect(10, 92, 236, 15);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(128, 64, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(138, 48); ctx.lineTo(118, 57); ctx.lineTo(138, 71); ctx.lineTo(118, 80);
    ctx.stroke();
  } else if (brand === 'alto') {
    // Body-coloured nose: a slim slot with a chrome S
    ctx.fillStyle = '#0b0f17'; ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#334155';
    for (let y = 16; y < 120; y += 26) ctx.fillRect(10, y, 236, 7);
    ctx.fillStyle = '#e2e8f0'; ctx.font = '900 92px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('S', 128, 68);
  } else if (brand === 'civic') {
    // Wide black grille under one thick chrome wing that runs lamp to lamp
    ctx.fillStyle = '#05070c'; ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#1e293b';
    for (let y = 58; y < 124; y += 16) for (let x = (y / 16 | 0) % 2 * 8; x < 256; x += 16) ctx.fillRect(x, y, 10, 8);
    const g = ctx.createLinearGradient(0, 8, 0, 48);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#cbd5e1'); g.addColorStop(1, '#64748b');
    ctx.fillStyle = g; ctx.fillRect(0, 10, 256, 36);
    ctx.fillStyle = '#05070c'; ctx.fillRect(98, 14, 60, 88);
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 6; ctx.strokeRect(102, 18, 52, 80);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(114, 30, 9, 56); ctx.fillRect(133, 30, 9, 56); ctx.fillRect(114, 53, 28, 9);
  } else if (brand === 'mehran') {
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#3f3f46';
    for (let y = 14; y < 118; y += 22) ctx.fillRect(8, y, 240, 8);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('S', 128, 66);
  } else if (brand === 'honda2017') {
    // 2017 Honda City Solid Wing Face bold chrome bar + black honeycomb + H badge
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, 256, 128);
    const g = ctx.createLinearGradient(0, 0, 0, 44);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#e2e8f0'); g.addColorStop(1, '#64748b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 8, 256, 34);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(88, 12, 80, 96);
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 5;
    ctx.strokeRect(94, 18, 68, 84);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(108, 30, 10, 60);
    ctx.fillRect(138, 30, 10, 60);
    ctx.fillRect(108, 55, 40, 10);
  } else {
    // Heavy chrome commercial / monster grille
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#f8fafc'); g.addColorStop(0.5, '#94a3b8'); g.addColorStop(1, '#475569');
    ctx.fillStyle = g;
    for (let y = 14; y < 116; y += 24) ctx.fillRect(12, y, 232, 12);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.24, metalness: 0.68 });
  texMatCache.set(brand, mat);
  return mat;
}

function getPlateMat(code = 'LEA-13') {
  const k = `plate_${code}`;
  if (texMatCache.has(k)) return texMatCache.get(k);
  const c = document.createElement('canvas');
  c.width = 160; c.height = 56;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 56);
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, 36, 56);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 156, 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PB', 18, 34);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px monospace';
  ctx.fillText(code, 98, 37);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.1 });
  texMatCache.set(k, mat);
  return mat;
}

function addPart(parent, geo, mat, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, noOutline = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  m.receiveShadow = false;
  if (noOutline) m.userData.noOutline = true;
  parent.add(m);
  return m;
}

const wheelGeoCache = new Map();
let wheelTireMat = null;
let wheelRimMat = null;

function toColoredGeo(srcGeo, hex, matrix = null) {
  const geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  if (geo.hasAttribute('uv')) geo.deleteAttribute('uv');
  if (!geo.hasAttribute('normal')) geo.computeVertexNormals();
  if (matrix) geo.applyMatrix4(matrix);
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function getWheelGeos(sideSign, radius, width, rimHex, spokes, knobby) {
  const k = `${sideSign}_${radius}_${width}_${rimHex}_${spokes}_${knobby}`;
  if (wheelGeoCache.has(k)) return wheelGeoCache.get(k);

  const m4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const makeMat = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    pos.set(x, y, z);
    euler.set(rx, ry, rz);
    q.setFromEuler(euler);
    return m4.compose(pos, q, one);
  };

  const tireParts = [];
  const mainTire = new THREE.CylinderGeometry(radius, radius, width, 16);
  tireParts.push(toColoredGeo(mainTire, 0x111216, makeMat(0, 0, 0, 0, 0, Math.PI / 2)));
  mainTire.dispose();

  if (knobby) {
    const lugGeo = new THREE.BoxGeometry(width * 0.96, radius * 0.14, 0.09);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      tireParts.push(toColoredGeo(lugGeo, 0x111216, makeMat(0, Math.cos(a) * radius, Math.sin(a) * radius, -a, 0, 0)));
    }
    lugGeo.dispose();
  }
  const sideGeo = new THREE.CylinderGeometry(radius * 0.80, radius * 0.80, width + 0.008, 14);
  tireParts.push(toColoredGeo(sideGeo, 0x1c1f26, makeMat(0, 0, 0, 0, 0, Math.PI / 2)));
  sideGeo.dispose();

  const rimParts = [];
  const brakeGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.016, 14);
  rimParts.push(toColoredGeo(brakeGeo, 0x475569, makeMat(0, 0, 0, 0, 0, Math.PI / 2)));
  brakeGeo.dispose();

  const lipGeo = new THREE.TorusGeometry(radius * 0.58, knobby ? 0.042 : 0.022, 6, 16);
  rimParts.push(toColoredGeo(lipGeo, rimHex, makeMat(sideSign * (width * 0.46), 0, 0, 0, Math.PI / 2, 0)));
  lipGeo.dispose();

  const hubGeo = new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.036, 10);
  rimParts.push(toColoredGeo(hubGeo, rimHex, makeMat(0, 0, 0, 0, 0, Math.PI / 2)));
  hubGeo.dispose();

  const spokeGeo = new THREE.BoxGeometry(width + 0.024, radius * 0.54, knobby ? 0.065 : 0.036);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    rimParts.push(toColoredGeo(spokeGeo, rimHex, makeMat(sideSign * 0.006, 0, 0, a, 0, 0)));
  }
  spokeGeo.dispose();

  const res = {
    tireGeo: BufferGeometryUtils.mergeGeometries(tireParts, false),
    rimGeo: BufferGeometryUtils.mergeGeometries(rimParts, false)
  };
  for (const g of tireParts) g.dispose();
  for (const g of rimParts) g.dispose();
  wheelGeoCache.set(k, res);
  return res;
}

function addWheel(parent, wheels, x, y, z, radius = 0.30, width = 0.20, rimHex = 0xd4d4d8, spokes = 5, knobby = false) {
  const wg = new THREE.Group();
  wg.position.set(x, y, z);
  if (!wheelTireMat) {
    wheelTireMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.06 });
    wheelRimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.20, metalness: 0.84, envMapIntensity: 1.15 });
  }
  const sideSign = x >= 0 ? 1 : -1;
  const { tireGeo, rimGeo } = getWheelGeos(sideSign, radius, width, rimHex, spokes, knobby);
  const tireMesh = new THREE.Mesh(tireGeo, wheelTireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = false;
  tireMesh.userData.noOutline = true;
  const rimMesh = new THREE.Mesh(rimGeo, wheelRimMat);
  rimMesh.castShadow = false;
  rimMesh.receiveShadow = false;
  rimMesh.userData.noOutline = true;
  wg.add(tireMesh, rimMesh);
  parent.add(wg);
  wheels.push(wg);
  return wg;
}

let sharedHlBaseMat = null;
let sharedHlFlashMat = null;
export function getHeadlightMaterials() {
  if (!sharedHlBaseMat) {
    sharedHlBaseMat = new THREE.MeshStandardMaterial({
      color: 0xfffce8, emissive: 0xffe484, emissiveIntensity: 2.6, roughness: 0.12
    });
    sharedHlFlashMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xfff3b0, emissiveIntensity: 6.0, roughness: 0.08
    });
  }
  return { base: sharedHlBaseMat, flash: sharedHlFlashMat };
}

function addLampPair(parent, xOff, y, z, { w = 0.30, h = 0.14, round = false, drl = false, hlM = null, hlMeshes = null } = {}) {
  const mat = hlM || getHeadlightMaterials().base;
  const indM = pbr(0xff9f1c, { emissive: 1.2, roughness: 0.25 });
  const housingM = pbr(0x0b0f17, { roughness: 0.35, metalness: 0.6 });
  for (const sx of [-xOff, xOff]) {
    if (round) {
      addPart(parent, new THREE.CylinderGeometry(w * 0.54, w * 0.54, 0.06, 12), housingM, { x: sx, y, z, rx: Math.PI / 2, cast: false });
      const hl = addPart(parent, new THREE.CylinderGeometry(w * 0.44, w * 0.44, 0.07, 12), mat, { x: sx, y, z: z - 0.01, rx: Math.PI / 2, cast: false });
      hl.userData.isHeadlightMesh = true;
      if (hlMeshes) hlMeshes.push(hl);
    } else {
      addPart(parent, rboxGeo(w + 0.04, h + 0.04, 0.05, 0.02), housingM, { x: sx, y, z: z + 0.01, cast: false });
      const hl = addPart(parent, rboxGeo(w, h, 0.06, 0.02), mat, { x: sx, y, z, cast: false });
      hl.userData.isHeadlightMesh = true;
      if (hlMeshes) hlMeshes.push(hl);
      if (drl) {
        addPart(parent, rboxGeo(w * 0.92, 0.032, 0.07, 0.01), pbr(0xffffff, { emissive: 2.5, roughness: 0.1 }), {
          x: sx, y: y - h * 0.36, z: z - 0.01, cast: false
        });
      } else {
        addPart(parent, rboxGeo(0.09, h * 0.85, 0.065, 0.015), indM, {
          x: sx + Math.sign(sx) * (w * 0.44), y, z: z + 0.015, cast: false
        });
      }
    }
  }
}

function addSideMirrors(parent, xOffset, y, z, mat) {
  for (const sx of [-xOffset, xOffset]) {
    addPart(parent, rboxGeo(0.15, 0.09, 0.11, 0.025), mat, { x: sx, y, z, cast: false });
    addPart(parent, rboxGeo(0.08, 0.045, 0.045, 0.01), mat, { x: sx - Math.sign(sx) * 0.08, y: y - 0.02, z: z - 0.01, cast: false });
  }
}

function addWheelWellDetails(parent, xOffset, wheelY, zFront, zRear, archR, width, trimM) {
  for (const sz of [zFront, zRear]) {
    addPart(parent, new THREE.CylinderGeometry(archR * 0.92, archR * 0.92, width - 0.14, 14), trimM, {
      x: 0, y: wheelY + 0.03, z: sz, rz: Math.PI / 2, cast: false
    });
    for (const sx of [-xOffset, xOffset]) {
      addPart(parent, new THREE.TorusGeometry(archR, 0.032, 6, 16, Math.PI), trimM, {
        x: sx, y: wheelY - 0.01, z: sz, ry: Math.PI / 2, cast: false
      });
    }
  }
}

function addRearCluster(parent, { w = 1.66, yBump = 0.36, yLamp = 0.74, yPlate = 0.54, zRear, lampW = 0.28, lampH = 0.18, trimM, chromeM, tailM, plateCode = 'LEA-13' }) {
  const amberM = pbr(0xff9f1c, { emissive: 0.85, roughness: 0.25 });
  addPart(parent, rboxGeo(w, 0.18, 0.16, 0.03), trimM, { y: yBump, z: zRear, cast: false });
  addPart(parent, rboxGeo(w * 0.44, 0.045, 0.05, 0.01), chromeM, { y: yLamp + 0.04, z: zRear + 0.02, cast: false });
  for (const sx of [-(w * 0.37), w * 0.37]) {
    addPart(parent, rboxGeo(lampW, lampH, 0.06, 0.02), tailM, { x: sx, y: yLamp, z: zRear + 0.02, cast: false });
    addPart(parent, rboxGeo(lampW * 0.34, lampH * 0.48, 0.07, 0.01), amberM, { x: sx + Math.sign(sx) * (lampW * 0.26), y: yLamp - 0.02, z: zRear + 0.02, cast: false });
  }
  addPart(parent, rboxGeo(0.46, 0.16, 0.04, 0.01), getPlateMat(plateCode), { y: yPlate, z: zRear + 0.03, cast: false });
}

/**
 * Doors, handles, a chrome waistline and side windows. `ww`/`yw` and `wr`/`yr` are the cabin's
 * waist and roof from its loft, `cabin` where that shape starts and ends, `seams` the door edges.
 */
function addDoors(parent, { ww, yw, wr, yr, cabin, seams }, chromeM, trimM, glassM) {
  const x0 = ww * 0.985, x1 = wr + (ww - wr) * 0.18, y1 = yr - (yr - yw) * 0.14;
  const lean = Math.atan2(x0 - x1, y1 - yw), up = Math.hypot(x0 - x1, y1 - yw);
  const first = seams[0], last = seams[seams.length - 1], mid = (first + last) / 2, len = last - first;
  for (const s of [-1, 1]) {
    addPart(parent, rboxGeo(0.024, 0.03, len + 0.4, 0.008), chromeM, { x: s * x0, y: yw - 0.005, z: mid, cast: false });
    addPart(parent, rboxGeo(0.03, 0.07, len + 0.3, 0.01), trimM, { x: s * (ww - 0.018), y: yw * 0.5 + 0.10, z: mid, cast: false });
    seams.forEach((z, i) => {
      addPart(parent, rboxGeo(0.014, yw - 0.34, 0.018, 0.004), trimM, { x: s * (ww - 0.014), y: (yw + 0.26) / 2, z, cast: false });
      if (!i) return;
      addPart(parent, rboxGeo(0.03, 0.03, 0.13, 0.008), chromeM, { x: s * (ww + 0.002), y: yw - 0.13, z: z - 0.14, cast: false });
      const a = Math.max(seams[i - 1], cabin[0]) + 0.035, b = Math.min(z, cabin[1]) - 0.035;
      if (b - a > 0.12) addPart(parent, rboxGeo(0.02, up - 0.07, b - a, 0.008), glassM, { x: s * ((x0 + x1) / 2 + 0.004), y: (yw + y1) / 2, z: (a + b) / 2, rz: s * lean, cast: false });
    });
  }
}

/** Back window laid on the slope between two points of the body, `[height, z]` top and bottom. */
function addBackGlass(parent, w, [yt, zt], [yb, zb], glassM) {
  const a = Math.atan2(zb - zt, yt - yb);
  addPart(parent, rboxGeo(w, Math.hypot(zb - zt, yt - yb) - 0.08, 0.02, 0.008), glassM,
    { y: (yt + yb) / 2 + Math.sin(a) * 0.022, z: (zt + zb) / 2 + Math.cos(a) * 0.022, rx: -a, cast: false });
}

/** Lahore taxi lamp. */
function addTaxiSign(parent, y, z) {
  addPart(parent, rboxGeo(0.44, 0.13, 0.15, 0.03), pbr(0xffd23f, { emissive: 0.7, roughness: 0.4 }), { y, z, cast: false });
  addPart(parent, rboxGeo(0.30, 0.05, 0.16, 0.01), pbr(0x161922, { roughness: 0.6 }), { y, z, cast: false });
}

function addPakPlate(parent, y, z, code = 'LEA-13') {
  addPart(parent, rboxGeo(0.46, 0.16, 0.04, 0.01), getPlateMat(code), { y, z, cast: false });
}

let railDeckGeo = null;
export function buildCatenaryMast(M, { side = 1, height = 6.2 } = {}) {
  const g = new THREE.Group();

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

  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4, emissive: 0xffb830, emissiveIntensity: 2.4, roughness: 0.2
  });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), bulbMat);
  globe.position.set(-side * (reach - 0.1), height - 0.88, 0);
  g.add(globe);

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

let beamMat = null;
function addHeadlightBeam(parent, zFront, width = 1.65) {
  if (!beamMat) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 128, 0, 0);
    g.addColorStop(0, 'rgba(255, 246, 178, 0.42)');
    g.addColorStop(0.6, 'rgba(255, 232, 130, 0.14)');
    g.addColorStop(1, 'rgba(255, 232, 130, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(18, 128);
    ctx.lineTo(46, 128);
    ctx.lineTo(64, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    beamMat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, 2.8), beamMat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, 0.04, zFront - 1.45);
  m.userData.noOutline = true;
  parent.add(m);
  return m;
}

export const VEHICLE_TYPES = ['wagonR', 'alto', 'civic', 'mehran', 'honda2017', 'truck', 'monsterTruck'];

const DROP_KEYS = {
  wagonR: 'wagonr',
  alto: 'alto',
  civic: 'civic',
  mehran: 'mehran',
  honda2017: 'honda',
  truck: 'truck',
  monsterTruck: 'monsterTruck'
};

/**
 * Populate any of the 7 contoured vehicle types into `body`, registering rotating wheels.
 * Supports optional user drop-in `.glb` overrides (`wagonr.glb`, `alto.glb`, `civic.glb`,
 * `mehran.glb`, `honda.glb`, `truck.glb`, `monster-truck.glb`) automatically.
 */
let trimMatteMat = null;
let trimChromeMat = null;
let trimEmissiveMat = null;

function compactVehicleDetails(body) {
  if (!trimMatteMat) {
    trimMatteMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.62, metalness: 0.22, envMapIntensity: 0.9
    });
    trimChromeMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.18, metalness: 0.85, envMapIntensity: 1.25
    });
    trimEmissiveMat = new THREE.MeshStandardMaterial({
      vertexColors: true, emissive: 0xffffff, emissiveIntensity: 1.25, roughness: 0.25, metalness: 0.1
    });
    // Each lamp glows in its own colour, not white
    glowOwnColor(trimEmissiveMat);
  }

  body.updateMatrixWorld(true);
  const matteParts = [];
  const chromeParts = [];
  const emissiveParts = [];
  const toRemove = [];

  for (const obj of body.children) {
    if (!obj.isMesh || !obj.geometry || !obj.material) continue;
    const m = obj.material;
    // Keep main outlinable painted hull, textured fascia/plates, transparent beams, and dynamic headlights
    if (!obj.userData.noOutline || m.map || m.transparent || obj.userData.isHeadlightMesh) continue;

    const geo = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    if (geo.hasAttribute('uv')) geo.deleteAttribute('uv');
    if (!geo.hasAttribute('normal')) geo.computeVertexNormals();
    geo.applyMatrix4(obj.matrix);

    const isEmissive = (m.emissiveIntensity || 0) > 0.2;
    const c = isEmissive && m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0 ? m.emissive : m.color;
    const n = geo.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    if (isEmissive) emissiveParts.push(geo);
    else if ((m.metalness || 0) >= 0.72) chromeParts.push(geo);
    else matteParts.push(geo);

    toRemove.push(obj);
  }

  for (const obj of toRemove) body.remove(obj);

  const addMerged = (parts, mat) => {
    if (!parts.length) return;
    const merged = BufferGeometryUtils.mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData.noOutline = true;
    body.add(m);
  };
  addMerged(matteParts, trimMatteMat);
  addMerged(chromeParts, trimChromeMat);
  addMerged(emissiveParts, trimEmissiveMat);
}

function populateVehicleBody(body, wheels, type, colorIdx = 0, hlM = null, hlMeshes = null) {
  const dropKey = DROP_KEYS[type];
  const dropIn = dropKey ? cloneDropInProp(dropKey) : null;
  const isTruck = type === 'truck' || type === 'monsterTruck';
  const clearHeight = type === 'truck' ? 3.20
    : type === 'monsterTruck' ? 3.05
    : type === 'alto' ? 1.48
    : type === 'wagonR' ? 1.56
    : type === 'honda2017' ? 1.40
    : type === 'civic' ? 1.38
    : 1.36;
  const halfLength = type === 'truck' ? 2.45
    : type === 'monsterTruck' ? 2.15
    : (type === 'civic' || type === 'honda2017') ? 2.12
    : 1.82;

  if (dropIn) {
    dropIn.traverse((m) => {
      if (m.isMesh) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        m.castShadow = !m.material?.transparent && (m.geometry.boundingSphere?.radius || 0) > 0.25;
        m.userData.noOutline = true;
      }
    });
    body.add(dropIn);
    return {
      clearHeight,
      roofY: clearHeight,
      jumpable: !isTruck,
      halfLength,
      beamMesh: addHeadlightBeam(body, -halfLength - 0.05, isTruck ? 1.95 : 1.72)
    };
  }

  const glassM = pbr(0x07111e, { roughness: 0.06, metalness: 0.55, clearcoat: 1.0, envMapIntensity: 1.65 });
  const trimBlack = pbr(0x161922, { roughness: 0.68, metalness: 0.14 });
  const chromeM = pbr(0xe2e8f0, { roughness: 0.12, metalness: 0.94, envMapIntensity: 1.55 });
  const tailM = pbr(0xe01208, { emissive: 1.25, roughness: 0.20 });
  const headMat = hlM || getHeadlightMaterials().base;
  let beamMesh = null;

  if (type === 'wagonR') {
    const palette = [0xf7b715, 0x18a5a0, 0xf4f1e8, 0xd9402a, 0x3d86d6];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.15, metalness: 0.62, clearcoat: 1.0, envMapIntensity: 1.45 });
    const hull = carLoftGeo('wr_hull_v2', [
      { z: -1.80, yb: 0.24, yw: 0.74, yr: 0.76, wb: 0.74, ww: 0.79, wr: 0.74, crown: 0.03 },
      { z: -1.36, yb: 0.23, yw: 0.86, yr: 0.94, wb: 0.80, ww: 0.85, wr: 0.79, crown: 0.035 },
      { z: -0.96, yb: 0.22, yw: 0.93, yr: 0.98, wb: 0.80, ww: 0.85, wr: 0.78, crown: 0.03 },
      { z: -0.50, yb: 0.22, yw: 0.95, yr: 1.54, wb: 0.79, ww: 0.83, wr: 0.67, crown: 0.04 },
      { z:  0.80, yb: 0.22, yw: 0.96, yr: 1.54, wb: 0.79, ww: 0.83, wr: 0.67, crown: 0.04 },
      { z:  1.58, yb: 0.24, yw: 0.94, yr: 1.50, wb: 0.79, ww: 0.83, wr: 0.66, crown: 0.03 },
      { z:  1.80, yb: 0.26, yw: 0.80, yr: 0.96, wb: 0.75, ww: 0.79, wr: 0.72, crown: 0.02 }
    ]);
    const glass = carLoftGeo('wr_glass_v2', [
      { z: -0.92, yb: 0.95, yw: 1.18, yr: 1.24, wb: 0.74, ww: 0.72, wr: 0.68, crown: 0.01 },
      { z: -0.48, yb: 0.96, yw: 1.32, yr: 1.49, wb: 0.79, ww: 0.75, wr: 0.65, crown: 0.01 },
      { z:  1.48, yb: 0.96, yw: 1.32, yr: 1.47, wb: 0.79, ww: 0.75, wr: 0.64, crown: 0.01 },
      { z:  1.66, yb: 0.95, yw: 1.20, yr: 1.42, wb: 0.74, ww: 0.71, wr: 0.63, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.42, 0.12, 3.30, 0.02), trimBlack, { y: 0.24, cast: false });
    addWheelWellDetails(body, 0.83, 0.29, -1.22, 1.22, 0.35, 1.66, trimBlack);
    for (const sx of [-0.58, 0.58]) {
      addPart(body, cyl(0.026, 0.026, 1.98, 8), chromeM, { x: sx, y: 1.60, z: 0.45, rx: Math.PI / 2, cast: false });
    }
    addDoors(body, { ww: 0.83, yw: 0.955, wr: 0.67, yr: 1.54, cabin: [-0.48, 1.5], seams: [-0.52, 0.30, 1.02, 1.50] }, chromeM, trimBlack, glassM);
    addBackGlass(body, 1.18, [1.50, 1.59], [0.98, 1.795], glassM);
    if (colorIdx % palette.length === 0) addTaxiSign(body, 1.66, -0.05);
    addSideMirrors(body, 0.92, 0.98, -0.76, paint);
    addPart(body, rboxGeo(0.84, 0.19, 0.05, 0.015), getFasciaTextureMat('wagonr'), { y: 0.62, z: -1.80, cast: false });
    addPart(body, rboxGeo(1.04, 0.13, 0.05, 0.02), trimBlack, { y: 0.36, z: -1.81, cast: false });
    addLampPair(body, 0.58, 0.64, -1.79, { w: 0.28, h: 0.16, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.36, -1.83, 'LEA-13');
    beamMesh = addHeadlightBeam(body, -1.85, 1.68);
    addRearCluster(body, { w: 1.60, yBump: 0.34, yLamp: 0.82, yPlate: 0.55, zRear: 1.80, lampW: 0.16, lampH: 0.46, trimM: trimBlack, chromeM, tailM, plateCode: 'LEA-13' });
    for (const sx of [-0.78, 0.78]) {
      addWheel(body, wheels, sx, 0.29, -1.22, 0.29, 0.20, 0xd4d4d8, 6);
      addWheel(body, wheels, sx, 0.29, 1.22, 0.29, 0.20, 0xd4d4d8, 6);
    }
  } else if (type === 'alto') {
    // ---- 660cc ALTO: tiny, upright and all cabin ----
    const palette = [0xf4f1e8, 0x2f6fc4, 0xc8372d, 0xb9c2c9];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.2, metalness: 0.35, clearcoat: 0.9 });
    const hull = carLoftGeo('alto_hull', [
      { z: -1.70, yb: 0.24, yw: 0.70, yr: 0.76, wb: 0.68, ww: 0.71, wr: 0.67, crown: 0.03 },
      { z: -1.46, yb: 0.22, yw: 0.84, yr: 0.92, wb: 0.73, ww: 0.76, wr: 0.71, crown: 0.04 },
      { z: -1.00, yb: 0.21, yw: 0.90, yr: 0.97, wb: 0.73, ww: 0.76, wr: 0.70, crown: 0.03 },
      { z: -0.44, yb: 0.21, yw: 0.91, yr: 1.45, wb: 0.72, ww: 0.76, wr: 0.63, crown: 0.035 },
      { z:  1.30, yb: 0.21, yw: 0.93, yr: 1.45, wb: 0.72, ww: 0.76, wr: 0.63, crown: 0.035 },
      { z:  1.60, yb: 0.22, yw: 0.92, yr: 1.36, wb: 0.72, ww: 0.75, wr: 0.62, crown: 0.02 },
      { z:  1.70, yb: 0.25, yw: 0.84, yr: 0.94, wb: 0.69, ww: 0.72, wr: 0.67, crown: 0.02 }
    ]);
    const glass = carLoftGeo('alto_glass', [
      { z: -0.95, yb: 0.92, yw: 1.02, yr: 1.05, wb: 0.68, ww: 0.67, wr: 0.64, crown: 0.01 },
      { z: -0.43, yb: 0.93, yw: 1.24, yr: 1.41, wb: 0.71, ww: 0.69, wr: 0.61, crown: 0.01 },
      { z:  1.28, yb: 0.94, yw: 1.24, yr: 1.40, wb: 0.70, ww: 0.67, wr: 0.60, crown: 0.01 },
      { z:  1.66, yb: 0.96, yw: 1.12, yr: 1.32, wb: 0.68, ww: 0.67, wr: 0.60, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.32, 0.11, 3.10, 0.02), trimBlack, { y: 0.22, cast: false });
    addWheelWellDetails(body, 0.735, 0.27, -1.16, 1.18, 0.32, 1.50, trimBlack);
    addDoors(body, { ww: 0.76, yw: 0.91, wr: 0.63, yr: 1.45, cabin: [-0.42, 1.30], seams: [-0.48, 0.38, 1.14] }, chromeM, trimBlack, glassM);
    addSideMirrors(body, 0.83, 0.95, -0.62, paint);
    addPart(body, rboxGeo(0.50, 0.12, 0.05, 0.015), getFasciaTextureMat('alto'), { y: 0.60, z: -1.71, cast: false });
    addPart(body, rboxGeo(1.02, 0.15, 0.06, 0.02), trimBlack, { y: 0.35, z: -1.71, cast: false });
    // Big eyes that climb up the wings
    addLampPair(body, 0.48, 0.66, -1.71, { w: 0.28, h: 0.20, hlM: headMat, hlMeshes });
    for (const sx of [-0.56, 0.56]) addPart(body, cyl(0.05, 0.05, 0.05, 10), pbr(0xfff6d5, { emissive: 0.8 }), { x: sx, y: 0.36, z: -1.73, rx: Math.PI / 2, cast: false });
    addPakPlate(body, 0.35, -1.76, 'ALT-66');
    beamMesh = addHeadlightBeam(body, -1.76, 1.52);
    addPart(body, rboxGeo(1.10, 0.05, 0.20, 0.02), paint, { y: 1.43, z: 1.62, cast: false });
    addRearCluster(body, { w: 1.48, yBump: 0.34, yLamp: 0.72, yPlate: 0.56, zRear: 1.70, lampW: 0.17, lampH: 0.30, trimM: trimBlack, chromeM, tailM, plateCode: 'ALT-66' });
    for (const sx of [-0.70, 0.70]) {
      addWheel(body, wheels, sx, 0.27, -1.16, 0.27, 0.17, 0xcbd5e1, 7);
      addWheel(body, wheels, sx, 0.27, 1.18, 0.27, 0.17, 0xcbd5e1, 7);
    }
  } else if (type === 'civic') {
    // ---- CIVIC: long, low and wide, with the roof running down to the boot ----
    const palette = [0xf6f6f2, 0xa31621, 0x1b2430, 0x2358b8];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.14, metalness: 0.55, clearcoat: 1.0 });
    const hull = carLoftGeo('civic_hull', [
      { z: -2.18, yb: 0.22, yw: 0.60, yr: 0.64, wb: 0.76, ww: 0.82, wr: 0.76, crown: 0.03 },
      { z: -1.86, yb: 0.20, yw: 0.70, yr: 0.77, wb: 0.85, ww: 0.91, wr: 0.82, crown: 0.045 },
      { z: -0.92, yb: 0.20, yw: 0.84, yr: 0.91, wb: 0.86, ww: 0.92, wr: 0.82, crown: 0.045 },
      { z: -0.14, yb: 0.20, yw: 0.87, yr: 1.34, wb: 0.85, ww: 0.91, wr: 0.66, crown: 0.035 },
      { z:  0.56, yb: 0.20, yw: 0.90, yr: 1.35, wb: 0.85, ww: 0.91, wr: 0.66, crown: 0.035 },
      { z:  1.76, yb: 0.22, yw: 0.93, yr: 1.03, wb: 0.86, ww: 0.93, wr: 0.78, crown: 0.02 },
      { z:  2.14, yb: 0.28, yw: 0.88, yr: 0.96, wb: 0.80, ww: 0.86, wr: 0.76, crown: 0.02 }
    ]);
    const glass = carLoftGeo('civic_glass', [
      { z: -0.86, yb: 0.88, yw: 0.97, yr: 1.00, wb: 0.77, ww: 0.75, wr: 0.70, crown: 0.02 },
      { z: -0.13, yb: 0.89, yw: 1.18, yr: 1.31, wb: 0.80, ww: 0.76, wr: 0.63, crown: 0.02 },
      { z:  0.58, yb: 0.92, yw: 1.18, yr: 1.32, wb: 0.80, ww: 0.76, wr: 0.63, crown: 0.02 },
      { z:  1.62, yb: 0.94, yw: 1.05, yr: 1.10, wb: 0.72, ww: 0.70, wr: 0.64, crown: 0.02 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.62, 0.11, 3.96, 0.02), trimBlack, { y: 0.22, cast: false });
    addWheelWellDetails(body, 0.895, 0.32, -1.38, 1.36, 0.375, 1.82, trimBlack);
    addDoors(body, { ww: 0.91, yw: 0.885, wr: 0.66, yr: 1.345, cabin: [-0.12, 0.62], seams: [-0.56, 0.28, 1.06] }, chromeM, trimBlack, glassM);
    addSideMirrors(body, 0.97, 0.92, -0.58, paint);
    addPart(body, rboxGeo(1.16, 0.25, 0.06, 0.02), getFasciaTextureMat('civic'), { y: 0.55, z: -2.18, cast: false });
    addPart(body, rboxGeo(1.10, 0.13, 0.06, 0.02), trimBlack, { y: 0.31, z: -2.19, cast: false });
    for (const s of [-1, 1]) addPart(body, rboxGeo(0.22, 0.17, 0.08, 0.02), trimBlack, { x: s * 0.70, y: 0.36, z: -2.14, cast: false });
    addLampPair(body, 0.68, 0.58, -2.185, { w: 0.32, h: 0.11, drl: true, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.33, -2.24, 'LEC-17');
    beamMesh = addHeadlightBeam(body, -2.22, 1.80);
    addRearCluster(body, { w: 1.74, yBump: 0.35, yLamp: 0.78, yPlate: 0.56, zRear: 2.14, lampW: 0.10, lampH: 0.28, trimM: trimBlack, chromeM, tailM, plateCode: 'LEC-17' });
    // The bracket-shaped tail lamps everybody knows it by
    for (const s of [-1, 1]) for (const y of [0.90, 0.67]) addPart(body, rboxGeo(0.30, 0.055, 0.07, 0.015), tailM, { x: s * 0.53, y, z: 2.15, cast: false });
    for (const sx of [-0.83, 0.83]) {
      addWheel(body, wheels, sx, 0.32, -1.38, 0.32, 0.22, 0xe2e8f0, 5);
      addWheel(body, wheels, sx, 0.32, 1.36, 0.32, 0.22, 0xe2e8f0, 5);
    }
  } else if (type === 'mehran') {
    const palette = [0xfaf6ea, 0xf7b715, 0xd9482b, 0x5fb3e8];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.24, metalness: 0.24, clearcoat: 0.85 });
    const hull = carLoftGeo('meh_hull_v2', [
      { z: -1.68, yb: 0.22, yw: 0.74, yr: 0.78, wb: 0.72, ww: 0.75, wr: 0.71, crown: 0.02 },
      { z: -1.12, yb: 0.22, yw: 0.80, yr: 0.85, wb: 0.75, ww: 0.78, wr: 0.73, crown: 0.02 },
      { z: -0.68, yb: 0.21, yw: 0.82, yr: 0.85, wb: 0.75, ww: 0.78, wr: 0.73, crown: 0.02 },
      { z: -0.22, yb: 0.21, yw: 0.84, yr: 1.34, wb: 0.74, ww: 0.77, wr: 0.63, crown: 0.025 },
      { z:  1.12, yb: 0.21, yw: 0.84, yr: 1.34, wb: 0.74, ww: 0.77, wr: 0.63, crown: 0.025 },
      { z:  1.54, yb: 0.22, yw: 0.78, yr: 1.18, wb: 0.74, ww: 0.77, wr: 0.65, crown: 0.02 },
      { z:  1.68, yb: 0.24, yw: 0.72, yr: 0.82, wb: 0.71, ww: 0.74, wr: 0.69, crown: 0.02 }
    ]);
    const glass = carLoftGeo('meh_glass_v2', [
      { z: -0.64, yb: 0.84, yw: 1.04, yr: 1.06, wb: 0.69, ww: 0.68, wr: 0.64, crown: 0.01 },
      { z: -0.20, yb: 0.85, yw: 1.14, yr: 1.29, wb: 0.73, ww: 0.70, wr: 0.61, crown: 0.01 },
      { z:  1.10, yb: 0.85, yw: 1.14, yr: 1.29, wb: 0.73, ww: 0.70, wr: 0.61, crown: 0.01 },
      { z:  1.48, yb: 0.84, yw: 1.04, yr: 1.14, wb: 0.69, ww: 0.68, wr: 0.63, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.36, 0.11, 3.06, 0.02), trimBlack, { y: 0.22, cast: false });
    addPart(body, rboxGeo(1.60, 0.17, 0.20, 0.03), trimBlack, { y: 0.32, z: -1.70, cast: false });
    addPart(body, rboxGeo(1.60, 0.17, 0.20, 0.03), trimBlack, { y: 0.32, z: 1.70, cast: false });
    addWheelWellDetails(body, 0.75, 0.26, -1.10, 1.12, 0.31, 1.54, trimBlack);
    addDoors(body, { ww: 0.77, yw: 0.84, wr: 0.63, yr: 1.34, cabin: [-0.20, 1.12], seams: [-0.46, 0.42, 1.10] }, chromeM, trimBlack, glassM);
    addBackGlass(body, 1.14, [1.19, 1.54], [0.80, 1.685], glassM);
    if (colorIdx % palette.length === 1) addTaxiSign(body, 1.42, 0.1);
    addSideMirrors(body, 0.83, 0.88, -0.48, trimBlack);
    addPart(body, rboxGeo(0.74, 0.18, 0.05, 0.015), getFasciaTextureMat('mehran'), { y: 0.60, z: -1.69, cast: false });
    addLampPair(body, 0.52, 0.60, -1.68, { w: 0.26, h: 0.14, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.32, -1.81, 'LHR-09');
    beamMesh = addHeadlightBeam(body, -1.78, 1.54);
    addRearCluster(body, { w: 1.54, yBump: 0.32, yLamp: 0.64, yPlate: 0.46, zRear: 1.70, lampW: 0.30, lampH: 0.17, trimM: trimBlack, chromeM, tailM, plateCode: 'LHR-09' });
    for (const sx of [-0.71, 0.71]) {
      addWheel(body, wheels, sx, 0.26, -1.10, 0.26, 0.17, 0x94a3b8, 4);
      addWheel(body, wheels, sx, 0.26, 1.12, 0.26, 0.17, 0x94a3b8, 4);
    }
  } else if (type === 'honda2017') {
    const palette = [0x20242c, 0xf4f1e8, 0x0f8f8a, 0xb5281e, 0xf08a24];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.15, metalness: 0.64, clearcoat: 1.0 });
    const hull = carLoftGeo('hc17_hull_v2', [
      { z: -2.10, yb: 0.23, yw: 0.62, yr: 0.64, wb: 0.76, ww: 0.81, wr: 0.74, crown: 0.03 },
      { z: -1.36, yb: 0.22, yw: 0.82, yr: 0.86, wb: 0.83, ww: 0.88, wr: 0.79, crown: 0.04 },
      { z: -0.84, yb: 0.22, yw: 0.88, yr: 0.91, wb: 0.83, ww: 0.88, wr: 0.79, crown: 0.03 },
      { z: -0.18, yb: 0.22, yw: 0.90, yr: 1.38, wb: 0.82, ww: 0.87, wr: 0.68, crown: 0.035 },
      { z:  0.74, yb: 0.22, yw: 0.92, yr: 1.37, wb: 0.82, ww: 0.87, wr: 0.68, crown: 0.03 },
      { z:  1.42, yb: 0.22, yw: 0.92, yr: 1.00, wb: 0.83, ww: 0.88, wr: 0.78, crown: 0.025 },
      { z:  2.06, yb: 0.25, yw: 0.84, yr: 0.88, wb: 0.76, ww: 0.81, wr: 0.74, crown: 0.02 }
    ]);
    const glass = carLoftGeo('hc17_glass_v2', [
      { z: -0.78, yb: 0.90, yw: 1.08, yr: 1.12, wb: 0.74, ww: 0.73, wr: 0.68, crown: 0.01 },
      { z: -0.16, yb: 0.91, yw: 1.24, yr: 1.34, wb: 0.78, ww: 0.76, wr: 0.65, crown: 0.01 },
      { z:  0.72, yb: 0.92, yw: 1.24, yr: 1.34, wb: 0.78, ww: 0.76, wr: 0.65, crown: 0.01 },
      { z:  1.36, yb: 0.92, yw: 1.08, yr: 1.04, wb: 0.74, ww: 0.72, wr: 0.68, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.50, 0.11, 3.84, 0.02), trimBlack, { y: 0.24, cast: false });
    addWheelWellDetails(body, 0.84, 0.29, -1.34, 1.34, 0.35, 1.74, trimBlack);
    addDoors(body, { ww: 0.87, yw: 0.91, wr: 0.68, yr: 1.375, cabin: [-0.16, 0.76], seams: [-0.56, 0.30, 1.02] }, chromeM, trimBlack, glassM);
    addBackGlass(body, 1.16, [1.40, 0.76], [1.03, 1.42], glassM);
    addSideMirrors(body, 0.92, 0.91, -0.66, paint);
    // Signature 2017 City Shark-Fin antenna + Solid Wing Face chrome grille + LED DRLs!
    addPart(body, rboxGeo(0.05, 0.08, 0.18, 0.01), paint, { y: 1.43, z: 0.68, cast: false });
    addPart(body, rboxGeo(0.88, 0.18, 0.06, 0.015), getFasciaTextureMat('honda2017'), { y: 0.56, z: -2.10, cast: false });
    addPart(body, rboxGeo(1.12, 0.12, 0.06, 0.02), trimBlack, { y: 0.34, z: -2.12, cast: false });
    addLampPair(body, 0.60, 0.56, -2.11, { w: 0.32, h: 0.13, drl: true, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.34, -2.14, 'LED-17');
    beamMesh = addHeadlightBeam(body, -2.14, 1.74);
    addRearCluster(body, { w: 1.66, yBump: 0.33, yLamp: 0.74, yPlate: 0.54, zRear: 2.08, lampW: 0.36, lampH: 0.17, trimM: trimBlack, chromeM, tailM, plateCode: 'LED-17' });
    for (const sx of [-0.79, 0.79]) {
      addWheel(body, wheels, sx, 0.29, -1.34, 0.29, 0.20, 0xe2e8f0, 5);
      addWheel(body, wheels, sx, 0.29, 1.34, 0.29, 0.20, 0xe2e8f0, 5);
    }
  } else if (type === 'truck') {
    // ---- HEAVY GAME-READY CARGO BOX TRUCK (NON-JUMPABLE! clearHeight: 3.20m) ----
    const cabPalette = [0xd9402a, 0x1f62b8, 0x0f8f7a, 0xf0a01e];
    const cabPaint = pbr(cabPalette[colorIdx % cabPalette.length], { roughness: 0.22, metalness: 0.45, clearcoat: 0.90 });
    const chassisM = pbr(0x111827, { roughness: 0.78, metalness: 0.25 });

    // Sculpted flat-nose commercial cab (-2.42 .. -0.82)
    const cabHull = carLoftGeo('trk_cab_v2', [
      { z: -2.42, yb: 0.46, yw: 1.32, yr: 1.36, wb: 0.92, ww: 0.94, wr: 0.90, crown: 0.02 },
      { z: -2.18, yb: 0.44, yw: 1.44, yr: 2.48, wb: 0.95, ww: 0.97, wr: 0.88, crown: 0.04 },
      { z: -0.85, yb: 0.44, yw: 1.44, yr: 2.52, wb: 0.95, ww: 0.97, wr: 0.88, crown: 0.04 }
    ]);
    addPart(body, cabHull, cabPaint, { noOutline: false });
    // Tall commercial panoramic windshield + side cab glass + sun visor brow
    addPart(body, rboxGeo(1.64, 0.84, 0.06, 0.02), glassM, { y: 1.98, z: -2.26, rx: -0.22, cast: false });
    addPart(body, rboxGeo(1.90, 0.76, 1.05, 0.02), glassM, { y: 1.98, z: -1.52, cast: false });
    addPart(body, rboxGeo(1.76, 0.14, 0.28, 0.02), trimBlack, { y: 2.46, z: -2.26, rx: 0.18, cast: false });
    // Roof clearance amber lamps
    for (const sx of [-0.55, 0, 0.55]) {
      addPart(body, rboxGeo(0.14, 0.08, 0.10, 0.02), pbr(0xf59e0b, { emissive: 2.2 }), { x: sx, y: 2.60, z: -2.34, cast: false });
    }
    // Heavy chrome grille + twin quad headlights + heavy steel step bumper
    addPart(body, rboxGeo(1.26, 0.36, 0.06, 0.02), getFasciaTextureMat('truck'), { y: 1.06, z: -2.42, cast: false });
    addPart(body, rboxGeo(1.96, 0.26, 0.24, 0.03), trimBlack, { y: 0.52, z: -2.42, cast: false });
    addLampPair(body, 0.76, 0.78, -2.41, { w: 0.26, h: 0.16, hlM: headMat, hlMeshes });
    addSideMirrors(body, 1.12, 1.88, -2.02, trimBlack);
    addPakPlate(body, 0.52, -2.55, 'TRK-88');
    beamMesh = addHeadlightBeam(body, -2.50, 1.96);

    // Steel chassis rails + mudflaps
    addPart(body, rboxGeo(1.42, 0.24, 4.70, 0.02), chassisM, { y: 0.62, z: 0.05 });
    // Painted cargo box (-0.75 .. +2.45, top ~3.02m), the way lorries are dressed in Pakistan
    const art = getLahoreAssets().truckArt, goldM = pbr(0xf5b52e, { roughness: 0.3, metalness: 0.55 });
    addPart(body, rboxGeo(1.98, 2.22, 3.22, 0.05), cabPaint, { y: 1.90, z: 0.86, noOutline: false });
    for (const sx of [-1, 1]) {
      for (const z of [0.08, 1.64]) addPart(body, new THREE.PlaneGeometry(1.42, 1.92), art, { x: sx * 0.997, y: 1.92, z, ry: sx * Math.PI / 2, cast: false });
      for (const z of [-0.70, 0.86, 2.42]) addPart(body, rboxGeo(0.06, 2.16, 0.10, 0.02), goldM, { x: sx * 0.99, y: 1.90, z, cast: false });
      for (const y of [0.86, 2.96]) addPart(body, rboxGeo(0.06, 0.09, 3.24, 0.02), goldM, { x: sx * 0.99, y, z: 0.86, cast: false });
    }
    addPart(body, new THREE.PlaneGeometry(1.76, 1.92), art, { y: 1.92, z: 2.475, cast: false });
    // The crown over the cab, its little domes, and chains that jingle under the bumper
    addPart(body, new THREE.PlaneGeometry(1.84, 0.52), art, { y: 2.84, z: -2.285, ry: Math.PI, cast: false });
    addPart(body, rboxGeo(1.96, 0.60, 0.14, 0.05), cabPaint, { y: 2.84, z: -2.21, noOutline: false });
    for (const y of [2.55, 3.12]) addPart(body, rboxGeo(2.02, 0.07, 0.20, 0.02), goldM, { y, z: -2.23, cast: false });
    for (let i = -3; i <= 3; i++) {
      addPart(body, new THREE.SphereGeometry(0.075, 8, 6), goldM, { x: i * 0.30, y: 3.18, z: -2.23, cast: false });
      addPart(body, cyl(0.012, 0.012, 0.20, 5), chromeM, { x: i * 0.28, y: 0.32, z: -2.46, cast: false });
      addPart(body, new THREE.SphereGeometry(0.03, 6, 5), goldM, { x: i * 0.28, y: 0.21, z: -2.46, cast: false });
    }
    addRearCluster(body, { w: 1.88, yBump: 0.54, yLamp: 0.80, yPlate: 0.60, zRear: 2.48, lampW: 0.32, lampH: 0.18, trimM: trimBlack, chromeM, tailM, plateCode: 'TRK-88' });
    // Heavy 6-wheel axle setup (front single, rear dual-tire!)
    for (const sx of [-0.88, 0.88]) {
      addWheel(body, wheels, sx, 0.44, -1.68, 0.44, 0.28, 0xcbd5e1, 6);
      addWheel(body, wheels, sx, 0.44,  1.28, 0.44, 0.34, 0xcbd5e1, 6);
    }
  } else {
    // ---- LIFTED MONSTER TRUCK (NON-JUMPABLE! Oversized mudder tires + tubular rollbar!) ----
    const palette = [0xdc2626, 0x2563eb, 0x16a34a, 0xea580c, 0x7e22ce];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.16, metalness: 0.58, clearcoat: 1.0 });
    const frameM = pbr(0x18181b, { roughness: 0.55, metalness: 0.65 });

    // Heavy lifted pickup hull sitting sky-high above the axle frame!
    const hull = carLoftGeo('mt_hull_v2', [
      { z: -2.02, yb: 1.04, yw: 1.68, yr: 1.74, wb: 0.88, ww: 0.94, wr: 0.88, crown: 0.03 },
      { z: -1.16, yb: 1.02, yw: 1.78, yr: 1.84, wb: 0.90, ww: 0.96, wr: 0.88, crown: 0.04 },
      { z: -0.78, yb: 1.02, yw: 1.78, yr: 2.46, wb: 0.90, ww: 0.96, wr: 0.78, crown: 0.04 },
      { z:  0.46, yb: 1.02, yw: 1.78, yr: 2.46, wb: 0.90, ww: 0.96, wr: 0.78, crown: 0.04 },
      { z:  0.64, yb: 1.02, yw: 1.78, yr: 1.82, wb: 0.90, ww: 0.96, wr: 0.88, crown: 0.02 },
      { z:  1.98, yb: 1.04, yw: 1.74, yr: 1.78, wb: 0.88, ww: 0.94, wr: 0.86, crown: 0.02 }
    ]);
    const glass = carLoftGeo('mt_glass_v2', [
      { z: -1.04, yb: 1.82, yw: 2.04, yr: 2.10, wb: 0.84, ww: 0.82, wr: 0.78, crown: 0.01 },
      { z: -0.74, yb: 1.82, yw: 2.18, yr: 2.40, wb: 0.86, ww: 0.84, wr: 0.76, crown: 0.01 },
      { z:  0.44, yb: 1.82, yw: 2.18, yr: 2.40, wb: 0.86, ww: 0.84, wr: 0.76, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    // Exposed monster suspension frame, differentials, coilover struts & chrome rollbar + 4 floodlights!
    addPart(body, rboxGeo(1.04, 0.24, 3.10, 0.04), frameM, { y: 0.92, z: -0.02 });
    for (const sz of [-1.26, 1.26]) {
      addPart(body, cyl(0.08, 0.08, 1.92, 10), frameM, { y: 0.62, z: sz, rz: Math.PI / 2 });
      addPart(body, new THREE.SphereGeometry(0.18, 10, 8), chromeM, { y: 0.62, z: sz });
      for (const sx of [-0.46, 0.46]) {
        addPart(body, cyl(0.05, 0.05, 0.56, 8), chromeM, { x: sx, y: 0.82, z: sz, rz: sx * -0.22 });
      }
    }
    // Tubular steel rollbar + 4 glowing roof floodlights
    addPart(body, cyl(0.045, 0.045, 1.38, 8), chromeM, { y: 2.66, z: 0.54, rz: Math.PI / 2, cast: false });
    for (const sx of [-0.66, 0.66]) {
      addPart(body, cyl(0.045, 0.045, 0.88, 8), chromeM, { x: sx, y: 2.22, z: 0.54, cast: false });
    }
    for (const sx of [-0.45, -0.15, 0.15, 0.45]) {
      addPart(body, new THREE.CylinderGeometry(0.10, 0.10, 0.08, 10), pbr(0xfffce8, { emissive: 3.2 }), { x: sx, y: 2.74, z: 0.52, rx: Math.PI / 2, cast: false });
    }
    // Aggressive front grille + skid bullbar + headlights
    addPart(body, rboxGeo(1.22, 0.30, 0.06, 0.02), getFasciaTextureMat('truck'), { y: 1.44, z: -2.02, cast: false });
    addPart(body, rboxGeo(1.76, 0.20, 0.22, 0.03), chromeM, { y: 1.12, z: -2.04, cast: false });
    addLampPair(body, 0.72, 1.44, -2.01, { w: 0.26, h: 0.16, hlM: headMat, hlMeshes });
    addSideMirrors(body, 1.02, 1.84, -0.82, trimBlack);
    addPakPlate(body, 1.14, -2.16, 'MON-4X');
    beamMesh = addHeadlightBeam(body, -2.14, 1.98);
    addRearCluster(body, { w: 1.72, yBump: 1.14, yLamp: 1.54, yPlate: 1.32, zRear: 1.99, lampW: 0.28, lampH: 0.18, trimM: chromeM, chromeM, tailM, plateCode: 'MON-4X' });
    // 4 Giant Knobby Mud-Terrain Monster Tires!
    for (const sx of [-0.88, 0.88]) {
      addWheel(body, wheels, sx, 0.62, -1.26, 0.62, 0.42, 0xe2e8f0, 6, true);
      addWheel(body, wheels, sx, 0.62,  1.26, 0.62, 0.42, 0xe2e8f0, 6, true);
    }
  }

  compactVehicleDetails(body);
  return { clearHeight, roofY: clearHeight, jumpable: !isTruck, halfLength, beamMesh };
}

/** Shared helper for parked lane-blocker vehicles in WorldKit.js. */
export function buildParkedVehicle(M, vehicleType = 'mehran', colorIdx = 0) {
  const g = new THREE.Group();
  const wheels = [];
  const res = populateVehicleBody(g, wheels, vehicleType, colorIdx, null, null);
  res.beamMesh?.removeFromParent();
  mergeByMaterial(g);   // parked, so the wheels never turn
  g.userData.clearHeight = res.clearHeight;
  g.userData.roofY = res.roofY;
  g.userData.jumpable = res.jumpable;
  g.userData.halfLength = res.halfLength;
  g.userData.vehicleType = vehicleType;
  return g;
}

/**
 * Build one of the 7 oncoming Sketchfab-inspired vehicles:
 *   0: 2013 Suzuki WagonR    (jumpable)
 *   1: Suzuki Alto 660       (jumpable)
 *   2: Honda Civic 2017      (jumpable)
 *   3: Suzuki Mehran         (jumpable)
 *   4: Honda City 2017       (jumpable)
 *   5: Heavy Cargo Box Truck (NON-jumpable!)
 *   6: Lifted Monster Truck  (NON-jumpable!)
 */
export function buildTrainCar(M, { livery = 0 } = {}) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  const wheels = [];
  const hlMeshes = [];
  const variant = ((livery % VEHICLE_TYPES.length) + VEHICLE_TYPES.length) % VEHICLE_TYPES.length;
  const vehicleType = VEHICLE_TYPES[variant];
  const colorIdx = Math.floor(livery / VEHICLE_TYPES.length) + variant;
  const hlMats = getHeadlightMaterials();

  const res = populateVehicleBody(body, wheels, vehicleType, colorIdx, hlMats.base, hlMeshes);
  g.add(body);
  g.userData = {
    kind: 'tram',
    body,
    wheels,
    clearHeight: res.clearHeight,
    roofY: res.roofY,
    jumpable: res.jumpable,
    halfLength: res.halfLength,
    vehicleType,
    variant,
    lamps: [],
    headlightMeshes: hlMeshes,
    headlightBaseMat: hlMats.base,
    headlightFlashMat: hlMats.flash,
    beamMesh: res.beamMesh
  };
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

export const RAIL = { buildCatenaryMast, buildSignal, buildTrainCar, buildParkedVehicle, buildPlatform };
