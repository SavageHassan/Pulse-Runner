import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { addOutline } from './Outline.js';
import { cosmeticById, characterMeta } from '../game/Cosmetics.js';

/**
 * The courier: an original stylized human, modelled in code.
 *
 * Built here rather than downloaded because every CC0 character pack good
 * enough for this game sits behind a click-through download, and the rigged
 * humans that *are* fetchable (three.js's Soldier/Xbot/Michelle) are Mixamo
 * assets licensed to the downloading account, not redistributable here.
 *
 * It is a segmented rig, not a skinned mesh: joints are nested Groups and the
 * limb volumes are parented to them. That is a deliberate choice, not a
 * shortcut — at phone scale, with an ink outline, segmented limbs read as
 * clean shapes, they cost no skinning per frame, and the animation is authored
 * as curves we control rather than clips we have to retarget. The honest
 * trade-off is that elbows and knees do not deform smoothly the way a skinned
 * character's would.
 *
 * Proportions: 1.63 m, head 0.29 m -> about 5.6 heads, which is the mild
 * exaggeration this genre uses. Real proportions look spindly at this camera
 * distance; cartoon proportions lose readability of the pose.
 */

// ---------------------------------------------------------------- geometry --
const rbox = (w, h, d, r = Math.min(w, h, d) * 0.3) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.49));
const sphere = (r, wSeg = 14, hSeg = 10) => new THREE.SphereGeometry(r, wSeg, hSeg);
const capsule = (r, len) => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 4, 10);

function at(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, scale = null) {
  const g = geo.clone();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

/**
 * Normalise a geometry so it can be merged with any other.
 *
 * RoundedBoxGeometry is non-indexed while spheres, capsules and cylinders are
 * indexed, and mergeGeometries refuses a mix — it returns null, and building a
 * Mesh from null throws before the game can start. Dropping the index and
 * keeping only position/normal/uv makes every part compatible.
 */
function normalise(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  return g;
}

/** Merge a list of geometries into one mesh — keeps the draw-call count sane. */
function meshOf(parts, material, { cast = true } = {}) {
  const prepared = parts.map(normalise);
  let geo = prepared.length === 1 ? prepared[0] : BufferGeometryUtils.mergeGeometries(prepared, false);
  if (!geo) {
    // Never let one bad part blank the whole character.
    console.warn('[character] merge failed; falling back to the first part');
    geo = prepared[0];
  }
  const m = new THREE.Mesh(geo, material);
  m.castShadow = cast;
  m.receiveShadow = false;
  return m;
}

export class Character3D {
  /**
   * @param {object} materials shared palette (unused for the body, kept for parity)
   * @param {string} cosmeticId which outfit palette to wear
   * @param {{ghost?:boolean}} opts
   */
  constructor(materials, cosmeticId = 'harbor-standard', { ghost = false, role = 'runner' } = {}) {
    this.M = materials;
    this.ghost = ghost;
    this.role = role;
    this.modelStyle = characterMeta(cosmeticId).modelStyle || 'rumi';
    this.isRig = true;
    this.root = new THREE.Group();
    this.phase = 0;
    this.lean = 0;
    this.state = 'idle';
    this.stateT = 0;
    this.blinkT = 2 + Math.random() * 3;
    this.blink = 0;

    const pal = role === 'warden'
      ? { jacket: 0x6d3b1e, accent: 0xf59e0b, trousers: 0xf4efe6, shoes: 0x3b2314, pack: 0x4a2511, capsule: 0xfbbf24 }
      : cosmeticById(cosmeticId);
    this._materials(pal);
    this._build();
    if (ghost) this._makeGhost();
    // The ghost stays un-outlined: an ink edge would give it a hard silhouette
    // and it must never read as solid.
    else addOutline(this.root, { ratio: 0.03 });
  }

  _materials(c) {
    const make = (color, o = {}) => this.ghost
      ? this.M.ghost
      : new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.02, ...o });

    this.mats = {
      skin: make(0xf0b891, { roughness: 0.72 }),
      skinShade: make(0xd99a74, { roughness: 0.75 }),
      hair: make(0x2b1d16, { roughness: 0.62 }),
      hoodie: make(c.jacket, { roughness: 0.78 }),
      hoodieDark: make(mul(c.jacket, 0.72), { roughness: 0.8 }),
      accent: make(c.accent, {
        roughness: 0.5,
        emissive: this.ghost ? 0x000000 : c.accent,
        emissiveIntensity: this.ghost ? 0 : 0.2
      }),
      trousers: make(c.trousers, { roughness: 0.85 }),
      trousersDark: make(mul(c.trousers, 0.8), { roughness: 0.86 }),
      shoe: make(0xf2f2f0, { roughness: 0.55 }),
      shoeSole: make(0x2a2a2e, { roughness: 0.8 }),
      pack: make(c.pack, { roughness: 0.7 }),
      capsule: this.ghost ? this.M.ghost : new THREE.MeshStandardMaterial({
        color: c.capsule, emissive: c.capsule, emissiveIntensity: 2.0, roughness: 0.25
      }),
      eyeWhite: make(0xfdfdfd, { roughness: 0.3 }),
      eyeDark: make(0x1a1420, { roughness: 0.35 })
    };
  }

  _build() {
    const M = this.mats;

    // ---- skeleton: nested joints, hips at the origin of the body ----------
    this.hips = new THREE.Group();
    this.hips.position.y = 0.88;
    this.root.add(this.hips);

    this.torso = new THREE.Group();
    this.hips.add(this.torso);

    this.chest = new THREE.Group();
    this.chest.position.y = 0.26;
    this.torso.add(this.chest);

    this.head = new THREE.Group();
    this.head.position.y = 0.26;
    this.chest.add(this.head);

    // ---- hips / pelvis -----------------------------------------------------
    this.torso.add(meshOf([at(rbox(0.33, 0.20, 0.23, 0.07), 0, 0.02)], M.trousersDark));

    // ---- hoodie body: tapers from hips to chest, with a flared hem ---------
    this.torso.add(meshOf([
      at(rbox(0.36, 0.30, 0.25, 0.09), 0, 0.17),          // lower body
      at(rbox(0.41, 0.26, 0.27, 0.10), 0, 0.37),          // chest
      at(rbox(0.43, 0.09, 0.29, 0.04), 0, 0.055)          // hem, flared below the hips
    ], M.hoodie));

    // kangaroo pocket + drawstrings + hood bundle: the details that make it
    // read as a hoodie rather than a coloured block
    this.torso.add(meshOf([
      at(rbox(0.26, 0.12, 0.06, 0.03), 0, 0.16, 0.13),    // pocket
      at(rbox(0.30, 0.05, 0.05, 0.02), 0, 0.455, 0.125)   // collar band
    ], M.hoodieDark));
    this.torso.add(meshOf([
      at(capsule(0.012, 0.10), -0.05, 0.44, 0.145),       // drawstring L
      at(capsule(0.012, 0.10), 0.05, 0.44, 0.145)         // drawstring R
    ], M.accent, { cast: false }));
    // hood, bunched behind the neck
    this.chest.add(meshOf([
      at(sphere(0.13), 0, 0.06, -0.14, 0, 0, 0, [1.25, 0.8, 0.9]),
      at(rbox(0.30, 0.10, 0.12, 0.04), 0, 0.14, -0.10)
    ], M.hoodie));

    // shoulder caps so the arms do not look socketed into a slab
    this.chest.add(meshOf([
      at(sphere(0.095), -0.205, 0.08),
      at(sphere(0.095), 0.205, 0.08)
    ], M.hoodie));

    // ---- backpack with the capsule window ---------------------------------
    this.chest.add(meshOf([at(rbox(0.26, 0.30, 0.14, 0.05), 0, 0.0, -0.19)], M.pack));
    this.chest.add(meshOf([
      at(rbox(0.28, 0.05, 0.16, 0.02), 0, -0.11, -0.19),
      at(rbox(0.07, 0.34, 0.05, 0.02), -0.13, 0.04, -0.09, 0, 0, 0.12),  // strap L
      at(rbox(0.07, 0.34, 0.05, 0.02), 0.13, 0.04, -0.09, 0, 0, -0.12)   // strap R
    ], M.accent));
    this.chest.add(meshOf([
      at(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10), 0, 0.02, -0.27, Math.PI / 2)
    ], M.capsule, { cast: false }));

    // ---- neck --------------------------------------------------------------
    this.chest.add(meshOf([at(new THREE.CylinderGeometry(0.052, 0.058, 0.09, 10), 0, 0.17)], M.skinShade));

    this._buildHead();
    this._buildArms();
    this._buildLegs();
    this._buildLahoreDetails();

    if (!this.ghost) {
      this.blob = new THREE.Mesh(
        new THREE.CircleGeometry(0.34, 20),
        new THREE.MeshBasicMaterial({ color: 0x120c06, transparent: true, opacity: 0.32, depthWrite: false })
      );
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.position.y = 0.02;
      this.root.add(this.blob);
    }
  }

  /**
   * The face.
   *
   * Seen from behind for most of the run, so the back of the head and the hair
   * silhouette do the heavy lifting; the face matters on the menu and the
   * results screen, where the camera comes round.
   */
  _buildLahoreDetails() {
    const M = this.mats;

    // Iconic Golden Basant Kite (Shahi Gudda) tucked on Rumi's back!
    if (this.role === 'runner' && !this.ghost) {
      const kiteG = new THREE.Group();
      const kiteMat = new THREE.MeshStandardMaterial({
        color: 0xffd23f, emissive: 0xff9f1c, emissiveIntensity: 0.45, roughness: 0.25, side: THREE.DoubleSide
      });
      const diamond = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.03), kiteMat);
      diamond.rotation.z = Math.PI / 4;
      const tail1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.02), new THREE.MeshStandardMaterial({ color: 0xff3b6b, roughness: 0.4 }));
      tail1.position.set(-0.07, -0.34, -0.02); tail1.rotation.z = 0.22;
      const tail2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.02), new THREE.MeshStandardMaterial({ color: 0x00d2ff, roughness: 0.4 }));
      tail2.position.set(0.07, -0.32, -0.02); tail2.rotation.z = -0.22;
      kiteG.add(diamond, tail1, tail2);
      kiteG.position.set(0.0, 0.46, -0.22);
      kiteG.rotation.x = -0.18;
      this.torso.add(kiteG);
      this.shahiKite = kiteG;
    }

    if (this.role === 'warden') {
      // Lahore Traffic Warden peaked cap with gold badge + dark mustache + traffic baton!
      this.head.add(meshOf([
        at(rbox(0.30, 0.08, 0.30, 0.03), 0, 0.145, 0),
        at(rbox(0.24, 0.03, 0.14, 0.01), 0, 0.115, 0.14)
      ], M.trousers));
      this.head.add(meshOf([
        at(rbox(0.08, 0.05, 0.03, 0.01), 0, 0.145, 0.155)
      ], M.accent, { cast: false }));
      // Thick expressive mustache
      this.head.add(meshOf([
        at(rbox(0.11, 0.025, 0.03, 0.01), 0, -0.048, 0.128)
      ], M.hair, { cast: false }));
      // Yellow-and-black baton in right hand
      if (this.armR && this.armR.fore) {
        const baton = meshOf([
          at(capsule(0.026, 0.38), 0, -0.30, 0.14, Math.PI / 3)
        ], M.accent);
        this.armR.fore.add(baton);
      }
      this.root.scale.set(1.12, 1.08, 1.12);
    } else if (!this.ghost) {
      this.charProps = new THREE.Group();
      this.head.add(this.charProps);
      this._buildCharacterStyle(this.modelStyle);

      // Animated trailing scarf / dupatta anchored to shoulders
      this.scarf = new THREE.Group();
      this.scarf.position.set(0.06, 0.13, -0.15);
      this.scarf.add(meshOf([
        at(rbox(0.16, 0.035, 0.48, 0.015), 0, -0.04, -0.22, -0.18),
        at(rbox(0.13, 0.028, 0.36, 0.012), 0.03, -0.12, -0.52, -0.28)
      ], M.accent, { cast: false }));
      this.chest.add(this.scarf);

      // ---- Active Power-Up 3D Gear attached directly to the runner ----
      // 1) Jetpack twin thrusters + glowing flames
      this.jetpackGear = new THREE.Group();
      const jpMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.55, roughness: 0.3 });
      const jpGold = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0xffa800, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.25 });
      const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9f1c });
      for (const sx of [-0.14, 0.14]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.44, 10), jpMat);
        tank.position.set(sx, 0.02, -0.26);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), jpGold);
        cap.position.set(sx, 0.24, -0.26);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.42, 8), flameMat);
        flame.rotation.x = Math.PI;
        flame.position.set(sx, -0.36, -0.26);
        this.jetpackGear.add(tank, cap, flame);
      }
      this.jetpackGear.visible = false;
      this.chest.add(this.jetpackGear);

      // 2) Street Shield glowing energy bubble
      this.shieldBubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, depthWrite: false, wireframe: false })
      );
      this.shieldBubble.position.set(0, 0.95, 0);
      this.shieldBubble.visible = false;
      this.root.add(this.shieldBubble);

      // 3) Rickshaw Rush Turbo Auto-Rickshaw mount around the runner!
      this.rickshawGear = new THREE.Group();
      const rkGreen = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.35, metalness: 0.2 });
      const rkGold = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xffb800, emissiveIntensity: 0.7, roughness: 0.3 });
      const rkHull = new THREE.Mesh(rbox(1.15, 0.52, 1.55, 0.12), rkGreen);
      rkHull.position.set(0, 0.42, 0.08);
      const rkTrim = new THREE.Mesh(rbox(1.22, 0.14, 1.62, 0.05), rkGold);
      rkTrim.position.set(0, 0.56, 0.08);
      const rkHead = new THREE.Mesh(sphere(0.14, 8), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
      rkHead.position.set(0, 0.48, 0.88);
      this.rickshawGear.add(rkHull, rkTrim, rkHead);
      this.rickshawGear.visible = false;
      this.root.add(this.rickshawGear);
    }
  }

  _buildCharacterStyle(style) {
    if (!this.charProps) return;
    this.charProps.clear();
    const M = this.mats;
    if (style === 'zara') {
      // Zara: vibrant headband + high flowing ponytail!
      this.charProps.add(meshOf([
        at(rbox(0.28, 0.05, 0.28, 0.02), 0, 0.09, 0),
        at(sphere(0.085, 10), 0, 0.09, -0.17),
        at(capsule(0.055, 0.24), 0, -0.04, -0.22, 0.32)
      ], M.accent));
    } else if (style === 'bilal') {
      // Bilal: sleek visor cap + cool dark shades!
      this.charProps.add(meshOf([
        at(rbox(0.27, 0.07, 0.27, 0.03), 0, 0.13, 0.01),
        at(rbox(0.22, 0.025, 0.13, 0.01), 0, 0.105, 0.15)
      ], M.accent));
      this.charProps.add(meshOf([
        at(rbox(0.21, 0.055, 0.05, 0.02), 0, 0.018, 0.132)
      ], M.eyeDark, { cast: false }));
    } else {
      // Rumi: iconic backwards graffiti street cap!
      this.charProps.add(meshOf([
        at(rbox(0.27, 0.07, 0.27, 0.03), 0, 0.135, -0.01),
        at(rbox(0.20, 0.025, 0.13, 0.01), 0, 0.11, -0.15)
      ], M.accent));
    }
  }

  setPowerGear({ jetpack = false, shield = false, rickshaw = false, rush = false } = {}) {
    if (this.jetpackGear) this.jetpackGear.visible = !!jetpack;
    if (this.shieldBubble) {
      this.shieldBubble.visible = !!shield || !!rush;
      this.shieldBubble.material.color.setHex(rush ? 0xfacc15 : 0x38bdf8);
    }
    if (this.rickshawGear) this.rickshawGear.visible = !!rickshaw;
  }

  _buildHead() {
    const M = this.mats;
    const h = this.head;

    // skull: a sphere squashed slightly front-to-back, plus a jaw
    h.add(meshOf([
      at(sphere(0.135, 16, 12), 0, 0.02, 0, 0, 0, 0, [1.0, 1.08, 0.96]),
      at(rbox(0.17, 0.11, 0.17, 0.05), 0, -0.08, 0.012),      // jaw
      at(rbox(0.045, 0.05, 0.03, 0.015), 0, -0.015, 0.125),   // nose
      at(sphere(0.032), -0.133, -0.005, 0, 0, 0, 0, [0.6, 1, 1]),  // ear L
      at(sphere(0.032), 0.133, -0.005, 0, 0, 0, 0, [0.6, 1, 1])    // ear R
    ], M.skin));

    // eyes: white, iris, and a lid that scales down to blink
    const eyeX = 0.055;
    this.eyes = meshOf([
      at(sphere(0.031, 12, 10), -eyeX, 0.015, 0.108, 0, 0, 0, [1, 1.05, 0.6]),
      at(sphere(0.031, 12, 10), eyeX, 0.015, 0.108, 0, 0, 0, [1, 1.05, 0.6])
    ], M.eyeWhite, { cast: false });
    h.add(this.eyes);
    h.add(meshOf([
      at(sphere(0.016, 10, 8), -eyeX, 0.012, 0.128),
      at(sphere(0.016, 10, 8), eyeX, 0.012, 0.128),
      // brows, angled slightly inward for a determined expression
      at(rbox(0.05, 0.013, 0.02, 0.005), -eyeX, 0.062, 0.122, 0, 0, 0.14),
      at(rbox(0.05, 0.013, 0.02, 0.005), eyeX, 0.062, 0.122, 0, 0, -0.14)
    ], M.eyeDark, { cast: false }));
    // mouth
    h.add(meshOf([at(rbox(0.05, 0.012, 0.02, 0.005), 0, -0.068, 0.118)], M.eyeDark, { cast: false }));

    // ---- hair: a shaped cap, a fringe and a short tuft at the back --------
    h.add(meshOf([
      at(sphere(0.142, 16, 12), 0, 0.035, -0.004, 0, 0, 0, [1.0, 1.0, 0.98]),   // cap
      at(rbox(0.23, 0.07, 0.10, 0.03), 0, 0.085, 0.095, -0.25),                 // fringe
      at(rbox(0.19, 0.10, 0.09, 0.04), 0, 0.0, -0.125),                          // back
      at(sphere(0.055), 0, 0.045, -0.165, 0, 0, 0, [1.1, 0.9, 1.0])              // tuft
    ], M.hair));
  }

  _buildArms() {
    const M = this.mats;
    const mk = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.205, 0.08, 0);
      this.chest.add(shoulder);

      // upper arm in hoodie sleeve
      shoulder.add(meshOf([at(capsule(0.058, 0.14), 0, -0.11)], M.hoodie));

      const elbow = new THREE.Group();
      elbow.position.y = -0.21;
      shoulder.add(elbow);
      elbow.add(meshOf([
        at(capsule(0.05, 0.12), 0, -0.10),                       // forearm
        at(rbox(0.095, 0.045, 0.095, 0.02), 0, -0.175)           // cuff
      ], M.hoodie));

      // hand: palm plus a thumb, so it is not a ball
      elbow.add(meshOf([
        at(rbox(0.075, 0.095, 0.055, 0.025), 0, -0.235),
        at(rbox(0.03, 0.045, 0.03, 0.012), side * -0.042, -0.215, 0.012)
      ], M.skin));

      return { hip: shoulder, knee: elbow };
    };
    this.armL = mk(-1);
    this.armR = mk(1);
  }

  _buildLegs() {
    const M = this.mats;
    const mk = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.085, -0.04, 0);
      this.hips.add(hip);

      hip.add(meshOf([at(capsule(0.072, 0.19), 0, -0.14)], M.trousers));

      const knee = new THREE.Group();
      knee.position.y = -0.3;
      hip.add(knee);
      knee.add(meshOf([
        at(capsule(0.06, 0.15), 0, -0.12),                      // shin
        at(rbox(0.125, 0.05, 0.125, 0.02), 0, -0.225)           // elasticated cuff
      ], M.trousers));

      // sneaker: sole, upper, toe cap and a side stripe
      knee.add(meshOf([
        at(rbox(0.115, 0.055, 0.235, 0.025), 0, -0.275, 0.035)
      ], M.shoeSole));
      knee.add(meshOf([
        at(rbox(0.105, 0.075, 0.185, 0.03), 0, -0.235, 0.02),
        at(rbox(0.10, 0.055, 0.07, 0.025), 0, -0.25, 0.115)
      ], M.shoe));
      knee.add(meshOf([
        at(rbox(0.115, 0.018, 0.09, 0.008), 0, -0.238, 0.03)
      ], M.accent, { cast: false }));

      return { hip, knee };
    };
    this.legL = mk(-1);
    this.legR = mk(1);
  }

  _makeGhost() {
    this.root.traverse((o) => {
      if (o.isMesh) { o.material = this.M.ghost; o.castShadow = false; o.renderOrder = 2; }
    });
  }

  setCosmetic(id) {
    if (this.ghost) return;
    const c = cosmeticById(id);
    this.modelStyle = characterMeta(id).modelStyle || 'rumi';
    if (this.charProps) this._buildCharacterStyle(this.modelStyle);
    this.mats.hoodie.color.setHex(c.jacket);
    this.mats.hoodieDark.color.setHex(mul(c.jacket, 0.72));
    this.mats.accent.color.setHex(c.accent);
    this.mats.accent.emissive?.setHex(c.accent);
    this.mats.trousers.color.setHex(c.trousers);
    this.mats.trousersDark.color.setHex(mul(c.trousers, 0.8));
    this.mats.pack.color.setHex(c.pack);
    this.mats.capsule.color.setHex(c.capsule);
    this.mats.capsule.emissive?.setHex(c.capsule);
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateT = 0;
  }

  /** Same contract as every other courier implementation in the project. */
  update(dt, s = {}) {
    const mode = s.mode || 'run';
    this.setState(mode);
    this.stateT += dt;
    const speed = Math.max(0, s.speed || 0);

    const L = this.legL, R = this.legR, AL = this.armL, AR = this.armR;
    const set = (j, x) => { j.hip.rotation.x = x; };
    const reset = () => {
      L.hip.rotation.set(0, 0, 0); R.hip.rotation.set(0, 0, 0);
      L.knee.rotation.set(0, 0, 0); R.knee.rotation.set(0, 0, 0);
      AL.hip.rotation.set(0, 0, 0); AR.hip.rotation.set(0, 0, 0);
      AL.knee.rotation.set(0, 0, 0); AR.knee.rotation.set(0, 0, 0);
      this.hips.rotation.set(0, 0, 0);
      this.torso.rotation.set(0, 0, 0);
      this.chest.rotation.set(0, 0, 0);
      this.head.rotation.set(0, 0, 0);
      this.hips.position.y = 0.88;
    };

    // lean into the lane change, carried on the whole body
    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 12);
    this.root.rotation.z = -this.lean * 0.26;
    this.torso.rotation.y = this.lean * 0.2;
    this.head.rotation.y = -this.lean * 0.12;

    // blink on a timer, in every state — it is most of what makes a face
    // look alive rather than moulded
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 1; this.blinkT = 2.5 + Math.random() * 4; }
    if (this.blink > 0) {
      this.blink = Math.max(0, this.blink - dt * 9);
      this.eyes.scale.y = 1 - Math.sin(this.blink * Math.PI) * 0.92;
    }

    switch (mode) {
      case 'run': {
        reset();
        // Stride length grows with speed so cadence follows pace and the feet
        // do not skate across the ground.
        const stride = 1.45 + Math.min(1.5, speed * 0.05);
        this.phase += dt * (speed / stride) * Math.PI;
        const p = this.phase;

        set(L, Math.sin(p) * 1.0);
        set(R, Math.sin(p + Math.PI) * 1.0);
        L.knee.rotation.x = -Math.max(0, Math.sin(p - 0.85)) * 1.5;
        R.knee.rotation.x = -Math.max(0, Math.sin(p + Math.PI - 0.85)) * 1.5;

        AL.hip.rotation.x = Math.sin(p + Math.PI) * 0.78;
        AR.hip.rotation.x = Math.sin(p) * 0.78;
        AL.knee.rotation.x = -0.75 - Math.max(0, Math.sin(p)) * 0.45;
        AR.knee.rotation.x = -0.75 - Math.max(0, Math.sin(p + Math.PI)) * 0.45;
        AL.hip.rotation.z = 0.12; AR.hip.rotation.z = -0.12;

        // bob twice per stride, forward pitch with pace, counter-rotation
        this.hips.position.y = 0.88 + Math.abs(Math.sin(p)) * 0.045;
        this.torso.rotation.x = 0.17 + Math.min(0.1, speed * 0.004);
        this.chest.rotation.y = Math.sin(p) * 0.1;
        this.hips.rotation.y = -Math.sin(p) * 0.08;
        this.head.rotation.x = -this.torso.rotation.x * 0.55;
        break;
      }
      case 'air': {
        reset();
        const falling = (s.vy ?? 0) < 0;
        const k = Math.min(1, this.stateT * 4);
        set(L, 1.25 * k); set(R, 0.5 * k);
        L.knee.rotation.x = -1.7 * k; R.knee.rotation.x = -0.85 * k;
        AL.hip.rotation.x = -1.35 * k; AR.hip.rotation.x = -1.0 * k;
        AL.knee.rotation.x = -0.5; AR.knee.rotation.x = -0.35;
        this.torso.rotation.x = falling ? 0.06 : 0.3;
        this.head.rotation.x = falling ? 0.1 : -0.12;
        break;
      }
      case 'slide': {
        reset();
        // knees-forward baseball slide: hips drop and rotate back, torso stays
        // up enough that the face is still readable
        const k = Math.min(1, this.stateT * 10);
        this.hips.position.y = 0.88 - 0.46 * k;
        this.hips.rotation.x = -0.85 * k;
        this.torso.rotation.x = 0.55 * k;
        set(L, 1.5 * k); L.knee.rotation.x = -0.55 * k;
        set(R, 0.65 * k); R.knee.rotation.x = -1.45 * k;
        AL.hip.rotation.x = -1.5 * k; AR.hip.rotation.x = 0.5 * k;
        this.head.rotation.x = 0.3 * k;
        break;
      }
      case 'stumble': {
        reset();
        const w = Math.sin(this.stateT * 26) * 0.16;
        this.root.rotation.z = -this.lean * 0.26 + w;
        this.torso.rotation.x = 0.45;
        this.head.rotation.x = -0.3;
        AL.hip.rotation.x = -1.6 + w; AR.hip.rotation.x = -1.3 - w;
        AL.knee.rotation.x = -0.5; AR.knee.rotation.x = -0.5;
        this.phase += dt * 9;
        set(L, Math.sin(this.phase) * 0.6);
        set(R, Math.sin(this.phase + Math.PI) * 0.6);
        break;
      }
      case 'crash': {
        const t = Math.min(1, this.stateT * 2.6);
        this.hips.position.y = 0.88 - 0.62 * t;
        this.hips.rotation.x = -0.5 * t;
        this.torso.rotation.x = 1.0 * t;
        this.head.rotation.x = -0.55 * t;
        set(L, 1.6 * t); set(R, 0.5 * t);
        L.knee.rotation.x = -1.3 * t; R.knee.rotation.x = -0.5 * t;
        AL.hip.rotation.x = -2.1 * t; AR.hip.rotation.x = -1.5 * t;
        break;
      }
      case 'glance': {
        const dir = Math.sign(s.lean || 1) || 1;
        this.head.rotation.y = dir * 0.55 * Math.min(1, this.stateT * 5);
        this.chest.rotation.y = dir * 0.2;
        break;
      }
      case 'pose': {
        reset();
        const b = Math.sin(this.stateT * 1.9);
        this.hips.position.y = 0.88 + b * 0.012;
        this.torso.rotation.x = -0.04;
        this.chest.rotation.y = Math.sin(this.stateT * 0.6) * 0.1;
        this.head.rotation.y = Math.sin(this.stateT * 0.45) * 0.22;
        this.head.rotation.x = -0.04 + b * 0.03;
        AL.hip.rotation.x = -0.12 + b * 0.05; AR.hip.rotation.x = 0.1 - b * 0.05;
        AL.hip.rotation.z = 0.16; AR.hip.rotation.z = -0.16;
        AL.knee.rotation.x = -0.22; AR.knee.rotation.x = -0.18;
        set(L, 0.04); set(R, -0.04);
        break;
      }
      case 'idle':
      default: {
        reset();
        const b = Math.sin(this.stateT * 2.1);
        this.hips.position.y = 0.88 + b * 0.014;
        this.torso.rotation.x = 0.05;
        this.head.rotation.y = Math.sin(this.stateT * 0.5) * 0.18;
        AL.hip.rotation.z = 0.14; AR.hip.rotation.z = -0.14;
        AL.knee.rotation.x = -0.18; AR.knee.rotation.x = -0.18;
        break;
      }
    }

    if (this.scarf) {
      const wave = Math.sin(this.phase * 2.0) * 0.24;
      this.scarf.rotation.x = -0.12 + Math.abs(wave) * 0.4;
      this.scarf.rotation.y = wave * 0.7 - this.lean * 0.35;
    }
    if (this.blob) {
      const air = Math.max(0, (s.y || 0) - (s.groundY || 0));
      this.blob.position.y = 0.02 - (s.y || 0);
      this.blob.material.opacity = Math.max(0.05, 0.32 - air * 0.12);
      this.blob.scale.setScalar(Math.max(0.5, 1 - air * 0.11));
    }
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
    for (const m of Object.values(this.mats)) if (m !== this.M.ghost) m.dispose?.();
    this.blob?.material.dispose();
  }
}

function mul(hex, k) {
  const r = Math.round(((hex >> 16) & 255) * k);
  const g = Math.round(((hex >> 8) & 255) * k);
  const b = Math.round((hex & 255) * k);
  return (r << 16) | (g << 8) | b;
}
