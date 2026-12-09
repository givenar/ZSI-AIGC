import fs from 'node:fs';
import path from 'node:path';
const BASE = 'http://127.0.0.1:5679/api';
const COOKIE = 'na_site_token=site_4d9399205983ee3697e18514fac80f30e123b9d010baf846c943b3ea';
const headers = { Cookie: COOKIE, 'Content-Type': 'application/json' };
const pid = process.argv[2] || 'project_c58a9cf4c58b9c7dc55a';
const outDir = '/opt/northaigc/app/tests/asset-extract-eval/results';
fs.mkdirSync(outDir, { recursive: true });
const runs = [];
for (let i = 1; i <= 3; i++) {
  const st = await fetch(BASE + '/generate-asset-table', { method: 'POST', headers, body: JSON.stringify({ projectId: pid, dry_run: true }) }).then((r) => r.json());
  const t0 = Date.now();
  let payload = null;
  while (true) {
    await new Promise((r) => setTimeout(r, 4000));
    payload = await fetch(BASE + '/generate-asset-table/status?gen_id=' + st.gen_id, { headers }).then((r) => r.json());
    if (payload.done) break;
    if (Date.now() - t0 > 20 * 60 * 1000) throw new Error('timeout run ' + i);
  }
  fs.writeFileSync(path.join(outDir, `consist_${i}.json`), JSON.stringify(payload, null, 2));
  const assets = payload.assets || [];
  const core = assets
    .filter((a) => (a.type === '人物' || a.type === '场景') && a.variant_type !== 'derivative')
    .map((a) => `${a.type}|${a.name}`).sort();
  const full = assets.map((a) => `${a.type}|${a.variant_type || 'primary'}|${a.name}`).sort();
  runs.push({ core, full });
  console.log('run', i, 'core', core.length, 'full', full.length);
}
function compare(label, key) {
  const sets = runs.map((r) => new Set(r[key]));
  let stable = true;
  for (let i = 1; i < 3; i++) {
    const onlyA = [...sets[0]].filter((x) => !sets[i].has(x));
    const onlyB = [...sets[i]].filter((x) => !sets[0].has(x));
    if (onlyA.length || onlyB.length) stable = false;
    console.log(`${label} run1 vs run${i + 1}: 仅run1有`, onlyA, ' 仅run' + (i + 1) + '有', onlyB);
  }
  console.log(`${label} STABLE=`, stable);
  return stable;
}
const coreStable = compare('CORE(人物/场景主版)', 'core');
const fullStable = compare('FULL(含道具/变体)', 'full');
console.log('SUMMARY', JSON.stringify({ coreStable, fullStable }));
process.exit(coreStable ? 0 : 1);