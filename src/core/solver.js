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

function popcount(mask) {
  let n = mask;
  let c = 0;
  while (n) {
    n &= n - 1;
    c += 1;
  }
  return c;
}

/**
 * Smart BFS railway router for a single train.
 * "只要條路通，火車一定返到屋企" — automatically chooses valid branches at TEE / FOUR_WAY switches,
 * handles cycles / balloon reversing loops without infinite looping, traverses paired mountain tunnels
 * bidirectionally, routes through mandatory waypoints, and happily detours through connected optional
 * bonus gifts without ever requiring them to clear the level.
 */
function solveSingleTrain(
  board,
  startTile,
  endTile,
  trainWaypoints,
  tunnelPeerMap = new Map(),
  giftIndexMap = new Map()
) {
  const { cols, rows, grid } = board;
  const trainIndex = startTile.trainIndex ?? 0;

  const wpIndexMap = new Map();
  trainWaypoints.forEach((wp, idx) => {
    wpIndexMap.set(`${wp.x},${wp.y}`, idx);
  });
  const totalWaypoints = Math.min(4, trainWaypoints.length);
  const fullWpMask = (1 << totalWaypoints) - 1;

  const totalGiftsTracked = Math.min(4, giftIndexMap.size);

  const reachableTiles = new Set();
  const reachablePairs = new Set();
  const reachableTunnels = new Set();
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
    reachableTunnels,
    routeTiles: new Set([`${startTile.x},${startTile.y}`]),
    routePairs: new Set(),
    routeTunnels: new Set(),
    visitedWaypoints: visitedWaypointsReachable,
    totalWaypoints,
    missingWaypoints: totalWaypoints,
    collectedGiftsCount: 0,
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

  const maskCount = 1 << (totalWaypoints + totalGiftsTracked);
  const visitedSize = cols * rows * 5 * maskCount;
  const useBitset = visitedSize <= 250000;
  const visitedArr = useBitset ? new Uint8Array(visitedSize) : null;
  const visitedSet = useBitset ? null : new Set();

  const markVisited = (x, y, dirSlot, wpMask, giftMask) => {
    const combo = (wpMask << totalGiftsTracked) | giftMask;
    if (useBitset) {
      const idx = ((y * cols + x) * 5 + dirSlot) * maskCount + combo;
      if (visitedArr[idx]) return false;
      visitedArr[idx] = 1;
      return true;
    }
    const key = `${x},${y},${dirSlot},${combo}`;
    if (visitedSet.has(key)) return false;
    visitedSet.add(key);
    return true;
  };

  const queue = [];

  if (firstTile.type === TILE_TYPE.TUNNEL) {
    if (firstTile.entryDir !== firstEnterDir) {
      baseResult.reason = 'blocked';
      return baseResult;
    }
    const peer = tunnelPeerMap.get(`${sx},${sy}`);
    if (!peer) {
      baseResult.reason = 'disconnected';
      return baseResult;
    }
    reachableTiles.add(`${sx},${sy}`);
    reachableTiles.add(`${peer.x},${peer.y}`);
    if (firstTile.tunnelPairId !== null && firstTile.tunnelPairId !== undefined) {
      reachableTunnels.add(firstTile.tunnelPairId);
    }
    markVisited(peer.x, peer.y, 4, 0, 0);
    queue.push({
      x: peer.x,
      y: peer.y,
      enterDir: OPPOSITE_DIR[peer.entryDir],
      wpMask: 0,
      giftMask: 0,
      depth: 1,
      parent: null,
      parentExitDir: startTile.exitDir,
      isTunnelExitNode: true,
      tunnelEnterTile: firstTile,
      tunnelExitTile: peer,
      tunnelPairId: firstTile.tunnelPairId,
    });
  } else {
    const initialExits = findExitPorts(firstTile, firstEnterDir);
    if (initialExits.length === 0) {
      baseResult.reason = 'disconnected';
      return baseResult;
    }

    let initWpMask = 0;
    const firstWpIdx = wpIndexMap.get(`${sx},${sy}`);
    if (firstWpIdx !== undefined && firstWpIdx < totalWaypoints) {
      initWpMask |= 1 << firstWpIdx;
      visitedWaypointsReachable.add(`${sx},${sy}`);
    }
    let initGiftMask = 0;
    const firstGiftIdx = giftIndexMap.get(`${sx},${sy}`);
    if (firstGiftIdx !== undefined && firstGiftIdx < totalGiftsTracked) {
      initGiftMask |= 1 << firstGiftIdx;
    }

    markVisited(sx, sy, firstEnterDir, initWpMask, initGiftMask);
    reachableTiles.add(`${sx},${sy}`);
    queue.push({
      x: sx,
      y: sy,
      enterDir: firstEnterDir,
      wpMask: initWpMask,
      giftMask: initGiftMask,
      depth: 1,
      parent: null,
      parentExitDir: startTile.exitDir,
      isTunnelExitNode: false,
    });
  }

  let solvedEndNode = null;
  let bestSolvedGiftCount = -1;
  let firstSolvedDepth = null;
  let reachedEndAnyMask = false;

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head];
    head += 1;

    // Once solved, allow modest detours (+10 steps) to scoop up connected optional bonus gifts,
    // or stop immediately if we already collected every tracked gift on the board.
    if (firstSolvedDepth !== null) {
      if (bestSolvedGiftCount >= totalGiftsTracked) break;
      if (curr.depth > firstSolvedDepth + 10) break;
    }

    const tile = grid[curr.y][curr.x];
    const exits = curr.isTunnelExitNode
      ? [curr.tunnelExitTile.entryDir]
      : findExitPorts(tile, curr.enterDir);

    for (const exitDir of exits) {
      if (!curr.isTunnelExitNode) {
        reachablePairs.add(makePairKey(curr.x, curr.y, curr.enterDir, exitDir));
      }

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
          if (curr.wpMask === fullWpMask) {
            const solDepth = curr.depth + 1;
            if (firstSolvedDepth === null) firstSolvedDepth = solDepth;
            const gCount = popcount(curr.giftMask);
            if (!solvedEndNode || gCount > bestSolvedGiftCount) {
              bestSolvedGiftCount = gCount;
              solvedEndNode = {
                x: nx,
                y: ny,
                enterDir: nextEnterDir,
                wpMask: curr.wpMask,
                giftMask: curr.giftMask,
                depth: solDepth,
                parent: curr,
                parentExitDir: exitDir,
                isEnd: true,
              };
            }
          }
        }
        continue;
      }

      if (nextTile.type === TILE_TYPE.TUNNEL) {
        if (nextTile.entryDir !== nextEnterDir) continue;
        const peer = tunnelPeerMap.get(`${nx},${ny}`);
        if (!peer) continue;
        reachableTiles.add(`${nx},${ny}`);
        reachableTiles.add(`${peer.x},${peer.y}`);
        if (nextTile.tunnelPairId !== null && nextTile.tunnelPairId !== undefined) {
          reachableTunnels.add(nextTile.tunnelPairId);
        }
        if (!markVisited(peer.x, peer.y, 4, curr.wpMask, curr.giftMask)) continue;
        queue.push({
          x: peer.x,
          y: peer.y,
          enterDir: OPPOSITE_DIR[peer.entryDir],
          wpMask: curr.wpMask,
          giftMask: curr.giftMask,
          depth: curr.depth + 1,
          parent: curr,
          parentExitDir: exitDir,
          isTunnelExitNode: true,
          tunnelEnterTile: nextTile,
          tunnelExitTile: peer,
          tunnelPairId: nextTile.tunnelPairId,
        });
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

      let nextWpMask = curr.wpMask;
      const wpIdx = wpIndexMap.get(`${nx},${ny}`);
      if (wpIdx !== undefined && wpIdx < totalWaypoints) {
        nextWpMask |= 1 << wpIdx;
        visitedWaypointsReachable.add(`${nx},${ny}`);
      }

      let nextGiftMask = curr.giftMask;
      const giftIdx = giftIndexMap.get(`${nx},${ny}`);
      if (giftIdx !== undefined && giftIdx < totalGiftsTracked) {
        nextGiftMask |= 1 << giftIdx;
      }

      if (!markVisited(nx, ny, nextEnterDir, nextWpMask, nextGiftMask)) continue;
      reachableTiles.add(`${nx},${ny}`);

      queue.push({
        x: nx,
        y: ny,
        enterDir: nextEnterDir,
        wpMask: nextWpMask,
        giftMask: nextGiftMask,
        depth: curr.depth + 1,
        parent: curr,
        parentExitDir: exitDir,
        isTunnelExitNode: false,
      });
    }
  }

  if (solvedEndNode) {
    // Reconstruct optimal path from START -> ... -> END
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
    const routeTunnels = new Set();

    for (let i = 0; i < chain.length; i += 1) {
      const node = chain[i];
      const nextNode = chain[i + 1];

      if (node.isEnd) {
        const tile = grid[node.y][node.x];
        routeTiles.add(`${node.x},${node.y}`);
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
      } else if (node.isTunnelExitNode) {
        const enterTile = node.tunnelEnterTile;
        const exitTile = node.tunnelExitTile;
        routeTiles.add(`${enterTile.x},${enterTile.y}`);
        routeTiles.add(`${exitTile.x},${exitTile.y}`);
        if (node.tunnelPairId !== null && node.tunnelPairId !== undefined) {
          routeTunnels.add(node.tunnelPairId);
        }
        routeSteps.push({
          x: enterTile.x,
          y: enterTile.y,
          type: TILE_TYPE.TUNNEL,
          enterDir: enterTile.entryDir,
          exitDir: null,
          isStart: false,
          isEnd: false,
          isWaypoint: false,
          isTunnelEnter: true,
          isTunnelExit: false,
          tunnelPairId: node.tunnelPairId,
        });
        routeSteps.push({
          x: exitTile.x,
          y: exitTile.y,
          type: TILE_TYPE.TUNNEL,
          enterDir: null,
          exitDir: exitTile.entryDir,
          isStart: false,
          isEnd: false,
          isWaypoint: false,
          isTunnelEnter: false,
          isTunnelExit: true,
          tunnelPairId: node.tunnelPairId,
        });
      } else {
        const tile = grid[node.y][node.x];
        routeTiles.add(`${node.x},${node.y}`);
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
          hasBonusGift: Boolean(tile.bonusGift),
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
      reachableTunnels,
      routeTiles,
      routePairs,
      routeTunnels,
      visitedWaypoints: new Set(trainWaypoints.map((w) => `${w.x},${w.y}`)),
      totalWaypoints,
      missingWaypoints: 0,
      collectedGiftsCount: Math.max(0, bestSolvedGiftCount),
    };
  }

  baseResult.reachedEnd = reachedEndAnyMask;
  baseResult.reason = reachedEndAnyMask ? 'missing_waypoints' : 'disconnected';
  baseResult.missingWaypoints = Math.max(0, totalWaypoints - visitedWaypointsReachable.size);
  return baseResult;
}

/**
 * Evaluate the entire railway network for 1 to 5 trains, including paired mountain tunnels
 * and optional bonus gifts.
 * A board is solved when EVERY train has an unbroken smart-routed path home to its matching END station.
 */
export function evaluateBoard(board) {
  const { cols, rows, grid } = board;
  const startsByTrain = new Map();
  const endsByTrain = new Map();
  const waypointsByTrain = new Map();
  const tunnelsByPair = new Map();
  const giftKeys = new Set();
  const giftIndexMap = new Map();
  let totalWaypoints = 0;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const tile = grid[y][x];
      if (!tile) continue;
      if (tile.type === TILE_TYPE.START) {
        startsByTrain.set(tile.trainIndex ?? 0, tile);
      } else if (tile.type === TILE_TYPE.END) {
        endsByTrain.set(tile.trainIndex ?? 0, tile);
      } else if (tile.type === TILE_TYPE.TUNNEL && tile.tunnelPairId !== null && tile.tunnelPairId !== undefined) {
        if (!tunnelsByPair.has(tile.tunnelPairId)) tunnelsByPair.set(tile.tunnelPairId, []);
        tunnelsByPair.get(tile.tunnelPairId).push(tile);
      }
      if (tile.isWaypoint) {
        totalWaypoints += 1;
        const tIdx = tile.waypointTrainIndex ?? 0;
        if (!waypointsByTrain.has(tIdx)) waypointsByTrain.set(tIdx, []);
        waypointsByTrain.get(tIdx).push(tile);
      }
      if (tile.bonusGift) {
        const gk = `${x},${y}`;
        giftIndexMap.set(gk, giftKeys.size);
        giftKeys.add(gk);
      }
    }
  }

  const tunnelPeerMap = new Map();
  for (const pairTiles of tunnelsByPair.values()) {
    if (pairTiles.length === 2) {
      const [a, b] = pairTiles;
      tunnelPeerMap.set(`${a.x},${a.y}`, b);
      tunnelPeerMap.set(`${b.x},${b.y}`, a);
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
  const tunnelOwnerMap = new Map(); // tunnelPairId -> Set<trainIndex> (reachable)
  const solvedTunnelOwnerMap = new Map(); // tunnelPairId -> Set<trainIndex> (solved routes)
  const activeTunnelOwnerMap = new Map(); // tunnelPairId -> Set<trainIndex> (solved routes + unsolved reachable)
  const solvedGiftKeys = new Set();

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
        reachableTunnels: new Set(),
        routeTiles: new Set(),
        routePairs: new Set(),
        routeTunnels: new Set(),
        visitedWaypoints: new Set(),
        totalWaypoints: wps.length,
        missingWaypoints: wps.length,
        collectedGiftsCount: 0,
      });
      continue;
    }

    const res = solveSingleTrain(board, startTile, endTile, wps, tunnelPeerMap, giftIndexMap);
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
    for (const tid of res.reachableTunnels) {
      if (!tunnelOwnerMap.has(tid)) tunnelOwnerMap.set(tid, new Set());
      tunnelOwnerMap.get(tid).add(tIdx);
    }
    for (const stid of res.routeTunnels) {
      if (!solvedTunnelOwnerMap.has(stid)) solvedTunnelOwnerMap.set(stid, new Set());
      solvedTunnelOwnerMap.get(stid).add(tIdx);
    }
    const activeTunnelSet = res.isSolved ? res.routeTunnels : res.reachableTunnels;
    for (const atid of activeTunnelSet) {
      if (!activeTunnelOwnerMap.has(atid)) activeTunnelOwnerMap.set(atid, new Set());
      activeTunnelOwnerMap.get(atid).add(tIdx);
    }
    if (res.isSolved) {
      for (const gk of giftKeys) {
        if (res.routeTiles.has(gk)) solvedGiftKeys.add(gk);
      }
    }
    for (const wp of res.visitedWaypoints) visitedWaypoints.add(wp);
  }

  const energizedGiftKeys = new Set();
  for (const gk of giftKeys) {
    if (energizedTiles.has(gk)) energizedGiftKeys.add(gk);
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
    tunnelOwnerMap,
    solvedTunnelOwnerMap,
    activeTunnelOwnerMap,
    tunnelPeerMap,
    visitedWaypoints,
    totalWaypoints,
    missingWaypoints,
    totalGifts: giftKeys.size,
    giftKeys,
    energizedGiftKeys,
    solvedGiftKeys,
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
 * in grid space (x = East, y = South) with exact quarter-circle geometry on 90-degree bends
 * and underground hidden transit segments (`hidden: true`) for paired mountain tunnels.
 */
export function buildTrainSpline(routeSteps, cellSize = 1) {
  const segments = [];
  let totalLength = 0;

  for (let i = 0; i < routeSteps.length; i += 1) {
    const step = routeSteps[i];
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
        hidden: false,
        gridX: step.x,
        gridY: step.y,
        tunnelPairId: null,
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
        hidden: false,
        gridX: step.x,
        gridY: step.y,
        tunnelPairId: null,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;
      continue;
    }

    if (step.isTunnelEnter) {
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
        hidden: false,
        gridX: step.x,
        gridY: step.y,
        tunnelPairId: step.tunnelPairId ?? null,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;

      const nextStep = routeSteps[i + 1];
      if (nextStep && nextStep.isTunnelExit) {
        const exitCx = (nextStep.x + 0.5) * cellSize;
        const exitCy = (nextStep.y + 0.5) * cellSize;
        const physicalDist = Math.hypot(exitCx - cx, exitCy - cy);
        const hiddenLen = Math.max(cellSize * 1.2, physicalDist);
        const exitAngle = Math.atan2(DIR_DY[nextStep.exitDir], DIR_DX[nextStep.exitDir]);
        segments.push({
          kind: 'tunnel_hidden',
          x0: cx,
          y0: cy,
          x1: exitCx,
          y1: exitCy,
          angle: exitAngle,
          hidden: true,
          gridX: nextStep.x,
          gridY: nextStep.y,
          tunnelPairId: step.tunnelPairId ?? null,
          startDist: totalLength,
          length: hiddenLen,
        });
        totalLength += hiddenLen;
      }
      continue;
    }

    if (step.isTunnelExit) {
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
        hidden: false,
        gridX: step.x,
        gridY: step.y,
        tunnelPairId: step.tunnelPairId ?? null,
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
        hidden: false,
        gridX: step.x,
        gridY: step.y,
        tunnelPairId: null,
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
        hidden: false,
        gridX: step.x,
        gridY: step.y,
        tunnelPairId: null,
        startDist: totalLength,
        length: len,
      });
      totalLength += len;
    }
  }

  function sampleSegment(seg, tRaw) {
    const t = Math.max(0, Math.min(1, tRaw));
    if (seg.kind === 'line' || seg.kind === 'tunnel_hidden') {
      return {
        x: seg.x0 + (seg.x1 - seg.x0) * t,
        y: seg.y0 + (seg.y1 - seg.y0) * t,
        angle: seg.angle,
        hidden: Boolean(seg.hidden),
        gridX: seg.gridX,
        gridY: seg.gridY,
        tunnelPairId: seg.tunnelPairId ?? null,
      };
    }
    const a = seg.a0 + seg.da * t;
    return {
      x: seg.cornerX + seg.radius * Math.cos(a),
      y: seg.cornerY + seg.radius * Math.sin(a),
      angle: Math.atan2(seg.da * Math.cos(a), -seg.da * Math.sin(a)),
      hidden: false,
      gridX: seg.gridX,
      gridY: seg.gridY,
      tunnelPairId: null,
    };
  }

  function sampleAtDistance(s) {
    if (segments.length === 0) {
      return { x: 0, y: 0, angle: 0, hidden: false, gridX: 0, gridY: 0, tunnelPairId: null };
    }
    if (s <= 0) {
      const first = segments[0];
      const base = sampleSegment(first, 0);
      return {
        x: base.x + Math.cos(base.angle) * s,
        y: base.y + Math.sin(base.angle) * s,
        angle: base.angle,
        hidden: false,
        gridX: base.gridX,
        gridY: base.gridY,
        tunnelPairId: null,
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
