/**
 * Where a police officer may stand in the road.
 *
 * The block must always be fair: he takes a lane that is empty around him, and
 * at least one lane beside it is clear for the whole stretch, so there is a way
 * past that needs nothing but a lane change.
 */
export const BLOCK = { near: 34, far: 62, clear: 7 };

/**
 * @param {(z0:number, z1:number) => {lane:number}[]} crossings obstacles between two distances
 * @param {number} z runner distance
 * @param {number} lane lane the runner is in; blocked first, or the block is no threat
 * @returns {{lane:number, out:number, z:number}|null} `out` is the clear lane beside him
 */
export function findBlock(crossings, z, lane) {
  for (let at = z + BLOCK.near; at <= z + BLOCK.far; at += 2) {
    const busy = new Set(crossings(at - BLOCK.clear, at + BLOCK.clear).map((c) => c.lane));
    if (busy.has(lane)) continue;
    const sides = lane === 1 ? [0, 2] : [1];
    const out = sides.find((l) => !busy.has(l));
    if (out !== undefined) return { lane, out, z: at };
  }
  return null;
}

/**
 * He stands tall with his arms up (slide between his legs) or crouches to
 * tackle (leapfrog him). Changing lanes always works; the arrow over his head
 * shows the move that pays best.
 */
export const STANCES = ['tall', 'low'];
export const LATE = 13;   // metres: a lane change this close makes him dive for you
export const DIVE = 0.42;   // seconds from his feet to flat on the road

/** Is it time to throw himself at a runner who just left his lane? He leaps early enough to land as they go by. */
export const divesNow = (changedFrom, gap, speed) => changedFrom <= LATE && gap <= DIVE * speed && gap >= 0.1 * speed;

/** What happens when the runner reaches him. Null means they were never near each other. */
export function meetOfficer({ stance, inLane, sliding, y, smashing, flying, safe }) {
  if (flying || y > 3) return null;
  if (!inLane) return 'dodge';
  if (smashing) return 'smash';
  if (stance === 'tall' && sliding) return 'slide';
  if (stance === 'low' && y > 0.7) return 'jump';
  return safe ? 'dodge' : 'caught';
}

export const FALL_TIME = 1.7;
/** The world slows for a moment so the move can be seen. */
export const beatPace = (t) => (t < 0.3 ? 0.34 : Math.min(1, 0.34 + (t - 0.3) * 1.9));

const ease = (t, a, b) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
/**
 * His tumble. `up` is the height of his middle, `pitch` turns him head over heels,
 * `carry` is the share of the runner's speed he is swept along with, `side` metres towards them.
 */
export function officerFall(kind, t) {
  if (kind === 'slide') {   // flipped right over the runner, down on his seat
    const land = ease(t, 0.5, 0.75);
    return { pitch: -2 * Math.PI * ease(t, 0, 0.7), up: 0.8 + 1.5 * Math.sin(Math.PI * Math.min(1, t / 0.72)) - 0.42 * land, carry: 0.92 * (1 - ease(t, 0.35, 1.1)), side: 0, sit: land };
  }
  if (kind === 'jump') return { pitch: 1.5 * ease(t, 0.02, 0.28), up: 0.8 - 0.6 * ease(t, 0.05, 0.3), carry: 0.8 * (1 - ease(t, 0.1, 0.9)), side: 0, sit: 0 };
  // Full stretch towards the lane the runner took, fingertips just short of them, and there he stays
  if (kind === 'late') return { pitch: 1.45 * ease(t, 0.03, DIVE), up: 0.8 + 0.35 * Math.sin(Math.PI * Math.min(1, t / DIVE)) - 0.6 * ease(t, 0.15, DIVE), carry: 0, side: 0.9 * ease(t, 0, DIVE), turn: 1.3 * ease(t, 0, 0.18), sit: 0 };
  // Bowled over: up and away
  return { pitch: -9 * t, up: 0.8 + Math.max(-0.6, 9 * t - 7.5 * t * t), carry: 1.25, side: -3.4 * t, sit: 0 };
}
