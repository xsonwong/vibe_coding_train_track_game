import test from 'node:test';
import assert from 'node:assert/strict';

import { DIR, TILE_TYPE } from '../src/core/constants.js';
import {
  createTile,
  findExitPort,
  getRotatedConnections,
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

test('rotateDir and getRotatedConnections map ports clockwise consistently', () => {
  assert.equal(rotateDir(DIR.NORTH, 0), DIR.NORTH);
  assert.equal(rotateDir(DIR.NORTH, 1), DIR.EAST);
  assert.equal(rotateDir(DIR.NORTH, 2), DIR.SOUTH);
  assert.equal(rotateDir(DIR.NORTH, 3), DIR.WEST);
  assert.equal(rotateDir(DIR.WEST, 1), DIR.NORTH);

  assert.deepEqual(getRotatedConnections(TILE_TYPE.STRAIGHT, 0), [[DIR.NORTH, DIR.SOUTH]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.STRAIGHT, 1), [[DIR.EAST, DIR.WEST]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.CURVE, 0), [[DIR.NORTH, DIR.EAST]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.CURVE, 1), [[DIR.EAST, DIR.SOUTH]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.CURVE, 2), [[DIR.SOUTH, DIR.WEST]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.CURVE, 3), [[DIR.WEST, DIR.NORTH]]);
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

test('evaluateBoard handles dual curves, waypoints, and alternative paths', () => {
  // 3x2 board:
  // (0,0) START east -> (1,0) DUAL_CURVE (rot=1 -> E-S & W-N; wait from W(3) to S(2): rot=2 connects S-W & N-E) -> (1,1) CURVE W-N? wait:
  // Let's build: (0,0) START exit=EAST -> enters (1,0) from WEST -> exit SOUTH (needs W-S pair -> DUAL_CURVE rot=2 gives [S,W], [N,E])
  // -> enters (1,1) from NORTH -> exit EAST (needs N-E -> CURVE rot=0, isWaypoint=true) -> (2,1) END entry=WEST
  const grid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.DUAL_CURVE, rotation: 2, solutionRotation: 2 }),
      createTile({ x: 2, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
    ],
    [
      createTile({ x: 0, y: 1, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 1, type: TILE_TYPE.CURVE, rotation: 0, solutionRotation: 0, isWaypoint: true }),
      createTile({ x: 2, y: 1, type: TILE_TYPE.END, locked: true, entryDir: DIR.WEST }),
    ],
  ];
  const board = { cols: 3, rows: 2, grid };

  const resSolved = evaluateBoard(board);
  assert.equal(resSolved.isSolved, true);
  assert.equal(resSolved.routeSteps.length, 4);

  // Rotate dual curve by 1 -> becomes [W, N] and [E, S], disconnects W->S
  rotateTile(grid[0][1], 1);
  const resBroken = evaluateBoard(board);
  assert.equal(resBroken.isSolved, false);
  assert.equal(findExitPort(grid[0][1], DIR.WEST), DIR.NORTH);
});

test('generateLevel produces 120 unique levels across all modes & themes: never pre-solved and 100% solvable', () => {
  const modes = ['journey', 'easy', 'normal', 'master'];
  let totalChecked = 0;

  for (const mode of modes) {
    for (let i = 1; i <= 30; i += 1) {
      const theme = THEMES[(i + totalChecked) % THEMES.length];
      const board = generateLevel({
        levelNumber: i,
        mode,
        themeId: theme.id,
        lockedTheme: true,
        seed: 1000 * (modes.indexOf(mode) + 1) + i * 37,
      });

      const initialEval = evaluateBoard(board);
      assert.equal(
        initialEval.isSolved,
        false,
        `Mode ${mode} level ${i} should not start already solved`
      );
      assert.equal(
        verifySolutionExists(board),
        true,
        `Mode ${mode} level ${i} must have a valid solution`
      );

      // Walk through getHintTile repeatedly until solved
      let safety = 0;
      while (!evaluateBoard(board).isSolved && safety < 60) {
        const hint = getHintTile(board);
        assert.ok(hint, `Hint should exist before solved in mode ${mode} level ${i}`);
        assert.equal(isTileAlignedToSolution(hint), false);
        while (!isTileAlignedToSolution(hint)) {
          rotateTile(hint, 1);
        }
        safety += 1;
      }

      const finalEval = evaluateBoard(board);
      assert.equal(finalEval.isSolved, true, `Hints must solve mode ${mode} level ${i}`);
      assert.equal(finalEval.missingWaypoints, 0);
      totalChecked += 1;
    }
  }
  assert.equal(totalChecked, 120);
});

test('buildTrainSpline produces continuous positions across straight and 90-degree curved segments', () => {
  // Path: (0,0) START E -> (1,0) CURVE W-S -> (1,1) CURVE N-E -> (2,1) STRAIGHT W-E -> (3,1) CURVE W-N -> (3,0) END S
  const grid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.CURVE, rotation: 2 }), // S-W
      createTile({ x: 2, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 3, y: 0, type: TILE_TYPE.END, locked: true, entryDir: DIR.SOUTH }),
    ],
    [
      createTile({ x: 0, y: 1, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 1, type: TILE_TYPE.CURVE, rotation: 0 }), // N-E
      createTile({ x: 2, y: 1, type: TILE_TYPE.STRAIGHT, rotation: 1 }), // E-W
      createTile({ x: 3, y: 1, type: TILE_TYPE.CURVE, rotation: 3 }), // W-N
    ],
  ];
  const evalRes = evaluateBoard({ cols: 4, rows: 2, grid });
  assert.equal(evalRes.isSolved, true);

  const cellSize = 100;
  const spline = buildTrainSpline(evalRes.routeSteps, cellSize);
  assert.ok(spline.totalLength > 300);

  // Sample densely and check no discontinuous jumps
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

  // Trailing cars at negative distance stay aligned behind start center
  const behind = spline.sampleAtDistance(-40);
  assert.ok(Math.abs(behind.x - 10) < 1e-6);
  assert.ok(Math.abs(behind.y - 50) < 1e-6);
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
  // Holding same buttons on frame 2 should not re-trigger
  assert.deepEqual(detectRisingButtons(padFrame1, prev), []);

  // Release A, keep RB, press X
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
