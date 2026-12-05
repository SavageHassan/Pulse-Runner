/**
 * Single source of truth for 4-heading cardinal direction math, 90-degree turns,
 * segment-local <-> 3D world transforms, and turn-window / dead-end wall rules.
 *
 * Zero Three.js dependencies so all math & invariants run directly in Node unit tests.
 */

export const LANE_WIDTH = 2.30;
export const JUNCTION_LENGTH = 14.0;

/**
 * Three.js right-handed (+Y up), local forward = +Z, local left = +X.
 * Left vector = cross(up, fwd) = (fz, 0, -fx).
 */
export const HEADINGS = [
  { id: 0, name: 'N', fx:  0, fz:  1, lx:  1, lz:  0, yaw: 0 },
  { id: 1, name: 'W', fx:  1, fz:  0, lx:  0, lz: -1, yaw: Math.PI / 2 },
  { id: 2, name: 'S', fx:  0, fz: -1, lx: -1, lz:  0, yaw: Math.PI },
  { id: 3, name: 'E', fx: -1, fz:  0, lx:  0, lz:  1, yaw: -Math.PI / 2 },
];

/** Screen-left turn = +90 deg around +Y. */
export function turnLeft(heading) {
  return ((heading % 4) + 5) % 4;
}

/** Screen-right turn = -90 deg around +Y. */
export function turnRight(heading) {
  return ((heading % 4) + 7) % 4;
}

/** Convert segment-local (s = forward, lateralX = +left / -right) to 3D world (x, z). */
export function localToWorld(originX, originZ, heading, s, lateralX = 0) {
  const h = HEADINGS[((heading % 4) + 4) % 4];
  return {
    x: originX + h.fx * s + h.lx * lateralX,
    z: originZ + h.fz * s + h.lz * lateralX,
  };
}

/** Project 3D world (wx, wz) into segment-local (s, lateralX). */
export function worldToLocal(originX, originZ, heading, wx, wz) {
  const h = HEADINGS[((heading % 4) + 4) % 4];
  const dx = wx - originX;
  const dz = wz - originZ;
  return {
    s: dx * h.fx + dz * h.fz,
    lateralX: dx * h.lx + dz * h.lz,
  };
}

/** Shortest signed angle delta from currentYaw to targetYaw in [-PI, PI]. */
export function shortestAngleDelta(currentYaw, targetYaw) {
  let d = (targetYaw - currentYaw) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Convert lane index (-1 = Right, 0 = Center, +1 = Left) to lateralX (+left / -right). */
export function laneToLateralX(lane, laneWidth = LANE_WIDTH) {
  return lane * laneWidth;
}

/** Compute exact seamless world origin and heading for an exit leaving a junction of length J. */
export function computeExitOrigin(junc, dir) {
  const J = junc.length ?? JUNCTION_LENGTH;
  const half = J * 0.5;
  if (dir === 'straight') {
    const pos = localToWorld(junc.originX, junc.originZ, junc.heading, J, 0);
    return { originX: pos.x, originZ: pos.z, heading: junc.heading };
  }
  if (dir === 'left') {
    const pos = localToWorld(junc.originX, junc.originZ, junc.heading, half, +half);
    return { originX: pos.x, originZ: pos.z, heading: turnLeft(junc.heading) };
  }
  if (dir === 'right') {
    const pos = localToWorld(junc.originX, junc.originZ, junc.heading, half, -half);
    return { originX: pos.x, originZ: pos.z, heading: turnRight(junc.heading) };
  }
  throw new Error(`Unknown exit direction: ${dir}`);
}

/** Default turn window parameters for a junction of length J. */
export function makeTurnWindow(length = JUNCTION_LENGTH) {
  const centerS = length * 0.5;
  return {
    centerS,
    earlyS: centerS - 7.5,
    lateS: centerS + 3.2,
    wallS: centerS + 3.6,
  };
}

/**
 * Pure turn & dead-end wall evaluation helper used by both Runner and unit tests.
 *
 * State shape:
 *  { currentSegment, s, lane, lateralX, heading, bufferedTurn, alive, crashKind,
 *    power: { jetpack, shield, rickshaw, boost } }
 */
export function commitTurnOnState(state, junction, dir, laneWidth = LANE_WIDTH) {
  const nextSeg = junction.exits?.[dir];
  if (!nextSeg) return false;
  const cur = state.currentSegment;
  const wp = localToWorld(cur.originX, cur.originZ, cur.heading, state.s, state.lateralX);
  const loc = worldToLocal(nextSeg.originX, nextSeg.originZ, nextSeg.heading, wp.x, wp.z);
  const newS = Math.max(0, loc.s);
  const lane = Math.max(-1, Math.min(1, Math.round(loc.lateralX / laneWidth)));
  state.currentSegment = nextSeg;
  state.s = newS;
  state.heading = nextSeg.heading;
  state.lane = lane;
  state.lateralX = loc.lateralX;
  state.bufferedTurn = null;
  return true;
}

export function distanceToUpcomingJunction(currentSegment, s) {
  if (!currentSegment) return { junction: null, dist: Infinity };
  if (currentSegment.type !== 'STRAIGHT') {
    const tw = currentSegment.turnWindow || makeTurnWindow(currentSegment.length);
    return { junction: currentSegment, dist: tw.centerS - s };
  }
  const next = currentSegment.exits?.straight;
  if (next && next.type !== 'STRAIGHT') {
    const tw = next.turnWindow || makeTurnWindow(next.length);
    return { junction: next, dist: (currentSegment.length - s) + tw.centerS };
  }
  return { junction: null, dist: Infinity };
}

/**
 * Resolve a Left/Right swipe input: commits a 90° turn if inside the turn window,
 * buffers the turn if approaching within 14m, or performs a standard lane shift.
 */
export function handleLateralInput(state, dir, nowSec, laneWidth = LANE_WIDTH) {
  const { junction, dist } = distanceToUpcomingJunction(state.currentSegment, state.s);
  if (junction && dist <= 7.5 && dist >= -3.2) {
    if (junction.exits?.[dir]) {
      commitTurnOnState(state, junction, dir, laneWidth);
      return { action: 'turn', dir, junction };
    }
    return { action: 'blocked_turn', dir, junction };
  }
  if (junction && dist > 7.5 && dist <= 14.0 && junction.exits?.[dir]) {
    state.bufferedTurn = { dir, expiresAt: nowSec + 0.38, junction };
    return { action: 'buffered_turn', dir, junction };
  }
  const delta = dir === 'left' ? 1 : -1;
  state.lane = Math.max(-1, Math.min(1, state.lane + delta));
  return { action: 'lane', lane: state.lane };
}

/**
 * Advance state forward by ds and resolve buffered turns, segment handoffs,
 * and dead-end wall impacts (including Jetpack & Shield auto-turn safety).
 */
export function stepSegmentMotion(state, ds, nowSec, laneWidth = LANE_WIDTH) {
  state.s += ds;

  // 1. Fire buffered turn as soon as we enter the active window (dist <= 7.5m)
  if (state.bufferedTurn && nowSec <= state.bufferedTurn.expiresAt) {
    const { junction, dist } = distanceToUpcomingJunction(state.currentSegment, state.s);
    if (junction && dist <= 7.5 && dist >= -3.2 && junction.exits?.[state.bufferedTurn.dir]) {
      const dir = state.bufferedTurn.dir;
      commitTurnOnState(state, junction, dir, laneWidth);
      return { event: 'turn', dir, junction };
    }
  } else if (state.bufferedTurn && nowSec > state.bufferedTurn.expiresAt) {
    state.bufferedTurn = null;
  }

  // 2. Auto-transition onto next straight segment when passing end of a STRAIGHT segment
  while (state.currentSegment?.type === 'STRAIGHT' && state.s >= state.currentSegment.length) {
    const next = state.currentSegment.exits?.straight;
    if (!next) break;
    state.s -= state.currentSegment.length;
    state.currentSegment = next;
    state.heading = next.heading;
  }

  // 3. Inside a junction: check Jetpack auto-turn, straight exit handoff, or dead-end wall impact
  const seg = state.currentSegment;
  if (seg && seg.type !== 'STRAIGHT') {
    const tw = seg.turnWindow || makeTurnWindow(seg.length);
    const hasStraight = !!seg.exits?.straight;
    const firstOpen = seg.exits?.left ? 'left' : (seg.exits?.right ? 'right' : null);

    // Jetpack auto-turns gracefully at centerS if straight is closed
    if (!hasStraight && state.power?.jetpack && state.s >= tw.centerS && firstOpen) {
      commitTurnOnState(state, seg, firstOpen, laneWidth);
      return { event: 'auto_turn', reason: 'jetpack', dir: firstOpen, junction: seg };
    }

    // Dead-end wall check
    if (!hasStraight && state.s >= tw.wallS) {
      if (state.power?.shield || state.power?.rickshaw || state.power?.boost) {
        const pick = (state.lane >= 0 && seg.exits?.left) ? 'left'
          : (state.lane < 0 && seg.exits?.right) ? 'right'
          : firstOpen;
        if (state.power.shield && !state.power.rickshaw && !state.power.boost) {
          state.power.shield = Math.max(0, (typeof state.power.shield === 'number' ? state.power.shield - 1 : 0));
        }
        if (pick) {
          commitTurnOnState(state, seg, pick, laneWidth);
          return { event: 'auto_turn', reason: 'shield', dir: pick, junction: seg };
        }
      }
      state.s = tw.wallS;
      state.alive = false;
      state.crashKind = 'WALL_IMPACT';
      return { event: 'crash', kind: 'WALL_IMPACT', junction: seg };
    }

    // Open straight exit handoff (e.g., CROSS_CHOWK)
    if (hasStraight && state.s >= seg.length) {
      state.s -= seg.length;
      state.currentSegment = seg.exits.straight;
      state.heading = state.currentSegment.heading;
      return { event: 'straight_exit', junction: seg };
    }
  }
  return { event: 'none' };
}
