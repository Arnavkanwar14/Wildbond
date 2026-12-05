// Battle help (POLISH2 item 6): the key legend along the bottom of every battle, one-line tips
// shown once each the first time a mechanic comes up (remembered in flags.tipsSeen), and the
// journal's Battle glossary. Keys are read from the live input bindings, so a remap shows here.
import cfg from '../../data/tips.json';
import { esc } from './icons.js';
import controls from '../../data/controls.json';

const NAMES = { Space: 'Space', Escape: 'Esc', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', Mouse0: 'Click', Mouse2: 'Right click' };

/** A key code as a player reads it: KeyT -> T, Digit1 -> 1, ArrowUp -> Up. */
export function keyName(code) {
  if (!code) return '?';
  if (NAMES[code]) return NAMES[code];
  if (controls.gamepad.names[code]) return controls.gamepad.names[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}

/**
 * The key shown for an action: its first gamepad button when the pad was used last (playbook
 * input-systems: prompts follow the last device), else its first keyboard key; whatever it has otherwise.
 */
export function keyFor(input, action) {
  const codes = input?.bindings?.[action] ?? [];
  const pad = input?.lastDevice === 'gamepad' && codes.find((c) => c.startsWith('Pad'));
  return keyName(pad || (codes.find((c) => !c.startsWith('Pad') && !c.startsWith('Mouse')) ?? codes[0]));
}

/** Fills {action} placeholders with <kbd> keys. */
export function withKeys(input, text) {
  return esc(text).replace(/\{(\w+)\}/g, (_, a) => `<kbd>${esc(keyFor(input, a))}</kbd>`);
}

export class BattleHelp {
  constructor(root, game) {
    this.game = game;
    this.legend = document.createElement('div');
    this.legend.className = 'bt-legend';
    this.card = document.createElement('div');
    this.card.className = 'bt-tip';
    this.card.hidden = true;
    root.append(this.legend, this.card);
    this.queue = [];
    this.timer = null;
    this.open = false;   // tips show only while the wheel waits for a choice
    this.shown = [];   // ids shown this session, for checks
  }

  /** The legend for 'menu' or 'ring' (or hides it with null). */
  setLegend(kind) {
    const rows = cfg.legend[kind];
    this.legend.hidden = !rows;
    if (!rows) return;
    this.legend.innerHTML = rows.map(([action, label]) => `<span><kbd>${esc(keyFor(this.game.input, action))}${action === 'move1' ? `-${esc(keyFor(this.game.input, 'move4'))}` : ''}</kbd>${esc(label)}</span>`).join('');
  }

  seen() { return (this.game.flags.tipsSeen ??= {}); }

  /** Something happened: queue the first unseen tip for it. */
  trigger(when) {
    // Marked seen only when it is actually shown: a tip still queued when the battle ends comes back next time.
    const tip = cfg.tips.find((t) => t.when === when && !this.seen()[t.id] && !this.queue.includes(t));
    if (!tip) return;
    this.queue.push(tip);
    if (!this.timer && this.open) this.next();
  }

  /**
   * The wheel opened (true) or a choice was made / a ring started (false). Closed, the card comes
   * down and queued tips wait for the next wheel, still unseen: only next() marks a tip seen.
   */
  setOpen(on) {
    this.open = on;
    if (on) { if (!this.timer) this.next(); return; }
    clearTimeout(this.timer);
    this.timer = null;
    this.card.hidden = true;
  }

  next() {
    const tip = this.queue.shift();
    if (!tip) { this.card.hidden = true; this.timer = null; return; }
    this.shown.push(tip.id);
    this.seen()[tip.id] = true;
    this.card.innerHTML = `<b>${esc(tip.term)}</b> ${withKeys(this.game.input, tip.text)}`;
    this.card.hidden = false;
    this.timer = setTimeout(() => this.next(), cfg.seconds * 1000);
  }

  /** Battle over: drop anything still queued. */
  clear() {
    clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.open = false;
    this.card.hidden = true;
    this.legend.hidden = true;
  }

  /** The journal's Battle tab: every term with its keys. */
  static glossaryHtml(input, title) {
    const rows = cfg.tips.map((t) => `<li><b>${esc(t.term)}</b><span>${withKeys(input, t.text)}</span></li>`).join('');
    return `<section class="jr-glossary"><h3>${esc(title)}</h3><ul>${rows}</ul></section>`;
  }
}

/**
 * The timing windows with the Timing assist applied (settings timingAssist): 'wider' stretches the
 * Resonant and Perfect windows round the impact moment by `wider`; anything else is the ring as is.
 */
export function assistRing(ring, mode, wider) {
  if (mode !== 'wider') return ring;
  const grow = ([a, b]) => [ring.impactMs - (ring.impactMs - a) * wider, ring.impactMs + (b - ring.impactMs) * wider];
  return { ...ring, resonant: grow(ring.resonant), perfect: grow(ring.perfect) };
}
