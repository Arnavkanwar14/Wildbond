// POLISH2 item 2: villager dialogue. For each villager: walk up, press E; the line types out at the
// set speed (letters shown at two moments vs typeMs), voice blips play, E shows the rest at once and
// E again advances; the camera's close-up puts the villager's head in the middle third of the
// screen; Esc leaves and the follow camera returns. Conditional lines: each villager's set changes
// once their gate opens and again once Vaelgrim is calmed. One shot per villager.
//   node scripts/browser.mjs scripts/checks/p2-dialogue.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const GATE = { innkeeper: 'brambles', miller: 'boulders', trader: 'gustbridge' };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    window.__tap = (code) => { window.dispatchEvent(new KeyboardEvent('keydown', { code })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code })), 60); };
    window.__blips = 0; const play = g.sfx.play.bind(g.sfx); g.sfx.play = (n, o) => { if (/^blip/.test(n)) window.__blips += 1; return play(n, o); }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  const ms = await page.eval(`(async () => (await import('/data/npcs.json')).default.dialogue.typeMs.normal)()`);
  const ids = await page.eval(`window.wildbond.villagers?.list?.map((n) => n.spec.id) ?? null`);
  const results = [];
  for (const id of ids) {
    await page.eval(`(() => { const g = window.wildbond, n = g.villagers.list.find((x) => x.spec.id === '${id}'); const p = n.built.group.position;
      const f = n.rest, x = p.x + Math.sin(f) * 1.6, z = p.z + Math.cos(f) * 1.6;
      g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), f + Math.PI); g.player.cam.yaw = f; g.player.cam.initialised = false; window.__blips = 0; })()`);
    await sleep(900);
    await page.eval(`window.__tap('KeyE')`);
    await page.waitFor('window.wildbond.dialogue.active', 5000).catch(() => {});
    await sleep(250);
    const a = await page.eval(`[document.querySelector('.dialogue .dl-line').textContent.length, window.wildbond.dialogue.lines[0].length, Math.round(performance.now() - window.wildbond.dialogue.started)]`);
    const ta = a[2];
    await sleep(900);
    // the close-up has settled: where is the villager's head on screen?
    const frame = await page.eval(`(() => { const g = window.wildbond, n = g.dialogue.villager; const h = n.head.getWorldPosition(new g.THREE.Vector3()).project(g.gfx.camera);
      return { x: +((h.x + 1) / 2).toFixed(2), y: +((1 - h.y) / 2).toFixed(2), bars: !document.querySelector('.dl-bars').hidden, shot: !!g.player.cam.shot }; })()`);
    await page.shot(`${OUT}/p2-dialogue-${id}.png`, CLIP);
    // E while typing shows the whole line; E again advances.
    await page.eval(`(() => { const d = window.wildbond.dialogue; d.started = performance.now(); d.typed = 0; })()`);
    await sleep(120);
    await page.eval(`window.__tap('KeyE')`);
    await sleep(200);
    const skip = await page.eval(`(() => { const d = window.wildbond.dialogue; return { full: document.querySelector('.dialogue .dl-line').textContent === d.lines[d.i], i: d.i }; })()`);
    await page.eval(`window.__tap('KeyE')`);
    await sleep(200);
    const next = await page.eval(`window.wildbond.dialogue.active ? window.wildbond.dialogue.i : 'closed'`);
    const blips = await page.eval('window.__blips');
    await page.eval(`window.__tap('Escape')`);
    await sleep(400);
    const after = await page.eval(`({ active: window.wildbond.dialogue.active, shot: !!window.wildbond.player.cam.shot, frozen: window.wildbond.player.frozen })`);
    // conditional lines
    const lines = await page.eval(`(() => { const g = window.wildbond, v = g.villagers, s = v.list.find((x) => x.spec.id === '${id}').spec;
      const flags = JSON.stringify(g.flags.gates ?? {}), calmed = g.flags.guardianCalmed;
      const base = v.linesFor(s, g)[1] ?? v.linesFor(s, g)[0];
      (g.flags.gates ??= {})['${GATE[id]}'] = true; const gate = v.linesFor(s, g)[1] ?? v.linesFor(s, g)[0];
      g.flags.guardianCalmed = true; const calm = v.linesFor(s, g)[1] ?? v.linesFor(s, g)[0];
      g.flags.gates = JSON.parse(flags); g.flags.guardianCalmed = calmed;
      return { base, gate, calm }; })()`);
    const expected = Math.floor(ta / ms);
    results.push({ id, typed: a[0], of: a[1], atMs: ta, expected, frame, skip, next, blips, after, changes: new Set([lines.base, lines.gate, lines.calm]).size, gateLine: lines.gate.slice(0, 60) });
  }
  const pass = results.length === 3 && results.every((r) => r.typed > 0 && r.typed < r.of && Math.abs(r.typed - r.expected) <= 4
    && r.frame.x > 0.33 && r.frame.x < 0.67 && r.frame.bars && r.frame.shot && r.skip.full && r.skip.i === 0 && r.next === 1
    && r.blips > 0 && !r.after.active && !r.after.shot && !r.after.frozen && r.changes === 3);
  return { pass, ms, results, shots: ids.map((id) => `${OUT}/p2-dialogue-${id}.png`), errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
