// Save slots (2026-11-07): an old single save moves into slot 1; the title lists slots; a new game in an empty slot
// starts there and saves there; deleting asks first. Shots of the title, the slot list and a slot's options.
//   node scripts/browser.mjs scripts/checks/save-slots.mjs "http://localhost:5180/?quality=medium"
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const READY = 'window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined';
const CLIP = { x: 400, y: 100, width: 800, height: 640, scale: 0.6 };
export default async function (page) {
  const boot = async () => { await page.waitFor(READY, 300000); await sleep(1500); };
  const click = (text) => page.eval(`(() => { const b = [...document.querySelectorAll('.sc-menu button')].find((x) => x.textContent.startsWith(${JSON.stringify(text)})); if (b) b.click(); return !!b; })()`);
  const items = () => page.eval(`[...document.querySelectorAll('.sc-menu button')].map((b) => b.textContent)`);
  const reload = async () => { await page.eval('setTimeout(() => location.reload(), 50)'); await sleep(1500); await boot(); };
  const out = {};

  await boot();
  // A first game in the default slot, saved the old (pre-slot) way, then reloaded: it must come back as slot 1.
  await click('Begin'); await sleep(1500);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); })()`); await sleep(4000);
  await page.eval(`(() => { const g = window.wildbond; g.playSeconds = 754; g.save(); const k = Object.keys(localStorage).find((x) => x.startsWith('wildbond.save.'));
    localStorage.setItem('wildbond.save', localStorage.getItem(k)); localStorage.removeItem(k); localStorage.removeItem('wildbond.slot'); })()`);
  await reload();
  out.migrated = await page.eval(`[!!localStorage.getItem('wildbond.save.1'), !localStorage.getItem('wildbond.save')]`);
  out.title = await items();
  await page.shot(`${OUT}/slots-title.png`, CLIP);

  await click('Load game'); await sleep(400);
  out.load = await items();
  await page.shot(`${OUT}/slots-list.png`, CLIP);
  await click('1 ·'); await sleep(300);
  out.slot1 = await items();
  await page.shot(`${OUT}/slots-one.png`, CLIP);
  await click('Delete'); await sleep(200);
  out.deleteAsk = await items();
  await click('Back'); await sleep(200); await click('Back'); await sleep(200); await click('Back'); await sleep(200);

  // A new game in slot 2 leaves slot 1 alone.
  await click('New game'); await sleep(300);
  await click('2 ·'); await sleep(1500); await boot();
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(1); })()`); await sleep(4000);
  await page.eval('window.wildbond.save()');
  out.active = await page.eval(`localStorage.getItem('wildbond.slot')`);
  await reload();
  await click('Load game'); await sleep(400);
  out.load2 = await items();
  await page.shot(`${OUT}/slots-list2.png`, CLIP);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
