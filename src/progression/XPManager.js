// Calculates XP from real gameplay events and prevents duplicate awards.

import { XP_RULES } from './ProgressionConfig.js';

export class XPManager {
  constructor(rules = XP_RULES) {
    this.rules = rules;
  }

  calculateRunBaseXP({ distance = 0, coins = 0, beatRecord = false, specialMissionCompleted = false } = {}) {
    const safeDist = Math.max(0, Math.floor(Number(distance) || 0));
    const safeCoins = Math.max(0, Math.floor(Number(coins) || 0));

    const distanceXP = Math.floor(safeDist / this.rules.distanceBlockMeters) * this.rules.xpPerDistanceBlock;
    const coinXP = Math.floor(safeCoins / this.rules.coinBlockCount) * this.rules.xpPerCoinBlock;
    const recordXP = beatRecord ? this.rules.xpPersonalBest : 0;
    const missionXP = specialMissionCompleted ? this.rules.xpSpecialMission : 0;

    return {
      distanceXP,
      coinXP,
      recordXP,
      missionXP,
      total: distanceXP + coinXP + recordXP + missionXP,
    };
  }

  // Awards XP for a uniquely keyed event exactly once.
  awardOnce(state, eventKey, amount) {
    const amt = Math.max(0, Math.floor(Number(amount) || 0));
    if (!eventKey || amt <= 0) return 0;
    if (state.awardedKeys[eventKey]) return 0;
    state.awardedKeys[eventKey] = true;
    state.totalXP = Math.max(0, Math.floor((state.totalXP || 0) + amt));
    return amt;
  }

  // Awards non-deduplicated additive XP (caller guarantees run uniqueness via runSeq key).
  awardRunBreakdown(state, runId, breakdown) {
    const key = `run:${runId}:base`;
    if (state.awardedKeys[key]) return 0;
    state.awardedKeys[key] = true;
    const amt = Math.max(0, Math.floor(breakdown.total || 0));
    state.totalXP = Math.max(0, Math.floor((state.totalXP || 0) + amt));
    return amt;
  }

  awardMedalTier(state, medalId, tier) {
    return this.awardOnce(state, `medal:${medalId}:${tier}`, this.rules.xpPerMedalTier);
  }

  awardAchievement(state, achievementId, amount) {
    return this.awardOnce(state, `ach:${achievementId}`, amount);
  }

  awardDailyChallenge(state, dateKey, challengeId, amount) {
    return this.awardOnce(state, `daily:${dateKey}:${challengeId}`, amount || this.rules.xpPerDailyChallenge);
  }
}
