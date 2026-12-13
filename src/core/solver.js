import { DIR_DX, DIR_DY, OPPOSITE_DIR, TILE_TYPE } from './constants.js';
import { findExitPort } from './tiles.js';

/**
 * Format an undirected edge key inside a cell so dual curves / cross tracks highlight only the active branch.
 */
export function makePairKey(x, y, portA, portB) {
  const lo = Math.min(portA, portB);
  const hi = Math.max(portA, portB);
  return `${x},${y},${lo}-${hi}`;
}

/**
 * Trace the railway network starting from the START station.
 * Accepts any valid player-built path that visits all waypoints and enters END from its entryDir.
 */
export function evaluateBoard(board) {
  const { cols, rows, grid } = board;
  let startTile = null;
  let endTile = null;
  let totalWaypoints = 0;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const tile = grid[y][x];
      if (!tile) continue;
      if (tile.type === TILE_TYPE.START) startTile = tile;
      if (tile.type === TILE_TYPE.END) endTile = tile;
      if (tile.isWaypoint) totalWaypoints += 1;
    }
  }

  const energizedTiles = new Set();
  const energizedPairs = new Set();
  const visitedWaypoints = new Set();
  const routeSteps = [];

  if (!startTile || !endTile) {
    return {
      isSolved: false,
      reachedEnd: false,
      reason: 'missing_station',
      routeSteps,
      energizedTiles,
      energizedPairs,
      visitedWaypoints,
      totalWaypoints,
      missingWaypoints: totalWaypoints,
    };
  }

  energizedTiles.add(`${startTile.x},${startTile.y}`);
  routeSteps.push({
    x: startTile.x,
    y: startTile.y,
    type: startTile.type,
    enterDir: null,
    exitDir: startTile.exitDir,
    isStart: true,
    isEnd: false,
    isWaypoint: false,
  });

  const visitedStates = new Set();
  let cx = startTile.x;
  let cy = startTile.y;
  let outDir = startTile.exitDir;
  let reachedEnd = false;
  let reason = 'open_end';
  const maxSteps = cols * rows * 4 + 4;

  for (let step = 0; step < maxSteps; step += 1) {
    const nx = cx + DIR_DX[outDir];
    const ny = cy + DIR_DY[outDir];

    if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) {
      reason = 'out_of_bounds';
      break;
    }

    const enterDir = OPPOSITE_DIR[outDir];
    const stateKey = `${nx},${ny},${enterDir}`;
    if (visitedStates.has(stateKey)) {
      reason = 'loop';
      break;
    }
    visitedStates.add(stateKey);

    const nextTile = grid[ny][nx];
    if (!nextTile) {
      reason = 'empty';
      break;
    }

    if (nextTile.type === TILE_TYPE.END) {
      if (nextTile.entryDir === enterDir) {
        energizedTiles.add(`${nx},${ny}`);
        routeSteps.push({
          x: nx,
          y: ny,
          type: nextTile.type,
          enterDir,
          exitDir: null,
          isStart: false,
          isEnd: true,
          isWaypoint: false,
        });
        reachedEnd = true;
        reason = visitedWaypoints.size === totalWaypoints ? 'solved' : 'missing_waypoints';
      } else {
        reason = 'wrong_end_port';
      }
      break;
    }

    if (nextTile.type === TILE_TYPE.START || nextTile.type === TILE_TYPE.SCENERY) {
      reason = 'blocked';
      break;
    }

    const nextOutDir = findExitPort(nextTile, enterDir);
    if (nextOutDir === null) {
      reason = 'disconnected';
      break;
    }

    energizedTiles.add(`${nx},${ny}`);
    energizedPairs.add(makePairKey(nx, ny, enterDir, nextOutDir));
    if (nextTile.isWaypoint) {
      visitedWaypoints.add(`${nx},${ny}`);
    }

    routeSteps.push({
      x: nx,
      y: ny,
      type: nextTile.type,
      enterDir,
      exitDir: nextOutDir,
      isStart: false,
      isEnd: false,
      isWaypoint: Boolean(nextTile.isWaypoint),
    });

    cx = nx;
    cy = ny;
    outDir = nextOutDir;
  }

  const missingWaypoints = Math.max(0, totalWaypoints - visitedWaypoints.size);
  const isSolved = reachedEnd && missingWaypoints === 0;

  return {
    isSolved,
    reachedEnd,
    reason,
    routeSteps,
    energizedTiles,
    energizedPairs,
    visitedWaypoints,
    totalWaypoints,
    missingWaypoints,
  };
}

function edgePoint(x, y, dir, cellSize) {
  return {
    x: (x + 0.5 + 0.5 * DIR_DX[dir]) * cellSize,
    y: (y + 0.5 + 0.5 * DIR_DY[dir]) * cellSize,
  };
}

function normalizeDeltaAngle(da) {
  let d = da;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Convert solved route steps into a continuous arc-length parameterized spline
 * with exact quarter-circle geometry for 90-degree bends and straight interpolation for straight sections.
 */
export function buildTrainSpline(routeSteps, cellSize) {
  const segments = [];
  let totalLength = 0;

  for (const step of routeSteps) {
    const cx = (step.x + 0.5) * cellSize;
    const cy = (step.y + 0.5) * cellSize;

    if (step.isStart) {
      const p0 = { x: cx, y: cy };
      const p1 = edgePoint(step.x, step.y, step.exitDir, cellSize);
      const len = cellSize * 0.5;
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      segments.push({
        kind: 'line',
        x0: p0.x,
        y0: p0.y,
        x1: p1.x,
        y1: p1.y,
        angle,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;
      continue;
    }

    if (step.isEnd) {
      const p0 = edgePoint(step.x, step.y, step.enterDir, cellSize);
      const p1 = { x: cx, y: cy };
      const len = cellSize * 0.5;
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      segments.push({
        kind: 'line',
        x0: p0.x,
        y0: p0.y,
        x1: p1.x,
        y1: p1.y,
        angle,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;
      continue;
    }

    const p0 = edgePoint(step.x, step.y, step.enterDir, cellSize);
    const p1 = edgePoint(step.x, step.y, step.exitDir, cellSize);

    if ((step.enterDir + 2) % 4 === step.exitDir) {
      // Straight segment
      const len = cellSize;
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      segments.push({
        kind: 'line',
        x0: p0.x,
        y0: p0.y,
        x1: p1.x,
        y1: p1.y,
        angle,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;
    } else {
      // 90-degree circular arc centered at shared tile corner
      const cornerX = (step.x + 0.5 + 0.5 * (DIR_DX[step.enterDir] + DIR_DX[step.exitDir])) * cellSize;
      const cornerY = (step.y + 0.5 + 0.5 * (DIR_DY[step.enterDir] + DIR_DY[step.exitDir])) * cellSize;
      const radius = cellSize * 0.5;
      const a0 = Math.atan2(p0.y - cornerY, p0.x - cornerX);
      const a1 = Math.atan2(p1.y - cornerY, p1.x - cornerX);
      const da = normalizeDeltaAngle(a1 - a0);
      const len = radius * Math.abs(da);
      segments.push({
        kind: 'arc',
        cornerX,
        cornerY,
        radius,
        a0,
        da,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;
    }
  }

  function sampleSegment(seg, tRaw) {
    const t = Math.max(0, Math.min(1, tRaw));
    if (seg.kind === 'line') {
      return {
        x: seg.x0 + (seg.x1 - seg.x0) * t,
        y: seg.y0 + (seg.y1 - seg.y0) * t,
        angle: seg.angle,
      };
    }
    const a = seg.a0 + seg.da * t;
    return {
      x: seg.cornerX + seg.radius * Math.cos(a),
      y: seg.cornerY + seg.radius * Math.sin(a),
      angle: Math.atan2(seg.da * Math.cos(a), -seg.da * Math.sin(a)),
    };
  }

  function sampleAtDistance(s) {
    if (segments.length === 0) {
      return { x: 0, y: 0, angle: 0 };
    }
    if (s <= 0) {
      const first = segments[0];
      const base = sampleSegment(first, 0);
      return {
        x: base.x + Math.cos(base.angle) * s,
        y: base.y + Math.sin(base.angle) * s,
        angle: base.angle,
      };
    }
    if (s >= totalLength) {
      const last = segments[segments.length - 1];
      return sampleSegment(last, 1);
    }
    // Binary search for segment containing s
    let lo = 0;
    let hi = segments.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const seg = segments[mid];
      if (s < seg.startDist) {
        hi = mid - 1;
      } else if (s > seg.startDist + seg.length && mid < segments.length - 1) {
        lo = mid + 1;
      } else {
        const t = seg.length > 0 ? (s - seg.startDist) / seg.length : 0;
        return sampleSegment(seg, t);
      }
    }
    const last = segments[segments.length - 1];
    return sampleSegment(last, 1);
  }

  return {
    segments,
    totalLength,
    sampleAtDistance,
  };
}
