import { CONFIG, LANE_X } from '../core/Config.js';
import { ACTIONS } from '../input/InputManager.js';
import { HEADINGS, localToWorld } from './DirectionSystem.js';

const COLLIDE_X = 1.05;   // |x - laneX| below this counts as being in that lane
const AIR_CLEAR_Y = 0.70; // feet height that clears a low barrier
const GAP_CLEAR_Y = 0.32; // feet height that clears a deck gap edge
const NEAR_MISS_WINDOW = 0.26;

/**
 * Player movement and collision resolution.
 *
 * Fairness features:
 *  - buffered actions: a swipe that arrives slightly too early still fires.
 *  - coyote time: a jump just after leaving the deck still works.
 *  - a short invulnerability after a stumble, so one mistake cannot chain.
 *  - collision uses the same authored row grid the validator proves solvable.
 */
export class Runner {
  constructor(bus, power = null) {
    this.bus = bus;
    this.power = power;   // PowerupState, set by Game
    this.reset();
  }

  reset() {
    this.lane = 1;
    this.targetLane = 1;
    this.prevLane = 1;
    this.x = LANE_X[1];
    this.y = 0;
    this.vy = 0;
    this.z = 0;
    this.heading = 0;
    this.segOriginX = 0;
    this.segOriginZ = 0;
    this.segZStart = 0;
    this.worldX = 0;
    this.worldZ = 0;
    this.bufferedTurn = null;
    this.speed = CONFIG.run.startSpeed;
    this.grounded = true;
    this.sliding = false;
    this.slideT = 0;
    this.slideCd = 0;
    this.lastGroundedAt = 0;
    this.time = 0;
    this.mode = 'run';
    this.stumbleT = 0;
    this.invulnT = 0;
    this.alive = true;
    this.diving = false;
    this.crashKind = null;
    this.lean = 0;
    this.nearMissReady = new Set();
    this.stats = { capsules: 0, nearMisses: 0, jumps: 0, slides: 0, laneChanges: 0, stumbles: 0, powerups: 0, smashed: 0, shielded: 0 };
  }

  setTurnFrame(heading, originX, originZ, zStart) {
    this.heading = heading;
    this.segOriginX = originX;
    this.segOriginZ = originZ;
    this.segZStart = zStart;
    this.z = Math.max(this.z, zStart);
    this.lane = 1;
    this.targetLane = 1;
    this.x = 0;
    const wp = localToWorld(originX, originZ, heading, this.z - zStart, this.x);
    this.worldX = wp.x;
    this.worldZ = wp.z;
  }

  revive() {
    this.alive = true;
    this.crashKind = null;
    this.stumbleT = 0;
    this.invulnT = 2.8;
    this.y = 0;
    this.vy = 0;
    this.grounded = true;
    this.sliding = false;
    this.mode = 'run';
  }

  get laneLean() {
    const target = LANE_X[this.targetLane];
    return Math.max(-1, Math.min(1, (target - this.x) / 2.3));
  }

  /** Apply one buffered action if it is currently legal. */
  _consume(input, track) {
    const m = CONFIG.move;
    // Lane changes are always legal (including mid-air, which players expect).
    let act = input.take((a) => a === ACTIONS.LEFT || a === ACTIONS.RIGHT);
    if (act) {
      const turnDir = act === ACTIONS.LEFT ? 'left' : 'right';
      const nextFork = track?.segments?.find((s) => s.isFork && !s.decided && s.decisionZ > this.z - 4.0);
      const distToFork = nextFork ? (nextFork.decisionZ - this.z) : Infinity;
      const canTurn = nextFork && ((turnDir === 'left' && nextFork.openLeft !== false) || (turnDir === 'right' && nextFork.openRight !== false));
      if (canTurn && distToFork <= 8.5 && distToFork >= -3.5) {
        this.bufferedTurn = null;
        this.bus.emit('commitTurn', { seg: nextFork, dir: turnDir });
      } else if (canTurn && distToFork > 8.5 && distToFork <= 15.0) {
        this.bufferedTurn = { dir: turnDir, expiresAt: this.time + 0.42, seg: nextFork };
        const dir = act === ACTIONS.LEFT ? 1 : -1;
        const next = Math.max(0, Math.min(2, this.targetLane + dir));
        if (next !== this.targetLane) { this.prevLane = this.targetLane; this.targetLane = next; this.stats.laneChanges++; this.bus.emit('sfx', 'lane'); }
      } else {
        const dir = act === ACTIONS.LEFT ? 1 : -1; // +X is screen-left in segment-local space
        const next = Math.max(0, Math.min(2, this.targetLane + dir));
        if (next !== this.targetLane) { this.prevLane = this.targetLane; this.targetLane = next; this.stats.laneChanges++; this.bus.emit('sfx', 'lane'); }
      }
    }
    // Jump: grounded, or inside the coyote window after leaving the ground.
    const canJump = this.grounded || (this.time - this.lastGroundedAt) <= CONFIG.input.coyoteTime;
    act = input.take((a) => a === ACTIONS.JUMP);
    if (act) {
      if (canJump && !this.sliding) {
        this.vy = m.jumpVelocity * (this.power?.sneakers ? 1.56 : 1);
        this.grounded = false;
        this.stats.jumps++;
        this.bus.emit('sfx', 'jump');
      } else if (this.sliding) {
        // cancel a slide into a jump: responsive, and never a free pass because
        // the slide clearance is dropped the same frame
        this.sliding = false; this.slideT = 0;
        this.vy = m.jumpVelocity * (this.power?.sneakers ? 1.30 : 0.92);
        this.grounded = false;
        this.stats.jumps++;
        this.bus.emit('sfx', 'jump');
      } else {
        input.push(ACTIONS.JUMP, 'rebuffer'); // keep it alive inside the buffer window
      }
    }
    act = input.take((a) => a === ACTIONS.SLIDE);
    if (act) {
      if (this.slideCd <= 0 && !this.sliding) {
        this.sliding = true;
        this.slideT = m.slideTime;
        this.stats.slides++;
        this.bus.emit('sfx', 'slide');
        // In the air this is a dive: slam straight down rather than drifting.
        if (!this.grounded) {
          this.vy = -m.airDiveSpeed;
          this.diving = true;
          this.bus.emit('dive');
        }
      }
    }
  }

  update(dt, input, track) {
    if (!this.alive) { this.time += dt; return; }
    const m = CONFIG.move;
    const r = CONFIG.run;
    this.time += dt;

    if (this.stumbleT > 0) this.stumbleT = Math.max(0, this.stumbleT - dt);
    if (this.invulnT > 0) this.invulnT = Math.max(0, this.invulnT - dt);
    if (this.slideCd > 0) this.slideCd = Math.max(0, this.slideCd - dt);

    this._consume(input, track);

    // speed ramp: time + distance, capped
    const ramp = r.accelPerSecond * dt + r.speedPerDistance * this.speed * dt;
    const penalty = this.stumbleT > 0 ? 0.55 : 1;
    this.speed = Math.min(r.maxSpeed, this.speed + ramp);
    // Boost is added on top of the capped run speed rather than raising the
    // cap, so the dash is a distinct burst and the pattern validator's speed
    // assumptions still hold for everything it generated.
    const boost = (this.power?.boost ? CONFIG.powerups.boostSpeedBonus : 0) + (this.power?.jetpack ? 11 : 0);
    const effSpeed = (this.speed + boost) * penalty;
    this.effSpeed = effSpeed;

    // lane interpolation at a constant time-to-settle
    const targetX = LANE_X[this.targetLane];
    const dx = targetX - this.x;
    const step = (Math.abs(LANE_X[1] - LANE_X[0]) / m.laneChangeTime) * dt;
    this.x = Math.abs(dx) <= step ? targetX : this.x + Math.sign(dx) * step;
    if (this.x === targetX) this.lane = this.targetLane;

    // Jetpack aerial flight mode: soar safely at y = 4.5m above all tracks & obstacles!
    if (this.power?.jetpack) {
      this.sliding = false;
      this.grounded = false;
      this.vy = 0;
      this._wasJetpack = true;
      // Soar high at y = 7.4m — completely ABOVE all overhead arches, bunting, and bridges!
      this.y += (7.4 - this.y) * Math.min(1, dt * 6.5);
    } else {
      if (this._wasJetpack) {
        this._wasJetpack = false;
        this.invulnT = Math.max(this.invulnT, 1.8);
      }
    // vertical
    if (this.sliding) {
      this.slideT -= dt;
      if (this.slideT <= 0) { this.sliding = false; this.slideCd = m.slideCooldown; }
    }
    if (!this.grounded) {
      const g = (this.vy > 0 && !input.heldJump) ? m.jumpCutGravity : m.gravity;
      this.vy += g * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        const impact = Math.abs(this.vy);
        this.y = 0; this.vy = 0; this.grounded = true; this.diving = false;
        this.lastGroundedAt = this.time;
        this.bus.emit('sfx', 'land');
        // Impact strength drives the landing squash, so a dive lands harder
        // than a hop.
        this.bus.emit('land', { impact });
      }
    } else {
      this.lastGroundedAt = this.time;
    }

    }

    const z0 = this.z;
    this.z += effSpeed * dt;

    // 1. Fire buffered 90-degree turn as soon as we enter the Chowk Turn Window
    if (this.bufferedTurn) {
      if (this.time > this.bufferedTurn.expiresAt) {
        this.bufferedTurn = null;
      } else {
        const f = this.bufferedTurn.seg;
        if (f && !f.decided && (f.decisionZ - this.z) <= 8.5 && (f.decisionZ - this.z) >= -3.5) {
          const dir = this.bufferedTurn.dir;
          this.bufferedTurn = null;
          this.bus.emit('commitTurn', { seg: f, dir });
        }
      }
    }

    // 2. Dead-end wall check on T_JUNCTION / L_LEFT / L_RIGHT (no running through walls!)
    const wallFork = track?.segments?.find((s) => s.isFork && !s.decided && !s.openStraight && s.decisionZ <= this.z + 1.0 && s.decisionZ >= z0 - 6.0);
    if (wallFork) {
      const firstOpen = wallFork.openLeft !== false ? 'left' : 'right';
      if (this.power?.jetpack && this.z >= wallFork.decisionZ) {
        this.bus.emit('commitTurn', { seg: wallFork, dir: firstOpen, auto: 'jetpack' });
      } else if (this.z >= wallFork.decisionZ + 3.6) {
        if (this.power?.boost || this.power?.rickshaw || this.power?.absorb?.()) {
          const pick = (this.x >= 0 && wallFork.openLeft !== false) ? 'left' : (wallFork.openRight !== false ? 'right' : firstOpen);
          this.bus.emit('commitTurn', { seg: wallFork, dir: pick, auto: 'shield' });
        } else {
          this.z = wallFork.decisionZ + 3.6;
          this.alive = false;
          this.crashKind = 'WALL_IMPACT';
          this.mode = 'crash';
          this.bus.emit('crash', { kind: 'WALL_IMPACT', cell: wallFork });
        }
      }
    }

    // 3. Update true 3D world position from active segment origin + 4-heading transform
    const wp = localToWorld(this.segOriginX, this.segOriginZ, this.heading, this.z - this.segZStart, this.x);
    this.worldX = wp.x;
    this.worldZ = wp.z;

    // mode for the animator
    this.mode = this.stumbleT > 0 ? 'stumble' : (!this.grounded ? 'air' : (this.sliding ? 'slide' : 'run'));
    this.lean = this.laneLean;

    this._collide(track, z0, this.z);
    this._pickups(track);
    return effSpeed;
  }

  _inLane(lane) { return Math.abs(this.x - LANE_X[lane]) < COLLIDE_X; }

  _collide(track, z0, z1) {
    if (this.power?.jetpack || this.y > 3.0) return;
    const crossings = track.crossings(z0, z1);
    for (const c of crossings) {
      const sameLane = this._inLane(c.lane);
      if (!sameLane) {
        // near miss: passing a solid hazard in a neighbouring lane, close but clean
        if ((c.kind === 'blocker' || c.kind === 'tram')) {
          const d = Math.abs(this.x - LANE_X[c.lane]);
          if (d < COLLIDE_X + 0.55 && !c._nm) { c._nm = true; this.stats.nearMisses++; this.bus.emit('nearMiss', { z: c.z }); }
        }
        continue;
      }
      if (c.kind === 'blocker' || c.kind === 'tram') {
        const midSwitch = Math.abs(this.x - LANE_X[this.targetLane]) > 0.35;
        if (midSwitch && this.stumbleT <= 0 && !this.power?.boost) {
          // Real Subway Surfers side-bump: bounce back into previous lane & stumble!
          this.targetLane = this.prevLane;
          this._hit('sidebump', c);
        } else {
          this._hit(c.kind === 'tram' ? 'tram' : 'blocker', c);
        }
        continue;
      }
      if (c.kind === 'low') {
        if (this.y >= AIR_CLEAR_Y) {
          if (this.y < AIR_CLEAR_Y + NEAR_MISS_WINDOW && !c._nm) { c._nm = true; this.stats.nearMisses++; this.bus.emit('nearMiss', { z: c.z }); }
        } else this._hit('barrier', c);
        continue;
      }
      if (c.kind === 'gap') {
        if (this.y >= GAP_CLEAR_Y) {
          if (this.y < GAP_CLEAR_Y + NEAR_MISS_WINDOW && !c._nm) { c._nm = true; this.stats.nearMisses++; this.bus.emit('nearMiss', { z: c.z }); }
        } else this._hit('fall', c);
        continue;
      }
      if (c.kind === 'over') {
        if (this.sliding && this.y < 0.2) {
          if (this.slideT < 0.12 && !c._nm) { c._nm = true; this.stats.nearMisses++; this.bus.emit('nearMiss', { z: c.z }); }
        } else this._hit('overhead', c);
      }
    }
  }

  _hit(kind, cell) {
    if (this.invulnT > 0) return;

    // Courier Dash smashes through anything solid. A deck gap is still a gap —
    // you cannot dash across thin air, and pretending otherwise would make the
    // one unavoidable-looking hazard feel arbitrary.
    if (this.power?.boost && kind !== 'fall') {
      this.stats.smashed++;
      this.invulnT = Math.max(this.invulnT, 0.12);
      this.bus.emit('smash', { kind, cell });
      return;
    }
    // A glancing hit on a jumpable/slideable obstacle costs a stumble; solid
    // lane blockers, trams and falls end the run. One idea, clearly taught.
    let fatal = kind !== 'sidebump' || this.stumbleT > 0;
    if (fatal && this.power?.absorb()) {
      // Storm Shield turns a run-ending hit into a stumble, once.
      fatal = false;
      this.stats.shielded++;
      this.stumbleT = 0;
    }
    if (fatal) {
      this.alive = false;
      this.crashKind = kind;
      this.mode = 'crash';
      this.bus.emit('crash', { kind, cell });
    } else {
      this.stumbleT = CONFIG.move.stumbleTime;
      this.invulnT = CONFIG.move.stumbleTime + CONFIG.move.recoverInvuln;
      this.stats.stumbles++;
      this.speed = Math.max(CONFIG.run.startSpeed, this.speed - 2.2);
      this.bus.emit('stumble', { kind, cell });
    }
  }

  _pickups(track) {
    const magnet = !!this.power?.magnet;
    const radius = magnet ? CONFIG.powerups.magnetRadius : 0;

    for (const c of track.activeCapsules) {
      if (c.taken) continue;
      const dz = c.z - this.z;

      if (magnet && dz > -2 && dz < radius) {
        // Pull it in. The capsule keeps its own world Z but drifts to the
        // runner's lane and height, so the trail visibly bends towards you.
        const k = Math.min(1, 0.12 + (1 - dz / radius) * 0.35);
        const o = c.obj;
        const localX = this.x;
        const localY = Math.max(0.5, this.y + 0.9);
        o.position.x += (localX - o.position.x) * k;
        o.position.y += (localY - o.position.y) * k;
        c.pulled = true;
        if (Math.abs(dz) < 1.6 && Math.abs(o.position.x - this.x) < 1.4) {
          this._takeCapsule(c);
        }
        continue;
      }

      if (Math.abs(dz) > 1.1) continue;
      if (!this._inLane(c.lane)) continue;
      if (this.y > 1.9 && (c.y ?? 1.0) < 1.3) continue;
      if (Math.abs((c.y ?? 1.0) - (this.y + 0.85)) > 1.65) continue;
      this._takeCapsule(c);
    }


    for (const sn of (track.activeSnatches || [])) {
      if (sn.taken) continue;
      if (Math.abs(sn.z - this.z) > 1.45) continue;
      if (!this._inLane(sn.lane)) continue;
      sn.taken = true;
      if (sn.prop) sn.prop.visible = false;
      if (sn.ring) sn.ring.visible = false;
      this.bus.emit('snatch', { item: sn.item, z: sn.z, lane: sn.lane });
    }

    for (const p of track.activePowerups) {
      if (p.taken) continue;
      if (Math.abs(p.z - this.z) > 1.3) continue;
      if (!this._inLane(p.lane)) continue;
      p.taken = true;
      p.obj.visible = false;
      this.stats.powerups++;
      this.bus.emit('powerupPickup', { kind: p.kind, z: p.z, lane: p.lane });
    }
  }

  _takeCapsule(c) {
    c.taken = true;
    // Left visible for a moment so the track can play the pickup pop; the
    // track hides it when the pop finishes.
    c.pop = 0;
    this.stats.capsules++;
    this.bus.emit('capsule', { z: c.z, lane: c.lane });
  }

  /** Snapshot used by the ghost recorder. */
  sample() {
    const state = !this.grounded ? 1 : (this.sliding ? 2 : (this.stumbleT > 0 ? 3 : 0));
    return [Math.round(this.time * 1000) / 1000, Math.round(this.z * 100) / 100, Math.round(this.x * 100) / 100, Math.round(this.y * 100) / 100, state];
  }
}
