// The numbers of a Resonance battle, as pure functions. The shapes come from the Godot design
// (battle.gd): the damage curve, the 1-in-16 critical, the weakened-target catch chance. Every
// constant lives in data/battle.json.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Grades a press on a closing ring. `ms` is the press time since the ring appeared, or null when
 * the player never pressed. A press before `earliestPress` is 'early': it locks the ring and
 * counts as plain, so mashing cannot land a window.
 * @returns {'perfect'|'resonant'|'plain'|'early'}
 */
export function gradePress(ms, ring) {
  if (ms === null || ms === undefined) return 'plain';
  if (ms < ring.earliestPress) return 'early';
  if (ms >= ring.perfect[0] && ms <= ring.perfect[1]) return 'perfect';
  if (ms >= ring.resonant[0] && ms <= ring.resonant[1]) return 'resonant';
  return 'plain';
}

/** A move's ring clock: real ms since the ring appeared → ms on the standard ring (scaled, a feint's pause held). */
export function ringClock(ms, speed = {}) {
  let t = ms;
  if (speed.hold) t = ms < speed.holdAt ? ms : ms < speed.holdAt + speed.hold ? speed.holdAt : ms - speed.hold;
  return t / (speed.scale ?? 1);
}
/** The inverse: ms on the standard ring → real ms since the ring appeared. */
export function ringRaw(t, speed = {}) {
  const ms = t * (speed.scale ?? 1);
  return speed.hold && ms >= speed.holdAt ? ms + speed.hold : ms;
}

export const strikeMultiplier = (grade, rules) => rules.strike[grade] ?? 1;
export const braceReduction = (grade, rules) => rules.brace[grade] ?? 0;
export const sealMultiplier = (grade, rules) => rules.seal[grade] ?? 1;

/** Level and power scale it; attack over defence shapes it. */
export function baseDamage({ level, power, atk, def }, rules) {
  const k = rules.damage;
  return ((((k.levelScale * level) / k.levelDiv + k.levelAdd) * power * atk) / Math.max(1, def)) / k.div + k.add;
}

/** Base damage with the type multiplier, the random spread and a critical. Timing is the engine's. */
export function rollDamage(input, rules, rng) {
  const [lo, hi] = rules.damage.spread;
  let amount = baseDamage(input, rules) * input.multiplier;
  amount *= lo + rng() * (hi - lo);
  if (input.crit) amount *= rules.crit.multiplier;
  return amount;
}

/** A full-HP creature is a third as likely to be sealed as one on its last hit point. */
export function catchChance({ maxHp, hp, catchRate, card = 1 }, rules) {
  const value = ((3 * maxHp - 2 * hp) * catchRate) / (3 * maxHp);
  return clamp((value * card) / 255, rules.catch.min, rules.catch.max);
}

/** Faster creatures slip away more easily, and each failed attempt makes the next likelier. */
export function fleeChance({ allySpeed, foeSpeed, attempts }, rules) {
  const f = rules.flee;
  const edge = (f.speedWeight * (allySpeed - foeSpeed)) / Math.max(1, foeSpeed);
  return clamp(f.base + edge + (attempts - 1) * f.attemptBonus, f.min, f.max);
}
