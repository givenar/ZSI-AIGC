// R9 剧本阶段三份英文样本漏斗：原文独白 → 转剧本后保留（逐字比对）
// 运行：node tests/e2e/voice_lines_r9_script.mjs
import { createClient, saveEvidence, BASE } from './lib.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const c = createClient('qa_a');
const USER = 'qa_a_1217';
const PASS = 'Qa123456x';
const DIR = path.join(process.cwd(), 'tests', 'eval', 'r9-voice');
const SAMPLES = ['en_novel.txt', 'en_mixed.txt', 'en_screenplay.txt'];

const norm = (s) => String(s || '').replace(/[\s\u3000]+/g, '').replace(/[，。！？；：、,.!?;:"“”「」『』'’—\-…]/g, '').toLowerCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runOne(file) {
  const text = readFileSync(path.join(DIR, file), 'utf8');
  const name = 'R9-' + file.replace(/\.txt$/, '') + '-' + new Date().toISOString().slice(11, 19).replace(/:/g, '');
  const mk = await c.post('/api/projects', { name, creative: { style_key: 'photoreal', aspect_ratio: '16:9' }, request_id: 'r9s-' + file + '-' + Date.now() });
  const pid = mk.json?.project_id;
  if (!pid) throw new Error('建项目失败 ' + mk.status);
  await c.post(`/api/novel?projectId=${pid}`, { projectId: pid, title: file, text });
  const batchId = 'r9sb-' + Date.now();
  const batch = await c.post('/api/process-novel-chapter/batch', { project_id: pid, batch_id: batchId, chapters: [1], concurrency: 1 });
  if (batch.status !== 200) throw new Error('提交失败 ' + batch.status + ' ' + batch.text.slice(0, 200));
  for (let i = 0; i < 36; i += 1) {
    await sleep(5000);
    const st = await c.get(`/api/process-novel-chapter/batch/status?batch_id=${batchId}&projectId=${pid}`);
    const t = (st.json?.tasks || [])[0];
    if (!t) continue;
    if (t.state === 'done' || t.state === 'error') break;
  }
  const script = String((await c.get(`/api/script?projectId=${pid}`)).json?.content || '');
  const red = await c.post('/api/voice-lines/redetect', { project_id: pid, episode: 1 });
  return {
    file, project_id: pid,
    script_chars: script.length,
    redetect_expected: red.json?.stats?.expected ?? null,
    redetect_missing: red.json?.stats?.missing ?? null,
    suggestions: (red.json?.suggestions || []).length,
    script_excerpt: script.slice(0, 500),
    script_tail: script.slice(-600),
  };
}

async function main() {
  const login = await c.post('/api/auth/login', { username: USER, password: PASS });
  if (login.status !== 200) throw new Error('登录失败 ' + login.status);
  const rows = [];
  for (const f of SAMPLES) {
    try {
      const r = await runOne(f);
      console.log(JSON.stringify({ file: r.file, chars: r.script_chars, expected: r.redetect_expected, missing: r.redetect_missing }));
      rows.push(r);
    } catch (e) {
      console.log('FAIL', f, e.message);
      rows.push({ file: f, error: e.message });
    }
  }
  saveEvidence('voice_lines_r9_script.json', { at: new Date().toISOString(), base: BASE, rows });
  console.log(JSON.stringify(rows.map((r) => ({ file: r.file, missing: r.redetect_missing, expected: r.redetect_expected, error: r.error })), null, 2));
}

main().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
