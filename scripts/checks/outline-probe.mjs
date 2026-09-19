// Are creature outline hulls in the scene and drawn? Counts them and screenshots one creature
// with hulls on and off.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const CLOSE = { x: 450, y: 97, width: 700, height: 560, scale: 0.7 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  const info = await page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); g.debug.toggle(false); if (g.prologue.active) g.prologue.choose(2);
    g.flying = g.lineup.toggle(); g.sky.hour = 11; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment(); g.gfx.grade.snap('emberwick');
    g.lineup.focus(2); g.lineup.update(1 / 60, g.gfx.camera);
    window.__hulls = []; g.gfx.scene.traverse((o) => { if (o.userData.outline) window.__hulls.push(o); });
    window.__frame = async () => { for (let k = 0; k < 3; k += 1) { g.gfx.render(); await g.gfx.renderer.backend.device.queue.onSubmittedWorkDone(); } };
    await window.__frame();
    const h = window.__hulls[0];
    return { hulls: window.__hulls.length, first: h && { visible: h.visible, verts: h.geometry.attributes.position.count, parent: h.parent && h.parent.type, bones: h.skeleton && h.skeleton.bones.length } };
  })()`, 120000);
  await page.shot(`${OUT}/o-on.png`, CLOSE);
  await page.eval('(async () => { for (const h of window.__hulls) h.visible = false; await window.__frame(); })()', 60000);
  await page.shot(`${OUT}/o-off.png`, CLOSE);
  info.errors = [...new Set(page.console.filter((l) => /error|exception/i.test(l)).map((l) => l.slice(0, 200)))].slice(0, 4);
  return info;
}
