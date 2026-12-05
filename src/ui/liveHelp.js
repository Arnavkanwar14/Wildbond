// First-fight coaching for the live fight (?live). One short line near the top of the screen, the
// first time each mechanic comes up; text and timing in data/live-tips.json. Like battleHelp.js
// for the turn battle, but kept apart: seen tips go in flags.liveTipsSeen, not flags.tipsSeen.
//
// API (the live mode owns one instance for the whole session):
//   const help = new LiveHelp(game, root, tips, live)
//       game  needs game.input.bindings (live, so a remap shows) and game.flags (the save's flags)
//       root  the element the card goes in (document.getElementById('ui')); null = no DOM (tests)
//       tips  data/live-tips.json; live = data/live.json (for parryAction, the parry key)
//   help.event(e, view)   every fight event, with F.view() from the same step
//   help.update(dt, view) every frame of the fight, REAL seconds (not hit-stop scaled); after the
//                         'end' event it does nothing, so the end hold needs no call
//   help.exit()           the fight is over and the world is back: card down, queue dropped
// Read-outs for checks: help.current (tip id on screen or null), help.text (its plain text),
// help.shown (ids that reached readSeconds this session), help.queue.
//
// Rules: a tip is marked seen only once it has been on screen readSeconds (counted across
// interruptions). Waiting tips go in live-tips.json order, and a read tip hands over early to one
// listed before it. While a foe zone on your creature or the apprentice is within quietBefore
// (+fade) s of its impact nothing shows and an open card hides, going back into the queue unseen;
// a new card also needs startClear s to the next impact. 'end' clears the fight's queue.
// No DOM, no timers: everything is driven by update(dt), so Node can test it (scripts/test-live-help.mjs).
//
// Guidance setting: not read, as battleHelp's tips do not read it - these teach the fight's controls,
// not the way through the world. Text size: the card has zoom: var(--ui-scale) like the battle HUD.

// Key code -> what the player reads (battleHelp.js has the same table; it imports JSON, which Node cannot load).
const NAMES = { Space: 'Space', Escape: 'Esc', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', Mouse0: 'Click', Mouse2: 'Right click' };

export function keyName(code) {
  if (!code) return '?';
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CSS = `
#ui > .lv-tip{position:fixed;left:50%;top:92px;transform:translateX(-50%);max-width:min(560px,86vw);padding:9px 16px;border-radius:10px;background:rgba(10,16,18,.88);border:1px solid #e7c46a;color:#eef5f1;font:500 15px/1.45 system-ui,sans-serif;text-align:center;pointer-events:none;zoom:var(--ui-scale,1);z-index:6;animation:lvTipIn .15s ease-out}
#ui > .lv-tip[hidden]{display:none}
.lv-tip b{color:#ffe08a;margin-right:6px}
.lv-tip kbd{display:inline-block;min-width:16px;padding:0 5px;border-radius:4px;background:#f4efe2;color:#141c1a;font-weight:600;text-align:center}
@keyframes lvTipIn{from{opacity:0;transform:translate(-50%,-6px)}to{opacity:1;transform:translateX(-50%)}}
`;

export class LiveHelp {
  constructor(game, root, tips, live) {
    this.game = game;
    this.cfg = tips;
    this.parryAction = live?.parryAction ?? 'resonate';
    this.shown = [];
    this.card = null;
    if (root && typeof document !== 'undefined') {
      if (!LiveHelp.styled) { const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); LiveHelp.styled = true; }
      this.card = document.createElement('div');
      this.card.className = 'lv-tip';
      this.card.hidden = true;
      root.appendChild(this.card);
    }
    this.reset();
  }

  /** Per-fight state. */
  reset() {
    this.zones = new Map();   // zone id -> { parryable } for every foe zone seen this fight
    this.did = new Set();     // skipIf names the player showed this fight
    this.fired = new Set();   // `when`s already triggered this fight
    this.queue = [];          // { tip, t } - t = seconds already on screen
    this.cur = null;
    this.current = null;
    this.text = '';
    this.gapLeft = 0;
    this.over = false;
    this.view = null;
    this.hide();
  }

  seen() { return (this.game.flags.liveTipsSeen ??= {}); }

  /** A foe zone the player must answer: on your creature or the apprentice. */
  static answers(z) { return z.owner === 'foe' && (z.targets ?? []).some((t) => t === 'ally' || t === 'apprentice'); }

  /** Records zones (a resolved one is gone from the view by its 'hit') and triggers on each new one. */
  scan(view) {
    if (!view) return;
    this.view = view;
    for (const z of view.zones ?? []) {
      if (this.zones.has(z.id) || !LiveHelp.answers(z)) continue;
      this.zones.set(z.id, { parryable: z.parryable });
      this.trigger(z.parryable ? 'zone:parryable' : 'zone:unparryable');
    }
    const f = view.foe;
    if (f && f.hp > 0 && f.hp / f.maxHp <= this.cfg.sealBelow && view.controls?.seal) this.trigger('foe:low');
  }

  trigger(when) {
    if (this.over || this.fired.has(when)) return;
    this.fired.add(when);
    const seen = this.seen();
    for (const tip of this.cfg.tips) {
      if (tip.when !== when || seen[tip.id] || this.cur?.tip === tip || this.queue.some((q) => q.tip === tip)) continue;
      if ((tip.skipIf ?? []).some((s) => this.did.has(s))) continue;
      this.queue.push({ tip, t: 0 });
    }
    this.sort();
  }

  /** The queue in live-tips.json order: tips listed first (the defensive ones) go first. */
  sort() { this.queue.sort((a, b) => this.cfg.tips.indexOf(a.tip) - this.cfg.tips.indexOf(b.tip)); }

  /** The player showed they know something: queued tips about it are dropped (not marked seen). */
  know(what) {
    this.did.add(what);
    this.queue = this.queue.filter((q) => !(q.tip.skipIf ?? []).includes(what));
  }

  event(e, view) {
    this.scan(view);
    switch (e.type) {
      case 'hit':
        if (e.side !== 'foe') break;
        if (e.grade === 'perfect' || e.grade === 'resonant') this.know('parried');
        else if (this.zones.get(e.zone)?.parryable) this.trigger(e.grade === 'early' ? 'parry:early' : 'parry:none');
        break;
      case 'leap': this.know('escaped'); break;
      case 'roll': case 'evaded': this.know('rolled'); break;
      case 'resonance': this.know('resonated'); break;
      case 'surge': this.know('surged'); break;
      case 'seal': this.know('sealThrown'); break;
      case 'windup': if (e.side === 'ally' && e.style && e.style !== 'support') this.trigger('ally:strike'); break;
      case 'bond': if (e.full && e.why !== 'refund') this.trigger('bond:full'); break;
      case 'knockdown': this.trigger('knockdown'); break;
      case 'end':
        // The result is on screen: nothing more to teach in this fight. An unread card stays unseen.
        this.over = true;
        this.queue = [];
        this.cur = null;
        this.hide();
        break;
      default:
    }
  }

  /** Seconds until the nearest impact the player must answer (Infinity if none). */
  nextImpact(view) {
    let t = Infinity;
    for (const z of view?.zones ?? []) if (LiveHelp.answers(z)) t = Math.min(t, z.left);
    return t;
  }

  /** A queued tip still makes sense now. */
  valid(tip, view) {
    if (tip.when === 'bond:full') return view.bond >= view.bondMax;
    if (tip.when === 'foe:low') return !!view.controls?.seal && view.foe.hp > 0 && view.foe.hp / view.foe.maxHp <= this.cfg.sealBelow;
    return true;
  }

  update(dt, view) {
    this.scan(view);
    if (this.over || !view) return;
    const C = this.cfg;
    const quiet = this.nextImpact(view) <= C.quietBefore + C.fade;
    if (this.cur) {
      if (quiet) {
        // Back to the front, keeping its time on screen; seen ones are done.
        if (!this.seen()[this.cur.tip.id]) { this.queue.push(this.cur); this.sort(); }
        this.cur = null;
        this.hide();
        return;
      }
      this.cur.t += dt;
      if (this.cur.t >= C.readSeconds && !this.seen()[this.cur.tip.id]) { this.seen()[this.cur.tip.id] = true; this.shown.push(this.cur.tip.id); }
      // Read, and a tip listed before it is waiting: it hands over early.
      const waiting = this.queue.length && this.cfg.tips.indexOf(this.queue[0].tip) < this.cfg.tips.indexOf(this.cur.tip);
      if (this.cur.t >= C.seconds || (waiting && this.seen()[this.cur.tip.id])) { this.cur = null; this.gapLeft = C.gap; this.hide(); }
      return;
    }
    this.gapLeft = Math.max(0, this.gapLeft - dt);
    if (this.gapLeft > 0 || this.nextImpact(view) <= C.startClear) return;
    this.queue = this.queue.filter((q) => this.valid(q.tip, view));
    const next = this.queue.shift();
    if (next) this.show(next);
  }

  show(entry) {
    this.cur = entry;
    const tip = entry.tip;
    this.current = tip.id;
    const parts = this.fill(tip.text);
    this.text = `${tip.term} ${parts.map((p) => p.s).join('')}`;
    if (this.card) {
      this.card.innerHTML = `<b>${esc(tip.term)}</b>${parts.map((p) => (p.key ? `<kbd>${esc(p.s)}</kbd>` : esc(p.s))).join('')}`;
      this.card.hidden = false;
    }
  }

  hide() {
    this.current = null;
    this.text = '';
    if (this.card) this.card.hidden = true;
  }

  /** The tip's text as [{ s, key }] parts: {ally}/{foe} = names, anything else = that action's key. */
  fill(text) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(/\{(\w+)\}/g)) {
      out.push({ s: text.slice(last, m.index) });
      const k = m[1];
      if (k === 'ally' || k === 'foe') out.push({ s: this.view?.[k]?.name ?? '' });
      else out.push({ s: this.keyFor(k === 'parry' ? this.parryAction : this.cfg.keys?.[k] ?? k), key: true });
      last = m.index + m[0].length;
    }
    out.push({ s: text.slice(last) });
    return out;
  }

  /**
   * The key shown for an action: its gamepad button when the pad was used last (names from
   * input.padNames, as this file imports no JSON), else its first keyboard key.
   */
  keyFor(action) {
    const input = this.game.input;
    const codes = input?.bindings?.[action] ?? [];
    const pad = input?.lastDevice === 'gamepad' && codes.find((c) => c.startsWith('Pad'));
    if (pad) return input.padNames?.[pad] ?? pad;
    return keyName(codes.find((c) => !c.startsWith('Pad') && !c.startsWith('Mouse')) ?? codes[0]);
  }

  exit() { this.reset(); }
}
