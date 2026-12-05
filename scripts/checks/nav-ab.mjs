// UPGRADE-PLAN step 4: does the Recast nav mesh (?nav, src/world/nav.js) make creatures better at
// getting round things? A/B inside one session (nav on = the built mesh, off = the same creature with
// nav null, steering straight as before):
//  1. Charge round a house: an aggressive creature beside a house's long wall, the apprentice just
//     beyond the far wall (sight forced clear, as wild-sight 'around'). Reached = engaged.
//  2. Companion round a house: companion on one side, apprentice placed on the other, 12 s of updates.
//     Arrived = within 1.5 m of its slot.
//  3. Path coverage: random walkable pairs 15-60 m apart in each zone, share with a path.
//  4. Cost: build ms, ms per path query; shader programs unchanged.
//   node scripts/browser.mjs scripts/checks/nav-ab.mjs "http://localhost:5180/?notitle&nav"
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.nav', 60000).catch(() => {});
  return page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    if (!g.nav) return { pass: false, error: 'no nav (open with ?nav)' };
    const prog = () => { const p = g.gfx.renderer._pipelines.programs; return { vertex: p.vertex.size, fragment: p.fragment.size }; };
    await new Promise((r) => setTimeout(r, 1500));
    const before = prog();
    g.loop.stop(); g.physics.step(1 / 60);
    const V = g.THREE.Vector3, nav = g.nav, P = g.player;
    for (const c of [...g.wild.creatures]) g.wild.remove(c);
    g.wild.enabled = false; P.crouching = false; P.velocity.set(0, 0, 0);
    const at = (h, u, v) => { const c = Math.cos(h.yaw), s = Math.sin(h.yaw); const x = h.x + u * c + v * s, z = h.z - u * s + v * c; return new V(x, g.field.heightAt(x, z), z); };
    const putPlayer = (p, facing = 0) => { P.placeAt(p, facing); g.physics.step(1 / 60); };
    const houses = g.village.footprints.filter((h) => Math.min(h.hw, h.hd) > 2.2);

    // 1. Charge round a house (both sides of every house).
    const charge = (h, cp, goal, useNav) => {
      putPlayer(goal);
      const c = g.wild.spawnAt('tuskit', 3, cp, 'aggressive');
      c.nav = useNav ? nav : null;
      c.lineOfSight = () => true; c.facing = Math.atan2(goal.x - cp.x, goal.z - cp.z);
      c.aware = true; c.noticed = 1; c.set('charge'); c.lastSeen = goal.clone(); c.unseen = 0; c.sensed = c.senses(P);
      let t = 0, reached = null;
      for (let k = 0; k < 30 * 12; k += 1) { c.update(1 / 30, P); t += 1 / 30; if (c.engaged) { reached = +t.toFixed(2); break; } if (c.state !== 'charge') break; }
      const out = { reached, endState: c.state }; g.wild.remove(c); return out;
    };
    const charges = { on: [], off: [] };
    for (const h of houses) for (const sgn of [1, -1]) {
      const long = h.hw > h.hd;
      const cp = long ? at(h, 0.3 * sgn, -sgn * (h.hd + 1.5)) : at(h, -sgn * (h.hw + 1.5), 0.3 * sgn);
      const goal = long ? at(h, 0, sgn * (h.hd + 3)) : at(h, sgn * (h.hw + 3), 0);
      charges.on.push(charge(h, cp, goal, true)); charges.off.push(charge(h, cp, goal, false));
    }
    const sum = (list) => { const r = list.filter((x) => x.reached !== null); return { runs: list.length, reached: r.length, meanTime: r.length ? +(r.reduce((a, x) => a + x.reached, 0) / r.length).toFixed(2) : null }; };

    // 2. Companion round a house.
    const C = g.companion;
    const follow = (h, sgn, useNav) => {
      const long = h.hw > h.hd;
      const pp = long ? at(h, 0, sgn * (h.hd + 2.5)) : at(h, sgn * (h.hw + 2.5), 0);
      const cp = long ? at(h, 0, -sgn * (h.hd + 2)) : at(h, -sgn * (h.hw + 2), 0);
      putPlayer(pp, Math.atan2(pp.x - h.x, pp.z - h.z));
      C.nav = useNav ? nav : null; C.navMemo = {};
      C.position.copy(cp); C.speed = 0;
      let t = 0, arrived = null, minD = Infinity;
      for (let k = 0; k < 30 * 12; k += 1) {
        C.update(1 / 30); t += 1 / 30;
        const s = C.slot(); const d = Math.hypot(s.x - C.position.x, s.z - C.position.z); minD = Math.min(minD, d);
        if (d < 1.5) { arrived = +t.toFixed(2); break; }
      }
      return { arrived, minD: +minD.toFixed(2) };
    };
    const follows = { on: [], off: [] };
    for (const h of houses) for (const sgn of [1, -1]) { follows.on.push(follow(h, sgn, true)); follows.off.push(follow(h, sgn, false)); }
    C.nav = nav;
    const fsum = (list) => { const r = list.filter((x) => x.arrived !== null); return { runs: list.length, arrived: r.length, meanTime: r.length ? +(r.reduce((a, x) => a + x.arrived, 0) / r.length).toFixed(2) : null }; };

    // 3. Path coverage per zone (both ends on walkable ground by the creatures' own test).
    const probe = g.wild.spawnAt('tuskit', 3, new V(0, 0, 0), 'docile');
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const zones = await (await fetch('/data/hearthvale.json')).json();
    const coverage = {}; let qms = 0, qn = 0;
    for (const z of zones.zones) {
      const pt = () => { for (let k = 0; k < 200; k += 1) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()); const x = z.centre[0] + Math.cos(a) * r * z.radius[0], y = z.centre[1] + Math.sin(a) * r * z.radius[1]; if (probe.walkable(x, y)) return { x, y: g.field.heightAt(x, y), z: y }; } return null; };
      let ok = 0, n = 0;
      for (let k = 0; k < 40; k += 1) {
        const a = pt(), b = pt(); if (!a || !b) continue; const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 15 || d > 60) continue;
        const t0 = performance.now(); const l = nav.pathLength(a, b); qms += performance.now() - t0; qn += 1;
        n += 1; if (l !== null) ok += 1;
      }
      coverage[z.id] = n ? +(ok / n).toFixed(2) : null;
    }
    g.wild.remove(probe);

    g.wild.enabled = true; g.loop.start();
    await new Promise((r) => setTimeout(r, 1500));
    const after = prog();
    const ch = { on: sum(charges.on), off: sum(charges.off) }, fo = { on: fsum(follows.on), off: fsum(follows.off) };
    const checks = {
      chargeBetter: ch.on.reached > ch.off.reached || (ch.on.reached === ch.off.reached && ch.on.meanTime <= ch.off.meanTime),
      followBetter: fo.on.arrived > fo.off.arrived || (fo.on.arrived === fo.off.arrived && fo.on.meanTime <= fo.off.meanTime),
      programs: before.vertex === after.vertex && before.fragment === after.fragment,
    };
    return { pass: Object.values(checks).every(Boolean), checks, build: { ...nav.stats, ms: +nav.stats.ms.toFixed(0), readyAfter: g.timings.nav, bootTotal: g.timings.total }, msPerQuery: +(qms / Math.max(1, qn)).toFixed(3),
      charge: ch, follow: fo, coverage, chargeRuns: charges, followRuns: follows, programs: { before, after } };
  })()`, 280000);
}
