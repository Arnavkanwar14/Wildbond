// G3 waystones: walking up to a zone's waystone attunes it (flag + notice); resting at Emberwick's
// waystone heals and opens the travel list; picking the attuned stone moves the apprentice beside
// it. Screenshots of the new waystone, the travel menu and the arrival.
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
    window.__notice = () => { const n = document.querySelector('#ui > .notice'); return n && !n.hidden ? n.textContent : null; }; })()`);
  const out = { before: await page.eval('JSON.stringify(window.wildbond.flags.waystones || null)') };
  await page.eval('window.__go(116, 66, 120, 72)');
  await sleep(1500);
  out.attuned = await page.eval('!!(window.wildbond.flags.waystones || {}).sunmeadow');
  out.notice = await page.eval('window.__notice()');
  await page.shot(`${OUT}/g3-waystone-sunmeadow.png`, CLIP);
  await page.eval('window.wildbond.party[0].hp = 3');
  await page.eval('window.__go(25, 156, 27, 157)');
  await sleep(1200);
  out.prompt = await page.eval(`document.querySelector('#ui > .prompt').textContent`);
  await page.eval(key('KeyE'));
  await sleep(800);
  out.healed = await page.eval('window.wildbond.party[0].hp === window.wildbond.roster.stats(window.wildbond.party[0]).hp');
  out.mode = await page.eval('window.wildbond.screens.mode');
  out.menu = await page.eval(`[...document.querySelectorAll('.sc-menu .sc-item')].map((b) => b.textContent)`);
  await page.shot(`${OUT}/g3-waystone-menu.png`, CLIP);
  await page.eval(key('Enter'));
  await sleep(2500);
  out.modeAfter = await page.eval('window.wildbond.screens.mode');
  out.at = await page.eval('[Math.round(window.wildbond.player.position.x), Math.round(window.wildbond.player.position.z)]');
  out.notice2 = await page.eval('window.__notice()');
  await page.shot(`${OUT}/g3-waystone-arrived.png`, CLIP);
  out.saved = await page.eval(`JSON.parse(localStorage.getItem('wildbond.save.' + (localStorage.getItem('wildbond.slot') || 1))).flags.waystones`);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
