// Every node build during 25 s of live play after the warm-up, with what it was for.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    const T = g.THREE; const log = []; const t0 = performance.now();
    const proto = T.WGSLNodeBuilder.prototype; const orig = proto.build;
    proto.build = function (...a) { const t = performance.now(); const r = orig.apply(this, a); const o = this.object; let root = o; while (root && root.parent && root.parent.type !== 'Scene') root = root.parent;
      log.push([Math.round((t - t0) / 100) / 10, Math.round(performance.now() - t), (o && o.type) + (o && o.userData.outline ? '(hull)' : ''), this.material && (this.material.isShadowPassMaterial ? 'shadow' : this.material.type), root && (root.name || root.type) + ':' + (root.userData && root.userData.species || '') ]); return r; };
    const spawnLog = []; const origSpawn = g.wild.update.bind(g.wild);
    g.wild.update = (dt, p) => { const n = g.wild.creatures.length; const r = origSpawn(dt, p); if (g.wild.creatures.length > n) spawnLog.push([Math.round((performance.now() - t0) / 100) / 10, g.wild.creatures[g.wild.creatures.length - 1].speciesId]); return r; };
    await new Promise((r) => setTimeout(r, 25000));
    proto.build = orig;
    return { spawns: spawnLog, builds: log.length, buildMs: log.reduce((s, e) => s + e[1], 0), log: log.slice(0, 40) };
  })()`, 120000);
}
