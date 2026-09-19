// D3 look: the valley rim, Cinder Steps at 17.4, the shrine approach, a Silverrun hillside.
// Screenshots only (timing needs a quiet GPU; see CLAUDE.md), plus heightfield build time.
//   WILDBOND_TAG=before node scripts/browser.mjs scripts/checks/d3-look.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/2151f562-bcdb-401c-b304-1393aee159eb/scratchpad';
const TAG = process.env.WILDBOND_TAG || 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const timings = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.refreshEnvironment();
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz, hour) => { g.sky.hour = hour; g.sky.refreshEnvironment(); g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    return { heightfield: g.timings.heightfield, erosion: g.field.erodeTime, terrain: g.timings.terrain }; })()`, 60000);
  const views = {
    rim: 'window.__at(-150, 28, -60, -236, 25, -80, 11)',
    cinder: 'window.__at(60, 8, -40, 120, 4, -110, 17.4)',
    shrine: 'window.__at(116, 6, -120, 116, 10, -190, 13)',
    silverrun: 'window.__at(-20, 5, -40, -120, 8, -140, 10)',
    summit: 'window.__at(150, 20, -150, 116, 2, -185, 12)',
  };
  for (const [k, code] of Object.entries(views)) {
    await page.eval(code, 60000); await sleep(3500);
    await page.shot(`${OUT}/d3-${TAG}-${k}.png`, CLIP);
  }
  return { timings };
}
