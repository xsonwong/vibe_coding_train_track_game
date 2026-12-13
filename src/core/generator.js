import {
  DIFFICULTY_MODES,
  DIR_DX,
  DIR_DY,
  OPPOSITE_DIR,
  TILE_TYPE,
  getJourneyConfig,
} from './constants.js';
import {
  createTile,
  inferTileFromPorts,
  isRotatableTrack,
  isTileAlignedToSolution,
  rotateTile,
} from './tiles.js';
import { evaluateBoard } from './solver.js';
import { getThemeById, getThemeForJourneyLevel } from '../data/themes.js';

/**
 * Deterministic PRNG (Mulberry32) so levels can be seeded for tests or replayed.
 */
export function createSeededRng(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function directionBetween(ax, ay, bx, by) {
  for (let d = 0; d < 4; d += 1) {
    if (ax + DIR_DX[d] === bx && ay + DIR_DY[d] === by) return d;
  }
  return -1;
}

function getLevelConfig(mode, levelNumber) {
  if (mode === 'journey' || !DIFFICULTY_MODES[mode]) {
    return getJourneyConfig(levelNumber);
  }
  return DIFFICULTY_MODES[mode];
}

/**
 * Find a winding self-avoiding path from start to end with length within [minLen, maxLen].
 */
function findRandomPath(cols, rows, start, end, minLen, maxLen, rng) {
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
  const path = [start];
  visited[start.y][start.x] = true;
  let stepsTried = 0;
  const maxDfsSteps = 4500;

  function dfs(cx, cy, prevDir) {
    stepsTried += 1;
    if (stepsTried > maxDfsSteps) return false;

    if (cx === end.x && cy === end.y) {
      return path.length >= minLen && path.length <= maxLen;
    }
    if (path.length >= maxLen) return false;

    const remainingDist = Math.abs(end.x - cx) + Math.abs(end.y - cy);
    if (path.length + remainingDist > maxLen) return false;

    // Build candidate directions, preferring gentle bends for more engaging puzzles
    const candidates = [];
    for (let d = 0; d < 4; d += 1) {
      const nx = cx + DIR_DX[d];
      const ny = cy + DIR_DY[d];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      if (visited[ny][nx]) continue;
      if (nx === end.x && ny === end.y && path.length + 1 < minLen) continue;

      let score = rng() * 1.6;
      if (prevDir !== null && d !== prevDir) score += 0.85; // prefer turns
      const nextDist = Math.abs(end.x - nx) + Math.abs(end.y - ny);
      if (path.length < minLen - 2 && nextDist > 1) {
        score += 0.4;
      }
      candidates.push({ d, nx, ny, score });
    }

    candidates.sort((a, b) => b.score - a.score);

    for (const c of candidates) {
      visited[c.ny][c.nx] = true;
      path.push({ x: c.nx, y: c.ny });
      if (dfs(c.nx, c.ny, c.d)) return true;
      path.pop();
      visited[c.ny][c.nx] = false;
    }

    return false;
  }

  if (dfs(start.x, start.y, null)) {
    return path;
  }
  return null;
}

/**
 * Deterministic fallback serpentine path in case randomized DFS exhausts its budget.
 */
function buildFallbackSnakePath(cols, rows) {
  const path = [];
  for (let y = 0; y < rows; y += 1) {
    if (y % 2 === 0) {
      for (let x = 0; x < cols; x += 1) path.push({ x, y });
    } else {
      for (let x = cols - 1; x >= 0; x -= 1) path.push({ x, y });
    }
  }
  return path;
}

/**
 * Select start and end coordinates with comfortable separation and generate a guaranteed valid path.
 */
function createPathForBoard(config, rng) {
  const { cols, rows, minLen, maxLen } = config;
  const minManhattan = Math.max(2, Math.floor((cols + rows) / 2));

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const sx = randInt(rng, 0, Math.max(0, Math.floor(cols / 2) - 1));
    const sy = randInt(rng, 0, rows - 1);
    const ex = randInt(rng, Math.min(cols - 1, Math.ceil(cols / 2)), cols - 1);
    const ey = randInt(rng, 0, rows - 1);
    const dist = Math.abs(ex - sx) + Math.abs(ey - sy);
    if (dist < minManhattan) continue;

    const start = { x: sx, y: sy };
    const end = { x: ex, y: ey };
    const path = findRandomPath(cols, rows, start, end, minLen, maxLen, rng);
    if (path) return path;
  }

  // Fallback with guaranteed length within [minLen, maxLen]
  const snake = buildFallbackSnakePath(cols, rows);
  const clampedLen = Math.max(minLen, Math.min(maxLen, snake.length));
  return snake.slice(0, clampedLen);
}

/**
 * Scramble rotatable track tiles cleanly so that:
 * 1) A single non-trivial path cannot start already solved.
 * 2) At least 65% (min 2) of rotatable path tiles differ functionally from solutionRotation.
 */
function scrambleBoard(board, rng) {
  const { cols, rows, grid, solutionPath } = board;
  const rotatablePathTiles = [];

  for (const step of solutionPath) {
    const tile = grid[step.y][step.x];
    if (isRotatableTrack(tile) && tile.type !== TILE_TYPE.CROSS) {
      rotatablePathTiles.push(tile);
    }
  }

  for (let attempt = 0; attempt < 15; attempt += 1) {
    // Reset to solution first
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = grid[y][x];
        if (!isRotatableTrack(tile)) continue;
        tile.rotation = tile.solutionRotation;
        tile.currentAngle = tile.rotation * (Math.PI / 2);
        tile.targetAngle = tile.currentAngle;
      }
    }

    // Force at least ceil(65%) of path tiles (min 2) to rotate off solution
    const targetCount = Math.min(
      rotatablePathTiles.length,
      Math.max(2, Math.ceil(rotatablePathTiles.length * 0.65))
    );
    const picked = shuffle(rotatablePathTiles, rng).slice(0, targetCount);

    for (const tile of picked) {
      const turns =
        tile.type === TILE_TYPE.STRAIGHT || tile.type === TILE_TYPE.DUAL_CURVE
          ? (rng() < 0.5 ? 1 : 3)
          : randInt(rng, 1, 3);
      rotateTile(tile, turns);
      tile.currentAngle = tile.targetAngle;
      tile.pulseTime = 0;
    }

    // Randomly rotate remaining rotatable tiles (path + distractors)
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = grid[y][x];
        if (!isRotatableTrack(tile)) continue;
        if (picked.includes(tile)) continue;
        const turns = randInt(rng, 0, 3);
        if (turns > 0) {
          rotateTile(tile, turns);
          tile.currentAngle = tile.targetAngle;
          tile.pulseTime = 0;
        }
      }
    }

    const check = evaluateBoard(board);
    if (!check.isSolved) {
      return;
    }
  }

  // Deterministic guarantee: rotate first rotatable path tile off its solved state
  for (const tile of rotatablePathTiles) {
    rotateTile(tile, 1);
    tile.currentAngle = tile.targetAngle;
    tile.pulseTime = 0;
    if (!evaluateBoard(board).isSolved) return;
  }
}

/**
 * Generate a 100% solvable, never pre-solved infinite puzzle board.
 */
export function generateLevel({
  levelNumber = 1,
  mode = 'journey',
  themeId = null,
  lockedTheme = false,
  seed = null,
} = {}) {
  const rng = seed !== null ? createSeededRng(seed) : Math.random;
  const config = getLevelConfig(mode, levelNumber);
  const theme =
    lockedTheme && themeId
      ? getThemeById(themeId)
      : themeId && mode !== 'journey'
        ? getThemeById(themeId)
        : themeId && lockedTheme
          ? getThemeById(themeId)
          : getThemeForJourneyLevel(levelNumber);

  const resolvedTheme = lockedTheme && themeId ? getThemeById(themeId) : theme;
  const { cols, rows } = config;
  const path = createPathForBoard(config, rng);
  const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
  const pathSet = new Set(path.map((p) => `${p.x},${p.y}`));

  // Pick internal waypoint indices cleanly spaced along the path
  const waypointIndices = new Set();
  const internalCount = Math.max(0, path.length - 2);
  const desiredWaypoints = Math.min(config.waypoints || 0, Math.floor(internalCount / 2));
  if (desiredWaypoints === 1 && internalCount >= 1) {
    const mid = Math.floor(path.length / 2);
    waypointIndices.add(mid);
  } else if (desiredWaypoints >= 2 && internalCount >= 3) {
    waypointIndices.add(Math.max(1, Math.floor(path.length / 3)));
    waypointIndices.add(Math.min(path.length - 2, Math.floor((path.length * 2) / 3)));
  }

  // Build START tile
  const start = path[0];
  const afterStart = path[1];
  const startExitDir = directionBetween(start.x, start.y, afterStart.x, afterStart.y);
  grid[start.y][start.x] = createTile({
    x: start.x,
    y: start.y,
    type: TILE_TYPE.START,
    rotation: 0,
    solutionRotation: 0,
    locked: true,
    exitDir: startExitDir,
    onSolutionPath: true,
  });

  // Build END tile
  const end = path[path.length - 1];
  const beforeEnd = path[path.length - 2];
  const endEnterDir = directionBetween(end.x, end.y, beforeEnd.x, beforeEnd.y);
  grid[end.y][end.x] = createTile({
    x: end.x,
    y: end.y,
    type: TILE_TYPE.END,
    rotation: 0,
    solutionRotation: 0,
    locked: true,
    entryDir: endEnterDir,
    onSolutionPath: true,
  });

  // Build intermediate solution tiles
  let bridgeUsed = false;
  let dualCount = 0;
  let crossCount = 0;
  const solutionPath = [{ x: start.x, y: start.y }];

  for (let i = 1; i < path.length - 1; i += 1) {
    const prev = path[i - 1];
    const curr = path[i];
    const next = path[i + 1];

    const enterDir = directionBetween(curr.x, curr.y, prev.x, prev.y);
    const exitDir = directionBetween(curr.x, curr.y, next.x, next.y);
    let { type, rotation } = inferTileFromPorts(enterDir, exitDir);
    const isWaypoint = waypointIndices.has(i);
    let isBridge = false;

    if (!isWaypoint && type === TILE_TYPE.CURVE && config.allowDual && dualCount < 2 && rng() < 0.35) {
      type = TILE_TYPE.DUAL_CURVE;
      dualCount += 1;
    } else if (
      !isWaypoint &&
      type === TILE_TYPE.STRAIGHT &&
      resolvedTheme.hasRiver &&
      !bridgeUsed &&
      rng() < 0.65
    ) {
      isBridge = true;
      bridgeUsed = true;
    } else if (
      !isWaypoint &&
      !isBridge &&
      type === TILE_TYPE.STRAIGHT &&
      config.allowCross &&
      crossCount < 1 &&
      rng() < 0.35
    ) {
      type = TILE_TYPE.CROSS;
      crossCount += 1;
    }

    grid[curr.y][curr.x] = createTile({
      x: curr.x,
      y: curr.y,
      type,
      rotation,
      solutionRotation: rotation,
      locked: false,
      isWaypoint,
      isBridge,
      isWater: isBridge,
      onSolutionPath: true,
    });
    solutionPath.push({ x: curr.x, y: curr.y });
  }
  solutionPath.push({ x: end.x, y: end.y });

  // Fill remaining cells with scenery landmarks, river water, and distractor tracks
  const sceneryPool = resolvedTheme.sceneryKinds;
  let sceneryIdx = 0;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (grid[y][x]) continue;

      // Check if adjacent to a bridge perpendicularly so the river looks continuous
      let nearRiver = false;
      for (let d = 0; d < 4; d += 1) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && grid[ny][nx]?.isBridge) {
          // If bridge runs vertically (rotation 0), river flows East/West
          const bridgeVert = grid[ny][nx].solutionRotation % 2 === 0;
          const isPerp = bridgeVert ? d === 1 || d === 3 : d === 0 || d === 2;
          if (isPerp) nearRiver = true;
        }
      }

      if (nearRiver) {
        grid[y][x] = createTile({
          x,
          y,
          type: TILE_TYPE.SCENERY,
          locked: true,
          isWater: true,
          sceneryKind: 'river_bank',
        });
        continue;
      }

      // Check if adjacent to path so distractor tracks look believable
      let touchesPath = false;
      for (let d = 0; d < 4; d += 1) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (pathSet.has(`${nx},${ny}`)) {
          touchesPath = true;
          break;
        }
      }

      const placeTrack = touchesPath
        ? rng() < config.distractorRatio
        : rng() < config.distractorRatio * 0.4;

      if (placeTrack) {
        const trackRoll = rng();
        const dType =
          trackRoll < 0.62
            ? TILE_TYPE.CURVE
            : trackRoll < 0.92
              ? TILE_TYPE.STRAIGHT
              : TILE_TYPE.DUAL_CURVE;
        const rot = randInt(rng, 0, 3);
        grid[y][x] = createTile({
          x,
          y,
          type: dType,
          rotation: rot,
          solutionRotation: rot,
          locked: false,
          onSolutionPath: false,
        });
      } else {
        const kind = sceneryPool[sceneryIdx % sceneryPool.length];
        sceneryIdx += 1;
        grid[y][x] = createTile({
          x,
          y,
          type: TILE_TYPE.SCENERY,
          locked: true,
          sceneryKind: kind,
        });
      }
    }
  }

  const board = {
    levelNumber,
    mode,
    cols,
    rows,
    theme: resolvedTheme,
    grid,
    solutionPath,
    movesCount: 0,
    hintsUsed: 0,
  };

  // Sanity check that solved orientation passes evaluation
  const solvedCheck = evaluateBoard(board);
  if (!solvedCheck.isSolved) {
    throw new Error(`Generated level ${levelNumber} failed solved sanity check: ${solvedCheck.reason}`);
  }

  // Scramble rotatable tiles and verify initial state is NOT pre-solved
  scrambleBoard(board, rng);

  return board;
}

/**
 * Find the next rotatable tile along the canonical solution path that isn't aligned yet.
 */
export function getHintTile(board) {
  if (!board || !board.solutionPath) return null;
  for (const step of board.solutionPath) {
    const tile = board.grid[step.y][step.x];
    if (isRotatableTrack(tile) && !isTileAlignedToSolution(tile)) {
      return tile;
    }
  }
  return null;
}

/**
 * Temporarily verify that setting all tiles to their solutionRotation solves the board.
 */
export function verifySolutionExists(board) {
  const backup = [];
  for (let y = 0; y < board.rows; y += 1) {
    for (let x = 0; x < board.cols; x += 1) {
      const t = board.grid[y][x];
      if (isRotatableTrack(t)) {
        backup.push({ tile: t, rot: t.rotation, c: t.currentAngle, target: t.targetAngle });
        t.rotation = t.solutionRotation;
      }
    }
  }
  const result = evaluateBoard(board);
  for (const item of backup) {
    item.tile.rotation = item.rot;
    item.tile.currentAngle = item.c;
    item.tile.targetAngle = item.target;
  }
  return result.isSolved;
}
