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

const fill = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const giverName = (id) => npcs.villagers.find((v) => v.id === id)?.name ?? id;

export class Errands {
  constructor(game, ui) {
    this.game = game;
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
    if (st[e.id] === 'done') return [e.after];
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
      if (at) marks.push({ x: at.centre[0], z: at.centre[1], label: g.roster.species(e.goal.species).name, kind: 'goal' });
    }
    return marks;
  }

  after() { this.refresh(); this.game.save(); }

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
    this.el.hidden = !rows.length;
    this.el.innerHTML = rows.length ? `<h3>${cfg.text.track}</h3><ul>${rows.join('')}</ul>` : '';
  }
}
