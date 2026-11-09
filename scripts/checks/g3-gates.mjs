// G3 gates: with a fire, an earth and a wind creature in the party, walk to each gate, press E,
// wait for the ability, and confirm the way is open (flag set, a ray along the road no longer hits
// a gate collider); ride the wind bridge across the chasm. Before/after screenshots.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (code) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 90); })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.sky.hour = 11; g.weatherSystem.force('clear', true); })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; g.party.push(g.roster.create('cinderlet', 5), g.roster.create('tuskit', 5)); g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c);
    window.__stand = (id, back) => { const gt = g.gates.list.find((x) => x.id === id); const V = g.THREE.Vector3; const p = gt.at.clone().add(back); g.player.placeAt(new V(p.x, g.field.heightAt(p.x, p.z), p.z), Math.atan2(gt.at.x - p.x, gt.at.z - p.z)); };
    window.__prompt = () => { const p = document.querySelector('#ui > .prompt'); return p && !p.hidden ? p.textContent : null; };
    window.__blocked = (id) => { const gt = g.gates.list.find((x) => x.id === id); const o = { x: gt.at.x + 6, y: gt.at.y + 1, z: gt.at.z - 1.5 }; return !!g.physics.ray(o, { x: -1, y: 0, z: 0 }, 12); }; })()`);
  const out = {};
  for (const [id, back] of [['brambles', '{x:4,y:0,z:1.5}'], ['boulders', '{x:4,y:0,z:1}']]) {
    await page.eval(`window.__stand('${id}', new window.wildbond.THREE.Vector3(${back.replace(/[{}]/g, '').replace(/[xyz]:/g, '')}))`); await sleep(1200);
    const r = { prompt: await page.eval('window.__prompt()'), blockedBefore: await page.eval(`window.__blocked('${id}')`) };
    await page.shot(`${OUT}/g3-${id}-before.png`, CLIP);
    await page.eval(key('KeyE')); await sleep(1200); await page.shot(`${OUT}/g3-${id}-during.png`, CLIP); await sleep(2500);
    r.open = await page.eval(`window.wildbond.gates.isOpen('${id}')`);
    r.blockedAfter = await page.eval(`window.__blocked('${id}')`);
    await page.shot(`${OUT}/g3-${id}-after.png`, CLIP);
    out[id] = r;
  }
  // The wind bridge: stand on the north lip, open it, then ride.
  await page.eval(`(() => { const g = window.wildbond; const e = g.gates.ends[0]; const V = g.THREE.Vector3; g.player.placeAt(new V(e.x, g.field.heightAt(e.x, e.z + 1), e.z + 1), Math.PI); })()`); await sleep(1200);
  const br = { prompt: await page.eval('window.__prompt()') };
  await page.eval(key('KeyE')); await sleep(2500);
  br.open = await page.eval(`window.wildbond.gates.isOpen('gustbridge')`);
  await page.shot(`${OUT}/g3-bridge.png`, CLIP);
  br.prompt2 = await page.eval('window.__prompt()');
  const z0 = await page.eval('window.wildbond.player.position.z');
  await page.eval(key('KeyE')); await sleep(700); await page.shot(`${OUT}/g3-ride.png`, CLIP); await sleep(1500);
  br.moved = +((await page.eval('window.wildbond.player.position.z')) - z0).toFixed(1);
  br.frozenAfter = await page.eval('window.wildbond.player.frozen');
  out.bridge = br;
  out.saved = await page.eval(`JSON.parse(localStorage.getItem('wildbond.save.' + (localStorage.getItem('wildbond.slot') || 1))).flags.gates`);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
