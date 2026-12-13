import { DIR, TILE_TYPE } from './constants.js';

/**
 * Unrotated (rotation = 0) internal track port pairs for each tile type.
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
 * Check whether a tile has track connections and is rotatable.
 */
export function isRotatableTrack(tile) {
  if (!tile || tile.locked) return false;
  return Boolean(BASE_CONNECTIONS[tile.type]);
}

/**
 * Given a tile and the side `enterDir` the train enters from,
 * return the side `exitDir` it leaves through, or null if disconnected.
 */
export function findExitPort(tile, enterDir) {
  if (!tile || !BASE_CONNECTIONS[tile.type]) return null;
  const pairs = getRotatedConnections(tile.type, tile.rotation);
  for (const [p1, p2] of pairs) {
    if (p1 === enterDir) return p2;
    if (p2 === enterDir) return p1;
  }
  return null;
}

/**
 * Check whether a tile's current rotation is functionally equivalent to its solutionRotation.
 * STRAIGHT and DUAL_CURVE have 180-degree symmetry; CROSS is invariant under 90-degree turns.
 */
export function isTileAlignedToSolution(tile) {
  if (!tile || tile.solutionRotation === null || tile.solutionRotation === undefined) {
    return true;
  }
  if (tile.type === TILE_TYPE.CROSS) return true;
  if (tile.type === TILE_TYPE.STRAIGHT || tile.type === TILE_TYPE.DUAL_CURVE) {
    return (tile.rotation % 2) === (tile.solutionRotation % 2);
  }
  return tile.rotation === tile.solutionRotation;
}

/**
 * Compute shortest/canonical clockwise rotation count (0..3) needed from current rotation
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
 * Create a tile state object with continuous visual angle tracking.
 */
export function createTile({
  x,
  y,
  type,
  rotation = 0,
  solutionRotation = null,
  locked = false,
  isWaypoint = false,
  isBridge = false,
  isWater = false,
  sceneryKind = null,
  exitDir = null,
  entryDir = null,
  onSolutionPath = false,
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
    isBridge,
    isWater,
    sceneryKind,
    exitDir,
    entryDir,
    onSolutionPath,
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
    // Straight: base is NORTH(0)-SOUTH(2). Rotation 0 if vertical, 1 if horizontal.
    const isHorizontal = dirA === DIR.EAST || dirA === DIR.WEST;
    return {
      type: TILE_TYPE.STRAIGHT,
      rotation: isHorizontal ? 1 : 0,
    };
  }
  // Curve: base is NORTH(0)-EAST(1).
  // Try rotations 0..3 to find exact match.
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
