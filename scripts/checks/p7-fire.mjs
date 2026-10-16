// P7 hearth fire: two close-ups 200 ms apart (flames must move), and one at dusk.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 300, y: 60, width: 1000, height: 640, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.flying = true;
    window.__at = (h) => { g.sky.hour = h; g.sky.refreshEnvironment(); const V = g.THREE.Vector3; const y = g.field.heightAt(18, 150); g.fly.lookFrom(new V(21.5, y + 2.0, 154.5), new V(18, y + 0.9, 150)); }; window.__at(11); })()`, 60000);
  await sleep(2000);
  await page.shot(`${OUT}/p7-a.png`, CLIP); await sleep(200); await page.shot(`${OUT}/p7-b.png`, CLIP);
  await page.eval('window.__at(19.2)'); await sleep(2500); await page.shot(`${OUT}/p7-dusk.png`, CLIP);
  return { errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
