// R9 分镜阶段：声音行（极brief独白/旁白）必须进分镜与视频提示词，并标为画外音（嘴不动）
// 运行：node tests/e2e/voice_lines_r9_storyboard.mjs
import { createClient, saveEvidence, BASE } from './lib.mjs';
import { readFileSync } from 'node:fs';

const c = createClient('qa_a');
const USER = 'qa_a_1217';
const PASS = 'Qa123456x';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').replace(/[\s\u3000]+/g, '').replace(/[，。！？；：、,.!?;:"“”「」『』'’—\-…]/g, '').toLowerCase();

async function main() {
  const ev = JSON.parse(readFileSync('qa-report/evidence/voice_lines_r9_script.json', 'utf8'));
  const row = ev.rows.find((r) => r.file === 'en_screenplay.txt') || ev.rows[0];
  const pid = row.project_id;
  console.log('project', pid, row.file);
  const login = await c.post('/api/auth/login', { username: USER, password: PASS });
  if (login.status !== 200) throw new Error('登录失败');

  const start = await c.post('/api/process-storyboard', { project_id: pid, episode: 1 });
  console.log('start', start.status, start.text.slice(0, 160));
  const genId = start.json?.gen_id;
  let state = 'processing';
  let error = '';
  for (let i = 0; i < 72; i += 1) {
    await sleep(5000);
    const st = await c.get(`/api/process-storyboard/status?gen_id=${genId}&projectId=${pid}`);
    state = st.json?.state || '';
    error = st.json?.error || '';
    if (state === 'done' || state === 'error') break;
  }
  console.log('storyboard state', state, error);

  const sb = await c.get(`/api/storyboard?projectId=${pid}`);
  const scenes = (sb.json?.episodes || {})['1'] || [];
  const shots = [];
  scenes.forEach((blk) => (blk.shots || []).forEach((sh) => shots.push(sh)));
  let voiceCount = 0, narrCount = 0, promptHasInner = 0;
  const promptLines = [];
  for (const sh of shots) {
    if (String(sh.narration || '').trim()) {
      narrCount += 1;
      promptLines.push('旁白：' + sh.narration);
    }
    for (const vl of (sh.voice_lines || [])) {
      if (!vl || !String(vl.text || '').trim()) continue;
      voiceCount += 1;
      const t = String(vl.type || '');
      if (t === 'narration') continue;
      if (/内心独白|画外音|嘴不动/.test(JSON.stringify(vl))) promptHasInner += 1;
      const label = t === 'voice_over' ? '画外音（V.O.，角色不出声、嘴不动）'
        : (t === 'off_screen' ? '画外说话（O.S.，人在画外，画面内人物嘴不动）' : '内心独白（画外音，角色不出声、嘴不动）');
      promptLines.push(label + '：' + vl.text);
    }
  }
  const allText = norm(shots.map((sh) => [sh.dialogue, sh.narration, ...(sh.voice_lines || []).map((v) => v.text)].join('\n')).join('\n'));
  const srcItems = ['I never told her about the letter.', 'He is lying. He always looks left when he lies.',
    'Outside, the rain kept falling on the empty street.', 'You are late again.'];
  const kept = srcItems.filter((t) => allText.includes(norm(t)));
  const out = {
    at: new Date().toISOString(), base: BASE, project_id: pid, state, error,
    blocks: scenes.length, shots: shots.length,
    voice_lines: voiceCount, narration_shots: narrCount,
    coverage: sb.json?.voice_line_coverage || null,
    prompt_has_inner_label: promptHasInner,
    source_kept: kept.length, source_total: srcItems.length,
    kept: srcItems.map((t) => ({ text: t, kept: allText.includes(norm(t)) })),
    prompt_sample: promptLines.slice(0, 12),
  };
  saveEvidence('voice_lines_r9_storyboard.json', out);
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => { console.error('E2E FAIL', e.message); process.exit(1); });
