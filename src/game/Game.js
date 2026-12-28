import { HEADINGS, shortestAngleDelta, localToWorld } from './DirectionSystem.js';
import { LAHORE_NODES } from '../world/LahoreMap.js';
import * as THREE from 'three';
import { surfaceFrame } from '../world/SurfaceDetail.js';
import { BEATS, CONFIG, LANE_X, beatForDistance } from '../core/Config.js';
import { bus } from '../core/EventBus.js';
import { log } from '../core/Log.js';
import { Rng, randomSeed } from '../core/Rng.js';
import { SaveStore } from '../core/SaveStore.js';
import { InputManager, ACTIONS } from '../input/InputManager.js';
import { buildMaterials, setHighContrast } from '../world/Materials.js';
import { Environment } from '../world/Environment.js';
import { PostFX } from '../world/PostFX.js';
import { Mirror } from '../world/Mirror.js';
import { getLahoreAssets } from '../world/LahoreTextures.js';
import { VFX } from '../world/VFX.js';
import { Character3D } from '../world/Character3D.js';
import { Animal3D } from '../world/Animal3D.js';
import { CharacterRig, loadCharacterModel, loadCharacterGltfForCosmetic } from '../world/CharacterRig.js';
import { preloadDropInModels, getDropInGltf } from '../world/ModelRegistry.js';
import { preloadCrowdModels, LAHORE_CROWD } from '../world/LahoreCrowd.js';
import { Track } from './Track.js';
import { Generator } from './Generator.js';
import { Runner } from './Runner.js';
/** The street already runs this far back when a run starts, so nobody ever sees it begin. */
const PIVOT = 0.42;   // seconds an officer takes to turn round
const START_Z = -240;
const DAILY_COINS = 200;
const HOP = 0.55;   // how high the others jump where the runner did: over a barrier, but not up in the air with him
import { collectArrestObstacles, insideBox, solveArrestLayout } from './ArrestLayout.js';
import {
  HEIST, LOOT, STALL, TRIP_TIME, arrestAt, arrestBeats, arrestPace, heistCamera, heistCop, heistRunner, lootHand, ramp, tripPose, vendorTurn, KITE_FALL, cutKiteFall
} from './Scenes.js';
import { GhostRecorder, GhostPlayer, ghostModeName } from './Ghost.js';
import { Goals, dailyStreak, dayKey } from './Goals.js';
import { bankMissions, missionView, multiplierOf, takeDone } from './Missions.js';
import { lettersLeft, newHunt, takeLetter } from './WordHunt.js';
import { KiteTrap, TRAP, trapPace, trapPath } from '../world/KiteTrap.js';
import { submitScore } from '../core/Scores.js';
import { easyAt, passBy, trailAt } from './Trail.js';
import { FAR, Mob } from './Mob.js';
import { DIVE, FALL_TIME, STANCES, beatPace, divesNow, findBlock, meetOfficer, officerFall } from './RoadBlock.js';
import { buildGoody } from '../world/Goodies.js';
import { Chaser } from './Chaser.js';
import { MEDALS } from '../progression/ProgressionConfig.js';
import { PowerupState, POWERUPS, upgradeCost, CHIRAGS } from './Powerups.js';
import { KIT } from '../world/WorldKit.js';
import { evaluateUnlocks, cosmeticById, characterMeta } from './Cosmetics.js';
import { buildPatang, paintPatang, patangPicture } from '../world/Patang.js';
import { LIMIT, STREETS, countStreet, streetOf } from './Streets.js';
import { BOOSTS, PAINTS, buyBoost, buySkip, openBox, openChest, pick } from './Shop.js';
import { Pieces } from './Pieces.js';
import { dayNo, daySeed, pieceAt, weatherAt } from './SetPieces.js';
import { STANCE, livingPose } from '../world/Stances.js';
import { AudioManager, bumpSound } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { t } from '../ui/i18n.js';
import { hillY, rollHills, seedHills } from '../world/Hills.js';
import { CENTRE, RADIUS, swing } from './turns.js';
import { ProgressionManager } from '../progression/ProgressionManager.js';

export const STATE = { BOOT: 'boot', HOME: 'home', TUTORIAL: 'tutorial', RUN: 'run', PAUSE: 'pause', RESULTS: 'results' };

const _frame = new THREE.Matrix3(), _eye = new THREE.Vector3();

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = STATE.BOOT;
    this.store = new SaveStore();
    this.profile = this.store.load();
    this.goals = new Goals(this.profile);
    this.bus = bus;
    this.frame = 0;
    this.frameTimes = [];
    this.lowFpsFor = 0;
    this.accumScore = 0;
    this.runActive = false;
    this.shake = 0;
    this.hitStop = 0;      // brief freeze on impact, so a hit registers
    this.squash = 0;       // landing squash-and-stretch, decays to rest
    this.pendingToasts = [];

    this._initRenderer();
    this._initScene();
    this._initSystems();
    this._wire();
    this._applySettings(true);

    // Reconcile unlocks on load as well as at the end of a run, so a profile
    // that already meets a requirement (migrated save, edited stats) is never
    // shown a full progress bar on a locked card.
    for (const id of evaluateUnlocks(this.profile.stats)) {
      if (!this.profile.cosmetics.owned.includes(id)) this.profile.cosmetics.owned.push(id);
    }
    this.ui.setHome(this.profile, this._notices(), this.progression.getSnapshot());
    this.ui.renderCosmetics(this.profile, (id) => this._selectCosmetic(id));
    this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
    this.power.setUpgrades(this.profile.upgrades);
    this._showMissions();
    this.ui.show('home');
    this.state = STATE.HOME;
    this._fitRatio();
    this.courier.setState('pose');
    if (this.warden) { this.warden.root.visible = false; this.warden.root.position.set(0, 0, -14); }
    if (this.pursuer) { this.pursuer.root.visible = false; this.pursuer.root.position.set(0, 0, -15); }
    if (this.flankOfficer) { this.flankOfficer.root.visible = false; this.flankOfficer.root.position.set(0, 0, -20); }
  }

  // =================================================================== init
  _initRenderer() {
    const quality = this._resolveQuality();
    // Anti-aliasing happens in PostFX's own multisampled target.
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: false, powerPreference: 'high-performance',
      alpha: false, stencil: false
    });
    this.quality = quality;
    this.isSoftwareGl = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
      const rStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : String(gl?.getParameter(gl.RENDERER) || '');
      if (/swiftshader|llvmpipe|software|mesa offscreen/i.test(rStr)) {
        this.isSoftwareGl = true;
      }
    } catch {}
    if (this.isSoftwareGl && this.profile.settings.quality === 'auto') {
      this.quality = CONFIG.quality.low;
    }
    this.renderer.setPixelRatio(this._pixelRatio(this.quality));
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this._camLook = new THREE.Vector3();

    // Lost context (backgrounded GPU, driver reset) must not kill the session.
    this._lastTapAt = 0;
    this.canvas.addEventListener('pointerdown', () => {
      if (this.state !== STATE.RUN) return;
      const now = performance.now();
      if (now - this._lastTapAt < 290) { this._fireDash(); this._lastTapAt = 0; }
      else { this._lastTapAt = now; }
    });
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      log.warn('WebGL context lost — pausing');
      this.contextLost = true;
      if (this.state === STATE.RUN) this.pause();
      // Say so. Rendering nothing looks identical to a white screen, and the
      // player has no way to tell a lost context from a broken build.
      this.ui?.toast('GRAPHICS INTERRUPTED', 'warn');
      this._lostAt = performance.now();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      log.warn('WebGL context restored');
      this.contextLost = false;
      this._lostAt = 0;
      // Post-processing owns its own render targets, which do not survive the
      // loss; rebuild them at the current size.
      this.post?.setSize(this.canvas.clientWidth || 1, this.canvas.clientHeight || 1);
      this.ui?.toast('GRAPHICS RESTORED', 'ghost');
    });
  }

  /** The kite stall by the start line, where the story begins. */
  _buildOpeningStall() {
    if (this.openingStall) { this.scene.remove(this.openingStall); }
    const stall = this.openingStall = LAHORE_CROWD.buildRerhiStall('charkhi', 1);
    stall.position.set(STALL.x, 0, STALL.z);
    stall.userData.vendor.position.set(...STALL.vendor);
    stall.userData.ring.visible = stall.userData.prop.visible = false;
    stall.visible = false;
    this.scene.add(stall);
  }

  /** The first tap of the session: sound may start now, and the menu tune with it. */
  welcome() {
    this._welcomed = true;
    this.frameTimes.length = 0;
    this._welcomed = true;
    this._wakeSound();
  }

  /** On every tap, because a phone can refuse or take back the sound at any time. */
  _wakeSound() {
    if (!this._welcomed) return;
    if (this.audio.ready) { this.audio.resume(); return; }
    this.audio.unlock().then((ok) => { if (ok) this.audio.startMusic(this.state === STATE.RUN ? 'run' : 'menu'); });
  }

  /** Play pressed: the opening is a scene with actors, so wait for them rather than show stand-ins. */
  async _playWhenReady() {
    if (this._waiting) return;
    this._waiting = true;
    this.audio.unlock().catch(() => {});   // must happen inside the tap
    if (!this._allIn) {
      this.ui.toast(t('toast.loading'), 'ghost');
      await this.ready;
    }
    this._waiting = false;
    if (this.state !== STATE.RUN) this.startRun();
  }

  /** A phone is held close and has few pixels to fill, so it is drawn finer than a desktop window. */
  _pixelRatio(q) {
    const phone = Math.min(screen.width, screen.height) < 500;
    // The menu holds still and close, so it gets every pixel of the screen; a run needs the speed more
    if (phone && this.state === STATE.HOME && q !== CONFIG.quality.low && !this._menuSlow) return Math.min(devicePixelRatio, 3);
    return Math.min(globalThis.devicePixelRatio || 1, phone ? q.phoneRatioCap : q.pixelRatioCap);
  }

  _fitRatio() {
    const want = this._pixelRatio(this.quality);
    if (this.renderer.getPixelRatio() !== want) { this.renderer.setPixelRatio(want); this.resize(); }
  }

  _resolveQuality() {
    const pref = this.profile.settings.quality;
    if (pref !== 'auto') return CONFIG.quality[pref] || CONFIG.quality.medium;
    // Safari hides the memory size, so a good iPhone used to pass for a weak phone. 3x screens are the Pro and Plus kind.
    if (/^Apple/.test(navigator.vendor) && navigator.maxTouchPoints > 1) return devicePixelRatio >= 3 ? CONFIG.quality.high : CONFIG.quality.medium;
    const mem = navigator.deviceMemory || 4;
    const cores = navigator.hardwareConcurrency || 4;
    if (mem <= 2 || cores <= 2) return CONFIG.quality.low;
    if (mem <= 4 || cores <= 4) return CONFIG.quality.medium;
    return CONFIG.quality.high;
  }

  _initScene() {
    this.scene = new THREE.Scene();
    // Always in the scene, dark until an arrest: adding a light recompiles every material
    this._arrestLight = new THREE.PointLight(0xff2a4b, 0, 8.5, 1.5);
    this.scene.add(this._arrestLight);
    this.materials = buildMaterials({ highContrast: this.profile.settings.highContrast });
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fovPortrait, 1, 0.3, 900);
    this.camRig = new THREE.Object3D();
    this.scene.add(this.camRig);
    this.camRig.add(this.camera);
    this.env = new Environment(this.scene, this.materials, this.quality, this.renderer);
    this.post = this.isSoftwareGl ? null : new PostFX(this.renderer, this.scene, this.camera, this.quality);
    if (this.post) {
      const { road, roadCrosswalk, canalWater } = getLahoreAssets();
      this.mirror = new Mirror(this.renderer, this.scene, this.camera);
      this.mirror.surfaces.push(road, roadCrosswalk, canalWater);
      this.mirror.hidden.push(this.env.sky, this.env.ground, this.env.rain.group, ...(this.env.spray ? [this.env.spray] : []));
    }
    try {
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 4);
      const texList = [
        this.materials?.textures?.concreteTex,
        this.materials?.textures?.roadTex,
        this.materials?.textures?.tileTex
      ];
      for (const tx of texList) { if (tx) tx.anisotropy = maxAniso; }
    } catch {}

    // The game's own courier is the default. A rigged glTF dropped into
    // public/models/characters/player.glb overrides it, but nothing waits on
    // that: the real character is here at the first frame.
    this.courier = new Character3D(this.materials, this.profile.cosmetics.selected);
    this.scene.add(this.courier.root);
    this.ghostCourier = new Character3D(this.materials, this.profile.cosmetics.selected, { ghost: true });
    this.ghostCourier.root.visible = false;
    this.scene.add(this.ghostCourier.root);
    this.usingRigs = false;
    const selId = this.profile.cosmetics.selected || 'harbor-standard';
    const rigsReady = Promise.all([
      loadCharacterModel(),
      loadCharacterGltfForCosmetic(selId)
    ]).then(([baseGltf, selGltf]) => {
      const heroGltf = selGltf || baseGltf;
      if (heroGltf) this._useRigs(heroGltf);
    });
    const wardenReady = loadCharacterGltfForCosmetic('inspector-chacha').then((wGltf) => {
      if (!wGltf) return;
      if (this.warden && (!this.warden.isRig || !Object.keys(this.warden.actions || {}).length)) {
        const pos = this.warden.root.position.clone();
        const rot = this.warden.root.rotation.clone();
        const vis = this.warden.root.visible;
        const st = this.warden.state || (this.state === STATE.RUN ? 'run' : 'idle');
        this.scene.remove(this.warden.root);
        this.warden.dispose?.();
        this.warden = new CharacterRig(wGltf, { warden: true, cosmeticId: 'inspector-chacha' });
        this.warden.root.position.copy(pos);
        this.warden.root.rotation.copy(rot);
        this.warden.root.visible = vis;
        this.warden.setState(st);
        this.warden.update(0.016, { mode: st, speed: st === 'run' ? 8 : (st === 'walk' ? 2.0 : 0), y: 0, groundY: 0 });
        this.scene.add(this.warden.root);
      }
      if (this.flankOfficer && (!this.flankOfficer.isRig || !Object.keys(this.flankOfficer.actions || {}).length)) {
        const fPos = this.flankOfficer.root.position.clone();
        const fRot = this.flankOfficer.root.rotation.clone();
        const fVis = this.flankOfficer.root.visible;
        const fSt = this.flankOfficer.state || 'idle';
        this.scene.remove(this.flankOfficer.root);
        this.flankOfficer.dispose?.();
        this.flankOfficer = new CharacterRig(wGltf, { warden: 'patrol', cosmeticId: 'inspector-chacha' });
        this.flankOfficer.root.position.copy(fPos);
        this.flankOfficer.root.rotation.copy(fRot);
        this.flankOfficer.root.visible = fVis;
        this.flankOfficer.root.scale.setScalar(0.96);
        this.flankOfficer.setState(fSt);
        this.flankOfficer.update(0.016, { mode: fSt, speed: fSt === 'run' ? 8 : 0, y: 0, groundY: 0 });
        this.scene.add(this.flankOfficer.root);
      }
      this._precompile();
    });
    const dropInsReady = preloadDropInModels().then(() => {
      this.track?.refreshDropInVehicles?.();
    });
    // The shopkeeper is one of the crowd: rebuilt once their models are in
    const crowdReady = preloadCrowdModels().then(() => { if (this.state !== STATE.RUN) this._buildOpeningStall(); });
    this._castReady = Promise.allSettled([rigsReady, wardenReady, crowdReady]);
    /** Everyone and everything is loaded and has been drawn once. */
    this.ready = Promise.allSettled([this._castReady, dropInsReady]).then(() => { this._warmGpu(); this._allIn = true; });

    // The pursuer is a wild animal, not a second courier. It exists from the
    // first frame rather than waiting on any model load.
    this.pursuer = new Animal3D(this.materials);
    this.pursuer.setFur?.(this.quality.outline >= 0.9 ? 9 : 6);
    this.pursuer.root.visible = false;
    this.scene.add(this.pursuer.root);

    this.warden = new Character3D(this.materials, 'harbor-standard', { role: 'warden' });
    this.warden.root.scale.setScalar(0.94);
    this.warden.root.visible = false;
    this.scene.add(this.warden.root);

    // Flanking intercept patrol warden: rushes in diagonally from side streets / intersections!
    this.flankOfficer = new Character3D(this.materials, 'harbor-standard', { role: 'warden' });
    this.flankOfficer.root.scale.setScalar(0.92);
    this.flankOfficer.root.visible = false;
    this.scene.add(this.flankOfficer.root);
    this.flankState = null;
    this._standOfficer();
    this._nextFlankDistance = 200;
    this.vfx = new VFX(this.scene);
    this.pieces = new Pieces(this);

    this._buildOpeningStall();

    this.resize();
    if (typeof window !== "undefined") window.__game = this;
  }

  /** Compile for the target the scene is really drawn to; canvas shaders are a different set. */
  _precompile() {
    try {
      this.renderer.setRenderTarget(this.post?.enabled ? this.post.sceneTarget : null);
      this.renderer.compile(this.scene, this.camera);
    } catch (err) {
      log.warn('shader prewarm failed (harmless)', err?.message);
    } finally {
      this.renderer.setRenderTarget(null);
    }
  }

  /** Draw every kind of object once behind the menu. See Track.warmSet. */
  _warmGpu() {
    if (this.state === STATE.RUN || !this.track || !this.post) return;
    this.pieces.build();
    const set = this.track.warmSet();
    const items = [...set.children];
    set.position.set(this.camRig.position.x, 0, this.camRig.position.z + 40);
    const culled = [];
    set.traverse((o) => { if (o.isMesh && o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
    this.scene.add(set);
    // Chasers and effects sit hidden in the scene until a run starts
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible && !o.isLight) { o.visible = true; hidden.push(o); } });
    try { this.post.render(); } catch (err) { log.warn('gpu warm-up failed (harmless)', err?.message); }
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    this.scene.remove(set);
    for (const o of items) { set.remove(o); o.visible = false; }
    this.post.render();   // replace the warm-up picture before it is ever shown
  }

  /** Replace the primitive stand-ins with the rigged, animated character. */
  _useRigs(heroGltf) {
    try {
      const id = this.profile.cosmetics.selected;
      const swap = (old, gltf, opts) => {
        const pos = old.root.position.clone();
        const rot = old.root.rotation.clone();
        const vis = old.root.visible;
        this.scene.remove(old.root);
        old.dispose?.();
        const rig = new CharacterRig(gltf, { cosmeticId: id, ...opts });
        rig.root.position.copy(pos);
        rig.root.rotation.copy(rot);
        rig.root.visible = vis;
        this.scene.add(rig.root);
        return rig;
      };
      this.courier = swap(this.courier, heroGltf, {});
      this.ghostCourier = swap(this.ghostCourier, heroGltf, { ghost: true });
      this.ghostCourier.root.visible = false;

      this.usingRigs = true;
      this.courier.setState(this.state === STATE.RUN ? 'run' : 'pose');
      const latestId = this.profile.cosmetics.selected;
      const latestUrl = characterMeta(latestId)?.modelUrl || './models/characters/player.glb';
      if (latestId && this.courier.modelUrl !== latestUrl) {
        this._equipCourierCosmetic(latestId);
      }

      // Compile the skinned-mesh shaders now, not on the first frame they are
      // visible. The soak caught a 1.77 s hitch that lands exactly when the
      // rigs first render; prewarming moves that cost to the menu, where a
      // pause is invisible.
      const t0 = performance.now();
      this._precompile();
      log.info(`rigged character in use (shader prewarm ${Math.round(performance.now() - t0)} ms)`);
    } catch (err) {
      log.warn('could not swap in the rigged character — keeping primitives', err?.message);
    }
  }

  _initSystems() {
    this.ui = new UI(this.bus);
    this.input = new InputManager(this.canvas, this.profile.settings);
    this.audio = new AudioManager(this.profile.settings);
    this.progression = new ProgressionManager({
      seedProfile: this.profile.stats,
      onNotify: (toast) => {
        if (!toast) return;
        const kind = toast.kind === 'medal' ? 'gold' : toast.kind === 'challenge' ? 'good' : 'good';
        this.ui.toast?.(`${toast.title}: ${toast.message}`, kind);
        if (toast.kind === 'medal') this.bus.emit('sfx', 'medalUnlock');
        else if (toast.kind === 'achievement') this.bus.emit('sfx', 'achievementUnlock');
      }
    });
    this.ui.bindProgression?.(this.progression, {
      onClaimDaily: (id) => {
        const res = this.progression.claimDailyChallenge(id);
        if (res) {
          this.bus.emit('sfx', res.rankUps?.length ? 'rankUp' : 'xpTick');
          this.ui.toast?.(`+${res.xpAdded} XP: ${res.challenge.title}`, 'good');
          this.ui.setHome(this.profile, this._notices(), this.progression.getSnapshot());
          if (res.rankUps?.length) this.ui.showRankUps?.(res.rankUps, res.rankProgress, this.progression.getSnapshot());
          this._payRanks();
        }
        return res;
      },
      onClaimBadges: (id) => {
        const coins = this.progression.claimMedals(id);
        if (coins) this._pay({ coins }, 'BADGE REWARD');
        return coins;
      },
      onWearBadge: (id) => {
        const ok = this.progression.wearBadge(id);
        if (ok) this.bus.emit('sfx', 'rewardUnlock');
        return ok;
      },
      onEquipTrail: (id) => {
        const ok = this.progression.equipTrail(id);
        if (ok) this.bus.emit('sfx', 'rewardUnlock');
        return ok;
      },
      onEquipFrame: (id) => {
        const ok = this.progression.equipFrame(id);
        if (ok) {
          this.bus.emit('sfx', 'rewardUnlock');
          this.ui.setHome(this.profile, this._notices(), this.progression.getSnapshot());
        }
        return ok;
      }
    });
    this.wordHunt = newHunt();
    this.generator = new Generator(randomSeed());
    this.track = new Track(this.scene, this.materials, this.generator, this.quality);
    this.track.characterFavorPowerup = characterMeta(this.profile.cosmetics.selected)?.favorPowerup || 'jetpack';
    this.track.getNeededWordLetters = () => lettersLeft(this.wordHunt);
    this.track.onVehicleApproach = (tr) => {
      if (this.state !== STATE.RUN || (this.openingT || 0) > 0) return;
      this.bus.emit('sfx', 'horn');
    };
    this.track.prewarm();
    this.mob = new Mob(this.scene);
    this.power = new PowerupState(this.bus);
    this.chaser = new Chaser(this.bus);
    this.runner = new Runner(this.bus, this.power);

    this.recorder = new GhostRecorder();
    this.ghost = new GhostPlayer(null);

    // The HUD label and the lighting follow the courier, not the spawn cursor:
    // segments are built up to four ahead, so using the spawn beat would
    // announce a district before the player can see it.
    this.playerBeat = null;
    this.env.setBeat('flooded');
  }

  _getDiscoveredRoads() {
    try {
      const raw = JSON.parse(localStorage.getItem('lahore_discovered_v1') || '["junction"]');
      return new Set(Array.isArray(raw) ? raw : ['junction']);
    } catch { return new Set(['junction']); }
  }
  _markRoadDiscovered(id) {
    const s = this._getDiscoveredRoads();
    s.add(id);
    try { localStorage.setItem('lahore_discovered_v1', JSON.stringify([...s])); } catch {}
  }
  _openCityMap() {
    this.startMapNode = this.startMapNode || 'junction';
    this.ui.showCityMap?.(this.startMapNode, this._getDiscoveredRoads(), (nodeId, launch) => {
      this.startMapNode = nodeId;
      if (launch) this._playWhenReady();
    });
  }

  _wire() {
    const on = (e, fn) => this.bus.on(e, fn);
    on('sfx', (name) => this.audio.playSfx(name));
    on('turn', () => this._turnCorner());

    on('ui:map', () => this._openCityMap());
    on('ui:play', () => {
      if (!this.profile.storySeen) {
        this.profile.storySeen = true;
        this.store.save();
      }
      this._playWhenReady();
    });
    on('ui:tutorial', () => this.ui.show('tutorial'));
    on('ui:tutorialDone', () => { this.profile.tutorialDone = true; this.store.save(); this._playWhenReady(); });
    on('ui:pause', () => this.pause());
    on('ui:resume', () => this.resume());
    on('ui:saved', () => this.store.save());
    on('ui:quit', () => this.endRun('quit'));
    on('ui:home', () => this.goHome());
    on('ui:revive', () => this._reviveRun());
    on('ui:openShop', () => this.ui.renderShop(this.profile, patangPicture));
    on('ui:buyBoost', ({ id, n }) => this._shopDone(buyBoost(this.profile, id, n), `+${n} ${BOOSTS[id].name.toUpperCase()}`));
    on('ui:pick', ({ kind, id }) => {
      const ok = pick(this.profile, kind, id);
      this._shopDone(ok);
      if (ok && kind === 'horns') this.bus.emit('sfx', id === 'asli' ? 'rickshawHorn' : `horn_${id}`);   // hear it
    });
    on('ui:upgrade', (id) => this._upgradePowerup(id));
    on('ui:skipMission', () => this._skipMission());
    on('ui:openBox', (kind) => this._openBox(kind));
    on('ui:useBoost', (id) => this._useBoost(id));
    on('ui:dailyRun', () => { this.pieces.reset(); this.startRun(true); });
    on('ui:openDaily', () => this.ui.renderDaily(this.profile));
    on('ui:claimDaily', () => this._claimDailyReward());
    on('lahoreRush', () => {
      this.ui.toast('LAHORE RUSH! 2X SCORE + MAGNET!', 'good');
      this.chaser?.push(10);
      this.bus.emit('sfx', 'powerup');
      this.vfx?.powerBurst(this.runner.worldX, this.runner.y, this.runner.worldZ, 0xfacc15);
    });
    on('ui:clearGhost', () => {
      this.store.clearGhost();
      this.ghost.load(null);
      this.ui.toast('GHOST DELETED', 'ghost');
    });
    on('ui:wipe', () => {
      this.store.wipe();
      this.profile = this.store.profile;
      this.goals = new Goals(this.profile);
      this.progression?.reset(this.profile.stats);
      this.ghost.load(null);
      this.input.setSettings(this.profile.settings);
      this.audio.applySettings(this.profile.settings);
      this.ui.syncSettings(this.profile.settings);
      this.ui.setHome(this.profile, this._notices(), this.progression?.getSnapshot());
      this.ui.renderCosmetics(this.profile, (id) => this._selectCosmetic(id));
      this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
      this.power.setUpgrades(this.profile.upgrades);
      this._equipCourierCosmetic(this.profile.cosmetics.selected);
      this._showMissions();
      this.ui.toast('PROGRESS ERASED', 'warn');
    });

    on('capsule', () => {
      const mult = this._currentReward() * this._multiplier;
      this.accumScore += CONFIG.run.capsuleScore * mult;
      this.chaser.push(CONFIG.chaser.capsulePush);
      this.power.addRush(3.5);
      this.progression?.handleEvent('COIN_COLLECTED', { count: 1 });
      this.bus.emit('sfx', 'capsule');
      this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.0, this.runner.worldZ);
      this._haptic(8);
    });
    on('obstacleDodged', (evt) => {
      this._streetDid(evt.how);
      if (evt.how === 'over') this.profile.taught.jump = true;
      if (evt.how === 'under') this.profile.taught.slide = true;
      this.progression?.handleEvent('OBSTACLE_DODGED', { timeSec: evt?.timeSec });
    });
    on('snatch', ({ sn, item, prop, sideSign }) => {
      this._grabLoot(prop.clone(), prop.getWorldPosition(new THREE.Vector3()), sideSign > 0 ? 'L' : 'R');
      this.mob.join(sn, this.runner);
      const pts = Math.round((item.pts || 45) * this._multiplier * (this.comboMult || 1));
      this.accumScore += pts;
      this.runSnatches++;
      this.runCoins = (this.runCoins || 0) + (item.coins || 5);
      this._streetDid('snack');
      this.progression?.handleEvent('SPECIAL_COLLECTIBLE', { kind: 'stall_snatch' });
      this.chaser.penalise(2.2);
      this.bus.emit('sfx', 'powerup');
      this.vfx?.snatchBurst(this.runner.worldX + (sideSign || 0) * 1.0, this.runner.y + 0.9, this.runner.worldZ, item.color || 0xfbbf24);
      this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.1, this.runner.worldZ);
      this.ui.arcadePop?.(`SNATCHED ${item.label}! +${pts}`, 'combo');
      const shoutRaw = item.shout || '';
      const sepIdx = shoutRaw.indexOf(':');
      if (sepIdx > 0) {
        this.ui.showOfficerCallout?.(shoutRaw.slice(sepIdx + 1).trim(), shoutRaw.slice(0, sepIdx).trim());
      } else {
        this.ui.showOfficerCallout?.(shoutRaw, 'RERHI WALA');
      }
    });

    on('nearMiss', ({ lane, kind } = {}) => {
      const pts = Math.round(CONFIG.run.nearMissScore * this._multiplier);
      this.accumScore += pts;
      this.chaser.push(CONFIG.chaser.nearMissPush);
      this.power.addRush(14);
      this.bus.emit('sfx', 'nearMiss');
      const sideSign = lane != null ? Math.sign(LANE_X[lane] - this.runner.x) : 0;
      this.vfx?.nearMissBurst(this.runner.worldX, this.runner.y, this.runner.worldZ, sideSign, this.runner.heading);
      this._nearMissFovT = 0.24;
      const now = performance.now();
      if (now - (this._lastNearPop || 0) > 850) {
        this._lastNearPop = now;
        this.ui.arcadePop?.(kind === 'tram' ? `CLOSE DODGE! +${pts}` : `NEAR MISS! +${pts}`, 'good');
      }
    });
    on('parkourVault', () => {
      const pts = Math.round(35 * this._multiplier);
      this.accumScore += pts;
      this.chaser.push(CONFIG.chaser.nearMissPush);
      this.power.addRush(10);
      this.bus.emit('sfx', 'jump');
      this.vfx?.sneakerBurst(this.runner.worldX, Math.max(0.25, this.runner.y + 0.2), this.runner.worldZ, 10);
      this.ui.arcadePop?.(`PARKOUR VAULT! +${pts}`, 'combo');
    });
    on('vehicleCrashSave', ({ id }) => {
      const color = POWERUPS[id]?.color || 0x22c55e;
      this.vfx?.vehicleSmashBurst(this.runner.worldX, this.runner.y + 0.5, this.runner.worldZ, color);
      this.hitFlash = 0.6;
      this.hitStop = 0.08;
      this.shake = this.profile.settings.reducedShake ? 0.12 : 0.65;
      this.ui.toast(t(id === 'cycle' ? 'toast.cycleSave' : 'toast.rickshawSave'), 'good');
      this.ui.arcadePop?.(id === 'cycle' ? 'CYCLE BAIL SAVE!' : 'RICKSHAW SAVED YOU!', 'combo');
      this._haptic([24, 30, 24]);
    });
    on('powerupPickup', ({ kind }) => {
      if (kind === 'chirag') return this._takeChirag();
      this.power.grant(kind);
      this.progression?.handleEvent('POWERUP_USED', { kind });
      if (kind === 'patang') this._holdKite();
      const def = POWERUPS[kind];
      this.vfx?.powerBurst(this.runner.worldX, this.runner.y + 0.6, this.runner.worldZ, def?.color || 0xfacc15);
      if (kind === 'hyper') {
        const selId = this.profile.cosmetics.selected;
        const meta = characterMeta(selId);
        const style = meta.modelStyle || 'rumi';
        if (style === 'robot') {
          this.power.grant('magnet'); this.power.grant('double'); this.power.grant('shield');
        } else if (style === 'dino') {
          this.power.grant('sneakers'); this.power.grant('boost'); this.power.grant('double');
        } else if (style === 'noor') {
          this.power.grant('shield'); this.power.grant('double'); this.power.grant('magnet');
        } else if (style === 'areeba') {
          this.power.grant('sneakers'); this.power.grant('boost');
        } else if (style === 'mehak') {
          this.power.grant('double'); this.power.grant('magnet');
        } else if (style === 'cricket') {
          this.power.grant('boost'); this.power.grant('sneakers');
        } else if (style === 'dervish') {
          this.power.grant('jetpack'); this.power.grant('shield');
          this._skyCoins();
        } else if (style === 'ustad') {
          this.power.grant('rickshaw'); this.power.grant('double');
        } else if (style === 'warden_runner') {
          this.power.grant('rickshaw'); this.power.grant('shield');
        } else if (style === 'bilal') {
          this.power.grant('cycle'); this.power.grant('magnet');
        } else if (style === 'hira_punk') {
          this.power.grant('cycle'); this.power.grant('shield');
        } else if (style === 'cyber_night') {
          this.power.grant('boost'); this.power.grant('magnet');
        } else if (style === 'zara') {
          this.power.grant('sneakers'); this.power.grant('double');
        } else {
          this.power.grant('jetpack'); this.power.grant('shield');
          this._skyCoins();
        }
        const spName = (meta.specialName || 'Signature Core').toUpperCase();
        this.ui.arcadePop?.(`${spName}!`, 'combo');
        this.bus.emit('sfx', 'pb');
        this._haptic(20);
        return;
      }
      if (kind === 'jetpack') {
        this._skyCoins();
      }
      if (kind === 'boost') {
        // Banked, not spent: the Surge is pushed back when it is *fired*.
        this.ui.toast(t(this._dashHinted ? 'toast.boost' : 'toast.dashBanked'), 'good');
        this.ui.arcadePop?.(`${def?.name.toUpperCase() || 'EXPRESS'} BANKED!`, 'good');
        this._dashHinted = true;
      } else {
        this.ui.toast(t(`toast.${kind === 'shield' ? 'shieldGot' : kind}`), 'good');
        this.ui.arcadePop?.(`${def?.name.toUpperCase() || kind.toUpperCase()}!`, 'combo');
      }
      this.bus.emit('sfx', 'pb');
      this._haptic(16);
    });
    on('wordLetter', ({ letter }) => {
      this.audio.playSfx('powerup');
      this.progression?.handleEvent('SPECIAL_COLLECTIBLE', { kind: 'word_letter' });
      this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.2, this.runner.worldZ);
      if (!takeLetter(this.wordHunt, letter)) {
        this.runCoins += 25;
        this.ui.arcadePop?.(`EXTRA ${letter} +25 COINS`, 'gold');
        return;
      }
      this.runLetters++;
      if (!lettersLeft(this.wordHunt).length) {
        const { word } = this.wordHunt;
        this.runWords++;
        this.runCoins += 250;
        this.runWordHuntMultiplier = 2;
        this._sendKite();
        this.ui.toast(`${word}! +250 COINS, 2X SCORE & A KITE TRAP`, 'gold');
        this.bus.emit('sfx', 'pb');
        this.wordHunt = newHunt(word);
      }
      this.ui.setWord(this.wordHunt);
      // Letters already lying on the street change to ones that are still needed
      const need = lettersLeft(this.wordHunt);
      for (const w of this.track.activeWordLetters) {
        if (w.taken || need.includes(w.letter)) continue;
        w.letter = need[Math.floor(Math.random() * need.length)];
        KIT.setWordLetterFace(w.obj, w.letter);
      }
    });
    on('mysteryBox', () => {
      this.audio.playSfx('powerup');
      this.progression?.handleEvent('SPECIAL_COLLECTIBLE', { kind: 'mystery_box' });
      this.vfx?.powerBurst(this.runner.worldX, this.runner.y + 0.8, this.runner.worldZ, 0xf59e0b);
      this.runMysteryBoxes = (this.runMysteryBoxes || 0) + 1;
      this.profile.chests = Math.min(99, this.profile.chests + (streetOf(this.mapNode)?.[1].did === 'chest' ? 2 : 1));
      this.ui.arcadePop?.(this.runMysteryBoxes > 1 ? `CHEST ×${this.runMysteryBoxes}!` : 'CHEST CAUGHT!', 'gold');
      this._streetDid('chest');
      this.store.save();
    });
    on('ui:dash', () => this._fireDash());
    on('shieldBreak', () => {
      this.ui.toast(t('toast.shield'), 'ghost');
      this.hitFlash = 0.7;
      this.bus.emit('sfx', 'warning');
      this._haptic([20, 30, 20]);
    });
    on('brush', ({ cell }) => this.bus.emit('sfx', bumpSound(cell)));
    on('smash', ({ cell }) => {
      this.bus.emit('sfx', bumpSound(cell));
      this.shake = this.profile.settings.reducedShake ? 0.06 : 0.22;
    });
    on('surgeNear', () => {
      this.ui.toast(t('toast.surgeNear'), 'warn');
      this.bus.emit('sfx', 'warning');
    });
    on('surgeCaught', () => {
      if (!this.runner.alive) return;
      this.runner.alive = false;
      this.runner.crashKind = 'surge';
      this.runner.mode = 'crash';
      this.crashAt = performance.now();
      this.outroT = 0; this._arrestLight.intensity = 0;
      this.outroDur = Infinity;   // set once the arrest knows how far Chacha has to run
      this._arrestLayout = null; this._arrest = null; this._trip = null;
      this._crashCell = null;
      this._crashStartX = this.runner.worldX;
      this._crashStartZ = this.runner.worldZ;
      this._crashStartY = this.runner.y;
      this.hitFlash = 1;
      this.shake = this.profile.settings.reducedShake ? 0.2 : 1.1;
      this.bus.emit('sfx', 'surge');
      this._haptic([60, 40, 120]);
    });
    on('jump', ({ sneakers }) => {
      if (sneakers) this.vfx?.sneakerBurst(this.runner.worldX, Math.max(0.15, this.runner.y + 0.15), this.runner.worldZ, 12);
    });
    on('land', ({ impact, sneakers }) => {
      if (sneakers) {
        this.vfx?.sneakerBurst(this.runner.worldX, 0.12, this.runner.worldZ, 10);
      } else {
        this.vfx?.dustPuff(this.runner.worldX, this.runner.deck, this.runner.worldZ, impact > 10 ? 8 : 4);
      }
      // Scale the squash by how hard the landing was, capped so a dive reads
      // heavier than a hop without turning the courier into a pancake.
      this.squash = Math.min(1, impact / 16);
    });
    on('stumble', ({ kind, cell } = {}) => {
      this._trip = { t: 0, kind, side: Math.sign(LANE_X[this.runner.targetLane] - this.runner.x) || 1 };
      this.chaseHeat = 3;   // seconds they are in view; the meter keeps showing the danger after that
      this.track.crowdShock = 1.4;
      this.progression?.handleEvent('STUMBLE_OR_CRASH', { kind: 'stumble' });
      this.bus.emit('sfx', bumpSound(cell));
      this.audio.playSfx('whistle', 0.3);   // the bump is heard first
      this.vfx?.stumbleBurst(this.runner.worldX, this.runner.y, this.runner.worldZ);
      this.hitFlash = 0.55;
      this.hitStop = CONFIG.juice.hitStopStumble;
      this.chaser.penalise(CONFIG.chaser.stumblePenalty);
      this.ui.toast(t('toast.stumble'), 'warn');
      const now = performance.now();
      if (now - (this._lastStumbleCall || 0) > 5500) {
        this._lastStumbleCall = now;
        this.ui.showOfficerCallout?.('OYE RUK!! PAKRO ISAY SHERU!!', 'CHACHA RASHEED');
      }
      this.shake = this.profile.settings.reducedShake ? 0.1 : 0.48;
      this._haptic(30);
      this.bestClean = Math.max(this.bestClean, this.runner.z - this.cleanRunStart);
      this.cleanRunStart = this.runner.z;
    });
    on('crash', ({ cell } = {}) => {
      this.progression?.handleEvent('STUMBLE_OR_CRASH', { kind: 'crash' });
      this.bus.emit('sfx', bumpSound(cell));
      this.bus.emit('sfx', 'crash');
      this.hitFlash = 0.9;
      this.hitStop = CONFIG.juice.hitStopCrash;
      this.shake = this.profile.settings.reducedShake ? 0.15 : 0.9;
      this._haptic([40, 40, 80]);
      this.crashAt = performance.now();
      this.outroT = 0; this._arrestLight.intensity = 0;
      this.outroDur = this.runner.crashKind === 'fall' ? 1.55 : Infinity;
      this._arrestLayout = null; this._arrest = null; this._trip = null;
      this._crashCell = cell || null;
      this._crashStartX = this.runner.worldX;
      this._crashStartZ = this.runner.worldZ;
      this._crashStartY = this.runner.y;
    });

    this.ui.bindSettings(this.profile.settings, (key, value) => this._setSetting(key, value));

    globalThis.addEventListener('resize', () => this.resize());
    globalThis.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state === STATE.RUN) this.pause();
        this.audio.suspend();
        this.store.flushIfPending();
      } else if (!document.hidden && this.state !== STATE.RUN) {
        this.audio.resume();
      }
    });
    // iOS may refuse to bring the sound back until the next touch
    for (const tap of ['pointerdown', 'touchend', 'click']) globalThis.addEventListener(tap, () => { if (this.state !== STATE.PAUSE) this._wakeSound(); });
    globalThis.addEventListener('pagehide', () => { this.store.flushIfPending(); this.audio.suspend(); });
    globalThis.addEventListener('blur', () => { if (this.state === STATE.RUN) this.pause(); });
  }

  /** Everything that multiplies score: power-ups, a spelled word, and finished missions. */
  /** Coins up where the carpet flies. */
  _skyCoins() {
    const fromZ = Math.max(this.runner.z, this._skyCoinsUntil || 0);
    this.track.spawnSkyCoins?.(fromZ, 130);
    this._skyCoinsUntil = fromZ + 130;
  }

  /** A lamp off the street. The last of the set calls the genie. */
  _takeChirag() {
    this.runChirags++;
    const last = this.power.addChirag(), n = last ? CHIRAGS : this.power.chirags;
    this.progression?.handleEvent('SPECIAL_COLLECTIBLE', { kind: 'chirag' });
    this.vfx?.powerBurst(this.runner.worldX, this.runner.y + 0.8, this.runner.worldZ, 0xffa726);
    this.ui.setChirags(this.power.chirags);
    if (last) {
      this.pieces.summon();
      this.ui.arcadePop?.('THE GENIE IS HERE!', 'combo');
      this.bus.emit('sfx', 'pb');
    } else {
      if (this.runChirags === 1) this.ui.toast(`${CHIRAGS} CHIRAGS CALL THE GENIE: HE BRINGS A SURPRISE GIFT`, 'good');
      this.ui.arcadePop?.(`CHIRAG ${n}/${CHIRAGS}`, 'gold');
      this.audio.playSfx('powerup');
    }
    this._haptic(last ? 24 : 12);
  }

  get _multiplier() { return this.power.scoreMultiplier * this.runWordHuntMultiplier * (this.runMultiplier + this.runBoost); }

  _notices() {
    const map = {
      'new-profile': 'notice.newProfile', 'profile-corrupt': 'notice.profileCorrupt',
      'profile-migrated': 'notice.profileMigrated', 'profile-migrated-partial': 'notice.profileMigrated',
      'profile-future': 'notice.profileFuture', 'storage-readonly': 'notice.storageReadonly',
      'ghost-invalid': 'notice.ghostInvalid'
    };
    const seen = new Set();
    const out = [];
    for (const n of this.store.notices) {
      if (n === 'new-profile' || seen.has(n)) continue;
      seen.add(n);
      if (map[n]) out.push(t(map[n]));
    }
    return out;
  }

  // ============================================================== settings
  _setSetting(key, value) {
    this.profile.settings[key] = value;
    this.store.save();
    this._applySettings();
  }

  _applySettings(first = false) {
    const s = this.profile.settings;
    this.input.setSettings(s);
    this.audio.applySettings(s);
    setHighContrast(s.highContrast);
    const q = this._resolveQuality();
    if (q !== this.quality) {
      this.quality = q;
      this.renderer.setPixelRatio(this._pixelRatio(q));
      this.renderer.shadowMap.enabled = q.shadows;
      this.env?.setQuality(q);
      this.track?.setQuality(q);
      this.post?.setQuality(q);
      this.resize();
    }
    if (!s.showFps) this.ui?.setFps(null);
    if (!first) this.ui?.setHome(this.profile, this._notices());
  }

  /** After anything bought or put on in the shop. */
  _shopDone(ok, msg) {
    if (!ok) { this.bus.emit('sfx', 'uiBack'); this.ui.toast('NOT ENOUGH COINS', 'warn'); return; }
    this.power.setUpgrades(this.profile.upgrades);
    this.store.save();
    this.bus.emit('sfx', 'purchase');
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderShop(this.profile, patangPicture);
    if (msg) this.ui.toast(msg, 'good');
  }

  _upgradePowerup(id) {
    const lv = this.profile.upgrades[id] || 1, cost = upgradeCost(lv);
    if (lv >= 5) return;
    const ok = this.profile.coins >= cost;
    if (ok) { this.profile.coins -= cost; this.profile.upgrades[id] = lv + 1; }
    this._shopDone(ok, `${POWERUPS[id].name.toUpperCase()} LEVEL ${lv + 1}!`);
  }

  _skipMission() {
    const done = buySkip(this.profile);
    this._shopDone(done, done && (done.raised ? `MISSION DONE! SCORE ×${multiplierOf(this.profile)} FOR GOOD` : `MISSION DONE: ${done.text}`));
  }

  _openBox(kind) {
    const prize = openBox(this.profile, kind);
    this._shopDone(prize);
    if (prize) this.ui.showPrize(kind, prize, patangPicture);
  }

  /** Puts a boost from the bag to use. Only what really started is taken out of the bag. */
  _useBoost(id) {
    const bag = this.profile.bag, p = this.power;
    if (this.state !== STATE.RUN || !this.runner.alive || this.openingT > 0 || !(bag[id] > 0)) return;
    if (id === 'ride') {
      if (p.rickshaw || p.cycle || p.jetpack) return;
      p.grant(this.profile.rides.selected);
    } else {
      if (!this._offered?.includes(id)) return;   // once a run, in its first seconds
      this._offered = this._offered.filter((x) => x !== id);
      if (id === 'score') { this.runBoost = 5; this.ui.arcadePop?.('SCORE BOOSTER +5!', 'combo'); this.bus.emit('sfx', 'powerup'); }
      else p.grant({ head: 'jetpack', shield: 'shield', trap: 'patang' }[id]);
      this.ui.setOffers(this._offered, bag, this._offerT);
    }
    if (id !== 'score') p.collected--;   // bought, so it does not count as picked up for missions
    bag[id]--;
    this.store.save();
  }

  _offerBoosts() {
    this._offered = Object.keys(BOOSTS).filter((id) => BOOSTS[id].start && this.profile.bag[id] > 0);
    this._offerT = 6;
    this.ui.setOffers(this._offered, this.profile.bag);
  }

  _claimDailyReward() {
    const REWARDS = [
      { coins: 150 }, { coins: 250 }, { revives: 1 }, { coins: 400 }, { coins: 500 }, { revives: 2 }, { coins: 1000 }
    ];
    const today = dayKey();
    const dr = this.profile.dailyReward || { lastDay: null, streak: 0 };
    if (dr.lastDay === today) return;
    dr.streak = dailyStreak(dr);
    const rew = REWARDS[dr.streak % 7];
    if (rew.coins) this.profile.coins = (this.profile.coins || 0) + rew.coins;
    if (rew.revives) this.profile.revives = (this.profile.revives || 0) + rew.revives;
    dr.lastDay = today;
    dr.streak = (dr.streak % 7) + 1;
    this.profile.dailyReward = dr;
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderDaily(this.profile);
    this.ui.toast('DAILY REWARD CLAIMED!', 'good');
  }

  _pay({ coins = 0, revives = 0 }, why) {
    if (!coins && !revives) return;
    this.profile.coins += coins;
    this.profile.revives += revives;
    this.store.save();
    this.bus.emit('sfx', 'rewardUnlock');
    this.ui.toast(`${why}: ${[coins && `+${coins.toLocaleString()} COINS`, revives && `+${revives} REVIVE${revives > 1 ? 'S' : ''}`].filter(Boolean).join(' ')}`, 'gold');
    this.ui.setHome(this.profile, this._notices(), this.progression.getSnapshot());
  }

  _payRanks() { this._pay(this.progression.takeRankPurse(), 'RANK REWARD'); }

  _claimGoal(g) {
    if (!g?.done || g.claimed) return;
    g.claimed = true;
    this.profile.coins = (this.profile.coins || 0) + g.reward;
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderGoals(this.goals, (goal) => this._claimGoal(goal));
    this.ui.toast(`+${g.reward} COINS CLAIMED!`, 'good');
  }

  _reviveRun() {
    if (this.state !== STATE.RESULTS) return;
    const n = this.ui.revivePrice;
    if (this.profile.revives >= n) this.profile.revives -= n;
    else if (this.profile.coins >= n * 100) this.profile.coins -= n * 100;
    else return;
    this.ui.revivePrice = n * 2;   // each revive in the same run costs twice the last
    this.bestClean = Math.max(this.bestClean, this.runner.z - this.cleanRunStart);
    this.cleanRunStart = this.runner.z;
    this.store.save();
    this.crashAt = 0;
    this.outroT = 0; this._arrestLight.intensity = 0;
    this.outroDur = 0;
    this.mob.clear();   // caught once, and they went home
    this._arrestLayout = null; this._arrest = null; this._trip = null;
    this._crashCell = null;
    this._crashStartX = 0;
    this._crashStartZ = 0;
    this._crashStartY = 0;
    if (this._arrestCuffs) this._arrestCuffs.visible = false;
    const yaw = this.runner.yaw;
    this.runnerVisualYaw = yaw;
    this.courier.root.rotation.set(0, yaw, 0);
    if (this.courier.tilt) {
      this.courier.tilt.rotation.set(0, 0, 0);
      this.courier.tilt.position.set(0, 0, 0);
      this.courier.tilt.scale.set(1, 1, 1);
    }
    this.courier._wasProcRolling = false;
    this.courier.setState?.('run');
    this.runner.revive();
    const point = this._runPoint;
    // Goals already claimed on the results screen stay done; the rest go back to before the crash
    const claimed = new Set(this.goals.all.filter((g) => g.claimed).map((g) => g.key));
    for (const list of ['daily', 'weekly']) {
      this.profile.goals[list] = this.profile.goals[list].map((g) => (claimed.has(g.key) ? g : point.goals[list].find((x) => x.key === g.key) || g));
    }
    this.profile.stats = point.stats;
    this.profile.missions = point.missions;
    this._missionFrom = point.missionFrom;
    this.accumScore = point.score;
    this.progression.resumeRunPoint(point.progression);
    this.progression.handleEvent('REVIVE_USED');
    this.store.save();
    this.courier.root.position.set(this.runner.worldX, this.runner.y, this.runner.worldZ);
    this.track.ensureAhead(this.runner.z, this.runner.speed, 3);
    this.env.update(0.016, {
      worldX: this.runner.worldX,
      worldZ: this.runner.worldZ,
      distanceZ: this.runner.z,
      playerZ: this.runner.worldZ,
      speed: this.runner.speed
    });
    if (this.chaser.revive) this.chaser.revive(14);
    else { this.chaser.caught = false; this.chaser.warned = false; this.chaser.push(14); }
    this.pursuerBack = 5.5;
    if (this.warden) {
      this.warden.root.visible = true;
      this.warden.root.position.set(this.runner.worldX, 0, this.runner.worldZ - 5.5);
      this.warden.root.rotation.set(0, yaw, 0);
      this.warden.setState?.('run');
    }
    if (this.pursuer) {
      this.pursuer.root.visible = true;
      this.pursuer.root.position.set(this.runner.worldX - 0.85, 0, this.runner.worldZ - 5.2);
      this.pursuer.root.rotation.set(0, yaw, 0);
      this.pursuer.setState?.('run');
    }
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.audio.startMusic();
    this.state = STATE.RUN;
    this.runActive = true;
    this.ui.toast('REVIVED! KEEP RUNNING!', 'good');
  }

  async _equipCourierCosmetic(id) {
    const seq = (this._equipSeq = (this._equipSeq || 0) + 1);
    const meta = characterMeta(id);
    if (this.track) this.track.characterFavorPowerup = meta.favorPowerup || 'jetpack';
    if (!this.usingRigs) {
      this.courier?.setCosmetic?.(id);
      return;
    }
    const targetUrl = meta?.modelUrl || './models/characters/player.glb';
    if (this.courier?.isRig && this.courier.modelUrl === targetUrl) {
      this.courier.setCosmetic(id);
      return;
    }
    const gltf = await loadCharacterGltfForCosmetic(id);
    if (!gltf || seq !== this._equipSeq) return;
    const prev = this.courier;
    const pos = prev.root.position.clone();
    const rot = prev.root.rotation.clone();
    const vis = prev.root.visible;
    const st = this.state === STATE.RUN ? (prev.state && prev.state !== 'pose' ? prev.state : 'run') : 'pose';
    this.scene.remove(prev.root);
    prev.dispose?.();
    const rig = new CharacterRig(gltf, { cosmeticId: id });
    rig.root.position.copy(pos);
    rig.root.rotation.copy(rot);
    rig.root.visible = vis;
    rig.setState(st);
    this.scene.add(rig.root);
    this.courier = rig;
    this._precompile();
  }

  _runnerPronouns() {
    const id = this.profile?.cosmetics?.selected || 'harbor-standard';
    const style = characterMeta(id)?.modelStyle || 'rumi';
    if (['zara', 'mehak', 'areeba', 'noor', 'hira_punk'].includes(style)) {
      return { subj: 'SHE', obj: 'HER', poss: 'HER', isVerb: 'IS' };
    }
    if (['robot', 'dino'].includes(style)) {
      return { subj: 'IT', obj: 'IT', poss: 'ITS', isVerb: 'IS' };
    }
    return { subj: 'HE', obj: 'HIM', poss: 'HIS', isVerb: 'IS' };
  }

  _selectCosmetic(id) {
    const c = cosmeticById(id);
    if (!this.profile.cosmetics.owned.includes(id)) return;
    this.profile.cosmetics.selected = id;
    this._equipCourierCosmetic(id);
    this.store.save();
    this.ui.renderCosmetics(this.profile, (i) => this._selectCosmetic(i));
    this.ui.toast(`${c.name.toUpperCase()} SELECTED!`, 'good');
  }

  /**
   * Haptics are best-effort and self-disabling. `navigator.vibrate` does not
   * throw when it is refused — it returns false and the browser logs a console
   * error — so an unsupported device would otherwise produce one log line per
   * pickup. After a few refusals we stop asking for the rest of the session.
   */
  _haptic(pattern) {
    if (!this.profile.settings.haptics || this._hapticsOff) return;
    if (typeof navigator.vibrate !== 'function') { this._hapticsOff = true; return; }
    // Browsers refuse vibration until the page has had a real user gesture.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      if (navigator.vibrate(pattern) === false) {
        this._hapticFails = (this._hapticFails || 0) + 1;
        if (this._hapticFails >= 3) {
          this._hapticsOff = true;
          log.info('haptics unavailable on this device — disabled for this session');
        }
      }
    } catch {
      this._hapticsOff = true;
    }
  }

  // ============================================================= run cycle
  /** @param {boolean} daily today's street, the same one for everybody */
  startRun(daily = false) {
    // Audio unlock is fire-and-forget on purpose: on mobile the AudioContext
    // only resumes inside a user gesture, and awaiting it would stall the run
    // forever whenever a run is started from code (tutorial hand-off, tests).
    this.audio.unlock().then((ok) => { if (ok && this.state === STATE.RUN) this.audio.startMusic(); }).catch(() => {});
    // First ever run: the brief, then the controls, then the run.
    // Idempotent reset: safe to call from a rapid restart, a crash screen, or
    // a pause, without leaking pooled objects or doubling a reward.
    this.runActive = false;
    this.ui.hideOfficerCallout();   // what Chacha said at the last arrest
    this.daily = daily === true;
    this.seed = this.daily ? daySeed() : randomSeed();
    seedHills(this.seed);
    this.generator.reset(this.seed);
    this.mapNode = this.daily ? 'junction' : this.startMapNode || 'junction';
    this.mapVisited = new Set([this.mapNode]);
    this._markRoadDiscovered?.(this.mapNode);
    this.wordHunt = newHunt(this.wordHunt.word);   // before the street is laid: its letters come from this word
    this.track.reset(START_Z);
    this.track.characterFavorPowerup = characterMeta(this.profile.cosmetics.selected)?.favorPowerup || 'jetpack';
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this.runner.reset();
    this.recorder.reset(this.seed);
    this.accumScore = 0;
    this.runWordHuntMultiplier = 1;
    this.runMysteryBoxes = 0;
    this.runStreets = {};
    this._challanFor = false; this._sabeel = false;
    this.shake = 0;
    this.crashAt = 0;
    this.outroT = 0; this._arrestLight.intensity = 0;
    this.outroDur = 0;
    this._arrestLayout = null; this._arrest = null; this._trip = null;
    this._crashCell = null;
    this._crashStartX = 0;
    this._crashStartZ = 0;
    this._crashStartY = 0;
    if (this._arrestCuffs) this._arrestCuffs.visible = false;
    this.cleanRunStart = 0;
    this.bestClean = 0;
    this.runBlocks = this.runSnatches = this.runLetters = this.runChirags = this.runWords = this.runTraps = 0;
    this.runCoins = 0;
    this.ui.revivePrice = 1;
    this.ui.setWord(this.wordHunt);
    this.ui.setChirags(0);
    this.runMultiplier = multiplierOf(this.profile);
    this.runBoost = 0;
    this._offered = null;
    this.ui.setOffers([]);
    this.ui.setGift(null);
    this.pieces.reset();
    this._camDeck = 0;
    this._wasRiding = false;
    this.courier.setRidePaint?.(PAINTS[this.profile.paints.selected]);
    if (this.daily) this.ui.toast("TODAY'S STREET: THE SAME FOR EVERYONE", 'gold');
    this.runMoves = { slide: 0, jump: 0, late: 0, smash: 0, dodge: 0 };
    this._missionFrom = [];   // the run's figures when each open mission was handed out
    this._startMultiplier = this.runMultiplier;
    this._kiteTrap?.hide();
    this.mob.clear();
    this._dropLoot();
    this._endKiteFall();
    this._bankedCoins = 0;
    this.perks = this.progression.getPerks();
    this.power.perkTime = this.perks.power;
    this.power.reset();
    this.chaser.reset();
    this.chaser.push(this.perks.headStart);
    this.squash = 0;
    this.hitStop = 0;
    this.courier.root.scale.set(1, 1, 1);
    this.courier.root.rotation.set(0, 0, 0);
    this.courier.stand?.();
    const cop = heistCop(0);
    if (this.warden) {
      this.warden.root.visible = true;
      this.warden.root.position.set(cop.x, 0, cop.z);
      this.warden.root.rotation.set(0, -1.1, 0);
    }
    if (this.pursuer) {
      this.pursuer.root.visible = true;
      this.pursuer.root.position.set(cop.dogX, 0, cop.dogZ);
      this.pursuer.root.rotation.set(0, -0.7, 0);
    }
    if (this.flankOfficer) {
      this.flankOfficer.root.visible = false;
      this.flankOfficer.root.position.set(0, 0, -20);
      this.flankOfficer.root.rotation.set(0, 0, 0);
      this.flankOfficer.setState('idle');
    }
    this.flankState = null;
    this._standOfficer();
    this._nextFlankDistance = this.profile.taught.cutKite ? 200 : 90;   // the kite lesson comes early, while they are still running
    if (this.openingStall) {
      this.openingStall.visible = true;
      this.openingStall.position.set(STALL.x, 0, STALL.z);
      const { heistKite } = this.openingStall.userData;
      if (heistKite) { heistKite.visible = true; paintPatang(heistKite, this.profile.kites.selected); }
    }
    this.goalToastShown = new Set();
    this.runStartedAt = performance.now();

    // ghost for this run (personal best from local storage)
    const data = this.profile.settings.showGhost ? this.store.loadGhost() : null;
    const ok = this.ghost.load(data);
    this.ghostCourier.root.visible = false;
    if (!ok && data) this.ui.toast('GHOST UNAVAILABLE', 'warn');
    this.ghost.reset();

    this.track.ensureAhead(0, this.runner.speed, 16);   // prime the whole look-ahead
    this.playerBeat = null;
    this._syncBeat(0);
    this.ui.setHud({ distance: 0, score: 0, best: this.profile.stats.bestScore, capsules: 0, mult: 1, beat: (LAHORE_NODES[this.mapNode]?.name) || 'Lahore Junction' });
    this.ui.setGhostStatus(this.ghost.valid ? 0 : null);
    this.ui.setRunnerFace(this.profile.cosmetics.selected);
    this.ui.setSurge(this.chaser.state);
    this.ui.setPowerups([]);
    this.ui.setDash({ charges: 0, ready: false, active: false, seconds: 0, total: CONFIG.powerups.boostSeconds });
    this._dashHinted = false;
    this.coinStreak = 0;
    this.coinStreakT = 0;
    this.comboMult = 1;
    this.chaseHeat = 0;
    this._skyCoinsUntil = 0;
    this.mapNode = this.daily ? 'junction' : this.startMapNode || 'junction';
    this.mapVisited = new Set([this.mapNode]);
    this._markRoadDiscovered?.(this.mapNode);
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this._flatUntil = -999;
    this.track.rickshawRoad = () => streetOf(this.mapNode)?.[1].did === 'speeding';
    this.track.roadAt = (dir) => LAHORE_NODES[this._roadTo(dir)].beat;
    this.cameraYaw = 0;
    this.runnerVisualYaw = 0;
    this.chaseTrail = [];
    this.ui.updateMiniMap?.(this.mapNode, this.mapVisited, this.runner.heading);
    this.pursuerBack = 2.15;
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.audio.startMusic();
    this.state = STATE.RUN;
    this._fitRatio();
    this.runActive = true;
    this.power.setUpgrades(this.profile.upgrades);
    this.introT = 0;
    // The whole story once; after that a run opens with his hand already on its way to the kite
    this.openingT = HEIST.end - (this._heistSeen ? HEIST.reach : 0);
    this._heistSeen = true;
    this._heist = null;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.ui.setCinematic(true);
    this._progTickAcc = 0;
    this.progression?.handleEvent('RUN_STARTED', {
      mapNode: this.mapNode,
      beatId: (LAHORE_NODES[this.mapNode]?.beat) || 'market',
    });
    this._tickAt = null; // drop the frame-time spike from screen setup
    log.info('run started', { seed: this.seed, ghost: this.ghost.valid });
  }

  pause() {
    if (this.state !== STATE.RUN) return;
    this.state = STATE.PAUSE;
    this.input.setEnabled(false);
    this.audio.suspend();
    this.ui.renderMissions(missionView(this.profile, this._runStats(), this._missionFrom), this.profile);
    this.ui.show('pause');
    this.store.flushIfPending();
  }

  resume() {
    if (this.state !== STATE.PAUSE) return;
    this.audio.resume();
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.state = STATE.RUN;
    this._tickAt = null;
  }

  /** What is worth showing off from a run, each with how far it is to the next badge for it. */
  _catches(run, powerups) {
    const all = this.progression?.getSnapshot().state || {};
    return [
      ['boxtruck.webp', run.mysteryBoxes, 'chests', 'total_mysteryBoxes'], ['chirag.webp', run.chirags, 'genie lamps'], ['scroll.webp', run.words, 'words', 'total_words'],
      ['star.webp', run.letters, 'letters', 'total_letters'], ['bolt.webp', powerups, 'power-ups', 'totalPowerUpsUsed'], ['shop.svg', run.snatches, 'snacks', 'total_snatches'],
      ['cap.webp', run.caps, 'Chacha caps', 'total_caps'], ['patang.webp', run.traps, 'Chachas kited', 'total_traps']
    ].filter(([, n]) => n > 0).map(([icon, n, name, stat]) => {
      const tiers = MEDALS.find((m) => m.stat === stat && m.mode === 'lifetime')?.tiers, have = all[stat] || 0;
      return { icon, n, name, have, need: (tiers?.find((x) => x.target > have) || tiers?.at(-1))?.target };
    }).concat(Object.entries(this.runStreets).map(([id, n]) => {
      const s = STREETS[id], have = Math.min(this.profile.streets[id], s.need);
      return { icon: s.icon, n, name: s.unit, have, need: s.need };
    }));
  }

  /** What this run has done so far, by the names goals and missions use. */
  _runStats() {
    const r = this.runner, z = Math.max(0, r.z);
    return {
      distance: z, score: Math.floor(this.accumScore), capsules: r.stats.capsules, coins: r.stats.capsules,
      nearMisses: r.stats.nearMisses, jumps: r.stats.over, rolls: r.stats.under, powerups: r.stats.powerups,
      blocks: this.runBlocks, traps: this.runTraps, snatches: this.runSnatches, letters: this.runLetters, chirags: this.runChirags, words: this.runWords,
      mysteryBoxes: this.runMysteryBoxes, cleanDistance: Math.max(this.bestClean, z - this.cleanRunStart), cleanStart: this.cleanRunStart,
      caps: this.runMoves.jump, legs: this.runMoves.slide, misses: this.runMoves.late, smashes: this.runMoves.smash, runsDelta: 1
    };
  }

  /** Call out a mission the moment it is met, with the one that takes its place. */
  _checkMissions() {
    for (const m of takeDone(this.profile, this._runStats(), this._missionFrom)) {
      this.ui.missionCard(m);
      this.bus.emit('sfx', 'rewardUnlock');
      if (!m.raised) continue;
      this.runMultiplier++;
      this.ui.arcadePop?.(`SCORE ×${this.runMultiplier} FOR GOOD!`, 'combo');
    }
  }

  _showMissions() { this.ui.renderMissions(missionView(this.profile), this.profile); }

  _hideChaseUi() {
    this.ui.setSurge(null);
    this.ui.setPowerups([]);
    this.ui.setDash(null);
    if (this._arrestCuffs) this._arrestCuffs.visible = false;
    if (this.warden) {
      this.warden.root.visible = false;
      this.warden.setState?.('idle');
    }
    if (this.pursuer) {
      this.pursuer.root.visible = false;
    }
  }

  goHome() {
    this.state = STATE.HOME;
    this._fitRatio();
    this.pieces.reset();
    this.env.setBeat('flooded');   // the menu is always at golden hour
    this.playerBeat = null;
    this.audio.setRain(0);
    this.ui.setCinematic(false);
    this.input.setEnabled(false);
    this.audio.startMusic('menu');
    this.runActive = false;
    this.mapNode = this.startMapNode || 'junction';
    this.mapVisited = new Set([this.mapNode]);
    this._markRoadDiscovered?.(this.mapNode);
    this.track.reset(START_Z);
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this.runner.reset();
    this.ghostCourier.root.visible = false;
    if (this.openingStall) this.openingStall.visible = false;
    this.openingT = 0;
    this.crashAt = 0;
    this.outroT = 0; this._arrestLight.intensity = 0;
    this.outroDur = 0;
    this._arrestLayout = null; this._arrest = null; this._trip = null;
    this._crashCell = null;
    if (this._arrestCuffs) this._arrestCuffs.visible = false;
    this.power.reset();
    this.courier.setPowerGear?.({});
    this.courier.root.rotation.set(0, 0, 0);
    if (this.courier.tilt) {
      this.courier.tilt.rotation.set(0, 0, 0);
      this.courier.tilt.position.set(0, 0, 0);
      this.courier.tilt.scale.set(1, 1, 1);
    }
    this.courier._wasProcRolling = false;
    this._hideChaseUi();
    this.courier.setState('pose');
    if (this.warden) { this.warden.root.visible = false; this.warden.root.position.set(0, 0, -14); }
    if (this.pursuer) { this.pursuer.root.visible = false; this.pursuer.root.position.set(0, 0, -15); }
    if (this.flankOfficer) { this.flankOfficer.root.visible = false; this.flankOfficer.root.position.set(0, 0, -20); }
    this.flankState = null;
    this._kiteTrap?.hide();
    this.mob.clear();
    this._dropLoot();
    this._endKiteFall();
    this._showMissions();
    this.ui.setHome(this.profile, this._notices(), this.progression?.getSnapshot());
    this.ui.renderCosmetics(this.profile, (id) => this._selectCosmetic(id));
    this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
    this.power.setUpgrades(this.profile.upgrades);
    this.ui.show('home');
  }

  endRun(reason = 'crash') {
    if (!this.runActive) return;
    this.runActive = false;
    this.pieces.reset();
    this.ui.setGift(null);
    this.audio.setRain(0);
    this.ui.setCinematic(false);
    this.input.setEnabled(false);
    this.audio.stopMusic(0.8);
    const { collected, dashesFired } = this.power;
    this.power.reset();
    this.ui.setPowerups?.([]);
    this.ui.setRush?.(0, false);
    this.ui.setDash?.(null);
    this.ui.setSpeedLines?.(false);
    this.courier.setPowerGear?.({});
    if (reason === 'quit' || this.runner.crashKind === 'fall') {
      this.courier.root.rotation.set(0, 0, 0);
      if (this.courier.tilt) {
        this.courier.tilt.rotation.set(0, 0, 0);
        this.courier.tilt.position.set(0, 0, 0);
        this.courier.tilt.scale.set(1, 1, 1);
      }
    }
    this.courier._wasProcRolling = false;

    // A revive puts all of this back, so one run is only ever counted once
    this._runPoint = { ...structuredClone({ stats: this.profile.stats, goals: this.profile.goals, missions: this.profile.missions, missionFrom: this._missionFrom, score: this.accumScore }), progression: this.progression.saveRunPoint() };

    const distance = Math.max(0, this.runner.z);
    const score = Math.floor(this.accumScore);
    const caps = this.runner.stats.capsules;
    const stats = this.profile.stats;

    // ghost comparison (metres of lead at the moment the run ended)
    let ghostLead = null;
    if (this.ghost.valid) {
      const gf = this.ghost.at(this.runner.time);
      ghostLead = gf ? distance - gf.z : distance - (this.ghost.data.distance || 0);
    }

    const isPB = score > stats.bestScore;
    stats.runs += 1;
    stats.capsules += caps;
    stats.distance += distance;
    if (reason === 'crash') stats.crashes += 1;
    if (distance > stats.farthest) stats.farthest = distance;
    if (isPB) stats.bestScore = score;

    // The ghost is the personal best route: only overwrite on a better score.
    let ghostSaved = false;
    if (isPB && this.recorder.samples.length > 8) {
      const g = this.recorder.build({ score, distance, capsules: caps });
      ghostSaved = this.store.saveGhost(g);
      if (!ghostSaved) log.warn('could not save ghost (storage unavailable)');
    }

    const earnedCoins = Math.round((caps + (this.runCoins || 0)) * (1 + this.perks.coins));
    this.profile.coins += earnedCoins - this._bankedCoins;
    this._bankedCoins = earnedCoins;

    let dailyNote = null;
    if (this.daily) {
      const d = this.profile.daily, today = dayNo(), first = d.day !== today, best = !first && d.best >= score ? d.best : score;
      this.profile.daily = { day: today, best };
      if (first) this.profile.coins += DAILY_COINS;
      dailyNote = `Daily run: your best today is ${best.toLocaleString()}${first ? `. +${DAILY_COINS} coins for running it` : ''}`;
    }

    // goals
    const runStats = { ...this._runStats(), ghostLead: Math.max(0, ghostLead ?? 0) };
    const completed = this.goals.applyRun(runStats);
    for (const k of ['jumps', 'rolls', 'blocks', 'traps', 'nearMisses', 'mysteryBoxes', 'snatches', 'letters', 'words']) stats[k] += runStats[k];
    stats.bestClean = Math.max(stats.bestClean, runStats.cleanDistance);
    bankMissions(this.profile, runStats, this._missionFrom);
    const raised = multiplierOf(this.profile) > this._startMultiplier;

    // cosmetics
    const earned = evaluateUnlocks(stats);
    const fresh = earned.filter((id) => !this.profile.cosmetics.owned.includes(id));
    if (fresh.length) this.profile.cosmetics.owned.push(...fresh);

    this.store.saveNow();

    const notes = [];
    notes.push(t('res.surgeClosest', { v: Math.round(this.chaser.closest) }));
    if (earnedCoins > caps) notes.push(`Coins banked: ${earnedCoins.toLocaleString()} (street snatches and badge bonus included)`);
    if (dashesFired) notes.push(t('res.dashes', { v: dashesFired }));
    const beat = beatForDistance(distance);
    notes.push(t('res.beat', { v: beat.name }));
    if (reason === 'crash' && this.runner.crashKind) {
      notes.push(t('res.caught', { v: t(`crash.${this.runner.crashKind}`) }));
    }
    if (ghostLead == null) notes.push(t('res.noGhostRun'));
    else if (ghostLead >= 0) notes.push(t('res.ghostLead', { v: Math.round(ghostLead) }));
    else notes.push(t('res.ghostBehind', { v: Math.round(-ghostLead) }));
    if (raised) notes.unshift(`Missions raised your score multiplier: every score is now ×${multiplierOf(this.profile)}.`);
    if (dailyNote) notes.unshift(dailyNote);
    if (this.pieces.cuts) notes.push(`Kites cut: ${this.pieces.cuts}`);
    if (this.pieces.chases) notes.push(`Chacha outridden: ${this.pieces.chases}`);
    for (const g of completed) notes.push(`${t('toast.goal')}: ${g.text} (${g.reward} coins to claim)`);
    for (const id of fresh) notes.push(`${t('toast.unlock')}: ${cosmeticById(id).name}`);
    if (this.store.volatile) notes.push(t('notice.storageReadonly'));

    if (isPB) this.bus.emit('sfx', 'pb');
    this.state = STATE.RESULTS;
    const runDurationSec = this.runner.time || 0;   // the run's own clock: pausing is not surviving
    const progressionSummary = this.progression ? this.progression.handleEvent('RUN_COMPLETED', {
      distance,
      coins: caps,
      dodges: this.runner.stats.dodges || 0,
      durationSec: runDurationSec,
      maxSpeed: this.runner.speed || 0,
      powerUps: collected,
      mapNode: this.mapNode,
      beatId: this.playerBeat || beat.id,
      specialMissionCompleted: raised,
      counts: runStats,
      missions: this.profile.stats.missions,
    }) : null;
    this._payRanks();
    this._showMissions();
    const progressionSnap = this.progression?.getSnapshot() || null;

    const rankUp = progressionSummary?.rankUps?.length > 0;
    if (rankUp) this.bus.emit('sfx', 'rankUp');
    else if (progressionSummary?.newMedals?.length) this.bus.emit('sfx', 'medalUnlock');
    else if (progressionSummary?.newAchievements?.length) this.bus.emit('sfx', 'achievementUnlock');

    const rank = this.profile.player.name ? submitScore(this.profile, { score, distance, daily: this.daily }).catch(() => null) : null;
    const results = () => {
      try {
        this.ui.showResults({
          score: Math.floor(this.accumScore),
          distance,
          capsules: caps,
          best: stats.bestScore,
          isPB,
          notes,
          catches: this._catches(runStats, collected),
          beatName: beat.name,
          crashKind: reason === 'crash' ? (this.runner.crashKind || 'caught') : reason,
          profile: this.profile,
          progressionSummary,
          progressionSnap
        });
      } catch (err) {
        log.error('showResults failed — forcing results screen', err);
        this.ui.show('results');
      }
      rank?.then((r) => { if (r) this.ui.setOnlineRank(r.day ?? r.week, r.day != null); });
      if (progressionSummary?.rankUps?.length && this.ui.showRankUps) {
        setTimeout(() => {
          if (this.state === STATE.RESULTS) {
            this.ui.showRankUps(progressionSummary.rankUps, progressionSummary.rankProgress, this.progression.getSnapshot());
          }
        }, 680);
      }
    };
    // Chests first, as one treat before the numbers. What is in them is already in the save by the time it is shown
    if (this.profile.chests) this.ui.showChests(this.profile.chests, () => { const prize = openChest(this.profile); this.store.saveNow(); return prize; }, results);
    else results();
    try { this.ui.renderGoals(this.goals, (g) => this._claimGoal(g)); } catch {}
    this.power.setUpgrades(this.profile.upgrades);
    log.info('run ended', { reason, score, distance: Math.round(distance), isPB, ghostSaved });
  }

  /**
   * Fire a banked Dash.
   *
   * This is the one power-up the player spends deliberately — the point is
   * choosing the moment (a dense stretch, or the Reclaimer on your heels)
   * rather than having it go off wherever the pickup happened to sit.
   */
  _fireDash() {
    if (this.state !== STATE.RUN || !this.runner.alive) return false;
    if (this._canTrap) return this._throwKite();
    if (!this.power.fireDash()) {
      if (this.power.dash === 0 && this.power.timers.boost <= 0) {
        this.ui.toast(t('toast.dashEmpty'), 'warn');
        this.bus.emit('sfx', 'uiBack');
      }
      return false;
    }
    this.chaser.push(CONFIG.chaser.boostPush);
    this.vfx?.powerBurst(this.runner.worldX, this.runner.y + 0.6, this.runner.worldZ, POWERUPS.boost.color);
    this.ui.arcadePop?.('LAHORE EXPRESS!', 'combo');
    this.ui.toast(t('toast.dashFired'), 'good');
    this.bus.emit('sfx', 'pb');
    this.shake = this.profile.settings.reducedShake ? 0.08 : 0.3;
    this._haptic([18, 24, 18]);
    return true;
  }

  /** District beat at the courier's position drives HUD, lighting and set pieces. */
  /** The chowk a side road leads to, by the map. */
  _roadTo(dir) { return LAHORE_NODES[this.mapNode][dir > 0 ? 'left' : 'right']; }

  /** Round the corner: everything standing in the street swings with the city, and the camera and the sun come after. */
  _turnCorner() {
    const { cx, cz, dir } = this.track.turn(), r = this.runner, node = LAHORE_NODES[this._roadTo(dir)], quarter = dir * Math.PI / 2;
    this._dropBlock();
    // The stains on the asphalt stay where they are: back from the new place to the old one
    surfaceFrame.multiply(_frame.set(0, dir, cx - dir * cz, -dir, 0, cz + dir * cx, 0, 0, 1));
    for (const o of this._loose()) { swing(o.position, cx, cz, dir); o.rotation.y -= quarter; }
    for (const pt of this.chaseTrail) { swing(pt, cx, cz, dir); pt.yaw -= quarter; }
    for (const p of this.vfx?.particles || []) {
      swing(p, cx, cz, dir);
      [p.vx, p.vz] = [-dir * p.vz, dir * p.vx];
    }
    for (const o of [this.warden, this.pursuer]) if (o?._off) swing(o._off, 0, 0, dir);
    this.cameraYaw = (this.cameraYaw || 0) - quarter;
    this.runnerVisualYaw = (this.runnerVisualYaw || 0) - quarter;
    this._flatUntil = r.z;
    this._skyCoinsUntil = 0;
    this.mapNode = node.id;
    this.mapVisited.add(node.id);
    this._markRoadDiscovered(node.id);
    this.ui.updateMiniMap?.(this.mapNode, this.mapVisited, 0);
    this.ui.arcadePop?.(node.name.toUpperCase(), 'combo');
    this.playerBeat = null;   // the street and its light are the new road's
    this.bus.emit('sfx', 'fork');
    this._haptic([14]);
    this._greetStreet();
    if (node.id === 'data' && !this._sabeel) {   // the sabeels outside Data Darbar give milk to everyone
      this._sabeel = true;
      this.power.grant('shield');
      this.ui.toast('FREE DOODH! YOU GOT A SHIELD', 'good');
    }
  }

  _greetStreet() {
    const s = streetOf(this.mapNode)?.[1];
    if (s) this.ui.toast(s.greet, 'gold');
  }

  /** Something was done that may be what this street is known for: it pays, and counts towards the street's paint. */
  _streetDid(what) {
    const [id, s] = streetOf(this.mapNode) || [];
    if (s?.did !== what || this.state !== STATE.RUN) return false;
    this.runCoins = Math.max(-this.runner.stats.capsules, this.runCoins + s.coins);   // a fine never costs more than this run made
    this.runStreets[id] = (this.runStreets[id] || 0) + 1;
    if (s.pop) this.ui.arcadePop?.(s.pop, 'gold');
    if (countStreet(this.profile, id)) {
      this.ui.toast(`${PAINTS[id].name.toUpperCase()} RIDE PAINT WON!`, 'gold');
      this.bus.emit('sfx', 'rewardUnlock');
    }
    this.store.save();
    return true;
  }

  /** One challan a ride, a moment after it sets off. */
  _speedCamera() {
    if (!this.power.rickshaw) { this._challanFor = false; return; }
    if (this._challanFor || this.power.timers.rickshaw > this.power._dur('rickshaw') - 1.2 || !this._streetDid('speeding')) return;
    this._challanFor = true;
    const kmh = Math.max(LIMIT + 7, Math.round(this.runner.speed * 3.6)), jokes = [
      `${kmh} IN A ${LIMIT} ZONE! THIS IS A RICKSHAW, NOT A JET!`, `SMILE FOR THE CAMERA! ${kmh} KM/H!`, `${kmh} KM/H? EVEN MY BIKE CAN'T DO THAT!`, 'LICENCE? HELMET? BRAKES? ANYTHING?'];
    this.ui.arcadePop?.(`CHALLAN! ${kmh} KM/H -50`, 'gold');
    this.ui.showOfficerCallout?.(jokes[this.profile.streets.challan % jokes.length], 'TRAFFIC CHACHA');
    this.audio.playSfx('whistle', 0.1);
  }

  /** Whatever stands in the scene by itself and has to come along when the street is moved under it. */
  _loose() {
    return [this.flankOfficer?.root, this.warden?.root, this.pursuer?.root, this._blockMark, this._blockArrow, this._loot?.obj, this._cutKite, this.camRig, this.courier.root, this.ghostCourier.root].filter(Boolean);
  }

  _syncBeat(z) {
    const id = this.track.districtOf(z);
    if (id === this.playerBeat) return;
    const beat = BEATS.find((b) => b.id === id);
    this.playerBeat = beat.id;
    const _activeNode = LAHORE_NODES[this.mapNode];
    this.ui.setHud({ beat: (_activeNode?.name || beat.name).toUpperCase() });
    this.env.setBeat(beat.id);
    if (this.state === STATE.RUN) {
      this.progression?.handleEvent('LANDMARK_REACHED', { nodeId: this.mapNode, beatId: beat.id });
      const _p = this._runnerPronouns();
      const lines = {
        flooded: `ALL CHACHAS: SPOTTED NEAR OLD LAHORE & ANARKALI! STOP ${_p.obj}!`,
        viaduct: `CUT ${_p.obj} OFF ALONG CANAL & MALL ROAD!`,
        seawall: `ALL CHACHAS: ${_p.subj} ${_p.isVerb} ON METRO BOULEVARD. INTERCEPT ${_p.obj}!`,
        surge:   `FOOD STREET NIGHT: DON'T LET ${_p.obj} ESCAPE!`
      };
      if (lines[beat.id]) this.ui.showOfficerCallout?.(lines[beat.id], 'CHACHA RASHEED');
      if (beat.id === 'viaduct') {
        this._triggerFlankOfficer('viaduct', 1, `CHACHA: "CUTTING ${_p.obj} OFF AT THE CANAL INTERSECTION!"`);
      } else if (beat.id === 'seawall') {
        this._triggerFlankOfficer('metro', -1, 'CHACHA: "INTERCEPTING ON METRO BOULEVARD!"');
      }
    }
    if (beat.id === 'surge' && this.state === STATE.RUN) {
      this.env.triggerSurge(2.8);
      this.bus.emit('sfx', 'surge');
      this.ui.toast(t('toast.surge'), 'warn');
    }
  }

  _currentReward() {
    const seg = this.track.segmentAt(this.runner.z);
    return seg ? Math.max(1, seg.reward || 1) : 1;
  }

  // ================================================================== loop
  resize() {
    const w = Math.max(1, this.canvas.clientWidth || innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || innerHeight);
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Portrait needs a wider vertical FOV to keep three lanes and the horizon
    // readable; landscape narrows it so the runner is not tiny.
    this.baseFov = aspect < 0.85 ? CONFIG.camera.fovPortrait : CONFIG.camera.fovLandscape;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  /** The first officer while they hold a kite: the world all but stops until they have thrown it, or have had time to read. */
  _kiteLesson(dt) {
    const taught = this.profile.taught;
    if (taught.cutKite || !this._canTrap || this.flankState.block.z - this.runner.z > 26) return 1;
    this._lessonT = (this._lessonT || 0) + dt;
    if (this._lessonT > 9) taught.cutKite = true;
    return 0.07;
  }

  /** @param {number} now the frame's own time: when the callback got to run wanders by milliseconds, which shows as judder */
  tick(now = performance.now()) {
    const dtRaw = Math.max(0, now - (this._tickAt ?? now)) / 1000;
    this._tickAt = now;
    // Clamp: a long background stall must not teleport the runner through a wall.
    const dt = Math.min(0.05, Math.max(0, dtRaw));
    this.frame++;
    this._governor(dtRaw);

    // Hit-stop: freeze the simulation for a few frames on impact so the brain
    // registers it. The frame still renders, so it reads as a hard stop rather
    // than a dropped frame.
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dtRaw);
    } else if (this.state === STATE.RUN) {
      const fs = this.flankState;
      this._updateRun(this.pieces.pace * dt * this._kiteLesson(dt) * (fs?.phase === 'kite' ? trapPace(fs.t) : fs?.phase === 'beaten' ? beatPace(fs.beat ?? fs.t) : 1));
    } else {
      this._updateIdle(dt);
    }

    if (this.contextLost) {
      // Not coming back on its own after a few seconds: tell the player plainly
      // rather than leaving them on a blank screen.
      if (this._lostAt && performance.now() - this._lostAt > 4000 && !this._lostShown) {
        this._lostShown = true;
        this.ui?.fatal('The graphics context was lost (this usually means the device ran low on GPU memory). Reload to continue — your progress is saved.');
      }
    } else {
      // hit flash fades fast and is biased to the screen edges by the grade pass
      this.hitFlash = Math.max(0, (this.hitFlash || 0) - dt * 2.6);
      const threatFlash = this.state === STATE.RUN ? (this.chaser?.state.threat || 0) * 0.35 : 0;
      this.post?.update(dt, {
        speed: Math.max(0, Math.min(1, (this.runner.speed - CONFIG.run.startSpeed) / (CONFIG.run.maxSpeed - CONFIG.run.startSpeed))),
        flash: Math.max(this.hitFlash, threatFlash),
        flashColor: this.hitFlash > threatFlash ? 0xff6a3d : 0x2a5f63
      });
      if (this.state === STATE.RUN && this.runner.alive && !(this.openingT > 0)) this._clearLens();
      this.mirror?.render({ strength: Math.max(this.env.wet, this.env.shine), wet: this.env.wet, scale: this.quality.mirror, dt });
      this.post ? this.post.render() : this.renderer.render(this.scene, this.camera);
    }
  }

  /** Sounds, sparks and voices of the theft, fired as the clock passes each beat. */
  _heistCues(was, t, dt) {
    const hit = (at) => was < at && t >= at;
    const { heistKite, vendor } = this.openingStall.userData;
    heistKite.visible = t < HEIST.grab;
    heistKite.rotation.z = 0.06 + (t > HEIST.tug ? Math.sin((t - HEIST.tug) * 30) * 0.16 : 0);
    if (hit(HEIST.tug)) this.bus.emit('sfx', 'rustle');
    if (hit(HEIST.grab)) {
      this.bus.emit('sfx', 'rustle');
      this.bus.emit('sfx', 'capsule');
    }
    if (hit(HEIST.seen + 0.1)) this.ui.showOfficerCallout?.('OYE! MERI PATANG! CHOR! CHOR!!', 'PATANG WALA');
    if (hit(HEIST.whistle)) this.bus.emit('sfx', 'whistle');
    if (hit(HEIST.whistle + 0.2)) this.ui.showOfficerCallout?.('RUK JA CHOR! SHERU, PAKAR ISAY!', 'CHACHA RASHEED');
    for (const at of [0.35, 0.62, 1.0]) if (hit(HEIST.whistle + at)) this.bus.emit('sfx', 'bark');
    if (hit(HEIST.go)) this.vfx?.dustPuff(this.courier.root.position.x, 0, this.courier.root.position.z, 10);

    const face = Math.atan2(1.95 - STALL.x - STALL.vendor[0], 0.06 - STALL.z - STALL.vendor[2]);
    vendor.rotation.y = 1.9 + (face - 1.9 + Math.PI * 2) * vendorTurn(t);
    const u = vendor.userData;
    if (u?.mixer) {
      const want = (t >= HEIST.seen && u.actions?.wave) || u.actions?.idle;
      if (want && u.activeAction !== want) {
        want.reset().fadeIn(0.1).play();
        u.activeAction?.fadeOut(0.1);
        u.activeAction = want;
      }
      u.mixer.update(dt);
    } else if (t >= HEIST.seen) {
      const wave = Math.sin(t * 18) * 0.45;
      vendor.getObjectByName('npcArmL')?.rotation.set(-2.1 + wave, 0, 0);
      vendor.getObjectByName('npcArmR')?.rotation.set(-2.1 - wave, 0, 0);
    }
  }

  _updateRun(dt) {
    const runner = this.runner;
    const alive = runner.alive;
    // Before anything is placed: half a frame in, whatever was already set down blinked 400 m away
    if (alive && Math.hypot(runner.worldX, runner.worldZ) > 400) {
      const sx = runner.worldX, sz = runner.worldZ;
      this.track.shiftOrigin(sx, sz);
      surfaceFrame.multiply(_frame.set(1, 0, sx, 0, 1, sz, 0, 0, 1));
      runner.segOriginX -= sx; runner.segOriginZ -= sz;
      runner.worldX -= sx; runner.worldZ -= sz;
      runner.lineX -= sx; runner.lineZ -= sz;
      for (const o of this._loose()) { o.position.x -= sx; o.position.z -= sz; }
      if (this.flankState) {
        this.flankState.originX -= sx; this.flankState.originZ -= sz;
        if (typeof this.flankState.prevX === 'number') this.flankState.prevX -= sx;
        if (typeof this.flankState.prevZ === 'number') this.flankState.prevZ -= sz;
      }
      for (const pt of [...this.chaseTrail, ...(this.vfx?.particles || [])]) { pt.x -= sx; pt.z -= sz; }
    }
    const inOpening = (this.openingT || 0) > 0;
    let heistT = null;
    if (inOpening) {
      const was = HEIST.end - this.openingT;
      heistT = Math.min(HEIST.end, was + dt);
      // Any move or tap cuts straight to the getaway
      if (was < HEIST.cut && this.input.take((a) => a !== ACTIONS.PAUSE)) heistT = HEIST.cut;
      this.openingT = HEIST.end - heistT;
      if (this.openingT === 0) { runner.invulnT = 0; this._offerBoosts(); this._greetStreet(); }
      if (heistT > HEIST.go + 0.9) this.ui.setCinematic(false);
      this._heistCues(was, heistT, dt);
    } else if (!alive && this._arrest && this.outroT > this._arrest.beats.grab + 0.3 && this.input.take((a) => a !== ACTIONS.PAUSE)) {
      this.outroDur = this.outroT;
    }
    const heist = this._heist = inOpening ? heistRunner(heistT) : null;
    if (this.openingStall && this.openingStall.visible && runner.z > 22) {
      this.openingStall.visible = false;
    }

    const simScale = !inOpening ? 1 : heistT < HEIST.go ? 0 : 0.06 + 0.94 * ramp(heistT, HEIST.go - 0.1, HEIST.go + 1.15);
    const simDt = dt * simScale;
    runner.update(simDt, this.input, this.track);
    this.input.pollGamepad();

    this.track.ensureAhead(runner.z, runner.speed, 2);
    this.track.runnerX = runner.x;
    this.track.runnerLaneX = runner.x;
    this.track.runnerSpeed = runner.speed;
    this.track.update(dt, runner.z, runner.speed, !alive);
    this.vfx?.update(dt);
    this._syncBeat(runner.z);
    this.pieces.update(dt);

    if (this.power?.jetpack && runner.z + 90 > (this._skyCoinsUntil || 0)) {
      const fromZ = Math.max(runner.z, this._skyCoinsUntil || 0);
      this.track.spawnSkyCoins?.(fromZ, 130);
      this._skyCoinsUntil = fromZ + 130;
    } else if (!this.power?.jetpack && this._skyCoinsUntil) {
      this._skyCoinsUntil = 0;
    }
    this.ui.setSpeedLines?.(!!(this.power?.boost || this.power?.jetpack || this.power?.rickshaw || this.power?.cycle || this.power?.rushActive));

    const j = this.track.junction, toCorner = j && !j.taken ? j.z0 + CENTRE - RADIUS - runner.z : -1;
    this.ui.setTurn(alive && toCorner > 0 && toCorner < 48 ? { dir: j.dir, name: LAHORE_NODES[this._roadTo(j.dir)].name, on: runner.wantTurn } : null);

    if (alive) {
      // score: distance x segment reward x any active multiplier
      this.accumScore += (runner.effSpeed || runner.speed) * simDt * CONFIG.run.scorePerMetre
        * this._currentReward() * this._multiplier * (1 + this.perks.score);
      this.recorder.update(simDt, runner);
      // Throttled progression tracking (never writes to storage per frame)
      this._progTickAcc = (this._progTickAcc || 0) + dt;
      if (this._progTickAcc >= 0.25) {
        const pdt = this._progTickAcc;
        this._progTickAcc = 0;
        this.progression?.handleEvent('DISTANCE_UPDATED', {
          distance: runner.z,
          durationSec: runner.time,
          dt: pdt,
          beatId: this.playerBeat,
        });
        this.progression?.handleEvent('SPEED_UPDATED', { speed: runner.speed });
        this._checkMissions();
        this._speedCamera();
      }
    }

    if (this.input.take((a) => a === ACTIONS.PAUSE)) { this.pause(); return; }
    // Dash is consumed here, not in the Runner: it is not a movement input,
    // and the Runner's queue pass deliberately leaves it alone.
    if (this.input.take((a) => a === ACTIONS.DASH)) this._fireDash();

    // Periodic dynamic flank intercept from side alleyways / corners!
    if (alive && runner.z > (this._nextFlankDistance || 200) && !this.flankState && !inOpening) {
      const block = this._findBlock();
      // Nowhere fair to stand yet: look again a few strides on
      this._nextFlankDistance = runner.z + (block ? 130 + Math.random() * 110 : 12);
      if (block) this._triggerFlankOfficer('periodic', Math.sign(LANE_X[block.lane]) || (Math.random() > 0.5 ? 1 : -1), 'STOP RIGHT THERE!', block);
    }

    // ---- the Surge -------------------------------------------------------
    this.power.update(dt);
    if (this.pieces.chasing || runner.deck > 0 || runner.turning) this.chaser.grace = Math.max(this.chaser.grace || 0, 0.5);   // nobody is behind you up there
    const surge = this.chaser.update(simDt, {
      distance: runner.z, alive: runner.alive, boosting: this.power.boost
    });
    const trail = this.chaseTrail || [], street = runner.lineX, newest = trail[trail.length - 1]?.dist ?? -1;
    const inWay = collectArrestObstacles({ crossings: this.track.crossings(runner.z - 14, runner.z + 4), activeTrams: this.track.activeTrams, zCenter: runner.z });
    const ran = (z) => { const q = z <= newest + 0.4 && trailAt(trail, z); return q ? q.lane : null; };
    this._pass = (z, x) => { const q = passBy(inWay, ran, z, x - street); q.x += street; return q; };
    this._placePursuer(dt, surge);
    // The robbed keep the police company, so nobody falls back through them
    if (alive) this.mob.update(dt, runner.time, runner, trail, !!this.pieces.chasing || runner.deck > 0.3, Math.max(0, this.pursuerBack - 3.6), this._pass);
    this._updateFlankOfficer(dt);
    this.ui.setSurge(surge, runner.alive && runner.chaserHotT > 0);
    this._teach(alive && !inOpening && !this.power.jetpack);
    if (this._offered?.length && ((this._offerT -= dt) <= 0 || !alive)) this.ui.setOffers(this._offered = []);
    const riding = this.power.rickshaw || this.power.cycle || this.power.jetpack;
    if (riding && !this._wasRiding && !this.power.jetpack && this.profile.horns.selected !== 'asli') this.bus.emit('sfx', `horn_${this.profile.horns.selected}`);
    this._wasRiding = riding;
    this.ui.setRide(alive && !inOpening && !riding ? this.profile.bag.ride : 0, this.profile.rides.selected);
    this.ui.setPowerups(this.power.active);
    this.ui.setRush(this.power.rush, this.power.rushActive);
    this.courier.setPowerGear?.(!alive ? {} : {   // their glow hid the arrest
      jetpack: this.power.jetpack,
      shield: this.power.shield > 0,
      rickshaw: this.power.rickshaw,
      cycle: this.power.cycle,
      magnet: this.power.magnet,
      sneakers: this.power.sneakers,
      boost: (this.power.timers?.boost || 0) > 0,
      double: (this.power.timers?.double || 0) > 0,
      hyper: this.power.hyper,
      rush: this.power.rushActive
    });
    this.ui.setDash({
      trap: this._canTrap,
      lesson: this._canTrap && !this.profile.taught.cutKite,
      charges: this.power.dash,
      ready: this.power.dashReady,
      active: this.power.boost,
      seconds: this.power.timers.boost,
      total: CONFIG.powerups.boostSeconds
    });

    // Landing squash-and-stretch, applied on the root so it works with either
    // the rigged character or the procedural fallback.
    this.squash = Math.max(0, this.squash - dt * CONFIG.juice.squashDecay);
    const sq = this.squash * CONFIG.juice.landSquash;
    this.courier.root.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);

    if (!alive) {
      if (runner.crashKind !== 'fall') {
        this._playArrest(dt);
      } else {
        this.outroT += dt;
        if (runner.deck > 0 && this._crashCell?.kind === 'gap') runner.y = Math.max(0, runner.deck - 11 * this.outroT ** 2);   // down between the roofs
        this.courier.root.position.set(runner.worldX, runner.y, runner.worldZ);
        this.courier.update(dt, { speed: 0, mode: 'crash', lean: 0, y: runner.y, groundY: runner.deck });
      }
    } else {
      const bodyYaw = runner.yaw + (heist?.yaw || 0);
      this.runnerVisualYaw = heistT < HEIST.go && heist ? bodyYaw
        : (this.runnerVisualYaw ?? 0) + shortestAngleDelta(this.runnerVisualYaw ?? 0, bodyYaw) * (1 - Math.exp(-18 * dt));
      const wasX = this.courier.root.position.x, wasZ = this.courier.root.position.z;
      this.courier.root.position.set(runner.worldX + (heist?.x || 0), runner.y, runner.worldZ + (heist?.z || 0));
      const trueSpeed = dt > 0 ? Math.hypot(this.courier.root.position.x - wasX, this.courier.root.position.z - wasZ) / dt : 0;
      this.courier.root.rotation.y = this.runnerVisualYaw;
      if (this._trip && (this._trip.t += dt) >= TRIP_TIME) this._trip = null;
      const trip = this._trip && (runner.mode === 'run' || runner.mode === 'stumble') ? this._trip : null;
      const waiting = heist && heistT < HEIST.go;

      if (!this.chaseTrail) this.chaseTrail = [];
      const lastPt = this.chaseTrail[this.chaseTrail.length - 1];
      if (!lastPt || (runner.z - lastPt.dist) >= 0.4) {
        this.chaseTrail.push({ x: runner.worldX, z: runner.worldZ, yaw: this.runnerVisualYaw, lane: runner.x, dist: runner.z, y: this.power.jetpack || runner.deck > 0 ? 0 : runner.y * HOP });
        if (this.chaseTrail.length > 95) this.chaseTrail.shift();
      }

      const visualSpeed = (runner.effSpeed || runner.speed) * simScale;
      this.courier.update(dt, {
        beat: this.audio.beat(),
        speed: heist ? Math.min(trueSpeed, 14) : visualSpeed,
        plant: !!waiting,
        mode: waiting ? heist.mode : runner.mode,
        pose: trip ? tripPose(trip.t, trip.kind, trip.side) : heist && runner.mode === 'run' ? heist.pose : this._lootPose(runner),
        noKite: !!heist && !heist.held,
        kiteHand: heist?.held ? heist.inHand : 0,
        lean: runner.lean,
        y: runner.y, vy: runner.vy, groundY: runner.grounded ? runner.y : runner.deck,
        slideT: runner.slideT || 0,
        slideDur: CONFIG.move.slideTime,
        rollSeq: runner.rollSeq || 0,
        jetpack: !!this.power?.jetpack,
        shield: (this.power?.shield || 0) > 0,
        magnet: !!this.power?.magnet,
        rickshaw: !!this.power?.rickshaw,
        cycle: !!this.power?.cycle,
        boost: (this.power?.timers?.boost || 0) > 0,
        hyper: !!this.power?.hyper,
        rush: !!this.power?.rushActive,
        sneakers: !!this.power?.sneakers,
        double: (this.power?.timers?.double || 0) > 0
      });
      this._updateLoot(dt);
      // Before the first officer they ever meet, a kite to try on him
      if (runner.alive && !inOpening && !this.profile.taught.cutKite && !this.power.patang && !this._kiteFall && runner.z > 30) {
        this._sendKite();
        this.ui.tip('patang', 'BO KATA! A KITE WAS CUT', 'It is falling to you. Keep it for the Chacha ahead.');
      }
      this._updateKiteFall(dt);
    }
    this._emitPowerVfx(runner, dt);

    // ghost playback
    if (this.ghost.valid) {
      const f = this.ghost.at(runner.time);
      if (f) {
        // It remembers metres run and place across the street: the street itself turns
        const at = runner.roadAt(f.z, f.x);
        // Not in the opening scene, and never drawn through the runner's own body
        this.ghostCourier.root.visible = alive && !inOpening && Math.abs(f.z - runner.z) < 60 && Math.hypot(at.x - runner.worldX, at.z - runner.worldZ) > 1.2;
        this.ghostCourier.root.position.set(at.x, f.y, at.z);
        this.ghostCourier.root.rotation.y = at.yaw;
        this.ghostCourier.update(dt, { speed: runner.speed, mode: ghostModeName(f.state), lean: 0, y: f.y, groundY: 0 });
        this.ui.setGhostStatus(runner.z - f.z);
      } else {
        this.ghostCourier.root.visible = false;
        this.ui.setGhostStatus(runner.z - (this.ghost.data.distance || 0));
      }
    }

    this._camera(dt);
    const air = weatherAt(runner.z, this.seed);
    this.audio.setRain(air.rain);
    this.env.update(dt, {
      worldX: runner.worldX,
      worldZ: runner.worldZ,
      distanceZ: runner.z,
      playerZ: runner.worldZ,
      yaw: this.cameraYaw,
      speed: runner.speed,
      ...air,
      camHeight: this.camera.getWorldPosition(_eye).y - hillY(_eye.z)
    });

    this.ui.setHud({
      distance: runner.z, score: this.accumScore,
      best: this.profile.stats.bestScore, capsules: runner.stats.capsules + this.runCoins,
      mult: this._multiplier
    });

    if (!runner.alive && this.crashAt && (this.outroT || 0) >= (this.outroDur || 2.35)) {
      this.endRun('crash');
    }
  }

  _emitPowerVfx(runner, dt) {
    if (!this.vfx || !runner.alive) return;
    this._vfxAcc = (this._vfxAcc || 0) + dt;
    if (this._vfxAcc < 0.032) return;
    this._vfxAcc = 0;

    const px = runner.worldX;
    const py = runner.y;
    const pz = runner.worldZ;
    const yaw = this.runnerVisualYaw || 0;

    if (this.power.magnet) {
      this.vfx.magnetFieldSpark(px, py + 0.96, pz);
      if (this.track?.activeCapsules?.length) {
        if (!this._tmpVfxVec) this._tmpVfxVec = new THREE.Vector3();
        let wisps = 0;
        for (let i = 0; i < this.track.activeCapsules.length && wisps < 3; i++) {
          const c = this.track.activeCapsules[i];
          if (!c.pulled || c.taken || !c.obj) continue;
          c.obj.getWorldPosition(this._tmpVfxVec);
          this.vfx.magnetWisp(this._tmpVfxVec.x, this._tmpVfxVec.y, this._tmpVfxVec.z, px, py + 0.96, pz);
          wisps++;
        }
      }
    }
    if ((this.power.timers?.double || 0) > 0 || this.power.rushActive || this.power.hyper) {
      this.vfx.doubleSparkle(px, py + 0.96, pz);
    }
    if (this.power.jetpack) {
      this.vfx.jetpackExhaust(px, py + 0.72, pz, yaw);
    }
    if (this.power.sneakers) {
      this.vfx.sneakerTrail(px, py + 0.08, pz, runner.mode === 'air');
    }
    if ((this.power.timers?.boost || 0) > 0 || this.power.rushActive) {
      this.vfx.boostTrail(px, py + 0.96, pz, !!this.power.rushActive);
    }
    if (this.power.rickshaw && !this.power.jetpack) {
      this.vfx.rickshawTrail(px, py + 0.16, pz, yaw);
    }
    if (this.power.cycle && !this.power.jetpack && !this.power.rickshaw) {
      this.vfx.cycleTrail(px, py + 0.08, pz, runner.mode === 'air');
    }
    // Active unlocked Rank cosmetic running trail (Hustler Gold, Road Warrior, Grandmaster, King of Lahore)
    const activeTrail = this.progression?.rewards?.getActiveTrailConfig(this.progression.state);
    if (activeTrail && activeTrail.trailColor) {
      this.vfx.rankTrail(px, py, pz, activeTrail.trailColor, activeTrail.trailAccent || 0xffffff);
    }
  }

  _updateIdle(dt) {
    // Keep HOME / TUTORIAL showcase cleanly at z=0, while PAUSE / RESULTS stay
    // right on the active street so the world never vanishes into bare green ground!
    if (this.state === STATE.RESULTS || this.state === STATE.PAUSE) {
      const r = this.runner;
      const capDt = Math.min(dt, 0.033);
      if (this.state === STATE.RESULTS && r.crashKind !== 'fall') {
        this._playArrest(capDt);
      }
      this.vfx?.update(dt);
      this.env.update(dt, {
        worldX: r.worldX,
        worldZ: r.worldZ,
        distanceZ: r.z,
        playerZ: r.worldZ,
        speed: 0,
        reducedEffects: true
      });
      this.track.ensureAhead(r.z, r.speed || CONFIG.run.startSpeed, 1);
      this.track.update(dt, r.z, 0, true);
      return;
    }
    this.courier.root.position.set(LANE_X[1], 0, 0);
    if (this.courier.patang) paintPatang(this.courier.patang, this.profile.kites.selected);
    const id = this.profile.cosmetics.selected, stance = this.state === STATE.HOME ? STANCE[id] : null;
    if (this.state === STATE.HOME) this.courier.root.rotation.y = Math.PI * 1.05 + (stance?.yaw || 0);
    const pose = stance && livingPose(id, performance.now() * 0.001);
    this.courier.update(dt, { speed: 0, mode: pose ? 'idle' : 'pose', pose, kiteHand: stance?.kiteHand || 0, lean: 0, y: 0, groundY: 0 });
    this.vfx?.update(dt);
    this.env.update(dt, { playerZ: 0, speed: 0, reducedEffects: true });
    if (this.state === STATE.HOME || this.state === STATE.TUTORIAL) {
      this.track.ensureAhead(0, CONFIG.run.startSpeed);
      this.track.update(dt, 0, 0);
    }
    this._camera(dt, true);
  }

  /**
   * The Reclaimer's on-screen position.
   *
   * Its drawn distance is a compressed mapping of the real gap, not the gap
   * itself: the camera sits ~10 m behind the courier, so a pursuer at the true
   * distance would spend the run behind the lens and never be seen.
   *
   * The compressed range is small — 4.2 m down to 2.6 m behind the courier.
   * Counter-intuitively, a *larger* offset puts it nearer the camera and makes
   * it balloon across the screen; keeping it tucked close to the courier is
   * what makes it read as "behind you" at a believable size. The HUD meter
   * always shows the true gap.
   */

  /**
   * Compute guaranteed non-clipping open-asphalt standoff positions for the
   * runner, Chacha Rasheed, and Sheru during the arrest outro so nobody merges
   * into low barriers, vehicles, awnings, or the sidewalk curb.
   */
  _computeArrestLayout(r, yaw) {
    const key = `${r.heading}|${r.x.toFixed(2)}|${r.z.toFixed(2)}|${r.crashKind || ''}`;
    if (this._arrestLayout && this._arrestLayout.key === key) return this._arrestLayout;

    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const crossings = this.track?.crossings ? this.track.crossings(r.z - 14.0, r.z + 10.0) : [];
    const activeTrams = this.track?.activeTrams || [];
    const solved = solveArrestLayout({
      runnerX: r.x,
      runnerZ: r.z,
      crashKind: r.crashKind || '',
      crossings,
      activeTrams,
      crashCell: this._crashCell || null
    });

    const boxes = collectArrestObstacles({ crossings, activeTrams, crashCell: this._crashCell || null, zCenter: r.z });

    for (const s of this.track.activeSnatches) boxes.push({ cx: s.sideSign * 4.22, cz: s.z, halfW: 0.9, halfBack: 1.4, halfFwd: 1.4 });
    const toWorld = (lx, lz) => localToWorld(r.segOriginX, r.segOriginZ, r.heading, lz - r.segZStart, lx);
    const runnerWp = toWorld(solved.runnerLx, solved.runnerLz);
    const wWp = toWorld(solved.wardenLx, solved.wardenLz);
    const dWp = toWorld(solved.dogLx, solved.dogLz);
    const layout = {
      key,
      offsetFwd: solved.offsetFwd,
      offsetLat: solved.offsetLat,
      stopX: runnerWp.x,
      stopZ: runnerWp.z,
      wardenX: wWp.x,
      wardenZ: wWp.z,
      dogX: dWp.x,
      dogZ: dWp.z,
      fx, fz,
      // Is there a vehicle or a barrier `beside` and `ahead` of where he is held?
      blocked: (beside, ahead, pad) => Math.abs(solved.runnerLx + beside) > 4 || insideBox(boxes, solved.runnerLx + beside, solved.runnerLz + ahead, pad)
    };
    this._arrestLayout = layout;
    return layout;
  }

  /**
   * Runner, Chacha and Sheru acting out the arrest. Chacha starts from wherever
   * he was in the chase and covers the ground; nobody is placed into position.
   */
  _playArrest(dt) {
    const r = this.runner, w = this.warden, p = this.pursuer;
    const yaw = this.runnerVisualYaw ?? HEADINGS[r.heading & 3].yaw;
    const spot = this._computeArrestLayout(r, yaw), { fx, fz } = spot, lx = fz, lz = -fx;
    const startX = this._crashStartX ?? r.worldX, startZ = this._crashStartZ ?? r.worldZ, startY = this._crashStartY ?? r.y;
    if (!this._arrest) {
      const from = (o, side) => (o?.root.visible && Math.hypot(o.root.position.x - startX, o.root.position.z - startZ) < 9.2
        ? o.root.position.clone() : new THREE.Vector3(startX - fx * 9 + lx * side, 0, startZ - fz * 9 + lz * side));
      const cop = from(w, 0.8), dog = from(p, -0.8);
      const fell = !!this._crashCell || !['caught', 'surge', 'sidebump'].includes(r.crashKind);
      this._arrest = {
        cop, dog, beats: arrestBeats(Math.hypot(cop.x - spot.stopX, cop.z - spot.stopZ), fell),
        eye: this.camRig.position.clone(), look: this._camLook.clone(), neck: new THREE.Vector3()
      };
      if (this.outroDur === Infinity) this.outroDur = this._arrest.beats.end;
      this.ui.setCinematic(true, false);
      if (this.flankOfficer) this.flankOfficer.root.visible = false;
      this._kiteTrap?.hide();
    }
    const A = this._arrest, was = this.outroT || 0;
    dt *= arrestPace(was, A.beats);
    const t = this.outroT = was + dt, act = arrestAt(t, A.beats), hit = (at) => was < at && t >= at;
    const small = this.profile.settings.reducedShake;

    // Runner
    const R = act.runner, body = this.courier.root;
    const drift = R.drift * (1 - R.travel);
    body.position.set(
      startX + (spot.stopX - startX) * R.travel + fx * drift,
      Math.max(0, startY * (1 - Math.min(1, t / 0.35)) ** 2) + R.hop,
      startZ + (spot.stopZ - startZ) * R.travel + fz * drift
    );
    body.rotation.y = yaw + R.yaw;
    this.courier.update(dt, { speed: R.speed, mode: R.speed > 0 ? 'run' : 'idle', plant: R.speed <= 0, pose: R.pose, y: body.position.y, groundY: 0 });

    // Chacha
    if (w) {
      const W = act.warden, o = w.root, px = o.position.x, pz = o.position.z;
      const tx = body.position.x + fx * W.ahead + lx * W.left, tz = body.position.z + fz * W.ahead + lz * W.left;
      if (was === 0) o.position.copy(A.cop);
      o.position.set(A.cop.x + (tx - A.cop.x) * W.travel, 0, A.cop.z + (tz - A.cop.z) * W.travel);
      const speed = was > 0 && dt > 0 ? Math.hypot(o.position.x - px, o.position.z - pz) / dt : 8;
      const facing = Math.atan2(body.position.x - o.position.x, body.position.z - o.position.z);
      o.rotation.y = facing + shortestAngleDelta(facing, yaw + Math.PI + 0.10) * W.faceStreet;
      o.visible = true;
      (this.courier.getHeadWorldPos?.(A.neck) ?? A.neck.copy(body.position).setY(1.5)).y -= 0.15;
      w.update(dt, {
        speed, mode: t < A.beats.grab ? 'run' : 'idle', plant: t >= A.beats.grab,
        pose: { ...W.pose, L: { at: A.neck.toArray(), world: true, k: W.reach } },
        y: 0, groundY: 0
      });
    }

    // Sheru comes round to the open side and holds him there
    if (p) {
      // Chacha ends up on the runner's left, so Sheru takes the right, close enough to be in the picture on a phone
      const dogX = spot.stopX - lx * 0.92 + fx * 0.1, dogZ = spot.stopZ - lz * 0.92 + fz * 0.1;
      const o = p.root, k = ramp(t, 0, A.beats.grab + 0.2), px = o.position.x, pz = o.position.z;
      o.position.set(A.dog.x + (dogX - A.dog.x) * k, 0, A.dog.z + (dogZ - A.dog.z) * k);
      const facing = Math.atan2(body.position.x - o.position.x, body.position.z - o.position.z);
      o.rotation.y += shortestAngleDelta(o.rotation.y, facing) * Math.min(1, dt * 10);
      o.visible = true;
      const pace = k < 1 && dt > 0 ? Math.hypot(o.position.x - px, o.position.z - pz) / dt : 0;
      p.update(dt, { speed: pace, mode: k < 1 ? 'run' : 'capture', y: 0, groundY: 0 });
    }

    if (hit(0.40) && A.beats.fell) {
      this.bus.emit('sfx', 'land');
      this.vfx?.dustPuff(body.position.x, 0, body.position.z, 12);
      this.shake = small ? 0.06 : 0.3;
    }
    if (hit(A.beats.grab)) {
      this.bus.emit('sfx', 'hitBody');
      this.vfx?.dustPuff(body.position.x, 0, body.position.z, 14);
      this.shake = small ? 0.08 : 0.45;
      this._haptic([30, 30, 60]);
      this.ui.showOfficerCallout?.('PAKRA GAYA! CHAL THANAY!', 'CHACHA RASHEED');
    }
    for (const at of [0.35, 0.6, 1.3]) if (hit(A.beats.grab + at)) this.bus.emit('sfx', 'bark');
    if (hit(A.beats.cuff)) { this.bus.emit('sfx', 'cuffs'); this._haptic(25); }
    if (hit(A.beats.grab + 0.3) && this.state === STATE.RUN) this.ui.setCinematic(true);
    this._updateArrestCuffs(act.cuffed, hit(A.beats.cuff));

    this.mob.gather(dt, t, ramp(t, 0, Math.max(0.8, A.beats.grab)), spot,   // round before the camera comes in
      body.position, r.lineX);
    const siren = ramp(t, A.beats.grab, A.beats.grab + 0.4);
    this._arrestLight.intensity = 2.8 * siren;
    this._arrestLight.color.setHex(Math.sin(t * 14) > 0 ? 0xff2a4b : 0x2563eb);
    this._arrestLight.position.set(spot.stopX - fx * 1.2, 2.15 + hillY(spot.stopZ), spot.stopZ - fz * 1.2);
  }

  _placePursuer(dt, surge) {
    const p = this.pursuer;
    const w = this.warden;
    if (this.state !== STATE.RUN) return;
    const r = this.runner;
    if (!r.alive && r.crashKind !== 'fall') return;   // _playArrest has them
    if (this.pieces.chasing || r.deck > 0.3) {   // he is on his bike up ahead, or they are left down in the street
      if (p) p.root.visible = false;
      if (w && !this.pieces.chasing) w.root.visible = false;
      this.pursuerBack = 11;
      return;
    }
    const wWasVis = w ? w.root.visible : false;
    const pWasVis = p ? p.root.visible : false;
    const inOpening = (this.openingT || 0) > 0, heistT = HEIST.end - (this.openingT || 0);
    if (inOpening && heistT < HEIST.cut) {
      const cop = heistCop(heistT), thief = this.courier.root.position;
      const face = (o, idle, k) => {
        const aimYaw = Math.atan2(thief.x - o.position.x, thief.z - o.position.z);
        o.rotation.y = idle + shortestAngleDelta(idle, aimYaw) * k;
      };
      if (w) {
        face(w.root, -1.1, cop.look);
        w.update(dt, { speed: 0, mode: 'idle', plant: true, pose: cop.pose, y: 0, groundY: 0 });
      }
      if (p) {
        face(p.root, -0.7, cop.look);
        p.update(dt, { speed: 0, mode: cop.alert ? 'alert' : 'idle', y: 0, groundY: 0 });
      }
      return;
    }

    if (this.chaseHeat > 0) this.chaseHeat = Math.max(0, this.chaseHeat - dt);
    const inIntro = (this.openingT || 0) > 0 || this.runner.time < 2.2;
    const stumbling = r.stumbleT > 0;
    const hot = this.chaseHeat > 0 || stumbling;
    const flying = this.power.jetpack && r.alive;
    const wantBack = flying ? 3.6 + FAR : inOpening ? ((this.openingT || 0) > 1.85 ? 2.15 : 2.45) : stumbling ? 2.5 : hot || inIntro ? 3.6 : 3.7 + 7.7 * Math.min(1, surge.gap / 8);   // out of sight behind the camera, so a phone keeps its view of the road, until he has all but caught up
    if (this.pursuerBack == null) this.pursuerBack = 2.15;
    const rate = flying ? 1 : stumbling ? 7.5 : (hot || inIntro ? 4.4 : 1.6);
    this.pursuerBack += (wantBack - this.pursuerBack) * (1 - Math.exp(-dt * rate));
    const back = this.pursuerBack;
    const onScreen = back < 9.2;
    if (w) w.root.visible = onScreen;
    if (p) p.root.visible = onScreen;
    if (!onScreen) return;

    const wantDist = r.z - back;
    const pt = trailAt(this.chaseTrail, wantDist);
    const hNow = HEADINGS[r.heading & 3];
    const cx = pt ? pt.x : (r.worldX - hNow.fx * back);
    const cz = pt ? pt.z : (r.worldZ - hNow.fz * back);
    const cyaw = pt ? pt.yaw : hNow.yaw;
    const clx = Math.cos(cyaw), clz = -Math.sin(cyaw);

    if (w && !wWasVis) {
      w.root.position.set(cx, 0, cz);
      w.root.rotation.y = cyaw;
    }
    if (p && !pWasVis) {
      p.root.position.set(cx - clx * 0.82 + Math.sin(cyaw) * 0.48, 0, cz - clz * 0.82 + Math.cos(cyaw) * 0.48);
      p.root.rotation.y = cyaw;
    }

    // He has to get up to speed like anyone else
    const burst = inOpening ? 1.5 + (heistT - HEIST.cut) * 11 : Infinity;
    // Speed-clamped chase move helper prevents ice-skating/teleporting when launching out of spot alert
    const moveClamped = (obj, tx, tz, maxSpd, gain = 7.8) => {
      const dx = tx - obj.position.x;
      const dz = tz - obj.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.0001) return 0;
      const step = Math.min(dist, Math.min(dist * Math.min(1, dt * gain), Math.min(maxSpd, burst) * dt));
      obj.position.x += (dx / dist) * step;
      obj.position.z += (dz / dist) * step;
      obj.position.y = 0;
      return dt > 0.0001 ? step / dt : 0;
    };
    // Once the run is on they are set down an exact distance back along the runner's own path. Chasing a moving
    // target made that distance depend on frame time, and on a phone they shook and blinked in and out.
    const follow = (o, ahead, side) => {
      const q = easyAt(this.chaseTrail, wantDist + ahead), on = easyAt(this.chaseTrail, wantDist + ahead + 1.2);
      const x = (q ? q.x : cx + Math.sin(cyaw) * ahead) + clx * side, z = (q ? q.z : cz + Math.cos(cyaw) * ahead) + clz * side;
      // What is left of the distance from where the opening put them
      const off = this._handOver ? { x: o.root.position.x - x, z: o.root.position.z - z } : o._off || { x: 0, z: 0 }, k = Math.exp(-3 * dt);
      o._off = { x: off.x * k, z: off.z * k };
      const by = this._pass(wantDist + ahead, x + o._off.x);
      o._hop = Math.max(q?.y || 0, by.up);
      o._duck = by.duck;
      o.root.position.set(by.x, o._hop, z + o._off.z);
      return q && on ? Math.max(-1, Math.min(1, ((on.x - q.x) * clx + (on.z - q.z) * clz) * 0.7)) : 0;
    };

    if (w) {
      {
        // While the runner reels, his hand comes within inches of the collar
        const grabbing = this._trip ? Math.sin(Math.min(1, this._trip.t / TRIP_TIME) * Math.PI) : 0;
        if (grabbing) (this.courier.getHeadWorldPos?.(this._collar ||= new THREE.Vector3()) ?? this._collar.copy(this.courier.root.position).setY(1.6)).y -= 0.2;
        const wOffX = inOpening ? -clx * 0.42 : 0;
        const tx = cx + wOffX, tz = cz;
        const rSpd = r.effSpeed || r.speed || 10;
        const ran = inOpening ? moveClamped(w.root, tx, tz, Math.max(11, rSpd * 1.18), 13) : 0;
        const path = inOpening ? 0 : follow(w, 0, 0);
        const wdx = tx - w.root.position.x;
        const wdz = tz - w.root.position.z;
        const wWantYaw = (inOpening && Math.hypot(wdx, wdz) > 0.55) ? Math.atan2(wdx, wdz) : cyaw;
        w.root.rotation.y += shortestAngleDelta(w.root.rotation.y, wWantYaw) * Math.min(1, dt * 10);
        const wLat = wdx * clx + wdz * clz;
        w.update(dt, {
          speed: inOpening ? ran : rSpd,
          mode: w._hop > 0.12 && !inOpening ? 'air' : 'run',
          pose: grabbing ? { lean: 0.16 * grabbing, L: { at: this._collar.toArray(), world: true, k: grabbing } } : w._duck ? { lean: 0.4 * w._duck, crouch: 0.55 * w._duck } : null,
          lean: inOpening ? Math.max(-1, Math.min(1, wLat * 0.35)) : path,
          y: w._hop || 0, groundY: 0
        });
      }
    }

    if (p) {
      {
        const pxTarget = cx - clx * 0.82 + Math.sin(cyaw) * 0.48;
        const pzTarget = cz - clz * 0.82 + Math.cos(cyaw) * 0.48;
        const rSpd = r.effSpeed || r.speed || 10;
        const ran = inOpening ? moveClamped(p.root, pxTarget, pzTarget, Math.max(11.6, rSpd * 1.22), 13) : 0;
        const path = inOpening ? 0 : follow(p, 0.48, -0.82);
        const pdx = pxTarget - p.root.position.x;
        const pdz = pzTarget - p.root.position.z;
        const pWantYaw = (inOpening && Math.hypot(pdx, pdz) > 0.55) ? Math.atan2(pdx, pdz) : cyaw;
        p.root.rotation.y += shortestAngleDelta(p.root.rotation.y, pWantYaw) * Math.min(1, dt * 9.5);
        const pLat = pdx * clx + pdz * clz;
        p.update(dt, {
          speed: inOpening ? ran : rSpd,
          mode: 'run',
          lean: inOpening ? Math.max(-1, Math.min(1, pLat * 0.35)) : path,
          y: p._hop || 0, groundY: 0
        });
      }
    }
    this._handOver = inOpening;
  }

  _updateArrestCuffs(show, snap = false) {
    if (!show || !this.courier || !this.warden || !this.warden.root?.visible) {
      if (this._arrestCuffs) this._arrestCuffs.visible = false;
      return;
    }
    if (!this._arrestCuffs) {
      const steel = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.94, roughness: 0.16, emissive: 0x334155, emissiveIntensity: 0.18 });
      const darkSteel = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.88, roughness: 0.28 });
      const g = new THREE.Group();
      const ringGeo = new THREE.TorusGeometry(0.058, 0.013, 10, 18);
      const ringA = new THREE.Mesh(ringGeo, steel);
      ringA.position.set(-0.072, 0, 0);
      ringA.rotation.y = Math.PI / 2;
      const ringB = new THREE.Mesh(ringGeo, steel);
      ringB.position.set(0.072, 0, 0);
      ringB.rotation.y = Math.PI / 2;
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.088, 8), darkSteel);
      chain.rotation.z = Math.PI / 2;
      const rivetGeo = new THREE.SphereGeometry(0.014, 8, 8);
      const rivetA = new THREE.Mesh(rivetGeo, darkSteel);
      rivetA.position.set(-0.072, 0.056, 0);
      const rivetB = new THREE.Mesh(rivetGeo, darkSteel);
      rivetB.position.set(0.072, 0.056, 0);
      g.add(ringA, ringB, chain, rivetA, rivetB);
      g.traverse((o) => { if (o.isMesh) { o.noOutline = true; o.castShadow = false; } });
      this.scene.add(g);
      this._arrestCuffs = g;
      this._tmpCuffA = new THREE.Vector3();
      this._tmpCuffB = new THREE.Vector3();
      this._tmpCuffMid = new THREE.Vector3();
      this._tmpCuffDir = new THREE.Vector3();
      this._tmpCuffAxis = new THREE.Vector3(1, 0, 0);
    }

    const a = this.courier.getHandWorldPos ? this.courier.getHandWorldPos('R', this._tmpCuffA) : this._tmpCuffA.copy(this.courier.root.position).add(new THREE.Vector3(0, 1.18, 0));
    const b = this.courier.getHandWorldPos ? this.courier.getHandWorldPos('L', this._tmpCuffB) : this._tmpCuffB.copy(this._tmpCuffA).setX(this._tmpCuffA.x + 0.1);
    this._tmpCuffMid.lerpVectors(a, b, 0.5);
    this._tmpCuffDir.subVectors(b, a);
    const len = this._tmpCuffDir.length();
    this._arrestCuffs.visible = true;
    this._arrestCuffs.position.copy(this._tmpCuffMid);
    if (len > 0.005) {
      this._tmpCuffDir.multiplyScalar(1 / len);
      this._arrestCuffs.quaternion.setFromUnitVectors(this._tmpCuffAxis, this._tmpCuffDir);
    }
    this._arrestCuffs.scale.setScalar(1.18);
    if (snap) {
      this.vfx?.powerBurst(this._tmpCuffMid.x, this._tmpCuffMid.y, this._tmpCuffMid.z, 0xe2e8f0);
    }
  }

  /**
   * Flanking patrol intercept: a Punjab Police warden sprints in diagonally from
   * a side street, corner, or intersection when Chacha calls to cut Rumi off!
   */
  _triggerFlankOfficer(reason, sideSign = null, customShout = null, block = null) {
    if (this.state !== STATE.RUN || !this.runner.alive) return;
    if (this.flankState && this.flankState.phase !== 'retire') return;
    if (!this.flankOfficer) return;
    if (pieceAt(this.runner.z) || pieceAt(this.runner.z + 80)) return;   // not in the middle of a set piece
    this._standOfficer();
    block ||= this._findBlock();
    if (!block) return;   // nowhere fair to stand: without a lane of his own he ran into the runner

    const side = sideSign || (Math.random() > 0.5 ? 1 : -1);
    const runner = this.runner;
    const spawnZ = block ? block.z : runner.z + 19.5;
    const heading = runner.heading;
    const originX = runner.segOriginX;
    const originZ = runner.segOriginZ;
    const zStart = runner.segZStart;
    const startLatX = side * 5.6;
    const targetLatX = block ? LANE_X[block.lane] : side * 1.45;

    let responseShout = customShout;
    const _pr = this._runnerPronouns();
    if (!responseShout) {
      const shouts = [
        `CHACHA: "ROK RAHA HOON! CUTTING ${_pr.obj} OFF!"`,
        `CHACHA: "I SEE ${_pr.obj}! BLOCKING THE STREET!"`,
        'SUB-INSPECTOR: "INTERCEPTING FROM THE SIDE ALLEY!"'
      ];
      responseShout = shouts[Math.floor(Math.random() * shouts.length)];
    }

    const startWp = localToWorld(originX, originZ, heading, spawnZ - zStart, startLatX);
    const aimWp = localToWorld(originX, originZ, heading, spawnZ + 2.8 - zStart, targetLatX);
    const initYaw = Math.atan2(aimWp.x - startWp.x, aimWp.z - startWp.z);

    this.flankState = {
      active: true,
      phase: 'intercept',
      block,
      side,
      interceptZ: spawnZ,
      curZ: spawnZ,
      latX: startLatX,
      targetLatX,
      progress: 0,
      pivotTimer: 0,
      pivotTargetYaw: HEADINGS[heading & 3].yaw,
      prevX: startWp.x,
      prevZ: startWp.z,
      curYaw: initYaw,
      curSpd: 6.2,
      heading,
      originX,
      originZ,
      zStart,
      responseShout,
      responseTimer: 0.9,
      passedShoutDone: false
    };

    if (block) {
      if (!this._blockMark) {
        this._blockMark = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 5), new THREE.MeshBasicMaterial({ color: 0xff2f2f, transparent: true, opacity: 0.4, depthWrite: false }));
        this._blockMark.rotation.order = 'YXZ';
        this.scene.add(this._blockMark);
      }
      block.stance = STANCES[(this._stanceN = (this._stanceN ?? 1) + (Math.random() < 0.7 ? 1 : 2)) % 2];
      const low = block.stance === 'low';
      this._blockArrow ??= this._buildBlockArrow();
      this._blockArrow.userData.turn = low ? 0 : Math.PI;
      this._blockArrow.children[0].material.color.set(low ? 0x7dff5a : 0x3fe0ff);
      this._blockMark.material.color.set(low ? 0x3fb52a : 0x1593c4);
      const m = localToWorld(originX, originZ, heading, block.z - 2 - zStart, targetLatX);
      this._blockMark.position.set(m.x, 0.03, m.z);
      this._blockMark.rotation.set(-Math.PI / 2, HEADINGS[heading & 3].yaw, 0);
      this._blockMark.visible = true;
    }
    this.bus.emit('sfx', 'whistle');
    this.flankOfficer.root.position.set(startWp.x, 0, startWp.z);
    this.flankOfficer.root.rotation.y = initYaw;
    this.flankOfficer.root.visible = true;
    this.flankOfficer.update(0.016, { speed: 6.2, mode: 'run', alertActive: true, y: 0, groundY: 0 });
  }

  /** Bobs over his head: up means jump, down means slide. */
  _buildBlockArrow() {
    const s = new THREE.Shape();
    for (const [i, [x, y]] of [[0, 0.5], [0.5, 0], [0.22, 0], [0.22, -0.45], [-0.22, -0.45], [-0.22, 0], [-0.5, 0]].entries()) s[i ? 'lineTo' : 'moveTo'](x, y);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3 });
    const g = new THREE.Group(), back = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x35091f }));
    back.scale.set(1.28, 1.28, 1); back.position.z = -0.12;
    g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff })), back);
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  /** Facing the runner, arms up and spread across the lane. */
  _bracedArms(headingYaw) {
    const o = this.flankOfficer, bone = (n) => o._getBone?.(n);
    const lx = Math.cos(o.root.rotation.y), lz = -Math.sin(o.root.rotation.y);
    o.root.updateMatrixWorld(true);
    for (const [S, k] of [['Left', 1], ['Right', -1]]) {
      const arm = bone(`${S}Arm`), fore = bone(`${S}ForeArm`), hand = bone(`${S}Hand`);
      if (!arm || !fore || !hand) return;
      const dir = new THREE.Vector3(lx * k, 0.55, lz * k).normalize();
      LAHORE_CROWD.aim(arm, fore, dir, 1);
      LAHORE_CROWD.aim(fore, hand, dir, 1);
    }
  }

  /** The runner has reached the officer's line. */
  _meetRoadBlock(fs, at) {
    const r = this.runner, p = this.power, { lane, out, stance } = fs.block;
    fs.block = null;
    fs.passedShoutDone = true;
    this._blockMark.visible = this._blockArrow.visible = false;
    const how = meetOfficer({
      stance, inLane: Math.abs(r.x - LANE_X[lane]) < 0.95, sliding: r.sliding, y: r.y,
      smashing: p.boost || p.rickshaw || p.cycle, flying: p.jetpack, safe: r.invulnT > 0
    });
    // Body to body: he reels off to the other side instead of standing in the runner
    if (Math.abs(r.x - LANE_X[lane]) < 0.95) fs.shove = Math.sign(LANE_X[lane] - LANE_X[out]);
    if (how === 'caught') { r.hitOfficer(out); return; }
    if (!how) return;
    this._scoreBlock(how);
    if (how === 'dodge') { this.bus.emit('sfx', 'whistle'); return; }
    fs.phase = 'beaten';
    fs.how = how;
    fs.t = 0;
    fs.fwd = 0;
    // Thrown to the side the runner did not take
    fs.towards = Math.sign(r.x - LANE_X[lane]) || (LANE_X[out] > LANE_X[lane] ? 1 : -1);
    this._thump(at.x, at.z, how === 'smash' ? 'hitBody' : 'bonk');
    this.vfx?.powerBurst(at.x, 1.1, at.z, 0xffd23f);
    if (how === 'jump') {
      r.vy = Math.max(r.vy, 11);   // sprung off his back
      this.runCoins += 15;
      const off = this.flankOfficer.getHeadWorldPos(new THREE.Vector3());
      off.y += 0.12;
      this._grabLoot(this._cap ??= buildGoody('cap'), off, 'R', 0.46);
      this.flankOfficer.setCap?.(false);
    }
  }

  /** They left his lane at the last moment: he throws himself after them. */
  _launchDive(fs) {
    const r = this.runner, speed = r.effSpeed || r.speed, gap = fs.curZ - r.z, lane = fs.block.lane;
    Object.assign(fs, { phase: 'beaten', how: 'late', t: 0, fwd: 0, beat: 0, low: fs.block.stance === 'low', towards: Math.sign(r.targetLane - lane),
      gap, over: Math.max(0, 0.2 * speed - gap), block: null, passedShoutDone: true });   // very late: he is still in the air as they pass
    this._blockMark.visible = this._blockArrow.visible = false;
  }

  _thump(x, z, sfx) {
    this.shake = Math.max(this.shake, this.profile.settings.reducedShake ? 0.05 : 0.2);
    this._haptic([18, 30, 24]);
    this.bus.emit('sfx', sfx);
    this.vfx?.dustPuff(x, 0, z, 12);
  }

  _scoreBlock(how) {
    this.runBlocks++;
    this.runMoves[how]++;
    const [word, bonus] = { slide: ['THROUGH HIS LEGS!', 300], jump: ['CAP STOLEN!', 300], late: ['OLÉ! HE MISSED!', 200], smash: ['BOWLED HIM OVER!', 200], dodge: ['ROAD BLOCK BEATEN!', 100] }[how];
    this.accumScore += bonus * this.runMultiplier;
    this.chaser.push(CONFIG.chaser.blockPush);
    this.ui.arcadePop?.(`${word} +${(bonus * this.runMultiplier).toLocaleString()}`, 'combo');
  }

  /** Head over heels, or flat on his face: the officer after a good move. */
  _updateBeaten(fs, dt) {
    const o = this.flankOfficer, r = this.runner, late = fs.how === 'late', was = fs.t;
    if (late) {
      fs.beat += dt;
      // Tied to the runner's own distance until he lands, so the two always meet, whatever the speed or slow motion
      const k = 1 - (fs.curZ - r.z + fs.over) / (fs.gap + fs.over);
      fs.t = was < DIVE && r.alive ? Math.max(was, Math.min(DIVE, DIVE * k)) : was + dt;
      if (!fs.scored && r.alive && r.z >= fs.curZ) { fs.scored = true; this._scoreBlock('late'); }
    } else fs.t += dt;
    const f = officerFall(fs.how, fs.t);
    fs.fwd += f.carry * (r.effSpeed || r.speed) * dt;
    const face = HEADINGS[fs.heading & 3].yaw + Math.PI - (f.turn || 0) * fs.towards;
    const at = localToWorld(fs.originX, fs.originZ, fs.heading, fs.curZ + fs.fwd - fs.zStart, fs.latX + f.side * fs.towards);
    // Turned about his middle, so the feet go round it
    const reach = 0.8 * Math.sin(f.pitch);
    o.root.rotation.set(f.pitch, face, 0, 'YXZ');
    o.root.position.set(at.x - Math.sin(face) * reach, f.up - 0.8 * Math.cos(f.pitch), at.z - Math.cos(face) * reach);
    if (late && was < DIVE && fs.t >= DIVE) this._thump(at.x, at.z, 'bonk');
    const arms = late ? { crouch: fs.low ? 0.75 * Math.max(0, 1 - fs.t / 0.15) : 0, L: { at: [0.2, 1.75, 0.45], k: 1 }, R: { at: [-0.2, 1.75, 0.45], k: 1 } } : { L: { at: [0.62, 1.35, 0.1], k: 1 }, R: { at: [-0.62, 1.35, 0.1], k: 1 } };
    o.update(dt, { speed: 0, mode: 'idle', y: 0, groundY: 0, pose: { ...arms, sit: f.sit, legL: [-0.35, 0.5, 0.25], legR: [0.3, 0.6, -0.25] } });
    if (fs.t > 0.2 && fs.t < 0.9 && fs.how !== 'smash' && !late && Math.random() < dt * 24) this.vfx?.dustPuff(at.x, 0, at.z, 3);
    if (fs.t < FALL_TIME) return;
    this._dropBlock();
  }

  /** The officer in the road, his mark and his arrow are done with. */
  _dropBlock() {
    if (!this.flankState) return;
    this._standOfficer();
    this.flankOfficer.root.visible = false;
    for (const o of [this._blockMark, this._blockArrow]) if (o) o.visible = false;
    this.flankState = null;
  }

  /** A spot clear of what stands in the road and of every car still driving down to it. */
  _findBlock() {
    const { track, runner } = this, j = track.junction;
    const block = findBlock((a, b) => [...track.crossings(a, b), ...track.activeTrams.filter((c) => c.minZ - 3 <= b && c.z + 3 >= a)], runner.z, runner.targetLane);
    return block && j && block.z > j.z0 - 30 && block.z < j.z0 + 70 ? null : block;   // a swipe there is a turn, not a dodge
  }

  _standOfficer() {
    this.flankOfficer?.root.rotation.set(0, 0, 0, 'YXZ');
    this.flankOfficer?.setCap?.(true);
  }

  /** An officer is a threat on the road ahead and there is a kite to throw at him. */
  get _canTrap() { return !!this.flankState?.block && this.power.patang > 0 && !this.power.jetpack && !this.power.boost && this.flankState.block.z - this.runner.z > 3; }

  /** Kite Trap: the string takes the officer, a giant patang takes him off over the rooftops. */
  _throwKite() {
    const fs = this.flankState, r = this.runner;
    if (!this.profile.taught.cutKite) { this.profile.taught.cutKite = true; this._kiteNews = true; r.invulnT = Math.max(r.invulnT, 1.5); }
    this.power.patang--;
    this.runTraps++;
    this.runBlocks++;
    this.runCoins += 25;
    const v = r.effSpeed || r.speed, ahead = fs.curZ - r.z;
    fs.from = { ahead, side: fs.latX, out: Math.sign(fs.latX) || fs.side, v, low: fs.block.stance === 'low' };
    fs.block = null;
    fs.passedShoutDone = true;
    fs.phase = 'kite';
    fs.t = Math.max(0, TRAP.hit - Math.max(0, ahead - 2.5) / v);   // thrown from close by, it lands before the runner does
    fs.hd = r.heading;
    fs.fix = new THREE.Vector3();
    this._blockMark.visible = this._blockArrow.visible = false;
    this._kiteTrap ??= new KiteTrap(this.scene);
    this.bus.emit('sfx', 'rustle');
    this._haptic([16, 30, 40]);
    return true;
  }

  /** A kite cut loose in a rooftop fight comes down over the road, and whoever catches it keeps it. */
  _sendKite() {
    if (this._kiteFall) return this.power.grant('patang');   // one is on its way already
    this._cutKite ??= buildPatang(0.55, 'rani');
    if (!this._cutString) {   // the kite may already exist without one, from a catch off the street
      this._cutString = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.6, 5).translate(0, -1.6, 0), new THREE.MeshBasicMaterial({ color: 0xffe27a }));
      this._cutKite.add(this._cutString);
    }
    this._dropLoot();   // it may still be in his hand
    this._cutString.visible = true;
    this._cutKite.scale.setScalar(1);
    this.scene.add(this._cutKite);
    this._kiteFall = { t: 0 };
    this.bus.emit('sfx', 'rustle');
  }

  _updateKiteFall(dt) {
    const f = this._kiteFall, r = this.runner;
    if (!f) return;
    if (!r.alive) return this._endKiteFall();
    f.t += dt;
    const { ahead, side, up, tilt } = cutKiteFall(f.t);
    this._cutKite.position.copy(this.pieces._at(ahead, r.x + side, r.y + up));
    this._cutKite.rotation.set(0.35, this.runnerVisualYaw + Math.PI, tilt);
    if (f.t < KITE_FALL) return;
    this._endKiteFall();
    this.power.grant('patang');
    this._holdKite(this._cutKite.position);
    this.ui.arcadePop?.('KITE CAUGHT!', 'combo');
  }

  _endKiteFall() {
    if (this._kiteFall) this._cutKite.removeFromParent();
    this._kiteFall = null;
  }

  /** Wherever a kite came from, he is seen to take it and put it in his bag. */
  _holdKite(from) {
    const r = this.runner;
    if (this._kiteFall) return;
    this._cutKite ??= buildPatang(0.55, 'rani');
    if (this._cutString) this._cutString.visible = false;
    this._grabLoot(this._cutKite, (from || new THREE.Vector3(r.worldX, r.y + 1, r.worldZ + 0.6)).clone(), 'R', 0.8);
  }

  /** @param {THREE.Object3D} obj @param {THREE.Vector3} from where it was taken @param {'L'|'R'} hand */
  _grabLoot(obj, from, hand, size = 1) {
    this._dropLoot();
    obj.visible = true;
    obj.position.copy(from);
    obj.rotation.set(0, 0, 0);
    this.scene.add(obj);
    this._loot = { obj, from, hand, size, t: 0 };
  }

  /** The arm that did it: down to the goods, up in the air with them, then over the shoulder into the bag. */
  _lootPose(r) {
    const l = this._loot;
    if (!l || r.sliding || this.power.jetpack || this.power.rickshaw || this.power.cycle) return null;
    const s = l.hand === 'L' ? 1 : -1, h = lootHand(l.t, s), look = h.lift * (1 - h.tuck);
    return { [l.hand]: { at: h.at, k: h.k }, chest: [0.16 * (h.k - h.lift), s * 0.22 * h.k * (1 - h.tuck), 0], head: [-0.22 * look, s * 0.35 * h.k * (1 - h.tuck), 0] };
  }

  /** What he took stays in the hand that took it until it is in the bag. */
  _updateLoot(dt) {
    const l = this._loot;
    if (!l) return;
    l.t += dt;
    if (l.t > LOOT.end || !this.courier.getHandWorldPos) return this._dropLoot();
    const h = lootHand(l.t, l.hand === 'L' ? 1 : -1), p = this.courier.getHandWorldPos(l.hand, l.obj.position);
    p.y += 0.05 + 0.07 * h.lift * (1 - h.tuck);
    p.lerpVectors(l.from, p.clone(), 1 - (1 - Math.min(1, l.t / LOOT.take)) ** 2);
    // A turn in the air as it comes up, then it rocks with the wave
    l.obj.rotation.set(0.25 * h.lift, Math.PI * 2 * h.lift + Math.PI, 0.3 * h.wave);
    l.obj.scale.setScalar(l.size * (1 - 0.75 * h.tuck));
  }

  _dropLoot() {
    this._loot?.obj.removeFromParent();
    this._loot = null;
  }

  _updateKiteTrap(fs, dt) {
    const r = this.runner, o = this.flankOfficer, was = fs.t, yaw = HEADINGS[r.heading & 3].yaw;
    // He goes up only where the sky is clear, and is pulled low to pass under a gate
    fs.clock = (fs.clock ?? fs.t) + dt;
    const manZ = r.z + (fs.ahead ?? 8), gate = this.track.gateBetween(manZ - 7, manZ + 40), away = fs.t - TRAP.away;
    fs.t = away < 0 ? Math.min(fs.t + dt, gate < Infinity ? TRAP.away - 0.001 : Infinity) : fs.t + dt;
    fs.duck = (fs.duck || 0) + ((away < 0 && gate < manZ + 17 ? 1 : 0) - (fs.duck || 0)) * (1 - Math.exp(-7 * dt));
    const sky = { clock: fs.clock, duck: fs.duck };
    const caught = fs.t >= TRAP.hit, since = Math.max(0, fs.t - TRAP.hit), grip = Math.min(1, since / 0.22);
    if (!caught) fs.from.ahead = fs.curZ - r.z;   // he stands his ground until the string has him
    const hit = (at) => was < at && fs.t >= at, p = trapPath(fs.t, fs.from, sky);
    fs.ahead = p.ahead;
    const here = (ahead, side, up) => { const w = localToWorld(r.segOriginX, r.segOriginZ, r.heading, r.z + ahead - r.segZStart, side); return new THREE.Vector3(w.x, up, w.z); };
    // Round a corner he swings after the runner instead of jumping to the new street
    if (r.heading !== fs.hd) { fs.hd = r.heading; const now = here(p.ahead, p.side, 0); fs.fix.set(o.root.position.x - now.x, 0, o.root.position.z - now.z); }
    fs.fix.multiplyScalar(Math.exp(-4 * dt));
    const at = (...a) => here(...a).add(fs.fix), man = at(p.ahead, p.side, p.up);
    const face = yaw + Math.PI + Math.sin(since * 3.1) * 0.7;
    if (grip < 1) {
      const crouch = fs.from.low ? 1 - grip : 0, arms = { L: { at: [0.62, 0.62, 0.42], k: crouch }, R: { at: [-0.62, 0.62, 0.42], k: crouch } };
      o.update(dt, { speed: 0, mode: 'idle', y: 0, groundY: 0, pose: { crouch: 0.75 * crouch, chest: [0.55 * crouch, 0, 0], head: [-0.4 * crouch, 0, 0], ...arms } });
    } else o.update(dt, { speed: 9, mode: 'run', lean: Math.sin((since - 0.22) * 7) * 1.2, y: p.up, groundY: 0 });
    o.root.position.copy(man);
    o.root.rotation.y += shortestAngleDelta(o.root.rotation.y, face) * Math.min(1, dt * 14);
    o.root.visible = true;
    if (!caught && !fs.from.low) this._bracedArms(yaw);
    if (caught) {
      // Both arms up, clinging to the string
      o.root.updateMatrixWorld(true);
      for (const [S, k] of [['Left', 1], ['Right', -1]]) {
        const [arm, fore, hand] = ['Arm', 'ForeArm', 'Hand'].map((n) => o._getBone?.(S + n));
        if (!arm || !fore || !hand) break;
        const wave = Math.sin(fs.t * 13 + k) * 0.3, x = Math.cos(o.root.rotation.y) * k, z = -Math.sin(o.root.rotation.y) * k;
        LAHORE_CROWD.aim(arm, fore, new THREE.Vector3(x * (0.5 + wave), 1, z * (0.5 + wave)).normalize(), fs.from.low ? grip : 1);
        LAHORE_CROWD.aim(fore, hand, new THREE.Vector3(-x * 0.35, 1, -z * 0.35).normalize(), fs.from.low ? grip : 1);
      }
    }
    const hand = here(0.3, r.x + 0.35, r.y + 1.3);
    this._kiteTrap.update(fs.t, yaw, hand, man, at, sky);
    if (hit(TRAP.hit)) {
      const pts = Math.round(500 * this._multiplier);
      this.accumScore += pts;
      this.chaser.push(20);
      this.vfx?.powerBurst(man.x, 1.2, man.z, 0xe11d74);
      this.shake = this.profile.settings.reducedShake ? 0.08 : 0.3;
      this.bus.emit('sfx', 'whistle');
      this.ui.arcadePop?.(`KITE TRAP! +${pts.toLocaleString()}`, 'combo');
      this.ui.showOfficerCallout?.('OYE! OYE! NEECHAY UTARO MUJHE!!', 'CHACHA');
    }
    if (hit(TRAP.lift)) this.bus.emit('sfx', 'pb');
    if (this._kiteNews && hit(TRAP.away)) { this._kiteNews = false; this.ui.tip('patang', 'WANT ANOTHER KITE?', 'Look for a pink one on the road, spell the word at the top, or cut 12 on Basant.'); }
    if (caught && Math.floor(fs.t * 9) !== Math.floor(was * 9)) this.vfx?.coinBurst(man.x, man.y + 0.4, man.z);
    if (fs.t < TRAP.end) return;
    this._kiteTrap.hide();
    o.root.visible = false;
    o.root.position.y = 0;
    this.flankState = null;
  }

  /** Say what to do the first times it matters, and stop once it has been done. */
  _teach(active) {
    const taught = this.profile.taught, r = this.runner;
    if (active && this._canTrap) {
      const how = matchMedia('(pointer: coarse)').matches ? 'TAP THE KITE BUTTON' : 'PRESS E OR CLICK THE KITE';
      this.ui.setHint(taught.cutKite ? how : `CHACHA AHEAD!\n${how}\nYOUR KITE CARRIES HIM OFF`);
      return;
    }
    if (!active || (taught.jump && taught.slide && taught.lane)) { this.ui.setHint(null); return; }
    const ahead = this.track.crossings(r.z + 3, r.z + 9 + r.speed * 0.9).filter((c) => c.lane === r.targetLane).sort((a, b) => a.z - b.z)[0];
    const need = !ahead ? null : ahead.kind === 'over' ? 'slide' : ahead.kind === 'low' || ahead.kind === 'gap' ? 'jump' : 'lane';
    const touch = matchMedia('(pointer: coarse)').matches;
    if (need === 'lane' && !taught.lane) this._laneLesson ??= r.stats.laneChanges;
    else if (this._laneLesson != null) { if (r.stats.laneChanges > this._laneLesson) taught.lane = true; this._laneLesson = null; }
    this.ui.setHint(!need || taught[need] ? null : {
      jump: touch ? 'SWIPE UP TO JUMP' : 'PRESS ↑ TO JUMP',
      slide: touch ? 'SWIPE DOWN TO SLIDE' : 'PRESS ↓ TO SLIDE',
      lane: touch ? 'SWIPE LEFT OR RIGHT' : 'PRESS ← OR → TO CHANGE LANE'
    }[need]);
  }

  _updateFlankOfficer(dt) {
    if (!this.flankState || !this.flankState.active || !this.flankOfficer) {
      if (this.flankOfficer) this.flankOfficer.root.visible = false;
      if (this._blockMark) this._blockMark.visible = this._blockArrow.visible = false;
      return;
    }

    const fs = this.flankState;
    if (this._blockMark?.visible) this._blockMark.material.opacity = 0.28 + 0.22 * Math.sin(this.runner.time * 14);
    const r = this.runner;
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));

    // Delayed radio confirmation
    if (fs.responseTimer > 0) {
      fs.responseTimer -= dt;
      if (fs.responseTimer <= 0 && fs.responseShout) {
        this.ui.showOfficerCallout?.(fs.responseShout, 'CHACHA');
        fs.responseShout = null;
      }
    }

    // Two officers never share one spot: this one gives way to Chacha, to his own side
    const w = this.warden?.root;
    const giveWay = (x, z, yaw) => {
      if (!w?.visible) return [x, z];
      const lx = Math.cos(yaw), lz = -Math.sin(yaw), dx = x - w.position.x, dz = z - w.position.z;
      const across = dx * lx + dz * lz, along = Math.abs(dx * lz - dz * lx), side = Math.sign(across) || fs.side;
      const push = Math.max(0, 1.25 - Math.abs(across)) * Math.max(0, 1 - Math.max(0, along - 0.6) / 1.6);
      return [x + lx * side * push, z + lz * side * push];
    };
    const steerAndAnimate = (wx, wz, fallbackYaw, alertActive) => {
      const dx = wx - fs.prevX;
      const dz = wz - fs.prevZ;
      const actualSpd = Math.hypot(dx, dz) / safeDt;
      const smoothedSpd = fs.curSpd + (actualSpd - fs.curSpd) * Math.min(1, safeDt * 12);
      fs.curSpd = smoothedSpd;
      const wantYaw = actualSpd > 0.35 ? Math.atan2(dx, dz) : fallbackYaw;
      const yawDelta = shortestAngleDelta(fs.curYaw, wantYaw);
      fs.curYaw += yawDelta * Math.min(1, safeDt * 11);
      const lean = THREE.MathUtils.clamp(yawDelta * 1.4, -0.55, 0.55);

      this.flankOfficer.root.position.set(wx, 0, wz);
      this.flankOfficer.root.rotation.y = fs.curYaw;
      this.flankOfficer.root.visible = true;
      const animMode = smoothedSpd > 3.1 ? 'run' : (smoothedSpd > 0.65 ? 'walk' : 'alert');
      this.flankOfficer.update(safeDt, {
        speed: smoothedSpd,
        mode: animMode,
        lean,
        alertActive,
        y: 0,
        groundY: 0
      });
      fs.prevX = wx;
      fs.prevZ = wz;
    };

    if (fs.phase === 'kite') { this._updateKiteTrap(fs, safeDt); return; }
    if (fs.phase === 'beaten') { this._updateBeaten(fs, safeDt); return; }
    if (fs.phase === 'intercept') {
      // True diagonal sprint: moves steadily forward along the street AND smoothly inward off the curb
      fs.progress = Math.min(1, fs.progress + safeDt * 1.15);
      const easeLat = 1 - Math.pow(1 - fs.progress, 2);
      fs.latX = (fs.side * 5.6) + (fs.targetLatX - fs.side * 5.6) * easeLat;
      const fwdCarry = fs.block ? 0 : 3.6 + 2.4 * fs.progress;
      fs.curZ += fwdCarry * safeDt;

      const wp = localToWorld(fs.originX, fs.originZ, fs.heading, fs.curZ - fs.zStart, fs.latX);
      const hYaw = HEADINGS[fs.heading & 3].yaw;
      steerAndAnimate(wp.x, wp.z, fs.block ? hYaw + Math.PI : hYaw, true);

      if (fs.block) {
        const low = fs.block.stance === 'low';
        if (fs.progress >= 0.85) {
          if (low) {
            this.flankOfficer.update(0.0001, { speed: 0, mode: 'idle', y: 0, groundY: 0, pose: { crouch: 0.75, chest: [0.55, 0, 0], head: [-0.4, 0, 0], L: { at: [0.62, 0.62, 0.42], k: 1 }, R: { at: [-0.62, 0.62, 0.42], k: 1 } } });
          } else this._bracedArms(hYaw);
        }
        const arrow = this._blockArrow, bob = Math.sin(r.time * 11) * 0.14;
        arrow.visible = !this.power.jetpack;
        arrow.position.set(wp.x, (low ? 2.15 : 2.75) + bob, wp.z);
        arrow.rotation.set(0, hYaw + Math.PI, arrow.userData.turn);
        // Where they were when they last left his lane
        if (Math.abs(r.targetLane - fs.block.lane) > 0) fs.dodgedAt ??= fs.curZ - r.z; else fs.dodgedAt = undefined;
      }
      if (fs.block && fs.progress >= 0.85 && r.alive && r.y < 3 && !this.power.jetpack && !this.power.boost && !this.power.rickshaw && !this.power.cycle
        && divesNow(fs.dodgedAt, fs.curZ - r.z, r.effSpeed || r.speed)) { this._launchDive(fs); return; }
      // Before the turn below, or a fast frame could skip the meeting and he ran through them
      if (fs.block && r.z >= fs.curZ - 0.9) { this._meetRoadBlock(fs, wp); if (fs.phase === 'beaten') return; }

      // When runner closes on the intercept line, plant & pivot into chase with a dust skid
      if (r.z >= fs.curZ - 0.9) {
        fs.phase = 'pivot';
        fs.pivotTimer = PIVOT;
        fs.pivotTargetYaw = hYaw;
        if (!fs.passedShoutDone) {
          fs.passedShoutDone = true;
          const _pr = this._runnerPronouns();
          if (!fs.block) this.ui.showOfficerCallout?.(`CHACHA: "OYE ${_pr.subj} DIPPED PAST US! SPRINTING AFTER ${_pr.obj}!"`, 'CHACHA');
          this.vfx?.dustPuff(wp.x, 0, wp.z, 9);
          this.vfx?.powerBurst(wp.x, 1.0, wp.z, 0xfacc15);
        }
      }
    } else if (fs.phase === 'pivot') {
      // Crisp plant-and-turn so the officer swings smoothly onto the runner's heading before accelerating
      fs.pivotTimer -= safeDt;
      const pivotK = 1 - Math.max(0, fs.pivotTimer / PIVOT);
      // Off the way the runner went, faster the further round he has turned
      const forwardPush = 7.2 * pivotK * pivotK;
      const aside = (fs.shove || 0) * 2.8 / PIVOT * (1 - pivotK);   // 1.4 m by the end of the turn
      const moveX = (Math.sin(fs.pivotTargetYaw) * forwardPush + Math.cos(fs.pivotTargetYaw) * aside) * safeDt;
      const moveZ = (Math.cos(fs.pivotTargetYaw) * forwardPush - Math.sin(fs.pivotTargetYaw) * aside) * safeDt;
      const [nx, nz] = giveWay(fs.prevX + moveX, fs.prevZ + moveZ, fs.pivotTargetYaw);

      const yawDelta = shortestAngleDelta(fs.curYaw, fs.pivotTargetYaw);
      fs.curYaw += yawDelta * Math.min(1, safeDt * 11);
      const actualSpd = Math.hypot(moveX, moveZ) / safeDt;
      fs.curSpd = actualSpd;
      fs.prevX = nx;
      fs.prevZ = nz;

      this.flankOfficer.root.position.set(nx, 0, nz);
      this.flankOfficer.root.rotation.y = fs.curYaw;
      this.flankOfficer.root.visible = true;
      this.flankOfficer.update(safeDt, {
        speed: actualSpd,
        mode: actualSpd > 2.8 ? 'run' : 'walk',
        lean: THREE.MathUtils.clamp(yawDelta * 1.6, -0.65, 0.65),
        alertActive: true,
        y: 0,
        groundY: 0
      });

      // Left behind for good: running back up through the camera to join Chacha looked broken
      if (r.worldZ - nz > 9 || !r.alive) {
        this.flankOfficer.root.visible = false;
        this.flankState = null;
      }
    }
  }

  _shakeCamera(dt) {
    if (this.shake > 0.001) {
      const s = this.shake * (this.profile.settings.reducedShake ? 0.25 : 1);
      // Layered sines instead of a random jump per frame: same energy, no flicker
      const st = performance.now() * 0.001;
      this.camera.position.set(
        (Math.sin(st * 61) + Math.sin(st * 37 + 1.3)) * 0.25 * s,
        (Math.sin(st * 53 + 0.7) + Math.sin(st * 41 + 2.1)) * 0.25 * s, 0
      );
      this.shake *= Math.pow(0.02, dt);
    } else if (this.camera.position.lengthSq() > 0) {
      this.camera.position.set(0, 0, 0);
    }
  }

  /** Aims the camera on the flat, then lifts and tips it with the road. */
  _camera(dt, idle = false) {
    const r = this.runner, onRoad = this.state !== STATE.HOME && this.state !== STATE.TUTORIAL;
    rollHills(onRoad ? r.z : 0, onRoad ? r.lineZ : 0, Math.min(1, Math.max(0, (r.z - (this._flatUntil ?? -999) - 20) / 140)));
    this.camera.position.set(0, 0, 0);
    this._aimCamera(dt, idle);
    const eye = this.camRig.position, look = this._camLook, up = hillY(eye.z);
    this.camera.position.y += up;
    // Only part of the way, so a climb looks like a climb
    this.camera.rotateX(0.55 * Math.atan2(hillY(look.z) - up, Math.hypot(look.x - eye.x, look.z - eye.z)));
  }

  /** Height to aim at so the top of the runner's head sits just under the logo. */
  _headBelowLogo(h) {
    const size = `${window.innerWidth}x${h}`;
    // Looked at again now and then: the notch margin and the fonts settle after the first frame
    if (this._logoFor !== size || this.frame % 30 === 0) {
      const box = document.getElementById('home-logo')?.getBoundingClientRect();
      if (box?.height) { this._logoFor = size; this._logoBottom = box.bottom; }
      else if (!this._logoBottom) return 1.30;   // another screen is up
    }
    const top = (characterMeta(this.profile.cosmetics.selected).targetHeight || 1.64) + 0.06, metre = h / 2 / 1.93;
    return Math.max(1.0, Math.min(1.8, top - (h / 2 - this._logoBottom - 6) / metre));
  }

  _aimCamera(dt, idle) {
    const c = CONFIG.camera;
    const r = this.runner;
    const z = idle ? 0 : r.z;
    const x = idle ? LANE_X[1] : r.x;
    const rig = this.camRig;
    const look = this._camLook || (this._camLook = new THREE.Vector3());
    if (idle && this.state === STATE.HOME) {
      // Subway Surfers-style close 3/4 hero showcase camera: Rumi stands big in the
      // foreground while the Lahore Railway Yard & painted Havelis sweep diagonally behind!
      const t = performance.now() * 0.001;
      // Low, long lens at chest height with the runner facing it
      const wantX = -0.9 + Math.sin(t * 0.4) * 0.35;
      const wantY = 0.62 + Math.cos(t * 0.5) * 0.04;
      const wantZ = -5.6;
      rig.position.x += (wantX - rig.position.x) * Math.min(1, dt * 4 + 0.15);
      rig.position.y += (wantY - rig.position.y) * Math.min(1, dt * 4 + 0.15);
      rig.position.z += (wantZ - rig.position.z) * Math.min(1, dt * 4 + 0.15);
      this.camera.position.set(0, 0, 0);
      // On wide screens the runner stands beside the logo column instead of behind it
      const h = window.innerHeight;
      const wide = window.innerWidth > h;
      look.set(wide ? 1.93 * 230 / (h / 2) : 0, wide ? 1.30 : this._headBelowLogo(h), 0);
      if (this.camera.fov !== 38) { this.camera.fov = 38; this.camera.updateProjectionMatrix(); }
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    const threat = idle ? 0 : (this.chaser?.state.threat || 0);
    if (!idle && (this.openingT || 0) > 0) {
      const shot = heistCamera(HEIST.end - this.openingT);
      this._camLat = r.x;
      this._camDist = c.offset.z;
      if (shot.eye) {
        rig.position.fromArray(shot.eye);
        look.fromArray(shot.look);
        if (this.camera.aspect < 0.85) rig.position.lerp(look, -0.38);   // step back so a phone sees everyone
      } else {
        // Faces the thief as he bolts, then swings close round him into the running view
        const e = shot.follow, lookE = ramp(e, 0.5, 1), theta = -0.36 - (Math.PI - 0.36) * (1 - (1 - e) ** 1.8);
        const rad = 4.3 + (c.offset.z - 4.3) * e - 1.7 * Math.sin(Math.PI * e);
        const tx = r.worldX + (this._heist?.x || 0), tz = r.worldZ + (this._heist?.z || 0);
        rig.position.set(tx + Math.sin(theta) * rad, 1.45 + (c.offset.y - 1.45) * e, tz + Math.cos(theta) * rad);
        // Leaves room in the frame for who is coming up behind
        look.set(tx - 0.55 * (1 - e) ** 2, 1.12 + 0.18 * lookE, tz + c.lookAhead * lookE);
      }
      this.camera.position.set(0, 0, 0);
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    if (!idle && !r.alive && this._arrest) {
      // Stays on the open street behind him: ahead is whatever he just ran into
      const A = this._arrest, act = arrestAt(this.outroT, A.beats), spot = this._arrestLayout;
      const back = 3.9 - 0.8 * act.push, e = act.camera;
      rig.position.set(
        spot.stopX - spot.fx * back - spot.fz * 0.9,
        1.62 - 0.16 * act.push,
        spot.stopZ - spot.fz * back + spot.fx * 0.9
      ).lerp(A.eye, 1 - e);
      look.set(spot.stopX, 1.02, spot.stopZ).lerp(A.look, 1 - e);
      this._shakeCamera(dt);
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    if (!idle && this.introT > 0) {
      this.introT = Math.max(0, this.introT - dt);
      const k = this.introT / 0.55;
      const ease = k * k;
      rig.position.z = z - (c.offset.z - ease * 3.2);
      rig.position.x = x * 0.55 - ease * 1.1;
      rig.position.y = c.offset.y - ease * 2.1;
      look.set(x * 0.3, 1.25, z + c.lookAhead * (1 - ease * 0.35));
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    const inJet = !idle && !!this.power?.jetpack;
    // Down from the carpet the camera comes with the runner, and only then goes back to its place
    const fly = this._flyCam = inJet ? 1 : idle ? 0 : Math.min(this._flyCam || 0, Math.max(0, Math.min(1, (r.y - r.deck) / 6)));
    const targetCamYaw = idle ? 0 : r.yaw;
    this.cameraYaw = (this.cameraYaw ?? 0) + shortestAngleDelta(this.cameraYaw ?? 0, targetCamYaw) * (1 - Math.exp(-16 * dt));
    const camFwdX = Math.sin(this.cameraYaw);
    const camFwdZ = Math.cos(this.cameraYaw);
    const camDist = Math.max(4.8, (inJet ? 7.2 : c.offset.z) + threat * 1.1);
    let wx = 0;
    let wz = 0;
    if (idle) {
      this._camLat = 0;
      this._camDist = camDist;
      rig.position.x += (-camFwdX * camDist - rig.position.x) * ease(16);
      rig.position.z += (-camFwdZ * camDist - rig.position.z) * ease(16);
    } else {
      // Locked to the runner along the road: easing that axis made the distance
      // depend on frame time, which read as judder. Only the sideways swing and
      // the pull-back at speed are eased.
      this._camLat = (this._camLat ?? 0) + (r.x - (this._camLat ?? 0)) * ease(13);
      const wantDist = camDist + (r.effSpeed || r.speed) / 16;
      this._camDist = (this._camDist ?? camDist) + (wantDist - (this._camDist ?? camDist)) * ease(3.5);
      const side = r.x - this._camLat;
      wx = r.worldX - camFwdZ * side;
      wz = r.worldZ + camFwdX * side;
      rig.position.x = wx - camFwdX * this._camDist;
      rig.position.z = wz - camFwdZ * this._camDist;
    }
    // The roofs carry the camera up with them; only what is on top of that is eased
    const deck = idle ? 0 : r.deck;
    rig.position.y += deck - (this._camDeck || 0);
    this._camDeck = deck;
    const targetY = THREE.MathUtils.lerp(deck + c.offset.y + (idle ? 0.6 : Math.min(1.4, (r.y - deck) * 0.45))
        + (idle ? 0 : Math.min(0.45, (r.speed - CONFIG.run.startSpeed) * 0.02)) + threat * 0.5, r.y + 1.85, fly);
    rig.position.y += (targetY - rig.position.y) * ease(inJet ? 11 : fly || rig.position.y - targetY > 1 ? 14 : 6);

    this._shakeCamera(dt);
    // A landing presses the camera down with the runner
    if (!idle) this.camera.position.y -= (this.squash || 0) * 0.10 * (this.profile.settings.reducedShake ? 0.25 : 1);
    // FOV kick: the frame widens as the run speeds up and pulses on Dash / Near-Miss.
    if (!idle) {
      if ((this._nearMissFovT || 0) > 0) this._nearMissFovT = Math.max(0, this._nearMissFovT - dt);
      const nearKick = (this._nearMissFovT || 0) > 0 ? (this._nearMissFovT / 0.24) * 2.6 : 0;
      const k = Math.max(0, Math.min(1, (r.speed - CONFIG.run.startSpeed) / (CONFIG.run.maxSpeed - CONFIG.run.startSpeed)));
      const want = this.baseFov + k * c.fovKick + (this.power?.boost ? c.fovBoostKick : 0) + nearKick;
      if (Math.abs(this.camera.fov - want) > 0.05) {
        this.camera.fov += (want - this.camera.fov) * ease(4);
        this.camera.updateProjectionMatrix();
      }
    }

    if (!idle) {
      const wantRoll = r.lean * (r.turning ? 0.1 : 0.042);
      this.camRoll = (this.camRoll || 0) + (wantRoll - (this.camRoll || 0)) * ease(8);
    } else {
      this.camRoll = 0;
    }
    const lookDist = THREE.MathUtils.lerp(c.lookAhead, 11.5, fly);
    look.set(
      wx + camFwdX * lookDist,
      THREE.MathUtils.lerp(1.3 + deck + (idle ? 0.35 : (r.y - deck) * 0.28), r.y + 0.35, fly),
      wz + camFwdZ * lookDist
    );
    this.camera.parent.updateMatrixWorld();
    this.camera.lookAt(look);
    if (!idle && this.camRoll) this.camera.rotation.z += this.camRoll;
  }

  /** Whoever falls back past the camera goes out of sight before the lens passes through them. */
  _clearLens() {
    const [eye, fwd, d] = this._lens ||= [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.camera.getWorldPosition(eye);
    this.camera.getWorldDirection(fwd);
    const near = (o, least = 1.5) => d.copy(o.getWorldPosition(d)).setY(d.y + 1).sub(eye).dot(fwd) < least;
    for (const c of [this.flankOfficer, this.warden, this.pursuer]) if (c?.root.visible && near(c.root)) c.root.visible = false;
    this.mob.clearLens((o) => near(o, this.runner.alive ? 1.5 : 2.3));
  }

  /** Frame-pacing governor: measures FPS and steps quality down once if needed. */
  _governor(dtRaw) {
    // A quarter-second gap is a hidden tab or a one-off stall, not frame rate;
    // counting it used to cost players their graphics after an app switch.
    if (dtRaw <= 0 || dtRaw > 0.25) return;
    this.frameTimes.push(dtRaw);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    const avg = this.frameTimes.length / this.frameTimes.reduce((a, b) => a + b, 0);

    if (this.profile.settings.showFps && this.frame % 10 === 0) {
      const mem = performance.memory ? ` heap ${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)}MB` : '';
      const p = this.track.poolStats;
      this.ui.setFps(
        `${avg.toFixed(0)} fps${mem}\nsegs ${this.track.segments.length} obs ${p.blocker.live + p.low.live + p.over.live + p.gap.live}\n` +
        `pool created ${p.blocker.created + p.low.created + p.over.created + p.gap.created + p.capsule.created}\n` +
        `q ${this.qualityName()} seed ${this.seed ?? '-'}`
      );
    }

    if (this.state === STATE.HOME && this._welcomed && !this._menuSlow && avg < 40) {   // behind the loading screen it is always slow
      this.lowFpsFor += dtRaw;
      if (this.lowFpsFor > CONFIG.perf.lowFpsSeconds) { this._menuSlow = true; this.lowFpsFor = 0; this._fitRatio(); }
      return;
    }
    // The opening does not count: a stutter while things settle is not the phone's pace
    if (this.profile.settings.quality !== 'auto' || this.state !== STATE.RUN || this._rateHeld || this.openingT > 0) { this.lowFpsFor = 0; return; }
    if (avg < CONFIG.perf.lowFpsThreshold) {
      this.lowFpsFor += dtRaw;
      if (this.lowFpsFor > CONFIG.perf.lowFpsSeconds) {
        this.lowFpsFor = 0;
        // The last step down gained nothing: the phone itself holds the rate (Low Power Mode is 30), so give the picture back
        if (performance.now() - this._droppedAt < 8000 && avg < this._fpsAtDrop * 1.08) {
          this._rateHeld = true;
          this._setLiveQuality(this._qualityBeforeDrop);
          return;
        }
        this._fpsAtDrop = avg;
        this._droppedAt = performance.now();
        this._qualityBeforeDrop = this.quality;
        const order = [CONFIG.quality.high, CONFIG.quality.medium, CONFIG.quality.low];
        const i = order.indexOf(this.quality);
        if (i === order.length - 1) {
          // Already on the lowest tier: draw fewer pixels. Dropping the post stack instead
          // rebuilt every material at once, a freeze of over a second mid-run.
          const least = matchMedia('(pointer: coarse)').matches ? 1.1 : 0.75;
          if (this.renderer.getPixelRatio() > least) { this.renderer.setPixelRatio(least); this.resize(); }
        } else if (i >= 0 && i < order.length - 1) {
          this._setLiveQuality(order[i + 1]);
          log.warn(`frame pacing low (${avg.toFixed(0)} fps) — dropped to ${this.qualityName()} quality`);
          this.ui.toast('GRAPHICS LOWERED', 'warn');
        }
      }
    } else {
      this.lowFpsFor = Math.max(0, this.lowFpsFor - dtRaw);
    }
  }

  /** Change tier mid-run without rebuilding any material. */
  _setLiveQuality(q) {
    this.quality = q;
    this.renderer.setPixelRatio(this._pixelRatio(q));
    this.env.setQuality(q, true);
    this.track.setQuality(q);
    this.post?.setQuality(q);
    this.resize();
    this.frameTimes.length = 0;
  }

  qualityName() {
    for (const [k, v] of Object.entries(CONFIG.quality)) if (v === this.quality) return k;
    return 'custom';
  }

  dispose() {
    this.pursuer?.dispose();
    this.warden?.dispose();
    this.flankOfficer?.dispose();
    this.post?.dispose();
    this.input.dispose();
    this.track.dispose();
    this.env.dispose();
    this.courier.dispose();
    this.ghostCourier.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
