// Versioned persistence, validation, safe migration, and malformed-data recovery
// for the Pulse Runner progression system. Never writes per frame — callers flush
// only on safe event boundaries (run complete, claim, equip, unlock, wipe).

import { PROGRESSION_VERSION, MEDALS, ACHIEVEMENTS, RANKS, RUN_COUNTS } from './ProgressionConfig.js';

const STORAGE_KEY = 'runback.progression.v1';

class MemoryStore {
  constructor() { this._map = new Map(); }
  getItem(k) { return this._map.has(k) ? this._map.get(k) : null; }
  setItem(k, v) { this._map.set(k, String(v)); }
  removeItem(k) { this._map.delete(k); }
}

function getStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = '__prog_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch { /* fallback to memory */ }
  return new MemoryStore();
}

export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createEmptyProgressionState(seed = null) {
  const baseDistance = Math.max(0, Number(seed?.distance) || 0);
  const baseBest = Math.max(0, Number(seed?.farthest) || 0);
  const baseRuns = Math.max(0, Number(seed?.runs) || 0);
  const baseCoins = Math.max(0, Number(seed?.capsules) || 0);

  return {
    version: PROGRESSION_VERSION,
    totalXP: 0,
    currentRank: 'rookie',
    totalDistance: baseDistance,
    totalCoinsCollected: baseCoins,
    totalRuns: baseRuns,
    totalObstaclesDodged: 0,
    totalPowerUpsUsed: 0,
    totalSpecialCollectibles: 0,
    bestDistance: baseBest,
    bestDodgesInRun: 0,
    bestConsecutiveDodges: 0,
    bestWindowDodges: 0,
    bestCoinsInRun: 0,
    bestCleanDistance: 0,
    bestPowerUpsInRun: 0,
    bestComebackPct: 0,
    longestRunSec: 0,
    topSpeedReached: 0,
    runsOver1Min: 0,
    runsOver2Min: 0,
    noReviveQualifyingRuns: 0,
    successfulRuns: 0,
    consecutiveSuccessfulRuns: 0,
    runsSinceLastRecord: 0,
    timesBeatRecord: 0,
    comebackAchieved: 0,
    totalMissions: 0,
    ...Object.fromEntries(RUN_COUNTS.flatMap((k) => [[`total_${k}`, 0], [`best_${k}`, 0]])),
    specialTypesCollected: [],
    daysPlayed: [],
    lastPlayedDate: null,
    lahore: {
      visitedWalledCity: false,
      visitedMinar: false,
      badshahiBestDistance: 0,
      anarkaliCoins: 0,
      foodStreetBestSec: 0,
    },
    // { [medalId]: { bronze: true/false, silver: ..., gold: ..., unlockedAt: {...} } }
    medals: {},
    medalClaims: {},     // { 'medalId:tier': true } coins already collected
    wornBadge: null,     // medal id whose perk is active
    ranksPaid: 1,        // highest rank order whose purse has been handed over
    // { [achievementId]: { completed: boolean, claimed: boolean, completedAt: number|null } }
    achievements: {},
    // { date: 'YYYY-MM-DD', items: [{ id, progress, completed, claimed }] }
    dailyChallenges: { date: '', items: [] },
    // Track awarded one-time XP event keys to prevent duplicate awards
    awardedKeys: {},
    // Cosmetic unlocks & selections
    unlockedRewards: ['outfit_default'],
    equippedTrail: 'default',
    equippedFrame: 'default',
    // Pending rank-up events acknowledged by UI
    pendingRankUps: [],
    // Run counter for unique per-run XP event ids
    runSeq: 0,
  };
}

function finiteNonNeg(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function sanitizeProgressionState(raw, seed = null) {
  const empty = createEmptyProgressionState(seed);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;

  const s = { ...empty };
  s.version = PROGRESSION_VERSION;
  s.totalXP = Math.floor(finiteNonNeg(raw.totalXP, 0));
  const validRankIds = new Set(RANKS.map((r) => r.id));
  s.currentRank = validRankIds.has(raw.currentRank) ? raw.currentRank : 'rookie';
  // Ranks have been made dearer since: nobody loses one they already held
  if (!(raw.version >= PROGRESSION_VERSION)) s.totalXP = Math.max(s.totalXP, RANKS.find((r) => r.id === s.currentRank).minXp);

  s.totalDistance = finiteNonNeg(raw.totalDistance, empty.totalDistance);
  s.totalCoinsCollected = Math.floor(finiteNonNeg(raw.totalCoinsCollected, empty.totalCoinsCollected));
  s.totalRuns = Math.floor(finiteNonNeg(raw.totalRuns, empty.totalRuns));
  s.totalObstaclesDodged = Math.floor(finiteNonNeg(raw.totalObstaclesDodged, 0));
  s.totalPowerUpsUsed = Math.floor(finiteNonNeg(raw.totalPowerUpsUsed, 0));
  s.totalSpecialCollectibles = Math.floor(finiteNonNeg(raw.totalSpecialCollectibles, 0));

  s.bestDistance = finiteNonNeg(raw.bestDistance, empty.bestDistance);
  s.bestDodgesInRun = Math.floor(finiteNonNeg(raw.bestDodgesInRun, 0));
  s.bestConsecutiveDodges = Math.floor(finiteNonNeg(raw.bestConsecutiveDodges, 0));
  s.bestWindowDodges = Math.floor(finiteNonNeg(raw.bestWindowDodges, 0));
  s.bestCoinsInRun = Math.floor(finiteNonNeg(raw.bestCoinsInRun, 0));
  s.bestCleanDistance = finiteNonNeg(raw.bestCleanDistance, 0);
  s.bestPowerUpsInRun = Math.floor(finiteNonNeg(raw.bestPowerUpsInRun, 0));
  s.bestComebackPct = finiteNonNeg(raw.bestComebackPct, 0);
  s.longestRunSec = finiteNonNeg(raw.longestRunSec, 0);
  s.topSpeedReached = finiteNonNeg(raw.topSpeedReached, 0);
  s.runsOver1Min = Math.floor(finiteNonNeg(raw.runsOver1Min, 0));
  s.runsOver2Min = Math.floor(finiteNonNeg(raw.runsOver2Min, 0));
  s.noReviveQualifyingRuns = Math.floor(finiteNonNeg(raw.noReviveQualifyingRuns, 0));
  s.successfulRuns = Math.floor(finiteNonNeg(raw.successfulRuns, 0));
  s.consecutiveSuccessfulRuns = Math.floor(finiteNonNeg(raw.consecutiveSuccessfulRuns, 0));
  s.runsSinceLastRecord = Math.floor(finiteNonNeg(raw.runsSinceLastRecord, 0));
  s.timesBeatRecord = Math.floor(finiteNonNeg(raw.timesBeatRecord, 0));
  s.comebackAchieved = Math.floor(finiteNonNeg(raw.comebackAchieved, 0));
  for (const k of ['totalMissions', ...RUN_COUNTS.flatMap((c) => [`total_${c}`, `best_${c}`])]) s[k] = Math.floor(finiteNonNeg(raw[k], 0));
  s.runSeq = Math.floor(finiteNonNeg(raw.runSeq, 0));

  s.specialTypesCollected = Array.isArray(raw.specialTypesCollected)
    ? [...new Set(raw.specialTypesCollected.filter((x) => typeof x === 'string'))]
    : [];

  s.daysPlayed = Array.isArray(raw.daysPlayed)
    ? [...new Set(raw.daysPlayed.filter((x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)))].slice(-365)
    : [];

  s.lastPlayedDate = (typeof raw.lastPlayedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastPlayedDate))
    ? raw.lastPlayedDate
    : null;

  const lah = (raw.lahore && typeof raw.lahore === 'object') ? raw.lahore : {};
  s.lahore = {
    visitedWalledCity: !!lah.visitedWalledCity,
    visitedMinar: !!lah.visitedMinar,
    badshahiBestDistance: finiteNonNeg(lah.badshahiBestDistance, 0),
    anarkaliCoins: Math.floor(finiteNonNeg(lah.anarkaliCoins, 0)),
    foodStreetBestSec: finiteNonNeg(lah.foodStreetBestSec, 0),
  };

  // Validate medals map
  const validMedalIds = new Set(MEDALS.map((m) => m.id));
  s.medals = {};
  if (raw.medals && typeof raw.medals === 'object') {
    for (const [id, entry] of Object.entries(raw.medals)) {
      if (!validMedalIds.has(id) || !entry || typeof entry !== 'object') continue;
      s.medals[id] = {
        bronze: !!entry.bronze,
        silver: !!entry.silver,
        gold: !!entry.gold,
      };
    }
  }

  s.medalClaims = {};
  for (const key of Object.keys(raw.medalClaims && typeof raw.medalClaims === 'object' ? raw.medalClaims : {})) {
    const [id, tier] = key.split(':');
    if (s.medals[id]?.[tier] === true) s.medalClaims[key] = true;
  }
  s.wornBadge = s.medals[raw.wornBadge]?.bronze || s.medals[raw.wornBadge]?.silver || s.medals[raw.wornBadge]?.gold ? raw.wornBadge : null;
  s.ranksPaid = Math.min(RANKS.length, Math.max(1, Math.floor(finiteNonNeg(raw.ranksPaid, 1))));

  // Validate achievements map
  const validAchIds = new Set(ACHIEVEMENTS.map((a) => a.id));
  s.achievements = {};
  if (raw.achievements && typeof raw.achievements === 'object') {
    for (const [id, entry] of Object.entries(raw.achievements)) {
      if (!validAchIds.has(id) || !entry || typeof entry !== 'object') continue;
      s.achievements[id] = {
        completed: !!entry.completed,
        claimed: !!entry.claimed,
        completedAt: Number.isFinite(entry.completedAt) ? entry.completedAt : null,
      };
    }
  }

  // Validate daily challenges
  if (raw.dailyChallenges && typeof raw.dailyChallenges === 'object') {
    const dc = raw.dailyChallenges;
    s.dailyChallenges = {
      date: typeof dc.date === 'string' ? dc.date : '',
      items: Array.isArray(dc.items)
        ? dc.items
            .filter((it) => it && typeof it === 'object' && typeof it.id === 'string')
            .slice(0, 5)
            .map((it) => ({
              id: it.id,
              progress: finiteNonNeg(it.progress, 0),
              completed: !!it.completed,
              claimed: !!it.claimed,
            }))
        : [],
    };
  }

  // Awarded keys (bounded size to prevent unbounded growth)
  s.awardedKeys = {};
  if (raw.awardedKeys && typeof raw.awardedKeys === 'object' && !Array.isArray(raw.awardedKeys)) {
    const entries = Object.entries(raw.awardedKeys).filter(([, v]) => v === true);
    const keep = entries.slice(-2000);
    for (const [k] of keep) s.awardedKeys[k] = true;
  }

  // Rewards & selections
  s.unlockedRewards = Array.isArray(raw.unlockedRewards)
    ? [...new Set(['outfit_default', ...raw.unlockedRewards.filter((r) => typeof r === 'string')])]
    : ['outfit_default'];

  s.equippedTrail = typeof raw.equippedTrail === 'string' ? raw.equippedTrail : 'default';
  s.equippedFrame = typeof raw.equippedFrame === 'string' ? raw.equippedFrame : 'default';
  s.pendingRankUps = Array.isArray(raw.pendingRankUps)
    ? raw.pendingRankUps.filter((id) => validRankIds.has(id))
    : [];

  return s;
}

export class ProgressionStorage {
  constructor(options = {}) {
    this._storage = getStorage(options.storage);
    this._key = options.key || STORAGE_KEY;
  }

  load(seedProfile = null) {
    try {
      const raw = this._storage.getItem(this._key);
      if (!raw) {
        return createEmptyProgressionState(seedProfile);
      }
      const parsed = JSON.parse(raw);
      return sanitizeProgressionState(parsed, seedProfile);
    } catch {
      return createEmptyProgressionState(seedProfile);
    }
  }

  save(state) {
    try {
      this._storage.setItem(this._key, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    try {
      this._storage.removeItem(this._key);
      return true;
    } catch {
      return false;
    }
  }
}
