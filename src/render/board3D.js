import * as THREE from '../../vendor/three/three.module.js';
import {
  DIR,
  DIR_DX,
  DIR_DY,
  TILE_TYPE,
  TRAIN_LINE_COLORS,
  TUNNEL_PAIR_COLORS,
  blendLineColors,
} from '../core/constants.js';
import { isRotatableTrack } from '../core/tiles.js';
import { makePairKey } from '../core/solver.js';

/**
 * Build a crisp flat-topped curved rectangular rail BufferGeometry centered at (cx, cz)
 * sweeping between angle startA and endA in the XZ plane, with proper outward/upward normals.
 */
function createArcBarGeometry(cx, cz, radius, width, height, startA, endA, segments = 12) {
  const rIn = radius - width / 2;
  const rOut = radius + width / 2;
  const y0 = 0;
  const y1 = height;
  const positions = [];
  const indices = [];

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const a = startA + (endA - startA) * t;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const xIn = cx + rIn * ca;
    const zIn = cz + rIn * sa;
    const xOut = cx + rOut * ca;
    const zOut = cz + rOut * sa;

    positions.push(
      xIn, y0, zIn,
      xOut, y0, zOut,
      xOut, y1, zOut,
      xIn, y1, zIn
    );
  }

  for (let i = 0; i < segments; i += 1) {
    const base = i * 4;
    const next = (i + 1) * 4;
    indices.push(base + 3, next + 2, base + 2, base + 3, next + 3, next + 2);
    indices.push(base + 1, next + 2, next + 1, base + 1, base + 2, next + 2);
    indices.push(base + 0, next + 3, base + 3, base + 0, next + 0, next + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build an organic sloped faceted mountain ridge prism running along the X axis
 * (wide grounded base -> angled cliff shoulders -> natural peaked ridge crest)
 * so contiguous mountain tunnels read as natural Alpine peaks rather than boxy blocks.
 */
function createMountainRidgePrismGeometry(lengthX, baseZ, shoulderZ, shoulderY, ridgeY) {
  const hx = lengthX / 2;
  const bz = baseZ / 2;
  const sz = shoulderZ / 2;
  // Cross-section profile (CCW in YZ looking from +X):
  // 0: (-bz, 0), 1: (-sz, shoulderY), 2: (0, ridgeY), 3: (sz, shoulderY), 4: (bz, 0)
  const profile = [
    [-bz, 0],
    [-sz, shoulderY],
    [0, ridgeY],
    [sz, shoulderY],
    [bz, 0],
  ];
  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  // Sloped North & South mountain faces along X (outward CCW normals)
  for (let i = 0; i < profile.length - 1; i += 1) {
    const [z0, y0] = profile[i];
    const [z1, y1] = profile[i + 1];
    const pL0 = [-hx, y0, z0];
    const pL1 = [-hx, y1, z1];
    const pR0 = [hx, y0, z0];
    const pR1 = [hx, y1, z1];
    pushTri(pL0, pR1, pR0);
    pushTri(pL0, pL1, pR1);
  }
  // End caps at -hx and +hx (fan from base center)
  const cL = [-hx, 0, 0];
  const cR = [hx, 0, 0];
  for (let i = 0; i < profile.length - 1; i += 1) {
    const [z0, y0] = profile[i];
    const [z1, y1] = profile[i + 1];
    pushTri(cL, [-hx, y1, z1], [-hx, y0, z0]);
    pushTri(cR, [hx, y0, z0], [hx, y1, z1]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a high-contrast checkered 3D finish flag texture bordered by the station's line color & gold.
 */
function create3DFlagTexture(accentHex) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 80;
  const ctx = c.getContext('2d');

  // Outer station color border
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 128, 80);

  // Inner gold hairline
  ctx.fillStyle = '#fde047';
  ctx.fillRect(7, 7, 114, 66);

  // 4x3 crisp checkered pattern
  const pad = 11;
  const cols = 4;
  const rows = 3;
  const cw = (128 - pad * 2) / cols;
  const ch = (80 - pad * 2) / rows;
  for (let x = 0; x < cols; x += 1) {
    for (let y = 0; y < rows; y += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#0f172a';
      ctx.fillRect(pad + x * cw, pad + y * ch, cw + 0.5, ch + 0.5);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-performance 3D board & diorama builder using shared geometries & material caches
 * supporting 20x20 boards, 5 distinct station-matched train lines, House START stations, Flag END towers,
 * paired 3D mountain tunnels, spinning country-themed bonus gifts, night window lighting, and toybox pokes.
 */
export class Board3DRenderer {
  constructor(boardGroup) {
    this.root = boardGroup;
    this.tileEntries = [];
    this.entryByKey = new Map();
    this.animatedProps = [];
    this.nightWindowMeshes = [];
    this.cursorMesh = null;
    this.currentBoard = null;
    this.timeOfDay = 'day';

    this._initSharedGeometries();
    this.materials = {};
    this.lineAccentMats = [];
    this.lineGlowMats = [];
    this.lineSolvedMats = [];
    this.lineBeaconMats = [];
    this.lineBeaconSolvedMats = [];
    this.lineFlagMats = [];
    this.tunnelPairMats = [];
    this.tunnelPairRimMats = [];
    this.blendedGlowCache = new Map();
  }

  _initSharedGeometries() {
    this.geo = {
      groundCell: new THREE.BoxGeometry(1.0, 0.24, 1.0),
      waterCell: new THREE.BoxGeometry(1.0, 0.16, 1.0),
      plinthBase: new THREE.BoxGeometry(0.92, 0.08, 0.92),
      plinthTop: new THREE.BoxGeometry(0.88, 0.04, 0.88),
      // Straight N-S track components
      straightBallast: new THREE.BoxGeometry(0.36, 0.035, 1.0),
      straightSleeper: new THREE.BoxGeometry(0.32, 0.028, 0.06),
      straightRail: new THREE.BoxGeometry(0.042, 0.048, 1.0),
      straightGlow: new THREE.BoxGeometry(0.18, 0.022, 0.96),
      // Stub track (center to North edge) for stations & tunnels
      stubBallast: new THREE.BoxGeometry(0.36, 0.035, 0.52),
      stubRail: new THREE.BoxGeometry(0.042, 0.048, 0.52),
      stubGlow: new THREE.BoxGeometry(0.18, 0.022, 0.5),
      // 90-degree N-E curved track (corner at +0.5, -0.5; angles PI/2 -> PI)
      curveBallast: createArcBarGeometry(0.5, -0.5, 0.5, 0.36, 0.035, Math.PI / 2, Math.PI, 12),
      curveRailIn: createArcBarGeometry(0.5, -0.5, 0.36, 0.042, 0.048, Math.PI / 2, Math.PI, 12),
      curveRailOut: createArcBarGeometry(0.5, -0.5, 0.64, 0.042, 0.048, Math.PI / 2, Math.PI, 12),
      curveGlow: createArcBarGeometry(0.5, -0.5, 0.5, 0.18, 0.022, Math.PI / 2, Math.PI, 12),
      // Bridges
      bridgeDeck: new THREE.BoxGeometry(0.52, 0.08, 1.0),
      bridgeParapet: new THREE.BoxGeometry(0.06, 0.14, 1.0),
      // Switch stand
      switchBox: new THREE.BoxGeometry(0.1, 0.08, 0.1),
      switchPost: new THREE.CylinderGeometry(0.016, 0.016, 0.18, 6),
      switchLamp: new THREE.SphereGeometry(0.04, 8, 8),
      // Waypoint marker
      wpBase: new THREE.CylinderGeometry(0.13, 0.16, 0.08, 8),
      wpGem: new THREE.OctahedronGeometry(0.1, 0),
      // Optional Bonus Gift Box (spinning wrapped parcel)
      giftCube: new THREE.BoxGeometry(0.22, 0.19, 0.22),
      giftRibbonA: new THREE.BoxGeometry(0.236, 0.205, 0.056),
      giftRibbonB: new THREE.BoxGeometry(0.056, 0.205, 0.236),
      giftBow: new THREE.SphereGeometry(0.05, 7, 7),
      giftHalo: new THREE.RingGeometry(0.115, 0.17, 18),
      // Realistic Contiguous 3D Mountain Tunnel & Sculpted Faceted Alpine Ridge
      tunnelPad: new THREE.BoxGeometry(0.96, 0.08, 0.96),
      tunnelPortalPrism: createMountainRidgePrismGeometry(0.84, 0.98, 0.54, 0.44, 0.64),
      tunnelRidgePrism: createMountainRidgePrismGeometry(1.26, 1.0, 0.56, 0.48, 0.72),
      tunnelRidgeSnow: createMountainRidgePrismGeometry(1.1, 0.36, 0.22, 0.11, 0.18),
      tunnelPeakMain: new THREE.ConeGeometry(0.48, 0.76, 7),
      tunnelPeakSide: new THREE.ConeGeometry(0.35, 0.56, 6),
      tunnelPeakCap: new THREE.ConeGeometry(0.22, 0.3, 7),
      tunnelPier: new THREE.BoxGeometry(0.14, 0.34, 0.18),
      tunnelWingWall: new THREE.BoxGeometry(0.1, 0.24, 0.24),
      tunnelLintel: new THREE.BoxGeometry(0.58, 0.11, 0.2),
      tunnelCoping: new THREE.BoxGeometry(0.62, 0.055, 0.23),
      tunnelKeystone: new THREE.BoxGeometry(0.14, 0.13, 0.22),
      tunnelLantern: new THREE.SphereGeometry(0.052, 8, 8),
      tunnelCaveDark: new THREE.BoxGeometry(0.36, 0.3, 0.56),
      // DISTINCT START HOUSE DEPOT (Pitched-Roof Train House + Chimney + Warm Windows + Signal Gantry)
      startPad: new THREE.BoxGeometry(0.94, 0.08, 0.94),
      startWall: new THREE.BoxGeometry(0.56, 0.24, 0.54),
      startWindows: new THREE.BoxGeometry(0.58, 0.09, 0.3),
      startRoofSlope: new THREE.BoxGeometry(0.39, 0.045, 0.6),
      startRidge: new THREE.BoxGeometry(0.07, 0.05, 0.6),
      startChimney: new THREE.BoxGeometry(0.09, 0.18, 0.09),
      startPortal: new THREE.BoxGeometry(0.36, 0.23, 0.06),
      gantryPost: new THREE.BoxGeometry(0.045, 0.42, 0.045),
      gantryBeam: new THREE.BoxGeometry(0.54, 0.055, 0.06),
      // DISTINCT END FLAG TERMINAL (Elevated Plaza + Grand Hall + Tower + Tall Golden Flagpole + 3D Waving Flag)
      endPlaza: new THREE.BoxGeometry(0.96, 0.1, 0.96),
      endHall: new THREE.BoxGeometry(0.58, 0.34, 0.44),
      endRoof: new THREE.ConeGeometry(0.46, 0.26, 4),
      endTowerShaft: new THREE.BoxGeometry(0.24, 0.56, 0.24),
      endTowerSpire: new THREE.ConeGeometry(0.2, 0.28, 4),
      endClockBand: new THREE.BoxGeometry(0.26, 0.14, 0.26),
      endFlagPole: new THREE.CylinderGeometry(0.025, 0.028, 0.66, 8),
      endFlagFinial: new THREE.SphereGeometry(0.052, 8, 8),
      endFlagCloth: new THREE.PlaneGeometry(0.54, 0.34),
      beaconInner: new THREE.RingGeometry(0.35, 0.43, 24),
      beaconOuter: new THREE.RingGeometry(0.45, 0.52, 24),
      // Night window bands for cottages & towers
      cottageWinBand: new THREE.BoxGeometry(0.48, 0.095, 0.22),
      towerWinBandA: new THREE.BoxGeometry(0.256, 0.065, 0.256),
      towerWinBandB: new THREE.BoxGeometry(0.236, 0.055, 0.236),
      // Scenery primitives
      trunk: new THREE.CylinderGeometry(0.045, 0.065, 0.32, 6),
      pineLow: new THREE.ConeGeometry(0.24, 0.42, 7),
      pineHigh: new THREE.ConeGeometry(0.18, 0.36, 7),
      canopy: new THREE.DodecahedronGeometry(0.22, 0),
      smallSphere: new THREE.SphereGeometry(0.14, 7, 7),
      houseBody: new THREE.BoxGeometry(0.46, 0.32, 0.38),
      houseRoof: new THREE.ConeGeometry(0.36, 0.24, 4),
      towerTall: new THREE.BoxGeometry(0.24, 0.72, 0.24),
      towerMid: new THREE.BoxGeometry(0.22, 0.5, 0.22),
      mesaBase: new THREE.CylinderGeometry(0.24, 0.42, 0.46, 6),
      mountainPeak: new THREE.ConeGeometry(0.42, 0.72, 6),
      snowCap: new THREE.ConeGeometry(0.17, 0.28, 6),
    };
  }

  _buildThemeMaterials(theme) {
    Object.values(this.materials).forEach((m) => m?.dispose?.());
    this.lineAccentMats.forEach((m) => m?.dispose?.());
    this.lineGlowMats.forEach((m) => m?.dispose?.());
    this.lineSolvedMats.forEach((m) => m?.dispose?.());
    this.lineBeaconMats.forEach((m) => m?.dispose?.());
    this.lineBeaconSolvedMats.forEach((m) => m?.dispose?.());
    this.lineFlagMats.forEach((m) => {
      m?.map?.dispose?.();
      m?.dispose?.();
    });
    this.tunnelPairMats.forEach((m) => m?.dispose?.());
    this.tunnelPairRimMats.forEach((m) => m?.dispose?.());
    this.blendedGlowCache.forEach((m) => m?.dispose?.());
    this.blendedGlowCache.clear();

    const p = theme.palette;
    const giftMeta = theme.giftMeta || { boxHex: '#e11d48', ribbonHex: '#fde047' };

    this.lineAccentMats = TRAIN_LINE_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c.hex, roughness: 0.42, metalness: 0.12 })
    );
    // Energized (partial route connected to Start): exact station color at soft translucent glow
    this.lineGlowMats = TRAIN_LINE_COLORS.map(
      (c) =>
        new THREE.MeshBasicMaterial({
          color: c.glowHex,
          transparent: true,
          opacity: 0.72,
        })
    );
    // Solved (full Start -> End route): full vibrant opaque station color
    this.lineSolvedMats = TRAIN_LINE_COLORS.map(
      (c) => new THREE.MeshBasicMaterial({ color: c.solvedGlowHex })
    );
    this.lineBeaconMats = TRAIN_LINE_COLORS.map(
      (c) =>
        new THREE.MeshBasicMaterial({
          color: c.hex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
        })
    );
    this.lineBeaconSolvedMats = TRAIN_LINE_COLORS.map(
      (c) =>
        new THREE.MeshBasicMaterial({
          color: c.solvedGlowHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.96,
        })
    );
    this.lineFlagMats = TRAIN_LINE_COLORS.map(
      (c) =>
        new THREE.MeshBasicMaterial({
          map: create3DFlagTexture(c.hex),
          side: THREE.DoubleSide,
        })
    );
    this.tunnelPairMats = TUNNEL_PAIR_COLORS.map(
      (c) => new THREE.MeshBasicMaterial({ color: c.glowHex })
    );
    this.tunnelPairRimMats = TUNNEL_PAIR_COLORS.map(
      (c) =>
        new THREE.MeshStandardMaterial({
          color: c.hex,
          emissive: c.hex,
          emissiveIntensity: 0.42,
          roughness: 0.32,
          metalness: 0.28,
        })
    );

    this.materials = {
      groundA: new THREE.MeshStandardMaterial({ color: p.groundA, roughness: 0.92 }),
      groundB: new THREE.MeshStandardMaterial({ color: p.groundB, roughness: 0.92 }),
      water: new THREE.MeshStandardMaterial({
        color: p.water,
        roughness: 0.22,
        metalness: 0.15,
      }),
      plinthBase: new THREE.MeshStandardMaterial({ color: p.tileBorder, roughness: 0.82 }),
      plinthTop: new THREE.MeshStandardMaterial({ color: p.tileBase, roughness: 0.76 }),
      ballast: new THREE.MeshStandardMaterial({ color: p.ballast, roughness: 0.95 }),
      sleeper: new THREE.MeshStandardMaterial({ color: p.sleeper, roughness: 0.88 }),
      railSteel: new THREE.MeshStandardMaterial({
        color: p.railSteel,
        roughness: 0.28,
        metalness: 0.78,
      }),
      bridgeDeck: new THREE.MeshStandardMaterial({
        color:
          theme.bridgeStyle === 'red_arch'
            ? '#a3353d'
            : theme.bridgeStyle === 'wood'
              ? '#8f5e36'
              : '#9ca3ad',
        roughness: 0.65,
      }),
      bridgeParapet: new THREE.MeshStandardMaterial({
        color:
          theme.bridgeStyle === 'red_arch'
            ? '#7d242c'
            : theme.bridgeStyle === 'cable'
              ? '#2a5a8c'
              : '#737982',
        roughness: 0.55,
      }),
      switchMetal: new THREE.MeshStandardMaterial({ color: '#3b424c', roughness: 0.4, metalness: 0.6 }),
      switchLampOn: new THREE.MeshBasicMaterial({ color: '#34d399' }),
      switchLampOff: new THREE.MeshBasicMaterial({ color: '#d97706' }),
      glowSolved: new THREE.MeshBasicMaterial({ color: '#34d399' }),
      stationWall: new THREE.MeshStandardMaterial({ color: p.stationWall, roughness: 0.7 }),
      stationWin: new THREE.MeshBasicMaterial({ color: '#ffe89c' }),
      nightWin: new THREE.MeshBasicMaterial({ color: '#ffea8a' }),
      depotDark: new THREE.MeshStandardMaterial({ color: '#2b3440', roughness: 0.72, metalness: 0.2 }),
      depotMetal: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.42, metalness: 0.5 }),
      portalDark: new THREE.MeshBasicMaterial({ color: '#090d16' }),
      endPlazaGold: new THREE.MeshStandardMaterial({ color: '#e6d8bd', roughness: 0.62 }),
      spireDark: new THREE.MeshStandardMaterial({ color: '#253140', roughness: 0.5, metalness: 0.28 }),
      beaconSolved: new THREE.MeshBasicMaterial({
        color: '#22c55e',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
      }),
      goldStar: new THREE.MeshBasicMaterial({ color: '#fde047' }),
      goldStarSolved: new THREE.MeshBasicMaterial({ color: '#4ade80' }),
      // Bonus Gift Box materials
      giftBox: new THREE.MeshStandardMaterial({
        color: giftMeta.boxHex,
        emissive: giftMeta.boxHex,
        emissiveIntensity: 0.22,
        roughness: 0.34,
        metalness: 0.14,
      }),
      giftRibbon: new THREE.MeshStandardMaterial({
        color: giftMeta.ribbonHex,
        emissive: giftMeta.ribbonHex,
        emissiveIntensity: 0.35,
        roughness: 0.26,
        metalness: 0.3,
      }),
      giftHalo: new THREE.MeshBasicMaterial({
        color: '#fde047',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      }),
      giftHaloReady: new THREE.MeshBasicMaterial({
        color: '#4ade80',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      }),
      // Scenery materials
      woodTrunk: new THREE.MeshStandardMaterial({ color: '#593d2b', roughness: 0.9 }),
      sakuraLeaf: new THREE.MeshStandardMaterial({ color: '#e39cb2', roughness: 0.78 }),
      pineGreen: new THREE.MeshStandardMaterial({ color: '#2b523d', roughness: 0.85 }),
      oakGreen: new THREE.MeshStandardMaterial({ color: '#3e6b3f', roughness: 0.84 }),
      toriiRed: new THREE.MeshStandardMaterial({ color: '#b83232', roughness: 0.58 }),
      stoneLight: new THREE.MeshStandardMaterial({ color: '#d2c9b8', roughness: 0.8 }),
      stoneDark: new THREE.MeshStandardMaterial({ color: '#59636e', roughness: 0.75 }),
      mountainRock: new THREE.MeshStandardMaterial({ color: '#5c6b78', roughness: 0.88 }),
      snowWhite: new THREE.MeshStandardMaterial({ color: '#eef4f8', roughness: 0.65 }),
      mesaRed: new THREE.MeshStandardMaterial({ color: '#a35236', roughness: 0.88 }),
      cactusGreen: new THREE.MeshStandardMaterial({ color: '#3f7343', roughness: 0.82 }),
      lavender: new THREE.MeshStandardMaterial({ color: '#725699', roughness: 0.85 }),
      sunflowerGold: new THREE.MeshStandardMaterial({ color: '#d9a520', roughness: 0.72 }),
      glassTower: new THREE.MeshStandardMaterial({ color: '#4c7391', roughness: 0.25, metalness: 0.6 }),
      glassTowerAlt: new THREE.MeshStandardMaterial({ color: '#6188a6', roughness: 0.25, metalness: 0.6 }),
      chaletWood: new THREE.MeshStandardMaterial({ color: '#8c603d', roughness: 0.82 }),
      goldGem: new THREE.MeshStandardMaterial({
        color: '#f5b82e',
        emissive: '#946200',
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.65,
      }),
    };
  }

  setTimeOfDay(mode = 'day') {
    this.timeOfDay = mode === 'sunset' || mode === 'night' ? mode : 'day';
    const isNight = this.timeOfDay === 'night';
    const isSunset = this.timeOfDay === 'sunset';
    const showWarmWindows = isNight || isSunset;

    for (const mesh of this.nightWindowMeshes) {
      mesh.visible = showWarmWindows;
    }

    if (this.materials.stationWin) {
      this.materials.stationWin.color.set(isNight ? '#fff099' : isSunset ? '#ffd86b' : '#ffe89c');
    }
    if (this.materials.nightWin) {
      this.materials.nightWin.color.set(isNight ? '#ffef8a' : '#ffcf66');
    }
    if (this.materials.glassTower) {
      this.materials.glassTower.emissive.set(isNight ? '#1e3a5f' : '#000000');
      this.materials.glassTower.emissiveIntensity = isNight ? 0.5 : 0;
    }
    if (this.materials.glassTowerAlt) {
      this.materials.glassTowerAlt.emissive.set(isNight ? '#24476e' : '#000000');
      this.materials.glassTowerAlt.emissiveIntensity = isNight ? 0.48 : 0;
    }
    if (this.materials.giftBox) {
      this.materials.giftBox.emissiveIntensity = isNight ? 0.45 : isSunset ? 0.3 : 0.22;
    }
    if (this.materials.giftRibbon) {
      this.materials.giftRibbon.emissiveIntensity = isNight ? 0.65 : isSunset ? 0.45 : 0.35;
    }
  }

  clear() {
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.tileEntries = [];
    this.entryByKey.clear();
    this.animatedProps = [];
    this.nightWindowMeshes = [];
    this.cursorMesh = null;
  }

  buildBoard(board) {
    this.clear();
    this.currentBoard = board;
    this._buildThemeMaterials(board.theme);

    const { cols, rows, grid } = board;

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = grid[y][x];
        if (!tile) continue;

        const wx = x - (cols - 1) / 2;
        const wz = y - (rows - 1) / 2;

        const tileGroup = new THREE.Group();
        tileGroup.position.set(wx, 0, wz);

        if (tile.isWater) {
          const waterMesh = new THREE.Mesh(this.geo.waterCell, this.materials.water);
          waterMesh.position.y = -0.04;
          waterMesh.receiveShadow = true;
          tileGroup.add(waterMesh);
        } else {
          const groundMesh = new THREE.Mesh(
            this.geo.groundCell,
            (x + y) % 2 === 0 ? this.materials.groundA : this.materials.groundB
          );
          groundMesh.position.y = -0.06;
          groundMesh.receiveShadow = true;
          tileGroup.add(groundMesh);
        }

        const entry = {
          tile,
          tileGroup,
          worldX: wx,
          worldZ: wz,
          rotGroup: null,
          glowBranches: [],
          switchLamp: null,
          beaconRings: [],
          flagPivot: null,
          flagBoostTimer: 0,
          waypointGem: null,
          giftGroup: null,
          giftBox: null,
          giftHalo: null,
          tunnelGlowMesh: null,
          tunnelPairId: tile.tunnelPairId ?? null,
          interactiveGroup: null,
          interactiveBaseY: 0,
          interactiveBaseRotY: 0,
          windmillProp: null,
          pokeMeta: null,
          pokeAnim: null,
        };

        if (tile.type === TILE_TYPE.SCENERY) {
          if (tile.sceneryKind && tile.sceneryKind !== 'river_bank') {
            this._addScenery3D(tileGroup, tile.sceneryKind, x, y, entry);
          }
        } else if (tile.type === TILE_TYPE.START) {
          this._addStartDepot3D(tileGroup, tile, entry);
        } else if (tile.type === TILE_TYPE.END) {
          this._addEndTerminal3D(tileGroup, tile, entry);
        } else if (tile.type === TILE_TYPE.TUNNEL) {
          this._addTunnelPortal3D(tileGroup, tile, entry);
        } else {
          this._addTrackTile3D(tileGroup, tile, entry);
        }

        this.root.add(tileGroup);
        this.tileEntries.push(entry);
        this.entryByKey.set(`${x},${y}`, entry);
      }
    }

    this._buildCursor3D();
    this.setTimeOfDay(this.timeOfDay);
  }

  _addStraightSegment(parent, glowBranches, basePorts, isBridge = false) {
    const g = new THREE.Group();
    if (isBridge) {
      const deck = new THREE.Mesh(this.geo.bridgeDeck, this.materials.bridgeDeck);
      deck.position.y = 0.08;
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);

      const leftWall = new THREE.Mesh(this.geo.bridgeParapet, this.materials.bridgeParapet);
      leftWall.position.set(-0.26, 0.14, 0);
      leftWall.castShadow = true;
      g.add(leftWall);

      const rightWall = new THREE.Mesh(this.geo.bridgeParapet, this.materials.bridgeParapet);
      rightWall.position.set(0.26, 0.14, 0);
      rightWall.castShadow = true;
      g.add(rightWall);
    }

    const ballast = new THREE.Mesh(this.geo.straightBallast, this.materials.ballast);
    ballast.position.y = 0.135;
    ballast.receiveShadow = true;
    g.add(ballast);

    for (let i = 0; i < 5; i += 1) {
      const sl = new THREE.Mesh(this.geo.straightSleeper, this.materials.sleeper);
      sl.position.set(0, 0.16, -0.4 + i * 0.2);
      g.add(sl);
    }

    const rL = new THREE.Mesh(this.geo.straightRail, this.materials.railSteel);
    rL.position.set(-0.14, 0.186, 0);
    rL.castShadow = true;
    g.add(rL);

    const rR = new THREE.Mesh(this.geo.straightRail, this.materials.railSteel);
    rR.position.set(0.14, 0.186, 0);
    rR.castShadow = true;
    g.add(rR);

    const glow = new THREE.Mesh(this.geo.straightGlow, this.lineGlowMats[0]);
    glow.position.y = 0.178;
    glow.visible = false;
    g.add(glow);

    glowBranches.push({ basePorts, mesh: glow });
    parent.add(g);
    return g;
  }

  _addCurveSegment(parent, glowBranches, basePorts, rotQuarterTurnsCW = 0) {
    const g = new THREE.Group();
    g.rotation.y = -rotQuarterTurnsCW * (Math.PI / 2);

    const ballast = new THREE.Mesh(this.geo.curveBallast, this.materials.ballast);
    ballast.position.y = 0.12;
    ballast.receiveShadow = true;
    g.add(ballast);

    for (let i = 0; i < 5; i += 1) {
      const a = Math.PI / 2 + ((i + 0.5) / 5) * (Math.PI / 2);
      const sl = new THREE.Mesh(this.geo.straightSleeper, this.materials.sleeper);
      sl.position.set(0.5 + 0.5 * Math.cos(a), 0.16, -0.5 + 0.5 * Math.sin(a));
      sl.rotation.y = -a;
      g.add(sl);
    }

    const rIn = new THREE.Mesh(this.geo.curveRailIn, this.materials.railSteel);
    rIn.position.y = 0.162;
    rIn.castShadow = true;
    g.add(rIn);

    const rOut = new THREE.Mesh(this.geo.curveRailOut, this.materials.railSteel);
    rOut.position.y = 0.162;
    rOut.castShadow = true;
    g.add(rOut);

    const glow = new THREE.Mesh(this.geo.curveGlow, this.lineGlowMats[0]);
    glow.position.y = 0.172;
    glow.visible = false;
    g.add(glow);

    glowBranches.push({ basePorts, mesh: glow });
    parent.add(g);
    return g;
  }

  _addTrackTile3D(tileGroup, tile, entry) {
    const rotGroup = new THREE.Group();
    rotGroup.rotation.y = -tile.currentAngle;
    entry.rotGroup = rotGroup;

    if (!tile.isBridge) {
      const base = new THREE.Mesh(this.geo.plinthBase, this.materials.plinthBase);
      base.position.y = 0.06;
      base.receiveShadow = true;
      base.castShadow = true;
      rotGroup.add(base);

      const top = new THREE.Mesh(this.geo.plinthTop, this.materials.plinthTop);
      top.position.y = 0.11;
      top.receiveShadow = true;
      rotGroup.add(top);
    }

    if (tile.type === TILE_TYPE.STRAIGHT) {
      this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.SOUTH], tile.isBridge);
    } else if (tile.type === TILE_TYPE.CURVE) {
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.EAST], 0);
    } else if (tile.type === TILE_TYPE.DUAL_CURVE) {
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.EAST], 0);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.SOUTH, DIR.WEST], 2);
    } else if (tile.type === TILE_TYPE.CROSS) {
      this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.SOUTH], false);
      const horiz = this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.EAST, DIR.WEST], false);
      horiz.rotation.y = -Math.PI / 2;
    } else if (tile.type === TILE_TYPE.TEE) {
      this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.SOUTH], false);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.EAST], 0);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.EAST, DIR.SOUTH], 1);

      const box = new THREE.Mesh(this.geo.switchBox, this.materials.switchMetal);
      box.position.set(-0.34, 0.17, 0);
      box.castShadow = true;
      rotGroup.add(box);
      const post = new THREE.Mesh(this.geo.switchPost, this.materials.switchMetal);
      post.position.set(-0.34, 0.28, 0);
      rotGroup.add(post);
      const lamp = new THREE.Mesh(this.geo.switchLamp, this.materials.switchLampOff);
      lamp.position.set(-0.34, 0.38, 0);
      rotGroup.add(lamp);
      entry.switchLamp = lamp;
    } else if (tile.type === TILE_TYPE.FOUR_WAY) {
      this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.SOUTH], false);
      const horiz = this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.EAST, DIR.WEST], false);
      horiz.rotation.y = -Math.PI / 2;
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.EAST], 0);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.EAST, DIR.SOUTH], 1);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.SOUTH, DIR.WEST], 2);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.WEST, DIR.NORTH], 3);

      const lamp = new THREE.Mesh(this.geo.switchLamp, this.materials.switchLampOn);
      lamp.position.set(0, 0.24, 0);
      rotGroup.add(lamp);
      entry.switchLamp = lamp;
    }

    tileGroup.add(rotGroup);

    if (tile.isWaypoint) {
      const wpGroup = new THREE.Group();
      wpGroup.position.set(-0.33, 0.15, -0.33);
      const wpBase = new THREE.Mesh(this.geo.wpBase, this.materials.switchMetal);
      wpGroup.add(wpBase);
      const gem = new THREE.Mesh(this.geo.wpGem, this.materials.goldGem);
      gem.position.y = 0.22;
      gem.castShadow = true;
      wpGroup.add(gem);
      tileGroup.add(wpGroup);
      entry.waypointGem = gem;
      this.animatedProps.push({ kind: 'spin', mesh: gem, speed: 2.0 });
    }

    if (tile.bonusGift) {
      this._addBonusGift3D(tileGroup, tile, entry);
    }
  }

  _addBonusGift3D(tileGroup, tile, entry) {
    // Positioned in the clear front-left trackside pocket so it never hides straight/curve/switch rails
    const giftGroup = new THREE.Group();
    giftGroup.position.set(-0.33, 0.145, 0.33);

    const halo = new THREE.Mesh(this.geo.giftHalo, this.materials.giftHalo);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.015;
    giftGroup.add(halo);

    const boxGroup = new THREE.Group();
    boxGroup.position.y = 0.16;

    const cube = new THREE.Mesh(this.geo.giftCube, this.materials.giftBox);
    cube.castShadow = true;
    boxGroup.add(cube);

    const ribA = new THREE.Mesh(this.geo.giftRibbonA, this.materials.giftRibbon);
    const ribB = new THREE.Mesh(this.geo.giftRibbonB, this.materials.giftRibbon);
    boxGroup.add(ribA, ribB);

    const bowL = new THREE.Mesh(this.geo.giftBow, this.materials.giftRibbon);
    bowL.position.set(-0.045, 0.125, 0);
    bowL.scale.set(1.1, 0.72, 0.85);
    const bowR = new THREE.Mesh(this.geo.giftBow, this.materials.giftRibbon);
    bowR.position.set(0.045, 0.125, 0);
    bowR.scale.set(1.1, 0.72, 0.85);
    boxGroup.add(bowL, bowR);

    giftGroup.add(boxGroup);
    tileGroup.add(giftGroup);

    entry.giftGroup = giftGroup;
    entry.giftBox = boxGroup;
    entry.giftHalo = halo;
  }

  _addTrackStub(tileGroup, dir, tIdx, dynamicGlow = false) {
    const stubGroup = new THREE.Group();
    stubGroup.rotation.y = -dir * (Math.PI / 2);

    const ballast = new THREE.Mesh(this.geo.stubBallast, this.materials.ballast);
    ballast.position.set(0, 0.125, -0.25);
    stubGroup.add(ballast);

    for (let i = 0; i < 3; i += 1) {
      const sl = new THREE.Mesh(this.geo.straightSleeper, this.materials.sleeper);
      sl.position.set(0, 0.155, -0.14 - i * 0.15);
      stubGroup.add(sl);
    }

    const rL = new THREE.Mesh(this.geo.stubRail, this.materials.railSteel);
    rL.position.set(-0.14, 0.18, -0.25);
    stubGroup.add(rL);
    const rR = new THREE.Mesh(this.geo.stubRail, this.materials.railSteel);
    rR.position.set(0.14, 0.18, -0.25);
    stubGroup.add(rR);

    const glow = new THREE.Mesh(
      this.geo.stubGlow,
      this.lineSolvedMats[tIdx % this.lineSolvedMats.length]
    );
    glow.position.set(0, 0.174, -0.25);
    if (dynamicGlow) glow.visible = false;
    stubGroup.add(glow);
    tileGroup.add(stubGroup);
    return glow;
  }

  /**
   * REALISTIC 3D MOUNTAIN RAILWAY TUNNEL MOUTH (`TILE_TYPE.TUNNEL`):
   * Classic stone-masonry portal with angled retaining wing walls, keystone & tiny signal lantern,
   * deep dark tunnel bore, and a wide rocky mountain slope extending seamlessly into the adjacent
   * `tunnel_ridge` mountain cells so the entire tunnel reads as ONE physical mountain massif.
   * Mouths strictly face EAST or WEST (never NORTH).
   */
  _addTunnelPortal3D(tileGroup, tile, entry) {
    const dir = tile.entryDir;

    const pad = new THREE.Mesh(this.geo.tunnelPad, this.materials.plinthBase);
    pad.position.y = 0.06;
    pad.receiveShadow = true;
    tileGroup.add(pad);

    const stubGlow = this._addTrackStub(tileGroup, dir, 0, true);
    entry.tunnelGlowMesh = stubGlow;

    const tunnelGroup = new THREE.Group();
    tunnelGroup.rotation.y = -dir * (Math.PI / 2);

    const themeId = this.currentBoard?.theme?.id || 'japan';
    const rockMat = themeId === 'usa' ? this.materials.mesaRed : this.materials.mountainRock;
    const summitMat =
      themeId === 'switzerland' || themeId === 'japan'
        ? this.materials.snowWhite
        : themeId === 'usa'
          ? this.materials.sunflowerGold
          : this.materials.oakGreen;
    const treeMat =
      themeId === 'japan' || themeId === 'hk'
        ? this.materials.sakuraLeaf
        : themeId === 'switzerland'
          ? this.materials.pineGreen
          : this.materials.oakGreen;

    // Seamless sloped mountain ridge extending backward (+Z = +0.62) into the adjacent tunnel_ridge cell
    const slopePrism = new THREE.Mesh(this.geo.tunnelPortalPrism, rockMat);
    slopePrism.rotation.y = Math.PI / 2;
    slopePrism.position.set(0, 0.06, 0.22);
    slopePrism.castShadow = true;
    slopePrism.receiveShadow = true;
    tunnelGroup.add(slopePrism);

    const shoulderPeak = new THREE.Mesh(this.geo.tunnelPeakSide, rockMat);
    shoulderPeak.position.set(0, 0.62, 0.28);
    shoulderPeak.scale.set(1.1, 1.05, 1.15);
    shoulderPeak.rotation.y = 0.35;
    shoulderPeak.castShadow = true;
    tunnelGroup.add(shoulderPeak);

    const shoulderCap = new THREE.Mesh(this.geo.tunnelPeakCap, summitMat);
    shoulderCap.position.set(0, 0.82, 0.28);
    shoulderCap.scale.setScalar(0.92);
    shoulderCap.rotation.y = 0.35;
    tunnelGroup.add(shoulderCap);

    // Side rocky outcrops flanking the portal
    const flankL = new THREE.Mesh(this.geo.tunnelPeakSide, rockMat);
    flankL.position.set(-0.34, 0.32, 0.14);
    flankL.scale.set(0.75, 0.72, 0.85);
    flankL.castShadow = true;
    const flankR = new THREE.Mesh(this.geo.tunnelPeakSide, rockMat);
    flankR.position.set(0.34, 0.32, 0.14);
    flankR.scale.set(0.75, 0.72, 0.85);
    flankR.castShadow = true;
    tunnelGroup.add(flankL, flankR);

    // Miniature hillside shrubs/pines perched on the mountain shoulder above the portal
    const bushL = new THREE.Mesh(this.geo.canopy, treeMat);
    bushL.position.set(-0.28, 0.48, 0.16);
    bushL.scale.setScalar(0.56);
    const bushR = new THREE.Mesh(this.geo.canopy, treeMat);
    bushR.position.set(0.28, 0.5, 0.22);
    bushR.scale.setScalar(0.52);
    tunnelGroup.add(bushL, bushR);

    // Deep dark tunnel bore tucked inside the stone masonry arch
    const cave = new THREE.Mesh(this.geo.tunnelCaveDark, this.materials.portalDark);
    cave.position.set(0, 0.24, -0.05);
    tunnelGroup.add(cave);

    // Classic railway dressed-stone portal piers, angled retaining wing walls, cornice & keystone
    const pierL = new THREE.Mesh(this.geo.tunnelPier, this.materials.stoneLight);
    pierL.position.set(-0.22, 0.25, -0.32);
    pierL.castShadow = true;
    const pierR = new THREE.Mesh(this.geo.tunnelPier, this.materials.stoneLight);
    pierR.position.set(0.22, 0.25, -0.32);
    pierR.castShadow = true;

    const wingL = new THREE.Mesh(this.geo.tunnelWingWall, this.materials.stoneDark);
    wingL.position.set(-0.33, 0.2, -0.36);
    wingL.rotation.y = 0.42;
    wingL.castShadow = true;
    const wingR = new THREE.Mesh(this.geo.tunnelWingWall, this.materials.stoneDark);
    wingR.position.set(0.33, 0.2, -0.36);
    wingR.rotation.y = -0.42;
    wingR.castShadow = true;

    const lintel = new THREE.Mesh(this.geo.tunnelLintel, this.materials.stoneLight);
    lintel.position.set(0, 0.42, -0.32);
    lintel.castShadow = true;

    const coping = new THREE.Mesh(this.geo.tunnelCoping, this.materials.stoneDark);
    coping.position.set(0, 0.495, -0.32);
    coping.castShadow = true;

    const keystone = new THREE.Mesh(this.geo.tunnelKeystone, this.materials.stoneDark);
    keystone.position.set(0, 0.43, -0.34);

    // Classic tiny railway portal lantern mounted at the keystone (lights up in route color when connected)
    const lantern = new THREE.Mesh(this.geo.tunnelLantern, this.materials.switchLampOff);
    lantern.position.set(0, 0.47, -0.42);
    entry.tunnelLanternMesh = lantern;

    tunnelGroup.add(pierL, pierR, wingL, wingR, lintel, coping, keystone, lantern);
    tileGroup.add(tunnelGroup);

    entry.interactiveGroup = tunnelGroup;
    entry.interactiveBaseY = 0;
    entry.interactiveBaseRotY = tunnelGroup.rotation.y;
    entry.pokeMeta = {
      kind: 'tunnel',
      burstColor: themeId === 'usa' ? '#fdba74' : '#e2e8f0',
    };
  }

  /**
   * START station: Cozy Pitched-Roof Train House (🏠) + Departure Signal Gantry (no floating text labels).
   * Portal cleanly faces EAST, WEST, or SOUTH (never facing away from camera).
   */
  _addStartDepot3D(tileGroup, tile, entry) {
    const dir = tile.exitDir;
    const tIdx = (tile.trainIndex ?? 0) % TRAIN_LINE_COLORS.length;
    const lineMat = this.lineAccentMats[tIdx];

    // Charcoal station pad
    const pad = new THREE.Mesh(this.geo.startPad, this.materials.depotDark);
    pad.position.y = 0.08;
    pad.receiveShadow = true;
    tileGroup.add(pad);

    this._addTrackStub(tileGroup, dir, tIdx);

    // Train House oriented along `dir` (local -Z points toward `exitDir`)
    const shedGroup = new THREE.Group();
    shedGroup.rotation.y = -dir * (Math.PI / 2);

    // Warm station house body + cozy glowing side windows
    const lowerWall = new THREE.Mesh(this.geo.startWall, this.materials.stationWall);
    lowerWall.position.set(0, 0.24, 0.12);
    lowerWall.castShadow = true;
    lowerWall.receiveShadow = true;
    shedGroup.add(lowerWall);

    const sideWin = new THREE.Mesh(this.geo.startWindows, this.materials.stationWin);
    sideWin.position.set(0, 0.26, 0.16);
    shedGroup.add(sideWin);

    // Pitched house roof in the station's line color + ridge beam + chimney
    const roofL = new THREE.Mesh(this.geo.startRoofSlope, lineMat);
    roofL.position.set(-0.15, 0.43, 0.12);
    roofL.rotation.z = 0.58;
    roofL.castShadow = true;
    shedGroup.add(roofL);

    const roofR = new THREE.Mesh(this.geo.startRoofSlope, lineMat);
    roofR.position.set(0.15, 0.43, 0.12);
    roofR.rotation.z = -0.58;
    roofR.castShadow = true;
    shedGroup.add(roofR);

    const ridge = new THREE.Mesh(this.geo.startRidge, lineMat);
    ridge.position.set(0, 0.53, 0.12);
    ridge.castShadow = true;
    shedGroup.add(ridge);

    const chimney = new THREE.Mesh(this.geo.startChimney, this.materials.depotDark);
    chimney.position.set(0.14, 0.55, 0.24);
    chimney.castShadow = true;
    shedGroup.add(chimney);

    // Dark train house doorway opening facing exitDir (-Z)
    const portal = new THREE.Mesh(this.geo.startPortal, this.materials.portalDark);
    portal.position.set(0, 0.24, -0.15);
    shedGroup.add(portal);

    // Trackside overhead departure signal gantry right in front of the train house
    const postL = new THREE.Mesh(this.geo.gantryPost, this.materials.depotMetal);
    postL.position.set(-0.26, 0.31, -0.34);
    const postR = new THREE.Mesh(this.geo.gantryPost, this.materials.depotMetal);
    postR.position.set(0.26, 0.31, -0.34);
    const beam = new THREE.Mesh(this.geo.gantryBeam, lineMat);
    beam.position.set(0, 0.5, -0.34);
    shedGroup.add(postL, postR, beam);

    tileGroup.add(shedGroup);

    entry.interactiveGroup = shedGroup;
    entry.interactiveBaseY = 0;
    entry.interactiveBaseRotY = shedGroup.rotation.y;
    entry.pokeMeta = {
      kind: 'start_station',
      trainIndex: tile.trainIndex ?? 0,
      burstColor: TRAIN_LINE_COLORS[tIdx].solvedGlowHex,
    };
  }

  /**
   * END station: Tall Grand Flag Terminal + Double Pulsing Station-Colored Beacon Rings
   * + Tall Golden Flagpole with Animated Fluttering 3D Checkered Goal Flag (no floating text labels).
   */
  _addEndTerminal3D(tileGroup, tile, entry) {
    const dir = tile.entryDir;
    const tIdx = (tile.trainIndex ?? 0) % TRAIN_LINE_COLORS.length;
    const lineMat = this.lineAccentMats[tIdx];
    const beaconMat = this.lineBeaconMats[tIdx];

    // Warm grand plaza foundation
    const plaza = new THREE.Mesh(this.geo.endPlaza, this.materials.endPlazaGold);
    plaza.position.y = 0.08;
    plaza.receiveShadow = true;
    tileGroup.add(plaza);

    this._addTrackStub(tileGroup, dir, tIdx);

    // Double concentric pulsing ground beacon rings in this station's own color
    const innerRing = new THREE.Mesh(this.geo.beaconInner, beaconMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.135;
    tileGroup.add(innerRing);

    const outerRing = new THREE.Mesh(this.geo.beaconOuter, beaconMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.133;
    tileGroup.add(outerRing);

    entry.beaconRings.push(innerRing, outerRing);
    this.animatedProps.push({ kind: 'pulse', mesh: outerRing });

    // Grand Terminal Hall + Clock Tower + Tall Fluttering 3D Finish Flag offset behind entry portal
    const bldg = new THREE.Group();
    bldg.position.set(-DIR_DX[dir] * 0.14, 0.12, -DIR_DY[dir] * 0.14);

    const hall = new THREE.Mesh(this.geo.endHall, this.materials.stationWall);
    hall.position.y = 0.17;
    hall.castShadow = true;
    hall.receiveShadow = true;
    bldg.add(hall);

    const roof = new THREE.Mesh(this.geo.endRoof, lineMat);
    roof.position.y = 0.46;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    bldg.add(roof);

    // Warm lit terminal windows
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.46), this.materials.stationWin);
    win.position.y = 0.17;
    bldg.add(win);

    // Tower Shaft + Clock Band + Spire
    const shaft = new THREE.Mesh(this.geo.endTowerShaft, this.materials.stationWall);
    shaft.position.set(0, 0.5, 0);
    shaft.castShadow = true;
    bldg.add(shaft);

    const clockBand = new THREE.Mesh(this.geo.endClockBand, this.materials.stationWin);
    clockBand.position.set(0, 0.64, 0);
    bldg.add(clockBand);

    const spire = new THREE.Mesh(this.geo.endTowerSpire, lineMat);
    spire.position.set(0, 0.91, 0);
    spire.rotation.y = Math.PI / 4;
    spire.castShadow = true;
    bldg.add(spire);

    // Tall Golden Flagpole + Finial + Tilted 3D Checkered Goal Flag optimized for overtop readability
    const flagAssembly = new THREE.Group();
    flagAssembly.position.set(0, 0.98, 0);
    const flagScale = this.currentBoard && this.currentBoard.cols >= 14 ? 1.38 : 1.08;
    flagAssembly.scale.setScalar(flagScale);

    const pole = new THREE.Mesh(this.geo.endFlagPole, this.materials.goldStar);
    pole.position.set(0, 0.33, 0);
    pole.castShadow = true;
    flagAssembly.add(pole);

    const finial = new THREE.Mesh(this.geo.endFlagFinial, this.materials.goldStar);
    finial.position.set(0, 0.68, 0);
    flagAssembly.add(finial);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(0, 0.48, 0);
    const flagMesh = new THREE.Mesh(this.geo.endFlagCloth, this.lineFlagMats[tIdx]);
    flagMesh.position.set(0.28, 0, 0);
    // Tilt flag slightly upward so the checkered pattern & station color read boldly from steep overtop angles
    flagMesh.rotation.x = -0.42;
    flagMesh.castShadow = true;
    flagPivot.add(flagMesh);
    flagAssembly.add(flagPivot);
    bldg.add(flagAssembly);
    entry.flagPivot = flagPivot;

    tileGroup.add(bldg);

    entry.interactiveGroup = bldg;
    entry.interactiveBaseY = 0.12;
    entry.interactiveBaseRotY = 0;
    entry.pokeMeta = {
      kind: 'end_flag',
      trainIndex: tile.trainIndex ?? 0,
      burstColor: '#fde047',
    };
  }

  _addScenery3D(tileGroup, kind, gx, gy, entry) {
    const seed = ((gx * 73 + gy * 137) % 17) / 17;
    const rotY = seed * Math.PI * 2;
    const g = new THREE.Group();
    g.position.y = 0.06;

    let burstColor = '#fde047';

    switch (kind) {
      case 'sakura':
      case 'bauhinia':
      case 'oak': {
        const leafMat = kind === 'oak' ? this.materials.oakGreen : this.materials.sakuraLeaf;
        burstColor = kind === 'oak' ? '#86efac' : '#f9a8d4';
        const count = seed > 0.45 ? 2 : 1;
        for (let i = 0; i < count; i += 1) {
          const ox = count === 2 ? (i === 0 ? -0.18 : 0.17) : 0;
          const oz = count === 2 ? (i === 0 ? -0.12 : 0.14) : 0;
          const scale = i === 0 ? 1.0 : 0.78;
          const trunk = new THREE.Mesh(this.geo.trunk, this.materials.woodTrunk);
          trunk.position.set(ox, 0.16 * scale, oz);
          trunk.scale.setScalar(scale);
          trunk.castShadow = true;
          g.add(trunk);

          const crown = new THREE.Mesh(this.geo.canopy, leafMat);
          crown.position.set(ox, 0.42 * scale, oz);
          crown.scale.set(scale * 1.1, scale * 0.85, scale * 1.1);
          crown.rotation.y = rotY + i;
          crown.castShadow = true;
          g.add(crown);
        }
        break;
      }
      case 'alpine_pine': {
        burstColor = '#e0f2fe';
        for (let i = 0; i < 2; i += 1) {
          const ox = i === 0 ? -0.15 : 0.16;
          const oz = i === 0 ? 0.1 : -0.14;
          const s = i === 0 ? 1.0 : 0.82;
          const trunk = new THREE.Mesh(this.geo.trunk, this.materials.woodTrunk);
          trunk.position.set(ox, 0.12 * s, oz);
          trunk.scale.setScalar(s * 0.8);
          g.add(trunk);
          const low = new THREE.Mesh(this.geo.pineLow, this.materials.pineGreen);
          low.position.set(ox, 0.3 * s, oz);
          low.scale.setScalar(s);
          low.castShadow = true;
          g.add(low);
          const high = new THREE.Mesh(this.geo.pineHigh, this.materials.pineGreen);
          high.position.set(ox, 0.52 * s, oz);
          high.scale.setScalar(s);
          high.castShadow = true;
          g.add(high);
        }
        break;
      }
      case 'torii': {
        burstColor = '#fca5a5';
        const postGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.52, 6);
        const pL = new THREE.Mesh(postGeo, this.materials.toriiRed);
        pL.position.set(-0.22, 0.26, 0);
        pL.castShadow = true;
        const pR = new THREE.Mesh(postGeo, this.materials.toriiRed);
        pR.position.set(0.22, 0.26, 0);
        pR.castShadow = true;
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.07, 0.1), this.materials.toriiRed);
        topBar.position.set(0, 0.52, 0);
        topBar.castShadow = true;
        const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.07), this.materials.toriiRed);
        midBar.position.set(0, 0.4, 0);
        g.add(pL, pR, topBar, midBar);
        break;
      }
      case 'fuji_pond':
      case 'snow_peak': {
        burstColor = '#ffffff';
        const peak = new THREE.Mesh(this.geo.mountainPeak, this.materials.mountainRock);
        peak.position.set(0, 0.36, 0);
        peak.rotation.y = rotY;
        peak.castShadow = true;
        peak.receiveShadow = true;
        const cap = new THREE.Mesh(this.geo.snowCap, this.materials.snowWhite);
        cap.position.set(0, 0.58, 0);
        cap.rotation.y = rotY;
        g.add(peak, cap);
        break;
      }
      case 'pagoda': {
        burstColor = '#fde047';
        for (let tier = 0; tier < 3; tier += 1) {
          const s = 1 - tier * 0.2;
          const body = new THREE.Mesh(
            new THREE.BoxGeometry(0.32 * s, 0.15, 0.32 * s),
            this.materials.stoneLight
          );
          body.position.y = 0.08 + tier * 0.21;
          body.castShadow = true;
          const roof = new THREE.Mesh(
            new THREE.ConeGeometry(0.32 * s, 0.1, 4),
            this.materials.toriiRed
          );
          roof.position.y = 0.19 + tier * 0.21;
          roof.rotation.y = Math.PI / 4;
          roof.castShadow = true;
          g.add(body, roof);

          const lantern = new THREE.Mesh(
            new THREE.BoxGeometry(0.335 * s, 0.055, 0.335 * s),
            this.materials.nightWin
          );
          lantern.position.y = 0.08 + tier * 0.21;
          lantern.visible = false;
          g.add(lantern);
          this.nightWindowMeshes.push(lantern);
        }
        break;
      }
      case 'big_ben': {
        burstColor = '#fde047';
        const shaft = new THREE.Mesh(this.geo.towerTall, this.materials.stoneLight);
        shaft.position.y = 0.36;
        shaft.castShadow = true;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.28, 4), this.materials.stoneDark);
        spire.position.y = 0.86;
        spire.rotation.y = Math.PI / 4;
        spire.castShadow = true;
        const clock = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.13, 0.26), this.materials.stationWin);
        clock.position.y = 0.58;
        g.add(shaft, spire, clock);
        break;
      }
      case 'cottage':
      case 'chalet':
      case 'ranch_barn': {
        burstColor = '#fde68a';
        const bodyMat =
          kind === 'ranch_barn'
            ? this.materials.toriiRed
            : kind === 'chalet'
              ? this.materials.chaletWood
              : this.materials.stoneLight;
        const roofMat = kind === 'chalet' ? this.materials.snowWhite : this.materials.stoneDark;
        const body = new THREE.Mesh(this.geo.houseBody, bodyMat);
        body.position.y = 0.16;
        body.castShadow = true;
        const roof = new THREE.Mesh(this.geo.houseRoof, roofMat);
        roof.position.y = 0.44;
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        const winBand = new THREE.Mesh(this.geo.cottageWinBand, this.materials.nightWin);
        winBand.position.y = 0.18;
        winBand.visible = false;
        this.nightWindowMeshes.push(winBand);
        g.rotation.y = (gx + gy) % 2 === 0 ? 0 : Math.PI / 2;
        g.add(body, roof, winBand);
        break;
      }
      case 'eiffel': {
        burstColor = '#fde047';
        const lower = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.5, 4), this.materials.stoneDark);
        lower.position.y = 0.25;
        lower.rotation.y = Math.PI / 4;
        lower.castShadow = true;
        const upper = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 4), this.materials.stoneDark);
        upper.position.y = 0.64;
        upper.rotation.y = Math.PI / 4;
        upper.castShadow = true;
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), this.materials.nightWin);
        beacon.position.y = 0.91;
        beacon.visible = false;
        this.nightWindowMeshes.push(beacon);
        g.add(lower, upper, beacon);
        break;
      }
      case 'windmill': {
        burstColor = '#fef08a';
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.54, 8), this.materials.stoneLight);
        body.position.y = 0.27;
        body.castShadow = true;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.15, 8), this.materials.stoneDark);
        cap.position.y = 0.62;
        const rotor = new THREE.Group();
        rotor.position.set(0, 0.45, 0.16);
        const bladeGeo = new THREE.BoxGeometry(0.05, 0.44, 0.02);
        const b1 = new THREE.Mesh(bladeGeo, this.materials.chaletWood);
        const b2 = new THREE.Mesh(bladeGeo, this.materials.chaletWood);
        b2.rotation.z = Math.PI / 2;
        rotor.add(b1, b2);
        g.add(body, cap, rotor);
        const prop = { kind: 'windmill', mesh: rotor, speed: 1.3, boost: 0 };
        this.animatedProps.push(prop);
        entry.windmillProp = prop;
        break;
      }
      case 'lavender':
      case 'sunflower': {
        burstColor = kind === 'lavender' ? '#c4b5fd' : '#fde047';
        const mat = kind === 'lavender' ? this.materials.lavender : this.materials.sunflowerGold;
        for (let r = -1; r <= 1; r += 1) {
          const row = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.12), mat);
          row.position.set(0, 0.04, r * 0.24);
          g.add(row);
        }
        break;
      }
      case 'canyon_mesa': {
        burstColor = '#fdba74';
        const mesa = new THREE.Mesh(this.geo.mesaBase, this.materials.mesaRed);
        mesa.position.y = 0.23;
        mesa.rotation.y = rotY;
        mesa.castShadow = true;
        mesa.receiveShadow = true;
        g.add(mesa);
        break;
      }
      case 'cactus': {
        burstColor = '#86efac';
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.46, 6), this.materials.cactusGreen);
        stem.position.y = 0.23;
        stem.castShadow = true;
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.2, 6), this.materials.cactusGreen);
        arm.position.set(0.11, 0.28, 0);
        arm.rotation.z = -0.4;
        g.rotation.y = rotY;
        g.add(stem, arm);
        break;
      }
      case 'water_tower': {
        burstColor = '#7dd3fc';
        const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.34, 4), this.materials.woodTrunk);
        legs.position.y = 0.17;
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.24, 10), this.materials.chaletWood);
        tank.position.y = 0.45;
        tank.castShadow = true;
        const lid = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.12, 10), this.materials.stoneDark);
        lid.position.y = 0.63;
        g.add(legs, tank, lid);
        break;
      }
      case 'harbour_tower': {
        burstColor = '#7dd3fc';
        const t1 = new THREE.Mesh(this.geo.towerTall, this.materials.glassTower);
        t1.position.set(-0.14, 0.36, -0.08);
        t1.castShadow = true;
        const t2 = new THREE.Mesh(this.geo.towerMid, this.materials.glassTowerAlt);
        t2.position.set(0.16, 0.25, 0.12);
        t2.castShadow = true;
        g.add(t1, t2);
        for (const wy of [0.22, 0.4, 0.58]) {
          const w1 = new THREE.Mesh(this.geo.towerWinBandA, this.materials.nightWin);
          w1.position.set(-0.14, wy, -0.08);
          w1.visible = false;
          g.add(w1);
          this.nightWindowMeshes.push(w1);
        }
        for (const wy of [0.18, 0.34]) {
          const w2 = new THREE.Mesh(this.geo.towerWinBandB, this.materials.nightWin);
          w2.position.set(0.16, wy, 0.12);
          w2.visible = false;
          g.add(w2);
          this.nightWindowMeshes.push(w2);
        }
        break;
      }
      case 'junk_boat': {
        burstColor = '#7dd3fc';
        const pool = new THREE.Mesh(this.geo.waterCell, this.materials.water);
        pool.position.y = -0.05;
        tileGroup.add(pool);
        const boat = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.2), this.materials.woodTrunk);
        hull.position.y = 0.05;
        const sail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.24), this.materials.toriiRed);
        sail.position.set(0, 0.24, 0);
        sail.rotation.y = 0.2;
        sail.castShadow = true;
        boat.add(hull, sail);
        g.add(boat);
        this.animatedProps.push({ kind: 'bob', mesh: boat, baseY: 0 });
        break;
      }
      case 'tunnel_ridge': {
        const themeId = this.currentBoard?.theme?.id || 'japan';
        const rockMat = themeId === 'usa' ? this.materials.mesaRed : this.materials.mountainRock;
        const summitMat =
          themeId === 'switzerland' || themeId === 'japan'
            ? this.materials.snowWhite
            : themeId === 'usa'
              ? this.materials.sunflowerGold
              : this.materials.oakGreen;
        const treeMat =
          themeId === 'japan' || themeId === 'hk'
            ? this.materials.sakuraLeaf
            : themeId === 'switzerland'
              ? this.materials.pineGreen
              : this.materials.oakGreen;
        burstColor = themeId === 'usa' ? '#fdba74' : themeId === 'switzerland' ? '#ffffff' : '#86efac';

        // Continuous sloped Alpine mountain ridge overlapping +0.13 past both East & West cell edges
        const ridgePrism = new THREE.Mesh(this.geo.tunnelRidgePrism, rockMat);
        ridgePrism.position.set(0, 0, 0);
        ridgePrism.castShadow = true;
        ridgePrism.receiveShadow = true;
        g.add(ridgePrism);

        const ridgeCap = new THREE.Mesh(this.geo.tunnelRidgeSnow, summitMat);
        ridgeCap.position.set(0, 0.56, 0);
        g.add(ridgeCap);

        // Tall staggered mountain summit peaks with country-matched snow/meadow/canyon cap
        const peakOffset = (gx % 2 === 0 ? -0.14 : 0.14);
        const mainPeak = new THREE.Mesh(this.geo.tunnelPeakMain, rockMat);
        mainPeak.position.set(peakOffset, 0.64, -0.02);
        mainPeak.scale.set(1.22, 1.18, 1.08);
        mainPeak.rotation.y = rotY;
        mainPeak.castShadow = true;
        mainPeak.receiveShadow = true;
        g.add(mainPeak);

        const mainCap = new THREE.Mesh(this.geo.tunnelPeakCap, summitMat);
        mainCap.position.set(peakOffset, 0.94, -0.02);
        mainCap.scale.set(1.18, 1.14, 1.08);
        mainCap.rotation.y = rotY;
        g.add(mainCap);

        const secPeak = new THREE.Mesh(this.geo.tunnelPeakSide, rockMat);
        secPeak.position.set(-peakOffset * 1.65, 0.54, 0.08);
        secPeak.scale.set(1.18, 1.0, 1.08);
        secPeak.rotation.y = rotY + 1.1;
        secPeak.castShadow = true;
        g.add(secPeak);

        const secCap = new THREE.Mesh(this.geo.tunnelPeakCap, summitMat);
        secCap.position.set(-peakOffset * 1.65, 0.76, 0.08);
        secCap.scale.set(0.88, 0.86, 0.88);
        secCap.rotation.y = rotY + 1.1;
        g.add(secCap);

        // Miniature hillside trees perched along the sunlit South slope of the mountain ridge
        for (const [tx, ty, tz, ts] of [
          [-0.34, 0.36, 0.3, 0.66],
          [0.06, 0.42, 0.31, 0.58],
          [0.36, 0.34, 0.27, 0.68],
        ]) {
          const foliage = new THREE.Mesh(
            themeId === 'switzerland' ? this.geo.pineHigh : this.geo.canopy,
            treeMat
          );
          foliage.position.set(tx, ty, tz);
          foliage.scale.setScalar(ts);
          foliage.castShadow = true;
          g.add(foliage);
        }
        break;
      }
      case 'green_hill':
      case 'sheep':
      default: {
        burstColor = kind === 'sheep' ? '#ffffff' : '#86efac';
        const hill = new THREE.Mesh(this.geo.canopy, this.materials.oakGreen);
        hill.position.y = 0.14;
        hill.scale.set(1.5, 0.65, 1.5);
        hill.receiveShadow = true;
        g.add(hill);
        if (kind === 'sheep') {
          const sheep = new THREE.Mesh(this.geo.smallSphere, this.materials.snowWhite);
          sheep.position.set(0.12, 0.28, 0.08);
          sheep.scale.set(0.7, 0.55, 0.9);
          g.add(sheep);
        }
        break;
      }
    }

    tileGroup.add(g);

    entry.interactiveGroup = g;
    entry.interactiveBaseY = 0.06;
    entry.interactiveBaseRotY = g.rotation.y;
    entry.pokeMeta = {
      kind,
      burstColor,
    };
  }

  /**
   * Interactive 3D Toybox poke: triggers a lively squash-stretch/bounce/wobble/boost animation
   * on scenery, stations, flags, windmills, and tunnels. Returns metadata so main.js can play SFX & particles.
   */
  pokeTile(gx, gy) {
    const entry = this.entryByKey.get(`${gx},${gy}`);
    if (!entry || !entry.interactiveGroup || !entry.pokeMeta) return null;

    const kind = entry.pokeMeta.kind;
    let style = 'bounce';
    if (kind === 'sheep') style = 'hop';
    else if (
      kind === 'big_ben' ||
      kind === 'pagoda' ||
      kind === 'eiffel' ||
      kind === 'harbour_tower' ||
      kind === 'torii' ||
      kind === 'water_tower'
    ) {
      style = 'sway';
    } else if (
      kind === 'sakura' ||
      kind === 'bauhinia' ||
      kind === 'oak' ||
      kind === 'alpine_pine' ||
      kind === 'lavender' ||
      kind === 'sunflower' ||
      kind === 'cactus'
    ) {
      style = 'rustle';
    } else if (kind === 'junk_boat') {
      style = 'rock';
    } else if (kind === 'tunnel' || kind === 'tunnel_ridge') {
      style = 'rumble';
    }

    entry.pokeAnim = { t: 0, dur: style === 'hop' ? 0.68 : 0.58, style };

    if (entry.windmillProp) {
      entry.windmillProp.boost = 3.2;
    }
    if (entry.flagPivot) {
      entry.flagBoostTimer = 2.0;
    }

    return {
      poked: true,
      tile: entry.tile,
      kind,
      trainIndex: entry.pokeMeta.trainIndex ?? 0,
      worldX: entry.worldX,
      worldZ: entry.worldZ,
      burstColor: entry.pokeMeta.burstColor || '#fde047',
    };
  }

  _buildCursor3D() {
    const cursor = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: '#f5b82e' });
    const cornerLen = 0.24;
    const thick = 0.055;
    const h = 0.05;
    const offset = 0.48;

    const addBar = (x, z, w, d) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, 0.24, z);
      cursor.add(m);
    };

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBar(sx * (offset - cornerLen / 2), sz * offset, cornerLen, thick);
        addBar(sx * offset, sz * (offset - cornerLen / 2), thick, cornerLen);
      }
    }

    this.cursorMesh = cursor;
    this.root.add(cursor);
  }

  _getRouteMaterial(owners, isSolved) {
    const len = TRAIN_LINE_COLORS.length;
    const unique = [];
    if (owners) {
      for (const rawIdx of owners) {
        const idx = ((rawIdx % len) + len) % len;
        if (!unique.includes(idx)) unique.push(idx);
      }
    }
    if (unique.length === 0) {
      return isSolved ? this.lineSolvedMats[0] : this.lineGlowMats[0];
    }
    if (unique.length === 1) {
      return isSolved ? this.lineSolvedMats[unique[0]] : this.lineGlowMats[unique[0]];
    }
    unique.sort((a, b) => a - b);
    const key = `${unique.join(',')}_${isSolved ? 'S' : 'E'}`;
    let mat = this.blendedGlowCache.get(key);
    if (!mat) {
      const hex = blendLineColors(unique, isSolved);
      mat = isSolved
        ? new THREE.MeshBasicMaterial({ color: hex })
        : new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.78 });
      this.blendedGlowCache.set(key, mat);
    }
    return mat;
  }

  update(dt, timeSec, evalResult, cursor, phase, collectedGiftKeys = null) {
    if (!this.currentBoard) return;
    const { cols, rows } = this.currentBoard;
    const safeDt = Math.min(0.05, dt);
    const lerpAlpha = 1 - Math.exp(-18 * safeDt);

    for (const entry of this.tileEntries) {
      const tile = entry.tile;

      if (entry.rotGroup) {
        const diff = tile.targetAngle - tile.currentAngle;
        if (Math.abs(diff) < 0.002) {
          tile.currentAngle = tile.targetAngle;
        } else {
          tile.currentAngle += diff * lerpAlpha;
        }
        entry.rotGroup.rotation.y = -tile.currentAngle;

        const selected =
          phase === 'PUZZLE' &&
          cursor.active &&
          cursor.x === tile.x &&
          cursor.y === tile.y &&
          isRotatableTrack(tile);
        const targetY = selected ? 0.055 : 0;
        entry.rotGroup.position.y += (targetY - entry.rotGroup.position.y) * lerpAlpha;

        const tileOwners = new Set();
        const rot = tile.rotation;
        for (const br of entry.glowBranches) {
          const pA = (br.basePorts[0] + rot) % 4;
          const pB = (br.basePorts[1] + rot) % 4;
          const pairKey = makePairKey(tile.x, tile.y, pA, pB);

          const ownerMap = evalResult.activePairOwnerMap ?? evalResult.pairOwnerMap;
          const activeOwners = ownerMap?.get(pairKey);
          const solvedOwners = evalResult.solvedPairOwnerMap?.get(pairKey);

          if ((solvedOwners && solvedOwners.size > 0) || evalResult.solvedPairs?.has(pairKey)) {
            const owners = activeOwners && activeOwners.size > 0 ? activeOwners : solvedOwners;
            br.mesh.visible = true;
            br.mesh.material = this._getRouteMaterial(owners, true);
            if (owners) owners.forEach((idx) => tileOwners.add(idx));
          } else if (activeOwners && activeOwners.size > 0) {
            br.mesh.visible = true;
            br.mesh.material = this._getRouteMaterial(activeOwners, false);
            activeOwners.forEach((idx) => tileOwners.add(idx));
          } else {
            br.mesh.visible = false;
          }
        }

        if (entry.switchLamp) {
          entry.switchLamp.material =
            tileOwners.size > 0
              ? this._getRouteMaterial(tileOwners, true)
              : this.materials.switchLampOff;
        }
      }

      if (entry.giftGroup) {
        const gk = `${tile.x},${tile.y}`;
        const pickedUp = Boolean(collectedGiftKeys?.has(gk));
        entry.giftGroup.visible = !pickedUp;
        if (!pickedUp && entry.giftBox) {
          const onSolvedRoute = Boolean(evalResult.solvedGiftKeys?.has(gk));
          const onEnergizedRoute = Boolean(evalResult.energizedGiftKeys?.has(gk));
          const spinSpeed = onSolvedRoute ? 3.8 : onEnergizedRoute ? 2.6 : 1.7;
          entry.giftBox.rotation.y += spinSpeed * safeDt;
          if (onSolvedRoute) {
            entry.giftBox.position.y = 0.19 + Math.abs(Math.sin(timeSec * 6.4)) * 0.11;
            entry.giftBox.scale.setScalar(1.14);
            if (entry.giftHalo) entry.giftHalo.material = this.materials.giftHaloReady;
          } else if (onEnergizedRoute) {
            entry.giftBox.position.y = 0.17 + Math.abs(Math.sin(timeSec * 4.2)) * 0.06;
            entry.giftBox.scale.setScalar(1.05);
            if (entry.giftHalo) entry.giftHalo.material = this.materials.giftHalo;
          } else {
            entry.giftBox.position.y = 0.155 + Math.sin(timeSec * 2.6 + tile.x) * 0.025;
            entry.giftBox.scale.setScalar(1.0);
            if (entry.giftHalo) entry.giftHalo.material = this.materials.giftHalo;
          }
          if (entry.giftHalo) {
            const hs = 1 + Math.sin(timeSec * (onSolvedRoute ? 6 : 3)) * 0.12;
            entry.giftHalo.scale.set(hs, hs, 1);
          }
        }
      }

      if (tile.type === TILE_TYPE.TUNNEL && entry.tunnelGlowMesh) {
        const pairId = entry.tunnelPairId;
        const activeOwners = evalResult.activeTunnelOwnerMap?.get(pairId);
        const solvedOwners = evalResult.solvedTunnelOwnerMap?.get(pairId);
        if (solvedOwners && solvedOwners.size > 0) {
          const owners = activeOwners && activeOwners.size > 0 ? activeOwners : solvedOwners;
          const mat = this._getRouteMaterial(owners, true);
          entry.tunnelGlowMesh.visible = true;
          entry.tunnelGlowMesh.material = mat;
          if (entry.tunnelLanternMesh) entry.tunnelLanternMesh.material = mat;
        } else if (activeOwners && activeOwners.size > 0) {
          const mat = this._getRouteMaterial(activeOwners, false);
          entry.tunnelGlowMesh.visible = true;
          entry.tunnelGlowMesh.material = mat;
          if (entry.tunnelLanternMesh) entry.tunnelLanternMesh.material = this._getRouteMaterial(activeOwners, true);
        } else {
          entry.tunnelGlowMesh.visible = false;
          if (entry.tunnelLanternMesh) entry.tunnelLanternMesh.material = this.materials.switchLampOff;
        }
      }

      if (tile.type === TILE_TYPE.END) {
        const tIdx = (tile.trainIndex ?? 0) % this.lineBeaconMats.length;
        const trainEval = evalResult.trains?.find((t) => t.trainIndex === (tile.trainIndex ?? 0));
        const solved = Boolean(trainEval?.isSolved);
        for (const ring of entry.beaconRings) {
          ring.material = solved
            ? this.lineBeaconSolvedMats[tIdx]
            : this.lineBeaconMats[tIdx];
        }
        if (entry.flagBoostTimer > 0) {
          entry.flagBoostTimer = Math.max(0, entry.flagBoostTimer - safeDt);
        }
        if (entry.flagPivot) {
          const boosted = entry.flagBoostTimer > 0;
          const waveSpeed = boosted ? 14.0 : solved ? 6.5 : 2.8;
          const waveAmp = boosted ? 0.56 : solved ? 0.34 : 0.16;
          entry.flagPivot.rotation.y = Math.sin(timeSec * waveSpeed + tIdx * 1.4) * waveAmp;
        }
      }

      // Interactive Toybox Poke Animations
      if (entry.pokeAnim && entry.interactiveGroup) {
        entry.pokeAnim.t += safeDt;
        const p = Math.min(1, entry.pokeAnim.t / entry.pokeAnim.dur);
        const g = entry.interactiveGroup;
        const style = entry.pokeAnim.style;

        if (p >= 1) {
          g.position.y = entry.interactiveBaseY;
          g.scale.set(1, 1, 1);
          g.rotation.x = 0;
          g.rotation.z = 0;
          g.rotation.y = entry.interactiveBaseRotY;
          entry.pokeAnim = null;
        } else if (style === 'hop') {
          const hop = Math.abs(Math.sin(p * Math.PI * 2)) * 0.28 * (1 - p * 0.35);
          const stretch = 1 + Math.sin(p * Math.PI * 4) * 0.16 * (1 - p);
          g.position.y = entry.interactiveBaseY + hop;
          g.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
        } else if (style === 'sway') {
          const sway = Math.sin(p * Math.PI * 5) * 0.15 * (1 - p);
          const pop = 1 + Math.sin(p * Math.PI) * 0.14;
          g.rotation.z = sway;
          g.scale.set(1 + (1 - pop) * 0.3, pop, 1 + (1 - pop) * 0.3);
        } else if (style === 'rustle') {
          const shake = Math.sin(p * Math.PI * 7) * 0.14 * (1 - p);
          g.rotation.z = shake;
          g.rotation.x = Math.cos(p * Math.PI * 6) * 0.1 * (1 - p);
          g.scale.setScalar(1 + Math.sin(p * Math.PI) * 0.12);
        } else if (style === 'rock') {
          g.rotation.z = Math.sin(p * Math.PI * 4) * 0.22 * (1 - p);
          g.position.y = entry.interactiveBaseY + Math.sin(p * Math.PI * 2) * 0.08 * (1 - p);
        } else if (style === 'rumble') {
          const r = Math.sin(p * Math.PI * 8) * 0.06 * (1 - p);
          g.rotation.z = r;
          g.scale.set(1 + Math.sin(p * Math.PI) * 0.06, 1 + Math.sin(p * Math.PI) * 0.08, 1 + Math.sin(p * Math.PI) * 0.06);
        } else {
          const bounce = Math.sin(p * Math.PI) * 0.14;
          const stretch = 1 + Math.sin(p * Math.PI * 2) * 0.15 * (1 - p);
          g.position.y = entry.interactiveBaseY + bounce;
          g.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
        }
      }
    }

    for (const prop of this.animatedProps) {
      if (prop.kind === 'windmill') {
        if (prop.boost > 0) {
          prop.boost = Math.max(0, prop.boost - safeDt);
        }
        const effectiveSpeed = prop.speed + (prop.boost > 0 ? 7.5 * Math.min(1, prop.boost) : 0);
        prop.mesh.rotation.z -= effectiveSpeed * safeDt;
      } else if (prop.kind === 'spin') {
        prop.mesh.rotation.y += prop.speed * safeDt;
      } else if (prop.kind === 'bob') {
        prop.mesh.position.y = prop.baseY + Math.sin(timeSec * 2.4) * 0.025;
      } else if (prop.kind === 'pulse') {
        const s = 1 + Math.sin(timeSec * 4.2) * 0.09;
        prop.mesh.scale.set(s, s, 1);
      }
    }

    if (this.cursorMesh) {
      this.cursorMesh.visible = Boolean(cursor.active && phase === 'PUZZLE');
      if (this.cursorMesh.visible) {
        const cx = cursor.x - (cols - 1) / 2;
        const cz = cursor.y - (rows - 1) / 2;
        this.cursorMesh.position.x += (cx - this.cursorMesh.position.x) * lerpAlpha;
        this.cursorMesh.position.z += (cz - this.cursorMesh.position.z) * lerpAlpha;
        this.cursorMesh.position.y = Math.sin(timeSec * 5) * 0.025;
      }
    }
  }
}
