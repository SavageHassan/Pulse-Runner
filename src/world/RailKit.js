import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE_X, ROW_SPACING } from '../core/Config.js';

/**
 * Railway construction kit.
 *
 * The playable surface is a real permanent way — ballast bed, sleepers and
 * running rails — not a coloured strip. A lane is one track, so the three
 * lanes read as three parallel tracks the way a station throat does.
 *
 * Height budget, all relative to the player's running plane at y = 0:
 *   ballast top   -0.02   the bed the track sits in
 *   sleeper top   +0.06   timbers across the bed
 *   rail head     +0.16   what the courier actually runs along
 *
 * Everything static is merged: one tile is a single mesh with three material
 * groups rather than eleven objects, because a tile is spawned 24 times per
 * segment and never animates.
 */

const TILE_W = 2.3;          // one lane
const GAUGE = 1.42;          // rail centre-to-centre
const SLEEPER_SPACING = 0.75;

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Paint a geometry's vertices so many parts can share one material. */
function tint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/**
 * One material for the whole permanent way, tinted per part by vertex colour.
 *
 * The deck is the most-instanced thing in the scene — 24 tiles per segment,
 * seven segments live. Splitting it into ballast/sleeper/rail materials cost
 * three draw calls per tile, ~500 for the deck alone, and the frame-pacing
 * governor started switching post-processing off. One material is one draw
 * call per tile; the rails give up a little of their metallic sheen for it.
 */
let deckMaterial = null;
function deckMat() {
  if (!deckMaterial) {
    deckMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.62, metalness: 0.3, envMapIntensity: 0.9
    });
  }
  return deckMaterial;
}

/**
 * One lane x one obstacle row of track, merged into a single mesh.
 * Material groups: 0 ballast, 1 sleepers, 2 rails.
 */
export function buildRailTile(M) {
  const len = ROW_SPACING;
  const parts = [];

  parts.push(tint(box(TILE_W + 0.04, 0.34, len + 0.02, 0, -0.19, 0), 0x6f6b63));  // ballast

  const count = Math.round(len / SLEEPER_SPACING);
  for (let i = 0; i < count; i++) {
    const z = -len / 2 + SLEEPER_SPACING * (i + 0.5);
    parts.push(tint(box(1.94, 0.10, 0.28, 0, 0.01, z), 0x50483d));                // sleeper
  }

  for (const side of [-1, 1]) {
    const x = side * (GAUGE / 2);
    parts.push(tint(box(0.09, 0.12, len + 0.02, x, 0.10, 0), 0xc3c9cf));          // rail head
    parts.push(tint(box(0.17, 0.04, len + 0.02, x, 0.03, 0), 0x7c6657));          // foot
  }

  const geo = BufferGeometryUtils.mergeGeometries(parts, false);
  const mesh = new THREE.Mesh(geo, deckMat());
  // 168 shadow-receiving deck tiles is the single most expensive thing in the
  // scene and buys almost nothing: the ballast is dark and the courier already
  // has a contact shadow under it.
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.userData.noOutline = true;   // the deck would read as a black grid
  return mesh;
}

/** Overhead line equipment: mast, cantilever arm and the contact wire. */
export function buildCatenaryMast(M, { side = 1, height = 6.2 } = {}) {
  const g = new THREE.Group();
  const lattice = [];
  lattice.push(box(0.16, height, 0.16, 0, height / 2, 0));
  for (let i = 1; i < 5; i++) {                      // lattice cross-bracing
    lattice.push(box(0.1, 0.07, 0.26, 0, (height / 5) * i, 0));
  }
  lattice.push(box(0.46, 0.14, 0.46, 0, 0.07, 0));   // base plate
  const mast = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(lattice, false), M.metal);
  mast.castShadow = true;
  g.add(mast);

  // cantilever reaching over the tracks
  const reach = 5.6;
  const arm = new THREE.Mesh(box(reach, 0.1, 0.1, (-side * reach) / 2, height - 0.5, 0), M.metal);
  const stay = new THREE.Mesh(box(reach * 0.8, 0.06, 0.06, (-side * reach) / 2, height - 1.25, 0), M.metalDark);
  stay.rotation.z = side * 0.16;
  g.add(arm, stay);

  // Contact wires over each track, merged into one mesh: three wires plus
  // three droppers per mast was fourteen masts' worth of separate objects.
  const wires = [];
  for (const lane of LANE_X) {
    wires.push(box(0.045, 0.045, 30, lane, height - 0.62, 0));
    wires.push(box(0.035, 0.5, 0.035, lane, height - 0.9, 0));
  }
  const wireMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(wires, false), M.metalDark);
  g.add(wireMesh);
  g.userData.noOutline = true;
  return g;
}

/** Trackside colour-light signal. The lamp is animated by the caller. */
export function buildSignal(M) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(box(0.13, 3.4, 0.13, 0, 1.7, 0), M.metalDark);
  post.castShadow = true;
  const head = new THREE.Mesh(box(0.42, 1.05, 0.3, 0, 3.5, 0), M.metalDark);
  head.castShadow = true;
  g.add(post, head);

  const lamps = [];
  const colors = [M.taillight, M.headlight, M.seaGlass];
  for (let i = 0; i < 3; i++) {
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), colors[i]);
    lamp.position.set(0, 3.86 - i * 0.33, 0.16);
    g.add(lamp);
    lamps.push(lamp);
  }
  const plate = new THREE.Mesh(box(0.5, 0.2, 0.06, 0, 2.6, 0.1), M.concrete);
  g.add(plate);
  g.userData = { lamps };
  return g;
}

/**
 * A detailed train car.
 *
 * Built from a shell, a window band, doors, a roof with air-conditioning
 * units and pantograph, bogies with visible wheels, a cab end with
 * headlights, and a livery stripe. It should read as rolling stock at a
 * glance, not as a coloured box.
 */
export function buildTrainCar(M, { livery = 0, cab = true, length = 13 } = {}) {
  const g = new THREE.Group();
  const liveryMat = M.trainLivery[livery % M.trainLivery.length];
  const W = 2.05;
  const H = 2.6;
  const bodyY = 1.55;

  // ---- shell: tapered roof and a skirt, so the cross-section is not a box --
  const shell = [];
  shell.push(box(W, H * 0.62, length, 0, bodyY, 0));                 // main body
  shell.push(box(W * 0.92, H * 0.2, length - 0.1, 0, bodyY + H * 0.4, 0)); // roof shoulder
  shell.push(box(W * 0.78, H * 0.12, length - 0.3, 0, bodyY + H * 0.52, 0)); // roof crown
  const shellMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(shell, false), M.trainShell);
  shellMesh.castShadow = true;
  g.add(shellMesh);

  // ---- livery stripe -------------------------------------------------------
  const stripe = new THREE.Mesh(box(W + 0.03, 0.34, length - 0.2, 0, bodyY - 0.42, 0), liveryMat);
  const belt = new THREE.Mesh(box(W + 0.02, 0.1, length - 0.2, 0, bodyY + 0.52, 0), liveryMat);
  g.add(stripe, belt);

  // ---- window band + doors -------------------------------------------------
  const windows = [];
  const doors = [];
  const bays = Math.max(3, Math.round(length / 3.1));
  for (let i = 0; i < bays; i++) {
    const z = -length / 2 + (length / bays) * (i + 0.5);
    if (i % 3 === 1) {
      // sliding double door, inset, with a dark rubber seal down the middle
      for (const side of [-1, 1]) {
        doors.push(box(0.06, 1.72, 1.3, side * (W / 2 + 0.01), bodyY + 0.12, z));
      }
    } else {
      for (const side of [-1, 1]) {
        windows.push(box(0.05, 0.86, length / bays - 0.55, side * (W / 2 + 0.02), bodyY + 0.42, z));
      }
    }
  }
  if (windows.length) {
    const w = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(windows, false), M.trainGlass);
    g.add(w);
  }
  if (doors.length) {
    const d = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(doors, false), M.trainSkirt);
    g.add(d);
    // lit interior showing through the door glass
    const glow = new THREE.Mesh(box(W - 0.12, 1.1, length * 0.75, 0, bodyY + 0.3, 0), M.cabinLight);
    g.add(glow);
  }

  // ---- roof equipment ------------------------------------------------------
  const roof = [];
  for (let i = 0; i < 2; i++) {
    roof.push(box(1.2, 0.3, 1.9, 0, bodyY + H * 0.62, -length / 4 + (i * length) / 2));
  }
  const roofMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(roof, false), M.trainSkirt);
  g.add(roofMesh);
  // pantograph
  const pan = new THREE.Group();
  pan.position.set(0, bodyY + H * 0.6, length * 0.3);
  const armA = new THREE.Mesh(box(0.06, 0.9, 0.06), M.steel);
  armA.position.y = 0.45; armA.rotation.x = 0.5;
  const armB = new THREE.Mesh(box(0.06, 0.8, 0.06), M.steel);
  armB.position.set(0, 1.05, 0.38); armB.rotation.x = -0.6;
  const shoe = new THREE.Mesh(box(1.1, 0.07, 0.16), M.steel);
  shoe.position.set(0, 1.42, 0.6);
  pan.add(armA, armB, shoe);
  g.add(pan);

  // ---- underframe and bogies ----------------------------------------------
  const skirt = new THREE.Mesh(box(W - 0.06, 0.5, length - 0.4, 0, 0.72, 0), M.trainSkirt);
  g.add(skirt);
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const bz of [-length / 2 + 2.2, length / 2 - 2.2]) {
    const bogie = new THREE.Mesh(box(1.5, 0.42, 2.6, 0, 0.62, bz), M.trainSkirt);
    g.add(bogie);
    for (const wz of [bz - 0.85, bz + 0.85]) {
      for (const side of [-1, 1]) {
        const wheel = new THREE.Mesh(wheelGeo, M.railRust);
        wheel.position.set(side * 0.71, 0.42, wz);
        g.add(wheel);
      }
    }
  }

  // ---- cab end: raked front, screen, lights --------------------------------
  if (cab) {
    const nose = new THREE.Mesh(box(W, H * 0.55, 0.7, 0, bodyY + 0.02, -length / 2 - 0.3), liveryMat);
    nose.rotation.x = -0.1;
    nose.castShadow = true;
    const screen = new THREE.Mesh(box(W * 0.8, 0.82, 0.08, 0, bodyY + 0.42, -length / 2 - 0.62), M.trainGlass);
    screen.rotation.x = -0.14;
    g.add(nose, screen);
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(box(0.3, 0.17, 0.1, side * 0.62, bodyY - 0.5, -length / 2 - 0.62), M.headlight);
      g.add(lamp);
    }
    const marker = new THREE.Mesh(box(0.9, 0.1, 0.08, 0, bodyY - 0.78, -length / 2 - 0.6), M.taillight);
    g.add(marker);
  }

  g.userData.kind = 'train';
  return g;
}

/** Station platform edge with coping, tactile strip and a canopy column. */
export function buildPlatform(M, { length = 24, side = 1 } = {}) {
  const g = new THREE.Group();
  const deck = new THREE.Mesh(box(4.4, 1.0, length, 0, 0.5, 0), M.concrete);
  deck.receiveShadow = true;
  const coping = new THREE.Mesh(box(0.5, 0.08, length, -side * 1.95, 1.02, 0), M.concreteDark);
  const tactile = new THREE.Mesh(box(0.4, 0.03, length, -side * 1.5, 1.03, 0), M.hazLow);
  g.add(deck, coping, tactile);

  for (let i = 0; i < Math.floor(length / 6); i++) {
    const z = -length / 2 + 3 + i * 6;
    const col = new THREE.Mesh(box(0.22, 3.2, 0.22, side * 0.6, 2.6, z), M.metal);
    col.castShadow = true;
    g.add(col);
  }
  const canopy = new THREE.Mesh(box(4.6, 0.16, length, side * 0.4, 4.2, 0), M.metalDark);
  g.add(canopy);
  return g;
}

export const RAIL = { buildRailTile, buildCatenaryMast, buildSignal, buildTrainCar, buildPlatform };
