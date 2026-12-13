import * as THREE from '../../vendor/three/three.module.js';
import { DIR, DIR_DX, DIR_DY, TILE_TYPE, TRAIN_LINE_COLORS } from '../core/constants.js';
import { getRotatedConnections, isRotatableTrack } from '../core/tiles.js';
import { makePairKey } from '../core/solver.js';

/**
 * Build a crisp flat-topped curved rectangular rail BufferGeometry centered at (cx, cz)
 * sweeping between angle startA and endA in the XZ plane.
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

    // 4 vertices per ring: 0:in-bot, 1:out-bot, 2:out-top, 3:in-top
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
    // Top face (+Y normal)
    indices.push(base + 3, next + 2, base + 2, base + 3, next + 3, next + 2);
    // Outer wall (outward normal)
    indices.push(base + 1, next + 2, next + 1, base + 1, base + 2, next + 2);
    // Inner wall (inward toward corner normal)
    indices.push(base + 0, next + 3, base + 3, base + 0, next + 0, next + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a sharp miniature signboard texture for stations ("1 出發", "1 屋企", "2 出發", "2 屋企").
 */
function createStationSignTexture(code, label, accentHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#18202b';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);

  // Number circle
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(46, 48, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 36px "Space Grotesk", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 46, 50);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 42px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, 90, 50);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-performance 3D board & diorama builder using shared geometries & material caches
 * so even 20x20 (400 tiles) builds in milliseconds and renders at 60fps.
 */
export class Board3DRenderer {
  constructor(boardGroup) {
    this.root = boardGroup;
    this.tileEntries = []; // { tile, tileGroup, rotGroup, glowMeshes, beaconRing }
    this.animatedProps = []; // windmill blades, bobbing boats, pulsing beacons
    this.stationSigns = [];
    this.cursorMesh = null;
    this.currentBoard = null;

    this._initSharedGeometries();
    this.signTextureCache = new Map();
    this.materials = {};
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
      straightGlow: new THREE.BoxGeometry(0.12, 0.018, 0.96),
      // Stub track (center to North edge) for stations
      stubBallast: new THREE.BoxGeometry(0.36, 0.035, 0.52),
      stubRail: new THREE.BoxGeometry(0.042, 0.048, 0.52),
      stubGlow: new THREE.BoxGeometry(0.12, 0.018, 0.5),
      // 90-degree N-E curved track (corner at +0.5, -0.5; angles PI/2 -> PI)
      curveBallast: createArcBarGeometry(0.5, -0.5, 0.5, 0.36, 0.035, Math.PI / 2, Math.PI, 12),
      curveRailIn: createArcBarGeometry(0.5, -0.5, 0.36, 0.042, 0.048, Math.PI / 2, Math.PI, 12),
      curveRailOut: createArcBarGeometry(0.5, -0.5, 0.64, 0.042, 0.048, Math.PI / 2, Math.PI, 12),
      curveGlow: createArcBarGeometry(0.5, -0.5, 0.5, 0.12, 0.018, Math.PI / 2, Math.PI, 12),
      // Bridge decks
      bridgeDeck: new THREE.BoxGeometry(0.52, 0.08, 1.0),
      bridgeParapet: new THREE.BoxGeometry(0.06, 0.14, 1.0),
      // Switch stand for TEE / FOUR_WAY
      switchBox: new THREE.BoxGeometry(0.1, 0.08, 0.1),
      switchPost: new THREE.CylinderGeometry(0.016, 0.016, 0.18, 6),
      switchLamp: new THREE.SphereGeometry(0.038, 8, 8),
      // Waypoint star pillar
      wpBase: new THREE.CylinderGeometry(0.13, 0.16, 0.08, 8),
      wpGem: new THREE.OctahedronGeometry(0.1, 0),
      // Scenery primitives (shared across all 400 tiles!)
      trunk: new THREE.CylinderGeometry(0.045, 0.065, 0.32, 6),
      pineLow: new THREE.ConeGeometry(0.24, 0.42, 7),
      pineHigh: new THREE.ConeGeometry(0.18, 0.36, 7),
      canopy: new THREE.DodecahedronGeometry(0.22, 0),
      smallSphere: new THREE.SphereGeometry(0.14, 7, 7),
      houseBody: new THREE.BoxGeometry(0.46, 0.32, 0.38),
      houseRoof: new THREE.ConeGeometry(0.36, 0.24, 4),
      towerTall: new THREE.BoxGeometry(0.24, 0.85, 0.24),
      towerMid: new THREE.BoxGeometry(0.22, 0.58, 0.22),
      mesaBase: new THREE.CylinderGeometry(0.24, 0.42, 0.46, 6),
      mountainPeak: new THREE.ConeGeometry(0.42, 0.72, 6),
      snowCap: new THREE.ConeGeometry(0.17, 0.28, 6),
      stationHall: new THREE.BoxGeometry(0.56, 0.34, 0.42),
      stationRoof: new THREE.BoxGeometry(0.64, 0.1, 0.48),
      signBoard: new THREE.PlaneGeometry(0.68, 0.25),
      beaconRing: new THREE.RingGeometry(0.38, 0.46, 24),
    };
  }

  _buildThemeMaterials(theme) {
    // Dispose previous theme materials
    Object.values(this.materials).forEach((m) => m?.dispose?.());
    const p = theme.palette;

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
      glowLine0: new THREE.MeshBasicMaterial({ color: TRAIN_LINE_COLORS[0].glowHex }),
      glowLine1: new THREE.MeshBasicMaterial({ color: TRAIN_LINE_COLORS[1].glowHex }),
      glowSolved: new THREE.MeshBasicMaterial({ color: '#34d399' }),
      stationWall: new THREE.MeshStandardMaterial({ color: p.stationWall, roughness: 0.72 }),
      stationWin: new THREE.MeshBasicMaterial({ color: '#ffe8a3' }),
      line0Accent: new THREE.MeshStandardMaterial({ color: TRAIN_LINE_COLORS[0].hex, roughness: 0.5 }),
      line1Accent: new THREE.MeshStandardMaterial({ color: TRAIN_LINE_COLORS[1].hex, roughness: 0.5 }),
      beaconLine0: new THREE.MeshBasicMaterial({
        color: TRAIN_LINE_COLORS[0].hex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
      beaconLine1: new THREE.MeshBasicMaterial({
        color: TRAIN_LINE_COLORS[1].hex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
      beaconSolved: new THREE.MeshBasicMaterial({
        color: '#22c55e',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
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

  _getSignMaterial(code, label, accentHex) {
    const key = `${code}_${label}_${accentHex}`;
    if (!this.signTextureCache.has(key)) {
      const tex = createStationSignTexture(code, label, accentHex);
      this.signTextureCache.set(
        key,
        new THREE.MeshBasicMaterial({ map: tex, transparent: false })
      );
    }
    return this.signTextureCache.get(key);
  }

  clear() {
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.tileEntries = [];
    this.animatedProps = [];
    this.stationSigns = [];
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

        // Ground or water substrate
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
          rotGroup: null,
          glowBranches: [], // { basePorts: [a, b], mesh }
          switchLamp: null,
          beaconRing: null,
          waypointGem: null,
        };

        if (tile.type === TILE_TYPE.SCENERY) {
          if (tile.sceneryKind && tile.sceneryKind !== 'river_bank') {
            this._addScenery3D(tileGroup, tile.sceneryKind, x, y);
          }
        } else if (tile.type === TILE_TYPE.START || tile.type === TILE_TYPE.END) {
          this._addStation3D(tileGroup, tile, entry, board.trainCount > 1);
        } else {
          this._addTrackTile3D(tileGroup, tile, entry);
        }

        this.root.add(tileGroup);
        this.tileEntries.push(entry);
      }
    }

    this._buildCursor3D();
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

    const glow = new THREE.Mesh(this.geo.straightGlow, this.materials.glowLine0);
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

    const glow = new THREE.Mesh(this.geo.curveGlow, this.materials.glowLine0);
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

    // Subtle stone/architectural tile plinth for non-bridge track blocks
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
      // 3-way branch turnout: N-S main line + N-E branch + S-E branch + switch stand lever!
      this._addStraightSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.SOUTH], false);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.NORTH, DIR.EAST], 0);
      this._addCurveSegment(rotGroup, entry.glowBranches, [DIR.EAST, DIR.SOUTH], 1);

      // Realistic model-railway switch stand on the West shoulder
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
      // Grand union 4-way switch hub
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

    // Optional waypoint golden crystal marker mounted at corner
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
  }

  _addStation3D(tileGroup, tile, entry, showLineCode) {
    const isEnd = tile.type === TILE_TYPE.END;
    const dir = isEnd ? tile.entryDir : tile.exitDir;
    const tIdx = tile.trainIndex ?? 0;
    const lineCfg = TRAIN_LINE_COLORS[tIdx] || TRAIN_LINE_COLORS[0];
    const roofMat = tIdx === 1 ? this.materials.line1Accent : this.materials.line0Accent;

    // Track stub exiting center toward `dir`
    const stubGroup = new THREE.Group();
    stubGroup.rotation.y = -dir * (Math.PI / 2);

    const ballast = new THREE.Mesh(this.geo.stubBallast, this.materials.ballast);
    ballast.position.set(0, 0.1, -0.25);
    stubGroup.add(ballast);

    for (let i = 0; i < 3; i += 1) {
      const sl = new THREE.Mesh(this.geo.straightSleeper, this.materials.sleeper);
      sl.position.set(0, 0.13, -0.14 - i * 0.15);
      stubGroup.add(sl);
    }

    const rL = new THREE.Mesh(this.geo.stubRail, this.materials.railSteel);
    rL.position.set(-0.14, 0.156, -0.25);
    stubGroup.add(rL);
    const rR = new THREE.Mesh(this.geo.stubRail, this.materials.railSteel);
    rR.position.set(0.14, 0.156, -0.25);
    stubGroup.add(rR);

    const glow = new THREE.Mesh(this.geo.stubGlow, tIdx === 1 ? this.materials.glowLine1 : this.materials.glowLine0);
    glow.position.set(0, 0.148, -0.25);
    glow.visible = true;
    stubGroup.add(glow);
    tileGroup.add(stubGroup);

    // Station architectural depot slightly offset behind the track port
    const bldg = new THREE.Group();
    bldg.position.set(-DIR_DX[dir] * 0.14, 0.08, -DIR_DY[dir] * 0.14);

    const hall = new THREE.Mesh(this.geo.stationHall, this.materials.stationWall);
    hall.position.y = 0.17;
    hall.castShadow = true;
    hall.receiveShadow = true;
    bldg.add(hall);

    const roof = new THREE.Mesh(this.geo.stationRoof, roofMat);
    roof.position.y = 0.38;
    roof.castShadow = true;
    bldg.add(roof);

    // Warm window strips on front/back
    const winGeo = new THREE.BoxGeometry(0.42, 0.1, 0.44);
    const win = new THREE.Mesh(winGeo, this.materials.stationWin);
    win.position.y = 0.16;
    bldg.add(win);

    // Crisp angled signboard facing camera so player immediately reads "1 出發" / "1 屋企" / "2 出發" / "2 屋企"
    const signLabel = isEnd ? '屋企' : '出發';
    const signCode = showLineCode ? lineCfg.code : isEnd ? '終' : '起';
    const signMat = this._getSignMaterial(signCode, signLabel, lineCfg.hex);
    const sign = new THREE.Mesh(this.geo.signBoard, signMat);
    const signScale = this.currentBoard && this.currentBoard.cols >= 14 ? 1.45 : 1.08;
    sign.scale.setScalar(signScale);
    sign.position.set(0, 0.72 * signScale * 0.85, 0);
    bldg.add(sign);
    this.stationSigns.push(sign);

    tileGroup.add(bldg);

    // Glowing architectural ground ring under destination stations
    const beacon = new THREE.Mesh(
      this.geo.beaconRing,
      tIdx === 1 ? this.materials.beaconLine1 : this.materials.beaconLine0
    );
    beacon.rotation.x = -Math.PI / 2;
    beacon.position.y = 0.075;
    tileGroup.add(beacon);
    entry.beaconRing = beacon;
    if (isEnd) {
      this.animatedProps.push({ kind: 'pulse', mesh: beacon });
    }
  }

  _addScenery3D(tileGroup, kind, gx, gy) {
    const seed = ((gx * 73 + gy * 137) % 17) / 17;
    const rotY = seed * Math.PI * 2;
    const g = new THREE.Group();
    g.position.y = 0.06;

    switch (kind) {
      case 'sakura':
      case 'bauhinia':
      case 'oak': {
        const leafMat =
          kind === 'sakura'
            ? this.materials.sakuraLeaf
            : kind === 'bauhinia'
              ? this.materials.sakuraLeaf
              : this.materials.oakGreen;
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
        const postGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.56, 6);
        const pL = new THREE.Mesh(postGeo, this.materials.toriiRed);
        pL.position.set(-0.22, 0.28, 0);
        pL.castShadow = true;
        const pR = new THREE.Mesh(postGeo, this.materials.toriiRed);
        pR.position.set(0.22, 0.28, 0);
        pR.castShadow = true;
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.1), this.materials.toriiRed);
        topBar.position.set(0, 0.56, 0);
        topBar.castShadow = true;
        const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.05, 0.07), this.materials.toriiRed);
        midBar.position.set(0, 0.44, 0);
        g.add(pL, pR, topBar, midBar);
        break;
      }
      case 'fuji_pond':
      case 'snow_peak': {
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
        for (let tier = 0; tier < 3; tier += 1) {
          const s = 1 - tier * 0.2;
          const body = new THREE.Mesh(
            new THREE.BoxGeometry(0.32 * s, 0.16, 0.32 * s),
            this.materials.stoneLight
          );
          body.position.y = 0.08 + tier * 0.22;
          body.castShadow = true;
          const roof = new THREE.Mesh(
            new THREE.ConeGeometry(0.32 * s, 0.1, 4),
            this.materials.toriiRed
          );
          roof.position.y = 0.2 + tier * 0.22;
          roof.rotation.y = Math.PI / 4;
          roof.castShadow = true;
          g.add(body, roof);
        }
        break;
      }
      case 'big_ben': {
        const shaft = new THREE.Mesh(this.geo.towerTall, this.materials.stoneLight);
        shaft.position.y = 0.42;
        shaft.castShadow = true;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 4), this.materials.stoneDark);
        spire.position.y = 1.01;
        spire.rotation.y = Math.PI / 4;
        spire.castShadow = true;
        const clock = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.26), this.materials.stationWin);
        clock.position.y = 0.68;
        g.add(shaft, spire, clock);
        break;
      }
      case 'cottage':
      case 'chalet':
      case 'ranch_barn': {
        const bodyMat =
          kind === 'ranch_barn'
            ? this.materials.toriiRed
            : kind === 'chalet'
              ? this.materials.chaletWood
              : this.materials.stoneLight;
        const roofMat =
          kind === 'chalet' ? this.materials.snowWhite : this.materials.stoneDark;
        const body = new THREE.Mesh(this.geo.houseBody, bodyMat);
        body.position.y = 0.16;
        body.castShadow = true;
        const roof = new THREE.Mesh(this.geo.houseRoof, roofMat);
        roof.position.y = 0.44;
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        g.rotation.y = (gx + gy) % 2 === 0 ? 0 : Math.PI / 2;
        g.add(body, roof);
        break;
      }
      case 'eiffel': {
        const lower = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.56, 4), this.materials.stoneDark);
        lower.position.y = 0.28;
        lower.rotation.y = Math.PI / 4;
        lower.castShadow = true;
        const upper = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.58, 4), this.materials.stoneDark);
        upper.position.y = 0.72;
        upper.rotation.y = Math.PI / 4;
        upper.castShadow = true;
        g.add(lower, upper);
        break;
      }
      case 'windmill': {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.56, 8), this.materials.stoneLight);
        body.position.y = 0.28;
        body.castShadow = true;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.16, 8), this.materials.stoneDark);
        cap.position.y = 0.64;
        const rotor = new THREE.Group();
        rotor.position.set(0, 0.46, 0.16);
        const bladeGeo = new THREE.BoxGeometry(0.05, 0.46, 0.02);
        const b1 = new THREE.Mesh(bladeGeo, this.materials.chaletWood);
        const b2 = new THREE.Mesh(bladeGeo, this.materials.chaletWood);
        b2.rotation.z = Math.PI / 2;
        rotor.add(b1, b2);
        g.add(body, cap, rotor);
        this.animatedProps.push({ kind: 'windmill', mesh: rotor, speed: 1.3 });
        break;
      }
      case 'lavender':
      case 'sunflower': {
        const mat = kind === 'lavender' ? this.materials.lavender : this.materials.sunflowerGold;
        for (let r = -1; r <= 1; r += 1) {
          const row = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.12), mat);
          row.position.set(0, 0.04, r * 0.24);
          g.add(row);
        }
        break;
      }
      case 'canyon_mesa': {
        const mesa = new THREE.Mesh(this.geo.mesaBase, this.materials.mesaRed);
        mesa.position.y = 0.23;
        mesa.rotation.y = rotY;
        mesa.castShadow = true;
        mesa.receiveShadow = true;
        g.add(mesa);
        break;
      }
      case 'cactus': {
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
        const t1 = new THREE.Mesh(this.geo.towerTall, this.materials.glassTower);
        t1.position.set(-0.14, 0.42, -0.08);
        t1.castShadow = true;
        const t2 = new THREE.Mesh(this.geo.towerMid, this.materials.glassTowerAlt);
        t2.position.set(0.16, 0.29, 0.12);
        t2.castShadow = true;
        g.add(t1, t2);
        break;
      }
      case 'junk_boat': {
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
      case 'green_hill':
      case 'sheep':
      default: {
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

    // 4 architectural L-brackets around the selected tile
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBar(sx * (offset - cornerLen / 2), sz * offset, cornerLen, thick);
        addBar(sx * offset, sz * (offset - cornerLen / 2), thick, cornerLen);
      }
    }

    this.cursorMesh = cursor;
    this.root.add(cursor);
  }

  /**
   * Synchronize smooth tile rotation angles, energized branch glow strips,
   * station arrival beacons, animated props, and 3D cursor position each frame.
   */
  update(dt, timeSec, evalResult, cursor, phase, camera = null) {
    if (!this.currentBoard) return;
    const { cols, rows } = this.currentBoard;
    const lerpAlpha = 1 - Math.exp(-18 * Math.min(0.05, dt));

    if (camera) {
      for (const sign of this.stationSigns) {
        sign.quaternion.copy(camera.quaternion);
      }
    }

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

        // Subtle tactile elevation when tile is selected during puzzle phase
        const selected =
          phase === 'PUZZLE' &&
          cursor.active &&
          cursor.x === tile.x &&
          cursor.y === tile.y &&
          isRotatableTrack(tile);
        const targetY = selected ? 0.055 : 0;
        entry.rotGroup.position.y += (targetY - entry.rotGroup.position.y) * lerpAlpha;

        // Update glow strips per track branch
        let anyLit = false;
        const rot = tile.rotation;
        for (const br of entry.glowBranches) {
          const pA = (br.basePorts[0] + rot) % 4;
          const pB = (br.basePorts[1] + rot) % 4;
          const pairKey = makePairKey(tile.x, tile.y, pA, pB);

          if (evalResult.solvedPairs?.has(pairKey)) {
            br.mesh.visible = true;
            br.mesh.material = this.materials.glowSolved;
            anyLit = true;
          } else if (evalResult.energizedPairs?.has(pairKey)) {
            const owners = evalResult.pairOwnerMap?.get(pairKey);
            br.mesh.visible = true;
            br.mesh.material =
              owners && owners.has(1) && !owners.has(0)
                ? this.materials.glowLine1
                : this.materials.glowLine0;
            anyLit = true;
          } else {
            br.mesh.visible = false;
          }
        }

        if (entry.switchLamp) {
          entry.switchLamp.material = anyLit
            ? this.materials.switchLampOn
            : this.materials.switchLampOff;
        }
      }

      if (entry.beaconRing && tile.type === TILE_TYPE.END) {
        const trainEval = evalResult.trains?.find((t) => t.trainIndex === (tile.trainIndex ?? 0));
        if (trainEval?.isSolved) {
          entry.beaconRing.material = this.materials.beaconSolved;
        } else {
          entry.beaconRing.material =
            (tile.trainIndex ?? 0) === 1 ? this.materials.beaconLine1 : this.materials.beaconLine0;
        }
      }
    }

    // Animate scenic props
    for (const prop of this.animatedProps) {
      if (prop.kind === 'windmill') {
        prop.mesh.rotation.z -= prop.speed * dt;
      } else if (prop.kind === 'spin') {
        prop.mesh.rotation.y += prop.speed * dt;
      } else if (prop.kind === 'bob') {
        prop.mesh.position.y = prop.baseY + Math.sin(timeSec * 2.4) * 0.025;
      } else if (prop.kind === 'pulse') {
        const s = 1 + Math.sin(timeSec * 3.8) * 0.06;
        prop.mesh.scale.set(s, s, 1);
      }
    }

    // Update 3D cursor bracket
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
