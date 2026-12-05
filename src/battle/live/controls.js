// The apprentice's own actions in the live fight. OWNER: the controls agent (with data/live-controls.json).
//
// makeControls(F) returns { step(input, dt), view() }, called each step after commands and presses.
// Input fields it reads (all optional, absent = not pressed this step):
//   input.roll     fight time of a dodge-roll press   -> invulnerable for roll.invulnerable s, F.app.roll for the staging
//   input.rollDir  optional {x,z}: the way the stick points (else the way he last moved, else away from the foe)
//   input.seal     fight time of a Seal Card throw    -> a catch roll (formulas.js catchChance, times the HP gate
//                  below), F.end('sealed') on a catch. Above seal.below of its HP the foe is too strong:
//                  the card cannot catch (no roll), the 'seal' event says tooStrong, and it still costs
//                  the cooldown and riles the foe like any miss.
//   input.recall   true when Recall was pressed       -> the creature drops its move, comes to heel and guards
// The core never moves the apprentice: a roll only says where he goes (F.app.roll = { start, until,
// dir, distance }); the player controller in game, or a bot in the sim, moves him. The core already
// makes him immune to zones while F.app.iUntil > F.time and knocks him down otherwise.
// Nothing here writes to the save: a catch is only the 'seal' event and the fight's end.
// With no roll / seal / recall input, step() draws no random number, emits nothing and changes
// nothing, so a fight without these inputs plays exactly as before. A press inside the last
// roll.buffer / seal.buffer s of its cooldown is kept and fires when the cooldown ends.
import { catchChance } from '../formulas.js';

export function makeControls(F) {
  const C = F.cfg.controls ?? {};
  const ready = { roll: 0, seal: 0, recall: 0 };   // fight time each action is ready again
  let last = null;      // the apprentice's position last step
  let lastDir = null;   // the way he last moved

  const unit = (x, z) => { const l = Math.hypot(x, z); return l > 1e-6 ? { x: x / l, z: z / l } : null; };
  const down = () => F.app.downUntil > F.time;
  // Input buffer (playbook input-systems): a roll or seal pressed at most C[action].buffer s before
  // its cooldown ends is kept and fires the step it is ready, instead of being dropped.
  const queued = { roll: null, seal: null };   // { until, dir } of a buffered press
  // A refused press says why, so the HUD can show it.
  const refuse = (action, dir) => {
    if (down()) { F.emit({ type: 'refused', action, reason: 'down' }); return true; }
    if (ready[action] > F.time) {
      const left = ready[action] - F.time;
      if (action in queued && left <= (C[action]?.buffer ?? 0)) { queued[action] = { until: ready[action] + 1e-6, dir }; return true; }
      F.emit({ type: 'refused', action, reason: 'cooling', left });
      return true;
    }
    return false;
  };

  function roll(at, given) {
    const R = C.roll;
    if (!R || refuse('roll', given)) return;
    const away = unit(F.app.at.x - F.foe.at.x, F.app.at.z - F.foe.at.z) ?? { x: 0, z: -1 };
    const dir = (given && unit(given.x, given.z)) ?? lastDir ?? away;
    F.app.iUntil = Math.max(F.app.iUntil, at + R.invulnerable);
    F.app.roll = { start: at, until: at + R.seconds, dir, distance: R.distance };
    ready.roll = at + R.cooldown;
    F.emit({ type: 'roll', dir, seconds: R.seconds, distance: R.distance, invulnerable: R.invulnerable });
  }

  /** The HP gate: 0 at or above seal.below of the foe's HP, rising to 1 over seal.ramp below it (1 without a gate). */
  const gate = (S) => {
    if (S.below === undefined) return 1;
    const share = F.foe.hp / F.foe.maxHp;
    if (share >= S.below) return 0;
    return S.ramp > 0 ? Math.min(1, (S.below - share) / S.ramp) : 1;
  };
  const chanceNow = (S) => gate(S) * catchChance({ maxHp: F.foe.maxHp, hp: F.foe.hp, catchRate: F.roster.species(F.foe.m.speciesId).catchRate, card: S.card }, F.rules);

  function seal(at) {
    const S = C.seal;
    if (!S || refuse('seal')) return;
    ready.seal = at + S.cooldown;
    const chance = chanceNow(S);
    const tooStrong = chance <= 0;
    const caught = !tooStrong && F.rng() < chance;
    F.emit({ type: 'seal', chance, caught, foe: F.foe.name, ...(tooStrong ? { tooStrong: true, below: S.below } : {}) });
    if (caught) { F.end('sealed'); return; }
    // Shaken off: the foe is riled for a moment (data; none if missFoeBuff is absent).
    const B = S.missFoeBuff;
    if (B) F.foe.buffs.push({ stat: B.stat, by: B.by, until: F.time + B.seconds });
  }

  function recall() {
    const R = C.recall;
    if (!R || refuse('recall')) return;
    ready.recall = F.time + R.cooldown;
    F.cancel('recall');
    const G = R.guard;
    if (G) F.ally.buffs.push({ stat: G.stat, by: G.by, until: F.time + G.seconds });
    F.emit({ type: 'recall', guard: G ? { stat: G.stat, by: G.by, seconds: G.seconds } : null });
  }

  return {
    step(input) {
      const at = F.app.at;
      if (last) { const d = unit(at.x - last.x, at.z - last.z); if (d) lastDir = d; }
      last = { x: at.x, z: at.z };
      // A roll ends on time, or the step after a zone knocks him down (it can land after the
      // invulnerable part but before the roll itself is over).
      if (F.app.roll && (F.app.roll.until <= F.time || down())) F.app.roll = null;
      // Buffered presses whose cooldown has ended fire now (a knockdown meanwhile drops them).
      for (const k of ['roll', 'seal']) {
        const q = queued[k];
        if (!q || ready[k] > F.time) continue;
        queued[k] = null;
        if (down() || F.over) continue;
        if (k === 'roll') roll(F.time, q.dir); else seal(F.time);
      }
      if (input.roll !== null && input.roll !== undefined) roll(input.roll, input.rollDir);
      if (input.seal !== null && input.seal !== undefined && !F.over) seal(input.seal);
      if (input.recall && !F.over) recall();
    },

    /** Cooldowns and the current catch chance, for the HUD. */
    view() {
      const left = (k) => Math.max(0, ready[k] - F.time);
      const S = C.seal;
      return {
        roll: C.roll ? { cool: left('roll'), of: C.roll.cooldown, rolling: !!F.app.roll } : null,
        seal: S ? { cool: left('seal'), of: S.cooldown, chance: chanceNow(S), tooStrong: gate(S) <= 0, below: S.below ?? null } : null,
        recall: C.recall ? { cool: left('recall'), of: C.recall.cooldown } : null,
        down: down(),
      };
    },
  };
}
