// The battle tables, loaded the Vite way. The engine and roster take them as arguments so the
// Node tests can load the same JSON from disk.
import rules from '../../data/battle.json';
import stage from '../../data/arena.json';
import moves from '../../data/moves.json';
import stats from '../../data/species-stats.json';
import types from '../../data/types.json';
import progression from '../../data/progression.json';
import starters from '../../data/creatures.json';
import wild from '../../data/creatures-wild.json';
import evolution from '../../data/evolution.json';
import { Roster } from '../game/monster.js';

export const roster = new Roster({ designs: { ...starters.species, ...wild.species }, stats, moves, types, progression, evolution });
export { rules, stage, progression };
