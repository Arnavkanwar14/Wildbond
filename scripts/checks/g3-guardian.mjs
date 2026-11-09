// G3 guardian: Vaelgrim sleeps on the dais; E beside it starts a battle that cannot be sealed or
// fled, whose two phases each snap a chain; calming it sets flags.guardianCalmed, plays the dawn
// epilogue with its cards, and ends on the title. Screenshots of the dais, the chained fight, a
// phase, the epilogue and the title.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (code) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 90); })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.sky.hour = 11; g.weatherSystem.force('clear', true); })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; g.party.splice(0, g.party.length, g.roster.create('embercoil', 18)); g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c);
    const c = g.guardian.centre; const V = g.THREE.Vector3; const p = new V(c.x - 8, 0, c.z + 9); p.y = g.field.heightAt(p.x, p.z); g.player.placeAt(p, Math.atan2(c.x - p.x, c.z - p.z));
    window.__prompt = () => { const el = document.querySelector('#ui > .prompt'); return el && !el.hidden ? el.textContent : null; }; })()`);
  await sleep(1500);
  const out = { prompt: await page.eval('window.__prompt()'), sleeping: await page.eval('!!window.wildbond.guardian.built') };
  await page.shot(`${OUT}/g3-guardian-dais.png`, CLIP);
  // Every ring Resonant, and always the strongest move against it.
  await page.eval(`(() => { const b = window.wildbond.battle; b.autoGrade = 'resonant'; b.autoChoose = (o, battle) => { window.__opts = { seal: o.seal, flee: o.flee }; const m = [...o.moves].sort((x, y) => y.power * y.multiplier - x.power * x.multiplier)[0]; return { kind: 'move', moveId: m.id }; }; })()`);
  await page.eval(key('KeyE'));
  await sleep(3500);
  out.mode = await page.eval('window.wildbond.modes.name');
  out.chains = await page.eval('(window.wildbond.battle.chains || []).length');
  await page.shot(`${OUT}/g3-guardian-battle.png`, CLIP);
  let phaseShot = false;
  for (let i = 0; i < 300 && (await page.eval('window.wildbond.modes.name')) === 'battle'; i += 1) {
    await sleep(1000);
    if (!phaseShot && (await page.eval(`window.wildbond.battle.log.includes('phase')`))) {
      phaseShot = true;
      await sleep(600);
      await page.shot(`${OUT}/g3-guardian-phase.png`, CLIP);
    }
  }
  out.options = await page.eval('window.__opts');
  out.phases = await page.eval(`window.wildbond.battle.log.filter((t) => t === 'phase').length`);
  out.result = await page.eval('window.wildbond.battle.outcome && window.wildbond.battle.outcome.result');
  out.calmed = await page.eval('!!window.wildbond.flags.guardianCalmed');
  await sleep(1500);
  out.epilogue = await page.eval('!!window.wildbond.guardian.epilogue');
  await sleep(7000);
  out.card = await page.eval(`document.querySelector('#ui > .epilogue').textContent`);
  await page.shot(`${OUT}/g3-guardian-epilogue.png`, CLIP);
  await sleep(14000);
  out.titleAfter = await page.eval('window.wildbond.screens.mode');
  await page.shot(`${OUT}/g3-guardian-title.png`, CLIP);
  out.saved = await page.eval(`JSON.parse(localStorage.getItem('wildbond.save.' + (localStorage.getItem('wildbond.slot') || 1))).flags.guardianCalmed`);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
