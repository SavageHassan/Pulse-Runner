import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { addOutline } from './Outline.js';
import { cosmeticById } from '../game/Cosmetics.js';
import { log } from '../core/Log.js';
import { BAKED_PLAYER_GLB_B64 } from './BakedPlayerGlb.js';

/**
 * Skinned character rig.
 *
 * Wraps a real rigged, animated glTF character and exposes exactly the same
 * `update(dt, state)` contract as the procedural `Courier`, so the game does
 * not care which one it is holding. If the model fails to load — missing file,
 * blocked request, unsupported device — the game falls back to the procedural
 * courier and keeps running, which is what keeps the offline-first promise
 * honest.
 *
 * Model: RobotExpressive by Tomás Laulhé (Quaternius), modifications by Don
 * McCurdy. CC0 1.0. See public/models/RobotExpressive.LICENSE.md.
 *
 * The model ships with Running / Jump / Idle / Death / Walking / ThumbsUp /
 * Wave clips. There is no slide clip, so sliding is a procedural pose applied
 * on top of a slowed run — the tilt group between the root and the model
 * exists for exactly that.
 */

/**
 * Drop-in slot for a better character.
 *
 * Put any rigged, animated glTF at `public/models/characters/player.glb` and
 * it is used automatically; the fallback below is only reached when that file
 * is absent. Clip names are matched fuzzily (see CLIP_PATTERNS), so Mixamo
 * naming ("mixamorig|Running"), KayKit naming ("Run", "Idle_B") and Quaternius
 * naming all resolve without editing code.
 */
const PLAYER_URL = './models/characters/player.glb';
const CDN_PLAYER_URL = 'https://static.poly.pizza/bcd66ec5-5e81-4901-a222-47abc875fe2a.glb';
const MODEL_URL = './models/RobotExpressive.glb';

/**
 * Calibrated scale for RobotExpressive, not an auto-fit.
 *
 * Auto-fitting to a target height was tried twice and was wrong twice: bind-
 * pose geometry bounds reported 149 units for a character that draws at 1.5,
 * and the bone span reported 3.45. Even the skinned bounding box moves with
 * the animation, so "the height" is not a single number. At 1.0 this model
 * draws about 2.1 m tall and 3.0 m wide across the arms — wider than the
 * 2.3 m lane. These values put it at roughly 1.65 m tall and inside its lane.
 */
const CHARACTER_SCALE = 0.62;   // ~1.3 m tall mid-stride, inside the 2.3 m lane
const PURSUER_SCALE = 1.0;       // the Reclaimer is a little bigger than the courier

let loadPromise = null;

/** Loads (and caches) the character glTF. Resolves to null on any failure. */
async function tryLoad(url, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const timer = setTimeout(() => done(null), timeoutMs);
    try {
      new GLTFLoader().load(
        url,
        (gltf) => { clearTimeout(timer); done(gltf); },
        undefined,
        () => { clearTimeout(timer); done(null); }
      );
    } catch { clearTimeout(timer); done(null); }
  });
}

/**
 * Is there actually a model at this URL?
 *
 * A dev server answers a missing path with its index.html rather than a 404,
 * so handing the URL straight to GLTFLoader means waiting out the full load
 * timeout while it fails to parse HTML as GLB — a ten second stall before the
 * character appears. Check the content type first.
 */
async function modelExists(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) return false;
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/html')) return false;
    const len = Number(res.headers.get('content-length') || 0);
    return !(len > 0 && len < 1024);        // an HTML error page is tiny
  } catch {
    return false;
  }
}

/**
 * Load a dropped-in character, or resolve null.
 *
 * Null is the normal case now: the game's own `Character3D` is the default
 * player, and this exists so a studio-quality rigged model can be swapped in
 * later without touching gameplay code.
 */
export function loadCharacterModel() {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    if (BAKED_PLAYER_GLB_B64) {
      try {
        const bin = atob(BAKED_PLAYER_GLB_B64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const gltf = await new Promise((resolve, reject) => {
          new GLTFLoader().parse(bytes.buffer, '', resolve, reject);
        });
        if (gltf?.scene) {
          gltf._source = 'baked-hoodie';
          gltf._calibrated = false;
          log.info('character', 'baked CC0 Hoodie Character loaded', { clips: gltf.animations?.length || 0 });
          return gltf;
        }
      } catch (e) {
        log.warn('character', 'baked GLB parse failed', { err: e?.message });
      }
    }
    // 1. Try local repo model first (works in Vite dev & production server)
    if (await modelExists(PLAYER_URL)) {
      const local = await tryLoad(PLAYER_URL, 10000);
      if (local) {
        log.info('using local rigged GLB character', {
          clips: local.animations.map((a) => a.name).join(', ') || '(none)'
        });
        return local;
      }
    }
    // 2. Fallback to CC0 Quaternius GLB on public CORS CDN (works in standalone single-file Canvas!)
    const remote = await tryLoad(CDN_PLAYER_URL, 12000);
    if (remote) {
      log.info('using CC0 rigged GLB character from CDN', {
        clips: remote.animations.map((a) => a.name).join(', ') || '(none)'
      });
      return remote;
    }
    return null;
  })();
  return loadPromise;
}

function legacyLoad(url) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    // Never let a hanging request block the game from starting.
    const timer = setTimeout(() => { log.warn('character model load timed out'); done(null); }, 8000);
    try {
      new GLTFLoader().load(
        url,
        (gltf) => { clearTimeout(timer); log.info('character model loaded'); done(gltf); },
        undefined,
        (err) => { clearTimeout(timer); log.warn('character model failed to load', err?.message); done(null); }
      );
    } catch (err) {
      clearTimeout(timer);
      log.warn('character loader unavailable', err?.message);
      done(null);
    }
  });
}

/**
 * Measure a character's *rendered* height.
 *
 * Box3.setFromObject is wrong for skinned meshes: it unions the geometry
 * bounding boxes in bind space, ignoring the armature transform. For this
 * model that reports 149 units for a character that actually draws 1.5 units
 * tall, so auto-fitting from it shrank the courier to about 18 cm and the
 * screen looked empty. Bone world positions reflect what is really drawn, so
 * measure those and allow a margin for the skull and feet, which sit beyond
 * the outermost joints.
 */
function measureRendered(model) {
  model.updateMatrixWorld(true);

  // SkinnedMesh.computeBoundingBox() applies the current bone transforms, so
  // unlike Box3.setFromObject it reports what is actually drawn.
  const box = new THREE.Box3();
  let skinned = 0;
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    try {
      o.computeBoundingBox();
      if (o.boundingBox) { box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); skinned++; }
    } catch { /* fall through to the bone estimate */ }
  });
  if (skinned > 0 && box.max.y > box.min.y) {
    return {
      minY: box.min.y, height: box.max.y - box.min.y,
      minX: box.min.x, maxX: box.max.x, via: 'skinned'
    };
  }

  // Fallback: bone world positions, padded for the skull and feet that sit
  // beyond the outermost joints.
  let minY = Infinity, maxY = -Infinity, bones = 0;
  const v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isBone) return;
    bones++;
    v.setFromMatrixPosition(o.matrixWorld);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  });
  if (bones > 3 && Number.isFinite(minY) && maxY > minY) {
    const span = maxY - minY;
    return { minY: minY - span * 0.04, height: span * 1.16, via: 'bones' };
  }

  const b2 = new THREE.Box3().setFromObject(model);
  return { minY: b2.min.y, height: Math.max(0.001, b2.max.y - b2.min.y), via: 'bounds' };
}

/**
 * Fuzzy clip resolution, most specific pattern first.
 *
 * Every character pack names its animations differently, and a hard-coded
 * table means a new model silently animates as a T-pose. These patterns cover
 * the common vocabularies; whatever matches first wins, and anything missing
 * falls back to the nearest sensible clip.
 */
const CLIP_PATTERNS = {
  run: [/\brun/i, /jog/i, /sprint/i],
  walk: [/\bwalk/i, /stroll/i],
  idle: [/idle/i, /\bstand/i, /breath/i],
  jump: [/jump/i, /\bhop\b/i, /leap/i],
  fall: [/fall/i, /air/i],
  slide: [/slide/i, /crouch/i, /\broll\b/i, /slip/i, /sit/i],
  death: [/death/i, /\bdie/i, /defeat/i, /\bhit\b/i, /damage/i, /stun/i],
  pose: [/cheer/i, /victory/i, /thumb/i, /celebrat/i, /\bwave\b/i, /dance/i]
};

/** Resolved per model instance; keys match the states used by update(). */
function resolveClips(names) {
  const out = {};
  for (const [key, patterns] of Object.entries(CLIP_PATTERNS)) {
    for (const p of patterns) {
      const hit = names.find((n) => p.test(n));
      if (hit) { out[key] = hit; break; }
    }
  }
  // Remember which were genuine matches: a substituted clip may be wrong to
  // play even though it is better than nothing (a "Sitting" clip standing in
  // for a slide, say, looks worse than the procedural slide pose).
  out.matched = Object.fromEntries(Object.keys(CLIP_PATTERNS).map((k) => [k, !!out[k]]));

  // Sensible substitutions rather than nothing at all.
  out.idle = out.idle || out.walk || out.run || names[0];
  out.run = out.run || out.walk || out.idle;
  out.walk = out.walk || out.run;
  out.jump = out.jump || out.run;
  out.fall = out.fall || out.jump;
  out.slide = out.slide || out.run;
  out.death = out.death || out.idle;
  out.pose = out.pose || out.idle;
  return out;
}

export class CharacterRig {
  /**
   * @param {object} gltf        loaded glTF (shared; the scene is cloned)
   * @param {object} opts        { cosmeticId, ghost, pursuer }
   */
  constructor(gltf, { cosmeticId = 'harbor-standard', ghost = false, pursuer = false } = {}) {
    this.ghost = ghost;
    this.pursuer = pursuer;
    this.isRig = true;

    this.root = new THREE.Group();
    this.tilt = new THREE.Group();        // procedural layer: slide, stumble, lean
    this.root.add(this.tilt);

    this.model = skeletonClone(gltf.scene);
    this.tilt.add(this.model);

    this.model.scale.multiplyScalar(CHARACTER_SCALE * (pursuer ? PURSUER_SCALE : 1));

    this.mats = {};
    this._prepareMaterials();

    // Resolved before anything can play a clip: _ground() below reaches for
    // the idle action, and this used to be assigned after it.
    this.CLIP = resolveClips(gltf.animations.map((a) => a.name));

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    this.clipNames = new Set();
    for (const clip of gltf.animations) {
      this.clipNames.add(clip.name);
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      this.actions[clip.name] = a;
    }
    // Ground the feet: measure the skinned bounds in the idle pose and drop
    // the model so its lowest point sits on y = 0. Done after the mixer exists
    // so the measurement reflects a real pose, not the bind pose.
    this._normalizeHeight(pursuer ? 1.72 : 1.62);
    this._ground();

    this.current = null;
    this.state = 'idle';
    this.stateT = 0;
    this.lean = 0;
    this._play(this.CLIP.idle, 0);

    if (!ghost) { this._buildJetpackGear(); }
    this.setCosmetic(cosmeticId);
    if (pursuer) this._makePursuer();
    if (ghost) this._makeGhost();
    // The ghost is deliberately un-outlined: an ink edge would give it a hard
    // silhouette and it must never read as solid.
    // Crisp skinned shading without blobby silhouette outline

    // Skinned meshes have unreliable bounds under animation; culling them by
    // the original box makes limbs pop out of view at the screen edge.
    this.model.traverse((o) => {
      if (o.isMesh) { o.castShadow = !ghost; o.receiveShadow = false; o.frustumCulled = false; }
    });

    if (!ghost && !pursuer) {
      this.blob = new THREE.Mesh(
        new THREE.CircleGeometry(0.46, 20),
        new THREE.MeshBasicMaterial({ color: 0x120c06, transparent: true, opacity: 0.34, depthWrite: false })
      );
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.position.y = 0.02;
      this.root.add(this.blob);
    }
  }

  /** Sit the character on the ground plane in its current pose. */
  _normalizeHeight(targetH) {
    this.mixer.update(0);
    this.model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    const h = box.max.y - box.min.y;
    if (h > 0.1 && Number.isFinite(h)) {
      const k = targetH / h;
      this.model.scale.multiplyScalar(k);
    }
  }

  _buildJetpackGear() {
    const g = new THREE.Group();
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.35, roughness: 0.25, metalness: 0.45 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.25, metalness: 0.65 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9f1c });
    const innerMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
    this._jpFlames = [];
    for (const sx of [-0.15, 0.15]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.36, 12), tankMat);
      tank.position.set(sx * 0.85, 1.02, -0.20);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), capMat);
      cap.position.set(sx * 0.85, 1.20, -0.20);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.10, 10), capMat);
      nozzle.position.set(sx * 0.85, 0.81, -0.20);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.05, 10), flameMat);
      flame.rotation.x = Math.PI;
      flame.position.set(sx * 0.85, 0.28, -0.20);
      const core = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.36, 8), innerMat);
      core.rotation.x = Math.PI;
      core.position.set(sx * 0.85, 0.58, -0.20);
      g.add(tank, cap, nozzle, flame, core);
      this._jpFlames.push(flame, core);
    }
    g.visible = false;
    this.tilt.add(g);
    this.jetpackGear = g;

    // Smooth translucent glossy Street Shield aura (no wireframe!)
    const sh = new THREE.Mesh(
      new THREE.SphereGeometry(0.96, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.45, transparent: true, opacity: 0.20, roughness: 0.15, depthWrite: false })
    );
    sh.position.set(0, 0.88, 0);
    sh.visible = false;
    this.tilt.add(sh);
    this.shieldBubble = sh;

    // Sculpted Subway Surfers Hoverboard (tapered deck + gold neon stripe + glowing cyan under-thrusters!)
    const board = new THREE.Group();
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.35, roughness: 0.25, metalness: 0.4 });
    const trimMat = new THREE.MeshBasicMaterial({ color: 0xffe04a });
    const thrusterMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
    const bodyDeck = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.07, 1.24), deckMat);
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.07, 14), deckMat);
    nose.position.set(0, 0, 0.62);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.07, 14), deckMat);
    tail.position.set(0, 0, -0.62);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 1.44), trimMat);
    const glowF = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.06, 12), thrusterMat);
    glowF.position.set(0, -0.06, 0.40);
    const glowB = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.06, 12), thrusterMat);
    glowB.position.set(0, -0.06, -0.40);
    board.add(bodyDeck, nose, tail, stripe, glowF, glowB);
    board.position.set(0, -0.04, 0);
    board.visible = false;
    this.tilt.add(board);
    this.rushBoard = board;

    // Real Subway Surfers Handheld Red-and-Silver U-Shaped Coin Magnet held beside Rumi's right hand!
    const mag = new THREE.Group();
    const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 0.4, roughness: 0.3 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x94a3b8, emissiveIntensity: 0.35, roughness: 0.25, metalness: 0.6 });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 8, 16, Math.PI), redMat);
    arc.rotation.x = -Math.PI / 2;
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.15), redMat); leg1.position.set(-0.15, 0, 0.08);
    const leg2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.15), redMat); leg2.position.set(0.15, 0, 0.08);
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.07), tipMat); t1.position.set(-0.15, 0, 0.18);
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.07), tipMat); t2.position.set(0.15, 0, 0.18);
    const pulse = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.17, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
    );
    pulse.position.set(0, 0, 0.26);
    pulse.name = 'magPulse';
    mag.add(arc, leg1, leg2, t1, t2, pulse);
    mag.position.set(-0.42, 1.05, 0.28);
    mag.visible = false;
    this.tilt.add(mag);
    // Real 3D Subway Surfers Red & Silver U-Shaped Coin Magnet hovering beside Rumi's shoulder!
    const magG = new THREE.Group();
    const mRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.5, roughness: 0.25 });
    const mSil = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, emissive: 0xe2e8f0, emissiveIntensity: 0.4, roughness: 0.2, metalness: 0.7 });
    const mArch = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.065, 10, 16, Math.PI), mRed);
    mArch.position.y = 0.05;
    const mLegL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.12), mRed); mLegL.position.set(-0.19, -0.05, 0);
    const mLegR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.12), mRed); mLegR.position.set(0.19, -0.05, 0);
    const mTipL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.13), mSil); mTipL.position.set(-0.19, -0.16, 0);
    const mTipR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.13), mSil); mTipR.position.set(0.19, -0.16, 0);
    magG.add(mArch, mLegL, mLegR, mTipL, mTipR);
    magG.position.set(0.46, 1.38, 0.12);
    magG.visible = false;
    this.tilt.add(magG);
    this.magnetAura = magG;

    // Real 3D Oversized Glowing Neon-Lime & Gold Super Sneakers on Rumi's feet!
    const shoesG = new THREE.Group();
    const sLime = new THREE.MeshStandardMaterial({ color: 0x84cc16, emissive: 0x65a30d, emissiveIntensity: 0.55, roughness: 0.3 });
    const sWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef08a, emissiveIntensity: 0.35, roughness: 0.3 });
    for (const sx of [-0.16, 0.16]) {
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.44), sLime);
      upper.position.set(sx, 0.14, 0.06);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.08, 0.48), sWhite);
      sole.position.set(sx, 0.04, 0.06);
      shoesG.add(upper, sole);
    }
    shoesG.visible = false;
    this.tilt.add(shoesG);
    this.sneakersGear = shoesG;
  }

  _ground() {
    const idle = this.actions[this.CLIP.idle];
    if (idle) { idle.reset().play(); this.mixer.update(0.001); }
    const m = measureRendered(this.model);
    if (Number.isFinite(m.minY)) this.model.position.y -= m.minY;
    log.info('character ready', {
      scale: +this.model.scale.x.toFixed(3),
      height: +m.height.toFixed(2),
      width: +((m.maxX ?? 0) - (m.minX ?? 0)).toFixed(2),
      via: m.via
    });
    if (idle) idle.stop();
  }

  /** Clone the shared materials so tinting one character cannot tint them all. */
  _prepareMaterials() {
    const seen = new Map();
    this.model.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const apply = (m) => {
        if (seen.has(m.uuid)) return seen.get(m.uuid);
        const c = m.clone();
        c.envMapIntensity = 0.85;
        seen.set(m.uuid, c);
        if (m.name) this.mats[m.name] = c;
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(apply) : apply(o.material);
    });
  }

  /**
   * The courier's delivery pack, parented to the Torso bone so it moves with
   * the animation. This is what keeps the silhouette a *courier* rather than a
   * generic character, and the capsule window is the story object.
   */
  _attachPack(c) {
    let torso = null;
    this.model.traverse((o) => { if (!torso && o.isBone && o.name === 'Torso') torso = o; });
    if (!torso) { log.warn('torso bone not found — pack not attached'); return; }

    const pack = new THREE.Group();
    const inv = 1 / (this.model.scale.x || 1);
    const kiteG = new THREE.Group();
    const kiteMat = new THREE.MeshStandardMaterial({
      color: 0xffd23f, emissive: 0xff9f1c, emissiveIntensity: 0.45, roughness: 0.25, side: THREE.DoubleSide
    });
    const diamond = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.03), kiteMat);
    diamond.rotation.z = Math.PI / 4;
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.02), new THREE.MeshStandardMaterial({ color: 0xff3b6b, roughness: 0.4 }));
    t1.position.set(-0.07, -0.32, -0.02); t1.rotation.z = 0.22;
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.02), new THREE.MeshStandardMaterial({ color: 0x00d2ff, roughness: 0.4 }));
    t2.position.set(0.07, -0.30, -0.02); t2.rotation.z = -0.22;
    kiteG.add(diamond, t1, t2);
    kiteG.position.set(0, 0.24, -0.14);
    kiteG.rotation.x = -0.16;
    pack.add(kiteG);
    this.shahiKite = kiteG;
    pack.scale.setScalar(inv * 0.9);
    pack.position.set(0, 0.1, -0.52);

    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.4, 0.2),
      new THREE.MeshStandardMaterial({ color: c.pack, roughness: 0.6, metalness: 0.15 })
    );
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(0.37, 0.07, 0.23),
      new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.45, emissive: c.accent, emissiveIntensity: 0.3 })
    );
    trim.position.y = -0.17;
    const capsule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: c.capsule, emissive: c.capsule, emissiveIntensity: 2.4, roughness: 0.2 })
    );
    capsule.rotation.x = Math.PI / 2;
    capsule.position.set(0, 0.04, -0.12);
    pack.add(shell, trim, capsule);
    torso.add(pack);

    this.pack = pack;
    this.packMats = { shell: shell.material, trim: trim.material, capsule: capsule.material };
  }

  _makePursuer() {
    // The Reclaimer: same chassis, read as hostile — darker, hot emissive trim,
    // permanently angry face, and a little bigger than the courier.
    for (const m of Object.values(this.mats)) {
      m.color.multiplyScalar(0.35);
      m.emissive = new THREE.Color(0x3a0b06);
      m.emissiveIntensity = 0.6;
      m.roughness = 0.45;
      m.metalness = 0.5;
    }
    if (this.mats.Main) {
      this.mats.Main.color.setHex(0x3a1410);
      this.mats.Main.emissive.setHex(0xc4321a);
      this.mats.Main.emissiveIntensity = 1.3;
    }
    this.model.traverse((o) => {
      if (o.isMesh && o.morphTargetDictionary && 'Angry' in o.morphTargetDictionary) {
        o.morphTargetInfluences[o.morphTargetDictionary.Angry] = 1;
      }
    });
    // a hot eye glow so it is legible against the dark flood behind it
    const glow = new THREE.PointLight(0xff5a2a, 6, 7, 2);
    glow.position.set(0, 1.5, 0.3);
    this.root.add(glow);
    this.glow = glow;
  }

  _makeGhost() {
    const gm = new THREE.MeshBasicMaterial({
      color: 0x8fd3c7, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.FrontSide
    });
    this.ghostMat = gm;
    this.model.traverse((o) => { if (o.isMesh) { o.material = gm; o.castShadow = false; o.renderOrder = 2; } });
  }

  setCosmetic(id) {
    if (this.ghost || this.pursuer) return;
    const c = cosmeticById(id);
    this.model.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (!m || !m.color) continue;
        if (m.name === 'Purple') { m.color.setHex(c.jacket); m.roughness = 0.52; }
        else if (m.name === 'LightBlue') { m.color.setHex(c.trousers); m.roughness = 0.72; }
        else if (m.name === 'White') { m.color.setHex(0xffffff); m.roughness = 0.45; }
        else if (m.name === 'Skin') { m.color.setHex(0xe5a87a); m.roughness = 0.6; }
        else if (m.name === 'Hair') { m.color.setHex(0x1b1512); m.roughness = 0.65; }
      }
    });
    // Main = body panels, Grey = frame, Black = joints.
    this.mats.Main?.color.setHex(c.jacket);
    this.mats.Grey?.color.setHex(c.trousers);
    this.mats.Black?.color.setHex(c.shoes);
    if (this.packMats) {
      this.packMats.shell.color.setHex(c.pack);
      this.packMats.trim.color.setHex(c.accent);
      this.packMats.trim.emissive.setHex(c.accent);
      this.packMats.capsule.color.setHex(c.capsule);
      this.packMats.capsule.emissive.setHex(c.capsule);
    }
  }

  _play(name, fade = 0.18, { once = false, timeScale = 1 } = {}) {
    const next = this.actions[name];
    if (!next || next === this.current) {
      if (next) next.timeScale = timeScale;
      return;
    }
    next.reset();
    next.timeScale = timeScale;
    if (once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
    else next.setLoop(THREE.LoopRepeat, Infinity);
    next.fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = next;
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateT = 0;
  }

  /** Same signature as the procedural Courier. */
  update(dt, s = {}) {
    const mode = s.mode || 'run';
    this.setState(mode);
    this.stateT += dt;
    const speed = Math.max(0, s.speed || 0);

    // lane lean on the procedural layer, so it composes with any clip
    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 12);
    this.root.rotation.z = this.lean * (s.jetpack ? 0.36 : 0.22);
    this.tilt.rotation.y = this.lean * 0.24;

    let tiltX = 0;
    let dropY = 0;

    switch (mode) {
      case 'run': {
        if (s.rickshaw || s.boost) {
          // Real Subway Surfers Hoverboard Sideways Surfing Stance: planted sideways on the hovering board, carving smoothly!
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.45 });
          this.tilt.rotation.y = 0.58 + this.lean * 0.35;
          tiltX = 0.14;
          dropY = 0.24 + Math.sin(performance.now() * 0.009) * 0.05;
        } else {
          this._play(this.CLIP.run, 0.10, { timeScale: THREE.MathUtils.clamp(speed / 7.2, 1.85, 3.6) });
          tiltX = 0.06;
        }
        break;
      }
      case 'air': {
        if (s.jetpack) {
          this._play(this.CLIP.idle, 0.10, { timeScale: 0.5 });
          // Horizontal mid-air hovering Superman pose facing forward down the course!
          tiltX = 1.18;
          dropY = 0.35 + Math.sin(performance.now() * 0.008) * 0.12;
        } else {
          if (this.CLIP.matched?.jump) {
            this._play(this.CLIP.jump, 0.06, { once: true, timeScale: 1.25 });
          } else {
            this._play(this.CLIP.run, 0.06, { timeScale: 0.48 });
          }
          tiltX = (s.vy ?? 0) > 0 ? 0.22 : -0.10;
        }
        break;
      }
      case 'slide': {
        if (this.CLIP.matched?.slide) {
          this._play(this.CLIP.slide, 0.06, { once: true, timeScale: 1.65 });
          tiltX = 0;
          dropY = 0;
        } else {
          this._play(this.CLIP.run, 0.08, { timeScale: 0.35 });
          const k = Math.min(1, this.stateT * 9);
          tiltX = -1.15 * k;
          dropY = -0.62 * k;
        }
        break;
      }
      case 'stumble': {
        this._play(this.actions['CharacterArmature|HitRecieve'] ? 'CharacterArmature|HitRecieve' : this.CLIP.walk, 0.06, { timeScale: 1.6 });
        tiltX = 0.42;
        this.root.rotation.z += Math.sin(this.stateT * 26) * 0.14;
        break;
      }
      case 'crash': {
        this._play(this.CLIP.death, 0.1, { once: true, timeScale: 1.1 });
        break;
      }
      case 'glance': {
        this._play(this.CLIP.run, 0.10, { timeScale: THREE.MathUtils.clamp(speed / 7.2, 1.85, 3.6) });
        this.tilt.rotation.y = (Math.sign(s.lean || 1) || 1) * 0.45 * Math.min(1, this.stateT * 5);
        break;
      }
      case 'pose': {
        this._play(this.CLIP.pose, 0.25);
        break;
      }
      case 'idle':
      default: {
        this._play(this.CLIP.idle, 0.25);
        break;
      }
    }

    this.tilt.rotation.x += (tiltX - this.tilt.rotation.x) * Math.min(1, dt * 14);
    this.tilt.position.y += (dropY - this.tilt.position.y) * Math.min(1, dt * 14);

    if (this.jetpackGear) {
      this.jetpackGear.visible = !!s.jetpack;
      if (s.jetpack && this._jpFlames) {
        const f = 0.85 + Math.sin(performance.now() * 0.045) * 0.25;
        for (const fl of this._jpFlames) fl.scale.set(1, f, 1);
      }
    }
    if (this.shieldBubble) {
      this.shieldBubble.visible = !!s.shield;
      if (s.shield) this.shieldBubble.rotation.y += dt * 1.8;
    }
    if (this.rushBoard) {
      const riding = !!s.rickshaw && !s.jetpack;
      this.rushBoard.visible = riding;
      if (riding) {
        this.rushBoard.position.y = 0.14 + Math.sin(performance.now() * 0.012) * 0.04;
        this.rushBoard.rotation.z = this.lean * 0.24;
        if (this._boardFlames) {
          const bf = 0.8 + Math.sin(performance.now() * 0.05) * 0.28;
          for (const fl of this._boardFlames) fl.scale.set(1, bf, 1);
        }
      }
    }
    if (this.boostAura) {
      this.boostAura.visible = !!s.boost && !s.jetpack;
      if (this.boostAura.visible && this._boostRings) {
        const t = performance.now() * 0.016;
        this._boostRings.forEach((r, i) => {
          r.rotation.z = t * (i % 2 === 0 ? 1 : -1);
          r.scale.setScalar(0.92 + Math.sin(t * 1.5 + i) * 0.10);
        });
      }
    }
    if (this.magnetAura) {
      this.magnetAura.visible = !!s.magnet;
      if (s.magnet) {
        const t = performance.now() * 0.01;
        this.magnetAura.position.y = 1.04 + Math.sin(t * 0.9) * 0.05;
        const p = this.magnetAura.getObjectByName('magPulse');
        if (p) {
          const k = (t * 0.35) % 1;
          p.scale.setScalar(0.6 + k * 1.4);
          p.material.opacity = (1 - k) * 0.85;
        }
      }
    }
    if (this.sneakersGear) this.sneakersGear.visible = !!s.sneakers;
    if (this.magnetAura && s.magnet) {
      this.magnetAura.rotation.y += dt * 3.8;
      this.magnetAura.position.y = 1.38 + Math.sin(performance.now() * 0.01) * 0.08;
    }
    if (this.rushBoard && (s.rickshaw || s.boost) && !s.jetpack) {
      this.tilt.rotation.y = 0.48 + this.lean * 0.25;
      this.tilt.position.y = Math.max(this.tilt.position.y, 0.14);
    }
    this.mixer.update(dt);

    if (this.blob) {
      const air = Math.max(0, (s.y || 0) - (s.groundY || 0));
      this.blob.position.y = 0.02 - (s.y || 0);
      this.blob.material.opacity = Math.max(0.05, 0.34 - air * 0.12);
      this.blob.scale.setScalar(Math.max(0.5, 1 - air * 0.12));
    }
    if (this.glow) this.glow.intensity = 4 + Math.sin(this.stateT * 11) * 2.5;
  }

  dispose() {
    this.mixer?.stopAllAction();
    for (const m of Object.values(this.mats)) m.dispose?.();
    this.ghostMat?.dispose();
    if (this.packMats) for (const m of Object.values(this.packMats)) m.dispose();
    this.blob?.geometry.dispose();
    this.blob?.material.dispose();
  }
}
