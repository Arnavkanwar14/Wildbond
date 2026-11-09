// POLISH2 item 10: every house door stands on its plinth with treads down to the ground, and the
// lodge's porch posts stay out of the walk to the door. Shoots each door from 5 m out and from
// 40 degrees off-axis, and measures how far each porch post stands from the sight line between
// a viewer 4 m out (0, +-25, +-40 degrees) and the door's centre.
//   node scripts/browser.mjs scripts/checks/p2-doors.mjs
import em from '../../data/emberwick.json' with { type: 'json' };
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'p2-door';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await sleep(2000);
  // Sight lines past the lodge's posts (door-local metres: door centre at x 0, posts at x +-px, z pz out).
  const [px, pz] = em.house.porchPost;
  const clearance = [0, 25, 40].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const vx = 4 * Math.sin(a), vz = 4 * Math.cos(a);
    const t = 1 - pz / vz;              // where the line crosses the posts' row
    const x = vx * (1 - t);
    return { deg, clear: +(Math.abs(px - x) - 0.11).toFixed(2) };   // post half-width 0.11
  });
  const houses = await page.eval('window.wildbond.village.footprints');
  const shots = [];
  for (const h of houses) {
    for (const [name, off] of [['', 0], ['-side', 40]]) {
      const yaw = h.yaw + (off * Math.PI) / 180;
      const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
      const dx = h.x + fx * h.hd + Math.sin(yaw) * 5, dz = h.z + fz * h.hd + Math.cos(yaw) * 5;
      await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; const far = [${h.x + fx * (h.hd + 12)}, ${h.z + fz * (h.hd + 12)}];
        g.player.placeAt(new V(far[0], g.field.heightAt(far[0], far[1]), far[1]), 0);
        g.player.cameraLocked = true; const c = g.gfx.camera; const y = g.field.heightAt(${h.x}, ${h.z});
        c.position.set(${dx}, Math.max(g.field.heightAt(${dx}, ${dz}), y) + 1.7, ${dz}); c.lookAt(${h.x + fx * h.hd}, y + 1.2, ${h.z + fz * h.hd}); })()`);
      await sleep(1100);
      const file = `${OUT}/${TAG}-${h.id}${name}.png`;
      await page.shot(file, CLIP);
      shots.push(file);
    }
  }
  await page.eval('window.wildbond.player.cameraLocked = false');
  return { pass: clearance.every((c) => c.clear > 0.3), clearance, shots };
}
