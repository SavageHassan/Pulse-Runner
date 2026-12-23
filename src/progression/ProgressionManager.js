// ProgressionManager coordinates XP, Ranks, Medals, Achievements, Daily Challenges,
// Rewards, and Persistence by consuming real gameplay events from the runner engine.

import {
  RANKS,
  RANK_PURSE,
  RUN_COUNTS,
  LAHORE_SUCCESSFUL_RUN_MIN_M,
  NO_LOOKING_BACK_MIN_M,
  BADSHAHI_LONG_RUN_MIN_M,
  QUICK_REFLEXES_WINDOW_SEC,
  SPECIAL_COLLECTIBLE_TYPES,
} from './ProgressionConfig.js';
import { ProgressionStorage, getLocalDateKey, createEmptyProgressionState } from './ProgressionStorage.js';
import { XPManager } from './XPManager.js';
import { RankManager } from './RankManager.js';
import { MedalManager } from './MedalManager.js';
import { AchievementManager } from './AchievementManager.js';
import { ChallengeManager } from './ChallengeManager.js';
import { RewardManager } from './RewardManager.js';

export class ProgressionManager {
  constructor(options = {}) {
    this.storage = options.storage instanceof ProgressionStorage
      ? options.storage
      : new ProgressionStorage({ storage: options.rawStorage, key: options.storageKey });
    this.xp = new XPManager();
    this.ranks = new RankManager();
    this.medals = new MedalManager();
    this.achievements = new AchievementManager();
    this.challenges = new ChallengeManager();
    this.rewards = new RewardManager();
    this._onNotify = typeof options.onNotify === 'function' ? options.onNotify : null;

    this.state = this.storage.load(options.seedProfile || null);
    this.challenges.ensureToday(this.state);
    this.ranks.syncRank(this.state);
    this.rewards.syncRankUnlocks(this.state, this._unlockedRanksForState());

    this._run = null;
    this._pendingToasts = [];
  }

  _unlockedRanksForState() {
    const cur = this.ranks.getRankForXP(this.state.totalXP);
    return RANKS.filter((r) => r.order <= cur.order);
  }

  _emitToast(toast) {
    this._pendingToasts.push(toast);
    if (this._onNotify) this._onNotify(toast);
  }

  consumeToasts() {
    const out = this._pendingToasts;
    this._pendingToasts = [];
    return out;
  }

  persist() {
    this.storage.save(this.state);
  }

  reset(seedProfile = null) {
    this.storage.clear();
    this.state = createEmptyProgressionState(seedProfile);
    this.challenges.ensureToday(this.state);
    this._run = null;
    this._pendingToasts = [];
    this.persist();
  }

  // ---------- Event Entry Points ----------

  handleEvent(type, payload = {}) {
    switch (type) {
      case 'RUN_STARTED': return this.onRunStarted(payload);
      case 'DISTANCE_UPDATED': return this.onDistanceUpdated(payload);
      case 'COIN_COLLECTED': return this.onCoinCollected(payload);
      case 'OBSTACLE_DODGED': return this.onObstacleDodged(payload);
      case 'POWERUP_USED': return this.onPowerUpUsed(payload);
      case 'SPECIAL_COLLECTIBLE': return this.onSpecialCollectible(payload);
      case 'STUMBLE_OR_CRASH': return this.onStumbleOrCrash(payload);
      case 'REVIVE_USED': return this.onReviveUsed(payload);
      case 'SPEED_UPDATED': return this.onSpeedUpdated(payload);
      case 'LANDMARK_REACHED': return this.onLandmarkReached(payload);
      case 'RUN_COMPLETED': return this.onRunCompleted(payload);
      default: return null;
    }
  }

  onRunStarted({ mapNode = null, beatId = 'market', date = new Date() } = {}) {
    const dateKey = typeof date === 'string' ? date : getLocalDateKey(date);
    if (!this.state.daysPlayed.includes(dateKey)) {
      this.state.daysPlayed.push(dateKey);
      if (this.state.daysPlayed.length > 365) {
        this.state.daysPlayed = this.state.daysPlayed.slice(-365);
      }
    }
    this.state.lastPlayedDate = dateKey;
    this.challenges.ensureToday(this.state, dateKey);

    this.state.runSeq = (this.state.runSeq || 0) + 1;
    this._run = {
      id: this.state.runSeq,
      dateKey,
      mapNode: mapNode || null,
      beatId: beatId || 'market',
      distance: 0,
      lastReportedDist: 0,
      coins: 0,
      dodges: 0,
      consecutiveDodges: 0,
      maxConsecutiveDodges: 0,
      dodgeTimes: [],
      maxWindowDodges: 0,
      powerUps: 0,
      specials: 0,
      maxSpeed: 0,
      durationSec: 0,
      foodStreetSec: 0,
      cleanDistance: 0,
      hadStumbleOrCrash: false,
      revived: false,
      previousBestDistance: this.state.bestDistance || 0,
      notifiedChallengeMilestones: {},
      notifiedMidRunMedals: {},
    };

    if (mapNode) {
      this.onLandmarkReached({ nodeId: mapNode, beatId });
    }
  }

  onDistanceUpdated({ distance = 0, durationSec = 0, dt = 0, beatId = null } = {}) {
    if (!this._run) return;
    const d = Math.max(this._run.distance, Number(distance) || 0);
    const delta = Math.max(0, d - this._run.lastReportedDist);
    this._run.distance = d;
    this._run.lastReportedDist = d;
    if (durationSec > 0) this._run.durationSec = Math.max(this._run.durationSec, durationSec);
    if (!this._run.hadStumbleOrCrash && !this._run.revived) {
      this._run.cleanDistance = Math.max(this._run.cleanDistance, d);
    }
    if (beatId) this._run.beatId = beatId;

    // Food Street live survival timer (real section or starting node)
    const inFoodStreet = this._run.beatId === 'surge' || this._run.mapNode === 'foodstreet';
    if (inFoodStreet && dt > 0) {
      this._run.foodStreetSec += dt;
    }

    this._checkLiveMedals();
    if (delta >= 1) {
      const done = this.challenges.recordProgress(this.state, 'distance', delta, this._run.dateKey);
      for (const ch of done) {
        this._emitToast({ kind: 'challenge', title: 'Daily Challenge Complete!', message: `${ch.title}: claim ${ch.xpReward} XP` });
      }
    }
  }

  onCoinCollected({ count = 1 } = {}) {
    if (!this._run) return;
    const n = Math.max(1, Math.floor(Number(count) || 1));
    this._run.coins += n;

    // Anarkali / Old Lahore section tracking
    const inAnarkali = this._run.beatId === 'flooded' || this._run.mapNode === 'anarkali';
    if (inAnarkali) {
      this.state.lahore.anarkaliCoins = (this.state.lahore.anarkaliCoins || 0) + n;
    }

    const done = this.challenges.recordProgress(this.state, 'coins', n, this._run.dateKey);
    for (const ch of done) {
      this._emitToast({ kind: 'challenge', title: 'Daily Challenge Complete!', message: `${ch.title}: claim ${ch.xpReward} XP` });
    }

    // Subtle mid-run challenge progress nudge at 50%
    this._maybeNudgeChallenge('coins');
  }

  onObstacleDodged({ timeSec = null } = {}) {
    if (!this._run) return;
    this._run.dodges += 1;
    this._run.consecutiveDodges += 1;
    if (this._run.consecutiveDodges > this._run.maxConsecutiveDodges) {
      this._run.maxConsecutiveDodges = this._run.consecutiveDodges;
    }

    const t = Number.isFinite(timeSec) ? timeSec : this._run.durationSec;
    this._run.dodgeTimes.push(t);
    const cutoff = t - QUICK_REFLEXES_WINDOW_SEC;
    while (this._run.dodgeTimes.length > 0 && this._run.dodgeTimes[0] < cutoff) {
      this._run.dodgeTimes.shift();
    }
    if (this._run.dodgeTimes.length > this._run.maxWindowDodges) {
      this._run.maxWindowDodges = this._run.dodgeTimes.length;
    }

    const done = this.challenges.recordProgress(this.state, 'obstacles', 1, this._run.dateKey);
    for (const ch of done) {
      this._emitToast({ kind: 'challenge', title: 'Daily Challenge Complete!', message: `${ch.title}: claim ${ch.xpReward} XP` });
    }

    this._checkLiveMedals();
  }

  onPowerUpUsed() {
    if (!this._run) return;
    this._run.powerUps += 1;
  }

  onSpecialCollectible({ kind = 'mystery_box' } = {}) {
    if (!this._run) return;
    this._run.specials += 1;
    const normalized = SPECIAL_COLLECTIBLE_TYPES.includes(kind) ? kind : 'mystery_box';
    if (!this.state.specialTypesCollected.includes(normalized)) {
      this.state.specialTypesCollected.push(normalized);
    }
  }

  onStumbleOrCrash() {
    if (!this._run) return;
    this._run.hadStumbleOrCrash = true;
    this._run.consecutiveDodges = 0;
  }

  onReviveUsed() {
    if (!this._run) return;
    this._run.revived = true;
    this._run.hadStumbleOrCrash = true;
    this._run.consecutiveDodges = 0;
  }

  onSpeedUpdated({ speed = 0 } = {}) {
    if (!this._run) return;
    const s = Number(speed) || 0;
    if (s > this._run.maxSpeed) this._run.maxSpeed = s;
  }

  onLandmarkReached({ nodeId = null, beatId = null } = {}) {
    if (this._run && beatId) this._run.beatId = beatId;
    if (this._run && nodeId) this._run.mapNode = nodeId;

    // Real triggers matching src/core/Config.js BEATS & src/world/LahoreMap.js LAHORE_NODES
    if (beatId === 'flooded' || nodeId === 'bhati' || nodeId === 'delhi' || nodeId === 'anarkali') {
      this.state.lahore.visitedWalledCity = true;
    }
    if (nodeId === 'minar') {
      this.state.lahore.visitedMinar = true;
    }
  }

  /** Tell the player the moment a single-run badge is earned; it is recorded when the run ends. */
  _checkLiveMedals() {
    const r = this._run;
    const live = {
      bestDistance: r.distance, bestDodgesInRun: r.dodges, bestCoinsInRun: r.coins, bestCleanDistance: r.cleanDistance,
      bestWindowDodges: r.maxWindowDodges, longestRunSec: r.durationSec, topSpeedReached: r.maxSpeed,
    };
    for (const m of this.medals.medals) {
      if (!(m.stat in live)) continue;
      for (const t of m.tiers) {
        const key = `${m.id}:${t.tier}`;
        if (live[m.stat] < t.target || this.state.medals?.[m.id]?.[t.tier] || r.notifiedMidRunMedals[key]) continue;
        r.notifiedMidRunMedals[key] = true;
        this._emitToast({ kind: 'medal', title: 'Badge Earned', message: `${m.title} ${t.tier[0].toUpperCase()}${t.tier.slice(1)}` });
      }
    }
  }

  _maybeNudgeChallenge(type) {
    if (!this._run) return;
    const views = this.challenges.getViews(this.state, this._run.dateKey);
    for (const ch of views) {
      if (ch.type !== type || ch.completed) continue;
      if (ch.pct >= 50 && ch.pct < 100 && !this._run.notifiedChallengeMilestones[ch.id]) {
        this._run.notifiedChallengeMilestones[ch.id] = true;
        this._emitToast({
          kind: 'challenge',
          title: 'Challenge Progress',
          message: `${ch.title}: ${ch.progress}/${ch.target}`,
        });
      }
    }
  }

  onRunCompleted(payload = {}) {
    const run = this._run || {
      id: (this.state.runSeq = (this.state.runSeq || 0) + 1),
      dateKey: getLocalDateKey(),
      mapNode: payload.mapNode || null,
      beatId: payload.beatId || 'market',
      distance: 0,
      coins: 0,
      dodges: 0,
      maxConsecutiveDodges: 0,
      maxWindowDodges: 0,
      powerUps: 0,
      specials: 0,
      maxSpeed: 0,
      durationSec: 0,
      foodStreetSec: 0,
      cleanDistance: 0,
      hadStumbleOrCrash: false,
      revived: false,
      previousBestDistance: this.state.bestDistance || 0,
    };

    // Reconcile final numbers (never let caller undercount live tracked values)
    const distance = Math.max(0, Math.floor(Math.max(run.distance, Number(payload.distance) || 0)));
    const coins = Math.max(0, Math.floor(Math.max(run.coins, Number(payload.coins) || 0)));
    const dodges = Math.max(0, Math.floor(Math.max(run.dodges, Number(payload.dodges) || 0)));
    const durationSec = Math.max(0, Math.max(run.durationSec, Number(payload.durationSec) || 0));
    const maxSpeed = Math.max(run.maxSpeed, Number(payload.maxSpeed) || 0);
    const powerUps = Math.max(0, Math.floor(Math.max(run.powerUps, Number(payload.powerUps) || 0)));
    const specials = Math.max(0, Math.floor(Math.max(run.specials, Number(payload.specials) || 0)));
    const cleanDistance = Math.max(run.cleanDistance, !run.hadStumbleOrCrash && !run.revived ? distance : 0);
    const specialMissionCompleted = !!payload.specialMissionCompleted;

    // 1. Capture previous best BEFORE updating bestDistance (critical for Comeback King!)
    const prevBest = Math.max(0, Number(run.previousBestDistance ?? this.state.bestDistance) || 0);
    const beatRecord = distance > prevBest && distance > 0;
    let comebackPct = 0;
    if (beatRecord && prevBest > 0) {
      comebackPct = ((distance - prevBest) / prevBest) * 100;
      const recordedPct = Math.max(0.1, Math.round(comebackPct * 10) / 10);
      if (recordedPct > this.state.bestComebackPct) {
        this.state.bestComebackPct = recordedPct;
      }
    }

    // Check Comeback achievement (beat record after >= 5 unsuccessful runs)
    if (beatRecord && prevBest > 0 && this.state.runsSinceLastRecord >= 5) {
      this.state.comebackAchieved = 1;
    }

    // Update record tracking counters
    if (beatRecord && prevBest > 0) {
      this.state.timesBeatRecord += 1;
      this.state.runsSinceLastRecord = 0;
    } else if (prevBest > 0) {
      this.state.runsSinceLastRecord += 1;
    }

    // 2. Update persistent lifetime & best-run statistics
    this.state.totalRuns += 1;
    this.state.totalDistance += distance;
    this.state.totalCoinsCollected += coins;
    this.state.totalObstaclesDodged += dodges;
    this.state.totalPowerUpsUsed += powerUps;
    this.state.totalSpecialCollectibles += specials;

    if (distance > this.state.bestDistance) this.state.bestDistance = distance;
    if (dodges > this.state.bestDodgesInRun) this.state.bestDodgesInRun = dodges;
    if (run.maxConsecutiveDodges > this.state.bestConsecutiveDodges) {
      this.state.bestConsecutiveDodges = run.maxConsecutiveDodges;
    }
    if (run.maxWindowDodges > this.state.bestWindowDodges) {
      this.state.bestWindowDodges = run.maxWindowDodges;
    }
    if (coins > this.state.bestCoinsInRun) this.state.bestCoinsInRun = coins;
    if (cleanDistance > this.state.bestCleanDistance) this.state.bestCleanDistance = cleanDistance;
    if (powerUps > this.state.bestPowerUpsInRun) this.state.bestPowerUpsInRun = powerUps;
    if (durationSec > this.state.longestRunSec) this.state.longestRunSec = Math.round(durationSec * 10) / 10;
    if (maxSpeed > this.state.topSpeedReached) this.state.topSpeedReached = Math.round(maxSpeed * 10) / 10;

    for (const k of RUN_COUNTS) {
      const n = Math.max(0, Math.floor(Number(payload.counts?.[k]) || 0));
      this.state[`total_${k}`] += n;
      this.state[`best_${k}`] = Math.max(this.state[`best_${k}`], n);
    }
    this.state.totalMissions = Math.max(this.state.totalMissions, Number(payload.missions) || 0);

    if (durationSec > 60) this.state.runsOver1Min += 1;
    if (durationSec > 120) this.state.runsOver2Min += 1;

    if (!run.revived && distance >= NO_LOOKING_BACK_MIN_M) {
      this.state.noReviveQualifyingRuns += 1;
    }

    if (distance >= LAHORE_SUCCESSFUL_RUN_MIN_M) {
      this.state.successfulRuns += 1;
      this.state.consecutiveSuccessfulRuns += 1;
    } else {
      this.state.consecutiveSuccessfulRuns = 0;
    }

    // Lahore landmark stats
    if (run.mapNode === 'badshahi' || run.beatId === 'surge') {
      if (distance > this.state.lahore.badshahiBestDistance) {
        this.state.lahore.badshahiBestDistance = distance;
      }
    }
    if (run.foodStreetSec > this.state.lahore.foodStreetBestSec) {
      this.state.lahore.foodStreetBestSec = Math.round(run.foodStreetSec * 10) / 10;
    }

    // 3. Base run XP (deduplicated per run ID)
    const breakdown = this.xp.calculateRunBaseXP({
      distance,
      coins,
      beatRecord: beatRecord && prevBest > 0,
      specialMissionCompleted,
    });
    const baseXP = this.xp.awardRunBreakdown(this.state, run.id, breakdown);

    // 4. Evaluate Medals (and award +50 XP per newly unlocked tier once)
    const newMedals = this.medals.evaluateAll(this.state);
    let medalXP = 0;
    for (const m of newMedals) {
      medalXP += this.xp.awardMedalTier(this.state, m.medalId, m.tier);
    }

    // 5. Evaluate Achievements (including Lahore & chained unlocks)
    const goldCount = this.medals.getGoldCount(this.state);
    const newAchievements = this.achievements.evaluateAll(this.state, goldCount);
    let achievementXP = 0;
    for (const a of newAchievements) {
      achievementXP += this.xp.awardAchievement(this.state, a.id, a.xpReward);
      if (this.state.achievements[a.id]) this.state.achievements[a.id].claimed = true;
    }

    // 6. Sync rank (supports multiple rank-ups in a single run!) & unlock rank rewards
    const rankUps = this.ranks.syncRank(this.state);
    const newRewards = this.rewards.syncRankUnlocks(this.state, rankUps);
    if (rankUps.length > 0) {
      this.state.pendingRankUps.push(...rankUps.map((r) => r.id));
    }

    const totalXPEarned = baseXP + medalXP + achievementXP;
    const rankProgress = this.ranks.getProgressSnapshot(this.state.totalXP);

    this._run = null;
    this.persist();

    return {
      distance,
      coins,
      dodges,
      durationSec,
      beatRecord: beatRecord && prevBest > 0,
      comebackPct,
      xpBreakdown: {
        ...breakdown,
        medalXP,
        achievementXP,
        total: totalXPEarned,
      },
      newMedals,
      newAchievements,
      rankUps,
      newRewards,
      rankProgress,
      dailyChallenges: this.challenges.getViews(this.state, run.dateKey),
    };
  }

  // ---------- Interactive Actions ----------

  claimDailyChallenge(challengeId) {
    const claimed = this.challenges.claim(this.state, challengeId);
    if (!claimed) return null;
    const xpAdded = this.xp.awardDailyChallenge(this.state, claimed.date, claimed.id, claimed.xpReward);
    const rankUps = this.ranks.syncRank(this.state);
    const newRewards = this.rewards.syncRankUnlocks(this.state, rankUps);
    this.persist();
    return {
      challenge: claimed,
      xpAdded,
      rankUps,
      newRewards,
      rankProgress: this.ranks.getProgressSnapshot(this.state.totalXP),
    };
  }

  /** Collect the coins waiting on one badge (or all). Returns the amount. */
  claimMedals(medalId = null) {
    const coins = this.medals.claim(this.state, medalId);
    if (coins) this.persist();
    return coins;
  }

  /** Wear a badge for its perk; the same badge again takes it off. */
  wearBadge(medalId) {
    if (this.medals.getHighestTier(this.state, medalId) === 'locked') return false;
    this.state.wornBadge = this.state.wornBadge === medalId ? null : medalId;
    this.persist();
    return true;
  }

  /** Bonus of the worn badge, neutral when none is worn. */
  getPerks() {
    const out = { score: 0, headStart: 0, coins: 0, power: 0 }, m = this.medals.medals.find((x) => x.id === this.state.wornBadge);
    const p = m && this.medals.perkOf(m, this.medals.getHighestTier(this.state, m.id));
    if (p) out[p.key] = p.value;
    return out;
  }

  /** Coins and revives for ranks reached but not yet paid. */
  takeRankPurse() {
    const out = { coins: 0, revives: 0 };
    for (const r of this._unlockedRanksForState()) {
      if (r.order <= this.state.ranksPaid) continue;
      out.coins += RANK_PURSE[r.id]?.coins || 0;
      out.revives += RANK_PURSE[r.id]?.revives || 0;
      this.state.ranksPaid = r.order;
    }
    if (out.coins || out.revives) this.persist();
    return out;
  }

  /** A revive resumes the same run, so its ending must not already have been counted. */
  saveRunPoint() {
    return structuredClone({ state: this.state, run: this._run });
  }

  resumeRunPoint(point) {
    const now = this.state;
    this.state = { ...point.state };
    // Whatever was collected or chosen on the results screen stays collected and chosen
    for (const k of ['medalClaims', 'ranksPaid', 'wornBadge', 'equippedTrail', 'equippedFrame']) this.state[k] = now[k];
    this._run = point.run;
    this.persist();
  }

  equipTrail(trailId) {
    const ok = this.rewards.equipTrail(this.state, trailId);
    if (ok) this.persist();
    return ok;
  }

  equipFrame(frameId) {
    const ok = this.rewards.equipFrame(this.state, frameId);
    if (ok) this.persist();
    return ok;
  }

  shiftPendingRankUps() {
    const list = (this.state.pendingRankUps || []).map((id) => this.ranks.getRankById(id));
    this.state.pendingRankUps = [];
    if (list.length > 0) this.persist();
    return list;
  }

  // ---------- Read-only Snapshots for UI ----------

  getSnapshot() {
    const rankProgress = this.ranks.getProgressSnapshot(this.state.totalXP);
    const goldCount = this.medals.getGoldCount(this.state);
    return {
      state: this.state,
      rankProgress,
      allRanks: RANKS.map((r) => ({
        ...r,
        unlocked: this.state.totalXP >= r.minXp,
        current: r.id === rankProgress.current.id,
      })),
      medals: this.medals.getMedalViews(this.state, 'all'),
      closest: this.medals.closest(this.state),
      medalStats: {
        claimable: this.medals.claimable(this.state),
        totalTiers: this.medals.medals.length * 3,
        unlockedTiers: this.medals.getUnlockedTierCount(this.state),
        goldCount,
      },
      achievements: this.achievements.getAchievementViews(this.state, 'all', goldCount),
      achievementStats: this.achievements.getSummary(this.state),
      dailyChallenges: this.challenges.getViews(this.state),
      trails: this.rewards.getTrailViews(this.state),
      frames: this.rewards.getFrameViews(this.state),
      equippedFrame: this.state.equippedFrame || 'default',
      equippedTrail: this.state.equippedTrail || 'default',
      activeTrail: this.rewards.getActiveTrailConfig(this.state),
    };
  }
}
