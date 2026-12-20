// R9 真实视频抽样：内心独白按画外音提交（最小样本、最低分辨率），验证不驱动口型
import { createClient, saveEvidence, BASE } from './lib.mjs';
import { writeFileSync } from 'node:fs';

const c = createClient('qa_a');
const login = await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
if (login.status !== 200) throw new Error('登录失败');

const bal0 = (await c.get('/api/credit/balance')).json?.balance;
const prompt = [
  '画面：雨夜街头，年轻女人站在路灯下，正面中近景，她沉默不语，嘴唇始终闭合，只有眼神缓慢移动，雨水打湿头发，风吹动外套下摆，镜头缓慢推近，环境音只有雨声。',
  '内心独白（画外音，角色不出声、嘴不动，只给表情与环境）："He is lying."',
].join('\n');

const submit = await c.post('/api/video/routed-generate', {
  project_id: 'project_9955093443c94032051d',
  model_id: 'MiniMax-H3',
  duration: 4,
  ratio: '16:9',
  resolution: '480P',
  prompt,
  mode: 'text_to_video',
});
console.log('submit', submit.status, JSON.stringify({
  ok: submit.json?.ok, error: submit.json?.error, job: submit.json?.task_id, charged: submit.json?.charged_credits,
}));
if (submit.status !== 200) { console.log(submit.text.slice(0, 400)); process.exit(1); }
const jobId = submit.json?.task_id;
let last = null;
const deadline = Date.now() + 6 * 60 * 1000;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 10000));
  const st = await c.post('/api/video/batch-status', { job_ids: [jobId] });
  last = st.json?.tasks?.[jobId];
  console.log('poll', JSON.stringify({ status: last?.status, error: last?.error_message, url: last?.url }));
  if (last && ['completed', 'failed'].includes(String(last.status))) break;
}
const bal1 = (await c.get('/api/credit/balance')).json?.balance;
const out = { at: new Date().toISOString(), base: BASE, job: jobId, prompt, result: last || null, balance_before: bal0, balance_after: bal1, charged: Number(bal0) - Number(bal1) };
saveEvidence('voice_lines_r9_realvideo.json', out);
console.log('FINAL', JSON.stringify(out).slice(0, 1500));
