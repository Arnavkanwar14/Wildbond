export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 6000));
  return { timings: await page.eval('window.wildbond.timings'), console: page.console.filter((l) => !/vite\]/.test(l)).map((l) => l.slice(0, 300)) };
}
