// NEXT-LEVEL plan, track 4b evidence (read-only, Node, no browser): measures the world from its
// data. Points of interest along each road and the gaps between them (metres, seconds at walk
// and run speed), the route to each gate from the spawn, what each zone holds, and road ends
// with nothing at them.
//   node scripts/checks/nl-world-probe.mjs
import { readFileSync } from 'node:fs';
const load = (name) => JSON.parse(readFileSync(new URL('../../data/' + name + '.json', import.meta.url), 'utf8'));
const H = load('hearthvale'); const L = load('landmarks'); const E = load('errands'); const S = load('spawns');
const N = load('npcs'); const Q = load('quests'); const G = load('gates'); const EV = load('evolution');
const P = load('physics'); const A = load('apprentice');
const find = (o, keys) => { for (const k of keys) { const v = k.split('.').reduce((x, p) => (x == null ? x : x[p]), o); if (typeof v === 'number') return v; } return null; };
const WALK = find(P, ['walkSpeed', 'character.walkSpeed', 'player.walk', 'move.walk']) ?? find(A, ['walkSpeed', 'speed.walk', 'move.walk']) ?? 3.6;
const RUN = find(P, ['runSpeed', 'character.runSpeed', 'player.run', 'move.run']) ?? find(A, ['runSpeed', 'speed.run', 'move.run']) ?? 7.6;

const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const zoneAt = (p) => { let best = null, bv = Infinity; for (const z of H.zones) { const v = Math.hypot((p[0] - z.centre[0]) / z.radius[0], (p[1] - z.centre[1]) / z.radius[1]); if (v < bv) { bv = v; best = z; } } return bv <= 1.25 ? best.id : 'between'; };

// Every point of interest the data places in the world.
const pois = [];
const add = (kind, name, at) => pois.push({ kind, name, at, zone: zoneAt(at) });
add('hearth', 'Emberwick hearth', H.plazas[0].centre);
for (const v of N.villagers) add('villager', v.name, v.at);
for (const w of L.waystones.list) add('waystone', w.name, w.at);
for (const g of H.gates) add('gate', g.name, g.position);
add('landmark', 'Mossglen ruins', L.ruins.at);
add('landmark', 'Sealed Shrine', L.shrine.at);
for (const e of E.list) if (e.goal.at) add('errand item', e.goal.item, e.goal.at);
// Road junctions get a signpost (scatter.js): any road vertex shared by two roads.
const key = (p) => p.join(',');
const seen = {}; for (const r of H.roads) for (const p of [r.points[0], r.points[r.points.length - 1]]) (seen[key(p)] ??= []).push(r.id);
for (const [k, ids] of Object.entries(seen)) if (ids.length > 1) add('junction', 'signpost ' + ids.join('+'), k.split(',').map(Number));

// Project a point onto a road polyline: distance along it and distance off it.
const along = (road, p) => {
  let acc = 0, best = { off: Infinity, s: 0 };
  for (let i = 0; i < road.points.length - 1; i += 1) {
    const a = road.points[i], b = road.points[i + 1], len = d(a, b);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const off = d(p, q);
    if (off < best.off) best = { off, s: acc + len * t };
    acc += len;
  }
  return { ...best, length: acc };
};
const NEAR = 25; // a POI within this many metres of a road counts as "on" it (visible from it)
const roads = H.roads.map((r) => {
  const length = along(r, r.points[0]).length;
  const on = pois.map((p) => ({ ...p, ...along(r, p.at) })).filter((p) => p.off <= NEAR).sort((x, y) => x.s - y.s);
  const marks = [{ name: 'start', s: 0 }, ...on, { name: 'end', s: length }];
  const gaps = [];
  for (let i = 0; i < marks.length - 1; i += 1) { const g = marks[i + 1].s - marks[i].s; if (g > 1) gaps.push({ from: marks[i].name, to: marks[i + 1].name, m: Math.round(g), walkS: Math.round(g / WALK), runS: Math.round(g / RUN) }); }
  const end = r.points[r.points.length - 1];
  const endPoi = pois.filter((p) => d(p.at, end) <= NEAR).map((p) => p.name);
  return { id: r.id, length: Math.round(length), walkS: Math.round(length / WALK), runS: Math.round(length / RUN), pois: on.map((p) => `${p.name}@${Math.round(p.s)}m`), longestGap: gaps.sort((x, y) => y.m - x.m)[0], meanGap: Math.round(length / Math.max(1, on.length + 1)), endsAt: end, endZone: zoneAt(end), endPoi };
});

// Routes from the spawn, along the roads (hand-listed: the road graph is a small tree).
const R = Object.fromEntries(H.roads.map((r) => [r.id, r]));
const pathLen = (pts) => pts.reduce((s, p, i) => (i ? s + d(pts[i - 1], p) : 0), 0);
const upTo = (road, p) => along(road, p).s;
const routes = {
  brambles: d(H.spawn, R['meadow-road'].points[0]) + pathLen(R['meadow-road'].points) + upTo(R['bridge-road'], H.gates[0].position),
  boulders: d(H.spawn, R['meadow-road'].points[0]) + pathLen(R['meadow-road'].points) + upTo(R['cliff-road'], H.gates[1].position),
  gustbridge: d(H.spawn, R['meadow-road'].points[0]) + pathLen(R['meadow-road'].points) + upTo(R['cliff-road'], H.gates[2].position),
};
const direct = Object.fromEntries(H.gates.map((g) => [g.id, Math.round(d(H.spawn, g.position))]));
const gates = Object.fromEntries(Object.entries(routes).map(([k, m]) => [k, { roadM: Math.round(m), walkS: Math.round(m / WALK), runS: Math.round(m / RUN), straightM: direct[k] }]));

// What each zone holds.
const zones = H.zones.map((z) => {
  const here = pois.filter((p) => p.zone === z.id);
  const sp = S.zones[z.id]?.entries ?? [];
  const area = Math.round(Math.PI * z.radius[0] * z.radius[1]);
  const count = (k) => here.filter((p) => p.kind === k).length;
  const errands = E.list.filter((e) => (e.goal.at && zoneAt(e.goal.at) === z.id) || sp.some((s) => s.species === e.goal.species)).map((e) => e.id);
  const things = here.length + sp.length;
  return { id: z.id, areaM2: area, levels: z.levels, species: sp.map((s) => `${s.species}(${s.time})`), waystones: count('waystone'), gates: count('gate'), landmarks: count('landmark'), villagers: count('villager'), errandGoals: errands, questSteps: Q.steps.filter((s) => (s.gate && zoneAt(H.gates.find((g) => g.id === s.gate).position) === z.id) || (s.at && zoneAt(s.at) === z.id)).map((s) => s.id), fixedPois: here.length, per10kM2: +(here.length / (area / 10000)).toFixed(2), thingsToDo: things };
});

// Long-term goals the data already holds.
const wildIds = Object.keys(load('creatures-wild').species), starterIds = Object.keys(load('creatures').species);
const spawnable = new Set(Object.values(S.zones).flatMap((z) => z.entries.map((e) => e.species)));
const evo = Object.entries(EV).filter(([k]) => k[0] !== '_');
const out = {
  speeds: { WALK, RUN }, world: { size: H.size, poiCount: pois.length },
  roads, gates, zones,
  questSteps: Q.steps.length, errands: E.list.length,
  collecting: { species: wildIds.length + starterIds.length, spawnInWild: spawnable.size, evolutionOnly: evo.reduce((s, [, v]) => s + v.branches.length, 0), neverObtainable: [...wildIds, ...starterIds].filter((id) => !spawnable.has(id) && !evo.some(([, v]) => v.branches.some((b) => b.to === id)) && !['cinderlet', 'tuskit', 'zephling'].includes(id)) },
  levels: { zoneMax: Math.max(...H.zones.map((z) => z.levels?.[1] ?? 0)), guardian: load('guardian').level, midEvolve: EV.cinderlet.level, finalEvolve: EV.embercoil.level, wildEvolve: EV.thistlewisp.level },
};
console.log(JSON.stringify(out, null, 1));
