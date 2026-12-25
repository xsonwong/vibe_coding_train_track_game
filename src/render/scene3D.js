import * as THREE from '../../vendor/three/three.module.js';

/**
 * Manages the Three.js WebGLRenderer, lighting, soft shadows, tabletop diorama frame,
 * smooth pan/zoom/orbit camera rig (supporting up to 20x20 boards), and O(1) tile raycasting.
 */
export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#c7d9e8');
    this.scene.fog = new THREE.FogExp2('#cfdeeb', 0.011);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.25, 260);

    // Three-point architectural miniature lighting
    this.hemiLight = new THREE.HemisphereLight('#f2f8ff', '#5c5548', 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff5e4', 1.52);
    this.sunLight.position.set(16, 28, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#b4d2f0', 0.38);
    this.rimLight.position.set(-14, 12, -16);
    this.scene.add(this.rimLight);

    // Root scene groups
    this.tableGroup = new THREE.Group();
    this.boardGroup = new THREE.Group();
    this.trainGroup = new THREE.Group();
    this.effectsGroup = new THREE.Group();
    this.starsGroup = new THREE.Group();
    this.scene.add(this.tableGroup);
    this.scene.add(this.boardGroup);
    this.scene.add(this.trainGroup);
    this.scene.add(this.effectsGroup);
    this.scene.add(this.starsGroup);

    this.timeOfDay = 'day';
    this.currentTheme = null;
    this.studioPlaneMat = null;
    this.starPoints = null;
    this.starMat = null;
    this._buildNightStars();

    // Camera state (target on XZ plane, spherical orbit distance, yaw, pitch)
    this.cols = 6;
    this.rows = 6;
    this.camState = {
      targetX: 0,
      targetZ: 0,
      distance: 12,
      yaw: 0,
      pitch: 1.18,
    };
    this.camTarget = { ...this.camState };
    this.minDistance = 4.6;
    this.maxDistance = 38;
    this.minPitch = 0.45;
    this.maxPitch = 1.5;

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.14);
    this.hitPoint = new THREE.Vector3();

    this._buildTableMeshRefs = [];
  }

  _buildNightStars() {
    const count = 220;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const starPalette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#fef08a'),
      new THREE.Color('#bae6fd'),
      new THREE.Color('#fde68a'),
    ];
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + (i % 7) * 0.37;
      const radius = 14 + ((i * 19) % 44);
      const y = -0.3 + ((i * 13) % 100) / 100 * 14;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      const c = starPalette[i % starPalette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.starMat = new THREE.PointsMaterial({
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(geo, this.starMat);
    this.starsGroup.add(this.starPoints);
    this.starsGroup.visible = false;
  }

  resize(width, height) {
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(240, Math.floor(height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setTimeOfDay(mode = 'day', theme = this.currentTheme) {
    this.timeOfDay = mode === 'sunset' || mode === 'night' ? mode : 'day';
    if (theme) this.currentTheme = theme;
    const activeTheme = this.currentTheme;
    const p = activeTheme?.palette;
    const fogDensity = Math.max(0.0045, 0.0135 - this.cols * 0.00036);

    if (this.timeOfDay === 'night') {
      this.scene.background = new THREE.Color('#0c1730');
      this.scene.fog = new THREE.FogExp2('#0d1933', fogDensity * 0.88);
      this.hemiLight.color.set('#6387cc');
      this.hemiLight.groundColor.set('#1c263b');
      this.hemiLight.intensity = 0.64;
      this.sunLight.color.set('#a5c8ff');
      this.sunLight.intensity = 0.66;
      this.rimLight.color.set('#4c76b8');
      this.rimLight.intensity = 0.48;
      this.renderer.toneMappingExposure = 1.12;
      if (this.studioPlaneMat) this.studioPlaneMat.color.set('#0a1326');
      this.starsGroup.visible = true;
      if (this.starMat) this.starMat.opacity = 0.92;
    } else if (this.timeOfDay === 'sunset') {
      this.scene.background = new THREE.Color('#cc7f63');
      this.scene.fog = new THREE.FogExp2('#bd6e58', fogDensity * 0.95);
      this.hemiLight.color.set('#ffd4a6');
      this.hemiLight.groundColor.set('#543647');
      this.hemiLight.intensity = 0.86;
      this.sunLight.color.set('#ffa352');
      this.sunLight.intensity = 1.48;
      this.rimLight.color.set('#866eb5');
      this.rimLight.intensity = 0.52;
      this.renderer.toneMappingExposure = 1.05;
      if (this.studioPlaneMat) this.studioPlaneMat.color.set('#6b414a');
      this.starsGroup.visible = true;
      if (this.starMat) this.starMat.opacity = 0.34;
    } else {
      const sky = p?.skyColor || '#c7d9e8';
      const fog = p?.fogColor || '#cfdeeb';
      const sun = p?.sunColor || '#fff5e4';
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.FogExp2(fog, fogDensity);
      this.hemiLight.color.set('#f2f8ff');
      this.hemiLight.groundColor.set('#5c5548');
      this.hemiLight.intensity = 0.92;
      this.sunLight.color.set(sun);
      this.sunLight.intensity = 1.52;
      this.rimLight.color.set('#b4d2f0');
      this.rimLight.intensity = 0.38;
      this.renderer.toneMappingExposure = 1.06;
      if (this.studioPlaneMat) this.studioPlaneMat.color.set(fog);
      this.starsGroup.visible = false;
    }
  }

  applyTheme(theme) {
    if (!theme) return;
    this.currentTheme = theme;
    this.setTimeOfDay(this.timeOfDay, theme);
  }

  configureBoardFrame(cols, rows, theme) {
    this.cols = cols;
    this.rows = rows;
    const maxDim = Math.max(cols, rows);

    // Update shadow frustum cleanly for any board from 6x6 up to 20x20
    const halfSpan = maxDim * 0.72 + 2.5;
    const cam = this.sunLight.shadow.camera;
    cam.left = -halfSpan;
    cam.right = halfSpan;
    cam.top = halfSpan;
    cam.bottom = -halfSpan;
    cam.near = 2;
    cam.far = maxDim * 3.8 + 40;
    cam.updateProjectionMatrix();

    this.sunLight.position.set(maxDim * 0.95 + 6, maxDim * 1.45 + 10, maxDim * 0.85 + 6);
    this.sunLight.target.position.set(0, 0, 0);

    // Rebuild dark walnut architectural tabletop base
    while (this.tableGroup.children.length > 0) {
      const child = this.tableGroup.children.pop();
      child.geometry?.dispose?.();
      child.material?.dispose?.();
    }

    const p = theme.palette;

    // Wide subtle architectural horizon ground below diorama
    const studioGeo = new THREE.PlaneGeometry(maxDim * 8 + 80, maxDim * 8 + 80);
    const studioMat = new THREE.MeshStandardMaterial({
      color: p.fogColor,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.studioPlaneMat = studioMat;
    const studioPlane = new THREE.Mesh(studioGeo, studioMat);
    studioPlane.rotation.x = -Math.PI / 2;
    studioPlane.position.y = -0.68;
    studioPlane.receiveShadow = true;
    this.tableGroup.add(studioPlane);

    // Recessed matte walnut diorama box
    const outerW = cols + 0.85;
    const outerD = rows + 0.85;
    const plinthGeo = new THREE.BoxGeometry(outerW, 0.56, outerD);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: p.tableWood,
      roughness: 0.72,
      metalness: 0.08,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.36;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.tableGroup.add(plinth);

    // Brushed brass/slate inner bevel trim
    const trimGeo = new THREE.BoxGeometry(cols + 0.28, 0.14, rows + 0.28);
    const trimMat = new THREE.MeshStandardMaterial({
      color: p.tableTrim,
      roughness: 0.48,
      metalness: 0.35,
    });
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.y = -0.09;
    trim.receiveShadow = true;
    this.tableGroup.add(trim);

    this.maxDistance = maxDim * 1.85 + 8;
    this.minDistance = 4.6;
    this.applyTheme(theme);
    this.fitBoard(true);
  }

  fitBoard(immediate = false) {
    const maxDim = Math.max(this.cols, this.rows);
    const aspect = Math.max(0.7, this.camera.aspect || 16 / 9);
    const vFovRad = (this.camera.fov * Math.PI) / 180;
    const fitH = (this.rows * 1.24) / (2 * Math.tan(vFovRad / 2));
    const fitW = (this.cols * 1.2) / (2 * Math.tan(vFovRad / 2) * aspect);
    const idealDist = Math.max(fitH, fitW, maxDim * 1.2) * 1.12;

    this.camTarget.targetX = 0;
    this.camTarget.targetZ = this.rows >= 14 ? 0.22 : 0.08;
    this.camTarget.distance = Math.min(this.maxDistance, Math.max(this.minDistance, idealDist));
    this.camTarget.yaw = 0;
    this.camTarget.pitch = maxDim >= 14 ? 1.24 : 1.18;

    if (immediate) {
      Object.assign(this.camState, this.camTarget);
      this._applyCameraTransform();
    }
  }

  gridToWorld(gx, gy) {
    return {
      x: gx - (this.cols - 1) / 2,
      z: gy - (this.rows - 1) / 2,
    };
  }

  splineToWorld(sx, sy) {
    return {
      x: sx - this.cols / 2,
      z: sy - this.rows / 2,
    };
  }

  focusOnGridCell(gx, gy, zoomHint = false) {
    const w = this.gridToWorld(gx, gy);
    this.camTarget.targetX = this._clampTargetX(w.x);
    this.camTarget.targetZ = this._clampTargetZ(w.z);
    if (zoomHint && this.cols >= 12) {
      this.camTarget.distance = Math.min(this.camTarget.distance, Math.max(9.5, this.cols * 0.62));
    }
  }

  ensureCellInView(gx, gy) {
    const w = this.gridToWorld(gx, gy);
    const margin = Math.max(1.8, this.camTarget.distance * 0.24);
    if (Math.abs(w.x - this.camTarget.targetX) > margin) {
      this.camTarget.targetX = this._clampTargetX(
        w.x - Math.sign(w.x - this.camTarget.targetX) * margin * 0.65
      );
    }
    if (Math.abs(w.z - this.camTarget.targetZ) > margin * 0.72) {
      this.camTarget.targetZ = this._clampTargetZ(
        w.z - Math.sign(w.z - this.camTarget.targetZ) * margin * 0.45
      );
    }
  }

  panByScreenDelta(dxNorm, dyNorm) {
    const panScale = this.camState.distance * 0.72;
    const cosY = Math.cos(this.camState.yaw);
    const sinY = Math.sin(this.camState.yaw);
    const moveRight = -dxNorm * panScale;
    const moveForward = -dyNorm * panScale;

    this.camTarget.targetX = this._clampTargetX(
      this.camTarget.targetX + moveRight * cosY + moveForward * sinY
    );
    this.camTarget.targetZ = this._clampTargetZ(
      this.camTarget.targetZ - moveRight * sinY + moveForward * cosY
    );
  }

  panByWorldInput(rightAxis, downAxis, dt) {
    const speed = Math.max(6, this.camState.distance * 0.75) * dt;
    const cosY = Math.cos(this.camState.yaw);
    const sinY = Math.sin(this.camState.yaw);
    this.camTarget.targetX = this._clampTargetX(
      this.camTarget.targetX + (rightAxis * cosY + downAxis * sinY) * speed
    );
    this.camTarget.targetZ = this._clampTargetZ(
      this.camTarget.targetZ + (-rightAxis * sinY + downAxis * cosY) * speed
    );
  }

  orbitBy(deltaYaw, deltaPitch = 0) {
    this.camTarget.yaw += deltaYaw;
    this.camTarget.pitch = Math.max(
      this.minPitch,
      Math.min(this.maxPitch, this.camTarget.pitch + deltaPitch)
    );
  }

  zoomByFactor(factor) {
    this.camTarget.distance = Math.max(
      this.minDistance,
      Math.min(this.maxDistance, this.camTarget.distance * factor)
    );
  }

  _clampTargetX(x) {
    const limit = Math.max(1.5, this.cols * 0.48);
    return Math.max(-limit, Math.min(limit, x));
  }

  _clampTargetZ(z) {
    const limit = Math.max(1.5, this.rows * 0.48);
    return Math.max(-limit, Math.min(limit, z));
  }

  pickTile(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.pickPlane, this.hitPoint);
    if (!hit) return null;

    const gx = Math.floor(this.hitPoint.x + this.cols / 2);
    const gy = Math.floor(this.hitPoint.z + this.rows / 2);
    if (gx < 0 || gx >= this.cols || gy < 0 || gy >= this.rows) return null;
    return { x: gx, y: gy };
  }

  update(dt) {
    const alpha = 1 - Math.exp(-10 * Math.min(0.05, dt));
    this.camState.targetX += (this.camTarget.targetX - this.camState.targetX) * alpha;
    this.camState.targetZ += (this.camTarget.targetZ - this.camState.targetZ) * alpha;
    this.camState.distance += (this.camTarget.distance - this.camState.distance) * alpha;
    this.camState.yaw += (this.camTarget.yaw - this.camState.yaw) * alpha;
    this.camState.pitch += (this.camTarget.pitch - this.camState.pitch) * alpha;
    if (this.starsGroup && this.starsGroup.visible) {
      this.starsGroup.rotation.y += Math.min(0.05, dt) * 0.018;
    }
    this._applyCameraTransform();
  }

  _applyCameraTransform() {
    const { targetX, targetZ, distance, yaw, pitch } = this.camState;
    const horiz = distance * Math.cos(pitch);
    const camY = distance * Math.sin(pitch);
    const camX = targetX + horiz * Math.sin(yaw);
    const camZ = targetZ + horiz * Math.cos(yaw);

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(targetX, 0.05, targetZ);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
