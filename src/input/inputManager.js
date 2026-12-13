/**
 * Unified input layer for Xbox Edge Gamepad API, Keyboard, and Mouse/Touch.
 */

export const XBOX_BUTTON = Object.freeze({
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  VIEW: 8,
  MENU: 9,
  L_STICK: 10,
  R_STICK: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
});

export const STICK_DEADZONE = 0.45;

function isButtonDown(btn) {
  if (!btn) return false;
  if (typeof btn === 'number') return btn > 0.5;
  return Boolean(btn.pressed || (typeof btn.value === 'number' && btn.value > 0.5));
}

/**
 * Extract discrete 4-way navigation intent from standard D-pad buttons and left analog stick.
 */
export function extractGamepadNavDirection(gamepad, deadzone = STICK_DEADZONE) {
  if (!gamepad) return null;
  const btns = gamepad.buttons || [];
  const axes = gamepad.axes || [];

  if (isButtonDown(btns[XBOX_BUTTON.DPAD_UP])) return 'up';
  if (isButtonDown(btns[XBOX_BUTTON.DPAD_DOWN])) return 'down';
  if (isButtonDown(btns[XBOX_BUTTON.DPAD_LEFT])) return 'left';
  if (isButtonDown(btns[XBOX_BUTTON.DPAD_RIGHT])) return 'right';

  const axX = axes[0] ?? 0;
  const axY = axes[1] ?? 0;
  if (Math.abs(axX) < deadzone && Math.abs(axY) < deadzone) return null;

  if (Math.abs(axX) >= Math.abs(axY)) {
    return axX > 0 ? 'right' : 'left';
  }
  return axY > 0 ? 'down' : 'up';
}

/**
 * Detect rising-edge (newly pressed) button indices compared to previous frame snapshot.
 */
export function detectRisingButtons(gamepad, prevPressedMap) {
  const pressedIndices = [];
  const btns = gamepad?.buttons || [];
  for (let i = 0; i < btns.length; i += 1) {
    const down = isButtonDown(btns[i]);
    const wasDown = Boolean(prevPressedMap[i]);
    if (down && !wasDown) {
      pressedIndices.push(i);
    }
    prevPressedMap[i] = down;
  }
  return pressedIndices;
}

export class InputManager {
  constructor(handlers) {
    this.handlers = handlers;
    this.prevButtonStates = new Map();
    this.navHoldState = {
      dir: null,
      nextRepeatAt: 0,
    };
    this.gamepadConnected = false;
    this.gamepadLabel = '';
    this.activeGamepadIndex = null;

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onGamepadConnected = this._handleGamepadConnected.bind(this);
    this._onGamepadDisconnected = this._handleGamepadDisconnected.bind(this);
  }

  attach() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('gamepadconnected', this._onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);
  }

  detach() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('gamepadconnected', this._onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this._onGamepadDisconnected);
  }

  _handleGamepadConnected(e) {
    this.gamepadConnected = true;
    this.activeGamepadIndex = e.gamepad.index;
    this.gamepadLabel = e.gamepad.id || 'Xbox 控制器';
    this.handlers.onGamepadStatusChange?.(true, this.gamepadLabel);
  }

  _handleGamepadDisconnected(e) {
    this.prevButtonStates.delete(e.gamepad.index);
    const remaining = this._getConnectedGamepads();
    if (remaining.length === 0) {
      this.gamepadConnected = false;
      this.activeGamepadIndex = null;
      this.gamepadLabel = '';
      this.handlers.onGamepadStatusChange?.(false, '');
    } else {
      this.activeGamepadIndex = remaining[0].index;
      this.gamepadLabel = remaining[0].id || 'Xbox 控制器';
      this.handlers.onGamepadStatusChange?.(true, this.gamepadLabel);
    }
  }

  _getConnectedGamepads() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    const list = navigator.getGamepads() || [];
    const active = [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].connected) {
        active.push(list[i]);
      }
    }
    return active;
  }

  rumble(durationMs = 45, weakMagnitude = 0.16, strongMagnitude = 0.08) {
    try {
      const pads = this._getConnectedGamepads();
      const pad = pads.find((p) => p.index === this.activeGamepadIndex) || pads[0];
      if (pad?.vibrationActuator?.playEffect) {
        pad.vibrationActuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude,
          strongMagnitude,
        }).catch(() => {});
      }
    } catch {
      // Safe no-op on browsers/controllers without rumble support
    }
  }

  poll(nowMs) {
    const pads = this._getConnectedGamepads();
    const hasPad = pads.length > 0;

    if (hasPad !== this.gamepadConnected) {
      this.gamepadConnected = hasPad;
      this.activeGamepadIndex = hasPad ? pads[0].index : null;
      this.gamepadLabel = hasPad ? pads[0].id || 'Xbox 控制器' : '';
      this.handlers.onGamepadStatusChange?.(this.gamepadConnected, this.gamepadLabel);
    }

    if (!hasPad) {
      this.navHoldState.dir = null;
      return;
    }

    const pad = pads.find((p) => p.index === this.activeGamepadIndex) || pads[0];
    this.activeGamepadIndex = pad.index;

    let prevMap = this.prevButtonStates.get(pad.index);
    if (!prevMap) {
      prevMap = {};
      this.prevButtonStates.set(pad.index, prevMap);
    }

    const risingButtons = detectRisingButtons(pad, prevMap);
    for (const btnIdx of risingButtons) {
      this.handlers.onAnyUserGesture?.();
      this._dispatchGamepadButton(btnIdx);
    }

    // 4-way navigation from D-pad / Left stick with smooth hold-repeat
    const navDir = extractGamepadNavDirection(pad);
    if (!navDir) {
      this.navHoldState.dir = null;
    } else if (navDir !== this.navHoldState.dir) {
      this.handlers.onAnyUserGesture?.();
      this.navHoldState.dir = navDir;
      this.navHoldState.nextRepeatAt = nowMs + 260;
      this.handlers.onNavigate?.(navDir);
    } else if (nowMs >= this.navHoldState.nextRepeatAt) {
      this.navHoldState.nextRepeatAt = nowMs + 145;
      this.handlers.onNavigate?.(navDir);
    }
  }

  _dispatchGamepadButton(btnIdx) {
    switch (btnIdx) {
      case XBOX_BUTTON.A:
        this.handlers.onPrimaryAction?.('gamepad');
        break;
      case XBOX_BUTTON.X:
      case XBOX_BUTTON.LT:
        this.handlers.onSecondaryAction?.('gamepad');
        break;
      case XBOX_BUTTON.B:
        this.handlers.onBackOrCCW?.('gamepad');
        break;
      case XBOX_BUTTON.Y:
        this.handlers.onHintOrWhistle?.('gamepad');
        break;
      case XBOX_BUTTON.LB:
        this.handlers.onSwitchTheme?.(-1);
        break;
      case XBOX_BUTTON.RB:
        this.handlers.onSwitchTheme?.(1);
        break;
      case XBOX_BUTTON.RT:
        this.handlers.onNewLevel?.();
        break;
      case XBOX_BUTTON.VIEW:
        this.handlers.onNextMusic?.();
        break;
      case XBOX_BUTTON.MENU:
        this.handlers.onTogglePassport?.();
        break;
      default:
        break;
    }
  }

  _handleKeyDown(e) {
    this.handlers.onAnyUserGesture?.();

    const code = e.code;
    // Prevent browser scrolling on arrows / Spacebar (essential in Xbox Edge & desktop)
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
    ) {
      e.preventDefault();
    }

    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        this.handlers.onNavigate?.('up');
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.handlers.onNavigate?.('down');
        break;
      case 'ArrowLeft':
      case 'KeyA':
        this.handlers.onNavigate?.('left');
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.handlers.onNavigate?.('right');
        break;
      case 'Space':
      case 'Enter':
        this.handlers.onPrimaryAction?.('keyboard');
        break;
      case 'KeyQ':
      case 'KeyZ':
        this.handlers.onSecondaryAction?.('keyboard');
        break;
      case 'KeyH':
        this.handlers.onHintOrWhistle?.('keyboard');
        break;
      case 'KeyR':
        this.handlers.onNewLevel?.();
        break;
      case 'BracketLeft':
        this.handlers.onSwitchTheme?.(-1);
        break;
      case 'BracketRight':
        this.handlers.onSwitchTheme?.(1);
        break;
      case 'KeyT':
        this.handlers.onNextMusic?.();
        break;
      case 'KeyM':
        this.handlers.onToggleMute?.();
        break;
      case 'Escape':
        this.handlers.onBackOrClose?.('keyboard');
        break;
      case 'Digit1':
        this.handlers.onSelectDifficulty?.('journey');
        break;
      case 'Digit2':
        this.handlers.onSelectDifficulty?.('easy');
        break;
      case 'Digit3':
        this.handlers.onSelectDifficulty?.('normal');
        break;
      case 'Digit4':
        this.handlers.onSelectDifficulty?.('master');
        break;
      default:
        break;
    }
  }
}
