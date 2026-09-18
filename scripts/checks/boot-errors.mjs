// Boots and reports the first distinct console errors, or none.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await page.eval('(async () => { const g = window.wildbond; g.loop.stop(); if (g.prologue.active) g.prologue.choose(2); await g.bench(3); })()', 60000);
  const errs = [...new Set(page.console.filter((l) => /error|exception/i.test(l)).map((l) => l.slice(0, 150)))];
  return { errors: errs.slice(0, 4), count: errs.length };
}
