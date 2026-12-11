// 端到端验收：全新项目 小说 → 剧本 → 资产提取 → 分镜（三环节 skill 全开）
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:5679/api';
const COOKIE = 'na_site_token=site_4d9399205983ee3697e18514fac80f30e123b9d010baf846c943b3ea';
const headers = { Cookie: COOKIE, 'Content-Type': 'application/json' };
const HERE = path.dirname(new URL(import.meta.url).pathname);
const novel = fs.readFileSync(path.join(HERE, 'fixtures', 'novel_xueye.md'), 'utf8');
const j = async (u, o = {}) => { const r = await fetch(BASE + u, { headers, ...o }); const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 200) }; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);

const name = 'E2E-SKILL-' + Date.now().toString().slice(-6);
const created = await j('/projects', { method: 'POST', body: JSON.stringify({ name }) });
const pid = created.id || created.project_id || created.project?.id;
log(`新建项目 ${name} -> ${pid}`);

await j('/novel', { method: 'POST', body: JSON.stringify({ projectId: pid, title: '雪夜归人', text: novel }) });
const batch = await j('/process-novel-chapter/batch', { method: 'POST', body: JSON.stringify({ projectId: pid, chapters: [1], concurrency: 1 }) });
let st = null;
while (Date.now() - t0 < 5 * 60 * 1000) {
  await sleep(4000);
  st = await j(`/process-novel-chapter/batch/status?projectId=${pid}&batch_id=${batch.batch_id}`);
  const ts = st?.tasks || [];
  if (ts.length && ts.every((t) => ['done', 'failed', 'cancelled'].includes(t.state))) break;
}
const ep = (st?.tasks || [])[0] || {};
log(`小说转剧本 state=${ep.state} 用时=${Math.round((Date.now() - t0) / 1000)}s`);

const doc = await j('/script?projectId=' + pid);
const script = Object.values(doc.script_episodes || {})[0] || '';
log(`剧本 chars=${script.length} 场景数=${(script.match(/【场景\s*\d+\s*[：:]/g) || []).length}`);

const g = await j('/generate-asset-table', { method: 'POST', body: JSON.stringify({ projectId: pid }) });
const ta = Date.now();
let gs = null;
while (Date.now() - ta < 8 * 60 * 1000) {
  await sleep(4000);
  gs = await j(`/generate-asset-table/status?projectId=${pid}&gen_id=${g.gen_id}`);
  if (gs.done) break;
}
log(`资产提取 state=${gs?.state} stats=${JSON.stringify(gs?.extraction_stats || {})} 用时=${Math.round((Date.now() - ta) / 1000)}s`);

const sb = await j('/process-storyboard', { method: 'POST', body: JSON.stringify({ projectId: pid, episode: 1 }) });
const tsb = Date.now();
let ss = null;
while (Date.now() - tsb < 15 * 60 * 1000) {
  await sleep(5000);
  ss = await j(`/process-storyboard/status?projectId=${pid}&gen_id=${sb.gen_id}`);
  if (ss.done) break;
}
let scenes = [];
try { scenes = JSON.parse(ss?.c || '[]'); } catch {}
const shots = scenes.reduce((a, s) => a + ((s.shots || []).length), 0);
log(`分镜 state=${ss?.state} 场=${scenes.length} 镜头=${shots} 用时=${Math.round((Date.now() - tsb) / 1000)}s`);

console.log(JSON.stringify({
  projectId: pid, name,
  script_chars: script.length,
  scenes_in_script: (script.match(/【场景\s*\d+\s*[：:]/g) || []).length,
  assets: gs?.extraction_stats || {},
  storyboard_scenes: scenes.length,
  storyboard_shots: shots,
  total_seconds: Math.round((Date.now() - t0) / 1000),
}, null, 2));