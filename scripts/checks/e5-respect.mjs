// E5: 10 wandering creatures spawned between Emberwick's houses, 60 s simulated; none may end
// inside a building footprint. Runs once with the wall test off (baseline) and once on.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('!location.search.includes("nav") || window.wildbond.nav', 60000);   // ?nav: the mesh arrives from its worker
  return page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop(); g.physics.step(1 / 60);
    const V = g.THREE.Vector3; g.player.placeAt(new V(150, g.field.heightAt(150, 110), 110), 0);
    const fp = g.village.footprints;
    const inside = (p) => fp.find((h) => { const dx = p.x - h.x, dz = p.z - h.z, c = Math.cos(h.yaw), s = Math.sin(h.yaw);
      return Math.abs(dx * c - dz * s) < h.hw - 0.3 && Math.abs(dx * s + dz * c) < h.hd - 0.3; });
    const run = (withWalls) => {
      for (const c of [...g.wild.creatures]) g.wild.remove?.(c);
      g.wild.enabled = false;
      const phys = g.wild.physics;
      const made = [];
      for (let i = 0; i < 10; i += 1) {
        const h = fp[i % fp.length]; const a = i * 2.1;
        const R = Math.hypot(h.hw, h.hd) + 1.2; const x = h.x + Math.cos(a) * R, z = h.z + Math.sin(a) * R;
        const c = g.wild.spawnAt('tuskit', 3, new V(x, 0, z), 'docile'); c.physics = withWalls ? phys : null;
        c.t = { ...c.t, wanderRadius: 14, walk: 1.6 }; made.push(c);
      }
      const startIn = made.filter((c) => inside(c.position)).length;
      const start = made.map((c) => c.position.clone());
      const entered = new Set(); let walked = 0;
      for (let k = 0; k < 60 * 30; k += 1) {
        // Wandering keeps pointing each creature back through the village: reset targets toward
        // the nearest house now and then so the test actually pushes them at walls.
        if (k % 90 === 0) for (const c of made) { const h = fp[Math.floor(Math.random() * fp.length)]; c.target = new V(h.x, 0, h.z); c.set?.('wander'); }
        g.wild.update(1 / 30, g.player);
        made.forEach((c, i) => { if (inside(c.position)) entered.add(i); });
      }
      made.forEach((c, i) => { walked += c.position.distanceTo(start[i]); });
      for (const c of made) g.wild.remove?.(c);
      return { startInside: startIn, everInside: entered.size, meanWalked: +(walked / made.length).toFixed(1) };
    };
    const out = { baseline: run(false), withWalls: run(true), hasRemove: typeof g.wild.remove };
    g.loop.start(); return out; })()`, 240000);
}
