// The game is always in exactly one mode: title, explore, battle, journal... Each mode owns
// its update and render for as long as it is active, and entering or leaving one is the
// only place transitions happen. That keeps "the battle forgot to unfreeze the player"
// style bugs structurally impossible.

export class Modes {
  constructor() {
    this.modes = new Map();
    this.current = null;
    this.name = null;
    this.listeners = [];
  }

  /** @param {string} name @param {{enter?:Function, exit?:Function, update?:Function, render?:Function}} mode */
  register(name, mode) {
    this.modes.set(name, mode);
    return this;
  }

  async set(name, payload) {
    const next = this.modes.get(name);
    if (!next) throw new Error(`unknown mode "${name}"`);
    const previous = this.name;
    if (this.current && this.current.exit) await this.current.exit(name);
    this.current = next;
    this.name = name;
    if (next.enter) await next.enter(payload, previous);
    for (const fn of this.listeners) fn(name, previous);
  }

  onChange(fn) { this.listeners.push(fn); }

  update(dt, time) { if (this.current && this.current.update) this.current.update(dt, time); }

  render(alpha, frameDt) { if (this.current && this.current.render) this.current.render(alpha, frameDt); }
}
