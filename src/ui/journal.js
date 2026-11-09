// The journal: a binder of your creatures. A party card shows level, stats, moves and Bond, and
// every evolution path with its progress - evolution is earned, so its conditions are never hidden.
// Storage holds creatures beyond four; the creature log records what you have seen and sealed.
import story from '../../data/story.json';
import { roster, rules, progression } from '../battle/data.js';
import { icon, esc, fill } from './icons.js';
import { BattleHelp } from './battleHelp.js';

const J = story.journal;
const TABS = ['party', 'storage', 'creatures', 'quest', 'battle'];
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0).toFixed(0);

export class Journal {
  constructor(root, game) {
    this.game = game;
    this.active = false;
    this.tab = 'party';
    this.index = 0;
    this.el = document.createElement('div');
    this.el.className = 'journal';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="jr-book">
        <header>
          <h2>Journal</h2>
          <nav>${TABS.map((t) => `<button class="jr-tab" data-tab="${t}">${esc(J.tabs[t])}</button>`).join('')}</nav>
          <button class="jr-close">Close <kbd>J</kbd></button>
        </header>
        <div class="jr-body"></div>
      </div>`;
    root.appendChild(this.el);
    this.body = this.el.querySelector('.jr-body');
    this.el.querySelectorAll('.jr-tab').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab)));
    this.el.querySelector('.jr-close').addEventListener('click', () => this.close());
  }

  open() {
    const g = this.game;
    this.active = true;
    this.el.hidden = false;
    this.index = 0;
    g.player.frozen = true;
    document.exitPointerLock?.();
    g.input.pointerLock = false;
    g.sfx.play('confirm');
    this.render();
  }

  close() {
    const g = this.game;
    this.active = false;
    this.el.hidden = true;
    g.player.frozen = false;
    g.input.pointerLock = true;
    g.sfx.play('back');
  }

  setTab(tab) {
    this.tab = tab;
    this.index = 0;
    this.game.sfx.play('tick');
    this.render();
  }

  items() {
    if (this.tab === 'party') return this.game.party;
    if (this.tab === 'storage') return this.game.storage;
    if (this.tab === 'quest' || this.tab === 'battle') return [];
    return Object.keys(roster.designs);
  }

  handleInput(input) {
    if (input.pressed('journal') || input.pressed('cancel')) { this.close(); return; }
    const t = TABS.indexOf(this.tab);
    if (input.pressed('menuLeft')) this.setTab(TABS[(t + TABS.length - 1) % TABS.length]);
    else if (input.pressed('menuRight')) this.setTab(TABS[(t + 1) % TABS.length]);
    const n = this.items().length;
    if (n && (input.pressed('menuUp') || input.pressed('menuDown'))) {
      this.index = (this.index + (input.pressed('menuUp') ? n - 1 : 1)) % n;
      this.game.sfx.play('tick');
      this.render();
    }
    if (input.pressed('confirm')) this.act(this.tab === 'party' ? 'lead' : this.tab === 'quest' ? 'track' : 'toParty');
  }

  /** Party and storage changes: the lead creature is the one that follows you. */
  act(action) {
    const g = this.game;
    const { party, storage } = g;
    const i = this.index;
    if (action === 'track') {
      g.quest.toggleTrack();
      g.sfx.play('confirm');
      this.render();
      return;
    }
    if (action === 'lead' && this.tab === 'party' && i > 0) {
      party.unshift(...party.splice(i, 1));
      this.index = 0;
    } else if (action === 'toStorage' && this.tab === 'party' && party.length > 1) {
      storage.push(...party.splice(i, 1));
      this.index = Math.min(i, party.length - 1);
    } else if (action === 'toParty' && this.tab === 'storage' && storage[i]) {
      const incoming = storage.splice(i, 1)[0];
      if (party.length >= progression.partySize) storage.push(party.pop());
      party.push(incoming);
      this.index = Math.min(i, Math.max(0, storage.length - 1));
    } else {
      return;
    }
    g.companion.setSpecies(party[0].speciesId);
    g.sfx.play('confirm');
    this.onChange?.();
    this.render();
  }

  render() {
    this.el.querySelectorAll('.jr-tab').forEach((b) => b.classList.toggle('sel', b.dataset.tab === this.tab));
    if (this.tab === 'creatures') this.body.innerHTML = this.renderLog();
    else if (this.tab === 'quest') this.body.innerHTML = this.game.quest.journalHtml();
    else if (this.tab === 'battle') this.body.innerHTML = BattleHelp.glossaryHtml(this.game.input, J.glossary);
    else this.body.innerHTML = this.renderList(this.items());
    this.body.querySelectorAll('[data-index]').forEach((b) => b.addEventListener('click', () => {
      this.index = Number(b.dataset.index);
      this.render();
    }));
    this.body.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => this.act(b.dataset.act)));
  }

  renderList(list) {
    if (!list.length) return `<p class="jr-empty">${esc(J.emptyStorage)}</p>`;
    this.index = Math.min(this.index, list.length - 1);
    const rows = list.map((m, i) => {
      const s = roster.species(m.speciesId);
      const hp = roster.stats(m).hp;
      return `<button class="jr-row ${i === this.index ? 'sel' : ''}" data-index="${i}">
        <span class="jr-glyph t-${s.type}">${icon(s.type)}</span><b>${esc(s.name)}</b><i>Lv ${m.level}</i>
        <span class="jr-bar hp"><span style="width:${pct(m.hp, hp)}%"></span></span>
      </button>`;
    }).join('');
    return `<div class="jr-split"><div class="jr-list">${rows}</div><div class="jr-detail">${this.renderCard(list[this.index])}</div></div>`;
  }

  renderCard(m) {
    const s = roster.species(m.speciesId);
    const st = roster.stats(m);
    const lo = roster.xpForLevel(m.level);
    const hi = roster.xpForLevel(m.level + 1);
    const t = m.tallies;
    const moves = m.moves.map((id) => {
      const mv = roster.move(id);
      return `<li class="t-${mv.type}">${icon(mv.type)}<b>${esc(mv.name)}</b><span>${esc(mv.type)} &middot; ${mv.power}</span></li>`;
    }).join('');
    const surge = s.surge ? roster.move(s.surge) : null;
    const actions = this.tab === 'party'
      ? `<button class="jr-btn" data-act="lead" ${this.index === 0 ? 'disabled' : ''}>${esc(J.lead)} <kbd>Enter</kbd></button>
         <button class="jr-btn" data-act="toStorage" ${this.game.party.length > 1 ? '' : 'disabled'}>${esc(J.toStorage)}</button>`
      : `<button class="jr-btn" data-act="toParty">${esc(this.game.party.length >= progression.partySize
        ? fill(J.swap, { name: roster.species(this.game.party[this.game.party.length - 1].speciesId).name })
        : J.toParty)} <kbd>Enter</kbd></button>`;
    return `
      <div class="jr-card">
        <div class="jr-card-head t-${s.type}">
          <span class="jr-seal">${icon(s.type)}</span>
          <div><h3>${esc(s.name)}</h3><span class="jr-type">${esc(s.type)} &middot; Lv ${m.level}</span></div>
        </div>
        <div class="jr-bars">
          <label>HP <span>${m.hp} / ${st.hp}</span></label><span class="jr-bar hp"><span style="width:${pct(m.hp, st.hp)}%"></span></span>
          <label>XP <span>${m.xp - lo} / ${hi - lo}</span></label><span class="jr-bar xp"><span style="width:${pct(m.xp - lo, hi - lo)}%"></span></span>
          <label>Bond <span>${m.bond} / ${rules.bond.max}</span></label><span class="jr-bar bond"><span style="width:${pct(m.bond, rules.bond.max)}%"></span></span>
        </div>
        <div class="jr-stats"><span>ATK <b>${st.atk}</b></span><span>DEF <b>${st.def}</b></span><span>SPD <b>${st.spd}</b></span>
          <span>Wins <b>${t.wins}</b></span><span>Perfects <b>${t.perfects}</b></span></div>
        <ul class="jr-moves">${moves}</ul>
        ${surge ? `<p class="jr-surge">Surge at full Bond: <b>${esc(surge.name)}</b></p>` : ''}
        ${this.renderEvolution(m, s)}
        <div class="jr-actions">${actions}</div>
      </div>`;
  }

  renderEvolution(m, s) {
    const evo = roster.evolutionProgress(m);
    if (!evo) return `<section class="jr-evo"><p class="jr-note">${esc(fill(J.noEvolution, { name: s.name }))}</p></section>`;
    const branches = evo.branches.map((b) => {
      let text;
      let width;
      if (b.stat === 'typeShare') {
        text = `${Math.round(b.value * 100)}% of ${b.uses} moves (needs ${Math.round(b.target * 100)}% of at least ${b.minUses})`;
        width = b.uses < b.minUses ? (b.uses / b.minUses) * 50 : Math.min(100, (b.value / b.target) * 100);
      } else if (b.stat === 'neverFainted') {
        text = b.met ? 'Has never fainted' : `Has fainted ${b.value} time${b.value === 1 ? '' : 's'}`;
        width = b.met ? 100 : 0;
      } else {
        text = `${b.value} / ${b.target}`;
        width = Math.min(100, (b.value / b.target) * 100);
      }
      return `<div class="jr-branch ${b.met ? 'met' : ''}">
        <div class="jr-branch-head"><b>${esc(b.name)}</b><span>${esc(b.label)}</span></div>
        <span class="jr-bar path"><span style="width:${width.toFixed(0)}%"></span></span>
        <small>${esc(text)}</small>
      </div>`;
    }).join('');
    const head = m.level >= evo.level ? fill(J.ready, { level: evo.level }) : fill(J.evolvesAt, { level: evo.level });
    return `<section class="jr-evo"><h4>${esc(head)}</h4>${branches}<p class="jr-note">${esc(J.note)}</p></section>`;
  }

  renderLog() {
    const ids = Object.keys(roster.designs);
    const { seen, caught } = this.game;
    const cards = ids.map((id) => {
      const s = roster.species(id);
      const known = seen.has(id) || caught.has(id);
      return `<div class="jr-entry ${known ? `t-${s.type}` : 'unknown'} ${caught.has(id) ? 'caught' : ''}">
        <span class="jr-seal">${known ? icon(s.type) : '?'}</span>
        <b>${known ? esc(s.name) : '???'}</b>
        <small>${caught.has(id) ? 'Bonded' : known ? 'Seen' : 'Unknown'}</small>
      </div>`;
    }).join('');
    return `<p class="jr-count">Seen ${ids.filter((id) => seen.has(id) || caught.has(id)).length} &middot; Bonded ${ids.filter((id) => caught.has(id)).length} of ${ids.length}</p>
      <div class="jr-grid">${cards}</div>`;
  }
}
