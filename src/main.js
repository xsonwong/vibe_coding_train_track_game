import { DIFFICULTY_MODES } from './core/constants.js';
import { isRotatableTrack, isTileAlignedToSolution, rotateTile } from './core/tiles.js';
import { buildTrainSpline, evaluateBoard } from './core/solver.js';
import { generateLevel, getHintTile } from './core/generator.js';
import { THEMES, getThemeById } from './data/themes.js';
import { CLASSICAL_SCORES } from './audio/classicalScores.js';
import { SoundEngine } from './audio/soundEngine.js';
import { EffectsSystem } from './render/effects.js';
import { computeBoardLayout, drawBoard } from './render/boardRenderer.js';
import { drawTrainOnSpline } from './render/trainRenderer.js';
import { InputManager } from './input/inputManager.js';

const STORAGE_KEY = 'world_rail_relax_save_v1';
const AUTO_NEXT_DURATION_SEC = 4.0;

function loadSavedState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function saveState(payload) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

class WorldRailGame {
  constructor() {
    const saved = loadSavedState();

    this.state = {
      levelNumber: Math.max(1, Number(saved.levelNumber) || 1),
      mode: DIFFICULTY_MODES[saved.mode] ? saved.mode : 'journey',
      themeId: saved.themeId || THEMES[0].id,
      lockedTheme: Boolean(saved.lockedTheme),
      autoAdvance: saved.autoAdvance !== undefined ? Boolean(saved.autoAdvance) : true,
      stamps: saved.stamps && typeof saved.stamps === 'object' ? saved.stamps : {},
      musicIndex: Number.isInteger(saved.musicIndex) ? saved.musicIndex : 0,
      muted: Boolean(saved.muted),
    };

    this.board = null;
    this.evalResult = null;
    this.phase = 'PUZZLE'; // 'PUZZLE' | 'RUNNING' | 'ARRIVED'
    this.focusArea = 'board'; // 'board' | 'toolbar' | 'modal'
    this.toolbarFocusIndex = 0;
    this.modalFocusIndex = 0;
    this.cursor = { x: 1, y: 1, active: true };

    this.spline = null;
    this.lastSplineCellSize = 0;
    this.trainFraction = 0;
    this.boostTimer = 0;
    this.smokeTimer = 0;
    this.autoNextRemaining = AUTO_NEXT_DURATION_SEC;

    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.cssWidth = 960;
    this.cssHeight = 600;
    this.layout = computeBoardLayout(this.cssWidth, this.cssHeight, 4, 3);

    this.sound = new SoundEngine();
    this.sound.setTrack(this.state.musicIndex);
    this.sound.setMuted(this.state.muted);

    this.effects = new EffectsSystem();

    this.dom = {
      hudFlag: document.getElementById('hud-flag'),
      hudCountryCity: document.getElementById('hud-country-city'),
      hudTrainName: document.getElementById('hud-train-name'),
      hudLevelLabel: document.getElementById('hud-level-label'),
      hudModeBadge: document.getElementById('hud-mode-badge'),
      hudWaypointBadge: document.getElementById('hud-waypoint-badge'),
      hudMusicTitle: document.getElementById('hud-music-title'),
      hudMusicComposer: document.getElementById('hud-music-composer'),
      btnMute: document.getElementById('btn-mute'),
      gamepadStatus: document.getElementById('gamepad-status'),
      gamepadStatusText: document.getElementById('gamepad-status-text'),
      trainBanner: document.getElementById('train-banner'),
      trainBannerText: document.getElementById('train-banner-text'),
      celebrationModal: document.getElementById('celebration-modal'),
      celebrationStamp: document.getElementById('celebration-stamp'),
      celebrationTitle: document.getElementById('celebration-title'),
      celebrationSubtitle: document.getElementById('celebration-subtitle'),
      statLevel: document.getElementById('stat-level'),
      statMoves: document.getElementById('stat-moves'),
      statStamps: document.getElementById('stat-stamps'),
      chkAutoNext: document.getElementById('chk-auto-next'),
      countdownTrack: document.getElementById('countdown-track'),
      countdownFill: document.getElementById('countdown-fill'),
      passportModal: document.getElementById('passport-modal'),
      chkLockTheme: document.getElementById('chk-lock-theme'),
      countryGrid: document.getElementById('country-grid'),
      difficultyGrid: document.getElementById('difficulty-grid'),
      musicGrid: document.getElementById('music-grid'),
    };

    this.input = new InputManager({
      onAnyUserGesture: () => this.sound.unlockAndStartMusic(),
      onNavigate: (dir) => this.handleNavigate(dir),
      onPrimaryAction: () => this.handlePrimaryAction(),
      onSecondaryAction: () => this.handleSecondaryAction(),
      onBackOrCCW: () => this.handleBackOrCCW(),
      onBackOrClose: () => this.handleBackOrClose(),
      onHintOrWhistle: () => this.handleHintOrWhistle(),
      onSwitchTheme: (delta) => this.switchThemeByDelta(delta),
      onNewLevel: () => this.regenerateCurrentLevel(),
      onNextMusic: () => this.cycleMusic(),
      onToggleMute: () => this.toggleMute(),
      onTogglePassport: () => this.togglePassportModal(),
      onSelectDifficulty: (modeId) => this.setDifficulty(modeId),
      onGamepadStatusChange: (connected, label) => this.updateGamepadHud(connected, label),
    });

    this.bindUiEvents();
    this.setupResizeObserver();
    this.input.attach();

    this.dom.chkAutoNext.checked = this.state.autoAdvance;
    this.dom.chkLockTheme.checked = this.state.lockedTheme;
    this.renderPassportGrids();
    this.updateMusicHud();
    this.startLevel(this.state.levelNumber);

    this.lastFrameMs = performance.now();
    this._loop = this.loop.bind(this);
    window.requestAnimationFrame(this._loop);
  }

  persist() {
    saveState(this.state);
  }

  getToolbarButtons() {
    return Array.from(document.querySelectorAll('.toolbar-nav'));
  }

  getOpenModal() {
    if (!this.dom.passportModal.hidden) return this.dom.passportModal;
    if (!this.dom.celebrationModal.hidden) return this.dom.celebrationModal;
    return null;
  }

  getModalButtons(modalEl) {
    if (!modalEl) return [];
    return Array.from(modalEl.querySelectorAll('.modal-nav, button'));
  }

  clearDomFocusHighlight() {
    document.querySelectorAll('.gamepad-focus').forEach((el) => {
      el.classList.remove('gamepad-focus');
    });
  }

  applyDomFocusHighlight() {
    this.clearDomFocusHighlight();
    if (this.focusArea === 'toolbar') {
      const btns = this.getToolbarButtons();
      if (btns.length > 0) {
        this.toolbarFocusIndex =
          ((this.toolbarFocusIndex % btns.length) + btns.length) % btns.length;
        btns[this.toolbarFocusIndex].classList.add('gamepad-focus');
      }
    } else if (this.focusArea === 'modal') {
      const modal = this.getOpenModal();
      const btns = this.getModalButtons(modal);
      if (btns.length > 0) {
        this.modalFocusIndex =
          ((this.modalFocusIndex % btns.length) + btns.length) % btns.length;
        btns[this.modalFocusIndex].classList.add('gamepad-focus');
        btns[this.modalFocusIndex].scrollIntoView({ block: 'nearest' });
      }
    }
  }

  bindUiEvents() {
    const unlock = () => this.sound.unlockAndStartMusic();

    document.getElementById('btn-prev-country').addEventListener('click', () => {
      unlock();
      this.switchThemeByDelta(-1);
    });
    document.getElementById('btn-next-country').addEventListener('click', () => {
      unlock();
      this.switchThemeByDelta(1);
    });
    document.getElementById('btn-passport-header').addEventListener('click', () => {
      unlock();
      this.openPassportModal();
    });
    document.getElementById('btn-passport-open').addEventListener('click', () => {
      unlock();
      this.openPassportModal();
    });
    document.getElementById('btn-close-passport').addEventListener('click', () => {
      unlock();
      this.closePassportModal();
    });
    document.getElementById('btn-next-music').addEventListener('click', () => {
      unlock();
      this.cycleMusic();
    });
    document.getElementById('btn-mute').addEventListener('click', () => {
      unlock();
      this.toggleMute();
    });
    document.getElementById('btn-hint').addEventListener('click', () => {
      unlock();
      this.handleHintOrWhistle();
    });
    document.getElementById('btn-new-level').addEventListener('click', () => {
      unlock();
      this.regenerateCurrentLevel();
    });
    document.getElementById('btn-mode').addEventListener('click', () => {
      unlock();
      this.cycleDifficulty();
    });
    document.getElementById('btn-next-level').addEventListener('click', () => {
      unlock();
      this.advanceToNextLevel();
    });
    document.getElementById('btn-replay-level').addEventListener('click', () => {
      unlock();
      this.replayCurrentMap();
    });

    this.dom.chkAutoNext.addEventListener('change', () => {
      this.state.autoAdvance = this.dom.chkAutoNext.checked;
      this.dom.countdownTrack.hidden = !this.state.autoAdvance;
      this.persist();
    });

    this.dom.chkLockTheme.addEventListener('change', () => {
      this.state.lockedTheme = this.dom.chkLockTheme.checked;
      this.persist();
    });

    this.dom.passportModal.addEventListener('click', (e) => {
      if (e.target === this.dom.passportModal) {
        this.closePassportModal();
      }
    });

    // Mouse & touch interactions on the game board canvas
    this.canvas.addEventListener('pointermove', (e) => {
      const cell = this.pointerToCell(e);
      if (cell) {
        this.cursor.x = cell.x;
        this.cursor.y = cell.y;
        this.cursor.active = true;
        if (this.focusArea === 'toolbar') {
          this.focusArea = 'board';
          this.clearDomFocusHighlight();
        }
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      unlock();
      if (e.button === 2) return; // handled by contextmenu
      if (this.phase === 'RUNNING') {
        this.whistleAndBoost();
        return;
      }
      if (this.phase !== 'PUZZLE') return;
      const cell = this.pointerToCell(e);
      if (!cell) return;
      this.cursor.x = cell.x;
      this.cursor.y = cell.y;
      this.cursor.active = true;
      this.focusArea = 'board';
      this.clearDomFocusHighlight();
      this.rotateAt(cell.x, cell.y, 1);
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      unlock();
      if (this.phase !== 'PUZZLE') return;
      const cell = this.pointerToCell(e);
      if (!cell) return;
      this.cursor.x = cell.x;
      this.cursor.y = cell.y;
      this.cursor.active = true;
      this.rotateAt(cell.x, cell.y, -1);
    });
  }

  setupResizeObserver() {
    const updateSize = () => {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.cssWidth = Math.max(320, Math.floor(rect.width));
      this.cssHeight = Math.max(240, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.cssWidth * dpr);
      this.canvas.height = Math.floor(this.cssHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.effects.resize(this.cssWidth, this.cssHeight);
      if (this.board) {
        this.layout = computeBoardLayout(
          this.cssWidth,
          this.cssHeight,
          this.board.cols,
          this.board.rows
        );
        if (this.phase === 'RUNNING' && this.evalResult?.routeSteps) {
          this.spline = buildTrainSpline(this.evalResult.routeSteps, this.layout.cellSize);
          this.lastSplineCellSize = this.layout.cellSize;
        }
      }
    };

    const observer = new ResizeObserver(updateSize);
    observer.observe(this.canvas.parentElement);
    window.addEventListener('resize', updateSize);
    updateSize();
  }

  pointerToCell(e) {
    if (!this.board) return null;
    const rect = this.canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left - this.layout.offsetX;
    const ly = e.clientY - rect.top - this.layout.offsetY;
    const gx = Math.floor(lx / this.layout.cellSize);
    const gy = Math.floor(ly / this.layout.cellSize);
    if (gx < 0 || gx >= this.board.cols || gy < 0 || gy >= this.board.rows) {
      return null;
    }
    return { x: gx, y: gy };
  }

  startLevel(levelNumber, overrideTheme = false) {
    this.dom.celebrationModal.hidden = true;
    this.dom.trainBanner.hidden = true;
    this.effects.clearTransient();

    this.state.levelNumber = Math.max(1, levelNumber);
    this.board = generateLevel({
      levelNumber: this.state.levelNumber,
      mode: this.state.mode,
      themeId: this.state.themeId,
      lockedTheme: this.state.lockedTheme || overrideTheme,
    });
    this.state.themeId = this.board.theme.id;
    this.persist();

    this.evalResult = evaluateBoard(this.board);
    this.phase = 'PUZZLE';
    this.spline = null;
    this.trainFraction = 0;
    this.boostTimer = 0;

    // Place initial cursor on the first rotatable path tile for immediate Xbox playability
    const firstHint = getHintTile(this.board);
    if (firstHint) {
      this.cursor = { x: firstHint.x, y: firstHint.y, active: true };
    } else {
      this.cursor = {
        x: Math.floor(this.board.cols / 2),
        y: Math.floor(this.board.rows / 2),
        active: true,
      };
    }

    if (this.dom.passportModal.hidden) {
      this.focusArea = 'board';
      this.clearDomFocusHighlight();
    }

    this.layout = computeBoardLayout(
      this.cssWidth,
      this.cssHeight,
      this.board.cols,
      this.board.rows
    );
    this.applyThemeBackdrop();
    this.updateHud();
    this.renderPassportGrids();
  }

  applyThemeBackdrop() {
    if (!this.board) return;
    const p = this.board.theme.palette;
    document.documentElement.style.setProperty('--bg-top', p.skyTop);
    document.documentElement.style.setProperty('--bg-bottom', p.skyBottom);
    this.effects.setTheme(this.board.theme);
  }

  updateHud() {
    if (!this.board) return;
    const t = this.board.theme;
    const modeCfg = DIFFICULTY_MODES[this.state.mode] || DIFFICULTY_MODES.journey;

    this.dom.hudFlag.textContent = t.flag;
    this.dom.hudCountryCity.textContent = `${t.country}・${t.city}`;
    this.dom.hudTrainName.textContent = t.trainName;
    this.dom.hudLevelLabel.textContent = `第 ${this.state.levelNumber} 關`;
    this.dom.hudModeBadge.textContent = `${modeCfg.icon} ${modeCfg.label}`;

    if (this.evalResult && this.evalResult.totalWaypoints > 0) {
      this.dom.hudWaypointBadge.hidden = false;
      this.dom.hudWaypointBadge.textContent = `⭐ ${this.evalResult.visitedWaypoints.size}/${this.evalResult.totalWaypoints}`;
    } else {
      this.dom.hudWaypointBadge.hidden = true;
    }
  }

  updateMusicHud() {
    const score = this.sound.getCurrentScore();
    this.dom.hudMusicTitle.textContent = score.title;
    this.dom.hudMusicComposer.textContent = score.composer;
    this.dom.btnMute.textContent = this.state.muted ? '🔇' : '🔊';
  }

  updateGamepadHud(connected, label) {
    if (connected) {
      this.dom.gamepadStatus.classList.add('connected');
      const short = label.toLowerCase().includes('xbox') ? 'Xbox 手掣已連接' : '遊戲手掣已連接';
      this.dom.gamepadStatusText.textContent = short;
    } else {
      this.dom.gamepadStatus.classList.remove('connected');
      this.dom.gamepadStatusText.textContent = '鍵盤 / 滑鼠模式';
    }
  }

  rotateAt(x, y, deltaSteps) {
    if (!this.board || this.phase !== 'PUZZLE') return;
    const tile = this.board.grid[y]?.[x];
    if (!isRotatableTrack(tile)) {
      this.input.rumble(25, 0.06, 0);
      return;
    }

    if (rotateTile(tile, deltaSteps)) {
      this.board.movesCount += 1;
      this.evalResult = evaluateBoard(this.board);
      this.updateHud();
      this.sound.playRotateClick(this.evalResult.energizedTiles.size);
      this.input.rumble(32, 0.14, 0.04);

      if (this.evalResult.isSolved) {
        this.beginTrainJourney();
      }
    }
  }

  beginTrainJourney() {
    this.phase = 'RUNNING';
    this.focusArea = 'board';
    this.clearDomFocusHighlight();
    this.spline = buildTrainSpline(this.evalResult.routeSteps, this.layout.cellSize);
    this.lastSplineCellSize = this.layout.cellSize;
    this.trainFraction =
      this.spline.totalLength > 0
        ? Math.min(0.12, (this.layout.cellSize * 0.18) / this.spline.totalLength)
        : 0;
    this.boostTimer = 0;
    this.smokeTimer = 0;

    this.dom.trainBannerText.textContent = `🚂 ${this.board.theme.trainName} 出發！按 [A] / [空白鍵] 鳴笛加速！`;
    this.dom.trainBanner.hidden = false;

    this.sound.playRouteConnected();
    this.input.rumble(80, 0.25, 0.15);
    window.setTimeout(() => {
      if (this.phase === 'RUNNING') {
        this.sound.playTrainWhistle(this.board.theme.trainType);
      }
    }, 240);
  }

  whistleAndBoost() {
    if (this.phase !== 'RUNNING' || !this.board) return;
    this.boostTimer = 0.85;
    this.sound.playTrainWhistle(this.board.theme.trainType);
    this.input.rumble(45, 0.2, 0.1);
    if (this.spline) {
      const dist = this.trainFraction * this.spline.totalLength;
      const pose = this.spline.sampleAtDistance(dist);
      this.effects.spawnSmoke(
        this.layout.offsetX + pose.x,
        this.layout.offsetY + pose.y,
        this.board.theme.trainType
      );
    }
  }

  completeTrainArrival() {
    this.phase = 'ARRIVED';
    this.dom.trainBanner.hidden = true;
    this.sound.playArrivalCelebration();
    this.input.rumble(140, 0.35, 0.28);

    const endStep = this.evalResult.routeSteps[this.evalResult.routeSteps.length - 1];
    if (endStep) {
      const cx = this.layout.offsetX + (endStep.x + 0.5) * this.layout.cellSize;
      const cy = this.layout.offsetY + (endStep.y + 0.5) * this.layout.cellSize;
      this.effects.spawnCelebration(cx, cy);
    }

    const t = this.board.theme;
    this.state.stamps[t.id] = (this.state.stamps[t.id] || 0) + 1;
    this.persist();
    this.renderPassportGrids();

    this.dom.celebrationStamp.textContent = `${t.flag} ${t.country}印章 +1！`;
    this.dom.celebrationTitle.textContent = `順利抵達 ${t.city} 車站！`;
    this.dom.celebrationSubtitle.textContent = `${t.trainName} 平安到站，準備繼續下一段快樂旅程！`;
    this.dom.statLevel.textContent = `第 ${this.state.levelNumber} 關`;
    this.dom.statMoves.textContent = `${this.board.movesCount} 次`;
    this.dom.statStamps.textContent = `${this.state.stamps[t.id]} 枚`;

    this.autoNextRemaining = AUTO_NEXT_DURATION_SEC;
    this.dom.countdownTrack.hidden = !this.state.autoAdvance;
    this.dom.countdownFill.style.width = '100%';
    this.dom.celebrationModal.hidden = false;

    this.focusArea = 'modal';
    this.modalFocusIndex = 0;
    this.applyDomFocusHighlight();
  }

  advanceToNextLevel() {
    this.startLevel(this.state.levelNumber + 1);
  }

  replayCurrentMap() {
    if (!this.board) return;
    this.dom.celebrationModal.hidden = true;
    this.dom.trainBanner.hidden = true;
    this.effects.clearTransient();

    // Reset rotatable tiles off their solved position cleanly by regenerating or scrambling
    this.startLevel(this.state.levelNumber, true);
  }

  regenerateCurrentLevel() {
    this.startLevel(this.state.levelNumber, this.state.lockedTheme);
  }

  switchThemeByDelta(delta) {
    const idx = THEMES.findIndex((t) => t.id === this.state.themeId);
    const nextIdx = (((idx + delta) % THEMES.length) + THEMES.length) % THEMES.length;
    this.selectTheme(THEMES[nextIdx].id);
  }

  selectTheme(themeId) {
    this.state.themeId = themeId;
    this.persist();
    this.startLevel(this.state.levelNumber, true);
  }

  setDifficulty(modeId) {
    if (!DIFFICULTY_MODES[modeId]) return;
    this.state.mode = modeId;
    this.persist();
    this.startLevel(this.state.levelNumber, this.state.lockedTheme);
  }

  cycleDifficulty() {
    const order = ['journey', 'easy', 'normal', 'master'];
    const idx = order.indexOf(this.state.mode);
    const next = order[(idx + 1) % order.length];
    this.setDifficulty(next);
  }

  cycleMusic() {
    this.sound.unlockAndStartMusic();
    this.sound.nextTrack();
    this.state.musicIndex = this.sound.trackIndex;
    this.persist();
    this.updateMusicHud();
    this.renderPassportGrids();
  }

  selectMusicTrack(idx) {
    this.sound.unlockAndStartMusic();
    this.sound.setTrack(idx);
    this.state.musicIndex = this.sound.trackIndex;
    this.persist();
    this.updateMusicHud();
    this.renderPassportGrids();
  }

  toggleMute() {
    this.state.muted = this.sound.toggleMute();
    this.persist();
    this.updateMusicHud();
  }

  openPassportModal() {
    this.renderPassportGrids();
    this.dom.passportModal.hidden = false;
    this.focusArea = 'modal';
    this.modalFocusIndex = 0;
    this.applyDomFocusHighlight();
  }

  closePassportModal() {
    this.dom.passportModal.hidden = true;
    this.focusArea = this.dom.celebrationModal.hidden ? 'board' : 'modal';
    this.modalFocusIndex = 0;
    this.applyDomFocusHighlight();
  }

  togglePassportModal() {
    if (this.dom.passportModal.hidden) {
      this.openPassportModal();
    } else {
      this.closePassportModal();
    }
  }

  renderPassportGrids() {
    this.dom.countryGrid.innerHTML = '';
    for (const t of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `country-option modal-nav${t.id === this.state.themeId ? ' active' : ''}`;
      const count = this.state.stamps[t.id] || 0;
      btn.innerHTML = `
        <div class="country-option-top">
          <span>${t.flag} ${t.country}</span>
          <span class="stamp-count">🛂 ${count}</span>
        </div>
        <small>${t.city}</small>
        <small>${t.trainName}</small>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlockAndStartMusic();
        this.selectTheme(t.id);
        this.closePassportModal();
      });
      this.dom.countryGrid.appendChild(btn);
    }

    this.dom.difficultyGrid.innerHTML = '';
    for (const mode of Object.values(DIFFICULTY_MODES)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `diff-option modal-nav${mode.id === this.state.mode ? ' active' : ''}`;
      btn.innerHTML = `
        <strong>${mode.icon} ${mode.label}</strong>
        <small>${mode.description}</small>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlockAndStartMusic();
        this.setDifficulty(mode.id);
        this.closePassportModal();
      });
      this.dom.difficultyGrid.appendChild(btn);
    }

    this.dom.musicGrid.innerHTML = '';
    CLASSICAL_SCORES.forEach((score, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `music-option modal-nav${idx === this.state.musicIndex ? ' active' : ''}`;
      btn.innerHTML = `
        <strong>🎼 ${score.title}</strong>
        <small>${score.composer}</small>
      `;
      btn.addEventListener('click', () => {
        this.selectMusicTrack(idx);
      });
      this.dom.musicGrid.appendChild(btn);
    });
  }

  handleNavigate(dir) {
    const openModal = this.getOpenModal();
    if (openModal) {
      this.focusArea = 'modal';
      const btns = this.getModalButtons(openModal);
      if (btns.length === 0) return;
      const step = dir === 'left' || dir === 'up' ? -1 : 1;
      this.modalFocusIndex = (this.modalFocusIndex + step + btns.length) % btns.length;
      this.applyDomFocusHighlight();
      return;
    }

    if (this.focusArea === 'toolbar') {
      const btns = this.getToolbarButtons();
      if (dir === 'down') {
        this.focusArea = 'board';
        this.clearDomFocusHighlight();
        return;
      }
      if (dir === 'left' || dir === 'up') {
        this.toolbarFocusIndex = (this.toolbarFocusIndex - 1 + btns.length) % btns.length;
      } else if (dir === 'right') {
        this.toolbarFocusIndex = (this.toolbarFocusIndex + 1) % btns.length;
      }
      this.applyDomFocusHighlight();
      return;
    }

    if (!this.board) return;
    this.cursor.active = true;
    if (dir === 'up') {
      if (this.cursor.y === 0) {
        this.focusArea = 'toolbar';
        this.applyDomFocusHighlight();
      } else {
        this.cursor.y -= 1;
      }
    } else if (dir === 'down') {
      this.cursor.y = Math.min(this.board.rows - 1, this.cursor.y + 1);
    } else if (dir === 'left') {
      this.cursor.x = (this.cursor.x - 1 + this.board.cols) % this.board.cols;
    } else if (dir === 'right') {
      this.cursor.x = (this.cursor.x + 1) % this.board.cols;
    }
  }

  handlePrimaryAction() {
    const openModal = this.getOpenModal();
    if (openModal) {
      const btns = this.getModalButtons(openModal);
      const target = btns[this.modalFocusIndex] || btns[0];
      target?.click();
      return;
    }

    if (this.focusArea === 'toolbar') {
      const btns = this.getToolbarButtons();
      btns[this.toolbarFocusIndex]?.click();
      return;
    }

    if (this.phase === 'RUNNING') {
      this.whistleAndBoost();
      return;
    }
    if (this.phase === 'ARRIVED') {
      this.advanceToNextLevel();
      return;
    }
    this.rotateAt(this.cursor.x, this.cursor.y, 1);
  }

  handleSecondaryAction() {
    if (this.getOpenModal()) return;
    if (this.phase === 'PUZZLE') {
      this.rotateAt(this.cursor.x, this.cursor.y, -1);
    }
  }

  handleBackOrCCW() {
    const openModal = this.getOpenModal();
    if (openModal) {
      this.handleBackOrClose();
      return;
    }
    if (this.focusArea === 'toolbar') {
      this.focusArea = 'board';
      this.clearDomFocusHighlight();
      return;
    }
    if (this.phase === 'PUZZLE') {
      this.rotateAt(this.cursor.x, this.cursor.y, -1);
    }
  }

  handleBackOrClose() {
    if (!this.dom.passportModal.hidden) {
      this.closePassportModal();
      return;
    }
    if (!this.dom.celebrationModal.hidden) {
      this.advanceToNextLevel();
      return;
    }
    if (this.focusArea === 'toolbar') {
      this.focusArea = 'board';
      this.clearDomFocusHighlight();
    }
  }

  handleHintOrWhistle() {
    if (this.phase === 'RUNNING') {
      this.whistleAndBoost();
      return;
    }
    if (this.phase !== 'PUZZLE' || !this.board) return;

    const hintTile = getHintTile(this.board);
    if (!hintTile) return;

    this.cursor = { x: hintTile.x, y: hintTile.y, active: true };
    this.focusArea = 'board';
    this.clearDomFocusHighlight();
    this.board.hintsUsed += 1;

    while (!isTileAlignedToSolution(hintTile)) {
      rotateTile(hintTile, 1);
    }
    this.evalResult = evaluateBoard(this.board);
    this.updateHud();
    this.sound.playHintChime();
    this.input.rumble(40, 0.15, 0.08);

    if (this.evalResult.isSolved) {
      this.beginTrainJourney();
    }
  }

  loop(nowMs) {
    try {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      const timeSec = nowMs / 1000;

      this.input.poll(nowMs);

      if (this.board) {
        // Smoothly animate rotating tiles
        const lerpAlpha = 1 - Math.exp(-18 * dt);
        for (let y = 0; y < this.board.rows; y += 1) {
          for (let x = 0; x < this.board.cols; x += 1) {
            const tile = this.board.grid[y][x];
            if (!tile) continue;
            const diff = tile.targetAngle - tile.currentAngle;
            if (Math.abs(diff) < 0.002) {
              tile.currentAngle = tile.targetAngle;
            } else {
              tile.currentAngle += diff * lerpAlpha;
            }
            if (tile.pulseTime > 0) {
              tile.pulseTime = Math.max(0, tile.pulseTime - dt * 3);
            }
          }
        }

        this.effects.update(dt, this.board.theme);

        if (this.phase === 'RUNNING' && this.spline && this.spline.totalLength > 0) {
          if (this.boostTimer > 0) {
            this.boostTimer = Math.max(0, this.boostTimer - dt);
          }
          const speedMultiplier = this.boostTimer > 0 ? 1.85 : 1.0;
          const speedPxPerSec = this.layout.cellSize * 1.48 * speedMultiplier;
          this.trainFraction = Math.min(
            1,
            this.trainFraction + (speedPxPerSec * dt) / this.spline.totalLength
          );
          this.sound.playChugTick(this.board.theme.trainType);

          if (this.trainFraction >= 1) {
            this.completeTrainArrival();
          }
        }

        if (this.phase === 'ARRIVED' && this.state.autoAdvance && this.dom.passportModal.hidden) {
          this.autoNextRemaining = Math.max(0, this.autoNextRemaining - dt);
          const pct = (this.autoNextRemaining / AUTO_NEXT_DURATION_SEC) * 100;
          this.dom.countdownFill.style.width = `${pct.toFixed(1)}%`;
          if (this.autoNextRemaining <= 0) {
            this.advanceToNextLevel();
          }
        }

        this.renderScene(dt, timeSec);
      }
    } catch (err) {
      console.error('Game loop error:', err);
    } finally {
      window.requestAnimationFrame(this._loop);
    }
  }

  renderScene(dt, timeSec) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);

    this.effects.drawAmbient(ctx);

    drawBoard(ctx, this.board, this.evalResult, this.layout, {
      cursor: this.cursor,
      gamepadConnected: this.input.gamepadConnected,
      timeSec,
      phase: this.phase,
    });

    if (this.phase === 'RUNNING' && this.spline) {
      const dist = this.trainFraction * this.spline.totalLength;
      const emitter = drawTrainOnSpline(
        ctx,
        this.spline,
        dist,
        this.layout.cellSize,
        this.board.theme,
        this.layout.offsetX,
        this.layout.offsetY
      );
      this.smokeTimer += dt;
      const interval = this.board.theme.trainType === 'steam' ? 0.11 : 0.24;
      if (emitter && this.smokeTimer >= interval) {
        this.smokeTimer = 0;
        this.effects.spawnSmoke(emitter.x, emitter.y, this.board.theme.trainType);
      }
    } else if (this.phase === 'PUZZLE' && this.board) {
      // Draw train peeking cozily from the START station ready to depart!
      const startEval = this.evalResult;
      const startStep = startEval?.routeSteps?.[0];
      if (startStep) {
        const previewSpline = buildTrainSpline([startStep], this.layout.cellSize);
        drawTrainOnSpline(
          ctx,
          previewSpline,
          this.layout.cellSize * 0.18,
          this.layout.cellSize,
          this.board.theme,
          this.layout.offsetX,
          this.layout.offsetY
        );
      }
    }

    this.effects.drawForeground(ctx);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__worldRailGame = new WorldRailGame();
});
