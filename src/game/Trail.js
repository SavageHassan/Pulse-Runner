/**
 * Where the runner was at a given distance, for whoever is following.
 * Points are laid well apart, so the place between two of them is worked out:
 * stepping from point to point makes a follower judder.
 * @param {{x:number,z:number,yaw:number,dist:number}[]} trail oldest first
 */
export function trailAt(trail, dist) {
  if (!trail?.length || dist < trail[0].dist) return null;
  let i = trail.length - 1;
  while (trail[i].dist > dist) i--;
  const a = trail[i], b = trail[i + 1];
  if (!b) return a;
  const k = (dist - a.dist) / (b.dist - a.dist), turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + turn * k, dist };
}
