// A look at the live fight's first-fight coaching (src/ui/liveHelp.js) on the real GPU: the check
// wires LiveHelp onto the running LiveMode itself (present/update/exit wrapped - liveMode.js is not
// edited), starts a Bramblehog fight with a player who commands moves but never parries or steps,
// and screenshots each tip as it shows. Reports the card's box against the bottom HUD (.lv) and the
// foe's HP plate (.lv-over), and that no tip was ever up within quietBefore of an impact.
//   node scripts/browser.mjs scripts/checks/live-help-look.mjs "http://localhost:5180/?notitle&live"
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(${+(process.env.EGG ?? 0)}); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(async () => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false;
    const { LiveHelp } = await import('/src/ui/liveHelp.js');
    const tips = await (await fetch('/data/live-tips.json')).json();
    const live = await (await fetch('/data/live.json')).json();
    const L = g.live;
    const help = new LiveHelp(g, document.getElementById('ui'), tips, live);
    window.__help = help; window.__bad = 0; window.__tipLog = []; window.__vis = {};
    const present = L.present.bind(L), update = L.update.bind(L), exit = L.exit.bind(L);
    L.present = (e) => { present(e); help.event(e, L.fight.view()); };
    L.update = (dt) => { update(dt); if (!L.active) return; const v = L.fight.view(); help.update(dt, v);
      if (help.current && v.zones.some((z) => LiveHelp.answers(z) && z.left <= tips.quietBefore)) window.__bad += 1;
      if (help.current) window.__vis[help.current] = +((window.__vis[help.current] ?? 0) + dt).toFixed(2);
      if (help.current && window.__tipLog.at(-1) !== help.current) window.__tipLog.push(help.current); };
    L.exit = () => { exit(); help.exit(); };
    L.autoCommand = (F) => { if (F.ally.act) return null; const i = F.view().moves.findIndex((m) => m.cool <= 0); return i >= 0 ? i : null; };
    L.autoParry = () => null;
  })()`);
  // Text size 1.4 (settings textScale): the card grows and stays inside the window.
  const scaled = await page.eval(`(() => { const h = window.__help, root = document.documentElement; root.style.setProperty('--ui-scale', '1.4');
    h.view = { ally: { name: 'Cinderlet' }, foe: { name: 'Bramblehog' } }; h.show({ tip: h.cfg.tips[0], t: 0 });
    const b = document.querySelector('.lv-tip').getBoundingClientRect();
    const out = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), fits: b.left >= 0 && b.right <= innerWidth && b.bottom < innerHeight / 2 };
    h.reset(); root.style.setProperty('--ui-scale', '1'); return out; })()`);
  await sleep(2500);
  await page.eval(`window.wildbond.debugLive('bramblehog', 'territorial')`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  const shots = [];
  const boxes = {};
  const taken = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const s = await page.eval(`(() => { const h = window.__help, L = window.wildbond.live; return { cur: h.current, over: !!L.fight?.over, mode: window.wildbond.modes.name }; })()`);
    if (s.cur && !taken.has(s.cur)) {
      taken.add(s.cur);
      await sleep(60);
      const f = `${OUT}/live-help-${s.cur}.png`;
      await page.shot(f, CLIP);
      shots.push(f);
      boxes[s.cur] = await page.eval(`(() => { const r = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
        const card = r('.lv-tip'), hud = r('.lv'), plate = r('.lv-over'); const hit = (a, b) => !!(a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
        return { text: window.__help.text, card, overlapsHud: hit(card, hud), overlapsPlate: hit(card, plate) }; })()`);
    }
    if (s.mode !== 'live') break;
    await sleep(120);
  }
  const res = await page.eval(`({ bad: window.__bad, order: window.__tipLog, onScreen: window.__vis, fightSeconds: +(window.wildbond.live.fight?.time ?? 0).toFixed(1), result: window.wildbond.live.fight?.over, seen: window.wildbond.flags.liveTipsSeen, shown: window.__help.shown })`);
  return { pass: scaled.fits && res.bad === 0 && shots.length > 0 && Object.values(boxes).every((b) => !b.overlapsHud), ...res, textScale14: scaled, boxes, shots };
}
