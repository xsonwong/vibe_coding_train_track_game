import { DIR, TILE_TYPE } from './constants.js';

/**
 * Unrotated (rotation = 0) internal track port transition pairs for each tile type.
 * - STRAIGHT: N-S
 * - CURVE: N-E
 * - DUAL_CURVE: N-E and S-W (two non-branching curves in one tile)
 * - CROSS: N-S and E-W (level crossing, straight through only)
 * - TEE: 3-way branch turnout connecting {N, E, S} pairwise
 * - FOUR_WAY: 4-way grand union switch connecting all 4 ports pairwise
 */
export const BASE_CONNECTIONS = Object.freeze({
  [TILE_TYPE.STRAIGHT]: Object.freeze([Object.freeze([DIR.NORTH, DIR.SOUTH])]),
  [TILE_TYPE.CURVE]: Object.freeze([Object.freeze([DIR.NORTH, DIR.EAST])]),
  [TILE_TYPE.DUAL_CURVE]: Object.freeze([
    Object.freeze([DIR.NORTH, DIR.EAST]),
    Object.freeze([DIR.SOUTH, DIR.WEST]),
  ]),
  [TILE_TYPE.CROSS]: Object.freeze([
    Object.freeze([DIR.NORTH, DIR.SOUTH]),
    Object.freeze([DIR.EAST, DIR.WEST]),
  ]),
  [TILE_TYPE.TEE]: Object.freeze([
    Object.freeze([DIR.NORTH, DIR.SOUTH]),
    Object.freeze([DIR.NORTH, DIR.EAST]),
    Object.freeze([DIR.SOUTH, DIR.EAST]),
  ]),
  [TILE_TYPE.FOUR_WAY]: Object.freeze([
    Object.freeze([DIR.NORTH, DIR.SOUTH]),
    Object.freeze([DIR.EAST, DIR.WEST]),
    Object.freeze([DIR.NORTH, DIR.EAST]),
    Object.freeze([DIR.EAST, DIR.SOUTH]),
    Object.freeze([DIR.SOUTH, DIR.WEST]),
    Object.freeze([DIR.WEST, DIR.NORTH]),
  ]),
});

/**
 * Rotate a direction clockwise by `rotation` quarter turns.
 */
export function rotateDir(dir, rotation) {
  const norm = ((rotation % 4) + 4) % 4;
  return (dir + norm) % 4;
}

/**
 * Return rotated port pairs for a track tile type at the given rotation.
 */
export function getRotatedConnections(type, rotation) {
  const base = BASE_CONNECTIONS[type];
  if (!base) return [];
  return base.map(([a, b]) => [rotateDir(a, rotation), rotateDir(b, rotation)]);
}

/**
 * Check whether a tile has track connections and can be rotated by the player.
 */
export function isRotatableTrack(tile) {
  if (!tile || tile.locked) return false;
  return Boolean(BASE_CONNECTIONS[tile.type]);
}

/**
 * Return whether rotating this tile actually changes its track connectivity.
 */
export function hasMeaningfulRotation(tile) {
  if (!isRotatableTrack(tile)) return false;
  return tile.type !== TILE_TYPE.CROSS && tile.type !== TILE_TYPE.FOUR_WAY;
}

/**
 * Return ALL valid exit directions reachable when entering `tile` from `enterDir`.
 * Supports branches (TEE returns 2 exits, FOUR_WAY returns 3 exits) as well as linear tiles.
 */
export function findExitPorts(tile, enterDir) {
  if (!tile || !BASE_CONNECTIONS[tile.type]) return [];
  const pairs = getRotatedConnections(tile.type, tile.rotation);
  const exits = [];
  for (const [p1, p2] of pairs) {
    if (p1 === enterDir && !exits.includes(p2)) exits.push(p2);
    else if (p2 === enterDir && !exits.includes(p1)) exits.push(p1);
  }
  return exits;
}

/**
 * Backwards-compatible single-exit helper returning the first reachable exit port or null.
 */
export function findExitPort(tile, enterDir) {
  const exits = findExitPorts(tile, enterDir);
  return exits.length > 0 ? exits[0] : null;
}

/**
 * Check whether a tile's current rotation is functionally equivalent to its solutionRotation.
 * STRAIGHT and DUAL_CURVE have 180-degree symmetry; CROSS and FOUR_WAY are rotation-invariant.
 */
export function isTileAlignedToSolution(tile) {
  if (!tile || tile.solutionRotation === null || tile.solutionRotation === undefined) {
    return true;
  }
  if (tile.type === TILE_TYPE.CROSS || tile.type === TILE_TYPE.FOUR_WAY) return true;
  if (tile.type === TILE_TYPE.STRAIGHT || tile.type === TILE_TYPE.DUAL_CURVE) {
    return tile.rotation % 2 === tile.solutionRotation % 2;
  }
  return tile.rotation === tile.solutionRotation;
}

/**
 * Compute shortest clockwise rotation count (0..3) needed from current rotation
 * to match solutionRotation functionally.
 */
export function getStepsToSolution(tile) {
  if (isTileAlignedToSolution(tile)) return 0;
  for (let steps = 1; steps <= 3; steps += 1) {
    const candidate = (tile.rotation + steps) % 4;
    if (tile.type === TILE_TYPE.STRAIGHT || tile.type === TILE_TYPE.DUAL_CURVE) {
      if (candidate % 2 === tile.solutionRotation % 2) return steps;
    } else if (candidate === tile.solutionRotation) {
      return steps;
    }
  }
  return 0;
}

/**
 * Create a tile state object with continuous visual angle tracking and multi-train metadata.
 */
export function createTile({
  x,
  y,
  type,
  rotation = 0,
  solutionRotation = null,
  locked = false,
  isWaypoint = false,
  waypointTrainIndex = 0,
  bonusGift = false,
  tunnelPairId = null,
  isBridge = false,
  isWater = false,
  sceneryKind = null,
  exitDir = null,
  entryDir = null,
  trainIndex = 0,
  onSolutionPath = false,
  elevation = 0,
}) {
  const normRot = ((rotation % 4) + 4) % 4;
  const angle = normRot * (Math.PI / 2);
  return {
    x,
    y,
    type,
    rotation: normRot,
    solutionRotation: solutionRotation === null ? null : ((solutionRotation % 4) + 4) % 4,
    currentAngle: angle,
    targetAngle: angle,
    locked,
    isWaypoint,
    waypointTrainIndex,
    bonusGift: Boolean(bonusGift),
    tunnelPairId,
    isBridge,
    isWater,
    sceneryKind,
    exitDir,
    entryDir,
    trainIndex,
    onSolutionPath,
    elevation,
    pulseTime: 0,
  };
}

/**
 * Rotate a tile by `deltaSteps` (+1 CW, -1 CCW) while preserving monotonic targetAngle
 * so 270deg -> 0deg rotates forward cleanly rather than snapping backward.
 */
export function rotateTile(tile, deltaSteps = 1) {
  if (!isRotatableTrack(tile) || deltaSteps === 0) return false;
  tile.rotation = (((tile.rotation + deltaSteps) % 4) + 4) % 4;
  tile.targetAngle += deltaSteps * (Math.PI / 2);
  tile.pulseTime = 1;
  return true;
}

/**
 * Infer a tile type and rotation from two distinct port directions (entry & exit).
 */
export function inferTileFromPorts(dirA, dirB) {
  const diff = (((dirB - dirA) % 4) + 4) % 4;
  if (diff === 2) {
    const isHorizontal = dirA === DIR.EAST || dirA === DIR.WEST;
    return {
      type: TILE_TYPE.STRAIGHT,
      rotation: isHorizontal ? 1 : 0,
    };
  }
  for (let rot = 0; rot < 4; rot += 1) {
    const p1 = rotateDir(DIR.NORTH, rot);
    const p2 = rotateDir(DIR.EAST, rot);
    if ((p1 === dirA && p2 === dirB) || (p1 === dirB && p2 === dirA)) {
      return {
        type: TILE_TYPE.CURVE,
        rotation: rot,
      };
    }
  }
  throw new Error(`Invalid port pair (${dirA}, ${dirB}) for track inference`);
}

/**
 * Given a list of required undirected transitions `[[a, b], ...]` inside a cell,
 * infer the cleanest minimal tile type and exact rotation that supports ALL transitions.
 * Supports STRAIGHT, CURVE, DUAL_CURVE, CROSS, TEE (3-way branch), and FOUR_WAY.
 */
export function inferTileFromTransitions(transitions) {
  const portSet = new Set();
  const normalizedPairs = new Set();

  for (const [a, b] of transitions) {
    if (a === b) continue;
    portSet.add(a);
    portSet.add(b);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    normalizedPairs.add(`${lo}-${hi}`);
  }

  const ports = Array.from(portSet).sort((x, y) => x - y);
  if (ports.length < 2) {
    return { type: TILE_TYPE.STRAIGHT, rotation: 0 };
  }

  if (ports.length === 2) {
    return inferTileFromPorts(ports[0], ports[1]);
  }

  if (ports.length === 3) {
    // Find TEE rotation whose 3 ports match `ports`
    for (let rot = 0; rot < 4; rot += 1) {
      const teePorts = [
        rotateDir(DIR.NORTH, rot),
        rotateDir(DIR.EAST, rot),
        rotateDir(DIR.SOUTH, rot),
      ].sort((x, y) => x - y);
      if (
        teePorts[0] === ports[0] &&
        teePorts[1] === ports[1] &&
        teePorts[2] === ports[2]
      ) {
        return { type: TILE_TYPE.TEE, rotation: rot };
      }
    }
  }

  // 4 ports: prefer CROSS if all transitions are straight-only, DUAL_CURVE if two disjoint curves, else FOUR_WAY
  const candidateTypes = [TILE_TYPE.CROSS, TILE_TYPE.DUAL_CURVE, TILE_TYPE.FOUR_WAY];
  for (const type of candidateTypes) {
    const maxRot = type === TILE_TYPE.DUAL_CURVE ? 2 : 1;
    for (let rot = 0; rot < maxRot; rot += 1) {
      const pairs = getRotatedConnections(type, rot);
      const supported = new Set(
        pairs.map(([p1, p2]) => `${Math.min(p1, p2)}-${Math.max(p1, p2)}`)
      );
      let allSupported = true;
      for (const req of normalizedPairs) {
        if (!supported.has(req)) {
          allSupported = false;
          break;
        }
      }
      if (allSupported) {
        return { type, rotation: rot };
      }
    }
  }

  return { type: TILE_TYPE.FOUR_WAY, rotation: 0 };
}
