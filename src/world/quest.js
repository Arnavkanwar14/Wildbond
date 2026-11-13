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
    // Only gates you can reach; among them one the party can open now comes first, then one
    // whose creature is fainted or stored, then one whose type lives somewhere you can go.
    const gates = this.game.gates;
    const shut = open.filter((s) => s.gate && gates.reachable(s.gate));
    for (const kind of ['ready', 'fainted', 'stored', 'find']) {
      const s = shut.find((x) => gates.need(x.gate).kind === kind);
      if (s) return s;
    }
    return shut[0] ?? open[0];
  }

  /** The title and hint to show for a step: a gate the party cannot open yet says where to look. */
  view(s) {
    if (!s.gate) return { title: s.title, hint: s.hint };
    const gates = this.game.gates;
    const n = gates.need(s.gate);
    const gate = gates.list.find((x) => x.id === s.gate);
    if (n.kind === 'ready' && s.ready) return { title: s.title, hint: s.ready.replace('{name}', gates.nameOf(n.who)), need: n };
    if (n.kind === 'fainted' || n.kind === 'stored') return { title: s.title, hint: gates.blockedText(gate), need: n };
    if (n.kind === 'find') return { title: fill(cfg.findTitle, { type: n.type, a: cfg.articles[n.type] ?? 'a' }), hint: fill(cfg.findHint, { where: gates.whyText(gate), gate: gate.name }), need: n };
    return { title: s.title, hint: s.hint, need: n };
  }

  /** Where the current step is, for the map and the arrow (null when it has no place). */
  mapMark() {
    const s = this.current();
    if (!s) return null;
    const f = this.game.field.cfg;
    const v = this.view(s);
    if (v.need?.kind === 'find') {
      const zone = v.need.places[0].zone;
      const [x, z] = f.zones.find((q) => q.id === zone).centre;
      return { x, z, label: v.title, zone };
    }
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
    const cur = this.current();
    const id = cur ? `${cur.id}:${cur.gate ? g.gates.need(cur.gate).kind : ''}` : null;
    if (cur?.id !== this.lastStep) { this.lastStep = cur?.id; this.since = g.playSeconds; }
    // Stuck on one step for a while at Guidance Light: a villager's remark, once.
    const nudges = (g.flags.nudges ??= {});
    if (cur?.nudge && !nudges[cur.id] && g.screens?.settings.guidance === 'light' && g.playSeconds - this.since > cfg.nudgeAfter) {
      nudges[cur.id] = true;
      g.notify(cur.nudge, 7);
      g.save();
    }
    if (id === this.last) return;
    // Not on hatching: the hatch message is on screen then, and the tracker already shows the step.
    if (this.last !== undefined && !String(this.last).startsWith('hatch') && id) g.notify(fill(cfg.notify, { title: this.view(cur).title }), 4);
    this.last = id;
    g.errands.refresh();
  }

  /** The tracker's Main Quest section ('' once the quest is done). */
  trackerHtml() {
    const s = this.current();
    if (!s) return '';
    const v = this.view(s);
    return `<h3>${esc(cfg.title)}</h3><ul><li class="quest"><b>${esc(v.title)}</b> ${esc(v.hint)}</li></ul>`;
  }

  /** The journal's Quest tab: every step, done ones ticked, and the arrow toggle. */
  journalHtml() {
    const now = this.current();
    const rows = this.steps().map((s) => ({ ...s, ...(s.id === now?.id ? this.view(s) : {}) })).map((s) => `<li class="${s.done ? 'done' : s.id === now?.id ? 'now' : ''}">
      <span>${s.done ? '&#10003;' : s.id === now?.id ? '&#9670;' : '&middot;'}</span><div><b>${esc(s.title)}</b><small>${esc(s.hint)}</small>${s.nudge && this.game.flags.nudges?.[s.id] && !s.done ? `<small class="jr-nudge">${esc(s.nudge)}</small>` : ''}</div></li>`).join('');
    const btn = now ? `<button class="jr-btn" data-act="track">${esc(this.tracked ? cfg.untrack : cfg.track)} <kbd>Enter</kbd></button>
      ${this.tracked ? `<p class="jr-note">${esc(cfg.tracking)}</p>` : ''}` : '';
    return `<section class="jr-quest"><h3>${esc(cfg.title)}</h3><ol>${rows}</ol><div class="jr-actions">${btn}</div></section>`;
  }
}
