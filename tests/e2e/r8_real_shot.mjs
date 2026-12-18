// R8 真实镜头验证（先 dry_run，不提交不扣费）：还原「第4集·分镜03」那次失败的请求，
// 检查 reference:// 是否解析、参考图是否可读、最终提示词是否还有图片向标签。
// 运行：node tests/e2e/r8_real_shot.mjs
import { createClient } from './lib.mjs';

const PASSWORD = process.env.NA_HUANG_PASSWORD || '12345678';
const PROJECT = 'project_dbb0f743c856881b15f5';
const USER = process.env.NA_HUANG_USER || 'huang1';
const c = createClient(USER);
const login = await c.post('/api/auth/login', { username: USER, password: PASSWORD });
console.log('login', login.status, login.json?.ok);
if (login.status !== 200) process.exit(2);

// 失败任务的原始提示词与参考图（video_generations id=80）
const originalPrompt = [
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

const pv = await c.post('/api/video/preview-prompt', { project_id: PROJECT, prompt: originalPrompt, model_id: 'MiniMax-H3' });
console.log('--- preview ---');
console.log('status', pv.status, 'chars', pv.json?.prompt_chars);
console.log('auto_style', JSON.stringify(pv.json?.auto_style));
console.log('clipped', JSON.stringify(pv.json?.clipped));
console.log('final:\n' + String(pv.json?.prompt_final || ''));

const dry = await c.post('/api/video/routed-generate', {
  project_id: PROJECT,
  model_id: 'MiniMax-H3',
  duration: 9,
  ratio: '16:9',
  resolution: '768P',
  prompt: originalPrompt,
  reference_images: refs,
  mode: 'multi_reference',
  dry_run: true,
});
console.log('--- dry_run ---');
console.log('status', dry.status, 'ok', dry.json?.ok);
console.log('errors', JSON.stringify(dry.json?.errors));
console.log('ref_check', JSON.stringify(dry.json?.ref_check));
console.log('prompt_chars', dry.json?.prompt_chars);
console.log('prompt_meta', JSON.stringify(dry.json?.prompt_meta));
const bal = await c.get('/api/credit/balance');
console.log('balance', bal.json?.balance);
