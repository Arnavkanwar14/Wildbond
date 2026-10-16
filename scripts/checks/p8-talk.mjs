// P8 talk: walk up to each villager, check the prompt, press E through the lines, Esc; the player
// is frozen while talking and free after. Screenshot of the box.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const press = (code) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 90); })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment(); })()`);
  await sleep(2000);
  const state = `(() => { const g = window.wildbond; const p = document.querySelector('#ui > .prompt'); const d = document.querySelector('#ui > .dialogue');
    return { prompt: p && !p.hidden ? p.textContent : null, open: !!d && !d.hidden, line: d && !d.hidden ? d.querySelector('.dl-line').textContent.slice(0, 40) : null, frozen: g.player.frozen }; })()`;
  const out = {};
  for (const n of ['innkeeper', 'miller', 'trader']) {
    await page.eval(`(() => { const g = window.wildbond; const v = g.villagers.list.find((x) => x.spec.id === '${n}'); const p = v.built.group.position; const a = v.rest;
      const V = g.THREE.Vector3; const x = p.x + Math.sin(a) * 1.6, z = p.z + Math.cos(a) * 1.6; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), a + Math.PI); })()`);
    await sleep(900);
    const r = { near: await page.eval(state) };
    await page.eval(press('KeyE')); await sleep(400); r.opened = await page.eval(state);
    if (n === 'innkeeper') await page.shot(`${OUT}/p8-talk.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
    await page.eval(press('KeyE')); await sleep(400); r.next = await page.eval(state);
    await page.eval(press('Escape')); await sleep(400); r.closed = await page.eval(state);
    out[n] = r;
  }
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
