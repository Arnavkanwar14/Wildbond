// P3 apprentice v2: a front close-up, a three-quarter, the follow camera in the meadow, and dusk.
//   WILDBOND_TAG=v2 node scripts/browser.mjs scripts/checks/p3-apprentice.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'p3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false);
    window.__place = (x, z, f, hour) => { g.sky.hour = hour; g.sky.refreshEnvironment(); const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); };
    window.__look = (dx, dy, dz, ty) => { const c = g.gfx.camera; const p = g.player.position; const f = g.player.facing; const cs = Math.cos(f), sn = Math.sin(f);
      g.player.cameraLocked = true; c.position.set(p.x + dx * cs + dz * sn, p.y + dy, p.z - dx * sn + dz * cs); c.lookAt(p.x, p.y + ty, p.z); }; })()`, 60000);
  await page.eval('window.__place(30, 172, 0, 11)'); await sleep(2500);
  await page.eval('window.__look(0, 1.6, 1.3, 1.5)'); await sleep(700); await page.shot(`${OUT}/${TAG}-face.png`, CLIP);
  await page.eval('window.__look(1.3, 1.4, 2.4, 1.1)'); await sleep(700); await page.shot(`${OUT}/${TAG}-three4.png`, CLIP);
  await page.eval('window.__look(-0.9, 1.5, -2.2, 1.2)'); await sleep(700); await page.shot(`${OUT}/${TAG}-back.png`, CLIP);
  await page.eval('window.wildbond.player.cameraLocked = false; window.__place(150, 110, Math.PI, 11)'); await sleep(3000); await page.shot(`${OUT}/${TAG}-follow.png`, CLIP);
  await page.eval('window.__place(30, 165, Math.PI * 0.8, 18.3)'); await sleep(3000); await page.shot(`${OUT}/${TAG}-dusk.png`, CLIP);
  return { errors: page.console.filter((l) => /error|warn/i.test(l)).slice(0, 6) };
}
