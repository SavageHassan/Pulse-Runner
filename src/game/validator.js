import { CONFIG, ROW_SPACING } from '../core/Config.js';
import { cellRequirement } from './segments.js';

/**
 * Pattern safety validator.
 *
 * The generator never trusts authored data or its own stitching: every segment
 * (and every seam between two segments) is simulated before it is spawned. The
 * simulation is a forward reachability search over obstacle rows using the real
 * movement constants, so "solvable" means solvable with the player's actual
 * jump arc, slide duration and lane-change time — not by eyeball.
 *
 * It is deliberately conservative (row granularity, no mid-air slide cancels),
 * so anything it accepts has margin, and anything it rejects falls back to the
 * known-safe template instead of reaching the player.
 */

export function movementBudget(speed) {
  const m = CONFIG.move;
  const tAir = (2 * m.jumpVelocity) / Math.abs(m.gravity);
  const rowDt = ROW_SPACING / Math.max(1, speed);
  return {
    rowDt,
    airRows: Math.max(1, Math.floor((tAir * speed) / ROW_SPACING)),
    slideRows: Math.max(1, Math.floor((m.slideTime * speed) / ROW_SPACING)),
    maxLaneDelta: Math.min(2, Math.max(1, Math.floor(rowDt / m.laneChangeTime)))
  };
}

/** Rows: array of 3-char strings. Returns { ok, reason, path } */
export function solveRows(rows, speed, startLane = 1) {
  const b = movementBudget(speed);
  // state key: lane | mode | ticks   (mode 0=ground 1=air 2=slide)
  let states = new Map();
  states.set(`${startLane}|0|0`, { lane: startLane, mode: 0, ticks: 0, path: [] });

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (typeof row !== 'string' || row.length !== 3) return { ok: false, reason: `row ${r} malformed` };
    const next = new Map();
    for (const st of states.values()) {
      for (let d = -b.maxLaneDelta; d <= b.maxLaneDelta; d++) {
        const lane = st.lane + d;
        if (lane < 0 || lane > 2) continue;
        const need = cellRequirement(row[lane]);
        if (need === 'blocked') continue;

        const options = [];
        if (need === 'free') {
          // carry current mode through
          options.push({ mode: st.mode, ticks: st.ticks, act: null });
          if (st.mode === 0) {
            options.push({ mode: 1, ticks: b.airRows - 1, act: 'jump' });   // may also jump early
          }
        } else if (need === 'air') {
          if (st.mode === 1 && st.ticks > 0) options.push({ mode: 1, ticks: st.ticks, act: null });
          else if (st.mode === 0) options.push({ mode: 1, ticks: b.airRows - 1, act: 'jump' });
        } else if (need === 'slide') {
          if (st.mode === 2 && st.ticks > 0) options.push({ mode: 2, ticks: st.ticks, act: null });
          else if (st.mode === 0) options.push({ mode: 2, ticks: b.slideRows - 1, act: 'slide' });
        }
        for (const o of options) {
          // advance one row: airborne/sliding timers tick down, then settle
          let mode = o.mode, ticks = o.ticks - (o.mode === 0 ? 0 : 1);
          if (mode !== 0 && ticks < 0) { mode = 0; ticks = 0; }
          const key = `${lane}|${mode}|${Math.max(0, ticks)}`;
          if (!next.has(key)) {
            next.set(key, { lane, mode, ticks: Math.max(0, ticks), path: st.path.concat([{ r, lane, act: o.act }]) });
          }
        }
      }
    }
    if (next.size === 0) return { ok: false, reason: `row ${r} unreachable at speed ${speed.toFixed(1)}` };
    states = next;
  }
  const any = states.values().next().value;
  return { ok: true, path: any.path, endLanes: [...new Set([...states.values()].map((s) => s.lane))] };
}

/** Rows 0 and 1 must offer a lane that needs no action at all. */
export function hasSafeEntry(rows) {
  for (let r = 0; r < Math.min(2, rows.length); r++) {
    let free = 0;
    for (let l = 0; l < 3; l++) if (cellRequirement(rows[r][l]) === 'free') free++;
    if (free === 0) return false;
  }
  return true;
}

export const SPEED_PROBES = [CONFIG.run.startSpeed, 20, 25, CONFIG.run.maxSpeed];

/**
 * Validate one template in isolation across the speed range it can appear at.
 * `speeds` lets callers probe the exact speed a segment will actually spawn at.
 */
export function validateTemplate(tpl, speeds = SPEED_PROBES) {
  if (!tpl || !Array.isArray(tpl.rows) || tpl.rows.length === 0) {
    return { ok: false, reason: 'template has no rows' };
  }
  if (!hasSafeEntry(tpl.rows)) return { ok: false, reason: 'no action-free lane in the first two rows' };
  for (const s of speeds) {
    const res = solveRows(tpl.rows, s, 1);
    if (!res.ok) return { ok: false, reason: `${tpl.id}: ${res.reason}` };
    // also require solvability from the outer lanes, since the player may enter
    // a segment from any lane
    for (const lane of [0, 2]) {
      const r2 = solveRows(tpl.rows, s, lane);
      if (!r2.ok) return { ok: false, reason: `${tpl.id}: from lane ${lane}, ${r2.reason}` };
    }
  }
  return { ok: true };
}

/** Validate the seam: previous template's last rows followed by the next one's. */
export function validateSeam(prevRows, nextRows, speed) {
  const tail = prevRows.slice(-3);
  const head = nextRows.slice(0, 4);
  const res = solveRows([...tail, ...head], speed, 1);
  return res.ok ? { ok: true } : { ok: false, reason: `seam unsolvable: ${res.reason}` };
}
