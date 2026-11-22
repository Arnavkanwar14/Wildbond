// Foe brains for the live fight. OWNER: the foe-brains agent (with will.js, data/live-foes.json).
//
// makeBrain(F) picks a brain by the foe's temperament (F.foe.temperament, from spawns.json:
// skittish, shy, curious, territorial, aggressive, docile, playful) through
// F.cfg.foes.archetypes { temperament: brainName }; anything unmapped plays 'basic'.
//
// A brain is { step(dt) } and drives the foe completely: it moves F.foe.at, picks moves, and
// throws attacks with F.telegraph(spec) (see live.js telegraph() for the zone spec). The core
// then tracks, locks and resolves every zone, applies damage, parries and counters, and calls the
// zone's onResolve({ inside, grade }) unless the fight ended. Brains keep their own state on F.foe.ai.
// F.foe.ai starts as { state: 'rest', until: live.foeAi.openRest, back: 0 }.
//
// 'basic' is the trial's original foe, moved here unchanged: the sim reproduces its numbers exactly.
import { dist, toward, between } from './util.js';

const BRAINS = {
  basic(F) {
    const ai = F.foe.ai;
    return {
      step(dt) {
        const a = F.ally;
        const f = F.foe;
        const FA = F.L.foeAi;
        if (ai.state === 'rest' || ai.state === 'stagger') {
          // After a contact strike it steps back out of the creature's face.
          if (ai.back > 0) { const d = dist(f.at, a.at) || 1; const s = Math.min(ai.back, FA.speed * dt); f.at = { x: f.at.x + ((f.at.x - a.at.x) / d) * s, z: f.at.z + ((f.at.z - a.at.z) / d) * s }; ai.back -= s; }
          if (F.time >= ai.until) ai.state = 'choose';
          else return;
        }
        if (ai.state === 'choose') {
          // Engine-like weighting: power x type x STAB, cooldowns respected.
          const ready = f.kit.map((id, i) => [id, i]).filter(([, i]) => f.cool[i] <= F.time);
          const pool = ready.length ? ready : f.kit.map((id, i) => [id, i]);
          const w = pool.map(([id]) => { const mv = F.move(id); return (mv.power || FA.supportWeight) * F.roster.typeMultiplier(mv.type, a.type) * (mv.type === f.type ? F.rules.stab : 1); });
          let roll = F.rng() * w.reduce((s, x) => s + x, 0);
          let k = w.findIndex((x) => (roll -= x) <= 0);
          if (k < 0) k = pool.length - 1;
          const [id, slot] = pool[k];
          ai.mv = F.move(id);
          ai.slot = slot;
          ai.state = 'approach';
        }
        const st = F.style(ai.mv);
        if (ai.state === 'approach') {
          if (dist(f.at, a.at) > F.reach(st)) { f.at = toward(f.at, a.at, FA.speed * dt); return; }
          ai.state = 'windup';
          ai.start = F.time;
          ai.impact = F.time + between(FA.telegraph[0], FA.telegraph[1], F.rng);
          // A circle on the creature that follows it until lockBefore s before the impact.
          const z = F.telegraph({
            owner: 'foe', shape: 'circle', x: a.at.x, z: a.at.z, r: st.ring, track: 'ally', lockAt: ai.impact - FA.lockBefore, impact: ai.impact,
            targets: ['ally'], parryable: true, move: ai.mv, scale: FA.damageVs?.[a.m.speciesId] ?? FA.damage,
            onResolve: ({ inside, grade }) => {
              f.cool[ai.slot] = F.time + F.cooldown(ai.mv);
              ai.back = F.style(ai.mv).range < FA.contactBelow ? FA.stepBack : 0;
              ai.state = grade === 'perfect' && inside ? 'stagger' : 'rest';
              ai.until = F.time + FA.recover + (ai.state === 'stagger' ? FA.stagger : between(FA.rest[0], FA.rest[1], F.rng));
              if (ai.state === 'stagger') F.emit({ type: 'stagger', side: 'foe', seconds: FA.stagger });
            },
          });
          ai.zone = z;
          F.emit({ type: 'windup', side: 'foe', id: ai.mv.id, name: ai.mv.name, anim: ai.mv.anim ?? null, ring: { x: z.x, z: z.z, r: z.r }, impactIn: ai.impact - F.time });
        }
      },
    };
  },
};

export function makeBrain(F) {
  const kind = F.cfg.foes.archetypes?.[F.foe.temperament] ?? 'basic';
  return (BRAINS[kind] ?? BRAINS.basic)(F);
}
