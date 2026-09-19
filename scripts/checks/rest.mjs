// Rest check: a hurt party, the apprentice walked up to the Emberwick hearth, the prompt shows,
// E heals everyone and saves; far from the hearth there is no prompt and E does nothing.
//   node scripts/browser.mjs scripts/checks/rest.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const press = (code) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 120); })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const state = `(() => { const g = window.wildbond; const p = document.querySelector('#ui > .prompt');
    return { hp: g.party.map((m) => m.hp + '/' + g.roster.stats(m).hp), prompt: p && !p.hidden ? p.textContent : null, saved: !!localStorage.getItem('wildbond.save') }; })()`;
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; localStorage.removeItem('wildbond.save'); for (const m of g.party) m.hp = 1;
    const V = g.THREE.Vector3; g.player.placeAt(new V(60, g.field.heightAt(60, 150), 150), 0); })()`);
  await sleep(800);
  const out = { far: await page.eval(state) };
  await page.eval(press('KeyE')); await sleep(500);
  out.farAfterE = await page.eval(state);
  await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.player.placeAt(new V(18, g.field.heightAt(18, 147), 147), Math.PI); })()`);
  await sleep(800);
  out.near = await page.eval(state);
  await page.shot(`${OUT}/rest-prompt.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
  await page.eval(press('KeyE')); await sleep(400);
  out.nearAfterE = await page.eval(state);
  await page.shot(`${OUT}/rest-done.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
  out.notice = await page.eval(`document.querySelector('#ui > .notice')?.textContent`);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
