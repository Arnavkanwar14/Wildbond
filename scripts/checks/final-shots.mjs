// A final form as the player meets it: following the apprentice through Emberwick at full size,
// and in a battle (send-out and an attack). FINALS-PLAN F4/F5 review shots.
//   WILDBOND_IDS=lunavore node scripts/browser.mjs scripts/checks/final-shots.mjs "http://localhost:5181/?notitle"
const OUT = process.env.REVIEW_OUT || 'C:/dev/Wildbond/review';
const ID = process.env.WILDBOND_IDS || 'lunavore';
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.6 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 120000);
  const run = `const run = async (s, until = () => false) => { const g = window.wildbond; const end = g.loop.time + s;
    while (g.loop.time < end && !until()) { g.loop.advance(1 / 30); await new Promise((r) => setTimeout(r, 0)); } };`;
  const out = { id: ID };
  out.follow = await page.eval(`(async () => { ${run} const g = window.wildbond;
    g.prologue.choose(2); await run(2);
    g.party[0] = g.roster.create('${ID}', 30);
    g.companion.setSpecies('${ID}');
    g.wild.enabled = false;
    g.sky.hour = 10.5; g.sky.refreshEnvironment(); g.weatherSystem.force('clear', true);
    // Walk a few steps across the village green so the companion is caught mid-stride.
    const V = g.THREE.Vector3;
    g.player.placeAt(new V(24, g.field.heightAt(24, 156), 156), Math.PI * 0.75);
    g.player.cam.yaw = g.player.facing + Math.PI; g.player.cam.initialised = false;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    await run(2.2);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    await run(2.0);   // let it come up and settle beside the apprentice
    const c = g.companion.position, pp = g.player.position, f = g.player.facing;
    const dx = c.x - pp.x, dz = c.z - pp.z;
    // Offset in the apprentice's frame: +ahead / -behind, +right / -left.
    return { companion: g.companion.speciesId, size: +(g.companion.size || 0).toFixed(2),
      ahead: +(dx * Math.sin(f) + dz * Math.cos(f)).toFixed(2), right: +(dx * Math.cos(f) - dz * Math.sin(f)).toFixed(2) };
  })()`, 120000);
  await page.shot(`${OUT}/${ID}-final-follow.png`, CLIP);
  out.battle = await page.eval(`(async () => { ${run} const g = window.wildbond;
    g.battle.autoGrade = 'resonant';
    g.battle.autoChoose = (o) => ({ kind: 'move', moveId: o.moves[0].id });
    await g.debugBattle('cragmaw', 22);
    await run(3.2);
    return { mode: g.modes.name };
  })()`, 120000);
  await page.shot(`${OUT}/${ID}-final-battle.png`, CLIP);
  await page.eval(`(async () => { ${run} await run(1.4); })()`, 60000);
  await page.shot(`${OUT}/${ID}-final-attack.png`, CLIP);
  out.errors = page.console.filter((l) => /error|uncaught/i.test(l)).slice(0, 5);
  return out;
}
