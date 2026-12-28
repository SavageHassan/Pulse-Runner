import { ROW_SPACING, SEGMENT_LENGTH as S } from '../core/Config.js';

/**
 * The big moments of a run, placed by distance alone: a Basant sky, Chacha on his
 * CG 125, and a stretch over the rooftops, over and over. Pure numbers, so the street
 * generator, the runner's physics and the drawing all agree without talking to each other.
 */
export const FIRST = 19 * S, EVERY = 18 * S;
export const KINDS = ['basant', 'chase', 'roofs'];
const LENGTH = { basant: 9 * S, chase: 10 * S, roofs: 9 * S };

/** The set piece under way at `z` metres, or null. */
export function pieceAt(z) {
  if (!(z >= FIRST)) return null;
  const n = Math.floor((z - FIRST) / EVERY), kind = KINDS[n % 3], start = FIRST + n * EVERY, end = start + LENGTH[kind];
  return z < end ? { n, kind, start, end } : null;
}

export const ROOF = 4.6, RAMP = 24;
/** Height of the ground: the road, or the rooftops above it. */
export function deckAt(z) {
  const p = pieceAt(z);
  if (p?.kind !== 'roofs') return 0;
  return ROOF * Math.min(1, (z - p.start) / RAMP, (p.end - z) / RAMP);
}

const T = (id, rows) => ({ id, beats: [], bands: [], rows, weight: 1, teaches: [], reward: 1 });
const OPEN = ['...', '...', '...', '...', '...', '...', '...', '...'];
/** What stands on the road during each one. `plain` opens and closes it. */
const ROWS = {
  basant: { plain: T('basant-open', OPEN), mid: [T('basant-hop', ['...', '...', '...', '_..', '...', '...', '...', '...']), T('basant-duck', ['...', '...', '..=', '...', '...', '...', '_..', '...'])] },
  chase: { plain: T('chase-open', OPEN), mid: [T('chase-road', OPEN)] },
  roofs: { plain: T('roof-ramp', OPEN), mid: [
    T('roof-leap', ['...', '...', '...', '~~~', '...', '...', '...', '...']),
    T('roof-washing', ['...', '...', '=.=', '...', '...', '_..', '...', '...']),
    T('roof-cots', ['...', '...', '_.=', '...', '...', '.__', '...', '...']),
    T('roof-late-leap', ['...', '...', '._.', '...', '...', '~~~', '...', '...'])] }
};
/** Street patterns for the 48 m that start at `z`, or null for an ordinary street. */
export function pieceRows(z) {
  const p = pieceAt(z);
  if (!p) return null;
  const r = ROWS[p.kind];
  return z < p.start + S || z >= p.end - S ? [r.plain] : r.mid;
}

/** Lanes Chacha throws at: yours first, a second one later on, never all three. */
export function throwLanes(count, lane, rnd = Math.random) {
  const other = [0, 1, 2].filter((l) => l !== lane);
  return count >= 4 && rnd() < 0.55 ? [lane, other[Math.floor(rnd() * 2)]] : [lane];
}

/** Kites to cut in a Basant: one every 15 m, in a lane that never needs two moves at once. */
export function rivalKites(piece) {
  const out = [];
  let lane = 1;
  for (let i = 0, z = piece.start + 45; z < piece.end - 20; i++, z += 15) {
    const roll = Math.abs(Math.sin((piece.n + 1) * 91.7 + i * 12.9)) * 10 % 1;
    if (roll > 0.35) lane = lane === 1 ? (roll > 0.68 ? 2 : 0) : 1;
    out.push({ z, lane });
  }
  return out;
}

/** How wet and how hazy the air is, 0 to 1 each. The first stretch and every Basant are clear. */
export function weatherAt(z, seed = 0) {
  const n = Math.floor(z / 640);
  if (n < 1 || pieceAt(z)?.kind === 'basant') return { rain: 0, smog: 0 };
  const roll = Math.abs(Math.sin(n * 47.3 + (seed % 9973) * 0.77)) * 100 % 1;
  return { rain: roll < 0.32 ? 1 : 0, smog: roll >= 0.32 && roll < 0.55 ? 1 : 0 };
}

const DISTRICTS = ['market', 'flooded', 'viaduct', 'seawall', 'surge'];
export const DISTRICT = 6 * S;
/** The part of Lahore at `z`: the one picked on the map first, then another every 288 m, never the same twice running. */
export function districtAt(z, seed = 0, first = 'market') {
  let at = first;
  for (let n = 1; n <= Math.floor(z / DISTRICT); n++) {
    const others = DISTRICTS.filter((d) => d !== at);
    at = others[Math.floor((Math.abs(Math.sin(n * 63.7 + (seed % 9973) * 0.53)) * 1000 % 1) * 4)];
  }
  return at;
}

/** Where a gap is cut in the roofs, metres from the start of a segment. */
export const gapRows = (rows) => rows.flatMap((r, i) => (r === '~~~' ? [i * ROW_SPACING + ROW_SPACING / 2] : []));

/** The UTC day, and the street everyone gets on it. */
export const dayNo = (now = Date.now()) => Math.floor(now / 86400000);
export const daySeed = (day = dayNo()) => Math.imul(day ^ 0x5bd1e995, 0x9e3779b1) >>> 0;
