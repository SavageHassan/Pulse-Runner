import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { cloneDropInProp } from './ModelRegistry.js';

/**
 * Contoured 7-Vehicle Traffic & Blocker Kit:
 *   0: 2013 Suzuki WagonR       (jumpable onto/over, roofY: 1.56m)
 *   1: Suzuki Gypsy 4x4         (jumpable onto/over, roofY: 1.62m)
 *   2: Suzuki Kizashi Sport     (jumpable onto/over, roofY: 1.38m)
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
  } else if (brand === 'gypsy') {
    // Classic 5-slot vertical Safari Jeep grille
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#030712';
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(18 + i * 46, 16, 32, 96);
      ctx.strokeStyle = '#4b5563'; ctx.lineWidth = 3;
      ctx.strokeRect(18 + i * 46, 16, 32, 96);
    }
  } else if (brand === 'kizashi') {
    // Bold Kizashi honeycomb grille + chrome surround + Suzuki S
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = '#1e293b';
    for (let x = 22; x < 236; x += 18) {
      for (let y = 20; y < 110; y += 16) ctx.fillRect(x, y, 10, 8);
    }
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(140, 44); ctx.lineTo(116, 56); ctx.lineTo(140, 72); ctx.lineTo(116, 84);
    ctx.stroke();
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

function addPakPlate(parent, y, z, code = 'LEA-13') {
  addPart(parent, rboxGeo(0.46, 0.16, 0.04, 0.01), getPlateMat(code), { y, z, cast: false });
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

/** Ornate Lahore streetlamp + graceful sagging overhead fairy-light & Basant bunting garland. */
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

export const VEHICLE_TYPES = ['wagonR', 'gypsy', 'kizashi', 'mehran', 'honda2017', 'truck', 'monsterTruck'];

const DROP_KEYS = {
  wagonR: 'wagonr',
  gypsy: 'gypsy',
  kizashi: 'kizashi',
  mehran: 'mehran',
  honda2017: 'honda',
  truck: 'truck',
  monsterTruck: 'monsterTruck'
};

/**
 * Populate any of the 7 contoured vehicle types into `body`, registering rotating wheels.
 * Supports optional user drop-in `.glb` overrides (`wagonr.glb`, `gypsy.glb`, `kizashi.glb`,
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
    : type === 'gypsy' ? 1.62
    : type === 'wagonR' ? 1.56
    : type === 'honda2017' ? 1.40
    : type === 'kizashi' ? 1.38
    : 1.36;
  const halfLength = type === 'truck' ? 2.45
    : type === 'monsterTruck' ? 2.15
    : (type === 'kizashi' || type === 'honda2017') ? 2.12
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
  const tailM = pbr(0xef4444, { emissive: 1.25, roughness: 0.20 });
  const headMat = hlM || getHeadlightMaterials().base;
  let beamMesh = null;

  if (type === 'wagonR') {
    const palette = [0xd8e0e8, 0x64748b, 0x1e3a8a, 0xf8fafc, 0x60a5fa];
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
  } else if (type === 'gypsy') {
    const palette = [0x3f6212, 0xd6b57c, 0xf1f5f9, 0xb91c1c];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.28, metalness: 0.32, clearcoat: 0.65 });
    const softTopM = pbr(0x1f242d, { roughness: 0.82, metalness: 0.06 });
    const hull = carLoftGeo('gyp_hull_v2', [
      { z: -1.78, yb: 0.32, yw: 0.88, yr: 0.92, wb: 0.76, ww: 0.78, wr: 0.74, crown: 0.02 },
      { z: -0.78, yb: 0.30, yw: 0.96, yr: 1.00, wb: 0.78, ww: 0.81, wr: 0.76, crown: 0.02 },
      { z: -0.45, yb: 0.30, yw: 0.96, yr: 1.60, wb: 0.79, ww: 0.82, wr: 0.74, crown: 0.03 },
      { z:  1.58, yb: 0.30, yw: 0.96, yr: 1.60, wb: 0.79, ww: 0.82, wr: 0.74, crown: 0.03 },
      { z:  1.76, yb: 0.32, yw: 0.92, yr: 1.54, wb: 0.76, ww: 0.79, wr: 0.72, crown: 0.02 }
    ]);
    const glass = carLoftGeo('gyp_glass_v2', [
      { z: -0.72, yb: 1.00, yw: 1.22, yr: 1.25, wb: 0.74, ww: 0.74, wr: 0.72, crown: 0.01 },
      { z: -0.44, yb: 1.00, yw: 1.34, yr: 1.54, wb: 0.77, ww: 0.76, wr: 0.72, crown: 0.01 },
      { z:  1.56, yb: 1.00, yw: 1.34, yr: 1.54, wb: 0.77, ww: 0.76, wr: 0.72, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.52, 0.24, 1.88, 0.04), softTopM, { y: 1.52, z: 0.62, cast: false });
    addWheelWellDetails(body, 0.85, 0.36, -1.16, 1.16, 0.42, 1.70, trimBlack);
    // Steel front bumper + tubular off-road bullbar + 5-slot Safari grille + round headlamps!
    addPart(body, rboxGeo(1.68, 0.20, 0.24, 0.03), trimBlack, { y: 0.40, z: -1.80, cast: false });
    addPart(body, cyl(0.035, 0.035, 0.92, 8), trimBlack, { y: 0.68, z: -1.89, rz: Math.PI / 2, cast: false });
    for (const sx of [-0.34, 0.34]) addPart(body, cyl(0.032, 0.032, 0.34, 8), trimBlack, { x: sx, y: 0.54, z: -1.89, cast: false });
    addPart(body, rboxGeo(0.92, 0.26, 0.06, 0.02), getFasciaTextureMat('gypsy'), { y: 0.74, z: -1.78, cast: false });
    addLampPair(body, 0.62, 0.75, -1.78, { w: 0.24, round: true, hlM: headMat, hlMeshes });
    addSideMirrors(body, 0.90, 1.04, -0.58, trimBlack);
    addPakPlate(body, 0.40, -1.93, 'GYP-4X');
    beamMesh = addHeadlightBeam(body, -1.88, 1.72);
    addRearCluster(body, { w: 1.58, yBump: 0.40, yLamp: 0.74, yPlate: 0.56, zRear: 1.76, lampW: 0.20, lampH: 0.16, trimM: trimBlack, chromeM, tailM, plateCode: 'GYP-4X' });
    // Signature rear-mounted spare tire on Gypsy tailgate!
    const sp = addWheel(body, [], 0, 0.92, 1.88, 0.33, 0.20, 0x94a3b8, 5, true);
    sp.rotation.y = Math.PI / 2;
    for (const sx of [-0.79, 0.79]) {
      addWheel(body, wheels, sx, 0.36, -1.16, 0.36, 0.22, 0x94a3b8, 5, true);
      addWheel(body, wheels, sx, 0.36, 1.16, 0.36, 0.22, 0x94a3b8, 5, true);
    }
  } else if (type === 'kizashi') {
    const palette = [0x991b1b, 0x111827, 0xcbd5e1, 0x1d4ed8];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.14, metalness: 0.68, clearcoat: 1.0 });
    const hull = carLoftGeo('kiz_hull_v2', [
      { z: -2.14, yb: 0.22, yw: 0.62, yr: 0.64, wb: 0.78, ww: 0.84, wr: 0.76, crown: 0.03 },
      { z: -1.42, yb: 0.22, yw: 0.82, yr: 0.86, wb: 0.86, ww: 0.93, wr: 0.82, crown: 0.04 },
      { z: -0.92, yb: 0.22, yw: 0.88, yr: 0.92, wb: 0.86, ww: 0.92, wr: 0.82, crown: 0.03 },
      { z: -0.26, yb: 0.22, yw: 0.90, yr: 1.36, wb: 0.85, ww: 0.90, wr: 0.69, crown: 0.035 },
      { z:  0.66, yb: 0.22, yw: 0.92, yr: 1.35, wb: 0.85, ww: 0.91, wr: 0.69, crown: 0.03 },
      { z:  1.42, yb: 0.22, yw: 0.92, yr: 0.98, wb: 0.86, ww: 0.93, wr: 0.81, crown: 0.02 },
      { z:  2.10, yb: 0.25, yw: 0.84, yr: 0.88, wb: 0.78, ww: 0.84, wr: 0.76, crown: 0.02 }
    ]);
    const glass = carLoftGeo('kiz_glass_v2', [
      { z: -0.84, yb: 0.90, yw: 1.08, yr: 1.12, wb: 0.76, ww: 0.75, wr: 0.70, crown: 0.01 },
      { z: -0.24, yb: 0.91, yw: 1.22, yr: 1.32, wb: 0.81, ww: 0.78, wr: 0.66, crown: 0.01 },
      { z:  0.64, yb: 0.92, yw: 1.22, yr: 1.32, wb: 0.81, ww: 0.78, wr: 0.66, crown: 0.01 },
      { z:  1.34, yb: 0.92, yw: 1.08, yr: 1.04, wb: 0.76, ww: 0.74, wr: 0.70, crown: 0.01 }
    ]);
    addPart(body, hull, paint, { noOutline: false });
    addPart(body, glass, glassM, { cast: false });
    addPart(body, rboxGeo(1.56, 0.11, 3.92, 0.02), trimBlack, { y: 0.23, cast: false });
    addWheelWellDetails(body, 0.89, 0.30, -1.36, 1.38, 0.36, 1.82, trimBlack);
    addSideMirrors(body, 0.96, 0.92, -0.68, paint);
    addPart(body, rboxGeo(0.88, 0.24, 0.06, 0.02), getFasciaTextureMat('kizashi'), { y: 0.48, z: -2.14, cast: false });
    addLampPair(body, 0.66, 0.56, -2.11, { w: 0.32, h: 0.13, drl: true, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.30, -2.17, 'KIZ-14');
    beamMesh = addHeadlightBeam(body, -2.16, 1.80);
    // Rear decklip spoiler + dual chrome sport exhausts!
    addPart(body, rboxGeo(1.50, 0.05, 0.14, 0.02), paint, { y: 0.91, z: 2.04, cast: false });
    for (const sx of [-0.52, 0.52]) {
      addPart(body, cyl(0.055, 0.055, 0.16, 10), chromeM, { x: sx, y: 0.27, z: 2.12, rx: Math.PI / 2, cast: false });
    }
    addRearCluster(body, { w: 1.72, yBump: 0.33, yLamp: 0.74, yPlate: 0.54, zRear: 2.11, lampW: 0.36, lampH: 0.17, trimM: trimBlack, chromeM, tailM, plateCode: 'KIZ-14' });
    for (const sx of [-0.82, 0.82]) {
      addWheel(body, wheels, sx, 0.30, -1.36, 0.30, 0.22, 0xe2e8f0, 6);
      addWheel(body, wheels, sx, 0.30, 1.38, 0.30, 0.22, 0xe2e8f0, 6);
    }
  } else if (type === 'mehran') {
    const palette = [0xf8fafc, 0xd1d5db, 0x4b5563, 0x93c5fd];
    const paint = pbr(palette[colorIdx % palette.length], { roughness: 0.24, metalness: 0.24, clearcoat: 0.85 });
    const hull = carLoftGeo('meh_hull_v2', [
      { z: -1.68, yb: 0.22, yw: 0.68, yr: 0.70, wb: 0.72, ww: 0.75, wr: 0.71, crown: 0.02 },
      { z: -1.12, yb: 0.22, yw: 0.78, yr: 0.82, wb: 0.75, ww: 0.78, wr: 0.73, crown: 0.02 },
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
    addSideMirrors(body, 0.83, 0.88, -0.48, trimBlack);
    addPart(body, rboxGeo(0.74, 0.18, 0.05, 0.015), getFasciaTextureMat('mehran'), { y: 0.56, z: -1.69, cast: false });
    addLampPair(body, 0.52, 0.56, -1.68, { w: 0.26, h: 0.14, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.32, -1.81, 'LHR-09');
    beamMesh = addHeadlightBeam(body, -1.78, 1.54);
    addRearCluster(body, { w: 1.54, yBump: 0.32, yLamp: 0.64, yPlate: 0.46, zRear: 1.70, lampW: 0.30, lampH: 0.17, trimM: trimBlack, chromeM, tailM, plateCode: 'LHR-09' });
    for (const sx of [-0.71, 0.71]) {
      addWheel(body, wheels, sx, 0.26, -1.10, 0.26, 0.17, 0x94a3b8, 4);
      addWheel(body, wheels, sx, 0.26, 1.12, 0.26, 0.17, 0x94a3b8, 4);
    }
  } else if (type === 'honda2017') {
    const palette = [0x18181b, 0xf8fafc, 0x6b7280, 0x9f1239, 0xd1d5db];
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
    addSideMirrors(body, 0.92, 0.91, -0.66, paint);
    // Signature 2017 City Shark-Fin antenna + Solid Wing Face chrome grille + LED DRLs!
    addPart(body, rboxGeo(0.05, 0.08, 0.18, 0.01), paint, { y: 1.43, z: 0.68, cast: false });
    addPart(body, rboxGeo(0.88, 0.18, 0.06, 0.015), getFasciaTextureMat('honda2017'), { y: 0.56, z: -2.10, cast: false });
    addPart(body, rboxGeo(1.12, 0.12, 0.06, 0.02), trimBlack, { y: 0.34, z: -2.12, cast: false });
    addLampPair(body, 0.62, 0.58, -2.07, { w: 0.32, h: 0.13, drl: true, hlM: headMat, hlMeshes });
    addPakPlate(body, 0.34, -2.14, 'LED-17');
    beamMesh = addHeadlightBeam(body, -2.14, 1.74);
    addRearCluster(body, { w: 1.66, yBump: 0.33, yLamp: 0.74, yPlate: 0.54, zRear: 2.08, lampW: 0.36, lampH: 0.17, trimM: trimBlack, chromeM, tailM, plateCode: 'LED-17' });
    for (const sx of [-0.79, 0.79]) {
      addWheel(body, wheels, sx, 0.29, -1.34, 0.29, 0.20, 0xe2e8f0, 5);
      addWheel(body, wheels, sx, 0.29, 1.34, 0.29, 0.20, 0xe2e8f0, 5);
    }
  } else if (type === 'truck') {
    // ---- HEAVY GAME-READY CARGO BOX TRUCK (NON-JUMPABLE! clearHeight: 3.20m) ----
    const cabPalette = [0xf1f5f9, 0x1e40af, 0xb91c1c, 0xd97706];
    const cabPaint = pbr(cabPalette[colorIdx % cabPalette.length], { roughness: 0.22, metalness: 0.45, clearcoat: 0.90 });
    const containerM = pbr(0xe2e8f0, { roughness: 0.42, metalness: 0.48 });
    const containerRibM = pbr(0x94a3b8, { roughness: 0.48, metalness: 0.55 });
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
      addPart(body, rboxGeo(0.14, 0.08, 0.10, 0.02), pbr(0xf59e0b, { emissive: 2.2 }), { x: sx, y: 2.58, z: -2.12, cast: false });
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
    // Towering corrugated cargo container box (-0.75 .. +2.45, top ~3.02m!)
    addPart(body, rboxGeo(1.98, 2.22, 3.22, 0.05), containerM, { y: 1.90, z: 0.86, noOutline: false });
    for (let zRib = -0.45; zRib <= 2.15; zRib += 0.52) {
      addPart(body, rboxGeo(2.03, 2.12, 0.10, 0.01), containerRibM, { y: 1.90, z: zRib, cast: false });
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
  if (res.beamMesh) res.beamMesh.visible = false;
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
 *   1: Suzuki Gypsy 4x4      (jumpable)
 *   2: Suzuki Kizashi Sport  (jumpable)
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

export const RAIL = { buildRailTile, buildCatenaryMast, buildSignal, buildTrainCar, buildParkedVehicle, buildPlatform };
