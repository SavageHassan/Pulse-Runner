import { deckAt, districtAt, gapRows, pieceAt } from './SetPieces.js';
import { buildCot, buildRoofs, buildWashing } from '../world/SetPieceArt.js';
import * as THREE from 'three';
import { restVendor, updateVendor } from '../world/Vendor.js';
import { WALKS, busyCrowd, pickHabit } from '../world/Bystander.js';
import { CONFIG, LANE_X, SEGMENT_LENGTH, ROW_SPACING, ROWS_PER_SEGMENT } from '../core/Config.js';
import { Pool } from '../core/Pool.js';
import { Rng } from '../core/Rng.js';
import { log } from '../core/Log.js';
import { cellRequirement, CHARS } from './segments.js';
import { solveRows } from './validator.js';
import { KIT, WARN_GLOW } from '../world/WorldKit.js';
import { RAIL } from '../world/RailKit.js';
import { STREET } from '../world/StreetKit.js';
import { LAHORE_SCENERY } from '../world/LahoreScenery.js';
import { LAHORE_CROWD, onCrowdModelsReady, preloadCrowdModels } from '../world/LahoreCrowd.js';
import { getDropInGltf } from '../world/ModelRegistry.js';
import { HEADINGS, turnLeft, turnRight, localToWorld } from './DirectionSystem.js';
import { addOutline } from '../world/Outline.js';

const LANE_W = 2.3;

const _m = new THREE.Matrix4();
const MAX_COINS = 512;
const INK_FAR = 45;
const _box = new THREE.Box3(), _v = new THREE.Vector3();
const COIN_FAR = 170;   // coins are sub-pixel in the fog beyond this
const MAX_TILES = 480;  // ten segments of three lanes; seven are ever live

/** Build-and-outline helper for pooled objects the player has to read fast. */
function outlined(obj, ratio) {
  addOutline(obj, { ratio });
  return obj;
}

const GATES = ['delhiGate', 'footbridge', 'neonArch'];

/** Lamps per 48 m of street: about nine a kilometre, so five take most of one to find. */
const CHIRAG_CHANCE = 0.3, CHIRAG_GAP = 4;   // segments with none after each lamp, about one lamp in 350 m

/**
 * Streams authored segments in front of the player and recycles them behind.
 *
 * Nothing is created during a run: obstacles, props, floor tiles, capsules and
 * fork gantries all come from pools. Collision uses the authored row grid (the
 * same data the validator proves solvable), so what the player sees and what
 * the game tests are guaranteed to agree.
 */
export class Track {
  constructor(scene, materials, generator, quality) {
    this.scene = scene;
    this.M = materials;
    this.gen = generator;
    this.q = quality;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.segments = [];
    this.nextZ = -48;
    this.heading = 0;
    this.cursorX = 0;
    this.cursorZ = -48;
    this.lastBeat = null;
    this.onBeatChange = null;
    this.onForkSpawn = null;

    const P = (f, r, label) => new Pool(f, r, { label, warnAt: CONFIG.perf.poolWarnSize });
    const hide = (o) => { o.visible = false; this.root.remove(o); };
    this.pools = {
      segment: P(() => { const g = new THREE.Group(); return g; }, (g) => { g.visible = true; g.position.set(0, 0, 0); }, 'segment'),
      blocker: P(() => this._variants('blocker'), (o) => { o.visible = true; }, 'blocker'),
      low: P(() => this._variants('low'), (o) => { o.visible = true; o.rotation.set(0, 0, 0); o.position.y = 0; }, 'low'),
      over: P(() => this._variants('over'), (o) => { o.visible = true; }, 'over'),
      gap: P(() => outlined(KIT.buildGapEdge(this.M), 0.03), (o) => { o.visible = true; }, 'gap'),
      // Length is deliberately just under one obstacle row: a car that spanned
      // several rows would cover cells the grid says are passable, and the
      // player would read the picture rather than the truth.
      tram: P(() => RAIL.buildTrainCar(this.M, { livery: this._trainLivery++, length: 5.6 }),
        (o) => { o.visible = true; }, 'tram'),
      capsule: P(() => new THREE.Object3D(), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); }, 'capsule'),
      kerb: P(() => this._makeKerb(), (o) => { o.visible = true; }, 'kerb'),
      pu_magnet: P(() => outlined(KIT.buildPowerup(this.M, 'magnet'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_magnet'),
      pu_shield: P(() => outlined(KIT.buildPowerup(this.M, 'shield'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_shield'),
      pu_boost: P(() => outlined(KIT.buildPowerup(this.M, 'boost'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_boost'),
      pu_double: P(() => outlined(KIT.buildPowerup(this.M, 'double'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_double'),
      pu_jetpack: P(() => outlined(KIT.buildPowerup(this.M, 'jetpack'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0.14, 0); }, 'pu_jetpack'),
      pu_sneakers: P(() => outlined(KIT.buildPowerup(this.M, 'sneakers'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0.45, 0); }, 'pu_sneakers'),
      pu_rickshaw: P(() => outlined(KIT.buildPowerup(this.M, 'rickshaw'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0.38, 0); }, 'pu_rickshaw'),
      pu_cycle: P(() => outlined(KIT.buildPowerup(this.M, 'cycle'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0.42, 0); }, 'pu_cycle'),
      pu_hyper: P(() => outlined(KIT.buildPowerup(this.M, 'hyper'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_hyper'),
      pu_chirag: P(() => outlined(KIT.buildPowerup(this.M, 'chirag'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_chirag'),
      pu_patang: P(() => outlined(KIT.buildPowerup(this.M, 'patang'), 0.05), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.userData.core?.rotation.set(0, 0, 0); }, 'pu_patang'),
      fork: P(() => this._makeForkGantry(), (o) => { o.visible = true; if (o.userData.armLeft) o.userData.armLeft.visible = true; if (o.userData.armRight) o.userData.armRight.visible = true; }, 'fork'),
      mysteryBox: P(() => outlined(KIT.buildMysteryBox(), 0.02), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); }, 'mysteryBox'),
      roofUp: P(() => buildRoofs('up'), (o) => { o.visible = true; }, 'roofUp'),
      roofDown: P(() => buildRoofs('down'), (o) => { o.visible = true; }, 'roofDown'),
      roof: P(() => buildRoofs('flat'), (o) => { o.visible = true; }, 'roof'),
      roof21: P(() => buildRoofs('flat', [21]), (o) => { o.visible = true; }, 'roof21'),
      roof33: P(() => buildRoofs('flat', [33]), (o) => { o.visible = true; }, 'roof33'),
      cot: P(() => outlined(buildCot(), 0.03), (o) => { o.visible = true; o.rotation.set(0, 0, 0); }, 'cot'),
      washing: P(() => outlined(buildWashing(), 0.02), (o) => { o.visible = true; }, 'washing'),
      leap: P(() => new THREE.Object3D(), (o) => { o.visible = true; }, 'leap'),   // the gap itself is cut in the roof
      wordLetter: P(() => KIT.buildWordLetter('L'), (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); }, 'wordLetter')
    };
    this.coinField = KIT.buildCoinField(MAX_COINS);
    this.roadField = STREET.buildRoadField(MAX_TILES);
    this.root.add(...this.coinField, ...this.roadField);
    // One pool per prop kind. Props used to be cloned per segment, which meant
    // a long run kept allocating geometry; they are pooled by kind now, so only
    // the first few of each kind are ever built.
    this.propPools = {};
    this.stallPools = {};
    this._trainLivery = 0;
    this.propCache = {};
    preloadCrowdModels();
    onCrowdModelsReady(() => {
      const roles = ['npcChaiwala', 'npcUncle', 'npcShopper0', 'npcShopper1', 'npcShopper2', 'npcKid'];
      this.stallPools = {};   // their vendors are pedestrians too
      for (const k of roles) {
        delete this.propCache[k];
        if (this.propPools?.[k]) delete this.propPools[k];
      }
      for (const k of roles) {
        // Enough of each to fill the street, so none is built mid-run
        const made = Array.from({ length: 8 }, () => this._prop(k));
        for (const p of made) this.propPools[k].release(p);
      }
    });   // kind -> prebuilt variations, cloned only to fill a pool
    this._far = [];
    this.activeTrams = [];
    this.activeCapsules = [];
    this.activePowerups = [];
    this.activeMysteryBoxes = [];
    this.activeWordLetters = [];
    this._puBag = [];
    this._puCooldown = 1;
    this._lastSnatchSeg = this._gateSeg = -2;
    this._built = [];
    this.overrideBeat = null;
    this.activeSnatches = [];
    this.animLamps = [];
    this.activeCrowd = [];
    this._hide = hide;
  }

  // ----------------------------------------------------------- factories ---
  _variants(kind) {
    // One object per obstacle kind holding a visual variant per beat; only the
    // matching child is shown, so a pooled obstacle can serve any district.
    const g = new THREE.Group();
    const beats = ['market', 'flooded', 'viaduct', 'seawall', 'surge'];
    const seen = new Map();
    if (kind === 'blocker') {
      const b = beats[(this._blockerVarIdx = ((this._blockerVarIdx || 0) + 1) % beats.length)];
      const child = KIT.buildBlocker(this.M, b);
      child.userData.variantKey = 'single';
      child.visible = true;
      g.add(child);
      for (const beat of beats) g.userData[beat] = child;
    } else {
      for (const b of beats) {
        const key = kind === 'over' ? (b === 'market' || b === 'flooded' ? 'canvas' : 'bare') : 'single';
        if (!seen.has(key)) {
          const build = kind === 'low' ? KIT.buildLowBarrier : KIT.buildOverhead;
          const child = build(this.M, b);
          child.userData.variantKey = key;
          child.visible = false;
          g.add(child);
          seen.set(key, child);
        }
        g.userData[b] = seen.get(key);
      }
    }
    g.userData.kind = kind;
    // Vehicles read by their lit paint and shadow; ink edges would make them flat
    if (kind !== 'blocker') addOutline(g, { ratio: 0.03 });
    return g;
  }

  _makeForkGantry() {
    const g = new THREE.Group();
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b4859, roughness: 0.85 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const kerbY = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });
    const kerbB = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0x9f3c2d, roughness: 0.72 });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xf4e4c1, roughness: 0.68 });
    const tealMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.55 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.35, roughness: 0.3 });
    const winGlow = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
    const greenSign = new THREE.MeshStandardMaterial({ color: 0x0f6b3a, roughness: 0.4 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 });

    // Wide 14x14m Chowk asphalt plaza connecting straight, Left (+7m), and Right (-7m) roads seamlessly
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.14, 14.0), roadMat);
    plaza.position.set(0, -0.04, 0);
    g.add(plaza);

    // TWO REAL 3D PERPENDICULAR BRANCHING LAHORE STREETS (Left +X and Right -X, 30m preview arms)
    // Placed in separate groups so commitTurn can hide the chosen preview arm when real segments spawn at ±7m!
    for (const side of [-1, 1]) {
      const armGroup = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.BoxGeometry(30, 0.14, 7.6), roadMat);
      arm.position.set(side * 22.0, -0.04, 0);
      armGroup.add(arm);

      // Dashed white lane lines down both branching streets
      for (let dx = 8.5; dx < 36; dx += 3.2) {
        for (const lz of [-1.2, 1.2]) {
          const dash = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.14), stripeMat);
          dash.position.set(side * dx, 0.04, lz);
          armGroup.add(dash);
        }
      }

      // Alternating yellow-black kerbs + brick sidewalks along both sides of the branching street
      for (const kz of [-4.0, 4.0]) {
        const kb = new THREE.Mesh(new THREE.BoxGeometry(30, 0.24, 0.36), kerbY);
        kb.position.set(side * 22.0, 0.10, kz);
        const sw = new THREE.Mesh(new THREE.BoxGeometry(30, 0.22, 2.8), creamMat);
        sw.position.set(side * 22.0, 0.09, kz + Math.sign(kz) * 1.55);
        armGroup.add(kb, sw);
      }

      // Real flanking Lahore shopfronts + glowing windows + striped awnings lining both branching passages!
      for (let i = 0; i < 4; i++) {
        const bx = side * (10.5 + i * 7.2);
        const h = 6.2 + (i % 2) * 1.8;
        const bMat = i % 2 === 0 ? brickMat : tealMat;
        for (const bz of [-7.4, 7.4]) {
          const bldg = new THREE.Mesh(new THREE.BoxGeometry(6.4, h, 3.6), bMat);
          bldg.position.set(bx, h / 2, bz);
          const trim = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.35, 3.8), goldMat);
          trim.position.set(bx, h - 0.3, bz);
          const awn = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.14, 1.4), i % 2 === 0 ? kerbY : brickMat);
          awn.position.set(bx, 2.8, bz - Math.sign(bz) * 2.3);
          const win = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.12), winGlow);
          win.position.set(bx, 4.3, bz - Math.sign(bz) * 1.82);
          armGroup.add(bldg, trim, awn, win);
        }
      }
      if (side === 1) g.userData.armLeft = armGroup;
      else g.userData.armRight = armGroup;
      g.add(armGroup);
    }

    // Pakistani Green Overhead Highway Chowk Gantry
    for (const sx of [-4.3, 4.3]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 5.4, 8), pillarMat);
      post.position.set(sx, 2.7, -4.4);
      g.add(post);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(9.0, 1.15, 0.26), greenSign);
    board.position.set(0, 4.85, -4.4);
    const border = new THREE.Mesh(new THREE.BoxGeometry(9.2, 1.28, 0.20), stripeMat);
    border.position.set(0, 4.85, -4.38);
    const lampL = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0x54ff9d }));
    lampL.position.set(3.4, 4.85, -4.6);
    const lampR = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe04a }));
    lampR.position.set(-3.4, 4.85, -4.6);
    g.add(board, border, lampL, lampR);

    // FULL-HEIGHT 9.5m LAHORE MUGHAL-ARCH BUILDING FACADE closing off the dead-end of 2-Way T-Junctions!
    // (No straight road ever peeks behind it — you genuinely see a real Lahore city block facing you!)
    const wallG = new THREE.Group();
    const facade = new THREE.Mesh(new THREE.BoxGeometry(17.5, 9.6, 3.6), brickMat);
    facade.position.set(0, 4.8, 6.4);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(17.8, 1.1, 3.9), creamMat);
    plinth.position.set(0, 0.55, 6.4);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(18.0, 0.55, 4.0), goldMat);
    cornice.position.set(0, 9.4, 6.4);
    // Grand Mughal central arch & glowing jharoka windows
    const archFrame = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.2, 0.5), creamMat);
    archFrame.position.set(0, 3.4, 4.55);
    const archDark = new THREE.Mesh(new THREE.BoxGeometry(4.2, 4.2, 0.55), kerbB);
    archDark.position.set(0, 2.9, 4.5);
    for (const wx of [-5.6, 5.6]) {
      const win1 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.4, 0.2), winGlow);
      win1.position.set(wx, 5.8, 4.58);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), creamMat);
      dome.position.set(wx, 10.2, 6.4);
      wallG.add(win1, dome);
    }
    const centerDome = new THREE.Mesh(new THREE.SphereGeometry(1.8, 14, 10), goldMat);
    centerDome.position.set(0, 10.6, 6.4);
    // Glowing green directional turn chevrons mounted cleanly on the Mughal archway pointing LEFT & RIGHT!
    const arrMat = new THREE.MeshBasicMaterial({ color: 0x54ff9d });
    const arrL = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.35, 4), arrMat);
    arrL.rotation.z = -Math.PI / 2; arrL.position.set(2.4, 2.5, 4.15);
    const arrR = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.35, 4), arrMat);
    arrR.rotation.z = Math.PI / 2; arrR.position.set(-2.4, 2.5, 4.15);
    wallG.add(facade, plinth, cornice, archFrame, archDark, centerDome, arrL, arrR);
    wallG.name = 'deadEndWall';

    g.add(wallG);
    g.userData = { lamps: [lampL, lampR], deadEndWall: wallG };
    return g;
  }

  _propPool(kind) {
    if (!this.propPools[kind]) {
      this.propPools[kind] = new Pool(
        () => this._buildProp(kind, this._propRng()),
        (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); },
        { label: `prop:${kind}`, warnAt: 60 }
      );
    }
    return this.propPools[kind];
  }

  _propRng() { this._prng = this._prng || new Rng(0x51ed270b); return this._prng; }

  /** Acquire a pooled prop of `kind`, remembering its kind so it can be released. */
  _prop(kind) {
    const p = this._propPool(kind).acquire();
    p.userData.propKind = kind;
    return p;
  }

  _buildProp(kind, rng) {
    if (!this.propCache[kind]) {
      const builders = {
        awning: () => KIT.buildAwning(this.M, rng), stall: () => KIT.buildStall(this.M, rng),
        crates: () => KIT.buildCrates(this.M, rng), bollard: () => KIT.buildBollard(this.M),
        bicycle: () => KIT.buildBicycle(this.M), puddle: () => KIT.buildPuddle(this.M, rng),
        sandbags: () => KIT.buildSandbags(this.M, rng), column: () => KIT.buildColumn(this.M),
        lamp: () => KIT.buildWarningLamp(this.M), cable: () => KIT.buildCableSpan(this.M, 11, 0.8),
        shop: () => KIT.buildShopfront(this.M, rng),
        catenaryL: () => RAIL.buildCatenaryMast(this.M, { side: -1 }),
        catenaryR: () => RAIL.buildCatenaryMast(this.M, { side: 1 }),
        signal: () => RAIL.buildSignal(this.M),
        platform: () => RAIL.buildPlatform(this.M, { length: 24, side: 1 }),
        canalTree: () => LAHORE_SCENERY.buildFairyLitTree(this.M, rng),
        footbridge: () => LAHORE_SCENERY.buildCanalBridge(this.M),
        neonCafe: () => LAHORE_SCENERY.buildMMAlamPlaza(this.M),
        palmTree: () => KIT.buildPalmTree(this.M, rng),
        delhiGate: () => LAHORE_SCENERY.buildDelhiGateArch(this.M),
        neonArch: () => LAHORE_SCENERY.buildLibertyNeonArch(this.M),
        haveli0: () => LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 0),
        haveli1: () => LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 1),
        haveli2: () => LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 2),
        haveli3: () => LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 3),
        wazirKhan: () => LAHORE_SCENERY.buildWazirKhanMinaret(this.M),
        chaiDhaba: () => LAHORE_SCENERY.buildChaiDhaba(this.M),
        mallGPO: () => LAHORE_SCENERY.buildMallRoadGPO(this.M),
        anarkali: () => LAHORE_SCENERY.buildAnarkaliBazaar(this.M),
        canalWater: () => LAHORE_SCENERY.buildCanalWaterStrip(this.M, { length: SEGMENT_LENGTH }),
        neonTower0: () => LAHORE_SCENERY.buildNeonTower(this.M, 0),
        neonTower1: () => LAHORE_SCENERY.buildNeonTower(this.M, 1),
        npcChaiwala: () => LAHORE_CROWD.buildLahoreNPC('chaiwala'),
        npcUncle: () => LAHORE_CROWD.buildLahoreNPC('uncle'),
        npcShopper0: () => LAHORE_CROWD.buildLahoreNPC('shopper0'),
        npcShopper1: () => LAHORE_CROWD.buildLahoreNPC('shopper1'),
        npcShopper2: () => LAHORE_CROWD.buildLahoreNPC('shopper2'),
        npcKid: () => LAHORE_CROWD.buildLahoreNPC('kid'),
        foodTable: () => LAHORE_CROWD.buildFoodStreetTable(),
        chaiBench: () => LAHORE_CROWD.buildChaiBench(),
        streetPlanter: () => LAHORE_CROWD.buildStreetPlanter(),
        cd70Red: () => LAHORE_CROWD.buildCD70Bike(0xdc2626),
        cd70Black: () => LAHORE_CROWD.buildCD70Bike(0x1e293b),
        galiAlley: () => LAHORE_CROWD.buildGaliAlley(),
        protoTower0: () => LAHORE_SCENERY.buildProtoOfficeTower(this.M, 0),
        protoTower1: () => LAHORE_SCENERY.buildProtoOfficeTower(this.M, 1),
        protoTower2: () => LAHORE_SCENERY.buildProtoOfficeTower(this.M, 2),
        protoTower3: () => LAHORE_SCENERY.buildProtoOfficeTower(this.M, 3),
        protoPark: () => LAHORE_SCENERY.buildProtoParkBlock(this.M, rng),
        protoCross0: () => LAHORE_SCENERY.buildProtoCrossStreet(this.M, 0),
        protoCross1: () => LAHORE_SCENERY.buildProtoCrossStreet(this.M, 1),
        protoCross2: () => LAHORE_SCENERY.buildProtoCrossStreet(this.M, 2),
        protoCross3: () => LAHORE_SCENERY.buildProtoCrossStreet(this.M, 3)
      };
      const rngVaried = kind === 'awning' || kind === 'stall' || kind === 'crates' || kind === 'puddle'
        || kind === 'sandbags' || kind === 'shop' || kind === 'canalTree' || kind === 'palmTree'
        || kind.startsWith('haveli') || kind === 'protoPark';
      const count = rngVaried ? 2 : 1;
      this.propCache[kind] = Array.from({ length: count }, () => builders[kind]());
    }
    const list = this.propCache[kind];
    return LAHORE_CROWD.cloneCrowdProp(list[Math.floor(rng.next() * list.length)]);
  }

  /** Kerb / side deck: one pooled object per side with per-beat parts toggled. */
  _makeKerb() {
    const g = new THREE.Group();
    const k = STREET.buildKerb(this.M, { length: SEGMENT_LENGTH });
    k.position.set(-1.05, 0, 0);
    const rail = new THREE.Group();
    rail.visible = false;
    const wall = new THREE.Group();
    wall.visible = false;
    g.add(k, rail, wall);
    g.userData = { rail, wall };
    return g;
  }

  // ---------------------------------------------------------------- build ---
  /**
   * Build one of every obstacle and prop up front. Without this the first
   * segment of a new district pays for its geometry mid-run, which showed up
   * as ~100 ms frame spikes in the soak test.
   */
  prewarm() {
    const kinds = [
      'lamp', 'catenaryL', 'catenaryR', 'palmTree', 'canalTree',
      'haveli0', 'haveli1', 'haveli2', 'haveli3', 'protoTower0', 'protoTower1', 'protoTower2', 'protoTower3',
      'protoPark', 'protoCross0', 'protoCross1', 'protoCross2', 'protoCross3',
      'chaiDhaba', 'wazirKhan', 'mallGPO', 'anarkali', 'delhiGate', 'footbridge', 'canalWater',
      'neonTower0', 'neonTower1', 'neonCafe', 'neonArch',
      'foodTable', 'chaiBench', 'streetPlanter', 'cd70Red', 'cd70Black',
      'npcChaiwala', 'npcUncle', 'npcShopper0', 'npcShopper1', 'npcShopper2', 'npcKid'
    ];
    const taken = [];
    for (const k of kinds) taken.push([k, this._prop(k)]);
    for (const [k, o] of taken) this.propPools[k].release(o);
    const trams = [];
    for (let i = 0; i < 14; i++) trams.push(this.pools.tram.acquire());
    for (const o of trams) this.pools.tram.release(o);
    const blockers = [];
    for (let i = 0; i < 14; i++) blockers.push(this.pools.blocker.acquire());
    for (const o of blockers) this.pools.blocker.release(o);
    this._shuffleIdlePool('tram');
    this._shuffleIdlePool('blocker');
    for (const [k, pool] of Object.entries(this.pools)) {
      if (k !== 'segment' && !pool.free.length) pool.release(pool.acquire());
    }
  }

  /**
   * One idle object of every kind, gathered for a throwaway draw. A driver only
   * finishes building a shader and uploading a texture when something first uses
   * it, so whatever is not drawn on the menu stalls a frame in the run instead.
   */
  warmSet() {
    const g = new THREE.Group();
    const pools = [...Object.values(this.pools), ...Object.values(this.propPools)];
    for (const pool of pools) for (const o of pool.free.slice(-14)) { o.visible = true; g.add(o); }
    return g;
  }

  _shuffleIdlePool(name) {
    const arr = this.pools?.[name]?.free;
    if (!arr || arr.length < 2) return;
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
  }

  refreshDropInVehicles() {
    const keys = ['wagonr', 'alto', 'civic', 'mehran', 'honda', 'truck', 'monsterTruck'];
    if (!keys.some((k) => getDropInGltf(k))) return;
    if (this.pools?.tram?.free) {
      this.pools.tram.free.length = 0;
      const fresh = [];
      for (let i = 0; i < 14; i++) fresh.push(this.pools.tram.acquire());
      for (const o of fresh) this.pools.tram.release(o);
      this._shuffleIdlePool('tram');
    }
    if (this.pools?.blocker?.free) {
      this.pools.blocker.free.length = 0;
    }
  }

  reset(startZ = 0) {
    for (const s of [...this.segments]) this._recycle(s);
    this._shuffleIdlePool('tram');
    this._shuffleIdlePool('blocker');
    this.segments.length = 0;
    this.activeTrams.length = 0;
    this.activeCapsules.length = 0;
    this.activePowerups.length = 0;
    this.activeMysteryBoxes.length = 0;
    this._chiragFrom = 0;
    this.activeWordLetters.length = 0;
    this._puBag.length = 0;
    this._puCooldown = 1;
    this._lastSnatchSeg = this._gateSeg = -2;
    this._built = [];
    this.overrideBeat = null;
    this.activeSnatches.length = 0;
    this.animLamps.length = 0;
    this.activeCrowd.length = 0;
    this.nextZ = startZ;
    this.heading = 0;
    this.cursorX = 0;
    this.cursorZ = startZ;
    this.lastBeat = null;
  }

  /**
   * Make sure `aheadSegments` are present in front of the player.
   *
   * `maxPerCall` keeps a frame from building several segments at once. During
   * a run one is plenty — the look-ahead is four segments deep, so there is
   * always slack — and batching them was a visible frame spike. Priming at the
   * start of a run passes a larger budget, where a pause costs nothing.
   */
  ensureAhead(playerZ, speed, maxPerCall = 1) {
    const want = playerZ + CONFIG.track.aheadSegments * SEGMENT_LENGTH;
    let guard = 0;
    while (this.nextZ < want && guard++ < maxPerCall) {
      const desc = this.gen.next({ distance: Math.max(0, this.nextZ), speed });
      this._spawn(desc, this.nextZ, speed);
      this.nextZ += SEGMENT_LENGTH;
    }
    // recycle behind
    // The opening looks back up the street, so what is behind stays until the run is under way
    const cutoff = playerZ < 30 ? -Infinity : playerZ - CONFIG.track.behindSegments * SEGMENT_LENGTH;
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].zStart + SEGMENT_LENGTH < cutoff) { this._recycle(this.segments[i]); if (maxPerCall < 8) break; }
    }
  }

  _spawn(desc, zStart, speed = CONFIG.run.startSpeed) {
    const beatId = districtAt(zStart, this.gen.seed, this.overrideBeat || undefined);
    if (beatId !== this.lastBeat) { this.lastBeat = beatId; this.onBeatChange?.(desc.beat); }

    const seg = {
      zStart, originX: this.cursorX, originZ: this.cursorZ, heading: this.heading, rows: desc.rows, beat: beatId, risk: desc.risk, isFork: desc.isFork,
      reward: desc.reward, index: desc.index, cells: [], capsules: [], powerups: [], snatches: [], props: [], extras: [],
      group: this.pools.segment.acquire()
    };
    const piece = pieceAt(zStart), roof = piece?.kind === 'roofs';
    if (roof) {
      const cut = gapRows(desc.rows)[0], pool = zStart === piece.start ? 'roofUp' : zStart + SEGMENT_LENGTH === piece.end ? 'roofDown' : cut ? `roof${cut}` : 'roof';
      const obj = this.pools[pool].acquire();
      obj.position.set(0, 0, 0);
      seg.group.add(obj);
      seg.extras.push({ pool, obj });
    }
    const h = HEADINGS[this.heading & 3];
    seg.group.position.set(seg.originX, 0, seg.originZ);
    seg.group.rotation.y = h.yaw;
    this.cursorX += h.fx * SEGMENT_LENGTH;
    this.cursorZ += h.fz * SEGMENT_LENGTH;
    this.root.add(seg.group);
    const rng = new Rng((this.gen.seed ^ (desc.index * 0x85ebca6b)) >>> 0);

    // kerbs / side decks give the three lanes a readable edge
    for (const side of [-1, 1]) {
      const kerb = this.pools.kerb.acquire();
      kerb.position.set(side * (LANE_X[2] + 2.3), 0, 0);
      kerb.scale.x = side;
      kerb.userData.rail.visible = (beatId === 'viaduct' || beatId === 'surge');
      kerb.userData.wall.visible = (beatId === 'seawall' && side === -1);
      seg.group.add(kerb);
      seg.extras.push({ pool: 'kerb', obj: kerb });
    }

    // ---- obstacles and capsules from the authored grid ---------------------
    for (let r = 0; r < ROWS_PER_SEGMENT; r++) {
      const row = desc.rows[r] || '...';
      const z = r * ROW_SPACING + ROW_SPACING / 2;
      const inIntroRunway = zStart < 0 || (zStart === 0 && r < 7);
      for (let l = 0; l < 3; l++) {
        const ch = row[l];
        if (ch === CHARS.EMPTY) continue;
        if (ch === CHARS.COIN) {
          this._capsuleAt(seg, r, l, zStart + z, 1.0);
          continue;
        }
        // Keep the opening intro runway and hand-off zone obstacle-free so players never spawn or exit through geometry
        if (inIntroRunway) continue;
        let obj = null;
        let spawnZ = z;
        let tramEntry = null;
        if (ch === CHARS.BLOCK) { obj = this.pools.blocker.acquire(); this._showVariant(obj, beatId); }
        else if (roof) obj = this.pools[ch === CHARS.LOW ? 'cot' : ch === CHARS.OVER ? 'washing' : 'leap'].acquire();
        else if (ch === CHARS.LOW) { obj = this.pools.low.acquire(); this._showVariant(obj, beatId); }
        else if (ch === CHARS.OVER) { obj = this.pools.over.acquire(); this._showVariant(obj, beatId); }
        else if (ch === CHARS.GAP) { obj = this.pools.gap.acquire(); }
        else if (ch === CHARS.TRAM) {
          obj = this.pools.tram.acquire();
          const anchorZ = zStart + z;
          let frontFreeRows = 0;
          for (let k = 1; k <= 3 && r + k < ROWS_PER_SEGMENT; k++) {
            const nc = desc.rows[r + k]?.[l];
            if (nc === '.' || nc === '*') frontFreeRows++;
            else break;
          }
          const maxRoom = frontFreeRows >= 3 ? 16.5 : frontFreeRows === 2 ? 12.0 : frontFreeRows === 1 ? 6.8 : 2.6;
          const jitterFrac = 0.55 + rng.next() * 0.45;
          const frontRoom = frontFreeRows >= 1 ? Math.max(2.6, maxRoom * jitterFrac) : maxRoom;
          const startWorldZ = anchorZ + frontRoom;
          spawnZ = startWorldZ - zStart;

          let rearSafeRows = 0;
          for (let k = 1; k <= 2 && r - k >= 2; k++) {
            const pRow = desc.rows[r - k] || '...';
            const pc = pRow[l];
            let freeInRow = 0;
            for (let x = 0; x < 3; x++) if (pRow[x] === '.' || pRow[x] === '*') freeInRow++;
            if ((pc === '.' || pc === '*') && freeInRow >= 2) rearSafeRows++;
            else break;
          }
          const backRoom = Math.min(7.2, rearSafeRows * 3.8);
          const minZ = Math.max(zStart + ROW_SPACING * 1.4, anchorZ - backRoom);
          const v = obj.userData?.variant ?? 0;
          const driveSpeed = v < 5 ? (8.2 + rng.next() * 6.8) : (6.8 + rng.next() * 4.4);
          const tToAnchor = frontRoom / driveSpeed;
          const triggerAhead = Math.min(74, Math.max(24, frontRoom + Math.max(15.5, speed || 16) * tToAnchor + (1.5 + rng.next() * 6.5)));
          const startDelay = rng.chance(0.45) ? (rng.next() * 0.75) : 0;
          tramEntry = {
            obj, lane: l, z: startWorldZ, minZ, segZStart: zStart, driveSpeed, triggerAhead, moving: false,
            startDelay, phase: rng.next() * Math.PI * 2, honked: false, flashT: 0
          };
          this.activeTrams.push(tramEntry);
          seg.extras.push({ pool: 'tram', obj, tram: tramEntry });
          // warning lamp one row earlier, cleanly on the sidewalk curb
          const lamp = this._prop('lamp');
          const curbSide = l === 0 ? -1 : 1;
          lamp.position.set(curbSide * 3.85, 0.22, Math.max(0, z - ROW_SPACING * 1.5));
          seg.group.add(lamp);
          seg.props.push(lamp);
        }
        if (!obj) continue;
        obj.position.set(LANE_X[l], deckAt(zStart + spawnZ), spawnZ);
        seg.group.add(obj);
        const kind = ch === CHARS.BLOCK ? 'blocker' : ch === CHARS.LOW ? 'low' : ch === CHARS.OVER ? 'over' : ch === CHARS.GAP ? 'gap' : 'tram';
        if (kind !== 'tram') seg.extras.push({ pool: !roof ? kind : { low: 'cot', over: 'washing', gap: 'leap' }[kind], obj });
        const cell = { row: r, lane: l, ch, z: zStart + spawnZ, kind, obj };
        if (tramEntry) tramEntry.cell = cell;
        seg.cells.push(cell);
      }
    }

    // ---- capsule lines and power-ups ---------------------------------------
    this._layCapsules(seg, desc, rng, speed);
    this._maybePowerup(seg, desc, rng);
    this._maybeMysteryOrWord(seg, desc, rng);
    this._maybeChirag(seg, desc, rng);
    if (!roof) this._spawnRoadsideSnatch(seg, desc, rng);

    // ---- fork gantry -------------------------------------------------------
    if (false && desc.isFork) { // Turns/forks disabled per user request: pure uninterrupted Lahore street running
      const gantry = this.pools.fork.acquire();
      gantry.position.set(0, 0, ROW_SPACING * 2);
      seg.group.add(gantry);
      const jTypes = ['T_JUNCTION', 'CROSS_CHOWK', 'T_JUNCTION', 'L_LEFT', 'T_JUNCTION', 'L_RIGHT'];
      seg.juncType = jTypes[Math.floor(seg.index / 2) % jTypes.length];
      seg.isThreeWay = (seg.juncType === 'CROSS_CHOWK');
      seg.openLeft = (seg.juncType !== 'L_RIGHT');
      seg.openRight = (seg.juncType !== 'L_LEFT');
      seg.openStraight = seg.isThreeWay;
      const dw = gantry.getObjectByName('deadEndWall');
      if (dw) dw.visible = !seg.openStraight;
      seg.extras.push({ pool: 'fork', obj: gantry });
      seg.decisionZ = zStart + ROW_SPACING * 4.5;   // generous decision window
      seg.decided = false;
      this.animLamps.push(gantry);
      this.onForkSpawn?.(seg);
    }

    // ---- side dressing -----------------------------------------------------
    this._dress(seg, beatId, rng);
    this._holdFar(seg);
    this.segments.push(seg);
    this._layRoad();
    return seg;
  }

  /**
   * Keep what the haze hides out of the frame. The street is built further ahead than
   * anyone can see, and that was over half of every frame's draw calls. Big things
   * show from further off than small ones; ink lines only where they are wider than a pixel.
   */
  _holdFar(seg) {
    for (const o of seg.group.children) {
      const u = o.userData;
      if (u.isCrowd || !o.children.length) continue;   // the crowd has its own rule, coins are drawn together
      if (u.seenFrom == null) {
        const r = _box.setFromObject(o).getSize(_v).length() / 2;
        u.seenFrom = Math.min(1.12, Math.max(u.kind ? 0.8 : 0, 0.55 + 0.05 * r));
        u.ink = [];
        o.traverse((m) => { if (m.userData.isOutline) u.ink.push(m); });
      }
      const z = seg.zStart + o.position.z;
      o.visible = false;
      this._far.push({ o, seg, z, from: u.seenFrom });
      for (const m of u.ink) { m.visible = false; this._far.push({ o: m, seg, z, from: 0 }); }
    }
  }

  _showNear(playerZ) {
    const fog = this.q?.fogFar ?? 215;
    this._far = this._far.filter((f) => {
      if (f.seg.gone) return false;
      if (f.z - playerZ > (f.from ? f.from * fog : INK_FAR)) return true;
      f.o.visible = true;
      return false;
    });
  }

  /** Place one capsule and register it for collection and recycling. */

  /** Spawn weaving Subway Surfers aerial coin trails right at Jetpack flight height (y = 12.35m). */
  spawnSkyCoins(fromZ, span = 140) {
    const startZ = fromZ + 12;
    const endZ = startZ + span;
    let lane = 1;
    let stepIdx = 0;
    for (let z = startZ; z < endZ; z += 3.2) {
      // Smooth wave across the 3 sky lanes every 7 coins
      if (stepIdx > 0 && stepIdx % 7 === 0) {
        lane = (lane + (stepIdx % 14 === 0 ? 1 : 2)) % 3;
      }
      stepIdx++;
      // Attach to whichever active segment owns this world Z (or the nearest ahead segment)
      let seg = this.segments.find((s) => z >= s.zStart && z < s.zStart + SEGMENT_LENGTH);
      if (!seg && this.segments.length) seg = this.segments[this.segments.length - 1];
      if (!seg) continue;
      this._capsuleAt(seg, 0, lane, z, 13.15);
    }
  }

  _capsuleAt(seg, row, lane, worldZ, y) {
    if (y < 5) y += deckAt(worldZ);   // sky coins hang where the carpet flies
    const cap = this.pools.capsule.acquire();
    cap.position.set(LANE_X[lane], y, worldZ - seg.zStart);
    cap.userData.baseY = y;
    seg.group.add(cap);
    const entry = { obj: cap, row, lane, z: worldZ, y, taken: false, seg };
    seg.capsules.push(entry);
    this.activeCapsules.push(entry);
    return entry;
  }

  /**
   * Lay capsules along a line the player can actually run.
   *
   * The validator already computes a viable route through the segment, so the
   * same solver is reused here to put the capsule trail *on* that route —
   * arcing over anything that has to be jumped. Collecting therefore teaches
   * the line instead of being scattered decoration, and risk segments get a
   * second trail in a neighbouring lane to make the bigger payout visible.
   */
  _layCapsules(seg, desc, rng, speed) {
    const res = solveRows(desc.rows, speed, 1);
    if (!res.ok || !res.path) return;
    const taken = new Set(seg.capsules.map((c) => `${c.row},${c.lane}`));
    for (const step of res.path) {
      const row = desc.rows[step.r];
      if (!row) continue;
      const z = seg.zStart + step.r * ROW_SPACING + ROW_SPACING / 2;
      if (step.act === 'jump') {
        // three capsules in an arc over the obstacle being cleared
        for (const [dz, y] of [[-1.7, 1.35], [0, 2.05], [1.7, 1.35]]) {
          this._capsuleAt(seg, step.r, step.lane, z + dz, y);
        }
        continue;
      }
      if (step.act === 'slide') continue;              // nothing to collect while prone
      if (row[step.lane] !== CHARS.EMPTY) continue;    // never inside an obstacle
      const key = `${step.r},${step.lane}`;
      if (taken.has(key)) continue;
      taken.add(key);
      this._capsuleAt(seg, step.r, step.lane, z, 1.0);
      // a half-step capsule keeps the trail continuous at speed
      if (rng.chance(0.7)) this._capsuleAt(seg, step.r, step.lane, z + ROW_SPACING / 2, 1.0);
    }

    if (!seg.risk && !['roofs', 'basant'].includes(pieceAt(seg.zStart)?.kind)) return;
    // risk route: a second, denser trail so the reward is legible from a distance
    for (let r = 1; r < ROWS_PER_SEGMENT - 1; r++) {
      const row = desc.rows[r];
      for (let l = 0; l < 3; l++) {
        if (row[l] !== CHARS.EMPTY) continue;
        const key = `${r},${l}`;
        if (taken.has(key)) continue;
        if (!rng.chance(0.55)) continue;
        taken.add(key);
        this._capsuleAt(seg, r, l, seg.zStart + r * ROW_SPACING + ROW_SPACING / 2, 1.0);
      }
    }
  }

  /** One power-up every few segments, always on a lane that needs no action. */

  _spawnRoadsideSnatch(seg, desc, rng) {
    if (seg.zStart < 0 || desc.index < 1) return;
    if (desc.index - (this._lastSnatchSeg ?? -2) < 2) return;
    if (!rng.chance(0.68)) return;
    this._lastSnatchSeg = desc.index;

    const kinds = [
      { id: 'samosa', label: 'GARAM SAMOSA', pts: 45, coins: 5, color: 0xffb703, shout: 'SAMOSA WALA: "OYE!! MERA SAMOSA CHHOR!!"' },
      { id: 'chai', label: 'KADAK CHAI', pts: 45, coins: 5, color: 0xfb8500, shout: 'CHAI WALA: "OYE CHAI CHOR!! PAKRO ISAY!!"' },
      { id: 'charkhi', label: 'BASANT CHARKHI', pts: 65, coins: 8, color: 0xff006e, shout: 'PATANG BAZ: "MERA CHARKHI WAPIS DO!!"' },
      { id: 'golgappa', label: 'GOL GAPPAY', pts: 55, coins: 6, color: 0x06d6a0, shout: 'RERHI WALA: "OYE! GOL GAPPAY LE BHAGA!!"' }
    ];
    const item = kinds[Math.floor(rng.next() * kinds.length)];
    // Place on outer lane 0 (left) or lane 2 (right) at a free row
    const lane = rng.next() < 0.5 ? 0 : 2;
    const open = [];
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) if ((desc.rows[r]?.[lane] || '.') === '.') open.push(r);
    const pickRow = open.length ? open[Math.floor(rng.next() * open.length)] : 3;
    const localZ = pickRow * ROW_SPACING + ROW_SPACING / 2;
    const worldZ = seg.zStart + localZ;
    const sideSign = lane === 0 ? -1 : 1;

    const key = `${item.id}${sideSign}`;
    const pool = this.stallPools[key] || (this.stallPools[key] = new Pool(
      () => LAHORE_CROWD.buildRerhiStall(item.id, sideSign),
      (o) => { o.visible = o.userData.prop.visible = o.userData.ring.visible = true; restVendor(o); },
      { label: `stall:${key}`, warnAt: 12 }
    ));
    const grp = pool.acquire();
    grp.position.set(sideSign * 4.22, 0.22, localZ);
    seg.group.add(grp);

    const { prop, ring } = grp.userData;
    const entry = { obj: grp, prop, ring, lane, z: worldZ, sideSign, taken: false, item, pool };
    seg.snatches.push(entry);
    this.activeSnatches.push(entry);
  }

  _maybePowerup(seg, desc, rng) {
    const cfg = CONFIG.powerups;
    if (desc.index < (cfg.minSegment ?? 2)) return;
    if (this._puCooldown > 0) { this._puCooldown--; return; }
    if (!rng.chance(cfg.spawnChance)) return;

    const options = [];
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) {
      for (let l = 0; l < 3; l++) {
        if (cellRequirement(desc.rows[r][l]) === 'free') options.push({ r, l });
      }
    }
    if (!options.length) return;
    const spot = options[Math.floor(rng.next() * options.length)];
    // Randomized bag-shuffled draw across every power-up + signature bias for active runner!
    if (!this._puBag.length) {
      this._puBag = ['jetpack', 'magnet', 'sneakers', 'rickshaw', 'cycle', 'shield', 'double', 'boost', 'hyper', 'patang', 'patang'];
      if (this.characterFavorPowerup && !this._puBag.includes(this.characterFavorPowerup)) {
        this._puBag.push(this.characterFavorPowerup);
      }
      for (let i = this._puBag.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [this._puBag[i], this._puBag[j]] = [this._puBag[j], this._puBag[i]];
      }
    }
    let kind;
    if (rng.chance(0.24)) {
      kind = rng.chance(0.55) ? 'hyper' : (this.characterFavorPowerup || 'hyper');
    } else {
      kind = this._puBag.pop();
    }
    this._puCooldown = (cfg.minCooldownSegments ?? 2) + Math.floor(rng.next() * 2);
    this._placePowerup(seg, spot, kind);
  }

  _maybeChirag(seg, desc, rng) {
    if (desc.index < 2 || desc.index < (this._chiragFrom || 0) || !rng.chance(CHIRAG_CHANCE)) return;
    const busy = [...seg.powerups, ...(seg.mysteryBoxes || []), ...(seg.wordLetters || [])], options = [];
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) for (let l = 0; l < 3; l++) {
      const z = seg.zStart + (r + 0.5) * ROW_SPACING;
      if (cellRequirement(desc.rows[r][l]) === 'free' && !busy.some((b) => b.lane === l && Math.abs(b.z - z) < 1)) options.push({ r, l });
    }
    if (!options.length) return;
    this._placePowerup(seg, options[Math.floor(rng.next() * options.length)], 'chirag');
    this._chiragFrom = desc.index + 1 + CHIRAG_GAP;
  }

  _placePowerup(seg, spot, kind) {
    const worldZ = seg.zStart + spot.r * ROW_SPACING + ROW_SPACING / 2;

    // clear any capsule sharing the spot so the pickup reads on its own
    for (const c of [...seg.capsules]) {
      if (c.row === spot.r && c.lane === spot.l) {
        c.taken = true;
        c.obj.visible = false;
        seg.group.remove(c.obj);
        this.pools.capsule.release(c.obj);
        const sci = seg.capsules.indexOf(c);
        if (sci >= 0) seg.capsules.splice(sci, 1);
        const aci = this.activeCapsules.indexOf(c);
        if (aci >= 0) this.activeCapsules.splice(aci, 1);
      }
    }

    const obj = this.pools[`pu_${kind}`].acquire();
    obj.position.set(LANE_X[spot.l], 1.25, worldZ - seg.zStart);
    obj.scale.setScalar(1);
    seg.group.add(obj);
    const entry = { obj, kind, lane: spot.l, z: worldZ, taken: false, pop: null };
    seg.powerups.push(entry);
    this.activePowerups.push(entry);
  }

  _maybeMysteryOrWord(seg, desc, rng) {
    if (desc.index < 2) return;
    if (!rng.chance(0.42)) return;
    const options = [];
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) {
      for (let l = 0; l < 3; l++) {
        if (cellRequirement(desc.rows[r][l]) === 'free') options.push({ r, l });
      }
    }
    if (!options.length) return;
    const spot = options[Math.floor(rng.next() * options.length)];
    const worldZ = seg.zStart + spot.r * ROW_SPACING + ROW_SPACING / 2;

    const isBox = rng.chance(0.12);
    if (isBox) {
      const obj = this.pools.mysteryBox.acquire();
      obj.position.set(LANE_X[spot.l], 0.78, spot.r * ROW_SPACING + ROW_SPACING / 2);
      seg.group.add(obj);
      const entry = { obj, lane: spot.l, z: worldZ, taken: false, pop: null };
      if (!seg.mysteryBoxes) seg.mysteryBoxes = [];
      seg.mysteryBoxes.push(entry);
      this.activeMysteryBoxes.push(entry);
    } else {
      const poolLetters = this.getNeededWordLetters();
      const ltr = poolLetters[Math.floor(rng.next() * poolLetters.length)];
      const obj = this.pools.wordLetter.acquire();
      KIT.setWordLetterFace?.(obj, ltr);
      obj.position.set(LANE_X[spot.l], 1.18, spot.r * ROW_SPACING + ROW_SPACING / 2);
      seg.group.add(obj);
      const entry = { obj, letter: ltr, lane: spot.l, z: worldZ, taken: false, pop: null };
      if (!seg.wordLetters) seg.wordLetters = [];
      seg.wordLetters.push(entry);
      this.activeWordLetters.push(entry);
    }
  }

  _showVariant(obj, beatId) {
    const want = obj.userData[beatId] || obj.children[0];
    for (const c of obj.children) c.visible = (c === want);
  }

  _dress(seg, beatId, rng) {
    const piece = pieceAt(seg.zStart);
    const place = (kind, x, z, ry = 0, scale = 1, y = 0) => {
      // Nothing across the road under the kites or the bike, and only buildings beside the roofs
      if (piece && (piece.kind === 'roofs' ? Math.abs(x) < 12 : x === 0)) return null;
      const p = this._prop(kind);
      p.position.set(x, y, z);
      p.rotation.y = ry;
      if (scale !== 1) p.scale.setScalar(scale);
      seg.group.add(p);
      seg.props.push(p);
      if (p.userData?.isCrowd) {
        p.userData.localBaseZ = z;
        p.userData.worldZ = seg.zStart + z;
        p.userData.side = x < 0 ? -1 : 1;
        p.userData.baseRotY = ry;
        Object.assign(p.userData, { baseX: x, standY: y, care: 0, stepBack: 0, turned: 0, mood: null });
        const act = p.userData.activity = pickHabit(kind, rng.next());
        p.userData.fresh = true;
        p.userData.phase = rng.next() * Math.PI * 2;
        p.userData.walkDir = rng.chance(0.5) ? 1 : -1;
        p.userData.walkSpeed = WALKS.has(act) ? (1.1 + rng.next() * 0.75) : 0;
        if (p.userData.walkSpeed && p.userData.isRiggedCrowd) p.userData.actions.walk.timeScale = p.userData.walkSpeed * 0.345;   // a stride covers 1.7 m in 0.58 s
        p.userData.walkRange = 3.0 + rng.next() * 2.8;
        p.userData.walkOffset = (rng.next() - 0.5) * 2.0;
        this.activeCrowd.push(p);
      }
      return p;
    };
    // Two people talking: face to face, turn about
    const talk = (a, b) => {
      if (!a || !b) return;
      for (const [one, other] of [[a, b], [b, a]]) Object.assign(one.userData, { activity: 'chat', walkSpeed: 0, walkOffset: 0, baseRotY: Math.atan2(other.position.x - one.position.x, other.position.z - one.position.z) });
      b.userData.phase = (a.userData.phase + Math.PI) % (Math.PI * 2);
    };
    const sideX = 12.1; // Front facades meet the outer edge of the 4.6m concrete sidewalk (~8.3m)
    const lampSide = rng.chance(0.5) ? -1 : 1;
    place(lampSide < 0 ? 'catenaryL' : 'catenaryR', lampSide * 4.2, 10 + rng.next() * 12, 0, 1, 0.22);

    const placeSlot = (side, kind, z) => {
      const y = (kind.startsWith('protoCross') || kind.startsWith('protoPark')) ? 0 : 0.22;
      place(kind, side * sideX, z, side < 0 ? Math.PI / 2 : -Math.PI / 2, 1, y);
    };
    const isCross = (k) => k.startsWith('protoCross');

    if (beatId === 'market' || beatId === 'flooded' || beatId === 'seawall' || beatId === 'surge') {
      const banks = {
        market: {
          L: [
            ['haveli0', 'protoPark', 'protoTower0'],
            ['protoCross0', 'chaiDhaba', 'wazirKhan'],
            ['protoTower1', 'protoCross1', 'haveli2']
          ],
          R: [
            ['protoTower2', 'protoCross2', 'chaiDhaba'],
            ['haveli1', 'protoPark', 'protoTower3'],
            ['wazirKhan', 'protoCross3', 'haveli3']
          ]
        },
        flooded: {
          L: [
            ['anarkali', 'protoCross0', 'protoTower0'],
            ['protoPark', 'haveli0', 'anarkali'],
            ['chaiDhaba', 'protoCross1', 'protoTower2']
          ],
          R: [
            ['protoTower1', 'anarkali', 'protoPark'],
            ['haveli1', 'protoCross2', 'wazirKhan'],
            ['anarkali', 'protoPark', 'protoTower3']
          ]
        },
        seawall: {
          L: [
            ['mallGPO', 'protoPark', 'protoTower0'],
            ['protoCross0', 'wazirKhan', 'protoTower2'],
            ['haveli3', 'protoCross1', 'mallGPO']
          ],
          R: [
            ['protoTower1', 'protoCross2', 'mallGPO'],
            ['haveli2', 'protoPark', 'protoTower3'],
            ['wazirKhan', 'protoCross3', 'anarkali']
          ]
        },
        surge: {
          L: [
            ['neonTower0', 'protoCross0', 'neonCafe'],
            ['protoPark', 'neonTower1', 'neonCafe'],
            ['neonTower0', 'protoCross1', 'protoTower2']
          ],
          R: [
            ['neonCafe', 'neonTower1', 'protoCross2'],
            ['neonTower0', 'protoPark', 'neonCafe'],
            ['protoTower3', 'protoCross3', 'neonTower1']
          ]
        }
      }[beatId];

      // Any building of the district on either side, but none that was just seen and never two side streets facing each other
      const all = [...new Set([...banks.L, ...banks.R].flat())];
      const draw = (facing) => {
        const fit = all.filter((k) => !this._built.includes(k) && !(facing && isCross(k) && isCross(facing)));
        const k = fit[Math.floor(rng.next() * fit.length)];
        this._built.push(k);
        if (this._built.length > 4) this._built.shift();
        return k;
      };
      const rowL = [], rowR = [];
      for (let s = 0; s < 3; s++) { rowL.push(draw()); rowR.push(draw(rowL[s])); }
      const slotZ = [8, 24, 40];

      for (let s = 0; s < 3; s++) {
        const lk = rowL[s];
        const rk = rowR[s];
        placeSlot(-1, lk, slotZ[s]);
        placeSlot(1, rk, slotZ[s]);
        if (beatId === 'seawall' || beatId === 'surge') {
          if (!isCross(lk)) place('palmTree', -4.85, slotZ[s] + 5.8, s * 1.1, 1, 0.22);
          if (!isCross(rk)) place('palmTree', 4.85, slotZ[s] + 5.8, s * 1.7, 1, 0.22);
        }
      }

      // Varied animated pedestrians + tucked footpath furniture/planters/CD-70s on the 0.22m sidewalks
      const npcRoles = ['npcChaiwala', 'npcUncle', 'npcShopper0', 'npcShopper1', 'npcShopper2', 'npcKid'];
      const furnPool = ['foodTable', 'chaiBench', 'streetPlanter'];
      // Weaker tiers get a thinner crowd. Dressing runs last in _spawn, so this
      // changes the scenery a seed produces but never its obstacles or pickups.
      const density = this.q?.propDensity ?? 1;
      for (let s = 0; s < 3; s++) {
        if (!isCross(rowL[s]) && !rowL[s].startsWith('protoPark')) {
          const zJitter = (rng.next() - 0.5) * 3.0;
          const npcL = npcRoles[Math.floor(rng.next() * npcRoles.length)];
          const zL = slotZ[s] + zJitter;
          const xL = -5.55 - rng.next() * 0.55;
          const oneL = rng.next() < density ? place(npcL, xL, zL, Math.PI / 2, 1, 0.22) : null;
          if (rng.chance(0.28) && rng.next() < density) {
            const mateL = npcRoles[Math.floor(rng.next() * npcRoles.length)];
            const pA = place(mateL, xL - 0.35, zL + 1.15, Math.PI, 1, 0.22);
            talk(oneL, pA);
          }
          if (rng.chance(0.55)) {
            const fk = furnPool[Math.floor(rng.next() * furnPool.length)];
            const fx = fk === 'streetPlanter' ? -4.75 : -7.35;
            place(fk, fx, slotZ[s] + (rng.next() - 0.5) * 3.6, fk === 'chaiBench' ? 0 : (rng.next() - 0.5) * 0.4, 1, 0.22);
          } else if (s === 2 && rng.chance(0.75)) {
            place(rng.chance(0.5) ? 'cd70Red' : 'cd70Black', -4.75, slotZ[s] + 3.1, 0.28 + (rng.next() - 0.5) * 0.3, 1, 0.22);
          }
        }
        if (!isCross(rowR[s]) && !rowR[s].startsWith('protoPark')) {
          const zJitter = (rng.next() - 0.5) * 3.0;
          const npcR = npcRoles[Math.floor(rng.next() * npcRoles.length)];
          const zR = slotZ[s] + zJitter;
          const xR = 5.55 + rng.next() * 0.55;
          const oneR = rng.next() < density ? place(npcR, xR, zR, -Math.PI / 2, 1, 0.22) : null;
          if (rng.chance(0.28) && rng.next() < density) {
            const mateR = npcRoles[Math.floor(rng.next() * npcRoles.length)];
            const pB = place(mateR, xR + 0.35, zR - 1.15, 0, 1, 0.22);
            talk(oneR, pB);
          }
          if (rng.chance(0.55)) {
            const fk = furnPool[Math.floor(rng.next() * furnPool.length)];
            const fx = fk === 'streetPlanter' ? 4.75 : 7.35;
            place(fk, fx, slotZ[s] + (rng.next() - 0.5) * 3.6, fk === 'chaiBench' ? 0 : (rng.next() - 0.5) * 0.4, 1, 0.22);
          } else if (s === 0 && rng.chance(0.75)) {
            place(rng.chance(0.5) ? 'cd70Black' : 'cd70Red', 4.75, slotZ[s] - 2.9, -0.28 + (rng.next() - 0.5) * 0.3, 1, 0.22);
          }
        }
      }

      if (this._gate(seg, rng)) {
        if (beatId === 'surge') place('neonArch', 0, 28, 0);
        else if (beatId === 'market' || beatId === 'seawall') place('delhiGate', 0, 32, 0);
        else place('footbridge', 0, 28, 0);
      }

    } else if (beatId === 'viaduct') {
      // CANAL ROAD: Illuminated Lahore Canal on the left + clean Proto-Series buildings & parks on the right
      place('canalWater', -7.2, 0, 0);
      for (let i = 0; i < 4; i++) {
        const z = 6 + i * 11.5;
        place('canalTree', -6.8, z, i * 1.4, 1, 0.15);
        place('canalTree', 5.2, z + 3, i * 1.9, 1, 0.22);
      }
      const rightCanal = rng.chance(0.5) ? ['mallGPO', 'protoPark', 'protoTower0'] : ['protoTower1', 'protoCross0', 'chaiDhaba'];
      for (let s = 0; s < 3; s++) {
        placeSlot(1, rightCanal[s], 8 + s * 16);
      }
      place('npcShopper1', -5.4, 12, Math.PI / 2, 1, 0.22);
      place('npcShopper2', -5.7, 13.3, Math.PI * 0.85, 1, 0.22);
      place('npcKid', -5.4, 28, Math.PI / 2, 1, 0.22);
      place('npcChaiwala', 5.9, 10, -Math.PI / 2, 1, 0.22);
      place('npcUncle', 5.8, 21, -Math.PI / 2, 1, 0.22);
      place('npcShopper0', 5.5, 34, -Math.PI / 2, 1, 0.22);
      place('cd70Red', 4.8, 38, -0.3, 1, 0.22);
      if (this._gate(seg, rng)) place('footbridge', 0, 28, 0);
    }
  }

  /** Something over the road now and then: never in neighbouring segments, never missing for long. */
  _gate(seg, rng) {
    const since = seg.index - this._gateSeg;
    if (since < 2 || (since < 5 && !rng.chance(0.4))) return false;
    this._gateSeg = seg.index;
    return true;
  }

  _recycle(seg) {
    seg.gone = true;
    for (const p of seg.props) {
      seg.group.remove(p);
      p.visible = false;
      this.propPools[p.userData.propKind]?.release(p);
    }
    for (const e of seg.extras) {
      seg.group.remove(e.obj);
      e.obj.visible = false;
      this.pools[e.pool]?.release(e.obj);
      if (e.tram) { const i = this.activeTrams.indexOf(e.tram); if (i >= 0) this.activeTrams.splice(i, 1); }
    }
    for (const c of seg.capsules) {
      seg.group.remove(c.obj);
      c.obj.visible = false;
      this.pools.capsule.release(c.obj);
      const i = this.activeCapsules.indexOf(c);
      if (i >= 0) this.activeCapsules.splice(i, 1);
    }
    for (const sn of (seg.snatches || [])) { sn.obj.removeFromParent(); if (sn.out) sn.retired = true; else sn.pool.release(sn.obj); }   // an owner out chasing takes his stall along
    this.activeSnatches = this.activeSnatches.filter((sn) => sn.obj && sn.obj.parent);
    for (const p of seg.powerups) {
      seg.group.remove(p.obj);
      p.obj.visible = false;
      this.pools[`pu_${p.kind}`].release(p.obj);
      const i = this.activePowerups.indexOf(p);
      if (i >= 0) this.activePowerups.splice(i, 1);
    }
    for (const mb of (seg.mysteryBoxes || [])) {
      seg.group.remove(mb.obj);
      mb.obj.visible = false;
      this.pools.mysteryBox.release(mb.obj);
      const i = this.activeMysteryBoxes.indexOf(mb);
      if (i >= 0) this.activeMysteryBoxes.splice(i, 1);
    }
    for (const wl of (seg.wordLetters || [])) {
      seg.group.remove(wl.obj);
      wl.obj.visible = false;
      this.pools.wordLetter.release(wl.obj);
      const i = this.activeWordLetters.indexOf(wl);
      if (i >= 0) this.activeWordLetters.splice(i, 1);
    }
    this.animLamps = this.animLamps.filter((o) => o && o.parent);
    this.activeCrowd = this.activeCrowd.filter((o) => o && o.parent);
    seg.group.clear();
    this.root.remove(seg.group);
    this.pools.segment.release(seg.group);
    const i = this.segments.indexOf(seg);
    if (i >= 0) this.segments.splice(i, 1);
  }

  /** Rewrite the road instances. Only runs when the set of segments changes. */
  _layRoad() {
    const counts = [0, 0];
    for (const s of this.segments) {
      s.group.updateMatrixWorld(true);
      for (let r = 0; r < ROWS_PER_SEGMENT; r++) {
        const row = s.rows[r] || '...';
        // One zebra crossing per block, on a row with no hole in it
        const k = r === 4 && !row.includes(CHARS.GAP) ? 1 : 0;
        for (let l = 0; l < 3; l++) {
          if ((row[l] === CHARS.GAP && !deckAt(s.zStart + r * ROW_SPACING)) || counts[k] >= MAX_TILES) continue;
          _m.makeTranslation(LANE_X[l], 0, r * ROW_SPACING + ROW_SPACING / 2).premultiply(s.group.matrixWorld);
          this.roadField[k].setMatrixAt(counts[k]++, _m);
        }
      }
    }
    this.roadField.forEach((f, k) => { f.count = counts[k]; f.instanceMatrix.needsUpdate = true; });
  }

  _drawCoins(playerZ) {
    let n = 0;
    for (const c of this.activeCapsules) {
      const o = c.obj;
      if (!o.visible || c.z < playerZ - 8 || c.z > playerZ + COIN_FAR || n >= MAX_COINS) continue;
      o.updateMatrix();
      _m.multiplyMatrices(c.seg.group.matrixWorld, o.matrix);
      for (const f of this.coinField) f.setMatrixAt(n, _m);
      n++;
    }
    const { time } = this.coinField[1].material.userData;
    if (time) time.value = (this.time || 0) % 600;
    for (const f of this.coinField) { f.count = n; f.instanceMatrix.needsUpdate = true; }
  }

  /** Cells (obstacle rows) the player crossed between two Z positions. */

  /** Commit a true 90-degree Temple Run turn at a Chowk junction:
   *  prunes old straight segments past the junction and pivots the world cursor
   *  90 degrees onto the chosen perpendicular Lahore street!
   */
  commitTurn(seg, dir) {
    const newHeading = dir === 'left' ? turnLeft(seg.heading) : turnRight(seg.heading);
    const localCenter = seg.decisionZ - seg.zStart;
    const exitPos = localToWorld(seg.originX, seg.originZ, seg.heading, localCenter, dir === 'left' ? 7 : -7);
    const newStartZ = seg.decisionZ + 7;

    const keep = [];
    for (const s of this.segments) {
      if (s.zStart > seg.zStart) {
        this._recycle(s);
      } else {
        keep.push(s);
      }
    }
    this.segments = keep;
    seg.decided = true;
    for (const ex of seg.extras || []) {
      if (ex.pool === 'fork' && ex.obj?.userData) {
        if (dir === 'left' && ex.obj.userData.armLeft) ex.obj.userData.armLeft.visible = false;
        if (dir === 'right' && ex.obj.userData.armRight) ex.obj.userData.armRight.visible = false;
      }
    }

    this.heading = newHeading;
    this.cursorX = exitPos.x;
    this.cursorZ = exitPos.z;
    this.nextZ = newStartZ;
    return { newHeading, originX: exitPos.x, originZ: exitPos.z, zStart: newStartZ };
  }

  /** Floating-origin recentering so coordinates stay near (0,0) across any distance/direction. */
  shiftOrigin(dx, dz) {
    this.cursorX -= dx;
    this.cursorZ -= dz;
    for (const s of this.segments) {
      s.originX -= dx;
      s.originZ -= dz;
      s.group.position.x -= dx;
      s.group.position.z -= dz;
    }
    this._layRoad();
  }

  crossings(z0, z1) {
    const out = [];
    for (const s of this.segments) {
      if (s.zStart + SEGMENT_LENGTH + 20 < z0 || s.zStart - 8 > z1) continue;
      for (const c of s.cells) {
        let halfD = 0.45;
        if (c.kind === 'tram') {
          halfD = c.obj?.userData?.halfLength ?? 1.95;
        } else if (c.kind === 'blocker') {
          const activeChild = c.obj?.children?.find((ch) => ch.visible);
          halfD = activeChild?.userData?.halfLength ?? c.obj?.userData?.halfLength ?? 1.75;
        }
        if (z1 >= c.z - halfD && z0 <= c.z + halfD) out.push(c);
      }
    }
    return out;
  }

  /** Requirement for a lane at a given Z, used for the near-miss check. */
  requirementAt(z, lane) {
    for (const s of this.segments) {
      if (z < s.zStart || z >= s.zStart + SEGMENT_LENGTH) continue;
      const r = Math.floor((z - s.zStart) / ROW_SPACING);
      const ch = s.rows[r]?.[lane] ?? '.';
      return cellRequirement(ch);
    }
    return 'free';
  }

  /** Metres to the nearest thing spanning the road between z0 and z1, or Infinity. */
  gateBetween(z0, z1) {
    let best = Infinity;
    for (const s of this.segments) for (const p of s.props) {
      const z = s.zStart + p.position.z;
      if (GATES.includes(p.userData.propKind) && z >= z0 && z <= z1) best = Math.min(best, z);
    }
    return best;
  }

  segmentAt(z) {
    return this.segments.find((s) => z >= s.zStart && z < s.zStart + SEGMENT_LENGTH) || null;
  }

  /** Fork decision lines the player crossed; the caller applies the choice. */
  forkCrossings(z0, z1) {
    const out = [];
    for (const s of this.segments) {
      if (s.isFork && s.openStraight && !s.decided && s.decisionZ > z0 && s.decisionZ <= z1) { s.decided = true; out.push(s); }
    }
    return out;
  }


  /** Hide straight segments behind an undecided 2-Way T-Junction so the Mughal facade truly ends the road until you turn! */
  _syncJunctionOcclusion(playerZ) {
    const blockingFork = this.segments.find((s) => s.isFork && !s.isThreeWay && !s.decided && s.decisionZ > playerZ - 2);
    for (const s of this.segments) {
      if (!s.group) continue;
      if (blockingFork && s.zStart > blockingFork.zStart) {
        s.group.visible = false;
      } else {
        s.group.visible = true;
      }
    }
  }

  update(dt, playerZ, speed, freezeTraffic = false) {
    this._syncJunctionOcclusion(playerZ);
    this._showNear(playerZ);
    this.time = (this.time || 0) + dt;
    // Pedestrians get on with their day until the chase reaches them, then react to it
    const t = this.time;
    this.crowdShock = Math.max(0, (this.crowdShock || 0) - dt);
    this._crowdStep = ((this._crowdStep || 0) + 1) % 3;
    for (let i = 0; i < this.activeCrowd.length; i++) {
      const npc = this.activeCrowd[i];
      const u = npc.userData;
      if (!u || !u.isCrowd) continue;
      const dz = u.worldZ - playerZ;

      // The crowd is the single biggest draw cost in a frame (measured: 440
      // skinned NPCs, ~25ms of a ~44ms frame). Past this distance they are
      // washed out by fog and a couple of pixels tall, so drawing them buys
      // nothing. Animation already stops at 30m; this stops the draw too.
      const far = this.q?.crowdFar ?? 150;
      const show = dz > (playerZ < 12 ? -70 : -12) && dz < far;
      if (npc.visible !== show) npc.visible = show;
      if (!show) continue;

      // Further off they hold the pose they were last seen in
      if (dz < (playerZ < 12 ? -40 : -7) || (dz > 46 && !u.fresh)) continue;

      if (u.isRiggedCrowd && u.mixer) {
        const act = u.activity || (u.walkSpeed ? 'stroll' : 'chat');
        const nearRunner = (u.care || 0) > 0.3;
        const wantWave = act === 'hawker' && !nearRunner;
        const walking = u.walkSpeed && !nearRunner;
        const want = walking
          ? (u.actions?.walk || u.actions?.idle)
          : (wantWave ? (u.actions?.wave || u.actions?.idle) : (u.actions?.idle || u.actions?.walk));
        if (want && u.activeAction !== want) {
          want.reset().fadeIn(0.18).play();
          u.activeAction?.fadeOut(0.18);
          u.activeAction = want;
        }
        if (walking) {
          u.walkOffset += u.walkDir * u.walkSpeed * dt;
          if (u.walkOffset > u.walkRange) { u.walkOffset = u.walkRange; u.walkDir = -1; }
          else if (u.walkOffset < -u.walkRange) { u.walkOffset = -u.walkRange; u.walkDir = 1; }
          npc.position.z = u.localBaseZ + u.walkOffset;
          u.worldZ = (npc.parent?.position.z || 0) + npc.position.z;
        }
        if (u.walkSpeed) {
          const way = u.walkDir > 0 ? 0 : Math.PI, turn = way - (u.face ?? way);
          u.face = u.fresh ? way : u.face + turn * Math.min(1, dt * 6);   // round on their heel, not in a blink
          npc.rotation.y = u.face;
        } else if (act === 'chat') {
          npc.rotation.y = (u.baseRotY ?? 0) + Math.sin(t * 1.4 + (u.phase || 0)) * 0.14;
        } else {
          npc.rotation.y = u.baseRotY ?? (u.side < 0 ? Math.PI / 2 : -Math.PI / 2);
        }
        const eyes = { playerX: this.runnerX || 0, playerZ, shock: this.crowdShock > 0 };
        LAHORE_CROWD.reactCrowd(npc, dt, t, eyes);
        // Every frame up close, every third one further off
        if (dz <= 24 || u.fresh || (i % 3) === this._crowdStep) {
          u.mixer.update(dt + (u._dtAcc || 0));
          u._dtAcc = 0;
          busyCrowd(npc, t);
          if (dz <= 16) LAHORE_CROWD.poseCrowd(npc, t, eyes);
          u.fresh = false;
        } else u._dtAcc = (u._dtAcc || 0) + dt;
        continue;
      }

      if (!npc._body) {
        npc._body = npc.getObjectByName('npcBody');
        npc._head = npc.getObjectByName('npcHead');
        npc._armL = npc.getObjectByName('npcArmL');
        npc._armR = npc.getObjectByName('npcArmR');
        npc._legL = npc.getObjectByName('npcLegL');
        npc._legR = npc.getObjectByName('npcLegR');
      }
      if (!npc._body) continue;

      if (u.walkSpeed) {
        u.walkOffset += u.walkDir * u.walkSpeed * dt;
        if (u.walkOffset > u.walkRange) { u.walkOffset = u.walkRange; u.walkDir = -1; }
        else if (u.walkOffset < -u.walkRange) { u.walkOffset = -u.walkRange; u.walkDir = 1; }
        npc.position.z = u.localBaseZ + u.walkOffset;
        u.worldZ = (npc.parent?.position.z || 0) + npc.position.z;
        npc.rotation.y = u.walkDir > 0 ? 0 : Math.PI;
        const step = t * 5.2 + u.phase;
        npc._body.position.y = u.baseY + Math.abs(Math.sin(step)) * 0.04;
        if (npc._legL) npc._legL.rotation.x = Math.sin(step) * 0.52;
        if (npc._legR) npc._legR.rotation.x = Math.sin(step + Math.PI) * 0.52;
        if (npc._armL) { npc._armL.rotation.x = Math.sin(step + Math.PI) * 0.42; npc._armL.rotation.z = 0.06; }
        if (npc._armR) { npc._armR.rotation.x = Math.sin(step) * 0.42; npc._armR.rotation.z = -0.06; }
        if (npc._head) npc._head.rotation.y = Math.sin(t * 1.1 + u.phase) * 0.14;
      } else {
        const act = u.activity || 'chat';
        const ph = u.phase || 0;
        npc.rotation.y = u.baseRotY ?? (u.side < 0 ? Math.PI / 2 : -Math.PI / 2);
        if (npc._legL) npc._legL.rotation.x = 0;
        if (npc._legR) npc._legR.rotation.x = 0;
        if (act === 'hawker') {
          // Chaiwala / vendor beckoning customers warmly
          npc._body.position.y = u.baseY + Math.abs(Math.sin(t * 3.8 + ph)) * 0.03;
          if (npc._armR) { npc._armR.rotation.x = -1.6 + Math.sin(t * 6.5 + ph) * 0.45; npc._armR.rotation.z = -0.18; }
          if (npc._armL) { npc._armL.rotation.x = -0.6 + Math.cos(t * 3.2 + ph) * 0.2; npc._armL.rotation.z = 0.10; }
          if (npc._head) { npc._head.rotation.y = Math.sin(t * 2.1 + ph) * 0.28; npc._head.rotation.x = 0; }
        } else {
          // Lively Lahori conversation gesturing & nodding
          npc._body.position.y = u.baseY + Math.abs(Math.sin(t * 2.6 + ph)) * 0.022;
          if (npc._armL) { npc._armL.rotation.x = -0.55 + Math.sin(t * 4.2 + ph) * 0.28; npc._armL.rotation.z = 0.14; }
          if (npc._armR) { npc._armR.rotation.x = -0.45 + Math.cos(t * 3.8 + ph) * 0.25; npc._armR.rotation.z = -0.12; }
          if (npc._head) { npc._head.rotation.x = Math.sin(t * 3.4 + ph) * 0.10; npc._head.rotation.y = Math.sin(t * 1.7 + ph) * 0.24; }
        }
      }
    }
    // capsules spin and bob
    for (let i = 0; i < this.activeCapsules.length; i++) {
      const c = this.activeCapsules[i];
      const o = c.obj;
      if (c.taken) {
        if (c.pop == null) continue;
        c.pop += dt / CONFIG.juice.capsulePopTime;
        if (c.pop >= 1) { o.visible = false; c.pop = null; continue; }
        const k = c.pop;
        o.scale.setScalar(Math.max(0.05, 1.15 - k * 1.15));
        o.position.y += dt * 7.2;
        o.rotation.y += dt * 9;
        continue;
      }
      if (c.pulled) continue;
      const cz = c.z - playerZ;
      if (cz < -4 || cz > 62) continue;
      o.rotation.y += dt * 2.2;
      o.position.y = (o.userData.baseY ?? 1.0) + Math.sin(t * 3 + c.z) * 0.08;
    }
    this._drawCoins(playerZ);
    for (const sn of this.activeSnatches) {
      const sz = sn.z - playerZ;
      if (sn.taken || sz < -6 || sz > 40) continue;
      sn.ring.scale.setScalar(1 + Math.sin(t * 6) * 0.08);
      updateVendor(sn, dt, t, { dz: sz, x: this.runnerLaneX || 0 });
    }
    for (const p of this.activePowerups) {
      const o = p.obj;
      if (p.taken) {
        if (p.pop == null) continue;
        p.pop += dt / 0.18;
        if (p.pop >= 1) { o.visible = false; p.pop = null; continue; }
        const k = p.pop;
        o.scale.setScalar(1 + k * 0.75);
        o.position.y += dt * 4.5;
        if (o.userData.core) o.userData.core.rotation.y += dt * 14;
        continue;
      }
      const pz = p.z - playerZ;
      if (pz < -6 || pz > 75) continue;
      o.position.y = deckAt(p.z) + 1.25 + Math.sin(this.time * 2.8 + p.z) * 0.14;
      const u = o.userData;
      if (u.core) {
        u.core.rotation.y += dt * 2.1;
      } else {
        o.rotation.y += dt * 1.8;
      }
      if (u.ring) u.ring.rotation.z += dt * 2.2;
      if (u.orbit) {
        u.orbit.rotation.y += dt * 2.6;
        u.orbit.rotation.x = 0.95 + Math.sin(this.time * 2.0 + p.z) * 0.25;
      }
      if (u.burst) {
        const s = 1 + Math.sin(this.time * 5.2 + p.z) * 0.14;
        u.burst.scale.setScalar(s);
        u.burst.rotation.z -= dt * 0.9;
      }
      if (u.beam) u.beam.material.opacity = 0.13 + Math.sin(this.time * 4.0 + p.z) * 0.05;
    }
    for (const mb of this.activeMysteryBoxes) {
      const o = mb.obj;
      if (mb.taken) {
        if (mb.pop == null) continue;
        mb.pop += dt / 0.20;
        if (mb.pop >= 1) { o.visible = false; mb.pop = null; continue; }
        o.scale.setScalar(1 + mb.pop * 0.65);
        o.position.y += dt * 4.2;
        o.rotation.y += dt * 11;
        continue;
      }
      const mz = mb.z - playerZ;
      if (mz < -6 || mz > 75) continue;
      o.rotation.y += dt * 1.8;
      o.position.y = deckAt(mb.z) + 0.78 + Math.sin(this.time * 2.8 + mb.z) * 0.12;
      if (o.userData.ring) {
        o.userData.ring.scale.setScalar(1 + Math.sin(this.time * 4.5 + mb.z) * 0.12);
      }
      if (o.userData.glowCol) {
        o.userData.glowCol.material.opacity = 0.12 + Math.sin(this.time * 5.0 + mb.z) * 0.06;
      }
    }
    for (const wl of this.activeWordLetters) {
      const o = wl.obj;
      if (wl.taken) {
        if (wl.pop == null) continue;
        wl.pop += dt / 0.18;
        if (wl.pop >= 1) { o.visible = false; wl.pop = null; continue; }
        o.scale.setScalar(1 + wl.pop * 0.75);
        o.position.y += dt * 4.6;
        o.rotation.y += dt * 14;
        continue;
      }
      const wz = wl.z - playerZ;
      if (wz < -6 || wz > 75) continue;
      o.rotation.y += dt * 2.3;
      o.position.y = deckAt(wl.z) + 1.18 + Math.sin(this.time * 3.1 + wl.z) * 0.14;
      if (o.userData.ring) {
        o.userData.ring.scale.setScalar(1 + Math.sin(this.time * 5.0 + wl.z) * 0.10);
      }
    }
    // Tip over tripped low barriers smoothly instead of frozen obstacle ghosting
    for (const s of this.segments) {
      if (s.zStart + SEGMENT_LENGTH < playerZ - 8 || s.zStart > playerZ + 32) continue;
      for (const c of s.cells) {
        if (c._tripped && c.obj) {
          c._tripT = (c._tripT || 0) + dt;
          c.obj.rotation.x = Math.min(1.22, c._tripT * 8.5);
          c.obj.position.y = deckAt(c.z) + Math.max(0, Math.sin(Math.min(Math.PI, c._tripT * 11)) * 0.24);
        }
      }
    }
    // oncoming Pakistani cars & rickshaws drive toward the player down the lanes with 1:1 hitbox sync
    for (const tr of this.activeTrams) {
      const distAhead = tr.z - playerZ;
      if (!freezeTraffic && !tr.moving && distAhead <= (tr.triggerAhead ?? 44)) {
        if ((tr.startDelay || 0) > 0) tr.startDelay = Math.max(0, tr.startDelay - dt);
        else tr.moving = true;
      }
      const isMovingNow = !freezeTraffic && tr.moving && tr.z > tr.minZ;
      const distToStop = Math.max(0, tr.z - tr.minZ);
      const ease = isMovingNow ? Math.min(1, 0.25 + distToStop / 2.2) : 0;
      if (isMovingNow) {
        tr.z = Math.max(tr.minZ, tr.z - tr.driveSpeed * ease * dt);
      }
      if (!freezeTraffic && !tr.honked && speed > 0 && distAhead > 15 && distAhead < 34) {
        tr.honked = true;
        if (this.time - (this._lastHornAt ?? -9) > 1.35) {
          this._lastHornAt = this.time;
          tr.flashT = 0.52;
          this.onVehicleApproach?.(tr);
        }
      }
      const ud = tr.obj.userData;
      if (distAhead > -12 && distAhead < 85) {
        if (tr.flashT > 0) {
          tr.flashT = Math.max(0, tr.flashT - dt);
          const hi = tr.flashT > 0 && Math.sin(tr.flashT * 26) > 0;
          if (ud.headlightMeshes && ud.headlightBaseMat && ud.headlightFlashMat) {
            const wantMat = hi ? ud.headlightFlashMat : ud.headlightBaseMat;
            for (let mi = 0; mi < ud.headlightMeshes.length; mi++) {
              if (ud.headlightMeshes[mi].material !== wantMat) ud.headlightMeshes[mi].material = wantMat;
            }
          }
          if (ud.beamMesh) ud.beamMesh.scale.set(hi ? 1.14 : 1.0, hi ? 1.28 : 1.0, 1.0);
        } else {
          if (ud.headlightMeshes && ud.headlightBaseMat) {
            for (let mi = 0; mi < ud.headlightMeshes.length; mi++) {
              if (ud.headlightMeshes[mi].material !== ud.headlightBaseMat) ud.headlightMeshes[mi].material = ud.headlightBaseMat;
            }
          }
          if (ud.beamMesh && ud.beamMesh.scale.x !== 1) ud.beamMesh.scale.set(1, 1, 1);
        }
      }
      tr.obj.position.z = tr.z - tr.segZStart;
      if (tr.cell) tr.cell.z = tr.z;
      const body = ud.body;
      if (body) {
        body.position.z = 0;
        body.position.y = isMovingNow ? Math.abs(Math.sin(this.time * 16 + tr.phase)) * 0.016 : 0;
      }
      const wheels = ud.wheels;
      if (wheels && isMovingNow) {
        const spinDelta = -(tr.driveSpeed * ease) * dt * 2.8;
        for (let wi = 0; wi < wheels.length; wi++) wheels[wi].rotation.x += spinDelta;
      }
      tr.obj.rotation.y = 0;
    }
    const flash = (Math.sin(this.time * 7) > 0) ? 1.5 : 0.25;
    WARN_GLOW.emissiveIntensity = flash;
    for (const l of this.animLamps) {
      if (!l) continue;
      const lamps = l.userData?.lamps || (l.userData?.lamp ? [l.userData.lamp] : []);
      for (const lamp of lamps) if (lamp?.material) lamp.material.emissiveIntensity = flash;
    }
  }

  setQuality(q) { this.q = q; }

  get poolStats() {
    const out = {};
    for (const [k, p] of Object.entries(this.pools)) out[k] = p.stats;
    for (const [k, p] of Object.entries(this.propPools)) out[k] = p.stats;
    return out;
  }

  dispose() {
    this.reset();
    this.scene.remove(this.root);
    for (const list of Object.values(this.propCache)) {
      for (const o of list) o.traverse?.((m) => m.geometry?.dispose?.());
    }
    log.info('track disposed');
  }
}
