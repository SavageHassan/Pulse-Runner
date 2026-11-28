import { CONFIG } from '../core/Config.js';

/**
 * Power-ups.
 *
 * Four, each answering a different pressure in the run, and none of them
 * purchasable — they are found on the track only. Shield and boost interact
 * with the chaser and with collision, so they live here rather than being
 * scattered through the runner.
 */
export const POWERUPS = {
  magnet: {
    id: 'magnet', name: 'Capsule Magnet', glyph: '◎', color: 0x8fd3c7,
    duration: () => CONFIG.powerups.magnetSeconds,
    blurb: 'Pulls nearby capsules to you'
  },
  shield: {
    id: 'shield', name: 'Storm Shield', glyph: '⬡', color: 0x9fd0ff,
    duration: () => 0,            // charge-based, not timed
    charges: () => CONFIG.powerups.shieldHits,
    blurb: 'Absorbs one hit that would end the run'
  },
  boost: {
    id: 'boost', name: 'Courier Dash', glyph: '⟫', color: 0xffb24d,
    duration: () => CONFIG.powerups.boostSeconds,
    charges: () => CONFIG.powerups.dashCharges,
    banked: true,
    blurb: 'Banked. Fire it when you choose: smashes hazards and gains on the Surge'
  },
  double: {
    id: 'double', name: 'Double Capsule', glyph: '×2', color: 0xffd400,
    duration: () => CONFIG.powerups.doubleSeconds,
    blurb: 'Everything scores double'
  }
};

export const POWERUP_IDS = Object.keys(POWERUPS);

/** Weighted draw; shield is rarer because it is the strongest safety net. */
export function pickPowerup(rng) {
  return rng.weighted([
    { id: 'magnet', weight: 3 },
    { id: 'double', weight: 3 },
    { id: 'boost', weight: 2.2 },
    { id: 'shield', weight: 1.4 }
  ]).id;
}

/** Tracks what is active, for how long, and what it currently does. */
export class PowerupState {
  constructor(bus) {
    this.bus = bus;
    this.reset();
  }

  reset() {
    this.timers = { magnet: 0, boost: 0, double: 0 };
    this.shield = 0;
    this.dash = 0;        // banked Courier Dash charges
    this.collected = 0;
    this.dashesFired = 0;
  }

  grant(id) {
    const def = POWERUPS[id];
    if (!def) return false;
    this.collected++;
    if (id === 'shield') {
      // Shields stack up to two so a lucky run is not wasted.
      this.shield = Math.min(2, this.shield + def.charges());
    } else if (def.banked) {
      // Banked: picking it up arms it, it does not spend itself.
      this.dash = Math.min(def.charges(), this.dash + 1);
    } else {
      // Re-collecting refreshes rather than stacks, so the HUD stays honest.
      this.timers[id] = Math.max(this.timers[id], def.duration());
    }
    this.bus?.emit('powerup', { id });
    return true;
  }

  update(dt) {
    const expired = [];
    for (const k of Object.keys(this.timers)) {
      if (this.timers[k] <= 0) continue;
      this.timers[k] = Math.max(0, this.timers[k] - dt);
      if (this.timers[k] === 0) expired.push(k);
    }
    for (const k of expired) this.bus?.emit('powerupEnd', { id: k });
    return expired;
  }

  /**
   * Spend a banked Dash. Returns true when one fired.
   *
   * Refuses while a Dash is already running, so a double tap cannot burn both
   * charges on the same stretch of track.
   */
  fireDash() {
    if (this.dash <= 0 || this.timers.boost > 0) return false;
    this.dash--;
    this.dashesFired++;
    this.timers.boost = POWERUPS.boost.duration();
    this.bus?.emit('dashFired');
    return true;
  }

  get dashReady() { return this.dash > 0 && this.timers.boost <= 0; }

  /** Spend a shield charge. Returns true when a hit was absorbed. */
  absorb() {
    if (this.shield <= 0) return false;
    this.shield--;
    this.bus?.emit('shieldBreak');
    return true;
  }

  get magnet() { return this.timers.magnet > 0; }
  get boost() { return this.timers.boost > 0; }
  get scoreMultiplier() { return this.timers.double > 0 ? 2 : 1; }

  /** HUD payload: one entry per visible effect. */
  get active() {
    const out = [];
    for (const k of ['boost', 'magnet', 'double']) {
      if (this.timers[k] > 0) {
        out.push({ id: k, glyph: POWERUPS[k].glyph, seconds: this.timers[k], total: POWERUPS[k].duration() });
      }
    }
    if (this.shield > 0) out.push({ id: 'shield', glyph: POWERUPS.shield.glyph, charges: this.shield });
    return out;
  }
}
