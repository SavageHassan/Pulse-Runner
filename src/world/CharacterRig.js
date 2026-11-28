import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { addOutline } from './Outline.js';
import { cosmeticById } from '../game/Cosmetics.js';
import { log } from '../core/Log.js';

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
    if (!(await modelExists(PLAYER_URL))) {
      log.info(`no custom character at ${PLAYER_URL} — using the built-in courier`);
      return null;
    }
    const custom = await tryLoad(PLAYER_URL, 10000);
    if (custom) {
      log.info('using dropped-in character', {
        clips: custom.animations.map((a) => a.name).join(', ') || '(none)'
      });
    }
    return custom;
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
    this._ground();

    this.current = null;
    this.state = 'idle';
    this.stateT = 0;
    this.lean = 0;
    this._play(this.CLIP.idle, 0);

    if (!ghost) this._attachPack(cosmeticById(cosmeticId));
    this.setCosmetic(cosmeticId);
    if (pursuer) this._makePursuer();
    if (ghost) this._makeGhost();
    // The ghost is deliberately un-outlined: an ink edge would give it a hard
    // silhouette and it must never read as solid.
    if (!ghost) addOutline(this.model, { ratio: pursuer ? 0.05 : 0.04 });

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
    this.root.rotation.z = -this.lean * 0.26;
    this.tilt.rotation.y = this.lean * 0.22;

    let tiltX = 0;
    let dropY = 0;

    switch (mode) {
      case 'run': {
        // Clip cadence follows real speed so the feet do not skate.
        this._play(this.CLIP.run, 0.15, { timeScale: THREE.MathUtils.clamp(speed / 14, 0.75, 2.1) });
        tiltX = 0.06;
        break;
      }
      case 'air': {
        this._play(this.CLIP.jump, 0.08, { once: true, timeScale: 1.25 });
        tiltX = (s.vy ?? 0) > 0 ? 0.16 : -0.06;
        break;
      }
      case 'slide': {
        // Use a real slide clip when the model has one; otherwise hold a
        // slowed run and lay the character back procedurally.
        if (this.CLIP.matched?.slide) this._play(this.CLIP.slide, 0.08, { timeScale: 1 });
        else this._play(this.CLIP.run, 0.08, { timeScale: 0.35 });
        const k = Math.min(1, this.stateT * 9);
        tiltX = -1.15 * k;
        dropY = -0.62 * k;
        break;
      }
      case 'stumble': {
        this._play(this.CLIP.walk, 0.08, { timeScale: 2.2 });
        tiltX = 0.42;
        this.root.rotation.z += Math.sin(this.stateT * 26) * 0.14;
        break;
      }
      case 'crash': {
        this._play(this.CLIP.death, 0.1, { once: true, timeScale: 1.1 });
        break;
      }
      case 'glance': {
        this._play(this.CLIP.run, 0.15, { timeScale: THREE.MathUtils.clamp(speed / 14, 0.75, 2.1) });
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
