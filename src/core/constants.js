/**
 * Core direction, tile type, grid presets, and 1-to-5 train difficulty constants for World Rail 3D.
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
  TUNNEL: 'TUNNEL',
  STRAIGHT: 'STRAIGHT',
  CURVE: 'CURVE',
  DUAL_CURVE: 'DUAL_CURVE',
  CROSS: 'CROSS',
  TEE: 'TEE',
  FOUR_WAY: 'FOUR_WAY',
  SCENERY: 'SCENERY',
});

export const GRID_SIZE_OPTIONS = Object.freeze([6, 8, 10, 12, 14, 16, 20]);
export const TRAIN_COUNT_OPTIONS = Object.freeze([1, 2, 3, 4, 5]);
export const MAX_TRAINS = 5;

export const TIME_OF_DAY_OPTIONS = Object.freeze([
  { id: 'day', label: '☀️ 日間', shortLabel: '日間' },
  { id: 'sunset', label: '🌇 黃昏', shortLabel: '黃昏' },
  { id: 'night', label: '🌙 夜景', shortLabel: '夜景' },
  { id: 'auto', label: '🔄 自動輪替', shortLabel: '自動' },
]);

export const TUNNEL_PAIR_COLORS = Object.freeze([
  { id: 0, name: '金嶺隧道', hex: '#f59e0b', glowHex: '#fbbf24' },
  { id: 1, name: '碧波隧道', hex: '#06b6d4', glowHex: '#22d3ee' },
]);

export function resolveTimeOfDay(setting = 'day', levelNumber = 1) {
  if (setting === 'day' || setting === 'sunset' || setting === 'night') {
    return setting;
  }
  const cycle = ['day', 'sunset', 'night'];
  return cycle[(Math.max(1, Number(levelNumber) || 1) - 1) % cycle.length];
}

/**
 * Compute 1-to-3 star rating upon clearing a level.
 * Bonus gifts are always optional so kids never get stuck, while collecting them earns 2-3 stars!
 */
export function computeLevelStars({ collectedGifts = 0, totalGifts = 0, hintsUsed = 0 } = {}) {
  const total = Math.max(0, Number(totalGifts) || 0);
  const collected = Math.max(0, Math.min(total, Number(collectedGifts) || 0));
  const hints = Math.max(0, Number(hintsUsed) || 0);

  if (total > 0) {
    if (collected >= total) return 3;
    if (collected >= 1) return 2;
    return 1;
  }
  if (hints === 0) return 3;
  if (hints <= 2) return 2;
  return 1;
}

/**
 * 5 distinct high-contrast railway line liveries so up to 5 trains & 10 stations stay unmistakable.
 */
export const TRAIN_LINE_COLORS = Object.freeze([
  {
    index: 0,
    code: '1',
    name: '1號赤紅線',
    hex: '#dc3b35',
    glowHex: '#ef4444',
    solvedGlowHex: '#ff3838',
    bodyHex: '#e6ecee',
    stripeHex: '#c8322c',
  },
  {
    index: 1,
    code: '2',
    name: '2號鈷藍線',
    hex: '#2563eb',
    glowHex: '#3b82f6',
    solvedGlowHex: '#2563eb',
    bodyHex: '#e5ebf2',
    stripeHex: '#1d4ed8',
  },
  {
    index: 2,
    code: '3',
    name: '3號翡翠線',
    hex: '#16a34a',
    glowHex: '#22c55e',
    solvedGlowHex: '#16c954',
    bodyHex: '#e7efe9',
    stripeHex: '#15803d',
  },
  {
    index: 3,
    code: '4',
    name: '4號琥珀線',
    hex: '#ea580c',
    glowHex: '#f97316',
    solvedGlowHex: '#ff6a00',
    bodyHex: '#f2ece3',
    stripeHex: '#c2410c',
  },
  {
    index: 4,
    code: '5',
    name: '5號紫晶線',
    hex: '#c026d3',
    glowHex: '#d946ef',
    solvedGlowHex: '#d926f0',
    bodyHex: '#efe9f2',
    stripeHex: '#a21caf',
  },
]);

/**
 * Blend the colors of multiple railway lines sharing the same track segment.
 * Uses max-channel luminance normalization so overlapping routes (e.g. Red + Blue -> Violet,
 * Red + Green -> Bright Gold, Blue + Green -> Vivid Cyan) stay luminous and never turn muddy.
 */
export function blendLineColors(trainIndices, isSolved = true) {
  const unique = Array.from(
    new Set(
      Array.from(trainIndices || []).map(
        (idx) => ((idx % TRAIN_LINE_COLORS.length) + TRAIN_LINE_COLORS.length) % TRAIN_LINE_COLORS.length
      )
    )
  ).sort((a, b) => a - b);

  if (unique.length === 0) {
    return isSolved ? TRAIN_LINE_COLORS[0].solvedGlowHex : TRAIN_LINE_COLORS[0].glowHex;
  }
  if (unique.length === 1) {
    const line = TRAIN_LINE_COLORS[unique[0]];
    return isSolved ? line.solvedGlowHex : line.glowHex;
  }

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const idx of unique) {
    const hex = isSolved ? TRAIN_LINE_COLORS[idx].solvedGlowHex : TRAIN_LINE_COLORS[idx].glowHex;
    rSum += parseInt(hex.slice(1, 3), 16);
    gSum += parseInt(hex.slice(3, 5), 16);
    bSum += parseInt(hex.slice(5, 7), 16);
  }

  const n = unique.length;
  let r = rSum / n;
  let g = gSum / n;
  let b = bSum / n;

  const peak = Math.max(r, g, b, 1);
  const targetPeak = isSolved ? 255 : 242;
  const scale = targetPeak / peak;
  r = Math.min(255, Math.round(r * scale));
  g = Math.min(255, Math.round(g * scale));
  b = Math.min(255, Math.round(b * scale));

  const toHex = (v) => v.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export const DIFFICULTY_MODES = Object.freeze({
  journey: {
    id: 'journey',
    label: '環遊進階',
    shortLabel: '環遊',
    icon: '♾️',
    description: '由 6×6 單車一路升級至 20×20 五車大鐵網。',
  },
  classic: {
    id: 'classic',
    label: '經典小鎮',
    shortLabel: '8×8 · 1車',
    icon: '🧭',
    cols: 8,
    rows: 8,
    trainCount: 1,
    loops: 1,
    branches: 2,
    waypointsPerTrain: 0,
    distractorRatio: 0.34,
    description: '8×8 單列車，輕鬆體驗分支道岔與環迴。',
  },
  dual: {
    id: 'dual',
    label: '雙車交匯',
    shortLabel: '10×10 · 2車',
    icon: '🚉',
    cols: 10,
    rows: 10,
    trainCount: 2,
    loops: 2,
    branches: 3,
    waypointsPerTrain: 0,
    distractorRatio: 0.36,
    description: '10×10 雙列車共用鐵網與道岔分流。',
  },
  triple: {
    id: 'triple',
    label: '三車樞紐',
    shortLabel: '14×14 · 3車',
    icon: '🔀',
    cols: 14,
    rows: 14,
    trainCount: 3,
    loops: 3,
    branches: 5,
    waypointsPerTrain: 0,
    distractorRatio: 0.38,
    description: '14×14 三列車多分支與環迴立體樞紐。',
  },
  quad: {
    id: 'quad',
    label: '四車交響',
    shortLabel: '16×16 · 4車',
    icon: '🔁',
    cols: 16,
    rows: 16,
    trainCount: 4,
    loops: 3,
    branches: 6,
    waypointsPerTrain: 0,
    distractorRatio: 0.38,
    description: '16×16 四列車大區域高密度鐵路調度。',
  },
  mega20: {
    id: 'mega20',
    label: '20×20 五車大網',
    shortLabel: '20×20 · 5車',
    icon: '🌐',
    cols: 20,
    rows: 20,
    trainCount: 5,
    loops: 4,
    branches: 7,
    waypointsPerTrain: 0,
    distractorRatio: 0.38,
    description: '400 格史詩 20×20 滿編五列車終極鐵道網！',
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
      trainCount: 2,
      loops: 1,
      branches: 3,
      waypointsPerTrain: 0,
      distractorRatio: 0.34,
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
      distractorRatio: 0.36,
    };
  }
  if (lvl === 4) {
    return {
      cols: 12,
      rows: 12,
      trainCount: 3,
      loops: 2,
      branches: 4,
      waypointsPerTrain: 0,
      distractorRatio: 0.38,
    };
  }
  if (lvl === 5) {
    return {
      cols: 14,
      rows: 14,
      trainCount: 3,
      loops: 3,
      branches: 5,
      waypointsPerTrain: 0,
      distractorRatio: 0.38,
    };
  }
  if (lvl === 6) {
    return {
      cols: 16,
      rows: 16,
      trainCount: 4,
      loops: 3,
      branches: 6,
      waypointsPerTrain: 0,
      distractorRatio: 0.38,
    };
  }
  // Level 7+: epic 20x20 5-train alternating with 14x14 (3-train) and 16x16 (4-train)
  const cycle = (lvl - 7) % 3;
  if (cycle === 0) {
    return {
      cols: 20,
      rows: 20,
      trainCount: 5,
      loops: 4,
      branches: 7,
      waypointsPerTrain: 0,
      distractorRatio: 0.38,
    };
  }
  if (cycle === 1) {
    return {
      cols: 14,
      rows: 14,
      trainCount: 3,
      loops: 3,
      branches: 5,
      waypointsPerTrain: 0,
      distractorRatio: 0.38,
    };
  }
  return {
    cols: 16,
    rows: 16,
    trainCount: 4,
    loops: 3,
    branches: 6,
    waypointsPerTrain: 0,
    distractorRatio: 0.38,
  };
}
