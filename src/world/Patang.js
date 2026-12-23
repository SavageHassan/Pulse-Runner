import * as THREE from 'three';

/**
 * A Lahori patang: tissue paper bowed over two bamboo ribs, with a painted
 * border, truck-art rosette and the little paper fin at its foot.
 */
const PALETTES = {
  shahi: ['#f6b912', '#c3122f', '#0f7a5a', '#fff3cf'],
  rani: ['#e11d74', '#fbd13d', '#1d4ed8', '#fff3cf'],
  firoza: ['#0e9aa7', '#f97316', '#7c1d4f', '#fff3cf'],
  sabz: ['#2f9e44', '#facc15', '#b91c1c', '#fff3cf'],
  // Sold in the shop, each with its own painting
  raat: ['#1e1b5e', '#f472b6', '#22d3ee', '#fde68a', 'stars'],
  azaadi: ['#0b6b3a', '#ffffff', '#0b4a2a', '#ffffff', 'moon'],
  sher: ['#f97316', '#2b1208', '#2b1208', '#fff3cf', 'stripes'],
  sona: ['#d99a12', '#7f1d1d', '#7f1d1d', '#fff1b8', 'royal']
};
const skins = new Map();

function skin(name) {
  if (skins.has(name)) return skins.get(name);
  const [base, edge, deep, pale, motif] = PALETTES[name], S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  // The square's corners are the kite's points: (0,0) is the foot, (S,S) the nose
  x.fillStyle = base; x.fillRect(0, 0, S, S);
  x.strokeStyle = edge; x.lineWidth = 30; x.strokeRect(0, 0, S, S);
  x.strokeStyle = pale; x.lineWidth = 3; x.strokeRect(20, 20, S - 40, S - 40);
  const tri = (cx, cy, dx, dy, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + dx, cy); x.lineTo(cx, cy + dy); x.fill(); };
  tri(24, 24, 66, 66, deep); tri(S - 24, S - 24, -66, -66, deep);
  tri(S - 24, 24, -44, 44, edge); tri(24, S - 24, 44, -44, edge);
  const dot = (px, py, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); };
  const m = S / 2;
  const star = (px, py, r, col) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 4, q = i % 2 ? r * 0.42 : r; x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q); } x.fill(); };
  if (motif === 'stripes') {
    x.strokeStyle = deep; x.lineCap = 'round';
    for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) {   // mirrored across the kite's spine
      const c0 = m + i * 26, px = c0 + s * 62, py = c0 - s * 62;
      x.lineWidth = 11; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(c0 + s * 40 + 12, c0 - s * 40 + 12, c0 + s * 22, c0 - s * 22); x.stroke();
    }
  } else if (motif === 'royal') {
    x.strokeStyle = pale; x.lineWidth = 5;
    for (const r of [60, 74, 88]) { x.beginPath(); x.arc(m, m, r, 0, 7); x.stroke(); }
    for (let i = 0; i < 16; i++) dot(m + Math.cos(i * Math.PI / 8) * 74, m + Math.sin(i * Math.PI / 8) * 74, 7, i % 2 ? edge : '#0f7a5a');
  } else if (motif === 'stars') {
    for (let i = 0; i < 26; i++) star(38 + (i * 71) % 180, 38 + (i * 113) % 180, 4 + (i * 7) % 8, i % 3 ? pale : deep);
  }
  if (motif === 'moon') {
    dot(m, m, 58, pale); dot(m + 17, m + 17, 47, base); star(m + 26, m + 26, 22, pale);
  } else { dot(m, m, 46, pale);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    x.save(); x.translate(m, m); x.rotate(a); x.fillStyle = i % 2 ? edge : deep;
    x.beginPath(); x.ellipse(27, 0, 16, 6.5, 0, 0, 7); x.fill(); x.restore();
  }
  dot(m, m, 13, base); dot(m, m, 6, edge);
  }
  // Tissue paper is never one flat colour
  for (let i = 0; i < 900; i++) { x.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(80,30,0,.05)'; x.fillRect((i * 97) % S, (i * 57) % S, 7, 2); }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; map.flipY = false;
  const mat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.78, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.10 });
  skins.set(name, mat);
  return mat;
}

/** Changes the paper on a kite that is already built. */
export function paintPatang(kite, name) { kite.children[0].material = skin(name); }

/** A picture of the kite's paper for the shop; its nose is the bottom right corner. */
export const patangPicture = (name) => skin(name).map.image.toDataURL('image/webp', 0.85);

let bamboo = null;

/** @param {number} r half the height, metres. Faces +z, nose up, centred on the crossing of the ribs. */
export function buildPatang(r = 0.38, palette = 'shahi') {
  const g = new THREE.Group(), w = r * 0.92, N = 8, bow = (x) => -0.20 * r * (x / w) ** 2;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = i / N, v = j / N, x = (u - v) * w;
    pos.push(x, (u + v - 1) * r, bow(x)); uv.push(u, v);
    if (i < N && j < N) { const a = j * (N + 1) + i; idx.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1); }
  }
  // Paper fin at the foot
  const f = pos.length / 3;
  for (const [x, y, u, v] of [[0, -r * 0.86, 0.5, 0.02], [-r * 0.17, -r * 1.16, 0.4, 0.03], [r * 0.17, -r * 1.16, 0.6, 0.03]]) { pos.push(x, y, 0.004); uv.push(u, v); }
  idx.push(f, f + 1, f + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  bamboo ||= new THREE.MeshStandardMaterial({ color: 0xa9793f, roughness: 0.7 });
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, r * 1.98, 6), bamboo);
  spine.position.z = -0.006;
  const arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-w, 0, bow(w) - 0.006), new THREE.Vector3(0, r * 0.5, 0.2 * r), new THREE.Vector3(w, 0, bow(w) - 0.006));
  g.add(new THREE.Mesh(geo, skin(palette)), spine, new THREE.Mesh(new THREE.TubeGeometry(arc, 14, 0.004, 5), bamboo));
  g.traverse((o) => { if (o.isMesh) o.userData.noOutline = true; });
  return g;
}
