/** How each of them likes to stand. Hands are in metres from the feet: x to their left, y up, z forward. */
const hip = (s) => ({ at: [s * 0.21, 0.97, 0.05], k: 1 });
export const STANCE = {
  // Kite resting on his shoulder side, two fingers to the cap: ready when you are
  'harbor-standard': { yaw: -0.22, x: -0.1, kiteHand: 1, pose: { L: { at: [0.46, 1.02, 0.20], k: 1 }, R: { at: [-0.19, 1.45, 0.17], k: 1 }, chest: [-0.05, 0.10, -0.06], head: [-0.03, -0.04, 0.10], legL: [-0.10, 0.06, 0.16], legR: [0.03, 0, -0.12] } },
  'tram-works': { yaw: -0.30, pose: { L: hip(1), R: hip(-1), chest: [0, 0.12, -0.05], head: [-0.03, 0.1, 0.10], legR: [-0.18, 0.26, -0.10] } },
  seaglass: { yaw: 0.22, pose: { L: { at: [-0.10, 1.14, 0.23], k: 1 }, R: { at: [0.13, 1.19, 0.19], k: 1 }, chest: [-0.06, 0, 0], head: [-0.05, -0.1, 0.05], legL: [0, 0, 0.12], legR: [0, 0, -0.12] } },
  'basant-queen': { yaw: -0.25, pose: { R: { at: [-0.34, 1.78, 0.10], k: 1 }, L: hip(1), chest: [-0.04, 0.05, 0.07], head: [-0.08, 0, -0.08], legL: [-0.14, 0.22, 0.04] } },
  'neon-amina': { yaw: 0.35, pose: { R: { at: [-0.20, 1.50, 0.24], k: 1 }, L: { at: [0.42, 0.98, 0.06], k: 1 }, chest: [0.02, -0.12, -0.08], head: [0, 0.06, 0.14], legR: [-0.10, 0.18, -0.16], legL: [0.05, 0, 0.10] } },
  'noor-mughal': { yaw: -0.28, pose: { L: { at: [-0.02, 1.05, 0.24], k: 1 }, R: { at: [0.03, 1.02, 0.24], k: 1 }, chest: [-0.05, 0.1, 0], head: [-0.06, 0.1, 0] } },
  'cyber-bot': { yaw: 0.30, pose: { L: { at: [0.34, 0.86, 0.10], k: 1 }, R: { at: [-0.34, 0.86, 0.10], k: 1 }, chest: [-0.05, 0, 0], legL: [0, 0, 0.16], legR: [0, 0, -0.16] } },
  'trex-mascot': { yaw: 0.62, scale: 0.72, x: -0.1 },
  'cricket-star': { yaw: -0.26, pose: { R: { at: [-0.30, 1.86, 0.08], k: 1 }, L: hip(1), chest: [-0.06, 0, 0.06], head: [-0.10, 0, 0], legL: [0, 0, 0.12], legR: [0, 0, -0.10] } },
  'sufi-dervish': { yaw: 0.25, pose: { R: { at: [-0.42, 1.62, 0.10], k: 1 }, L: { at: [0.46, 1.02, 0.12], k: 1 }, chest: [0, 0, -0.08], head: [-0.05, 0, 0.16] } },
  'ustad-ji': { yaw: -0.30, pose: { L: hip(1), R: { at: [-0.10, 1.44, 0.22], k: 1 }, chest: [0, 0.08, 0], head: [0.05, 0, -0.06], legR: [-0.10, 0.14, -0.08] } },
  'inspector-chacha': { yaw: 0.25, pose: { R: { at: [-0.13, 1.63, 0.15], k: 1 }, L: { at: [0.24, 0.88, 0.02], k: 1 }, chest: [-0.06, 0, 0] } },
  'storm-courier': { yaw: -0.35, pose: { L: { at: [0.20, 1.16, 0.34], k: 1 }, R: { at: [-0.32, 0.95, 0.02], k: 1 }, chest: [0.08, 0.18, 0], head: [-0.04, -0.12, 0], crouch: 0.16, legL: [-0.16, 0.10, 0.12], legR: [0.12, 0.04, -0.14] } },
  terracotta: { yaw: 0.32, pose: { L: { at: [0.32, 1.80, 0.08], k: 1 }, R: hip(-1), chest: [-0.05, 0, -0.07], head: [-0.05, 0, 0.10], legR: [-0.16, 0.24, -0.08] } }
};

/** The same stance, alive: breathing, weight shifting, a look around now and then. */
export function livingPose(id, t) {
  const pose = STANCE[id]?.pose;
  if (!pose) return null;
  const add = (v = [0, 0, 0], x, y, z) => [v[0] + x, v[1] + y, v[2] + z];
  const breath = Math.sin(t * 1.9), sway = Math.sin(t * 0.7), look = Math.sin(t * 0.45) ** 3;
  const hand = (h, k) => h && { ...h, at: add(h.at, sway * 0.012 * k, breath * 0.010 * k, 0) };
  return { ...pose, L: hand(pose.L, 1), R: hand(pose.R, 1),
    chest: add(pose.chest, breath * 0.018, sway * 0.03, sway * 0.02), head: add(pose.head, breath * -0.012, look * 0.28, sway * -0.03) };
}
