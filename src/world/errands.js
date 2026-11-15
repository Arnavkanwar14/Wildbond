// Villager errands (HANDOFF G3): Tobin wants news of a Rillfin, Marra a sealed Glowcap, Ysolde her
// ink crate back from Cinder Steps. Talking to the giver offers the errand; returning with the goal
// met pays Seal Cards. State lives in `flags.errands` (id -> 'active' | 'carrying' | 'done'); the
// tracker in the corner lists what is active. Text and goals in data/errands.json.
import * as THREE from 'three/webgpu';
import { Kit } from '../art/buildings.js';
import village from '../../data/emberwick.json';
import cfg from '../../data/errands.json';
import npcs from '../../data/npcs.json';
import spawns from '../../data/spawns.json';

const v3 = new THREE.Vector3();
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const giverName = (id) => npcs.villagers.find((v) => v.id === id)?.name ?? id;

export class Errands {
  constructor(game, ui) {
    this.game = game;
    this.covered = false;
    this.el = document.createElement('div');
    this.el.className = 'errands';
    ui.appendChild(this.el);
    // The ink crate, sitting where the cart broke down, until it is picked up.
    const fetch = cfg.list.find((e) => e.goal.kind === 'fetch');
    this.fetch = fetch;
    const [x, z] = fetch.goal.at;
    const y = game.field.heightAt(x, z);
    const kit = new Kit(village.colors);
    kit.box('timber', 0.9, 0.6, 0.6, 0, 0.3, 0);
    kit.box('iron', 0.94, 0.06, 0.64, 0, 0.12, 0);
    kit.box('iron', 0.94, 0.06, 0.64, 0, 0.48, 0);
    kit.box('plaster', 0.3, 0.2, 0.02, 0, 0.32, 0.31);
    this.crate = new THREE.Mesh(kit.merge(), game.village.material);
    this.crate.position.set(x, y, z);
    this.crate.rotation.y = 0.5;
    this.crate.castShadow = true;
    game.gfx.scene.add(this.crate);
    // "!" over a villager with an errand to give, "?" over one owed a return, and an arrow toward
    // the nearest objective - DOM elements placed by projecting world points, so no new shaders.
    this.marks = cfg.list.map((e) => {
      const n = game.villagers.list.find((v) => v.spec.id === e.giver);
      const el = document.createElement('div');
      el.className = 'errand-mark';
      el.hidden = true;
      ui.appendChild(el);
      return { e, n, el };
    }).filter((m) => m.n);
    this.arrow = document.createElement('div');
    this.arrow.className = 'errand-arrow';
    this.arrow.hidden = true;
    this.arrow.innerHTML = '<i></i><span></span>';
    ui.appendChild(this.arrow);
    this.refresh();
  }

  state() { return (this.game.flags.errands ??= {}); }

  met(e) {
    const g = this.game;
    const s = this.state()[e.id];
    if (e.goal.kind === 'see') return g.seen.has(e.goal.species);
    if (e.goal.kind === 'seal') return g.caught.has(e.goal.species);
    return s === 'carrying';
  }

  /**
   * Seal Cards come from the starting handful and these rewards alone - and the Glowcap errand
   * needs a card to finish - so a player who spent their last one could be left unable to catch
   * anything for the rest of the game. The trader spares a couple whenever you have none.
   */
  spare() {
    const s = cfg.spare;
    const g = this.game;
    if (g.inventory.sealCards > 0) return null;
    g.inventory.sealCards += s.cards;
    g.notify(fill(s.notify, { cards: s.cards }), 5);
    g.sfx.play('confirm');
    this.after();
    return fill(s.line, { cards: s.cards });
  }

  /** The lines a villager says now, advancing their errand as a side effect. */
  talk(spec) {
    const spared = spec.id === cfg.spare.from ? this.spare() : null;
    const lines = this.errandLines(spec);
    return spared ? [spared, ...lines] : lines;
  }

  errandLines(spec) {
    const e = cfg.list.find((x) => x.giver === spec.id);
    if (!e) return spec.lines;
    const g = this.game;
    const st = this.state();
    if (!st[e.id]) {
      st[e.id] = 'active';
      g.notify(fill(cfg.text.offered, { title: e.title }), 4);
      g.sfx.play('confirm');
      this.after();
      return [...spec.lines.slice(0, 1), ...e.offer];
    }
    // Once the errand is done, the villager's own chat follows its closing line (every villager
    // has an errand, so without this their lines after the greeting were never heard).
    if (st[e.id] === 'done') return [e.after, ...spec.lines.slice(1)];
    if (!this.met(e)) return [e.waiting];
    st[e.id] = 'done';
    g.inventory.sealCards += e.reward;
    g.notify(fill(cfg.text.done, { title: e.title, reward: e.reward }), 5);
    g.sfx.play('level');
    this.after();
    return e.complete;
  }

  /** The pickup prompt when standing by the crate. */
  near(pos) {
    const e = this.fetch;
    if (this.state()[e.id] !== 'active') return null;
    const [x, z] = e.goal.at;
    if (Math.hypot(pos.x - x, pos.z - z) > cfg.pickRadius) return null;
    return { text: fill(cfg.text.pick, { item: e.goal.item }) };
  }

  pick() {
    const e = this.fetch;
    this.state()[e.id] = 'carrying';
    this.game.notify(fill(cfg.text.picked, { item: e.goal.item, name: giverName(e.giver) }), 5);
    this.game.sfx.play('confirm');
    this.after();
  }

  /**
   * Where each unfinished errand wants you, for the map: the goal itself while it is unmet, or
   * the villager owed once it is. A creature goal points at the zone that creature lives in,
   * since the tracker names the place in words but nothing showed where that is.
   */
  mapMarks() {
    const g = this.game;
    const st = this.state();
    const marks = [];
    for (const e of cfg.list) {
      const state = st[e.id];
      if (!state || state === 'done') continue;
      const giver = npcs.villagers.find((v) => v.id === e.giver);
      if (this.met(e)) {
        marks.push({ x: giver.at[0], z: giver.at[1], label: giverName(e.giver), kind: 'return' });
        continue;
      }
      if (e.goal.kind === 'fetch') {
        marks.push({ x: e.goal.at[0], z: e.goal.at[1], label: e.goal.item, kind: 'goal' });
        continue;
      }
      const zone = Object.entries(spawns.zones).find(([, t]) => t.entries.some((x) => x.species === e.goal.species));
      const at = zone && g.field.cfg.zones.find((z) => z.id === zone[0]);
      if (at) marks.push({ x: at.centre[0], z: at.centre[1], label: g.roster.species(e.goal.species).name, kind: 'goal', zone: zone[0] });
    }
    return marks;
  }

  /**
   * The nearest objective worth pointing at: not one you have reached, nor a zone you are in. The
   * main quest's step competes with the errands, or wins outright while the journal tracks it.
   */
  objective(p) {
    const here = this.game.field.zoneAt(p.x, p.z)?.id ?? null;
    const quest = this.game.quest?.mapMark();
    const marks = quest && this.game.quest.tracked ? [quest] : [...this.mapMarks(), ...(quest ? [quest] : [])];
    let best = null;
    for (const m of marks) {
      if (m.zone && m.zone === here) continue;
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d < cfg.markers.arriveRadius) continue;
      if (!best || d < best.d) best = { ...m, d };
    }
    return best;
  }

  /** Places the villager marks and the objective arrow; `show` false hides them all. */
  updateMarks(show) {
    const g = this.game;
    const M = cfg.markers;
    const level = g.screens?.settings.guidance ?? 'full';
    if (level === 'off') show = false;
    const markRange = level === 'light' ? M.lightRadius : M.maxDistance;
    const cam = g.gfx.camera;
    const canvas = g.gfx.renderer.domElement;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const p = g.player.position;
    const st = this.state();
    for (const { e, n, el } of this.marks) {
      const s = st[e.id];
      const glyph = !s ? '!' : s !== 'done' && this.met(e) ? '?' : '';
      // Only over a villager actually drawn: beyond their draw distance the head bone is stale.
      let on = show && glyph !== '' && n.built.group.visible && n.built.group.position.distanceTo(p) < markRange;
      if (on) {
        n.head.getWorldPosition(v3);
        v3.y += M.above;
        v3.project(cam);
        on = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05;
        if (on) el.style.transform = `translate(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h}px) translate(-50%, -100%)`;
      }
      el.hidden = !on;
      if (on && el.textContent !== glyph) { el.textContent = glyph; el.classList.toggle('ready', glyph === '?'); }
    }

    // Light: the arrow only while the journal tracks the main quest.
    const t = show && (level === 'full' || g.quest?.tracked) ? this.objective(p) : null;
    this.arrow.hidden = !t;
    if (!t) return;
    v3.set(t.x, g.field.heightAt(t.x, t.z) + M.groundLift, t.z).project(cam);
    let x = v3.x;
    let y = v3.y;
    // Behind the camera the projection comes out mirrored; flip it, and push a dead-behind
    // target to the bottom edge so the arrow still says "turn around".
    if (v3.z > 1) { x = -x; y = -y; if (Math.abs(x) < 0.05 && Math.abs(y) < 0.05) y = -1; }
    const ex = 1 - (2 * M.edgeMargin) / w;
    const ey = 1 - (2 * M.edgeMargin) / h;
    const inside = v3.z < 1 && Math.abs(x) <= ex && Math.abs(y) <= ey;
    let angle = 90; // on screen: point down at the target
    if (!inside) {
      const k = 1 / Math.max(Math.abs(x) / ex, Math.abs(y) / ey);
      x *= k;
      y *= k;
      angle = THREE.MathUtils.radToDeg(Math.atan2(-y * h, x * w));
    }
    this.arrow.style.transform = `translate(${((x + 1) / 2) * w}px, ${((1 - y) / 2) * h}px) translate(-50%, -50%)`;
    this.arrow.firstChild.style.transform = `rotate(${angle.toFixed(1)}deg)`;
    this.arrow.classList.toggle('inside', inside);
    const label = level === 'full' ? `${t.label} · ${Math.round(t.d)} m` : t.label;
    const span = this.arrow.lastChild;
    if (span.textContent !== label) {
      span.textContent = label;
      // Width read only when the text changes: it forces a layout.
      this.labelW = span.offsetWidth;
    }
    // At a side edge the label, centred under the arrow, hung half off screen: slide it back in.
    const sx = ((x + 1) / 2) * w;
    const half = (this.labelW ?? 0) / 2;
    const dx = Math.min(0, w - M.labelPad - (sx + half)) + Math.max(0, M.labelPad - (sx - half));
    const shift = dx ? `translateX(${dx.toFixed(0)}px)` : '';
    if (span.style.transform !== shift) span.style.transform = shift;
  }

  after() { this.refresh(); this.game.save(); }

  /** A screen that owns the view (egg prologue, journal, dialogue close-up, battle) hides the tracker. */
  setCovered(on) {
    if (on === this.covered) return;
    this.covered = on;
    this.refresh();
  }

  /** Redraws the tracker; call after anything that could complete a goal (battles, seals). */
  refresh() {
    const st = this.state();
    const e = this.fetch;
    this.crate.visible = st[e.id] !== 'carrying' && st[e.id] !== 'done';
    const rows = cfg.list.filter((x) => st[x.id] === 'active' || st[x.id] === 'carrying').map((x) => {
      const ready = this.met(x);
      const text = ready ? `${x.goal.kind === 'fetch' ? x.goal.item : x.track} · ${fill(cfg.text.returnTrack, { name: giverName(x.giver) })}` : x.track;
      return `<li class="${ready ? 'ready' : ''}"><b>${giverName(x.giver)}</b> ${text}</li>`;
    });
    const quest = this.game.quest?.trackerHtml() ?? '';
    this.el.hidden = (!rows.length && !quest) || this.covered || this.game.screens?.settings.guidance === 'off';
    this.el.innerHTML = quest + (rows.length ? `<h3>${cfg.text.track}</h3><ul>${rows.join('')}</ul>` : '');
  }
}
