import { DIR_DX, DIR_DY, OPPOSITE_DIR, TILE_TYPE } from './constants.js';
import { findExitPorts } from './tiles.js';

/**
 * Format an undirected edge key inside a cell so branch / cross tracks highlight active branches accurately.
 */
export function makePairKey(x, y, portA, portB) {
  const lo = Math.min(portA, portB);
  const hi = Math.max(portA, portB);
  return `${x},${y},${lo}-${hi}`;
}

/**
 * Smart BFS railway router for a single train.
 * "只要條路通，火車一定返到屋企" — automatically chooses valid branches at TEE / FOUR_WAY switches,
 * handles cycles / balloon reversing loops without infinite looping, and routes through any assigned waypoints.
 */
function solveSingleTrain(board, startTile, endTile, trainWaypoints) {
  const { cols, rows, grid } = board;
  const trainIndex = startTile.trainIndex ?? 0;

  const wpIndexMap = new Map();
  trainWaypoints.forEach((wp, idx) => {
    wpIndexMap.set(`${wp.x},${wp.y}`, idx);
  });
  const totalWaypoints = trainWaypoints.length;
  const fullWpMask = (1 << totalWaypoints) - 1;

  const reachableTiles = new Set();
  const reachablePairs = new Set();
  const visitedWaypointsReachable = new Set();

  reachableTiles.add(`${startTile.x},${startTile.y}`);

  const sx = startTile.x + DIR_DX[startTile.exitDir];
  const sy = startTile.y + DIR_DY[startTile.exitDir];

  const baseResult = {
    trainIndex,
    startTile,
    endTile,
    isSolved: false,
    reachedEnd: false,
    reason: 'open_end',
    routeSteps: [
      {
        x: startTile.x,
        y: startTile.y,
        type: startTile.type,
        enterDir: null,
        exitDir: startTile.exitDir,
        isStart: true,
        isEnd: false,
        isWaypoint: false,
      },
    ],
    reachableTiles,
    reachablePairs,
    routeTiles: new Set([`${startTile.x},${startTile.y}`]),
    routePairs: new Set(),
    visitedWaypoints: visitedWaypointsReachable,
    totalWaypoints,
    missingWaypoints: totalWaypoints,
  };

  if (sx < 0 || sx >= cols || sy < 0 || sy >= rows) {
    baseResult.reason = 'out_of_bounds';
    return baseResult;
  }

  const firstEnterDir = OPPOSITE_DIR[startTile.exitDir];
  const firstTile = grid[sy][sx];
  if (!firstTile) {
    baseResult.reason = 'empty';
    return baseResult;
  }

  // Handle immediate adjacent END station (edge case)
  if (firstTile === endTile) {
    if (endTile.entryDir === firstEnterDir && fullWpMask === 0) {
      reachableTiles.add(`${endTile.x},${endTile.y}`);
      baseResult.routeTiles.add(`${endTile.x},${endTile.y}`);
      baseResult.routeSteps.push({
        x: endTile.x,
        y: endTile.y,
        type: endTile.type,
        enterDir: firstEnterDir,
        exitDir: null,
        isStart: false,
        isEnd: true,
        isWaypoint: false,
      });
      baseResult.isSolved = true;
      baseResult.reachedEnd = true;
      baseResult.reason = 'solved';
      baseResult.missingWaypoints = 0;
    } else {
      baseResult.reason = 'wrong_end_port';
    }
    return baseResult;
  }

  if (
    firstTile.type === TILE_TYPE.START ||
    firstTile.type === TILE_TYPE.END ||
    firstTile.type === TILE_TYPE.SCENERY
  ) {
    baseResult.reason = 'blocked';
    return baseResult;
  }

  const initialExits = findExitPorts(firstTile, firstEnterDir);
  if (initialExits.length === 0) {
    baseResult.reason = 'disconnected';
    return baseResult;
  }

  // BFS queue over directed states (x, y, enterDir, wpMask)
  let initMask = 0;
  const firstWpIdx = wpIndexMap.get(`${sx},${sy}`);
  if (firstWpIdx !== undefined) {
    initMask |= 1 << firstWpIdx;
    visitedWaypointsReachable.add(`${sx},${sy}`);
  }

  const queue = [];
  const visited = new Set();

  const startNode = {
    x: sx,
    y: sy,
    enterDir: firstEnterDir,
    wpMask: initMask,
    parent: null,
    parentExitDir: startTile.exitDir,
  };
  queue.push(startNode);
  visited.add(`${sx},${sy},${firstEnterDir},${initMask}`);
  reachableTiles.add(`${sx},${sy}`);

  let solvedEndNode = null;
  let reachedEndAnyMask = false;

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head];
    head += 1;

    const tile = grid[curr.y][curr.x];
    const exits = findExitPorts(tile, curr.enterDir);

    for (const exitDir of exits) {
      reachablePairs.add(makePairKey(curr.x, curr.y, curr.enterDir, exitDir));

      const nx = curr.x + DIR_DX[exitDir];
      const ny = curr.y + DIR_DY[exitDir];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;

      const nextTile = grid[ny][nx];
      if (!nextTile) continue;

      const nextEnterDir = OPPOSITE_DIR[exitDir];

      if (nextTile === endTile) {
        if (endTile.entryDir === nextEnterDir) {
          reachedEndAnyMask = true;
          reachableTiles.add(`${nx},${ny}`);
          if (curr.wpMask === fullWpMask && !solvedEndNode) {
            solvedEndNode = {
              x: nx,
              y: ny,
              enterDir: nextEnterDir,
              wpMask: curr.wpMask,
              parent: curr,
              parentExitDir: exitDir,
              isEnd: true,
            };
          }
        }
        continue;
      }

      if (
        nextTile.type === TILE_TYPE.START ||
        nextTile.type === TILE_TYPE.END ||
        nextTile.type === TILE_TYPE.SCENERY
      ) {
        continue;
      }

      const nextExits = findExitPorts(nextTile, nextEnterDir);
      if (nextExits.length === 0) continue;

      let nextMask = curr.wpMask;
      const wpIdx = wpIndexMap.get(`${nx},${ny}`);
      if (wpIdx !== undefined) {
        nextMask |= 1 << wpIdx;
        visitedWaypointsReachable.add(`${nx},${ny}`);
      }

      const key = `${nx},${ny},${nextEnterDir},${nextMask}`;
      if (visited.has(key)) continue;
      visited.add(key);
      reachableTiles.add(`${nx},${ny}`);

      queue.push({
        x: nx,
        y: ny,
        enterDir: nextEnterDir,
        wpMask: nextMask,
        parent: curr,
        parentExitDir: exitDir,
      });
    }
  }

  if (solvedEndNode) {
    // Reconstruct shortest path from START -> ... -> END
    const chain = [];
    let ptr = solvedEndNode;
    while (ptr) {
      chain.push(ptr);
      ptr = ptr.parent;
    }
    chain.reverse();

    const routeSteps = [
      {
        x: startTile.x,
        y: startTile.y,
        type: startTile.type,
        enterDir: null,
        exitDir: startTile.exitDir,
        isStart: true,
        isEnd: false,
        isWaypoint: false,
      },
    ];
    const routeTiles = new Set([`${startTile.x},${startTile.y}`]);
    const routePairs = new Set();

    for (let i = 0; i < chain.length; i += 1) {
      const node = chain[i];
      const nextNode = chain[i + 1];
      const tile = grid[node.y][node.x];
      routeTiles.add(`${node.x},${node.y}`);

      if (node.isEnd) {
        routeSteps.push({
          x: node.x,
          y: node.y,
          type: tile.type,
          enterDir: node.enterDir,
          exitDir: null,
          isStart: false,
          isEnd: true,
          isWaypoint: false,
        });
      } else {
        const exitDir = nextNode.parentExitDir;
        routePairs.add(makePairKey(node.x, node.y, node.enterDir, exitDir));
        routeSteps.push({
          x: node.x,
          y: node.y,
          type: tile.type,
          enterDir: node.enterDir,
          exitDir,
          isStart: false,
          isEnd: false,
          isWaypoint: Boolean(tile.isWaypoint),
        });
      }
    }

    return {
      trainIndex,
      startTile,
      endTile,
      isSolved: true,
      reachedEnd: true,
      reason: 'solved',
      routeSteps,
      reachableTiles,
      reachablePairs,
      routeTiles,
      routePairs,
      visitedWaypoints: new Set(trainWaypoints.map((w) => `${w.x},${w.y}`)),
      totalWaypoints,
      missingWaypoints: 0,
    };
  }

  baseResult.reachedEnd = reachedEndAnyMask;
  baseResult.reason = reachedEndAnyMask ? 'missing_waypoints' : 'disconnected';
  baseResult.missingWaypoints = Math.max(0, totalWaypoints - visitedWaypointsReachable.size);
  return baseResult;
}

/**
 * Evaluate the entire railway network for 1 or 2+ trains.
 * A board is solved when EVERY train has an unbroken smart-routed path home to its matching END station.
 */
export function evaluateBoard(board) {
  const { cols, rows, grid } = board;
  const startsByTrain = new Map();
  const endsByTrain = new Map();
  const waypointsByTrain = new Map();
  let totalWaypoints = 0;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const tile = grid[y][x];
      if (!tile) continue;
      if (tile.type === TILE_TYPE.START) {
        startsByTrain.set(tile.trainIndex ?? 0, tile);
      } else if (tile.type === TILE_TYPE.END) {
        endsByTrain.set(tile.trainIndex ?? 0, tile);
      }
      if (tile.isWaypoint) {
        totalWaypoints += 1;
        const tIdx = tile.waypointTrainIndex ?? 0;
        if (!waypointsByTrain.has(tIdx)) waypointsByTrain.set(tIdx, []);
        waypointsByTrain.get(tIdx).push(tile);
      }
    }
  }

  const trainIndices = Array.from(startsByTrain.keys()).sort((a, b) => a - b);
  const trains = [];
  const energizedTiles = new Set();
  const energizedPairs = new Set();
  const solvedPairs = new Set();
  const visitedWaypoints = new Set();
  const pairOwnerMap = new Map(); // pairKey -> Set<trainIndex> (all BFS reachable)
  const solvedPairOwnerMap = new Map(); // pairKey -> Set<trainIndex> (solved route segments)
  const activePairOwnerMap = new Map(); // pairKey -> Set<trainIndex> (solved routes + unsolved reachable)

  for (const tIdx of trainIndices) {
    const startTile = startsByTrain.get(tIdx);
    const endTile = endsByTrain.get(tIdx);
    const wps = waypointsByTrain.get(tIdx) || [];

    if (!startTile || !endTile) {
      trains.push({
        trainIndex: tIdx,
        startTile,
        endTile,
        isSolved: false,
        reachedEnd: false,
        reason: 'missing_station',
        routeSteps: [],
        reachableTiles: new Set(),
        reachablePairs: new Set(),
        routeTiles: new Set(),
        routePairs: new Set(),
        visitedWaypoints: new Set(),
        totalWaypoints: wps.length,
        missingWaypoints: wps.length,
      });
      continue;
    }

    const res = solveSingleTrain(board, startTile, endTile, wps);
    trains.push(res);

    for (const tk of res.reachableTiles) energizedTiles.add(tk);
    for (const pk of res.reachablePairs) {
      energizedPairs.add(pk);
      if (!pairOwnerMap.has(pk)) pairOwnerMap.set(pk, new Set());
      pairOwnerMap.get(pk).add(tIdx);
    }
    for (const spk of res.routePairs) {
      solvedPairs.add(spk);
      if (!solvedPairOwnerMap.has(spk)) solvedPairOwnerMap.set(spk, new Set());
      solvedPairOwnerMap.get(spk).add(tIdx);
    }
    const activeSet = res.isSolved ? res.routePairs : res.reachablePairs;
    for (const apk of activeSet) {
      if (!activePairOwnerMap.has(apk)) activePairOwnerMap.set(apk, new Set());
      activePairOwnerMap.get(apk).add(tIdx);
    }
    for (const wp of res.visitedWaypoints) visitedWaypoints.add(wp);
  }

  const solvedCount = trains.filter((t) => t.isSolved).length;
  const isSolved = trains.length > 0 && solvedCount === trains.length;
  const missingWaypoints = trains.reduce((acc, t) => acc + t.missingWaypoints, 0);

  return {
    isSolved,
    solvedCount,
    totalTrains: trains.length,
    trains,
    reachedEnd: trains.length > 0 && trains.every((t) => t.reachedEnd),
    reason: isSolved ? 'solved' : trains.find((t) => !t.isSolved)?.reason || 'missing_station',
    routeSteps: trains[0]?.routeSteps || [],
    energizedTiles,
    energizedPairs,
    solvedPairs,
    pairOwnerMap,
    solvedPairOwnerMap,
    activePairOwnerMap,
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
 * Convert a train's solved routeSteps into a continuous arc-length parameterized spline
 * in grid space (x = East, y = South) with exact quarter-circle geometry on 90-degree bends.
 */
export function buildTrainSpline(routeSteps, cellSize = 1) {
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
      const cornerX =
        (step.x + 0.5 + 0.5 * (DIR_DX[step.enterDir] + DIR_DX[step.exitDir])) * cellSize;
      const cornerY =
        (step.y + 0.5 + 0.5 * (DIR_DY[step.enterDir] + DIR_DY[step.exitDir])) * cellSize;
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
