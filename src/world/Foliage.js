import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

/** Merged, vertex-coloured plants. All are non-indexed position/normal/color so they merge with the buildings. */

const _c = new THREE.Color();
const _d = new THREE.Color();

function strip(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return g;
}

function paint(g, shade) {
  const p = g.getAttribute('position');
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) shade(p.getX(i), p.getY(i), p.getZ(i)).toArray(cols, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

/** A lumpy leaf mass: shaded underneath, sunlit on top. */
function leafBlob(r, x, y, z, hex) {
  const g = strip(new THREE.IcosahedronGeometry(r, 2));
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.10 * Math.sin(v.x * 5.1 / r + x * 3) * Math.sin(v.y * 4.3 / r + z) + 0.07 * Math.sin(v.z * 7.7 / r + y);
    n.setXYZ(i, v.x / r, v.y / r, v.z / r);
    p.setXYZ(i, v.x * k, v.y * k * 0.86, v.z * k);
  }
  paint(g, (px, py, pz) => {
    const up = THREE.MathUtils.smoothstep(py / r, -0.8, 0.9);
    const dapple = 0.92 + 0.08 * Math.sin(px * 9 + pz * 7);
    return _c.setHex(hex).multiplyScalar((0.48 + 0.62 * up) * dapple).lerp(_d.setHex(0xc6e36a), up * up * 0.20);
  });
  return g.translate(x, y, z);
}

function trunk(h, rBottom, rTop, hex, lean = 0) {
  const g = strip(new THREE.CylinderGeometry(rTop, rBottom, h, 7, 4, true));
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h + 0.5;
    p.setX(i, p.getX(i) + lean * t * t);
  }
  g.translate(0, h / 2, 0);
  return paint(g, (x, y) => _c.setHex(hex).multiplyScalar(0.65 + 0.35 * Math.min(1, y / (h * 0.5))));
}

/** Broad-leaf street tree (neem / banyan). `h` is trunk height, `r` crown radius. */
export function broadleafGeometry(h, r, hex = 0x2f9447) {
  return BufferGeometryUtils.mergeGeometries([
    trunk(h + r * 0.4, r * 0.19, r * 0.10, 0x6b4a30),
    leafBlob(r, 0, h + r * 0.62, 0, hex),
    leafBlob(r * 0.72, r * 0.62, h + r * 0.34, r * 0.28, hex),
    leafBlob(r * 0.68, -r * 0.60, h + r * 0.44, -r * 0.24, hex),
    leafBlob(r * 0.60, r * 0.05, h + r * 1.15, -r * 0.30, hex)
  ], false);
}

/** Tall ashoka / cypress column. */
export function columnTreeGeometry(h, r, hex = 0x2a7d3f) {
  const parts = [trunk(h, r * 0.16, r * 0.10, 0x6b4a30)];
  for (let i = 0; i < 4; i++) parts.push(leafBlob(r * (0.92 - i * 0.17), 0, h + r * (0.35 + i * 0.78), 0, hex));
  return BufferGeometryUtils.mergeGeometries(parts, false);
}

/** One arching palm frond: a folded, tapering blade, both faces. */
function frond(len, width, droop, hex) {
  const N = 6;
  const pos = [];
  const row = (i) => {
    const t = i / N;
    const w = width * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.86)) * 0.5;
    const z = len * t * (1 - 0.18 * t * t);
    const y = len * (0.30 * t - droop * t * t);
    return [[-w, y - w * 0.55, z], [0, y, z], [w, y - w * 0.55, z]];
  };
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...b, ...d, ...c, ...a, ...c, ...b, ...b, ...c, ...d);
  for (let i = 0; i < N; i++) {
    const a = row(i);
    const b = row(i + 1);
    quad(a[0], a[1], b[0], b[1]);
    quad(a[1], a[2], b[1], b[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Lit from above on both faces, so an underside never turns black against the sky.
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return paint(g, (x, y, z) => _c.setHex(hex).multiplyScalar((Math.abs(x) < 1e-4 ? 1.15 : 0.78) * (0.75 + 0.3 * z / len)));
}

export function palmGeometry(h, lean = 0) {
  const parts = [trunk(h, 0.29, 0.16, 0x8a6a4a, lean)];
  for (const [count, len, droop, y, hex] of [[8, 2.35, 0.72, 0.02, 0x2b8a4d], [6, 1.9, 0.36, 0.12, 0x46ab5c]]) {
    for (let i = 0; i < count; i++) {
      parts.push(frond(len, 0.52, droop, hex).rotateY((i / count) * Math.PI * 2 + y * 4).translate(lean, h + y - 0.05, 0));
    }
  }
  parts.push(leafBlob(0.24, lean, h - 0.08, 0, 0x7a4a22));
  return BufferGeometryUtils.mergeGeometries(parts, false);
}
