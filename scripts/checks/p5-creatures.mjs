// P5: every species alone on a clear patch, three-quarter view at a distance that fits its size.
//   node scripts/browser.mjs scripts/checks/p5-creatures.mjs [ids comma list via WILDBOND_IDS]
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/audit';
const IDS = (process.env.WILDBOND_IDS || 'cinderlet,embercoil,tuskit,mosstusk,boulderhide,zephling,galefang,duskmaw').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 400, y: 80, width: 800, height: 600, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.flying = true; g.sky.hour = 10.5; g.sky.refreshEnvironment();
    g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove?.(c); if (g.companion.built) g.companion.built.group.visible = false;
    const { takeCreature, releaseCreature, creatureExtent } = await import('/src/art/creatures.js');
    window.__show = (id) => { if (window.__c) releaseCreature(window.__c); const c = takeCreature(id); window.__c = c; const V = g.THREE.Vector3; const x = 36, z = 176;
      c.group.position.set(x, g.field.heightAt(x, z), z); c.group.rotation.y = 1.9; c.secondary(0, 0); g.gfx.scene.add(c.group);
      const r = creatureExtent(c); const mid = c.group.position.clone().add(new V(0, r * 0.4, 0)); g.fly.lookFrom(mid.clone().add(new V(r * 1.1, r * 0.55, r * 1.9)), mid); return +r.toFixed(2); }; })()`, 60000);
  const out = {};
  for (const id of IDS) { out[id] = await page.eval(`window.__show('${id}')`); await sleep(1400); await page.shot(`${OUT}/p5-${id}.png`, CLIP); }
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
