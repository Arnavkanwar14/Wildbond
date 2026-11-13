// Errand markers (NEXT-PLAN Stage 4 item 1): "!" over villagers with an errand to give, "?" over one
// owed a return, and the objective arrow. Walks one errand through its states and reads the DOM.
//   node scripts/browser.mjs scripts/checks/errand-marks.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.screens.settings.guidance = 'full'; g.screens.apply(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.debug.toggle(false); g.sky.hour = 11; g.weatherSystem.force('clear', true); g.flags.errands = {};
    // The main quest also steers the arrow (scripts/checks/main-quest.mjs); finish it so this check sees errands alone.
    g.flags.gates = { brambles: true, boulders: true, gustbridge: true }; g.flags.guardianCalmed = true;
    const vs = g.villagers.list; const cx = vs.reduce((s, v) => s + v.spec.at[0], 0) / vs.length; const cz = vs.reduce((s, v) => s + v.spec.at[1], 0) / vs.length;
    // Stand 14 m south-ish of the villagers' centre, facing them.
    // The follow camera sits at focus + (sin yaw, -, cos yaw) * distance, so it looks toward a
    // point (tx, tz) with yaw = atan2(x - tx, z - tz), and away from it with the opposite sign.
    window.__face = (x, z, away, tx = cx, tz = cz) => { const V = g.THREE.Vector3; const p = new V(x, g.field.heightAt(x, z), z);
      const f = Math.atan2(tx - x, tz - z) + (away ? Math.PI : 0); g.player.placeAt(p, f);
      g.player.cam.yaw = away ? Math.atan2(tx - x, tz - z) : Math.atan2(x - tx, z - tz); g.player.cam.initialised = false; };
    window.__spot = [cx + 4, cz + 14];
    window.__read = () => ({ marks: [...document.querySelectorAll('#ui > .errand-mark')].filter((e) => !e.hidden).map((e) => e.textContent),
      arrow: document.querySelector('#ui > .errand-arrow').hidden ? null : { label: document.querySelector('.errand-arrow span').textContent,
        inside: document.querySelector('#ui > .errand-arrow').classList.contains('inside'), at: document.querySelector('#ui > .errand-arrow').style.transform } });
    window.__face(...window.__spot, false); })()`);
  await sleep(2500);
  const out = {};
  out.fresh = await page.eval('window.__read()');
  await page.shot(`${OUT}/errand-1-fresh.png`, CLIP);

  // Accept the miller's errand (meet a Rillfin): his "!" goes, the arrow points toward Silverrun.
  await page.eval(`(() => { const g = window.wildbond; g.errands.talk(g.villagers.list.find((v) => v.spec.id === 'miller').spec); })()`);
  await sleep(800);
  out.accepted = await page.eval('window.__read()');
  await page.shot(`${OUT}/errand-2-accepted.png`, CLIP);

  // Goal met: "?" over the miller, and the arrow points back at him once you are far enough away.
  // Walk to 18 m from the miller first: past the villagers' draw distance they (and their marks) hide.
  await page.eval(`(() => { const g = window.wildbond; g.seen.add('rillfin'); g.errands.refresh();
    const m = g.villagers.list.find((v) => v.spec.id === 'miller').spec.at; window.__face(m[0] + 6, m[1] + 17, false, m[0], m[1]); })()`);
  await sleep(2500);
  out.ready = await page.eval('window.__read()');
  await page.shot(`${OUT}/errand-3-ready.png`, CLIP);
  // Walk off 40 m and turn away: the miller is behind the camera, so the arrow sits at an edge.
  await page.eval(`(() => { const g = window.wildbond; const s = window.__spot; const m = g.villagers.list.find((v) => v.spec.id === 'miller').spec.at;
    window.__face(s[0] + 10, s[1] + 40, true, m[0], m[1]); })()`);
  await sleep(2500);
  out.awayBehind = await page.eval('window.__read()');
  await page.shot(`${OUT}/errand-4-behind.png`, CLIP);

  // In battle everything hides.
  await page.eval(`(() => { const g = window.wildbond; g.battle.autoGrade = 'perfect'; g.battle.autoChoose = (o) => ({ kind: 'move', moveId: o.basic.id }); g.debugBattle('thistlewisp', 2); })()`);
  await sleep(3000);
  out.battle = await page.eval('window.__read()');
  // Visible on screen, not just un-hidden (display: flex once beat the hidden attribute).
  out.battleDrawn = await page.eval(`[...document.querySelectorAll('#ui > .errand-mark, #ui > .errand-arrow')].filter((e) => e.getBoundingClientRect().width > 0).length`);
  await page.shot(`${OUT}/errand-5-battle.png`, CLIP);
  const pass = out.fresh.marks.includes('!') && !out.fresh.arrow && /Rillfin/.test(out.accepted.arrow?.label ?? '') && out.ready.marks.includes('?')
    && /Tobin/.test(out.ready.arrow?.label ?? '') && out.awayBehind.arrow?.inside === false && !out.battle.arrow && out.battleDrawn === 0;
  return { pass, out, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
