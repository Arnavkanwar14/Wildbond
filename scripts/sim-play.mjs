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

/** The move the average player takes this turn, or null for a Surge. */
function choose(battle, rng, stab) {
  const o = battle.options();
  if (o.surge?.ready) return null;
  const can = [...o.moves, o.basic].filter((m) => m.affordable);
  const score = (m) => m.power * (m.hits || 1) * m.multiplier * (m.stab ? stab : 1);
  const best = [...can].sort((x, y) => score(y) - score(x))[0];
  return rng() < 0.8 ? best : can[Math.floor(rng() * can.length)];
}

export function pick(battle, rng, stab) {
  const m = choose(battle, rng, stab);
  return m ? { kind: 'move', moveId: m.id } : { kind: 'surge' };
}

/** Runs one generator to its end; returns true if a Break bar filled on the way. */
export function drive(gen, rng) {
  let broke = false;
  let step = gen.next();
  while (!step.done) {
    if (step.value.type === 'break') broke = true;
    step = gen.next(answer(step.value, rng));
  }
  return broke;
}

// --- what happened inside the fights (the counts scripts/checks/nl-battle-probe.mjs reports) ---
export const newTally = () => ({ fights: 0, breakFights: 0, actions: 0, support: 0, focus: 0 });

/**
 * One whole fight by the average player, counted into `tally` when given. Draws from `rng` in
 * exactly the order the sims' old start/turn loops did, so fixed-seed results do not move.
 */
export function playOut(battle, rng, stab, tally, maxTurns = 60) {
  let broke = drive(battle.start(), rng);
  let actions = 0;
  let support = 0;
  while (!battle.over && battle.turns < maxTurns) {
    const m = choose(battle, rng, stab);
    actions += 1;
    if (m && !m.power) support += 1;
    if (drive(battle.turn(m ? { kind: 'move', moveId: m.id } : { kind: 'surge' }), rng)) broke = true;
  }
  if (tally) {
    tally.fights += 1;
    tally.actions += actions;
    tally.support += support;
    if (broke) tally.breakFights += 1;
    tally.focus += battle.st(battle.ally).focus;
  }
  return { won: battle.result === 'win', turns: battle.turns };
}

/** 'Break 4% of fights, support 12% of actions, Focus left 3.1' */
export function tallyLine(t) {
  const share = (a, b) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
  return `Break ${share(t.breakFights, t.fights)} of fights, support ${share(t.support, t.actions)} of actions, Focus left ${(t.focus / Math.max(1, t.fights)).toFixed(1)}`;
}
