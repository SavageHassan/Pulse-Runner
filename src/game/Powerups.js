import { CONFIG } from '../core/Config.js';

/**
 * The Lahore Runner power-ups (upgradeable in the Shop!).
 * Preserves full compatibility with existing PowerupState & chase tests.
 */
export const POWERUPS = {
  magnet: {
    id: 'magnet', name: 'Coin Magnet', glyph: 'MAG', color: 0x2dd4bf,
    duration: (lv = 1) => CONFIG.powerups.magnetSeconds * (1 + (lv - 1) * 0.18),
    blurb: 'Pulls nearby coins across all 3 lanes'
  },
  jetpack: {
    id: 'jetpack', name: 'Flying Carpet', glyph: 'FLY', color: 0xc026d3,
    duration: (lv = 1) => (CONFIG.powerups.jetpackSeconds || 7) * (1 + (lv - 1) * 0.18),
    blurb: 'Soar high above Lahore on an enchanted Sheesh Mahal Flying Carpet!'
  },
  sneakers: {
    id: 'sneakers', name: 'Super Sneakers', glyph: 'JMP', color: 0xa3e635,
    duration: (lv = 1) => (CONFIG.powerups.sneakersSeconds || 9) * (1 + (lv - 1) * 0.18),
    blurb: 'Super-high leaps over trains & tall obstacles'
  },
  double: {
    id: 'double', name: '2x Multiplier', glyph: 'x2', color: 0xffd400,
    duration: (lv = 1) => CONFIG.powerups.doubleSeconds * (1 + (lv - 1) * 0.18),
    blurb: 'Doubles all coins and score earned'
  },
  shield: {
    id: 'shield', name: 'Street Shield', glyph: 'SHD', color: 0x60a5fa,
    duration: () => 0,
    max: (lv = 1) => lv + 1,
    blurb: 'Absorbs a collision that would end your run. Each level lets you carry one more'
  },
  patang: {
    id: 'patang', name: 'Kite Trap', glyph: 'KTE', color: 0xe11d74,
    duration: () => 0,
    max: (lv = 1) => lv,
    blurb: 'When a Chacha blocks the road, throw it: a giant kite carries him off. Each level lets you carry one more'
  },
  boost: {
    id: 'boost', name: 'Lahore Express', glyph: 'DSH', color: 0xffb24d,
    duration: (lv = 1) => CONFIG.powerups.boostSeconds * (1 + (lv - 1) * 0.15),
    charges: () => CONFIG.powerups.dashCharges,
    banked: true,
    blurb: 'Banked Dash: blast forward smashing hazards & shaking off Chacha'
  },
  rickshaw: {
    id: 'rickshaw', name: 'Auto-Rickshaw', glyph: 'AUT', color: 0x22c55e,
    duration: (lv = 1) => (CONFIG.powerups.rickshawSeconds || 7.5) * (1 + (lv - 1) * 0.18),
    blurb: 'Ride inside a Truck-Art Rickshaw that shatters to save you on impact!'
  },
  cycle: {
    id: 'cycle', name: 'Lahore Cycle', glyph: 'BMX', color: 0xf43f5e,
    duration: (lv = 1) => (CONFIG.powerups.cycleSeconds || 8.5) * (1 + (lv - 1) * 0.18),
    blurb: 'Pedal a Lahore BMX Cycle to leap higher & parkour-vault obstacles!'
  },
  hyper: {
    id: 'hyper', name: 'Signature Core', glyph: 'SPC', color: 0xa855f7,
    duration: (lv = 1) => 7.5 * (1 + (lv - 1) * 0.18),
    blurb: 'Unleashes your active runner’s unique Character Special Power!'
  }
};

// The Signature Core only hands out other power-ups, so it has no level of its own
export const POWERUP_IDS = Object.keys(POWERUPS).filter((id) => id !== 'hyper');
/** Chirags (oil lamps) to find in one run before the genie comes. */
export const CHIRAGS = 5;
export const upgradeCost = (lv) => 250 * lv * lv;

export class PowerupState {
  constructor(bus) {
    this.bus = bus;
    this.upgrades = { magnet: 1, jetpack: 1, sneakers: 1, double: 1, shield: 1, boost: 1, rickshaw: 1, cycle: 1, hyper: 1, patang: 1 };
    this.reset();
  }

  setUpgrades(u) {
    if (u && typeof u === 'object') this.upgrades = { ...this.upgrades, ...u };
  }

  reset() {
    this.timers = { magnet: 0, jetpack: 0, sneakers: 0, boost: 0, double: 0, rickshaw: 0, cycle: 0, hyper: 0 };
    this.shield = 0;
    this.patang = 0;
    this.dash = 0;
    this.rush = 0;       // 0..100 Lahore Rush meter
    this.rushTimer = 0;  // active Lahore Rush countdown
    this.collected = 0;
    this.chirags = 0;
    this.dashesFired = 0;
  }

  _dur(id) {
    const def = POWERUPS[id];
    const lv = this.upgrades?.[id] || 1;
    return def ? def.duration(lv) * (1 + (this.perkTime || 0)) : 0;
  }

  /** Would granting it now give the player anything? */
  adds(id) {
    const max = POWERUPS[id].max;
    return max ? this[id] < max(this.upgrades[id]) : !(this.timers[id] > 0);
  }

  grant(id) {
    const def = POWERUPS[id];
    if (!def) return false;
    this.collected++;
    if (def.max) {
      this[id] = Math.min(def.max(this.upgrades[id]), this[id] + 1);
    } else if (def.banked) {
      this.dash = Math.min(def.charges(), this.dash + 1);
    } else {
      if (id === 'rickshaw' && this.timers.cycle > 0) {
        this.timers.cycle = 0;
        this.bus?.emit('powerupEnd', { id: 'cycle' });
      } else if (id === 'cycle' && this.timers.rickshaw > 0) {
        this.timers.rickshaw = 0;
        this.bus?.emit('powerupEnd', { id: 'rickshaw' });
      }
      this.timers[id] = Math.max(this.timers[id] || 0, this._dur(id));
    }
    this.bus?.emit('powerup', { id });
    return true;
  }

  /** One more lamp found: true when it was the last one and the genie is due. */
  addChirag() {
    if (++this.chirags < CHIRAGS) return false;
    this.chirags = 0;
    return true;
  }

  addRush(amount) {
    if (this.rushTimer > 0) return false;
    this.rush = Math.min(100, this.rush + amount);
    if (this.rush >= 100) {
      this.rush = 0;
      this.rushTimer = 7.0;
      this.bus?.emit('lahoreRush');
      return true;
    }
    return false;
  }

  update(dt) {
    const expired = [];
    for (const k of Object.keys(this.timers)) {
      if (this.timers[k] <= 0 || (k === 'magnet' && this.jetpack)) continue;
      this.timers[k] = Math.max(0, this.timers[k] - dt);
      if (this.timers[k] === 0) expired.push(k);
    }
    if (this.rushTimer > 0) {
      this.rushTimer = Math.max(0, this.rushTimer - dt);
      if (this.rushTimer === 0) expired.push('rush');
    }
    for (const k of expired) this.bus?.emit('powerupEnd', { id: k });
    return expired;
  }

  fireDash() {
    if (this.dash <= 0 || this.timers.boost > 0) return false;
    this.dash--;
    this.dashesFired++;
    this.timers.boost = this._dur('boost');
    this.bus?.emit('dashFired');
    return true;
  }

  get dashReady() { return this.dash > 0 && this.timers.boost <= 0; }

  absorb() {
    if (this.shield <= 0) return false;
    this.shield--;
    this.bus?.emit('shieldBreak');
    return true;
  }

  /** Subway-Surfers hoverboard behavior: hitting an obstacle shatters the ride & saves the run. */
  crashSaveVehicle() {
    if (this.timers.rickshaw > 0) {
      this.timers.rickshaw = 0;
      this.bus?.emit('vehicleCrashSave', { id: 'rickshaw' });
      this.bus?.emit('powerupEnd', { id: 'rickshaw' });
      return 'rickshaw';
    }
    if (this.timers.cycle > 0) {
      this.timers.cycle = 0;
      this.bus?.emit('vehicleCrashSave', { id: 'cycle' });
      this.bus?.emit('powerupEnd', { id: 'cycle' });
      return 'cycle';
    }
    return null;
  }

  /** The carpet flies without it: sky coins are for steering to, and a magnet already running waits for the landing. */
  get magnet() { return !this.jetpack && (this.timers.magnet > 0 || this.rushTimer > 0); }
  get jetpack() { return this.timers.jetpack > 0; }
  get sneakers() { return this.timers.sneakers > 0; }
  get rickshaw() { return this.timers.rickshaw > 0; }
  get cycle() { return this.timers.cycle > 0; }
  get boost() { return this.timers.boost > 0; }
  get hyper() { return this.timers.hyper > 0; }
  get rushActive() { return this.rushTimer > 0; }
  get scoreMultiplier() { return (this.timers.double > 0 ? 2 : 1) * (this.rushTimer > 0 ? 2 : 1); }

  get active() {
    const out = [];
    for (const k of ['hyper', 'jetpack', 'rickshaw', 'cycle', 'boost', 'magnet', 'sneakers', 'double']) {
      if (this.timers[k] > 0 && !(k === 'magnet' && this.jetpack)) {
        out.push({ id: k, glyph: POWERUPS[k].glyph, seconds: this.timers[k], total: this._dur(k) });
      }
    }
    if (this.rushTimer > 0) {
      out.push({ id: 'rush', glyph: 'RUSH', seconds: this.rushTimer, total: 7.0 });
    }
    if (this.shield > 0) out.push({ id: 'shield', glyph: POWERUPS.shield.glyph, charges: this.shield });
    if (this.patang > 0) out.push({ id: 'patang', glyph: POWERUPS.patang.glyph, charges: this.patang });
    return out;
  }
}
