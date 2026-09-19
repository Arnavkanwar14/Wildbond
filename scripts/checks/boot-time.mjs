export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  return { timings: await page.eval('window.wildbond.timings'), errors: page.console.filter((l) => /error|exception/i.test(l)).slice(0, 4) };
}
