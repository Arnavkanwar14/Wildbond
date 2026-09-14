// Creatures as data: species, level, experience, HP, moves, Bond and status. No three.js and no
// data imports - the tables come in through the Roster - so the battle engine, the game and the
// Node tests all share exactly this code.

let nextUid = 1;

export class Roster {
  /**
   * @param {object} tables
   * @param {object} tables.designs species id -> { name, type } (the creature design files)
   * @param {object} tables.stats data/species-stats.json
   * @param {object} tables.moves data/moves.json
   * @param {object} tables.types data/types.json
   * @param {object} tables.progression data/progression.json
   */
  constructor({ designs, stats, moves, types, progression }) {
    this.designs = designs;
    this.table = stats;
    this.moves = moves;
    this.types = types;
    this.progression = progression;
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
    const stat = (base) => Math.floor((p.stat.scale * base * monster.level) / p.stat.div) + p.stat.add;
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
      uid: `${speciesId}-${nextUid++}`,
      speciesId,
      level,
      xp: this.xpForLevel(level),
      hp: 0,
      moves: this.movesAt(speciesId, level),
      bond: 0,
      status: null,
      statusTurns: 0,
    };
    monster.hp = this.stats(monster).hp;
    return monster;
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
   * arrive in level order; with a full list the oldest is forgotten (the Stage 6 journal will let
   * the player choose).
   * @returns {{level:number, learned:{moveId:string, replaced:(string|null)}[]}[]}
   */
  gainXp(monster, amount) {
    const levels = [];
    monster.xp += amount;
    while (monster.level < this.progression.maxLevel && monster.xp >= this.xpForLevel(monster.level + 1)) {
      const before = this.stats(monster).hp;
      monster.level += 1;
      monster.hp += this.stats(monster).hp - before;
      const learned = [];
      for (const [at, moveId] of this.species(monster.speciesId).learnset) {
        if (at !== monster.level || monster.moves.includes(moveId)) continue;
        const replaced = monster.moves.length >= this.progression.maxMoves ? monster.moves.shift() : null;
        monster.moves.push(moveId);
        learned.push({ moveId, replaced });
      }
      levels.push({ level: monster.level, learned });
    }
    return levels;
  }
}
