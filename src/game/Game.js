import { HEADINGS, shortestAngleDelta, localToWorld } from './DirectionSystem.js';
import { LAHORE_NODES } from '../world/LahoreMap.js';
import * as THREE from 'three';
import { CONFIG, LANE_X, beatForDistance } from '../core/Config.js';
import { bus } from '../core/EventBus.js';
import { log } from '../core/Log.js';
import { Rng, randomSeed } from '../core/Rng.js';
import { SaveStore } from '../core/SaveStore.js';
import { InputManager, ACTIONS } from '../input/InputManager.js';
import { buildMaterials, setHighContrast } from '../world/Materials.js';
import { Environment } from '../world/Environment.js';
import { PostFX } from '../world/PostFX.js';
import { VFX } from '../world/VFX.js';
import { Character3D } from '../world/Character3D.js';
import { Animal3D } from '../world/Animal3D.js';
import { CharacterRig, loadCharacterModel, loadCharacterGltfForCosmetic } from '../world/CharacterRig.js';
import { preloadDropInModels, getDropInGltf } from '../world/ModelRegistry.js';
import { LAHORE_CROWD } from '../world/LahoreCrowd.js';
import { Track } from './Track.js';
import { Generator } from './Generator.js';
import { Runner } from './Runner.js';
import { GhostRecorder, GhostPlayer, ghostModeName } from './Ghost.js';
import { Goals } from './Goals.js';
import { Chaser } from './Chaser.js';
import { PowerupState, POWERUPS } from './Powerups.js';
import { KIT } from '../world/WorldKit.js';
import { evaluateUnlocks, cosmeticById, characterMeta } from './Cosmetics.js';
import { AudioManager } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { t } from '../ui/i18n.js';

const WORD_POOL = ['LAHORE', 'BASANT', 'SHAHI', 'GUDDA', 'HAVELI', 'ANARKALI', 'CHAIWALA', 'RICKSHAW', 'SHALIMAR'];
function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const STATE = { BOOT: 'boot', HOME: 'home', TUTORIAL: 'tutorial', RUN: 'run', PAUSE: 'pause', RESULTS: 'results' };

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = STATE.BOOT;
    this.store = new SaveStore();
    this.profile = this.store.load();
    this.goals = new Goals(this.profile);
    this.bus = bus;
    this.frame = 0;
    this.fpsSamples = [];
    this.lowFpsFor = 0;
    this.clock = new THREE.Clock();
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
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderCosmetics(this.profile, (id) => this._selectCosmetic(id), (id) => this._buyCosmetic(id));
    this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
    this.power.setUpgrades(this.profile.upgrades);
    this.ui.show('home');
    this.state = STATE.HOME;
    this.courier.setState('pose');
    if (this.warden) { this.warden.root.visible = false; this.warden.root.position.set(0, 0, -14); } if (this._dogLeash) this._dogLeash.visible = false;
    if (this.pursuer) { this.pursuer.root.visible = false; this.pursuer.root.position.set(0, 0, -15); }
    if (this.flankOfficer) { this.flankOfficer.root.visible = false; this.flankOfficer.root.position.set(0, 0, -20); }
  }

  // =================================================================== init
  _initRenderer() {
    const quality = this._resolveQuality();
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: quality !== CONFIG.quality.low, powerPreference: 'high-performance',
      alpha: false, stencil: false
    });
    this.quality = quality;
    if (this.profile.settings.quality === 'auto') {
      try {
        const gl = this.renderer.getContext();
        const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
        const rStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : String(gl?.getParameter(gl.RENDERER) || '');
        if (/swiftshader|llvmpipe|software|mesa offscreen/i.test(rStr)) {
          this.quality = CONFIG.quality.low;
        }
      } catch {}
    }
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, this.quality.pixelRatioCap));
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

  _resolveQuality() {
    const pref = this.profile.settings.quality;
    if (pref !== 'auto') return CONFIG.quality[pref] || CONFIG.quality.medium;
    const mem = navigator.deviceMemory || 4;
    const cores = navigator.hardwareConcurrency || 4;
    if (mem <= 2 || cores <= 2) return CONFIG.quality.low;
    if (mem <= 4 || cores <= 4) return CONFIG.quality.medium;
    return CONFIG.quality.high;
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.materials = buildMaterials({ highContrast: this.profile.settings.highContrast });
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fovPortrait, 1, 0.3, 900);
    this.camRig = new THREE.Object3D();
    this.scene.add(this.camRig);
    this.camRig.add(this.camera);
    this.env = new Environment(this.scene, this.materials, this.quality, this.renderer);
    this.post = new PostFX(this.renderer, this.scene, this.camera, this.quality);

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
    Promise.all([
      loadCharacterModel(),
      loadCharacterGltfForCosmetic(selId)
    ]).then(([baseGltf, selGltf]) => {
      const heroGltf = selGltf || baseGltf;
      if (heroGltf) this._useRigs(heroGltf, baseGltf || heroGltf);
    });
    preloadDropInModels().then(() => {
      const wGltf = getDropInGltf('warden');
      if (wGltf && this.warden) {
        const pos = this.warden.root.position.clone();
        const vis = this.warden.root.visible;
        this.scene.remove(this.warden.root);
        this.warden.dispose?.();
        this.warden = new CharacterRig(wGltf, { warden: true, cosmeticId: 'inspector-chacha' });
        this.warden.root.position.copy(pos);
        this.warden.root.visible = vis;
        this.scene.add(this.warden.root);
      }
      if (wGltf && this.flankOfficer) {
        const fPos = this.flankOfficer.root.position.clone();
        const fVis = this.flankOfficer.root.visible;
        this.scene.remove(this.flankOfficer.root);
        this.flankOfficer.dispose?.();
        this.flankOfficer = new CharacterRig(wGltf, { warden: true, cosmeticId: 'inspector-chacha' });
        this.flankOfficer.root.position.copy(fPos);
        this.flankOfficer.root.visible = fVis;
        this.flankOfficer.root.scale.setScalar(0.95);
        this.scene.add(this.flankOfficer.root);
      }
      this.track?.refreshDropInVehicles?.();
    });

    // The pursuer is a wild animal, not a second courier. It exists from the
    // first frame rather than waiting on any model load.
    this.pursuer = new Animal3D(this.materials);
    this.pursuer.root.scale.setScalar(0.68);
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
    this._nextFlankDistance = 340;
    this.vfx = new VFX(this.scene);

    // Opening story prop: Basant Charkhi stall beside start line for the live 3D Shahi Gudda heist!
    this.openingStall = LAHORE_CROWD.buildRerhiStall('charkhi', 1);
    this.openingStall.position.set(3.15, 0, 0.95);
    if (this.openingStall.userData?.ring) this.openingStall.userData.ring.visible = false;
    if (this.openingStall.userData?.prop) this.openingStall.userData.prop.visible = false;
    this.openingStall.visible = false;
    this.scene.add(this.openingStall);

    this.resize();
    if (typeof window !== "undefined") window.__game = this;
  }

  /** Replace the primitive stand-ins with the rigged, animated character. */
  _useRigs(heroGltf, baseGltf = heroGltf) {
    try {
      const id = this.profile.cosmetics.selected;
      const swap = (old, gltf, opts) => {
        this.scene.remove(old.root);
        old.dispose?.();
        const rig = new CharacterRig(gltf, { cosmeticId: id, ...opts });
        this.scene.add(rig.root);
        return rig;
      };
      this.courier = swap(this.courier, heroGltf, {});
      this.ghostCourier = swap(this.ghostCourier, baseGltf, { ghost: true });
      this.ghostCourier.root.visible = false;
      const wGltfEarly = getDropInGltf('warden');
      if (wGltfEarly && this.warden && (!this.warden.isRig || !this.warden.modelUrl?.includes('chacha_soldier'))) {
        const wPos = this.warden.root.position.clone();
        const wVis = this.warden.root.visible;
        this.scene.remove(this.warden.root);
        this.warden.dispose?.();
        this.warden = new CharacterRig(wGltfEarly, { warden: true, cosmeticId: 'inspector-chacha' });
        this.warden.root.position.copy(wPos);
        this.warden.root.visible = wVis;
        this.warden.setState(this.state === STATE.RUN ? 'run' : 'idle');
        this.scene.add(this.warden.root);
      }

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
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch (err) {
        log.warn('shader prewarm failed (harmless)', err?.message);
      }
      log.info(`rigged character in use (shader prewarm ${Math.round(performance.now() - t0)} ms)`);
    } catch (err) {
      log.warn('could not swap in the rigged character — keeping primitives', err?.message);
    }
  }

  _initSystems() {
    this.ui = new UI(this.bus);
    this.input = new InputManager(this.canvas, this.profile.settings);
    this.audio = new AudioManager(this.profile.settings);
    this.generator = new Generator(randomSeed());
    this.track = new Track(this.scene, this.materials, this.generator, this.quality);
    this.track.characterFavorPowerup = characterMeta(this.profile.cosmetics.selected)?.favorPowerup || 'jetpack';
    this.track.getNeededWordLetters = () => {
      const d = new Date();
      const dk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const targetWord = WORD_POOL[hashStr(dk) % WORD_POOL.length];
      const wh = this.profile.wordHunt;
      const got = (wh && wh.dayKey === dk && wh.word === targetWord && Array.isArray(wh.collected)) ? wh.collected : [];
      return targetWord.split('').filter((ch) => !got.includes(ch));
    };
    this.track.onVehicleApproach = (tr) => {
      if (this.state !== STATE.RUN || (this.openingT || 0) > 0) return;
      this.bus.emit('sfx', 'horn');
    };
    this.track.prewarm();
    this.power = new PowerupState(this.bus);
    this.chaser = new Chaser(this.bus);
    this.runner = new Runner(this.bus, this.power);

    // The Surge wall lives in the scene permanently and is simply moved and
    // hidden; it is one object, so there is nothing to pool.
    this.surgeWall = KIT.buildSurgeWall(this.materials);
    this.surgeWall.visible = false;
    this.scene.add(this.surgeWall);
    this.recorder = new GhostRecorder();
    this.ghost = new GhostPlayer(null);

    // The HUD label and the lighting follow the courier, not the spawn cursor:
    // segments are built up to four ahead, so using the spawn beat would
    // announce a district before the player can see it.
    this.playerBeat = null;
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
      if (launch) this.startRun();
    });
  }

  _wire() {
    const on = (e, fn) => this.bus.on(e, fn);
    on('sfx', (name) => this.audio.playSfx(name));
    on('commitTurn', ({ seg, dir, auto }) => {
      if (!seg || seg.decided) return;
      const curNode = LAHORE_NODES[this.mapNode] || LAHORE_NODES.junction;
      const wentLeft = dir === 'left';
      const nextId = wentLeft ? curNode.left : curNode.right;
      const nextNode = LAHORE_NODES[nextId] || curNode;
      this.mapNode = nextNode.id;
      this.mapVisited.add(nextNode.id);
      this._markRoadDiscovered?.(nextNode.id);
      this.track.overrideBeat = nextNode.beat;
      const frame = this.track.commitTurn(seg, dir);
      this.runner.setTurnFrame(frame.newHeading, frame.originX, frame.originZ, frame.zStart);
      this.track.ensureAhead(this.runner.z, this.runner.speed, 4);
      this.turnSweepT = 0.28;
      this.turnSweepDir = wentLeft ? 1 : -1;
      const targetYaw = HEADINGS[frame.newHeading & 3].yaw;
      this.cameraYaw = (this.cameraYaw ?? 0) + shortestAngleDelta(this.cameraYaw ?? 0, targetYaw) * 0.42;
      const tag = auto === 'jetpack' ? 'AUTO-TURN:' : auto === 'shield' ? 'SHIELD TURN:' : (wentLeft ? 'LEFT:' : 'RIGHT:');
      this.ui.arcadePop?.(`${tag} ${nextNode.name.toUpperCase()}!`, 'combo');
      this.ui.setHud?.({ beat: nextNode.name.toUpperCase() });
      this.ui.updateMiniMap?.(this.mapNode, this.mapVisited, frame.newHeading);
      const _pr = this._runnerPronouns();
      this.ui.showOfficerCallout?.(`CHACHA RASHEED: "ALL UNITS! ${nextNode.name.toUpperCase()} — INTERCEPT ${_pr.obj}!"`);
      this._triggerFlankOfficer('turn', wentLeft ? -1 : 1, `PATROL WARDEN: "ROK RAHA HOON! BLOCKING ${nextNode.short.toUpperCase()}!"`);
      this.bus.emit('sfx', 'fork');
    });

    on('ui:map', () => this._openCityMap());
    on('ui:play', () => {
      if (!this.profile.storySeen) {
        this.profile.storySeen = true;
        this.store.save();
      }
      this.startRun();
    });
    on('ui:tutorial', () => this.ui.show('tutorial'));
    on('ui:tutorialDone', () => { this.profile.tutorialDone = true; this.store.save(); this.startRun(); });
    on('ui:pause', () => this.pause());
    on('ui:resume', () => this.resume());
    on('ui:quit', () => this.endRun('quit'));
    on('ui:home', () => this.goHome());
    on('ui:revive', () => this._reviveRun());
    on('ui:openShop', () => this.ui.renderShop(this.profile, (id, cost) => this._upgradePowerup(id, cost), () => this._buyRevive()));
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
      this.ghost.load(null);
      this.input.setSettings(this.profile.settings);
      this.audio.applySettings(this.profile.settings);
      this.ui.syncSettings(this.profile.settings);
      this.ui.setHome(this.profile, this._notices());
      this.ui.renderCosmetics(this.profile, (id) => this._selectCosmetic(id), (id) => this._buyCosmetic(id));
      this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
    this.power.setUpgrades(this.profile.upgrades);
      this.courier.setCosmetic(this.profile.cosmetics.selected);
      this.ui.toast('PROGRESS ERASED', 'warn');
    });

    on('capsule', () => {
      const mult = this._currentReward() * this.power.scoreMultiplier * (this.runWordHuntMultiplier || 1) * (this.profile.missionMultiplier || 1);
      this.accumScore += CONFIG.run.capsuleScore * mult;
      this.chaser.push(CONFIG.chaser.capsulePush);
      this.power.addRush(3.5);
      this.bus.emit('sfx', 'capsule');
      this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.0, this.runner.worldZ);
      this._haptic(8);
    });
    on('snatch', ({ item, z, lane, sideSign }) => {
      const pts = Math.round((item.pts || 45) * this.power.scoreMultiplier * (this.runWordHuntMultiplier || 1) * (this.profile.missionMultiplier || 1) * (this.comboMult || 1));
      this.accumScore += pts;
      this.runCoins = (this.runCoins || 0) + (item.coins || 5);
      this.chaseHeat = Math.min(7.0, (this.chaseHeat || 0) + 4.5);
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
      const pts = Math.round(CONFIG.run.nearMissScore * this.power.scoreMultiplier * (this.runWordHuntMultiplier || 1) * (this.profile.missionMultiplier || 1));
      this.accumScore += pts;
      this.chaser.push(CONFIG.chaser.nearMissPush);
      this.power.addRush(14);
      this.bus.emit('sfx', 'nearMiss');
      const sideSign = lane != null ? Math.sign(LANE_X[lane] - this.runner.x) : 0;
      this.vfx?.nearMissBurst(this.runner.worldX, this.runner.y, this.runner.worldZ, sideSign);
      this._nearMissFovT = 0.24;
      const now = performance.now();
      if (now - (this._lastNearPop || 0) > 850) {
        this._lastNearPop = now;
        this.ui.arcadePop?.(kind === 'tram' ? `CLOSE DODGE! +${pts}` : `NEAR MISS! +${pts}`, 'good');
      }
    });
    on('parkourVault', () => {
      const pts = Math.round(35 * this.power.scoreMultiplier * (this.runWordHuntMultiplier || 1) * (this.profile.missionMultiplier || 1));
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
      this.bus.emit('sfx', 'stumble');
      this.ui.toast(t(id === 'cycle' ? 'toast.cycleSave' : 'toast.rickshawSave'), 'good');
      this.ui.arcadePop?.(id === 'cycle' ? 'CYCLE BAIL SAVE!' : 'RICKSHAW SAVED YOU!', 'combo');
      this._haptic([24, 30, 24]);
    });
    on('powerupPickup', ({ kind }) => {
      this.power.grant(kind);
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
          const fromZ = Math.max(this.runner.z, this._skyCoinsUntil || 0);
          this.track.spawnSkyCoins?.(fromZ, 130);
          this._skyCoinsUntil = fromZ + 130;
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
          this.power.grant('jetpack'); this.power.grant('magnet');
          const fromZ = Math.max(this.runner.z, this._skyCoinsUntil || 0);
          this.track.spawnSkyCoins?.(fromZ, 130);
          this._skyCoinsUntil = fromZ + 130;
        }
        const spName = (meta.specialName || 'Signature Core').toUpperCase();
        this.ui.toast(`${spName}!`, 'good');
        this.ui.arcadePop?.(`${spName}!`, 'combo');
        this.bus.emit('sfx', 'pb');
        this._haptic(20);
        return;
      }
      if (kind === 'jetpack') {
        const fromZ = Math.max(this.runner.z, this._skyCoinsUntil || 0);
        this.track.spawnSkyCoins?.(fromZ, 130);
        this._skyCoinsUntil = fromZ + 130;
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
      const d = new Date();
      const dk = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      const targetWord = WORD_POOL[hashStr(dk) % WORD_POOL.length];
      if (!this.profile.wordHunt || this.profile.wordHunt.dayKey !== dk || this.profile.wordHunt.word !== targetWord) {
        this.profile.wordHunt = { dayKey: dk, word: targetWord, collected: [] };
      }
      const wh = this.profile.wordHunt;
      if (!wh.collected.includes(letter)) {
        wh.collected.push(letter);
        this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.2, this.runner.worldZ);
        this.ui.arcadePop?.(`LETTER ${letter} COLLECTED! (${wh.collected.length}/${targetWord.length})`, 'gold');
        if (wh.collected.length === targetWord.length) {
          this.profile.coins = (this.profile.coins || 0) + 600;
          this.runWordHuntMultiplier = 2;
          this.power.grant('double');
          this.ui.toast(`WORD HUNT (${targetWord}) COMPLETE! +600 COINS & 2X SCORE!`, 'good');
        }
        this.store.save();
      } else {
        this.profile.coins = (this.profile.coins || 0) + 25;
        this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.2, this.runner.worldZ);
        this.ui.arcadePop?.(`EXTRA ${letter} +25 COINS`, 'gold');
      }
    });
    on('mysteryBox', () => {
      this.audio.playSfx('powerup');
      this.vfx?.powerBurst(this.runner.worldX, this.runner.y + 0.8, this.runner.worldZ, 0xf59e0b);
      this.runMysteryBoxes = (this.runMysteryBoxes || 0) + 1;
      const roll = Math.random();
      if (roll < 0.60) {
        const amt = 150 + Math.floor(Math.random() * 151);
        this.profile.coins = (this.profile.coins || 0) + amt;
        this.runMysteryBoxLoot.push(`+${amt} Coins`);
        this.ui.arcadePop?.(`TRUCK-ART BOX: +${amt} COINS!`, 'gold');
      } else if (roll < 0.85) {
        this.profile.revives = (this.profile.revives || 0) + 1;
        this.runMysteryBoxLoot.push('+1 Revive');
        this.ui.arcadePop?.('TRUCK-ART BOX: +1 REVIVE!', 'cyan');
      } else {
        const kinds = ['magnet', 'sneakers', 'shield', 'double'];
        const k = kinds[Math.floor(Math.random() * kinds.length)];
        this.power.grant(k);
        this.runMysteryBoxLoot.push(`${POWERUPS[k]?.name || k} Boost`);
        this.ui.arcadePop?.(`TRUCK-ART BOX: FREE ${(POWERUPS[k]?.name || k).toUpperCase()}!`, 'good');
      }
      this.store.save();
    });
    on('ui:dash', () => this._fireDash());
    on('shieldBreak', () => {
      this.ui.toast(t('toast.shield'), 'ghost');
      this.hitFlash = 0.7;
      this.bus.emit('sfx', 'warning');
      this._haptic([20, 30, 20]);
    });
    on('smash', () => {
      this.bus.emit('sfx', 'stumble');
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
      this.outroT = 0; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
      this.outroDur = 2.75;
      this._outroAnnounced = false; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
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
        this.vfx?.dustPuff(this.runner.worldX, 0, this.runner.worldZ, impact > 10 ? 8 : 4);
      }
      // Scale the squash by how hard the landing was, capped so a dive reads
      // heavier than a hop without turning the courier into a pancake.
      this.squash = Math.min(1, impact / 16);
    });
    on('stumble', () => {
      this.bus.emit('sfx', 'stumble');
      this.bus.emit('sfx', 'whistle');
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
      this.cleanRunStart = this.runner.z;
    });
    on('crash', () => {
      this.bus.emit('sfx', 'crash');
      this.hitFlash = 0.9;
      this.hitStop = CONFIG.juice.hitStopCrash;
      this.shake = this.profile.settings.reducedShake ? 0.15 : 0.9;
      this._haptic([40, 40, 80]);
      this.crashAt = performance.now();
      this.outroT = 0; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
      this.outroDur = this.runner.crashKind === 'fall' ? 1.55 : 2.75;
      this._outroAnnounced = false; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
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
    globalThis.addEventListener('pagehide', () => { this.store.flushIfPending(); this.audio.suspend(); });
    globalThis.addEventListener('blur', () => { if (this.state === STATE.RUN) this.pause(); });
  }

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
      this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, q.pixelRatioCap));
      this.renderer.shadowMap.enabled = q.shadows;
      this.env?.setQuality(q);
      this.track?.setQuality(q);
      this.post?.setQuality(q);
    }
    if (!s.showFps) this.ui?.setFps(null);
    if (!first) this.ui?.setHome(this.profile, this._notices());
  }

  _buyCosmetic(id) {
    const c = cosmeticById(id);
    const meta = characterMeta(id);
    if (!c || this.profile.cosmetics.owned.includes(id)) return;
    if ((this.profile.coins || 0) < (meta.price || 0)) {
      this.ui.toast('NOT ENOUGH COINS', 'warn');
      return;
    }
    this.profile.coins -= meta.price;
    this.profile.cosmetics.owned.push(id);
    this.profile.cosmetics.selected = id;
    this._equipCourierCosmetic(id);
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderCosmetics(this.profile, (cid) => this._selectCosmetic(cid), (cid) => this._buyCosmetic(cid));
    this.ui.toast(`${c.name.toUpperCase()} UNLOCKED!`, 'good');
  }

  _upgradePowerup(id, cost) {
    const lv = this.profile.upgrades?.[id] || 1;
    if (lv >= 5 || (this.profile.coins || 0) < cost) return;
    this.profile.coins -= cost;
    this.profile.upgrades[id] = lv + 1;
    this.power.setUpgrades(this.profile.upgrades);
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderShop(this.profile, (pid, c) => this._upgradePowerup(pid, c), () => this._buyRevive());
    this.ui.toast('POWER-UP UPGRADED!', 'good');
  }

  _buyRevive() {
    if ((this.profile.coins || 0) < 150) return;
    this.profile.coins -= 150;
    this.profile.revives = (this.profile.revives || 0) + 1;
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderShop(this.profile, (pid, c) => this._upgradePowerup(pid, c), () => this._buyRevive());
    this.ui.toast('+1 REVIVE TOKEN!', 'good');
  }

  _claimDailyReward() {
    const REWARDS = [
      { coins: 150 }, { coins: 250 }, { revives: 1 }, { coins: 400 }, { coins: 500 }, { revives: 2 }, { coins: 1000 }
    ];
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dr = this.profile.dailyReward || { lastDay: null, streak: 0 };
    if (dr.lastDay === today) return;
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

  _claimGoal(g) {
    if (!g?.done) return;
    this.profile.claimedGoals = this.profile.claimedGoals || [];
    if (this.profile.claimedGoals.includes(g.key)) return;
    this.profile.claimedGoals.push(g.key);
    this.profile.coins = (this.profile.coins || 0) + (g.reward || 150);
    this.profile.missionMultiplier = Math.min(10, (this.profile.missionMultiplier || 1) + 1);
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderGoals(this.goals, (goal) => this._claimGoal(goal));
    this.ui.toast(`+${g.reward} COINS & +1X SCORE MULTIPLIER CLAIMED!`, 'good');
  }

  _reviveRun() {
    if (this.state !== STATE.RESULTS) return;
    if ((this.profile.revives || 0) > 0) {
      this.profile.revives--;
    } else if ((this.profile.coins || 0) >= 100) {
      this.profile.coins -= 100;
    } else {
      this.ui.toast('NEED 1 REVIVE OR 100 COINS', 'warn');
      return;
    }
    this.store.save();
    this.crashAt = 0;
    this.outroT = 0; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
    this.outroDur = 0;
    this._outroAnnounced = false; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
    this.courier.root.rotation.set(0, 0, 0);
    this.runner.revive();
    this.chaser.push(14);
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.audio.resume();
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
    const st = prev.state || (this.state === STATE.RUN ? 'run' : 'pose');
    this.scene.remove(prev.root);
    prev.dispose?.();
    const rig = new CharacterRig(gltf, { cosmeticId: id });
    rig.root.position.copy(pos);
    rig.root.rotation.copy(rot);
    rig.setState(st);
    this.scene.add(rig.root);
    this.courier = rig;
    try { this.renderer.compile(this.scene, this.camera); } catch {}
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
    if (!c) return;
    this.profile.cosmetics.selected = id;
    this._equipCourierCosmetic(id);
    this.store.save();
    this.ui.renderCosmetics(this.profile, (i) => this._selectCosmetic(i), (i) => this._buyCosmetic(i));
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
  startRun() {
    // Audio unlock is fire-and-forget on purpose: on mobile the AudioContext
    // only resumes inside a user gesture, and awaiting it would stall the run
    // forever whenever a run is started from code (tutorial hand-off, tests).
    this.audio.unlock().then((ok) => { if (ok && this.state === STATE.RUN) this.audio.startMusic(); }).catch(() => {});
    // First ever run: the brief, then the controls, then the run.
    // Idempotent reset: safe to call from a rapid restart, a crash screen, or
    // a pause, without leaking pooled objects or doubling a reward.
    this.runActive = false;
    this.seed = randomSeed();
    this.generator.reset(this.seed);
    this.mapNode = this.startMapNode || 'junction';
    this.mapVisited = new Set([this.mapNode]);
    this._markRoadDiscovered?.(this.mapNode);
    this.track.reset(-48);
    this.track.characterFavorPowerup = characterMeta(this.profile.cosmetics.selected)?.favorPowerup || 'jetpack';
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this.runner.reset();
    this.recorder.reset(this.seed);
    this.accumScore = 0;
    this.runWordHuntMultiplier = 1;
    this.runMysteryBoxes = 0;
    this.runMysteryBoxLoot = [];
    this.shake = 0;
    this.crashAt = 0;
    this.outroT = 0; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
    this.outroDur = 0;
    this._outroAnnounced = false; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
    this.cleanRunStart = 0;
    this.riskForks = 0;
    this.power.reset();
    this.chaser.reset();
    this.squash = 0;
    this.hitStop = 0;
    this.courier.root.scale.set(1, 1, 1);
    this.courier.root.rotation.set(0, 0, 0);
    this.surgeWall.visible = false;
    if (this.warden) { this.warden.root.visible = true; this.warden.root.position.set(-0.65, 0, -1.95); this.warden.root.rotation.y = 0; }
    if (this.pursuer) { this.pursuer.root.visible = true; this.pursuer.root.position.set(-1.35, 0, -1.65); this.pursuer.root.rotation.y = 0; }
    if (this.flankOfficer) { this.flankOfficer.root.visible = false; this.flankOfficer.root.position.set(0, 0, -20); }
    this.flankState = null;
    this._nextFlankDistance = 340;
    if (this.openingStall) {
      this.openingStall.visible = true;
      this.openingStall.position.set(3.15, 0, 0.95);
      if (this.openingStall.userData?.heistKite) this.openingStall.userData.heistKite.visible = true;
    }
    this.goalToastShown = new Set();
    this.runStartedAt = performance.now();

    // ghost for this run (personal best from local storage)
    const data = this.profile.settings.showGhost ? this.store.loadGhost() : null;
    const ok = this.ghost.load(data);
    this.ghostCourier.root.visible = false;
    if (!ok && data) this.ui.toast('GHOST UNAVAILABLE', 'warn');
    this.ghost.reset();

    this.track.ensureAhead(0, this.runner.speed, 8);   // prime the whole look-ahead
    this.playerBeat = null;
    this._syncBeat(0);
    this.ui.setHud({ distance: 0, score: 0, best: this.profile.stats.bestScore, capsules: 0, mult: 1, beat: (LAHORE_NODES[this.mapNode]?.name) || 'Lahore Junction' });
    this.ui.setGhostStatus(this.ghost.valid ? 0 : null);
    this.ui.setSurge(this.chaser.state);
    this.ui.setPowerups([]);
    this.ui.setDash({ charges: 0, ready: false, active: false, seconds: 0, total: CONFIG.powerups.boostSeconds });
    this._dashHinted = false;
    this.coinStreak = 0;
    this.coinStreakT = 0;
    this.comboMult = 1;
    this.chaseHeat = 0;
    this._skyCoinsUntil = 0;
    this.mapNode = this.startMapNode || 'junction';
    this.mapVisited = new Set([this.mapNode]);
    this._markRoadDiscovered?.(this.mapNode);
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this.turnSweepT = 0;
    this.cameraYaw = 0;
    this.runnerVisualYaw = 0;
    this.chaseTrail = [];
    this.turnSweepDir = 0;
    this.ui.updateMiniMap?.(this.mapNode, this.mapVisited, this.runner.heading);
    this.pursuerBack = 2.15;
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.audio.startMusic();
    this.state = STATE.RUN;
    this.runActive = true;
    this.power.setUpgrades(this.profile.upgrades);
    this.introT = 0;
    this.openingT = CONFIG.move.openingDuration || 5.4;
    this._openingAlerted = false;
    this._openingGrabbed = false;
    this.clock.getDelta(); // drop the frame-time spike from screen setup
    log.info('run started', { seed: this.seed, ghost: this.ghost.valid });
  }

  pause() {
    if (this.state !== STATE.RUN) return;
    this.state = STATE.PAUSE;
    this.input.setEnabled(false);
    this.audio.setIntensity(0);
    this.audio.suspend();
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
    this.clock.getDelta();
  }

  _hideChaseUi() {
    this.ui.setSurge(null);
    this.ui.setPowerups([]);
    this.ui.setDash(null);
    this.surgeWall.visible = false;
    if (this.warden) {
      this.warden.root.visible = true;
      this.warden.root.position.set(-1.35, 0, -2.8);
      this.warden.root.rotation.y = 0.25;
      this.warden.setState?.('idle');
    }
    if (this.pursuer) {
      this.pursuer.root.visible = true;
      this.pursuer.root.position.set(1.35, 0, -3.2);
      this.pursuer.root.rotation.y = -0.25;
    }
  }

  goHome() {
    this.state = STATE.HOME;
    this.input.setEnabled(false);
    this.audio.stopMusic();
    this.runActive = false;
    this.mapNode = this.startMapNode || 'junction';
    this.mapVisited = new Set([this.mapNode]);
    this._markRoadDiscovered?.(this.mapNode);
    this.track.reset(-48);
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this.runner.reset();
    this.ghostCourier.root.visible = false;
    if (this.openingStall) this.openingStall.visible = false;
    this.openingT = 0;
    this.crashAt = 0;
    this.outroT = 0; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
    this.outroDur = 0;
    this._outroAnnounced = false; this._outroImpactDust = false; if (this._arrestLight) this._arrestLight.intensity = 0;
    this.power.reset();
    this.courier.setPowerGear?.({});
    this.courier.root.rotation.set(0, 0, 0);
    this._hideChaseUi();
    this.courier.setState('pose');
    if (this.warden) { this.warden.root.visible = false; this.warden.root.position.set(0, 0, -14); } if (this._dogLeash) this._dogLeash.visible = false;
    if (this.pursuer) { this.pursuer.root.visible = false; this.pursuer.root.position.set(0, 0, -15); }
    if (this.flankOfficer) { this.flankOfficer.root.visible = false; this.flankOfficer.root.position.set(0, 0, -20); }
    this.flankState = null;
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderCosmetics(this.profile, (id) => this._selectCosmetic(id), (id) => this._buyCosmetic(id));
    this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
    this.power.setUpgrades(this.profile.upgrades);
    this.ui.show('home');
  }

  endRun(reason = 'crash') {
    if (!this.runActive) return;
    this.runActive = false;
    this.input.setEnabled(false);
    this.audio.stopMusic(0.8);
    this.power.reset();
    this.courier.setPowerGear?.({});
    this.courier.root.rotation.set(0, 0, 0);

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

    // goals
    const runStats = {
      distance, score, capsules: caps,
      nearMisses: this.runner.stats.nearMisses,
      riskForks: this.riskForks,
      cleanDistance: Math.max(0, distance - this.cleanRunStart),
      ghostLead: Math.max(0, ghostLead ?? 0),
      runsDelta: 1,
      powerups: this.power.collected
    };
    const completed = this.goals.applyRun(runStats);
    let bonus = 0;
    for (const g of completed) bonus += g.reward;
    if (bonus) {
      this.accumScore += bonus;
      if (this.accumScore > stats.bestScore) stats.bestScore = Math.floor(this.accumScore);
    }

    // cosmetics
    const earned = evaluateUnlocks(stats, { score, distance });
    const fresh = earned.filter((id) => !this.profile.cosmetics.owned.includes(id));
    if (fresh.length) this.profile.cosmetics.owned.push(...fresh);

    this.store.saveNow();

    const notes = [];
    notes.push(t('res.surgeClosest', { v: Math.round(this.chaser.closest) }));
    if (this.power.collected) notes.push(t('res.powerups', { v: this.power.collected }));
    if (this.power.dashesFired) notes.push(t('res.dashes', { v: this.power.dashesFired }));
    if (this.runMysteryBoxes) notes.push(`Truck-Art Mystery Boxes opened: ${this.runMysteryBoxes} (${this.runMysteryBoxLoot.join(', ')})`);
    const beat = beatForDistance(distance);
    notes.push(t('res.beat', { v: beat.name }));
    if (reason === 'crash' && this.runner.crashKind) {
      notes.push(t('res.caught', { v: t(`crash.${this.runner.crashKind}`) }));
    }
    if (ghostLead == null) notes.push(t('res.noGhostRun'));
    else if (ghostLead >= 0) notes.push(t('res.ghostLead', { v: Math.round(ghostLead) }));
    else notes.push(t('res.ghostBehind', { v: Math.round(-ghostLead) }));
    for (const g of completed) notes.push(`${t('toast.goal')}: ${g.text} (+${g.reward})`);
    for (const id of fresh) notes.push(`${t('toast.unlock')}: ${cosmeticById(id).name}`);
    if (this.store.volatile) notes.push(t('notice.storageReadonly'));

    if (isPB) this.bus.emit('sfx', 'pb');
    this.state = STATE.RESULTS;
    const runXp = computeRunXp({
      score: Math.floor(this.accumScore),
      distance,
      capsules: caps,
      goalsCompleted: completed.length
    });
    const afterXp = computeTotalXp(stats);
    const beforeXp = Math.max(0, afterXp - runXp);
    const beforeTier = getMedalProgress(beforeXp).tier;
    const afterProg = getMedalProgress(afterXp);
    const rankUp = afterProg.tier.id !== beforeTier.id;
    if (rankUp) this.bus.emit('sfx', 'pb');

    this.ui.showResults({
      score: Math.floor(this.accumScore),
      distance,
      capsules: caps,
      best: stats.bestScore,
      isPB,
      notes,
      beatName: beat.name,
      crashKind: reason === 'crash' ? (this.runner.crashKind || 'caught') : reason,
      profile: this.profile,
      runXp,
      rankUp
    });
    this.ui.renderGoals(this.goals, (g) => this._claimGoal(g));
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
  _syncBeat(z) {
    const beat = beatForDistance(z);
    if (beat.id === this.playerBeat) return;
    this.playerBeat = beat.id;
    const _activeNode = LAHORE_NODES[this.mapNode];
    this.ui.setHud({ beat: (_activeNode ? _activeNode.name : beat.name).toUpperCase() });
    this.env.setBeat(beat.id);
    if (this.state === STATE.RUN) {
      const _p = this._runnerPronouns();
      const lines = {
        market:  'RUKO! DROP THAT PRIZED SHAHI GUDDA!',
        flooded: `ALL UNITS — SPOTTED NEAR OLD LAHORE & ANARKALI! STOP ${_p.obj}!`,
        viaduct: `CUT ${_p.obj} OFF ALONG CANAL & MALL ROAD!`,
        seawall: `ALERT PATROL: ${_p.subj} ${_p.isVerb} ON METRO BOULEVARD — INTERCEPT ${_p.obj}!`,
        surge:   `FOOD STREET NIGHT — DON'T LET ${_p.obj} ESCAPE!`
      };
      if (lines[beat.id]) this.ui.showOfficerCallout?.(lines[beat.id], 'CHACHA RASHEED');
      if (beat.id === 'viaduct') {
        this._triggerFlankOfficer('viaduct', 1, `PATROL WARDEN: "CUTTING ${_p.obj} OFF AT THE CANAL INTERSECTION!"`);
      } else if (beat.id === 'seawall') {
        this._triggerFlankOfficer('metro', -1, 'PATROL SQUAD: "INTERCEPTING ON METRO BOULEVARD!"');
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

  tick() {
    const dtRaw = this.clock.getDelta();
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
      this._updateRun(dt);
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
      this.post ? this.post.render() : this.renderer.render(this.scene, this.camera);
    }
  }

  _updateRun(dt) {
    const runner = this.runner;
    const alive = runner.alive;
    const dur = CONFIG.move.openingDuration || 5.4;
    const tElapsed = Math.max(0, dur - (this.openingT || 0));
    const inOpening = (this.openingT || 0) > 0;
    const openingBeat = !inOpening ? null : (tElapsed < 1.35 ? 'steal' : (tElapsed < 3.30 ? 'spot' : 'chase'));
    const inHoistPhase = openingBeat === 'steal' || openingBeat === 'spot';
    if (inOpening) {
      const prevT = this.openingT;
      this.openingT = Math.max(0, this.openingT - dt);
      if (prevT > 0 && this.openingT === 0) {
        runner.invulnT = 0;
      }
      if (openingBeat === 'steal' && tElapsed >= 1.22) {
        if (this.openingStall?.userData?.heistKite) this.openingStall.userData.heistKite.visible = false;
        if (!this._openingGrabbed) {
          this._openingGrabbed = true;
          this.bus.emit('sfx', 'capsule');
          this.vfx?.coinBurst(3.15 - 0.72, 1.35, 0.95 - 0.28);
        }
      } else if (openingBeat === 'spot') {
        if (this.openingStall?.userData?.heistKite) this.openingStall.userData.heistKite.visible = false;
        if (!this._openingGrabbed) {
          this._openingGrabbed = true;
          this.bus.emit('sfx', 'capsule');
          this.vfx?.coinBurst(3.15 - 0.72, 1.35, 0.95 - 0.28);
        }
        if (!this._openingAlerted) {
          this._openingAlerted = true;
          this.bus.emit('sfx', 'whistle');
          this.vfx?.powerBurst(3.15 - 0.72, 1.45, 0.95 - 0.28, 0xfacc15);
          this.ui.showOfficerCallout?.('OYE!! SHAHI GUDDA CHOR!! PAKRO ISAY!!', 'CHACHA RASHEED');
        }
        const v = this.openingStall?.userData?.vendor;
        if (v) {
          const vu = v.userData;
          if (vu?.isRiggedCrowd && vu.mixer) {
            const w = vu.actions?.wave || vu.actions?.idle;
            if (w && vu.activeAction !== w) {
              w.reset().fadeIn(0.1).play();
              vu.activeAction?.fadeOut(0.1);
              vu.activeAction = w;
            }
            vu.mixer.update(dt);
          } else {
            const armL = v.getObjectByName('npcArmL');
            const armR = v.getObjectByName('npcArmR');
            const wave = Math.sin(performance.now() * 0.018) * 0.45;
            if (armL) armL.rotation.x = -2.1 + wave;
            if (armR) armR.rotation.x = -2.1 - wave;
          }
        }
      }
    }
    if (this.openingStall && this.openingStall.visible && runner.z > 22) {
      this.openingStall.visible = false;
    }

    let simScale = 1;
    if (openingBeat === 'steal') {
      simScale = 0;
    } else if (openingBeat === 'spot') {
      const sk = Math.min(1, Math.max(0, (tElapsed - 1.35) / 1.95));
      simScale = 0.34 + 0.24 * sk;
    } else if (openingBeat === 'chase') {
      const ck = Math.min(1, Math.max(0, (tElapsed - 3.30) / 1.10));
      simScale = 0.58 + 0.42 * ck;
    }
    const simDt = dt * simScale;
    runner.update(simDt, this.input, this.track);
    this.input.pollGamepad();

    this.track.ensureAhead(runner.z, runner.speed);
    this.track.update(dt, runner.z, runner.speed);
    this.vfx?.update(dt);
    this._syncBeat(runner.z);

    if (this.power?.jetpack && runner.z + 90 > (this._skyCoinsUntil || 0)) {
      const fromZ = Math.max(runner.z, this._skyCoinsUntil || 0);
      this.track.spawnSkyCoins?.(fromZ, 130);
      this._skyCoinsUntil = fromZ + 130;
    } else if (!this.power?.jetpack && this._skyCoinsUntil) {
      this._skyCoinsUntil = 0;
    }
    this.ui.setSpeedLines?.(!!(this.power?.boost || this.power?.jetpack || this.power?.rickshaw || this.power?.cycle || this.power?.rushActive));

    // Open 3-Way Chowk straight pass (2-way turns are committed via swipe/buffer `commitTurn`!)
    for (const seg of []) { // Fork turns disabled: pure smooth Lahore street running
      if (seg.openStraight) {
        const curNode = LAHORE_NODES[this.mapNode] || LAHORE_NODES.junction;
        this.ui.arcadePop?.(`↑ STRAIGHT ON ${curNode.short.toUpperCase()}!`, 'good');
        this.bus.emit('sfx', 'fork');
      }
    }
    // Show upcoming Lahore Chowk Roundabout Turn Suggestions 42m ahead with live distance!
    const nextFork = this.track.segments.find((s) => s.isFork && !s.decided && s.decisionZ > runner.z);
    if (false && nextFork && nextFork.decisionZ - runner.z < 42) {
      const cn = LAHORE_NODES[this.mapNode] || LAHORE_NODES.junction;
      this.ui.setForkPrompt(Math.ceil(nextFork.decisionZ - runner.z), LAHORE_NODES[cn.left]?.short, LAHORE_NODES[cn.right]?.short, !!nextFork.isThreeWay);
    } else {
      this.ui.setForkPrompt(null);
    }

    if (alive) {
      // score: distance x segment reward x any active multiplier
      this.accumScore += (runner.effSpeed || runner.speed) * dt * CONFIG.run.scorePerMetre
        * this._currentReward() * this.power.scoreMultiplier * (this.runWordHuntMultiplier || 1) * (this.profile.missionMultiplier || 1);
      this.recorder.update(dt, runner);
    }

    // Dash is consumed here, not in the Runner: it is not a movement input,
    // and the Runner's queue pass deliberately leaves it alone.
    if (this.input.take((a) => a === ACTIONS.DASH)) this._fireDash();

    // Periodic dynamic flank intercept from side alleyways / corners!
    if (alive && runner.z > (this._nextFlankDistance || 340) && !this.flankState && !inOpening) {
      this._nextFlankDistance = runner.z + 360 + Math.random() * 220;
      this.ui.showOfficerCallout?.(`CHACHA RASHEED: "SUB-INSPECTOR, CUT ${this._runnerPronouns().obj} OFF FROM THE NEXT ALLEY!"`, 'CHACHA RASHEED');
      this._triggerFlankOfficer('periodic', Math.random() > 0.5 ? 1 : -1, 'PATROL WARDEN: "I SEE HIM! FLANKING THE STREET NOW!"');
    }

    // ---- the Surge -------------------------------------------------------
    this.power.update(dt);
    const surge = this.chaser.update(dt, {
      distance: runner.z, alive: runner.alive, boosting: this.power.boost
    });
    this._placeSurgeWall(dt, surge);
    this.ui.setSurge(surge);
    this.ui.setPowerups(this.power.active);
    this.ui.setRush(this.power.rush, this.power.rushActive);
    this.courier.setPowerGear?.({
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

    // courier animation + placement (Subway Surfers ankle-snatch -> upside-down lift outro!)
    if (!alive) {
      this.outroT = (this.outroT || 0) + dt;
      const tOut = this.outroT;
      if (runner.crashKind !== 'fall') {
        const yaw = this.runnerVisualYaw ?? HEADINGS[runner.heading & 3].yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const clx = Math.cos(yaw), clz = -Math.sin(yaw);
        const capDt = Math.min(dt, 0.033);
        const groundSettleY = Math.max(0, runner.y * Math.max(0, 1 - tOut * 5.5));

        if (!this._outroImpactDust) {
          this._outroImpactDust = true;
          this.vfx?.dustPuff(runner.worldX, 0, runner.worldZ, 12);
          this.vfx?.stumbleBurst(runner.worldX, 0.4, runner.worldZ);
        }
        if (tOut >= 0.40 && !this._outroAnnounced) {
          this._outroAnnounced = true;
          this.bus.emit('sfx', 'whistle');
          this.vfx?.dustPuff(runner.worldX - clx * 0.55, 0, runner.worldZ - clz * 0.55, 10);
          this.shake = this.profile.settings.reducedShake ? 0.08 : 0.36;
          this.ui.showOfficerCallout?.('CHACHA RASHEED: "PAKRA GAYA!! CHALO THANE CHALTE HAIN!!"', 'CHACHA RASHEED');
        }

        // Real flashing red/blue police siren strobe illuminating the street & characters during arrest!
        if (!this._arrestLight) {
          this._arrestLight = new THREE.PointLight(0xff2a4b, 0, 8.5, 1.5);
          this.scene.add(this._arrestLight);
        }
        const strobeOn = tOut >= 0.34;
        if (strobeOn) {
          const isRed = Math.sin(tOut * 16.0) > 0;
          this._arrestLight.color.setHex(isRed ? 0xff2a4b : 0x2563eb);
          this._arrestLight.intensity = 3.2;
          this._arrestLight.position.set(
            runner.worldX - clx * 0.45,
            2.15,
            runner.worldZ - clz * 0.45
          );
        } else {
          this._arrestLight.intensity = 0;
        }

        if (tOut < 0.38) {
          // Beat 1: Hard recoil knockback & stumble-spin impact
          const k0 = Math.min(1, tOut / 0.38);
          const recoil = Math.sin(k0 * Math.PI * 0.5) * 0.42;
          this.courier.root.position.set(
            runner.worldX - fx * recoil,
            groundSettleY,
            runner.worldZ - fz * recoil
          );
          this.courier.root.rotation.y = yaw + 0.28 * k0;
          this.courier.root.rotation.z *= (1 - Math.min(1, capDt * 12));
          this.courier.update(capDt, { speed: 0, mode: 'stumble', lean: -0.22 * (1 - k0), y: groundSettleY, groundY: 0 });
        } else {
          // Beat 2 & 3: Collar-yank & busted standoff under flashing siren light
          const grabRaw = Math.min(1, (tOut - 0.38) / 0.48);
          const k = grabRaw * grabRaw * (3 - 2 * grabRaw);
          const yankBump = Math.sin(Math.min(Math.PI, grabRaw * Math.PI)) * 0.14;
          const settleX = runner.worldX - fx * (0.42 - 0.14 * k) + clx * (0.16 * k);
          const settleZ = runner.worldZ - fz * (0.42 - 0.14 * k) + clz * (0.16 * k);
          this.courier.root.position.set(settleX, 0, settleZ);
          this.courier.root.rotation.y = yaw + 0.28 + 0.34 * k + Math.sin(tOut * 2.6) * 0.05 * k;
          this.courier.root.rotation.z = -yankBump * 0.35;
          this.courier.update(capDt, { speed: 0, mode: 'captured', captureBlend: k, flipBlend: 0, lean: 0, y: 0, groundY: 0 });
        }
      } else {
        this.courier.root.position.set(runner.worldX, runner.y, runner.worldZ);
        this.courier.update(dt, { speed: 0, mode: 'crash', lean: 0, y: runner.y, groundY: 0 });
      }
    } else {
      let stealOffsetX = 0;
      let stealYaw = 0;
      let stealLean = 0;
      let hoistBlend = 0;
      if (openingBeat === 'steal') {
        stealOffsetX = 1.68;
        stealYaw = 0.44;
        hoistBlend = 1;
      } else if (openingBeat === 'spot') {
        const sk = Math.min(1, Math.max(0, (tElapsed - 1.35) / 1.95));
        const smoothSk = sk * sk * (3 - 2 * sk);
        stealOffsetX = 1.68 * (1 - smoothSk);
        const pivot = Math.min(1, sk / 0.22);
        const dirTurn = -0.24 * Math.sin(sk * Math.PI);
        stealYaw = 0.44 * (1 - pivot) + dirTurn * pivot;
        stealLean = -0.34 * Math.sin(sk * Math.PI);
        if (sk < 0.52) hoistBlend = 1;
        else {
          const hk = (sk - 0.52) / 0.48;
          hoistBlend = 1 - hk * hk * (3 - 2 * hk);
        }
      }
      this._openingOffsetX = stealOffsetX;
      const targetBodyYaw = HEADINGS[runner.heading & 3].yaw + stealYaw;
      this.runnerVisualYaw = (this.runnerVisualYaw ?? 0) + shortestAngleDelta(this.runnerVisualYaw ?? 0, targetBodyYaw) * (1 - Math.exp(-18 * dt));
      this.courier.root.position.set(runner.worldX + stealOffsetX, runner.y, runner.worldZ);
      this.courier.root.rotation.y = this.runnerVisualYaw;

      if (!this.chaseTrail) this.chaseTrail = [];
      const lastPt = this.chaseTrail[this.chaseTrail.length - 1];
      if (!lastPt || (runner.z - lastPt.dist) >= 0.4) {
        this.chaseTrail.push({ x: runner.worldX, z: runner.worldZ, yaw: this.runnerVisualYaw, dist: runner.z });
        if (this.chaseTrail.length > 95) this.chaseTrail.shift();
      }

      if (Math.hypot(runner.worldX, runner.worldZ) > 400) {
        const sx = runner.worldX, sz = runner.worldZ;
        this.track.shiftOrigin(sx, sz);
        runner.segOriginX -= sx; runner.segOriginZ -= sz;
        runner.worldX -= sx; runner.worldZ -= sz;
        this.camRig.position.x -= sx; this.camRig.position.z -= sz;
        this.courier.root.position.x -= sx; this.courier.root.position.z -= sz;
        if (this.flankOfficer) { this.flankOfficer.root.position.x -= sx; this.flankOfficer.root.position.z -= sz; }
        if (this.flankState) { this.flankState.originX -= sx; this.flankState.originZ -= sz; }
        for (const pt of this.chaseTrail) { pt.x -= sx; pt.z -= sz; }
      }
      const visualSpeed = (runner.effSpeed || runner.speed) * simScale;
      this.courier.update(dt, {
        speed: openingBeat === 'steal' ? 0 : visualSpeed,
        mode: inHoistPhase ? 'opening' : runner.mode,
        openingBeat: openingBeat || undefined,
        stealReach: openingBeat === 'steal' ? Math.min(1, Math.max(0.15, tElapsed / 1.20)) : 0,
        kiteGrabbed: !!this._openingGrabbed,
        hoistBlend,
        lean: inHoistPhase ? stealLean : runner.lean,
        y: runner.y, vy: runner.vy, groundY: runner.grounded ? runner.y : 0,
        openingLook: 0.56,
        snatchT: runner.snatchT || 0,
        snatchSide: runner.snatchSide || 1,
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
    }
    this._emitPowerVfx(runner, dt);

    // ghost playback
    if (this.ghost.valid) {
      const f = this.ghost.at(runner.time);
      if (f) {
        this.ghostCourier.root.visible = true;
        this.ghostCourier.root.position.set(f.x, f.y, f.z);
        this.ghostCourier.update(dt, { speed: runner.speed, mode: ghostModeName(f.state), lean: 0, y: f.y, groundY: 0 });
        this.ui.setGhostStatus(runner.z - f.z);
      } else {
        this.ghostCourier.root.visible = false;
        this.ui.setGhostStatus(runner.z - (this.ghost.data.distance || 0));
      }
    }

    this._camera(dt);
    this.env.update(dt, {
      worldX: runner.worldX,
      worldZ: runner.worldZ,
      distanceZ: runner.z,
      playerZ: runner.worldZ,
      speed: runner.speed,
      reducedEffects: this.quality === CONFIG.quality.low
    });

    const k = (runner.speed - CONFIG.run.startSpeed) / (CONFIG.run.maxSpeed - CONFIG.run.startSpeed);
    this.audio.setIntensity(Math.max(0, Math.min(1, k)));

    this.ui.setHud({
      distance: runner.z, score: this.accumScore,
      best: this.profile.stats.bestScore, capsules: runner.stats.capsules,
      mult: (this.power?.scoreMultiplier || 1) * (this.runWordHuntMultiplier || 1) * (this.profile.missionMultiplier || 1)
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
  }

  _updateIdle(dt) {
    // Home / results / pause: keep the world alive but cheap, and let the
    // courier idle in frame so the character is visible before the first run.
    this.courier.root.position.set(LANE_X[1], 0, 0);
    this.courier.update(dt, { speed: 0, mode: this.state === STATE.RESULTS ? 'pose' : 'pose', lean: 0, y: 0, groundY: 0 });
    this.vfx?.update(dt);
    this.env.update(dt, { playerZ: 0, speed: 0, reducedEffects: true });
    if (this.state === STATE.HOME || this.state === STATE.TUTORIAL) {
      this.track.ensureAhead(0, CONFIG.run.startSpeed);
      this.track.update(dt, 0, 0);
    }
    this._camera(dt, true);
    if (this.state === STATE.RESULTS || this.state === STATE.PAUSE) this.track.update(dt, this.runner.z, 0);
  }

  /**
   * Place the Surge relative to the courier.
   *
   * Everything is positioned by `threat` (0 comfortable, 1 about to be taken)
   * rather than raw metres, so the flood reaches the courier's heels exactly
   * as the meter empties, and all of it sits at the edges of the frame.
   */
  _placeSurgeWall(dt, surge) {
    const w = this.surgeWall;
    const u = w.userData;
    const threat = surge.threat;
    if (this.state === STATE.RUN) this._placePursuer(dt, surge);
    if (this.state === STATE.RUN) this._updateFlankOfficer(dt);
    const show = threat > 0.02 && this.state === STATE.RUN;
    w.visible = show;
    if (!show) return;

    const z = this.runner.worldZ;
    const t = this.track.time || 0;
    w.position.set(this.runner.worldX, 0, 0);

    // Flood: leading edge from ~17 m back at first warning to the heels at 1.
    const lead = z - (1 - threat) * 17 - 1.2;
    u.flood.position.set(0, 0, lead);
    u.edge.position.y = Math.sin(t * 5) * 0.08;
    u.waterMat.opacity = 0.55 + threat * 0.35;
    u.foamMat.emissiveIntensity = 0.4 + threat * 1.2;

    // Crest: swings in from above once it is genuinely close.
    const crestOn = threat > 0.42;
    u.crest.visible = crestOn;
    if (crestOn) {
      // Kept high and set back: pulled any lower it hangs over the lens and
      // the foam reads as cloud sitting on the HUD rather than a wave behind.
      const k = (threat - 0.42) / 0.58;
      u.crest.position.set(0, 14 - k * 3.4 + Math.sin(t * 1.6) * 0.25, z - 7.5 + k * 2.0);
      u.crest.rotation.x = -0.5 + k * 0.28;
      u.crest.scale.setScalar(0.8);
      const flash = Math.sin(t * 9) > 0 ? 2.4 : 0.4;
      for (const l of u.lamps) l.material.emissiveIntensity = flash;
    }

    // Wake: debris overtaking down both sides, faster as it closes. Dropped
    // entirely on the low tier, where it is the least legible part anyway.
    u.wake.visible = this.quality.surgeDetail !== 'lite';
    if (!u.wake.visible) return;
    u.wake.position.z = z;
    for (const d of u.debris) {
      d.obj.position.z += dt * (d.speed * (0.4 + threat * 1.6));
      if (d.obj.position.z > 6) d.obj.position.z = -16 - Math.random() * 6;
      d.obj.position.y = 0.5 + Math.abs(Math.sin(t * 2 + d.offset)) * 2.2 * (0.4 + threat);
      d.obj.rotation.x += dt * 2.2;
      d.obj.rotation.z += dt * 1.4;
      d.obj.visible = threat > 0.25;
    }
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
  _placePursuer(dt, surge) {
    const p = this.pursuer;
    const w = this.warden;
    if (this.state !== STATE.RUN) return;
    if (p) p.root.visible = true;
    if (w) w.root.visible = true;

    const r = this.runner;
    // Crash outro: Chacha Rasheed sprints up beside Rumi & hoists him upside down by the ankle while Sheru barks!
    if (!r.alive && r.crashKind !== 'fall') {
      const tOut = this.outroT || 0;
      const yaw = this.runnerVisualYaw ?? HEADINGS[r.heading & 3].yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const clx = Math.cos(yaw), clz = -Math.sin(yaw);
      const wTargetX = r.worldX - clx * 0.58 - fx * 0.12;
      const wTargetZ = r.worldZ - clz * 0.58 - fz * 0.12;
      const pTargetX = r.worldX + clx * 0.92 - fx * 0.08;
      const pTargetZ = r.worldZ + clz * 0.92 - fz * 0.08;
      const grab = tOut < 0.36 ? 0 : Math.min(1, (tOut - 0.36) / 0.48);
      if (w) {
        w.root.visible = true;
        const rateW = tOut < 0.36 ? Math.min(1, dt * 14) : Math.min(1, dt * 16);
        w.root.position.x += (wTargetX - w.root.position.x) * rateW;
        w.root.position.z += (wTargetZ - w.root.position.z) * rateW;
        w.root.position.y = 0;
        w.root.rotation.y += shortestAngleDelta(w.root.rotation.y, yaw + (tOut < 0.36 ? 0.22 : 0.78)) * Math.min(1, dt * 14);
        w.update(Math.min(dt, 0.033), {
          speed: tOut < 0.36 ? 14.5 : 0,
          mode: tOut < 0.36 ? 'run' : 'capture',
          grabBlend: grab,
          alertActive: tOut >= 0.36,
          y: 0, groundY: 0
        });
      }
      if (p) {
        p.root.visible = true;
        const rateP = tOut < 0.42 ? Math.min(1, dt * 11) : Math.min(1, dt * 9);
        p.root.position.x += (pTargetX - p.root.position.x) * rateP;
        p.root.position.z += (pTargetZ - p.root.position.z) * rateP;
        p.root.position.y = 0;
        p.root.rotation.y += shortestAngleDelta(p.root.rotation.y, yaw - (tOut < 0.42 ? 0.14 : 0.65)) * Math.min(1, dt * 11);
        p.update(dt, {
          speed: tOut < 0.42 ? 13.5 : 0,
          mode: tOut < 0.42 ? 'run' : 'capture',
          y: 0, groundY: 0
        });
      }
      return;
    }

    if (this.chaseHeat > 0) this.chaseHeat = Math.max(0, this.chaseHeat - dt);
    const inIntro = (this.openingT || 0) > 0 || this.runner.time < 2.2;
    const stumbling = r.stumbleT > 0;
    const hot = (r.chaserHotT || 0) > 0.05 || (this.chaseHeat || 0) > 0.15 || stumbling || surge.threat > 0.45;
    const pullingAhead = !(inIntro || hot);
    const wantBack = stumbling ? 1.78 : ((this.openingT || 0) > 1.85 ? 2.15 : (hot || inIntro ? 2.45 : 11.4));
    if (this.pursuerBack == null) this.pursuerBack = 2.15;
    const rate = stumbling ? 7.5 : (hot || inIntro ? 4.4 : 0.85);
    this.pursuerBack += (wantBack - this.pursuerBack) * Math.min(1, dt * rate);
    const back = this.pursuerBack;
    const onScreen = back < 9.2;
    if (w) w.root.visible = onScreen;
    if (p) p.root.visible = onScreen;
    if (!onScreen) return;

    const wantDist = r.z - back;
    let pt = null;
    if (this.chaseTrail?.length) {
      for (let i = this.chaseTrail.length - 1; i >= 0; i--) {
        pt = this.chaseTrail[i];
        if (pt.dist <= wantDist) break;
      }
    }
    const hNow = HEADINGS[r.heading & 3];
    const cx = pt ? pt.x : (r.worldX - hNow.fx * back);
    const cz = pt ? pt.z : (r.worldZ - hNow.fz * back);
    const cyaw = pt ? pt.yaw : hNow.yaw;
    const clx = Math.cos(cyaw), clz = -Math.sin(cyaw);

    const dur = CONFIG.move.openingDuration || 5.4;
    const tElapsed = Math.max(0, dur - (this.openingT || 0));
    const inOpening = (this.openingT || 0) > 0;
    const openingBeat = !inOpening ? null : (tElapsed < 1.35 ? 'steal' : (tElapsed < 3.30 ? 'spot' : 'chase'));

    if (w) {
      if (openingBeat === 'steal') {
        const walkK = Math.min(1, tElapsed / 1.35);
        const ws = walkK * walkK * (3 - 2 * walkK);
        const wx = -2.15 + ws * 1.50;
        const wz = -3.35 + ws * 1.40;
        w.root.position.set(wx, 0, wz);
        w.root.rotation.y = 0.62 * (1 - ws) + 0.24 * ws;
        w.update(dt, { speed: 1.55, mode: 'walk', alertActive: false, y: 0, groundY: 0 });
      } else if (openingBeat === 'spot' && tElapsed < 2.25) {
        // Planted firmly in world space (NOT dragged with runner.worldZ!) blowing whistle
        w.root.position.set(-0.65, 0, -1.95);
        w.root.rotation.y = 0.28;
        w.update(dt, { speed: 0, mode: 'alert', alertActive: true, y: 0, groundY: 0 });
      } else if (openingBeat === 'spot') {
        // Break into sprint after spotting the runner!
        const wdx = (cx - clx * 0.42) - w.root.position.x;
        const wdz = cz - w.root.position.z;
        w.root.position.x += wdx * Math.min(1, dt * 6.5);
        w.root.position.z += wdz * Math.min(1, dt * 6.5);
        w.root.position.y = 0;
        w.root.rotation.y += shortestAngleDelta(w.root.rotation.y, cyaw) * Math.min(1, dt * 8);
        w.update(dt, { speed: Math.max(7.5, (r.effSpeed || r.speed) * 0.95), mode: 'run', alertActive: true, y: 0, groundY: 0 });
      } else {
        const wOffX = inOpening ? -clx * 0.42 : 0;
        const wdx = (cx + wOffX) - w.root.position.x;
        const wdz = cz - w.root.position.z;
        w.root.position.x += wdx * Math.min(1, dt * 8.5);
        w.root.position.z += wdz * Math.min(1, dt * 8.5);
        w.root.position.y = 0;
        w.root.rotation.y += shortestAngleDelta(w.root.rotation.y, cyaw) * Math.min(1, dt * 8);
        const wLat = wdx * clx + wdz * clz;
        w.update(dt, {
          speed: Math.max(8, (r.effSpeed || r.speed) * (pullingAhead ? 0.85 : 1.15)),
          mode: 'run',
          alertActive: stumbling,
          lean: Math.max(-1, Math.min(1, wLat * 0.4)),
          y: 0, groundY: 0
        });
      }
    }

    if (p) {
      if (openingBeat === 'steal') {
        const walkK = Math.min(1, tElapsed / 1.35);
        const ws = walkK * walkK * (3 - 2 * walkK);
        const px = -2.92 + ws * 1.50;
        const pz = -3.10 + ws * 1.40;
        p.root.position.set(px, 0, pz);
        p.root.rotation.y = 0.56 * (1 - ws) + 0.22 * ws;
        p.update(dt, { speed: 1.55, mode: 'walk', lean: 0, y: 0, groundY: 0 });
      } else if (openingBeat === 'spot' && tElapsed < 2.25) {
        // Planted firmly in world space barking on the taut curved leather leash (ZERO sliding!)
        p.root.position.set(-1.42, 0, -1.70);
        p.root.rotation.y = 0.24;
        p.update(dt, { speed: 0, mode: 'alert', lean: 0, y: 0, groundY: 0 });
      } else if (openingBeat === 'spot') {
        // Unleashed! Transitions smoothly into full gallop chasing beside Warden
        const pxTarget = cx - clx * 0.82 + Math.sin(cyaw) * 0.48;
        const pzTarget = cz - clz * 0.82 + Math.cos(cyaw) * 0.48;
        const pdx = pxTarget - p.root.position.x;
        const pdz = pzTarget - p.root.position.z;
        p.root.position.x += pdx * Math.min(1, dt * 6.2);
        p.root.position.z += pdz * Math.min(1, dt * 6.2);
        p.root.position.y = 0;
        p.root.rotation.y += shortestAngleDelta(p.root.rotation.y, cyaw) * Math.min(1, dt * 8);
        p.update(dt, { speed: Math.max(8.5, (r.effSpeed || r.speed) * 1.1), mode: 'run', lean: 0, y: 0, groundY: 0 });
      } else {
        const pxTarget = cx - clx * 0.82 + Math.sin(cyaw) * 0.48;
        const pzTarget = cz - clz * 0.82 + Math.cos(cyaw) * 0.48;
        const pdx = pxTarget - p.root.position.x;
        const pdz = pzTarget - p.root.position.z;
        p.root.position.x += pdx * Math.min(1, dt * 7.6);
        p.root.position.z += pdz * Math.min(1, dt * 7.6);
        p.root.position.y = 0;
        p.root.rotation.y += shortestAngleDelta(p.root.rotation.y, cyaw) * Math.min(1, dt * 7.8);
        const pLat = pdx * clx + pdz * clz;
        p.update(dt, {
          speed: Math.max(9, (r.effSpeed || r.speed) * 1.22),
          mode: 'run',
          lean: Math.max(-1, Math.min(1, pLat * 0.4)),
          y: 0, groundY: 0
        });
      }
    }

    // Detailed 3D curved saddle-leather K-9 leash (catenary strap + brass snap-hook + wrist handle loop)
    const showLeash = !!w && !!p && (openingBeat === 'steal' || (openingBeat === 'spot' && tElapsed < 2.25));
    if (showLeash) {
      if (!this._dogLeash) {
        const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4a2410, roughness: 0.52, metalness: 0.08 });
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.24, metalness: 0.88 });
        const leashGroup = new THREE.Group();
        const strapMesh = new THREE.Mesh(new THREE.BufferGeometry(), leatherMat);
        const handleLoop = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.015, 8, 16), leatherMat);
        const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.075, 10), brassMat);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 6, 12), brassMat);
        leashGroup.add(strapMesh, handleLoop, clasp, ring);
        leashGroup.userData = { strapMesh, handleLoop, clasp, ring };
        this.scene.add(leashGroup);
        this._dogLeash = leashGroup;
        this._tmpLeashA = new THREE.Vector3();
        this._tmpLeashB = new THREE.Vector3();
        this._tmpLeashM = new THREE.Vector3();
        this._tmpLeashCurve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()
        );
      }
      this._dogLeash.visible = true;
      const u = this._dogLeash.userData;
      const wYaw = w.root.rotation.y;
      const pYaw = p.root.rotation.y;
      // Anchor handle directly to Warden's actual left hand bone when available
      if (w.getCaptureGripWorldPos) {
        w.getCaptureGripWorldPos(this._tmpLeashA);
      } else {
        this._tmpLeashA.set(
          w.root.position.x - Math.cos(wYaw) * 0.30 + Math.sin(wYaw) * 0.16,
          1.02,
          w.root.position.z + Math.sin(wYaw) * 0.30 + Math.cos(wYaw) * 0.16
        );
      }
      // Sheru's dorsal K-9 harness brass D-ring
      this._tmpLeashB.set(
        p.root.position.x + Math.sin(pYaw) * 0.22,
        0.84,
        p.root.position.z + Math.cos(pYaw) * 0.22
      );
      // Real gravity sag while walking, snaps tighter & slightly oscillating when barking!
      const isAlert = openingBeat === 'spot';
      const sag = isAlert ? 0.08 : 0.24;
      const sway = Math.sin(performance.now() * (isAlert ? 0.018 : 0.008)) * (isAlert ? 0.03 : 0.045);
      this._tmpLeashM.lerpVectors(this._tmpLeashA, this._tmpLeashB, 0.5);
      this._tmpLeashM.y -= sag;
      this._tmpLeashM.x += sway;
      this._tmpLeashCurve.v0.copy(this._tmpLeashA);
      this._tmpLeashCurve.v1.copy(this._tmpLeashM);
      this._tmpLeashCurve.v2.copy(this._tmpLeashB);
      if (u.strapMesh.geometry) u.strapMesh.geometry.dispose();
      u.strapMesh.geometry = new THREE.TubeGeometry(this._tmpLeashCurve, 12, 0.018, 7, false);
      u.handleLoop.position.copy(this._tmpLeashA);
      u.handleLoop.rotation.y = wYaw + Math.PI / 2;
      u.ring.position.copy(this._tmpLeashB);
      u.clasp.position.lerpVectors(this._tmpLeashB, this._tmpLeashM, 0.08);
      u.clasp.rotation.x = Math.PI / 2;
    } else if (this._dogLeash) {
      this._dogLeash.visible = false;
    }
  }

  /**
   * Flanking patrol intercept: a Punjab Police warden sprints in diagonally from
   * a side street, corner, or intersection when Chacha calls to cut Rumi off!
   */
  _triggerFlankOfficer(reason, sideSign = null, customShout = null) {
    if (this.state !== STATE.RUN || !this.runner.alive) return;
    if (this.flankState && this.flankState.phase !== 'retire') return;
    if (!this.flankOfficer) return;

    const side = sideSign || (Math.random() > 0.5 ? 1 : -1);
    const runner = this.runner;
    const spawnZ = runner.z + 18.0;
    const heading = runner.heading;
    const originX = runner.segOriginX;
    const originZ = runner.segOriginZ;
    const zStart = runner.segZStart;

    let responseShout = customShout;
    if (!responseShout) {
      const shouts = [
        'PATROL WARDEN: "ROK RAHA HOON! CUTTING HIM OFF!"',
        'PATROL WARDEN: "I SEE HIM! BLOCKING THE STREET!"',
        'SUB-INSPECTOR: "INTERCEPTING FROM THE SIDE ALLEY!"'
      ];
      responseShout = shouts[Math.floor(Math.random() * shouts.length)];
    }

    this.flankState = {
      active: true,
      phase: 'intercept',
      side,
      interceptZ: spawnZ,
      latX: side * 5.8,
      targetLatX: side * 1.5,
      progress: 0,
      chaseTimer: 0,
      heading,
      originX,
      originZ,
      zStart,
      responseShout,
      responseTimer: 0.9,
      passedShoutDone: false
    };

    this.bus.emit('sfx', 'whistle');
    const startWp = localToWorld(originX, originZ, heading, spawnZ - zStart, side * 5.8);
    this.flankOfficer.root.position.set(startWp.x, 0, startWp.z);
    const baseYaw = HEADINGS[heading & 3].yaw;
    this.flankOfficer.root.rotation.y = side > 0 ? (baseYaw + Math.PI * 0.72) : (baseYaw - Math.PI * 0.72);
    this.flankOfficer.root.visible = true;
    this.flankOfficer.update(0.016, { speed: 8.5, mode: 'run', alertActive: true, y: 0, groundY: 0 });
  }

  _updateFlankOfficer(dt) {
    if (!this.flankState || !this.flankState.active || !this.flankOfficer) {
      if (this.flankOfficer) this.flankOfficer.root.visible = false;
      return;
    }

    const fs = this.flankState;
    const r = this.runner;

    // Delayed radio confirmation
    if (fs.responseTimer > 0) {
      fs.responseTimer -= dt;
      if (fs.responseTimer <= 0 && fs.responseShout) {
        this.ui.showOfficerCallout?.(fs.responseShout, 'PATROL WARDEN');
        fs.responseShout = null;
      }
    }

    if (fs.phase === 'intercept') {
      // Runs inward diagonally from sidewalk toward road
      fs.progress = Math.min(1, fs.progress + dt * 1.35);
      fs.latX = (fs.side * 5.8) + (fs.targetLatX - fs.side * 5.8) * Math.sin(fs.progress * Math.PI * 0.5);

      const wp = localToWorld(fs.originX, fs.originZ, fs.heading, fs.interceptZ - fs.zStart, fs.latX);
      const baseYaw = HEADINGS[fs.heading & 3].yaw;
      const targetYaw = fs.side > 0 ? (baseYaw + Math.PI * 0.72) : (baseYaw - Math.PI * 0.72);

      this.flankOfficer.root.position.set(wp.x, 0, wp.z);
      this.flankOfficer.root.rotation.y = targetYaw;
      this.flankOfficer.root.visible = true;
      this.flankOfficer.update(dt, { speed: 9.0, mode: 'run', alertActive: true, y: 0, groundY: 0 });

      // When Rumi reaches or passes the intercept point, transition to chase!
      if (r.z >= fs.interceptZ - 0.8) {
        fs.phase = 'chase';
        fs.chaseTimer = 4.5;
        if (!fs.passedShoutDone) {
          fs.passedShoutDone = true;
          this.ui.showOfficerCallout?.('PATROL WARDEN: "OYE HE DIPPED PAST US! SPRINTING AFTER HIM!"', 'PATROL WARDEN');
          this.vfx?.powerBurst(wp.x, 1.2, wp.z, 0xfacc15);
        }
      }
    } else if (fs.phase === 'chase') {
      fs.chaseTimer -= dt;
      const targetBack = 3.6 + (1 - Math.min(1, fs.chaseTimer / 4.5)) * 4.6;
      const wantDist = r.z - targetBack;

      let pt = null;
      if (this.chaseTrail?.length) {
        for (let i = this.chaseTrail.length - 1; i >= 0; i--) {
          pt = this.chaseTrail[i];
          if (pt.dist <= wantDist) break;
        }
      }

      const hNow = HEADINGS[r.heading & 3];
      const cx = pt ? pt.x : (r.worldX - hNow.fx * targetBack);
      const cz = pt ? pt.z : (r.worldZ - hNow.fz * targetBack);
      const cyaw = pt ? pt.yaw : hNow.yaw;
      const clx = Math.cos(cyaw), clz = -Math.sin(cyaw);

      const targetX = cx + clx * (fs.side * 1.35);
      const targetZ = cz + clz * (fs.side * 1.35);

      const dx = targetX - this.flankOfficer.root.position.x;
      const dz = targetZ - this.flankOfficer.root.position.z;
      this.flankOfficer.root.position.x += dx * Math.min(1, dt * 7.5);
      this.flankOfficer.root.position.z += dz * Math.min(1, dt * 7.5);
      this.flankOfficer.root.position.y = 0;
      this.flankOfficer.root.rotation.y += shortestAngleDelta(this.flankOfficer.root.rotation.y, cyaw) * Math.min(1, dt * 8);
      this.flankOfficer.root.visible = targetBack < 11.5;

      this.flankOfficer.update(dt, {
        speed: Math.max(8.5, (r.effSpeed || r.speed) * 1.05),
        mode: 'run',
        alertActive: false,
        y: 0, groundY: 0
      });

      if (fs.chaseTimer <= 0 || targetBack >= 11.0) {
        fs.phase = 'retire';
        this.flankOfficer.root.visible = false;
        fs.active = false;
        this.flankState = null;
      }
    }
  }

  _camera(dt, idle = false) {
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
      const wantX = -1.35 + Math.sin(t * 0.55) * 0.24;
      const wantY = 1.58 + Math.cos(t * 0.7) * 0.05;
      const wantZ = -3.75;
      rig.position.x += (wantX - rig.position.x) * Math.min(1, dt * 4 + 0.15);
      rig.position.y += (wantY - rig.position.y) * Math.min(1, dt * 4 + 0.15);
      rig.position.z += (wantZ - rig.position.z) * Math.min(1, dt * 4 + 0.15);
      this.camera.position.set(0, 0, 0);
      look.set(0.45, 1.38, 6.5);
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    const threat = idle ? 0 : (this.chaser?.state.threat || 0);
    // Live 3D Opening Shahi Gudda Heist Camera (3 beats):
    // Beat 1 (steal): Front close 3/4 view framing Stall + Rumi swiping Golden Shahi Gudda + Chacha & Sheru behind
    // Beat 2 (spot): Slight pan as Rumi hoists kite and Chacha blows whistle ('!' + expanding rings)
    // Beat 3 (chase): Smooth 3D crane-orbit around Rumi directly into the normal gameplay chase view
    if (!idle && (this.openingT || 0) > 0) {
      const dur = CONFIG.move.openingDuration || 5.4;
      const tElapsed = Math.max(0, dur - this.openingT);
      let p = 0;
      let preAngle = 0.20;
      if (tElapsed < 2.85) {
        preAngle = 0.16 + Math.min(1, tElapsed / 2.85) * 0.16;
      } else {
        preAngle = 0.32;
        p = Math.min(1, (tElapsed - 2.85) / Math.max(0.2, dur - 2.85));
      }
      const e = p * p * (3 - 2 * p);
      const lookE = Math.pow(e, 1.35);
      const theta = preAngle + (Math.PI - preAngle) * e;
      const rad = 6.30 + (c.offset.z - 6.30) * e;
      const camY = 1.80 + (c.offset.y - 1.80) * e;
      const trackX = r.worldX + (this._openingOffsetX || 0) * (1 - lookE);
      const camX = trackX + Math.sin(theta) * rad + 0.36 * (1 - e);
      const camZ = r.worldZ + Math.cos(theta) * rad;
      rig.position.set(camX, camY, camZ);
      this.camera.position.set(0, 0, 0);
      look.set(
        trackX + 0.45 * (1 - lookE),
        1.14 + (1.3 - 1.14) * lookE,
        r.worldZ + (-0.55) * (1 - lookE) + c.lookAhead * lookE
      );
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    if (!idle && !r.alive && this.crashAt && r.crashKind !== 'fall') {
      const tO = this.outroT || 0;
      const p = Math.min(1, tO / 0.58);
      const e = p * p * (3 - 2 * p);
      const zoomPunch = Math.sin(Math.min(Math.PI, Math.max(0, (tO - 0.34) / 0.38) * Math.PI)) * 0.32;
      const yaw = this.runnerVisualYaw ?? HEADINGS[r.heading & 3].yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const clx = Math.cos(yaw), clz = -Math.sin(yaw);
      const theta = yaw + Math.PI + (-0.22 - Math.PI) * e;
      const rad = c.offset.z + (3.25 - c.offset.z) * e - zoomPunch;
      const camY = c.offset.y + (1.28 - c.offset.y) * e;
      const targetX = r.worldX - fx * 0.28 * e - clx * 0.14 * e;
      const targetZ = r.worldZ - fz * 0.28 * e - clz * 0.14 * e;
      rig.position.set(
        targetX + Math.sin(theta) * rad,
        camY,
        targetZ + Math.cos(theta) * rad
      );
      this.camera.position.set(0, 0, 0);
      look.set(targetX, 1.05, targetZ);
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
    const inJet = !idle && !!this.power?.jetpack;
    const targetCamYaw = idle ? 0 : HEADINGS[r.heading & 3].yaw;
    this.cameraYaw = (this.cameraYaw ?? 0) + shortestAngleDelta(this.cameraYaw ?? 0, targetCamYaw) * (1 - Math.exp(-16 * dt));
    const camFwdX = Math.sin(this.cameraYaw);
    const camFwdZ = Math.cos(this.cameraYaw);
    const turnPull = (this.turnSweepT || 0) > 0 ? Math.min(1, this.turnSweepT / 0.28) * 1.6 : 0;
    const camDist = Math.max(4.8, (inJet ? 7.2 : c.offset.z) + threat * 1.1 - turnPull);
    const wx = idle ? 0 : r.worldX;
    const wz = idle ? 0 : r.worldZ;
    const wantCamX = wx - camFwdX * camDist;
    const wantCamZ = wz - camFwdZ * camDist;
    rig.position.x += (wantCamX - rig.position.x) * Math.min(1, dt * 16);
    rig.position.z += (wantCamZ - rig.position.z) * Math.min(1, dt * 16);
    const targetY = inJet
      ? (r.y + 1.85)
      : (c.offset.y + (idle ? 0.6 : Math.min(1.4, r.y * 0.45))
        + (idle ? 0 : Math.min(0.45, (r.speed - CONFIG.run.startSpeed) * 0.02)) + threat * 0.5);
    rig.position.y += (targetY - rig.position.y) * Math.min(1, dt * (inJet ? 11 : 6));

    if (this.shake > 0.001) {
      const s = this.shake * (this.profile.settings.reducedShake ? 0.25 : 1);
      this.camera.position.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, 0);
      this.shake *= Math.pow(0.02, dt);
    } else if (this.camera.position.lengthSq() > 0) {
      this.camera.position.set(0, 0, 0);
    }
    // FOV kick: the frame widens as the run speeds up and pulses on Dash / Near-Miss.
    if (!idle) {
      if ((this._nearMissFovT || 0) > 0) this._nearMissFovT = Math.max(0, this._nearMissFovT - dt);
      const nearKick = (this._nearMissFovT || 0) > 0 ? (this._nearMissFovT / 0.24) * 2.6 : 0;
      const k = Math.max(0, Math.min(1, (r.speed - CONFIG.run.startSpeed) / (CONFIG.run.maxSpeed - CONFIG.run.startSpeed)));
      const want = this.baseFov + k * c.fovKick + (this.power?.boost ? c.fovBoostKick : 0) + nearKick;
      if (Math.abs(this.camera.fov - want) > 0.05) {
        this.camera.fov += (want - this.camera.fov) * Math.min(1, dt * 4);
        this.camera.updateProjectionMatrix();
      }
    }

    let turnRoll = 0;
    let turnYawX = 0;
    if (!idle) {
      if (this.turnSweepT > 0) {
        this.turnSweepT = Math.max(0, this.turnSweepT - dt);
        const p = 1 - (this.turnSweepT / 0.48);
        const whip = Math.sin(p * Math.PI);
        turnRoll = whip * 0.28 * (this.turnSweepDir || 1);
        turnYawX = whip * 18.0 * (this.turnSweepDir || 1);
        rig.position.x -= whip * 3.2 * (this.turnSweepDir || 1);
      }
      const wantRoll = r.lean * 0.042 + turnRoll;
      this.camRoll = (this.camRoll || 0) + (wantRoll - (this.camRoll || 0)) * Math.min(1, dt * 8);
    } else {
      this.camRoll = 0;
    }
    const lookDist = inJet ? 11.5 : c.lookAhead;
    look.set(
      wx + camFwdX * lookDist,
      inJet ? (r.y + 0.35) : (1.3 + (idle ? 0.35 : r.y * 0.28)),
      wz + camFwdZ * lookDist
    );
    this.camera.parent.updateMatrixWorld();
    this.camera.lookAt(look);
    if (!idle && this.camRoll) this.camera.rotation.z += this.camRoll;
  }

  /** Frame-pacing governor: measures FPS and steps quality down once if needed. */
  _governor(dtRaw) {
    if (dtRaw <= 0) return;
    const fps = 1 / dtRaw;
    this.fpsSamples.push(fps);
    if (this.fpsSamples.length > 60) this.fpsSamples.shift();
    const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;

    if (this.profile.settings.showFps && this.frame % 10 === 0) {
      const mem = performance.memory ? ` heap ${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)}MB` : '';
      const p = this.track.poolStats;
      this.ui.setFps(
        `${avg.toFixed(0)} fps${mem}\nsegs ${this.track.segments.length} obs ${p.blocker.live + p.low.live + p.over.live + p.gap.live}\n` +
        `pool created ${p.blocker.created + p.low.created + p.over.created + p.gap.created + p.capsule.created}\n` +
        `q ${this.qualityName()} seed ${this.seed ?? '-'}`
      );
    }

    if (this.profile.settings.quality !== 'auto' || this.state !== STATE.RUN) return;
    if (avg < CONFIG.perf.lowFpsThreshold) {
      this.lowFpsFor += dtRaw;
      if (this.lowFpsFor > CONFIG.perf.lowFpsSeconds) {
        this.lowFpsFor = 0;
        const order = [CONFIG.quality.high, CONFIG.quality.medium, CONFIG.quality.low];
        const i = order.indexOf(this.quality);
        if (i === order.length - 1 && this.post?.enabled) {
          // Already on the lowest tier and still dropping frames: shed the
          // whole post-processing stack rather than let the game stutter.
          // The game is flatter but completely playable.
          this.post.enabled = false;
          log.warn(`frame pacing still low (${avg.toFixed(0)} fps) — post-processing disabled`);
          this.ui.toast('EFFECTS OFF', 'warn');
        } else if (i >= 0 && i < order.length - 1) {
          this.quality = order[i + 1];
          this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, this.quality.pixelRatioCap));
          this.renderer.shadowMap.enabled = this.quality.shadows;
          this.env.setQuality(this.quality);
          this.track.setQuality(this.quality);
          this.post.setQuality(this.quality);
          log.warn(`frame pacing low (${avg.toFixed(0)} fps) — dropped to ${this.qualityName()} quality`);
          this.ui.toast('GRAPHICS LOWERED', 'warn');
        }
      }
    } else {
      this.lowFpsFor = Math.max(0, this.lowFpsFor - dtRaw);
    }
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
