import {
  DIFFICULTY_MODES,
  DIR,
  DIR_DX,
  DIR_DY,
  MAX_TRAINS,
  OPPOSITE_DIR,
  TILE_TYPE,
  getJourneyConfig,
} from './constants.js';
import {
  createTile,
  hasMeaningfulRotation,
  inferTileFromTransitions,
  isRotatableTrack,
  isTileAlignedToSolution,
  rotateTile,
} from './tiles.js';
import { evaluateBoard } from './solver.js';
import { getThemeById, getThemeForJourneyLevel } from '../data/themes.js';

/**
 * Deterministic PRNG (Mulberry32) so levels can be seeded for tests or reproducible layouts.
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

function cellKey(x, y) {
  return `${x},${y}`;
}

function resolveLevelConfig({ mode, levelNumber, gridSize, trainCount }) {
  const base =
    mode === 'journey' || !DIFFICULTY_MODES[mode]
      ? getJourneyConfig(levelNumber)
      : { ...DIFFICULTY_MODES[mode] };

  const size = Number(gridSize);
  if (Number.isInteger(size) && size >= 6 && size <= 20) {
    base.cols = size;
    base.rows = size;
    base.loops = Math.max(1, Math.min(5, Math.floor(size / 4)));
    base.branches = Math.max(2, Math.min(8, Math.floor(size / 2.5)));
  }

  const tc = Number(trainCount);
  if (Number.isInteger(tc) && tc >= 1 && tc <= MAX_TRAINS) {
    base.trainCount = tc;
  }

  // Ensure comfortable board dimensions for high train counts (up to 5 trains = 10 stations)
  const finalTrains = Math.max(1, Math.min(MAX_TRAINS, base.trainCount || 1));
  base.trainCount = finalTrains;
  if (finalTrains >= 5 && base.cols < 10) {
    base.cols = 10;
    base.rows = 10;
  } else if (finalTrains >= 3 && base.cols < 8) {
    base.cols = 8;
    base.rows = 8;
  }

  // Keep waypoints clean on 3+ train maps so multi-train routing shines clearly
  base.waypointsPerTrain = finalTrains <= 2 && base.cols >= 14 ? 1 : 0;

  return base;
}

/**
 * Simple binary min-heap for fast O(N log N) weighted Dijkstra routing on up to 20x20 grids.
 */
class MinHeap {
  constructor() {
    this.items = [];
  }
  push(node) {
    this.items.push(node);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].cost <= this.items[i].cost) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }
  pop() {
    if (this.items.length === 0) return null;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && this.items[l].cost < this.items[best].cost) best = l;
        if (r < n && this.items[r].cost < this.items[best].cost) best = r;
        if (best === i) break;
        [this.items[i], this.items[best]] = [this.items[best], this.items[i]];
        i = best;
      }
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
}

/**
 * Find a winding scenic path between `from` and `to` using randomized-cost Dijkstra.
 * Strictly enforces:
 *  - forbidStartNorth: Departure station NEVER exits North (facing away from 3D camera)
 *  - forbidEndNorth: Destination station NEVER receives track from North (facing away from 3D camera)
 */
function dijkstraSegment(
  cols,
  rows,
  from,
  to,
  forbiddenCells,
  selfUsed,
  existingTracks,
  rng,
  { initialPrevDir = -1, forbidStartNorth = false, forbidEndNorth = false } = {}
) {
  const cellWeights = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 1 + rng() * 14)
  );

  const stride = 5;
  const totalStates = cols * rows * stride;
  const dist = new Float64Array(totalStates).fill(Infinity);
  const parent = new Int32Array(totalStates).fill(-1);

  const stateId = (x, y, dirIdx) => (y * cols + x) * stride + dirIdx;
  const startDirIdx = initialPrevDir >= 0 ? initialPrevDir + 1 : 0;
  const startId = stateId(from.x, from.y, startDirIdx);
  dist[startId] = 0;

  const heap = new MinHeap();
  heap.push({ id: startId, x: from.x, y: from.y, enterDir: initialPrevDir, cost: 0 });

  let goalId = -1;

  while (heap.size > 0) {
    const curr = heap.pop();
    if (curr.cost > dist[curr.id]) continue;

    if (curr.x === to.x && curr.y === to.y) {
      goalId = curr.id;
      break;
    }

    const isAtStartNode = curr.id === startId;

    for (let d = 0; d < 4; d += 1) {
      // Never immediately backtrack out the direction we just entered from
      if (curr.enterDir !== -1 && d === curr.enterDir) continue;
      // Departure station can face EAST, WEST, or SOUTH — NEVER NORTH (away from camera)
      if (forbidStartNorth && isAtStartNode && d === DIR.NORTH) continue;

      const nx = curr.x + DIR_DX[d];
      const ny = curr.y + DIR_DY[d];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;

      const isGoal = nx === to.x && ny === to.y;
      // Stepping SOUTH into Destination means Destination's track opening faces NORTH (away from camera) -> FORBID!
      if (forbidEndNorth && isGoal && d === DIR.SOUTH) continue;

      const nk = cellKey(nx, ny);
      if (!isGoal && forbiddenCells.has(nk)) continue;

      let stepCost = cellWeights[ny][nx];
      if (!isGoal && selfUsed.has(nk)) {
        stepCost += 150;
      }
      if (!isGoal && existingTracks.has(nk)) {
        stepCost += 4.2;
      }
      if (curr.enterDir !== -1 && d === OPPOSITE_DIR[curr.enterDir]) {
        stepCost += 1.4;
      }

      const nextEnterDir = OPPOSITE_DIR[d];
      const nextId = stateId(nx, ny, nextEnterDir + 1);
      const nextCost = curr.cost + stepCost;
      if (nextCost < dist[nextId]) {
        dist[nextId] = nextCost;
        parent[nextId] = curr.id;
        heap.push({ id: nextId, x: nx, y: ny, enterDir: nextEnterDir, cost: nextCost });
      }
    }
  }

  if (goalId === -1) return null;

  const path = [];
  let ptr = goalId;
  while (ptr !== -1) {
    const cellIdx = Math.floor(ptr / stride);
    const x = cellIdx % cols;
    const y = Math.floor(cellIdx / cols);
    path.push({ x, y });
    ptr = parent[ptr];
  }
  path.reverse();
  return path;
}

/**
 * Pick well-separated station pairs for 1 to 5 trains across the grid.
 * Guarantees minimum spacing between ALL stations so every station has open EAST/WEST/SOUTH exits.
 */
function pickStations(cols, rows, trainCount, rng) {
  // Build balanced start/end sector hints around the board so up to 5 trains cross dynamically
  const sectorTemplates = [
    // Train 1: NW -> SE
    { s: [0.0, 0.28, 0.0, 0.34], e: [0.7, 1.0, 0.62, 1.0] },
    // Train 2: SW -> NE
    { s: [0.0, 0.28, 0.62, 1.0], e: [0.7, 1.0, 0.0, 0.34] },
    // Train 3: North-Center -> South-Center
    { s: [0.34, 0.66, 0.0, 0.26], e: [0.34, 0.66, 0.72, 1.0] },
    // Train 4: West-Mid -> East-Mid
    { s: [0.0, 0.24, 0.32, 0.64], e: [0.74, 1.0, 0.32, 0.64] },
    // Train 5: NE-Inner -> SW-Inner (or opposite diagonal)
    { s: [0.64, 0.92, 0.14, 0.44], e: [0.08, 0.36, 0.56, 0.88] },
  ];

  const chosenTemplates = shuffle(sectorTemplates, rng).slice(0, trainCount);
  const placed = []; // all station coords placed so far
  const stations = [];

  const hasValidNonNorthExit = (x, y) => {
    for (const d of [DIR.EAST, DIR.WEST, DIR.SOUTH]) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) {
        if (!placed.some((p) => p.x === nx && p.y === ny)) {
          return true;
        }
      }
    }
    return false;
  };

  const pickInBox = (box, minSpacing, anchorForDist = null) => {
    const x0 = Math.max(0, Math.floor(box[0] * (cols - 1)));
    const x1 = Math.min(cols - 1, Math.ceil(box[1] * (cols - 1)));
    const y0 = Math.max(0, Math.floor(box[2] * (rows - 1)));
    const y1 = Math.min(rows - 1, Math.ceil(box[3] * (rows - 1)));
    const minPairSpan = Math.max(3, Math.floor((cols + rows) * 0.38));

    // Try inside target sector first
    for (let spacing = minSpacing; spacing >= 2; spacing -= 1) {
      for (let tries = 0; tries < 50; tries += 1) {
        const x = randInt(rng, x0, x1);
        const y = randInt(rng, y0, y1);
        if (placed.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) < spacing)) continue;
        if (anchorForDist && Math.abs(anchorForDist.x - x) + Math.abs(anchorForDist.y - y) < minPairSpan) {
          continue;
        }
        if (!hasValidNonNorthExit(x, y)) continue;
        placed.push({ x, y });
        return { x, y };
      }
    }

    // Fallback anywhere on board respecting spacing >= 2
    for (let spacing = 3; spacing >= 2; spacing -= 1) {
      const allCells = [];
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          if (placed.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) < spacing)) continue;
          if (!hasValidNonNorthExit(x, y)) continue;
          const pairScore = anchorForDist
            ? Math.abs(anchorForDist.x - x) + Math.abs(anchorForDist.y - y)
            : rng() * 10;
          allCells.push({ x, y, pairScore });
        }
      }
      if (allCells.length > 0) {
        allCells.sort((a, b) => b.pairScore - a.pairScore);
        const picked = allCells[Math.min(allCells.length - 1, randInt(rng, 0, Math.min(5, allCells.length - 1)))];
        placed.push({ x: picked.x, y: picked.y });
        return { x: picked.x, y: picked.y };
      }
    }

    // Last resort
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (!placed.some((p) => p.x === x && p.y === y)) {
          placed.push({ x, y });
          return { x, y };
        }
      }
    }
    return { x: 0, y: 0 };
  };

  const baseSpacing = Math.max(2, Math.min(4, Math.floor(cols / 4)));

  for (let i = 0; i < trainCount; i += 1) {
    const tpl = chosenTemplates[i];
    const swap = rng() < 0.5;
    const sBox = swap ? tpl.e : tpl.s;
    const eBox = swap ? tpl.s : tpl.e;
    const start = pickInBox(sBox, baseSpacing, null);
    const end = pickInBox(eBox, baseSpacing, start);
    stations.push({ trainIndex: i, start, end });
  }

  return stations;
}

/**
 * Build a sweeping scenic route from start to end using intermediate anchor points,
 * guaranteeing neither START nor END faces NORTH (away from the 3D camera).
 */
function buildScenicRoute(cols, rows, start, end, stationSet, existingTracks, rng) {
  const anchorCount = cols >= 16 ? 2 : cols >= 10 ? 2 : 1;
  const anchors = [];

  for (let i = 0; i < anchorCount; i += 1) {
    for (let tries = 0; tries < 25; tries += 1) {
      const ax = randInt(rng, 1, Math.max(1, cols - 2));
      const ay = randInt(rng, 1, Math.max(1, rows - 2));
      const k = cellKey(ax, ay);
      if (stationSet.has(k)) continue;
      if (anchors.some((a) => Math.abs(a.x - ax) + Math.abs(a.y - ay) < Math.max(2, Math.floor(cols / 4)))) {
        continue;
      }
      anchors.push({ x: ax, y: ay });
      break;
    }
  }

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  anchors.sort((a, b) => {
    const pa = (a.x - start.x) * dx + (a.y - start.y) * dy;
    const pb = (b.x - start.x) * dx + (b.y - start.y) * dy;
    return pa - pb;
  });

  const stops = [start, ...anchors, end];
  const fullPath = [start];
  const selfUsed = new Set([cellKey(start.x, start.y)]);
  let prevEnterDir = -1;

  let succeeded = true;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const segFrom = stops[i];
    const segTo = stops[i + 1];
    const isFirstLeg = i === 0;
    const isLastLeg = i === stops.length - 2;

    const forbidden = new Set(stationSet);
    forbidden.delete(cellKey(segTo.x, segTo.y));

    const seg = dijkstraSegment(
      cols,
      rows,
      segFrom,
      segTo,
      forbidden,
      selfUsed,
      existingTracks,
      rng,
      {
        initialPrevDir: prevEnterDir,
        forbidStartNorth: isFirstLeg,
        forbidEndNorth: isLastLeg,
      }
    );
    if (!seg || seg.length < 2) {
      succeeded = false;
      break;
    }

    for (let j = 1; j < seg.length; j += 1) {
      fullPath.push(seg[j]);
      selfUsed.add(cellKey(seg[j].x, seg[j].y));
    }
    const lastPrev = seg[seg.length - 2];
    const lastCurr = seg[seg.length - 1];
    prevEnterDir = directionBetween(lastCurr.x, lastCurr.y, lastPrev.x, lastPrev.y);
  }

  if (succeeded && fullPath.length >= 2) {
    return fullPath;
  }

  // Guaranteed non-North fallback directly from start -> end
  const directForbidden = new Set(stationSet);
  directForbidden.delete(cellKey(end.x, end.y));
  const direct = dijkstraSegment(
    cols,
    rows,
    start,
    end,
    directForbidden,
    new Set(),
    existingTracks,
    rng,
    {
      initialPrevDir: -1,
      forbidStartNorth: true,
      forbidEndNorth: true,
    }
  );
  return direct || [start, end];
}

/**
 * Build a true physical contiguous straight East-West mountain tunnel:
 *   [Portal W (entryDir=WEST)] == [1..2 solid tunnel_ridge mountain cells] == [Portal E (entryDir=EAST)]
 * Both mouths align horizontally on the same row and strictly face WEST/EAST (never NORTH),
 * with an uninterrupted solid 3D mountain massif bridging directly between them (zero "portal" teleport feel).
 */
function buildTunnelRoute(
  cols,
  rows,
  start,
  end,
  blockedSet,
  existingTracks,
  existingTunnelRows,
  rng,
  tunnelPairId
) {
  const spanOptions = cols >= 16 ? [4, 3] : cols >= 10 ? (rng() < 0.55 ? [4, 3] : [3, 4]) : [3];

  const candidates = [];
  for (const span of spanOptions) {
    if (cols < span + 2) continue;
    for (let y = 0; y < rows; y += 1) {
      const rowPenalty = existingTunnelRows.some((ry) => Math.abs(ry - y) < 2) ? 10 : 0;
      const edgePenalty = y === 0 || y === rows - 1 ? 3 : 0;
      for (let x0 = 1; x0 <= cols - span - 1; x0 += 1) {
        const approachWKey = cellKey(x0 - 1, y);
        const approachEKey = cellKey(x0 + span, y);
        if (blockedSet.has(approachWKey) || blockedSet.has(approachEKey)) continue;

        let valid = true;
        for (let dx = 0; dx < span; dx += 1) {
          const k = cellKey(x0 + dx, y);
          if (blockedSet.has(k) || existingTracks.has(k)) {
            valid = false;
            break;
          }
        }
        if (!valid) continue;

        // Prefer mountain placements naturally near the corridor between start and end
        const midX = x0 + (span - 1) / 2;
        const centerBias =
          Math.abs(midX - (start.x + end.x) / 2) + Math.abs(y - (start.y + end.y) / 2);
        candidates.push({
          x0,
          y,
          span,
          score: rowPenalty + edgePenalty + centerBias * 0.45 + rng() * 3.5,
        });
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);

  const maxAttempts = Math.min(24, candidates.length);
  const preferEast = start.x <= end.x;

  for (let i = 0; i < maxAttempts; i += 1) {
    const { x0, y, span } = candidates[i];
    const portalW = { x: x0, y };
    const portalE = { x: x0 + span - 1, y };
    const approachW = { x: x0 - 1, y };
    const approachE = { x: x0 + span, y };
    const ridgeCells = [];
    const mountainKeys = new Set();
    for (let dx = 0; dx < span; dx += 1) {
      mountainKeys.add(cellKey(x0 + dx, y));
      if (dx > 0 && dx < span - 1) {
        ridgeCells.push({ x: x0 + dx, y, tunnelPairId });
      }
    }

    for (const goEast of [preferEast, !preferEast]) {
      const portalIn = goEast ? portalW : portalE;
      const approachIn = goEast ? approachW : approachE;
      const portalOut = goEast ? portalE : portalW;
      const approachOut = goEast ? approachE : approachW;
      const exitEnterDir = goEast ? DIR.WEST : DIR.EAST;

      const forbidden1 = new Set(blockedSet);
      for (const mk of mountainKeys) forbidden1.add(mk);

      const leg1Core = dijkstraSegment(
        cols,
        rows,
        start,
        approachIn,
        forbidden1,
        new Set([cellKey(start.x, start.y)]),
        existingTracks,
        rng,
        {
          initialPrevDir: -1,
          forbidStartNorth: true,
          forbidEndNorth: false,
        }
      );
      if (!leg1Core || leg1Core.length < 2) continue;

      const leg1 = [...leg1Core, portalIn];
      const startExitDir = directionBetween(leg1[0].x, leg1[0].y, leg1[1].x, leg1[1].y);
      if (startExitDir < 0 || startExitDir === DIR.NORTH) continue;

      const forbidden2 = new Set(blockedSet);
      for (const mk of mountainKeys) forbidden2.add(mk);
      forbidden2.delete(cellKey(end.x, end.y));

      const leg1Used = new Set(leg1.map((c) => cellKey(c.x, c.y)));
      const leg2Core = dijkstraSegment(
        cols,
        rows,
        approachOut,
        end,
        forbidden2,
        leg1Used,
        existingTracks,
        rng,
        {
          initialPrevDir: exitEnterDir,
          forbidStartNorth: false,
          forbidEndNorth: true,
        }
      );
      if (!leg2Core || leg2Core.length < 2) continue;

      const leg2 = [portalOut, ...leg2Core];
      const endEnterDir = directionBetween(
        end.x,
        end.y,
        leg2[leg2.length - 2].x,
        leg2[leg2.length - 2].y
      );
      if (endEnterDir < 0 || endEnterDir === DIR.NORTH) continue;

      return {
        leg1,
        leg2,
        startExitDir,
        endEnterDir,
        row: y,
        portalA: { x: portalW.x, y: portalW.y, entryDir: DIR.WEST, tunnelPairId },
        portalB: { x: portalE.x, y: portalE.y, entryDir: DIR.EAST, tunnelPairId },
        ridgeCells,
      };
    }
  }

  return null;
}

function addTransition(transitionsMap, x, y, d1, d2) {
  if (d1 < 0 || d2 < 0 || d1 === d2) return;
  const k = cellKey(x, y);
  if (!transitionsMap.has(k)) transitionsMap.set(k, []);
  transitionsMap.get(k).push([d1, d2]);
}

function carveScenicLoops(
  cols,
  rows,
  count,
  routeCellsList,
  blockedSet,
  transitionsMap,
  rng,
  loopCellKeys = null
) {
  const candidates = shuffle(routeCellsList, rng);
  let carved = 0;

  for (const anchor of candidates) {
    if (carved >= count) break;
    if (blockedSet.has(cellKey(anchor.x, anchor.y))) continue;

    const rectShapes = shuffle(
      [
        { w: 2, h: 2 },
        { w: 3, h: 2 },
        { w: 2, h: 3 },
      ],
      rng
    );

    let placed = false;
    for (const shape of rectShapes) {
      const offsets = shuffle(
        [
          { ox: 0, oy: 0 },
          { ox: -(shape.w - 1), oy: 0 },
          { ox: 0, oy: -(shape.h - 1) },
          { ox: -(shape.w - 1), oy: -(shape.h - 1) },
        ],
        rng
      );

      for (const { ox, oy } of offsets) {
        const x0 = anchor.x + ox;
        const y0 = anchor.y + oy;
        const x1 = x0 + shape.w - 1;
        const y1 = y0 + shape.h - 1;
        if (x0 < 0 || y0 < 0 || x1 >= cols || y1 >= rows) continue;

        const ring = [];
        for (let x = x0; x <= x1; x += 1) ring.push({ x, y: y0 });
        for (let y = y0 + 1; y <= y1; y += 1) ring.push({ x: x1, y });
        for (let x = x1 - 1; x >= x0; x -= 1) ring.push({ x, y: y1 });
        for (let y = y1 - 1; y > y0; y -= 1) ring.push({ x: x0, y });

        let hitsBlocked = false;
        let freshCount = 0;
        for (const c of ring) {
          const k = cellKey(c.x, c.y);
          if (blockedSet.has(k)) {
            hitsBlocked = true;
            break;
          }
          if (!transitionsMap.has(k)) freshCount += 1;
        }
        if (hitsBlocked || freshCount < Math.ceil(ring.length * 0.5)) continue;

        for (let i = 0; i < ring.length; i += 1) {
          const prev = ring[(i - 1 + ring.length) % ring.length];
          const curr = ring[i];
          const next = ring[(i + 1) % ring.length];
          const dPrev = directionBetween(curr.x, curr.y, prev.x, prev.y);
          const dNext = directionBetween(curr.x, curr.y, next.x, next.y);
          addTransition(transitionsMap, curr.x, curr.y, dPrev, dNext);
          if (loopCellKeys) loopCellKeys.add(cellKey(curr.x, curr.y));
        }

        carved += 1;
        placed = true;
        break;
      }
      if (placed) break;
    }
  }
  return carved;
}

function carveBranchSidings(cols, rows, count, routeCellsList, blockedSet, transitionsMap, rng) {
  const candidates = shuffle(routeCellsList, rng);
  let added = 0;

  for (const anchor of candidates) {
    if (added >= count) break;
    const ak = cellKey(anchor.x, anchor.y);
    if (blockedSet.has(ak)) continue;

    const existing = transitionsMap.get(ak) || [];
    const usedPorts = new Set(existing.flat());
    if (usedPorts.size !== 2) continue;

    const freeDirs = shuffle([0, 1, 2, 3].filter((d) => !usedPorts.has(d)), rng);
    for (const d of freeDirs) {
      const nx = anchor.x + DIR_DX[d];
      const ny = anchor.y + DIR_DY[d];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nk = cellKey(nx, ny);
      if (blockedSet.has(nk)) continue;

      const anchorPort = Array.from(usedPorts)[0];
      addTransition(transitionsMap, anchor.x, anchor.y, anchorPort, d);

      if (transitionsMap.has(nk)) {
        const nbPorts = new Set((transitionsMap.get(nk) || []).flat());
        const otherPort = Array.from(nbPorts).find((p) => p !== OPPOSITE_DIR[d]);
        if (otherPort !== undefined) {
          addTransition(transitionsMap, nx, ny, OPPOSITE_DIR[d], otherPort);
        }
        added += 1;
        break;
      }

      const enterFrom = OPPOSITE_DIR[d];
      const spurDirs = shuffle([0, 1, 2, 3].filter((sd) => sd !== enterFrom), rng);
      for (const sd of spurDirs) {
        const sx = nx + DIR_DX[sd];
        const sy = ny + DIR_DY[sd];
        if (sx >= 0 && sx < cols && sy >= 0 && sy < rows && !blockedSet.has(cellKey(sx, sy))) {
          addTransition(transitionsMap, nx, ny, enterFrom, sd);
          if (!transitionsMap.has(cellKey(sx, sy))) {
            const endEnter = OPPOSITE_DIR[sd];
            const endOut = (endEnter + 1) % 4;
            addTransition(transitionsMap, sx, sy, endEnter, endOut);
          } else {
            const endPorts = new Set((transitionsMap.get(cellKey(sx, sy)) || []).flat());
            const other = Array.from(endPorts).find((p) => p !== OPPOSITE_DIR[sd]);
            if (other !== undefined) {
              addTransition(transitionsMap, sx, sy, OPPOSITE_DIR[sd], other);
            }
          }
          added += 1;
          break;
        }
      }
      break;
    }
  }
  return added;
}

function scrambleBoard(board, rng) {
  const { cols, rows, grid, trainSolutions } = board;

  const rotatablePerTrain = trainSolutions.map((sol) => {
    const list = [];
    const seen = new Set();
    for (const step of sol.path) {
      const k = cellKey(step.x, step.y);
      if (seen.has(k)) continue;
      seen.add(k);
      const tile = grid[step.y][step.x];
      if (hasMeaningfulRotation(tile)) list.push(tile);
    }
    return list;
  });

  for (let attempt = 0; attempt < 16; attempt += 1) {
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = grid[y][x];
        if (!isRotatableTrack(tile)) continue;
        tile.rotation = tile.solutionRotation;
        tile.currentAngle = tile.rotation * (Math.PI / 2);
        tile.targetAngle = tile.currentAngle;
        tile.pulseTime = 0;
      }
    }

    const scrambledSet = new Set();
    for (const trainTiles of rotatablePerTrain) {
      const targetCount = Math.min(
        trainTiles.length,
        Math.max(2, Math.ceil(trainTiles.length * 0.62))
      );
      const picked = shuffle(trainTiles, rng).slice(0, targetCount);
      for (const tile of picked) {
        if (scrambledSet.has(tile)) continue;
        scrambledSet.add(tile);
        const turns =
          tile.type === TILE_TYPE.STRAIGHT || tile.type === TILE_TYPE.DUAL_CURVE
            ? rng() < 0.5
              ? 1
              : 3
            : randInt(rng, 1, 3);
        rotateTile(tile, turns);
        tile.currentAngle = tile.targetAngle;
        tile.pulseTime = 0;
      }
    }

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = grid[y][x];
        if (!hasMeaningfulRotation(tile) || scrambledSet.has(tile)) continue;
        const turns = randInt(rng, 0, 3);
        if (turns > 0) {
          rotateTile(tile, turns);
          tile.currentAngle = tile.targetAngle;
          tile.pulseTime = 0;
        }
      }
    }

    const check = evaluateBoard(board);
    if (!check.isSolved && check.trains.every((t) => !t.isSolved)) {
      return;
    }
  }

  for (let t = 0; t < rotatablePerTrain.length; t += 1) {
    for (const tile of rotatablePerTrain[t]) {
      const ev = evaluateBoard(board);
      if (!ev.trains[t]?.isSolved) break;
      if (isTileAlignedToSolution(tile)) {
        rotateTile(tile, 1);
        tile.currentAngle = tile.targetAngle;
        tile.pulseTime = 0;
      }
    }
  }
}

/**
 * Place 1 to 3 optional bonus gifts on rotatable track tiles so kids can chase 3 stars
 * without ever blocking level completion. Every placed gift is verified reachable in solved state.
 */
function placeOptionalBonusGifts(board, routeKeySet, loopCellKeys, rng) {
  const { cols, rows, grid } = board;
  const targetGifts = cols <= 6 ? 1 : cols <= 10 ? 2 : 3;

  const mainCandidates = [];
  const loopCandidates = [];

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const tile = grid[y][x];
      if (!isRotatableTrack(tile) || tile.isWaypoint || tile.isBridge) continue;
      const k = cellKey(x, y);
      if (routeKeySet.has(k)) {
        mainCandidates.push(tile);
      } else if (loopCellKeys.has(k)) {
        loopCandidates.push(tile);
      }
    }
  }

  const chosen = [];
  const isWellSpaced = (cand, minDist) =>
    chosen.every((g) => Math.abs(g.x - cand.x) + Math.abs(g.y - cand.y) >= minDist);

  const pickFrom = (pool, minDist) => {
    for (const tile of shuffle(pool, rng)) {
      if (chosen.includes(tile)) continue;
      if (!isWellSpaced(tile, minDist)) continue;
      chosen.push(tile);
      return tile;
    }
    return null;
  };

  // Gift #1 sits on a main solution route so kids naturally discover gift pickups right away
  pickFrom(mainCandidates, 2) || pickFrom(mainCandidates, 1);

  // Additional gifts prefer scenic loops first (rewarding exploration!), then well-spaced main tracks
  while (chosen.length < targetGifts) {
    const picked =
      (chosen.length === 1 && loopCandidates.length > 0 ? pickFrom(loopCandidates, 2) : null) ||
      pickFrom(mainCandidates, 3) ||
      pickFrom(loopCandidates, 2) ||
      pickFrom(mainCandidates, 2) ||
      pickFrom(mainCandidates, 1);
    if (!picked) break;
  }

  for (const tile of chosen) {
    tile.bonusGift = true;
  }

  // Verify every placed gift is collectable in the board's solved state so 3-star is always achievable
  const check = evaluateBoard(board);
  const uncollectable = chosen.filter((t) => !check.solvedGiftKeys.has(cellKey(t.x, t.y)));
  if (uncollectable.length > 0) {
    const solvedTileSet = new Set();
    for (const tr of check.trains) {
      for (const tk of tr.routeTiles) solvedTileSet.add(tk);
    }
    const guaranteedPool = mainCandidates.filter(
      (t) => !t.bonusGift && solvedTileSet.has(cellKey(t.x, t.y))
    );
    for (const bad of uncollectable) {
      bad.bonusGift = false;
      const idx = chosen.indexOf(bad);
      if (idx >= 0) chosen.splice(idx, 1);
      const repl = pickFrom(guaranteedPool, 2) || pickFrom(guaranteedPool, 1);
      if (repl) repl.bonusGift = true;
    }
  }

  return chosen.length;
}

/**
 * Generate a 100% solvable, never pre-solved 3D railway puzzle up to 20x20,
 * supporting 1 to 5 simultaneous trains, TEE/FOUR_WAY branches, scenic loops,
 * paired non-North 3D mountain tunnels, optional bonus gifts, and strict non-North stations.
 */
export function generateLevel({
  levelNumber = 1,
  mode = 'journey',
  themeId = null,
  lockedTheme = false,
  gridSize = null,
  trainCount = null,
  seed = null,
} = {}) {
  const rng = seed !== null ? createSeededRng(seed) : Math.random;
  const config = resolveLevelConfig({ mode, levelNumber, gridSize, trainCount });
  const resolvedTheme =
    lockedTheme && themeId
      ? getThemeById(themeId)
      : themeId && mode !== 'journey'
        ? getThemeById(themeId)
        : getThemeForJourneyLevel(levelNumber);

  const { cols, rows } = config;
  const effectiveTrainCount = config.trainCount || 1;
  const stations = pickStations(cols, rows, effectiveTrainCount, rng);
  const blockedSet = new Set();
  const blockedCoords = [];
  for (const st of stations) {
    blockedSet.add(cellKey(st.start.x, st.start.y));
    blockedSet.add(cellKey(st.end.x, st.end.y));
    blockedCoords.push(st.start, st.end);
  }

  const transitionsMap = new Map();
  const existingTracks = new Set();
  const trainSolutions = [];
  const allRouteCells = [];
  const tunnelPortals = [];
  const tunnelRidgeCells = [];
  const existingTunnelRows = [];

  const targetTunnelPairs = cols >= 14 && effectiveTrainCount >= 2 ? 2 : 1;
  let placedTunnelPairs = 0;

  for (const st of stations) {
    let tunnelRoute = null;
    if (placedTunnelPairs < targetTunnelPairs) {
      tunnelRoute = buildTunnelRoute(
        cols,
        rows,
        st.start,
        st.end,
        blockedSet,
        existingTracks,
        existingTunnelRows,
        rng,
        placedTunnelPairs
      );
    }

    if (tunnelRoute) {
      const { leg1, leg2, startExitDir, endEnterDir, row, portalA, portalB, ridgeCells } =
        tunnelRoute;
      tunnelPortals.push(portalA, portalB);
      existingTunnelRows.push(row);
      blockedSet.add(cellKey(portalA.x, portalA.y));
      blockedSet.add(cellKey(portalB.x, portalB.y));
      blockedCoords.push({ x: portalA.x, y: portalA.y }, { x: portalB.x, y: portalB.y });
      for (const rc of ridgeCells) {
        tunnelRidgeCells.push(rc);
        blockedSet.add(cellKey(rc.x, rc.y));
        blockedCoords.push({ x: rc.x, y: rc.y });
      }
      placedTunnelPairs += 1;

      for (const leg of [leg1, leg2]) {
        for (let i = 1; i < leg.length - 1; i += 1) {
          const prev = leg[i - 1];
          const curr = leg[i];
          const next = leg[i + 1];
          const dIn = directionBetween(curr.x, curr.y, prev.x, prev.y);
          const dOut = directionBetween(curr.x, curr.y, next.x, next.y);
          addTransition(transitionsMap, curr.x, curr.y, dIn, dOut);
          existingTracks.add(cellKey(curr.x, curr.y));
          allRouteCells.push(curr);
        }
      }

      trainSolutions.push({
        trainIndex: st.trainIndex,
        start: st.start,
        end: st.end,
        startExitDir,
        endEnterDir,
        path: [...leg1, ...leg2],
        tunnelPairId: portalA.tunnelPairId,
      });
      continue;
    }

    const path = buildScenicRoute(
      cols,
      rows,
      st.start,
      st.end,
      blockedSet,
      existingTracks,
      rng
    );

    const startExitDir = directionBetween(path[0].x, path[0].y, path[1].x, path[1].y);
    const endEnterDir = directionBetween(
      path[path.length - 1].x,
      path[path.length - 1].y,
      path[path.length - 2].x,
      path[path.length - 2].y
    );

    for (let i = 1; i < path.length - 1; i += 1) {
      const prev = path[i - 1];
      const curr = path[i];
      const next = path[i + 1];
      const dIn = directionBetween(curr.x, curr.y, prev.x, prev.y);
      const dOut = directionBetween(curr.x, curr.y, next.x, next.y);
      addTransition(transitionsMap, curr.x, curr.y, dIn, dOut);
      existingTracks.add(cellKey(curr.x, curr.y));
      allRouteCells.push(curr);
    }

    trainSolutions.push({
      trainIndex: st.trainIndex,
      start: st.start,
      end: st.end,
      startExitDir,
      endEnterDir,
      path,
    });
  }

  const loopCellKeys = new Set();
  const carvedLoops = carveScenicLoops(
    cols,
    rows,
    config.loops || 0,
    allRouteCells,
    blockedSet,
    transitionsMap,
    rng,
    loopCellKeys
  );
  const carvedBranches = carveBranchSidings(
    cols,
    rows,
    config.branches || 0,
    allRouteCells,
    blockedSet,
    transitionsMap,
    rng
  );

  const waypointMap = new Map();
  const wpTarget = config.waypointsPerTrain || 0;
  if (wpTarget > 0) {
    for (const sol of trainSolutions) {
      const midIdx = Math.floor(sol.path.length / 2);
      for (let delta = 0; delta < Math.floor(sol.path.length / 3); delta += 1) {
        const idx = midIdx + (delta % 2 === 0 ? delta : -delta);
        if (idx <= 1 || idx >= sol.path.length - 2) continue;
        const c = sol.path[idx];
        const k = cellKey(c.x, c.y);
        if (blockedSet.has(k) || waypointMap.has(k)) continue;
        const tr = transitionsMap.get(k) || [];
        if (new Set(tr.flat()).size === 2) {
          waypointMap.set(k, sol.trainIndex);
          break;
        }
      }
    }
  }

  const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
  const routeKeySet = new Set(allRouteCells.map((c) => cellKey(c.x, c.y)));

  for (const sol of trainSolutions) {
    grid[sol.start.y][sol.start.x] = createTile({
      x: sol.start.x,
      y: sol.start.y,
      type: TILE_TYPE.START,
      rotation: 0,
      solutionRotation: 0,
      locked: true,
      exitDir: sol.startExitDir,
      trainIndex: sol.trainIndex,
      onSolutionPath: true,
    });
    grid[sol.end.y][sol.end.x] = createTile({
      x: sol.end.x,
      y: sol.end.y,
      type: TILE_TYPE.END,
      rotation: 0,
      solutionRotation: 0,
      locked: true,
      entryDir: sol.endEnterDir,
      trainIndex: sol.trainIndex,
      onSolutionPath: true,
    });
  }

  for (const tp of tunnelPortals) {
    grid[tp.y][tp.x] = createTile({
      x: tp.x,
      y: tp.y,
      type: TILE_TYPE.TUNNEL,
      rotation: 0,
      solutionRotation: 0,
      locked: true,
      entryDir: tp.entryDir,
      tunnelPairId: tp.tunnelPairId,
      onSolutionPath: true,
    });
  }

  for (const rc of tunnelRidgeCells) {
    grid[rc.y][rc.x] = createTile({
      x: rc.x,
      y: rc.y,
      type: TILE_TYPE.SCENERY,
      locked: true,
      sceneryKind: 'tunnel_ridge',
      tunnelPairId: rc.tunnelPairId,
    });
  }

  let bridgesPlaced = 0;
  const maxBridges = Math.max(1, Math.min(4, Math.floor(cols / 5)));

  for (const [k, transitions] of transitionsMap.entries()) {
    const [xs, ys] = k.split(',');
    const x = Number(xs);
    const y = Number(ys);
    if (grid[y][x]) continue;

    const { type, rotation } = inferTileFromTransitions(transitions);
    const isWaypoint = waypointMap.has(k);
    const waypointTrainIndex = isWaypoint ? waypointMap.get(k) : 0;

    let isBridge = false;
    if (
      !isWaypoint &&
      type === TILE_TYPE.STRAIGHT &&
      resolvedTheme.hasRiver &&
      bridgesPlaced < maxBridges &&
      rng() < 0.2
    ) {
      isBridge = true;
      bridgesPlaced += 1;
    }

    grid[y][x] = createTile({
      x,
      y,
      type,
      rotation,
      solutionRotation: rotation,
      locked: false,
      isWaypoint,
      waypointTrainIndex,
      isBridge,
      isWater: isBridge,
      onSolutionPath: routeKeySet.has(k),
    });
  }

  const sceneryPool = resolvedTheme.sceneryKinds;
  let sceneryCounter = 0;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (grid[y][x]) continue;

      let nearBridgeRiver = false;
      for (let d = 0; d < 4; d += 1) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        const nb = grid[ny]?.[nx];
        if (nb && nb.isBridge) {
          const bridgeVert = nb.solutionRotation % 2 === 0;
          const isPerp = bridgeVert ? d === 1 || d === 3 : d === 0 || d === 2;
          if (isPerp) nearBridgeRiver = true;
        }
      }

      if (nearBridgeRiver) {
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

      let touchesTrack = false;
      for (let d = 0; d < 4; d += 1) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (transitionsMap.has(cellKey(nx, ny))) {
          touchesTrack = true;
          break;
        }
      }

      const ratio = config.distractorRatio ?? 0.36;
      const placeDecoy = touchesTrack ? rng() < ratio : rng() < ratio * 0.22;

      if (placeDecoy) {
        const roll = rng();
        const dType =
          roll < 0.45
            ? TILE_TYPE.CURVE
            : roll < 0.72
              ? TILE_TYPE.STRAIGHT
              : roll < 0.9
                ? TILE_TYPE.TEE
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
        const kind = sceneryPool[sceneryCounter % sceneryPool.length];
        sceneryCounter += 1;
        grid[y][x] = createTile({
          x,
          y,
          type: TILE_TYPE.SCENERY,
          locked: true,
          sceneryKind: kind,
          elevation: 0.1 + rng() * 0.22,
        });
      }
    }
  }

  let branchTilesCount = 0;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const t = grid[y][x];
      if (t && (t.type === TILE_TYPE.TEE || t.type === TILE_TYPE.FOUR_WAY || t.type === TILE_TYPE.CROSS)) {
        branchTilesCount += 1;
      }
    }
  }

  const board = {
    levelNumber,
    mode,
    cols,
    rows,
    trainCount: trainSolutions.length,
    theme: resolvedTheme,
    grid,
    trainSolutions,
    solutionPath: trainSolutions[0]?.path || [],
    stats: {
      loops: carvedLoops,
      branches: Math.max(carvedBranches, branchTilesCount),
      tunnels: placedTunnelPairs,
      gifts: 0,
    },
    movesCount: 0,
    hintsUsed: 0,
  };

  board.stats.gifts = placeOptionalBonusGifts(board, routeKeySet, loopCellKeys, rng);

  const solvedCheck = evaluateBoard(board);
  if (!solvedCheck.isSolved) {
    throw new Error(
      `Generated ${cols}x${rows} (${effectiveTrainCount} trains) level ${levelNumber} failed solved check: ${solvedCheck.reason}`
    );
  }

  scrambleBoard(board, rng);

  return board;
}

export function getHintTile(board, evalResult = null) {
  if (!board || !board.trainSolutions) return null;
  const ev = evalResult || evaluateBoard(board);

  for (const sol of board.trainSolutions) {
    const trainEval = ev.trains.find((t) => t.trainIndex === sol.trainIndex);
    if (trainEval && trainEval.isSolved) continue;
    for (const step of sol.path) {
      const tile = board.grid[step.y][step.x];
      if (hasMeaningfulRotation(tile) && !isTileAlignedToSolution(tile)) {
        return tile;
      }
    }
  }

  for (const sol of board.trainSolutions) {
    for (const step of sol.path) {
      const tile = board.grid[step.y][step.x];
      if (hasMeaningfulRotation(tile) && !isTileAlignedToSolution(tile)) {
        return tile;
      }
    }
  }
  return null;
}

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
