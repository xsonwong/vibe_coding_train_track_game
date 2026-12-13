/**
 * Core direction, tile type, and difficulty constants for World Rail Relax.
 */

export const DIR = Object.freeze({
  NORTH: 0,
  EAST: 1,
  SOUTH: 2,
  WEST: 3,
});

export const DIR_NAMES = Object.freeze(['NORTH', 'EAST', 'SOUTH', 'WEST']);
export const DIR_DX = Object.freeze([0, 1, 0, -1]);
export const DIR_DY = Object.freeze([-1, 0, 1, 0]);
export const OPPOSITE_DIR = Object.freeze([2, 3, 0, 1]);

export const TILE_TYPE = Object.freeze({
  START: 'START',
  END: 'END',
  STRAIGHT: 'STRAIGHT',
  CURVE: 'CURVE',
  DUAL_CURVE: 'DUAL_CURVE',
  CROSS: 'CROSS',
  SCENERY: 'SCENERY',
});

export const DIFFICULTY_MODES = Object.freeze({
  journey: {
    id: 'journey',
    label: '無限環遊',
    shortLabel: '環遊',
    icon: '♾️',
    description: '難度循序漸進，每 2 關帶你飛往下一國家！',
  },
  easy: {
    id: 'easy',
    label: '幼兒輕鬆',
    shortLabel: '輕鬆',
    icon: '🌟',
    cols: 4,
    rows: 3,
    minLen: 5,
    maxLen: 8,
    waypoints: 0,
    allowDual: false,
    allowCross: false,
    distractorRatio: 0.35,
    description: '4×3 大方格，路軌簡單清晰，最適合小小火車迷！',
  },
  normal: {
    id: 'normal',
    label: '小車長',
    shortLabel: '車長',
    icon: '🚂',
    cols: 5,
    rows: 4,
    minLen: 8,
    maxLen: 12,
    waypoints: 1,
    allowDual: true,
    allowCross: false,
    distractorRatio: 0.55,
    description: '5×4 標準地圖，加入必經星星小站與雙彎軌！',
  },
  master: {
    id: 'master',
    label: '環遊大師',
    shortLabel: '大師',
    icon: '🌍',
    cols: 6,
    rows: 4,
    minLen: 11,
    maxLen: 16,
    waypoints: 2,
    allowDual: true,
    allowCross: true,
    distractorRatio: 0.72,
    description: '6×4 挑戰地圖，雙星星站、交叉軌與多重分岔！',
  },
});

export function getJourneyConfig(levelNumber) {
  const lvl = Math.max(1, Number(levelNumber) || 1);
  if (lvl <= 2) {
    return {
      cols: 4,
      rows: 3,
      minLen: 5,
      maxLen: 7,
      waypoints: 0,
      allowDual: false,
      allowCross: false,
      distractorRatio: 0.3,
    };
  }
  if (lvl <= 5) {
    return {
      cols: 5,
      rows: 4,
      minLen: 7,
      maxLen: 10,
      waypoints: lvl >= 4 ? 1 : 0,
      allowDual: lvl >= 5,
      allowCross: false,
      distractorRatio: 0.48,
    };
  }
  if (lvl <= 8) {
    return {
      cols: 5,
      rows: 4,
      minLen: 9,
      maxLen: 12,
      waypoints: 1,
      allowDual: true,
      allowCross: lvl >= 7,
      distractorRatio: 0.6,
    };
  }
  // Every 3rd high level gives a cozy breather on 5x4 while keeping puzzle interest
  if (lvl % 3 === 0) {
    return {
      cols: 5,
      rows: 4,
      minLen: 9,
      maxLen: 12,
      waypoints: 1,
      allowDual: true,
      allowCross: false,
      distractorRatio: 0.58,
    };
  }
  return {
    cols: 6,
    rows: 4,
    minLen: 11,
    maxLen: 16,
    waypoints: lvl >= 11 ? 2 : 1,
    allowDual: true,
    allowCross: true,
    distractorRatio: 0.7,
  };
}
