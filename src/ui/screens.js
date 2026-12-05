// Screens (HANDOFF G2): the title over the valley, the pause menu with settings, the zone banner
// on entering an area, and the map. Settings persist in their own localStorage key, apart from
// the save, so starting a new game keeps them. Keyboard, mouse and gamepad all drive the menus
// through the Input actions (menuUp/menuDown/confirm/cancel).
import cfg from '../../data/settings.json';
import { keyFor, keyName } from './battleHelp.js';
import story from '../../data/story.json';
import { SPLAT } from '../world/heightfield.js';
import { listSaves, activeSlot, setActiveSlot, deleteSave, exportSave, importSave } from '../game/save.js';

const KEY = 'wildbond.settings';
const T = story.screens;
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const playTime = (s) => { const m = Math.round((s || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };

export function loadSettings() {
  try { return { ...cfg.defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...cfg.defaults }; }
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked */ } }

/** A vertical list of choices, moved with menuUp/menuDown, picked with confirm or a click. */
class Menu {
  constructor(el, items, onPick) {
    this.el = el;
    this.onPick = onPick;
    this.set(items);
  }

  set(items) {
    this.items = items.filter((i) => !i.hidden);
    this.index = 0;
    this.el.innerHTML = '';
    this.buttons = this.items.map((item, i) => {
      const b = document.createElement('button');
      b.className = 'sc-item';
      b.textContent = item.label;
      b.addEventListener('click', () => { this.index = i; this.pick(); });
      b.addEventListener('pointerenter', () => { this.index = i; this.paint(); });
      this.el.appendChild(b);
      return b;
    });
    this.paint();
  }

  paint() { this.buttons.forEach((b, i) => b.classList.toggle('on', i === this.index)); }
  pick() { this.onPick(this.items[this.index].id); }

  handleInput(input) {
    const n = this.items.length;
    if (input.pressed('menuUp')) { this.index = (this.index + n - 1) % n; this.paint(); }
    if (input.pressed('menuDown')) { this.index = (this.index + 1) % n; this.paint(); }
    if (input.pressed('confirm') || input.pressed('interact')) this.pick();
  }
}

export class Screens {
  constructor(ui, game) {
    this.game = game;
    this.settings = loadSettings();
    this.mode = null;   // 'title' | 'pause' | 'settings' | 'map' | null

    this.el = document.createElement('div');
    this.el.className = 'screens';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="sc-title"><svg class="sc-seal" viewBox="0 0 132 132" aria-hidden="true"><circle cx="66" cy="66" r="60"/><circle cx="66" cy="66" r="48" stroke-dasharray="3 7"/><circle cx="66" cy="66" r="22"/></svg>
        <h1>WILDBOND</h1><p>${T.tagline}</p></div>
      <div class="sc-panel"><h2></h2><div class="sc-settings"></div><div class="sc-menu"></div><p class="sc-hint"></p></div>
      <div class="sc-map"><canvas width="${cfg.map.size}" height="${cfg.map.size}"></canvas><p class="sc-hint">${T.mapHint}</p></div>`;
    ui.appendChild(this.el);
    this.titleEl = this.el.querySelector('.sc-title');
    this.panel = this.el.querySelector('.sc-panel');
    this.heading = this.panel.querySelector('h2');
    this.hint = this.panel.querySelector('.sc-hint');
    this.settingsEl = this.panel.querySelector('.sc-settings');
    this.mapEl = this.el.querySelector('.sc-map');
    this.canvas = this.mapEl.querySelector('canvas');
    this.menu = new Menu(this.panel.querySelector('.sc-menu'), [], (id) => this.pick(id));

    this.banner = document.createElement('div');
    this.banner.className = 'zone-banner';
    this.banner.hidden = true;
    ui.appendChild(this.banner);
    this.zone = undefined;
    this.bannerTimer = 0;
    this.apply();
  }

  get active() { return this.mode !== null; }

  show(mode) {
    // Closing gives back the pointer lock the game had before (a turn battle keeps the mouse free).
    if (mode && !this.mode) this.lockBefore = this.game.input.pointerLock;
    this.mode = mode;
    this.el.hidden = !mode;
    this.el.dataset.mode = mode ?? '';
    this.game.input.pointerLock = mode ? false : (this.lockBefore ?? true);
    if (mode) { document.exitPointerLock?.(); this.hideBanner(); }
  }

  /** Drops the zone banner (its timer only runs in free play, so it would stick on screen). */
  hideBanner() {
    this.bannerTimer = 0;
    this.banner.hidden = true;
  }

  // --- title -------------------------------------------------------------------------------

  /** Shows the title; resolves with 'continue' or 'new' once the player starts. */
  title(hasSave) {
    this.showTitle(hasSave);
    return new Promise((resolve) => { this.resolveTitle = resolve; });
  }

  /** Draws the title menu (also when coming back from its settings) without a new promise. */
  showTitle(hasSave) {
    this.show('title');
    this.heading.textContent = '';
    this.hint.textContent = T.titleHint;
    this.settingsEl.hidden = true;
    const any = listSaves().some((s) => s.status !== 'empty');
    this.menu.set([
      { id: 'continue', label: T.continue, hidden: !hasSave },
      { id: 'load', label: T.loadGame, hidden: !any },
      { id: 'new', label: any ? T.newGame : T.begin },
      { id: 'settings', label: T.settings },
    ]);
  }

  // --- save slots ----------------------------------------------------------------------------

  /** One line per slot: who leads, where, how long, when. */
  slotLabel(slot, save, status) {
    if (!save) return `${slot} · ${{ damaged: T.slotDamaged, newer: T.slotNewer }[status] ?? T.slotEmpty}`;
    const first = save.party[0];
    const lead = save.summary?.lead ?? (first ? { name: this.game.roster.species(first.speciesId)?.name, level: first.level } : null);
    const when = new Date(save.savedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return [slot, lead ? `${lead.name} Lv ${lead.level}` : T.slotNoParty, save.summary?.zone, playTime(save.playSeconds), when, status === 'restored' && T.slotRestored].filter(Boolean).join(' · ');
  }

  /** The slot list, for loading (kind 'load') or for starting a new game in (kind 'new'). */
  openSlots(kind, hint = T.slotsHint) {
    this.slotKind = kind;
    this.show('slots');
    this.heading.textContent = kind === 'new' ? T.newGame : T.loadGame;
    this.hint.textContent = hint;
    this.settingsEl.hidden = true;
    this.saves = listSaves();
    this.menu.set([...this.saves.map(({ slot, save, status }) => ({ id: `slot${slot}`, label: this.slotLabel(slot, save, status) })), { id: 'back', label: T.back }]);
  }

  /** What can be done with one slot (or a confirmation). */
  openSlot(n, items, hint = '') {
    this.slot = n;
    this.show('slot');
    this.heading.textContent = fill(T.slotHeading, { n });
    this.hint.textContent = hint;
    this.menu.set([...items, { id: 'slots', label: T.back }]);
  }

  /** Plays slot n: a fresh start (its save erased) or its save. The page reloads into it. */
  startSlot(n, fresh) {
    if (fresh) deleteSave(n);
    setActiveSlot(n);
    try { sessionStorage.setItem('wildbond.skipTitle', '1'); } catch { /* storage blocked */ }
    window.location.reload();
  }

  async pickSlot(id) {
    const n = this.slot;
    if (id === 'slots') { this.openSlots(this.slotKind); return; }
    if (id === 'load') { this.startSlot(n, false); return; }
    if (id === 'erase') { this.startSlot(n, true); return; }
    if (id === 'export') { const file = exportSave(n); this.hint.textContent = file ? fill(T.exported, { file }) : ''; return; }
    if (id === 'delete') { this.openSlot(n, [{ id: 'deleteYes', label: fill(T.deleteConfirm, { n }) }], T.deleteWarning); return; }
    if (id === 'deleteYes') {
      deleteSave(n);
      if (n === activeSlot()) this.game.hasSave = false;
      if (listSaves().some((s) => s.status !== 'empty')) this.openSlots('load', fill(T.deleted, { n }));
      else this.showTitle(this.game.hasSave);
      return;
    }
    if (id === 'import') {
      const ok = await importSave(n);
      if (ok) this.openSlots('load', fill(T.imported, { n }));
      else if (ok === 'newer') this.hint.textContent = T.importNewer;
      else if (ok === false) this.hint.textContent = T.importBad;
    }
  }

  // --- waystone travel -----------------------------------------------------------------------

  /** Lists the other attuned waystones; resolves with the chosen id, or null to stay. */
  travel(heading, places) {
    this.show('travel');
    this.heading.textContent = heading;
    this.hint.textContent = story.waystones.hint;
    this.settingsEl.hidden = true;
    this.menu.set([...places.map((p) => ({ id: p.id, label: p.name })), { id: 'stay', label: story.waystones.stay }]);
    return new Promise((resolve) => { this.resolveTravel = resolve; });
  }

  // --- pause / settings ----------------------------------------------------------------------

  /**
   * The pause menu. In a battle or the live fight (game.modes.name) the fight stands still behind it
   * (main.js stops calling the mode's update), and it offers only what cannot break the fight:
   * no journal, no save and no save-and-quit mid-fight (save-systems playbook: safe boundaries).
   */
  pause() {
    const fight = ['battle', 'live'].includes(this.game.modes?.name);
    this.show('pause');
    this.heading.textContent = T.paused;
    this.hint.textContent = fight ? T.pauseHintFight : T.pauseHint;
    this.settingsEl.hidden = true;
    this.menu.set([
      { id: 'resume', label: T.resume },
      { id: 'journal', label: T.journal, hidden: fight || !this.game.party.length },
      { id: 'map', label: T.map },
      { id: 'settings', label: T.settings },
      { id: 'save', label: T.save, hidden: fight || !this.game.party.length },
      { id: 'quit', label: T.toTitle, hidden: fight },
    ]);
  }

  openSettings(from) {
    this.back = from;
    this.show('settings');
    this.heading.textContent = T.settings;
    this.hint.textContent = T.settingsHint;
    this.settingsEl.hidden = false;
    this.renderSettings();
    this.menu.set([{ id: 'back', label: T.back }]);
  }

  renderSettings() {
    const s = this.settings;
    this.settingsEl.innerHTML = '';
    for (const row of cfg.rows) {
      const label = document.createElement('label');
      label.className = 'sc-row';
      const name = document.createElement('span');
      name.textContent = row.label;
      let control;
      if (row.type === 'range') {
        control = document.createElement('input');
        Object.assign(control, { type: 'range', min: row.min, max: row.max, step: row.step, value: s[row.key] });
        control.addEventListener('input', () => { s[row.key] = Number(control.value); this.apply(); });
      } else if (row.type === 'key') {
        // Click, then press the new key; Esc keeps the old one.
        control = document.createElement('button');
        control.className = 'sc-key';
        control.textContent = keyFor({ bindings: this.game.input.bindings }, row.key);   // keyboard rows: always the key
        control.addEventListener('click', (e) => {
          e.preventDefault();
          control.textContent = cfg.keyPrompt;
          const grab = (k) => {
            k.preventDefault();
            k.stopPropagation();
            window.removeEventListener('keydown', grab, true);
            // A key another action in the same group already uses is refused, with why (settings.json keyGroups).
            const clash = k.code !== 'Escape' && (cfg.keyGroups ?? []).filter((g) => g.includes(row.key)).flat()
              .find((a) => a !== row.key && this.game.input.bindings[a]?.includes(k.code));
            if (clash) this.hint.textContent = fill(cfg.keyConflict, { key: keyName(k.code), action: clash });
            else if (k.code !== 'Escape') s.remap = { ...s.remap, [row.key]: k.code };
            this.apply();
            control.textContent = keyFor({ bindings: this.game.input.bindings }, row.key);   // keyboard rows: always the key
          };
          window.addEventListener('keydown', grab, true);
        });
      } else if (row.type === 'reset') {
        // Every remapped key back to data/controls.json, and the key rows redrawn.
        control = document.createElement('button');
        control.className = 'sc-key';
        control.textContent = cfg.resetButton;
        control.addEventListener('click', (e) => {
          e.preventDefault();
          s.remap = {};
          this.apply();
          this.renderSettings();
          this.hint.textContent = cfg.keysReset;
        });
      } else if (row.type === 'select') {
        // options apply on the next start (a graphics tier is built into the world at boot)
        control = document.createElement('select');
        for (const o of row.options) control.add(new Option(o.label, o.value, false, o.value === s[row.key]));
        control.addEventListener('change', () => { s[row.key] = control.value; this.apply(); this.hint.textContent = row.hint || ''; });
      } else {
        control = document.createElement('input');
        control.type = 'checkbox';
        control.checked = !!s[row.key];
        control.addEventListener('change', () => { s[row.key] = control.checked; this.apply(); });
      }
      label.append(name, control);
      this.settingsEl.appendChild(label);
    }
  }

  /** Pushes the settings into the game and stores them. */
  apply() {
    const s = this.settings;
    const g = this.game;
    g.sfx.setVolumes({ master: s.master, effects: s.sfx, music: s.music, ambience: s.ambience });
    g.settings = s;
    g.input.remap(s.remap);
    g.input.lookScale = s.lookSensitivity ?? 1;
    g.input.invertY = !!s.invertY;
    g.player.cam.autoFollow = s.cameraFollow !== false;
    document.documentElement.style.setProperty('--ui-scale', String(s.textScale ?? 1));
    g.battle?.ui.el.classList.toggle('hc-rings', !!s.highContrastRings);
    const r = g.gfx.renderer;
    const ratio = Math.min(window.devicePixelRatio, g.renderCfg.pixelRatioMax) * s.resolution;
    if (Math.abs(r.getPixelRatio() - ratio) > 0.01) { r.setPixelRatio(ratio); r.setSize(window.innerWidth, window.innerHeight); window.dispatchEvent(new Event('resize')); }
    g.errands?.refresh();
    saveSettings(s);
  }

  pick(id) {
    const g = this.game;
    if (this.mode === 'travel') {
      this.show(null);
      this.resolveTravel?.(id === 'stay' ? null : id);
      return;
    }
    if (this.mode === 'slots') {
      if (id === 'back') { this.showTitle(g.hasSave); return; }
      const n = Number(id.slice(4));
      const { save, status } = this.saves.find((s) => s.slot === n);
      // A damaged or newer save is not empty: never overwrite it without asking (save-systems playbook).
      const unreadable = { damaged: T.slotDamagedHint, newer: T.slotNewerHint }[status];
      if (this.slotKind === 'new') {
        if (status === 'empty') this.startSlot(n, true);
        else this.openSlot(n, [{ id: 'erase', label: fill(T.eraseConfirm, { n }) }], unreadable ?? T.newGameWarning);
      } else if (unreadable) {
        this.openSlot(n, [{ id: 'import', label: T.slotImportOver }, { id: 'delete', label: T.slotDelete }], unreadable);
      } else if (save) {
        this.openSlot(n, [{ id: 'load', label: T.slotLoad }, { id: 'export', label: T.slotExport }, { id: 'import', label: T.slotImportOver }, { id: 'delete', label: T.slotDelete }]);
      } else {
        this.openSlot(n, [{ id: 'import', label: T.slotImport }], T.slotEmptyHint);
      }
      return;
    }
    if (this.mode === 'slot') { this.pickSlot(id); return; }
    if (this.mode === 'title') {
      if (id === 'settings') { this.openSettings('title'); return; }
      if (id === 'load') { this.openSlots('load'); return; }
      if (id === 'new' && listSaves().some((s) => s.status !== 'empty')) { this.openSlots('new'); return; }
      this.show(null);
      this.resolveTitle?.(id);
      return;
    }
    if (id === 'back') { if (this.back === 'title') this.showTitle(g.hasSave); else this.pause(); return; }
    if (id === 'resume') this.show(null);
    else if (id === 'journal') { this.show(null); g.journal.open(); }
    else if (id === 'map') this.openMap();
    else if (id === 'settings') this.openSettings('pause');
    else if (id === 'save') { if (g.save()) g.notify(fill(T.savedSlot, { n: activeSlot() }), 2); this.show(null); }
    else if (id === 'quit') { g.save(); window.location.reload(); }
  }

  // --- map -----------------------------------------------------------------------------------

  openMap() {
    this.show('map');
    this.drawMap();
  }

  drawMap() {
    const f = this.game.field;
    const n = cfg.map.size;
    const ctx = this.canvas.getContext('2d');
    if (!this.mapBase) {
      const img = ctx.createImageData(n, n);
      const colours = cfg.map.splat;
      for (let py = 0; py < n; py += 1) {
        for (let px = 0; px < n; px += 1) {
          const x = (px / n) * f.size - f.half;
          const z = (py / n) * f.size - f.half;
          const sp = f.splatAt(x, z);
          let rgb = [0, 0, 0];
          for (const k of SPLAT) { const c = colours[k]; rgb = rgb.map((v, i) => v + c[i] * sp[k]); }
          // Hill shading from the height gradient, lit from the north-west.
          const e = f.size / n;
          const shade = 1 + (f.heightAt(x - e, z - e) - f.heightAt(x + e, z + e)) * cfg.map.relief;
          const h = f.heightAt(x, z);
          const water = f.riverMask && f.splatAt(x, z).sand > 0.6 && h < 8 ? 1 : 0;
          const k = (py * n + px) * 4;
          const c = water ? cfg.map.water : rgb.map((v) => v * Math.max(0.55, Math.min(1.35, shade)));
          img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
        }
      }
      // Drawn once with the terrain: the river and roads as clean strokes, and every fixed name.
      const base = document.createElement('canvas');
      base.width = n; base.height = n;
      const b = base.getContext('2d');
      b.putImageData(img, 0, 0);
      const pxPerM = n / f.size;
      const line = (points, width, colour) => {
        b.beginPath();
        points.forEach(([x, z], i) => { const [px, py] = this.mapPx(x, z); if (i) b.lineTo(px, py); else b.moveTo(px, py); });
        b.lineWidth = width; b.strokeStyle = colour; b.lineCap = 'round'; b.lineJoin = 'round'; b.stroke();
      };
      const M = cfg.map;
      line(f.cfg.river.points, f.cfg.river.halfWidth * 2 * pxPerM, `rgb(${M.water.join(',')})`);
      for (const road of f.cfg.roads) line(road.points, road.halfWidth * 2 * pxPerM + M.roadEdge * 2, M.roadEdgeColor);
      for (const road of f.cfg.roads) line(road.points, road.halfWidth * 2 * pxPerM, M.roadColor);
      b.textAlign = 'center';
      const label = (text, x, z, font, colour, dy = 0) => {
        const [px, py] = this.mapPx(x, z);
        b.font = font; b.lineWidth = 3; b.strokeStyle = 'rgba(0,0,0,.7)';
        b.strokeText(text, px, py + dy); b.fillStyle = colour; b.fillText(text, px, py + dy);
      };
      for (const zn of f.cfg.zones) label(zn.name, ...zn.centre, `600 ${zn.id === M.village ? M.villageFont : M.font}px Marcellus, serif`, zn.id === M.village ? M.villageColor : M.labelColor);
      const small = `600 ${M.landmarkFont}px Marcellus, serif`;
      for (const l of M.landmarks) label(l.name, ...l.at, small, M.landmarkColor);
      for (const gt of f.cfg.gates) label(gt.name, ...gt.position, small, M.landmarkColor, M.markLabel);
      this.mapBase = base;
    }
    ctx.drawImage(this.mapBase, 0, 0);
    const M = cfg.map;
    const flags = this.game.flags;
    const outline = () => { ctx.strokeStyle = '#1a150c'; ctx.lineWidth = 2; ctx.stroke(); };
    // Gates: a filled bar while closed, a hollow ring once opened.
    for (const gt of f.cfg.gates) {
      const [gx, gy] = this.mapPx(...gt.position);
      ctx.beginPath();
      if (flags.gates?.[gt.id]) {
        ctx.arc(gx, gy, 6, 0, Math.PI * 2); ctx.strokeStyle = '#1a150c'; ctx.lineWidth = 4; ctx.stroke();
        ctx.strokeStyle = M.gateOpen; ctx.lineWidth = 2; ctx.stroke();
      } else {
        ctx.rect(gx - 7, gy - 4, 14, 8); ctx.fillStyle = M.gate; ctx.fill(); outline();
      }
    }
    // Rest spots: the hearth a dot; waystones a diamond, filled once attuned.
    for (const p of this.game.restSpots) {
      const [rx, ry] = this.mapPx(p.x, p.z);
      ctx.beginPath();
      if (p.kind !== 'waystone') { ctx.arc(rx, ry, 4, 0, Math.PI * 2); ctx.fillStyle = M.rest; ctx.fill(); outline(); continue; }
      ctx.moveTo(rx, ry - 7); ctx.lineTo(rx + 5, ry); ctx.lineTo(rx, ry + 7); ctx.lineTo(rx - 5, ry); ctx.closePath();
      ctx.fillStyle = flags.waystones?.[p.id] ? M.rest : M.waystoneDim; ctx.fill(); outline();
    }
    // Errand objectives: a diamond where the goal is, a ring on the villager owed. The corner
    // tracker says what to do in words; this is the only thing that says where.
    ctx.font = `600 ${M.errandFont}px Marcellus, serif`;
    ctx.textAlign = 'center';
    const objective = (m, colour) => {
      const [mx, my] = this.mapPx(m.x, m.z);
      ctx.beginPath();
      if (m.kind === 'return') ctx.arc(mx, my, 6, 0, Math.PI * 2);
      else if (m.kind === 'quest') { for (let i = 0; i < 10; i += 1) { const r = i % 2 ? 4 : 9; const a = (i / 10) * Math.PI * 2 - Math.PI / 2; ctx.lineTo(mx + Math.cos(a) * r, my + Math.sin(a) * r); } ctx.closePath(); }
      else { ctx.moveTo(mx, my - 7); ctx.lineTo(mx + 6, my); ctx.lineTo(mx, my + 7); ctx.lineTo(mx - 6, my); ctx.closePath(); }
      ctx.fillStyle = colour; ctx.fill(); outline();
      // Under the marker, outlined: a zone goal sits on the zone's centre, which is exactly
      // where that zone's name is painted, so a label above it was unreadable.
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.strokeText(m.label, mx, my + 18);
      ctx.fillStyle = colour;
      ctx.fillText(m.label, mx, my + 18);
    };
    const guided = this.settings.guidance !== 'off';
    if (guided) for (const m of this.game.errands.mapMarks()) objective(m, M.errand);
    const q = guided ? this.game.quest?.mapMark() : null;
    if (q) objective({ ...q, kind: 'quest' }, M.quest);
    // The apprentice: an arrow pointing the way he faces.
    const p = this.game.player.position;
    const [px, py] = this.mapPx(p.x, p.z);
    const a = this.game.player.facing;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-a + Math.PI);
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath();
    ctx.fillStyle = M.player; ctx.fill(); outline();
    ctx.restore();
  }

  /** World x, z to map canvas pixels. */
  mapPx(x, z) {
    const f = this.game.field;
    return [((x + f.half) / f.size) * cfg.map.size, ((z + f.half) / f.size) * cfg.map.size];
  }

  // --- per frame -----------------------------------------------------------------------------

  /** Returns true while a screen owns the input. */
  handleInput(input) {
    if (this.mode === 'map') {
      if (input.pressed('map') || input.pressed('cancel')) this.show(null);
      return true;
    }
    if (this.mode === 'pause' && (input.pressed('menu') || input.pressed('cancel'))) { this.show(null); return true; }
    if (this.mode === 'settings' && input.pressed('cancel')) { this.pick('back'); return true; }
    if (this.mode === 'travel' && input.pressed('cancel')) { this.pick('stay'); return true; }
    if (this.mode === 'slots' && input.pressed('cancel')) { this.pick('back'); return true; }
    if (this.mode === 'slot' && input.pressed('cancel')) { this.pick('slots'); return true; }
    if (this.mode) { this.menu.handleInput(input); return true; }
    return false;
  }

  /** The zone banner: the area's name and levels for a few seconds when you walk into it. */
  update(dt, zone) {
    const id = zone?.id ?? null;
    if (id !== this.zone) {
      if (this.zone !== undefined && zone) {
        this.banner.innerHTML = `<b>${zone.name}</b>${zone.levels ? `<span>Lv ${zone.levels[0]}–${zone.levels[1]}</span>` : ''}`;
        this.banner.hidden = false;
        this.banner.classList.remove('out');
        this.bannerTimer = cfg.bannerSeconds;
      }
      this.zone = id;
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0.6) this.banner.classList.add('out');
      if (this.bannerTimer <= 0) this.banner.hidden = true;
    }
  }
}
