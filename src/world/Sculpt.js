import * as THREE from 'three';
import { tileNoise } from './SurfaceDetail.js';

/**
 * Sculpts an animal as one continuous skin.
 *
 * Muscles are tapered capsules; they are melted together as a distance field
 * and meshed once, so there are no joints between body parts to see. Every
 * vertex is weighted to the bones of the muscles it came from.
 *
 * A muscle: { a, b, ra, rb, s, k, bone, cut }
 *   a..b centre line, ra..rb radius along it, s per-axis squash, k melt radius,
 *   cut carves instead of adding. `b` defaults to `a` (an ellipsoid).
 */
export function muscle(bone, a, ra, b = a, rb = ra, { s = [1, 1, 1], k = 0.03, cut = false } = {}) {
  const bx = (b[0] - a[0]) / s[0], by = (b[1] - a[1]) / s[1], bz = (b[2] - a[2]) / s[2];
  return { bone, a, s, k, cut, ra, dr: rb - ra, bx, by, bz, inv: 1 / Math.max(1e-9, bx * bx + by * by + bz * bz), m: Math.min(...s) };
}

/** The same muscles on both sides of the body; `bone` may differ by side. */
export function pair(make) { return [-1, 1].flatMap((side) => make(side)); }

function reach(m, x, y, z) {
  const px = (x - m.a[0]) / m.s[0], py = (y - m.a[1]) / m.s[1], pz = (z - m.a[2]) / m.s[2];
  let t = (px * m.bx + py * m.by + pz * m.bz) * m.inv;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - m.bx * t, dy = py - m.by * t, dz = pz - m.bz * t;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - m.ra - m.dr * t) * m.m;
}

/** Signed distance to the melted body: negative inside. */
export function field(muscles, x, y, z) {
  let d = 1e3;
  for (const m of muscles) {
    let e = reach(m, x, y, z);
    if (m.cut) { e = -e; const h = Math.max(m.k - Math.abs(d - e), 0) / m.k; d = Math.max(d, e) + h * h * m.k * 0.25; }
    else { const h = Math.max(m.k - Math.abs(d - e), 0) / m.k; d = Math.min(d, e) - h * h * m.k * 0.25; }
  }
  return d;
}

/** Walk from a point along a direction to the skin. */
export function toSkin(muscles, p, dir, max = 40) {
  const q = [...p];
  for (let i = 0; i < 60; i++) {
    const d = field(muscles, ...q);
    if (Math.abs(d) < 1e-3 || Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) > max) break;
    for (let k = 0; k < 3; k++) q[k] += dir[k] * d * 0.8;
  }
  return q;
}

/**
 * Mesh the field with surface nets.
 * @param {{muscles, cell, falloff, bones: string[], paint?, clip?}} o
 *   paint(x, y, z, nx, ny, nz) -> [r, g, b, extra]; clip(x, y, z, d) -> d reshapes the field.
 */
export function sculpt({ muscles, cell, falloff, bones, paint = null, clip = null }) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const m of muscles) if (!m.cut) for (let k = 0; k < 3; k++) {
    const b = m.a[k] + [m.bx, m.by, m.bz][k] * m.s[k], r = (Math.max(m.ra, m.ra + m.dr) + m.k * 0.3) * m.s[k] + cell * 3;
    lo[k] = Math.min(lo[k], m.a[k] - r, b - r); hi[k] = Math.max(hi[k], m.a[k] + r, b + r);
  }
  const [nx, ny, nz] = lo.map((v, k) => Math.ceil((hi[k] - v) / cell) + 1);
  const grid = new Float32Array(nx * ny * nz).fill(1);
  const at = (i, j, k) => i + nx * (j + ny * k);

  // Blocks far from the skin are never sampled; near ones only test nearby muscles
  const B = 8, R = cell * B * 0.87, kMax = Math.max(...muscles.map((m) => m.k));
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const cx = lo[0] + (bi + B / 2) * cell, cy = lo[1] + (bj + B / 2) * cell, cz = lo[2] + (bk + B / 2) * cell;
    const ds = muscles.map((m) => reach(m, cx, cy, cz));
    let min = 1e3;
    for (let i = 0; i < ds.length; i++) if (!muscles[i].cut) min = Math.min(min, ds[i]);
    if (min > R * 1.6 + kMax) continue;
    const near = muscles.filter((m, i) => ds[i] < (m.cut ? R * 1.6 + m.k : Math.max(min, 0) + 3.4 * R + kMax));
    for (let k = bk; k < Math.min(nz, bk + B); k++) for (let j = bj; j < Math.min(ny, bj + B); j++) for (let i = bi; i < Math.min(nx, bi + B); i++) {
      const x = lo[0] + i * cell, y = lo[1] + j * cell, z = lo[2] + k * cell;
      const d = field(near, x, y, z);
      grid[at(i, j, k)] = clip ? clip(x, y, z, d) : d;
    }
  }

  const vert = new Int32Array(nx * ny * nz).fill(-1), P = [], index = [];
  const c = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let n = 0; n < 8; n++) { c[n] = grid[at(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2))]; if (c[n] < 0) mask |= 1 << n; }
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, count = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      if (a & bit) continue;
      const b = a | bit;
      if ((c[a] < 0) === (c[b] < 0)) continue;
      const t = c[a] / (c[a] - c[b]);
      x += (a & 1) + (bit === 1 ? t : 0); y += ((a >> 1) & 1) + (bit === 2 ? t : 0); z += (a >> 2) + (bit === 4 ? t : 0);
      count++;
    }
    vert[at(i, j, k)] = P.length / 3;
    P.push(lo[0] + (i + x / count) * cell, lo[1] + (j + y / count) * cell, lo[2] + (k + z / count) * cell);
  }
  const quad = (a, b, d, e, flip) => { if (flip) index.push(a, d, b, a, e, d); else index.push(a, b, d, a, d, e); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = grid[at(i, j, k)] < 0;
    if (s !== grid[at(i + 1, j, k)] < 0) quad(vert[at(i, j - 1, k - 1)], vert[at(i, j, k - 1)], vert[at(i, j, k)], vert[at(i, j - 1, k)], !s);
    if (s !== grid[at(i, j + 1, k)] < 0) quad(vert[at(i - 1, j, k - 1)], vert[at(i - 1, j, k)], vert[at(i, j, k)], vert[at(i, j, k - 1)], !s);
    if (s !== grid[at(i, j, k + 1)] < 0) quad(vert[at(i - 1, j - 1, k)], vert[at(i, j - 1, k)], vert[at(i, j, k)], vert[at(i - 1, j, k)], !s);
  }

  const n = P.length / 3, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const N = geo.attributes.normal, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const solid = muscles.filter((m) => !m.cut).map((m) => ({ m, bone: Math.max(0, bones.indexOf(m.bone)) }));
  const colour = paint && new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const d = solid.map((e) => reach(e.m, x, y, z)), min = Math.min(...d), by = new Map();
    for (let i = 0; i < d.length; i++) {
      const w = 1 - (d[i] - min) / falloff;
      if (w > 0) by.set(solid[i].bone, Math.max(by.get(solid[i].bone) || 0, w * w));
    }
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, e) => a + e[1], 0);
    top.forEach(([b, w], i) => { si[v * 4 + i] = b; sw[v * 4 + i] = w / sum; });
    if (colour) colour.set(paint(x, y, z, N.getX(v), N.getY(v), N.getZ(v)), v * 4);
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  if (colour) {
    // Fourth channel is fur length or gloss, kept apart so three does not read it as alpha
    const rgb = new Float32Array(n * 3), extra = new Float32Array(n);
    for (let v = 0; v < n; v++) { rgb.set(colour.subarray(v * 4, v * 4 + 3), v * 3); extra[v] = colour[v * 4 + 3]; }
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    geo.setAttribute('aExtra', new THREE.BufferAttribute(extra, 1));
  }
  return geo;
}

/** Give a plain geometry a single bone, so it can join a sculpted mesh. */
export function rigid(geo, bone) {
  const n = geo.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return geo;
}

let scaleTex = null;
/** Tiling reptile scales: R height of pebbled plates, G broad mottling. */
function scalesTexture() {
  if (scaleTex) return scaleTex;
  const S = 256, C = 18, data = new Uint8Array(S * S * 4);
  const rnd = (i, j, s) => { const v = Math.sin(((i + C) % C) * 127.1 + ((j + C) % C) * 311.7 + s) * 43758.5; return v - Math.floor(v); };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = (i / S) * C, v = (j / S) * C, ui = Math.floor(u), vi = Math.floor(v);
    let d1 = 9, d2 = 9, tone = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const d = Math.hypot(ui + x + 0.15 + 0.7 * rnd(ui + x, vi + y, 1) - u, vi + y + 0.15 + 0.7 * rnd(ui + x, vi + y, 7) - v);
      if (d < d1) { d2 = d1; d1 = d; tone = rnd(ui + x, vi + y, 3); } else if (d < d2) d2 = d;
    }
    const k = (j * S + i) * 4;
    data[k] = 255 * Math.min(1, Math.sqrt(Math.max(0, d2 - d1)) * 1.15);
    data[k + 1] = 255 * (0.5 * tone + 0.5 * tileNoise(i / S, j / S, 6, 9));
    data[k + 3] = 255;
  }
  scaleTex = new THREE.DataTexture(data, S, S);
  scaleTex.wrapS = scaleTex.wrapT = THREE.RepeatWrapping;
  scaleTex.magFilter = THREE.LinearFilter;
  scaleTex.minFilter = THREE.LinearMipmapLinearFilter;
  scaleTex.generateMipmaps = true;
  scaleTex.anisotropy = 4;
  scaleTex.needsUpdate = true;
  return scaleTex;
}

/** Pebbled hide projected from three sides in the rest pose, so it never swims or needs UVs. */
export function scalyHide(mat, { size, depth }) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tScales = { value: scalesTexture() };
    shader.vertexShader = `attribute float aExtra; varying vec3 vRest; varying vec3 vRestN; varying float vExtra;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position; vRestN = normal; vExtra = aExtra;');
    shader.fragmentShader = `uniform sampler2D tScales; varying vec3 vRest; varying vec3 vRestN; varying float vExtra;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 scW = pow(abs(normalize(vRestN)), vec3(4.0)); scW /= scW.x + scW.y + scW.z;
        vec3 scP = vRest / ${size.toFixed(3)};
        vec4 scT = texture2D(tScales, scP.zy) * scW.x + texture2D(tScales, scP.xz) * scW.y + texture2D(tScales, scP.xy) * scW.z;
        float scOn = 1.0 - vExtra;
        diffuseColor.rgb *= mix(1.0, (0.68 + 0.38 * scT.r) * (0.80 + 0.42 * scT.g), scOn);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.22, roughnessFactor * (1.18 - 0.42 * scT.r), scOn);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection;
          float h = scT.r * ${depth.toFixed(4)} * scOn * (1.0 - smoothstep(6.0, 16.0, length(vViewPosition)));
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2)); }`);
  };
  mat.customProgramCacheKey = () => `hide-${size}-${depth}`;
  return mat;
}

/**
 * Fur grown from a sculpted skin: the same mesh drawn in thin layers, each
 * keeping fewer and thinner strands. One draw call. `aExtra` is the length.
 */
export function furShells(geo, layers, { strand = 0.0075 } = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setAttribute('aShell', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: layers }, (_, i) => (i + 1) / layers)), 1));
  g.instanceCount = layers;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aExtra; attribute float aShell; varying vec3 vRest; varying float vShell;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `vRest = position; vShell = aExtra > 0.0015 ? aShell : 2.0;
        // Hair leaves the skin along the normal, then lies back and down under its own weight
        vec3 transformed = position + (normal * (1.0 - 0.45 * aShell) + vec3(0.0, -0.45, -0.85) * aShell) * aExtra * aShell;`);
    shader.fragmentShader = `varying vec3 vRest; varying float vShell;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 fg = vRest / ${strand.toFixed(5)} * vec3(1.0, 1.0, 0.62);
        vec3 fc = floor(fg), ff = fract(fg) - 0.5;
        float fh = fract(sin(dot(fc, vec3(127.1, 311.7, 74.7))) * 43758.5453);
        if (vShell > 1.5 || vShell > 0.30 + 0.72 * fh || length(ff) > 0.86 - 0.50 * vShell) discard;
        diffuseColor.rgb *= (0.50 + 0.62 * vShell) * (0.84 + 0.32 * fh);`);
  };
  mat.customProgramCacheKey = () => `fur-${strand}`;
  return { geometry: g, material: mat };
}
