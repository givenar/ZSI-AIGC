import fs from 'node:fs';
const BASE = 'http://127.0.0.1:5679/api';
const script = fs.readFileSync('/opt/northaigc/app/tests/asset-extract-eval/fixtures/modern_multi/script.md', 'utf8');
const username = 'evalz' + String(Date.now()).slice(-6);
const password = 'Eval2026abc';

const regRes = await fetch(BASE + '/auth/register', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username, password, display_name: '端到端验证' }),
});
const reg = await regRes.json();
const token = (regRes.headers.getSetCookie ? regRes.headers.getSetCookie() : []).map((c) => c.split(';')[0]).find((c) => c.startsWith('na_site_token='));
if (!token) throw new Error('register failed: ' + JSON.stringify(reg).slice(0, 300));
console.log('registered', username, token.slice(0, 30));
const headers = { Cookie: token, 'Content-Type': 'application/json' };

const pj = await fetch(BASE + '/projects', { method: 'POST', headers, body: JSON.stringify({ name: '端到端-雨夜归人' }) }).then((r) => r.json());
const pid = pj.id || pj.project_id || pj.project?.id || pj.projectId;
console.log('project', pid);

await fetch(BASE + '/script?projectId=' + encodeURIComponent(pid), { method: 'POST', headers, body: JSON.stringify({ content: script }) });
console.log('script saved');

const st = await fetch(BASE + '/generate-asset-table', { method: 'POST', headers, body: JSON.stringify({ projectId: pid }) }).then((r) => r.json());
console.log('gen', st.gen_id);
const t0 = Date.now();
let payload = null;
while (true) {
  await new Promise((r) => setTimeout(r, 5000));
  payload = await fetch(BASE + '/generate-asset-table/status?gen_id=' + st.gen_id, { headers }).then((r) => r.json());
  if (payload.done) break;
  if (Date.now() - t0 > 20 * 60 * 1000) throw new Error('timeout');
}
const stats = payload.extraction_stats || {};
const scenes = (payload.assets || []).filter((a) => a.type === '场景');
console.log('done state', payload.state, 'stats', JSON.stringify(stats), 'assets', (payload.assets || []).length);
console.log('scenes', scenes.map((s) => s.name).join(' / '));
fs.writeFileSync('/opt/northaigc/app/tests/asset-extract-eval/results/e2e.json', JSON.stringify({ username, password, token, pid, stats, assets: payload.assets, scenes }, null, 2));
console.log('E2E_READY', JSON.stringify({ username, password, pid }));