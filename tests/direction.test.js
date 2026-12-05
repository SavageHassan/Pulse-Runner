import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEADINGS, JUNCTION_LENGTH, LANE_WIDTH,
  turnLeft, turnRight, localToWorld, shortestAngleDelta, laneToLateralX,
  computeExitOrigin, makeTurnWindow, handleLateralInput, stepSegmentMotion
} from '../src/game/DirectionSystem.js';

function makeJunctionGraph(type, heading = 0) {
  const straightBefore = {
    id: 1, type: 'STRAIGHT', originX: 0, originZ: 0, heading, length: 24,
    exits: { straight: null, left: null, right: null }
  };
  const jPos = localToWorld(0, 0, heading, 24, 0);
  const junc = {
    id: 2, type, originX: jPos.x, originZ: jPos.z, heading, length: JUNCTION_LENGTH,
    turnWindow: makeTurnWindow(JUNCTION_LENGTH),
    exits: { straight: null, left: null, right: null }
  };
  straightBefore.exits.straight = junc;

  if (type === 'L_LEFT' || type === 'T_JUNCTION' || type === 'CROSS_CHOWK') {
    const o = computeExitOrigin(junc, 'left');
    junc.exits.left = { id: 3, type: 'STRAIGHT', ...o, length: 24, exits: { straight: null, left: null, right: null } };
  }
  if (type === 'L_RIGHT' || type === 'T_JUNCTION' || type === 'CROSS_CHOWK') {
    const o = computeExitOrigin(junc, 'right');
    junc.exits.right = { id: 4, type: 'STRAIGHT', ...o, length: 24, exits: { straight: null, left: null, right: null } };
  }
  if (type === 'CROSS_CHOWK') {
    const o = computeExitOrigin(junc, 'straight');
    junc.exits.straight = { id: 5, type: 'STRAIGHT', ...o, length: 24, exits: { straight: null, left: null, right: null } };
  }
  return { straightBefore, junc };
}

test('1. Heading & Vector Orthogonality across all 4 cardinal headings', () => {
  for (let h = 0; h < 4; h++) {
    const v = HEADINGS[h];
    assert.equal(Math.abs(v.fx * v.lx + v.fz * v.lz), 0, `fwd and left must be orthogonal for heading ${h}`);
    assert.equal(turnLeft(turnRight(h)), h, `turnLeft(turnRight(${h})) must return ${h}`);
    assert.equal(turnRight(turnLeft(h)), h, `turnRight(turnLeft(${h})) must return ${h}`);
    assert.equal(turnLeft(turnLeft(turnLeft(turnLeft(h)))), h, `4 left turns from ${h} must return ${h}`);
  }
  assert.ok(Math.abs(shortestAngleDelta(Math.PI, -Math.PI / 2) - Math.PI / 2) < 1e-6);
});

test('2. Exit Origin Continuity at 14m T_JUNCTION on every heading 0..3', () => {
  for (let h = 0; h < 4; h++) {
    const { junc } = makeJunctionGraph('T_JUNCTION', h);
    const leftEdge = localToWorld(junc.originX, junc.originZ, junc.heading, 7, +7);
    const leftChild = localToWorld(junc.exits.left.originX, junc.exits.left.originZ, junc.exits.left.heading, 0, 0);
    assert.ok(Math.hypot(leftEdge.x - leftChild.x, leftEdge.z - leftChild.z) < 1e-6, `left exit mismatch on h=${h}`);

    const rightEdge = localToWorld(junc.originX, junc.originZ, junc.heading, 7, -7);
    const rightChild = localToWorld(junc.exits.right.originX, junc.exits.right.originZ, junc.exits.right.heading, 0, 0);
    assert.ok(Math.hypot(rightEdge.x - rightChild.x, rightEdge.z - rightChild.z) < 1e-6, `right exit mismatch on h=${h}`);
  }
});

test('3. No Wall Pass-Through on L_LEFT, L_RIGHT, and T_JUNCTION with zero swipe input', () => {
  for (const type of ['L_LEFT', 'L_RIGHT', 'T_JUNCTION']) {
    const { straightBefore, junc } = makeJunctionGraph(type, 0);
    const state = {
      currentSegment: straightBefore, s: 20, lane: 0, lateralX: 0, heading: 0,
      bufferedTurn: null, alive: true, crashKind: null, power: {}
    };
    let crashed = null;
    for (let i = 0; i < 60 && state.alive; i++) {
      const res = stepSegmentMotion(state, 0.5, i * 0.03);
      if (res.event === 'crash') crashed = res;
    }
    assert.equal(state.alive, false, `${type} must crash without a turn`);
    assert.equal(state.crashKind, 'WALL_IMPACT', `${type} crashKind must be WALL_IMPACT`);
    assert.equal(crashed?.kind, 'WALL_IMPACT');
    assert.ok(state.s <= junc.turnWindow.wallS + 1e-9, `s must never exceed wallS on ${type}`);
  }
});

test('4. Buffered & In-Window Turn Success (swipe Left 0.25s before earlyS)', () => {
  const { straightBefore, junc } = makeJunctionGraph('T_JUNCTION', 0);
  // 20 m/s * 0.25s = 5m before earlyS -> distToJunction = 7.5 + 5 = 12.5m (s = 24 + 7 - 12.5 = 18.5m)
  const state = {
    currentSegment: straightBefore, s: 18.5, lane: 0, lateralX: 0, heading: 0,
    bufferedTurn: null, alive: true, crashKind: null, power: {}
  };
  const inp = handleLateralInput(state, 'left', 1.0);
  assert.equal(inp.action, 'buffered_turn');
  // Advance 0.25s at 20m/s (5.0m -> dist = 7.5m, right inside active window)
  const step = stepSegmentMotion(state, 5.1, 1.25);
  assert.equal(step.event, 'turn');
  assert.equal(step.dir, 'left');
  assert.equal(state.heading, turnLeft(0));
  assert.equal(state.currentSegment, junc.exits.left);
});

test('5. Post-Turn Control Consistency after 1, 2, and 3 consecutive Left turns', () => {
  for (const turns of [1, 2, 3]) {
    let h = 0;
    for (let t = 0; t < turns; t++) h = turnLeft(h);
    const seg = { id: 10, type: 'STRAIGHT', originX: 0, originZ: 0, heading: h, length: 48, exits: {} };
    const state = { currentSegment: seg, s: 10, lane: 0, lateralX: 0, heading: h, bufferedTurn: null, alive: true, power: {} };
    const p0 = localToWorld(0, 0, h, state.s, laneToLateralX(state.lane));
    const res = handleLateralInput(state, 'left', 0);
    assert.equal(res.action, 'lane');
    assert.equal(state.lane, 1);
    const p1 = localToWorld(0, 0, h, state.s, laneToLateralX(state.lane));
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const dotLeft = dx * HEADINGS[h].lx + dz * HEADINGS[h].lz;
    assert.ok(Math.abs(dotLeft - LANE_WIDTH) < 1e-6, `After ${turns} left turns, swiping Left must move +LANE_WIDTH along HEADINGS[${h}].left`);
  }
});

test('6. Jetpack & Shield Safety auto-turn at T_JUNCTION instead of crashing', () => {
  for (const mode of ['jetpack', 'shield']) {
    const { straightBefore, junc } = makeJunctionGraph('T_JUNCTION', 0);
    const state = {
      currentSegment: straightBefore, s: 22, lane: 0, lateralX: 0, heading: 0,
      bufferedTurn: null, alive: true, crashKind: null,
      power: mode === 'jetpack' ? { jetpack: true } : { shield: 1 }
    };
    let autoTurned = null;
    for (let i = 0; i < 40; i++) {
      const res = stepSegmentMotion(state, 0.5, i * 0.03);
      if (res.event === 'auto_turn') { autoTurned = res; break; }
    }
    assert.equal(state.alive, true, `${mode} must survive T_JUNCTION`);
    assert.equal(autoTurned?.reason, mode);
    assert.equal(state.currentSegment, junc.exits[autoTurned.dir]);
    assert.equal(state.heading, junc.exits[autoTurned.dir].heading);
  }
});
