// What a player sees in Emberwick and at every waystone: follow-camera shots at 11:00 in clear
// weather, two per place (walking up to the stone, and looking back out from it), plus four
// around the Emberwick square. Also counts shader programs before and after the tour - none
// may be built during play.
//   WILDBOND_TAG=tour node scripts/browser.mjs scripts/checks/waystone-tour.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'tour';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(1); g.debug?.toggle?.(false);
    // Stand at (x, z) facing (tx, tz) with the follow camera behind (see errand-marks.mjs).
    window.__look = (x, z, tx, tz) => { const V = g.THREE.Vector3; g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
      g.player.placeAt(new V(x, g.field.heightAt(x, z), z), Math.atan2(tx - x, tz - z));
      g.player.cam.yaw = Math.atan2(x - tx, z - tz); g.player.cam.initialised = false; g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(2500);
  const programs = () => page.eval('window.wildbond.gfx.renderer._pipelines?.programs ? [window.wildbond.gfx.renderer._pipelines.programs.vertex.size, window.wildbond.gfx.renderer._pipelines.programs.fragment.size] : null');
  const before = await programs();
  const spots = await page.eval(`(() => { const g = window.wildbond; return g.restSpots.filter((s) => s.kind === 'waystone').map((s) => ({ id: s.id, x: s.x, z: s.z })); })()`);
  const [hx, hz] = await page.eval(`(() => { const p = window.wildbond.restSpots.find((s) => s.kind !== 'waystone'); return [p.x, p.z]; })()`);
  const shots = [];
  const shoot = async (name, x, z, tx, tz) => {
    await page.eval(`window.__look(${x}, ${z}, ${tx}, ${tz})`);
    await sleep(2200);
    const file = `${OUT}/${TAG}-${name}.png`;
    await page.shot(file, CLIP);
    shots.push(file);
  };
  // Emberwick: the square from four sides, looking at the hearth (the lodge closes the north side).
  for (const [k, a, r] of [['n', 0, 9], ['e', Math.PI / 2, 16], ['s', Math.PI, 16], ['w', -Math.PI / 2, 16]]) {
    await shoot(`emberwick-${k}`, hx + Math.sin(a) * r, hz - Math.cos(a) * r, hx, hz);
  }
  for (const s of spots) {
    // Walking up from 9 m out (toward the valley centre; from the shrine side for the shrine's
    // stone, which stands just past the chasm), then looking back out.
    const d = Math.hypot(s.x, s.z) || 1;
    const sgn = s.id === 'shrine' ? -1 : 1;
    const ax = s.x - sgn * (s.x / d) * 9;
    const az = s.z - sgn * (s.z / d) * 9;
    await shoot(`waystone-${s.id}-in`, ax, az, s.x, s.z);
    await shoot(`waystone-${s.id}-out`, s.x + (s.x - ax) * 0.3, s.z + (s.z - az) * 0.3, ax, az);
  }
  const after = await programs();
  return { programs: { before, after }, shots, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
