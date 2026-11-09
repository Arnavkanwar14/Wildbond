// POLISH2 item 6: battle help. Two real battles driven through the menu with keys (Timing assist
// on Automatic presses each ring), checking: the key legend is on screen, each tip shows once and
// never again in the second battle, seen tips are in the save, a remapped Strike key shows in the
// menu, the Wider assist turns impact +-120 ms into Resonant while Off grades exactly as before,
// and the journal's Battle tab lists every term.
//   node scripts/browser.mjs scripts/checks/p2-battle-help.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  await page.eval(`(() => { const g = window.wildbond; g.flags.tipsSeen = {}; g.battle.autoChoose = null; g.battle.autoGrade = null;
    g.screens.settings.timingAssist = 'auto'; g.screens.settings.remap = { basic: 'KeyG' }; g.screens.apply();
    window.__tap = (code) => { window.dispatchEvent(new KeyboardEvent('keydown', { code })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code })), 50); }; })()`);
  const fight = async (species, shotAt) => {
    await page.eval(`window.wildbond.debugBattle('${species}', 3)`);
    await page.waitFor(`window.wildbond.modes.name === 'battle'`, 20000);
    const t0 = Date.now();
    let menus = 0;
    let menuInfo = null;
    while (Date.now() - t0 < 120000) {
      const st = await page.eval(`(() => { const g = window.wildbond; const ui = g.battle.ui;
        return { mode: g.modes.name, menu: !!ui.chooseResolve, banner: !ui.bannerEl.hidden, legend: ui.help.legend.hidden ? null : ui.help.legend.textContent,
          tip: ui.help.card.hidden ? null : ui.help.card.textContent, basicKey: ui.basicBtn.querySelector('kbd')?.textContent ?? null }; })()`);
      if (st.mode !== 'battle') break;
      if (st.menu) {
        menus += 1;
        if (menus === 1) { menuInfo = st; if (shotAt) await page.shot(`${OUT}/${shotAt}`, CLIP); }
        await page.eval(`window.__tap('KeyG')`);
      } else if (st.banner) await page.eval(`window.__tap('Enter')`);
      await sleep(350);
    }
    return { menus, menuInfo };
  };
  const b1 = await fight('thistlewisp', 'p2-help-menu.png');
  const shown1 = await page.eval('[...window.wildbond.battle.ui.help.shown]');
  await sleep(1500);
  const b2 = await fight('thistlewisp', null);
  const shown2 = (await page.eval('[...window.wildbond.battle.ui.help.shown]')).slice(shown1.length);
  await page.eval('window.wildbond.save()');
  const saved = await page.eval(`(() => { const slot = localStorage.getItem('wildbond.slot') || '1'; return Object.keys(JSON.parse(localStorage.getItem('wildbond.save.' + slot)).flags.tipsSeen || {}); })()`);
  // Grading: Off is the plain ring; Wider widens round the impact.
  const grading = await page.eval(`(async () => { const { assistRing } = await import('/src/ui/battleHelp.js'); const { gradePress } = await import('/src/battle/formulas.js');
    const rules = (await import('/data/battle.json')).default; const ring = rules.ring; const off = assistRing(ring, 'off', rules.assist.wider); const wide = assistRing(ring, 'wider', rules.assist.wider);
    let same = true; for (let ms = 0; ms <= 820; ms += 5) if (gradePress(ms, off) !== gradePress(ms, ring)) same = false;
    return { offIdentical: same, wideAt: [gradePress(ring.impactMs - 120, wide), gradePress(ring.impactMs + 120, wide)], plainAt: [gradePress(ring.impactMs - 120, ring), gradePress(ring.impactMs + 120, ring)], wide: [wide.resonant, wide.perfect] }; })()`);
  // Journal glossary.
  await page.eval(`(() => { const g = window.wildbond; g.journal.open(); g.journal.setTab('battle'); })()`);
  await sleep(500);
  const glossary = await page.eval(`document.querySelectorAll('.jr-glossary li').length`);
  const tipCount = await page.eval(`(async () => (await import('/data/tips.json')).default.tips.length)()`);
  await page.shot(`${OUT}/p2-help-glossary.png`, CLIP);
  await page.eval(`(() => { const g = window.wildbond; g.journal.close(); g.screens.settings.timingAssist = 'off'; g.screens.settings.remap = {}; g.screens.apply(); })()`);
  const pass = !!b1.menuInfo?.legend && b1.menuInfo.basicKey === 'G' && /G/.test(b1.menuInfo.legend)
    && shown1.length >= 3 && new Set([...shown1, ...shown2]).size === shown1.length + shown2.length
    && [...shown1, ...shown2].every((id) => saved.includes(id)) && saved.every((id) => [...shown1, ...shown2].includes(id))
    && grading.offIdentical && grading.wideAt.every((x) => x === 'resonant') && glossary === tipCount;
  return { pass, b1, b2, shown1, shown2, saved, grading, glossary, tipCount, shots: [`${OUT}/p2-help-menu.png`, `${OUT}/p2-help-glossary.png`], errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
