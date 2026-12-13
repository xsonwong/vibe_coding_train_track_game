/**
 * Core direction, tile type, grid presets, and multi-train difficulty constants for World Rail Relax 3D.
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
  TEE: 'TEE',
  FOUR_WAY: 'FOUR_WAY',
  SCENERY: 'SCENERY',
});

export const GRID_SIZE_OPTIONS = Object.freeze([6, 8, 10, 12, 14, 16, 20]);

export const TRAIN_LINE_COLORS = Object.freeze([
  {
    index: 0,
    code: '1',
    name: '1號幹線',
    hex: '#d9483b',
    glowHex: '#f5b82e',
    badgeBg: 'rgba(217, 72, 59, 0.2)',
    badgeBorder: '#e56b5f',
  },
  {
    index: 1,
    code: '2',
    name: '2號幹線',
    hex: '#2563eb',
    glowHex: '#38bdf8',
    badgeBg: 'rgba(37, 99, 235, 0.22)',
    badgeBorder: '#60a5fa',
  },
]);

export const DIFFICULTY_MODES = Object.freeze({
  journey: {
    id: 'journey',
    label: '環遊進階',
    shortLabel: '環遊',
    icon: '♾️',
    description: '由 6×6 逐步擴張至 20×20，解鎖雙列車、分支道岔與環迴線。',
  },
  classic: {
    id: 'classic',
    label: '經典小鎮',
    shortLabel: '8×8',
    icon: '🧭',
    cols: 8,
    rows: 8,
    trainCount: 1,
    loops: 1,
    branches: 2,
    waypointsPerTrain: 0,
    distractorRatio: 0.34,
    description: '8×8 立體小鎮，單列車體驗分支路軌與風景環迴。',
  },
  dual: {
    id: 'dual',
    label: '雙車交匯',
    shortLabel: '10×10 雙車',
    icon: '🚉',
    cols: 10,
    rows: 10,
    trainCount: 2,
    loops: 2,
    branches: 3,
    waypointsPerTrain: 0,
    distractorRatio: 0.38,
    description: '10×10 雙列車共用鐵網，平面交叉與道岔匯流調度。',
  },
  loop_hub: {
    id: 'loop_hub',
    label: '環迴樞紐',
    shortLabel: '14×14 環迴',
    icon: '🔁',
    cols: 14,
    rows: 14,
    trainCount: 2,
    loops: 3,
    branches: 5,
    waypointsPerTrain: 1,
    distractorRatio: 0.42,
    description: '14×14 進階樞紐，多重環迴線、中途站與雙車分流。',
  },
  mega20: {
    id: 'mega20',
    label: '20×20 終極鐵網',
    shortLabel: '20×20 雙車',
    icon: '🌐',
    cols: 20,
    rows: 20,
    trainCount: 2,
    loops: 4,
    branches: 7,
    waypointsPerTrain: 1,
    distractorRatio: 0.44,
    description: '400 格史詩級 20×20 3D 鐵道大世界，雙車＋全分支與環迴！',
  },
});

export function getJourneyConfig(levelNumber) {
  const lvl = Math.max(1, Number(levelNumber) || 1);
  if (lvl === 1) {
    return {
      cols: 6,
      rows: 6,
      trainCount: 1,
      loops: 1,
      branches: 2,
      waypointsPerTrain: 0,
      distractorRatio: 0.3,
    };
  }
  if (lvl === 2) {
    return {
      cols: 8,
      rows: 8,
      trainCount: 1,
      loops: 1,
      branches: 3,
      waypointsPerTrain: 0,
      distractorRatio: 0.35,
    };
  }
  if (lvl === 3) {
    return {
      cols: 10,
      rows: 10,
      trainCount: 2,
      loops: 2,
      branches: 3,
      waypointsPerTrain: 0,
      distractorRatio: 0.38,
    };
  }
  if (lvl === 4) {
    return {
      cols: 12,
      rows: 12,
      trainCount: 2,
      loops: 2,
      branches: 4,
      waypointsPerTrain: 0,
      distractorRatio: 0.4,
    };
  }
  if (lvl === 5) {
    return {
      cols: 14,
      rows: 14,
      trainCount: 2,
      loops: 3,
      branches: 5,
      waypointsPerTrain: 1,
      distractorRatio: 0.42,
    };
  }
  if (lvl === 6) {
    return {
      cols: 16,
      rows: 16,
      trainCount: 2,
      loops: 3,
      branches: 6,
      waypointsPerTrain: 1,
      distractorRatio: 0.43,
    };
  }
  // Level 7+: epic 20x20 alternating with 14x14 / 16x16 rhythm
  const cycle = (lvl - 7) % 3;
  if (cycle === 0) {
    return {
      cols: 20,
      rows: 20,
      trainCount: 2,
      loops: 4,
      branches: 7,
      waypointsPerTrain: 1,
      distractorRatio: 0.44,
    };
  }
  if (cycle === 1) {
    return {
      cols: 14,
      rows: 14,
      trainCount: 2,
      loops: 3,
      branches: 5,
      waypointsPerTrain: 1,
      distractorRatio: 0.42,
    };
  }
  return {
    cols: 16,
    rows: 16,
    trainCount: 2,
    loops: 4,
    branches: 6,
    waypointsPerTrain: 1,
    distractorRatio: 0.43,
  };
}
