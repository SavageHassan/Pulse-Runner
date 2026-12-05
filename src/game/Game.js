import { HEADINGS, shortestAngleDelta } from './DirectionSystem.js';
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
import { CharacterRig, loadCharacterModel } from '../world/CharacterRig.js';
import { preloadDropInModels, getDropInGltf } from '../world/ModelRegistry.js';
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
    if (this.warden) { this.warden.root.visible = false; this.warden.root.position.set(0, 0, -14); }
    if (this.pursuer) { this.pursuer.root.visible = false; this.pursuer.root.position.set(0, 0, -15); }
  }

  // =================================================================== init
  _initRenderer() {
    const quality = this._resolveQuality();
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: quality !== CONFIG.quality.low, powerPreference: 'high-performance',
      alpha: false, stencil: false
    });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, quality.pixelRatioCap));
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.quality = quality;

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
    // Auto: a conservative guess from device signals, then the runtime governor
    // adjusts from measured frame pacing.
    const mem = navigator.deviceMemory || navigator.hardwareConcurrency || 4;
    const dpr = globalThis.devicePixelRatio || 1;
    // Judge the panel by its physical pixels, not CSS pixels: a modern phone is
    // ~375 CSS px wide but pushes 2-3x that many pixels, and it should not be
    // treated as a weak device just for being narrow.
    const physicalShortSide = Math.min(innerWidth, innerHeight) * dpr;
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
    loadCharacterModel().then((gltf) => { if (gltf) this._useRigs(gltf); });
    preloadDropInModels().then(() => {
      if (this.track?.propCache) { for (const k of ['haveli0','haveli1','haveli2','haveli3','chaiDhaba','anarkali','neonTower0']) delete this.track.propCache[k]; }
      const wGltf = getDropInGltf('warden');
      if (wGltf && this.warden) {
        const pos = this.warden.root.position.clone();
        const vis = this.warden.root.visible;
        this.scene.remove(this.warden.root);
        this.warden.dispose?.();
        this.warden = new CharacterRig(wGltf, { pursuer: true, cosmeticId: 'storm-courier' });
        this.warden.root.position.copy(pos);
        this.warden.root.visible = vis;
        this.scene.add(this.warden.root);
      }
    });

    // The pursuer is a wild animal, not a second courier. It exists from the
    // first frame rather than waiting on any model load.
    this.pursuer = new Animal3D(this.materials);
    this.pursuer.root.scale.setScalar(0.46);
    this.pursuer.root.visible = false;
    this.scene.add(this.pursuer.root);

    this.warden = new Character3D(this.materials, 'harbor-standard', { role: 'warden' });
    this.warden.root.scale.setScalar(0.94);
    this.warden.root.visible = false;
    this.scene.add(this.warden.root);
    this.vfx = new VFX(this.scene);

    this.resize();
    if (typeof window !== "undefined") window.__game = this;
  }

  /** Replace the primitive stand-ins with the rigged, animated character. */
  _useRigs(gltf) {
    try {
      const id = this.profile.cosmetics.selected;
      const swap = (old, opts) => {
        this.scene.remove(old.root);
        old.dispose?.();
        const rig = new CharacterRig(gltf, { cosmeticId: id, ...opts });
        this.scene.add(rig.root);
        return rig;
      };
      this.courier = swap(this.courier, {});
      this.ghostCourier = swap(this.ghostCourier, { ghost: true });
      this.ghostCourier.root.visible = false;


      this.usingRigs = true;
      this.courier.setState(this.state === STATE.RUN ? 'run' : 'pose');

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
      const tag = auto === 'jetpack' ? '🚀 AUTO-TURN:' : auto === 'shield' ? '🛡 SHIELD TURN:' : (wentLeft ? '↰' : '↱');
      this.ui.arcadePop?.(`${tag} ${nextNode.name.toUpperCase()}!`, 'combo');
      this.ui.setHud?.({ beat: nextNode.name.toUpperCase() });
      this.ui.updateMiniMap?.(this.mapNode, this.mapVisited, frame.newHeading);
      this.ui.showOfficerCallout?.(`CHACHA RASHEED: "OYE! ${nextNode.name.toUpperCase()} KI TARAF MUR GAYA!!"`);
      this.bus.emit('sfx', 'fork');
    });

    on('ui:map', () => this._openCityMap());
    on('ui:play', () => {
      if (!this.profile.storySeen && this.state === STATE.HOME) {
        this.profile.storySeen = true;
        this.store.save();
        this.ui.playCutscene(() => this.startRun());
      } else {
        this.startRun();
      }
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
      this.ui.toast('🔥 LAHORE RUSH! 2X SCORE + MAGNET!', 'good');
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
      const mult = this._currentReward() * this.power.scoreMultiplier;
      this.accumScore += CONFIG.run.capsuleScore * mult;
      this.chaser.push(CONFIG.chaser.capsulePush);
      this.power.addRush(3.5);
      this.bus.emit('sfx', 'capsule');
      this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.0, this.runner.worldZ);
      this._haptic(8);
    });
    on('snatch', ({ item }) => {
      const pts = (item.pts || 150) * this.power.scoreMultiplier * (this.comboMult || 1);
      this.accumScore += pts;
      this.runCoins = (this.runCoins || 0) + (item.coins || 5);
      this.chaseHeat = Math.min(7.0, (this.chaseHeat || 0) + 4.5);
      this.chaser.penalise(2.2);
      this.bus.emit('sfx', 'powerup');
      this.vfx?.coinBurst(this.runner.worldX, this.runner.y + 1.1, this.runner.worldZ);
      this.ui.arcadePop?.(`SNATCHED ${item.label}! +${pts}`, 'combo');
      this.ui.showOfficerCallout?.(item.shout);
    });

    on('nearMiss', () => {
      this.accumScore += CONFIG.run.nearMissScore * this.power.scoreMultiplier;
      this.chaser.push(CONFIG.chaser.nearMissPush);
      this.power.addRush(14);
      this.bus.emit('sfx', 'nearMiss');
    });
    on('powerupPickup', ({ kind }) => {
      this.power.grant(kind);
      if (kind === 'boost') {
        // Banked, not spent: the Surge is pushed back when it is *fired*.
        this.ui.toast(t(this._dashHinted ? 'toast.boost' : 'toast.dashBanked'), 'good');
        this._dashHinted = true;
      } else {
        this.ui.toast(t(`toast.${kind === 'shield' ? 'shieldGot' : kind}`), 'ghost');
      }
      this.bus.emit('sfx', 'pb');
      this._haptic(16);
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
      this.hitFlash = 1;
      this.shake = this.profile.settings.reducedShake ? 0.2 : 1.1;
      this.bus.emit('sfx', 'surge');
      this._haptic([60, 40, 120]);
    });
    on('land', ({ impact }) => {
      this.vfx?.dustPuff(this.runner.worldX, 0, this.runner.worldZ, impact > 10 ? 8 : 4);
      // Scale the squash by how hard the landing was, capped so a dive reads
      // heavier than a hop without turning the courier into a pancake.
      this.squash = Math.min(1, impact / 16);
    });
    on('stumble', () => {
      this.bus.emit('sfx', 'stumble');
      this.hitFlash = 0.55;
      this.hitStop = CONFIG.juice.hitStopStumble;
      this.chaser.penalise(CONFIG.chaser.stumblePenalty);
      this.ui.toast(t('toast.stumble'), 'warn');
      this.shake = this.profile.settings.reducedShake ? 0.1 : 0.4;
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
    this.courier.setCosmetic?.(id);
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
    this.store.save();
    this.ui.setHome(this.profile, this._notices());
    this.ui.renderGoals(this.goals, (goal) => this._claimGoal(goal));
    this.ui.toast(`+${g.reward} COINS CLAIMED!`, 'good');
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
    this.runner.revive();
    this.chaser.push(14);
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.audio.resume();
    this.state = STATE.RUN;
    this.runActive = true;
    this.ui.toast('⚡ REVIVED! KEEP RUNNING!', 'good');
  }

  _selectCosmetic(id) {
    if (!this.profile.cosmetics.owned.includes(id)) return;
    this.profile.cosmetics.selected = id;
    this.courier.setCosmetic(id);
    this.store.save();
    this.ui.renderCosmetics(this.profile, (i) => this._selectCosmetic(i));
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
    this.track.overrideBeat = (LAHORE_NODES[this.mapNode]?.beat) || null;
    this.runner.reset();
    this.recorder.reset(this.seed);
    this.accumScore = 0;
    this.shake = 0;
    this.crashAt = 0;
    this.cleanRunStart = 0;
    this.riskForks = 0;
    this.power.reset();
    this.chaser.reset();
    this.squash = 0;
    this.hitStop = 0;
    this.courier.root.scale.set(1, 1, 1);
    this.surgeWall.visible = false;
    if (this.warden) { this.warden.root.visible = true; this.warden.root.position.set(0, 0, -2.2); this.warden.root.rotation.y = 0; }
    if (this.pursuer) { this.pursuer.root.visible = true; this.pursuer.root.position.set(0.68, 0, -2.45); this.pursuer.root.rotation.y = 0; }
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
    this.ui.setHud({ distance: 0, score: 0, best: this.profile.stats.bestScore, capsules: 0, beat: (LAHORE_NODES[this.mapNode]?.name) || 'Lahore Junction' });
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
    this.pursuerBack = 2.65;
    this.ui.showGame();
    this.input.clear();
    this.input.setEnabled(true);
    this.audio.startMusic();
    this.state = STATE.RUN;
    this.runActive = true;
    this.power.setUpgrades(this.profile.upgrades);
    this.introT = 0.55;
    this.audio.play?.('stumble');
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
    this._hideChaseUi();
    this.courier.setState('pose');
    if (this.warden) { this.warden.root.visible = false; this.warden.root.position.set(0, 0, -14); }
    if (this.pursuer) { this.pursuer.root.visible = false; this.pursuer.root.position.set(0, 0, -15); }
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
    this.ui.showResults({
      score: Math.floor(this.accumScore), distance, capsules: caps,
      best: stats.bestScore, isPB, notes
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
    if (this.power?.jetpack && this.runner.z + 90 > (this._skyCoinsUntil || 0)) {
      const fromZ = Math.max(this.runner.z, this._skyCoinsUntil || 0);
      this.track.spawnSkyCoins?.(fromZ, 140);
      this._skyCoinsUntil = fromZ + 140;
    }
    if (this.coinStreakT > 0) {
      this.coinStreakT -= dt;
      if (this.coinStreakT <= 0) { this.coinStreak = 0; this.comboMult = 1;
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
    this.pursuerBack = 2.65; }
    }
    this.ui.setCombo?.(this.comboMult || 1, this.coinStreak || 0);
    this.ui.setSpeedLines?.(!!(this.power?.boost || this.power?.jetpack || this.power?.rickshaw));
    const _activeNode = LAHORE_NODES[this.mapNode]; this.ui.setHud({ beat: (_activeNode ? _activeNode.name : beat.name).toUpperCase() });
    this.env.setBeat(beat.id);
    if (this.state === STATE.RUN) {
      const lines = {
        market:  'RUKO! DROP THAT PAINTED PACKAGE!',
        flooded: 'HE TURNED INTO OLD LAHORE & ANARKALI!',
        viaduct: 'CUT HIM OFF ALONG CANAL & MALL ROAD!',
        seawall: 'HE IS ON THE ORANGE LINE TRACKS — STOP HIM!',
        surge:   'FOOD STREET NIGHT — DON\'T LET HIM ESCAPE!'
      };
      if (lines[beat.id]) this.ui.showOfficerCallout?.(lines[beat.id]);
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
    runner.update(dt, this.input, this.track);
    this.input.pollGamepad();

    this.track.ensureAhead(runner.z, runner.speed);
    this.track.update(dt, runner.z, runner.speed);
    // District changes ONLY when you turn at a Lahore Chowk Roundabout!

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
        * this._currentReward() * this.power.scoreMultiplier;
      this.recorder.update(dt, runner);
    }

    // Dash is consumed here, not in the Runner: it is not a movement input,
    // and the Runner's queue pass deliberately leaves it alone.
    if (this.input.take((a) => a === ACTIONS.DASH)) this._fireDash();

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

    // courier animation + placement
    const targetBodyYaw = HEADINGS[runner.heading & 3].yaw;
    this.runnerVisualYaw = (this.runnerVisualYaw ?? 0) + shortestAngleDelta(this.runnerVisualYaw ?? 0, targetBodyYaw) * (1 - Math.exp(-18 * dt));
    this.courier.root.position.set(runner.worldX, runner.y, runner.worldZ);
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
      for (const pt of this.chaseTrail) { pt.x -= sx; pt.z -= sz; }
    }
    this.courier.update(dt, {
      speed: runner.speed, mode: runner.mode, lean: runner.lean,
      y: runner.y, vy: runner.vy, groundY: 0, jetpack: !!this.power?.jetpack, shield: (this.power?.shield || 0) > 0, magnet: !!this.power?.magnet, rickshaw: !!this.power?.rickshaw, boost: !!this.power?.boost, sneakers: !!this.power?.sneakers
    });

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
      playerZ: runner.z, speed: runner.speed,
      reducedEffects: this.quality === CONFIG.quality.low
    });

    const k = (runner.speed - CONFIG.run.startSpeed) / (CONFIG.run.maxSpeed - CONFIG.run.startSpeed);
    this.audio.setIntensity(Math.max(0, Math.min(1, k)));

    this.ui.setHud({
      distance: runner.z, score: this.accumScore,
      best: this.profile.stats.bestScore, capsules: runner.stats.capsules
    });

    if (!runner.alive && this.crashAt && performance.now() - this.crashAt > 1100) {
      this.endRun('crash');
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
    const show = threat > 0.02 && this.state === STATE.RUN;
    w.visible = show;
    if (!show) return;

    const z = this.runner.z;
    const t = this.track.time || 0;
    w.position.set(0, 0, 0);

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
    // Always visibly chasing behind Rumi! Lunges right up to 1.6m on intro or stumble,
    // settles to 3.4m-4.2m during clean running so you ALWAYS see the Railway Officer & pup pursuing you!
    if (this.chaseHeat > 0) this.chaseHeat = Math.max(0, this.chaseHeat - dt);
    const inIntro = this.runner.time < 2.6;
    const hot = (this.chaseHeat || 0) > 0.15 || r.stumbleT > 0 || surge.threat > 0.45;
    // True Subway Surfers behaviour: visible during opening 2.6s burst, stumble, or roadside snatch heat;
    // drops completely OFF-SCREEN behind the camera during clean running so Rumi & tracks stay unobstructed!
    const pullingAhead = !(inIntro || hot);
    const wantBack = pullingAhead ? 11.2 : 2.95;
    if (this.pursuerBack == null) this.pursuerBack = 2.95;
    // Smooth cinematic transition: Rumi visibly outruns Chacha & Sheru until they pass well behind the camera lens (9.8m)
    const rate = pullingAhead ? 0.92 : 3.4;
    this.pursuerBack += (wantBack - this.pursuerBack) * Math.min(1, dt * rate);
    const back = this.pursuerBack;
    // Only hide once completely behind the camera (camera sits at ~9.8m behind Rumi) so they NEVER pop out mid-frame!
    const onScreen = back < 9.0;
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

    if (w) {
      const wdx = cx - w.root.position.x;
      const wdz = cz - w.root.position.z;
      w.root.position.x += wdx * Math.min(1, dt * 8.5);
      w.root.position.z += wdz * Math.min(1, dt * 8.5);
      w.root.position.y = 0;
      w.root.rotation.y += shortestAngleDelta(w.root.rotation.y, cyaw) * Math.min(1, dt * 8);
      const wLat = wdx * clx + wdz * clz;
      w.update(dt, {
        speed: (r.effSpeed || r.speed) * (pullingAhead ? 0.85 : 1.12),
        mode: 'run',
        lean: Math.max(-1, Math.min(1, wLat * 0.4)),
        y: 0, groundY: 0
      });
    }

    if (p) {
      const pxTarget = cx + clx * 0.75 - Math.sin(cyaw) * 0.25;
      const pzTarget = cz + clz * 0.75 - Math.cos(cyaw) * 0.25;
      const pdx = pxTarget - p.root.position.x;
      const pdz = pzTarget - p.root.position.z;
      p.root.position.x += pdx * Math.min(1, dt * 7.2);
      p.root.position.z += pdz * Math.min(1, dt * 7.2);
      p.root.position.y = 0;
      p.root.rotation.y += shortestAngleDelta(p.root.rotation.y, cyaw) * Math.min(1, dt * 7.5);
      const pLat = pdx * clx + pdz * clz;
      p.update(dt, {
        speed: (r.effSpeed || r.speed) * 1.18,
        mode: 'run',
        lean: Math.max(-1, Math.min(1, pLat * 0.4)),
        y: 0, groundY: 0
      });
    }
  }

  _camera(dt, idle = false) {
    const c = CONFIG.camera;
    const r = this.runner;
    const z = idle ? 0 : r.z;
    const x = idle ? LANE_X[1] : r.x;
    const rig = this.camRig;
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
      const look = new THREE.Vector3(0.45, 1.38, 6.5);
      this.camera.parent.updateMatrixWorld();
      this.camera.lookAt(look);
      return;
    }
    // lateral lag makes a lane change feel like weight shifting, not teleporting
    // As the Surge closes, the camera eases back and down so the wall enters
    // the frame behind the courier instead of being a number on a meter.
    const threat = idle ? 0 : (this.chaser?.state.threat || 0);
    if (!idle && this.introT > 0) {
      this.introT = Math.max(0, this.introT - dt);
      const k = this.introT / 0.55;
      const ease = k * k;
      rig.position.z = z - (c.offset.z - ease * 3.2);
      rig.position.x = x * 0.55 - ease * 1.1;
      rig.position.y = c.offset.y - ease * 2.1;
      const look = new THREE.Vector3(x * 0.3, 1.25, z + c.lookAhead * (1 - ease * 0.35));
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
    const camDist = Math.max(4.8, (inJet ? 8.2 : c.offset.z) + threat * 1.1 - turnPull);
    const wx = idle ? 0 : r.worldX;
    const wz = idle ? 0 : r.worldZ;
    const wantCamX = wx - camFwdX * camDist;
    const wantCamZ = wz - camFwdZ * camDist;
    rig.position.x += (wantCamX - rig.position.x) * Math.min(1, dt * 16);
    rig.position.z += (wantCamZ - rig.position.z) * Math.min(1, dt * 16);
    const targetY = inJet
      ? (r.y + 3.2)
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
    // FOV kick: the frame widens as the run speeds up and again during a
    // Dash, which reads as acceleration without changing the actual speed.
    if (!idle) {
      const k = Math.max(0, Math.min(1, (r.speed - CONFIG.run.startSpeed) / (CONFIG.run.maxSpeed - CONFIG.run.startSpeed)));
      const want = this.baseFov + k * c.fovKick + (this.power?.boost ? c.fovBoostKick : 0);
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
    const lookDist = inJet ? 12.0 : c.lookAhead;
    const look = new THREE.Vector3(
      wx + camFwdX * lookDist,
      inJet ? (r.y + 0.1) : (1.3 + (idle ? 0.35 : r.y * 0.28)),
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
    if (false && avg < CONFIG.perf.lowFpsThreshold) {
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
