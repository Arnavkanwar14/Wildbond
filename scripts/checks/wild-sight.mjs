// Wild creature perception and stuck guard (src/actors/wild.js, data/behaviour.json sight/memory/stuck).
// 1. Sight: a creature facing the apprentice within range does NOT see him through a house
//    (he stands behind it), and DOES see him in the open (same distance, nothing between).
// 2. Stuck: a charging creature that cannot reach him (he is inside a house) gives up within
//    stuck.maxTime + 2 s. Its line of sight is forced clear here so the stuck guard, not the
//    memory, is what ends the charge. Beyond a long wall it either finds the way round or gives up.
// 3. Memory: a charging creature that loses sight chases the last place it saw him, then gives up.
// Programs (shader pipelines) must not change.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('!location.search.includes("nav") || window.wildbond.nav', 60000);   // ?nav: the mesh arrives from its worker
  return page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    const prog = () => { const p = g.gfx.renderer._pipelines.programs; return { vertex: p.vertex.size, fragment: p.fragment.size }; };
    const before = prog();
    g.loop.stop(); g.physics.step(1 / 60);
    const V = g.THREE.Vector3; const beh = await (await fetch('/data/behaviour.json')).json();

    for (const c of [...g.wild.creatures]) g.wild.remove(c);
    g.wild.enabled = false;
    const P = g.player; P.crouching = false; P.velocity.set(0, 0, 0);
    const at = (h, u, v) => { const c = Math.cos(h.yaw), s = Math.sin(h.yaw); const x = h.x + u * c + v * s, z = h.z - u * s + v * c; return new V(x, g.field.heightAt(x, z), z); };
    const putPlayer = (p) => { P.placeAt(p, 0); g.physics.step(1 / 60); };
    const face = (c, p) => { c.facing = Math.atan2(p.x - c.position.x, p.z - c.position.z); c.group.rotation.y = c.facing; };
    const houses = g.village.footprints.filter((h) => Math.min(h.hw, h.hd) > 1.5);
    const sight = [];
    for (const h of houses) {
      // Behind the house along its depth axis; creature in front of the near wall.
      const cp = at(h, 0, -(h.hd + 3)), behind = at(h, 0, h.hd + 5);
      const c = g.wild.spawnAt('tuskit', 3, cp, 'aggressive');
      putPlayer(behind); face(c, behind);
      const dist = Math.hypot(behind.x - cp.x, behind.z - cp.z);
      const throughHouse = c.senses(P).seen;
      // The open: same distance on the other side of the creature, facing away from the house.
      const open = at(h, 0, -(h.hd + 3) - dist); putPlayer(open); face(c, open);
      const inOpen = c.senses(P).seen;
      // Noticing over time from behind the house (1.5 s of updates, creature kept facing him).
      putPlayer(behind); c.noticed = 0; c.aware = false; c.sensed = null;
      for (let k = 0; k < 45; k += 1) { face(c, behind); c.set('graze'); c.update(1 / 30, P); }
      const awareBehind = c.aware;
      g.wild.remove(c);
      sight.push({ house: houses.indexOf(h), dist: +dist.toFixed(1), throughHouse, inOpen, awareBehind });
    }
    // Stuck: a charge at a player it cannot reach (he stands inside a house; sight forced clear,
    // so only the stuck guard can end it) must give up. 'Around': he stands beyond the house's
    // long wall - the creature may find the way round (engage) or give up, but must not hang.
    const charge = (h, cp, goal) => {
      putPlayer(goal);
      const c = g.wild.spawnAt('tuskit', 3, cp, 'aggressive');
      c.lineOfSight = () => true; face(c, goal);
      c.aware = true; c.noticed = 1; c.set('charge'); c.lastSeen = goal.clone(); c.unseen = 0; c.sensed = c.senses(P);
      let t = 0, endedAt = null, engagedAt = null; const start = c.position.clone();
      for (let k = 0; k < 30 * 10; k += 1) {
        c.update(1 / 30, P); t += 1 / 30;
        if (c.engaged && engagedAt === null) engagedAt = +t.toFixed(2);
        if (c.state !== 'charge') { endedAt = +t.toFixed(2); break; }
      }
      const out = { house: houses.indexOf(h), endedAt, engagedAt, endState: c.state, stuckCount: c.stuckCount ?? 0, moved: +c.position.distanceTo(start).toFixed(1) };
      g.wild.remove(c); return out;
    };
    const stuckRuns = [], aroundRuns = [];
    for (const h of houses.filter((q) => Math.min(q.hw, q.hd) > 2.2).slice(0, 4)) {
      const long = h.hw > h.hd;
      const cp = long ? at(h, 0.3, -(h.hd + 1.5)) : at(h, -(h.hw + 1.5), 0.3);
      stuckRuns.push(charge(h, cp, at(h, 0, 0)));
      aroundRuns.push(charge(h, cp, long ? at(h, 0, h.hd + 3) : at(h, h.hw + 3, 0)));
    }
    // Memory: charge with sight broken (player behind a house) -> runs to lastSeen, then gives up.
    const memRuns = [];
    for (const h of houses.slice(0, 4)) {
      const cp = at(h, -(h.hw + 6), -(h.hd + 4)), behind = at(h, 0, h.hd + 4);
      const seenAt = at(h, -(h.hw + 3), -(h.hd + 2));   // where it last saw him, in the open
      putPlayer(behind);
      const c = g.wild.spawnAt('tuskit', 3, cp, 'aggressive');
      c.aware = true; c.noticed = 1; c.set('charge'); c.lastSeen = seenAt.clone(); c.unseen = 0; c.sensed = { dist: Math.hypot(behind.x - cp.x, behind.z - cp.z), seen: false }; c.senseTimer = 99;
      let t = 0, endedAt = null, minToSeen = Infinity;
      for (let k = 0; k < 30 * 10; k += 1) {
        c.update(1 / 30, P); t += 1 / 30;
        minToSeen = Math.min(minToSeen, Math.hypot(c.position.x - seenAt.x, c.position.z - seenAt.z));
        if (c.state !== 'charge') { endedAt = +t.toFixed(2); break; }
      }
      memRuns.push({ house: houses.indexOf(h), endedAt, minToLastSeen: +minToSeen.toFixed(2), engaged: c.engaged });
      g.wild.remove(c);
    }
    g.wild.enabled = true; g.loop.start();
    await new Promise((r) => setTimeout(r, 1500));
    const after = prog();
    const limit = beh.stuck.maxTime + 2;   // + the run in to the wall and the odd half-metre gained along it
    const pass = {
      notSeenThroughHouses: sight.every((s) => !s.throughHouse && !s.awareBehind),
      seenInOpen: sight.filter((s) => s.inOpen).length >= Math.ceil(sight.length * 0.75),
      stuckGivesUp: stuckRuns.length > 0 && stuckRuns.every((r) => r.endedAt !== null && r.stuckCount > 0 && r.endedAt <= limit && r.engagedAt === null),
      aroundNoHang: aroundRuns.every((r) => r.endedAt !== null || r.engagedAt !== null),
      memoryGivesUp: memRuns.every((r) => r.endedAt !== null && r.endedAt <= beh.memory.time + 1),
      programs: before.vertex === after.vertex && before.fragment === after.fragment,
    };
    return { pass: Object.values(pass).every(Boolean), checks: pass, sight, stuckRuns, aroundRuns, stuckLimit: limit, memRuns, programs: { before, after } };
  })()`, 240000);
}
