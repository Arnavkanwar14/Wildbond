// Terrain details (NEXT-PLAN Stage 2 item 4): fixed-camera shots of the Cinder Steps risers and two
// long valley views (far macro colour), at 11:00 clear, plus a GPU-time A/B of the terrain
// detail uniforms (terrainDetail on/off, alternated in one session).
//   WILDBOND_TAG=before node scripts/browser.mjs scripts/checks/terrain-look.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'now';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
// [camera x, z, metres above ground, look-at x, z, look height above ground]
const VIEWS = {
  risers: [92, -62, 4, 112, -112, 4],
  risersNear: [104, -84, 2.5, 110, -104, 3],
  vista: [112, -178, 6, 30, 120, 0],
  south: [24, 140, 14, 100, -110, 10],
};
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.weatherSystem.force('clear', true); g.sky.hour = 11; g.sky.refreshEnvironment(); g.player.cameraLocked = true;
    window.__view = (x, z, up, lx, lz, lup) => { const h = (a, b) => g.field.heightAt(a, b); const V = g.THREE.Vector3;
      g.player.placeAt(new V(x, h(x, z), z), 0); g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null);
      const c = g.gfx.camera; c.position.set(x, h(x, z) + up, z); c.lookAt(lx, h(lx, lz) + lup, lz); };
    window.__gpu = (n) => new Promise((res) => { const gpu = []; let k = 0;
      const f = async () => { k += 1; if (k % 4 === 0) { const ms = await g.gfx.gpuTime().catch(() => null); if (ms) gpu.push(ms); }
        if (k < n) requestAnimationFrame(f); else { gpu.sort((a, b) => a - b); res(gpu.length ? +gpu[gpu.length >> 1].toFixed(2) : null); } };
      requestAnimationFrame(f); }); })()`);
  const ms = {};
  for (const [k, v] of Object.entries(VIEWS)) {
    await page.eval(`window.__view(${v.join(',')})`); await sleep(2500);
    await page.shot(`${OUT}/${TAG}-terrain-${k}.png`, CLIP);
    ms[k] = await page.eval('window.__gpu(40)', 60000);
  }
  // Same vista with the detail off, to tell edge wear / far colour from what was there already.
  if (await page.eval('!!window.wildbond.terrainDetail')) {
    await page.eval(`window.wildbond.terrainDetail.value = 0; window.__view(${VIEWS.vista.join(',')})`); await sleep(1500);
    await page.shot(`${OUT}/${TAG}-terrain-vista-off.png`, CLIP);
    await page.eval('window.wildbond.terrainDetail.value = 1');
  }
  // A/B in the south view: the detail uniform (if the build has one) off vs on.
  const ab = { off: [], on: [] };
  const has = await page.eval('!!window.wildbond.terrainDetail');
  if (has) {
    await page.eval(`window.__view(${VIEWS.south.join(',')})`); await sleep(1500);
    for (let i = 0; i < 4; i += 1) for (const on of [0, 1]) {
      await page.eval(`window.wildbond.terrainDetail.value = ${on}`); await sleep(300);
      ab[on ? 'on' : 'off'].push(await page.eval('window.__gpu(40)', 60000));
    }
    await page.eval('window.wildbond.terrainDetail.value = 1');
  }
  return { ms, ab: has ? ab : 'no terrainDetail uniform', errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
