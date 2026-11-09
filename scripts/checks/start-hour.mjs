// A new game starts in the morning (NEXT-PLAN Stage 4 item 3, daynight.startHour): hatch an egg
// on a fresh profile and report the hour, plus a shot of the first view.
//   node scripts/browser.mjs scripts/checks/start-hour.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const atBoot = await page.eval('window.wildbond.sky.hour');
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(3000);
  await page.shot(`${OUT}/start-hour.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
  const hourAfterHatch = await page.eval('window.wildbond.sky.hour');
  return { atBoot, hourAfterHatch, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
