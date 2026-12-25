import * as THREE from 'three';
import { LANE_X } from '../core/Config.js';
import { HEADINGS, localToWorld } from './DirectionSystem.js';
import { GIFTS, genieGift, stock } from './Shop.js';
import { pieceAt, rivalKites, throwLanes } from './SetPieces.js';
import { LAHORE_CROWD } from '../world/LahoreCrowd.js';
import { buildPatang } from '../world/Patang.js';
import { buildChappal, buildGenie, buildKiteSky, buildMatka, buildTarget } from '../world/SetPieceArt.js';

const smooth = (v) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };
const LEAD = 6, FLIGHT = 0.8, WARN = 1.15;   // metres Chacha rides ahead; seconds a chappal flies; seconds you see where it will land
const SKY = 70, WISH_TIME = 2;

/** Plays the set pieces that need more than a street: Basant, Chacha's bike chase, and the genie. */
export class Pieces {
  constructor(game) {
    this.g = game;
    this.on = null;
    this.wishT = 0;
    this.genieT = 0;
  }

  /** Built behind the menu, so nothing is made mid-run. */
  build() {
    if (this.root) return;
    const add = (o) => { o.visible = false; this.root.add(o); return o; };
    this.root = new THREE.Group();
    this.g.scene.add(this.root);
    this.shots = [0, 1, 2, 3, 4, 5].map((i) => ({ obj: add(i % 3 === 2 ? buildMatka() : buildChappal()), mark: add(buildTarget()), live: false }));
    for (const s of this.shots) s.obj.scale.setScalar(1.5);   // big enough to read at speed
    this.sky = add(buildKiteSky(SKY));
    const string = new THREE.CylinderGeometry(0.03, 0.03, 1, 5).translate(0, 0.5, 0), glow = new THREE.MeshBasicMaterial({ color: 0xfff07a });
    const ring = new THREE.TorusGeometry(0.5, 0.05, 6, 22);
    this.rivals = Array.from({ length: 9 }, (_, i) => {
      const kite = add(buildPatang(0.95, ['rani', 'firoza', 'sabz', 'shahi'][i % 4]));
      return { kite, string: add(new THREE.Mesh(string, glow)), ring: add(new THREE.Mesh(ring, glow)), i: -1, cutT: -1 };
    });
    this.genie = add(buildGenie());
    this._mount();
  }

  reset() {
    this._stop();
    this.cuts = this.chases = 0;
    this.wishT = this.genieT = this.giftT = 0;
    if (this.genie) this.genie.visible = false;
  }

  /** World place `ahead` metres past the runner, `side` metres across the street. */
  _at(ahead, side, up) {
    const r = this.g.runner, w = localToWorld(r.segOriginX, r.segOriginZ, r.heading, r.z + ahead - r.segZStart, side);
    return new THREE.Vector3(w.x, up, w.z);
  }

  get chasing() { return this.on?.kind === 'chase'; }
  /** The world slows a little while a wish is being picked. */
  get pace() { return this.wishT > 0 ? 0.6 : 1; }

  update(dt) {
    const g = this.g, r = g.runner, p = r.alive && !(g.openingT > 0) ? pieceAt(r.z) : null;
    if (this.on && p?.n !== this.on.n) this._finish(r.alive);
    if (p && !this.on) this._start(p);
    this.t += dt;
    this.yaw = HEADINGS[r.heading & 3].yaw;
    if (this.on?.kind === 'chase') this._chase(dt);
    if (this.on?.kind === 'basant') this._basant(dt);
    this._genie(dt, r.alive);
  }

  _start(p) {
    this.build();
    this.on = p;
    this.t = 0;
    this.count = this.streak = 0;
    const { ui, bus } = this.g;
    bus.emit('sfx', 'surge');
    if (p.kind === 'basant') {
      this.plan = rivalKites(p);
      this.next = 0;
      ui.arcadePop?.('BASANT!', 'combo');
      ui.toast('RUN THROUGH THE STRINGS TO CUT THE KITES', 'gold');
    } else if (p.kind === 'chase') {
      this.throwAt = 2.6;
      this.thrown = 0;
      this.side = this.g.runner.x > 0.5 ? LANE_X[0] : LANE_X[2];
      this.to = this.side;
      // On screen already, he pulls out from where he is; otherwise he comes from behind the camera
      const { warden: w, runner: r } = this.g, seen = w?.root.visible, yaw = HEADINGS[r.heading & 3].yaw;
      const dx = seen ? w.root.position.x - r.worldX : 0, dz = seen ? w.root.position.z - r.worldZ : 0;
      this.x = seen ? r.x + dx * Math.cos(yaw) - dz * Math.sin(yaw) : this.side;
      this.back = seen ? -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) : 8;
      this._mount();
      bus.emit('sfx', 'horn');
      ui.arcadePop?.('CHACHA ON HIS 125!', 'warn');
      ui.toast('DODGE HIS CHAPPALS UNTIL HIS PETROL RUNS OUT', 'gold');
      ui.showOfficerCallout?.('AB BACH KE DIKHA! YE LE CHAPPAL!!', 'CHACHA RASHEED');
    } else {
      ui.arcadePop?.('OVER THE ROOFTOPS!', 'combo');
      ui.toast('NOBODY CAN FOLLOW YOU UP HERE', 'gold');
      ui.showOfficerCallout?.('OYE CHHAT SE UTAR!! NEECHAY AA!', 'CHACHA RASHEED');
    }
  }

  _pay(coins, points) {
    const g = this.g;
    g.runCoins += coins;
    g.accumScore += Math.round(points * g._multiplier);
    g.bus.emit('sfx', 'pb');
  }

  _finish(won) {
    const { kind } = this.on, g = this.g, { ui } = g;
    this._stop();
    if (!won) return;
    if (kind === 'basant') {
      const coins = this.count * 6, trap = this.count >= 12;
      this._pay(coins, 0);
      if (trap) g._sendKite();
      ui.toast(`${this.count} KITES CUT: +${coins} COINS${trap ? ' AND A KITE TRAP' : ''}`, 'gold');
    } else if (kind === 'chase') {
      this.chases++;
      const coins = 150 + this.count * 10;
      this._pay(coins, 1500);
      g.chaser.push(25);
      ui.arcadePop?.('CHACHA BEATEN!', 'combo');
      ui.toast(`+${coins} COINS`, 'gold');
      ui.showOfficerCallout?.('PETROL KHATAM HO GAYA!! SHERU, PAKAR!', 'CHACHA RASHEED');
    } else {
      this._pay(100, 800);
      ui.toast('ROOFTOPS CLEARED: +100 COINS', 'gold');
    }
  }

  _stop() {
    this.on = null;
    if (!this.root) return;
    this.sky.visible = false;
    for (const s of this.shots) { s.live = s.obj.visible = s.mark.visible = false; }
    for (const v of this.rivals) { v.i = -1; v.cutT = -1; v.kite.visible = v.string.visible = v.ring.visible = false; }
  }

  // ------------------------------------------------------------ the chase ---
  /** Chacha sits as the runners do on their cycle, on a CG 125. His rig shows and hides it. */
  _mount() {
    const w = this.g.warden;
    if (!w?.tilt || w.cycleGear) return;
    const bike = LAHORE_CROWD.buildCD70Bike(0xdc2626);
    bike.rotation.y = Math.PI;
    w.cycleGear = new THREE.Group().add(bike);
    w.cycleGear.visible = false;
    w.tilt.add(w.cycleGear);
  }

  _chase(dt) {
    const g = this.g, r = g.runner, w = g.warden, v = r.effSpeed || r.speed, left = (this.on.end - r.z) / v;
    const out = left < 1.3;   // his tank runs dry and he drops back
    const ahead = -this.back + (LEAD + this.back) * smooth(this.t / 1.7) - (LEAD + 9) * smooth((1.3 - left) / 1.3);
    if (out) this.to = Math.abs(r.x - LANE_X[0]) > Math.abs(r.x - LANE_X[2]) ? LANE_X[0] - 0.4 : LANE_X[2] + 0.4;
    const dx = this.to - this.x;
    this.x += dx * (1 - Math.exp(-4.5 * dt));
    // Drawing level he gives the runner room, on the side he is already on
    const gap = this.x - r.x;
    if (Math.abs(ahead) < 2.6 && Math.abs(gap) < 1.3) this.x = r.x + (Math.sign(gap) || Math.sign(this.side)) * Math.min(1.3, Math.abs(gap) + 9 * dt);
    if (w) {
      const at = this._at(ahead, this.x, 0);
      w.root.visible = true;
      w.root.position.copy(at);
      w.root.rotation.y = this.yaw + Math.max(-0.35, Math.min(0.35, dx * 0.16));
      w.update(dt, { speed: v, mode: 'run', cycle: true, lean: Math.max(-1, Math.min(1, dx * 0.5)), y: 0, groundY: 0 });
      if (Math.floor(this.t * 14) !== Math.floor((this.t - dt) * 14)) g.vfx?.dustPuff(at.x, 0.1, at.z, 1);
    }
    if (this.t > this.throwAt && left > 2.6) {
      const lanes = throwLanes(this.thrown++, r.targetLane);
      for (const lane of lanes) this._throw(lane, r.z + v * WARN);
      this.to = LANE_X[lanes[0]];
      this.throwAt = this.t + Math.max(0.95, 1.5 - this.thrown * 0.05);
      g.bus.emit('sfx', 'lane');
    }
    for (const s of this.shots) if (s.live) this._fly(s, dt, ahead);
  }

  _throw(lane, z) {
    const s = this.shots.find((q) => !q.live);
    if (!s) return;
    Object.assign(s, { live: true, lane, z, t: FLIGHT - WARN, from: null, passed: false });
    s.mark.visible = true;
  }

  _fly(s, dt, ahead) {
    const g = this.g, r = g.runner, dz = s.z - r.z;
    s.t += dt;
    const k = s.t / FLIGHT, x = LANE_X[s.lane], land = this._at(dz, x, 0.08);
    s.mark.position.copy(land);
    s.mark.scale.setScalar(1 + 0.12 * Math.sin(this.t * 18));
    s.mark.visible = dz > 0.4;
    s.obj.visible = s.t > 0;
    if (s.t > 0) {
      s.from ??= { side: this.x };
      if (k < 1) {
        const hand = this._at(ahead, s.from.side, 1.5);
        s.obj.position.lerpVectors(hand, land, k).y += Math.sin(k * Math.PI) * 1.9;
        s.obj.rotation.set(s.t * 13, this.yaw, s.t * 5);
      } else {
        const hop = Math.max(0, Math.sin(Math.min(1, (k - 1) * 2.4) * Math.PI)) * 0.3;
        s.obj.position.copy(land).y = 0.2 + hop;
        s.obj.rotation.set(0.25, this.yaw + 0.6, 0);
        if (!s.landed) { s.landed = true; g.vfx?.dustPuff(land.x, 0.05, land.z, 5); g.bus.emit('sfx', 'land'); }
      }
    }
    if (dz <= 0 && !s.passed) {
      s.passed = true;
      if (r._inLane(s.lane) && r.y < 0.62) r._hit('barrier');
      else {
        this.count++;
        g.accumScore += Math.round(80 * g._multiplier);
        if (this.count % 3 === 0) g.ui.arcadePop?.(`${this.count} DODGED!`, 'good');
      }
    }
    if (dz < -7) { s.live = s.landed = false; s.obj.visible = s.mark.visible = false; }
  }

  // --------------------------------------------------------------- Basant ---
  _basant(dt) {
    const g = this.g, r = g.runner, fade = Math.min(1, this.t / 1.6, (this.on.end - r.z) / 40), o = this._o ||= new THREE.Object3D();
    this.sky.visible = true;
    for (let i = 0; i < SKY; i++) {   // they hang over the street, so it runs under them
      const away = ((i * 61.8 - r.z * 0.8) % 150 + 150) % 150 + 6, s = i % 2 ? 1 : -1, sway = this.t * (0.7 + (i % 5) * 0.12) + i;
      o.position.copy(this._at(away, s * (2 + (i * 7.3) % 15) + Math.sin(sway) * 1.8, 11 + (i * 5.7) % 20 + Math.cos(sway * 1.3) * 1.1));
      o.rotation.set(0.35, this.yaw + Math.PI + Math.sin(sway) * 0.4, Math.sin(sway * 1.7) * 0.4);
      o.scale.setScalar((0.8 + (i % 4) * 0.22) * Math.max(0.001, fade) * Math.min(1, (156 - away) / 20));
      o.updateMatrix();
      this.sky.setMatrixAt(i, o.matrix);
    }
    this.sky.instanceMatrix.needsUpdate = true;

    while (this.next < this.plan.length && this.plan[this.next].z < r.z + 105) {
      const v = this.rivals.find((q) => q.i < 0);
      if (!v) break;
      v.i = this.next++;
      v.cutT = -1;
      v.passed = false;
    }
    for (const v of this.rivals) if (v.i >= 0) this._rival(v, dt);
  }

  _rival(v, dt) {
    const g = this.g, r = g.runner, { z, lane } = this.plan[v.i], dz = z - r.z, sway = this.t * 2 + v.i;
    if (dz < -9 || v.cutT > 1.3) { v.i = -1; v.kite.visible = v.string.visible = v.ring.visible = false; return; }
    const x = LANE_X[lane];
    if (!v.passed && dz <= 0) {
      v.passed = true;
      if (r._inLane(lane) && r.y < 5) {
        v.cutT = 0;
        this.count++;
        this.streak++;
        this.g.pieces.cuts++;
        const points = Math.round(60 * Math.min(10, this.streak) * g._multiplier), here = this._at(0.4, x, 1.2);
        g.accumScore += points;
        g.vfx?.powerBurst(here.x, 1.2, here.z, 0xffe27a);
        g.bus.emit('sfx', this.streak % 5 ? 'capsule' : 'pb');
        if (this.streak % 5 === 0) g.ui.showOfficerCallout?.('BO KATA!! BO KATA!!', 'PATANG WALA');
        g.ui.arcadePop?.(`BO KATA! +${points.toLocaleString()}`, 'good');
      } else this.streak = 0;
    }
    if (v.cutT >= 0) v.cutT += dt;
    const c = Math.max(0, v.cutT), top = this._at(dz + c * 26 + 0.8, x + Math.sin(sway) * 0.35 + Math.sin(c * 5) * 1.6 * c, 5.4 + Math.sin(sway * 1.4) * 0.25 + c * 7);
    v.kite.visible = true;
    v.kite.position.copy(top);
    v.kite.rotation.set(0.25, this.yaw + Math.PI, Math.sin(sway * 1.3) * 0.16 + c * 9);
    v.string.visible = v.ring.visible = v.cutT < 0 && dz > -0.5;
    if (!v.string.visible) return;
    const foot = this._at(dz, x, 0.1);
    v.string.position.copy(foot);
    v.string.quaternion.setFromUnitVectors(UP, DIR.copy(top).sub(foot).normalize());
    v.string.scale.y = top.distanceTo(foot);
    v.ring.position.copy(this._at(dz + 0.2, x, 1.25));
    v.ring.rotation.set(0, this.yaw, this.t * 3);
    v.ring.scale.setScalar(1 + 0.1 * Math.sin(this.t * 9 + v.i));
  }

  // ------------------------------------------------------------ the genie ---
  /** Out of the last lamp: gifts flick past on screen, and he hands over the one they stop on. */
  summon() {
    this.build();
    this.wishT = WISH_TIME;
    this.genieT = 0;
    this.g.ui.showOfficerCallout?.('KYA HUKUM HAI MERE AAQA?', 'CHIRAG KA JINN');
  }

  _grant() {
    const g = this.g, gift = genieGift((id) => g.power.adds(id));
    this.wishT = 0;
    this.genieT = Math.max(this.genieT, 90);   // off in a puff
    g.ui.setGift(gift, true);
    this.giftT = 1.8;
    if (gift.coins) this._pay(gift.coins, 0);
    else {
      if (gift.power) { g.power.grant(gift.power); g.power.collected--; }
      else { stock(g.profile, gift.give); g.store.save(); }
      g.bus.emit('sfx', 'pb');
    }
    if (gift.power === 'jetpack') g._skyCoins();
    g.ui.arcadePop?.(`GENIE'S GIFT: ${gift.name.toUpperCase()}!`, 'combo');
    g.ui.showOfficerCallout?.('YE LIJIYE, MERE AAQA!', 'CHIRAG KA JINN');
  }

  _genie(dt, alive) {
    const o = this.genie;
    if (this.giftT > 0 && (this.giftT -= dt) <= 0) this.g.ui.setGift(null);
    if (!o || (!this.wishT && !o.visible)) return;
    if (this.wishT > 0) {
      if (!alive) { this.wishT = 0; this.g.ui.setGift(null); o.visible = false; return; }
      this.wishT -= dt / this.pace;   // counted in real seconds
      const n = Math.floor((WISH_TIME - this.wishT) * 9);
      if (n !== this._flick) this.g.ui.setGift(GIFTS[(this._flick = n) % GIFTS.length]);
      if (this.wishT <= 0) this._grant();
    }
    this.genieT += dt;
    const leaving = this.genieT >= 90, k = leaving ? 1 - (this.genieT - 90) / 0.4 : smooth(this.genieT / 0.5);
    o.visible = k > 0;
    if (!o.visible) { this.genieT = 0; return; }
    const at = this._at(5.2, this.g.runner.x > 0.5 ? -2.5 : 2.5, this.g.runner.y + 1.5 + Math.sin(this.genieT * 2.4) * 0.14);
    if (this.genieT === dt || leaving && this.genieT < 90 + dt * 1.5) this.g.vfx?.powerBurst(at.x, at.y + 0.5, at.z, 0x3aa0ff);
    o.position.lerp(at, this.genieT <= dt * 1.5 ? 1 : 1 - Math.exp(-14 * dt));
    if (at.distanceTo(o.position) > 6) o.position.copy(at);
    o.scale.setScalar(1.05 * Math.max(0.01, k));
    o.rotation.set(0, this.yaw + Math.PI + Math.sin(this.genieT * 1.6) * 0.2, (1 - k) * 2);
  }
}
const UP = new THREE.Vector3(0, 1, 0), DIR = new THREE.Vector3();
