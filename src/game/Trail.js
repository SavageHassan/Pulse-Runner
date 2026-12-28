/**
 * Where the runner was at a given distance, for whoever is following.
 * Points are laid well apart, so the place between two of them is worked out:
 * stepping from point to point makes a follower judder.
 * @param {{x:number,z:number,yaw:number,lane:number,dist:number,y?:number}[]} trail oldest first
 */
export function trailAt(trail, dist) {
  if (!trail?.length || dist < trail[0].dist) return null;
  let i = trail.length - 1;
  while (trail[i].dist > dist) i--;
  const a = trail[i], b = trail[i + 1];
  if (!b) return a;
  const k = (dist - a.dist) / (b.dist - a.dist), turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + turn * k, lane: a.lane + (b.lane - a.lane) * k, y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * k, dist };
}

/** The same path with the corners off: a quick lane change is the runner's own, the heavier ones swing across after them. */
export function easyAt(trail, dist) {
  const at = trailAt(trail, dist);
  if (!at) return null;
  const a = trailAt(trail, dist - 1.6) || at, b = trailAt(trail, dist + 1.6);
  return { ...at, x: (a.x + at.x + b.x) / 3, lane: (a.lane + at.lane + b.lane) / 3 };
}

const EASE = 3;   // metres before and after a thing in which a follower makes room for it

/**
 * What a follower does about the things on the road, going by how the runner got past them: tucks in on the side
 * the runner took, goes over the car they jumped, ducks under the sign they slid under.
 * All in metres across and along the street.
 * @param {object[]} boxes from collectArrestObstacles
 * @param {(z: number) => number|null} ran where across the street the runner was, null if not there yet
 * @returns {{x: number, up: number, duck: number}}
 */
export function passBy(boxes, ran, z, x) {
  let up = 0, duck = 0;
  for (const b of boxes) {
    const rear = b.cz - b.halfBack, far = b.cz + b.halfFwd, d = Math.max(rear - z, z - far, 0);
    if (b.kind === 'gap' || d >= EASE) continue;
    const u = 1 - d / EASE, k = u * u * (3 - 2 * u), was = [rear, b.cz, far].map(ran).filter((v) => v != null);
    if (!was.length) continue;
    const out = was.find((v) => Math.abs(v - b.cx) > b.halfW - 0.15);
    if (out == null) {
      if (b.kind === 'over') {
        duck = Math.max(duck, k);
        x += (Math.max(b.cx - 0.7, Math.min(b.cx + 0.7, x)) - x) * k;   // between its posts
      } else if (b.kind === 'low') up = Math.max(up, 0.6 * k);
      else if (b.roof < 2.4) up = Math.max(up, b.roof * Math.min(1, k * 1.6));
      continue;
    }
    const side = Math.sign(out - b.cx), edge = b.cx + side * (b.halfW + 0.2);
    if ((edge - x) * side > 0) x += (edge - x) * k;
  }
  return { x, up, duck };
}
