// Boot step timings (ms) as main.js records them, plus a fingerprint of the generated world so a
// change to HOW it is generated (e.g. moving it into a worker) can be shown to give the same world.
//   node scripts/browser.mjs scripts/checks/boot-times.mjs
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  return page.eval(`(() => { const g = window.wildbond; const f = g.field;
    let hs = 0, ss = 0; for (let i = 0; i < f.heights.length; i += 97) hs += f.heights[i] * ((i % 13) + 1);
    for (let i = 0; i < f.splat.length; i += 89) ss += f.splat[i] * ((i % 7) + 1);
    return { timings: g.timings, world: { heights: +hs.toFixed(3), splat: +ss.toFixed(3), trees: g.forest.placements.length,
      h: [f.heightAt(18, 150), f.heightAt(-150, 66), f.heightAt(108, -100)].map((v) => +v.toFixed(4)) } }; })()`);
}
