import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { buildPatang } from './Patang.js';

/**
 * Coins, power-ups and boxes. The pickups on the road and the pictures in the
 * menus (see IconStudio.js) are both made from these, so they always match.
 * Everything fits about one metre and is centred on the origin, facing +z.
 */
const mats = new Map();
const paint = (color, metalness = 0.05, roughness = 0.26, glow = 0.12) => {
  const key = `${color}|${metalness}|${roughness}|${glow}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive: color, emissiveIntensity: glow, envMapIntensity: 1.2 }));
  return mats.get(key);
};
const gold = () => paint(0xffc21f, 0.34, 0.2, 0.34);
const steel = () => paint(0xe8eef6, 0.75, 0.18, 0.08);

const part = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
};
const box = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cyl = (a, b, h, n = 24, ...rest) => new THREE.CylinderGeometry(a, b, h, n, ...rest);
const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);
/** A soft, rounded slab cut to a 2D outline, centred front to back. */
const puff = (draw, depth, bevel, curve = 14) => {
  const s = new THREE.Shape();
  draw(s);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 5, curveSegments: curve });
  g.translate(0, 0, -depth / 2);
  return g;
};
/** A round-ended rope through some points. */
const rope = (points, r, mat, closed = false) => {
  const g = new THREE.Group(), curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.5);
  g.add(part(new THREE.TubeGeometry(curve, points.length * 7, r, 10, closed), mat));
  if (!closed) for (const p of [points[0], points[points.length - 1]]) g.add(part(new THREE.SphereGeometry(r, 12, 10), mat, p.x, p.y, p.z));
  return g;
};
const starOutline = (R, r) => (s) => { for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r : R; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } };
const kiteOutline = (r) => (s) => { s.moveTo(0, r); s.lineTo(r * 0.86, 0); s.lineTo(0, -r); s.lineTo(-r * 0.86, 0); s.closePath(); };

/** Truck-art panel: a big flower in a frame of chevrons. */
const panels = new Map();
function panel(base, leaf, petal, w = 2) {
  const key = `${base}${w}`;
  if (panels.has(key)) return panels.get(key);
  const H = 256, W = H * w, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  for (let i = 0; i < W / 16; i++) for (const y of [0, H - 26]) {
    x.fillStyle = ['#ffd23f', '#ffffff', petal, leaf][i % 4];
    x.beginPath(); x.moveTo(i * 16, y + 26); x.lineTo(i * 16 + 8, y); x.lineTo(i * 16 + 16, y + 26); x.fill();
  }
  x.strokeStyle = '#ffd23f'; x.lineWidth = 7;
  x.strokeRect(12, 34, W - 24, H - 68);
  const petals = (px, py, n, len, fat, col) => { x.fillStyle = col; for (let i = 0; i < n; i++) { x.save(); x.translate(px, py); x.rotate(i * 2 * Math.PI / n); x.beginPath(); x.ellipse(len * 0.58, 0, len * 0.46, fat, 0, 0, 7); x.fill(); x.restore(); } };
  const flower = (px, py, r) => {
    petals(px, py, 8, r * 1.45, r * 0.2, leaf);
    petals(px, py, 10, r, r * 0.26, petal);
    petals(px, py, 10, r * 0.66, r * 0.15, '#fff6dc');
    for (const [q, col] of [[0.3, '#ffd23f'], [0.15, petal]]) { x.fillStyle = col; x.beginPath(); x.arc(px, py, r * q, 0, 7); x.fill(); }
  };
  for (let i = 0; i < w; i++) flower(H * (i + 0.5), H / 2, 62);
  for (let i = 1; i < w; i++) flower(H * i, H / 2, 24);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.34, metalness: 0.08, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.16 });
  panels.set(key, m);
  return m;
}

const BUILD = {
  coin(g) {
    // A kite is stamped on both faces
    g.add(part(cyl(0.42, 0.42, 0.11, 40), gold(), 0, 0, 0, Math.PI / 2), part(new THREE.TorusGeometry(0.42, 0.075, 14, 44), paint(0xffd233, 0.3, 0.18, 0.36)));
    for (const s of [1, -1]) {
      g.add(part(cyl(0.35, 0.35, 0.012, 36), paint(0xf79a0c, 0.25, 0.3, 0.3), 0, 0, s * 0.055, Math.PI / 2));
      g.add(part(puff(kiteOutline(0.21), 0.03, 0.022, 4), paint(0xffe873, 0.2, 0.2, 0.45), 0, 0.03, s * 0.07));
      g.add(rope([v(0, -0.17, s * 0.08), v(0.05, -0.23, s * 0.08), v(-0.02, -0.28, s * 0.075)], 0.016, paint(0xffe873, 0.2, 0.2, 0.45)));
    }
  },
  magnet(g) {
    const m = (x, y0) => { x.moveTo(-0.44, y0); x.lineTo(-0.44, 0.02); x.absarc(0, 0.02, 0.44, Math.PI, 0, true); x.lineTo(0.44, y0); x.lineTo(0.17, y0); x.lineTo(0.17, 0.02); x.absarc(0, 0.02, 0.17, 0, Math.PI, false); x.lineTo(-0.17, y0); x.closePath(); };
    g.add(part(puff((s) => m(s, -0.2), 0.17, 0.05), paint(0xf5273f)));
    for (const x of [-0.305, 0.305]) g.add(part(box(0.37, 0.2, 0.28, 0.05), steel(), x, -0.36), part(box(0.38, 0.05, 0.29, 0.02), gold(), x, -0.24));
  },
  jetpack(g) {
    // Flying carpet, caught mid-ripple
    const wave = (z) => Math.sin(z * 6.2 + 0.6) * 0.085, bend = (geo) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + wave(p.getZ(i))); geo.computeVertexNormals(); return geo; };
    const rug = new THREE.Group();
    rug.add(part(bend(new THREE.BoxGeometry(0.72, 0.05, 1.06, 1, 1, 26)), getLahoreAssets().flyingCarpet));
    for (const x of [-0.38, 0.38]) rug.add(part(bend(new THREE.BoxGeometry(0.07, 0.075, 1.1, 1, 1, 26)), gold(), x));
    for (const z of [-0.55, 0.55]) {
      rug.add(part(box(0.84, 0.08, 0.07, 0.03), gold(), 0, wave(z), z));
      for (let i = 0; i < 7; i++) rug.add(part(new THREE.CapsuleGeometry(0.03, 0.1, 3, 8), paint(i % 2 ? 0xffd34d : 0xff3d7f), -0.36 + i * 0.12, wave(z) - 0.02, z + Math.sign(z) * 0.09, Math.PI / 2 - Math.sign(z) * 0.25));
    }
    // A raised gold medallion, so it still reads as a carpet when it is button-sized
    for (const [k, m, y] of [[0.24, gold(), 0.03], [0.16, paint(0x14b8a6), 0.042], [0.08, gold(), 0.054]]) {
      const d = part(puff(kiteOutline(k), 0.02, 0.012, 4), m, 0, wave(0) + y, 0, -Math.PI / 2 - 0.4);
      d.scale.y = 1.35;
      rug.add(d);
    }
    rug.rotation.set(0.95, 0.42, 0.1);
    g.add(rug);
  },
  chirag(g) {   // an oil lamp off a Lahori shelf, lit
    const brass = gold(), deep = paint(0xe08a12, 0.4, 0.25, 0.2), gem = paint(0x12b5a6, 0.1, 0.12, 0.35);
    const turn = (pts) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 36);
    g.add(part(turn([[0, -0.40], [0.22, -0.40], [0.24, -0.36], [0.09, -0.29], [0.08, -0.24], [0.24, -0.17], [0.33, -0.05], [0.31, 0.06], [0.2, 0.14], [0.15, 0.15], [0, 0.15]]), brass, -0.04));
    g.add(part(turn([[0.17, 0.14], [0.18, 0.17], [0.1, 0.24], [0.03, 0.28], [0, 0.28]]), deep, -0.04), part(new THREE.SphereGeometry(0.05, 16, 12), gem, -0.04, 0.31));
    // The spout swells out of the bowl and lifts to a lip
    const spout = new THREE.CatmullRomCurve3([v(0.16, -0.08), v(0.34, -0.06), v(0.45, 0.04), v(0.52, 0.13)]), tube = new THREE.TubeGeometry(spout, 20, 1, 14), P = tube.attributes.position, c = v(0, 0);
    for (let i = 0; i <= 20; i++) {
      spout.getPointAt(i / 20, c);
      const r = 0.15 - 0.09 * Math.sin(i / 20 * Math.PI / 2);
      for (let j = 0; j <= 14; j++) { const n = i * 15 + j; P.setXYZ(n, c.x + (P.getX(n) - c.x) * r, c.y + (P.getY(n) - c.y) * r, c.z + (P.getZ(n) - c.z) * r); }
    }
    tube.computeVertexNormals();
    g.add(part(tube, brass), part(new THREE.TorusGeometry(0.062, 0.02, 8, 20), deep, 0.52, 0.13, 0, Math.PI / 2, 0.75));
    g.add(rope([v(-0.3, 0.05), v(-0.46, 0.16), v(-0.56, 0.02), v(-0.48, -0.14), v(-0.32, -0.12)], 0.036, brass));
    for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; g.add(part(new THREE.SphereGeometry(0.034, 10, 8), i % 2 ? gem : paint(0xe5233f), -0.04 + Math.cos(a) * 0.325, -0.03, Math.sin(a) * 0.325)); }
    const flame = (k) => (s) => { s.moveTo(0, 0.3 * k); s.bezierCurveTo(0.05 * k, 0.16 * k, 0.13 * k, 0.1 * k, 0.11 * k, 0); s.bezierCurveTo(0.09 * k, -0.09 * k, -0.09 * k, -0.09 * k, -0.11 * k, 0); s.bezierCurveTo(-0.12 * k, 0.09 * k, -0.02 * k, 0.12 * k, 0, 0.3 * k); };
    [[1, 0xff5a1f, 0.05], [0.62, 0xffd84a, 0.11]].forEach(([k, col, d]) => g.add(part(puff(flame(k), d, 0.025), paint(col, 0, 0.3, 0.6), 0.54, 0.24)));
  },
  sneakers(g) {
    const teal = paint(0x12b5a6), white = paint(0xffffff, 0, 0.35, 0.1), pink = paint(0xff2f7d);
    g.add(part(puff((s) => { s.moveTo(-0.44, -0.2); s.lineTo(-0.42, 0.3); s.quadraticCurveTo(-0.28, 0.24, -0.12, 0.3); s.quadraticCurveTo(-0.04, 0.08, 0.16, 0.02); s.quadraticCurveTo(0.46, -0.03, 0.47, -0.2); s.closePath(); }, 0.2, 0.06), teal));
    g.add(part(puff((s) => { s.moveTo(-0.48, -0.36); s.lineTo(-0.47, -0.22); s.quadraticCurveTo(0, -0.16, 0.5, -0.22); s.quadraticCurveTo(0.56, -0.3, 0.46, -0.36); s.closePath(); }, 0.26, 0.05), white));
    g.add(part(box(0.98, 0.05, 0.38, 0.02), pink, 0, -0.39));
    g.add(part(puff((s) => { s.moveTo(0.2, -0.18); s.quadraticCurveTo(0.24, 0, 0.3, -0.02); s.quadraticCurveTo(0.47, -0.06, 0.47, -0.18); s.closePath(); }, 0.225, 0.062), white));
    g.add(part(box(0.4, 0.09, 0.32, 0.04), pink, -0.27, 0.32, 0, 0, 0, 0.02));
    for (let i = 0; i < 3; i++) g.add(part(new THREE.CapsuleGeometry(0.028, 0.25, 4, 8), white, -0.045 + i * 0.09, 0.21 - i * 0.075, 0, Math.PI / 2));
    // A little gold wing at each heel
    const wing = puff((s) => { s.moveTo(0.06, -0.08); s.quadraticCurveTo(-0.05, 0.02, -0.05, 0.12); s.quadraticCurveTo(-0.16, 0.14, -0.2, 0.26); s.quadraticCurveTo(-0.32, 0.27, -0.42, 0.42); s.quadraticCurveTo(0.04, 0.38, 0.14, 0.06); s.closePath(); }, 0.03, 0.025);
    for (const z of [0.2, -0.2]) g.add(part(wing, gold(), -0.22, -0.02, z, 0, z > 0 ? 0.35 : -0.35));
  },
  double(g) {
    // Fat balloon letters
    const red = paint(0xff2f5e), dark = paint(0xffc52e, 0.3, 0.2, 0.25);
    const two = rope([v(-0.02, 0.17), v(0.08, 0.31), v(0.25, 0.33), v(0.37, 0.2), v(0.3, 0.02), v(0.12, -0.16), v(0.0, -0.3), v(0.18, -0.3), v(0.41, -0.3)], 0.105, dark);
    g.add(two, rope([v(-0.44, 0.12), v(-0.18, -0.2)], 0.085, red), rope([v(-0.18, 0.12), v(-0.44, -0.2)], 0.085, red));
  },
  star(g) { g.add(part(puff(starOutline(0.46, 0.24), 0.1, 0.09, 4), paint(0xffc21a, 0.25, 0.2, 0.25)), part(puff(starOutline(0.25, 0.13), 0.29, 0.02, 4), paint(0xffe98a, 0.1, 0.25, 0.3))); },
  shield(g) {
    const crest = (k) => (s) => { s.moveTo(0, 0.46 * k); s.quadraticCurveTo(0.2 * k, 0.36 * k, 0.4 * k, 0.36 * k); s.quadraticCurveTo(0.44 * k, -0.16 * k, 0, -0.48 * k); s.quadraticCurveTo(-0.44 * k, -0.16 * k, -0.4 * k, 0.36 * k); s.quadraticCurveTo(-0.2 * k, 0.36 * k, 0, 0.46 * k); };
    g.add(part(puff(crest(1), 0.1, 0.05), gold()), part(puff(crest(0.8), 0.17, 0.035), paint(0x1f7bff)));
    for (const s of [1, -1]) g.add(part(puff(starOutline(0.2, 0.09), 0.03, 0.02, 4), paint(0xffffff, 0.1, 0.2, 0.2), 0, 0.02, s * 0.125));
  },
  boost(g) {
    const bolt = (s) => { s.moveTo(0.14, 0.5); s.lineTo(-0.32, -0.04); s.lineTo(-0.05, -0.04); s.lineTo(-0.16, -0.5); s.lineTo(0.32, 0.1); s.lineTo(0.05, 0.1); s.closePath(); };
    g.add(part(puff(bolt, 0.13, 0.05, 4), paint(0xffb100, 0.2, 0.2, 0.3)), part(puff(bolt, 0.3, 0.02, 4), paint(0xffe45c, 0.1, 0.25, 0.35)));
    g.children[1].scale.set(0.66, 0.66, 0.82);
  },
  bolt(g) {   // revive: a heart that has started beating again
    const heart = (s) => { s.moveTo(0, -0.42); s.bezierCurveTo(-0.62, -0.02, -0.5, 0.46, -0.19, 0.4); s.quadraticCurveTo(-0.06, 0.37, 0, 0.22); s.quadraticCurveTo(0.06, 0.37, 0.19, 0.4); s.bezierCurveTo(0.5, 0.46, 0.62, -0.02, 0, -0.42); };
    g.add(part(puff(heart, 0.12, 0.09, 18), paint(0xff2347)));
    for (const z of [0.17, -0.17]) g.add(rope([v(-0.4, 0.02, z * 0.8), v(-0.17, 0.02, z), v(-0.1, 0.17, z), v(0.02, -0.17, z), v(0.1, 0.08, z), v(0.17, 0.02, z), v(0.4, 0.02, z * 0.8)], 0.036, paint(0xffffff, 0, 0.3, 0.3)));
  },
  rush(g) {
    const flame = (k) => (s) => { s.moveTo(0.02 * k, 0.5 * k); s.bezierCurveTo(0.08 * k, 0.24 * k, 0.4 * k, 0.12 * k, 0.36 * k, -0.18 * k); s.bezierCurveTo(0.33 * k, -0.42 * k, 0.14 * k, -0.48 * k, 0, -0.48 * k); s.bezierCurveTo(-0.2 * k, -0.48 * k, -0.38 * k, -0.36 * k, -0.36 * k, -0.1 * k); s.quadraticCurveTo(-0.34 * k, 0.08 * k, -0.24 * k, 0.2 * k); s.quadraticCurveTo(-0.18 * k, 0.04 * k, -0.1 * k, 0.05 * k); s.bezierCurveTo(-0.14 * k, 0.24 * k, -0.08 * k, 0.4 * k, 0.02 * k, 0.5 * k); };
    [[1, 0xff3b1f, 0.1], [0.7, 0xff9a16, 0.2], [0.42, 0xffe75c, 0.29]].forEach(([k, c, d]) => g.add(part(puff(flame(k), d, 0.05), paint(c, 0, 0.3, 0.35), 0, (k - 1) * 0.42)));
  },
  patang(g) {
    const kite = buildPatang(0.43, 'rani'), wood = paint(0x9a4a1c, 0, 0.4), string = paint(0xffe27a, 0, 0.5, 0.25);
    kite.position.y = 0.12;
    const reel = new THREE.Group();
    reel.add(part(cyl(0.1, 0.1, 0.26, 18), string, 0, 0, 0, 0, 0, Math.PI / 2), part(cyl(0.028, 0.028, 0.62, 10), wood, 0, 0, 0, 0, 0, Math.PI / 2));
    for (const x of [-0.14, 0.14]) reel.add(part(cyl(0.155, 0.155, 0.045, 20), wood, x, 0, 0, 0, 0, Math.PI / 2));
    reel.position.set(0.12, -0.38, 0.12); reel.rotation.z = -0.25;
    g.add(kite, reel);
  },
  hyper(g) {
    const cut = (c) => { const m = paint(c, 0.15, 0.12, 0.3).clone(); m.flatShading = true; return m; };
    g.add(part(cyl(0.24, 0.42, 0.17, 8), cut(0xc77dff), 0, 0.22), part(new THREE.ConeGeometry(0.42, 0.56, 8), cut(0x9333ea), 0, -0.145, 0, Math.PI));
    g.add(part(new THREE.TorusGeometry(0.5, 0.035, 10, 40), gold(), 0, 0.02, 0, 1.25, 0.25));
  },
  rickshaw(g) {
    const green = paint(0x0fa958), yellow = paint(0xffc51f), pink = paint(0xff2f7d), tyre = paint(0x23202b, 0, 0.7, 0), glass = paint(0xaee6ff, 0.2, 0.08, 0.2);
    g.add(part(box(0.62, 0.3, 0.92, 0.1), green, 0, -0.13), part(box(0.42, 0.34, 0.3, 0.12), green, 0, -0.06, 0.42), part(box(0.64, 0.07, 0.78, 0.03), pink, 0, -0.07, -0.06));
    g.add(part(box(0.66, 0.14, 0.86, 0.07), yellow, 0, 0.4, -0.08), part(box(0.54, 0.05, 0.72, 0.02), pink, 0, 0.47, -0.08), part(box(0.6, 0.34, 0.07, 0.03), yellow, 0, 0.17, -0.45));
    for (const x of [-0.27, 0.27]) g.add(part(cyl(0.028, 0.028, 0.42, 10), yellow, x, 0.2, 0.28, 0.12));
    g.add(part(box(0.5, 0.3, 0.03, 0.012), glass, 0, 0.2, 0.31, 0.12), part(box(0.42, 0.2, 0.2, 0.05), paint(0x7a2140, 0, 0.5), 0, 0.03, -0.26));
    g.add(part(new THREE.SphereGeometry(0.085, 16, 12), paint(0xfff4c2, 0, 0.2, 0.7), 0, 0, 0.56), part(new THREE.TorusGeometry(0.085, 0.022, 8, 20), steel(), 0, 0, 0.575));
    for (const [x, z] of [[0, 0.44], [-0.32, -0.28], [0.32, -0.28]]) g.add(part(cyl(0.15, 0.15, 0.1, 22), tyre, x, -0.3, z, 0, 0, Math.PI / 2), part(cyl(0.075, 0.075, 0.115, 16), steel(), x, -0.3, z, 0, 0, Math.PI / 2));
    for (let i = 0; i < 6; i++) g.add(part(new THREE.SphereGeometry(0.03, 8, 6), i % 2 ? pink : steel(), -0.275 + i * 0.11, 0.335, 0.36));
  },
  cycle(g) {
    const red = paint(0xf5273f), tyre = paint(0x23202b, 0, 0.7, 0), dark = paint(0x5a2a12, 0, 0.5, 0.05);
    for (const x of [-0.31, 0.31]) {
      g.add(part(new THREE.TorusGeometry(0.21, 0.05, 12, 30), tyre, x, -0.17), part(new THREE.TorusGeometry(0.165, 0.014, 8, 26), steel(), x, -0.17), part(cyl(0.045, 0.045, 0.11, 12), gold(), x, -0.17, 0, Math.PI / 2));
      for (let i = 0; i < 4; i++) g.add(part(cyl(0.008, 0.008, 0.33, 5), steel(), x, -0.17, 0, 0, 0, i * Math.PI / 4));
    }
    const tube = (a, b, r = 0.036, m = red) => g.add(rope([v(...a), v(...b)], r, m));
    tube([-0.31, -0.17], [-0.04, -0.17]); tube([-0.31, -0.17], [-0.14, 0.13]); tube([-0.04, -0.17], [-0.16, 0.19]); tube([-0.04, -0.17], [0.22, 0.12]); tube([-0.14, 0.13], [0.21, 0.15]);
    tube([0.31, -0.17], [0.19, 0.27], 0.034, steel()); tube([0.18, 0.28, -0.16], [0.18, 0.28, 0.16], 0.032, dark); tube([0.18, 0.28], [0.27, 0.3], 0.028, steel());
    g.add(part(box(0.24, 0.07, 0.14, 0.035), dark, -0.18, 0.22), part(cyl(0.075, 0.075, 0.04, 18), gold(), -0.04, -0.17, 0.05, Math.PI / 2), part(new THREE.SphereGeometry(0.055, 14, 10), paint(0xfff4c2, 0, 0.2, 0.7), 0.29, 0.2));
  },
  skip(g) {
    g.add(part(box(0.7, 0.92, 0.1, 0.07), paint(0x8b3f1a, 0, 0.4)), part(box(0.56, 0.72, 0.04, 0.02), paint(0xfff6df, 0, 0.5, 0.2), 0, -0.04, 0.06), part(box(0.3, 0.14, 0.12, 0.05), gold(), 0, 0.42, 0.05));
    g.add(rope([v(-0.17, -0.05, 0.12), v(-0.04, -0.2, 0.12), v(0.22, 0.16, 0.12)], 0.062, paint(0x18b56a)));
  },
  trophy(g) {
    g.add(part(new THREE.LatheGeometry([[0, -0.1], [0.08, -0.1], [0.2, 0], [0.3, 0.2], [0.33, 0.44], [0.36, 0.46], [0.36, 0.5], [0.3, 0.5], [0.26, 0.3], [0, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)), 36), gold()));
    g.add(part(cyl(0.045, 0.09, 0.2, 18), gold(), 0, -0.18), part(cyl(0.2, 0.24, 0.1, 26), gold(), 0, -0.29), part(box(0.5, 0.14, 0.4, 0.04), paint(0x7a2140, 0, 0.35), 0, -0.41));
    for (const s of [-1, 1]) g.add(part(new THREE.TorusGeometry(0.14, 0.036, 10, 24), gold(), s * 0.36, 0.24));
    g.add(part(puff(starOutline(0.13, 0.06), 0.03, 0.02, 4), paint(0xffffff, 0.1, 0.2, 0.3), 0, 0.26, 0.31, -0.12));
  },
  map(g) {
    const land = paint(0x55c25a, 0, 0.5), sand = paint(0xffe3a3, 0, 0.5);
    [-1, 0, 1].forEach((i) => g.add(part(box(0.34, 0.66, 0.05, 0.02), i ? land : sand, i * 0.3, -0.12 + (i ? 0 : 0.02), 0, 0, i ? 0.42 : -0.42)));
    g.add(rope([v(-0.38, -0.3, 0.08), v(-0.2, -0.12, 0.1), v(0.02, -0.24, 0.1), v(0.16, -0.04, 0.12)], 0.024, paint(0xffffff, 0, 0.4, 0.3)));
    const pin = part(new THREE.LatheGeometry([[0, -0.3], [0.05, -0.2], [0.18, 0], [0.2, 0.1], [0.14, 0.23], [0, 0.28]].map(([a, b]) => new THREE.Vector2(a, b)), 28), paint(0xf5273f), 0.16, 0.24, 0.14);
    g.add(pin, part(new THREE.SphereGeometry(0.085, 16, 12), paint(0xffffff, 0, 0.3, 0.2), 0.16, 0.34, 0.27));
  },
  cap(g) {   // the patrol officer's beret
    const felt = paint(0xb3263f, 0, 0.7, 0.16), top = new THREE.SphereGeometry(0.42, 32, 18);
    top.scale(1.08, 0.4, 1);
    g.add(part(top, felt, 0.05, 0.08, 0, 0.1, 0, -0.2), part(cyl(0.31, 0.31, 0.13, 32), paint(0x17131f, 0.05, 0.4, 0), 0, -0.1));
    g.add(part(puff(starOutline(0.17, 0.085), 0.03, 0.02, 4), gold(), -0.1, -0.03, 0.33, -0.1, -0.3));
  },
  scroll(g) {
    const paper = paint(0xffe9b8, 0, 0.5, 0.15), ink = paint(0xa04a22, 0, 0.6, 0);
    g.add(part(box(0.56, 0.74, 0.05, 0.02), paper));
    for (const y of [-0.38, 0.38]) { g.add(part(cyl(0.085, 0.085, 0.62, 20), paint(0xf6cf86, 0, 0.5), 0, y, 0.03, 0, 0, Math.PI / 2)); for (const x of [-0.35, 0.35]) g.add(part(new THREE.SphereGeometry(0.085, 14, 12), paint(0xc3122f), x, y, 0.03)); }
    for (let i = 0; i < 4; i++) g.add(part(box(i === 3 ? 0.24 : 0.4, 0.045, 0.02, 0.009), ink, i === 3 ? -0.08 : 0, 0.18 - i * 0.12, 0.035));
  }
};

/** Lahori painted trunk. `userData.lid` swings open. */
function trunk(g, { base, lid, leaf, petal }) {
  const brass = gold(), side = panel(base, leaf, petal, 2), end = panel(base, leaf, petal, 1), dark = paint(0x3a1024, 0, 0.5, 0);
  const body = part(new THREE.BoxGeometry(0.96, 0.46, 0.66), [end, end, dark, dark, side, side], 0, -0.2);
  g.add(body);
  for (const x of [-0.47, 0.47]) for (const z of [-0.32, 0.32]) g.add(part(box(0.1, 0.5, 0.1, 0.03), brass, x, -0.2, z));
  for (const y of [-0.43, 0.02]) g.add(part(box(1.02, 0.07, 0.72, 0.03), brass, 0, y));
  const top = new THREE.Group();
  top.position.set(0, 0.06, -0.33);   // the hinge
  const barrel = cyl(0.35, 0.35, 0.96, 28, 1, false, 0, Math.PI);
  barrel.rotateZ(Math.PI / 2); barrel.scale(1, 0.82, 0.95);
  const skin = panel(lid, leaf, petal, 3);
  top.add(part(barrel, [skin, end, end], 0, 0, 0.33));
  const strap = new THREE.TorusGeometry(0.355, 0.032, 8, 26, Math.PI);
  strap.rotateY(Math.PI / 2); strap.scale(2.1, 0.82, 0.95);
  for (const x of [-0.45, -0.2, 0.2, 0.45]) top.add(part(strap, brass, x, 0, 0.33));
  top.add(part(box(1.02, 0.07, 0.72, 0.03), brass, 0, 0.01, 0.33));
  // Padlock, with the question everybody asks
  const lock = new THREE.Group();
  lock.add(part(box(0.27, 0.27, 0.09, 0.05), brass), part(new THREE.TorusGeometry(0.075, 0.026, 8, 18, Math.PI), steel(), 0, 0.13));
  lock.add(rope([v(-0.055, 0.045, 0.055), v(0, 0.085, 0.055), v(0.055, 0.045, 0.055), v(0.0, -0.01, 0.055), v(0, -0.035, 0.055)], 0.019, dark), part(new THREE.SphereGeometry(0.022, 10, 8), dark, 0, -0.085, 0.055));
  lock.position.set(0, -0.05, 0.72);
  top.add(lock);
  g.add(top);
  // Seen once the lid is up
  const loot = new THREE.Group();
  for (let i = 0; i < 26; i++) {
    const c = part(cyl(0.085, 0.085, 0.028, 18), i % 3 ? gold() : paint(0xffe873, 0.2, 0.2, 0.45), ((i * 0.37) % 0.78) - 0.39, 0.06 + (i % 5) * 0.028, ((i * 0.23) % 0.46) - 0.23, 0.5 + (i % 4) * 0.3, i, 0.4);
    loot.add(c);
  }
  loot.visible = false;
  g.add(loot);
  g.userData.lid = top;
  g.userData.loot = loot;
}
BUILD.boxtruck = (g) => trunk(g, { base: '#0b8f8a', lid: '#e11d74', leaf: '#8ce04a', petal: '#ff3d6e' });
BUILD.boxroyal = (g) => {
  trunk(g, { base: '#5b21b6', lid: '#3b0f8c', leaf: '#22d3ee', petal: '#ffb81f' });
  // Crown on top
  const crown = new THREE.Group();
  crown.add(part(cyl(0.17, 0.15, 0.1, 24, 1, true), gold()), part(new THREE.TorusGeometry(0.16, 0.024, 8, 26), gold(), 0, -0.05, 0, Math.PI / 2));
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; crown.add(part(new THREE.ConeGeometry(0.055, 0.15, 10), gold(), Math.sin(a) * 0.155, 0.1, Math.cos(a) * 0.155), part(new THREE.SphereGeometry(0.03, 10, 8), paint(i % 2 ? 0xff2347 : 0x22d3ee), Math.sin(a) * 0.17, 0.19, Math.cos(a) * 0.17)); }
  crown.position.set(0, 0.36, 0.33);
  g.userData.lid.add(crown);
};

export const GOODIES = Object.keys(BUILD);

export function buildGoody(kind) {
  const g = new THREE.Group();
  BUILD[kind](g);
  return g;
}
