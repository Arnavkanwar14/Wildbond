// Where are the live trial's fighters relative to the camera? (read-only probe)
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true); const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; g.live.autoParry = () => null; g.live.autoCommand = () => null; g.debugLive(); })()`);
  await sleep(2500);
  const r = await page.eval(`(() => { const g = window.wildbond; const c = g.gfx.camera; const P = (v) => { const q = v.clone(); q.project(c); return [+q.x.toFixed(2), +q.y.toFixed(2), +q.z.toFixed(3)]; };
    const a = g.companion.built.group, f = g.live.creature.group, p = g.player.position;
    return { mode: g.modes.name, cam: c.position.toArray().map((x) => +x.toFixed(1)), player: [p.x, p.y, p.z].map((x) => +x.toFixed(1)), ally: { at: a.position.toArray().map((x) => +x.toFixed(1)), visible: a.visible, inScene: !!a.parent, ndc: P(a.position), scale: a.scale.x },
      foe: { at: f.position.toArray().map((x) => +x.toFixed(1)), visible: f.visible, inScene: !!f.parent, ndc: P(f.position), scale: f.scale.x }, playerNdc: P(p) }; })()`);
  await page.shot(`${OUT}/live-probe.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 });
  return r;
}
