/** Rows over which cars in all three lanes read as one wall: about 18 m. */
const WALL = 3;
const isCar = (c) => c === 'T' || c === '#';

/** The rows a car can be seen in: a parked one stays put, a driven one starts ahead of its row and rolls past it (see Track._spawn). */
function reach(rows, r, l) {
  if (rows[r][l] === '#') return [r, r];
  let free = 0;
  while (free < 3 && r + free + 1 < rows.length && '.*'.includes(rows[r + free + 1][l])) free++;
  return [r - 1.2, r + [0.45, 1.15, 2, 2.75][free]];
}

/** Three cars, one per lane, that can stand close enough together to fill the road; or null. */
export function findCarWall(rows) {
  const lanes = [[], [], []];
  rows.forEach((row, r) => { for (let l = 0; l < 3; l++) if (isCar(row[l])) lanes[l].push({ r, l, at: reach(rows, r, l) }); });
  for (const a of lanes[0]) for (const b of lanes[1]) for (const c of lanes[2]) {
    const cars = [a, b, c];
    if (Math.max(...cars.map((k) => k.at[0])) - Math.min(...cars.map((k) => k.at[1])) < WALL) return cars;
  }
  return null;
}

/** `rows` with a car taken out of every wall, counting the street just before it. Half the time a hurdle or a sign takes its place. */
export function clearCarWalls(rows, prev, rng) {
  // A car's reach never looks past its own segment, so the street before is closed off with a row of its own
  const from = prev ? prev.length : 0;
  let all = [...(prev || []), ...rows];
  for (let wall; (wall = findCarWall(all));) {
    const ours = wall.filter((k) => k.r >= from);
    if (!ours.length) break;
    const { r, l } = ours[Math.floor(rng.next() * ours.length)];
    const put = rng.chance(0.5) ? (rng.chance(0.5) ? '_' : '=') : '.';
    all[r] = all[r].slice(0, l) + put + all[r].slice(l + 1);
  }
  return all.slice(from);
}
