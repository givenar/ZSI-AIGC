import fs from 'node:fs';
import path from 'node:path';
const BASE = 'http://127.0.0.1:5679/api';
const COOKIE = 'na_site_token=site_4d9399205983ee3697e18514fac80f30e123b9d010baf846c943b3ea';
const headers = { Cookie: COOKIE, 'Content-Type': 'application/json' };
const fx = '/opt/northaigc/app/tests/asset-extract-eval/fixtures';
const results = '/opt/northaigc/app/tests/asset-extract-eval/results';
const list = process.argv.slice(2).length ? process.argv.slice(2) : ['duanxiang01_demo', 'duanxiang', 'wushu_linzhou', 'modern_multi'];
fs.mkdirSync(results, { recursive: true });

const projRes = await fetch(BASE + '/projects?limit=200', { headers }).then((r) => r.json());
const byName = new Map((projRes.projects || []).map((p) => [p.name, p.id]));
async function ensure(name) {
  const key = 'EVAL-' + name;
  if (byName.has(key)) return byName.get(key);
  const r = await fetch(BASE + '/projects', { method: 'POST', headers, body: JSON.stringify({ name: key }) }).then((x) => x.json());
  const id = r.id || r.project_id || r.project?.id || r.projectId;
  if (!id) throw new Error('create project failed: ' + JSON.stringify(r).slice(0, 200));
  byName.set(key, id);
  console.log('created', key, id);
  return id;
}

for (const name of list) {
  const pid = await ensure(name);
  const script = fs.readFileSync(path.join(fx, name, 'script.md'), 'utf8');
  const save = await fetch(BASE + '/script?projectId=' + encodeURIComponent(pid), { method: 'POST', headers, body: JSON.stringify({ content: script }) }).then((r) => r.json());
  console.log(name, 'script saved', pid, 'version', save.version || save.script_version || '');
  const st = await fetch(BASE + '/generate-asset-table', { method: 'POST', headers, body: JSON.stringify({ projectId: pid, dry_run: true }) }).then((r) => r.json());
  if (!st.gen_id) throw new Error('start failed: ' + JSON.stringify(st).slice(0, 300));
  console.log(name, 'gen', st.gen_id);
  const t0 = Date.now();
  let payload = null;
  while (true) {
    await new Promise((r) => setTimeout(r, 5000));
    payload = await fetch(BASE + '/generate-asset-table/status?gen_id=' + st.gen_id, { headers }).then((r) => r.json());
    if (payload.done) break;
    if (Date.now() - t0 > 25 * 60 * 1000) { console.log(name, 'TIMEOUT'); break; }
  }
  fs.writeFileSync(path.join(results, name + '.json'), JSON.stringify(payload, null, 2));
  console.log('DONE', name, 'state=' + payload.state, 'count=' + (payload.assets || []).length, 'stats=' + JSON.stringify(payload.extraction_stats), 'cov=' + JSON.stringify(payload.coverage_review));
}