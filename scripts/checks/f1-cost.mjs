// P8 cost: village follow view, villagers and props on/off alternated in one session.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3; g.player.placeAt(new V(18, g.field.heightAt(18, 140), 140), 0);
    g.weatherSystem.force('rain', true); g.weatherSystem.update(40, 'emberwick'); window.__v = (on) => { g.weatherSystem.rain.material.visible = on; };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`);
  await sleep(4000);
  const on = [], off = [];
  for (let i = 0; i < 4; i += 1) {
    await page.eval('window.__v(true)'); await sleep(400); on.push(await page.eval('window.__frames(60)'));
    await page.eval('window.__v(false)'); await sleep(400); off.push(await page.eval('window.__frames(60)'));
  }
  return { rainOn: on, rainOff: off };
}
