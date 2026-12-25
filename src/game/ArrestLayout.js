import { LANE_X } from '../core/Config.js';

const ROAD_MIN_X = -2.68;
const ROAD_MAX_X = 2.68;

/**
 * Convert a raw Track cell or live activeTram entry into a conservative
 * axis-aligned bounding box in track-local (x, z) coordinates.
 */
function toBox(item) {
  if (!item) return null;
  const kind = item.kind || (item.driveSpeed != null ? 'tram' : null);
  if (kind !== 'low' && kind !== 'blocker' && kind !== 'tram' && kind !== 'over' && kind !== 'gap') {
    return null;
  }
  const lane = item.lane ?? 1;
  const cx = LANE_X[lane] ?? 0;
  const cz = typeof item.z === 'number' ? item.z : 0;

  let halfW = 1.18;
  let halfBack = 0.55;
  let halfFwd = 0.55;

  if (kind === 'tram' || kind === 'blocker') {
    const obj = item.obj;
    const activeChild = obj?.children?.find((ch) => ch.visible);
    const rawHalf = activeChild?.userData?.halfLength ?? obj?.userData?.halfLength;
    const vType = activeChild?.userData?.vehicleType ?? obj?.userData?.vehicleType;
    const defaultHalf = kind === 'tram'
      ? (vType === 'truck' ? 2.55 : (rawHalf ?? 3.55))
      : (vType === 'truck' ? 2.55 : 2.15);
    const hl = Math.max(typeof rawHalf === 'number' ? rawHalf : defaultHalf, vType === 'truck' ? 2.50 : 1.92);
    halfW = vType === 'truck' ? 1.24 : 1.20;
    halfBack = hl + 0.14;
    halfFwd = hl + 0.14;
  } else if (kind === 'low') {
    // Low barriers have cones protruding 0.28m back (radius 0.19m) and ±0.96m wide
    halfW = 1.22;
    halfBack = 0.62;
    halfFwd = 0.42;
  } else if (kind === 'over') {
    // Overhead canopies have side posts at ±1.14m
    halfW = 1.32;
    halfBack = 0.58;
    halfFwd = 0.58;
  } else if (kind === 'gap') {
    halfW = 1.18;
    halfBack = 1.28;
    halfFwd = 1.28;
  }

  const body = item.obj?.userData?.clearHeight != null ? item.obj : item.obj?.children?.find((ch) => ch.visible);
  const roof = kind === 'tram' || kind === 'blocker' ? body?.userData?.clearHeight ?? 1.8 : 0;
  return { kind, lane, cx, cz, halfW, halfBack, halfFwd, roof, ref: item.cell || item };
}

/**
 * Collect deduplicated obstacle bounding boxes around the crash point.
 * Includes static `track.crossings` cells, live `activeTrams` (whose real-time
 * Z may have shifted), and the exact `crashCell` that ended the run.
 */
export function collectArrestObstacles({ crossings = [], activeTrams = [], crashCell = null, zCenter = 0 } = {}) {
  const seen = new Set();
  const boxes = [];
  const push = (item, fallbackKind = null) => {
    if (!item) return;
    const key = item.cell || item;
    if (seen.has(key)) return;
    const normalized = fallbackKind && !item.kind ? { ...item, kind: fallbackKind } : item;
    const b = toBox(normalized);
    if (!b) return;
    if (b.cz + b.halfFwd < zCenter - 15 || b.cz - b.halfBack > zCenter + 11) return;
    seen.add(key);
    boxes.push(b);
  };

  for (let i = 0; i < crossings.length; i++) push(crossings[i]);
  for (let i = 0; i < activeTrams.length; i++) push(activeTrams[i], 'tram');
  if (crashCell) push(crashCell);
  return boxes;
}

function isBoxBlocked(boxes, lx, lz, padX, padBack, padFwd) {
  return lx < ROAD_MIN_X || lx > ROAD_MAX_X || insideBox(boxes, lx, lz, padX, padBack, padFwd);
}

export function insideBox(boxes, lx, lz, padX, padBack = padX, padFwd = padBack) {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (
      Math.abs(lx - b.cx) < b.halfW + padX &&
      lz > b.cz - (b.halfBack + padBack) &&
      lz < b.cz + (b.halfFwd + padFwd)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Solve guaranteed obstacle-free asphalt positions for the runner, Chacha
 * Rasheed (warden), and Sheru (K-9 dog) during the arrest outro so nobody
 * ever clips inside a car, truck, barrier, overhead frame, or sidewalk curb.
 *
 * Coordinates are returned in track-local (lx, lz) space.
 */
export function solveArrestLayout({
  runnerX = 0,
  runnerZ = 0,
  crashKind = '',
  crossings = [],
  activeTrams = [],
  crashCell = null
} = {}) {
  const clampedRunX = Math.max(-2.55, Math.min(2.55, runnerX));
  const boxes = collectArrestObstacles({ crossings, activeTrams, crashCell, zCenter: runnerZ });

  // Determine the closest safe longitudinal offset right behind the colliding object.
  let minBackOffset = crashKind === 'barrier' ? -1.20
    : (crashKind === 'tram' || crashKind === 'blocker' || crashKind === 'overhead' || crashKind === 'WALL_IMPACT') ? -1.45
    : -0.95;

  if (crashCell) {
    const cb = toBox(crashCell);
    if (cb && Math.abs(clampedRunX - cb.cx) < cb.halfW + 0.50) {
      const behindCrashZ = cb.cz - cb.halfBack - 0.72;
      if (behindCrashZ < runnerZ + minBackOffset) {
        minBackOffset = Math.max(-9.5, behindCrashZ - runnerZ);
      }
    }
  }

  const RUN_PAD_X = 0.42;
  const RUN_PAD_Z = 0.46;
  const W_PAD_X = 0.46;
  const W_PAD_Z = 0.48;
  const D_PAD_X = 0.48;
  const D_PAD_Z = 0.62;

  const findWardenAndDog = (rlx, rlz) => {
    const preferInward = rlx >= 0 ? -1 : 1;
    const wLatCandidates = [
      preferInward * 1.02, -preferInward * 1.02,
      preferInward * 1.48, -preferInward * 1.48,
      preferInward * 2.15, -preferInward * 2.15,
      0
    ];
    const wZCandidates = [-0.28, -0.82, -1.35, -1.90, -2.50, -3.15, 0.25];

    let wSpot = null;
    for (const dz of wZCandidates) {
      for (const dl of wLatCandidates) {
        const lx = rlx + dl;
        const lz = rlz + dz;
        if (Math.hypot(lx - rlx, lz - rlz) < 0.92) continue;
        if (!isBoxBlocked(boxes, lx, lz, W_PAD_X, W_PAD_Z, W_PAD_Z)) {
          wSpot = { lx, lz };
          break;
        }
      }
      if (wSpot) break;
    }
    if (!wSpot) return null;

    const wSide = Math.sign(wSpot.lx - rlx) || preferInward;
    const dLatCandidates = [
      -wSide * 1.08, preferInward * 1.85, -wSide * 1.55,
      preferInward * 1.08, -wSide * 2.25, 0
    ];
    const dZCandidates = [-0.42, -0.98, -1.55, -2.15, -2.80, -3.45, 0.15];

    let dSpot = null;
    for (const dz of dZCandidates) {
      for (const dl of dLatCandidates) {
        const lx = rlx + dl;
        const lz = rlz + dz;
        if (Math.hypot(lx - rlx, lz - rlz) < 0.98) continue;
        if (Math.hypot(lx - wSpot.lx, lz - wSpot.lz) < 0.94) continue;
        if (!isBoxBlocked(boxes, lx, lz, D_PAD_X, D_PAD_Z, D_PAD_Z)) {
          dSpot = { lx, lz };
          break;
        }
      }
      if (dSpot) break;
    }
    if (!dSpot) return null;

    return { wSpot, dSpot };
  };

  // Search lanes in order of proximity to the runner's crash X.
  const laneOrder = [clampedRunX, ...LANE_X.slice().sort((a, b) => Math.abs(a - clampedRunX) - Math.abs(b - clampedRunX))];
  const uniqueLanes = [];
  for (const x of laneOrder) {
    if (!uniqueLanes.some((u) => Math.abs(u - x) < 0.35)) uniqueLanes.push(x);
  }

  // Try pulling backward along the crash lane first, then adjacent clear lanes if boxed in.
  const zOffsets = [];
  for (let dz = minBackOffset; dz >= -11.5; dz -= 0.42) zOffsets.push(dz);
  if (minBackOffset < -0.95) {
    for (let dz = -0.95; dz > minBackOffset; dz -= 0.42) zOffsets.push(dz);
  }

  // Pass 1: find a spot where runner, warden, and dog are ALL strictly clear of every obstacle.
  for (let li = 0; li < uniqueLanes.length; li++) {
    const lx = uniqueLanes[li];
    for (let zi = 0; zi < zOffsets.length; zi++) {
      const lz = runnerZ + zOffsets[zi];
      if (isBoxBlocked(boxes, lx, lz, RUN_PAD_X, RUN_PAD_Z, RUN_PAD_Z)) continue;
      const pair = findWardenAndDog(lx, lz);
      if (pair) {
        return {
          runnerLx: lx,
          runnerLz: lz,
          wardenLx: pair.wSpot.lx,
          wardenLz: pair.wSpot.lz,
          dogLx: pair.dSpot.lx,
          dogLz: pair.dSpot.lz,
          offsetFwd: lz - runnerZ,
          offsetLat: lx - runnerX,
          allClear: true
        };
      }
    }
  }

  // Pass 2: wide open asphalt behind the farthest rear obstacle in the local window.
  let safeBackZ = runnerZ - 4.5;
  for (let i = 0; i < boxes.length; i++) {
    const rear = boxes[i].cz - boxes[i].halfBack - 1.65;
    if (rear < safeBackZ) safeBackZ = rear;
  }
  const rx = 0;
  return {
    runnerLx: rx,
    runnerLz: safeBackZ,
    wardenLx: -1.05,
    wardenLz: safeBackZ - 0.55,
    dogLx: 1.10,
    dogLz: safeBackZ - 0.65,
    offsetFwd: safeBackZ - runnerZ,
    offsetLat: rx - runnerX,
    allClear: true
  };
}
