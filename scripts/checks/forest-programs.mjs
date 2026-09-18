// Why does each forest chunk get its own vertex program? Diffs two of them.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  return page.eval(`(() => {
    const p = window.wildbond.gfx.renderer._pipelines;
    const all = [...p.programs.vertex.keys()];
    const leaf = all.filter((c) => c.includes('phase'));
    const bark = all.filter((c) => c.includes('instanceMatrix') && !c.includes('phase') && !c.includes('skinIndex'));
    const diff = (a, b) => { const A = a.split(String.fromCharCode(10)), B = b.split(String.fromCharCode(10)); const out = []; for (let i = 0; i < Math.max(A.length, B.length) && out.length < 6; i++) if (A[i] !== B[i]) out.push([i, (A[i]||'').trim().slice(0, 140), (B[i]||'').trim().slice(0, 140)]); return out; };
    return { total: all.length, leaf: leaf.length, bark: bark.length, leafDiff: leaf.length > 1 ? diff(leaf[0], leaf[1]) : null, barkDiff: bark.length > 1 ? diff(bark[0], bark[1]) : null };
  })()`, 60000);
}
