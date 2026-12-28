import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE_X, ROW_SPACING } from '../core/Config.js';
import { CENTRE } from '../game/turns.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { buildKerb } from './StreetKit.js';

const EDGE = LANE_X[2] + 2.3, OPEN = 6, WALL = 8.1;   // kerb prop, half the gap left for a side road, building line

const block = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const mesh = (geos, mat) => {
  const m = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(geos), mat);
  m.receiveShadow = true;
  return m;
};

/** The pavement of a junction on the side the other road leaves: broken where it crosses. */
export function buildSplitKerb(M) {
  const g = new THREE.Group();
  for (const [length, z] of [[CENTRE - OPEN, 0], [CENTRE - OPEN, CENTRE + OPEN]]) {
    const k = buildKerb(M, { length });
    k.position.set(-1.05, 0, z);
    g.add(k);
  }
  return g;
}

let mats = null;
function materials() {
  if (mats) return mats;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#ffc629'; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = '#14202e'; x.lineWidth = 26;
  for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(96 + i * 122, 12); x.lineTo(44 + i * 122, 64); x.lineTo(96 + i * 122, 116); x.stroke(); }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return (mats = {
    board: new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.5 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xd9b98c, roughness: 0.85 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x9f3c2d, roughness: 0.75 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })
  });
}

/**
 * The mouth of a side road, from the crossing to where its own first segment starts.
 * Stands at the crossing. `dir` 1 opens to the left of the screen, -1 to the right.
 */
export function buildCorner(dir) {
  const g = new THREE.Group(), mouth = new THREE.Group(), { road, sidewalk } = getLahoreAssets(), m = materials();
  mouth.rotation.y = dir * Math.PI / 2;   // built with the side road running away along +Z
  const from = LANE_X[2] + 1.15, rows = 3, long = (CENTRE - from) / rows, tiles = [], pads = [], walls = [], trims = [];
  for (const x of LANE_X) for (let i = 0; i < rows; i++) {
    tiles.push(new THREE.BoxGeometry(2.34, 0.3, ROW_SPACING + 0.02).scale(1, 1, long / ROW_SPACING).translate(x, -0.163, from + (i + 0.5) * long));
  }
  for (const s of [-1, 1]) {
    const k = buildKerb(null, { length: 15 });
    k.position.set(s * (EDGE - 1.05), 0, CENTRE - 15);
    k.scale.x = s;
    mouth.add(k);
    pads.push(block(WALL + 0.2 - 3.46, 0.24, 5.5, s * (WALL + 0.2 + 3.46) / 2, 0.096, 3.5 + 2.75));
    // A garden wall closes the gap between the corner house and the first one down the side road
    walls.push(block(0.4, 3.4, 8, s * (WALL + 0.2), 1.7, CENTRE - 4));
    trims.push(block(0.6, 0.28, 8, s * (WALL + 0.2), 3.5, CENTRE - 4), block(0.5, 0.5, 8, s * (WALL + 0.2), 0.25, CENTRE - 4));
  }
  mouth.add(mesh(tiles, road), mesh(pads, sidewalk), mesh(walls, m.wall), mesh(trims, m.trim));

  // Chevrons on the far corner, square to whoever is coming
  const board = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), m.board);
  board.position.set(dir * 6.1, 2.35, 4.6);
  board.rotation.y = Math.PI;
  if (dir < 0) board.geometry.attributes.uv.array.forEach((u, i, a) => { if (!(i % 2)) a[i] = 1 - u; });
  g.add(mouth, board, mesh([block(0.12, 2.9, 0.12, dir * 4.4, 1.45, 4.68), block(0.12, 2.9, 0.12, dir * 7.8, 1.45, 4.68)], m.trim));

  // An arrow on the road, bent the way it goes, one before the corner in each outer lane and the middle
  const bent = new THREE.Shape();
  [[-0.16, -1.5], [0.16, -1.5], [0.16, 0.35], [0.7, 0.35], [0.7, 0], [1.35, 0.55], [0.7, 1.1], [0.7, 0.75], [-0.16, 0.75]].forEach(([x, y], i) => (i ? bent.lineTo(x * dir, y) : bent.moveTo(x * dir, y)));
  const arrows = [-19, -12].map((z) => new THREE.ShapeGeometry(bent).rotateX(Math.PI / 2).scale(1, 1, 1.5).translate(0, 0.012, z));
  m.paint.side = THREE.DoubleSide;
  g.add(mesh(arrows, m.paint));
  return g;
}
