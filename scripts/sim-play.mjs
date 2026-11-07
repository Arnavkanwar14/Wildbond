// How the balance sims play (sim-battles.mjs, sim-roster.mjs): an average player.
// Strikes: 20% Perfect, 40% Resonant. Braces: 15% parry, 35% dodge. The rest plain.
// It picks the strongest affordable move (power x hits x type x same-type) 80% of the time, any
// affordable one otherwise, and Surges when Bond is full.
export function answer(ev, rng) {
  if (ev.type === 'choose-replacement') return ev.options[0].index;
  if (ev.type !== 'timing') return undefined;
  const r = rng();
  if (ev.role === 'brace') return r < 0.15 ? 'perfect' : r < 0.5 ? 'resonant' : 'plain';
  return r < 0.2 ? 'perfect' : r < 0.6 ? 'resonant' : 'plain';
}

export function pick(battle, rng, stab) {
  const o = battle.options();
  if (o.surge?.ready) return { kind: 'surge' };
  const can = [...o.moves, o.basic].filter((m) => m.affordable);
  const score = (m) => m.power * (m.hits || 1) * m.multiplier * (m.stab ? stab : 1);
  const best = [...can].sort((x, y) => score(y) - score(x))[0];
  const m = rng() < 0.8 ? best : can[Math.floor(rng() * can.length)];
  return { kind: 'move', moveId: m.id };
}

export function drive(gen, rng) {
  let step = gen.next();
  while (!step.done) step = gen.next(answer(step.value, rng));
}
