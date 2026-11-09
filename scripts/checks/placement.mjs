// Placement audit: every object set on the ground - houses, clutter, props, landmarks,
// waystones, signposts, stepping stones, gate pieces, villagers, and every forest placement
// (trees, rocks, logs, floor dressing) - compared with the terrain under its underside.
// An object FLOATS when its lowest point is more than `float` m above the lowest ground under
// it (a visible gap on the downhill side), and SINKS when the highest ground under it is more
// than `sink` m above its lowest point. Writes <tag>-placement.json and shots of the worst 8.
//   WILDBOND_TAG=before node scripts/browser.mjs scripts/checks/placement.mjs
import { writeFileSync } from 'node:fs';
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'now';
const SHOTS = Number(process.env.WILDBOND_SHOTS ?? 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const res = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    const LIMIT = { float: 0.15, sink: 0.6 };
    const h = (x, z) => g.field.heightAt(x, z);
    const judge = (kind, id, base, points) => {
      const gs = points.map(([x, z]) => h(x, z));
      const lo = Math.min(...gs), hi = Math.max(...gs);
      return { kind, id, x: +points[0][0].toFixed(1), z: +points[0][1].toFixed(1), base: +base.toFixed(2),
        float: +(base - lo).toFixed(2), sink: +(hi - base).toFixed(2) };
    };
    const all = g.placed.map((p) => judge(p.kind, p.id, p.base, p.points));
    // Forest: each shape's underside, placed per instance (scale, yaw, position - forest.js rotY).
    for (const p of g.forest.placements) {
      const f = g.forest.feet[p.variant][p.shape];
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const pts = f.points.map(([lx, lz]) => [p.x + (lx * c + lz * s) * p.scale, p.z + (lz * c - lx * s) * p.scale]);
      all.push(judge(p.gate ? 'gate:' + p.variant : p.variant, p.variant + (p.gate ? ' (' + p.gate + ' gate)' : ''), p.y + f.base * p.scale, pts));
    }
    // Villagers stand on their feet: a 0.2 m ring round the group origin.
    for (const v of g.villagers?.list ?? []) {
      const o = v.built.group.position;
      const pts = [[o.x, o.z], ...[0, 1, 2, 3, 4, 5].map((k) => [o.x + Math.cos(k) * 0.2, o.z + Math.sin(k) * 0.2])];
      all.push(judge('villager', v.spec.id ?? v.spec.name, o.y, pts));
    }
    const bad = all.map((o) => ({ ...o, over: Math.max(o.float - LIMIT.float, o.sink - LIMIT.sink) })).filter((o) => o.over > 0).sort((a, b) => b.over - a.over);
    const byKind = {};
    for (const o of all) { const k = byKind[o.kind] ??= { total: 0, floating: 0, sunk: 0, worstFloat: 0 }; k.total += 1; if (o.float > LIMIT.float) k.floating += 1; if (o.sink > LIMIT.sink) k.sunk += 1; k.worstFloat = Math.max(k.worstFloat, o.float); }
    return { checked: all.length, offenders: bad.length, byKind, worst: bad.slice(0, 60) };
  })()`, 120000);
  writeFileSync(`${OUT}/${TAG}-placement.json`, JSON.stringify(res, null, 1));
  // Fixed-camera shots of the worst offenders: the camera 6 m off, 1.6 m up, looking at the base.
  const shots = [];
  await page.eval(`window.wildbond.weatherSystem.force('clear', true); window.wildbond.sky.hour = 11; window.wildbond.sky.refreshEnvironment()`);
  for (const [i, o] of res.worst.slice(0, SHOTS).entries()) {
    await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; const o = ${JSON.stringify(o)};
      const a = 0.6; const cx = o.x + Math.cos(a) * 6, cz = o.z + Math.sin(a) * 6;
      g.player.placeAt(new V(o.x + Math.cos(a) * 9, g.field.heightAt(o.x + Math.cos(a) * 9, o.z + Math.sin(a) * 9), o.z + Math.sin(a) * 9), 0);
      g.gfx.grade.snap(g.field.zoneAt(o.x, o.z)?.id ?? null);
      g.player.cameraLocked = true; const c = g.gfx.camera;
      c.position.set(cx, Math.max(g.field.heightAt(cx, cz) + 1.6, o.base + 1.2), cz); c.lookAt(o.x, o.base + 0.4, o.z); })()`);
    await sleep(1500);
    const file = `${OUT}/${TAG}-place-${i + 1}.png`;
    await page.shot(file, CLIP);
    shots.push(`${file}  ${o.id} float ${o.float} sink ${o.sink}`);
  }
  // The pieces fixed by hand, from where a player sees them: [name, camera xyz offset from the
  // ground at the target, target x, z].
  const views = [['mill', [-34, 3, 132], [-24, 124]], ['shrine', [128, 4, -176], [116, -192]], ['gust-bridge', [134, 6, -150], [116, -152]], ['ruins', [-116, 3, 56], [-128, 44]]];
  for (const [name, [cx, up, cz], [tx, tz]] of views) {
    await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; const h = (x, z) => g.field.heightAt(x, z);
      g.player.placeAt(new V(${cx}, h(${cx}, ${cz}), ${cz}), 0); g.gfx.grade.snap(g.field.zoneAt(${tx}, ${tz})?.id ?? null);
      g.player.cameraLocked = true; const c = g.gfx.camera; c.position.set(${cx}, Math.max(h(${cx}, ${cz}), h(${tx}, ${tz})) + ${up}, ${cz}); c.lookAt(${tx}, h(${tx}, ${tz}), ${tz}); })()`);
    await sleep(1500);
    const file = `${OUT}/${TAG}-view-${name}.png`;
    await page.shot(file, CLIP);
    shots.push(file);
  }
  await page.eval('window.wildbond.player.cameraLocked = false');
  return { checked: res.checked, offenders: res.offenders, byKind: res.byKind, worst: res.worst.slice(0, 25), shots, file: `${OUT}/${TAG}-placement.json` };
}
