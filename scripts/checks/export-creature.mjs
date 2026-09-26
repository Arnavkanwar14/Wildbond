// Exports one species' body (the meshes on its body material, with the skeleton) in bind pose as
// a .glb, for the Blender pass (tools/blender/). WILDBOND_IDS=zephling node scripts/browser.mjs this
import { writeFileSync } from 'node:fs';
const ID = process.env.WILDBOND_IDS || 'zephling';
const OUT = process.env.EXPORT_OUT || `C:/dev/Wildbond/assets/creatures/${ID}-source.glb`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const b64 = await page.eval(`import('/src/dev/exportCreature.js').then((m) => m.exportCreature('${ID}'))`, 120000);
  const glb = Buffer.from(b64.glb, 'base64');
  writeFileSync(OUT, glb);
  writeFileSync(OUT.replace('-source.glb', '-locks.json'), JSON.stringify(b64.locks));
  return { file: OUT, bytes: glb.length, locks: b64.locks.length, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
