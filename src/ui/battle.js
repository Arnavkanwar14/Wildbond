// The battle interface, in the Seal Card language of base.css: HP and Bond as arcs around each
// creature's type seal, the foe's intent, a radial move ring around the Seal Card, the timing ring
// over its target, floating damage and the result banner. It decides nothing - the battle
// controller feeds it views and awaits the player's choices.
import { stage, rules } from '../battle/data.js';
import { keyFor } from './battleHelp.js';

const T = stage.text;
const DIRECTIONS = ['menuUp', 'menuRight', 'menuDown', 'menuLeft'];
const ICON = {
  fire: 'M12 3c1 4-3.5 6-3.5 10a3.5 3.5 0 0 0 7 0c0-1-.5-2-1-3 2 1 3.5 3.3 3.5 6A6 6 0 0 1 6 16c0-5.5 6-8 6-13z',
  water: 'M12 3c3.5 5 6 8.2 6 11.4a6 6 0 0 1-12 0C6 11.2 8.5 8 12 3z',
  grass: 'M5 19C5 10.5 11 5.5 19.5 4.5 18.5 13 13.5 19 5 19zm0 0 8.5-8.5',
  wind: 'M3 9h11a3 3 0 1 0-3-3M3 14h14.5a3 3 0 1 1-3 3M3 19h7',
  earth: 'M2.5 19.5 9 7.5l4 6 3-4 5.5 10z',
  origin: 'M12 3l2.3 6.4H21l-5.4 4 2.1 6.6L12 16l-5.7 4 2.1-6.6-5.4-4h6.7z',
  void: 'M15 3.5a8.5 8.5 0 1 0 5.8 14.7A7 7 0 0 1 15 3.5z',
  neutral: 'M12 4.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15z',
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const icon = (type) => `<svg viewBox="0 0 24 24" class="bt-icon"><path d="${ICON[type] || ICON.neutral}"/></svg>`;

function effectiveness(multiplier) {
  if (multiplier > 1) return `<em class="strong">Strong x${multiplier}</em>`;
  if (multiplier < 1) return `<em class="weak">Weak x${multiplier}</em>`;
  return '';
}

/** Power per hit, x hits for a chain; support moves have none. */
const power = (m) => (m.power ? `${m.power}${m.hits > 1 ? `x${m.hits}` : ''}` : T.supportTag);
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
/** A move's Focus cost as pips. */
const cost = (m) => (m.cost ? ` <u>${'&#9670;'.repeat(m.cost)}</u>` : '');

function sector(i) {
  const c = 170;
  const r0 = 68;
  const r1 = 154;
  const half = (41 * Math.PI) / 180;
  const mid = -Math.PI / 2 + (i * Math.PI) / 2;
  const pt = (r, a) => `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`;
  return `<path class="bt-seg" data-slot="${i}" d="M${pt(r1, mid - half)} A${r1} ${r1} 0 0 1 ${pt(r1, mid + half)} L${pt(r0, mid + half)} A${r0} ${r0} 0 0 0 ${pt(r0, mid - half)} Z"/>`;
}

const plate = (side) => `
  <div class="bt-plate bt-${side}">
    <svg class="bt-gauge" viewBox="0 0 80 80">
      <circle class="track" cx="40" cy="40" r="34"/>
      <circle class="hp" cx="40" cy="40" r="34" pathLength="100"/>
      <circle class="track bond-track" cx="40" cy="40" r="26"/>
      <circle class="bond" cx="40" cy="40" r="26" pathLength="100"/>
      <foreignObject x="26" y="26" width="28" height="28"><div class="bt-glyph"></div></foreignObject>
    </svg>
    <div class="bt-info">
      <div class="bt-name"><b></b><span class="bt-level"></span></div>
      <div class="bt-sub"><span class="bt-type"></span><span class="bt-status"></span></div>
      <div class="bt-hpnum"></div>
      <div class="bt-meters"><span class="bt-focus" title="Focus"></span>${side === 'foe' ? '<span class="bt-break" title="Break"><i></i></span>' : ''}</div>
      ${side === 'foe' ? '<div class="bt-intent" hidden></div>' : ''}
    </div>
  </div>`;

export class BattleUI {
  constructor(root, sfx) {
    this.sfx = sfx;
    this.el = document.createElement('div');
    this.el.className = 'battle off';
    this.el.hidden = true;
    this.el.innerHTML = `
      ${plate('ally')}${plate('foe')}
      <div class="bt-message"></div>
      <div class="bt-menu closed">
        <div class="bt-side">
          <div class="bt-detail"></div>
          <div class="bt-aux">
            <button class="bt-btn bt-basic"></button>
            <button class="bt-btn bt-surge" disabled></button>
            <button class="bt-btn bt-switch"></button>
            <button class="bt-btn bt-flee"></button>
          </div>
        </div>
        <div class="bt-wheel">
          <svg viewBox="0 0 340 340"><circle class="bt-halo" cx="170" cy="170" r="163"/>${[0, 1, 2, 3].map(sector).join('')}</svg>
          ${[0, 1, 2, 3].map((i) => `<div class="bt-label s${i}"></div>`).join('')}
          <button class="bt-seal"></button>
        </div>
      </div>
      <div class="bt-party" hidden><h3></h3><div class="bt-party-list"></div><p class="bt-party-hint"></p></div>
      <div class="bt-ring" hidden>
        <svg viewBox="-130 -130 260 260"><circle class="band"/><circle class="perfect"/><circle class="target"/><circle class="closer"/></svg>
        <div class="bt-ring-hint"></div>
      </div>
      <div class="bt-banner" hidden><h2></h2><p></p><small>Enter</small></div>`;
    root.appendChild(this.el);

    const $ = (s) => this.el.querySelector(s);
    this.plates = {};
    for (const side of ['ally', 'foe']) {
      const p = $(`.bt-${side}`);
      this.plates[side] = {
        root: p, gauge: p.querySelector('.bt-gauge'), glyph: p.querySelector('.bt-glyph'), hp: p.querySelector('.hp'),
        bond: p.querySelector('.bond'), name: p.querySelector('.bt-name b'), level: p.querySelector('.bt-level'),
        type: p.querySelector('.bt-type'), status: p.querySelector('.bt-status'), hpnum: p.querySelector('.bt-hpnum'),
        intent: p.querySelector('.bt-intent'), focus: p.querySelector('.bt-focus'), brk: p.querySelector('.bt-break'),
      };
    }
    this.messageEl = $('.bt-message');
    this.menu = $('.bt-menu');
    this.detail = $('.bt-detail');
    this.segments = [...this.el.querySelectorAll('.bt-seg')];
    this.labels = [...this.el.querySelectorAll('.bt-label')];
    this.halo = $('.bt-halo');
    this.sealBtn = $('.bt-seal');
    this.surgeBtn = $('.bt-surge');
    this.basicBtn = $('.bt-basic');
    this.switchBtn = $('.bt-switch');
    this.fleeBtn = $('.bt-flee');
    this.partyEl = $('.bt-party');
    this.ringEl = $('.bt-ring');
    this.ringCloser = $('.bt-ring .closer');
    this.bannerEl = $('.bt-banner');

    const R = stage.ring;
    const ring = rules.ring;
    const radiusAt = (ms) => R.targetPx + (R.outerPx - R.targetPx) * (1 - ms / ring.impactMs);
    this.radiusAt = radiusAt;
    const band = (el, [a, b]) => {
      el.setAttribute('r', ((radiusAt(a) + radiusAt(b)) / 2).toFixed(1));
      el.setAttribute('stroke-width', (radiusAt(a) - radiusAt(b)).toFixed(1));
    };
    this.drawBands = (r) => { band($('.bt-ring .band'), r.resonant); band($('.bt-ring .perfect'), r.perfect); };
    this.drawBands(ring);
    this.input = null;   // set by the battle controller, for key names
    this.help = null;
    $('.bt-ring .target').setAttribute('r', R.targetPx);

    this.selected = 0;
    this.chooseResolve = null;
    this.partyResolve = null;

    this.segments.forEach((seg, i) => {
      seg.addEventListener('pointerenter', () => { if (this.chooseResolve && !this.partyResolve) this.select(i); });
      seg.addEventListener('click', () => { if (!this.partyResolve) this.commitMove(i); });
    });
    this.sealBtn.addEventListener('click', () => this.commitSeal());
    this.surgeBtn.addEventListener('click', () => this.commitSurge());
    this.basicBtn.addEventListener('click', () => this.commitBasic());
    this.switchBtn.addEventListener('click', () => this.openSwitch());
    this.fleeBtn.addEventListener('click', () => this.commitFlee());
    this.bannerEl.addEventListener('click', () => this.onBannerClick?.());
  }

  show(ally, foe) {
    this.el.hidden = false;
    this.setPlate('ally', ally);
    this.setPlate('foe', foe);
    this.setIntent(null);
    this.messageEl.textContent = '';
    setTimeout(() => this.el.classList.remove('off'), 30);
  }

  hide() {
    this.el.classList.add('off');
    this.menu.classList.add('closed');
    this.ringEl.hidden = true;
    this.partyEl.hidden = true;
    this.bannerEl.hidden = true;
    this.chooseResolve = null;
    this.partyResolve = null;
    this.help?.clear();
    setTimeout(() => { if (this.el.classList.contains('off')) this.el.hidden = true; }, 450);
  }

  refresh(battle) {
    this.setPlate('ally', battle.view('ally'));
    this.setPlate('foe', battle.view('foe'));
  }

  setPlate(side, v) {
    const p = this.plates[side];
    p.name.textContent = v.name;
    p.level.textContent = `Lv ${v.level}`;
    p.type.textContent = v.type;
    p.type.className = `bt-type t-${v.type}`;
    p.status.textContent = v.status ? rules.statuses[v.status].name : '';
    p.gauge.setAttribute('class', `bt-gauge t-${v.type}`);
    if (p.glyph.dataset.type !== v.type) {
      p.glyph.innerHTML = icon(v.type);
      p.glyph.dataset.type = v.type;
    }
    const hp = v.maxHp ? v.hp / v.maxHp : 0;
    p.hp.style.strokeDashoffset = String(100 - hp * 100);
    p.hp.classList.toggle('mid', hp <= 0.5 && hp > 0.2);
    p.hp.classList.toggle('low', hp <= 0.2);
    p.hpnum.textContent = `${v.hp} / ${v.maxHp}`;
    const bond = Math.min(1, v.bond / v.bondMax);
    p.bond.style.strokeDashoffset = String(100 - bond * 100);
    p.bond.classList.toggle('ready', bond >= 1);
    // Focus as pips; the foe's Break bar fills toward Broken.
    if (v.focusMax) p.focus.innerHTML = Array.from({ length: v.focusMax }, (_, i) => `<i class="${i < v.focus ? 'on' : ''}"></i>`).join('');
    if (p.brk) {
      p.brk.classList.toggle('broken', Boolean(v.broken));
      p.brk.firstChild.style.width = `${(v.broken ? 100 : (100 * (v.breakBar || 0)) / (v.breakMax || 100)).toFixed(0)}%`;
    }
  }

  /** The type of the foe's next move, shown before the player commits. */
  setIntent(intent) {
    const chip = this.plates.foe.intent;
    if (!intent) { chip.hidden = true; return; }
    chip.hidden = false;
    this.help?.trigger('intent');
    chip.className = `bt-intent t-${intent.moveType}`;
    // How its ring will close, so a parry can be read: Quick, Heavy or a Feint; and how many hits.
    const how = [T.ringNames[intent.ring], intent.hits > 1 ? `x${intent.hits}` : '', !intent.power ? T.supportTag : ''].filter(Boolean).join(' ');
    chip.innerHTML = `${icon(intent.moveType)}<span>Next: ${esc(intent.moveType)}${how ? ` &middot; ${esc(how)}` : ''}</span>`;
  }

  message(text) {
    this.messageEl.textContent = text;
    this.messageEl.classList.remove('fresh');
    void this.messageEl.offsetWidth;
    this.messageEl.classList.add('fresh');
  }

  // --- choosing -------------------------------------------------------------------------------

  get busy() { return Boolean(this.chooseResolve || this.partyResolve); }

  choose(options, ally) {
    this.options = options;
    this.ally = ally;
    options.moves.forEach((m, i) => {
      this.segments[i].classList.remove('empty');
      this.segments[i].classList.toggle('dim', !m.affordable);
      this.labels[i].classList.toggle('dim', !m.affordable);
      this.labels[i].innerHTML = `<i>${i + 1}${cost(m)}</i><b>${esc(m.name)}</b><span class="t-${m.type}">${esc(m.type)} &middot; ${power(m)}</span>${effectiveness(m.multiplier)}`;
    });
    const basic = options.basic;
    this.basicBtn.innerHTML = `${esc(basic.name)} <span class="t-${basic.type}">${esc(basic.type)} &middot; ${basic.power}</span> <kbd>${esc(keyFor(this.input, 'basic'))}</kbd>`;
    for (let i = options.moves.length; i < 4; i += 1) {
      this.segments[i].classList.add('empty');
      this.labels[i].innerHTML = '';
    }

    const seal = options.seal;
    this.sealBtn.disabled = !seal || seal.cards <= 0;
    this.sealBtn.innerHTML = seal
      ? `<b>Seal</b><span>${seal.cards} card${seal.cards === 1 ? '' : 's'}</span><span class="chance">${Math.round(seal.chance * 100)}%</span><kbd>${esc(keyFor(this.input, 'seal'))}</kbd>`
      : '<b>Seal</b><span>Not here</span>';

    const surge = options.surge;
    this.surgeBtn.hidden = !surge;
    if (surge) {
      this.surgeBtn.disabled = !surge.ready;
      this.surgeBtn.classList.toggle('ready', surge.ready);
      this.surgeBtn.innerHTML = surge.ready
        ? `Surge: ${esc(surge.name)} <kbd>${esc(keyFor(this.input, 'surge'))}</kbd>`
        : `Surge <span class="pct">${Math.floor((ally.bond / ally.bondMax) * 100)}%</span>`;
    }
    this.halo.classList.toggle('ready', Boolean(surge && surge.ready));
    this.switchBtn.innerHTML = `Switch <kbd>${esc(keyFor(this.input, 'party'))}</kbd>`;
    this.fleeBtn.innerHTML = `Flee <kbd>${esc(keyFor(this.input, 'flee'))}</kbd>`;
    this.switchBtn.disabled = !options.switches.some((s) => s.available);
    this.fleeBtn.disabled = !options.flee;

    this.selected = Math.min(this.selected, options.moves.length - 1);
    this.select(this.selected, true);
    this.menu.classList.remove('closed');
    const h = this.help;
    if (h) {
      h.setLegend('menu');
      h.setOpen(true);
      h.trigger('menu');
      if (options.moves.some((m) => m.ring && m.ring !== 'normal')) h.trigger('menu:ring');
      if (options.moves.some((m) => m.hits > 1)) h.trigger('menu:chain');
      if (options.moves.some((m) => m.multiplier > 1)) h.trigger('menu:strong');
      if (surge) h.trigger('menu:surge');
      if (seal && seal.cards > 0) h.trigger('menu:seal');
    }
    return new Promise((resolve) => { this.chooseResolve = resolve; });
  }

  select(i, silent = false) {
    const m = this.options?.moves[i];
    if (m) this.basicBtn.classList.remove('sel');
    if (!m) return;
    if (i !== this.selected && !silent) this.sfx?.play('tick');
    this.selected = i;
    this.segments.forEach((s, k) => s.classList.toggle('sel', k === i));
    this.labels.forEach((s, k) => s.classList.toggle('sel', k === i));
    const effect = m.effect?.status ? `<small>May ${esc(rules.statuses[m.effect.status].name.toLowerCase())} (${Math.round(m.effect.chance * 100)}%)</small>` : '';
    const focus = [m.cost ? `Focus ${m.cost}` : 'Free', m.gain ? `+${m.gain} Focus` : '', m.hits > 1 ? `${m.hits} hits` : '', T.ringNames[m.ring]].filter(Boolean).join(' &middot; ');
    this.detail.innerHTML = `
      <div class="bt-detail-head"><b>${esc(m.name)}</b><span class="bt-chip t-${m.type}">${icon(m.type)}${esc(m.type)}</span></div>
      <div class="bt-detail-stats">${m.power ? `Power ${power(m)} &middot; ` : ''}Accuracy ${m.accuracy}%${m.priority > 0 ? ' &middot; Strikes first' : ''}</div>
      <div class="bt-detail-stats${m.affordable ? '' : ' short'}">${focus}${m.affordable ? '' : ` &middot; ${esc(T.noFocus)}`}</div>
      ${effectiveness(m.multiplier)}
      <p>${esc(m.desc)}</p>${effect}`;
  }

  commit(action) {
    if (!this.chooseResolve) return;
    const resolve = this.chooseResolve;
    this.chooseResolve = null;
    this.menu.classList.add('closed');
    this.help?.setOpen(false);
    this.sfx?.play('confirm');
    resolve(action);
  }

  commitMove(i) {
    const m = this.options?.moves[i];
    if (!m) return;
    if (!m.affordable) { this.sfx?.play('back'); this.message(T.noFocus); return; }
    this.commit({ kind: 'move', moveId: m.id });
  }

  commitBasic() { if (this.options?.basic) this.commit({ kind: 'move', moveId: this.options.basic.id }); }

  commitSeal() { if (this.options?.seal && this.options.seal.cards > 0) this.commit({ kind: 'seal' }); }
  commitSurge() { if (this.options?.surge?.ready) this.commit({ kind: 'surge' }); }
  commitFlee() { if (this.options?.flee) this.commit({ kind: 'flee' }); }

  async openSwitch() {
    if (!this.chooseResolve || !this.options.switches.some((s) => s.available)) return;
    this.menu.classList.add('dim');
    const index = await this.openParty(this.options.switches, true);
    this.menu.classList.remove('dim');
    if (index !== null) this.commit({ kind: 'switch', index });
  }

  /** The party list; resolves with a party index, or null when cancelled. */
  openParty(entries, cancellable) {
    this.partyEntries = entries;
    this.partyCancellable = cancellable;
    this.partyEl.querySelector('h3').textContent = cancellable ? 'Switch to' : T.replace;
    this.partyEl.querySelector('.bt-party-hint').textContent = cancellable ? 'Esc to go back' : '';
    const list = this.partyEl.querySelector('.bt-party-list');
    list.innerHTML = entries.map((m) => {
      const hp = m.maxHp ? m.hp / m.maxHp : 0;
      return `<button class="bt-member" data-index="${m.index}" ${m.available ? '' : 'disabled'}>
        <span class="t-${m.type}">${icon(m.type)}</span>
        <b>${esc(m.name)}</b><i>Lv ${m.level}</i>
        <span class="bt-bar"><span style="width:${(hp * 100).toFixed(0)}%"></span></span>
        <small>${m.hp} / ${m.maxHp}${m.status ? ` &middot; ${esc(rules.statuses[m.status].name)}` : ''}</small>
      </button>`;
    }).join('');
    list.querySelectorAll('.bt-member').forEach((b) => b.addEventListener('click', () => this.pickParty(Number(b.dataset.index))));
    this.partyCursor = entries.findIndex((m) => m.available);
    this.highlightParty();
    this.partyEl.hidden = false;
    return new Promise((resolve) => { this.partyResolve = resolve; });
  }

  highlightParty() {
    this.partyEl.querySelectorAll('.bt-member').forEach((b, k) => b.classList.toggle('sel', k === this.partyCursor));
  }

  pickParty(index) {
    const entry = this.partyEntries?.find((m) => m.index === index);
    if (!this.partyResolve || (index !== null && (!entry || !entry.available))) return;
    const resolve = this.partyResolve;
    this.partyResolve = null;
    this.partyEl.hidden = true;
    this.sfx?.play(index === null ? 'back' : 'confirm');
    resolve(index);
  }

  /**
   * Two earned paths: name each one with the condition that earned it, and resolve with the index
   * the player picked. Rides the party panel's cursor, click and key handling.
   */
  chooseEvolution(options) {
    this.partyEntries = options.map((o, i) => ({ ...o, index: i, available: true }));
    this.partyCancellable = false;
    this.partyEl.querySelector('h3').textContent = T.pathHeading;
    this.partyEl.querySelector('.bt-party-hint').textContent = '';
    const list = this.partyEl.querySelector('.bt-party-list');
    list.innerHTML = this.partyEntries.map((o) => `<button class="bt-member bt-path" data-index="${o.index}">
      <span class="t-${o.type}">${icon(o.type)}</span>
      <b>${esc(o.name)}</b><small>${esc(o.label)}</small>
    </button>`).join('');
    list.querySelectorAll('.bt-member').forEach((b) => b.addEventListener('click', () => this.pickParty(Number(b.dataset.index))));
    this.partyCursor = 0;
    this.highlightParty();
    this.partyEl.hidden = false;
    return new Promise((resolve) => { this.partyResolve = resolve; });
  }

  /**
   * Which move to forget for `ev.moveName` (a `choose-forget` request): the four known moves, then
   * "keep them" at the bottom. Resolves with the move index, or -1 to skip the new move.
   */
  chooseForget(ev) {
    const row = (o, i) => `<button class="bt-member bt-forget" data-index="${i}">
      <span class="t-${o.type}">${icon(o.type)}</span>
      <b>${esc(o.name)}</b><small>${esc(o.type)} &middot; ${o.power ? `${o.power}${o.hits > 1 ? `x${o.hits}` : ''}` : esc(T.supportTag)}${cost(o)}</small>
    </button>`;
    const keep = ev.options.length;
    this.partyEntries = [...ev.options.map((o) => ({ index: o.index, available: true })), { index: keep, available: true }];
    this.partyCancellable = false;
    this.partyEl.querySelector('h3').textContent = fill(T.forgetHeading, { move: ev.moveName });
    const m = ev.move;
    this.partyEl.querySelector('.bt-party-hint').textContent = T.forgetHint;
    const list = this.partyEl.querySelector('.bt-party-list');
    // The new move first, as a card (not a .bt-member, so the keyboard cursor skips it).
    list.innerHTML = `<div class="bt-newmove"><span class="t-${m.type}">${icon(m.type)}</span>
      <b>${esc(ev.moveName)}</b><small>${esc(m.type)} &middot; ${m.power ? `${m.power}${m.hits > 1 ? `x${m.hits}` : ''}` : esc(T.supportTag)}${cost(m)}</small>
      <em>${esc(m.desc ?? '')}</em></div>`
      + ev.options.map((o) => row(o, o.index)).join('')
      + `<button class="bt-member bt-forget keep" data-index="${keep}"><b>${esc(fill(T.forgetKeep, { move: ev.moveName }))}</b></button>`;
    list.querySelectorAll('.bt-member').forEach((b) => b.addEventListener('click', () => this.pickParty(Number(b.dataset.index))));
    this.partyCursor = 0;
    this.highlightParty();
    this.partyEl.hidden = false;
    return new Promise((resolve) => { this.partyResolve = (i) => resolve(i === keep ? -1 : i); });
  }

  chooseReplacement(options) {
    return this.openParty(options.map((o) => ({ ...o, available: true })), false);
  }

  /** Keyboard and gamepad, once per simulation step. Returns true when the UI used the input. */
  handleInput(input) {
    if (this.partyResolve) {
      const n = this.partyEntries.length;
      const step = (d) => {
        for (let k = 1; k <= n; k += 1) {
          const i = (this.partyCursor + d * k + n) % n;
          if (this.partyEntries[i].available) { this.partyCursor = i; break; }
        }
        this.highlightParty();
        this.sfx?.play('tick');
      };
      if (input.pressed('menuUp') || input.pressed('menuLeft')) step(-1);
      if (input.pressed('menuDown') || input.pressed('menuRight')) step(1);
      if (input.pressed('confirm') && this.partyCursor >= 0) this.pickParty(this.partyEntries[this.partyCursor].index);
      else if (input.pressed('cancel') && this.partyCancellable) this.pickParty(null);
      return true;
    }
    if (!this.chooseResolve) return false;
    DIRECTIONS.forEach((action, i) => { if (input.pressed(action)) this.select(i); });
    for (let i = 0; i < 4; i += 1) {
      if (input.pressed(`move${i + 1}`)) { this.commitMove(i); return true; }
    }
    if (input.pressed('confirm')) this.commitMove(this.selected);
    else if (input.pressed('basic')) this.commitBasic();
    else if (input.pressed('seal')) this.commitSeal();
    else if (input.pressed('surge')) this.commitSurge();
    else if (input.pressed('party')) this.openSwitch();
    else if (input.pressed('flee')) this.commitFlee();
    return true;
  }

  // --- timing ring, floaters, banner -----------------------------------------------------------

  /** `ring`: the windows to draw (the Timing assist may widen them). */
  showRing(role, ring = rules.ring) {
    this.drawBands(ring);
    this.ringEl.className = `bt-ring ${role}`;
    this.ringEl.querySelector('.bt-ring-hint').innerHTML = `${esc(T.ringHint[role])} <kbd>${esc(keyFor(this.input, 'resonate'))}</kbd>`;
    this.ringEl.hidden = false;
    this.help?.setOpen(false);
    this.help?.setLegend('ring');
    this.help?.trigger(`ring:${role}`);
  }

  /** A large hint under the ring (the first few Seal Cards). */
  bigRingHint(text) {
    const hint = this.ringEl.querySelector('.bt-ring-hint');
    hint.innerHTML = esc(text).replace('{key}', `<kbd>${esc(keyFor(this.input, 'resonate'))}</kbd>`);
    this.ringEl.classList.add('big-hint');
  }

  /** One count-in beat: the target circle pulses. */
  ringBeat() {
    this.ringEl.classList.remove('beat');
    void this.ringEl.offsetWidth;   // restart the animation
    this.ringEl.classList.add('beat');
  }

  drawRing(elapsedMs, pos) {
    const r = Math.max(stage.ring.insidePx, this.radiusAt(elapsedMs));
    this.ringCloser.setAttribute('r', r.toFixed(1));
    this.ringEl.style.transform = `translate(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px)`;
  }

  ringPressed(role, grade, pos) {
    this.ringEl.classList.add('pressed');
    if (grade === 'early') this.help?.trigger('grade:early');
    const text = T.grades[role][grade];
    // Below the target: the damage number rises from above it.
    if (text) this.popup({ x: pos.x, y: pos.y + stage.ring.outerPx * 0.9 }, text, `bt-grade ${grade}`);
  }

  hideRing() { this.ringEl.hidden = true; }

  popup(pos, html, className) {
    const el = document.createElement('div');
    el.className = className;
    el.innerHTML = html;
    el.style.left = `${pos.x.toFixed(0)}px`;
    el.style.top = `${pos.y.toFixed(0)}px`;
    el.addEventListener('animationend', () => el.remove());
    this.el.appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }

  floater(pos, amount, ev) {
    const kind = ev.role === 'strike' ? ev.grade : ev.role;
    const tag = ev.crit ? '<small>Critical</small>' : ev.parry ? `<small>${esc(T.grades.brace.perfect)}</small>` : ev.dodge ? `<small>${esc(T.grades.brace.resonant)}</small>` : '';
    this.popup({ x: pos.x, y: pos.y }, `${amount}${tag}`, `bt-float g-${kind}`);
  }

  banner(title, sub) {
    this.bannerEl.querySelector('h2').textContent = title;
    this.bannerEl.querySelector('p').textContent = sub;
    this.bannerEl.hidden = false;
  }

  hideBanner() { this.bannerEl.hidden = true; }
}
