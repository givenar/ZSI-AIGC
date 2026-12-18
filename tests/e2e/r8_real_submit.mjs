// R8 真实提交验证：修复后对同一镜头提交一次，轮询到终态并打印最终提示词与结果。
// 运行：node tests/e2e/r8_real_submit.mjs
import { createClient } from './lib.mjs';

const PASSWORD = process.env.NA_HUANG_PASSWORD || '12345678';
const PROJECT = 'project_dbb0f743c856881b15f5';
const USER = process.env.NA_HUANG_USER || 'huang1';
const c = createClient(USER);
const login = await c.post('/api/auth/login', { username: USER, password: PASSWORD });
if (login.status !== 200) { console.log('login failed', login.status); process.exit(2); }

const prompt = [
  '参考素材：@文件1是场景（第4集-站位1），@文件2是人物（林浩），@文件3是道具（椅子）。',
  '仅使用以上当前镜头物件，保持角色、场景、服装与关键道具一致。',
  'photorealistic cinematic still, live-action film look, realistic human skin with natural texture and pores, true-to-life fabric and hair, natural lighting, shallow depth of field, 35mm film grain, color graded, masterpiece, best quality, highly detailed',
  '仿真人写实摄影风格：真人电影级角色定妆照，真实皮肤纹理与毛孔、自然发丝与布料质感，真实光影与浅景深，35mm胶片质感，自然体态比例。纯白无景背景。',
  '林浩走进餐厅，在椅子上坐下，抬眼看向窗外，午后光线斜照。',
].join('\n');
const refs = [
  'https://northaigc.cn/static/library/images/ig_a97116ae.png',
  'reference://ref_f31b71feb8a229487eee',
  'https://northaigc.cn/static/library/images/ig_8b7da898.png',
];
const bal0 = (await c.get('/api/credit/balance')).json?.balance;
const submit = await c.post('/api/video/routed-generate', {
  project_id: PROJECT,
  model_id: 'MiniMax-H3',
  duration: 9,
  ratio: '16:9',
  resolution: '768P',
  prompt,
  reference_images: refs,
  mode: 'multi_reference',
});
console.log('submit', submit.status, JSON.stringify({
  ok: submit.json?.ok, error: submit.json?.error, job: submit.json?.task_id,
  charged: submit.json?.charged_credits, prompt_notices: submit.json?.prompt_notices,
}));
if (submit.status !== 200) { console.log(submit.text.slice(0, 600)); process.exit(1); }
const jobId = submit.json?.task_id;
const deadline = Date.now() + 6 * 60 * 1000;
let last = null;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 10000));
  const st = await c.post('/api/video/batch-status', { job_ids: [jobId] });
  last = st.json?.tasks?.[jobId];
  console.log('poll', JSON.stringify({
    status: last?.status, progress: last?.progress,
    error: last?.error_message, kind: last?.failure_kind, url: last?.url,
  }));
  if (last && ['completed', 'failed'].includes(String(last.status))) break;
}
const bal1 = (await c.get('/api/credit/balance')).json?.balance;
console.log('balance_before', bal0, 'balance_after', bal1);
console.log('FINAL', JSON.stringify(last));
