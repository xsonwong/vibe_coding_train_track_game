import * as THREE from '../../vendor/three/three.module.js';
import { TRAIN_LINE_COLORS } from '../core/constants.js';

/**
 * Builds detailed 3D 3-car miniature trains for all 6 countries across up to 5 distinct railway lines,
 * plus 3D steam/diesel smoke (strictly disabled for electric trains) and arrival celebration confetti.
 */
export class Train3DSystem {
  constructor(trainGroup, effectsGroup) {
    this.trainGroup = trainGroup;
    this.effectsGroup = effectsGroup;
    this.trainMeshes = [];
    this.smokeParticles = [];
    this.confettiParticles = [];
    this.sparkleParticles = [];
    this.ambientParticles = [];
    this.timeOfDay = 'day';

    this.smokeGeo = new THREE.SphereGeometry(0.06, 7, 7);
    this.confettiGeo = new THREE.BoxGeometry(0.08, 0.02, 0.05);
    this.sparkleGeo = new THREE.OctahedronGeometry(0.055, 0);
    this.ambientGeo = new THREE.BoxGeometry(0.06, 0.02, 0.06);
  }

  clearTrains() {
    while (this.trainGroup.children.length > 0) {
      this.trainGroup.remove(this.trainGroup.children[0]);
    }
    this.trainMeshes = [];
  }

  clearTransientEffects() {
    for (const p of this.smokeParticles) this.effectsGroup.remove(p.mesh);
    for (const p of this.confettiParticles) this.effectsGroup.remove(p.mesh);
    for (const p of this.sparkleParticles) this.effectsGroup.remove(p.mesh);
    this.smokeParticles = [];
    this.confettiParticles = [];
    this.sparkleParticles = [];
  }

  buildTrainsForBoard(board) {
    this.clearTrains();
    const count = board.trainCount || 1;
    for (let i = 0; i < count; i += 1) {
      const rig = this._createTrainRig(board.theme, i, count > 1);
      this.trainGroup.add(rig.head, rig.car1, rig.car2);
      this.trainMeshes.push(rig);
    }
    this._setupAmbientParticles(board);
    this.setTimeOfDay(this.timeOfDay);
  }

  setTimeOfDay(mode = 'day') {
    this.timeOfDay = mode === 'sunset' || mode === 'night' ? mode : 'day';
    const isNight = this.timeOfDay === 'night';
    const isSunset = this.timeOfDay === 'sunset';
    const lightsOn = isNight || isSunset;

    for (const rig of this.trainMeshes) {
      const flashActive = rig.flashTimer > 0;
      rig.headlightGroup.visible = lightsOn || flashActive;
      const beamScale = isNight ? 1.0 : isSunset ? 0.65 : flashActive ? 0.85 : 0;
      rig.outerBeamMat.opacity = 0.28 * beamScale;
      rig.innerBeamMat.opacity = 0.36 * beamScale;
      rig.groundPoolMat.opacity = 0.34 * beamScale;

      if (lightsOn) {
        rig.matGlass.color.set('#ffe596');
        rig.matGlass.emissive.set('#ffb703');
        rig.matGlass.emissiveIntensity = isNight ? 0.92 : 0.45;
      } else {
        rig.matGlass.color.set('#1b2836');
        rig.matGlass.emissive.set('#000000');
        rig.matGlass.emissiveIntensity = 0;
      }
    }
  }

  pokeTrain(trainIndex = 0) {
    const rig = this.trainMeshes[trainIndex];
    if (!rig) return null;
    rig.hopTimer = 0.55;
    rig.flashTimer = 0.7;
    this.setTimeOfDay(this.timeOfDay);
    return {
      worldX: rig.head.position.x,
      worldZ: rig.head.position.z,
      emitsSmoke: rig.emitsSmoke,
      themeType: rig.themeType,
    };
  }

  _createTrainRig(theme, trainIndex, showLineMarker) {
    const p = theme.palette;
    const lineCfg = TRAIN_LINE_COLORS[trainIndex % TRAIN_LINE_COLORS.length];

    // Train 0 uses country's flagship livery; multi-train lines 1..4 adopt vivid distinct line liveries
    let primary = p.train1Primary;
    let secondary = p.train1Secondary;
    let accent = p.train1Accent;
    if (showLineMarker) {
      if (theme.trainType === 'steam') {
        primary = lineCfg.stripeHex;
        secondary = '#26303c';
        accent = '#e0b03b';
      } else {
        primary = lineCfg.bodyHex;
        secondary = lineCfg.hex;
        accent = lineCfg.glowHex;
      }
    }

    const matPrimary = new THREE.MeshStandardMaterial({ color: primary, roughness: 0.38, metalness: 0.22 });
    const matSecondary = new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.42, metalness: 0.2 });
    const matAccent = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.35, metalness: 0.35 });
    const matGlass = new THREE.MeshStandardMaterial({ color: '#1b2836', roughness: 0.15, metalness: 0.7 });
    const matBogie = new THREE.MeshStandardMaterial({ color: '#262b33', roughness: 0.75 });
    const matHeadlight = new THREE.MeshBasicMaterial({ color: '#fff5b8' });
    const matBeacon = new THREE.MeshBasicMaterial({ color: lineCfg.hex });

    // Volumetric 3D headlight cone + warm ground light pool (shines ahead in +X)
    const outerBeamMat = new THREE.MeshBasicMaterial({
      color: '#fff2a6',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const innerBeamMat = new THREE.MeshBasicMaterial({
      color: '#fffbe0',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const groundPoolMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const makeChassis = (len, wid) => {
      const g = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(len * 0.94, 0.055, wid * 0.88), matBogie);
      frame.position.y = 0.04;
      g.add(frame);
      const wheelGeo = new THREE.CylinderGeometry(0.038, 0.038, wid * 1.02, 8);
      for (const wx of [-len * 0.28, len * 0.28]) {
        const w = new THREE.Mesh(wheelGeo, matBogie);
        w.rotation.x = Math.PI / 2;
        w.position.set(wx, 0.038, 0);
        g.add(w);
      }
      return g;
    };

    const makeCoach = (len, wid, isTail = false) => {
      const g = makeChassis(len, wid);
      const body = new THREE.Mesh(new THREE.BoxGeometry(len, 0.17, wid), matPrimary);
      body.position.y = 0.155;
      body.castShadow = true;
      g.add(body);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(len * 1.01, 0.05, wid * 1.02), matSecondary);
      stripe.position.y = 0.115;
      g.add(stripe);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(len * 0.96, 0.035, wid * 0.92), matSecondary);
      roof.position.y = 0.255;
      g.add(roof);

      const winBand = new THREE.Mesh(new THREE.BoxGeometry(len * 0.82, 0.065, wid * 1.02), matGlass);
      winBand.position.y = 0.185;
      g.add(winBand);

      if (theme.trainType === 'steam' && !isTail) {
        body.scale.y = 0.8;
        body.position.y = 0.13;
        roof.visible = false;
        winBand.visible = false;
        const coal = new THREE.Mesh(new THREE.BoxGeometry(len * 0.78, 0.06, wid * 0.74), matBogie);
        coal.position.y = 0.21;
        g.add(coal);
      }

      if (showLineMarker && !isTail) {
        const badge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, wid * 0.72), matBeacon);
        badge.position.set(0, 0.285, 0);
        g.add(badge);
      }
      return g;
    };

    const headlightGroup = new THREE.Group();
    const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.08, 16, 1, true), outerBeamMat);
    outerCone.rotation.z = Math.PI / 2;
    outerCone.position.set(0.79, 0.12, 0);
    headlightGroup.add(outerCone);

    const innerCone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.76, 12, 1, true), innerBeamMat);
    innerCone.rotation.z = Math.PI / 2;
    innerCone.position.set(0.63, 0.12, 0);
    headlightGroup.add(innerCone);

    const groundPool = new THREE.Mesh(new THREE.CircleGeometry(0.36, 18), groundPoolMat);
    groundPool.rotation.x = -Math.PI / 2;
    groundPool.scale.set(1.45, 0.85, 1);
    groundPool.position.set(0.76, 0.015, 0);
    headlightGroup.add(groundPool);
    headlightGroup.visible = false;

    const makeHead = () => {
      const len = 0.48;
      const wid = 0.24;
      const g = makeChassis(len, wid);

      if (theme.trainType === 'steam') {
        const cab = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, wid), matSecondary);
        cab.position.set(-0.15, 0.175, 0);
        cab.castShadow = true;
        g.add(cab);

        const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.3, 12), matPrimary);
        boiler.rotation.z = Math.PI / 2;
        boiler.position.set(0.08, 0.155, 0);
        boiler.castShadow = true;
        g.add(boiler);

        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), matAccent);
        dome.position.set(0.02, 0.25, 0);
        g.add(dome);

        const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.14, 8), matBogie);
        stack.position.set(0.17, 0.28, 0);
        stack.castShadow = true;
        g.add(stack);

        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), matHeadlight);
        lamp.position.set(0.24, 0.14, 0);
        g.add(lamp);
      } else if (theme.trainType === 'shinkansen' || theme.trainType === 'tgv') {
        const mainBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, wid), matPrimary);
        mainBody.position.set(-0.08, 0.155, 0);
        mainBody.castShadow = true;
        g.add(mainBody);

        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.24, 8), matPrimary);
        nose.rotation.z = -Math.PI / 2;
        nose.scale.set(0.82, 1, 1.0);
        nose.position.set(0.19, 0.135, 0);
        nose.castShadow = true;
        g.add(nose);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.048, wid * 1.02), matSecondary);
        stripe.position.set(-0.05, 0.115, 0);
        g.add(stripe);

        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, wid * 0.78), matGlass);
        visor.position.set(0.08, 0.205, 0);
        visor.rotation.z = -0.35;
        g.add(visor);

        const panto = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.14), matBogie);
        panto.position.set(-0.14, 0.26, 0);
        g.add(panto);

        for (const lz of [-0.055, 0.055]) {
          const hl = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), matHeadlight);
          hl.position.set(0.25, 0.11, lz);
          g.add(hl);
        }
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, wid), matPrimary);
        body.position.y = 0.16;
        body.castShadow = true;
        g.add(body);

        const hood = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.185, wid * 1.01), matSecondary);
        hood.position.set(0.16, 0.162, 0);
        g.add(hood);

        const trim = new THREE.Mesh(new THREE.BoxGeometry(len * 1.01, 0.042, wid * 1.02), matAccent);
        trim.position.y = 0.115;
        g.add(trim);

        const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.075, wid * 0.88), matGlass);
        cabGlass.position.set(0.22, 0.2, 0);
        g.add(cabGlass);

        const hl = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), matHeadlight);
        hl.position.set(0.25, 0.13, 0);
        g.add(hl);
      }

      if (showLineMarker) {
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.16), matBeacon);
        beacon.position.set(-0.08, 0.3, 0);
        g.add(beacon);
      }

      g.add(headlightGroup);
      return g;
    };

    return {
      trainIndex,
      themeType: theme.trainType,
      emitsSmoke: Boolean(theme.emitsSmoke),
      head: makeHead(),
      car1: makeCoach(0.44, 0.225, false),
      car2: makeCoach(0.44, 0.225, true),
      headlightGroup,
      outerBeamMat,
      innerBeamMat,
      groundPoolMat,
      matGlass,
      hopTimer: 0,
      flashTimer: 0,
      chimneyOffset: theme.trainType === 'steam' ? 0.17 : 0,
    };
  }

  _setupAmbientParticles(board) {
    for (const p of this.ambientParticles) {
      this.effectsGroup.remove(p.mesh);
    }
    this.ambientParticles = [];

    const type = board.theme.particleType;
    const color =
      type === 'snow'
        ? '#ffffff'
        : type === 'sakura' || type === 'petals'
          ? '#ebb3c6'
          : type === 'leaves'
            ? '#7fa858'
            : '#f5dfa6';

    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 });
    const span = Math.max(board.cols, board.rows) + 4;
    const count = Math.min(44, 16 + Math.floor(board.cols * 1.4));

    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(this.ambientGeo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * span,
        0.8 + Math.random() * 6.5,
        (Math.random() - 0.5) * span
      );
      this.effectsGroup.add(mesh);
      this.ambientParticles.push({
        mesh,
        span,
        vx: (Math.random() - 0.3) * 0.45,
        vy: -0.45 - Math.random() * 0.55,
        vz: (Math.random() - 0.5) * 0.35,
        rotSpeed: (Math.random() - 0.5) * 2.5,
      });
    }
  }

  positionTrain(trainIndex, spline, headDist, cols, rows) {
    const rig = this.trainMeshes[trainIndex];
    if (!rig || !spline) return null;

    const spacing = 0.5;
    const railY = 0.21;
    const emerge = -0.06;
    const hopOffset = rig.hopTimer > 0 ? Math.sin((rig.hopTimer / 0.55) * Math.PI) * 0.16 : 0;

    const placeCar = (mesh, dist, extraY = 0) => {
      const pose = spline.sampleAtDistance(dist);
      if (pose.hidden) {
        mesh.visible = false;
        return pose;
      }
      mesh.visible = true;
      mesh.position.set(pose.x - cols / 2, railY + extraY, pose.y - rows / 2);
      mesh.rotation.y = -pose.angle;
      return pose;
    };

    const headPose = placeCar(rig.head, headDist, hopOffset);

    const d1 = headDist - spacing;
    if (d1 >= emerge) {
      placeCar(rig.car1, d1, 0);
    } else {
      rig.car1.visible = false;
    }

    const d2 = headDist - spacing * 2;
    if (d2 >= emerge) {
      placeCar(rig.car2, d2, 0);
    } else {
      rig.car2.visible = false;
    }

    return {
      worldX: headPose.x - cols / 2 + Math.cos(headPose.angle) * rig.chimneyOffset,
      worldY: 0.52,
      worldZ: headPose.y - rows / 2 + Math.sin(headPose.angle) * rig.chimneyOffset,
      headWorldX: headPose.x - cols / 2,
      headWorldZ: headPose.y - rows / 2,
      hidden: Boolean(headPose.hidden),
      gridX: headPose.gridX,
      gridY: headPose.gridY,
      tunnelPairId: headPose.tunnelPairId ?? null,
    };
  }

  /**
   * Spawn smoke puffs strictly for steam & diesel locomotives (`emitsSmoke === true`).
   * Electric trains (Shinkansen, TGV, Glacier Express, MTR Harbour) emit ZERO smoke.
   */
  spawnSmoke(x, y, z, trainType = 'steam', emitsSmoke = true) {
    if (!emitsSmoke) return;

    const isSteam = trainType === 'steam';
    const mat = new THREE.MeshBasicMaterial({
      color: isSteam ? '#ffffff' : '#d8d2ca',
      transparent: true,
      opacity: isSteam ? 0.72 : 0.42,
    });
    const mesh = new THREE.Mesh(this.smokeGeo, mat);
    mesh.position.set(x, y, z);
    const baseScale = isSteam ? 1.15 : 0.8;
    mesh.scale.setScalar(baseScale);
    this.effectsGroup.add(mesh);

    this.smokeParticles.push({
      mesh,
      mat,
      vx: (Math.random() - 0.5) * 0.25,
      vy: 0.65 + Math.random() * 0.35,
      vz: (Math.random() - 0.5) * 0.25,
      life: 0,
      maxLife: isSteam ? 1.1 : 0.72,
      baseScale,
      startOpacity: mat.opacity,
    });

    if (this.smokeParticles.length > 70) {
      const old = this.smokeParticles.shift();
      this.effectsGroup.remove(old.mesh);
      old.mat.dispose();
    }
  }

  spawnGiftSparkles(worldX, worldZ) {
    const colors = ['#fde047', '#f59e0b', '#fb7185', '#38bdf8', '#4ade80', '#ffffff'];
    for (let i = 0; i < 24; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sparkleGeo, mat);
      mesh.position.set(worldX, 0.42, worldZ);
      this.effectsGroup.add(mesh);

      const angle = (i / 24) * Math.PI * 2 + Math.random() * 0.25;
      const horiz = 0.55 + Math.random() * 1.45;
      this.sparkleParticles.push({
        mesh,
        mat,
        vx: Math.cos(angle) * horiz,
        vy: 1.9 + Math.random() * 1.8,
        vz: Math.sin(angle) * horiz,
        gravity: 3.4,
        life: 0,
        maxLife: 0.85 + Math.random() * 0.45,
      });
    }
  }

  spawnToyBurst(worldX, worldZ, colorHex = '#f9a8d4', count = 14) {
    for (let i = 0; i < count; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(this.ambientGeo, mat);
      mesh.position.set(worldX + (Math.random() - 0.5) * 0.28, 0.55, worldZ + (Math.random() - 0.5) * 0.28);
      mesh.scale.setScalar(1.25);
      this.effectsGroup.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const horiz = 0.45 + Math.random() * 1.05;
      this.sparkleParticles.push({
        mesh,
        mat,
        vx: Math.cos(angle) * horiz,
        vy: 1.4 + Math.random() * 1.3,
        vz: Math.sin(angle) * horiz,
        gravity: 2.6,
        life: 0,
        maxLife: 0.8 + Math.random() * 0.45,
      });
    }
  }

  spawnCelebration(worldX, worldZ) {
    const colors = ['#f5b82e', '#34d399', '#38bdf8', '#f87171', '#fb923c', '#f8fafc'];
    for (let i = 0; i < 40; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.confettiGeo, mat);
      mesh.position.set(worldX, 0.75, worldZ);
      this.effectsGroup.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const horiz = 0.8 + Math.random() * 2.4;
      this.confettiParticles.push({
        mesh,
        mat,
        vx: Math.cos(angle) * horiz,
        vy: 2.6 + Math.random() * 2.4,
        vz: Math.sin(angle) * horiz,
        life: 0,
        maxLife: 1.9 + Math.random() * 0.8,
      });
    }
  }

  updateEffects(dt) {
    const d = Math.min(0.05, dt);

    let needsLightRefresh = false;
    for (const rig of this.trainMeshes) {
      if (rig.hopTimer > 0) {
        rig.hopTimer = Math.max(0, rig.hopTimer - d);
      }
      if (rig.flashTimer > 0) {
        rig.flashTimer = Math.max(0, rig.flashTimer - d);
        if (rig.flashTimer === 0) needsLightRefresh = true;
      }
    }
    if (needsLightRefresh) {
      this.setTimeOfDay(this.timeOfDay);
    }

    for (const p of this.ambientParticles) {
      p.mesh.position.x += p.vx * d;
      p.mesh.position.y += p.vy * d;
      p.mesh.position.z += p.vz * d;
      p.mesh.rotation.x += p.rotSpeed * d;
      p.mesh.rotation.y += p.rotSpeed * d;
      if (p.mesh.position.y < 0.2) {
        p.mesh.position.y = 5.5 + Math.random() * 2.5;
        p.mesh.position.x = (Math.random() - 0.5) * p.span;
        p.mesh.position.z = (Math.random() - 0.5) * p.span;
      }
    }

    for (let i = this.smokeParticles.length - 1; i >= 0; i -= 1) {
      const s = this.smokeParticles[i];
      s.life += d;
      const prog = s.life / s.maxLife;
      if (prog >= 1) {
        this.effectsGroup.remove(s.mesh);
        s.mat.dispose();
        this.smokeParticles.splice(i, 1);
      } else {
        s.mesh.position.x += s.vx * d;
        s.mesh.position.y += s.vy * d;
        s.mesh.position.z += s.vz * d;
        s.mesh.scale.setScalar(s.baseScale * (1 + prog * 1.9));
        s.mat.opacity = s.startOpacity * (1 - prog);
      }
    }

    for (let i = this.sparkleParticles.length - 1; i >= 0; i -= 1) {
      const sp = this.sparkleParticles[i];
      sp.life += d;
      const prog = sp.life / sp.maxLife;
      if (prog >= 1) {
        this.effectsGroup.remove(sp.mesh);
        sp.mat.dispose();
        this.sparkleParticles.splice(i, 1);
      } else {
        sp.vy -= sp.gravity * d;
        sp.mesh.position.x += sp.vx * d;
        sp.mesh.position.y = Math.max(0.18, sp.mesh.position.y + sp.vy * d);
        sp.mesh.position.z += sp.vz * d;
        sp.mesh.rotation.x += 7 * d;
        sp.mesh.rotation.y += 6 * d;
        const scale = Math.max(0.2, 1.15 - prog * 0.85);
        sp.mesh.scale.setScalar(scale);
        sp.mat.opacity = Math.max(0, 1 - prog);
      }
    }

    for (let i = this.confettiParticles.length - 1; i >= 0; i -= 1) {
      const c = this.confettiParticles[i];
      c.life += d;
      const prog = c.life / c.maxLife;
      if (prog >= 1) {
        this.effectsGroup.remove(c.mesh);
        c.mat.dispose();
        this.confettiParticles.splice(i, 1);
      } else {
        c.vy -= 4.8 * d;
        c.mesh.position.x += c.vx * d;
        c.mesh.position.y = Math.max(0.2, c.mesh.position.y + c.vy * d);
        c.mesh.position.z += c.vz * d;
        c.mesh.rotation.x += 5 * d;
        c.mesh.rotation.z += 4 * d;
        if (prog > 0.72) {
          c.mat.opacity = Math.max(0, (1 - prog) / 0.28);
        }
      }
    }
  }
}
