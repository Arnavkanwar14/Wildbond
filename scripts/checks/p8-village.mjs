// P8 village: the square from the follow camera and two high views, at noon; frame median.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'p8';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3;
    window.__place = (x, z, f) => { g.flying = false; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); };
    window.__fly = (fx, fy, fz, tx, ty, tz) => { g.flying = true; g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`, 60000);
  const out = {};
  await page.eval('window.__place(18, 140, 0)'); await sleep(3000); await page.shot(`${OUT}/${TAG}-follow.png`, CLIP); out.follow = await page.eval('window.__frames(60)');
  await page.eval('window.__place(22, 172, Math.PI)'); await sleep(3000); await page.shot(`${OUT}/${TAG}-follow2.png`, CLIP);
  await page.eval('window.__fly(-6, 9, 128, 26, 0, 160)'); await sleep(1500); await page.shot(`${OUT}/${TAG}-high.png`, CLIP); out.high = await page.eval('window.__frames(60)');
  await page.eval('window.__fly(52, 3, 176, 40, 1, 160)'); await sleep(1500); await page.shot(`${OUT}/${TAG}-inn.png`, CLIP);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
