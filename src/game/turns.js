import { SEGMENT_LENGTH as S } from '../core/Config.js';

/**
 * Side roads you can swing onto. The street a run is on always lies along +Z: when the runner turns, the city
 * turns round the corner instead, so nothing that follows the road ever has to know that it bent.
 * Turning keeps the metre count: the side road starts as far from the corner as the road ahead does.
 */
export const CENTRE = 24;      // metres into the junction's segment where the two roads cross
export const RADIUS = 7;
const LATEST = 3.5;            // the sharpest turn, for a swipe made at the last moment

/** Is the segment at `z` a junction? Never near a set piece. */
export function isJunction(z) {
  const n = Math.round(z / S);
  return n === 6 || n === 14 || (n > 19 && [11, 15].includes((n - 19) % 18));
}
/** Which side its road is on: 1 left, -1 right. */
export const sideAt = (z, seed = 0) => (Math.abs(Math.sin((z / S) * 71.3 + (seed % 9973) * 0.61)) * 1000 % 1 < 0.5 ? 1 : -1);

/**
 * What a swipe means `z` metres into the run, for a junction starting at `z0`: the radius to turn with, or 0.
 * It counts from a second before the corner, and the turn itself starts at the kerb.
 */
export function turnRadius(z, z0, speed) {
  const left = z0 + CENTRE - z;
  return left >= LATEST && left - RADIUS <= Math.min(26, Math.max(15, speed)) ? Math.min(RADIUS, left) : 0;
}

/**
 * Place on the road at `z`, `x` metres left of its middle, from the corner of a turn: across, along and which way it runs there.
 * @param {{z:number, r:number, dir:number}} turn corner, radius and side
 */
export function bend(z, x, { z: c, r, dir }) {
  if (z >= c + r) return { x, z: z - c, yaw: 0 };
  if (z <= c - r) return { x: dir * (c - z), z: dir * x, yaw: -dir * Math.PI / 2 };
  const a = (z - c + r) / (2 * r) * Math.PI / 2, out = r - dir * x;
  return { x: dir * (r - out * Math.sin(a)), z: r - out * Math.cos(a), yaw: dir * (a - Math.PI / 2) };
}

/** The city swung round the corner at (cx, cz) so that the side road lies ahead. Moves anything with x and z. */
export function swing(p, cx, cz, dir) {
  const dx = p.x - cx, dz = p.z - cz;
  p.x = cx - dir * dz;
  p.z = cz + dir * dx;
}
