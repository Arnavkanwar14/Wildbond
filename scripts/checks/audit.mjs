// Visual audit: what a player actually sees. Follow-camera shots in each zone at 11:00, the
// apprentice up close, a battle mid-fight, dusk over the village, and frame medians per shot.
//   WILDBOND_TAG=v1 node scripts/browser.mjs scripts/checks/audit.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'now';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false);
    window.__place = (x, z, f, hour) => { g.sky.hour = hour; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`, 60000);
  await sleep(2000);
  const spots = {
    village: [30, 165, Math.PI * 0.8, 11], sunmeadow: [150, 110, Math.PI, 11], mossglen: [-130, 80, -Math.PI * 0.6, 11],
    silverrun: [-50, -40, Math.PI * 0.9, 11], cinder: [70, -60, Math.PI * 0.75, 16.5], dusk: [30, 165, Math.PI * 0.8, 18.3],
  };
  const ms = {};
  for (const [k, [x, z, f, h]] of Object.entries(spots)) {
    await page.eval(`window.__place(${x}, ${z}, ${f}, ${h})`); await sleep(3000);
    await page.shot(`${OUT}/${TAG}-${k}.png`, CLIP);
    ms[k] = await page.eval('window.__frames(60)', 60000);
  }
  await page.eval(`window.__place(30, 165, 0, 11)`); await sleep(1500);
  await page.eval(`(() => { const g = window.wildbond; const c = g.gfx.camera; const p = g.player.position; g.player.cameraLocked = true; c.position.set(p.x + 1.1, p.y + 1.5, p.z + 2.3); c.lookAt(p.x, p.y + 1.1, p.z); })()`);
  await sleep(800); await page.shot(`${OUT}/${TAG}-apprentice.png`, CLIP);
  await page.eval(`(() => { const g = window.wildbond; g.player.cameraLocked = false; g.battle.autoGrade = 'good'; g.battle.autoChoose = (o) => ({ kind: 'move', moveId: ([...o.moves, o.basic].find((m) => m && m.affordable)).id }); g.debugBattle('emberfly', 4); })()`);
  await sleep(6000); await page.shot(`${OUT}/${TAG}-battle.png`, CLIP);
  ms.battle = await page.eval('window.__frames(60)', 60000);
  await sleep(2500); await page.shot(`${OUT}/${TAG}-battle2.png`, CLIP);
  return { ms, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
