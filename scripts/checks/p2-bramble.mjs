// POLISH2 item 9: the main quest never sends you to a gate you cannot reach, and when no party
// creature can open the gate it names, the tracker says where that type lives (or that it has
// fainted / sits in storage). Then the real walk: Cinderlet in the party, walk into the Bramble
// Gate, the E prompt shows and embers rise from the thorns.
//   node scripts/browser.mjs scripts/checks/p2-bramble.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  // Each starter alone, gates as on a fresh game, then after each gate it could open.
  const cases = await page.eval(`(() => { const g = window.wildbond;
    const read = () => { const s = g.quest.current(); const v = s && g.quest.view(s); g.errands.refresh();
      const t = document.querySelector('#ui > .errands'); return { step: s?.id ?? null, title: v?.title ?? null, hint: v?.hint ?? null, kind: v?.need?.kind ?? null, mark: g.quest.mapMark()?.zone ?? null, tracker: t?.textContent.trim().replace(/\\s+/g, ' ').slice(0, 220) }; };
    const out = {};
    for (const sp of ['cinderlet', 'tuskit', 'zephling']) {
      g.party.splice(0, g.party.length, g.roster.create(sp, 5)); g.storage.splice(0);
      g.flags.gates = {};
      const seq = [read()];
      // Open whatever the quest offers while it is a gate the party is ready for; else stop.
      for (let i = 0; i < 3; i += 1) { const s = g.quest.current(); if (!s?.gate || g.gates.need(s.gate).kind !== 'ready') break; g.flags.gates[s.gate] = true; seq.push(read()); }
      out[sp] = seq;
    }
    // Fainted and stored fire creature, gates shut.
    g.flags.gates = {};
    const fire = g.roster.create('cinderlet', 5); fire.hp = 0;
    g.party.splice(0, g.party.length, g.roster.create('zephling', 5), fire);
    out.fainted = read();
    fire.hp = 1; g.party.splice(1, 1); g.storage.splice(0, g.storage.length, fire);
    out.stored = read();
    g.storage.splice(0);
    // Back to Cinderlet alone for the walk.
    const c = g.roster.create('cinderlet', 5); g.party.splice(0, g.party.length, c); g.flags.gates = {};
    // The gate prompt for a party that has no fire (shown on the screen by main.js).
    g.party.splice(0, g.party.length, g.roster.create('zephling', 5));
    out.blockedPrompt = g.gates.near(new g.THREE.Vector3(-66, 0, 60))?.text ?? null;
    g.party.splice(0, g.party.length, c); g.errands.refresh();
    return out; })()`);
  // The walk west along the road into the wall.
  await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; const x = -46, z = 56.5;
    g.player.placeAt(new V(x, g.field.heightAt(x, z), z), Math.atan2(-70 - x, 60 - z)); g.player.cam.yaw = Math.atan2(x + 70, z - 60); g.player.cam.initialised = false;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); })()`);
  let promptAt = null;
  for (let i = 0; i < 20 && promptAt === null; i += 1) {
    await sleep(400);
    const r = await page.eval(`(() => { const g = window.wildbond; const p = g.player.position; const n = g.gates.near(p);
      return { d: +Math.hypot(p.x + 70, p.z - 60).toFixed(1), text: n?.text ?? null, can: !!n?.can }; })()`);
    if (r.can) promptAt = r;
  }
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))`);
  await sleep(2500);
  const embers = await page.eval('window.wildbond.gates.embersShown || 0');
  await page.shot(`${OUT}/p2-bramble-after.png`, CLIP);
  const C = cases;
  const noGustWhileBouldersShut = ['tuskit', 'zephling', 'cinderlet'].every((sp) => C[sp][0].step !== 'gustbridge');
  const findsWithPlace = ['cinderlet', 'tuskit', 'zephling'].every((sp) => { const last = C[sp][C[sp].length - 1]; return last.step === null || last.kind === 'ready' || (last.kind === 'find' && /\(/.test(last.hint) && last.mark); });
  const pass = noGustWhileBouldersShut && findsWithPlace
    && C.fainted.kind === 'fainted' && /fainted/i.test(C.fainted.hint) && C.stored.kind === 'stored' && /storage/i.test(C.stored.hint)
    && /live here/.test(C.blockedPrompt || '') && !!promptAt && embers > 0;
  return { pass, cases, promptAt, embers, shot: `${OUT}/p2-bramble-after.png`, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
