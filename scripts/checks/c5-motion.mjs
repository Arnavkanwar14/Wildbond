// Phase C5 check: a hit squashes then overshoots (root scale over 12 frames), heads turn to a
// target, nothing accumulates over 20 s of idle, and a battle still runs to its end.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  return page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); if (g.prologue.active) g.prologue.choose(2);
    const { buildCreature } = await import('/src/art/creatures.js');
    const out = {};
    for (const id of ['zephling', 'emberfly', 'cinderlet', 'rillfin']) {
      const c = buildCreature(id); g.gfx.scene.add(c.group);
      const root = c.bones.get('root'); const head = c.bones.get('head');
      let t = 0; for (let i = 0; i < 30; i += 1) { t += 1 / 60; c.secondary(t, 0); }
      c.kick(-3.4); const ys = [];
      for (let i = 0; i < 12; i += 1) { t += 1 / 60; c.secondary(t, 0); ys.push(+root.scale.y.toFixed(3)); }
      c.lookAt(c.group.position.clone().add(new g.THREE.Vector3(3, 0.5, 1)));
      for (let i = 0; i < 60 * 20; i += 1) { t += 1 / 60; c.secondary(t, 0); }
      const q = head ? head.quaternion.clone() : null;
      for (let i = 0; i < 60; i += 1) { t += 1 / 60; c.secondary(t, 0); }
      out[id] = { squash: ys, minY: Math.min(...ys), maxY: Math.max(...ys), headStable: q ? +q.angleTo(head.quaternion).toFixed(3) : null, headTurned: head ? +(2 * Math.acos(Math.min(1, Math.abs(head.quaternion.w)))).toFixed(2) : null };
      g.gfx.scene.remove(c.group);
    }
    g.loop.start();
    g.battle.autoGrade = 'perfect';
    g.battle.autoChoose = (o) => ({ kind: 'move', moveId: o.moves[0].id });
    g.debugBattle('thistlewisp', 2);
    const t0 = performance.now();
    // Wait for the battle to begin (entering is async), then for it to end.
    while (g.modes.name !== 'battle' && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
    while (g.modes.name !== 'explore' && performance.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 250));
    out.battle = { result: g.battle.outcome && g.battle.outcome.result, log: g.battle.log.join(' ') };
    return out;
  })()`, 180000);
}
