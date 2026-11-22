// How your creature's moves play in the live fight. OWNER: the moves agent (with data/live-moves.json).
//
// makeMoves(F) returns { step(act, dt), input(input, dt) }. The core calls step() every step while the creature has a
// commanded move (F.ally.act = { slot, mv, phase: 'approach', until: 0 }, set by F.order(slot));
// the behaviour moves F.ally.at, fires, and clears F.ally.act when it is done (the creature then
// returns to heel). Behaviours may throw zones at the foe with F.telegraph({ owner: 'ally',
// targets: ['foe'], ... }), open press windows with F.window(spec) (Resonance on your own hit),
// and use F.bond (0..F.bondMax) for the Bond gauge and Surge. The style of a move is F.style(mv)
// (live.json styles, keyed by moves.json `anim`; support moves have no power).
//
// 'basic' is the trial's original behaviour for every style, moved here unchanged.
import { dist, toward } from './util.js';

const BEHAVIOURS = {
  basic(F, act, dt) {
    const a = F.ally;
    const f = F.foe;
    const A = F.L.ally;
    const st = F.style(act.mv);
    if (act.phase === 'approach') {
      if (dist(a.at, f.at) > F.reach(st)) { a.at = toward(a.at, f.at, A.runSpeed * dt); return; }
      act.phase = 'windup';
      act.until = F.time + st.windup;
      F.emit({ type: 'windup', side: 'ally', id: act.mv.id, anim: act.mv.anim ?? null, impactIn: st.windup });
    }
    if (act.phase === 'windup' && F.time >= act.until) {
      a.cool[act.slot] = F.cooldown(act.mv);
      if (!act.mv.power) {
        const e = act.mv.effect ?? {};
        if (e.stat) a.buffs.push({ stat: e.stat, by: e.by, until: F.time + F.L.buff.seconds });
        F.emit({ type: 'support', side: 'ally', id: act.mv.id, stat: e.stat ?? null });
      } else if (dist(a.at, f.at) <= F.reach(st) + A.reachSlack) {
        for (let h = 0; h < (act.mv.hits || 1) && f.hp > 0; h += 1) {
          const r = F.hit(a, f, act.mv);
          F.emit({ type: 'hit', side: 'ally', id: act.mv.id, ...r, hp: f.hp, maxHp: f.maxHp });
        }
      } else F.emit({ type: 'miss', side: 'ally', id: act.mv.id });
      act.phase = 'recover';
      act.until = F.time + A.recover;
      if (f.hp <= 0) F.end('win');
    }
    if (act.phase === 'recover' && F.time >= act.until) a.act = null;
  },
};

export function makeMoves(F) {
  return {
    // Input this module reads itself (input.surge = fight time of a Surge press). Default: none.
    input() {},
    step(act, dt) {
      // live-moves.json behaviours { styleName: behaviourName }; the style name is F.styleName(mv).
      const name = F.cfg.moves.behaviours?.[F.styleName(act.mv)] ?? 'basic';
      (BEHAVIOURS[name] ?? BEHAVIOURS.basic)(F, act, dt);
    },
  };
}
