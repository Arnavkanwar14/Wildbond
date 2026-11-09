// Creatures as data: species, level, experience, HP, moves, Bond and status. No three.js and no
// data imports - the tables come in through the Roster - so the battle engine, the game and the
// Node tests all share exactly this code.

// Unique across sessions: saved creatures keep their ids after a reload.
const newUid = (speciesId) => `${speciesId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export class Roster {
  /**
   * @param {object} tables
   * @param {object} tables.designs species id -> { name, type } (the creature design files)
   * @param {object} tables.stats data/species-stats.json
   * @param {object} tables.moves data/moves.json
   * @param {object} tables.types data/types.json
   * @param {object} tables.progression data/progression.json
   */
  constructor({ designs, stats, moves, types, progression, evolution = {} }) {
    this.designs = designs;
    this.table = stats;
    this.moves = moves;
    this.types = types;
    this.progression = progression;
    this.evolution = evolution;
  }

  species(id) {
    const base = this.table[id];
    const design = this.designs[id];
    if (!base || !design) throw new Error(`unknown species "${id}"`);
    return { id, name: design.name, type: design.type, ...base };
  }

  move(id) {
    const move = this.moves[id];
    if (!move) throw new Error(`unknown move "${id}"`);
    return { id, priority: 0, ...move };
  }

  typeMultiplier(moveType, targetType) {
    return this.types[moveType]?.[targetType] ?? 1;
  }

  /** Stats at the creature's current level. */
  stats(monster) {
    const s = this.species(monster.speciesId);
    const p = this.progression;
    // `boost` raises a guardian's stats between its phases; HP is left alone.
    const boost = monster.boost ?? 1;
    const stat = (base) => Math.floor(((p.stat.scale * base * monster.level) / p.stat.div + p.stat.add) * boost);
    return {
      hp: Math.floor((p.hp.scale * s.hp * monster.level) / p.hp.div) + monster.level * p.hp.levelAdd + p.hp.add,
      atk: stat(s.atk),
      def: stat(s.def),
      spd: stat(s.spd),
    };
  }

  /** Total experience that reaching `level` costs: the plan's cubic curve. */
  xpForLevel(level) {
    return Math.round(level ** this.progression.xpExponent);
  }

  /** What a species knows at a level: the latest `maxMoves` moves it has learned. */
  movesAt(speciesId, level) {
    const learned = this.species(speciesId).learnset.filter(([at]) => at <= level).map(([, id]) => id);
    return [...new Set(learned)].slice(-this.progression.maxMoves);
  }

  create(speciesId, level) {
    const monster = {
      uid: newUid(speciesId),
      speciesId,
      level,
      xp: this.xpForLevel(level),
      hp: 0,
      moves: this.movesAt(speciesId, level),
      bond: 0,
      status: null,
      statusTurns: 0,
      tallies: null,
    };
    this.normalize(monster);
    monster.hp = this.stats(monster).hp;
    return monster;
  }

  /** Fills in fields a saved creature may predate. What evolution reads lives in `tallies`. */
  normalize(monster) {
    monster.tallies = {
      uses: {}, wins: 0, winsDay: 0, winsNight: 0, winsRain: 0, fainted: 0, zoneFights: {}, perfects: 0,
      ...(monster.tallies || {}),
    };
    monster.bond ??= 0;
    monster.status ??= null;
    monster.statusTurns ??= 0;
    return monster;
  }

  /** One branch's progress: its current value, the target, and whether it is met. */
  branchProgress(monster, branch) {
    const t = monster.tallies;
    switch (branch.stat) {
      case 'typeShare': {
        const total = Object.values(t.uses).reduce((sum, n) => sum + n, 0);
        const share = total ? (t.uses[branch.type] || 0) / total : 0;
        return { value: share, target: branch.atLeast, uses: total, minUses: branch.minUses, met: total >= branch.minUses && share >= branch.atLeast };
      }
      case 'zoneFights': {
        const value = t.zoneFights[branch.zone] || 0;
        return { value, target: branch.atLeast, met: value >= branch.atLeast };
      }
      case 'neverFainted':
        return { value: t.fainted, target: 0, met: t.fainted === 0 };
      default: {
        const value = t[branch.stat] || 0;
        return { value, target: branch.atLeast, met: value >= branch.atLeast };
      }
    }
  }

  /** Every branch of a creature's evolution with its progress, for the journal; null if none. */
  evolutionProgress(monster) {
    const e = this.evolution[monster.speciesId];
    if (!e) return null;
    return {
      level: e.level,
      branches: e.branches.map((b) => ({ to: b.to, name: this.designs[b.to]?.name ?? b.to, label: b.label, stat: b.stat, ...this.branchProgress(monster, b) })),
    };
  }

  /**
   * Every branch the creature has earned right now, in data order. More than one can be met at
   * once - most creatures use their own type often enough to meet a typeShare branch while also
   * meeting a weather or night one - so the battle asks the player which path to take rather than
   * silently taking the first, which made the second branch of a line unreachable.
   */
  evolutionChoices(monster) {
    const e = this.evolution[monster.speciesId];
    if (!e || monster.level < e.level) return [];
    return e.branches.filter((b) => this.branchProgress(monster, b).met)
      .map((b) => ({ to: b.to, label: b.label, name: this.designs[b.to]?.name ?? b.to, type: this.designs[b.to]?.type }));
  }

  /** The species it evolves into right now, or null; the first earned branch. */
  evolutionFor(monster) {
    return this.evolutionChoices(monster)[0]?.to ?? null;
  }

  /** Changes species, keeping level, moves, Bond and tallies; HP grows with max HP. */
  evolve(monster, to, { ask = false } = {}) {
    const before = this.stats(monster).hp;
    monster.speciesId = to;
    const after = this.stats(monster).hp;
    monster.hp = Math.min(after, monster.hp + Math.max(0, after - before));
    return this.learnAt(monster, to, ask);
  }

  /**
   * The moves `speciesId` learns at the monster's current level. With room, each is added. With
   * four known, the oldest is forgotten - or, with `ask`, nothing changes and the entry comes back
   * `pending` for the battle to ask which move to forget (then `learn()` applies the answer).
   */
  learnAt(monster, speciesId, ask) {
    const learned = [];
    for (const [at, moveId] of this.species(speciesId).learnset) {
      if (at !== monster.level || monster.moves.includes(moveId)) continue;
      if (ask && monster.moves.length >= this.progression.maxMoves) { learned.push({ moveId, replaced: null, pending: true }); continue; }
      learned.push(this.learn(monster, moveId, 0));
    }
    return learned;
  }

  /**
   * Teaches `moveId`. With a full list, `forget` is the index of the move to drop (the oldest is
   * 0) or -1 to keep the old moves and not learn it. The new move takes the forgotten one's slot,
   * so the rest keep their place on the wheel.
   */
  learn(monster, moveId, forget = 0) {
    if (monster.moves.length < this.progression.maxMoves) { monster.moves.push(moveId); return { moveId, replaced: null }; }
    if (forget < 0 || forget >= monster.moves.length) return { moveId, replaced: null, skipped: true };
    const replaced = monster.moves[forget];
    if (forget === 0) { monster.moves.shift(); monster.moves.push(moveId); } else monster.moves[forget] = moveId;
    return { moveId, replaced };
  }

  heal(monster) {
    monster.hp = this.stats(monster).hp;
    monster.status = null;
    monster.statusTurns = 0;
  }

  /** Experience for defeating or sealing a creature. */
  xpReward(foe) {
    return Math.max(1, Math.floor((this.species(foe.speciesId).xpYield * foe.level) / this.progression.xpReward.div));
  }

  /**
   * Adds experience and levels up as far as it pays for. Current HP rises with max HP. New moves
   * arrive in level order; with a full list the oldest is forgotten, unless `ask` leaves them
   * `pending` for the battle to let the player choose (see learnAt).
   * @returns {{level:number, learned:{moveId:string, replaced:(string|null), pending?:boolean}[]}[]}
   */
  gainXp(monster, amount, { ask = false } = {}) {
    const levels = [];
    monster.xp += amount;
    while (monster.level < this.progression.maxLevel && monster.xp >= this.xpForLevel(monster.level + 1)) {
      const before = this.stats(monster).hp;
      monster.level += 1;
      monster.hp += this.stats(monster).hp - before;
      levels.push({ level: monster.level, learned: this.learnAt(monster, monster.speciesId, ask) });
    }
    return levels;
  }
}
