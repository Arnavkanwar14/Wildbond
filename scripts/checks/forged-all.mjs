// Every forged creature in the world at once: spawned in a row in front of the player, shot idle and after they wander.
//   node scripts/browser.mjs scripts/checks/forged-all.mjs "http://localhost:5180/?notitle"
const OUT = process.env.REVIEW_OUT || 'C:/dev/Wildbond/review';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IDS = ['tuskit', 'zephling', 'embercoil', 'boulderhide', 'mosstusk', 'galefang', 'duskmaw', 'lunavore'];
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const log = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.sky.hour = 11;
    g.weatherSystem.force('clear', true); g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c);
    const p = g.player.position.clone(); const out = [];
    ${JSON.stringify(IDS)}.forEach((id, i) => { try { const q = p.clone(); q.x += (i - 3.5) * 3; q.z -= 9; g.wild.spawnAt(id, 20, q); out.push(id); } catch (e) { out.push(id + ' ERR ' + e.message); } });
    return out.join(', '); })()`);
  console.log(log);
  await sleep(4000);
  await page.shot(`${OUT}/forged-all-1.png`, { x: 0, y: 0, width: 1600, height: 900, scale: 0.6 });
  await sleep(5000);
  await page.shot(`${OUT}/forged-all-2.png`, { x: 0, y: 0, width: 1600, height: 900, scale: 0.6 });
}
