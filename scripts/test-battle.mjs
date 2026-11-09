// Battle rules, proven without a browser: node scripts/test-battle.mjs
// Timing requests are answered with scripted grades, so each test shows what timing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Roster } from '../src/game/monster.js';
import { Battle } from '../src/battle/engine.js';
import { gradePress, catchChance } from '../src/battle/formulas.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
const rules = load('battle');
const types = load('types');
const roster = new Roster({
  designs: { ...load('creatures').species, ...load('creatures-wild').species },
  stats: load('species-stats'),
  moves: load('moves'),
  types,
  progression: load('progression'),
  evolution: load('evolution'),
});

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const constant = (v) => () => v;

/** Runs a battle generator to the end, answering requests. Returns every event. */
function drive(gen, { grade = 'plain', replace = (options) => options[0].index, path = (options) => options[0].to, forget = () => undefined } = {}) {
  const events = [];
  let step = gen.next();
  while (!step.done) {
    const ev = step.value;
    events.push(ev);
    if (ev.type === 'timing') step = gen.next(typeof grade === 'function' ? grade(ev) : grade);
    else if (ev.type === 'choose-replacement') step = gen.next(replace(ev.options));
    else if (ev.type === 'choose-evolution') step = gen.next(path(ev.options));
    else if (ev.type === 'choose-forget') step = gen.next(forget(ev));
    else step = gen.next();
  }
  return events;
}

function battle({ party, foes, rng = constant(0.5), ...rest }) {
  return new Battle({ roster, rules, party, foes, rng, cards: 3, ...rest });
}

test('stats, the cubic XP curve, and moves learned by level', () => {
  const z = roster.create('zephling', 5);
  assert.equal(roster.xpForLevel(5), 125);
  assert.equal(z.xp, 125);
  assert.deepEqual(z.moves, ['tackle', 'gust', 'quick-jab']);
  assert.equal(roster.stats(z).hp, 20);
  const levels = roster.gainXp(z, roster.xpForLevel(8) - z.xp);
  assert.deepEqual(levels.map((l) => l.level), [6, 7, 8]);
  assert.equal(z.level, 8);
  assert.ok(z.moves.includes('razor-draft'), 'learned Razor Draft at 8');
  assert.equal(z.hp, roster.stats(z).hp, 'HP grows with max HP');
});

test('a press is graded against the ring windows', () => {
  const ring = rules.ring;
  assert.equal(gradePress(600, ring), 'perfect');
  assert.equal(gradePress(565, ring), 'perfect');
  assert.equal(gradePress(520, ring), 'resonant');
  assert.equal(gradePress(690, ring), 'resonant');
  assert.equal(gradePress(700, ring), 'plain');
  assert.equal(gradePress(200, ring), 'early');
  assert.equal(gradePress(null, ring), 'plain');
});

test('timing multiplies strike damage: Resonant x1.3, Perfect x1.5', () => {
  // Pebblehorn keeps Rock Butt at every level; a zephling at 30 has forgotten its basic moves.
  const hit = (grade) => {
    const b = battle({ party: [roster.create('pebblehorn', 30)], foes: [roster.create('pebblehorn', 30)] });
    drive(b.start());
    return drive(b.turn({ kind: 'move', moveId: 'rock-butt' }), { grade: (ev) => (ev.role === 'strike' ? grade : 'plain') })
      .find((e) => e.type === 'hit' && e.by === 'ally').amount;
  };
  const plain = hit('plain');
  assert.ok(plain > 10, `plain hit ${plain} is large enough to compare`);
  assert.ok(Math.abs(hit('resonant') / plain - 1.3) < 0.08, `resonant ${hit('resonant')} vs plain ${plain}`);
  assert.ok(Math.abs(hit('perfect') / plain - 1.5) < 0.08, `perfect ${hit('perfect')} vs plain ${plain}`);
  assert.equal(hit('early'), plain, 'an early press is a plain strike');
});

test('a Resonant brace dodges 60%; a Perfect one parries it all and counters', () => {
  const run = (grade) => {
    const b = battle({ party: [roster.create('pebblehorn', 30)], foes: [roster.create('cragmaw', 30)] });
    drive(b.start());
    const events = drive(b.turn({ kind: 'move', moveId: 'tackle' }), { grade: (ev) => (ev.role === 'brace' ? grade : 'plain') });
    return { events, taken: events.find((e) => e.type === 'hit' && e.by === 'foe').amount, b };
  };
  const plain = run('plain').taken;
  assert.ok(Math.abs(run('resonant').taken / plain - 0.4) < 0.06, `dodge ${run('resonant').taken} vs ${plain}`);
  const parry = run('perfect');
  assert.equal(parry.taken, 0, 'a parry takes nothing');
  const counter = parry.events.find((e) => e.type === 'counter');
  assert.ok(counter && counter.side === 'foe' && counter.amount > 0, 'a parry counters');
  assert.ok(parry.events.some((e) => e.type === 'focus' && e.side === 'ally' && e.gained > 0), 'a parry gives Focus');
  assert.ok(!run('plain').events.some((e) => e.type === 'counter'), 'no counter without a parry');
});

test('Focus: strong moves cost it, light moves and good strikes give it back', () => {
  const ally = roster.create('zephling', 13);
  ally.moves = ['gust', 'gale-fang'];
  const b = battle({ party: [ally], foes: [roster.create('pebblehorn', 13)] });
  drive(b.start());
  assert.equal(b.st(ally).focus, rules.focus.start);
  assert.equal(b.check({ kind: 'move', moveId: 'gale-fang' }), 'not enough focus', 'Gale Fang costs 3');
  assert.equal(b.options().moves.find((m) => m.id === 'gale-fang').affordable, false);
  drive(b.turn({ kind: 'move', moveId: 'gust' }), { grade: (ev) => (ev.role === 'strike' ? 'resonant' : 'plain') });
  assert.equal(b.st(ally).focus, rules.focus.start + 2, 'Gust gives 1, a Resonant strike 1');
  drive(b.turn({ kind: 'move', moveId: 'gale-fang' }));
  assert.equal(b.st(ally).focus, rules.focus.start + 2 - 3);
});

test('the basic Strike is free, in the creature\'s own type, and needs no move slot', () => {
  const ally = roster.create('cinderlet', 5);
  const b = battle({ party: [ally], foes: [roster.create('bramblehog', 5)] });
  drive(b.start());
  const basic = b.options().basic;
  assert.equal(basic.type, 'fire');
  assert.equal(basic.cost, 0);
  assert.ok(!ally.moves.includes('strike'));
  const used = drive(b.turn({ kind: 'move', moveId: 'strike' })).find((e) => e.type === 'use' && e.side === 'ally');
  assert.equal(used.moveType, 'fire');
});

test('same-type moves hit 20% harder', () => {
  const hit = (moveId) => {
    const b = battle({ party: [roster.create('pebblehorn', 30)], foes: [roster.create('pebblehorn', 30)] });
    drive(b.start());
    return drive(b.turn({ kind: 'move', moveId })).find((e) => e.type === 'hit' && e.by === 'ally').amount;
  };
  // Tackle (neutral) and Mud Kick (earth) share power 40.
  assert.equal(roster.move('tackle').power, roster.move('mud-kick').power);
  assert.ok(Math.abs(hit('mud-kick') / hit('tackle') - rules.stab) < 0.08, `${hit('mud-kick')} vs ${hit('tackle')}`);
});

test('chains ask for one ring per hit, each graded on its own', () => {
  const b = battle({ party: [roster.create('zephling', 8)], foes: [roster.create('pebblehorn', 30)] });
  drive(b.start());
  const grades = ['perfect', 'plain'];
  const events = drive(b.turn({ kind: 'move', moveId: 'quick-jab' }), { grade: (ev) => (ev.role === 'strike' ? grades[ev.hit] : 'plain') });
  const rings = events.filter((e) => e.type === 'timing' && e.role === 'strike');
  assert.deepEqual(rings.map((e) => [e.hit, e.hits, e.ring]), [[0, 2, 'fast'], [1, 2, 'fast']]);
  const hits = events.filter((e) => e.type === 'hit' && e.by === 'ally');
  assert.deepEqual(hits.map((e) => e.grade), grades);
  assert.ok(hits[0].amount > hits[1].amount, 'the Perfect hit lands harder');
});

test('a full Break bar costs the foe its next action, and it takes more damage meanwhile', () => {
  const ally = roster.create('cinderlet', 20);
  ally.moves = ['ember'];
  const b = battle({ party: [ally], foes: [roster.create('bramblehog', 30)] });
  drive(b.start());
  b.st(b.foe).brk = rules.breakBar.max - 1;
  const events = drive(b.turn({ kind: 'move', moveId: 'ember' }), { grade: (ev) => (ev.role === 'strike' ? 'perfect' : 'plain') });
  assert.ok(events.some((e) => e.type === 'break'), 'Broken');
  const order = events.filter((e) => e.type === 'use' || e.type === 'broken-skip').map((e) => e.type + ':' + e.side);
  assert.ok(order.includes('broken-skip:foe') || b.st(b.foe).broken, 'it loses an action');
  if (b.st(b.foe).broken) {
    const next = drive(b.turn({ kind: 'move', moveId: 'strike' }));
    assert.ok(next.some((e) => e.type === 'hit' && e.by === 'ally' && e.broken), 'hit while Broken');
    assert.ok(next.some((e) => e.type === 'broken-skip'));
  }
  assert.equal(b.st(b.foe).broken, false, 'it gets back up');
  assert.equal(b.st(b.foe).brk, 0);
});

test('support moves: stages, heals and Focus, which always land', () => {
  const ally = roster.create('tuskit', 10);
  ally.moves = ['war-cry', 'photosynth', 'updraft', 'mist-veil'];
  const b = battle({ party: [ally], foes: [roster.create('pebblehorn', 10)] });
  drive(b.start());
  drive(b.turn({ kind: 'move', moveId: 'war-cry' }));
  assert.equal(b.st(ally).atk, 1);
  drive(b.turn({ kind: 'move', moveId: 'mist-veil' }));
  assert.equal(b.st(b.foe).atk, -1);
  const f = b.st(ally).focus;
  drive(b.turn({ kind: 'move', moveId: 'updraft' }));
  assert.equal(b.st(ally).focus, Math.min(rules.focus.max, f + 2));
  ally.hp = Math.ceil(roster.stats(ally).hp / 2);
  const heal = drive(b.turn({ kind: 'move', moveId: 'photosynth' })).find((e) => e.type === 'heal');
  assert.ok(heal && heal.amount > 0);
  assert.ok(Math.abs(b.stageMult(1) - 1.25) < 1e-9 && Math.abs(b.stageMult(-1) - 0.8) < 1e-9);
});

test('the foe only shows moves it can pay for, with their ring speed', () => {
  const foe = roster.create('cragmaw', 20);
  const b = battle({ party: [roster.create('tuskit', 20)], foes: [foe] });
  b.st(foe).focus = 0;
  drive(b.start());
  const mv = b.moveOf(b.intent.moveId, foe);
  assert.equal(mv.cost, 0, `${mv.id} is free`);
  assert.ok(b.intent.ring, 'the intent shows how the ring closes');
});

test('Bond fills on good timing and Surge spends it', () => {
  const ally = roster.create('zephling', 12);
  ally.bond = 80;
  const b = battle({ party: [ally], foes: [roster.create('pebblehorn', 14)] });
  drive(b.start());
  const events = drive(b.turn({ kind: 'move', moveId: 'gust' }), { grade: (ev) => (ev.role === 'strike' ? 'perfect' : 'plain') });
  assert.equal(events.find((e) => e.type === 'bond').bond, 100);
  assert.equal(b.options().surge.ready, true);
  assert.equal(drive(b.turn({ kind: 'surge' }))[0].type, 'use');
  assert.equal(ally.bond, 0, 'Surge spends all Bond');
  if (!b.over) assert.equal(drive(b.turn({ kind: 'surge' }))[0].type, 'invalid', 'no Surge without Bond');
  assert.equal(b.check({ kind: 'surge' }), 'bond not full');
});

test('move buttons show effectiveness against the creature out', () => {
  const b = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('pebblehorn', 5)] });
  drive(b.start());
  const gust = b.options().moves.find((m) => m.id === 'gust');
  assert.equal(gust.multiplier, types.wind.earth, 'wind beats earth');
  assert.ok(types.wind.earth > 1 && types.wind.grass < 1, 'wind wears stone, forests break the gale');
});

test('the foe shows its intent before the player chooses', () => {
  const b = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('bramblehog', 5)] });
  const events = drive(b.start());
  const intent = events.find((e) => e.type === 'intent');
  assert.ok(intent && intent.moveType, 'intent carries a type');
  assert.equal(b.options().intent.moveId, intent.moveId);
  const used = drive(b.turn({ kind: 'move', moveId: 'tackle' })).find((e) => e.type === 'use' && e.side === 'foe');
  assert.equal(used.moveId, intent.moveId, 'the foe does what it showed');
});

test('an ambush skips the foe\'s first action; a charge gives it one before you choose', () => {
  const ambush = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('bramblehog', 5)], opening: 'ambush' });
  drive(ambush.start());
  assert.ok(!drive(ambush.turn({ kind: 'move', moveId: 'tackle' })).some((e) => e.type === 'use' && e.side === 'foe'));
  const charged = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('bramblehog', 5)], opening: 'charged' });
  assert.ok(drive(charged.start()).some((e) => e.type === 'use' && e.side === 'foe'));
});

test('the catch chance rewards weakening, and timing multiplies it', () => {
  const full = catchChance({ maxHp: 30, hp: 30, catchRate: 150 }, rules);
  const low = catchChance({ maxHp: 30, hp: 1, catchRate: 150 }, rules);
  assert.ok(low > full * 2.5, `low ${low} vs full ${full}`);

  const chanceWith = (grade) => {
    const b = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('thistlewisp', 3)], rng: constant(0.99) });
    drive(b.start());
    return drive(b.turn({ kind: 'seal' }), { grade }).find((e) => e.type === 'seal-grade').chance;
  };
  assert.ok(Math.abs(chanceWith('perfect') / chanceWith('plain') - 1.5) < 0.01);
  assert.ok(Math.abs(chanceWith('resonant') / chanceWith('plain') - 1.25) < 0.01);
});

test('a seal that holds ends the battle with the creature caught', () => {
  const b = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('thistlewisp', 3)], rng: constant(0.01) });
  drive(b.start());
  const events = drive(b.turn({ kind: 'seal' }), { grade: 'perfect' });
  assert.equal(events.filter((e) => e.type === 'seal-shake').length, 3);
  assert.equal(b.result, 'sealed');
  assert.equal(b.caught.speciesId, 'thistlewisp');
  assert.equal(b.cards, 2);
  assert.ok(events.some((e) => e.type === 'xp'), 'sealing pays experience');
});

test('a seal that breaks spends the card and the turn', () => {
  const b = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('cragmaw', 12)], rng: constant(0.9) });
  drive(b.start());
  const events = drive(b.turn({ kind: 'seal' }));
  assert.ok(events.some((e) => e.type === 'seal-break'));
  assert.ok(events.some((e) => e.type === 'use' && e.side === 'foe'), 'the foe still acts');
  assert.equal(b.over, false);
});

test('fleeing ends the battle; roots stop it', () => {
  const b = battle({ party: [roster.create('zephling', 5)], foes: [roster.create('bramblehog', 5)], rng: constant(0.01) });
  drive(b.start());
  drive(b.turn({ kind: 'flee' }));
  assert.equal(b.result, 'fled');

  const rooted = roster.create('zephling', 5);
  const r = battle({ party: [rooted], foes: [roster.create('bramblehog', 5)] });
  drive(r.start());
  rooted.status = 'root';
  rooted.statusTurns = 3;
  assert.equal(r.options().flee, false);
  assert.equal(drive(r.turn({ kind: 'flee' }))[0].type, 'invalid');
});

test('burn and root tick at the end of the turn; root feeds the rooter', () => {
  const ally = roster.create('pebblehorn', 20);
  const foe = roster.create('bramblehog', 20);
  const b = battle({ party: [ally], foes: [foe] });
  drive(b.start());
  foe.status = 'burn'; foe.statusTurns = 3;
  ally.status = 'root'; ally.statusTurns = 3;
  foe.hp -= 5;
  const events = drive(b.turn({ kind: 'move', moveId: 'tackle' }));
  const ticks = events.filter((e) => e.type === 'status-tick');
  assert.deepEqual(ticks.map((e) => e.status).sort(), ['burn', 'root']);
  assert.ok(events.some((e) => e.type === 'drain' && e.side === 'foe'), 'the rooted ally feeds the foe');
});

test('victory pays experience; losing every creature is a defeat', () => {
  const champion = roster.create('zephling', 30);
  const strong = battle({ party: [champion], foes: [roster.create('thistlewisp', 2)] });
  drive(strong.start());
  const events = drive(strong.turn({ kind: 'move', moveId: 'strike' }));
  assert.equal(strong.result, 'win');
  assert.ok(events.some((e) => e.type === 'xp' && e.amount > 0));

  const weak = battle({ party: [roster.create('thistlewisp', 2)], foes: [roster.create('cragmaw', 30)] });
  drive(weak.start());
  let guard = 0;
  while (!weak.over && guard++ < 20) drive(weak.turn({ kind: 'move', moveId: 'gust' }));
  assert.equal(weak.result, 'lose');
});

test('when the active creature faints, the player picks the next one', () => {
  const party = [roster.create('thistlewisp', 2), roster.create('tuskit', 30)];
  const b = battle({ party, foes: [roster.create('cragmaw', 20)] });
  drive(b.start());
  let asked = null;
  let guard = 0;
  while (!asked && guard++ < 20) {
    drive(b.turn({ kind: 'move', moveId: b.ally.moves[0] }), { replace: (options) => { asked = options; return options[0].index; } });
  }
  assert.deepEqual(asked.map((o) => o.speciesId), ['tuskit']);
  assert.equal(b.ally.speciesId, 'tuskit');
  assert.equal(b.over, false);
});

test('battles count what evolution reads: move types, wins by time, zones, faints', () => {
  const ally = roster.create('zephling', 20);
  const b = battle({ party: [ally], foes: [roster.create('thistlewisp', 2)], context: { period: 'night', zone: 'mossglen' } });
  drive(b.start());
  b.st(ally).focus = rules.focus.max;
  drive(b.turn({ kind: 'move', moveId: 'gale-fang' }));
  assert.equal(b.result, 'win');
  assert.equal(ally.tallies.uses.wind, 1);
  assert.equal(ally.tallies.winsNight, 1);
  assert.equal(ally.tallies.zoneFights.mossglen, 1);

  const weak = roster.create('thistlewisp', 2);
  const lost = battle({ party: [weak], foes: [roster.create('cragmaw', 30)] });
  drive(lost.start());
  drive(lost.turn({ kind: 'move', moveId: 'gust' }));
  assert.equal(weak.tallies.fainted, 1);
});

test('evolution follows the branch the creature earned, and waits until one is met', () => {
  const night = roster.create('zephling', 13);
  night.tallies.winsNight = 2;
  night.xp = roster.xpForLevel(14) - 1;
  const b = battle({ party: [night], foes: [roster.create('thistlewisp', 2)], context: { period: 'night' } });
  drive(b.start());
  const events = drive(b.turn({ kind: 'move', moveId: 'quick-jab' }));
  const evolve = events.find((e) => e.type === 'evolve');
  assert.equal(evolve.from.speciesId, 'zephling');
  assert.equal(evolve.to.speciesId, 'duskmaw');
  assert.equal(night.speciesId, 'duskmaw');
  assert.ok(events.findIndex((e) => e.type === 'evolve') < events.findIndex((e) => e.type === 'end'));

  const fire = roster.create('cinderlet', 14);
  fire.tallies.uses = { fire: 12, neutral: 4 };
  assert.equal(roster.evolutionFor(fire), 'embercoil');
  const mixed = roster.create('cinderlet', 14);
  mixed.tallies.uses = { fire: 5, neutral: 11 };
  assert.equal(roster.evolutionFor(mixed), null, 'no branch met: it waits');
  assert.equal(roster.evolutionFor(roster.create('tuskit', 13)), null, 'too young');
  assert.equal(roster.evolutionFor(roster.create('tuskit', 14)), 'boulderhide');

  const progress = roster.evolutionProgress(mixed);
  assert.equal(progress.branches[1].name, 'Embercoil');
  assert.equal(progress.branches[1].met, false);
});

test('two earned paths are offered, and the one picked is the one taken', () => {
  // A Zephling that has fought at night AND used mostly wind moves has earned both branches.
  // Before the choice existed the first branch in the data silently won, which made Galefang
  // unreachable in practice: night falls within minutes of a new game.
  const both = () => {
    const m = roster.create('zephling', 13);
    m.tallies.winsNight = 2;
    m.tallies.uses = { wind: 12, neutral: 2 };
    m.xp = roster.xpForLevel(14) - 1;
    return m;
  };
  // Read directly: the third night win lands during the battle below, so count it here.
  const ready = both();
  ready.level = 14;
  ready.tallies.winsNight = 3;
  const earned = roster.evolutionChoices(ready);
  assert.deepEqual(earned.map((b) => b.to), ['duskmaw', 'galefang']);
  assert.ok(earned.every((b) => b.label && b.name), 'each path names itself and its condition');

  for (const want of ['duskmaw', 'galefang']) {
    const m = both();
    const b = battle({ party: [m], foes: [roster.create('thistlewisp', 2)], context: { period: 'night' } });
    drive(b.start());
    const events = drive(b.turn({ kind: 'move', moveId: 'quick-jab' }), { path: () => want });
    const asked = events.find((e) => e.type === 'choose-evolution');
    assert.equal(asked.options.length, 2, 'both paths offered');
    assert.equal(events.find((e) => e.type === 'evolve').to.speciesId, want);
    assert.equal(m.speciesId, want);
  }

  // One path earned: no question, it just happens.
  const only = roster.create('zephling', 13);
  only.tallies.uses = { wind: 12, neutral: 2 };
  only.xp = roster.xpForLevel(14) - 1;
  const b = battle({ party: [only], foes: [roster.create('thistlewisp', 2)], context: { period: 'day' } });
  drive(b.start());
  const events = drive(b.turn({ kind: 'move', moveId: 'quick-jab' }));
  assert.equal(events.some((e) => e.type === 'choose-evolution'), false);
  assert.equal(only.speciesId, 'galefang');
});

test('the same seed and the same timing give the same battle', () => {
  const run = () => {
    const b = new Battle({
      roster, rules, rng: mulberry32(42), cards: 2,
      party: [roster.create('cinderlet', 7), roster.create('tuskit', 7)], foes: [roster.create('bramblehog', 6)],
    });
    const log = drive(b.start());
    let guard = 0;
    while (!b.over && guard++ < 30) {
      log.push(...drive(b.turn({ kind: 'move', moveId: b.ally.moves[guard % b.ally.moves.length] }), { grade: () => (guard % 3 ? 'resonant' : 'perfect') }));
    }
    // Creature ids count up across runs; everything else must match.
    return JSON.stringify(log, (key, value) => (key === 'uid' ? undefined : value));
  };
  assert.equal(run(), run());
});

test('a fifth move asks which to forget: a picked slot, keep them all, or (no answer) the oldest', () => {
  // A Lv 10 Zephling knows exactly four moves and learns Updraft at 11.
  const setup = () => {
    const z = roster.create('zephling', 10);
    assert.deepEqual(z.moves, ['tackle', 'gust', 'quick-jab', 'razor-draft']);
    z.xp = roster.xpForLevel(11) - 1;
    const b = battle({ party: [z], foes: [roster.create('thistlewisp', 10)] });
    b.participants.add(0);
    return { z, b };
  };

  let { z, b } = setup();
  let asked = null;
  let events = drive(b.awardXp(), { forget: (ev) => { asked = ev; return 1; } });
  assert.equal(asked.moveId, 'updraft');
  assert.deepEqual(asked.options.map((o) => o.id), ['tackle', 'gust', 'quick-jab', 'razor-draft']);
  assert.deepEqual(z.moves, ['tackle', 'updraft', 'quick-jab', 'razor-draft'], 'the new move takes the forgotten slot');
  assert.equal(events.find((e) => e.type === 'learn').replaced, roster.move('gust').name);

  ({ z, b } = setup());
  events = drive(b.awardXp(), { forget: () => -1 });
  assert.deepEqual(z.moves, ['tackle', 'gust', 'quick-jab', 'razor-draft'], 'kept the old moves');
  assert.ok(events.some((e) => e.type === 'learn-skipped' && e.moveId === 'updraft'));

  ({ z, b } = setup());
  drive(b.awardXp());
  assert.deepEqual(z.moves, ['gust', 'quick-jab', 'razor-draft', 'updraft'], 'no answer forgets the oldest, as before');
});
