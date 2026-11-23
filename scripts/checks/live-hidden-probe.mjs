// Where is your creature when screenshots miss it? Samples ally/foe/apprentice positions, the core's
// radii and screen points for 8 s of a scripted fight.
//   node scripts/browser.mjs scripts/checks/live-hidden-probe.mjs "http://localhost:5180/?notitle&live"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true);
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; const L = g.live;
    L.autoCommand = (F) => { if (F.ally.act) return null; const i = F.view().moves.findIndex((m) => m.cool <= 0); return i >= 0 ? i : null; };
    L.autoParry = (F) => { const z = F.threat(); return z && z.parryable && z.pressed === null && F.time >= z.impact - 0.05 ? F.time : null; };
    return g.debugLive('bramblehog', 'territorial'); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  return page.eval(`(async () => { const g = window.wildbond; const L = g.live; const F = L.fight; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const P = (o, up) => { const v = o.clone().setY(o.y + up).project(g.gfx.camera); return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(4)]; };
    const rows = [];
    for (let i = 0; i < 16 && !F.over; i += 1) { await wait(500);
      const cg = g.companion.built.group, fg = L.creature.group;
      rows.push({ t: +F.time.toFixed(1), d: +Math.hypot(F.ally.at.x - F.foe.at.x, F.ally.at.z - F.foe.at.z).toFixed(2), rA: F.ally.radius ?? F.radii?.ally, rF: F.foe.radius ?? F.radii?.foe,
        grpVsCore: +Math.hypot(cg.position.x - F.ally.at.x, cg.position.z - F.ally.at.z).toFixed(2), vis: cg.visible, scale: +cg.scale.x.toFixed(2), act: F.ally.act?.style ?? F.ally.act?.phase ?? !!F.ally.act,
        ndcAlly: P(cg.position, 0.25), ndcFoe: P(fg.position, 0.3), ndcMe: P(g.player.position, 0.9), ghost: [!!F.ally.ghost, !!F.foe.ghost] }); }
    return rows; })()`, 30000);
}
