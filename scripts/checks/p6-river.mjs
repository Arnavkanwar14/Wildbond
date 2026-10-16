// P6 river banks: the audit's Silverrun spot from the follow camera, plus two bank close-ups.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'p6';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const info = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3; g.player.placeAt(new V(-50, g.field.heightAt(-50, -40), -40), Math.PI * 0.9);
    window.__fly = (fx, fy, fz, tx, ty, tz) => { g.flying = true; g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); };
    const pts = g.field.cfg.river.points; return { hw: g.field.cfg.river.halfWidth, bank: g.field.cfg.river.bank, pts: pts.slice(0, 6) }; })()`, 60000);
  await sleep(3000); await page.shot(`${OUT}/${TAG}-follow.png`, CLIP);
  const [a, b] = [info.pts[2], info.pts[3]];
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  await page.eval(`window.__fly(${mx + 7}, 2.2, ${mz + 5}, ${mx}, 0, ${mz})`); await sleep(1500); await page.shot(`${OUT}/${TAG}-bank.png`, CLIP);
  await page.eval(`window.__fly(${mx - 3}, 1.3, ${mz + 9}, ${mx}, 0, ${mz - 4})`); await sleep(1500); await page.shot(`${OUT}/${TAG}-low.png`, CLIP);
  return info;
}
