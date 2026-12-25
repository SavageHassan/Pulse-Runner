import { softShadowMaterial } from './SoftShadow.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { addOutline } from './Outline.js';
import { upgradeCharacterMaterials, createDupattaTexture } from './CharacterRealism.js';
import { buildFittedGear, disposeFittedGear } from './FittedGear.js';
import { sculptRex } from './Rex.js';
import { cosmeticById, characterMeta } from '../game/Cosmetics.js';
import { log } from '../core/Log.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { aim } from './LahoreCrowd.js';
import { buildPatang } from './Patang.js';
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
/** Play speed for a run clip whose feet come down on the music: four steps to a beat, two for the heavy T. rex. */
export function onBeat(action, own, beat) {
  const length = action?.getClip().duration;
  if (!length) return own;
  const steps = 2 * own / length / beat.perSecond >= 3 ? 4 : 2;
  // A foot lands 0.39 and 0.89 of the way through every run clip
  const off = beat.at * steps - (2 * (action.time / length - 0.39)), late = off - Math.round(off);
  return steps * beat.perSecond * length / 2 * (1 + 0.25 * late);
}

const CHARACTER_SCALE = 0.62;   // ~1.3 m tall mid-stride, inside the 2.3 m lane
const PURSUER_SCALE = 1.0;       // the Reclaimer is a little bigger than the courier

let loadPromise = null;
let sharedDraco = null;
function createGltfLoader() {
  const loader = new GLTFLoader();
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath('./draco/');
  }
  loader.setDRACOLoader(sharedDraco);
  return loader;
}

/** Decodes an embedded gzip+base64 GLB injected for standalone Canvas builds. */
async function getEmbeddedGlbBuffer(url) {
  const b64 = typeof globalThis !== 'undefined' && globalThis.__EMBEDDED_GLBS__?.[url];
  if (!b64) return null;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (typeof DecompressionStream !== 'undefined' && bytes[0] === 0x1f && bytes[1] === 0x8b) {
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      return await new Response(ds.readable).arrayBuffer();
    }
    return bytes.buffer;
  } catch (err) {
    log.warn('embedded GLB decode error', url, err?.message || err);
    return null;
  }
}

/** Loads (and caches) the character glTF. Resolves to null on any failure. */
async function tryLoad(url, timeoutMs = 12000) {
  const embedded = await getEmbeddedGlbBuffer(url);
  if (embedded) {
    return new Promise((resolve) => {
      try {
        createGltfLoader().parse(
          embedded,
          '',
          (gltf) => resolve(gltf),
          (err) => { log.warn('embedded GLB parse error', url, err?.message || err); resolve(null); }
        );
      } catch (err) {
        log.warn('embedded GLB parse catch', url, err?.message || err);
        resolve(null);
      }
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const timer = setTimeout(() => { log.warn('tryLoad timeout', url); done(null); }, timeoutMs);
    try {
      createGltfLoader().load(
        url,
        (gltf) => { clearTimeout(timer); done(gltf); },
        undefined,
        (err) => { clearTimeout(timer); log.warn('tryLoad error', url, err?.message || err); done(null); }
      );
    } catch (err) { clearTimeout(timer); log.warn('tryLoad catch', url, err?.message || err); done(null); }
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
  if (typeof globalThis !== 'undefined' && globalThis.__EMBEDDED_GLBS__?.[url]) return true;
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (res.status === 405 || res.status === 501) return true;
    if (!res.ok) return false;
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/html')) return false;
    const len = Number(res.headers.get('content-length') || 0);
    return !(len > 0 && len < 1024);        // an HTML error page is tiny
  } catch {
    // On file:// or restricted servers where HEAD throws, let GLTFLoader attempt the load directly
    return true;
  }
}

const gltfUrlCache = new Map();

/**
 * Load the base rigged courier glTF (`player.glb` or baked fallback).
 * Also caches by URL and exposes `loadCharacterGltfForCosmetic(cosmeticId)`
 * so every runner in the roster can load its own distinct 3D GLB model.
 */
export function loadCharacterModel() {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    // 1. Prefer instant baked CC0 Hoodie Character when bundled (avoids 10s stalls on file:// or slow dev)
    //
    // Imported dynamically so its ~1.9 MB of base64 becomes its own chunk
    // instead of being parsed as part of the main bundle on every load. Load
    // order is unchanged: this is still tried before the network copy.
    const BAKED_PLAYER_GLB_B64 = await import('./BakedPlayerGlb.js')
      .then((m) => m.BAKED_PLAYER_GLB_B64)
      .catch(() => null);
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
          gltf._url = PLAYER_URL;
          gltfUrlCache.set(PLAYER_URL, Promise.resolve(gltf));
          log.info('character', 'baked CC0 Hoodie Character loaded', { clips: gltf.animations?.length || 0 });
          return gltf;
        }
      } catch (e) {
        log.warn('character', 'baked GLB parse failed', { err: e?.message });
      }
    }
    // 2. Local repo player.glb
    if (await modelExists(PLAYER_URL)) {
      const local = await tryLoad(PLAYER_URL, 4000);
      if (local) {
        local._url = PLAYER_URL;
        gltfUrlCache.set(PLAYER_URL, Promise.resolve(local));
        log.info('using local rigged GLB character', {
          clips: local.animations.map((a) => a.name).join(', ') || '(none)'
        });
        return local;
      }
    }
    // 2. Fallback to CC0 Quaternius GLB on public CORS CDN
    const remote = await tryLoad(CDN_PLAYER_URL, 12000);
    if (remote) {
      remote._url = CDN_PLAYER_URL;
      gltfUrlCache.set(CDN_PLAYER_URL, Promise.resolve(remote));
      log.info('using CC0 rigged GLB character from CDN', {
        clips: remote.animations.map((a) => a.name).join(', ') || '(none)'
      });
      return remote;
    }
    return null;
  })();
  return loadPromise;
}

const RPM_ANIM_URLS = {
  rpm_f: {
    Idle: './models/anims/rpm_f_idle.glb',
    Run: './models/anims/rpm_f_run.glb',
    Jump: './models/anims/rpm_f_jump.glb',
    Slide: './models/anims/rpm_f_slide.glb',
    Pose: './models/anims/rpm_f_pose.glb'
  },
  rpm_m: {
    Idle: './models/anims/rpm_m_idle.glb',
    Run: './models/anims/rpm_m_run.glb',
    Jump: './models/anims/rpm_m_jump.glb',
    Slide: './models/anims/rpm_f_slide.glb',
    Pose: './models/anims/rpm_m_pose.glb'
  }
};
const rpmAnimPackCache = new Map();

function stripRootHorizontalDrift(clip) {
  for (const t of clip.tracks) {
    if (/Hips\.position$/i.test(t.name) && t.values && t.values.length >= 3) {
      const x0 = t.values[0];
      const z0 = t.values[2];
      for (let i = 0; i < t.values.length; i += 3) {
        t.values[i] = x0;
        t.values[i + 2] = z0;
      }
    }
  }
  return clip;
}

async function loadRpmAnimPack(packName) {
  const urls = RPM_ANIM_URLS[packName];
  if (!urls) return [];
  if (!rpmAnimPackCache.has(packName)) {
    const p = (async () => {
      const entries = await Promise.all(
        Object.entries(urls).map(async ([clipKey, clipUrl]) => {
          if (!(await modelExists(clipUrl))) return null;
          const gltf = await tryLoad(clipUrl, 12000);
          const raw = gltf?.animations?.[0];
          if (!raw) return null;
          const c = raw.clone();
          c.name = clipKey;
          return stripRootHorizontalDrift(c);
        })
      );
      const clips = entries.filter(Boolean);
      if (clips.length === 0) rpmAnimPackCache.delete(packName);
      return clips;
    })();
    rpmAnimPackCache.set(packName, p);
  }
  return rpmAnimPackCache.get(packName);
}

/**
 * Loads (and caches) the distinct GLB model assigned to `cosmeticId`.
 * Ready Player Me avatars receive exact Mixamo-skeleton RPM animation packs;
 * never share `player.glb` clips onto unrelated armatures.
 */
export async function loadCharacterGltfForCosmetic(cosmeticId) {
  const meta = characterMeta(cosmeticId);
  const url = meta?.modelUrl || PLAYER_URL;
  if (url === PLAYER_URL) return loadCharacterModel();

  const packName = meta?.animPack || '';
  const cacheKey = `${url}|${packName}`;

  if (!gltfUrlCache.has(cacheKey)) {
    const p = (async () => {
      let effectiveUrl = url;
      let effectivePack = packName;
      let ok = await modelExists(effectiveUrl);
      if (!ok) {
        // Female runners (Mehak, Areeba, Noor, Hira) fall back to the female RPM GLB + rpm_f anims instead of the male hoodie!
        const isFemaleStyle = effectivePack === 'rpm_f' || ['zara', 'mehak', 'areeba', 'noor', 'hira_punk'].includes(meta?.modelStyle);
        const femaleFallback = './models/characters/zara_rpm.glb';
        const maleFallback = './models/characters/sherry_hero.glb';
        if (isFemaleStyle && effectiveUrl !== femaleFallback && await modelExists(femaleFallback)) {
          effectiveUrl = femaleFallback;
          effectivePack = 'rpm_f';
          ok = true;
        } else if (!isFemaleStyle && effectiveUrl !== maleFallback && await modelExists(maleFallback)) {
          effectiveUrl = maleFallback;
          effectivePack = 'rpm_m';
          ok = true;
        }
      }
      if (!ok) {
        gltfUrlCache.delete(cacheKey);
        return loadCharacterModel();
      }
      const [gltf, packAnims] = await Promise.all([
        tryLoad(effectiveUrl, 14000),
        effectivePack === 'player'
          ? loadCharacterModel().then((pg) => pg?.animations || [])
          : (effectivePack ? loadRpmAnimPack(effectivePack) : Promise.resolve([]))
      ]);
      if (!gltf?.scene) {
        gltfUrlCache.delete(cacheKey);
        return loadCharacterModel();
      }
      const anims = (gltf.animations && gltf.animations.length > 0)
        ? gltf.animations
        : packAnims;
      return {
        scene: gltf.scene,
        animations: anims,
        _url: url
      };
    })();
    gltfUrlCache.set(cacheKey, p);
  }
  return gltfUrlCache.get(cacheKey);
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
  run: [/running_a/i, /(?:^|[|_ \-.])run(?:ning)?(?:$|[|_ \-.])/i, /(?:^|[|_ \-.])run/i, /jog/i, /sprint/i],
  walk: [/(?:^|[|_ \-.])walk(?:ing_a|ing)?/i, /stroll/i],
  idle: [/idle_neutral/i, /unarmed_idle/i, /(?:^|[|_ \-.])idle(?:$|[|_ \-.])/i, /idle/i, /(?:^|[|_ \-.])stand/i, /breath/i],
  jump: [/(?:^|[|_ \-.])jump(?:_full_short|_start)?/i, /(?:^|[|_ \-.])hop/i, /leap/i],
  fall: [/fall/i, /jump_idle/i],
  slide: [/dodge_forward/i, /(?:^|[|_ \-.])roll(?:$|[|_ \-.])/i, /slide/i, /crouch/i, /sneak/i, /slip/i],
  death: [/death_a$/i, /(?:^|[|_ \-.])death/i, /(?:^|[|_ \-.])die/i, /defeat/i, /recievehit/i, /hit_a/i, /damage/i, /stun/i],
  interact: [/interact/i, /pickup/i, /grab/i],
  pose: [/cheer/i, /victory/i, /thumb/i, /celebrat/i, /(?:^|[|_ \-.])wave(?:$|[|_ \-.])/i, /samba/i, /dance/i]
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
  out.interact = out.interact || out.pose;
  return out;
}


let glowTex = null;
/** A soft pool of light. */
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = 64;
  const g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#777'); g.addColorStop(1, '#000');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (glowTex = new THREE.CanvasTexture(c));
}
export class CharacterRig {
  /**
   * @param {object} gltf        loaded glTF (shared; the scene is cloned)
   * @param {object} opts        { cosmeticId, ghost, pursuer, warden }
   */
  constructor(gltf, { cosmeticId = 'harbor-standard', ghost = false, pursuer = false, warden = false } = {}) {
    this.ghost = ghost;
    this.pursuer = pursuer;
    this.warden = warden;
    this.isRig = true;
    const meta = characterMeta(cosmeticId);
    this.modelStyle = warden ? (warden === 'patrol' ? 'patrol' : 'warden') : (meta?.modelStyle || 'rumi');
    this._runCadence = meta?.runCadence || 1.0;
    this._runTilt = meta?.runTilt ?? 0.06;
    this._leanMul = meta?.leanMul || 1.0;
    this.modelUrl = gltf._url || meta?.modelUrl || PLAYER_URL;
    this._hasCustomGlb = (!warden && !pursuer && this.modelUrl !== PLAYER_URL);
    this._isMixamoRpm = /zara_rpm|bilal_hoodie|mehak_basant|ustad_rpm|sherry_hero|chacha_soldier|tariq_xbot/i.test(this.modelUrl || '');

    this.root = new THREE.Group();
    this.tilt = new THREE.Group();        // procedural layer: slide, stumble, lean
    this.root.add(this.tilt);

    this.model = skeletonClone(gltf.scene);
    const isChachaGlb = /chacha_soldier/i.test(this.modelUrl || '');
    const facingYaw = meta?.facingYaw ?? (isChachaGlb ? Math.PI : 0);
    if (!pursuer && facingYaw) {
      this.model.rotation.y = facingYaw;
    }
    this.tilt.add(this.model);
    if (meta?.modelStyle === 'dino') {
      const skins = [];
      this.model.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
      if (skins.length) sculptRex(skins);
    }

    // Hide any weapon/prop submeshes baked into fantasy/cyber GLBs so runners stay unarmed
    this.model.traverse((o) => {
      if (o.name && /(sword|weapon|blade|dagger|knife|crossbow|quiver|throwable|axe|shield|wand|staff|spellbook|mug|gun|pistol|rifle|_offhand)/i.test(o.name)) {
        o.visible = false;
      }
    });

    this.mats = {};
    if (!ghost && !pursuer && !warden) this._rimUniforms = createCharacterRimUniforms();
    this._prepareMaterials();

    this.CLIP = resolveClips((gltf.animations || []).map((a) => a.name));

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    this.clipNames = new Set();
    for (const clip of (gltf.animations || [])) {
      this.clipNames.add(clip.name);
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      this.actions[clip.name] = a;
    }

    // Only player.glb's native full-rotation Roll clip actually somersaults; rpm_f_slide.glb is a crouch-walk and Dodge_Forward barely leans.
    this._hasTrueRollClip = !this._hasCustomGlb
      && /(?:^|[|_ \-.])roll(?:$|[|_ \-.])/i.test(this.CLIP.slide || '')
      && !!this.actions[this.CLIP.slide];

    const targetH = warden ? 1.78 : (pursuer ? 1.72 : (meta?.targetHeight || 1.64));
    this._targetH = targetH;
    this._normalizeHeight(targetH);
    this._ground();

    this.current = null;
    this.state = 'idle';
    this.stateT = 0;
    this.lean = 0;
    this._lastRollSeq = -1;
    this._wasProcRolling = false;
    this._play(this.CLIP.idle, 0);

    this._cacheBones();
    if (!ghost && !warden && !pursuer) {
      this._buildJetpackGear();
      this._buildStreetOutfit();
    }
    if (warden) this._makeWarden();
    else this.setCosmetic(cosmeticId);
    if (pursuer) this._makePursuer();
    if (ghost) this._makeGhost();

    this.model.traverse((o) => {
      if (o.isMesh) { o.castShadow = !ghost; o.receiveShadow = false; o.frustumCulled = false; }
    });

    if (!ghost && !pursuer) {
      this.blob = new THREE.Mesh(
        new THREE.PlaneGeometry(1.25, 1.25),
        softShadowMaterial(0.6)
      );
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.position.y = 0.02;
      this.root.add(this.blob);
    }
  }

  /** Scale rendered character cleanly to `targetH` meters using actual skinned/bone bounds. */
  _normalizeHeight(targetH) {
    const idle = this.actions[this.CLIP.idle];
    if (idle) { idle.reset().play(); this.mixer.update(0.02); }
    else { this.mixer.update(0); }
    this.model.updateMatrixWorld(true);
    const m = measureRendered(this.model);
    if (m.height > 0.05 && Number.isFinite(m.height)) {
      let k = targetH / m.height;
      if (this.modelStyle === 'robot') {
        const b = new THREE.Box3().setFromObject(this.model);
        const bh = b.max.y - b.min.y;
        if (bh > 0.2) k = targetH / bh;
      }
      this.model.scale.multiplyScalar(k);
    }
    if (idle) idle.stop();
  }

  _cacheBones() {
    this._bones = {};
    this._bonesLower = {};
    this._bonesNormalized = {};
    this._footMeshes = [];
    this.model.traverse((o) => {
      if (o.isBone && o.name) {
        this._bones[o.name] = o;
        const low = o.name.toLowerCase();
        this._bonesLower[low] = o;
        this._bonesNormalized[low.replace(/[:.\s_-]/g, '')] = o;
        o.userData._restQuat = o.quaternion.clone();
      }
      if (o.isSkinnedMesh && /feet|shoe|boot/i.test(o.name)) this._footMeshes.push(o);
    });
    this._posedLastFrame = new Set();
    this._limbs = this._legLen = this._footRest = this._feet = null;
    this._tmpV0 = new THREE.Vector3();
    this._tmpV1 = new THREE.Vector3();
    this._tmpQ0 = new THREE.Quaternion();
    this._tmpQ1 = new THREE.Quaternion();
    this._tmpQ2 = new THREE.Quaternion();
    this.head = this._getBone('Head', 'head', 'mixamorig:Head', 'mixamorigHead');
    // Where each ankle sits, and how the foot lies flat, standing at ease
    this.root.updateMatrixWorld(true);
    const flat = this.tilt.getWorldQuaternion(new THREE.Quaternion()).invert();
    this._footRest = Object.fromEntries(['L', 'R'].map((side) => {
      const foot = this._limb('leg', side)[2];
      if (!foot) return [side, null];
      const pos = this.tilt.worldToLocal(foot.getWorldPosition(new THREE.Vector3()));
      return [side, { pos, quat: foot.getWorldQuaternion(new THREE.Quaternion()).premultiply(flat) }];
    }));
    this.chest = this._getBone('Chest', 'Torso', 'Torso_1', 'Shoulders', 'chest', 'Spine2', 'mixamorig:Spine2', 'mixamorigSpine2', 'mixamorig:Spine1', 'spine');
  }

  _getBone(...names) {
    for (const n of names) {
      if (this._bones?.[n]) return this._bones[n];
      const low = String(n).toLowerCase();
      if (this._bonesLower?.[low]) return this._bonesLower[low];
      const norm = low.replace(/[:.\s_-]/g, '');
      if (this._bonesNormalized?.[norm]) return this._bonesNormalized[norm];
    }
    return null;
  }

  /** Rotate a skinned bone around an exact axis in `this.tilt` local frame after mixer update. */
  /**
   * Remember where the clip put a bone before it is posed by hand. The mixer only
   * writes values that change, so on a frozen frame this is all there is to go back to.
   */
  _keep(bone) {
    if (!this._posedLastFrame || this._posedLastFrame.has(bone)) return;
    (bone.userData._restQuat ||= new THREE.Quaternion()).copy(bone.quaternion);
    this._posedLastFrame.add(bone);
  }

  _rotateBoneInTilt(bone, ax, ay, az, angle) {
    if (!bone || Math.abs(angle) < 0.001) return;
    this._keep(bone);
    this.tilt.getWorldQuaternion(this._tmpQ0);
    bone.getWorldQuaternion(this._tmpQ1);
    this._tmpV1.set(ax, ay, az).normalize().applyQuaternion(this._tmpQ0).applyQuaternion(this._tmpQ1.invert());
    this._tmpQ2.setFromAxisAngle(this._tmpV1, angle);
    bone.quaternion.multiply(this._tmpQ2);
    bone.updateMatrixWorld(true);
  }

  _boneInvScale(bone) {
    if (!bone) return 1;
    bone.getWorldScale(this._tmpV0);
    return 1 / Math.max(0.0005, this._tmpV0.x);
  }

  _alignToTiltSpace(bone, worldPosInTilt) {
    const tiltQ = new THREE.Quaternion();
    const boneQ = new THREE.Quaternion();
    this.tilt.updateMatrixWorld(true);
    this.tilt.getWorldQuaternion(tiltQ);
    bone.getWorldQuaternion(boneQ);
    const holder = new THREE.Group();
    holder.quaternion.copy(boneQ).invert().multiply(tiltQ);
    const invS = this._boneInvScale(bone);
    holder.scale.setScalar(invS);
    const wPos = worldPosInTilt.clone();
    this.tilt.localToWorld(wPos);
    bone.worldToLocal(wPos);
    holder.position.copy(wPos);
    bone.add(holder);
    return holder;
  }

  _buildJetpackGear() {
    this._boneAttachedSneakers = false;
    this._boneAttachedMagnet = false;

    const makeWingGeo = () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.lineTo(0.19, 0.12);
      s.lineTo(0.12, 0.035);
      s.lineTo(0.18, 0.01);
      s.lineTo(0.10, -0.04);
      s.lineTo(0.14, -0.075);
      s.lineTo(0, -0.05);
      s.closePath();
      return new THREE.ExtrudeGeometry(s, {
        depth: 0.016, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2
      });
    };

    // 1. Enchanted Sheesh Mahal Flying Carpet (replaces jetpack thrusters — Rumi surfs atop!)
    const g = new THREE.Group();
    const assets = getLahoreAssets();
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.35, roughness: 0.22, metalness: 0.78 });
    const rubyTrim = new THREE.MeshStandardMaterial({ color: 0xbe123c, emissive: 0x881337, emissiveIntensity: 0.28, roughness: 0.32 });
    const mirrorGlow = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const outerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xff6b00, transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false
    });

    this._carpetStrips = [];
    this._carpetTassels = [];
    const stripGeo = new RoundedBoxGeometry(0.92, 0.044, 0.28, 2, 0.015);
    const zSlices = [-0.48, -0.24, 0, 0.24, 0.48];
    for (let i = 0; i < zSlices.length; i++) {
      const strip = new THREE.Mesh(stripGeo, assets.flyingCarpet);
      strip.position.set(0, 0.06, zSlices[i]);
      g.add(strip);
      this._carpetStrips.push(strip);
    }
    for (const sx of [-0.47, 0.47]) {
      const rail = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.048, 1.24, 2, 0.014), rubyTrim);
      rail.position.set(sx, 0.06, 0);
      g.add(rail);
    }
    for (const sz of [-0.61, 0.61]) {
      const endTrim = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.052, 0.055, 2, 0.016), goldMat);
      endTrim.position.set(0, 0.07, sz);
      g.add(endTrim);
    }
    // Under-carpet turquoise-gold magic glow sheet
    const underAura = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.018, 1.12, 1, 0.008), mirrorGlow);
    underAura.position.set(0, 0.025, 0);
    g.add(underAura);

    for (const [tx, tz] of [[-0.47, -0.61], [0.47, -0.61], [-0.47, 0.61], [0.47, 0.61]]) {
      const tp = new THREE.Group();
      tp.position.set(tx, 0.05, tz);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), rubyTrim);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.032, 0.16, 8), goldMat);
      cord.position.y = -0.09;
      tp.add(bead, cord);
      g.add(tp);
      this._carpetTassels.push(tp);
    }
    g.visible = false;
    this.tilt.add(g);
    this.jetpackGear = g;
    this._jetpackAura = buildJetpackFlightAura();
    this.tilt.add(this._jetpackAura.group);

    // 2. Street Shield Vivid Fresnel Protective Barrier Dome + Counter-Rotating Orbital Rings
    this._shieldAura = buildShieldEnergyDome();
    this.tilt.add(this._shieldAura.group);
    this.shieldBubble = this._shieldAura.group;

    // 3. Dual Rideable Auto-Rickshaws (Lahore Truck-Art Tuk-Tuk + Vintage Old Black/Yellow 3-Wheeler!)
    const rickRoot = new THREE.Group();
    const rkTire = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78 });
    const rkChrome = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.2, metalness: 0.8 });
    const rkGlass = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.46 });
    const rkRedLight = new THREE.MeshBasicMaterial({ color: 0xff3355 });
    const rkDarkSeat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.65 });

    // Variant A: Lahore Truck-Art Emerald/Gold/Magenta Tuk-Tuk
    const rickLahore = new THREE.Group();
    const rkGreen = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.28, metalness: 0.35 });
    const rkGold = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.22, roughness: 0.25, metalness: 0.4 });
    const rkMagenta = new THREE.MeshStandardMaterial({ color: 0xec4899, emissive: 0xdb2777, emissiveIntensity: 0.22, roughness: 0.3 });

    const deck = new THREE.Mesh(new RoundedBoxGeometry(1.00, 0.14, 1.48, 3, 0.045), rkGreen);
    deck.position.set(0, 0.19, -0.02);
    const nose = new THREE.Mesh(new RoundedBoxGeometry(0.60, 0.50, 0.48, 3, 0.08), rkGreen);
    nose.position.set(0, 0.40, 0.58);
    nose.rotation.x = 0.14;
    const cowlAccent = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.12, 0.50, 2, 0.04), rkGold);
    cowlAccent.position.set(0, 0.56, 0.54);
    const shieldGlass = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.42, 0.035, 2, 0.015), rkGlass);
    shieldGlass.position.set(0, 0.90, 0.48);
    shieldGlass.rotation.x = -0.18;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.30, 8), rkChrome);
    stem.position.set(0, 0.66, 0.40);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.54, 8), rkChrome);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 0.78, 0.34);
    const seatCushion = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.11, 0.38, 2, 0.04), rkDarkSeat);
    seatCushion.position.set(0, 0.34, -0.10);
    const seatBack = new THREE.Mesh(new RoundedBoxGeometry(0.60, 0.28, 0.10, 2, 0.03), rkDarkSeat);
    seatBack.position.set(0, 0.48, -0.32);
    const headLight = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
    headLight.position.set(0, 0.42, 0.84);

    for (const sx of [-0.48, 0.48]) {
      const sidePanel = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.24, 1.02, 2, 0.03), rkMagenta);
      sidePanel.position.set(sx, 0.30, -0.12);
      const goldRail = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.06, 1.10, 2, 0.02), rkGold);
      goldRail.position.set(sx, 0.42, -0.12);
      const pFront = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.12, 8), rkChrome);
      pFront.position.set(sx * 0.88, 1.00, 0.40);
      pFront.rotation.x = -0.12;
      const pBack = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.10, 8), rkChrome);
      pBack.position.set(sx * 0.92, 0.99, -0.56);
      const tailLamp = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.07, 0.04, 1, 0.01), rkRedLight);
      tailLamp.position.set(sx * 0.72, 0.34, -0.66);
      rickLahore.add(sidePanel, goldRail, pFront, pBack, tailLamp);
    }

    const canopyRoof = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.08, 1.08, 3, 0.035), rkGold);
    canopyRoof.position.set(0, 1.59, -0.10);
    const canopyCrown = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.06, 0.94, 2, 0.025), rkRedLight);
    canopyCrown.position.set(0, 1.64, -0.10);
    const canopyBase = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.07, 1.14, 2, 0.02), rkGreen);
    canopyBase.position.set(0, 1.54, -0.10);
    const tajRear = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.14, 0.06, 2, 0.02), rkMagenta);
    tajRear.position.set(0, 1.66, -0.64);
    const tajFront = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.14, 0.06, 2, 0.02), rkMagenta);
    tajFront.position.set(0, 1.66, 0.44);
    rickLahore.add(deck, nose, cowlAccent, shieldGlass, stem, bar, seatCushion, seatBack, headLight, canopyRoof, canopyCrown, canopyBase, tajRear, tajFront);

    this._rickWheels = [];
    for (const [wx, wy, wz] of [[0, 0.15, 0.62], [-0.48, 0.15, -0.46], [0.48, 0.15, -0.46]]) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.10, 14), rkTire);
      tire.rotation.z = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 10), rkChrome);
      rim.rotation.z = Math.PI / 2;
      wg.add(tire, rim);
      wg.position.set(wx, wy, wz);
      rickLahore.add(wg);
      this._rickWheels.push(wg);
    }

    // Variant B: Old Vintage Black & Yellow Three-Wheeler Auto-Rickshaw (folded canvas canopy, curved steel cowl, round headlamp)
    const rickVintage = new THREE.Group();
    const vinBlack = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.34, metalness: 0.25 });
    const vinYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.30, metalness: 0.18 });
    const vinCanvas = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85 });
    const vinTan = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.72 });

    const vDeck = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.14, 1.46, 3, 0.045), vinBlack);
    vDeck.position.set(0, 0.19, -0.02);
    const vNose = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.52, 0.46, 3, 0.10), vinBlack);
    vNose.position.set(0, 0.42, 0.56);
    const vFender = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.16, 0.38, 2, 0.06), vinYellow);
    vFender.position.set(0, 0.28, 0.66);
    const vLampRing = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.08, 12), rkChrome);
    vLampRing.rotation.x = Math.PI / 2;
    vLampRing.position.set(0, 0.50, 0.80);
    const vLampLens = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
    vLampLens.position.set(0, 0.50, 0.83);
    const vBar = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.54, 8), rkChrome);
    vBar.rotation.z = Math.PI / 2;
    vBar.position.set(0, 0.78, 0.34);
    const vStem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.30, 8), rkChrome);
    vStem.position.set(0, 0.66, 0.40);
    const vSeat = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.11, 0.38, 2, 0.04), vinTan);
    vSeat.position.set(0, 0.34, -0.10);
    const vSeatBack = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.28, 0.10, 2, 0.03), vinTan);
    vSeatBack.position.set(0, 0.48, -0.32);
    const vGlass = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.38, 0.03, 2, 0.015), rkGlass);
    vGlass.position.set(0, 0.90, 0.48);
    vGlass.rotation.x = -0.16;
    for (const sx of [-0.46, 0.46]) {
      const vSide = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.28, 1.00, 2, 0.03), vinYellow);
      vSide.position.set(sx, 0.32, -0.12);
      const pF = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 1.12, 8), rkChrome);
      pF.position.set(sx * 0.88, 1.00, 0.40); pF.rotation.x = -0.12;
      const pB = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 1.10, 8), rkChrome);
      pB.position.set(sx * 0.92, 0.99, -0.56);
      const vTail = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.07, 0.04, 1, 0.01), rkRedLight);
      vTail.position.set(sx * 0.72, 0.34, -0.66);
      rickVintage.add(vSide, pF, pB, vTail);
    }
    const vRoof = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.09, 1.08, 3, 0.04), vinCanvas);
    vRoof.position.set(0, 1.59, -0.10);
    const vRoofRib = new THREE.Mesh(new RoundedBoxGeometry(0.72, 0.05, 0.96, 2, 0.02), vinYellow);
    vRoofRib.position.set(0, 1.64, -0.10);
    const vRoofTrim = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.06, 1.14, 2, 0.02), vinYellow);
    vRoofTrim.position.set(0, 1.53, -0.10);
    rickVintage.add(vDeck, vNose, vFender, vLampRing, vLampLens, vBar, vStem, vSeat, vSeatBack, vGlass, vRoof, vRoofRib, vRoofTrim);

    this._rickWheelsVintage = [];
    for (const [wx, wy, wz] of [[0, 0.15, 0.62], [-0.46, 0.15, -0.46], [0.46, 0.15, -0.46]]) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.10, 14), rkTire);
      tire.rotation.z = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 10), vinYellow);
      rim.rotation.z = Math.PI / 2;
      wg.add(tire, rim);
      wg.position.set(wx, wy, wz);
      rickVintage.add(wg);
      this._rickWheelsVintage.push(wg);
    }
    rickVintage.visible = false;

    this._boardFlames = [];
    for (const sx of [-0.24, 0.24]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.22, 10), rkChrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(sx, 0.20, -0.76);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.44, 10), outerFlameMat);
      fl.rotation.x = -Math.PI / 2;
      fl.position.set(sx, 0.20, -1.04);
      rickRoot.add(pipe, fl);
      this._boardFlames.push(fl);
    }

    rickRoot.add(rickLahore, rickVintage);
    this._rickLahore = rickLahore;
    this._rickVintage = rickVintage;
    this._rickVariant = 1;
    this._wasRidingRickshaw = false;

    this._rickshawAura = buildRickshawRushAura();
    rickRoot.add(this._rickshawAura.group);
    rickRoot.visible = false;
    this.tilt.add(rickRoot);
    this.rushBoard = rickRoot;

    // 3b. Rideable Lahore BMX Street Cycle + Parkour Kinetic Aura
    const cyc = new THREE.Group();
    const cyRed = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xbe123c, emissiveIntensity: 0.24, roughness: 0.26, metalness: 0.48 });
    const cyGold = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.22, metalness: 0.72 });
    const cyTire = rkTire;
    const cyChrome = rkChrome;

    this._cycleWheels = [];
    for (const wz of [0.50, -0.46]) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.042, 10, 22), cyTire);
      tire.rotation.y = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.015, 8, 18), cyChrome);
      rim.rotation.y = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.08, 10), cyGold);
      hub.rotation.z = Math.PI / 2;
      const spA = new THREE.Mesh(new RoundedBoxGeometry(0.018, 0.38, 0.022, 1, 0.004), cyChrome);
      const spB = new THREE.Mesh(new RoundedBoxGeometry(0.018, 0.022, 0.38, 1, 0.004), cyChrome);
      wg.add(tire, rim, hub, spA, spB);
      wg.position.set(0, 0.28, wz);
      cyc.add(wg);
      this._cycleWheels.push(wg);
    }

    // Diamond bicycle frame + rear triangle + front fork + BMX stem & wide handlebars
    const makeTube = (x1, y1, z1, x2, y2, z2, r, mat) => {
      const p1 = new THREE.Vector3(x1, y1, z1);
      const p2 = new THREE.Vector3(x2, y2, z2);
      const dist = p1.distanceTo(p2);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dist, 8), mat);
      m.position.copy(p1).add(p2).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p2.clone().sub(p1).normalize());
      return m;
    };
    cyc.add(makeTube(0, 0.62, -0.14, 0, 0.66, 0.36, 0.025, cyRed));   // top tube
    cyc.add(makeTube(0, 0.30, 0.02, 0, 0.64, 0.36, 0.028, cyRed));    // down tube
    cyc.add(makeTube(0, 0.30, 0.02, 0, 0.66, -0.14, 0.025, cyRed));   // seat tube
    cyc.add(makeTube(-0.07, 0.28, -0.46, 0, 0.62, -0.14, 0.018, cyRed)); // seatstay L
    cyc.add(makeTube(0.07, 0.28, -0.46, 0, 0.62, -0.14, 0.018, cyRed));  // seatstay R
    cyc.add(makeTube(-0.07, 0.28, -0.46, 0, 0.30, 0.02, 0.018, cyRed));  // chainstay L
    cyc.add(makeTube(0.07, 0.28, -0.46, 0, 0.30, 0.02, 0.018, cyRed));   // chainstay R
    cyc.add(makeTube(0, 0.28, 0.50, 0, 0.68, 0.36, 0.024, cyGold));      // fork
    cyc.add(makeTube(0, 0.68, 0.36, 0, 0.88, 0.32, 0.022, cyChrome));    // stem
    const cBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.52, 8), cyChrome);
    cBar.rotation.z = Math.PI / 2;
    cBar.position.set(0, 0.88, 0.32);
    const saddle = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.06, 0.24, 2, 0.02), cyTire);
    saddle.position.set(0, 0.70, -0.15);
    const cyLamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
    cyLamp.position.set(0, 0.70, 0.42);
    cyc.add(cBar, saddle, cyLamp);

    // Spinning crank & pedals
    const crankG = new THREE.Group();
    crankG.position.set(0, 0.30, 0.02);
    const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 12), cyGold);
    chainring.rotation.z = Math.PI / 2;
    const pedL = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.025, 0.065, 1, 0.008), cyTire);
    pedL.position.set(0.12, 0.11, 0);
    const pedR = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.025, 0.065, 1, 0.008), cyTire);
    pedR.position.set(-0.12, -0.11, 0);
    crankG.add(chainring, pedL, pedR);
    cyc.add(crankG);
    this._cycleCrank = crankG;

    this._cycleAura = buildCycleParkourAura();
    cyc.add(this._cycleAura.group);
    cyc.visible = false;
    this.tilt.add(cyc);
    this.cycleGear = cyc;
    const lights = [[rickRoot, 1.5, 2.1], [cyc, 1.0, 1.9]].map(([ride, w, l]) => {
      const light = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      light.rotation.x = -Math.PI / 2;
      light.position.y = 0.04;
      light.visible = false;
      ride.add(light);
      return light;
    });
    this._ridePaint = { body: [rkGreen, cyRed], trim: [rkMagenta, cyGold], lights };

    // 4. Lahore Express / Rush Solar Supersonic Speed-Cone Aura
    this._boostAura = buildBoostSpeedAura();
    this.tilt.add(this._boostAura.group);
    this.boostAura = this._boostAura.group;

    // 5. Coin Magnet Subway Surfers Pulsing Electromagnetic Field Aura + Floating Shoulder Magnet
    const idleAction = this.actions[this.CLIP.idle];
    if (idleAction) idleAction.reset().play();
    this.mixer.update(0.002);
    this.model.updateMatrixWorld(true);

    this._magnetFieldAura = buildMagnetFieldAura();
    this.tilt.add(this._magnetFieldAura.group);
    this.magnetAura = this._magnetFieldAura.group;

    // 5b. 2x Multiplier Floating Golden "×2" Hologram Medallion & Halo Aura
    this._doubleAura = buildDoubleMultiplierAura();
    this.tilt.add(this._doubleAura.group);

    // 6. Sculpted High-Top Winged Super Sneakers + Anti-Gravity Spring Field Aura
    this._sneakerAura = buildSneakerFieldAura();
    this.tilt.add(this._sneakerAura.group);

    const shoesG = new THREE.Group();
    const sDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.25 });
    const sLime = new THREE.MeshStandardMaterial({ color: 0x84cc16, emissive: 0x4d7c0f, emissiveIntensity: 0.42, roughness: 0.26, metalness: 0.18 });
    const sCollar = new THREE.MeshStandardMaterial({ color: 0xbef264, emissive: 0x65a30d, emissiveIntensity: 0.38, roughness: 0.28 });
    const sWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.24 });
    const sCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const sAmber = new THREE.MeshBasicMaterial({ color: 0xff9f1c });
    const sWing = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 0.45, roughness: 0.18, metalness: 0.72 });
    const wingGeo = makeWingGeo();

    const makeBoot = (outerSign) => {
      const b = new THREE.Group();
      const sole = new THREE.Mesh(new RoundedBoxGeometry(0.135, 0.044, 0.295, 3, 0.018), sWhite);
      sole.position.set(0, -0.020, 0.068);
      const treadGlow = new THREE.Mesh(new RoundedBoxGeometry(0.140, 0.015, 0.255, 2, 0.006), sCyan);
      treadGlow.position.set(0, -0.028, 0.068);
      const heelSpring = new THREE.Mesh(new RoundedBoxGeometry(0.140, 0.024, 0.095, 2, 0.008), sAmber);
      heelSpring.position.set(0, -0.015, -0.024);

      const upper = new THREE.Mesh(new RoundedBoxGeometry(0.122, 0.072, 0.215, 3, 0.028), sDark);
      upper.position.set(0, 0.024, 0.052);
      const limeSide = new THREE.Mesh(new RoundedBoxGeometry(0.128, 0.030, 0.195, 2, 0.012), sLime);
      limeSide.position.set(0, 0.016, 0.056);
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), sWhite);
      toe.scale.set(1.04, 0.58, 1.22);
      toe.position.set(0, 0.012, 0.158);
      const tongue = new THREE.Mesh(new RoundedBoxGeometry(0.076, 0.072, 0.034, 2, 0.012), sLime);
      tongue.position.set(0, 0.080, 0.050);
      tongue.rotation.x = -0.28;

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.084, 12), sCollar);
      cuff.position.set(0, 0.096, -0.004);

      const podDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 12), sCyan);
      podDisc.rotation.z = Math.PI / 2;
      podDisc.position.set(outerSign * 0.064, 0.086, 0.002);

      const wing = new THREE.Mesh(wingGeo, sWing);
      wing.position.set(outerSign * 0.066, 0.082, -0.012);
      wing.rotation.y = Math.PI / 2 - outerSign * 0.26;
      wing.rotation.x = 0.16;

      // Glowing under-sole anti-gravity halo ring
      const soleHalo = new THREE.Mesh(
        new THREE.TorusGeometry(0.115, 0.014, 6, 18),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      soleHalo.rotation.x = Math.PI / 2;
      soleHalo.scale.set(0.85, 1.45, 1);
      soleHalo.position.set(0, -0.036, 0.068);

      b.add(sole, treadGlow, heelSpring, upper, limeSide, toe, tongue, cuff, podDisc, wing, soleHalo);
      return b;
    };

    const footL = this._getBone('Foot.L', 'FootL', 'foot.l', 'FrontFoot.L', 'LeftFoot', 'mixamorig:LeftFoot');
    const footR = this._getBone('Foot.R', 'FootR', 'foot.r', 'FrontFoot.R', 'RightFoot', 'mixamorig:RightFoot');
    const endL = this._getBone('Foot.L_end', 'PT.L', 'toes.l');
    const endR = this._getBone('Foot.R_end', 'PT.R', 'toes.r');

    if (footL && footR) {
      const mountBoot = (foot, end, outerSign) => {
        const pFoot = new THREE.Vector3();
        foot.getWorldPosition(pFoot);
        this.tilt.worldToLocal(pFoot);
        let pCenter = pFoot.clone();
        if (end) {
          const pEnd = new THREE.Vector3();
          end.getWorldPosition(pEnd);
          this.tilt.worldToLocal(pEnd);
          pCenter.lerp(pEnd, 0.28);
        }
        // Sole thickness sits at -0.042 in boot space -> place center at y = 0.044 so sole rests on ground!
        pCenter.y = Math.max(0.042, pCenter.y - 0.028);
        const holder = this._alignToTiltSpace(foot, pCenter);
        const boot = makeBoot(outerSign);
        holder.add(boot);
        holder.visible = false;
        return holder;
      };
      this._shoeL = mountBoot(footL, endL, 1);
      this._shoeR = mountBoot(footR, endR, -1);
      this._boneAttachedSneakers = true;
    } else {
      this._shoeL = makeBoot(1);
      this._shoeR = makeBoot(-1);
      this._shoeL.position.set(0.14, 0.06, 0.05);
      this._shoeR.position.set(-0.14, 0.06, 0.05);
      shoesG.add(this._shoeL, this._shoeR);
    }
    shoesG.visible = false;
    this.tilt.add(shoesG);
    this.sneakersGear = shoesG;

    if (idleAction) idleAction.stop();
  }

  _buildStreetOutfit() {
    if (this.pursuer || this.warden) return;
    const idleAction = this.actions[this.CLIP.idle];
    if (idleAction) idleAction.reset().play();
    this.mixer.update(0.002);
    this.model.updateMatrixWorld(true);

    const head = this._getBone('Head', 'head', 'mixamorig:Head');
    const torso = this._getBone('Torso', 'Hips', 'mixamorig:Hips', 'spine', 'hips');
    const chest = this._getBone('Chest', 'Torso', 'Shoulders', 'chest', 'Spine2', 'mixamorig:Spine2', 'mixamorig:Spine1', 'spine');
    const wristL = this._getBone('Wrist.L', 'WristL', 'Hand.L', 'wrist.l', 'hand.l', 'LeftHand', 'mixamorig:LeftHand');
    const wristR = this._getBone('Wrist.R', 'WristR', 'Hand.R', 'wrist.r', 'hand.r', 'RightHand', 'mixamorig:RightHand');
    const assets = getLahoreAssets();
    const { clothBumpTex, ajrakTex } = assets.charDetail || {};

    const curvedVisorGeo = (() => {
      const s = new THREE.Shape();
      s.moveTo(-0.082, 0);
      s.quadraticCurveTo(0, -0.02, 0.082, 0);
      s.quadraticCurveTo(0.068, -0.115, 0, -0.132);
      s.quadraticCurveTo(-0.068, -0.115, -0.082, 0);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.011, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
      g.rotateX(Math.PI / 2);
      return g;
    })();

    const scarfRibbonGeo = (() => {
      const s = new THREE.Shape();
      s.moveTo(-0.028, 0);
      s.lineTo(0.028, 0);
      s.lineTo(0.038, -0.30);
      s.lineTo(0, -0.35);
      s.lineTo(-0.038, -0.30);
      s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.010, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
    })();

    this._outfitMats = {
      capMain: new THREE.MeshStandardMaterial({ color: 0xffb830, roughness: 0.56, metalness: 0.06, bumpMap: clothBumpTex || null, bumpScale: 0.012 }),
      capTrim: new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.42, metalness: 0.10, bumpMap: clothBumpTex || null, bumpScale: 0.010 }),
      packShell: new THREE.MeshStandardMaterial({ color: 0xc9422e, roughness: 0.52, metalness: 0.12, bumpMap: clothBumpTex || null, bumpScale: 0.014 }),
      packTrim: new THREE.MeshStandardMaterial({ color: 0xffb830, emissive: 0xffb830, emissiveIntensity: 0.20, roughness: 0.34 }),
      packCore: new THREE.MeshStandardMaterial({ color: 0xffd15c, emissive: 0xffd15c, emissiveIntensity: 1.4, roughness: 0.22 }),
      scarf: new THREE.MeshStandardMaterial({ color: 0xff9f1c, map: ajrakTex || null, roughness: 0.68, bumpMap: clothBumpTex || null, bumpScale: 0.015, side: THREE.DoubleSide }),
      dupatta: new THREE.MeshStandardMaterial({ color: 0xe11d74, emissive: 0x6b1038, emissiveIntensity: 0.16, roughness: 0.58, bumpMap: clothBumpTex || null, bumpScale: 0.016, side: THREE.DoubleSide }),
      kiteGold: new THREE.MeshStandardMaterial({ color: 0xffd43b, emissive: 0xf59e0b, emissiveIntensity: 0.38, roughness: 0.32, metalness: 0.10 }),
      kiteTrim: new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.44 }),
      kiteCyan: new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.44 }),
      spar: new THREE.MeshStandardMaterial({ color: 0x5c3419, roughness: 0.78 }),
      phones: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.62 }),
      glasses: new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.25, roughness: 0.12, metalness: 0.85 })
    };
    if (this._rimUniforms) {
      for (const om of Object.values(this._outfitMats)) attachCharacterRimAura(om, this._rimUniforms);
    }

    const hairMatDark = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.60 });
    const goldTrim = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.25, roughness: 0.22, metalness: 0.78 });
    const cyanGlow = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const magentaGlow = new THREE.MeshBasicMaterial({ color: 0xec4899 });

    if (head) {
      const invH = this._boneInvScale(head);
      const isMaleRpm = /bilal_hoodie|ustad_rpm|sherry_hero/i.test(this.modelUrl || '');
      const isFemRpm = /zara_rpm|mehak_basant/i.test(this.modelUrl || '');
      // Skull & forehead landmarks measured in Head-bone local space:
      // RPM Male: crown ~0.185..0.22, skull center ~0.105, lip ~0.015, chin ~-0.085
      // RPM Female: crown ~0.181, skull center ~0.095, face center z ~+0.018
      const skullY = isMaleRpm ? 0.120 : (isFemRpm ? 0.104 : 0.108);
      const skullZ = isMaleRpm ? 0.010 : (isFemRpm ? 0.018 : 0.004);

      // Variant A (Rumi procedural fallback): Contoured 6-panel street cap
      const cap = new THREE.Group();
      const crownGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.002, 0.098),
        new THREE.Vector2(0.065, 0.092),
        new THREE.Vector2(0.108, 0.056),
        new THREE.Vector2(0.120, 0.004)
      ], 18);
      const crown = new THREE.Mesh(crownGeo, this._outfitMats.capMain);
      crown.scale.set(1.0, 1.0, 1.07);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.120, 0.122, 0.028, 18), this._outfitMats.capTrim);
      band.scale.set(1.0, 1.0, 1.07);
      band.position.set(0, 0.006, 0);
      const button = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), this._outfitMats.capTrim);
      button.position.set(0, 0.102, 0);
      const visor = new THREE.Mesh(curvedVisorGeo, this._outfitMats.capTrim);
      visor.position.set(0, 0.002, -0.072);
      visor.rotation.x = -0.14;
      const patch = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.010, 14), this._outfitMats.packCore);
      patch.rotation.x = Math.PI / 2 - 0.28;
      patch.position.set(0, 0.054, -0.116);
      cap.add(crown, band, button, visor, patch);
      cap.scale.setScalar(invH * 0.96);
      cap.position.set(0, 0.118 * invH, -0.006 * invH);
      cap.rotation.x = -0.14;
      head.add(cap);
      this.streetCap = cap;

      // Zara (RPM): Long braided plait over right shoulder/chest + gold jhumka earrings
      const zaraBraid = new THREE.Group();
      for (const sx of [-0.076, 0.076]) {
        const jhumka = new THREE.Mesh(new THREE.ConeGeometry(0.010, 0.020, 10), goldTrim);
        jhumka.position.set(sx, -0.012, 0.016);
        zaraBraid.add(jhumka);
      }
      zaraBraid.scale.setScalar(invH);
      zaraBraid.position.set(0, 0.04 * invH, 0);
      zaraBraid.visible = false;
      head.add(zaraBraid);
      this._zaraBraid = zaraBraid;

      // Bilal (RPM): Hood fallback group kept hidden
      const bilalHoodUp = new THREE.Group();
      bilalHoodUp.visible = false;
      head.add(bilalHoodUp);
      this._bilalHoodUp = bilalHoodUp;

      // Variant B (Zara procedural fallback): Flowing curved TubeGeometry ponytail + embellished headband
      const zaraHead = new THREE.Group();
      const zBand = new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.015, 8, 22), this._outfitMats.capMain);
      zBand.rotation.x = Math.PI / 2 - 0.18;
      zBand.position.set(0, 0.015, 0);
      const hairMat = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.62 });
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.010, 8, 14), this._outfitMats.capMain);
      tie.position.set(0, 0.044, -0.116);
      const ponyCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.044, -0.12),
        new THREE.Vector3(0, 0.018, -0.18),
        new THREE.Vector3(0.012, -0.065, -0.21),
        new THREE.Vector3(-0.008, -0.165, -0.195),
        new THREE.Vector3(0, -0.235, -0.175)
      ]);
      const ponyGeo = new THREE.TubeGeometry(ponyCurve, 16, 0.036, 10, false);
      const ponyWave = new THREE.Mesh(ponyGeo, hairMat);
      zaraHead.add(zBand, tie, ponyWave);
      zaraHead.scale.setScalar(invH);
      zaraHead.position.set(0, 0.108 * invH, 0);
      zaraHead.visible = false;
      head.add(zaraHead);
      this._zaraHead = zaraHead;

      // Variant C (Bilal procedural fallback): Sculpted aviator shades
      const bilalHead = new THREE.Group();
      const bBand = new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.018, 8, 22), this._outfitMats.capMain);
      bBand.rotation.x = Math.PI / 2;
      bBand.position.set(0, 0.032, 0);
      const lensShape = new THREE.Shape();
      lensShape.moveTo(-0.034, 0.018);
      lensShape.quadraticCurveTo(0, 0.025, 0.034, 0.015);
      lensShape.quadraticCurveTo(0.038, -0.022, 0.008, -0.028);
      lensShape.quadraticCurveTo(-0.030, -0.026, -0.034, 0.018);
      const lensGeo = new THREE.ExtrudeGeometry(lensShape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
      const lensL = new THREE.Mesh(lensGeo, this._outfitMats.glasses);
      lensL.position.set(-0.046, -0.026, 0.105);
      const lensR = new THREE.Mesh(lensGeo, this._outfitMats.glasses);
      lensR.scale.x = -1;
      lensR.position.set(0.046, -0.026, 0.105);
      bilalHead.add(bBand, lensL, lensR);
      bilalHead.scale.setScalar(invH);
      bilalHead.position.set(0, 0.108 * invH, 0.008 * invH);
      bilalHead.visible = false;
      head.add(bilalHead);
      this._bilalHead = bilalHead;

      // Mehak procedural fallback head
      const mehakHead = new THREE.Group();
      const tikkaBand = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.010, 8, 22), goldTrim);
      tikkaBand.rotation.x = Math.PI / 2 - 0.14;
      mehakHead.add(tikkaBand);
      mehakHead.scale.setScalar(invH);
      mehakHead.position.set(0, 0.108 * invH, 0.004 * invH);
      mehakHead.visible = false;
      head.add(mehakHead);
      this._mehakHead = mehakHead;

      // Mehak (RPM): Delicate golden maang-tikka + filigree gold jhumka earrings (matches basant-queen.jpg)
      const mehakTikka = new THREE.Group();
      const tChain = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.004, 0.068), goldTrim);
      tChain.position.set(0, 0.046, 0.066);
      tChain.rotation.x = 0.42;
      const tSetting = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.005, 12), goldTrim);
      tSetting.rotation.x = Math.PI / 2;
      tSetting.position.set(0, 0.018, 0.104);
      const tRuby = new THREE.Mesh(new THREE.OctahedronGeometry(0.009, 0), new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.2, metalness: 0.3 }));
      tRuby.scale.set(1.0, 1.35, 0.55);
      tRuby.position.set(0, 0.017, 0.108);
      for (const sx of [-0.076, 0.076]) {
        const jBell = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.024, 12), goldTrim);
        jBell.position.set(sx, -0.048, 0.014);
        const jStud = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), goldTrim);
        jStud.position.set(sx, -0.032, 0.014);
        mehakTikka.add(jBell, jStud);
      }
      mehakTikka.add(tChain, tSetting, tRuby);
      mehakTikka.scale.setScalar(invH);
      mehakTikka.position.set(0, 0.088 * invH, 0.004 * invH);
      mehakTikka.visible = false;
      head.add(mehakTikka);
      this._mehakTikka = mehakTikka;

      // Areeba procedural fallback head
      const aminaHead = new THREE.Group();
      const bobCap = new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMatDark);
      aminaHead.add(bobCap);
      aminaHead.scale.setScalar(invH);
      aminaHead.position.set(0, 0.108 * invH, 0.005 * invH);
      aminaHead.visible = false;
      head.add(aminaHead);
      this._aminaHead = aminaHead;

      // Areeba (RPM zara_rpm.glb): Gold hoop earrings + cyan & pink hairclips (matches neon-amina.jpg; headphones rest at collar!)
      const areebaPhones = new THREE.Group();
      for (const sx of [-0.076, 0.076]) {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0032, 8, 16), goldTrim);
        hoop.rotation.y = Math.PI / 2;
        hoop.position.set(sx, -0.044, 0.018);
        areebaPhones.add(hoop);
      }
      const clipTeal = new THREE.Mesh(new RoundedBoxGeometry(0.026, 0.006, 0.008, 1, 0.002), cyanGlow);
      clipTeal.position.set(-0.048, 0.088, 0.068);
      clipTeal.rotation.set(0.2, 0.45, -0.45);
      const clipPink = new THREE.Mesh(new RoundedBoxGeometry(0.026, 0.006, 0.008, 1, 0.002), magentaGlow);
      clipPink.position.set(-0.056, 0.076, 0.072);
      clipPink.rotation.set(0.2, 0.45, -0.45);
      areebaPhones.add(clipTeal, clipPink);
      areebaPhones.scale.setScalar(invH);
      areebaPhones.position.set(0, skullY * invH, skullZ * invH);
      areebaPhones.visible = false;
      head.add(areebaPhones);
      this._areebaPhones = areebaPhones;

      // Noor (RPM zara_rpm.glb): Woven crimson-gold explorer headband + braided shoulder plait with gold bead ties (matches noor-mughal.jpg)
      const noorHead = new THREE.Group();
      for (const sx of [-0.075, 0.075]) {
        const earDrop = new THREE.Mesh(new THREE.OctahedronGeometry(0.009, 0), goldTrim);
        earDrop.scale.set(0.8, 1.4, 0.8);
        earDrop.position.set(sx, -0.042, 0.016);
        noorHead.add(earDrop);
      }
      noorHead.scale.setScalar(invH);
      noorHead.position.set(0, skullY * invH, skullZ * invH);
      noorHead.visible = false;
      head.add(noorHead);
      this._noorHead = noorHead;

      // Robot (Cyber-Bot X-7 procedural fallback): Smooth cyber helmet shell
      const robotHead = new THREE.Group();
      const cyberMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.24, metalness: 0.85 });
      const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.34, metalness: 0.72 });
      const helmShell = new THREE.Mesh(new THREE.SphereGeometry(0.136, 18, 14), cyberMat);
      helmShell.scale.set(1.02, 1.08, 1.06);
      const helmCrest = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.055, 0.22, 2, 0.012), cyberMat);
      helmCrest.position.set(0, 0.125, -0.01);
      robotHead.add(helmShell, helmCrest);
      robotHead.scale.setScalar(invH);
      robotHead.position.set(0, 0.158 * invH, 0.004 * invH);
      robotHead.visible = false;
      head.add(robotHead);
      this._robotHead = robotHead;

      // Cyber-Bot X-7 (tariq_xbot.glb): Portrait-matched sleek brushed-titanium helmet, obsidian visor, glowing cyan arched eyes & gold ear discs!
      const cyberXHead = new THREE.Group();
      const cxSilver = new THREE.MeshPhysicalMaterial({ color: 0x9cb4ca, metalness: 0.84, roughness: 0.22, clearcoat: 0.55, clearcoatRoughness: 0.14 });
      const cxBrass = new THREE.MeshPhysicalMaterial({ color: 0xd4a44a, metalness: 0.90, roughness: 0.22, clearcoat: 0.4 });
      const cxVisorMat = new THREE.MeshPhysicalMaterial({ color: 0x060f1e, metalness: 0.45, roughness: 0.06, clearcoat: 1.0, clearcoatRoughness: 0.04 });
      const cxEyeMat = new THREE.MeshBasicMaterial({ color: 0x4df3ff });

      // Sleek contoured outer helmet dome & brow crest (tight fit around Mixamo X-Bot skull)
      const cxDome = new THREE.Mesh(new THREE.SphereGeometry(0.102, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.64), cxSilver);
      cxDome.scale.set(0.98, 1.04, 1.05);
      cxDome.position.set(0, 0.018, -0.004);
      const cxCrest = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.018, 0.155, 2, 0.008), cxSilver);
      cxCrest.position.set(0, 0.112, -0.002);
      const cxBrowGold = new THREE.Mesh(new RoundedBoxGeometry(0.020, 0.008, 0.030, 1, 0.003), cxBrass);
      cxBrowGold.position.set(0, 0.060, 0.094);
      // Curved obsidian face visor
      const cxVisor = new THREE.Mesh(
        new THREE.SphereGeometry(0.097, 24, 14, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.34, Math.PI * 0.30),
        cxVisorMat
      );
      cxVisor.scale.set(0.99, 0.98, 1.05);
      cxVisor.position.set(0, 0.008, 0.005);
      cxVisor.rotation.y = Math.PI * 0.5;
      // Glowing arched cyan LED eyes matching cyber-bot.jpg
      for (const sgn of [-1, 1]) {
        const eyeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sgn * 0.016, 0.014, 0.104),
          new THREE.Vector3(sgn * 0.032, 0.023, 0.101),
          new THREE.Vector3(sgn * 0.047, 0.015, 0.093)
        ]);
        const eye = new THREE.Mesh(new THREE.TubeGeometry(eyeCurve, 10, 0.0068, 6, false), cxEyeMat);
        // Tiny glowing cheek sensor ticks
        const browTick = new THREE.Mesh(new RoundedBoxGeometry(0.007, 0.013, 0.007, 1, 0.002), cxEyeMat);
        browTick.position.set(sgn * 0.042, 0.044, 0.090);
        browTick.rotation.z = sgn * -0.25;
        // Circular ear sensor discs with brass ring & cyan center
        const earBase = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.016, 16), cxSilver);
        earBase.rotation.z = Math.PI / 2;
        earBase.position.set(sgn * 0.097, 0.010, -0.004);
        const earRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 8, 16), cxBrass);
        earRing.rotation.y = Math.PI / 2;
        earRing.position.set(sgn * 0.106, 0.010, -0.004);
        const earDot = new THREE.Mesh(new THREE.CircleGeometry(0.011, 12), cxEyeMat);
        earDot.rotation.y = sgn > 0 ? Math.PI / 2 : -Math.PI / 2;
        earDot.position.set(sgn * 0.107, 0.010, -0.004);
        cyberXHead.add(eye, browTick, earBase, earRing, earDot);
      }
      // Subtle lower chin smile seam
      const smileCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.022, -0.030, 0.093),
        new THREE.Vector3(0, -0.035, 0.098),
        new THREE.Vector3(0.022, -0.030, 0.093)
      ]);
      const cxSmile = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 10, 0.003, 6, false), cxVisorMat);
      cyberXHead.add(cxDome, cxCrest, cxBrowGold, cxVisor, cxSmile);
      cyberXHead.scale.setScalar(invH);
      cyberXHead.position.set(0, 0.088 * invH, 0.004 * invH);
      cyberXHead.visible = false;
      head.add(cyberXHead);
      this._cyberXHead = cyberXHead;

      // Dino (Rex procedural fallback)
      const dinoHead = new THREE.Group();
      const dinoGreen = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.48, metalness: 0.06 });
      const dSkull = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.22, 0.24, 3, 0.05), dinoGreen);
      dinoHead.add(dSkull);
      dinoHead.scale.setScalar(invH);
      dinoHead.position.set(0, 0.145 * invH, 0.015 * invH);
      dinoHead.visible = false;
      head.add(dinoHead);
      this._dinoHead = dinoHead;

      // Cricket Star procedural fallback helmet
      const cricketHead = new THREE.Group();
      const cGreen = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.34, metalness: 0.18 });
      const cShell = new THREE.Mesh(new THREE.SphereGeometry(0.132, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.60), cGreen);
      cricketHead.add(cShell);
      cricketHead.scale.setScalar(invH);
      cricketHead.position.set(0, 0.108 * invH, 0.005 * invH);
      cricketHead.visible = false;
      head.add(cricketHead);
      this._cricketHead = cricketHead;

      // Ustad Ji procedural fallback head
      const ustadHead = new THREE.Group();
      const pagMat = new THREE.MeshStandardMaterial({ color: 0x33333a, roughness: 0.58 });
      const pagCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.09, 18), pagMat);
      pagCrown.position.set(0, 0.06, 0);
      const pagBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.01, 20), pagMat);
      pagBrim.position.set(0, 0.02, 0);
      ustadHead.add(pagCrown, pagBrim);
      ustadHead.scale.setScalar(invH);
      ustadHead.position.set(0, 0.110 * invH, 0.004 * invH);
      ustadHead.visible = false;
      head.add(ustadHead);
      this._ustadHead = ustadHead;

      // Tariq (Cyber Night tariq_xbot.glb): Contoured curved cyber-ninja mask & glowing arc visor (zero boxy bars!)
      const tariqHead = new THREE.Group();
      const ninjaMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.30, metalness: 0.55 });
      const tHood = new THREE.Mesh(new THREE.SphereGeometry(0.118, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.65), ninjaMat);
      tHood.position.set(0, 0.022, -0.008);
      const tVisorCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.072, 0.002, 0.062),
        new THREE.Vector3(-0.036, 0.006, 0.104),
        new THREE.Vector3(0.0, 0.008, 0.114),
        new THREE.Vector3(0.036, 0.006, 0.104),
        new THREE.Vector3(0.072, 0.002, 0.062)
      ]);
      const tVisor = new THREE.Mesh(new THREE.TubeGeometry(tVisorCurve, 18, 0.011, 8, false), cyanGlow);
      const tMaskCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.066, -0.044, 0.056),
        new THREE.Vector3(0.0, -0.054, 0.110),
        new THREE.Vector3(0.066, -0.044, 0.056)
      ]);
      const tMaskGlow = new THREE.Mesh(new THREE.TubeGeometry(tMaskCurve, 14, 0.007, 8, false), cyanGlow);
      tariqHead.add(tHood, tVisor, tMaskGlow);
      tariqHead.scale.setScalar(invH);
      tariqHead.position.set(0, 0.088 * invH, 0.004 * invH);
      tariqHead.visible = false;
      head.add(tariqHead);
      this._tariqHead = tariqHead;

      // Bilal procedural fallback headband
      const bilalBand = new THREE.Group();
      const bb = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.016, 8, 22), new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.5 }));
      bb.rotation.x = Math.PI / 2 - 0.15;
      bilalBand.add(bb);
      bilalBand.scale.setScalar(invH);
      bilalBand.position.set(0, 0.108 * invH, 0.005 * invH);
      bilalBand.visible = false;
      head.add(bilalBand);
      this._bilalBand = bilalBand;
    }

    // Dynamic Embroidered Ajrak Neck Scarf, Street Headphones, Dupatta, Capes, Skirts & Character Backpacks!
    if (chest) {
      const pChest = new THREE.Vector3();
      chest.getWorldPosition(pChest);
      this.tilt.worldToLocal(pChest);
      const collarHolder = this._alignToTiltSpace(chest, new THREE.Vector3(pChest.x, pChest.y + 0.06, pChest.z));

      const scarfCollar = new THREE.Group();
      const knitMat = new THREE.MeshPhysicalMaterial({
        color: 0xf59e0b, roughness: 0.78, sheen: 0.72, sheenColor: new THREE.Color(0xfde047)
      });
      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.022, 10, 22), knitMat);
      ring1.rotation.x = Math.PI / 2 + 0.14;
      ring1.position.set(0, 0.032, 0.006);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.018, 8, 22), knitMat);
      ring2.rotation.x = Math.PI / 2 + 0.24;
      ring2.position.set(0, 0.012, 0.012);
      const frontFoldL = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.16, 0.020, 2, 0.008), knitMat);
      frontFoldL.position.set(-0.032, -0.055, 0.095);
      frontFoldL.rotation.set(-0.18, 0.12, 0.14);
      const frontFoldR = new THREE.Mesh(new RoundedBoxGeometry(0.050, 0.13, 0.018, 2, 0.008), knitMat);
      frontFoldR.position.set(0.035, -0.045, 0.092);
      frontFoldR.rotation.set(-0.16, -0.10, -0.12);
      scarfCollar.add(ring1, ring2, frontFoldL, frontFoldR);
      collarHolder.add(scarfCollar);
      this._scarfCollar = scarfCollar;
      this._scarfKnitMat = knitMat;

      // Twin tapered woven Ajrak scarf drapes trailing naturally behind left shoulder
      this._scarfTails = [];
      for (let i = 0; i < 2; i++) {
        const tailPivot = new THREE.Group();
        tailPivot.position.set(-0.07 + i * 0.045, 0.03, -0.09);
        const strip = new THREE.Mesh(scarfRibbonGeo, i === 0 ? this._outfitMats.scarf : this._outfitMats.capMain);
        strip.scale.set(1, 1 - i * 0.18, 1);
        strip.position.set(0, -0.01, -0.02);
        tailPivot.add(strip);
        tailPivot.rotation.x = 0.55;
        collarHolder.add(tailPivot);
        this._scarfTails.push(tailPivot);
      }

      // Noor (Royal Heritage): Sculpted curved crimson-gold Mughal shoulder capelet + gold sun brooch + leather cross-body satchel strap (matches noor-mughal.jpg!)
      const capeGroup = new THREE.Group();
      const capeTex = createDupattaTexture('noor');
      const capeMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: capeTex || null,
        roughness: 0.48,
        sheen: 0.72,
        sheenColor: new THREE.Color(0xfacc15),
        side: THREE.DoubleSide
      });
      // Curved draped cape mantle curving softly around back & shoulders (zero flat extruded slab!)
      const mantleCurve = [
        new THREE.Vector2(0.148, 0.025),
        new THREE.Vector2(0.185, -0.12),
        new THREE.Vector2(0.225, -0.34),
        new THREE.Vector2(0.245, -0.52)
      ];
      const mantleGeo = new THREE.LatheGeometry(mantleCurve, 22, Math.PI * 0.52, Math.PI * 0.96);
      const mantleMesh = new THREE.Mesh(mantleGeo, capeMat);
      mantleMesh.position.set(0, 0.012, -0.022);
      mantleMesh.rotation.x = 0.14;
      // Ornate golden Mughal sun brooch & brown leather cross-body explorer strap
      const brooch = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 16), goldTrim);
      brooch.rotation.x = Math.PI / 2;
      brooch.position.set(0.068, -0.015, 0.118);
      const broochGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.012, 0), new THREE.MeshStandardMaterial({ color: 0x047857, roughness: 0.2 }));
      broochGem.position.set(0.068, -0.015, 0.126);
      capeGroup.add(mantleMesh, brooch, broochGem);
      capeGroup.visible = false;
      collarHolder.add(capeGroup);
      this._royalCape = capeGroup;
      this._royalCapeMat = capeMat;

      // Cyber-Bot X-7 Chest Core Arc Reactor + Dual Back Thrusters (procedural fallback)
      const robotGear = new THREE.Group();
      const reactorRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.012, 8, 16), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 }));
      reactorRing.position.set(0, -0.14, 0.14);
      const reactorCore = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.040, 0.02, 14), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
      reactorCore.rotation.x = Math.PI / 2;
      reactorCore.position.set(0, -0.14, 0.142);
      robotGear.add(reactorRing, reactorCore);
      for (const sx of [-0.085, 0.085]) {
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.24, 10), new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.25 }));
        pod.position.set(sx, -0.15, -0.17);
        pod.rotation.x = 0.16;
        const nozzle = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
        nozzle.position.set(sx, -0.27, -0.19);
        robotGear.add(pod, nozzle);
      }
      robotGear.visible = false;
      collarHolder.add(robotGear);
      this._robotBody = robotGear;

      // Cyber-Bot X-7 (tariq_xbot.glb): Portrait-matched chest Arc Reactor, brass collar & slim twin thrusters
      const cyberXBody = new THREE.Group();
      const cxbSilver = new THREE.MeshStandardMaterial({ color: 0x9fb4c9, metalness: 0.80, roughness: 0.22 });
      const cxbBrass = new THREE.MeshStandardMaterial({ color: 0xd0a24a, metalness: 0.88, roughness: 0.26 });
      const cxbCyan = new THREE.MeshBasicMaterial({ color: 0x4df3ff });
      const cxbDark = new THREE.MeshStandardMaterial({ color: 0x162235, metalness: 0.72, roughness: 0.28 });

      const cxCollar = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.011, 8, 22), cxbBrass);
      cxCollar.rotation.x = Math.PI / 2 + 0.16;
      cxCollar.position.set(0, 0.016, 0.008);
      const cxBezel = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.010, 10, 22), cxbSilver);
      cxBezel.position.set(0, -0.105, 0.128);
      const cxInnerRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.004, 8, 20), cxbBrass);
      cxInnerRing.position.set(0, -0.105, 0.132);
      const cxCore = new THREE.Mesh(new THREE.CircleGeometry(0.033, 20), cxbCyan);
      cxCore.position.set(0, -0.105, 0.133);
      cyberXBody.add(cxCollar, cxBezel, cxInnerRing, cxCore);

      for (const sgn of [-1, 1]) {
        const sDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 14), cxbBrass);
        sDisc.rotation.z = Math.PI / 2;
        sDisc.position.set(sgn * 0.165, -0.02, 0.0);
        const sCore = new THREE.Mesh(new THREE.CircleGeometry(0.015, 12), cxbCyan);
        sCore.rotation.y = sgn > 0 ? Math.PI / 2 : -Math.PI / 2;
        sCore.position.set(sgn * 0.172, -0.02, 0.0);
        // Slim contoured spine thruster fins (not boxy barrels!)
        const fin = new THREE.Mesh(new RoundedBoxGeometry(0.042, 0.21, 0.052, 2, 0.014), cxbDark);
        fin.position.set(sgn * 0.058, -0.11, -0.128);
        fin.rotation.x = 0.12;
        const vent = new THREE.Mesh(new THREE.CircleGeometry(0.016, 12), cxbCyan);
        vent.rotation.x = Math.PI / 2 + 0.12;
        vent.position.set(sgn * 0.058, -0.215, -0.140);
        cyberXBody.add(sDisc, sCore, fin, vent);
      }
      cyberXBody.visible = false;
      collarHolder.add(cyberXBody);
      this._cyberXBody = cyberXBody;

      // Cricket Star: Willow Bat strapped diagonally across back
      const cricketGear = new THREE.Group();
      const batWillow = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.56, 0.032, 2, 0.008), new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.55 }));
      const batGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.5 }));
      batGrip.position.set(0, 0.37, 0);
      const batWrap = new THREE.Group();
      batWrap.add(batWillow, batGrip);
      batWrap.position.set(0.02, -0.16, -0.13);
      batWrap.rotation.z = -0.52;
      cricketGear.add(batWrap);
      cricketGear.visible = false;
      collarHolder.add(cricketGear);
      this._cricketBat = cricketGear;

      // Ustad Ji: Wooden Charkhi kite-string spool strapped across back
      const ustadGear = new THREE.Group();
      const charkhiWood = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.68 });
      const charkhiWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.022, 16), charkhiWood);
      charkhiWheel.rotation.x = Math.PI / 2;
      const charkhiThread = new THREE.Mesh(new THREE.CylinderGeometry(0.090, 0.090, 0.13, 16), new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.45 }));
      charkhiThread.rotation.x = Math.PI / 2;
      const charkhiWheel2 = charkhiWheel.clone();
      charkhiWheel.position.set(0, -0.18, -0.14);
      charkhiThread.position.set(0, -0.18, -0.20);
      charkhiWheel2.position.set(0, -0.18, -0.26);
      ustadGear.add(charkhiWheel, charkhiThread, charkhiWheel2);
      ustadGear.visible = false;
      collarHolder.add(ustadGear);
      this._ustadCharkhi = ustadGear;

      // Off-Duty Inspector Runner: Patrol Lathi baton strapped diagonally on back
      const wardenBackGear = new THREE.Group();
      const lathiBaton = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.66, 8), new THREE.MeshStandardMaterial({ color: 0x5c2e14, roughness: 0.48 }));
      lathiBaton.position.set(0, -0.16, -0.165);
      lathiBaton.rotation.z = 0.54;
      wardenBackGear.add(lathiBaton);
      wardenBackGear.visible = false;
      collarHolder.add(wardenBackGear);
      this._wardenBackBaton = wardenBackGear;

      // Rumi: Street-artist painted backpack with spray-paint can poking out
      const rumiPack = new THREE.Group();
      const rpBody = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.30, 0.13, 3, 0.03), new THREE.MeshStandardMaterial({ color: 0xc9422e, roughness: 0.52 }));
      rpBody.position.set(0, -0.18, -0.17);
      const rpFlap = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.08, 0.14, 2, 0.02), new THREE.MeshStandardMaterial({ color: 0xffb830, roughness: 0.42 }));
      rpFlap.position.set(0, -0.07, -0.17);
      const sprayCan = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 12), new THREE.MeshStandardMaterial({ color: 0x22d3ee, metalness: 0.65, roughness: 0.25 }));
      sprayCan.position.set(0.09, -0.02, -0.17);
      sprayCan.rotation.z = -0.22;
      const sprayCap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.03, 10), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }));
      sprayCap.position.set(0.105, 0.06, -0.17);
      rumiPack.add(rpBody, rpFlap, sprayCan, sprayCap);
      rumiPack.visible = false;
      collarHolder.add(rumiPack);
      this._rumiPack = rumiPack;

      // Bilal: Silver chain necklace + Skateboard strapped diagonally across back
      const bilalGear = new THREE.Group();
      const deck = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.68, 0.024, 2, 0.01), new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42 }));
      const deckStripe = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.50, 0.028, 1, 0.008), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }));
      const boardWrap = new THREE.Group();
      boardWrap.add(deck, deckStripe);
      for (const wy of [-0.20, 0.20]) {
        for (const wx of [-0.07, 0.07]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.024, 10), new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.3 }));
          wh.rotation.z = Math.PI / 2;
          wh.position.set(wx, wy, -0.032);
          boardWrap.add(wh);
        }
      }
      boardWrap.position.set(0, -0.18, -0.18);
      boardWrap.rotation.z = 0.42;
      bilalGear.add(boardWrap);
      bilalGear.visible = false;
      collarHolder.add(bilalGear);
      this._bilalGear = bilalGear;

      // Tariq (Cyber Night): Dual glowing cyan cyber-blades in an X on back
      const tariqBack = new THREE.Group();
      const bladeMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      const hiltMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.22 });
      for (const sgn of [-1, 1]) {
        const scabbard = new THREE.Group();
        const blade = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.64, 0.012, 1, 0.005), bladeMat);
        const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 8), hiltMat);
        hilt.position.set(0, 0.36, 0);
        scabbard.add(blade, hilt);
        scabbard.position.set(sgn * 0.04, -0.14, -0.17);
        scabbard.rotation.z = sgn * 0.56;
        tariqBack.add(scabbard);
      }
      tariqBack.visible = false;
      collarHolder.add(tariqBack);
      this._tariqBack = tariqBack;

      // Hira (Street Rebel): Twin graffiti spray-canister rebel pack on back
      const hiraPack = new THREE.Group();
      const hpMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.55 });
      const hpBase = new THREE.Mesh(new RoundedBoxGeometry(0.20, 0.22, 0.10, 3, 0.025), hpMat);
      hpBase.position.set(0, -0.18, -0.15);
      hiraPack.add(hpBase);
      for (const [sx, col] of [[-0.055, 0xf59e0b], [0.055, 0xb83b2e]]) {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 12), new THREE.MeshStandardMaterial({ color: col, metalness: 0.45, roughness: 0.32 }));
        can.position.set(sx, -0.12, -0.175);
        hiraPack.add(can);
      }
      hiraPack.visible = false;
      collarHolder.add(hiraPack);
      this._hiraPack = hiraPack;

      // Inspector Chacha chest sash kept empty on custom soldier GLB (armored tactical rig has own vest!)
      const wardenSash = new THREE.Group();
      wardenSash.visible = false;
      collarHolder.add(wardenSash);
      this._wardenSash = wardenSash;

      // Inspector Chacha: Glowing red/blue patrol shoulder beacon
      const wardenBeacon = new THREE.Group();
      const beaconBase = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.03, 0.04, 1, 0.008), new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.3 }));
      const beaconRed = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      beaconRed.position.set(-0.014, 0.020, 0);
      const beaconBlue = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }));
      beaconBlue.position.set(0.014, 0.020, 0);
      wardenBeacon.add(beaconBase, beaconRed, beaconBlue);
      wardenBeacon.position.set(0.15, 0.04, -0.02);
      wardenBeacon.visible = false;
      collarHolder.add(wardenBeacon);
      this._wardenBeacon = wardenBeacon;

      // Noor (Royal Heritage): Golden Shahi Aegis round Mughal shield mounted neatly over cape on back
      const noorShield = new THREE.Group();
      const shRim = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.022, 20), goldTrim);
      shRim.rotation.x = Math.PI / 2;
      const shFace = new THREE.Mesh(new THREE.CylinderGeometry(0.140, 0.140, 0.026, 20), new THREE.MeshStandardMaterial({ color: 0x047857, roughness: 0.35, metalness: 0.45 }));
      shFace.rotation.x = Math.PI / 2;
      const shBoss = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), goldTrim);
      shBoss.position.set(0, 0, -0.016);
      noorShield.add(shRim, shFace, shBoss);
      noorShield.position.set(0, -0.19, -0.17);
      noorShield.visible = false;
      collarHolder.add(noorShield);
      this._noorShield = noorShield;

      // Mehak (Basant Queen): Sculpted thin paper Basant patang diamond kite + bowed kaman spar on back!
      const mehakKite = new THREE.Group();
      const mkShape = new THREE.Shape();
      mkShape.moveTo(0, 0.17);
      mkShape.lineTo(0.15, 0.01);
      mkShape.lineTo(0, -0.17);
      mkShape.lineTo(-0.15, 0.01);
      mkShape.closePath();
      const mkGeo = new THREE.ExtrudeGeometry(mkShape, { depth: 0.008, bevelEnabled: false });
      mkGeo.translate(0, 0, -0.004);
      const mkBody = new THREE.Mesh(mkGeo, new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42 }));
      const mkBandShape = new THREE.Shape();
      mkBandShape.moveTo(0, 0.172);
      mkBandShape.lineTo(0.075, 0.092);
      mkBandShape.lineTo(-0.075, -0.068);
      mkBandShape.lineTo(-0.152, 0.010);
      mkBandShape.closePath();
      const mkBandGeo = new THREE.ExtrudeGeometry(mkBandShape, { depth: 0.010, bevelEnabled: false });
      mkBandGeo.translate(0, 0, -0.005);
      const mkStripe = new THREE.Mesh(mkBandGeo, new THREE.MeshStandardMaterial({ color: 0xdb2777, roughness: 0.42 }));
      const mkSpar = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.14, 0.01, -0.006),
          new THREE.Vector3(0, 0.095, -0.012),
          new THREE.Vector3(0.14, 0.01, -0.006)
        ]), 12, 0.0045, 6, false),
        this._outfitMats.spar
      );
      const mkTail1 = new THREE.Mesh(scarfRibbonGeo, new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.45 }));
      mkTail1.scale.set(0.55, 0.60, 0.6);
      mkTail1.position.set(-0.02, -0.17, -0.008);
      mkTail1.rotation.z = -0.16;
      const mkTail2 = new THREE.Mesh(scarfRibbonGeo, new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.45 }));
      mkTail2.scale.set(0.55, 0.55, 0.6);
      mkTail2.position.set(0.02, -0.17, -0.008);
      mkTail2.rotation.z = 0.16;
      mehakKite.add(mkBody, mkStripe, mkSpar, mkTail1, mkTail2);
      mehakKite.position.set(0, -0.17, -0.165);
      mehakKite.visible = false;
      collarHolder.add(mehakKite);
      this._mehakKite = mehakKite;

      // Zara: Compact Anarkali leather messenger satchel (procedural fallback)
      const zaraPack = new THREE.Group();
      const zpBody = new THREE.Mesh(new RoundedBoxGeometry(0.20, 0.22, 0.10, 2, 0.025), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.52 }));
      zpBody.position.set(0, -0.19, -0.15);
      zaraPack.add(zpBody);
      zaraPack.visible = false;
      collarHolder.add(zaraPack);
      this._zaraPack = zaraPack;

      // Areeba (Neon Skater): Compact neon-trimmed skater pack
      const areebaPack = new THREE.Group();
      const apBody = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.16, 0.095, 3, 0.025), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.45 }));
      apBody.position.set(0, -0.17, -0.155);
      for (const sx of [-0.062, 0.062]) {
        const spk = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 16), cyanGlow);
        spk.position.set(sx, -0.17, -0.204);
        areebaPack.add(spk);
      }
      areebaPack.add(apBody);
      areebaPack.visible = false;
      collarHolder.add(areebaPack);
      this._areebaPack = areebaPack;

      // Ustad Ji: Subtle cream-gold inner lapel accent kept clear of coat mesh
      const ustadShawl = new THREE.Group();
      ustadShawl.visible = false;
      collarHolder.add(ustadShawl);
      this._ustadShawl = ustadShawl;

      // Sufi Dervish: Carved wooden tasbih prayer bead necklace draped on chest + small hip lantern (matches sufi-dervish.jpg!)
      const dervishGear = new THREE.Group();
      const lanternBody = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.024, 0.072, 6), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
      lanternBody.position.set(0.175, -0.28, 0.04);
      const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.030, 6), goldTrim);
      lanternCap.position.set(0.175, -0.23, 0.04);
      dervishGear.add(lanternBody, lanternCap);
      dervishGear.visible = false;
      collarHolder.add(dervishGear);
      this._dervishGear = dervishGear;

      // Rex (Dino Mascot): Festive Lahore marigold & emerald mascot bandana collar
      const dinoCollar = new THREE.Group();
      const dcRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 8, 18), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }));
      dcRing.rotation.x = Math.PI / 2 + 0.2;
      dcRing.position.set(0, 0.02, 0.03);
      const dcTag = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.4 }));
      dcTag.position.set(0, -0.02, 0.19);
      dinoCollar.add(dcRing, dcTag);
      dinoCollar.visible = false;
      collarHolder.add(dinoCollar);
      this._dinoCollar = dinoCollar;
    }

    // Girl Skirt Flare + Rex Dino Mascot Wagging Tail + Dorsal Spine Spikes attached smoothly at torso/hips!
    if (torso) {
      const pTorso = new THREE.Vector3();
      torso.getWorldPosition(pTorso);
      this.tilt.worldToLocal(pTorso);
      const hipHolder = this._alignToTiltSpace(torso, new THREE.Vector3(pTorso.x, pTorso.y, pTorso.z));

      const skirtGeo = new THREE.CylinderGeometry(0.185, 0.30, 0.32, 18, 1, true);
      const skirtMesh = new THREE.Mesh(skirtGeo, new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.56, side: THREE.DoubleSide }));
      skirtMesh.position.set(0, -0.10, 0);
      skirtMesh.visible = false;
      hipHolder.add(skirtMesh);
      this._girlSkirt = skirtMesh;

      // Dino Mascot sculpted multi-segment wagging T-Rex tail & dorsal spines
      const dinoBody = new THREE.Group();
      const dGreen = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.48 });
      const dOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42 });
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, -0.06, -0.13);
      for (let ti = 0; ti < 4; ti++) {
        const rad0 = 0.115 - ti * 0.024;
        const rad1 = Math.max(0.024, rad0 - 0.024);
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(rad1, rad0, 0.22, 10), dGreen);
        seg.rotation.x = Math.PI / 2 + 0.16;
        seg.position.set(0, -0.02 * ti, -0.10 - ti * 0.18);
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.065, 5), dOrange);
        sp.rotation.x = -0.35;
        sp.position.set(0, 0.08 - 0.02 * ti, -0.10 - ti * 0.18);
        tailPivot.add(seg, sp);
      }
      dinoBody.add(tailPivot);
      this._dinoTailPivot = tailPivot;
      for (let bi = 0; bi < 3; bi++) {
        const bSp = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.072, 5), dOrange);
        bSp.rotation.x = -0.75;
        bSp.position.set(0, 0.12 + bi * 0.12, -0.145);
        dinoBody.add(bSp);
      }
      dinoBody.visible = false;
      hipHolder.add(dinoBody);
      this._dinoBody = dinoBody;
    }

    // The android body ships with nothing between ribcage and pelvis: give it a ribbed, flexible waist
    const spine = /tariq_xbot/i.test(this.modelUrl || '') && this._getBone('Spine', 'mixamorig:Spine');
    if (spine) {
      const p = new THREE.Vector3();
      spine.getWorldPosition(p);
      this.tilt.worldToLocal(p);
      const holder = this._alignToTiltSpace(spine, p);
      const profile = Array.from({ length: 49 }, (_, i) => {
        const t = i / 48;
        return new THREE.Vector2(0.082 - 0.012 * Math.sin(t * Math.PI) + 0.006 * Math.abs(Math.sin(t * Math.PI * 7)), -0.07 + t * 0.24);
      });
      const waist = new THREE.Mesh(new THREE.LatheGeometry(profile, 36), new THREE.MeshStandardMaterial({ color: 0x1a2029, roughness: 0.55, metalness: 0.35 }));
      waist.scale.z = 0.82;
      holder.add(waist);
    }

    // Wristbands & Neon Glow Skates
    for (const [wb, side] of [[wristL, 'L'], [wristR, 'R']]) {
      if (!wb) continue;
      const invW = this._boneInvScale(wb);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.033, 0.024, 12), this._outfitMats.capMain);
      cuff.scale.setScalar(invW);
      cuff.position.set(0, -0.012 * invW, 0);
      wb.add(cuff);
      if (side === 'L') this._wristL = cuff;
      else this._wristR = cuff;
    }

    const footL = this._getBone('Foot.L', 'FootL', 'foot.l', 'LeftFoot', 'mixamorig:LeftFoot');
    const footR = this._getBone('Foot.R', 'FootR', 'foot.r', 'RightFoot', 'mixamorig:RightFoot');
    this._neonSkates = [];
    const skateRailMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.72, roughness: 0.25 });
    for (const ft of [footL, footR]) {
      if (!ft) continue;
      const pFoot = new THREE.Vector3();
      ft.getWorldPosition(pFoot);
      this.tilt.worldToLocal(pFoot);
      const skateHolder = this._alignToTiltSpace(ft, new THREE.Vector3(pFoot.x, Math.max(0.04, pFoot.y - 0.02), pFoot.z));
      const frame = new THREE.Mesh(new RoundedBoxGeometry(0.054, 0.028, 0.24, 2, 0.010), skateRailMat);
      skateHolder.add(frame);
      for (const wz of [-0.08, 0, 0.08]) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.026, 14), cyanGlow);
        wh.rotation.z = Math.PI / 2;
        wh.position.set(0, -0.022, wz);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.030, 10), magentaGlow);
        hub.rotation.z = Math.PI / 2;
        hub.position.set(0, -0.022, wz);
        skateHolder.add(wh, hub);
      }
      skateHolder.visible = false;
      this._neonSkates.push(skateHolder);
    }

    // Crisp Sculpted Golden Basant Shahi Gudda Kite mounted stably on Rumi's back!
    if (torso) {
      const kiteG = new THREE.Group();
      kiteG.position.set(0, 0.98, -0.16);
      kiteG.rotation.set(0.08, 0, 0);
      kiteG.add(this.patang = buildPatang(0.24));

      // Animated fluttering kite tails hanging dynamically behind!
      this._kiteTails = [];
      for (let i = 0; i < 2; i++) {
        const kp = new THREE.Group();
        kp.position.set(i === 0 ? -0.05 : 0.05, -0.20, -0.015);
        const strip = new THREE.Mesh(
          scarfRibbonGeo,
          i === 0 ? this._outfitMats.kiteTrim : this._outfitMats.kiteCyan
        );
        strip.scale.set(0.75, 0.85, 0.8);
        kp.add(strip);
        kiteG.add(kp);
        this._kiteTails.push(kp);
      }

      this.tilt.updateMatrixWorld(true);
      const kiteAnchor = chest || torso;
      if (kiteAnchor) {
        const restPos = new THREE.Vector3();
        kiteAnchor.getWorldPosition(restPos);
        this.tilt.worldToLocal(restPos);
        const tiltInv = new THREE.Quaternion();
        this.tilt.getWorldQuaternion(tiltInv).invert();
        const boneQ = new THREE.Quaternion();
        kiteAnchor.getWorldQuaternion(boneQ);
        boneQ.premultiply(tiltInv);
        this._kiteAnchorBone = kiteAnchor;
        this._kiteRestQuatInv = boneQ.clone().invert();
        this._kiteRestOffset = new THREE.Vector3(0, 0.08, -0.20);
        this._kiteBaseQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, 0, 0));
      }

      if (this._kiteAnchorBone) {
        const initPos = new THREE.Vector3();
        this._kiteAnchorBone.getWorldPosition(initPos);
        this.tilt.worldToLocal(initPos);
        kiteG.position.copy(initPos).add(this._kiteRestOffset);
      }
      kiteG.visible = (this.modelStyle !== 'dino' && this.modelStyle !== 'robot');
      this.tilt.add(kiteG);
      this.shahiKite = kiteG;
    }

    if (idleAction) idleAction.stop();
  }

  _makeWarden() {
    // Dress Chacha Rasheed as an authentic, seasoned Punjab Traffic Police / Lahore Warden!
    const isChachaGlb = /chacha_soldier/i.test(this.modelUrl || '');
    const assets = getLahoreAssets();
    const { clothBumpTex } = assets.charDetail || {};

    if (!isChachaGlb) {
      this.model.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        const mNames = Array.isArray(node.material) ? node.material.map((m) => m?.name || '').join(' ') : (node.material?.name || '');
        const fullNm = `${node.name || ''} ${mNames}`;
        // Hide Ustad Ji's fedora & full beard so Chacha's crisp Sillitoe peaked cap & handlebar mustache shine!
        if (/wolf3d_headwear|wolf3d_beard|wolf3d_glasses/i.test(fullNm)) {
          node.visible = false;
          return;
        }
        const isLegs = /legs|bottom/i.test(fullNm);
        const isFeet = /feet|footwear|shoe|boot/i.test(fullNm);
        // Preserve CharacterRealism's spatial-painted Punjab Police uniform textures on RPM GLBs!
        const hasPaintedUniform = !!(node.material?.map && this._isMixamoRpm);
        const handleMat = (m) => {
          if (!m || !m.color) return m;
          if (!hasPaintedUniform && /outfit_top|top/i.test(fullNm)) {
            const shirt = m.clone();
            shirt.map = null;
            shirt.color.setHex(0x1b3f74);
            shirt.roughness = 0.56;
            if (clothBumpTex) { shirt.bumpMap = clothBumpTex; shirt.bumpScale = 0.018; }
            return shirt;
          }
          if (!hasPaintedUniform && isLegs) {
            const pants = m.clone();
            pants.map = null;
            pants.color.setHex(0x0f172a);
            pants.roughness = 0.64;
            if (clothBumpTex) { pants.bumpMap = clothBumpTex; pants.bumpScale = 0.015; }
            return pants;
          }
          if (!hasPaintedUniform && isFeet) {
            const boot = m.clone();
            boot.map = null;
            boot.color.setHex(0x111827);
            boot.roughness = 0.28;
            boot.metalness = 0.16;
            return boot;
          }
          if (m.name === 'Purple' || m.name === 'Main') {
            m.color.setHex(0x193760);
            m.roughness = 0.58;
            if (clothBumpTex) { m.bumpMap = clothBumpTex; m.bumpScale = 0.018; }
          } else if (m.name === 'LightBlue' || m.name === 'Grey') {
            m.color.setHex(0x0f172a);
            m.roughness = 0.66;
            if (clothBumpTex) { m.bumpMap = clothBumpTex; m.bumpScale = 0.015; }
          } else if (m.name === 'White') {
            m.color.setHex(0x1e293b);
            m.roughness = 0.42;
          } else if (m.name === 'Skin' || /wolf3d_skin/i.test(m.name)) {
            m.color.lerp(new THREE.Color(0xd4966e), 0.30);
            m.roughness = 0.58;
          } else if (m.name === 'Hair' || /wolf3d_hair/i.test(m.name)) {
            m.color.setHex(0x475569);
            m.roughness = 0.64;
          }
          return m;
        };
        node.material = Array.isArray(node.material) ? node.material.map(handleMat) : handleMat(node.material);
      });
    }

    const idleAction = this.actions[this.CLIP.idle];
    if (idleAction) idleAction.reset().play();
    this.mixer.update(0.002);
    this.model.updateMatrixWorld(true);

    const head = this._getBone('Head', 'head', 'mixamorig:Head', 'mixamorigHead');
    const chest = this._getBone('Chest', 'Torso', 'Torso_1', 'Spine2', 'mixamorig:Spine2', 'mixamorigSpine2');
    const wristR = this._getBone('Wrist.R', 'WristR', 'Hand.R', 'RightHand', 'mixamorig:RightHand');

    const visorMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.18, metalness: 0.35 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.22, roughness: 0.22, metalness: 0.85 });
    const woodBaton = new THREE.MeshStandardMaterial({ color: 0x5c2e14, roughness: 0.48, metalness: 0.08 });

    if (head) {
      const invH = this._boneInvScale(head);
      this._fitted = buildFittedGear(this.model, this.modelStyle);

      // 3D Visual Story Reaction (! + Expanding Golden Whistle Wave Rings) overhead when Chacha spots theft!
      const alertG = new THREE.Group();
      alertG.position.set(0, (isChachaGlb ? 0.62 : 0.72) * invH, 0.04 * invH);
      alertG.scale.setScalar(invH * 1.85);
      const exclBadge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.028, 20),
        new THREE.MeshBasicMaterial({ color: 0xfffbeb })
      );
      exclBadge.rotation.x = Math.PI / 2;
      exclBadge.position.set(0, 0.14, 0);
      const exclRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.175, 0.022, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xe11d48 })
      );
      exclRim.position.set(0, 0.14, 0);
      const exclMat = new THREE.MeshBasicMaterial({ color: 0xe11d48 });
      const exclBar = new THREE.Mesh(new RoundedBoxGeometry(0.056, 0.165, 0.058, 1, 0.018), exclMat);
      exclBar.position.set(0, 0.175, 0);
      const exclDot = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), exclMat);
      exclDot.position.set(0, 0.045, 0);
      alertG.add(exclBadge, exclRim, exclBar, exclDot);
      this._alertRings = [];
      for (let i = 0; i < 2; i++) {
        const rm = new THREE.MeshBasicMaterial({
          color: i === 0 ? 0xfbbf24 : 0xff5722, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false
        });
        const r = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.026, 8, 24), rm);
        r.rotation.x = Math.PI / 2;
        r.position.y = -0.14;
        alertG.add(r);
        this._alertRings.push(r);
      }
      alertG.visible = false;
      head.add(alertG);
      this.headAlert = alertG;
    }

    if (chest) {
      const pChest = new THREE.Vector3();
      chest.getWorldPosition(pChest);
      this.tilt.worldToLocal(pChest);
      const chestH = this._alignToTiltSpace(chest, pChest);

      // Flashing Red/Blue Patrol Shoulder Strobe + Brass Whistle + Badge + Radio + Shoulder Epaulettes + Belt Pouches
      const strobeG = new THREE.Group();
      const sBase = new THREE.Mesh(new RoundedBoxGeometry(0.076, 0.028, 0.046, 1, 0.008), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.6 }));
      const bRed = new THREE.Mesh(new THREE.SphereGeometry(0.020, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a4b }));
      const bBlue = new THREE.Mesh(new THREE.SphereGeometry(0.020, 8, 8), new THREE.MeshBasicMaterial({ color: 0x2563eb }));
      bRed.position.set(-0.018, 0.020, 0);
      bBlue.position.set(0.018, 0.020, 0);
      strobeG.add(sBase, bRed, bBlue);
      strobeG.scale.setScalar(0.6);
      strobeG.position.set(0.145, 0.138, 0.005);
      chestH.add(strobeG);
      this._wardenPatrolRed = bRed;
      this._wardenPatrolBlue = bBlue;

      const radioBody = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.058, 0.024, 1, 0.006), visorMat);
      radioBody.position.set(-0.118, 0.092, 0.104);
      radioBody.rotation.z = 0.18;
      const radioAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.074, 6), visorMat);
      radioAnt.position.set(-0.128, 0.146, 0.098);
      chestH.add(radioBody, radioAnt);
    }

    if (wristR) {
      const pWrist = new THREE.Vector3();
      wristR.getWorldPosition(pWrist);
      this.tilt.worldToLocal(pWrist);
      const batonH = this._alignToTiltSpace(wristR, pWrist);
      const batonG = new THREE.Group();
      // Turned hardwood Lathi / Danda pointing forward (+Z) & slightly upright in Chacha's grip
      const lathiGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.002, 0),
        new THREE.Vector2(0.021, 0.02),
        new THREE.Vector2(0.019, 0.14),
        new THREE.Vector2(0.023, 0.16),
        new THREE.Vector2(0.017, 0.18),
        new THREE.Vector2(0.015, 0.44),
        new THREE.Vector2(0.002, 0.46)
      ], 12);
      const stick = new THREE.Mesh(lathiGeo, woodBaton);
      stick.rotation.x = 1.18;
      stick.position.set(0.0, -0.01, 0.01);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.05, 10), goldMat);
      tip.rotation.x = 1.18;
      tip.position.set(0.0, 0.0, 0.0);
      batonG.add(stick, tip);
      batonH.add(batonG);
    }

    if (idleAction) idleAction.stop();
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

  /** Snapshot pristine base materials once so switching runners never compounds tints or drops shaders. */
  _prepareMaterials() {
    if (!this._baseMaterials) {
      this._baseMaterials = new Map();
      this.model.traverse((o) => {
        if (!o.isMesh || !o.material || o.userData.sculpted) return;
        this._baseMaterials.set(
          o,
          Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone()
        );
      });
    }
    this._applyUpgradedMaterials(this.modelStyle);
  }

  _applyUpgradedMaterials(style) {
    if (this._baseMaterials) {
      this.model.traverse((o) => {
        if (!o.isMesh || !this._baseMaterials.has(o)) return;
        const base = this._baseMaterials.get(o);
        o.material = Array.isArray(base) ? base.map((m) => m.clone()) : base.clone();
      });
    }
    upgradeCharacterMaterials(this.model, { modelStyle: style, warden: this.warden });
    const seen = new Map();
    this.mats = {};
    this.model.traverse((o) => {
      if (!o.isMesh || !o.material || o.userData.sculpted) return;
      const apply = (m) => {
        if (seen.has(m.uuid)) return seen.get(m.uuid);
        const c = m.clone();
        if (c.envMapIntensity == null) c.envMapIntensity = 0.95;
        if (this._rimUniforms) attachCharacterRimAura(c, this._rimUniforms);
        seen.set(m.uuid, c);
        if (m.name) this.mats[m.name] = c;
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(apply) : apply(o.material);
    });
  }

  _makePursuer() {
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
    if (this.ghost || this.pursuer || this.warden) return;
    const c = cosmeticById(id);
    const meta = characterMeta(id);
    const style = meta?.modelStyle || 'rumi';
    const styleChanged = (this.modelStyle !== style);
    this.modelStyle = style;
    this._runCadence = meta?.runCadence || 1.0;
    this._runTilt = meta?.runTilt ?? 0.06;
    this._leanMul = meta?.leanMul || 1.0;
    if (styleChanged && this._hasCustomGlb) {
      this._applyUpgradedMaterials(style);
    }
    const { clothBumpTex } = getLahoreAssets().charDetail || {};
    const useOwnGltfColors = this._hasCustomGlb;

    if (!useOwnGltfColors) {
      const skinHex = style === 'robot' ? 0x64748b : style === 'dino' ? 0x16a34a : (style === 'noor' ? 0xe5ac86 : 0xe5a87a);
      const hairHex = style === 'robot' ? 0x334155 : style === 'dino' ? 0x15803d : (style === 'ustad' || style === 'warden_runner') ? 0x475569 : 0x1b1512;

      this.model.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (!m || !m.color || m.map) continue;
          if (m.name === 'LimeGreen' && style === 'noor') {
            m.color.setHex(0x0f766e);
            m.roughness = 0.44;
          } else if (m.name === 'Red' && style === 'noor') {
            m.color.setHex(0x9f1239);
            m.roughness = 0.44;
          } else if (m.name === 'Brown' && style === 'noor') {
            m.color.setHex(0x3b0764);
            m.roughness = 0.56;
          } else if (m.name === 'Gold' && style === 'noor') {
            m.color.setHex(0xfacc15);
            m.metalness = 0.72;
            m.roughness = 0.25;
          } else if (m.name === 'Purple') {
            m.color.setHex(c.jacket);
            m.roughness = 0.56;
            m.metalness = 0.04;
            if (clothBumpTex) { m.bumpMap = clothBumpTex; m.bumpScale = 0.015; }
          } else if (m.name === 'LightBlue') {
            m.color.setHex(c.trousers);
            m.roughness = 0.72;
            m.metalness = 0.02;
            if (clothBumpTex) { m.bumpMap = clothBumpTex; m.bumpScale = 0.018; }
          } else if (m.name === 'White') {
            m.color.setHex(c.shoes || 0xffffff);
            m.roughness = 0.36;
          } else if (m.name === 'Skin') {
            m.color.setHex(skinHex);
            m.roughness = 0.54;
          } else if (m.name === 'Hair') {
            m.color.setHex(hairHex);
            m.roughness = 0.62;
          }
        }
      });
    } else if (style === 'robot') {
      // Sleek cyber-android cyan accent without overwriting black eyes/joints
      if (this.mats.Main && !this.mats.Main.map) this.mats.Main.color.setHex(c.jacket);
    }

    if (this._outfitMats) {
      this._outfitMats.capMain.color.setHex(style === 'rumi' ? 0x1e293b : (style === 'zara' ? 0xf5efe6 : c.accent));
      this._outfitMats.capTrim.color.setHex(style === 'rumi' ? 0x117a65 : c.jacket);
      this._outfitMats.packShell.color.setHex(c.pack);
      this._outfitMats.packTrim.color.setHex(c.accent);
      this._outfitMats.packTrim.emissive.setHex(c.accent);
      this._outfitMats.packCore.color.setHex(c.capsule);
      this._outfitMats.packCore.emissive.setHex(c.capsule);
      this._outfitMats.scarf.color.setHex(style === 'zara' ? 0xffffff : c.accent);
      if (this._scarfKnitMat) this._scarfKnitMat.color.setHex(style === 'rumi' ? 0xf59e0b : c.accent);
    }
    // Toggle Wolf3D_Glasses (Bilal only) & Wolf3D_Headwear (Ustad Ji fedora only)
    this.model.traverse((n) => {
      if (!n.isMesh) return;
      const matNames = Array.isArray(n.material) ? n.material.map((m) => m?.name || '').join(' ') : (n.material?.name || '');
      const nm = `${n.name || ''} ${matNames}`;
      if (/wolf3d_glasses/i.test(nm)) {
        n.visible = (style === 'bilal');
      }
      if (/wolf3d_headwear/i.test(nm)) {
        n.visible = (style === 'ustad');
      }
      if (/wolf3d_beard/i.test(nm) && ['dervish', 'ustad', 'warden_runner'].includes(style)) {
        n.visible = false;
      }
      if (/wolf3d_hair/i.test(nm)) {
        n.visible = (style !== 'cyber_night' && style !== 'warden_runner');
      }
    });

    if (useOwnGltfColors && this._fittedFor !== style) {
      disposeFittedGear(this._fitted);
      this._fitted = buildFittedGear(this.model, style);
      this._fittedFor = style;
      if (this._rimUniforms) for (const m of this._fitted) attachCharacterRimAura(m.material, this._rimUniforms);
    }

    // Enable signature 3D gear & silhouettes per character
    const useFallbackHatProps = !useOwnGltfColors;
    if (this.streetCap) this.streetCap.visible = (useFallbackHatProps && style === 'rumi');
    if (this._rumiPack) this._rumiPack.visible = (style === 'rumi');
    if (this._zaraHead) this._zaraHead.visible = (useFallbackHatProps && style === 'zara');
    if (this._zaraBraid) this._zaraBraid.visible = (style === 'zara');
    if (this._bilalHead) this._bilalHead.visible = (useFallbackHatProps && style === 'bilal');
    if (this._bilalBand) this._bilalBand.visible = (useFallbackHatProps && style === 'bilal');
    if (this._bilalHoodUp) this._bilalHoodUp.visible = false;
    if (this._bilalGear) this._bilalGear.visible = (style === 'bilal');
    if (this._mehakHead) this._mehakHead.visible = (useFallbackHatProps && style === 'mehak');
    if (this._mehakTikka) this._mehakTikka.visible = (style === 'mehak');
    if (this._aminaHead) this._aminaHead.visible = (useFallbackHatProps && style === 'areeba');
    if (this._areebaPhones) this._areebaPhones.visible = (style === 'areeba');
    if (this._noorHead) this._noorHead.visible = (style === 'noor');
    const isCyberXGlb = (style === 'robot' && /tariq_xbot/i.test(this.modelUrl || ''));
    if (this._robotHead) this._robotHead.visible = (useFallbackHatProps && style === 'robot' && !isCyberXGlb);
    if (this._robotBody) this._robotBody.visible = (useFallbackHatProps && style === 'robot' && !isCyberXGlb);
    if (this._cyberXHead) this._cyberXHead.visible = isCyberXGlb;
    if (this._cyberXBody) this._cyberXBody.visible = isCyberXGlb;
    if (this._dinoHead) this._dinoHead.visible = (useFallbackHatProps && style === 'dino');
    if (this._dinoBody) this._dinoBody.visible = (useFallbackHatProps && style === 'dino');
    if (this._cricketHead) this._cricketHead.visible = (useFallbackHatProps && style === 'cricket');
    if (this._cricketBat) this._cricketBat.visible = (style === 'cricket');
    if (this._dervishGear) this._dervishGear.visible = (style === 'dervish');
    if (this._ustadHead) this._ustadHead.visible = (useFallbackHatProps && style === 'ustad');
    if (this._ustadCharkhi) this._ustadCharkhi.visible = (style === 'ustad');
    if (this._ustadShawl) this._ustadShawl.visible = false;
    if (this._wardenBackBaton) this._wardenBackBaton.visible = (style === 'warden_runner');
    if (this._wardenSash) this._wardenSash.visible = false;
    if (this._wardenBeacon) this._wardenBeacon.visible = (style === 'warden_runner');
    if (this._noorShield) this._noorShield.visible = (style === 'noor');
    if (this._mehakKite) this._mehakKite.visible = (style === 'mehak');
    // Calibrate stolen Golden Shahi Gudda clearance on the back so every humanoid character carries it without clipping packs/shields!
    if (this._kiteRestOffset) {
      const deepBack = ['rumi', 'bilal', 'noor', 'hira_punk', 'areeba', 'ustad', 'cricket', 'cyber_night'].includes(style);
      this._kiteRestOffset.set(0, 0, (style === 'rumi' || style === 'ustad') ? -0.44 : (deepBack || style === 'warden_runner' ? -0.25 : -0.17));
    }
    if (this.shahiKite) this.shahiKite.visible = (style !== 'dino' && style !== 'robot' && style !== 'mehak');
    if (this._zaraPack) this._zaraPack.visible = (useFallbackHatProps && style === 'zara');
    if (this._areebaPack) this._areebaPack.visible = (style === 'areeba');
    if (this._dinoCollar) this._dinoCollar.visible = (style === 'dino');
    if (this._tariqHead) this._tariqHead.visible = (style === 'cyber_night');
    if (this._tariqBack) this._tariqBack.visible = (style === 'cyber_night');
    if (this._hiraPack) this._hiraPack.visible = (style === 'hira_punk');
    if (this._scarfCollar) this._scarfCollar.visible = (useFallbackHatProps && (style === 'rumi' || style === 'zara'));
    if (this._scarfTails) {
      const showScarf = (style === 'rumi' || (useFallbackHatProps && style === 'zara'));
      for (const st of this._scarfTails) st.visible = showScarf;
    }
    if (this._royalCape) {
      this._royalCape.visible = (style === 'noor');
    }
    if (this._girlSkirt) {
      this._girlSkirt.visible = (useFallbackHatProps && (style === 'noor' || style === 'mehak'));
      this._girlSkirt.material.color.setHex(style === 'noor' ? c.accent : c.jacket);
    }
    if (this._neonSkates) {
      for (const sk of this._neonSkates) sk.visible = (style === 'areeba');
    }
    if (this._wristL) this._wristL.visible = false;
    if (this._wristR) this._wristR.visible = false;
  }

  _play(name, fade = 0.18, { once = false, timeScale = 1, forceRestart = false } = {}) {
    const next = this.actions[name];
    if (!next || (!forceRestart && next === this.current && next.isRunning())) {
      if (next) next.timeScale = timeScale;
      return;
    }
    next.reset();
    next.timeScale = timeScale;
    if (once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
    else next.setLoop(THREE.LoopRepeat, Infinity);
    next.fadeIn(fade).play();
    if (this.current && this.current !== next) this.current.fadeOut(fade);
    this.current = next;
  }

  setCap(on) { for (const m of this._fitted || []) if (m.name === 'policeCap') m.visible = on; }

  /** Straight to standing, with nothing of the last run left in the legs to blend from. */
  stand() {
    this.mixer?.stopAllAction();
    this._feet = null;
    this.current = this.actions[this.CLIP.idle];
    this.current?.reset().setEffectiveWeight(1).play();
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateT = 0;
  }

  /** Truck-art paint and road lights on both rides; no `body` means as they left the factory. */
  setRidePaint({ body, trim, glow }) {
    const p = this._ridePaint;
    if (!p) return;
    for (const m of [...p.body, ...p.trim]) m.userData.asli ??= [m.color.getHex(), m.emissive.getHex()];
    for (const [list, c] of [[p.body, body], [p.trim, trim]]) for (const m of list) {
      m.color.set(c || m.userData.asli[0]);
      m.emissive.set(c || m.userData.asli[1]);
    }
    this._painted = !!body;
    for (const l of p.lights) { l.visible = !!glow; if (glow) l.material.color.set(glow); }
  }

  setPowerGear(flags = {}) {
    this._powerFlags = flags;
  }

  getCaptureGripWorldPos(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    const b = this._getBone('Wrist.L', 'WristL', 'Hand.L', 'LowerArm.L', 'wrist.l', 'hand.l', 'LeftHand', 'mixamorig:LeftHand');
    if (b) {
      b.getWorldPosition(out);
      out.y -= 0.02;
      return out;
    }
    return this.root.getWorldPosition(out).add(new THREE.Vector3(0, 1.35, 0));
  }

  getHandWorldPos(side = 'R', out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    const s = side === 'L' ? 'L' : 'R';
    const sl = s.toLowerCase();
    const prefix = s === 'L' ? 'Left' : 'Right';
    const b = this._getBone(
      `Wrist.${s}`, `Wrist${s}`, `Hand.${s}`, `LowerArm.${s}`,
      `wrist.${sl}`, `hand.${sl}`, `${prefix}Hand`, `mixamorig:${prefix}Hand`
    );
    if (b) {
      b.getWorldPosition(out);
      out.y -= 0.02;
      return out;
    }
    const yaw = this.root.rotation.y || 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const lx = Math.cos(yaw) * (s === 'L' ? 0.16 : -0.16);
    const lz = -Math.sin(yaw) * (s === 'L' ? 0.16 : -0.16);
    return this.root.getWorldPosition(out).add(new THREE.Vector3(fx * 0.42 + lx, 1.18, fz * 0.42 + lz));
  }

  getCapturedAnkleWorldPos(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    const b = this._getBone('Foot.R', 'FootR', 'LowerLeg.R', 'foot.r', 'lowerleg.r', 'RightFoot', 'mixamorig:RightFoot', 'BackFoot.R', 'BackLowLeg.R');
    if (b) return b.getWorldPosition(out);
    return this.root.getWorldPosition(out);
  }

  getHeadWorldPos(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    if (this.head) return this.head.getWorldPosition(out);
    return this.root.getWorldPosition(out);
  }

  _updateRimAura(s, now) {
    if (!this._rimUniforms) return;
    const palette = [];
    if (s.hyper) palette.push([0xa855f7, 0xfacc15, 1.75]);
    if (s.boost || s.rush) palette.push([0xfbbf24, 0xff5722, 1.85]);
    if (s.magnet) palette.push([0x22d3ee, 0x2dd4bf, 1.55]);
    if (s.double) palette.push([0xffd400, 0xf59e0b, 1.50]);
    if (s.jetpack) palette.push([0x38bdf8, 0xe0f2fe, 1.50]);
    if (s.sneakers) palette.push([0xa3e635, 0x22d3ee, 1.40]);
    if (s.shield) palette.push([0x60a5fa, 0x38bdf8, 1.35]);
    if (s.rickshaw && !s.jetpack) palette.push([0x22c55e, 0xfacc15, 1.35]);
    if (s.cycle && !s.jetpack) palette.push([0xf43f5e, 0xfacc15, 1.40]);

    this._rimUniforms.uAuraTime.value = now;
    if (!palette.length) {
      this._rimUniforms.uAuraStrength.value = 0;
      return;
    }
    const idx = palette.length === 1 ? 0 : Math.floor(now * 2.2) % palette.length;
    const [c1, c2, strength] = palette[idx];
    this._rimUniforms.uAuraColor.value.setHex(c1);
    this._rimUniforms.uAuraColor2.value.setHex(c2);
    this._rimUniforms.uAuraStrength.value = strength;
  }

  _limb(kind, side) {
    const S = side === 'L' ? 'Left' : 'Right', l = side.toLowerCase();
    const cache = this._limbs ||= {};
    return cache[kind + side] ||= kind === 'arm'
      ? [this._getBone(`UpperArm.${side}`, `Arm.${side}`, `${S}Arm`, `mixamorig:${S}Arm`),
        this._getBone(`LowerArm.${side}`, `${S}ForeArm`, `mixamorig:${S}ForeArm`),
        this._getBone(`Wrist.${side}`, `Hand.${side}`, `wrist.${l}`, `${S}Hand`, `mixamorig:${S}Hand`)]
      : [this._getBone(`UpperLeg.${side}`, `${S}UpLeg`, `mixamorig:${S}UpLeg`),
        this._getBone(`LowerLeg.${side}`, `${S}Leg`, `mixamorig:${S}Leg`),
        this._getBone(`Foot.${side}`, `${S}Foot`, `mixamorig:${S}Foot`)];
  }

  /** How far the hips come down so bent or folded legs still meet the road. */
  _sink({ crouch = 0, sit = 0 }) {
    if (!crouch && !sit) return 0;
    if (!this._legLen) {
      const [hip, knee, foot] = this._limb('leg', 'L').map((b) => b?.getWorldPosition(new THREE.Vector3()));
      this._legLen = foot ? hip.distanceTo(knee) + knee.distanceTo(foot) : 0.8;
    }
    return this._legLen * ((1 - Math.cos(crouch)) * (1 - sit) + 0.94 * sit);
  }

  /** Lay an acted pose (see game/Scenes.js) over whatever clip is playing. */
  _applyPose(p) {
    const turn = (bone, [x = 0, y = 0, z = 0]) => {
      this._rotateBoneInTilt(bone, 0, 1, 0, y);
      this._rotateBoneInTilt(bone, 1, 0, 0, x);
      this._rotateBoneInTilt(bone, 0, 0, 1, z);
    };
    const { crouch = 0, sit = 0 } = p;
    for (const side of ['L', 'R']) {
      const [hip, knee, foot] = this._limb('leg', side), own = p[`leg${side}`] || [0, 0], far = side === 'L';
      const bend = crouch * (1 - sit);
      const h = -bend + own[0] - sit * (far ? 1.92 : 2.18), k = bend * 2 + own[1] + sit * (far ? 0.75 : 1.35);
      this._rotateBoneInTilt(hip, 0, 0, 1, own[2] || 0);
      this._rotateBoneInTilt(hip, 1, 0, 0, h);
      this._rotateBoneInTilt(knee, 1, 0, 0, k);
      if (bend) this._rotateBoneInTilt(foot, 1, 0, 0, -bend);
    }
    if (p.chest) turn(this.chest, p.chest);
    if (p.head) turn(this.head, p.head);
    for (const side of ['L', 'R']) if (p[side]?.k > 0.01) this._reach(side, p[side]);
  }

  /** Put a hand on a point: elbow solved from the arm's own length, so contact is real on every body. */
  _reach(side, { at, k, world, head, ground }) {
    const [up, low, hand] = this._limb('arm', side);
    if (!up || !low || !hand) return;
    const [goal, a, b, c, dir, pole] = this._ik ||= Array.from({ length: 6 }, () => new THREE.Vector3());
    goal.fromArray(at);
    if (!world) {
      if (head && this.head) {
        // Whistle: measured from the face, so it stays at the lips on any height
        this.head.getWorldPosition(goal);
        this.tilt.worldToLocal(goal).add(a.fromArray(at));
      } else if (ground) goal.y -= this.tilt.position.y;
      this.tilt.localToWorld(goal);
    }
    // Elbows fall down, out and a little back
    pole.set(side === 'L' ? 0.55 : -0.55, -1, -0.35).transformDirection(this.tilt.matrixWorld);
    this._bend(up, low, hand, k);
  }

  /** Two-bone solve towards ik goal, bending to the ik pole. */
  _bend(up, low, end, k) {
    const [goal, a, b, c, dir, pole] = this._ik;
    this._keep(up); this._keep(low); this._keep(end);
    up.getWorldPosition(a); low.getWorldPosition(b); end.getWorldPosition(c);
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    dir.subVectors(goal, a);
    const d = THREE.MathUtils.clamp(dir.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004);
    dir.normalize();
    goal.copy(a).addScaledVector(dir, d);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    aim(up, low, b.copy(dir).multiplyScalar(cos).addScaledVector(pole, Math.sqrt(1 - cos * cos)), k);
    low.getWorldPosition(c);
    aim(low, end, goal.sub(c).normalize(), k);
  }

  /** Stretch each leg's swing, front to back, by `k`. */
  _reachStride(k) {
    if (k < 1.02) return;
    this._ik ||= Array.from({ length: 6 }, () => new THREE.Vector3());
    const [goal, , , , , pole] = this._ik;
    this.tilt.updateMatrixWorld(true);
    for (const side of ['L', 'R']) {
      const [hip, knee, foot] = this._limb('leg', side);
      if (!hip || !knee || !foot) continue;
      const hipZ = this.tilt.worldToLocal(hip.getWorldPosition(goal)).z;
      const reach = this.tilt.worldToLocal(foot.getWorldPosition(goal));
      reach.z = hipZ + (reach.z - hipZ) * k;
      this.tilt.localToWorld(reach);
      pole.set(0, 0, 1).transformDirection(this.tilt.matrixWorld);
      const flat = foot.getWorldQuaternion(this._tmpQ0);
      this._bend(hip, knee, foot, 1);
      foot.quaternion.copy(foot.parent.getWorldQuaternion(this._tmpQ1).invert().multiply(flat));
      foot.updateMatrixWorld(true);
    }
  }

  /**
   * Real steps: each foot stays where it was put down until the body has moved
   * on, then swings to where it is needed next. Nothing slides, whether he is
   * creeping, backing away or being dragged round by the collar.
   */
  _plantFeet(dt) {
    const legs = { L: this._limb('leg', 'L'), R: this._limb('leg', 'R') };
    if (!legs.L[2] || !legs.R[2]) return;
    this._ik ||= Array.from({ length: 6 }, () => new THREE.Vector3());
    const [goal, , , , , pole] = this._ik, root = this.root, rest = this._footRest;
    if (this._feet?.was.distanceTo(root.position) > 1) this._feet = null;   // set down somewhere else, as when a new run follows an arrest
    const F = this._feet ||= { was: root.position.clone(), vel: new THREE.Vector3(), k: 0 };
    F.k = Math.min(1, F.k + dt / 0.16);
    if (dt > 0) F.vel.lerp(goal.subVectors(root.position, F.was).divideScalar(dt), Math.min(1, dt * 14));
    F.was.copy(root.position);
    const speed = Math.min(4, F.vel.length()), time = THREE.MathUtils.clamp(0.44 - 0.10 * speed, 0.16, 0.38);
    const cos = Math.cos(root.rotation.y), sin = Math.sin(root.rotation.y);
    for (const side of ['L', 'R']) {
      const p = rest[side].pos, f = F[side] ||= { at: new THREE.Vector3(), from: new THREE.Vector3(), home: new THREE.Vector3(), yaw: root.rotation.y, t: 1, set: false };
      f.home.set(root.position.x + cos * p.x + sin * p.z, 0, root.position.z - sin * p.x + cos * p.z);
      if (!f.set) { f.at.copy(f.home); f.set = true; }
      f.need = speed > 0.25 ? -goal.subVectors(f.at, f.home).dot(F.vel) / speed / (speed * time * 0.5 + 0.03)
        : (f.at.distanceTo(f.home) + Math.abs(Math.sin((root.rotation.y - f.yaw) / 2)) * 0.4) / 0.09;
    }
    // Going sideways, the foot on that side leads and the other only closes up, so the legs never cross
    const across = F.vel.x * cos - F.vel.z * sin;
    if (F.L.t >= 1 && F.R.t >= 1) {
      const f = F.L.need + across > F.R.need - across ? F.L : F.R;
      if (f.need > 1) { f.t = 0; f.from.copy(f.at); f.yaw0 = f.yaw; }
    }
    // Hips ride a little lower so a leg out in front still reaches the ground
    this.tilt.position.y -= F.k * (0.025 + 0.022 * speed);
    this.tilt.updateMatrixWorld(true);
    for (const side of ['L', 'R']) {
      const f = F[side], [hip, knee, foot] = legs[side];
      let lift = 0, pitch = 0;
      if (f.t < 1) {
        const late = Math.max(0, F[side === 'L' ? 'R' : 'L'].need - 1);   // hurry when the other foot is being left behind
        f.t = Math.min(1, f.t + dt / time * (1 + Math.min(1.5, late)));
        const e = f.t * f.t * (3 - 2 * f.t);
        goal.copy(f.home).addScaledVector(F.vel, time * 0.55 + (1 - f.t) * time);
        const p = rest[side].pos, own = Math.sign(p.x), off = ((goal.x - f.home.x) * cos - (goal.z - f.home.z) * sin) * own, over = Math.min(0, off + Math.abs(p.x) * 0.3) * own;
        goal.x -= cos * over; goal.z += sin * over;
        f.at.lerpVectors(f.from, goal, e);
        f.yaw = f.yaw0 + Math.atan2(Math.sin(root.rotation.y - f.yaw0), Math.cos(root.rotation.y - f.yaw0)) * e;
        lift = Math.sin(f.t * Math.PI) * (0.055 + 0.035 * Math.min(1, speed));
        pitch = (0.55 * Math.sin(Math.min(1, f.t * 1.6) * Math.PI) - 0.22 * f.t * Math.sin(f.t * Math.PI)) * Math.min(1, 0.4 + speed * 0.5);
      }
      goal.set(f.at.x, root.position.y + rest[side].pos.y + lift + Math.max(0, pitch) * 0.06, f.at.z);
      pole.set(side === 'L' ? 0.12 : -0.12, 0, 1).transformDirection(this.tilt.matrixWorld);
      this._bend(hip, knee, foot, F.k);
      this._tmpQ0.setFromEuler(new THREE.Euler(pitch, f.yaw, 0, 'YXZ')).multiply(rest[side].quat);
      foot.quaternion.slerp(foot.parent.getWorldQuaternion(this._tmpQ1).invert().multiply(this._tmpQ0), F.k);
      foot.updateMatrixWorld(true);
    }
  }

  /** Same signature as the procedural Courier. */
  update(dt, s = {}) {
    const mode = s.mode || 'run';
    const safeDt = Math.max(0, Math.min(dt, 0.033));
    const prevMode = this._lastMode || mode;
    if (prevMode !== mode) {
      if (prevMode === 'air' && mode === 'run') {
        // Smooth, weighty landing squash
        this._squash = -0.11;
        this._squashVel = 0;
      } else if (prevMode === 'run' && mode === 'air' && (s.vy ?? 0) > 0.5) {
        // Subtle takeoff stretch
        this._squash = 0.06;
        this._squashVel = 0;
      } else if (prevMode !== 'slide' && mode === 'slide') {
        this._squash = -0.07;
        this._squashVel = 0;
      }
      this._lastMode = mode;
    }
    this._squash = this._squash || 0;
    this._squashVel = this._squashVel || 0;
    // Critically damped spring back to neutral scale (no oscillation or jitter)
    const springK = 110;
    const damp = 21;
    this._squashVel += (-springK * this._squash - damp * this._squashVel) * safeDt;
    this._squash += this._squashVel * safeDt;
    if (Math.abs(this._squash) < 0.001 && Math.abs(this._squashVel) < 0.005) {
      this._squash = 0;
      this._squashVel = 0;
    }
    const sqY = Math.max(0.86, Math.min(1.09, 1 + this._squash));
    const sqXZ = 1 / Math.sqrt(sqY);
    this.tilt.scale.set(sqXZ, sqY, sqXZ);

    this.setState(mode);
    this.stateT += dt;
    const speed = Math.max(0, s.speed || 0);
    const merged = this._powerFlags ? { ...this._powerFlags, ...s } : s;
    const ridingRickshaw = !!merged.rickshaw && !merged.jetpack && mode !== 'crash';
    const ridingCycle = !!merged.cycle && !merged.jetpack && !ridingRickshaw && mode !== 'crash';

    const targetLean = (s.lean || 0) * (this._leanMul || 1.0);
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 12);
    this.root.rotation.z = this.lean * (merged.jetpack ? 0.36 : (ridingCycle ? 0.30 : 0.22));
    this.tilt.rotation.y = this.lean * (ridingCycle || ridingRickshaw ? 0.28 : 0.24);

    let tiltX = 0;
    let dropY = 0;
    let procRollActive = false;
    let rollPosY = 0;
    let rollPosZ = 0;
    let rollBallK = 0;

    switch (mode) {
      case 'alert': {
        this._play(this.CLIP.idle, 0.10, { timeScale: 1.3 });
        tiltX = -0.06;
        break;
      }
      case 'run': {
        if (ridingRickshaw) {
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.35 });
          tiltX = 0.06;
          dropY = -0.28 + Math.sin(performance.now() * 0.014) * 0.018;
        } else if (ridingCycle) {
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.35 });
          tiltX = 0.14;
          dropY = -0.10;
        } else {
          const boostMul = s.boost ? 1.35 : 1;
          const walkFallbackMul = !this.CLIP.matched?.run ? 2.25 : 1;
          const cadence = this._runCadence || 1.0;
          const runFade = (prevMode === 'alert' || prevMode === 'walk' || prevMode === 'opening') ? 0.04 : 0.09;
          // The clips cover about 4 m a second. Below that the feet match the road exactly; above it the stride lengthens too
          const pace = speed < 4 ? speed / 4 : (speed / 4) ** 0.58;
          const own = THREE.MathUtils.clamp(pace * boostMul * walkFallbackMul * cadence, 0.25, 4.4);
          this._play(this.CLIP.run, runFade, { timeScale: s.beat && speed > 12 ? onBeat(this.actions[this.CLIP.run], own, s.beat) : own });
          const speedLean = Math.min(0.11, Math.max(0, (speed - 9) * 0.006));
          tiltX = s.boost ? 0.26 : ((this._runTilt ?? 0.06) + speedLean);
          if (this.modelStyle === 'areeba') {
            this.root.rotation.z += Math.sin(performance.now() * 0.0065) * 0.055;
          }
        }
        break;
      }
      case 'air': {
        if (s.jetpack) {
          this._play(this.CLIP.idle, 0.10, { timeScale: 0.40 });
          const hov = Math.sin(performance.now() * 0.0075);
          tiltX = 0.48 + hov * 0.04;
          dropY = 0.08 + hov * 0.05;
        } else if (ridingRickshaw) {
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.35 });
          tiltX = (s.vy ?? 0) > 0 ? -0.14 : 0.10;
          dropY = -0.28;
        } else if (ridingCycle) {
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.35 });
          // Dynamic parkour BMX wheelie / bunny-hop tilt!
          tiltX = (s.vy ?? 0) > 0 ? -0.28 : 0.18;
          dropY = -0.08;
        } else {
          if (this.CLIP.matched?.jump) {
            this._play(this.CLIP.jump, 0.05, { once: true, timeScale: 1.58 });
          } else {
            this._play(this.CLIP.run, 0.05, { timeScale: s.sneakers ? 0.35 : 0.42 });
          }
          tiltX = (s.vy ?? 0) > 0 ? (s.sneakers ? 0.22 : 0.18) : -0.10;
        }
        break;
      }
      case 'slide': {
        if (ridingRickshaw) {
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.35 });
          tiltX = 0.12;
          dropY = -0.34;
        } else if (ridingCycle) {
          this._play(this.CLIP.idle, 0.08, { timeScale: 0.35 });
          tiltX = 0.42;
          dropY = -0.24;
        } else if (this._hasTrueRollClip) {
          const slideDur = Math.max(0.25, s.slideDur || 0.55);
          const rollClip = this.actions[this.CLIP.slide]?.getClip?.();
          const clipDur = rollClip?.duration || 1.33;
          const seq = s.rollSeq ?? 0;
          const restart = seq !== this._lastRollSeq;
          this._lastRollSeq = seq;
          this._play(this.CLIP.slide, 0.05, {
            once: true,
            timeScale: THREE.MathUtils.clamp(clipDur / slideDur, 1.4, 3.2),
            forceRestart: restart
          });
          tiltX = 0;
          dropY = 0;
        } else {
          // Subway Surfers 360° forward tucked somersault roll for RPM / custom GLB rigs
          const slideDur = Math.max(0.25, s.slideDur || 0.55);
          const seq = s.rollSeq ?? 0;
          this._lastRollSeq = seq;
          const p = (typeof s.slideT === 'number' && s.slideDur > 0)
            ? THREE.MathUtils.clamp(1 - s.slideT / s.slideDur, 0, 1)
            : THREE.MathUtils.clamp(this.stateT / slideDur, 0, 1);
          const eased = 1 - Math.pow(1 - p, 1.35);
          const theta = eased * Math.PI * 2;
          rollBallK = Math.sin(p * Math.PI);
          // Calm base clip so limbs don't casually stride inside the tucked ball
          this._play(this.CLIP.idle, 0.05, { timeScale: 0.25 });
          const isDino = this.modelStyle === 'dino';
          const c = isDino ? 0.72 : 0.50;
          procRollActive = true;
          tiltX = theta;
          rollPosY = c * (1 - Math.cos(theta)) + (isDino ? 0.36 * Math.sin(theta * 0.5) + 0.14 * rollBallK : 0.04 * rollBallK);
          rollPosZ = -c * Math.sin(theta);
        }
        break;
      }
      case 'stumble': {
        // The pose layer acts out the trip; the feet only lose their rhythm
        this._play(this.CLIP.run, 0.10, { timeScale: THREE.MathUtils.clamp(speed / 8.6, 0.6, 1.5) });
        tiltX = 0.05;
        break;
      }
      case 'crash': {
        this._play(this.CLIP.death, 0.1, { once: true, timeScale: 1.1 });
        if (!this.CLIP.matched?.death) {
          // Topples under its own weight, hits the road, bounces once and lies still
          const hit = 0.42, t = this.stateT;
          tiltX = t < hit ? 1.36 * (0.25 * (t / hit) + 0.75 * (t / hit) ** 2)
            : 1.36 - 0.16 * Math.abs(Math.sin((t - hit) * 11)) * Math.exp(-(t - hit) * 6);
        }
        break;
      }
      case 'glance': {
        const dir = Math.sign(s.lean || 1) || 1;
        if (this.head) this.head.rotation.y = dir * 0.55 * Math.min(1, this.stateT * 5);
        if (this.chest) this.chest.rotation.y = dir * 0.2;
        break;
      }
      case 'pose': {
        this._play(this.CLIP.pose, 0.25);
        break;
      }
      case 'walk': {
        if (s.plant) { this._play(this.CLIP.idle, 0.15); break; }   // feet are stepped by _plantFeet
        const hasTrueWalk = !!(this.CLIP.matched?.walk && this.CLIP.walk && this.actions[this.CLIP.walk]);
        const wClip = hasTrueWalk ? this.CLIP.walk : this.CLIP.run;
        // Without a native Walk clip (RPM models), drive Run at brisk patrol cadence so arms/legs clearly step!
        const wScale = hasTrueWalk
          ? THREE.MathUtils.clamp((speed || 2.0) / 1.85, 0.82, 1.50)
          : THREE.MathUtils.clamp((speed || 2.0) / 2.25, 0.78, 1.32);
        this._play(wClip, 0.05, { timeScale: wScale });
        tiltX = 0.05;
        break;
      }
      case 'idle':
      default: {
        this._play(this.CLIP.idle, 0.25);
        break;
      }
    }

    this.tilt.position.x = 0;
    const pose = procRollActive || ridingRickshaw || ridingCycle || merged.jetpack ? null : s.pose;
    if (pose) this.root.rotation.z += pose.roll || 0;

    if (procRollActive) {
      this._wasProcRolling = true;
      this.tilt.rotation.x = tiltX;
      this.tilt.position.y = rollPosY;
      this.tilt.position.z = rollPosZ;
      if (this.modelStyle === 'dino') {
        const sDino = 1 - 0.38 * Math.pow(Math.max(0, rollBallK), 0.55);
        this.tilt.scale.set(sDino, sDino, sDino);
      } else {
        const rollScaleY = 1 - (this._hasCustomGlb ? 0.34 : 0.24) * Math.pow(Math.max(0, rollBallK), 0.72);
        const rollScaleXZ = 1 + 0.05 * rollBallK;
        this.tilt.scale.set(rollScaleXZ, rollScaleY, rollScaleXZ);
      }
    } else {
      if (this._wasProcRolling) {
        // Snap angle back from 2π (or mid-roll cancel) so jump/run exits never unwind backwards!
        this._wasProcRolling = false;
        this.tilt.rotation.x = tiltX;
        this.tilt.position.y = Math.max(0, dropY);
      } else if (pose) {
        // Acted moments set the body directly: smoothing would blunt a trip or a yank
        this.tilt.rotation.x = tiltX + (pose.lean || 0);
        this.tilt.position.y = dropY + (pose.rise || 0) - this._sink(pose);
        this.tilt.position.x = pose.sway || 0;
      } else {
        const smoothK = Math.min(1, safeDt * 13);
        this.tilt.rotation.x += (tiltX - this.tilt.rotation.x) * smoothK;
        this.tilt.position.y += (dropY - this.tilt.position.y) * smoothK;
      }
      this.tilt.position.z = 0;
    }
    if (this._posedLastFrame?.size) {
      for (const b of this._posedLastFrame) {
        if (b?.userData?._restQuat) b.quaternion.copy(b.userData._restQuat);
      }
      this._posedLastFrame.clear();
    }
    this.mixer.update(Math.min(dt, 0.05));
    this.tilt.updateMatrixWorld(true);

    // ---- Post-mixer sagittal-plane procedural bone posing (humanoid rigs cleanly calibrated; dino/robot keep pure clips!) ----
    const now = performance.now() * 0.001;
    const isHumanoidGlb = this._isMixamoRpm;
    const useProceduralLimbs = !this._hasCustomGlb;
    const allowHumanoidPoses = useProceduralLimbs || isHumanoidGlb;
    const needsRollTuck = procRollActive && rollBallK > 0.02;
    const needsLegs = needsRollTuck || (allowHumanoidPoses && (ridingRickshaw || ridingCycle || (merged.jetpack && mode === 'air') || mode === 'pose' || mode === 'crash'));
    const needsArms = needsRollTuck || (allowHumanoidPoses && (
      ridingRickshaw || ridingCycle || (merged.jetpack && mode === 'air') ||
      mode === 'alert' || mode === 'pose' || mode === 'crash'
    ));
    const ul = needsLegs ? this._getBone('UpperLeg.L', 'upperleg.l', 'LeftUpLeg', 'mixamorig:LeftUpLeg') : null;
    const ur = needsLegs ? this._getBone('UpperLeg.R', 'upperleg.r', 'RightUpLeg', 'mixamorig:RightUpLeg') : null;
    const ll = needsLegs ? this._getBone('LowerLeg.L', 'lowerleg.l', 'LeftLeg', 'mixamorig:LeftLeg') : null;
    const lr = needsLegs ? this._getBone('LowerLeg.R', 'lowerleg.r', 'RightLeg', 'mixamorig:RightLeg') : null;
    const al = needsArms ? this._getBone('UpperArm.L', 'upperarm.l', 'Arm.L', 'LeftArm', 'mixamorig:LeftArm') : null;
    const ar = needsArms ? this._getBone('UpperArm.R', 'upperarm.r', 'Arm.R', 'RightArm', 'mixamorig:RightArm') : null;
    const fal = needsArms ? this._getBone('LowerArm.L', 'lowerarm.l', 'LeftForeArm', 'mixamorig:LeftForeArm') : null;
    const far = needsArms ? this._getBone('LowerArm.R', 'lowerarm.r', 'RightForeArm', 'mixamorig:RightForeArm') : null;

    if (needsRollTuck) {
      // Compact parkour tuck inside the forward somersault ball (knees to chest, elbows folded, chin tucked)
      this._rotateBoneInTilt(ul, 1, 0, 0, -1.45 * rollBallK);
      this._rotateBoneInTilt(ur, 1, 0, 0, -1.45 * rollBallK);
      this._rotateBoneInTilt(ll, 1, 0, 0, 1.85 * rollBallK);
      this._rotateBoneInTilt(lr, 1, 0, 0, 1.85 * rollBallK);
      this._rotateBoneInTilt(al, 1, 0, 0, -1.15 * rollBallK);
      this._rotateBoneInTilt(ar, 1, 0, 0, -1.15 * rollBallK);
      this._rotateBoneInTilt(fal, 1, 0, 0, -1.10 * rollBallK);
      this._rotateBoneInTilt(far, 1, 0, 0, -1.10 * rollBallK);
      if (this.chest) this._rotateBoneInTilt(this.chest, 1, 0, 0, 0.55 * rollBallK);
      if (this.head) this._rotateBoneInTilt(this.head, 1, 0, 0, 0.45 * rollBallK);
    }

    if (allowHumanoidPoses && mode === 'pose') {
      // Standing at ease: weight on one leg, elbows soft, breathing, eyes wandering
      const breath = Math.sin(now * 1.9), shift = Math.sin(now * 0.42), look = Math.sin(now * 0.31) + 0.5 * Math.sin(now * 0.83);
      this._rotateBoneInTilt(ul, 0, 0, 1, 0.05);
      this._rotateBoneInTilt(ur, 0, 0, 1, -0.02);
      this._rotateBoneInTilt(ur, 1, 0, 0, -0.17 - shift * 0.02);
      this._rotateBoneInTilt(lr, 1, 0, 0, 0.26 + shift * 0.03);
      this._rotateBoneInTilt(this.chest, 0, 0, 1, -0.035 + shift * 0.02);
      this._rotateBoneInTilt(this.chest, 1, 0, 0, -0.02 - breath * 0.012);
      this._rotateBoneInTilt(al, 0, 0, 1, -0.10 + breath * 0.012);
      this._rotateBoneInTilt(ar, 0, 0, 1, 0.12 - breath * 0.012);
      this._rotateBoneInTilt(al, 1, 0, 0, 0.10);
      this._rotateBoneInTilt(ar, 1, 0, 0, -0.06);
      this._rotateBoneInTilt(fal, 1, 0, 0, -0.42 + shift * 0.05);
      this._rotateBoneInTilt(far, 1, 0, 0, -0.30 - shift * 0.05);
      this._rotateBoneInTilt(this.head, 0, 1, 0, look * 0.13);
      this._rotateBoneInTilt(this.head, 0, 0, 1, 0.045 * shift);
      this._rotateBoneInTilt(this.head, 1, 0, 0, 0.02 + breath * 0.012);
    } else if (allowHumanoidPoses && mode === 'crash' && !this.CLIP.matched?.death) {
      // Hands go out to break the fall, knees fold, head stays off the road
      const k = Math.min(1, this.stateT / 0.22), limp = Math.min(1, Math.max(0, this.stateT - 0.42) * 2.2);
      this._rotateBoneInTilt(al, 1, 0, 0, -1.75 * k + 0.35 * limp);
      this._rotateBoneInTilt(ar, 1, 0, 0, -1.55 * k + 0.20 * limp);
      this._rotateBoneInTilt(al, 0, 0, 1, 0.35 * k);
      this._rotateBoneInTilt(ar, 0, 0, 1, -0.45 * k);
      this._rotateBoneInTilt(fal, 1, 0, 0, -0.55 * k - 0.30 * limp);
      this._rotateBoneInTilt(far, 1, 0, 0, -0.75 * k - 0.30 * limp);
      this._rotateBoneInTilt(ul, 1, 0, 0, -0.30 * k + 0.20 * limp);
      this._rotateBoneInTilt(ll, 1, 0, 0, 0.75 * k - 0.55 * limp);
      this._rotateBoneInTilt(lr, 1, 0, 0, 0.45 * k - 0.30 * limp);
      this._rotateBoneInTilt(this.head, 1, 0, 0, -0.45 * k + 0.20 * limp);
    }

    if (allowHumanoidPoses && ridingRickshaw) {
      // Seated cleanly on Auto-Rickshaw driver bench, legs forward-bent, both hands gripping handlebars!
      this._rotateBoneInTilt(ul, 1, 0, 0, -1.20);
      this._rotateBoneInTilt(ur, 1, 0, 0, -1.20);
      this._rotateBoneInTilt(ll, 1, 0, 0, 1.24);
      this._rotateBoneInTilt(lr, 1, 0, 0, 1.24);
      this._rotateBoneInTilt(al, 1, 0, 0, -1.02);
      this._rotateBoneInTilt(ar, 1, 0, 0, -1.02);
      this._rotateBoneInTilt(fal, 1, 0, 0, -0.22);
      this._rotateBoneInTilt(far, 1, 0, 0, -0.22);
    } else if (allowHumanoidPoses && ridingCycle) {
      // Seated on Lahore Cycle saddle: actively pumping pedals & gripping BMX handlebars!
      const pPhase = now * Math.max(8, speed * 0.85);
      const lFlex = -1.02 + Math.sin(pPhase) * 0.32;
      const rFlex = -1.02 + Math.sin(pPhase + Math.PI) * 0.32;
      this._rotateBoneInTilt(ul, 1, 0, 0, lFlex);
      this._rotateBoneInTilt(ur, 1, 0, 0, rFlex);
      this._rotateBoneInTilt(ll, 1, 0, 0, 1.06 - Math.sin(pPhase) * 0.24);
      this._rotateBoneInTilt(lr, 1, 0, 0, 1.06 - Math.sin(pPhase + Math.PI) * 0.24);
      this._rotateBoneInTilt(al, 1, 0, 0, -1.12);
      this._rotateBoneInTilt(ar, 1, 0, 0, -1.12);
      this._rotateBoneInTilt(fal, 1, 0, 0, -0.22);
      this._rotateBoneInTilt(far, 1, 0, 0, -0.22);
    }

    if (allowHumanoidPoses && merged.jetpack && mode === 'air') {
      // Dynamic Sheesh Mahal Flying Carpet surfing crouch!
      const surf = Math.sin(now * 5.2) * 0.08;
      this._rotateBoneInTilt(ul, 1, 0, 0, -0.46 + surf);
      this._rotateBoneInTilt(ur, 1, 0, 0, -0.20 - surf);
      this._rotateBoneInTilt(ll, 1, 0, 0, 0.62);
      this._rotateBoneInTilt(lr, 1, 0, 0, 0.48);
      this._rotateBoneInTilt(al, 0, 0, 1, 0.62);
      this._rotateBoneInTilt(ar, 0, 0, 1, -0.62);
      this._rotateBoneInTilt(al, 1, 0, 0, -0.32 + surf);
      this._rotateBoneInTilt(ar, 1, 0, 0, -0.32 - surf);
    }

    if (allowHumanoidPoses && mode === 'alert') {
      // Chacha Rasheed blows whistle & waves wooden baton authoritatively in front!
      const shake = Math.sin(now * 14) * 0.16;
      this._rotateBoneInTilt(ar, 1, 0, 0, -0.92 + shake);
      this._rotateBoneInTilt(ar, 0, 0, 1, -0.18);
      if (far) this._rotateBoneInTilt(far, 1, 0, 0, -0.45);
      this._rotateBoneInTilt(al, 1, 0, 0, -0.78);
      this._rotateBoneInTilt(al, 0, 0, 1, 0.22);
      if (fal) this._rotateBoneInTilt(fal, 1, 0, 0, -0.52);
    }
    // The run clip strides for about 4 m a second. Faster than that the legs reach further as well as turn over quicker
    if (this.state === 'run' && allowHumanoidPoses && !pose?.sit && !ridingRickshaw && !ridingCycle) {
      const run = this.actions[this.CLIP.run];
      this._reachStride(THREE.MathUtils.clamp(speed / (4 * (run?.timeScale || 1)), 1, 1.45));
    }
    if (pose) this._applyPose(pose);
    if (s.plant && !pose?.sit) this._plantFeet(safeDt); else this._feet = null;

    if (this._wardenPatrolRed && this._wardenPatrolBlue) {
      const strobe = Math.sin(now * 16.0) > 0;
      this._wardenPatrolRed.visible = strobe;
      this._wardenPatrolBlue.visible = !strobe;
    }
    if (this.headAlert) {
      this.headAlert.visible = !!s.alertActive;
      if (s.alertActive && this._alertRings) {
        for (let i = 0; i < this._alertRings.length; i++) {
          const ph = (now * 2.2 + i * 0.5) % 1;
          this._alertRings[i].scale.setScalar(0.60 + ph * 1.40);
          this._alertRings[i].position.y = -0.16 + ph * 0.12;
          this._alertRings[i].material.opacity = (1 - ph) * 0.88;
        }
      }
    }

    // Loose cloth: a damped pendulum per ribbon, pushed by airflow, jumps and lane changes
    const wind = Math.min(1, speed / 16);
    const swing = (p, i, restZ) => {
      const u = p.userData;
      const gust = Math.sin(now * (3.1 + speed * 0.35) + i * 1.9) * (0.06 + 0.16 * wind);
      const wantX = 0.14 + 0.86 * wind - THREE.MathUtils.clamp((s.vy || 0) * 0.055, -0.6, 0.6) + gust;
      const wantZ = restZ - this.lean * 0.75 + gust * 0.6;
      u.vx = (u.vx || 0) + ((wantX - p.rotation.x) * 90 - (u.vx || 0) * 7) * safeDt;
      u.vz = (u.vz || 0) + ((wantZ - p.rotation.z) * 90 - (u.vz || 0) * 7) * safeDt;
      p.rotation.x += u.vx * safeDt;
      p.rotation.z += u.vz * safeDt;
    };
    this._scarfTails?.forEach((p, i) => swing(p, i, 0));
    this._kiteTails?.forEach((p, i) => swing(p, i + 2, i === 0 ? -0.18 : 0.18));
    if (this._dinoTailPivot && this._dinoBody?.visible) {
      this._dinoTailPivot.rotation.y = Math.sin(now * (3.5 + speed * 0.45)) * 0.34;
    }
    if (this._mehakKite && this.modelStyle === 'mehak') {
      // Hide Mehak's personal kite briefly while she holds up the stolen Golden Shahi Gudda in the opening!
      this._mehakKite.visible = !s.noKite && !(s.kiteHand > 0);
    }
    if (this.shahiKite) {
      const allowOnBack = !['dino', 'robot', 'mehak'].includes(this.modelStyle);
      this.shahiKite.visible = !s.noKite && (allowOnBack || s.kiteHand > 0);
      if (this.shahiKite.visible) {
        if (this._kiteAnchorBone && this._kiteRestQuatInv) {
          this._kiteAnchorBone.getWorldPosition(this._tmpV0);
          this.tilt.worldToLocal(this._tmpV0);
          this.tilt.getWorldQuaternion(this._tmpQ0).invert();
          this._kiteAnchorBone.getWorldQuaternion(this._tmpQ1);
          this._tmpQ1.premultiply(this._tmpQ0).multiply(this._kiteRestQuatInv);
          this._tmpV1.copy(this._kiteRestOffset).applyQuaternion(this._tmpQ1);
          this.shahiKite.position.copy(this._tmpV0).add(this._tmpV1);
          if (this.shahiKite.position.y < 0.22) this.shahiKite.position.y = 0.22;
          this.shahiKite.quaternion.copy(this._tmpQ1).multiply(this._kiteBaseQuat);
          this.shahiKite.scale.setScalar(1.0);
        } else {
          this.shahiKite.position.set(0, 0.98, -0.22);
          this.shahiKite.rotation.set(0.08, 0, 0);
          this.shahiKite.scale.setScalar(1.0);
        }
        if (s.kiteHand > 0) {
          // In the left hand first, then slung onto the back
          this.tilt.worldToLocal(this.getHandWorldPos('L', this._tmpV0));
          this._tmpV0.y += 0.25; this._tmpV0.z += 0.05;   // gripped by the foot of the spine
          this._tmpQ2.setFromEuler(new THREE.Euler(-0.15, -0.35, -0.20));
          this.shahiKite.position.lerp(this._tmpV0, s.kiteHand);
          this.shahiKite.quaternion.slerp(this._tmpQ2, s.kiteHand);
          this.shahiKite.scale.setScalar(1 + 0.7 * s.kiteHand);
        }
      }
    }

    this._updateRimAura(merged, now);

    // Keep Rumi's Golden Shahi Gudda backpack visible even while riding the Flying Carpet!
    if (this.streetPack) {
      this.streetPack.visible = !s.noKite;
    }
    if (this.jetpackGear) {
      this.jetpackGear.visible = !!merged.jetpack;
      if (merged.jetpack) {
        if (this._carpetStrips) {
          for (let i = 0; i < this._carpetStrips.length; i++) {
            this._carpetStrips[i].position.y = 0.06 + Math.sin(now * 9.5 - i * 0.9) * 0.038;
            this._carpetStrips[i].rotation.x = Math.cos(now * 9.5 - i * 0.9) * 0.16;
          }
        }
        if (this._carpetTassels) {
          for (let i = 0; i < this._carpetTassels.length; i++) {
            this._carpetTassels[i].rotation.x = 0.45 + Math.sin(now * 12 + i) * 0.28;
            this._carpetTassels[i].rotation.z = Math.cos(now * 9 + i) * 0.22;
          }
        }
      }
    }
    if (this._jetpackAura) {
      this._jetpackAura.group.visible = !!merged.jetpack;
      if (merged.jetpack) this._jetpackAura.update(now, dt);
    }
    if (this._shieldAura) {
      this._shieldAura.group.visible = !!merged.shield;
      if (merged.shield) this._shieldAura.update(now, dt);
    }
    if (ridingRickshaw && !this._wasRidingRickshaw) {
      this._rickVariant = this._painted ? 0 : ((this._rickVariant ?? -1) + 1) % 2;   // paint goes on the truck-art one
      if (this._rickLahore) this._rickLahore.visible = (this._rickVariant === 0);
      if (this._rickVintage) this._rickVintage.visible = (this._rickVariant === 1);
    }
    this._wasRidingRickshaw = ridingRickshaw;
    if (this.rushBoard) {
      this.rushBoard.visible = ridingRickshaw;
      if (ridingRickshaw) {
        this.rushBoard.position.y = -this.tilt.position.y + Math.sin(now * 16) * 0.012;
        this.rushBoard.rotation.z = this.lean * 0.14;
        const wheels = this._rickVariant === 1 ? this._rickWheelsVintage : this._rickWheels;
        if (wheels) {
          for (const w of wheels) w.rotation.x += dt * Math.max(12, speed * 1.4);
        }
        if (this._boardFlames) {
          const bf = 0.8 + Math.sin(performance.now() * 0.05) * 0.30;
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
        this.cycleGear.position.y = -this.tilt.position.y;
        this.cycleGear.rotation.z = this.lean * 0.16;
        if (this._cycleWheels) {
          for (const w of this._cycleWheels) w.rotation.x += dt * Math.max(12, speed * 1.6);
        }
        if (this._cycleCrank) this._cycleCrank.rotation.x = now * Math.max(8, speed * 0.85);
        if (this._cycleAura) {
          this._cycleAura.group.visible = true;
          this._cycleAura.update(now, dt, { inAir: mode === 'air' });
        }
      }
    }
    if (this._boostAura) {
      const activeBoost = !!(merged.boost || merged.rush);
      this._boostAura.group.visible = activeBoost;
      if (activeBoost) this._boostAura.update(now, dt);
    }
    if (this._magnetFieldAura) {
      this._magnetFieldAura.group.visible = !!merged.magnet;
      if (merged.magnet) this._magnetFieldAura.update(now, dt);
    }
    if (this._doubleAura) {
      const activeDouble = !!(merged.double || merged.rush);
      this._doubleAura.group.visible = activeDouble;
      if (activeDouble) this._doubleAura.update(now, dt);
    }
    if (this._sneakerAura) {
      this._sneakerAura.group.visible = !!merged.sneakers;
      if (merged.sneakers) {
        this._sneakerAura.update(now, dt, { inAir: mode === 'air', vy: merged.vy ?? 0 });
      }
    }

    const needMatrix = (merged.sneakers && this.sneakersGear && !this._boneAttachedSneakers);
    if (needMatrix) this.tilt.updateMatrixWorld(true);

    // Hide base sneakers while wearing glowing Winged Super Sneakers on base rig; custom GLBs keep their own sculpted footwear + aura
    if (this._footMeshes?.length) {
      for (const fm of this._footMeshes) fm.visible = !(merged.sneakers && !this._hasCustomGlb);
    }

    if (this._boneAttachedSneakers && !this._hasCustomGlb) {
      if (this._shoeL) this._shoeL.visible = !!merged.sneakers;
      if (this._shoeR) this._shoeR.visible = !!merged.sneakers;
      if (this.sneakersGear) this.sneakersGear.visible = false;
    } else if (this.sneakersGear) {
      this.sneakersGear.visible = (!!merged.sneakers && !this._hasCustomGlb);
    }

    if (this.blob) {
      this.blob.visible = true;
      if (this.blob.visible) {
        const air = Math.max(0, (s.y || 0) - (s.groundY || 0));
        this.blob.position.y = 0.02 - (s.y || 0);
        this.blob.material.opacity = Math.max(0.10, 0.6 - air * 0.2);
        this.blob.scale.setScalar(Math.max(0.5, 1 - air * 0.12));
      }
    }
    if (this.glow) this.glow.intensity = 4 + Math.sin(this.stateT * 11) * 2.5;
  }

  dispose() {
    this.mixer?.stopAllAction();
    disposeFittedGear(this._fitted);
    for (const m of Object.values(this.mats)) m.dispose?.();
    this.ghostMat?.dispose();
    if (this.packMats) for (const m of Object.values(this.packMats)) m.dispose();
    this.blob?.geometry.dispose();
    this.blob?.material.dispose();
  }
}
