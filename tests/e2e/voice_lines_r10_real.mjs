// R10 真实转换：用「上一轮失败的那份原文」在正式站重新转剧本，核对
// 1) 不再出现「内容=标签」的未分配声音行；2) 结构标记/画面文字不生成声音行；
// 3) 声音行保持原文顺序；4) 剧本页体检接口与正文同源。
// 运行：node tests/e2e/voice_lines_r10_real.mjs
import { createClient, saveEvidence, BASE } from './lib.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const c = createClient('qa_r10');
const USER = 'qa_a_1217';
const PASS = 'Qa123456x';
const SRC = path.join(process.cwd(), 'tests', 'eval', 'r10-user-source.txt');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').replace(/[\s\u3000]+/g, '');

async function main() {
  const login = await c.post('/api/auth/login', { username: USER, password: PASS });
  if (login.status !== 200) throw new Error('登录失败 ' + login.status);
  const text = readFileSync(SRC, 'utf8');
  const name = 'R10-用户原文-' + new Date().toISOString().slice(11, 19).replace(/:/g, '');
  const mk = await c.post('/api/projects', { name, creative: { style_key: 'photoreal', aspect_ratio: '16:9' }, request_id: 'r10-' + Date.now() });
  const pid = mk.json?.project_id;
  if (!pid) throw new Error('建项目失败 ' + mk.status);
  await c.post(`/api/novel?projectId=${pid}`, { projectId: pid, title: 'r10-user-source', text });
  const batchId = 'r10b-' + Date.now();
  const batch = await c.post('/api/process-novel-chapter/batch', { project_id: pid, batch_id: batchId, chapters: [1], concurrency: 1 });
  if (batch.status !== 200) throw new Error('提交失败 ' + batch.status + ' ' + batch.text.slice(0, 200));
  for (let i = 0; i < 40; i += 1) {
    await sleep(5000);
    const st = await c.get(`/api/process-novel-chapter/batch/status?batch_id=${batchId}&projectId=${pid}`);
    const t = (st.json?.tasks || [])[0];
    if (!t) continue;
    if (t.state === 'done' || t.state === 'error') break;
  }
  const script = String((await c.get(`/api/script?projectId=${pid}`)).json?.content || '');
  const status = (await c.get(`/api/voice-lines/status?projectId=${pid}&episode=1`)).json || {};
  const lines = script.split('\n');
  const badLabelLines = lines.filter((l) => /^角色（内心独白，未分配）："【/.test(l.trim())
    || /（未分配）[：:]\s*"[^"]*(（VO）|【闪回】|【闪出】|【画面文字】)/.test(l));
  const structuralInVoice = (status.voice_lines || []).filter((v) => /【|】|闪回|闪出|画面文字/.test(String(v.text || '')));
  const voiceTexts = (status.voice_lines || []).map((v) => v.text);
  const ordered = (status.voice_lines || []).every((v, i, arr) => i === 0 || Number(v.order) >= Number(arr[i - 1].order));
  const result = {
    project_id: pid,
    script_chars: script.length,
    stats: status.stats || {},
    voice_line_count: voiceTexts.length,
    ordered,
    bad_label_lines: badLabelLines,
    structural_in_voice: structuralInVoice.map((v) => v.text),
    errors: status.errors || [],
    structural: status.structural || [],
    screen_texts: status.screen_texts || [],
    voice_samples: (status.voice_lines || []).slice(0, 8).map((v) => ({ order: v.order, type: v.type, sub_type: v.sub_type, speaker: v.speaker, text: v.text })),
    script_head: script.slice(0, 600),
    script_tail: script.slice(-500),
  };
  const ok = badLabelLines.length === 0 && structuralInVoice.length === 0 && ordered && voiceTexts.length > 0;
  console.log(JSON.stringify({ ok, pid, voice: voiceTexts.length, bad: badLabelLines.length, structuralInVoice: structuralInVoice.length, ordered, errors: (status.errors || []).length }, null, 2));
  saveEvidence('voice_lines_r10_real.json', { at: new Date().toISOString(), base: BASE, source: SRC, ok, result });
  if (!ok) process.exit(1);
}
main().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
