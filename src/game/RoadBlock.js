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
