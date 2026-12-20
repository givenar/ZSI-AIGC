// 只读检查：读取已生成的分镜，统计声音行保留与视频提示词口径
import { createClient, saveEvidence, BASE } from './lib.mjs';
const c = createClient('qa_a');
const PIDS = process.argv.slice(2);
const norm = (s) => String(s || '').replace(/[\s\u3000]+/g, '').replace(/[，。！？；：、,.!?;:"“”「」『』'’—\-…]/g, '').toLowerCase();
const login = await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
if (login.status !== 200) throw new Error('登录失败');
const out = [];
for (const pid of PIDS) {
  const sb = await c.get(`/api/storyboard?projectId=${pid}`);
  const eps = sb.json?.episodes || {};
  const scenes = eps['1'] || [];
  const shots = [];
  scenes.forEach((b) => (b.shots || []).forEach((s) => shots.push(s)));
  let voice = 0, narr = 0, promptLines = [];
  for (const sh of shots) {
    if (String(sh.narration || '').trim()) { narr += 1; promptLines.push('旁白：' + sh.narration); }
    for (const vl of (sh.voice_lines || [])) {
      if (!vl || !String(vl.text || '').trim()) continue;
      voice += 1;
      const t = String(vl.type || '');
      if (t === 'narration') continue;
      const label = t === 'voice_over' ? '画外音（V.O.，角色不出声、嘴不动）'
        : (t === 'off_screen' ? '画外说话（O.S.，人在画外，画面内人物嘴不动）' : '内心独白（画外音，角色不出声、嘴不动）');
      promptLines.push(label + '：' + vl.text);
    }
  }
  const allText = norm(shots.map((sh) => [sh.dialogue, sh.narration, ...(sh.voice_lines || []).map((v) => v.text)].join('\n')).join('\n'));
  const src = ['I never told her about the letter.', 'He is lying. He always looks left when he lies.',
    'Outside, the rain kept falling on the empty street.', 'You are late again.'];
  const r = {
    project_id: pid, blocks: scenes.length, shots: shots.length,
    voice_lines: voice, narration_shots: narr,
    coverage: sb.json?.voice_line_coverage || null,
    kept: src.map((t) => ({ text: t, kept: allText.includes(norm(t)) })),
    prompt_sample: promptLines.slice(0, 10),
    voice_sample: shots.flatMap((s) => (s.voice_lines || []).map((v) => ({ type: v.type, speaker: v.speaker, text: v.text }))).slice(0, 10),
  };
  out.push(r);
  console.log(JSON.stringify(r, null, 2));
}
saveEvidence('voice_lines_r9_storyboard_read.json', { at: new Date().toISOString(), base: BASE, out });
