// G3 errands: talking to each villager offers their errand (tracker lists all three); meeting a
// Rillfin, sealing a Glowcap and carrying the ink crate back each complete on the next talk and
// pay Seal Cards; the tracker empties. Screenshots of the tracker, the crate and a hand-in.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (code) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 90); })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(1); g.sky.hour = 11; g.weatherSystem.force('clear', true); })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c);
    window.__go = (x, z, tx, tz) => { const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), Math.atan2(tx - x, tz - z)); };
    window.__to = (id) => { const n = g.villagers.list.find((v) => v.spec.id === id); const p = n.built.group.position; window.__go(p.x + 1.4, p.z + 0.6, p.x, p.z); };
    window.__tracker = () => { const el = document.querySelector('#ui > .errands'); return el.hidden ? null : el.innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | '); };
    window.__prompt = () => { const el = document.querySelector('#ui > .prompt'); return el && !el.hidden ? el.textContent : null; }; })()`);
  const talk = async (id) => {
    await page.eval(`window.__to('${id}')`); await sleep(900);
    const prompt = await page.eval('window.__prompt()');
    await page.eval(key('KeyE')); await sleep(400);
    const lines = [];
    for (let i = 0; i < 8 && (await page.eval('window.wildbond.dialogue.active')); i += 1) {
      lines.push(await page.eval(`document.querySelector('.dl-line').textContent`));
      await page.eval(key('KeyE')); await sleep(350);
    }
    return { prompt, lines: lines.length, first: lines[0]?.slice(0, 50) };
  };
  const out = { cards0: await page.eval('window.wildbond.inventory.sealCards') };
  out.offers = { miller: await talk('miller'), innkeeper: await talk('innkeeper'), trader: await talk('trader') };
  out.state1 = await page.eval('JSON.stringify(window.wildbond.flags.errands)');
  out.tracker1 = await page.eval('window.__tracker()');
  await page.shot(`${OUT}/g3-errands-tracker.png`, CLIP);
  out.waiting = await talk('miller');
  await page.eval(`(() => { const g = window.wildbond; g.seen.add('rillfin'); g.caught.add('glowcap'); g.errands.refresh(); })()`);
  out.trackerReady = await page.eval('window.__tracker()');
  out.handIn = { miller: await talk('miller'), innkeeper: await talk('innkeeper') };
  await page.eval(`window.__go(71.5, -52, 73, -53)`); await sleep(1200);
  out.cratePrompt = await page.eval('window.__prompt()');
  await page.shot(`${OUT}/g3-errands-crate.png`, CLIP);
  await page.eval(key('KeyE')); await sleep(500);
  out.carrying = await page.eval('window.wildbond.flags.errands.ink');
  out.crateVisible = await page.eval('window.wildbond.errands.crate.visible');
  out.trader = await talk('trader');
  await page.shot(`${OUT}/g3-errands-handin.png`, CLIP);
  out.state2 = await page.eval('JSON.stringify(window.wildbond.flags.errands)');
  // Done errand: the closing line, then the villager's own chat (was the closing line alone).
  out.afterDone = await talk('miller');
  if (out.afterDone.lines < 2) out.problem = 'after a done errand the villager says only ' + out.afterDone.lines + ' line(s)';
  out.cards1 = await page.eval('window.wildbond.inventory.sealCards');
  out.tracker2 = await page.eval('window.__tracker()');
  out.after = await talk('trader');
  // Saves live in slots since 2026-11-07 (src/game/save.js): wildbond.save.<n>, n in wildbond.slot.
  out.saved = await page.eval(`JSON.parse(localStorage.getItem('wildbond.save.' + (localStorage.getItem('wildbond.slot') || 1))).flags.errands`);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
