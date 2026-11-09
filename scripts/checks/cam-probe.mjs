// Follow-camera probe at the Cinder Steps waystone (audit shot read top-down): camera pose,
// pitch down to the apprentice, and the ground under/behind the camera.
//   node scripts/browser.mjs scripts/checks/cam-probe.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.weatherSystem.force('clear', true); g.sky.hour = 12; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  const spots = (process.env.SPOTS || '70,-60,2.356').split(';').map((s) => s.split(',').map(Number));
  const out = [];
  for (const [x, z, f] of spots) {
    await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.player.placeAt(new V(${x}, g.field.heightAt(${x}, ${z}), ${z}), ${f}); g.player.cam.initialised = false; })()`);
    await sleep(2500);
    await page.shot(`${OUT}/cam-${x}_${z}.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
    out.push(await page.eval(`(() => { const g = window.wildbond; const c = g.gfx.camera.position; const p = g.player.position; const fc = g.player.cam;
      const dx = c.x - p.x, dz = c.z - p.z, h = Math.hypot(dx, dz);
      const behind = [2, 4, 6, 8].map((d) => +(g.field.heightAt(p.x + dx / h * d, p.z + dz / h * d) - p.y).toFixed(2));
      return { player: [p.x, p.y, p.z].map((v) => +v.toFixed(1)), cam: [c.x, c.y, c.z].map((v) => +v.toFixed(1)), horiz: +h.toFixed(2), up: +(c.y - p.y).toFixed(2),
        downDeg: +(Math.atan2(c.y - p.y - 1.4, h) * 57.3).toFixed(1), yaw: +fc.yaw.toFixed(2), pitch: +fc.pitch.toFixed(2), groundBehind: behind }; })()`));
  }
  return out;
}
