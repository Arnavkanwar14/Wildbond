// Every input device, reduced to named actions. Game code asks "is `sprint` held?" or "was
// `confirm` pressed this frame?" and never looks at a key code, so remapping is a data edit
// and a gamepad is the same code path as a keyboard.
import controls from '../../data/controls.json';

const DEADZONE = controls.gamepad.deadzone;

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.down = new Set();        // raw codes currently held: "KeyW", "Mouse0", "Pad0"
    this.pressedNow = new Set();  // codes that went down since the last endFrame()
    this.releasedNow = new Set();
    this.look = { x: 0, y: 0 };   // accumulated look delta for this frame
    this.wheel = 0;
    this.bindings = controls.actions;
    this.padButtonsPrev = [];
    this.lastDevice = 'keyboard';
    this.pressTimes = new Map();  // code -> event time of its latest press, for timing rings
    this.pointerLock = true;      // off while a menu needs the mouse

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (this.isBound(e.code)) e.preventDefault();
      this.press(e.code, e.timeStamp);
      this.lastDevice = 'keyboard';
    });
    window.addEventListener('keyup', (e) => this.release(e.code));
    window.addEventListener('blur', () => this.clear());

    dom.addEventListener('mousedown', (e) => {
      this.press('Mouse' + e.button, e.timeStamp);
      if (controls.mouse.lockOnClick && this.pointerLock && document.pointerLockElement !== dom) {
        dom.requestPointerLock?.();
      }
    });
    window.addEventListener('mouseup', (e) => this.release('Mouse' + e.button));
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== dom) return;
      this.look.x += e.movementX * controls.mouse.sensitivity;
      this.look.y += e.movementY * controls.mouse.sensitivity * (controls.mouse.invertY ? -1 : 1);
      this.lastDevice = 'keyboard';
    });
    dom.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Replaces actions' keyboard keys (settings.remap { action: code }); gamepad buttons and the mouse stay. */
  remap(map = {}) {
    this.bindings = Object.fromEntries(Object.entries(controls.actions).map(([a, codes]) => [a,
      map[a] ? [map[a], ...codes.filter((c) => c.startsWith('Pad') || c.startsWith('Mouse'))] : codes]));
  }

  isBound(code) {
    for (const codes of Object.values(this.bindings)) if (codes.includes(code)) return true;
    return false;
  }

  /** `at` is the event's own timestamp (same clock as performance.now()), not when a frame saw it. */
  press(code, at = performance.now()) {
    if (!this.down.has(code)) {
      this.pressedNow.add(code);
      this.pressTimes.set(code, at);
    }
    this.down.add(code);
  }

  release(code) {
    if (this.down.has(code)) this.releasedNow.add(code);
    this.down.delete(code);
  }

  clear() {
    for (const code of this.down) this.releasedNow.add(code);
    this.down.clear();
  }

  /** Reads the first connected gamepad into the same code space as the keyboard. */
  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find((p) => p && p.connected);
    if (!pad) return;

    pad.buttons.forEach((b, i) => {
      const code = 'Pad' + i;
      const was = this.padButtonsPrev[i] || false;
      if (b.pressed && !was) { this.press(code); this.lastDevice = 'gamepad'; }
      if (!b.pressed && was) this.release(code);
      this.padButtonsPrev[i] = b.pressed;
    });

    const dz = (v) => (Math.abs(v) < DEADZONE ? 0 : (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE));
    this.padMove = { x: dz(pad.axes[0] || 0), y: dz(pad.axes[1] || 0) };
    const lx = dz(pad.axes[2] || 0);
    const ly = dz(pad.axes[3] || 0);
    if (lx || ly) this.lastDevice = 'gamepad';
    this.look.x += lx * controls.gamepad.lookSpeed;
    this.look.y += ly * controls.gamepad.lookSpeed;
  }

  held(action) { return this.bindings[action].some((c) => this.down.has(c)); }
  pressed(action) { return this.bindings[action].some((c) => this.pressedNow.has(c)); }
  released(action) { return this.bindings[action].some((c) => this.releasedNow.has(c)); }

  /** When `action` was pressed this frame (ms, performance.now() clock), or null. */
  pressedAt(action) {
    let at = null;
    for (const c of this.bindings[action]) if (this.pressedNow.has(c)) at = Math.max(at ?? 0, this.pressTimes.get(c));
    return at;
  }

  /** Movement as a vector with length <= 1. Keyboard and stick share one answer. */
  moveAxis() {
    let x = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    let y = (this.held('forward') ? 1 : 0) - (this.held('back') ? 1 : 0);
    if (this.padMove && (this.padMove.x || this.padMove.y)) {
      x += this.padMove.x;
      y -= this.padMove.y;
    }
    const len = Math.hypot(x, y);
    return len > 1 ? { x: x / len, y: y / len } : { x, y };
  }

  /** Look delta accumulated since the last call. Consumed, so it is never applied twice. */
  consumeLook() {
    const out = { x: this.look.x, y: this.look.y, wheel: this.wheel };
    this.look.x = 0; this.look.y = 0; this.wheel = 0;
    return out;
  }

  /** Call once at the end of each simulated frame. */
  endFrame() {
    this.pressedNow.clear();
    this.releasedNow.clear();
  }
}
