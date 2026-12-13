import test from 'node:test';
import assert from 'node:assert/strict';

import { DIR, TILE_TYPE } from '../src/core/constants.js';
import {
  createTile,
  findExitPort,
  findExitPorts,
  getRotatedConnections,
  inferTileFromTransitions,
  isTileAlignedToSolution,
  rotateDir,
  rotateTile,
} from '../src/core/tiles.js';
import { buildTrainSpline, evaluateBoard } from '../src/core/solver.js';
import { generateLevel, getHintTile, verifySolutionExists } from '../src/core/generator.js';
import { THEMES } from '../src/data/themes.js';
import {
  XBOX_BUTTON,
  detectRisingButtons,
  extractGamepadNavDirection,
} from '../src/input/inputManager.js';
import { SoundEngine } from '../src/audio/soundEngine.js';

test('rotateDir, getRotatedConnections, and TEE / FOUR_WAY multi-exit branching work accurately', () => {
  assert.equal(rotateDir(DIR.NORTH, 0), DIR.NORTH);
  assert.equal(rotateDir(DIR.NORTH, 1), DIR.EAST);
  assert.equal(rotateDir(DIR.NORTH, 2), DIR.SOUTH);
  assert.equal(rotateDir(DIR.NORTH, 3), DIR.WEST);
  assert.equal(rotateDir(DIR.WEST, 1), DIR.NORTH);

  assert.deepEqual(getRotatedConnections(TILE_TYPE.STRAIGHT, 0), [[DIR.NORTH, DIR.SOUTH]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.CURVE, 1), [[DIR.EAST, DIR.SOUTH]]);

  // TEE at rot=0 connects {N, E, S}; entering from NORTH can exit SOUTH or EAST
  const tee0 = createTile({ x: 0, y: 0, type: TILE_TYPE.TEE, rotation: 0 });
  assert.deepEqual(findExitPorts(tee0, DIR.NORTH).sort(), [DIR.EAST, DIR.SOUTH]);
  assert.deepEqual(findExitPorts(tee0, DIR.WEST), []);

  // Rotate TEE CW -> connects {E, S, W}
  rotateTile(tee0, 1);
  assert.deepEqual(findExitPorts(tee0, DIR.WEST).sort(), [DIR.EAST, DIR.SOUTH]);
  assert.deepEqual(findExitPorts(tee0, DIR.NORTH), []);

  // FOUR_WAY connects any entry to the other 3 ports
  const hub = createTile({ x: 0, y: 0, type: TILE_TYPE.FOUR_WAY, rotation: 0 });
  assert.deepEqual(findExitPorts(hub, DIR.SOUTH).sort(), [DIR.NORTH, DIR.EAST, DIR.WEST]);

  // inferTileFromTransitions selects minimal accurate tile type
  assert.equal(
    inferTileFromTransitions([[DIR.NORTH, DIR.SOUTH], [DIR.EAST, DIR.WEST]]).type,
    TILE_TYPE.CROSS
  );
  assert.equal(
    inferTileFromTransitions([[DIR.NORTH, DIR.SOUTH], [DIR.SOUTH, DIR.WEST]]).type,
    TILE_TYPE.TEE
  );
  assert.equal(
    inferTileFromTransitions([[DIR.NORTH, DIR.SOUTH], [DIR.EAST, DIR.SOUTH], [DIR.WEST, DIR.NORTH]]).type,
    TILE_TYPE.FOUR_WAY
  );
});

test('rotateTile avoids 270deg snapback when crossing 3 -> 0 clockwise', () => {
  const tile = createTile({
    x: 1,
    y: 1,
    type: TILE_TYPE.CURVE,
    rotation: 3,
    solutionRotation: 0,
  });
  const startAngle = tile.targetAngle;
  rotateTile(tile, 1);
  assert.equal(tile.rotation, 0);
  assert.ok(Math.abs(tile.targetAngle - (startAngle + Math.PI / 2)) < 1e-9);

  rotateTile(tile, -1);
  assert.equal(tile.rotation, 3);
  assert.ok(Math.abs(tile.targetAngle - startAngle) < 1e-9);
});

test('smart BFS solver routes trains through TEE branches and reversing balloon loops without infinite loops', () => {
  // Build a board where Train 0 leaves START(0,1) going EAST into a TEE(1,1) {W, N, E},
  // branches into a dead end at (1,0) AND a balloon loop on the right, and finds END(2,2)!
  // Grid 4x3:
  // (0,0) SCEN    (1,0) DEAD-END CURVE(S-W)  (2,0) CURVE(E-S)    (3,0) CURVE(S-W)
  // (0,1) START E (1,1) TEE(W,N,E -> rot=3)  (2,1) TEE(W,N,E->3) (3,1) CURVE(W-N)
  // (0,2) SCEN    (1,2) SCEN                 (2,2) END N         (3,2) SCEN
  // Wait: let's make (2,1) TEE(N,E,S -> rot=0) so entering from W isn't connected directly;
  // instead let's construct a genuine balloon loop at (1,1):
  // (0,1) START(E) -> (1,1) TEE(W,N,S -> rot=2 connects S,W,N):
  //   going NORTH -> (1,0) CURVE(S-E, rot=1) -> (2,0) CURVE(W-S, rot=2) -> (2,1) CURVE(N-W, rot=3)? No, let's test direct branch + cycle:
  // (0,1) START(E) -> (1,1) TEE(N,E,S? No, needs W!): rot=1={E,S,W}, rot=2={S,W,N}, rot=3={W,N,E}
  // Put TEE(rot=3={W,N,E}) at (1,1):
  //   NORTH leads to loop: (1,0) CURVE(E-S, rot=1) -> (2,0) CURVE(S-W, rot=2) -> (2,1) TEE(N,S,W -> rot=2)
  //   EAST from (1,1) goes directly to (2,1) TEE(N,S,W -> rot=2), and SOUTH from (2,1) goes to (2,2) END(N)!
  //   Meanwhile (1,0)-(2,0)-(2,1)-(1,1) forms a closed 2x2 loop!
  const grid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.CURVE, rotation: 1 }), // E-S
      createTile({ x: 2, y: 0, type: TILE_TYPE.CURVE, rotation: 2 }), // S-W
      createTile({ x: 3, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
    ],
    [
      createTile({ x: 0, y: 1, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST, trainIndex: 0 }),
      createTile({ x: 1, y: 1, type: TILE_TYPE.TEE, rotation: 3 }), // W-N-E
      createTile({ x: 2, y: 1, type: TILE_TYPE.TEE, rotation: 2 }), // S-W-N
      createTile({ x: 3, y: 1, type: TILE_TYPE.SCENERY, locked: true }),
    ],
    [
      createTile({ x: 0, y: 2, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 2, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 2, y: 2, type: TILE_TYPE.END, locked: true, entryDir: DIR.NORTH, trainIndex: 0 }),
      createTile({ x: 3, y: 2, type: TILE_TYPE.SCENERY, locked: true }),
    ],
  ];

  const ev = evaluateBoard({ cols: 4, rows: 3, grid });
  assert.equal(ev.isSolved, true);
  assert.equal(ev.trains.length, 1);
  assert.equal(ev.trains[0].routeSteps.length, 4); // START -> (1,1) -> (2,1) -> END (shortest path!)

  // Now rotate (1,1) TEE to rot=2 (S-W-N) so direct EAST link is broken,
  // forcing the train to take the UPPER LOOP around (1,0) -> (2,0) -> (2,1) -> END!
  grid[1][1].rotation = 2; // S-W-N
  const evViaLoop = evaluateBoard({ cols: 4, rows: 3, grid });
  assert.equal(evViaLoop.isSolved, true, 'Train must automatically route around the loop to get home!');
  assert.equal(evViaLoop.trains[0].routeSteps.length, 6);
  assert.equal(findExitPort(grid[1][1], DIR.WEST), DIR.SOUTH);
});

test('evaluateBoard handles 2 simultaneous trains crossing and sharing TEE branches', () => {
  // 3x3 board with Train 0 (West->East across middle) and Train 1 (North->South down middle) crossing at (1,1)
  const grid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.START, locked: true, exitDir: DIR.SOUTH, trainIndex: 1 }),
      createTile({ x: 2, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
    ],
    [
      createTile({ x: 0, y: 1, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST, trainIndex: 0 }),
      createTile({ x: 1, y: 1, type: TILE_TYPE.CROSS, rotation: 0 }),
      createTile({ x: 2, y: 1, type: TILE_TYPE.END, locked: true, entryDir: DIR.WEST, trainIndex: 0 }),
    ],
    [
      createTile({ x: 0, y: 2, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 2, type: TILE_TYPE.END, locked: true, entryDir: DIR.NORTH, trainIndex: 1 }),
      createTile({ x: 2, y: 2, type: TILE_TYPE.SCENERY, locked: true }),
    ],
  ];

  const ev = evaluateBoard({ cols: 3, rows: 3, grid });
  assert.equal(ev.isSolved, true);
  assert.equal(ev.totalTrains, 2);
  assert.equal(ev.solvedCount, 2);
  assert.equal(ev.trains[0].isSolved, true);
  assert.equal(ev.trains[1].isSolved, true);
});

test('generateLevel produces valid, fast, solvable levels up to 20x20 with 2 trains, branches, and loops', () => {
  const specs = [
    { mode: 'journey', count: 10 },
    { mode: 'classic', count: 8 },
    { mode: 'dual', count: 10 },
    { mode: 'loop_hub', count: 8 },
    { mode: 'mega20', count: 10 },
  ];

  let totalLevels = 0;
  let total20x20Ms = 0;
  let count20x20 = 0;

  for (const spec of specs) {
    for (let i = 1; i <= spec.count; i += 1) {
      const theme = THEMES[(i + totalLevels) % THEMES.length];
      const t0 = performance.now();
      const board = generateLevel({
        levelNumber: i,
        mode: spec.mode,
        themeId: theme.id,
        lockedTheme: true,
        seed: 5000 * (specs.indexOf(spec) + 1) + i * 73,
      });
      const elapsed = performance.now() - t0;

      if (board.cols === 20 && board.rows === 20) {
        total20x20Ms += elapsed;
        count20x20 += 1;
        assert.equal(board.trainCount, 2, '20x20 mega mode should have 2 trains');
        assert.ok(board.stats.branches >= 2, '20x20 mega mode should contain branch junctions');
        assert.ok(board.stats.loops >= 1, '20x20 mega mode should contain loops');
      }

      const initEval = evaluateBoard(board);
      assert.equal(
        initEval.isSolved,
        false,
        `Mode ${spec.mode} level ${i} (${board.cols}x${board.rows}) should not start solved`
      );
      assert.equal(
        verifySolutionExists(board),
        true,
        `Mode ${spec.mode} level ${i} (${board.cols}x${board.rows}) must have a valid solution`
      );

      // Walk through getHintTile repeatedly until ALL trains reach home
      let safety = 0;
      while (!evaluateBoard(board).isSolved && safety < 250) {
        const hint = getHintTile(board);
        assert.ok(hint, `Hint should exist before solved in ${spec.mode} level ${i}`);
        assert.equal(isTileAlignedToSolution(hint), false);
        while (!isTileAlignedToSolution(hint)) {
          rotateTile(hint, 1);
        }
        safety += 1;
      }

      const finalEval = evaluateBoard(board);
      assert.equal(finalEval.isSolved, true, `Hints must solve ${spec.mode} level ${i}`);
      assert.equal(finalEval.solvedCount, board.trainCount);
      totalLevels += 1;
    }
  }

  assert.equal(totalLevels, 46);
  assert.ok(count20x20 >= 10);
  const avg20 = total20x20Ms / count20x20;
  assert.ok(avg20 < 120, `20x20 generation should be fast, got avg ${avg20.toFixed(1)}ms`);
});

test('buildTrainSpline produces continuous positions across straight and 90-degree curved segments', () => {
  const grid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST, trainIndex: 0 }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.CURVE, rotation: 2 }),
      createTile({ x: 2, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 3, y: 0, type: TILE_TYPE.END, locked: true, entryDir: DIR.SOUTH, trainIndex: 0 }),
    ],
    [
      createTile({ x: 0, y: 1, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 1, type: TILE_TYPE.CURVE, rotation: 0 }),
      createTile({ x: 2, y: 1, type: TILE_TYPE.STRAIGHT, rotation: 1 }),
      createTile({ x: 3, y: 1, type: TILE_TYPE.CURVE, rotation: 3 }),
    ],
  ];
  const evalRes = evaluateBoard({ cols: 4, rows: 2, grid });
  assert.equal(evalRes.isSolved, true);

  const cellSize = 1;
  const spline = buildTrainSpline(evalRes.trains[0].routeSteps, cellSize);
  assert.ok(spline.totalLength > 3);

  const samples = 250;
  let prev = spline.sampleAtDistance(0);
  const maxStepDist = (spline.totalLength / samples) * 1.5;
  for (let i = 1; i <= samples; i += 1) {
    const s = (spline.totalLength * i) / samples;
    const curr = spline.sampleAtDistance(s);
    const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    assert.ok(dist <= maxStepDist, `Jump detected at sample ${i}: dist=${dist}`);
    prev = curr;
  }

  const behind = spline.sampleAtDistance(-0.4);
  assert.ok(Math.abs(behind.x - 0.1) < 1e-6);
  assert.ok(Math.abs(behind.y - 0.5) < 1e-6);
});

test('extractGamepadNavDirection handles D-pad priority and analog stick deadzone', () => {
  const mkPad = (pressedIndices = [], axes = [0, 0]) => {
    const buttons = Array.from({ length: 16 }, (_, idx) => ({
      pressed: pressedIndices.includes(idx),
      value: pressedIndices.includes(idx) ? 1 : 0,
    }));
    return { buttons, axes };
  };

  assert.equal(extractGamepadNavDirection(mkPad([], [0.2, -0.3])), null);
  assert.equal(extractGamepadNavDirection(mkPad([], [0.85, 0.1])), 'right');
  assert.equal(extractGamepadNavDirection(mkPad([], [-0.75, 0.2])), 'left');
  assert.equal(extractGamepadNavDirection(mkPad([], [0.1, -0.9])), 'up');
  assert.equal(extractGamepadNavDirection(mkPad([], [0.1, 0.8])), 'down');
  assert.equal(extractGamepadNavDirection(mkPad([XBOX_BUTTON.DPAD_LEFT], [0.9, 0])), 'left');
});

test('detectRisingButtons triggers only on fresh button presses', () => {
  const prev = {};
  const padFrame1 = {
    buttons: Array.from({ length: 16 }, (_, idx) => ({
      pressed: idx === XBOX_BUTTON.A || idx === XBOX_BUTTON.RB,
      value: idx === XBOX_BUTTON.A || idx === XBOX_BUTTON.RB ? 1 : 0,
    })),
  };
  assert.deepEqual(detectRisingButtons(padFrame1, prev), [XBOX_BUTTON.A, XBOX_BUTTON.RB]);
  assert.deepEqual(detectRisingButtons(padFrame1, prev), []);

  const padFrame3 = {
    buttons: Array.from({ length: 16 }, (_, idx) => ({
      pressed: idx === XBOX_BUTTON.X || idx === XBOX_BUTTON.RB,
      value: idx === XBOX_BUTTON.X || idx === XBOX_BUTTON.RB ? 1 : 0,
    })),
  };
  assert.deepEqual(detectRisingButtons(padFrame3, prev), [XBOX_BUTTON.X]);
});

test('SoundEngine schedules classical music and triggers all train SFX without errors', () => {
  const prevWindow = globalThis.window;
  const makeParam = (val = 1) => ({
    value: val,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() {
      return { gain: makeParam(1), connect() {} };
    }
    createDynamicsCompressor() {
      return { threshold: makeParam(), knee: makeParam(), ratio: makeParam(), connect() {} };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: makeParam(1000), connect() {} };
    }
    createDelay() {
      return { delayTime: makeParam(0.2), connect() {} };
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect() {},
        start() {},
        stop() {},
      };
    }
  }

  globalThis.window = {
    AudioContext: MockAudioContext,
    setInterval: () => 1,
    clearInterval: () => {},
  };

  try {
    const sound = new SoundEngine();
    sound.unlockAndStartMusic();
    sound.ctx.currentTime = 0.5;
    sound._scheduleMusicLookahead();
    sound.playRotateClick(3);
    sound.playHintChime();
    sound.playRouteConnected();
    for (const trainType of ['shinkansen', 'steam', 'glacier', 'tgv', 'diesel', 'harbour']) {
      sound.ctx.currentTime += 0.3;
      sound.playTrainWhistle(trainType);
      sound.playChugTick(trainType);
    }
    sound.playArrivalCelebration();
    sound.stopMusic();
    assert.equal(sound.isPlayingMusic, false);
  } finally {
    globalThis.window = prevWindow;
  }
});
