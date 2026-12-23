import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { createDupattaTexture } from './CharacterRealism.js';

/**
 * Beards, hats, scarves and pads built from the character's own surface.
 *
 * Everything is authored in the avatar's bind space (metres, +Y up, +Z forward)
 * and skinned to its skeleton, so a piece fits the head or torso it was measured
 * on and bends with it. Only the Wolf3D avatars carry the parts this measures.
 */
const { clamp, smoothstep: ss, lerp } = THREE.MathUtils;

/** Shared-position copy of a skinned mesh: UV seams would otherwise split a shell open. */
const _welds = new WeakMap();
function weld(mesh) {
  const g = mesh.geometry;
  if (_welds.has(g)) return _welds.get(g);
  const P = g.attributes.position, S = g.attributes.skinIndex, W = g.attributes.skinWeight;
  const ids = new Map(), verts = [], remap = [];
  for (let i = 0; i < P.count; i++) {
    const key = `${Math.round(P.getX(i) * 1e5)},${Math.round(P.getY(i) * 1e5)},${Math.round(P.getZ(i) * 1e5)}`;
    let k = ids.get(key);
    if (k === undefined) {
      k = verts.length;
      ids.set(key, k);
      verts.push({
        p: new THREE.Vector3().fromBufferAttribute(P, i), n: new THREE.Vector3(),
        s: [S.getX(i), S.getY(i), S.getZ(i), S.getW(i)], w: [W.getX(i), W.getY(i), W.getZ(i), W.getW(i)]
      });
    }
    remap.push(k);
  }
  const tris = [];
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const count = g.index ? g.index.count : P.count;
  for (let i = 0; i < count; i += 3) {
    const t = [0, 1, 2].map((j) => remap[g.index ? g.index.getX(i + j) : i + j]);
    if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
    tris.push(t);
    const [a, b, c] = t.map((v) => verts[v]);
    ab.subVectors(b.p, a.p).cross(ac.subVectors(c.p, a.p));
    for (const v of [a, b, c]) v.n.add(ab);
  }
  for (const v of verts) v.n.normalize();
  const out = { verts, tris };
  _welds.set(g, out);
  return out;
}

/** Blend two vertices' bone weights, keeping the strongest four. */
function blendSkin(a, b) {
  const m = new Map();
  for (const v of [a, b]) v.s.forEach((s, i) => { if (v.w[i] > 0) m.set(s, (m.get(s) || 0) + v.w[i] / 2); });
  const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const sum = top.reduce((n, e) => n + e[1], 0) || 1;
  while (top.length < 4) top.push([0, 0]);
  return { s: top.map((e) => e[0]), w: top.map((e) => e[1] / sum) };
}

function subdivide({ verts, tris }) {
  const out = verts.slice(), mids = new Map(), next = [];
  const mid = (i, j) => {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (!mids.has(key)) {
      const a = out[i], b = out[j];
      mids.set(key, out.length);
      out.push({ p: a.p.clone().lerp(b.p, 0.5), n: a.n.clone().add(b.n).normalize(), ...blendSkin(a, b) });
    }
    return mids.get(key);
  };
  for (const [a, b, c] of tris) {
    const x = mid(a, b), y = mid(b, c), z = mid(c, a);
    next.push([a, x, z], [x, b, y], [z, y, c], [x, y, z]);
  }
  return { verts: out, tris: next };
}

function toGeometry({ verts, tris }, uv) {
  const used = new Map(), list = [];
  const index = tris.flat().map((v) => {
    if (!used.has(v)) { used.set(v, list.length); list.push(verts[v]); }
    return used.get(v);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((v) => v.p.toArray()), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(list.flatMap((v) => uv(v.p0 || v.p)), 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(list.flatMap((v) => v.s), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(list.flatMap((v) => v.w), 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * Grow a layer out of part of a mesh. `thick(p, n)` is metres above the surface;
 * where it reaches zero the layer sinks just below the skin, so it has no visible rim.
 */
function shell(mesh, thick, { levels = 1, uv = (p) => [p.x * 4, p.y * 4], shape = null } = {}) {
  const src = weld(mesh);
  // Judge whole triangles by their corners and centre, so small regions are not missed
  const c = new THREE.Vector3(), n = new THREE.Vector3();
  let part = {
    verts: src.verts,
    tris: src.tris.filter((t) => {
      const v = t.map((i) => src.verts[i]);
      if (v.some((q) => thick(q.p, q.n) > 0)) return true;
      c.copy(v[0].p).add(v[1].p).add(v[2].p).divideScalar(3);
      n.copy(v[0].n).add(v[1].n).add(v[2].n).normalize();
      return thick(c, n) > 0;
    })
  };
  for (let i = 0; i < levels; i++) part = subdivide(part);
  const lift = part.verts.map(() => 0);
  const seen = new Set(part.tris.flat());
  part.verts = part.verts.map((v, i) => {
    if (!seen.has(i)) return v;
    const d = Math.max(0, thick(v.p, v.n));
    lift[i] = d;
    const p = v.p.clone().addScaledVector(v.n, d > 0 ? d : -0.0015);
    if (shape && d > 0) shape(p, v.p, d);
    return { ...v, p, p0: v.p };
  });
  part.tris = part.tris.filter((t) => t.some((i) => lift[i] > 0));
  return toGeometry(part, uv);
}

/** Surface through elliptical rings {y, rx, zf, zb, dy(a)}; angle 0 faces forward. */
function rings(list, { seg = 48, from = -Math.PI, to = Math.PI, uRepeat = 1 } = {}) {
  const pos = [], uv = [], idx = [];
  list.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const a = from + (to - from) * (i / seg);
      pos.push(Math.sin(a) * r.rx, r.y + (r.dy ? r.dy(a) : 0), (r.zf + r.zb) / 2 + Math.cos(a) * (r.zf - r.zb) / 2);
      uv.push((i / seg) * uRepeat, j / Math.max(1, list.length - 1));
      if (i < seg && j < list.length - 1) {
        const k = j * (seg + 1) + i;
        idx.push(k, k + 1, k + seg + 1, k + 1, k + seg + 2, k + seg + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The first and last columns are the same edge: share their normals so no seam shows
  if (to - from > 6.2) {
    const N = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let j = 0; j < list.length; j++) {
      const a = j * (seg + 1), b = a + seg;
      v.fromBufferAttribute(N, a).add(w.fromBufferAttribute(N, b)).normalize();
      N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}
const grow = (r, k, y, extra = {}) => {
  const cz = (r.zf + r.zb) / 2, hz = (r.zf - r.zb) / 2;
  return { y, rx: r.rx * k, zf: cz + hz * k, zb: cz - hz * k, ...extra };
};

const tube = (pts, radius, seg = 24, closed = false) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), seg, radius, 8, closed);

let _strands = null;
/** Grey strand map, tinted by the material and reused as its bump. */
function strandTexture() {
  if (_strands || typeof document === 'undefined') return _strands;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b4b4b4';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    const x = (i * 97.3) % 256, y = (i * 53.7) % 256, l = 40 + (i * 31) % 90;
    const s = 90 + (i * 67) % 165;
    ctx.strokeStyle = `rgba(${s},${s},${s},0.5)`;
    ctx.lineWidth = 0.8 + (i % 3) * 0.5;
    for (const wrap of [0, -256]) {
      ctx.beginPath();
      ctx.moveTo(x, y + wrap);
      ctx.quadraticCurveTo(x + ((i % 9) - 4) * 1.6, y + wrap + l / 2, x + ((i % 5) - 2) * 2, y + wrap + l);
      ctx.stroke();
    }
  }
  _strands = new THREE.CanvasTexture(c);
  _strands.wrapS = _strands.wrapT = THREE.RepeatWrapping;
  _strands.colorSpace = THREE.SRGBColorSpace;
  _strands.anisotropy = 4;
  return _strands;
}

const std = (o) => new THREE.MeshStandardMaterial(o);
const hairMat = (color) => std({ color, map: strandTexture(), bumpMap: strandTexture(), bumpScale: 1.4, roughness: 0.74 });
const strandUv = (p) => [Math.atan2(p.x, p.z + 0.02) * 2.6, p.y * 9];

/** Scale each ring of a tube about its own centre. */
function taper(g, seg, k) {
  const P = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    c.set(0, 0, 0);
    for (let j = 0; j < 8; j++) c.add(v.fromBufferAttribute(P, i * 9 + j));
    c.divideScalar(8);
    for (let j = 0; j < 9; j++) { v.fromBufferAttribute(P, i * 9 + j).sub(c).multiplyScalar(k(i / seg)).add(c); P.setXYZ(i * 9 + j, v.x, v.y, v.z); }
  }
  g.computeVertexNormals();
  return g;
}

class Fitter {
  constructor(model) {
    this.parts = {};
    model.traverse((o) => {
      if (!o.isSkinnedMesh || o.userData.fitted) return;
      const n = `${o.material?.name || ''}`;
      const key = /Wolf3D_Skin/.test(n) ? 'head' : /Hair/.test(n) ? 'hair' : /Teeth/.test(n) ? 'teeth'
        : /Outfit_Top/.test(n) ? 'top' : /Outfit_Bottom/.test(n) ? 'bottom' : /Eye/.test(n) ? 'eye' : null;
      if (key) this.parts[key] = o;
    });
    const { head, teeth, eye } = this.parts;
    this.ok = !!(head && teeth && eye);
    if (!this.ok) return;
    const midY = (m) => { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; return (b.min.y + b.max.y) / 2; };
    this.mouth = midY(teeth);
    this.eye = midY(eye);
    this.headBone = head.skeleton.bones.findIndex((b) => /head$/i.test(b.name));
    this.made = [];
  }

  /** Half-widths of the skull (and hair, when shown) in a thin slice at height y. */
  girth(y, pad = 0.004) {
    const r = { rx: 0, zf: -1, zb: 1 };
    for (const m of [this.parts.head, this.parts.hair]) {
      if (!m?.visible) continue;
      for (const { p } of weld(m).verts) {
        if (Math.abs(p.y - y) > 0.014) continue;
        r.rx = Math.max(r.rx, Math.min(0.088, Math.abs(p.x)));
        r.zf = Math.max(r.zf, p.z);
        r.zb = Math.min(r.zb, Math.max(-0.112, p.z));   // a ponytail is not skull
      }
    }
    return { y, rx: r.rx + pad, zf: r.zf + pad, zb: r.zb - pad };
  }

  crownY() {
    let y = 0;
    for (const m of [this.parts.head, this.parts.hair]) {
      if (m?.visible) for (const { p } of weld(m).verts) if (p.z > -0.06) y = Math.max(y, p.y);
    }
    return y;
  }

  /** Height of a surface in front of (x, y). */
  frontZ(mesh, x, y) {
    let best = -1;
    for (const { p, n } of weld(mesh).verts) {
      if (n.z > 0.1 && Math.hypot(p.x - x, p.y - y) < 0.022) best = Math.max(best, p.z);
    }
    return best;
  }

  _add(geo, mat, src) {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
    m.userData.fitted = true;
    m.castShadow = true;
    m.frustumCulled = false;
    src.parent.add(m);
    m.bind(src.skeleton, src.bindMatrix);
    this.made.push(m);
    return m;
  }

  shell(part, thick, mat, opts) { return this._add(shell(this.parts[part], thick, opts), mat, this.parts[part]); }

  /** Rigid piece carried by the head. */
  onHead(geo, mat) {
    const n = geo.attributes.position.count;
    const s = new Uint16Array(n * 4), w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { s[i * 4] = this.headBone; w[i * 4] = 1; }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(s, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    return this._add(geo, mat, this.parts.head);
  }

  /** Loose piece that follows whichever bit of clothing is nearest. */
  onCloth(geo, mat, part = 'top') {
    const { verts } = weld(this.parts[part]);
    const P = geo.attributes.position, v = new THREE.Vector3(), s = [], w = [];
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      let best = verts[0], d = Infinity;
      for (const q of verts) { const e = q.p.distanceToSquared(v); if (e < d) { d = e; best = q; } }
      s.push(...best.s); w.push(...best.w);
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(s, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
    return this._add(geo, mat, this.parts[part]);
  }

  // ---------------------------------------------------------------- face ---

  beard(color, length) {
    const { mouth: m, eye } = this;
    const cover = (p) => {
      const ax = Math.abs(p.x);
      const top = ax < 0.022 ? m - 0.010
        : ax < 0.042 ? lerp(m - 0.010, m + 0.012, (ax - 0.022) / 0.020)
          : lerp(m + 0.012, eye - 0.016, ss(ax, 0.042, 0.068));
      return ss(top - p.y, 0, 0.010) * ss(p.z, 0.014, 0.034) * ss(p.y, m - 0.092, m - 0.070)
        * ss(p.z + ax * 0.7, 0.052, 0.078);
    };
    this.shell('head', (p) => {
      const d = cover(p);
      if (d <= 0.02) return 0;
      const chin = ss(m - p.y, 0.012, 0.050);
      return d * (0.005 + 0.011 * chin) * (0.86 + 0.14 * Math.sin(p.x * 520 + p.y * 60));
    }, hairMat(color), {
      levels: 2,
      uv: strandUv,
      shape: (p, p0) => {
        const chin = ss(m - p0.y, 0.016, 0.056) * cover(p0) * ss(p0.z, 0.045, 0.095);
        p.y -= length * chin;
        p.z += length * 0.10 * chin;
        p.x *= 1 - Math.min(0.45, length * 3.2) * chin;
      }
    });
    this.moustache(color);
  }

  moustache(color, { curl = false } = {}) {
    const { mouth: m } = this;
    const mat = hairMat(color);
    this.shell('head', (p, n) => {
      const ax = Math.abs(p.x);
      if (ax > 0.036 || n.z < 0.1 || p.z < 0.08) return 0;
      const dy = (p.y - (m + 0.0165 - ax * 0.24)) / 0.0085;
      return Math.max(0, 1 - dy * dy) * 0.0085 * (1 - (ax / 0.036) ** 3) * (0.80 + 0.20 * ss(ax, 0, 0.006));
    }, mat, { levels: 3, uv: (p) => [p.y * 18, p.x * 14] });
    if (!curl) return;
    for (const s of [-1, 1]) {
      const z = this.frontZ(this.parts.head, 0.028 * s, m + 0.010) + 0.004;
      const g = tube([[0.018 * s, m + 0.013, z + 0.004], [0.034 * s, m + 0.005, z], [0.050 * s, m + 0.006, z - 0.010], [0.061 * s, m + 0.018, z - 0.018], [0.059 * s, m + 0.028, z - 0.019]], 0.0062, 26);
      taper(g, 26, (t) => clamp(1.15 - t ** 1.6, 0.14, 1));   // waxed to a point
      this.onHead(g, mat);
    }
  }

  /** Short hair round the back and sides, for bald avatars wearing a hat. */
  fringe(color, topY) {
    const { mouth: m } = this;
    this.shell('head', (p, n) => {
      const ax = Math.abs(p.x);
      if (ax > 0.0835 || n.y < -0.5) return 0;
      const front = ss(-p.z, -0.030, -0.018);
      const nape = ss(p.y, m - 0.006, m + 0.012);
      const ear = 1 - ss(ax, 0.076, 0.0835) * ss(this.eye + 0.02 - p.y, 0, 0.01);
      return front * nape * ear * ss(topY + 0.02 - p.y, 0, 0.01) * 0.0065;
    }, hairMat(color), { levels: 1, uv: strandUv });
  }

  aviators() {
    const y = this.eye - 0.003;
    const gold = std({ color: 0xe0b04a, metalness: 1, roughness: 0.22 });
    const lens = std({ color: 0x10151c, metalness: 0.85, roughness: 0.08, side: THREE.DoubleSide });
    const z0 = this.frontZ(this.parts.head, 0, y + 0.004) + 0.003;
    for (const s of [-1, 1]) {
      const pt = (a, k) => {
        const x = Math.cos(a) * 0.027 * k, yy = Math.sin(a) * (Math.sin(a) > 0 ? 0.018 : 0.025) * k;
        const px = 0.034 + x * (yy < 0 ? 1 - 0.18 * k : 1);
        return [s * px, y + yy, z0 + 0.004 - ((px - 0.005) ** 2) * 5.5];
      };
      const pos = [s * 0.034, y, z0 + 0.004], idx = [];
      const N = 28;
      for (let i = 0; i < N; i++) { pos.push(...pt((i / N) * Math.PI * 2, 1)); idx.push(0, 1 + i, 1 + ((i + 1) % N)); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      this.onHead(g, lens);
      this.onHead(tube(Array.from({ length: 14 }, (_, i) => pt((i / 14) * Math.PI * 2, 1.02)), 0.0014, 40, true), gold);
      this.onHead(tube([pt(0.35, 1), [s * 0.076, y + 0.006, z0 - 0.045], [s * 0.084, y + 0.004, 0.004]], 0.0013, 16), gold);
    }
    this.onHead(tube([[-0.009, y + 0.007, z0 + 0.004], [0, y + 0.010, z0 + 0.006], [0.009, y + 0.007, z0 + 0.004]], 0.0014, 8), gold);
  }

  /** A three-strand plait from behind the ear, over the shoulder and down the chest. */
  plait(color, tieMat, length = 0.40) {
    const { eye: e } = this;
    const z = (x, y) => Math.max(0.05, this.frontZ(this.parts.top, x, y) + 0.024);
    const path = new THREE.CatmullRomCurve3([
      [-0.058, e + 0.012, -0.070], [-0.086, e - 0.055, -0.045], [-0.100, e - 0.125, 0.010],
      [-0.100, e - 0.20, z(-0.1, e - 0.20)], [-0.092, e - 0.29, z(-0.09, e - 0.29)], [-0.084, e - length, z(-0.084, e - length)]
    ].map((p) => new THREE.Vector3(...p)));
    const N = 90, turns = 7, up = new THREE.Vector3(0, 0, 1);
    const pts = path.getSpacedPoints(N), side = new THREE.Vector3(), out = new THREE.Vector3(), tan = new THREE.Vector3();
    const size = (t) => lerp(0.021, 0.011, t);
    const mat = hairMat(color);
    for (let k = 0; k < 3; k++) {
      const strand = pts.map((p, i) => {
        const t = i / N, u = t * turns * Math.PI * 2 + (k * Math.PI * 2) / 3;
        path.getTangentAt(t, tan);
        side.crossVectors(tan, up).normalize();
        out.crossVectors(side, tan).normalize();
        return p.clone().addScaledVector(side, Math.sin(u) * size(t) * 0.75).addScaledVector(out, Math.sin(2 * u) * size(t) * 0.42);
      });
      const g = taper(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strand), 150, 0.0125, 8, false), 150, (t) => size(t) / 0.021);
      this._hang(g, mat);
    }
    const end = pts[N];
    const tie = new THREE.CylinderGeometry(0.009, 0.009, 0.014, 14);
    tie.translate(end.x, end.y, end.z);
    this._hang(tie, tieMat);
    const tuft = new THREE.SphereGeometry(0.012, 14, 12);
    tuft.scale(0.9, 2.6, 0.8);
    tuft.translate(end.x, end.y - 0.032, end.z);
    this._hang(tuft, mat);
  }

  /** Skin a piece to the head at the top and the clothes below, so it bends at the neck. */
  _hang(g, mat) {
    const m = this.onCloth(g, mat);
    const P = g.attributes.position, S = g.attributes.skinIndex, W = g.attributes.skinWeight;
    for (let i = 0; i < P.count; i++) {
      const k = ss(P.getY(i), this.eye - 0.16, this.eye - 0.05);
      if (!k) continue;
      const a = { s: [S.getX(i), S.getY(i), S.getZ(i), S.getW(i)], w: [W.getX(i), W.getY(i), W.getZ(i), W.getW(i)].map((w) => w * (1 - k) * 2) };
      const b = blendSkin(a, { s: [this.headBone], w: [k * 2] });
      S.setXYZW(i, ...b.s); W.setXYZW(i, ...b.w);
    }
    return m;
  }

  headphones() {
    const y = this.eye - 0.010, top = this.crownY() + 0.006;
    const x = this.girth(y).rx + 0.006;
    const shellMat = std({ color: 0x141a26, roughness: 0.34, metalness: 0.3 });
    const pad = std({ color: 0x0b0e14, roughness: 0.85 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const arc = Array.from({ length: 17 }, (_, i) => {
      const a = Math.PI * (i / 16);
      return [Math.cos(a) * (x + 0.012), y + 0.02 + Math.sin(a) ** 0.8 * (top - y - 0.02), -0.004];
    });
    const band = tube(arc, 0.0075, 48);
    this.onHead(band, shellMat);
    for (const s of [-1, 1]) {
      const put = (r, h, dx, mat) => {
        const g = new THREE.CylinderGeometry(r, r * 1.04, h, 28);
        g.rotateZ(-s * Math.PI / 2);
        g.translate(s * (x + dx), y, -0.004);
        this.onHead(g, mat);
      };
      put(0.033, 0.016, 0.004, pad);
      put(0.030, 0.018, 0.018, shellMat);
      const ring = new THREE.TorusGeometry(0.021, 0.0022, 8, 32);
      ring.rotateY(Math.PI / 2);
      ring.translate(s * (x + 0.0275), y, -0.004);
      this.onHead(ring, glow);
    }
  }

  /** Dyed streak swept through the front of the hair. */
  streak(color) {
    const y = this.eye;
    this.shell('hair', (p, n) => {
      const d = Math.abs(p.x + 0.030 + (p.y - y - 0.07) * 0.35);
      return p.z > -0.03 && p.y > y + 0.02 && d < 0.013 ? 0.0018 * Math.min(1, (0.013 - d) / 0.004) : 0;
    }, hairMat(color), { levels: 2, uv: strandUv });
  }

  noseStud(mat) {
    const y = this.mouth + 0.030, x = -0.0135;
    const g = new THREE.SphereGeometry(0.0026, 10, 8);
    g.translate(x, y, this.frontZ(this.parts.head, x, y) - 0.006);
    this.onHead(g, mat);
  }

  // ---------------------------------------------------------------- hats ---

  _visor(r, at, reach, drop, mat, half = 1.12) {
    const rows = [0, 0.35, 0.7, 1].map((t) => {
      const cz = (r.zf + r.zb) / 2;
      return { t, cz };
    });
    const pos = [], idx = [], edge = [], seg = 28;
    rows.forEach(({ t, cz }, j) => {
      for (let i = 0; i <= seg; i++) {
        const u = -1 + (2 * i) / seg, a = at + u * half;
        const out = t * reach * Math.sqrt(Math.max(0, 1 - u * u));
        const p = [Math.sin(a) * r.rx, r.y - drop * t * t - 0.010 * u * u * t, cz + Math.cos(a) * (r.zf - r.zb) / 2 + Math.cos(at) * out];
        pos.push(...p);
        if (j === rows.length - 1) edge.push(p);
        if (i < seg && j < rows.length - 1) {
          const k = j * (seg + 1) + i;
          idx.push(k, k + seg + 1, k + 1, k + 1, k + seg + 1, k + seg + 2);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    this.onHead(g, mat);
    this.onHead(tube(edge, 0.0024, 40), mat);
  }

  policeCap() {
    const { charDetail = {} } = getLahoreAssets();
    const y = this.eye + 0.036;
    const r = this.girth(y + 0.012, 0.005);
    const cloth = { bumpMap: charDetail.clothBumpTex || null, bumpScale: 0.4, side: THREE.DoubleSide };
    const white = std({ color: 0xf3f4f2, roughness: 0.62, ...cloth });
    const band = charDetail.punjabBandTex ? std({ map: charDetail.punjabBandTex, roughness: 0.5 }) : std({ color: 0x0f172a });
    const gold = std({ color: 0xe0b04a, metalness: 1, roughness: 0.26 });
    const up = (k) => ({ dy: (a) => Math.cos(a) * 0.018 * k });
    this.onHead(rings([grow(r, 1, y), grow(r, 1.012, y + 0.017), grow(r, 1, y + 0.034)]), band);
    this.onHead(rings([
      grow(r, 1.0, y + 0.032), grow(r, 1.10, y + 0.046, up(0.5)), grow(r, 1.26, y + 0.062, up(0.9)), grow(r, 1.31, y + 0.069, up(1)),
      grow(r, 1.28, y + 0.076, up(1)), grow(r, 1.12, y + 0.080, up(0.95)), grow(r, 0.7, y + 0.079, up(0.6)), grow(r, 0.02, y + 0.078)
    ]), white);
    const pipe = grow(r, 1.315, y + 0.069, up(1));
    this.onHead(tube(Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return [Math.sin(a) * pipe.rx, pipe.y + pipe.dy(a), (pipe.zf + pipe.zb) / 2 + Math.cos(a) * (pipe.zf - pipe.zb) / 2];
    }), 0.0022, 80, true), std({ color: 0x14315f, roughness: 0.6 }));
    const base = grow(r, 1.0, y + 0.003);
    this._visor(base, 0, 0.056, 0.024, std({ color: 0x07090d, roughness: 0.12, metalness: 0.1 }));
    this.onHead(tube(Array.from({ length: 15 }, (_, i) => {
      const a = -1.15 + (2.3 * i) / 14, q = grow(r, 1.03, y + 0.008);
      return [Math.sin(a) * q.rx, q.y, (q.zf + q.zb) / 2 + Math.cos(a) * (q.zf - q.zb) / 2];
    }), 0.0032, 40), gold);
    const badge = new THREE.CylinderGeometry(0.017, 0.017, 0.006, 24);
    badge.rotateX(Math.PI / 2 - 0.35);
    badge.translate(0, y + 0.055, r.zf + 0.016);
    this.onHead(badge, charDetail.pakBadgeTex ? std({ map: charDetail.pakBadgeTex, metalness: 0.6, roughness: 0.3 }) : gold);
  }

  sikke() {
    const y = this.eye + 0.036;
    const r = this.girth(y + 0.012, 0.004);
    const tilt = { dy: (a) => -Math.cos(a) * 0.004 };
    const felt = std({ color: 0xa9774a, roughness: 0.95, bumpMap: getLahoreAssets().charDetail?.clothBumpTex || null, bumpScale: 0.5, side: THREE.DoubleSide });
    this.onHead(rings([
      grow(r, 0.985, y, tilt), grow(r, 1.035, y + 0.006, tilt), grow(r, 1.03, y + 0.030, tilt), grow(r, 0.99, y + 0.034, tilt), grow(r, 0.95, y + 0.085),
      grow(r, 0.88, y + 0.135), grow(r, 0.80, y + 0.158), grow(r, 0.62, y + 0.172), grow(r, 0.34, y + 0.179), grow(r, 0.01, y + 0.181)
    ]), felt);
  }

  snapback() {
    const y = this.eye + 0.050;
    const r = this.girth(y + 0.006, 0.007);
    const top = this.crownY() + 0.010 - y;
    const cloth = { bumpMap: getLahoreAssets().charDetail?.clothBumpTex || null, bumpScale: 0.5, roughness: 0.82 };
    const main = std({ color: 0x2b3648, side: THREE.DoubleSide, ...cloth });
    const trim = std({ color: 0x16806c, ...cloth });
    const tilt = (k) => ({ dy: (a) => Math.cos(a) * 0.012 * k });
    const dome = (k, t) => grow(r, k, y + top * t, tilt(1 - t));
    const curve = [[1, 0], [1.02, 0.12], [1.01, 0.3], [0.97, 0.5], [0.88, 0.69], [0.72, 0.84], [0.48, 0.95], [0.22, 0.995], [0.01, 1]];
    this.onHead(rings(curve.map(([k, t]) => dome(k, t))), main);
    this.onHead(rings([dome(1.012, 0.0), dome(1.035, 0.08), dome(1.028, 0.17)]), trim);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      this.onHead(tube(curve.map(([k, t]) => {
        const q = dome(k + 0.006, t);
        return [Math.sin(a) * q.rx, q.y + q.dy(a), (q.zf + q.zb) / 2 + Math.cos(a) * (q.zf - q.zb) / 2];
      }), 0.0010, 20), trim);
    }
    const button = new THREE.SphereGeometry(0.007, 12, 8);
    button.scale(1, 0.6, 1);
    button.translate(0, y + top + 0.001, (r.zf + r.zb) / 2);
    this.onHead(button, trim);
    this._visor({ ...r, y: y - 0.010 }, Math.PI, 0.062, 0.022, trim);
  }

  headband(mat) {
    const y = this.eye + 0.040;
    const tilt = { dy: (a) => -Math.cos(a) * 0.012 };
    const r = this.girth(y + 0.012, 0.003);
    this.onHead(rings([grow(r, 0.98, y, tilt), grow(r, 1.02, y + 0.004, tilt), grow(r, 1.025, y + 0.013, tilt), grow(r, 1.015, y + 0.022, tilt), grow(r, 0.97, y + 0.026, tilt)], { uRepeat: 6 }), mat);
  }

  // ------------------------------------------------------------- clothing ---

  /** Cloth draped round the shoulders in a U across the chest; `tail` hangs one end down the front. */
  drape(mat, { drop = 0.12, width = 0.036, tail = 0, point = 0 } = {}) {
    const g = this.parts.top.geometry;
    g.computeBoundingBox();
    const neck = this.mouth - 0.115;   // base of the throat on these avatars
    const spread = 0.125;
    this.shell('top', (p, n) => {
      const ax = Math.abs(p.x);
      if (ax > 0.155 || p.y > neck + 0.045) return 0;
      const front = p.z > 0.02;
      const line = front ? neck - drop * (1 - (ax / spread) ** 2) : neck - 0.030;
      const half = front ? width : width * 1.15;
      let d = 1 - Math.abs(p.y - line) / half;
      if (ax > 0.04) d = Math.max(d, ss(n.y, 0.45, 0.7) * (1 - Math.abs(ax - 0.088) / 0.055));
      if (point && front) d = Math.max(d, Math.min((p.y - (neck - point + ax * 1.25)) / 0.02, (neck + 0.02 - p.y) / 0.02));
      if (tail && front) d = Math.max(d, Math.min(1 - Math.abs(p.x - 0.078) / 0.030, (p.y - (neck - tail)) / 0.02, (neck - 0.01 - p.y) / 0.02));
      if (d <= 0) return 0;
      const fold = 0.86 + 0.10 * Math.sin((p.y + p.x * (front ? 0.45 : 0)) * 190) + 0.04 * Math.sin(p.y * 70 + p.x * 310);
      return ss(d, 0, 0.4) * 0.013 * fold;
    }, mat, { levels: 3, uv: (p) => [p.x * 2 + 0.5, p.y * 3] });   // stays inside the cloth's printed borders
  }

  necklace(mat, { drop = 0.10, spread = 0.085, radius = 0.0035, beads = 0 } = {}) {
    const neck = this.mouth - 0.118;
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const x = -spread + (2 * spread * i) / 12;
      const y = neck - drop * Math.sqrt(Math.max(0, 1 - (x / spread) ** 2));
      const z = this.frontZ(this.parts.top, x, y);
      if (z > -0.5) pts.push([x, y, z + radius + 0.002]);
    }
    if (pts.length < 3) return;
    if (!beads) { this.onCloth(tube(pts, radius, 60), mat); return; }
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const inst = [];
    for (const p of curve.getSpacedPoints(beads)) {
      const s = new THREE.SphereGeometry(radius, 8, 6);
      s.translate(p.x, p.y, p.z);
      inst.push(s);
    }
    this.onCloth(mergeSimple(inst), mat);
  }

  /** Folded neckerchief: snug at the throat, one point on the chest. */
  bandana(mat) {
    const n = this.mouth - 0.095, front = this.frontZ(this.parts.top, 0.05, n - 0.06) + 0.012;
    const dip = (k) => ({ dy: (a) => -k * Math.max(0, Math.cos(a)) ** 5 + 0.012 * (1 - Math.cos(a)) / 2 });
    this.onCloth(rings([
      { y: n + 0.002, rx: 0.052, zf: 0.052, zb: -0.062, ...dip(0) }, { y: n + 0.012, rx: 0.062, zf: 0.066, zb: -0.070, ...dip(0.004) },
      { y: n + 0.004, rx: 0.071, zf: 0.080, zb: -0.076, ...dip(0.012) }, { y: n - 0.010, rx: 0.072, zf: 0.082, zb: -0.078, ...dip(0.020) },
      { y: n - 0.016, rx: 0.078, zf: 0.090, zb: -0.082, ...dip(0.035) }, { y: n - 0.030, rx: 0.084, zf: Math.max(0.098, front), zb: -0.084, ...dip(0.075) }
    ], { uRepeat: 3 }), mat);
  }

  /** Leather strap from one shoulder to the opposite hip, front and back. */
  strap(mat) {
    const n = this.mouth - 0.118;
    this.shell('top', (p) => {
      const d = Math.abs((p.x + 0.085) * 0.80 + (p.y - n) * 0.45);
      return Math.abs(p.x) < 0.17 && p.y < n + 0.06 && p.y > n - 0.52 && d < 0.017 ? 0.006 * Math.min(1, (0.017 - d) / 0.006) : 0;
    }, mat, { levels: 3 });
  }

  /** Pocket flaps, shoulder tabs, badge, duty belt and optional tie on a plain shirt. */
  uniform({ cloth, tabs, tie = null }) {
    const n = this.mouth - 0.118;                         // collar button
    const bump = getLahoreAssets().charDetail?.clothBumpTex || null;
    const fabric = (color, roughness = 0.75) => std({ color, roughness, bumpMap: bump, bumpScale: 0.4 });
    const slab = (d, edge, h) => (d <= 0 ? 0 : h * Math.min(1, d / edge));
    const inBox = (x, y, cx, cy, hx, hy) => Math.min(hx - Math.abs(x - cx), hy - Math.abs(y - cy));
    const gilt = std({ color: 0xe0b04a, metalness: 1, roughness: 0.25 });
    this.shell('top', (p) => (p.z < 0.03 ? 0 : slab(Math.max(
      inBox(Math.abs(p.x), p.y, 0.088, n - 0.205, 0.040, 0.050), inBox(Math.abs(p.x), p.y, 0.088, n - 0.160, 0.044, 0.014)), 0.006, 0.0055)), fabric(cloth), { levels: 3 });
    this.shell('top', (p, m) => (m.y < 0.35 ? 0 : slab(Math.min(0.026 - Math.abs(p.z + 0.012), 0.050 - Math.abs(Math.abs(p.x) - 0.130)), 0.007, 0.008)), fabric(tabs), { levels: 3 });
    const pin = (x, y, r, mat) => {
      const z = this.frontZ(this.parts.top, x, y);
      if (z > -0.5) this.onCloth(new THREE.CylinderGeometry(r, r, 0.005, 20).rotateX(Math.PI / 2 - 0.1).translate(x, y, z + 0.006), mat);
    };
    for (const s of [-1, 1]) pin(s * 0.088, n - 0.163, 0.0055, gilt.clone());
    const { pakBadgeTex } = getLahoreAssets().charDetail || {};
    pin(0.088, n - 0.105, 0.021, pakBadgeTex ? std({ map: pakBadgeTex, metalness: 0.6, roughness: 0.3 }) : gilt.clone());
    if (tie) this.shell('top', (p) => {
      if (p.z < 0.03 || p.y > n + 0.012 || p.y < n - 0.36) return 0;
      const knot = p.y > n - 0.026, half = knot ? 0.017 : Math.min(0.030, 0.013 + (n - p.y) * 0.055);
      return slab(Math.min(half - Math.abs(p.x), (p.y - (n - 0.36) - Math.abs(p.x)) * 0.7), 0.006, knot ? 0.013 : 0.0085);
    }, std({ color: tie, roughness: 0.5 }), { levels: 3 });
  }

  /** Reflective over-vest, lettered front and back. */
  vest() {
    const n = this.mouth - 0.118, lo = 1.05, hi = n + 0.03, W = 0.40;
    let map = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 512;
      const x = c.getContext('2d');
      x.fillStyle = '#c4dc1e'; x.fillRect(0, 0, 1024, 512);
      x.fillStyle = '#d6dbe0';
      for (const y of [330, 424]) x.fillRect(0, y, 1024, 44);
      for (const cx of [256, 768]) for (const s of [-1, 1]) x.fillRect(cx + s * 128 - 20, 0, 40, 330);
      x.fillStyle = '#16233d'; x.font = '900 74px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('POLICE', 768, 200, 210);
      x.font = '900 34px system-ui, sans-serif'; x.fillText('POLICE', 312, 250, 90);
      x.fillRect(250, 0, 12, 512);
      map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
    }
    this.shell('top', (p) => {
      const ax = Math.abs(p.x), arm = 0.172 - ax - Math.max(0, p.y - 1.30) * 0.10;
      const open = p.z > 0 ? p.y < n - 0.13 + ax * 1.5 : p.y < n + 0.005 + ax * 0.4;
      return open && p.y > lo && arm > 0 ? 0.013 * Math.min(1, arm / 0.006, (p.y - lo) / 0.006) : 0;
    }, std({ map, color: map ? 0xffffff : 0xc4dc1e, roughness: 0.6 }), {
      levels: 3,
      uv: (p) => [p.z > -0.01 ? 0.25 + (p.x / W) * 0.5 : 0.75 - (p.x / W) * 0.5, (p.y - lo) / (hi - lo)]
    });
  }

  beret(color) {
    const y = this.eye + 0.042, r = this.girth(y + 0.006, 0.006);
    const lean = (k) => ({ dy: (a) => -Math.sin(a) * 0.034 * k + Math.cos(a) * 0.010 * k });   // pulled down over one ear
    this.onHead(rings([grow(r, 1.0, y - 0.006), grow(r, 1.03, y), grow(r, 1.03, y + 0.014), grow(r, 1.0, y + 0.018)]), std({ color: 0x120f10, roughness: 0.5, side: THREE.DoubleSide }));
    this.onHead(rings([
      grow(r, 1.0, y + 0.014), grow(r, 1.16, y + 0.032, lean(0.5)), grow(r, 1.25, y + 0.052, lean(1)), grow(r, 1.18, y + 0.070, lean(1)),
      grow(r, 0.92, y + 0.081, lean(0.8)), grow(r, 0.5, y + 0.087, lean(0.4)), grow(r, 0.02, y + 0.088)
    ]), std({ color, roughness: 0.95, bumpMap: getLahoreAssets().charDetail?.clothBumpTex || null, bumpScale: 0.5, side: THREE.DoubleSide }));
    this.onHead(new THREE.CylinderGeometry(0.014, 0.014, 0.005, 20).rotateX(Math.PI / 2 - 0.3).translate(-0.040, y + 0.036, r.zf + 0.008), std({ color: 0xe0b04a, metalness: 1, roughness: 0.25 }));
  }

  /** Remove loose ornaments (whole disconnected pieces) from the stock outfit. */
  strip(test) {
    const mesh = this.parts.top, g = mesh.userData.stock ||= mesh.geometry;
    const { verts, tris } = weld(g === mesh.geometry ? mesh : { geometry: g });
    const up = verts.map((_, i) => i);
    const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (const [a, b, c] of tris) { up[find(a)] = find(b); up[find(b)] = find(c); }
    const boxes = new Map();
    verts.forEach((v, i) => { const k = find(i); if (!boxes.has(k)) boxes.set(k, new THREE.Box3()); boxes.get(k).expandByPoint(v.p); });
    const drop = [...boxes.values()].filter(test);
    const P = g.attributes.position, I = g.index, v = new THREE.Vector3(), keep = [];
    const inside = (i) => { v.fromBufferAttribute(P, i); return drop.some((b) => b.containsPoint(v)); };
    // A piece is judged by its own box, so nearby cloth is only cut where all three corners are the ornament's
    const owner = new Map(verts.map((w, i) => [w.p.toArray().map((n) => Math.round(n * 1e5)).join(), boxes.get(find(i))]));
    const gone = (i) => inside(i) && drop.includes(owner.get([P.getX(i), P.getY(i), P.getZ(i)].map((n) => Math.round(n * 1e5)).join()));
    for (let i = 0; i < I.count; i += 3) if (!gone(I.getX(i))) keep.push(I.getX(i), I.getX(i + 1), I.getX(i + 2));
    const out = new THREE.BufferGeometry();
    for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
    out.setIndex(keep);
    mesh.geometry = out;
  }

  /** Batting pads: ribbed foam on the shins, with straps round the calf. */
  battingPads() {
    const g = this.parts.bottom.geometry;
    g.computeBoundingBox();
    const legs = weld(this.parts.bottom).verts.filter(({ p }) => p.y > 0.25 && p.y < 0.4 && p.x > 0);
    const cx = legs.reduce((n, v) => n + v.p.x, 0) / Math.max(1, legs.length);
    const local = (p) => Math.abs(p.x) - cx;
    const pad = std({ color: 0xf2f1ea, roughness: 0.58 });
    const strap = std({ color: 0x15803d, roughness: 0.6 });
    const uv = (p) => [p.x * 6, p.y * 6];
    this.shell('bottom', (p, n) => {
      if (p.y > 0.56 || p.y < 0.10) return 0;
      const front = ss(n.z, 0.05, 0.40);
      const ends = Math.min(1, (0.56 - p.y) / 0.03, (p.y - 0.10) / 0.03);
      const ribs = 0.80 + 0.20 * Math.abs(Math.cos(local(p) * 145));
      const knee = 1 + 0.35 * Math.max(0, 1 - Math.abs(p.y - 0.47) / 0.05);
      return front * ends * ribs * knee * 0.026;
    }, pad, { levels: 2, uv });
    this.shell('bottom', (p, n) => {
      const d = Math.min(...[0.18, 0.30, 0.42].map((y) => Math.abs(p.y - y)));
      return p.y < 0.56 && d < 0.014 && n.z < 0.35 ? 0.010 : 0;
    }, strap, { levels: 3, uv });
  }
}

function mergeSimple(list) {
  const pos = [], nor = [], idx = [];
  for (const g of list) {
    const base = pos.length / 3;
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (const i of g.index.array) idx.push(base + i);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

const shawl = (key) => new THREE.MeshPhysicalMaterial({
  map: createDupattaTexture(key), roughness: 0.62, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffe3a8), side: THREE.DoubleSide
});

const gold = () => std({ color: 0xe0b04a, metalness: 1, roughness: 0.26 });
const isFlower = (b) => b.max.x < -0.085 && b.min.y > 1.35 && b.max.x - b.min.x < 0.12;
const isBowTie = (b) => b.min.y > 1.49 && b.max.y < 1.58 && b.max.x < 0.07 && b.min.x > -0.07;
const officer = (f) => {
  f.uniform({ cloth: 0x8aa6c8, tabs: 0x16233d, tie: 0x141d33 });
  f.policeCap();
  f.fringe(0x5a5f66, f.eye + 0.036);
  f.moustache(0x4a4d52, { curl: true });
};

const LOOKS = {
  rumi: (f) => f.snapback(),
  zara: (f) => { f.drape(shawl('zara'), { tail: 0.30 }); f.plait(0x2a1d17, std({ color: 0xd9266d, roughness: 0.4 }), 0.42); },
  mehak: (f) => f.drape(shawl('mehak'), { drop: 0.10, tail: 0.20 }),
  areeba: (f) => f.headphones(),
  noor: (f) => { f.headband(shawl('noor')); f.strap(std({ color: 0x5c3419, roughness: 0.6 })); f.plait(0x2a1d17, gold()); },
  hira_punk: (f) => {
    f.bandana(std({ color: 0xc23a3f, map: getLahoreAssets().charDetail?.ajrakTex || null, roughness: 0.85, side: THREE.DoubleSide }));
    f.streak(0xf0b040);
    f.noseStud(gold());
  },
  bilal: (f) => f.necklace(std({ color: 0xdfe5ec, metalness: 1, roughness: 0.2 }), { drop: 0.13 }),
  cricket: (f) => f.battingPads(),
  dervish: (f) => {
    f.strip((b) => isFlower(b) || isBowTie(b));
    f.sikke();
    f.fringe(0xe9e6df, f.eye + 0.036);
    f.beard(0xece9e2, 0.085);
    f.necklace(std({ color: 0x6b3a1c, roughness: 0.4 }), { drop: 0.19, spread: 0.08, radius: 0.0072, beads: 30 });
  },
  ustad: (f) => { f.strip(isFlower); f.beard(0xc9c4ba, 0.022); },
  warden_runner: officer,
  warden: (f) => { officer(f); f.aviators(); },
  patrol: (f) => {
    f.uniform({ cloth: 0x5c633e, tabs: 0x23271c });
    f.vest();
    const before = f.made.length;
    f.beret(0x5d1320);
    for (const m of f.made.slice(before)) m.name = 'policeCap';   // can be stolen
    f.fringe(0x17120f, f.eye + 0.036);
    f.moustache(0x17120f);
  }
};

/** Build a style's gear; returns the meshes, or [] for models this cannot measure. */
export function buildFittedGear(model, style) {
  if (!LOOKS[style]) return [];
  const f = new Fitter(model);
  if (!f.ok) return [];
  LOOKS[style](f);
  return f.made;
}

export function disposeFittedGear(meshes) {
  for (const m of meshes || []) {
    m.removeFromParent();
    m.geometry.dispose();
    m.material.dispose();
  }
}
