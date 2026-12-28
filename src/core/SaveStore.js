import { log } from './Log.js';
import { STREETS } from '../game/Streets.js';
import { KITES, RIDES, PAINTS, HORNS } from '../game/Shop.js';

export const SAVE_VERSION = 4;
export const GHOST_VERSION = 2;
const PROFILE_KEY = 'runback.profile';
const GHOST_KEY = 'runback.ghost';
const BACKUP_KEY = 'runback.profile.corrupt-backup';

/** Memory fallback used when localStorage is blocked (private mode, kiosk, quota). */
class MemoryStore {
  constructor() { this.m = new Map(); this.volatile = true; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

function pickBackend() {
  try {
    const probe = '__runback_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch (err) {
    log.warn('localStorage unavailable — progress will not persist this session', err?.name);
    return new MemoryStore();
  }
}

export function defaultProfile() {
  return {
    version: SAVE_VERSION,
    createdAt: Date.now(),
    stats: { bestScore: 0, farthest: 0, runs: 0, capsules: 0, distance: 0, crashes: 0, forksRisk: 0, forksSafe: 0,
      // Counted for missions and runner unlocks
      missions: 0, jumps: 0, rolls: 0, blocks: 0, traps: 0, nearMisses: 0, mysteryBoxes: 0, snatches: 0, letters: 0, words: 0, bestClean: 0 },
    settings: {
      music: 55, sfx: 80, mute: false,
      sensitivity: 34, tapZones: false, haptics: true,
      reducedShake: false, highContrast: false, showGhost: true,
      quality: 'auto', showFps: false
    },
    cosmetics: { owned: ['harbor-standard'], selected: 'harbor-standard' },
    goals: { dailyKey: null, weeklyKey: null, daily: [], weekly: [] },
    coins: 0,
    revives: 2,
    chests: 0,   // caught on the road and not opened yet
    bag: { ride: 0, score: 0, head: 0, shield: 0, trap: 0 },   // boosts in stock, all of them bought or found
    kites: { owned: ['shahi'], selected: 'shahi' },
    rides: { owned: ['cycle'], selected: 'cycle' },
    paints: { owned: ['asli'], selected: 'asli' },
    horns: { owned: ['asli'], selected: 'asli' },
    streets: Object.fromEntries(Object.keys(STREETS).map((id) => [id, 0])),   // challans, sixes and the rest, ever
    daily: { day: 0, best: 0 },   // the daily run: UTC day number and best score on it
    dealDay: null,
    taught: { jump: false, slide: false, lane: false, cutKite: false },   // first-run hints already learned
    upgrades: { magnet: 1, jetpack: 1, sneakers: 1, double: 1, shield: 1, boost: 1, rickshaw: 1, cycle: 1, patang: 1 },
    dailyReward: { lastDay: null, streak: 0 },
    missions: [0, 1, 2].map(() => ({ n: 0, have: 0 })),   // how far along each row of missions, and progress on the open one
    player: { id: '', name: '' },   // online scores; empty until the player joins
    claimedGoals: [],
    tutorialDone: false,
    storySeen: false
  };
}

/** Migrations are additive and never throw; an unknown field is simply ignored. */
const MIGRATIONS = {
  // v1: flat {best, far, runs, muted}
  1: (old) => {
    const p = defaultProfile();
    p.stats.bestScore = Number(old.best) || 0;
    p.stats.farthest = Number(old.far) || 0;
    p.stats.runs = Number(old.runs) || 0;
    if (old.muted) p.settings.mute = true;
    p.version = 2;
    return p;
  },
  // v2 -> v3: added goals + cosmetics containers and extra stat counters
  2: (old) => {
    const p = { ...defaultProfile(), ...old };
    p.stats = { ...defaultProfile().stats, ...(old.stats || {}) };
    p.settings = { ...defaultProfile().settings, ...(old.settings || {}) };
    p.cosmetics = { ...defaultProfile().cosmetics, ...(old.cosmetics || {}) };
    p.goals = { ...defaultProfile().goals, ...(old.goals || {}) };
    p.version = 3;
    return p;
  },
  // v3 -> v4: new players no longer get boosts for free; what is left of that gift goes, a bigger stock was bought
  3: (old) => {
    const p = { ...old, bag: { ...(old.bag || {}) }, version: 4 };
    for (const [k, gift] of [['ride', 3], ['score', 1], ['head', 1], ['shield', 1]]) if (p.bag[k] <= gift) p.bag[k] = 0;
    return p;
  }
};

/** Shape guard. Returns a repaired profile; never returns null. */
export function sanitizeProfile(raw) {
  const base = defaultProfile();
  if (!raw || typeof raw !== 'object') return base;
  const p = base;
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  if (raw.stats && typeof raw.stats === 'object') {
    for (const k of Object.keys(base.stats)) p.stats[k] = Math.max(0, num(raw.stats[k], 0));
  }
  // Saves from when missions came in sets of three: keep the multiplier they had earned
  const oldSets = Math.floor(Math.max(0, num(raw.stats?.sets, 0)));
  if (raw.stats?.missions == null) p.stats.missions = oldSets * 5;
  if (raw.settings && typeof raw.settings === 'object') {
    for (const k of Object.keys(base.settings)) {
      const v = raw.settings[k];
      if (typeof base.settings[k] === 'boolean') p.settings[k] = !!v;
      else if (typeof base.settings[k] === 'number') p.settings[k] = num(v, base.settings[k]);
      else if (typeof v === 'string') p.settings[k] = v;
    }
  }
  if (!['auto', 'high', 'medium', 'low'].includes(p.settings.quality)) p.settings.quality = 'auto';
  p.settings.sensitivity = Math.min(90, Math.max(10, p.settings.sensitivity));
  p.settings.music = Math.min(100, Math.max(0, p.settings.music));
  p.settings.sfx = Math.min(100, Math.max(0, p.settings.sfx));
  if (raw.cosmetics && Array.isArray(raw.cosmetics.owned)) {
    p.cosmetics.owned = [...new Set(['harbor-standard', ...raw.cosmetics.owned.filter((s) => typeof s === 'string')])];
    if (typeof raw.cosmetics.selected === 'string' && p.cosmetics.owned.includes(raw.cosmetics.selected)) {
      p.cosmetics.selected = raw.cosmetics.selected;
    }
  }
  if (raw.goals && typeof raw.goals === 'object') {
    p.goals.dailyKey = typeof raw.goals.dailyKey === 'string' ? raw.goals.dailyKey : null;
    p.goals.weeklyKey = typeof raw.goals.weeklyKey === 'string' ? raw.goals.weeklyKey : null;
    p.goals.daily = Array.isArray(raw.goals.daily) ? raw.goals.daily.slice(0, 8) : [];
    p.goals.weekly = Array.isArray(raw.goals.weekly) ? raw.goals.weekly.slice(0, 8) : [];
  }
  p.coins = Math.max(0, num(raw.coins, 250));
  p.revives = Math.max(0, Math.min(99, num(raw.revives, 2)));
  p.chests = Math.max(0, Math.min(99, Math.floor(num(raw.chests, 0))));
  if (raw.bag && typeof raw.bag === 'object') for (const k of Object.keys(base.bag)) p.bag[k] = Math.max(0, Math.min(99, Math.floor(num(raw.bag[k], 0))));
  for (const [k, all] of [['kites', KITES], ['rides', RIDES], ['paints', PAINTS], ['horns', HORNS]]) {
    if (!Array.isArray(raw[k]?.owned)) continue;
    p[k].owned = [...new Set([...p[k].owned, ...raw[k].owned.filter((id) => Object.hasOwn(all, id))])];
    if (p[k].owned.includes(raw[k].selected)) p[k].selected = raw[k].selected;
  }
  if (raw.streets && typeof raw.streets === 'object') for (const k of Object.keys(base.streets)) p.streets[k] = Math.max(0, Math.min(9999, Math.floor(num(raw.streets[k], 0))));
  if (raw.daily && typeof raw.daily === 'object') p.daily = { day: Math.max(0, Math.floor(num(raw.daily.day, 0))), best: Math.max(0, Math.floor(num(raw.daily.best, 0))) };
  p.dealDay = typeof raw.dealDay === 'string' ? raw.dealDay : null;
  if (raw.taught && typeof raw.taught === 'object') for (const k of Object.keys(base.taught)) p.taught[k] = !!raw.taught[k];
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const k of Object.keys(base.upgrades)) {
      p.upgrades[k] = Math.max(1, Math.min(5, Math.floor(num(raw.upgrades[k], 1))));
    }
  }
  if (raw.dailyReward && typeof raw.dailyReward === 'object') {
    p.dailyReward.lastDay = typeof raw.dailyReward.lastDay === 'string' ? raw.dailyReward.lastDay : null;
    p.dailyReward.streak = Math.max(0, Math.min(7, Math.floor(num(raw.dailyReward.streak, 0))));
  }
  p.missions = p.missions.map((_, i) => {
    const m = raw.missions?.[i];
    return { n: Math.floor(Math.max(0, num(m?.n, Math.floor(p.stats.missions / 3)))), have: Math.max(0, num(m?.have, 0)) };
  });
  if (/^[0-9a-f]{32}$/.test(raw.player?.id) && typeof raw.player.name === 'string') p.player = { id: raw.player.id, name: raw.player.name.slice(0, 16) };
  if (Array.isArray(raw.claimedGoals)) {
    p.claimedGoals = [...new Set(raw.claimedGoals.filter((x) => typeof x === 'string'))].slice(-40);
  }
  p.tutorialDone = !!raw.tutorialDone;
  p.storySeen = !!raw.storySeen;
  p.createdAt = num(raw.createdAt, Date.now());
  return p;
}

export class SaveStore {
  constructor() {
    this.backend = pickBackend();
    this.volatile = !!this.backend.volatile;
    this.notices = [];       // human-readable notes for the UI (e.g. "save reset")
    this.profile = defaultProfile();
    this.writePending = false;
    this._flushTimer = null;
  }

  load() {
    // Ask the device to keep the save when it clears space
    globalThis.navigator?.storage?.persist?.().catch(() => {});
    let raw = null;
    try { raw = this.backend.getItem(PROFILE_KEY); } catch (e) { log.warn('profile read failed', e?.name); }
    if (!raw) { this.notices.push('new-profile'); return this.profile; }

    let parsed = null;
    try { parsed = JSON.parse(raw); } catch {
      // Corrupt JSON: keep a copy for support, then start clean.
      try { this.backend.setItem(BACKUP_KEY, raw.slice(0, 20000)); } catch { /* quota: drop the backup */ }
      this.notices.push('profile-corrupt');
      log.warn('profile JSON corrupt — reset to defaults (a backup copy was kept)');
      this.profile = defaultProfile();
      this.saveNow();
      return this.profile;
    }

    const v = Number(parsed?.version);
    if (!Number.isFinite(v) || v < 1) {
      this.notices.push('profile-corrupt');
      this.profile = sanitizeProfile(parsed);
      this.saveNow();
      return this.profile;
    }
    if (v > SAVE_VERSION) {
      // A newer build wrote this. Do not destroy it — run on defaults this session.
      this.notices.push('profile-future');
      log.warn(`profile is from a newer version (v${v}); using defaults without overwriting`);
      this.readOnly = true;
      this.profile = sanitizeProfile({ ...parsed, version: SAVE_VERSION });
      return this.profile;
    }
    let cur = parsed;
    let guard = 0;
    while (Number(cur.version) < SAVE_VERSION && guard++ < 10) {
      const m = MIGRATIONS[Number(cur.version)];
      if (!m) break;
      try { cur = m(cur); } catch (e) { log.warn('migration failed', e); break; }
    }
    if (Number(cur.version) !== SAVE_VERSION) this.notices.push('profile-migrated-partial');
    else if (Number(parsed.version) !== SAVE_VERSION) this.notices.push('profile-migrated');
    this.profile = sanitizeProfile(cur);
    if (!this.readOnly) this.saveNow();
    return this.profile;
  }

  /** Debounced write — called freely from gameplay without hammering storage. */
  save() {
    this.writePending = true;
    if (this._flushTimer) return;
    this._flushTimer = setTimeout(() => { this._flushTimer = null; this.saveNow(); }, 400);
  }

  saveNow() {
    if (this.readOnly) return false;
    this.writePending = false;
    try {
      this.profile.version = SAVE_VERSION;
      this.backend.setItem(PROFILE_KEY, JSON.stringify(this.profile));
      return true;
    } catch (e) {
      // Quota or disabled storage mid-session: degrade to memory, keep playing.
      log.warn('profile write failed — continuing without persistence', e?.name);
      if (!this.volatile) { this.backend = new MemoryStore(); this.volatile = true; this.notices.push('storage-readonly'); }
      return false;
    }
  }

  /** Called on pagehide/visibilitychange so an interrupted session still persists. */
  flushIfPending() { if (this.writePending) { clearTimeout(this._flushTimer); this._flushTimer = null; this.saveNow(); } }

  // ---------------------------------------------------------------- ghost ---
  loadGhost() {
    let raw = null;
    try { raw = this.backend.getItem(GHOST_KEY); } catch { return null; }
    if (!raw) return null;
    try {
      const g = JSON.parse(raw);
      const err = validateGhost(g);
      if (err) { log.warn('saved ghost rejected:', err); this.notices.push('ghost-invalid'); this.clearGhost(); return null; }
      return g;
    } catch {
      log.warn('saved ghost unreadable — removing');
      this.notices.push('ghost-invalid');
      this.clearGhost();
      return null;
    }
  }
  saveGhost(ghost) {
    if (this.readOnly) return false;
    try { this.backend.setItem(GHOST_KEY, JSON.stringify(ghost)); return true; }
    catch (e) {
      log.warn('ghost write failed (likely quota) — trimming and retrying', e?.name);
      try {
        const trimmed = { ...ghost, samples: ghost.samples.slice(0, Math.floor(ghost.samples.length / 2)) };
        trimmed.truncated = true;
        this.backend.setItem(GHOST_KEY, JSON.stringify(trimmed));
        return true;
      } catch { return false; }
    }
  }
  clearGhost() { try { this.backend.removeItem(GHOST_KEY); } catch { /* ignore */ } }
  wipe() {
    try { this.backend.removeItem(PROFILE_KEY); this.backend.removeItem(GHOST_KEY); this.backend.removeItem(BACKUP_KEY); }
    catch { /* ignore */ }
    this.readOnly = false;
    this.profile = defaultProfile();
    this.saveNow();
  }
}

/**
 * Ghost validation. Returns null when valid, else a reason string.
 * Ghost data is cosmetic: anything suspicious is discarded rather than trusted.
 */
export function validateGhost(g) {
  if (!g || typeof g !== 'object') return 'not an object';
  if (Number(g.version) !== GHOST_VERSION) return `version ${g.version} != ${GHOST_VERSION}`;
  if (!Array.isArray(g.samples)) return 'samples missing';
  if (g.samples.length < 4) return 'too few samples';
  if (g.samples.length > 20 * 60 * 20) return 'implausibly long';
  if (!Number.isFinite(Number(g.hz)) || g.hz <= 0 || g.hz > 120) return 'bad sample rate';
  if (!Number.isFinite(Number(g.score))) return 'bad score';
  for (let i = 0; i < g.samples.length; i++) {
    const s = g.samples[i];
    if (!Array.isArray(s) || s.length < 4) return `sample ${i} malformed`;
    for (let k = 0; k < 4; k++) if (!Number.isFinite(Number(s[k]))) return `sample ${i} field ${k} not finite`;
    if (i > 0 && Number(s[0]) < Number(g.samples[i - 1][0]) - 0.001) return `sample ${i} moves backwards`;
  }
  return null;
}
