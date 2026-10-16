// G2 screens: title (continue/new/settings) by keyboard, then pause, settings (a volume change
// persists), the map, and the zone banner when walking into Sunmeadow.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (code) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 80); })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.screens && window.wildbond.screens.mode === "title"', 300000);
  await sleep(2500);
  await page.shot(`${OUT}/g2-title.png`, CLIP);
  const mode = () => page.eval('window.wildbond.screens.mode');
  const out = { title: await mode(), items: await page.eval('window.wildbond.screens.menu.items.map((i) => i.id)') };
  // Title -> Settings -> Back -> Begin.
  await page.eval(key('ArrowDown')); await sleep(200); await page.eval(key('Enter')); await sleep(400);
  out.settings = await mode();
  await page.shot(`${OUT}/g2-settings.png`, CLIP);
  await page.eval(key('Escape')); await sleep(400);
  out.backToTitle = await mode();
  await page.eval(key('Enter')); await sleep(1500);
  out.afterBegin = { mode: await mode(), prologue: await page.eval('window.wildbond.prologue.active') };
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); })()`); await sleep(2500);
  await page.eval(key('Escape')); await sleep(400);
  out.pause = await mode();
  await page.shot(`${OUT}/g2-pause.png`, CLIP);
  await page.eval(key('Escape')); await sleep(300);
  out.resumed = await mode();
  await page.eval(key('KeyM')); await sleep(800);
  out.map = await mode();
  await page.shot(`${OUT}/g2-map.png`, CLIP);
  await page.eval(key('KeyM')); await sleep(300);
  // Settings persist: change music volume through the stored object and re-read.
  out.persist = await page.eval(`(() => { const s = window.wildbond.screens; s.settings.music = 0.3; s.apply(); return JSON.parse(localStorage.getItem('wildbond.settings')).music; })()`);
  // Zone banner: walk across into Sunmeadow.
  await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.player.placeAt(new V(90, g.field.heightAt(90, 110), 110), 0); })()`); await sleep(600);
  await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.player.placeAt(new V(140, g.field.heightAt(140, 100), 100), Math.PI / 2); })()`); await sleep(1200);
  out.banner = await page.eval(`(() => { const b = document.querySelector('#ui > .zone-banner'); return b && !b.hidden ? b.textContent : null; })()`);
  await page.shot(`${OUT}/g2-banner.png`, CLIP);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
