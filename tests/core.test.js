import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DIR,
  TILE_TYPE,
  TRAIN_LINE_COLORS,
  blendLineColors,
  computeLevelStars,
  resolveTimeOfDay,
} from '../src/core/constants.js';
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
import { THEMES, getThemeById } from '../src/data/themes.js';
import {
  XBOX_BUTTON,
  detectRisingButtons,
  extractGamepadNavDirection,
} from '../src/input/inputManager.js';
import { SoundEngine } from '../src/audio/soundEngine.js';
import { CLASSICAL_SCORES, noteToFreq } from '../src/audio/classicalScores.js';
import { CHINESE_WORDS, pickNextChineseWord } from '../src/data/chineseWords.js';
import {
  ENGLISH_WORDS,
  pickAlternatingLesson,
  pickNextEnglishWord,
} from '../src/data/englishWords.js';

test('electric train themes never emit smoke while steam and diesel themes emit smoke', () => {
  for (const electricId of ['japan', 'switzerland', 'france', 'hk']) {
    assert.equal(getThemeById(electricId).emitsSmoke, false, `${electricId} is electric and must not emit smoke`);
  }
  for (const smokeId of ['uk', 'usa']) {
    assert.equal(getThemeById(smokeId).emitsSmoke, true, `${smokeId} is steam/diesel and should emit smoke`);
  }
});

test('rotateDir, getRotatedConnections, and TEE / FOUR_WAY multi-exit branching work accurately', () => {
  assert.equal(rotateDir(DIR.NORTH, 0), DIR.NORTH);
  assert.equal(rotateDir(DIR.NORTH, 1), DIR.EAST);
  assert.equal(rotateDir(DIR.NORTH, 2), DIR.SOUTH);
  assert.equal(rotateDir(DIR.NORTH, 3), DIR.WEST);
  assert.equal(rotateDir(DIR.WEST, 1), DIR.NORTH);

  assert.deepEqual(getRotatedConnections(TILE_TYPE.STRAIGHT, 0), [[DIR.NORTH, DIR.SOUTH]]);
  assert.deepEqual(getRotatedConnections(TILE_TYPE.CURVE, 1), [[DIR.EAST, DIR.SOUTH]]);

  const tee0 = createTile({ x: 0, y: 0, type: TILE_TYPE.TEE, rotation: 0 });
  assert.deepEqual(findExitPorts(tee0, DIR.NORTH).sort(), [DIR.EAST, DIR.SOUTH]);
  assert.deepEqual(findExitPorts(tee0, DIR.WEST), []);

  rotateTile(tee0, 1);
  assert.deepEqual(findExitPorts(tee0, DIR.WEST).sort(), [DIR.EAST, DIR.SOUTH]);
  assert.deepEqual(findExitPorts(tee0, DIR.NORTH), []);

  const hub = createTile({ x: 0, y: 0, type: TILE_TYPE.FOUR_WAY, rotation: 0 });
  assert.deepEqual(findExitPorts(hub, DIR.SOUTH).sort(), [DIR.NORTH, DIR.EAST, DIR.WEST]);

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

test('smart BFS solver routes trains through TEE branches and loops without infinite loops', () => {
  const grid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.CURVE, rotation: 1 }),
      createTile({ x: 2, y: 0, type: TILE_TYPE.CURVE, rotation: 2 }),
      createTile({ x: 3, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
    ],
    [
      createTile({ x: 0, y: 1, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST, trainIndex: 0 }),
      createTile({ x: 1, y: 1, type: TILE_TYPE.TEE, rotation: 3 }),
      createTile({ x: 2, y: 1, type: TILE_TYPE.TEE, rotation: 2 }),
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
  assert.equal(ev.trains[0].routeSteps.length, 4);

  grid[1][1].rotation = 2;
  const evViaLoop = evaluateBoard({ cols: 4, rows: 3, grid });
  assert.equal(evViaLoop.isSolved, true, 'Train must automatically route around the loop to get home!');
  assert.equal(evViaLoop.trains[0].routeSteps.length, 6);
  assert.equal(findExitPort(grid[1][1], DIR.WEST), DIR.SOUTH);
});

test('generateLevel supports 1 to 5 trains up to 20x20, 100% solvable, and NEVER faces stations North', () => {
  const specs = [
    { mode: 'journey', count: 10 },
    { mode: 'classic', count: 6 },
    { mode: 'dual', count: 6 },
    { mode: 'triple', count: 8 },
    { mode: 'quad', count: 8 },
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
        seed: 7000 * (specs.indexOf(spec) + 1) + i * 89,
      });
      const elapsed = performance.now() - t0;

      // Strict check: NO START or END station may EVER face NORTH (away from 3D camera)!
      for (let y = 0; y < board.rows; y += 1) {
        for (let x = 0; x < board.cols; x += 1) {
          const tile = board.grid[y][x];
          if (tile.type === TILE_TYPE.START) {
            assert.notEqual(
              tile.exitDir,
              DIR.NORTH,
              `START station at (${x},${y}) in ${spec.mode} #${i} must not face NORTH`
            );
          }
          if (tile.type === TILE_TYPE.END) {
            assert.notEqual(
              tile.entryDir,
              DIR.NORTH,
              `END station at (${x},${y}) in ${spec.mode} #${i} must not face NORTH`
            );
          }
          if (tile.type === TILE_TYPE.TUNNEL) {
            assert.notEqual(
              tile.entryDir,
              DIR.NORTH,
              `TUNNEL portal at (${x},${y}) in ${spec.mode} #${i} must not face NORTH`
            );
          }
        }
      }

      // Strict check: every generated tunnel pair must form ONE contiguous straight East-West mountain range
      const tunnelsByPair = new Map();
      for (let y = 0; y < board.rows; y += 1) {
        for (let x = 0; x < board.cols; x += 1) {
          const tile = board.grid[y][x];
          if (tile.type === TILE_TYPE.TUNNEL) {
            if (!tunnelsByPair.has(tile.tunnelPairId)) tunnelsByPair.set(tile.tunnelPairId, []);
            tunnelsByPair.get(tile.tunnelPairId).push(tile);
          }
        }
      }
      for (const [pairId, pairTiles] of tunnelsByPair.entries()) {
        assert.equal(pairTiles.length, 2, `Tunnel pair ${pairId} must have exactly 2 mouths`);
        const [left, right] = [...pairTiles].sort((a, b) => a.x - b.x);
        assert.equal(left.y, right.y, `Tunnel pair ${pairId} mouths must be aligned on the same row`);
        assert.equal(left.entryDir, DIR.WEST, `West tunnel mouth must open WEST`);
        assert.equal(right.entryDir, DIR.EAST, `East tunnel mouth must open EAST`);
        assert.ok(right.x - left.x >= 2, `Tunnel pair ${pairId} must span at least 1 mountain ridge cell`);
        for (let rx = left.x + 1; rx < right.x; rx += 1) {
          const ridgeTile = board.grid[left.y][rx];
          assert.equal(
            ridgeTile.type,
            TILE_TYPE.SCENERY,
            `Cell (${rx},${left.y}) between tunnel mouths must be solid mountain ridge`
          );
          assert.equal(
            ridgeTile.sceneryKind,
            'tunnel_ridge',
            `Cell (${rx},${left.y}) between tunnel mouths must have sceneryKind='tunnel_ridge'`
          );
        }
      }

      if (spec.mode === 'triple') assert.equal(board.trainCount, 3);
      if (spec.mode === 'quad') assert.equal(board.trainCount, 4);
      if (spec.mode === 'mega20') {
        assert.equal(board.cols, 20);
        assert.equal(board.trainCount, 5);
        total20x20Ms += elapsed;
        count20x20 += 1;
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

      // Solve via getHintTile until all 1..5 trains reach home
      let safety = 0;
      while (!evaluateBoard(board).isSolved && safety < 420) {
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

  assert.equal(totalLevels, 48);
  assert.ok(count20x20 === 10);
  const avg20 = total20x20Ms / count20x20;
  assert.ok(avg20 < 160, `20x20 5-train generation should be fast, got avg ${avg20.toFixed(1)}ms`);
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
    for (let i = 0; i < CLASSICAL_SCORES.length; i += 1) {
      const score = sound.setTrack(i);
      assert.equal(score.id, CLASSICAL_SCORES[i].id);
      const secPerBeat = 60 / score.bpm;
      sound.ctx.currentTime += score.totalBeats * secPerBeat + 0.5;
      sound._scheduleMusicLookahead();
    }
    sound.playRotateClick(3);
    sound.playHintChime();
    sound.playRouteConnected();
    for (const trainType of ['shinkansen', 'steam', 'glacier', 'tgv', 'diesel', 'harbour']) {
      sound.ctx.currentTime += 0.3;
      sound.playTrainWhistle(trainType);
      sound.playChugTick(trainType);
    }
    sound.playArrivalCelebration();
    sound.playGiftPickup();
    sound.playTunnelWhoosh();
    sound.playSheepBaa();
    sound.playBellChime();
    sound.playBoatHorn();
    sound.playWindmillWhoosh();
    sound.playLeafRustle();
    sound.playToyPop();
    sound.stopMusic();
    assert.equal(sound.isPlayingMusic, false);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('CLASSICAL_SCORES contains 15 valid polyphonic classical masterpieces', () => {
  assert.equal(CLASSICAL_SCORES.length, 15, 'Should contain 15 classical tracks (5 original + 10 added)');
  const ids = new Set();

  for (const score of CLASSICAL_SCORES) {
    assert.ok(score.id && !ids.has(score.id), `Duplicate or empty score id: ${score.id}`);
    ids.add(score.id);
    assert.ok(score.title.length > 0 && score.composer.length > 0, `Missing metadata for ${score.id}`);
    assert.ok(score.bpm >= 45 && score.bpm <= 180, `Invalid BPM for ${score.id}: ${score.bpm}`);
    assert.ok(score.totalBeats >= 16, `Invalid totalBeats for ${score.id}: ${score.totalBeats}`);
    assert.ok(score.melody.length >= 16, `Melody too short for ${score.id}`);
    assert.ok(score.bass.length >= 10, `Bass accompaniment too short for ${score.id}`);

    for (const voiceName of ['melody', 'bass']) {
      for (const [note, beat, dur, vel] of score[voiceName]) {
        const freq = noteToFreq(note);
        assert.ok(Number.isFinite(freq) && freq > 40 && freq < 4000, `Invalid note ${note} in ${score.id}.${voiceName}`);
        assert.ok(beat >= 0 && beat < score.totalBeats, `Beat out of range (${beat}/${score.totalBeats}) in ${score.id}.${voiceName}`);
        assert.ok(dur > 0 && dur <= score.totalBeats, `Invalid duration (${dur}) in ${score.id}.${voiceName}`);
        assert.ok(vel > 0 && vel <= 1, `Invalid velocity (${vel}) in ${score.id}.${voiceName}`);
      }
    }
  }
});

test('route glow colors match station colors and evaluateBoard tracks solvedPairOwnerMap per train', () => {
  const hexToHue = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d === 0) return 0;
    let h = 0;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const hueDist = (a, b) => {
    const d = Math.abs(a - b) % 360;
    return Math.min(d, 360 - d);
  };

  for (const line of TRAIN_LINE_COLORS) {
    assert.ok(line.hex && line.glowHex && line.solvedGlowHex, `Missing color fields on ${line.name}`);
    const baseHue = hexToHue(line.hex);
    const glowHue = hexToHue(line.glowHex);
    const solvedHue = hexToHue(line.solvedGlowHex);
    assert.ok(
      hueDist(baseHue, glowHue) <= 22,
      `${line.name} glowHex (${line.glowHex}) drifted from station hex (${line.hex})`
    );
    assert.ok(
      hueDist(baseHue, solvedHue) <= 22,
      `${line.name} solvedGlowHex (${line.solvedGlowHex}) drifted from station hex (${line.hex})`
    );
  }

  // Verify solvedPairOwnerMap tracks every solved segment's owning train index on a 3-train board
  const board = generateLevel({ levelNumber: 5, gridSize: 10, trainCount: 3 });
  for (let y = 0; y < board.rows; y += 1) {
    for (let x = 0; x < board.cols; x += 1) {
      const t = board.grid[y][x];
      if (t && t.solutionRotation !== undefined) t.rotation = t.solutionRotation;
    }
  }
  const ev = evaluateBoard(board);
  assert.equal(ev.isSolved, true);
  assert.ok(ev.solvedPairOwnerMap instanceof Map && ev.solvedPairOwnerMap.size > 0);
  for (const tr of ev.trains) {
    for (const pk of tr.routePairs) {
      const owners = ev.solvedPairOwnerMap.get(pk);
      assert.ok(owners && owners.has(tr.trainIndex), `solvedPairOwnerMap missing owner ${tr.trainIndex} for ${pk}`);
    }
  }
});

test('SoundEngine automatically switches to a random different classical track when a piece finishes', () => {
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
      return { type: 'sine', frequency: makeParam(440), connect() {}, start() {}, stop() {} };
    }
  }

  globalThis.window = {
    AudioContext: MockAudioContext,
    setInterval: () => 1,
    clearInterval: () => {},
  };

  try {
    const sound = new SoundEngine();
    const transitions = [];
    sound.setOnTrackChange((score, idx) => {
      transitions.push({ id: score.id, idx });
    });
    sound.setTrack(0);
    sound.unlockAndStartMusic();

    const visited = new Set([sound.trackIndex]);
    let prevIdx = sound.trackIndex;

    // Advance cleanly through 14 track endings to visit all 15 unique classical pieces without immediate repeats
    for (let step = 0; step < CLASSICAL_SCORES.length - 1; step += 1) {
      const score = sound.getCurrentScore();
      const cycleSec = score.totalBeats * (60 / score.bpm);
      sound.ctx.currentTime = sound.nextCycleStart + cycleSec + 0.05;
      sound._scheduleMusicLookahead();

      assert.notEqual(sound.trackIndex, prevIdx, 'Track must switch to a different random piece after finishing');
      visited.add(sound.trackIndex);
      prevIdx = sound.trackIndex;
    }

    assert.equal(transitions.length, CLASSICAL_SCORES.length - 1, 'onTrackChange should fire after every finished piece');
    assert.equal(visited.size, CLASSICAL_SCORES.length, 'Shuffle bag should visit all 15 classical tracks before repeating');
    sound.stopMusic();
  } finally {
    globalThis.window = prevWindow;
  }
});

test('CHINESE_WORDS provides 60 valid kid-friendly entries and pickNextChineseWord avoids repeats', () => {
  assert.ok(CHINESE_WORDS.length >= 60, `Expected at least 60 Chinese words, got ${CHINESE_WORDS.length}`);
  const ids = new Set();

  for (const item of CHINESE_WORDS) {
    assert.ok(item.id && !ids.has(item.id), `Duplicate or missing word id: ${item.id}`);
    ids.add(item.id);
    assert.ok(item.word.length >= 2 && item.word.length <= 6, `Unexpected word length: ${item.word}`);
    assert.ok(item.jyutping.length > 0 && item.pinyin.length > 0, `Missing pronunciation for ${item.word}`);
    assert.ok(item.category.length > 0 && item.meaning.length >= 6, `Missing metadata for ${item.word}`);
    assert.ok(
      item.example.includes(item.word),
      `Example sentence for ${item.word} should include the target word`
    );
  }

  // Picking sequentially across the full bank should teach every unique word once before reviewing
  const learned = [];
  let lastId = null;
  for (let i = 0; i < CHINESE_WORDS.length; i += 1) {
    const picked = pickNextChineseWord(learned, lastId);
    assert.ok(!learned.includes(picked.id), `Repeated already-learned word ${picked.id} prematurely`);
    assert.notEqual(picked.id, lastId);
    learned.push(picked.id);
    lastId = picked.id;
  }
  assert.equal(new Set(learned).size, CHINESE_WORDS.length);

  // After learning all words, review mode still never repeats the immediately previous word
  const reviewPick = pickNextChineseWord(learned, lastId);
  assert.notEqual(reviewPick.id, lastId);
});

test('ENGLISH_WORDS provides 60 valid kid-friendly entries and pickAlternatingLesson strictly alternates zh/en', () => {
  assert.ok(ENGLISH_WORDS.length >= 60, `Expected at least 60 English words, got ${ENGLISH_WORDS.length}`);
  const ids = new Set();

  for (const item of ENGLISH_WORDS) {
    assert.ok(item.id && !ids.has(item.id), `Duplicate or missing English word id: ${item.id}`);
    ids.add(item.id);
    assert.ok(/^[A-Za-z][A-Za-z -]{1,24}$/.test(item.word), `Invalid English word: ${item.word}`);
    assert.ok(item.pos.length > 0 && item.phonetic.startsWith('/'), `Missing pos/IPA for ${item.word}`);
    assert.ok(item.category.length > 0 && item.zhMeaning.length >= 6, `Missing Chinese meaning for ${item.word}`);
    assert.ok(item.exampleZh.length >= 6, `Missing Chinese example translation for ${item.word}`);
    assert.ok(
      item.example.toLowerCase().includes(item.word.toLowerCase()),
      `English example for ${item.word} should contain the word`
    );
  }

  // Verify pickNextEnglishWord visits all 60 unique words without premature repeat
  const learnedEnCheck = [];
  let lastEnCheck = null;
  for (let i = 0; i < ENGLISH_WORDS.length; i += 1) {
    const w = pickNextEnglishWord(learnedEnCheck, lastEnCheck);
    assert.ok(!learnedEnCheck.includes(w.id));
    assert.notEqual(w.id, lastEnCheck);
    learnedEnCheck.push(w.id);
    lastEnCheck = w.id;
  }
  assert.equal(new Set(learnedEnCheck).size, ENGLISH_WORDS.length);

  // Verify strict alternating ("梅花間竹") sequence: zh -> en -> zh -> en ...
  let nextLang = 'zh';
  const learnedZh = [];
  const learnedEn = [];
  let lastZhId = null;
  let lastEnId = null;
  const sequence = [];

  for (let level = 1; level <= 10; level += 1) {
    const res = pickAlternatingLesson({
      nextLang,
      learnedZhIds: learnedZh,
      learnedEnIds: learnedEn,
      lastZhId,
      lastEnId,
    });
    sequence.push(res.lang);
    assert.equal(res.lang, level % 2 === 1 ? 'zh' : 'en');
    assert.equal(res.nextLang, level % 2 === 1 ? 'en' : 'zh');
    if (res.lang === 'zh') {
      learnedZh.push(res.entry.id);
      lastZhId = res.entry.id;
    } else {
      learnedEn.push(res.entry.id);
      lastEnId = res.entry.id;
    }
    nextLang = res.nextLang;
  }

  assert.deepEqual(sequence, ['zh', 'en', 'zh', 'en', 'zh', 'en', 'zh', 'en', 'zh', 'en']);
  assert.equal(new Set(learnedZh).size, 5);
  assert.equal(new Set(learnedEn).size, 5);
});

test('blendLineColors preserves single-line colors and vividly blends overlapping routes symmetrically', () => {
  const parseRgb = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];

  // Single owner returns exact station route color
  for (let i = 0; i < TRAIN_LINE_COLORS.length; i += 1) {
    assert.equal(blendLineColors([i], true), TRAIN_LINE_COLORS[i].solvedGlowHex);
    assert.equal(blendLineColors([i], false), TRAIN_LINE_COLORS[i].glowHex);
  }

  // Order-independent & distinct from either individual color
  const redBlue = blendLineColors([0, 1], true);
  assert.equal(redBlue, blendLineColors(new Set([1, 0]), true));
  assert.notEqual(redBlue, TRAIN_LINE_COLORS[0].solvedGlowHex);
  assert.notEqual(redBlue, TRAIN_LINE_COLORS[1].solvedGlowHex);
  const [rbR, rbG, rbB] = parseRgb(redBlue);
  assert.ok(rbR >= 220 && rbB >= 220 && rbG < 180, `Red+Blue should blend into vivid violet/magenta, got ${redBlue}`);

  const redGreen = blendLineColors([0, 2], true);
  const [rgR, rgG, rgB] = parseRgb(redGreen);
  assert.ok(rgR >= 220 && rgG >= 210 && rgB < 160, `Red+Green should blend into bright gold/yellow, got ${redGreen}`);

  const blueGreen = blendLineColors([1, 2], true);
  const [bgR, bgG, bgB] = parseRgb(blueGreen);
  assert.ok(bgG >= 210 && bgB >= 230 && bgR < 100, `Blue+Green should blend into vivid cyan, got ${blueGreen}`);

  // All 3-line and energized blends remain luminous (peak channel >= 240)
  const triple = blendLineColors([0, 1, 2], true);
  assert.equal(Math.max(...parseRgb(triple)), 255);
  const energizedPair = blendLineColors([0, 1], false);
  assert.ok(Math.max(...parseRgb(energizedPair)) >= 240);

  // When all trains are solved, activePairOwnerMap should strictly match solvedPairOwnerMap
  const board = generateLevel({ levelNumber: 4, gridSize: 10, trainCount: 3 });
  for (let y = 0; y < board.rows; y += 1) {
    for (let x = 0; x < board.cols; x += 1) {
      const t = board.grid[y][x];
      if (t && t.solutionRotation !== undefined) t.rotation = t.solutionRotation;
    }
  }
  const ev = evaluateBoard(board);
  assert.equal(ev.isSolved, true);
  assert.equal(ev.activePairOwnerMap.size, ev.solvedPairOwnerMap.size);
  for (const [pk, owners] of ev.activePairOwnerMap.entries()) {
    assert.deepEqual(Array.from(owners).sort(), Array.from(ev.solvedPairOwnerMap.get(pk)).sort());
  }
});

test('contiguous mountain tunnels support bidirectional BFS routing and exact physical underground spline length', () => {
  // Single-row contiguous 3-cell mountain range:
  // START(0,0,E) -> STRAIGHT(1,0) -> TUNNEL_W(2,0,W) == tunnel_ridge(3,0) == TUNNEL_E(4,0,E) -> STRAIGHT(5,0) -> END(6,0,W)
  const makeGrid = (mouthW) => [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST, trainIndex: 0 }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.STRAIGHT, rotation: 1 }),
      createTile({ x: 2, y: 0, type: TILE_TYPE.TUNNEL, locked: true, entryDir: mouthW, tunnelPairId: 0 }),
      createTile({ x: 3, y: 0, type: TILE_TYPE.SCENERY, locked: true, sceneryKind: 'tunnel_ridge', tunnelPairId: 0 }),
      createTile({ x: 4, y: 0, type: TILE_TYPE.TUNNEL, locked: true, entryDir: DIR.EAST, tunnelPairId: 0 }),
      createTile({ x: 5, y: 0, type: TILE_TYPE.STRAIGHT, rotation: 1 }),
      createTile({ x: 6, y: 0, type: TILE_TYPE.END, locked: true, entryDir: DIR.WEST, trainIndex: 0 }),
    ],
  ];

  // Entering rocky side of Tunnel W (mouth faces SOUTH instead of WEST) must NOT pass
  const blockedEv = evaluateBoard({ cols: 7, rows: 1, grid: makeGrid(DIR.SOUTH) });
  assert.equal(blockedEv.isSolved, false);

  // Entering Tunnel W mouth (WEST) travels straight through the mountain ridge to Tunnel E (EAST) -> END
  const solvedEv = evaluateBoard({ cols: 7, rows: 1, grid: makeGrid(DIR.WEST) });
  assert.equal(solvedEv.isSolved, true);
  assert.ok(solvedEv.activeTunnelOwnerMap.get(0)?.has(0));

  const steps = solvedEv.trains[0].routeSteps;
  assert.ok(steps.some((s) => s.isTunnelEnter && s.x === 2 && s.y === 0));
  assert.ok(steps.some((s) => s.isTunnelExit && s.x === 4 && s.y === 0));

  // Verify spline hidden underground segment matches exact physical distance (2.0 cells from x=2.5 to x=4.5)
  const spline = buildTrainSpline(steps, 1);
  const hiddenSeg = spline.segments.find((seg) => seg.kind === 'tunnel_hidden');
  assert.ok(hiddenSeg && hiddenSeg.hidden === true);
  assert.ok(
    Math.abs(hiddenSeg.length - 2.0) < 1e-6,
    `Expected exact physical underground length 2.0, got ${hiddenSeg.length}`
  );
  const midHidden = spline.sampleAtDistance(hiddenSeg.startDist + hiddenSeg.length * 0.5);
  assert.equal(midHidden.hidden, true);
  const beforeHidden = spline.sampleAtDistance(Math.max(0, hiddenSeg.startDist - 0.2));
  const afterHidden = spline.sampleAtDistance(Math.min(spline.totalLength, hiddenSeg.startDist + hiddenSeg.length + 0.2));
  assert.equal(beforeHidden.hidden, false);
  assert.equal(afterHidden.hidden, false);

  // Bidirectional check: START at (6,0) going WEST -> Tunnel E -> ridge -> Tunnel W -> END at (0,0)
  const reverseGrid = [
    [
      createTile({ x: 0, y: 0, type: TILE_TYPE.END, locked: true, entryDir: DIR.EAST, trainIndex: 0 }),
      createTile({ x: 1, y: 0, type: TILE_TYPE.STRAIGHT, rotation: 1 }),
      createTile({ x: 2, y: 0, type: TILE_TYPE.TUNNEL, locked: true, entryDir: DIR.WEST, tunnelPairId: 0 }),
      createTile({ x: 3, y: 0, type: TILE_TYPE.SCENERY, locked: true, sceneryKind: 'tunnel_ridge', tunnelPairId: 0 }),
      createTile({ x: 4, y: 0, type: TILE_TYPE.TUNNEL, locked: true, entryDir: DIR.EAST, tunnelPairId: 0 }),
      createTile({ x: 5, y: 0, type: TILE_TYPE.STRAIGHT, rotation: 1 }),
      createTile({ x: 6, y: 0, type: TILE_TYPE.START, locked: true, exitDir: DIR.WEST, trainIndex: 0 }),
    ],
  ];
  const revEv = evaluateBoard({ cols: 7, rows: 1, grid: reverseGrid });
  assert.equal(revEv.isSolved, true, 'Contiguous mountain tunnels must work bidirectionally (East -> West as well)');
});

test('optional bonus gifts never block completion, reward detours, and award 1-3 stars cleanly', () => {
  // Row 0: SCENERY | CURVE(1,0, E-S) -> CURVE(2,0, S-W, bonusGift!) | SCENERY
  // Row 1: START(0,1,E) -> TEE(1,1, W-N-E) -> TEE(2,1, W-N-E) -> END(3,1,W)
  const makeBoard = (giftCurveRot) => ({
    cols: 4,
    rows: 2,
    grid: [
      [
        createTile({ x: 0, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
        createTile({ x: 1, y: 0, type: TILE_TYPE.CURVE, rotation: 1 }), // E-S
        createTile({ x: 2, y: 0, type: TILE_TYPE.CURVE, rotation: giftCurveRot, bonusGift: true }), // rot 2 => S-W
        createTile({ x: 3, y: 0, type: TILE_TYPE.SCENERY, locked: true }),
      ],
      [
        createTile({ x: 0, y: 1, type: TILE_TYPE.START, locked: true, exitDir: DIR.EAST, trainIndex: 0 }),
        createTile({ x: 1, y: 1, type: TILE_TYPE.TEE, rotation: 3 }), // W-N-E
        createTile({ x: 2, y: 1, type: TILE_TYPE.TEE, rotation: 3 }), // W-N-E
        createTile({ x: 3, y: 1, type: TILE_TYPE.END, locked: true, entryDir: DIR.WEST, trainIndex: 0 }),
      ],
    ],
  });

  // Gift branch disconnected (rot 0 = N-E): level STILL solves cleanly (never blocks kids!)
  const skipEv = evaluateBoard(makeBoard(0));
  assert.equal(skipEv.isSolved, true);
  assert.equal(skipEv.totalGifts, 1);
  assert.equal(skipEv.solvedGiftKeys.size, 0);

  // Gift branch connected (rot 2 = S-W): smart BFS detours through the gift!
  const takeEv = evaluateBoard(makeBoard(2));
  assert.equal(takeEv.isSolved, true);
  assert.equal(takeEv.totalGifts, 1);
  assert.equal(takeEv.solvedGiftKeys.has('2,0'), true);

  // 3-star scoring rules
  assert.equal(computeLevelStars({ collectedGifts: 0, totalGifts: 3 }), 1);
  assert.equal(computeLevelStars({ collectedGifts: 1, totalGifts: 3 }), 2);
  assert.equal(computeLevelStars({ collectedGifts: 2, totalGifts: 3 }), 2);
  assert.equal(computeLevelStars({ collectedGifts: 3, totalGifts: 3 }), 3);
  assert.equal(computeLevelStars({ collectedGifts: 1, totalGifts: 1 }), 3);
  assert.equal(computeLevelStars({ collectedGifts: 0, totalGifts: 0, hintsUsed: 0 }), 3);
  assert.equal(computeLevelStars({ collectedGifts: 0, totalGifts: 0, hintsUsed: 2 }), 2);
  assert.equal(computeLevelStars({ collectedGifts: 0, totalGifts: 0, hintsUsed: 4 }), 1);

  // Time-of-day resolver & per-country gift metadata
  assert.equal(resolveTimeOfDay('day', 5), 'day');
  assert.equal(resolveTimeOfDay('sunset', 5), 'sunset');
  assert.equal(resolveTimeOfDay('night', 5), 'night');
  assert.deepEqual(
    [1, 2, 3, 4].map((lvl) => resolveTimeOfDay('auto', lvl)),
    ['day', 'sunset', 'night', 'day']
  );

  for (const theme of THEMES) {
    assert.ok(theme.giftMeta && theme.giftMeta.icon && theme.giftMeta.label && theme.giftMeta.boxHex);
  }

  // Generated boards include paired tunnels and guaranteed-collectable optional gifts
  const genBoard = generateLevel({ levelNumber: 3, mode: 'dual', seed: 12345 });
  assert.ok(genBoard.stats.tunnels >= 1, 'Expected at least 1 mountain tunnel pair on generated board');
  assert.ok(genBoard.stats.gifts >= 1, 'Expected at least 1 optional bonus gift on generated board');
});
