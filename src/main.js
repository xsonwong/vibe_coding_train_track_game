import {
  DIFFICULTY_MODES,
  GRID_SIZE_OPTIONS,
  MAX_TRAINS,
  TRAIN_COUNT_OPTIONS,
} from './core/constants.js';
import { isRotatableTrack, isTileAlignedToSolution, rotateTile } from './core/tiles.js';
import { buildTrainSpline, evaluateBoard } from './core/solver.js';
import { generateLevel, getHintTile } from './core/generator.js';
import { THEMES } from './data/themes.js';
import { CHINESE_WORDS } from './data/chineseWords.js';
import { ENGLISH_WORDS, pickAlternatingLesson } from './data/englishWords.js';
import { CLASSICAL_SCORES } from './audio/classicalScores.js';
import { SoundEngine } from './audio/soundEngine.js';
import { Scene3D } from './render/scene3D.js';
import { Board3DRenderer } from './render/board3D.js';
import { Train3DSystem } from './render/train3D.js';
import { InputManager } from './input/inputManager.js';

const STORAGE_KEY = 'world_rail_3d_save_v4';
const LEGACY_STORAGE_KEY = 'world_rail_3d_save_v3';
const WORD_READ_GUARD_SEC = 1.5;

function loadSavedState() {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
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
    // Ignore storage errors
  }
}

class WorldRail3DGame {
  constructor() {
    const saved = loadSavedState();

    this.state = {
      levelNumber: Math.max(1, Number(saved.levelNumber) || 1),
      mode: DIFFICULTY_MODES[saved.mode] ? saved.mode : 'journey',
      customGridSize: GRID_SIZE_OPTIONS.includes(saved.customGridSize) ? saved.customGridSize : null,
      customTrainCount:
        Number.isInteger(saved.customTrainCount) &&
        saved.customTrainCount >= 1 &&
        saved.customTrainCount <= MAX_TRAINS
          ? saved.customTrainCount
          : null,
      themeId: saved.themeId || THEMES[0].id,
      lockedTheme: Boolean(saved.lockedTheme),
      autoSpeakWord: saved.autoSpeakWord !== undefined ? Boolean(saved.autoSpeakWord) : true,
      learnedWords: Array.isArray(saved.learnedWords) ? saved.learnedWords : [],
      learnedEnglishWords: Array.isArray(saved.learnedEnglishWords) ? saved.learnedEnglishWords : [],
      nextLessonLang: saved.nextLessonLang === 'en' ? 'en' : 'zh',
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

    this.runningTrains = [];
    this.idlePreviewSplines = [];
    this.cameraFollowTrain = false;
    this.boostTimer = 0;
    this.currentLesson = null; // { lang: 'zh' | 'en', entry }
    this.lastZhWordId = null;
    this.lastEnWordId = null;
    this.lessonReadRemaining = 0;

    this.canvas = document.getElementById('game-canvas');
    this.scene3D = new Scene3D(this.canvas);
    this.board3D = new Board3DRenderer(this.scene3D.boardGroup);
    this.train3D = new Train3DSystem(this.scene3D.trainGroup, this.scene3D.effectsGroup);

    this.sound = new SoundEngine();
    this.sound.setTrack(this.state.musicIndex);
    this.sound.setMuted(this.state.muted);
    this.sound.setOnTrackChange((_score, idx) => {
      this.state.musicIndex = idx;
      this.persist();
      this.updateMusicHud();
      this.renderSettingsGrids();
    });

    this.pointerState = {
      down: false,
      button: 0,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      dragged: false,
      shiftKey: false,
    };

    this.dom = {
      hudFlag: document.getElementById('hud-flag'),
      hudCountryCity: document.getElementById('hud-country-city'),
      hudLevelLabel: document.getElementById('hud-level-label'),
      hudGridBadge: document.getElementById('hud-grid-badge'),
      hudTrainsStatus: document.getElementById('hud-trains-status'),
      hudWaypointBadge: document.getElementById('hud-waypoint-badge'),
      gamepadIndicator: document.getElementById('gamepad-indicator'),
      trainBanner: document.getElementById('train-banner'),
      trainBannerText: document.getElementById('train-banner-text'),
      celebrationModal: document.getElementById('celebration-modal'),
      celebrationStamp: document.getElementById('celebration-stamp'),
      celebrationTitle: document.getElementById('celebration-title'),
      celebrationSubtitle: document.getElementById('celebration-subtitle'),
      statLevel: document.getElementById('stat-level'),
      statGrid: document.getElementById('stat-grid'),
      statMoves: document.getElementById('stat-moves'),
      wordLessonCard: document.getElementById('word-lesson-card'),
      wordCategory: document.getElementById('word-category'),
      wordProgress: document.getElementById('word-progress'),
      wordTerm: document.getElementById('word-term'),
      wordPron: document.getElementById('word-pron'),
      wordMeaningTag: document.getElementById('word-meaning-tag'),
      wordMeaning: document.getElementById('word-meaning'),
      wordExampleTag: document.getElementById('word-example-tag'),
      wordExample: document.getElementById('word-example'),
      wordExampleZh: document.getElementById('word-example-zh'),
      btnSpeakWord: document.getElementById('btn-speak-word'),
      btnNextLevel: document.getElementById('btn-next-level'),
      lessonReadFill: document.getElementById('lesson-read-fill'),
      chkAutoSpeakWord: document.getElementById('chk-auto-speak-word'),
      chkFollowTrain: document.getElementById('chk-follow-train'),
      menuModal: document.getElementById('menu-modal'),
      menuBoardSummary: document.getElementById('menu-board-summary'),
      menuWordsSummary: document.getElementById('menu-words-summary'),
      btnMenuMute: document.getElementById('btn-menu-mute'),
      chkLockTheme: document.getElementById('chk-lock-theme'),
      gridSizePicker: document.getElementById('grid-size-picker'),
      trainCountPicker: document.getElementById('train-count-picker'),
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
      onTogglePassport: () => this.toggleMenuModal(),
      onSelectDifficulty: (modeId) => this.setDifficulty(modeId),
      onCameraPan: (rx, ry, dt) => this.scene3D.panByWorldInput(rx, ry, dt),
      onCameraOrbit: (dyaw, dpitch) => this.scene3D.orbitBy(dyaw, dpitch),
      onCameraZoom: (factor) => this.scene3D.zoomByFactor(factor),
      onCameraReset: () => {
        this.cameraFollowTrain = false;
        this.dom.chkFollowTrain.checked = false;
        this.scene3D.fitBoard(false);
      },
      onToggleCameraFollow: () => {
        this.cameraFollowTrain = !this.cameraFollowTrain;
        this.dom.chkFollowTrain.checked = this.cameraFollowTrain;
      },
      onGamepadStatusChange: (connected) => this.updateGamepadHud(connected),
    });

    this.bindUiEvents();
    this.setupResizeObserver();
    this.input.attach();

    this.dom.chkAutoSpeakWord.checked = this.state.autoSpeakWord;
    this.dom.chkLockTheme.checked = this.state.lockedTheme;
    this.dom.chkFollowTrain.checked = this.cameraFollowTrain;
    this.renderSettingsGrids();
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
    if (!this.dom.menuModal.hidden) return this.dom.menuModal;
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

    document.getElementById('btn-menu-open').addEventListener('click', () => {
      unlock();
      this.openMenuModal();
    });
    document.getElementById('btn-close-menu').addEventListener('click', () => {
      unlock();
      this.closeMenuModal();
    });
    document.getElementById('btn-hint').addEventListener('click', () => {
      unlock();
      this.handleHintOrWhistle();
    });
    document.getElementById('btn-new-level').addEventListener('click', () => {
      unlock();
      this.regenerateCurrentLevel();
    });
    document.getElementById('btn-cam-reset').addEventListener('click', () => {
      this.cameraFollowTrain = false;
      this.dom.chkFollowTrain.checked = false;
      this.scene3D.fitBoard(false);
    });
    document.getElementById('btn-cam-in').addEventListener('click', () => this.scene3D.zoomByFactor(0.82));
    document.getElementById('btn-cam-out').addEventListener('click', () => this.scene3D.zoomByFactor(1.22));

    // Menu internal controls
    document.getElementById('btn-menu-next-music').addEventListener('click', () => {
      unlock();
      this.cycleMusic();
    });
    document.getElementById('btn-menu-mute').addEventListener('click', () => {
      unlock();
      this.toggleMute();
    });
    document.getElementById('btn-menu-orbit-l').addEventListener('click', () => this.scene3D.orbitBy(-0.4, 0));
    document.getElementById('btn-menu-orbit-r').addEventListener('click', () => this.scene3D.orbitBy(0.4, 0));
    document.getElementById('btn-menu-reset-cam').addEventListener('click', () => {
      this.cameraFollowTrain = false;
      this.dom.chkFollowTrain.checked = false;
      this.scene3D.fitBoard(false);
    });

    // Celebration & Chinese Word Classroom modal buttons
    this.dom.btnSpeakWord.addEventListener('click', () => {
      unlock();
      this.speakCurrentWord(true);
    });
    this.dom.btnNextLevel.addEventListener('click', () => {
      unlock();
      this.advanceToNextLevel();
    });
    document.getElementById('btn-replay-level').addEventListener('click', () => {
      unlock();
      this.replayCurrentMap();
    });

    this.dom.chkAutoSpeakWord.addEventListener('change', () => {
      this.state.autoSpeakWord = this.dom.chkAutoSpeakWord.checked;
      this.persist();
    });

    this.dom.chkFollowTrain.addEventListener('change', () => {
      this.cameraFollowTrain = this.dom.chkFollowTrain.checked;
    });

    this.dom.chkLockTheme.addEventListener('change', () => {
      this.state.lockedTheme = this.dom.chkLockTheme.checked;
      this.persist();
    });

    this.dom.menuModal.addEventListener('click', (e) => {
      if (e.target === this.dom.menuModal) {
        this.closeMenuModal();
      }
    });

    // 3D Canvas Pointer Controls
    this.canvas.addEventListener('pointerdown', (e) => {
      unlock();
      this.pointerState.down = true;
      this.pointerState.button = e.button;
      this.pointerState.startX = e.clientX;
      this.pointerState.startY = e.clientY;
      this.pointerState.lastX = e.clientX;
      this.pointerState.lastY = e.clientY;
      this.pointerState.dragged = false;
      this.pointerState.shiftKey = e.shiftKey;
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.pointerState.down) {
        const dxTotal = e.clientX - this.pointerState.startX;
        const dyTotal = e.clientY - this.pointerState.startY;
        if (Math.hypot(dxTotal, dyTotal) > 6) {
          this.pointerState.dragged = true;
        }
        if (this.pointerState.dragged) {
          const dx = e.clientX - this.pointerState.lastX;
          const dy = e.clientY - this.pointerState.lastY;
          const rect = this.canvas.getBoundingClientRect();
          if (this.pointerState.button === 2 || this.pointerState.shiftKey) {
            this.scene3D.orbitBy(-dx * 0.007, dy * 0.005);
          } else {
            this.scene3D.panByScreenDelta(
              dx / Math.max(320, rect.width),
              dy / Math.max(240, rect.height)
            );
          }
        }
        this.pointerState.lastX = e.clientX;
        this.pointerState.lastY = e.clientY;
        return;
      }

      const cell = this.scene3D.pickTile(e.clientX, e.clientY);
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

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.pointerState.down) return;
      const wasDragged = this.pointerState.dragged;
      const btn = this.pointerState.button;
      this.pointerState.down = false;
      this.canvas.releasePointerCapture?.(e.pointerId);

      if (wasDragged) return;

      if (this.phase === 'RUNNING') {
        this.whistleAndBoost();
        return;
      }
      if (this.phase !== 'PUZZLE') return;

      const cell = this.scene3D.pickTile(e.clientX, e.clientY);
      if (!cell) return;
      this.cursor.x = cell.x;
      this.cursor.y = cell.y;
      this.cursor.active = true;
      this.focusArea = 'board';
      this.clearDomFocusHighlight();
      this.rotateAt(cell.x, cell.y, btn === 2 ? -1 : 1);
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.1 : 0.9;
        this.scene3D.zoomByFactor(factor);
      },
      { passive: false }
    );
  }

  setupResizeObserver() {
    const updateSize = () => {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.scene3D.resize(rect.width, rect.height);
    };
    const observer = new ResizeObserver(updateSize);
    observer.observe(this.canvas.parentElement);
    window.addEventListener('resize', updateSize);
    updateSize();
  }

  startLevel(levelNumber, overrideTheme = false) {
    this.dom.celebrationModal.hidden = true;
    this.dom.trainBanner.hidden = true;
    this.train3D.clearTransientEffects();

    this.state.levelNumber = Math.max(1, levelNumber);
    this.board = generateLevel({
      levelNumber: this.state.levelNumber,
      mode: this.state.mode,
      gridSize: this.state.customGridSize,
      trainCount: this.state.customTrainCount,
      themeId: this.state.themeId,
      lockedTheme: this.state.lockedTheme || overrideTheme,
    });
    this.state.themeId = this.board.theme.id;
    this.persist();

    this.evalResult = evaluateBoard(this.board);
    this.phase = 'PUZZLE';
    this.runningTrains = [];
    this.boostTimer = 0;

    this.scene3D.configureBoardFrame(this.board.cols, this.board.rows, this.board.theme);
    this.board3D.buildBoard(this.board);
    this.train3D.buildTrainsForBoard(this.board);

    this.idlePreviewSplines = this.evalResult.trains.map((t) => {
      const startStep = t.routeSteps?.[0];
      return startStep ? buildTrainSpline([startStep], 1) : null;
    });

    const firstHint = getHintTile(this.board, this.evalResult);
    if (firstHint) {
      this.cursor = { x: firstHint.x, y: firstHint.y, active: true };
    } else {
      this.cursor = {
        x: Math.floor(this.board.cols / 2),
        y: Math.floor(this.board.rows / 2),
        active: true,
      };
    }

    if (this.dom.menuModal.hidden) {
      this.focusArea = 'board';
      this.clearDomFocusHighlight();
    }

    this.updateHud();
    this.renderSettingsGrids();
    if (!this.dom.menuModal.hidden && this.focusArea === 'modal') {
      this.applyDomFocusHighlight();
    }
  }

  updateHud() {
    if (!this.board) return;
    const t = this.board.theme;

    this.dom.hudFlag.textContent = t.flag;
    this.dom.hudCountryCity.textContent = `${t.country}・${t.city}`;
    this.dom.hudLevelLabel.textContent = `第 ${this.state.levelNumber} 關`;
    this.dom.hudGridBadge.textContent = `${this.board.cols}×${this.board.rows}`;
    this.dom.menuBoardSummary.textContent = `目前：${this.board.cols}×${this.board.rows} · ${this.board.trainCount} 車 · 分支 ${this.board.stats.branches} · 環迴 ${this.board.stats.loops}`;

    this.dom.hudTrainsStatus.innerHTML = '';
    if (this.evalResult?.trains) {
      for (const tr of this.evalResult.trains) {
        const pill = document.createElement('span');
        pill.className = `train-status-pill line-${tr.trainIndex}${tr.isSolved ? ' solved' : ''}`;
        pill.textContent = tr.isSolved
          ? `${tr.trainIndex + 1} ✓`
          : `${tr.trainIndex + 1} ○`;
        pill.title = tr.isSolved
          ? `${tr.trainIndex + 1} 號車路線已接通`
          : `${tr.trainIndex + 1} 號車尚未接通終點`;
        this.dom.hudTrainsStatus.appendChild(pill);
      }
    }

    if (this.evalResult && this.evalResult.totalWaypoints > 0) {
      this.dom.hudWaypointBadge.hidden = false;
      this.dom.hudWaypointBadge.textContent = `⭐ ${this.evalResult.visitedWaypoints.size}/${this.evalResult.totalWaypoints}`;
    } else {
      this.dom.hudWaypointBadge.hidden = true;
    }
  }

  updateMusicHud() {
    const score = this.sound.getCurrentScore();
    this.dom.btnMenuMute.textContent = this.state.muted
      ? '🔇 已靜音'
      : `🔊 ${score.title}`;
  }

  updateGamepadHud(connected) {
    this.dom.gamepadIndicator.hidden = !connected;
  }

  rotateAt(x, y, deltaSteps) {
    if (!this.board || this.phase !== 'PUZZLE') return;
    const tile = this.board.grid[y]?.[x];
    if (!isRotatableTrack(tile)) {
      this.input.rumble(22, 0.05, 0);
      return;
    }

    if (rotateTile(tile, deltaSteps)) {
      this.board.movesCount += 1;
      this.evalResult = evaluateBoard(this.board);
      this.updateHud();
      this.sound.playRotateClick(this.evalResult.energizedTiles.size);
      this.input.rumble(30, 0.12, 0.04);

      if (this.evalResult.isSolved) {
        this.beginTrainJourney();
      }
    }
  }

  beginTrainJourney() {
    this.phase = 'RUNNING';
    this.focusArea = 'board';
    this.clearDomFocusHighlight();
    this.boostTimer = 0;
    if (!this.cameraFollowTrain) {
      this.scene3D.fitBoard(false);
    }

    this.runningTrains = this.evalResult.trains.map((tr) => {
      const spline = buildTrainSpline(tr.routeSteps, 1);
      return {
        trainIndex: tr.trainIndex,
        spline,
        dist: Math.min(0.18, spline.totalLength * 0.1),
        arrived: false,
        smokeTimer: 0,
        lastWorldPos: null,
      };
    });

    const count = this.runningTrains.length;
    this.dom.trainBannerText.textContent =
      count > 1
        ? `🚆 全線貫通！${count} 架列車正自動避讓並沿智慧路線駛返終點（按 A / 空白鍵鳴笛加速）`
        : `🚂 ${this.board.theme.trainName} 出發！沿路線智慧駛返終點（按 A / 空白鍵鳴笛加速）`;
    this.dom.trainBanner.hidden = false;

    this.sound.playRouteConnected();
    this.input.rumble(80, 0.24, 0.14);
    window.setTimeout(() => {
      if (this.phase === 'RUNNING') {
        this.sound.playTrainWhistle(this.board.theme.trainType);
      }
    }, 240);
  }

  whistleAndBoost() {
    if (this.phase !== 'RUNNING' || !this.board) return;
    this.boostTimer = 0.9;
    this.sound.playTrainWhistle(this.board.theme.trainType);
    this.input.rumble(45, 0.18, 0.08);
    // Electric trains NEVER emit smoke! Only steam & diesel emit a boost puff.
    if (this.board.theme.emitsSmoke) {
      for (const rt of this.runningTrains) {
        if (!rt.arrived && rt.lastWorldPos) {
          this.train3D.spawnSmoke(
            rt.lastWorldPos.worldX,
            rt.lastWorldPos.worldY,
            rt.lastWorldPos.worldZ,
            this.board.theme.trainType,
            true
          );
        }
      }
    }
  }

  _renderExampleSentence(example, word) {
    const el = this.dom.wordExample;
    el.textContent = '';
    if (!word) {
      el.textContent = example;
      return;
    }
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = example.split(regex);
    if (parts.length <= 1) {
      el.textContent = example;
      return;
    }
    for (const part of parts) {
      if (!part) continue;
      if (part.toLowerCase() === word.toLowerCase()) {
        const span = document.createElement('span');
        span.className = 'word-highlight';
        span.textContent = part;
        el.appendChild(span);
      } else {
        el.appendChild(document.createTextNode(part));
      }
    }
  }

  _stopWordSpeech() {
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore speech synthesis errors on unsupported platforms
    }
  }

  speakCurrentWord(force = false) {
    const current = this.currentLesson;
    if (!current?.entry) return;
    if (!force && (!this.state.autoSpeakWord || this.state.muted)) return;
    try {
      if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
        return;
      }
      window.speechSynthesis.cancel();
      const { lang, entry } = current;
      const text =
        lang === 'en'
          ? `${entry.word}. ${entry.example}`
          : `${entry.word}。${entry.meaning}`;
      const utter = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices?.() || [];
      let preferredVoice = null;
      if (lang === 'en') {
        preferredVoice =
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en-gb')) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en-us')) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
        utter.lang = preferredVoice ? preferredVoice.lang : 'en-GB';
        utter.rate = 0.86;
      } else {
        preferredVoice =
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('zh-hk')) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('zh-tw')) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('zh'));
        utter.lang = preferredVoice ? preferredVoice.lang : 'zh-HK';
        utter.rate = 0.88;
      }
      if (preferredVoice) utter.voice = preferredVoice;
      window.speechSynthesis.speak(utter);
    } catch {
      // Gracefully ignore when browser lacks speech voices
    }
  }

  _setNextLevelButtonReady(ready) {
    this.dom.btnNextLevel.disabled = !ready;
    const isEn = this.currentLesson?.lang === 'en';
    if (ready) {
      this.dom.btnNextLevel.innerHTML = isEn
        ? '✅ Got it! 下一站出發 <span class="kbd-chip">A / Space</span>'
        : '✅ 學識啦！下一站出發 <span class="kbd-chip">A / Space</span>';
    } else {
      this.dom.btnNextLevel.innerHTML = isEn
        ? '🔤 先讀一讀今日英文單字…'
        : '📖 先讀一讀今日中文詞語…';
    }
  }

  completeTrainArrival() {
    this.phase = 'ARRIVED';
    this.dom.trainBanner.hidden = true;
    this.sound.playArrivalCelebration();
    this.input.rumble(140, 0.32, 0.25);

    for (const tr of this.evalResult.trains) {
      const endStep = tr.routeSteps[tr.routeSteps.length - 1];
      if (endStep) {
        const w = this.scene3D.gridToWorld(endStep.x, endStep.y);
        this.train3D.spawnCelebration(w.x, w.z);
      }
    }

    const t = this.board.theme;
    this.state.stamps[t.id] = (this.state.stamps[t.id] || 0) + 1;

    // Strictly alternate ("梅花間竹") between Chinese and English lessons across cleared levels
    const picked = pickAlternatingLesson({
      nextLang: this.state.nextLessonLang,
      learnedZhIds: this.state.learnedWords,
      learnedEnIds: this.state.learnedEnglishWords,
      lastZhId: this.lastZhWordId,
      lastEnId: this.lastEnWordId,
    });
    this.currentLesson = picked;
    this.state.nextLessonLang = picked.nextLang;

    if (picked.lang === 'en') {
      this.lastEnWordId = picked.entry.id;
      if (!this.state.learnedEnglishWords.includes(picked.entry.id)) {
        this.state.learnedEnglishWords.push(picked.entry.id);
      }
    } else {
      this.lastZhWordId = picked.entry.id;
      if (!this.state.learnedWords.includes(picked.entry.id)) {
        this.state.learnedWords.push(picked.entry.id);
      }
    }
    this.persist();
    this.renderSettingsGrids();

    const n = this.board.trainCount;
    this.dom.celebrationStamp.textContent = `${t.flag} ${t.country} 鐵道印章 +1`;
    this.dom.celebrationTitle.textContent =
      n > 1 ? `${n} 架列車全數安全返抵 ${t.city} 終點！` : `順利抵達 ${t.city} 終點站！`;
    this.dom.statLevel.textContent = `第 ${this.state.levelNumber} 關`;
    this.dom.statGrid.textContent = `${this.board.cols}×${this.board.rows} · ${n}車`;
    this.dom.statMoves.textContent = `${this.board.movesCount} 次`;

    // Populate Bilingual Vocabulary Lesson Card (theme-zh vs theme-en)
    const entry = picked.entry;
    this.dom.wordLessonCard.classList.toggle('theme-en', picked.lang === 'en');
    this.dom.wordLessonCard.classList.toggle('theme-zh', picked.lang === 'zh');
    this.dom.wordCategory.textContent = entry.category;
    this.dom.wordTerm.textContent = entry.word;

    if (picked.lang === 'en') {
      this.dom.celebrationSubtitle.textContent = '先學一個英文單字，下一關就輪到中文詞語！';
      this.dom.wordProgress.textContent = `🔤 通關英文單字 · 已學 ${this.state.learnedEnglishWords.length} / ${ENGLISH_WORDS.length}（下關中文）`;
      this.dom.wordPron.textContent = `${entry.pos} · ${entry.phonetic}`;
      this.dom.wordMeaningTag.textContent = '中文';
      this.dom.wordMeaning.textContent = entry.zhMeaning;
      this.dom.wordExampleTag.textContent = '例句';
      this._renderExampleSentence(entry.example, entry.word);
      this.dom.wordExampleZh.textContent = entry.exampleZh;
      this.dom.wordExampleZh.hidden = false;
      this.dom.btnSpeakWord.textContent = '🔊 Read';
    } else {
      this.dom.celebrationSubtitle.textContent = '先學一個中文詞語，下一關就輪到英文單字！';
      this.dom.wordProgress.textContent = `📖 通關中文詞語 · 已學 ${this.state.learnedWords.length} / ${CHINESE_WORDS.length}（下關英文）`;
      this.dom.wordPron.textContent = `粵音：${entry.jyutping} · 國語：${entry.pinyin}`;
      this.dom.wordMeaningTag.textContent = '意思';
      this.dom.wordMeaning.textContent = entry.meaning;
      this.dom.wordExampleTag.textContent = '例句';
      this._renderExampleSentence(entry.example, entry.word);
      this.dom.wordExampleZh.textContent = '';
      this.dom.wordExampleZh.hidden = true;
      this.dom.btnSpeakWord.textContent = '🔊 朗讀';
    }

    // Brief 1.5s read guard prevents accidental whistle-key skip so the child always sees the word
    this.lessonReadRemaining = WORD_READ_GUARD_SEC;
    this.dom.lessonReadFill.style.width = '0%';
    this._setNextLevelButtonReady(false);
    this.dom.celebrationModal.hidden = false;

    this.focusArea = 'modal';
    this.modalFocusIndex = 1; // Focus primary next-level button
    this.applyDomFocusHighlight();

    // Gently read the word aloud after celebration chime if enabled
    window.setTimeout(() => {
      if (this.phase === 'ARRIVED' && !this.dom.celebrationModal.hidden) {
        this.speakCurrentWord(false);
      }
    }, 550);
  }

  advanceToNextLevel() {
    if (this.phase === 'ARRIVED' && this.lessonReadRemaining > 0) return;
    this._stopWordSpeech();
    this.startLevel(this.state.levelNumber + 1);
  }

  replayCurrentMap() {
    this._stopWordSpeech();
    this.startLevel(this.state.levelNumber, true);
  }

  regenerateCurrentLevel() {
    this._stopWordSpeech();
    this.startLevel(this.state.levelNumber, true);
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
    this.state.customGridSize = null;
    this.state.customTrainCount = null;
    this.persist();
    this.startLevel(this.state.levelNumber, true);
  }

  setCustomGridSize(size) {
    this.state.customGridSize = size;
    this.persist();
    this.startLevel(this.state.levelNumber, true);
  }

  setCustomTrainCount(count) {
    this.state.customTrainCount = count;
    this.persist();
    this.startLevel(this.state.levelNumber, true);
  }

  cycleMusic() {
    this.sound.unlockAndStartMusic();
    this.sound.nextRandomTrack();
    this.state.musicIndex = this.sound.trackIndex;
    this.persist();
    this.updateMusicHud();
    this.renderSettingsGrids();
  }

  selectMusicTrack(idx) {
    this.sound.unlockAndStartMusic();
    this.sound.setTrack(idx);
    this.state.musicIndex = this.sound.trackIndex;
    this.persist();
    this.updateMusicHud();
    this.renderSettingsGrids();
  }

  toggleMute() {
    this.state.muted = this.sound.toggleMute();
    this.persist();
    this.updateMusicHud();
  }

  openMenuModal() {
    this.renderSettingsGrids();
    this.dom.menuModal.hidden = false;
    this.focusArea = 'modal';
    this.modalFocusIndex = 0;
    this.applyDomFocusHighlight();
  }

  closeMenuModal() {
    this.dom.menuModal.hidden = true;
    this.focusArea = this.dom.celebrationModal.hidden ? 'board' : 'modal';
    this.modalFocusIndex = 0;
    this.applyDomFocusHighlight();
  }

  toggleMenuModal() {
    if (this.dom.menuModal.hidden) this.openMenuModal();
    else this.closeMenuModal();
  }

  renderSettingsGrids() {
    // Grid Size Picker (Auto + 6x6 .. 20x20)
    this.dom.gridSizePicker.innerHTML = '';
    for (const sz of [null, ...GRID_SIZE_OPTIONS]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `picker-btn modal-nav${this.state.customGridSize === sz ? ' active' : ''}`;
      btn.textContent = sz === null ? '自動' : `${sz}×${sz}`;
      btn.addEventListener('click', () => {
        this.sound.unlockAndStartMusic();
        this.setCustomGridSize(sz);
      });
      this.dom.gridSizePicker.appendChild(btn);
    }

    // Train Count Picker (Auto + 1..5 trains)
    this.dom.trainCountPicker.innerHTML = '';
    for (const tc of [null, ...TRAIN_COUNT_OPTIONS]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `picker-btn modal-nav${this.state.customTrainCount === tc ? ' active' : ''}`;
      btn.textContent = tc === null ? '自動' : `${tc} 架車`;
      btn.addEventListener('click', () => {
        this.sound.unlockAndStartMusic();
        this.setCustomTrainCount(tc);
      });
      this.dom.trainCountPicker.appendChild(btn);
    }

    // Difficulty Presets (6 presets up to 20x20 5-train)
    this.dom.difficultyGrid.innerHTML = '';
    for (const mode of Object.values(DIFFICULTY_MODES)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `diff-option modal-nav${mode.id === this.state.mode && !this.state.customGridSize && !this.state.customTrainCount ? ' active' : ''}`;
      btn.innerHTML = `
        <strong>${mode.icon} ${mode.label}</strong>
        <small>${mode.description}</small>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlockAndStartMusic();
        this.setDifficulty(mode.id);
        this.closeMenuModal();
      });
      this.dom.difficultyGrid.appendChild(btn);
    }

    // Countries (showing electric no-smoke vs steam/diesel label)
    this.dom.countryGrid.innerHTML = '';
    for (const t of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `country-option modal-nav${t.id === this.state.themeId ? ' active' : ''}`;
      const count = this.state.stamps[t.id] || 0;
      const propulsion = t.emitsSmoke
        ? t.trainType === 'steam'
          ? '💨 蒸汽動力'
          : '💨 柴油動力'
        : '⚡ 電力無煙';
      btn.innerHTML = `
        <div class="country-option-top">
          <span>${t.flag} ${t.country}</span>
          <span class="stamp-count">🛂 ${count}</span>
        </div>
        <small>${t.city} · ${propulsion}</small>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlockAndStartMusic();
        this.selectTheme(t.id);
      });
      this.dom.countryGrid.appendChild(btn);
    }

    if (this.dom.menuWordsSummary) {
      this.dom.menuWordsSummary.textContent = `📖 中 ${this.state.learnedWords.length}/${CHINESE_WORDS.length} · 🔤 英 ${this.state.learnedEnglishWords.length}/${ENGLISH_WORDS.length}`;
    }

    // Classical Music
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
        return;
      }
      this.cursor.y -= 1;
    } else if (dir === 'down') {
      this.cursor.y = Math.min(this.board.rows - 1, this.cursor.y + 1);
    } else if (dir === 'left') {
      this.cursor.x = (this.cursor.x - 1 + this.board.cols) % this.board.cols;
    } else if (dir === 'right') {
      this.cursor.x = (this.cursor.x + 1) % this.board.cols;
    }
    this.scene3D.ensureCellInView(this.cursor.x, this.cursor.y);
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
    if (!this.dom.celebrationModal.hidden && this.dom.menuModal.hidden) {
      this.speakCurrentWord(true);
      return;
    }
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
    if (!this.dom.menuModal.hidden) {
      this.closeMenuModal();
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

    const hintTile = getHintTile(this.board, this.evalResult);
    if (!hintTile) return;

    this.cursor = { x: hintTile.x, y: hintTile.y, active: true };
    this.focusArea = 'board';
    this.clearDomFocusHighlight();
    this.board.hintsUsed += 1;

    this.scene3D.focusOnGridCell(hintTile.x, hintTile.y, false);

    while (!isTileAlignedToSolution(hintTile)) {
      rotateTile(hintTile, 1);
    }
    this.evalResult = evaluateBoard(this.board);
    this.updateHud();
    this.sound.playHintChime();
    this.input.rumble(40, 0.14, 0.08);

    if (this.evalResult.isSolved) {
      this.beginTrainJourney();
    }
  }

  /**
   * Deadlock-free priority railway block signal: lower-index trains hold priority while
   * higher-index trains smoothly yield before shared junctions until the track clears.
   */
  _computeBlockSignalFactor(trainIdx) {
    const self = this.runningTrains[trainIdx];
    if (!self || self.arrived || trainIdx === 0) return 1.0;

    const myPose = self.spline.sampleAtDistance(self.dist);
    for (let otherIdx = 0; otherIdx < trainIdx; otherIdx += 1) {
      const other = this.runningTrains[otherIdx];
      if (!other || other.arrived) continue;
      for (const offset of [0, -0.5, -1.0]) {
        const oPose = other.spline.sampleAtDistance(Math.max(0, other.dist + offset));
        const d = Math.hypot(myPose.x - oPose.x, myPose.y - oPose.y);
        if (d < 1.18) {
          return 0.06;
        }
      }
    }
    return 1.0;
  }

  loop(nowMs) {
    try {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      const timeSec = nowMs / 1000;

      this.input.poll(nowMs, dt);

      if (this.board) {
        if (this.phase === 'RUNNING' && this.runningTrains.length > 0) {
          if (this.boostTimer > 0) {
            this.boostTimer = Math.max(0, this.boostTimer - dt);
          }
          const sizeSpeedBoost = 1 + Math.max(0, (this.board.cols - 8) * 0.085);
          const baseSpeed = 1.95 * sizeSpeedBoost * (this.boostTimer > 0 ? 1.8 : 1.0);
          const emitsSmoke = Boolean(this.board.theme.emitsSmoke);
          let allArrived = true;

          for (let i = 0; i < this.runningTrains.length; i += 1) {
            const rt = this.runningTrains[i];
            if (!rt.arrived) {
              const signalFactor = this._computeBlockSignalFactor(i);
              rt.dist = Math.min(rt.spline.totalLength, rt.dist + baseSpeed * signalFactor * dt);
              if (rt.dist >= rt.spline.totalLength - 0.001) {
                rt.arrived = true;
              } else {
                allArrived = false;
              }
            }

            const pos = this.train3D.positionTrain(
              rt.trainIndex,
              rt.spline,
              rt.dist,
              this.board.cols,
              this.board.rows
            );
            rt.lastWorldPos = pos;

            // Only emit smoke for Steam / Diesel locomotives; Electric trains emit ZERO smoke!
            if (emitsSmoke && !rt.arrived && pos) {
              rt.smokeTimer += dt;
              const interval = this.board.theme.trainType === 'steam' ? 0.12 : 0.24;
              if (rt.smokeTimer >= interval) {
                rt.smokeTimer = 0;
                this.train3D.spawnSmoke(
                  pos.worldX,
                  pos.worldY,
                  pos.worldZ,
                  this.board.theme.trainType,
                  true
                );
              }
            }
          }

          if (this.cameraFollowTrain) {
            const lead = this.runningTrains.find((r) => !r.arrived) || this.runningTrains[0];
            if (lead?.lastWorldPos) {
              this.scene3D.camTarget.targetX = lead.lastWorldPos.headWorldX;
              this.scene3D.camTarget.targetZ = lead.lastWorldPos.headWorldZ;
            }
          }

          this.sound.playChugTick(this.board.theme.trainType);

          if (allArrived) {
            this.completeTrainArrival();
          }
        } else if (this.phase === 'PUZZLE') {
          for (let i = 0; i < this.idlePreviewSplines.length; i += 1) {
            const sp = this.idlePreviewSplines[i];
            if (sp) {
              this.train3D.positionTrain(i, sp, 0.18, this.board.cols, this.board.rows);
            }
          }
        } else if (this.phase === 'ARRIVED' && this.lessonReadRemaining > 0 && this.dom.menuModal.hidden) {
          this.lessonReadRemaining = Math.max(0, this.lessonReadRemaining - dt);
          const pct = ((WORD_READ_GUARD_SEC - this.lessonReadRemaining) / WORD_READ_GUARD_SEC) * 100;
          this.dom.lessonReadFill.style.width = `${pct.toFixed(1)}%`;
          if (this.lessonReadRemaining <= 0) {
            this.dom.lessonReadFill.style.width = '100%';
            this._setNextLevelButtonReady(true);
          }
        }

        this.scene3D.update(dt);
        this.board3D.update(dt, timeSec, this.evalResult, this.cursor, this.phase);
        this.train3D.updateEffects(dt);
        this.scene3D.render();
      }
    } catch (err) {
      console.error('3D Game loop error:', err);
    } finally {
      window.requestAnimationFrame(this._loop);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__worldRailGame = new WorldRail3DGame();
});
