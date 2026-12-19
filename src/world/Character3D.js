import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { cosmeticById, characterMeta } from '../game/Cosmetics.js';
import { getLahoreAssets } from './LahoreTextures.js';
import {
  createCharacterRimUniforms,
  attachCharacterRimAura,
  buildMagnetFieldAura,
  buildDoubleMultiplierAura,
  buildSneakerFieldAura,
  buildJetpackFlightAura,
  buildShieldEnergyDome,
  buildBoostSpeedAura,
  buildRickshawRushAura,
  buildCycleParkourAura
} from './PowerupAuras.js';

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
      ? { jacket: 0x1b3a63, accent: 0xfacc15, trousers: 0x0f172a, shoes: 0x111827, pack: 0x0f172a, capsule: 0xfacc15 }
      : cosmeticById(cosmeticId);
    this._materials(pal);
    this._build();
    if (ghost) this._makeGhost();
    // The ghost stays un-outlined: an ink edge would give it a hard silhouette
    // and it must never read as solid.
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
    if (!this.ghost && this.role !== 'warden') {
      this._rimUniforms = createCharacterRimUniforms();
      for (const m of Object.values(this.mats)) attachCharacterRimAura(m, this._rimUniforms);
    }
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

    // ---- upper body: tailored officer uniform for Warden, street hoodie for Runners ----
    if (this.role === 'warden') {
      this.torso.add(meshOf([
        at(rbox(0.36, 0.30, 0.24, 0.07), 0, 0.17),
        at(rbox(0.42, 0.26, 0.26, 0.08), 0, 0.37)
      ], M.hoodie));
      // Shirt collar tabs & breast pockets
      this.torso.add(meshOf([
        at(rbox(0.11, 0.11, 0.035, 0.01), -0.10, 0.34, 0.135),
        at(rbox(0.11, 0.11, 0.035, 0.01), 0.10, 0.34, 0.135)
      ], M.hoodieDark));
      // shoulder caps
      this.chest.add(meshOf([
        at(sphere(0.096), -0.205, 0.08),
        at(sphere(0.096), 0.205, 0.08)
      ], M.hoodie));
    } else {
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
    }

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
      const assets = getLahoreAssets();
      const { punjabBandTex, pakBadgeTex } = assets.charDetail || {};
      const whiteCapMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.40 });
      const visorMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.18, metalness: 0.35 });
      const leatherMat = new THREE.MeshStandardMaterial({ color: 0x26150d, roughness: 0.42, metalness: 0.15 });
      const bandMat = punjabBandTex
        ? new THREE.MeshStandardMaterial({ map: punjabBandTex, roughness: 0.40, metalness: 0.08 })
        : new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35 });
      const badgeMat = pakBadgeTex
        ? new THREE.MeshStandardMaterial({ map: pakBadgeTex, roughness: 0.25, metalness: 0.60 })
        : M.accent;
      const woodBatonMat = new THREE.MeshStandardMaterial({ color: 0x5c2e14, roughness: 0.46, metalness: 0.08 });
      const saltHairMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.72 });
      const shadeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.14, metalness: 0.78 });

      // Authentic Flared Lahore Traffic Warden Peaked Cap + Checkered Band + Visor + Emblem
      const capCrownGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.002, 0.085),
        new THREE.Vector2(0.14, 0.082),
        new THREE.Vector2(0.188, 0.072),
        new THREE.Vector2(0.148, 0.012)
      ], 20);
      const capCrown = new THREE.Mesh(capCrownGeo, whiteCapMat);
      capCrown.position.set(0, 0.135, 0.005);
      capCrown.rotation.x = -0.06;

      const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.044, 20, 1, true), bandMat);
      capBand.position.set(0, 0.125, 0.005);

      const visor = new THREE.Mesh(rbox(0.24, 0.022, 0.15, 0.01), visorMat);
      visor.position.set(0, 0.105, 0.135);
      visor.rotation.x = 0.26;

      const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 14), badgeMat);
      crest.rotation.x = Math.PI / 2;
      crest.position.set(0, 0.165, 0.165);

      // Gold-rimmed Inspector Aviator Shades
      for (const sx of [-0.056, 0.056]) {
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.014, 12), shadeMat);
        lens.rotation.x = Math.PI / 2;
        lens.scale.set(1.22, 1, 0.88);
        lens.position.set(sx, 0.014, 0.134);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.004, 6, 14), M.accent);
        rim.scale.set(1.22, 0.88, 1);
        rim.position.set(sx, 0.014, 0.139);
        this.head.add(lens, rim);
      }

      // Sculpted Curved Punjabi Inspector Handlebar Mustache
      const stacheCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.082, -0.040, 0.106),
        new THREE.Vector3(-0.048, -0.056, 0.132),
        new THREE.Vector3(0, -0.046, 0.142),
        new THREE.Vector3(0.048, -0.056, 0.132),
        new THREE.Vector3(0.082, -0.040, 0.106)
      ]);
      const stache = new THREE.Mesh(new THREE.TubeGeometry(stacheCurve, 18, 0.015, 8, false), saltHairMat);
      this.head.add(capCrown, capBand, visor, crest, stache);

      // Sam Browne Cross-Belt + Duty Waist Belt + Brass Buckle + Shoulder Radio Mic + Whistle
      const crossBelt = new THREE.Mesh(rbox(0.048, 0.48, 0.27, 0.012), leatherMat);
      crossBelt.rotation.z = 0.56;
      crossBelt.position.set(0, 0.0, 0);
      const waistBelt = new THREE.Mesh(rbox(0.39, 0.064, 0.27, 0.014), leatherMat);
      waistBelt.position.set(0, -0.22, 0);
      const buckle = new THREE.Mesh(rbox(0.082, 0.068, 0.024, 0.006), M.accent);
      buckle.position.set(0, -0.22, 0.142);
      const radioMic = new THREE.Mesh(rbox(0.042, 0.062, 0.032, 0.008), visorMat);
      radioMic.position.set(-0.14, 0.11, 0.11);
      const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 12), badgeMat);
      badge.rotation.x = Math.PI / 2;
      badge.position.set(0.10, 0.06, 0.142);
      this.chest.add(crossBelt, waistBelt, buckle, radioMic, badge);

      // High-vis Lahore Traffic Police reflective chest & shoulder bands
      const hiVisMat = new THREE.MeshStandardMaterial({
        color: 0xd9f99d, emissive: 0xa3e635, emissiveIntensity: 0.42, roughness: 0.28, metalness: 0.15
      });
      const frontHiVis = new THREE.Mesh(rbox(0.39, 0.032, 0.275, 0.008), hiVisMat);
      frontHiVis.position.set(0, -0.055, 0);
      const upperHiVis = new THREE.Mesh(rbox(0.41, 0.024, 0.27, 0.006), hiVisMat);
      upperHiVis.position.set(0, 0.015, 0);
      this.chest.add(frontHiVis, upperHiVis);

      // Brass shirt buttons down center placket
      for (let bi = 0; bi < 3; bi++) {
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 10), M.accent);
        btn.rotation.x = Math.PI / 2;
        btn.position.set(0, -0.13 + bi * 0.095, 0.142);
        this.chest.add(btn);
      }

      // Utility belt pouches & radio holster
      const pouchL = new THREE.Mesh(rbox(0.075, 0.095, 0.055, 0.012), leatherMat);
      pouchL.position.set(-0.18, -0.22, 0.08);
      const pouchR = new THREE.Mesh(rbox(0.075, 0.095, 0.055, 0.012), leatherMat);
      pouchR.position.set(0.18, -0.22, 0.08);
      this.chest.add(pouchL, pouchR);

      // Flashing red/blue shoulder patrol beacon
      const beaconG = new THREE.Group();
      const bBase = new THREE.Mesh(rbox(0.088, 0.032, 0.046, 0.008), visorMat);
      const bRed = new THREE.Mesh(sphere(0.022, 8), new THREE.MeshBasicMaterial({ color: 0xff2a4b }));
      const bBlue = new THREE.Mesh(sphere(0.022, 8), new THREE.MeshBasicMaterial({ color: 0x2563eb }));
      bRed.position.set(-0.021, 0.024, 0.01);
      bBlue.position.set(0.021, 0.024, 0.01);
      beaconG.add(bBase, bRed, bBlue);
      beaconG.position.set(0.165, 0.165, 0.02);
      this.chest.add(beaconG);
      this._wardenPatrolRed = bRed;
      this._wardenPatrolBlue = bBlue;

      // Epaulets with brass rank pips
      for (const sx of [-0.155, 0.155]) {
        const ep = new THREE.Mesh(rbox(0.115, 0.026, 0.074, 0.008), M.trousers);
        ep.position.set(sx, 0.155, 0);
        const pip = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 8), M.accent);
        pip.position.set(sx, 0.172, 0);
        this.chest.add(ep, pip);
      }

      // Turned hardwood Lathi / Danda baton in right hand
      if (this.armR && this.armR.fore) {
        const baton = new THREE.Mesh(capsule(0.022, 0.44), woodBatonMat);
        baton.position.set(0, -0.26, 0.16);
        baton.rotation.x = Math.PI / 3;
        const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.055, 10), M.accent);
        ferrule.position.set(0, -0.24, 0.06);
        ferrule.rotation.x = Math.PI / 3;
        this.armR.fore.add(baton, ferrule);
      }
      // 3D Alert '!' & whistle rings over Chacha's peaked cap
      const alertG = new THREE.Group();
      alertG.position.set(0, 0.42, 0.02);
      const exclBar = new THREE.Mesh(rbox(0.06, 0.24, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
      exclBar.position.y = 0.14;
      const exclDot = new THREE.Mesh(sphere(0.04, 8), new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
      exclDot.position.y = -0.02;
      alertG.add(exclBar, exclDot);
      this._alertRings = [];
      for (let i = 0; i < 2; i++) {
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(0.24, 0.022, 8, 22),
          new THREE.MeshBasicMaterial({ color: i === 0 ? 0xfacc15 : 0xff6b00, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        r.rotation.x = Math.PI / 2;
        r.position.y = 0.08;
        alertG.add(r);
        this._alertRings.push(r);
      }
      alertG.visible = false;
      this.head.add(alertG);
      this.headAlert = alertG;

      this.root.scale.set(1.20, 1.24, 1.20);
    } else if (!this.ghost) {
      this.charProps = new THREE.Group();
      this.head.add(this.charProps);
      this.bodyProps = new THREE.Group();
      this.chest.add(this.bodyProps);
      this.hipProps = new THREE.Group();
      this.torso.add(this.hipProps);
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
      const noOut = (m) => { m.userData.noOutline = true; return m; };
      const outerFlameMat = new THREE.MeshBasicMaterial({
        color: 0xff6b00, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false
      });

      // 1) Enchanted Sheesh Mahal Flying Carpet under Rumi's feet
      this.jetpackGear = new THREE.Group();
      const assets = getLahoreAssets();
      const jpGold = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.35, metalness: 0.72, roughness: 0.24 });
      const jpRuby = new THREE.MeshStandardMaterial({ color: 0xbe123c, emissive: 0x881337, emissiveIntensity: 0.28, roughness: 0.32 });
      this._carpetStrips = [];
      this._carpetTassels = [];
      const stripGeo = rbox(0.90, 0.044, 0.28, 0.015);
      for (const sz of [-0.46, -0.23, 0, 0.23, 0.46]) {
        const st = new THREE.Mesh(stripGeo, assets.flyingCarpet);
        st.position.set(0, 0.04, sz);
        this.jetpackGear.add(st);
        this._carpetStrips.push(st);
      }
      for (const sx of [-0.46, 0.46]) {
        const rail = new THREE.Mesh(rbox(0.05, 0.046, 1.22, 0.015), jpRuby);
        rail.position.set(sx, 0.04, 0);
        this.jetpackGear.add(rail);
      }
      for (const sz of [-0.60, 0.60]) {
        const trim = new THREE.Mesh(rbox(0.96, 0.05, 0.055, 0.015), jpGold);
        trim.position.set(0, 0.04, sz);
        this.jetpackGear.add(trim);
      }
      for (const [tx, tz] of [[-0.46, -0.60], [0.46, -0.60], [-0.46, 0.60], [0.46, 0.60]]) {
        const tp = new THREE.Group();
        tp.position.set(tx, 0.03, tz);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.030, 0.15, 8), jpGold);
        cord.position.y = -0.08;
        tp.add(cord);
        this.jetpackGear.add(tp);
        this._carpetTassels.push(tp);
      }
      this.jetpackGear.visible = false;
      this.root.add(this.jetpackGear);
      this._jetpackAura = buildJetpackFlightAura();
      this.root.add(this._jetpackAura.group);

      // 2) Street Shield Fresnel Protective Dome + Orbital Rings
      this._shieldAura = buildShieldEnergyDome();
      this.shieldBubble = this._shieldAura.group;
      this.root.add(this.shieldBubble);

      // 3) Dual Rideable Auto-Rickshaws (Truck-Art Tuk-Tuk + Vintage Old 3-Wheeler)
      this.rickshawGear = new THREE.Group();
      const rkLahore = new THREE.Group();
      const rkGreen = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.28, metalness: 0.35 });
      const rkGold = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.22, roughness: 0.25, metalness: 0.4 });
      const rkMag = new THREE.MeshStandardMaterial({ color: 0xec4899, emissive: 0xdb2777, emissiveIntensity: 0.22, roughness: 0.3 });
      const rkSeat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.65 });
      const rkTire = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78 });
      const rkChrome = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.2, metalness: 0.8 });
      const rkGlass = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.1, transparent: true, opacity: 0.46 });
      const rkDeck = new THREE.Mesh(rbox(1.00, 0.14, 1.48, 0.045), rkGreen);
      rkDeck.position.set(0, 0.19, -0.02);
      const rkNose = new THREE.Mesh(rbox(0.60, 0.50, 0.48, 0.08), rkGreen);
      rkNose.position.set(0, 0.40, 0.58); rkNose.rotation.x = 0.14;
      const rkCowl = new THREE.Mesh(rbox(0.64, 0.12, 0.50, 0.04), rkGold);
      rkCowl.position.set(0, 0.56, 0.54);
      const rkShield = noOut(new THREE.Mesh(rbox(0.64, 0.42, 0.035, 0.015), rkGlass));
      rkShield.position.set(0, 0.90, 0.48); rkShield.rotation.x = -0.18;
      const rkBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.54, 8), rkChrome);
      rkBar.rotation.z = Math.PI / 2; rkBar.position.set(0, 0.78, 0.34);
      const rkCush = new THREE.Mesh(rbox(0.62, 0.11, 0.38, 0.04), rkSeat);
      rkCush.position.set(0, 0.34, -0.10);
      const rkBack = new THREE.Mesh(rbox(0.60, 0.28, 0.10, 0.03), rkSeat);
      rkBack.position.set(0, 0.48, -0.32);
      const rkHead = noOut(new THREE.Mesh(sphere(0.105, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff3b0 })));
      rkHead.position.set(0, 0.42, 0.84);
      for (const sx of [-0.48, 0.48]) {
        const sp = new THREE.Mesh(rbox(0.08, 0.24, 1.02, 0.03), rkMag); sp.position.set(sx, 0.30, -0.12);
        const gr = new THREE.Mesh(rbox(0.10, 0.06, 1.10, 0.02), rkGold); gr.position.set(sx, 0.42, -0.12);
        const pF = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.12, 8), rkChrome); pF.position.set(sx * 0.88, 1.00, 0.40); pF.rotation.x = -0.12;
        const pB = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.10, 8), rkChrome); pB.position.set(sx * 0.92, 0.99, -0.56);
        rkLahore.add(sp, gr, pF, pB);
      }
      const canopy = new THREE.Mesh(rbox(0.92, 0.08, 1.08, 0.035), rkGold);
      canopy.position.set(0, 1.59, -0.10);
      const canopyRim = new THREE.Mesh(rbox(0.98, 0.07, 1.14, 0.02), rkGreen); canopyRim.position.set(0, 1.54, -0.10);
      const tajR = new THREE.Mesh(rbox(0.68, 0.14, 0.06, 0.02), rkMag); tajR.position.set(0, 1.66, -0.64);
      rkLahore.add(rkDeck, rkNose, rkCowl, rkShield, rkBar, rkCush, rkBack, rkHead, canopy, canopyRim, tajR);
      this._rickWheels = [];
      for (const [wx, wy, wz] of [[0, 0.15, 0.62], [-0.48, 0.15, -0.46], [0.48, 0.15, -0.46]]) {
        const wg = new THREE.Group();
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.10, 12), rkTire); tire.rotation.z = Math.PI / 2;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 8), rkChrome); rim.rotation.z = Math.PI / 2;
        wg.add(tire, rim); wg.position.set(wx, wy, wz);
        rkLahore.add(wg); this._rickWheels.push(wg);
      }

      const rkVintage = new THREE.Group();
      const vinBlack = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.35, metalness: 0.25 });
      const vinYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32 });
      const vinCanvas = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85 });
      const vDeck = new THREE.Mesh(rbox(0.96, 0.14, 1.46, 0.045), vinBlack); vDeck.position.set(0, 0.19, -0.02);
      const vNose = new THREE.Mesh(rbox(0.56, 0.52, 0.46, 0.10), vinBlack); vNose.position.set(0, 0.42, 0.56);
      const vLamp = noOut(new THREE.Mesh(sphere(0.095, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }))); vLamp.position.set(0, 0.50, 0.82);
      const vBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.54, 8), rkChrome); vBar.rotation.z = Math.PI / 2; vBar.position.set(0, 0.78, 0.34);
      const vRoof = new THREE.Mesh(rbox(0.92, 0.09, 1.08, 0.04), vinCanvas);
      vRoof.position.set(0, 1.59, -0.10);
      for (const sx of [-0.46, 0.46]) {
        const sp = new THREE.Mesh(rbox(0.08, 0.28, 1.00, 0.03), vinYellow); sp.position.set(sx, 0.32, -0.12);
        const pF = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 1.12, 8), rkChrome); pF.position.set(sx * 0.88, 1.00, 0.40); pF.rotation.x = -0.12;
        const pB = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 1.10, 8), rkChrome); pB.position.set(sx * 0.92, 0.99, -0.56);
        rkVintage.add(sp, pF, pB);
      }
      rkVintage.add(vDeck, vNose, vLamp, vBar, vRoof);
      this._rickWheelsVintage = [];
      for (const [wx, wy, wz] of [[0, 0.15, 0.62], [-0.46, 0.15, -0.46], [0.46, 0.15, -0.46]]) {
        const wg = new THREE.Group();
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.10, 12), rkTire); tire.rotation.z = Math.PI / 2;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 8), vinYellow); rim.rotation.z = Math.PI / 2;
        wg.add(tire, rim); wg.position.set(wx, wy, wz);
        rkVintage.add(wg); this._rickWheelsVintage.push(wg);
      }
      rkVintage.visible = false;

      this._boardFlames = [];
      for (const sx of [-0.24, 0.24]) {
        const fl = noOut(new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.44, 10), outerFlameMat));
        fl.rotation.x = -Math.PI / 2; fl.position.set(sx, 0.20, -1.04);
        this.rickshawGear.add(fl); this._boardFlames.push(fl);
      }
      this.rickshawGear.add(rkLahore, rkVintage);
      this._rickLahore = rkLahore;
      this._rickVintage = rkVintage;
      this._rickVariant = 0;
      this._wasRidingRickshaw = false;
      this._rickshawAura = buildRickshawRushAura();
      this.rickshawGear.add(this._rickshawAura.group);
      this.rickshawGear.visible = false;
      this.root.add(this.rickshawGear);

      // 3b) Rideable Lahore BMX Street Cycle + Parkour Aura
      this.cycleGear = new THREE.Group();
      const cyRed = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xbe123c, emissiveIntensity: 0.24, roughness: 0.26, metalness: 0.48 });
      this._cycleWheels = [];
      for (const wz of [0.50, -0.46]) {
        const wg = new THREE.Group();
        const tire = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.042, 8, 20), rkTire); tire.rotation.y = Math.PI / 2;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.015, 6, 16), rkChrome); rim.rotation.y = Math.PI / 2;
        const spA = new THREE.Mesh(rbox(0.018, 0.38, 0.022, 0.004), rkChrome);
        const spB = new THREE.Mesh(rbox(0.018, 0.022, 0.38, 0.004), rkChrome);
        wg.add(tire, rim, spA, spB); wg.position.set(0, 0.28, wz);
        this.cycleGear.add(wg); this._cycleWheels.push(wg);
      }
      const mkTube = (x1, y1, z1, x2, y2, z2, r, mat) => {
        const p1 = new THREE.Vector3(x1, y1, z1), p2 = new THREE.Vector3(x2, y2, z2);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, p1.distanceTo(p2), 8), mat);
        m.position.copy(p1).add(p2).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p2.clone().sub(p1).normalize());
        return m;
      };
      this.cycleGear.add(
        mkTube(0, 0.62, -0.14, 0, 0.66, 0.36, 0.025, cyRed),
        mkTube(0, 0.30, 0.02, 0, 0.64, 0.36, 0.028, cyRed),
        mkTube(0, 0.30, 0.02, 0, 0.66, -0.14, 0.025, cyRed),
        mkTube(0, 0.28, 0.50, 0, 0.68, 0.36, 0.024, rkGold),
        mkTube(0, 0.68, 0.36, 0, 0.88, 0.32, 0.022, rkChrome)
      );
      const cBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.52, 8), rkChrome);
      cBar.rotation.z = Math.PI / 2; cBar.position.set(0, 0.88, 0.32);
      const cSad = new THREE.Mesh(rbox(0.15, 0.06, 0.24, 0.02), rkTire); cSad.position.set(0, 0.70, -0.15);
      this.cycleGear.add(cBar, cSad);
      this._cycleAura = buildCycleParkourAura();
      this.cycleGear.add(this._cycleAura.group);
      this.cycleGear.visible = false;
      this.root.add(this.cycleGear);

      // 4) Lahore Express / Boost Solar Supersonic Speed-Cone Aura
      this._boostAura = buildBoostSpeedAura();
      this.boostAura = this._boostAura.group;
      this.root.add(this.boostAura);

      // 5) Coin Magnet Subway Surfers Pulsing Electromagnetic Field Aura + Floating Magnet
      this._magnetFieldAura = buildMagnetFieldAura();
      this.root.add(this._magnetFieldAura.group);

      // 5b) 2x Multiplier Floating Golden "×2" Medallion & Halo
      this._doubleAura = buildDoubleMultiplierAura();
      this.root.add(this._doubleAura.group);

      // 6) Super Sneakers winged boots attached directly to left and right knees/ankles + Spring Wave Aura
      this._sneakerAura = buildSneakerFieldAura();
      this.root.add(this._sneakerAura.group);
      const sLime = new THREE.MeshStandardMaterial({ color: 0x84cc16, emissive: 0x4d7c0f, emissiveIntensity: 0.35, roughness: 0.28 });
      const sWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.26 });
      const sCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      const sGold = new THREE.MeshStandardMaterial({ color: 0xfde047, metalness: 0.7, roughness: 0.2 });
      this._sneakerPair = [];
      for (const [leg, side] of [[this.legL, -1], [this.legR, 1]]) {
        if (!leg?.knee) continue;
        const boot = new THREE.Group();
        const sole = new THREE.Mesh(rbox(0.145, 0.055, 0.28, 0.022), sWhite); sole.position.set(0, -0.275, 0.035);
        const pod = noOut(new THREE.Mesh(rbox(0.15, 0.024, 0.10, 0.01), sCyan)); pod.position.set(0, -0.275, -0.05);
        const upper = new THREE.Mesh(rbox(0.135, 0.095, 0.22, 0.03), sLime); upper.position.set(0, -0.225, 0.025);
        const wing = new THREE.Mesh(rbox(0.025, 0.09, 0.14, 0.01), sGold);
        wing.position.set(side * 0.082, -0.20, -0.04); wing.rotation.x = 0.35; wing.rotation.y = side * 0.35;
        boot.add(sole, pod, upper, wing);
        boot.visible = false;
        leg.knee.add(boot);
        this._sneakerPair.push(boot);
      }
    }
  }

  _buildCharacterStyle(style) {
    if (!this.charProps) return;
    this.charProps.clear();
    if (this.bodyProps) this.bodyProps.clear();
    if (this.hipProps) this.hipProps.clear();
    const M = this.mats;

    if (style === 'zara') {
      // Elegant Desi Shalwar Kameez with Embroidered Patti & Flowing Dupatta Scarf
      this.charProps.add(meshOf([
        at(rbox(0.29, 0.06, 0.29, 0.025), 0, 0.10, 0),
        at(sphere(0.09, 12, 10), 0, 0.11, -0.16),
        at(capsule(0.05, 0.26), -0.12, -0.04, -0.18, 0.28, 0, -0.22),
        at(capsule(0.05, 0.26), 0.12, -0.04, -0.18, 0.28, 0, 0.22)
      ], M.accent));
      // Traditional Jhumka earrings & embroidered kameez patti
      this.charProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.012, 0.022, 0.04, 8), -0.14, 0.02, 0.08),
        at(new THREE.CylinderGeometry(0.012, 0.022, 0.04, 8), 0.14, 0.02, 0.08),
        at(rbox(0.18, 0.035, 0.04, 0.01), 0, 0.02, 0.138)
      ], M.capsule, { cast: false }));
      if (this.bodyProps) this.bodyProps.add(meshOf([
        at(rbox(0.38, 0.58, 0.04, 0.015), 0, -0.18, -0.20, 0.12)
      ], M.hoodieDark));
    } else if (style === 'mehak') {
      // Basant Queen Mehak: Royal Marigold Formal Wear & Festive Tikka Headpiece
      this.charProps.add(meshOf([
        at(rbox(0.30, 0.05, 0.30, 0.02), 0, 0.11, 0),
        at(sphere(0.035, 10, 8), 0, 0.14, 0.125), // Maang Tikka
        at(capsule(0.035, 0.24), -0.14, -0.05, -0.12, 0.18, 0, -0.18),
        at(capsule(0.035, 0.24), 0.14, -0.05, -0.12, 0.18, 0, 0.18)
      ], M.accent));
      if (this.hipProps) this.hipProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.20, 0.32, 0.32, 16), 0, 0.02, 0)
      ], M.hoodie));
    } else if (style === 'areeba') {
      // Liberty Neon Skater Areeba: Full-sleeve neon skater kurti, bobby hairclips, earrings, and neck DJ headphones
      this.charProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.145, 0.155, 0.04, 16), 0, 0.08, 0),
        at(new THREE.TorusGeometry(0.02, 0.004, 6, 12), -0.15, -0.02, 0.01, 0, Math.PI / 2),
        at(new THREE.TorusGeometry(0.02, 0.004, 6, 12), 0.15, -0.02, 0.01, 0, Math.PI / 2),
        at(capsule(0.008, 0.035), 0.08, 0.12, 0.06, 0.2, 0, -0.45)
      ], M.accent));
      if (this.bodyProps) this.bodyProps.add(meshOf([
        at(new THREE.TorusGeometry(0.115, 0.018, 8, 16, Math.PI * 1.15), 0, 0.20, 0.01, Math.PI * 0.45, 0, -0.12),
        at(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 12), -0.12, 0.14, 0.08, 0, 0, Math.PI / 2),
        at(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 12), 0.12, 0.14, 0.08, 0, 0, Math.PI / 2)
      ], M.accent));
      if (this.hipProps) this.hipProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.19, 0.23, 0.22, 16), 0, 0.01, 0)
      ], M.hoodie));
    } else if (style === 'noor') {
      // Noor-e-Lahore: Crimson-gold headband, braided shoulder plait, full emerald Mughal kurti & shoulder capelet
      this.charProps.add(meshOf([
        at(new THREE.TorusGeometry(0.148, 0.018, 8, 18), 0, 0.085, 0.005, Math.PI * 0.46),
        at(capsule(0.026, 0.18), -0.13, -0.07, 0.04, 0.18, 0, 0.12)
      ], M.accent));
      if (this.bodyProps) this.bodyProps.add(meshOf([
        at(new THREE.LatheGeometry([
          new THREE.Vector2(0.14, 0.19),
          new THREE.Vector2(0.24, 0.11),
          new THREE.Vector2(0.29, -0.06)
        ], 18), 0, 0.06, -0.02)
      ], M.accent));
      if (this.hipProps) this.hipProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.20, 0.29, 0.30, 16), 0, 0.02, 0)
      ], M.hoodie));
    } else if (style === 'hira_punk') {
      // Walled City Rebel Hira: Blond highlight hair lock, neck bandana, full layered terracotta kurti & dark shalwar
      this.charProps.add(meshOf([
        at(capsule(0.015, 0.12), -0.075, 0.09, 0.12, 0.32, 0, 0.35)
      ], M.accent));
      if (this.bodyProps) this.bodyProps.add(meshOf([
        at(new THREE.TorusGeometry(0.12, 0.024, 8, 16), 0, 0.19, 0.02, Math.PI * 0.42)
      ], M.accent));
      if (this.hipProps) this.hipProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.19, 0.24, 0.24, 16), 0, 0.01, 0)
      ], M.hoodieDark));
    } else if (style === 'robot') {
      // Cyber Bot X-7: High-Tech Android Head & Plating
      this.charProps.add(meshOf([
        at(sphere(0.16, 16, 14), 0, 0.03, 0),
        at(new THREE.CylinderGeometry(0.01, 0.015, 0.14, 8), -0.11, 0.22, 0),
        at(new THREE.CylinderGeometry(0.01, 0.015, 0.14, 8), 0.11, 0.22, 0)
      ], M.hoodie));
      this.charProps.add(meshOf([at(rbox(0.20, 0.05, 0.06, 0.02), 0, 0.02, 0.148)], M.capsule, { cast: false }));
    } else if (style === 'dino') {
      // T-Rex Mascot: Detailed Prehistoric Head & Snout
      this.charProps.add(meshOf([
        at(rbox(0.28, 0.24, 0.28, 0.05), 0, 0.04, 0),
        at(rbox(0.20, 0.14, 0.24, 0.03), 0, 0.04, 0.19),
        at(rbox(0.18, 0.06, 0.20, 0.02), 0, -0.06, 0.17, 0.15)
      ], M.hoodie));
      this.charProps.add(meshOf([
        at(new THREE.ConeGeometry(0.035, 0.08, 5), 0, 0.18, -0.02, -0.35),
        at(new THREE.ConeGeometry(0.035, 0.08, 5), 0, 0.13, -0.14, -0.65)
      ], M.accent));
    } else if (style === 'cricket') {
      // Lahore Cricket Star: Qaddar Athletic Cap & Jersey
      this.charProps.add(meshOf([
        at(sphere(0.15, 16, 12), 0, 0.08, 0, 0, 0, 0, [1.02, 0.88, 1.06]),
        at(rbox(0.22, 0.03, 0.14, 0.012), 0, 0.07, 0.14)
      ], M.accent));
    } else if (style === 'dervish') {
      // Sufi Dervish: Tall camel-brown wool kulah/sikke cap, white beard, tasbih bead garland, & full flowing jubbah robes
      this.charProps.add(meshOf([
        at(new THREE.LatheGeometry([
          new THREE.Vector2(0.001, 0.28),
          new THREE.Vector2(0.095, 0.265),
          new THREE.Vector2(0.135, 0.11),
          new THREE.Vector2(0.142, 0.09)
        ], 20), 0, 0.02, -0.005),
        at(sphere(0.125, 14, 10), 0, -0.08, 0.06, 0.2, 0, 0, [0.85, 0.72, 0.65])
      ], M.accent));
      if (this.bodyProps) this.bodyProps.add(meshOf([
        at(new THREE.TorusGeometry(0.12, 0.018, 8, 18), 0, 0.14, 0.05, Math.PI * 0.35)
      ], M.accent));
      if (this.hipProps) this.hipProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.21, 0.29, 0.34, 18), 0, 0.02, 0)
      ], M.hoodie));
    } else if (style === 'ustad') {
      // Ustad Ji: Veteran Fedoras/Karakuli Hat & Waistcoat
      this.charProps.add(meshOf([
        at(new THREE.TorusGeometry(0.13, 0.05, 10, 18), 0, 0.12, 0, Math.PI / 2),
        at(new THREE.ConeGeometry(0.04, 0.14, 6), 0.02, 0.22, 0.08)
      ], M.accent));
    } else if (style === 'warden_runner') {
      this.charProps.add(meshOf([
        at(new THREE.CylinderGeometry(0.17, 0.14, 0.10, 14), 0, 0.16, 0),
        at(rbox(0.24, 0.025, 0.14, 0.012), 0, 0.11, 0.14)
      ], M.shoe));
    } else if (style === 'bilal') {
      this.charProps.add(meshOf([
        at(rbox(0.28, 0.08, 0.28, 0.035), 0, 0.14, 0.01),
        at(rbox(0.23, 0.03, 0.14, 0.012), 0, 0.11, 0.16)
      ], M.accent));
      this.charProps.add(meshOf([
        at(rbox(0.22, 0.06, 0.06, 0.02), 0, 0.02, 0.135)
      ], M.eyeDark, { cast: false }));
    } else {
      this.charProps.add(meshOf([
        at(rbox(0.28, 0.08, 0.28, 0.035), 0, 0.14, -0.01),
        at(rbox(0.21, 0.03, 0.14, 0.012), 0, 0.12, -0.16)
      ], M.accent));
    }
  }

  setPowerGear(flags = {}) {
    this._powerFlags = flags;
    if (this.jetpackGear) this.jetpackGear.visible = !!flags.jetpack;
    if (this._jetpackAura) this._jetpackAura.group.visible = !!flags.jetpack;
    if (this.shieldBubble) this.shieldBubble.visible = !!flags.shield;
    if (this.rickshawGear) this.rickshawGear.visible = !!flags.rickshaw && !flags.jetpack;
    if (this._rickshawAura) this._rickshawAura.group.visible = !!flags.rickshaw && !flags.jetpack;
    if (this.cycleGear) this.cycleGear.visible = !!flags.cycle && !flags.jetpack && !flags.rickshaw;
    if (this._cycleAura) this._cycleAura.group.visible = !!flags.cycle && !flags.jetpack && !flags.rickshaw;
    if (this.boostAura) this.boostAura.visible = !!(flags.boost || flags.rush);
    if (this._magnetFieldAura) this._magnetFieldAura.group.visible = !!flags.magnet;
    if (this._doubleAura) this._doubleAura.group.visible = !!(flags.double || flags.rush);
    if (this._sneakerAura) this._sneakerAura.group.visible = !!flags.sneakers;
    if (this._sneakerPair) for (const b of this._sneakerPair) b.visible = !!flags.sneakers;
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

      const handAnchor = new THREE.Object3D();
      handAnchor.position.set(0, -0.24, 0.015);
      elbow.add(handAnchor);

      return { hip: shoulder, knee: elbow, fore: elbow, handAnchor };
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

      const ankleAnchor = new THREE.Object3D();
      ankleAnchor.position.set(0, -0.22, 0.0);
      knee.add(ankleAnchor);

      return { hip, knee, ankleAnchor };
    };
    this.legL = mk(-1);
    this.legR = mk(1);
  }

  getCaptureGripWorldPos(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    if (this.armL?.handAnchor) return this.armL.handAnchor.getWorldPosition(out);
    return this.root.getWorldPosition(out).add(new THREE.Vector3(0, 1.65, 0));
  }

  getHandWorldPos(side = 'R', out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    const arm = side === 'L' ? this.armL : this.armR;
    if (arm?.handAnchor) return arm.handAnchor.getWorldPosition(out);
    const yaw = this.root.rotation.y || 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const lx = Math.cos(yaw) * (side === 'L' ? 0.16 : -0.16);
    const lz = -Math.sin(yaw) * (side === 'L' ? 0.16 : -0.16);
    return this.root.getWorldPosition(out).add(new THREE.Vector3(fx * 0.40 + lx, 1.24, fz * 0.40 + lz));
  }

  getCapturedAnkleWorldPos(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    if (this.legR?.ankleAnchor) return this.legR.ankleAnchor.getWorldPosition(out);
    return this.root.getWorldPosition(out);
  }

  getHeadWorldPos(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    if (this.head) return this.head.getWorldPosition(out);
    return this.root.getWorldPosition(out);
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
    const skinHex = this.modelStyle === 'robot' ? 0x64748b : this.modelStyle === 'dino' ? 0x16a34a : 0xf0b891;
    this.mats.skin?.color.setHex(skinHex);
    this.mats.skinShade?.color.setHex(mul(skinHex, 0.85));
    this.mats.hair?.color.setHex(this.modelStyle === 'ustad' || this.modelStyle === 'warden_runner' ? 0x475569 : 0x2b1d16);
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
    if (mode === 'captured') {
      const capK = s.captureBlend ?? 1;
      this.root.rotation.z = Math.sin(performance.now() * 0.004) * 0.03 * capK;
      this.torso.rotation.y = -0.18 * capK;
      this.head.rotation.y = -0.28 * capK;
      this.head.rotation.x = 0.14 * capK;
    } else {
      this.root.rotation.z = -this.lean * 0.26;
      this.torso.rotation.y = this.lean * 0.2;
      this.head.rotation.y = -this.lean * 0.12;
    }

    // blink on a timer, in every state — it is most of what makes a face
    // look alive rather than moulded
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 1; this.blinkT = 2.5 + Math.random() * 4; }
    if (this.blink > 0) {
      this.blink = Math.max(0, this.blink - dt * 9);
      this.eyes.scale.y = 1 - Math.sin(this.blink * Math.PI) * 0.92;
    }

    const merged = this._powerFlags ? { ...this._powerFlags, ...s } : s;
    const ridingRickshaw = !!merged.rickshaw && !merged.jetpack && mode !== 'crash';
    const ridingCycle = !!merged.cycle && !merged.jetpack && !ridingRickshaw && mode !== 'crash';

    switch (mode) {
      case 'opening': {
        reset();
        if (s.openingBeat === 'steal') {
          this.hips.position.y = 0.88;
          this.torso.rotation.x = 0.10;
          this.head.rotation.y = 0.55;
          AL.hip.rotation.x = -1.45 * (s.stealReach ?? 0.85);
          AL.hip.rotation.z = 0.72 * (s.stealReach ?? 0.85);
          set(L, 0.10); set(R, -0.10);
        } else {
          const hoist = s.hoistBlend ?? 1;
          const stride = 1.45 + Math.min(1.5, speed * 0.05);
          this.phase += dt * (speed / stride) * Math.PI;
          const p = this.phase;
          set(L, Math.sin(p) * 0.95);
          set(R, Math.sin(p + Math.PI) * 0.95);
          L.knee.rotation.x = -Math.max(0, Math.sin(p - 0.85)) * 1.4;
          R.knee.rotation.x = -Math.max(0, Math.sin(p + Math.PI - 0.85)) * 1.4;
          const swingAL = Math.sin(p + Math.PI) * 0.72;
          AL.hip.rotation.x = swingAL * (1 - hoist) + (-2.05 + Math.sin(p) * 0.12) * hoist;
          AL.hip.rotation.z = 0.12 * (1 - hoist) + 0.28 * hoist;
          AR.hip.rotation.x = Math.sin(p) * 0.72;
          AL.knee.rotation.x = -0.65 * (1 - hoist) - 0.35 * hoist;
          AR.knee.rotation.x = -0.75 - Math.max(0, Math.sin(p + Math.PI)) * 0.45;
          this.hips.position.y = 0.88 + Math.abs(Math.sin(p)) * 0.042;
          this.torso.rotation.x = 0.14 * (1 - hoist) + 0.04 * hoist;
          this.head.rotation.y = (s.openingLook ?? 0.52) * hoist;
        }
        break;
      }
      case 'alert': {
        reset();
        const w = Math.sin(this.stateT * 18) * 0.28;
        this.torso.rotation.x = -0.06;
        AR.hip.rotation.x = -2.2 + w;
        AL.hip.rotation.x = -1.45;
        AL.hip.rotation.z = 0.35;
        break;
      }
      case 'run': {
        reset();
        if (ridingRickshaw) {
          this.hips.position.y = 0.56 + Math.sin(performance.now() * 0.014) * 0.015;
          this.torso.rotation.x = 0.12;
          set(L, 1.30); set(R, 1.30);
          L.knee.rotation.x = -1.35; R.knee.rotation.x = -1.35;
          AL.hip.rotation.x = -1.05; AR.hip.rotation.x = -1.05;
          AL.knee.rotation.x = -0.35; AR.knee.rotation.x = -0.35;
        } else if (ridingCycle) {
          const p = this.phase + dt * Math.max(8, speed * 0.85);
          this.phase = p;
          this.hips.position.y = 0.78;
          this.torso.rotation.x = 0.24;
          set(L, 1.05 + Math.sin(p) * 0.36); set(R, 1.05 + Math.sin(p + Math.PI) * 0.36);
          L.knee.rotation.x = -1.1 + Math.sin(p) * 0.3; R.knee.rotation.x = -1.1 + Math.sin(p + Math.PI) * 0.3;
          AL.hip.rotation.x = -1.18; AR.hip.rotation.x = -1.18;
          AL.knee.rotation.x = -0.3; AR.knee.rotation.x = -0.3;
        } else {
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

          this.hips.position.y = 0.88 + Math.abs(Math.sin(p)) * 0.045;
          this.torso.rotation.x = 0.17 + Math.min(0.1, speed * 0.004);
          this.chest.rotation.y = Math.sin(p) * 0.1;
          this.hips.rotation.y = -Math.sin(p) * 0.08;
          this.head.rotation.x = -this.torso.rotation.x * 0.55;
        }
        break;
      }
      case 'air': {
        reset();
        if (s.jetpack) {
          this.hips.position.y = 0.78 + Math.sin(performance.now() * 0.008) * 0.04;
          this.torso.rotation.x = 0.14;
          this.head.rotation.x = -0.10;
          set(L, 0.56); set(R, 0.25);
          L.knee.rotation.x = -0.82; R.knee.rotation.x = -0.58;
          AL.hip.rotation.x = -0.35; AR.hip.rotation.x = -0.35;
          AL.hip.rotation.z = 0.78; AR.hip.rotation.z = -0.78;
        } else if (ridingRickshaw) {
          this.hips.position.y = 0.56;
          this.torso.rotation.x = 0.08;
          set(L, 1.30); set(R, 1.30);
          L.knee.rotation.x = -1.35; R.knee.rotation.x = -1.35;
          AL.hip.rotation.x = -1.05; AR.hip.rotation.x = -1.05;
        } else if (ridingCycle) {
          this.hips.position.y = 0.82;
          this.torso.rotation.x = (s.vy ?? 0) > 0 ? -0.16 : 0.24;
          set(L, 1.25); set(R, 0.85);
          L.knee.rotation.x = -1.45; R.knee.rotation.x = -1.15;
          AL.hip.rotation.x = -1.25; AR.hip.rotation.x = -1.25;
        } else {
          const falling = (s.vy ?? 0) < 0;
          const k = Math.min(1, this.stateT * 4);
          set(L, 1.25 * k); set(R, 0.5 * k);
          L.knee.rotation.x = -1.7 * k; R.knee.rotation.x = -0.85 * k;
          AL.hip.rotation.x = -1.35 * k; AR.hip.rotation.x = -1.0 * k;
          AL.knee.rotation.x = -0.5; AR.knee.rotation.x = -0.35;
          this.torso.rotation.x = falling ? 0.06 : 0.3;
          this.head.rotation.x = falling ? 0.1 : -0.12;
        }
        break;
      }
      case 'slide': {
        reset();
        const dur = Math.max(0.25, s.slideDur || 0.55);
        const p = (typeof s.slideT === 'number' && s.slideDur > 0)
          ? Math.max(0, Math.min(1, 1 - s.slideT / s.slideDur))
          : Math.max(0, Math.min(1, this.stateT / dur));
        const eased = 1 - Math.pow(1 - p, 1.35);
        const theta = eased * Math.PI * 2;
        const ballK = Math.sin(p * Math.PI);
        // Compact tucked forward somersault keeping ball cleanly between road (y>=0) and overhead barrier (y<=1.08)
        this.hips.position.y = 0.52 + 0.06 * ballK;
        this.hips.rotation.x = theta;
        this.torso.rotation.x = 0.72 * ballK;
        this.head.rotation.x = 0.55 * ballK;
        set(L, 1.65 * ballK); L.knee.rotation.x = -2.05 * ballK;
        set(R, 1.60 * ballK); R.knee.rotation.x = -2.00 * ballK;
        AL.hip.rotation.x = -1.45 * ballK; AL.knee.rotation.x = -1.15 * ballK;
        AR.hip.rotation.x = -1.45 * ballK; AR.knee.rotation.x = -1.15 * ballK;
        break;
      }
      case 'stumble': {
        reset();
        const rec = Math.exp(-this.stateT * 4.2);
        const tripArc = Math.sin(Math.min(Math.PI, this.stateT * 7.5)) * rec;
        const sway = Math.sin(this.stateT * 8.2);
        this.hips.position.y = 0.88 - 0.14 * tripArc - 0.04 * rec;
        this.root.rotation.z = -this.lean * 0.22 + sway * 0.13 * rec;
        this.torso.rotation.x = 0.34 * rec + 0.08;
        this.chest.rotation.y = sway * 0.18 * rec;
        this.head.rotation.x = -0.26 * rec;
        this.head.rotation.y = -sway * 0.12 * rec;
        // Asymmetric windmill catch-balance arms decaying smoothly into run swing
        AL.hip.rotation.x = (-1.15 + sway * 0.26) * rec;
        AR.hip.rotation.x = (-0.75 - sway * 0.30) * rec;
        AL.hip.rotation.z = -0.45 * rec;
        AR.hip.rotation.z = 0.45 * rec;
        AL.knee.rotation.x = -0.55 * rec;
        AR.knee.rotation.x = -0.45 * rec;
        this.phase += dt * (8.5 + (1 - rec) * 4.0);
        set(L, Math.sin(this.phase) * (0.55 + (1 - rec) * 0.35));
        set(R, Math.sin(this.phase + Math.PI) * (0.55 + (1 - rec) * 0.35));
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
      case 'captured': {
        reset();
        const capK = s.captureBlend ?? 1;
        const sigh = Math.sin(this.stateT * 3.4);
        this.hips.position.y = 0.85 - 0.04 * capK;
        this.torso.rotation.x = 0.14 * capK;
        this.head.rotation.y = -0.34 * capK;
        this.head.rotation.x = 0.16 * capK;
        set(L, 0.06 * capK);
        set(R, -0.06 * capK);
        const tug = s.grabTug ?? 0;
        // Right arm extends forward toward the officer's grabbing hand; left arm stays defensive near waist
        AR.hip.rotation.x = (-1.38 + tug * 0.16 + sigh * 0.03) * capK;
        AR.hip.rotation.z = -0.10 * capK;
        AR.knee.rotation.x = (-0.22 + tug * 0.10) * capK;
        AL.hip.rotation.x = -0.32 * capK;
        AL.hip.rotation.z = 0.22 * capK;
        AL.knee.rotation.x = -0.52 * capK;
        this.torso.rotation.y = (-0.22 - tug * 0.10) * capK;
        break;
      }
      case 'capture': {
        reset();
        const grab = s.grabBlend ?? 1;
        const tug = s.grabTug ?? 0;
        const holdPulse = Math.sin(this.stateT * 2.6) * 0.025;
        this.torso.rotation.x = 0.12 * (1 - grab) + 0.05 * grab;
        this.torso.rotation.y = (0.16 - tug * 0.12) * grab;
        this.head.rotation.y = 0.12 * grab;
        // Left arm reaches straight out and locks firmly onto runner's wrist
        AL.hip.rotation.x = (-1.36 + tug * 0.24 + holdPulse) * grab - 0.35 * (1 - grab);
        AL.hip.rotation.z = (0.10 + tug * 0.05) * grab;
        AL.knee.rotation.x = (-0.24 - tug * 0.28) * grab;
        // Right arm holds wooden lathi baton firmly across hip (steady authority)
        AR.hip.rotation.x = -0.62 * grab;
        AR.hip.rotation.z = -0.24 * grab;
        AR.knee.rotation.x = -0.65 * grab;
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

    if ((s.snatchT || 0) > 0) {
      const side = Math.sign(s.snatchSide || 1) || 1;
      const reach = Math.sin(Math.min(1, s.snatchT * 2.5) * Math.PI);
      const arm = side > 0 ? AL : AR;
      arm.hip.rotation.x = -1.45 * reach;
      arm.hip.rotation.z = side * 0.85 * reach;
      this.head.rotation.y = side * 0.45 * reach;
    }

    const now = performance.now() * 0.001;
    if (this._rimUniforms) {
      const palette = [];
      if (merged.hyper) palette.push([0xa855f7, 0xfacc15, 1.75]);
      if (merged.boost || merged.rush) palette.push([0xfbbf24, 0xff5722, 1.8]);
      if (merged.magnet) palette.push([0x22d3ee, 0x2dd4bf, 1.5]);
      if (merged.double) palette.push([0xffd400, 0xf59e0b, 1.45]);
      if (merged.jetpack) palette.push([0x38bdf8, 0xe0f2fe, 1.45]);
      if (merged.sneakers) palette.push([0xa3e635, 0x22d3ee, 1.35]);
      if (merged.shield) palette.push([0x60a5fa, 0x38bdf8, 1.35]);
      if (ridingRickshaw) palette.push([0x22c55e, 0xfacc15, 1.35]);
      if (ridingCycle) palette.push([0xf43f5e, 0xfacc15, 1.40]);
      this._rimUniforms.uAuraTime.value = now;
      if (!palette.length) {
        this._rimUniforms.uAuraStrength.value = 0;
      } else {
        const idx = palette.length === 1 ? 0 : Math.floor(now * 2.2) % palette.length;
        const [c1, c2, str] = palette[idx];
        this._rimUniforms.uAuraColor.value.setHex(c1);
        this._rimUniforms.uAuraColor2.value.setHex(c2);
        this._rimUniforms.uAuraStrength.value = str;
      }
    }

    if (this.scarf) {
      const wave = Math.sin(this.phase * 2.0) * 0.24;
      this.scarf.rotation.x = -0.12 + Math.abs(wave) * 0.4;
      this.scarf.rotation.y = wave * 0.7 - this.lean * 0.35;
    }
    if (this.shahiKite) {
      const preGrab = mode === 'opening' && s.openingBeat === 'steal' && !s.kiteGrabbed;
      const showBackKite = mode === 'opening';
      this.shahiKite.visible = !preGrab && showBackKite;
      if (this.shahiKite.visible) {
        if (mode === 'opening' && s.openingBeat !== 'steal') {
          const hoist = s.hoistBlend ?? 1;
          this.shahiKite.position.set(
            0.38 * hoist,
            0.46 + (0.98 - 0.46) * hoist + Math.sin(now * 7) * 0.025 * hoist,
            -0.22 + (-0.06 - (-0.22)) * hoist
          );
          this.shahiKite.rotation.set(-0.18 + 0.08 * hoist, -0.30 * hoist, -0.14 * hoist);
          this.shahiKite.scale.setScalar(1.0 + 0.25 * hoist);
        } else if (mode === 'slide') {
          const k = Math.min(1, this.stateT * 10);
          this.shahiKite.position.set(0, 0.46 - 0.12 * k, -0.22);
          this.shahiKite.rotation.set(-0.18 - 0.32 * k, 0, 0);
          this.shahiKite.scale.setScalar(1.0);
        } else {
          this.shahiKite.position.set(0, 0.46, -0.22);
          this.shahiKite.rotation.set(-0.18, 0, 0);
          this.shahiKite.scale.setScalar(1.0);
        }
      }
    }
    if (this._wardenPatrolRed && this._wardenPatrolBlue) {
      const strobe = Math.sin(performance.now() * 0.016) > 0;
      this._wardenPatrolRed.visible = strobe;
      this._wardenPatrolBlue.visible = !strobe;
    }
    if (this.headAlert) {
      this.headAlert.visible = !!s.alertActive;
      if (s.alertActive && this._alertRings) {
        for (let i = 0; i < this._alertRings.length; i++) {
          const ph = (now * 2.2 + i * 0.5) % 1;
          this._alertRings[i].scale.setScalar(0.55 + ph * 1.45);
          this._alertRings[i].position.y = 0.05 + ph * 0.22;
          this._alertRings[i].material.opacity = (1 - ph) * 0.88;
        }
      }
    }
    if (this.jetpackGear?.visible) {
      if (this._carpetStrips) {
        for (let i = 0; i < this._carpetStrips.length; i++) {
          this._carpetStrips[i].position.y = 0.04 + Math.sin(now * 9.5 - i * 0.9) * 0.036;
          this._carpetStrips[i].rotation.x = Math.cos(now * 9.5 - i * 0.9) * 0.15;
        }
      }
      if (this._carpetTassels) {
        for (let i = 0; i < this._carpetTassels.length; i++) {
          this._carpetTassels[i].rotation.x = 0.45 + Math.sin(now * 12 + i) * 0.28;
          this._carpetTassels[i].rotation.z = Math.cos(now * 9 + i) * 0.22;
        }
      }
    }
    if (this._jetpackAura?.group.visible) this._jetpackAura.update(now, dt);
    if (this._shieldAura?.group.visible) this._shieldAura.update(now, dt);
    if (ridingRickshaw && !this._wasRidingRickshaw) {
      this._rickVariant = ((this._rickVariant ?? -1) + 1) % 2;
      if (this._rickLahore) this._rickLahore.visible = (this._rickVariant === 0);
      if (this._rickVintage) this._rickVintage.visible = (this._rickVariant === 1);
    }
    this._wasRidingRickshaw = ridingRickshaw;
    if (this.rickshawGear) {
      this.rickshawGear.visible = ridingRickshaw;
      if (ridingRickshaw) {
        const wheels = this._rickVariant === 1 ? this._rickWheelsVintage : this._rickWheels;
        if (wheels) for (const w of wheels) w.rotation.x += dt * Math.max(12, speed * 1.4);
        if (this._boardFlames) {
          const bf = 0.8 + Math.sin(performance.now() * 0.05) * 0.28;
          for (const fl of this._boardFlames) fl.scale.set(1, bf, 1);
        }
        if (this._rickshawAura) {
          this._rickshawAura.group.visible = true;
          this._rickshawAura.update(now, dt);
        }
      }
    }
    if (this.cycleGear) {
      this.cycleGear.visible = ridingCycle;
      if (ridingCycle) {
        this.cycleGear.rotation.x = mode === 'air' && (s.vy ?? 0) > 0 ? -0.26 : 0;
        if (this._cycleWheels) for (const w of this._cycleWheels) w.rotation.x += dt * Math.max(12, speed * 1.6);
        if (this._cycleAura) {
          this._cycleAura.group.visible = true;
          this._cycleAura.update(now, dt, { inAir: mode === 'air' });
        }
      }
    }
    if (this._boostAura?.group.visible) this._boostAura.update(now, dt);
    if (this._magnetFieldAura?.group.visible) this._magnetFieldAura.update(now, dt);
    if (this._doubleAura?.group.visible) this._doubleAura.update(now, dt);
    if (this._sneakerAura?.group.visible) this._sneakerAura.update(now, dt, { inAir: mode === 'air', vy: merged.vy ?? 0 });
    if (this.blob) {
      this.blob.visible = mode !== 'captured';
      if (this.blob.visible) {
        const air = Math.max(0, (s.y || 0) - (s.groundY || 0));
        this.blob.position.y = 0.02 - (s.y || 0);
        this.blob.material.opacity = Math.max(0.05, 0.32 - air * 0.12);
        this.blob.scale.setScalar(Math.max(0.5, 1 - air * 0.12));
      }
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
