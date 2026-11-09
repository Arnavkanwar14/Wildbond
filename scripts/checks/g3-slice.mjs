// G3 slice: from one egg (EGG=0|1|2, default 0) to flags.guardianCalmed with game actions only.
// Fights are debugBattle encounters played by the real battle mode (every ring Resonant, the
// strongest move, a Seal Card when a needed type is weak); gates open by walking up and pressing E;
// the wind bridge is ridden; the Guardian is woken with E. Moving between places is a teleport
// (placeAt) standing in for the walk. The simulation is fast-forwarded with loop.advance, and the
// simulated time used is reported against the plan's 6-minute budget.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const EGG = Number(process.env.EGG || 0);
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => {
    const g = window.wildbond;
    const V = g.THREE.Vector3;
    const S = window.__slice = { t0: g.loop.time, fights: 0, wins: 0, sealed: [], log: [] };
    // Runs the simulation for up to \`secs\` simulated seconds, or until \`until()\` holds.
    S.run = async (secs, until = () => false) => {
      const end = g.loop.time + secs;
      while (g.loop.time < end && !until()) { g.loop.advance(0.1, { render: false }); await new Promise((r) => setTimeout(r, 0)); }
    };
    S.go = (x, z, tx, tz) => g.player.placeAt(new V(x, g.field.heightAt(x, z), z), Math.atan2(tx - x, tz - z));
    S.press = async (code) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code }));
      await S.run(0.1);
      window.dispatchEvent(new KeyboardEvent('keyup', { code }));
      await S.run(0.1);
    };
    const type = (id) => g.roster.species(id).type;
    S.has = (t) => g.party.some((m) => type(m.speciesId) === t);
    // The strongest move it can pay Focus for (chains count every hit); the free Strike otherwise.
    S.best = (o) => [...o.moves, o.basic].filter((m) => m && m.affordable)
      .sort((x, y) => y.power * (y.hits || 1) * y.multiplier - x.power * (x.hits || 1) * x.multiplier)[0];
    // One wild fight where the apprentice stands, played to the end by the battle mode.
    S.fight = async (speciesId, level, sealIt) => {
      const b = g.battle;
      b.autoGrade = 'resonant';
      b.autoChoose = (o, battle) => {
        const foe = battle.foe;
        if (sealIt && o.seal && o.seal.cards > 0 && foe.hp / g.roster.stats(foe).hp < 0.45) return { kind: 'seal' };
        return { kind: 'move', moveId: S.best(o).id };
      };
      await g.debugBattle(speciesId, level);
      await S.run(240, () => g.modes.name === 'explore');
      S.fights += 1;
      const r = b.outcome?.result;
      if (r === 'win' || r === 'sealed') S.wins += 1;
      if (r === 'sealed') S.sealed.push(speciesId);
      S.log.push(speciesId + '@' + level + ':' + r + ' lead Lv ' + g.party[0].level);
      g.rest();
      return r;
    };
  })()`);
  // Hatch the egg and step out into Sunmeadow's open grass.
  await page.eval(`(async () => { const g = window.wildbond; const S = window.__slice; g.prologue.choose(${EGG}); await S.run(2); g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c); S.go(132, 96, 140, 100); await S.run(1); })()`);
  const out = { egg: await page.eval('window.wildbond.party[0].speciesId') };

  // Seal what the road needs: earth for the Boulder Gate, wind for the Gust Bridge.
  await page.eval(`(async () => { const S = window.__slice; const g = window.wildbond;
    for (let i = 0; i < 5 && !S.has('wind'); i += 1) await S.fight('thistlewisp', 3, true);
    for (let i = 0; i < 6 && g.party[0].level < 8; i += 1) await S.fight('bramblehog', Math.min(7, g.party[0].level), false);
    for (let i = 0; i < 5 && !S.has('earth'); i += 1) await S.fight('pebblehorn', 7, true);
  })()`, 900000);
  // Grind to the Guardian's level on the Cinder Steps' strongest creature.
  await page.eval(`(async () => { const S = window.__slice; const g = window.wildbond;
    for (let i = 0; i < 20 && g.party[0].level < 13; i += 1) {
      const lv = g.party[0].level;
      await S.fight(lv < 10 ? 'pebblehorn' : 'cragmaw', Math.min(12, lv), false);
    }
  })()`, 1800000);
  out.lead = await page.eval('({ species: window.wildbond.party[0].speciesId, level: window.wildbond.party[0].level })');
  out.party = await page.eval('window.wildbond.party.map((m) => m.speciesId + ' + "' Lv '" + ' + m.level)');

  // The road: Smash the Boulder Gate, Gust the bridge and ride it, then wake the Guardian.
  out.road = await page.eval(`(async () => { const S = window.__slice; const g = window.wildbond; const r = {};
    const at = g.gates.list.find((x) => x.id === 'boulders').at;
    S.go(at.x + 4, at.z + 1, at.x, at.z); await S.run(0.5);
    await S.press('KeyE'); await S.run(6, () => g.gates.isOpen('boulders'));
    r.boulders = g.gates.isOpen('boulders');
    const e = g.gates.ends[0];
    S.go(e.x, e.z + 1, e.x, e.z - 10); await S.run(0.5);
    await S.press('KeyE'); await S.run(6, () => g.gates.isOpen('gustbridge'));
    r.bridge = g.gates.isOpen('gustbridge');
    const z0 = g.player.position.z;
    await S.press('KeyE'); await S.run(8, () => !g.gates.riding && Math.abs(g.player.position.z - z0) > 5);
    r.crossed = Math.round(g.player.position.z - z0);
    const c = g.guardian.centre;
    S.go(c.x - 8, c.z + 9, c.x, c.z); await S.run(0.5);
    return r; })()`, 120000);
  await page.shot(`${OUT}/g3-slice-${EGG}-shrine.png`, CLIP);
  out.guardian = await page.eval(`(async () => { const S = window.__slice; const g = window.wildbond;
    const b = g.battle; b.autoGrade = 'resonant';
    b.autoChoose = (o) => (o.surge && o.surge.ready ? { kind: 'surge' } : { kind: 'move', moveId: S.best(o).id });
    for (let tries = 0; tries < 3 && !g.flags.guardianCalmed; tries += 1) {
      const c = g.guardian.centre; S.go(c.x - 8, c.z + 9, c.x, c.z); await S.run(0.5);
      await S.press('KeyE');
      await S.run(400, () => g.modes.name === 'explore' && g.battle.outcome);
      S.log.push('vaelgrim:' + b.outcome?.result + ' turns ' + b.battle.turns);
      if (!g.flags.guardianCalmed) g.rest();
    }
    return { calmed: !!g.flags.guardianCalmed, tries: S.log.filter((l) => l.startsWith('vaelgrim')).length };
  })()`, 900000);
  out.simMinutes = await page.eval('+((window.wildbond.loop.time - window.__slice.t0) / 60).toFixed(1)');
  out.fights = await page.eval('window.__slice.fights');
  out.sealed = await page.eval('window.__slice.sealed');
  out.log = await page.eval('window.__slice.log');
  out.withinBudget = out.guardian.calmed && out.simMinutes <= 6;
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
