// Tracks unlockable rewards tied to ranks and connects to live trails & profile frames.

import { REWARDS, REWARDS_BY_ID, TRAIL_OPTIONS, FRAME_OPTIONS } from './ProgressionConfig.js';

export class RewardManager {
  constructor(rewards = REWARDS) {
    this.rewards = rewards;
  }

  syncRankUnlocks(state, unlockedRankObjects = []) {
    if (!Array.isArray(state.unlockedRewards)) {
      state.unlockedRewards = ['outfit_default'];
    }
    const owned = new Set(state.unlockedRewards);
    const newlyUnlocked = [];

    for (const rank of unlockedRankObjects) {
      for (const rewardId of rank.rewardIds || []) {
        if (owned.has(rewardId)) continue;
        owned.add(rewardId);
        const def = REWARDS_BY_ID[rewardId];
        if (def) newlyUnlocked.push(def);
      }
    }

    state.unlockedRewards = [...owned];
    return newlyUnlocked;
  }

  isUnlocked(state, rewardId) {
    if (rewardId === 'default' || rewardId === 'outfit_default') return true;
    return Array.isArray(state.unlockedRewards) && state.unlockedRewards.includes(rewardId);
  }

  equipTrail(state, trailId) {
    if (!this.isUnlocked(state, trailId)) return false;
    state.equippedTrail = trailId;
    return true;
  }

  equipFrame(state, frameId) {
    if (!this.isUnlocked(state, frameId)) return false;
    state.equippedFrame = frameId;
    return true;
  }

  getActiveTrailConfig(state) {
    const id = state.equippedTrail || 'default';
    if (id === 'default' || !this.isUnlocked(state, id)) return null;
    return REWARDS_BY_ID[id] || null;
  }

  getTrailViews(state) {
    return TRAIL_OPTIONS.map((t) => ({
      ...t,
      unlocked: this.isUnlocked(state, t.id),
      equipped: (state.equippedTrail || 'default') === t.id,
    }));
  }

  getFrameViews(state) {
    return FRAME_OPTIONS.map((f) => ({
      ...f,
      unlocked: this.isUnlocked(state, f.id),
      equipped: (state.equippedFrame || 'default') === f.id,
    }));
  }
}
