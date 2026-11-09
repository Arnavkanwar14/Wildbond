// The main quest: hatch an egg, open the three gates, reach the Sealed Shrine, calm Vaelgrim.
// Nothing new is tracked except `flags.shrineReached`; every other step reads a flag the game
// already keeps. The errand tracker shows the current step, the map draws it as a star, the
// objective arrow can point at it, and the journal's Quest tab lists every step. Text and step
// order in data/quests.json.
import cfg from '../../data/quests.json';
import { esc, fill } from '../ui/icons.js';

const SHRINE = cfg.steps.find((s) => s.flag === 'shrineReached');

export class MainQuest {
  constructor(game) {
    this.game = game;
    this.last = undefined;
  }

  done(step) {
    const f = this.game.flags;
    if (step.gate) return !!f.gates?.[step.gate];
    return !!f[step.flag] || (!!step.also && !!f[step.also]);
  }

  steps() { return cfg.steps.map((s) => ({ ...s, done: this.done(s) })); }

  /** The step to do now, or null once every step is done. */
  current() {
    const open = this.steps().filter((s) => !s.done);
    if (!open.length) return null;
    if (!open[0].gate) return open[0];
    // Among the gates still shut, one the party can open right now comes first.
    const g = this.game;
    const types = new Set(g.party.map((m) => g.roster.species(m.speciesId).type));
    const typeOf = (id) => g.field.cfg.gates.find((x) => x.id === id).type;
    return open.filter((s) => s.gate).find((s) => types.has(typeOf(s.gate))) ?? open[0];
  }

  /** Where the current step is, for the map and the arrow (null when it has no place). */
  mapMark() {
    const s = this.current();
    if (!s) return null;
    const f = this.game.field.cfg;
    if (s.gate) { const [x, z] = f.gates.find((x) => x.id === s.gate).position; return { x, z, label: s.title }; }
    if (s.zone) { const [x, z] = f.zones.find((x) => x.id === s.zone).centre; return { x, z, label: s.title, zone: s.zone }; }
    if (s.at) return { x: s.at[0], z: s.at[1], label: s.title };
    return null;
  }

  get tracked() { return !!this.game.flags.questTracked; }

  toggleTrack() { this.game.flags.questTracked = !this.tracked; this.game.save(); }

  /** Per frame: notes reaching the shrine, and refreshes the tracker when the step changes. */
  update(pos) {
    const g = this.game;
    if (g.party.length && !g.flags.shrineReached && g.field.zoneAt(pos.x, pos.z)?.id === SHRINE.zone) { g.flags.shrineReached = true; g.save(); }
    const id = this.current()?.id ?? null;
    if (id === this.last) return;
    // Not on hatching: the hatch message is on screen then, and the tracker already shows the step.
    if (this.last !== undefined && this.last !== 'hatch' && id) g.notify(fill(cfg.notify, { title: this.current().title }), 4);
    this.last = id;
    g.errands.refresh();
  }

  /** The tracker's Main Quest section ('' once the quest is done). */
  trackerHtml() {
    const s = this.current();
    return s ? `<h3>${esc(cfg.title)}</h3><ul><li class="quest"><b>${esc(s.title)}</b> ${esc(s.hint)}</li></ul>` : '';
  }

  /** The journal's Quest tab: every step, done ones ticked, and the arrow toggle. */
  journalHtml() {
    const now = this.current();
    const rows = this.steps().map((s) => `<li class="${s.done ? 'done' : s.id === now?.id ? 'now' : ''}">
      <span>${s.done ? '&#10003;' : s.id === now?.id ? '&#9670;' : '&middot;'}</span><div><b>${esc(s.title)}</b><small>${esc(s.hint)}</small></div></li>`).join('');
    const btn = now ? `<button class="jr-btn" data-act="track">${esc(this.tracked ? cfg.untrack : cfg.track)} <kbd>Enter</kbd></button>
      ${this.tracked ? `<p class="jr-note">${esc(cfg.tracking)}</p>` : ''}` : '';
    return `<section class="jr-quest"><h3>${esc(cfg.title)}</h3><ol>${rows}</ol><div class="jr-actions">${btn}</div></section>`;
  }
}
