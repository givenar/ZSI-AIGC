// R8 远程校验（无生成、无扣费）：视频提示词只含一份视频风格、无图片向标签；
// 自动附加可关闭；预览的最终提交内容与字数正确；参考图不合格时拦截到具体 @文件N。
// 运行：node tests/e2e/video_prompt_r8.mjs
import { createClient } from './lib.mjs';

const PASS = [];
const FAIL = [];
const ok = (name, cond, detail = '') => {
  (cond ? PASS : FAIL).push(name + (detail ? ' :: ' + detail : ''));
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
};
const PASSWORD = process.env.NA_QA_PASSWORD || 'Qa123456x';
const BANNED = /photorealistic cinematic still|cinematic still|film still|masterpiece|best quality|highly detailed|35mm film grain|realistic human skin with natural texture and pores|定妆照|三视图|纯白无景背景/i;

async function login(name) {
  const c = createClient(name);
  const r = await c.post('/api/auth/login', { username: name, password: PASSWORD });
  if (r.status !== 200) throw new Error('登录失败 ' + name + ' ' + r.status + ' ' + r.text.slice(0, 120));
  return c;
}

const A = await login('qa_a_1217');
const B = await login('qa_b_1217');

// 项目（幂等 request_id，不删任何数据）
const rid = 'r8-' + new Date().toISOString().slice(0, 10);
const mk = await A.post('/api/projects', {
  name: 'QA-R8-提示词-' + new Date().toISOString().slice(11, 19),
  creative: { style_key: 'photoreal', aspect_ratio: '16:9' },
  request_id: rid,
});
const pid = mk.json?.project_id;
ok('新建/复用项目', !!pid, `pid=${pid}`);

// 1) 视频风格片段：只有中文视频口径，无图片向标签
const st = await A.get(`/api/project-asset-style?purpose=video&projectId=${pid}`);
const frag = String(st.json?.auto_style_fragment || st.json?.style_text || '');
ok('视频风格片段存在', st.status === 200 && frag.length > 5, `len=${frag.length}`);
ok('视频风格片段无图片向标签', !BANNED.test(frag), frag.slice(0, 60));
ok('剥除清单随接口下发', Array.isArray(st.json?.strip_blocks) && st.json.strip_blocks.length > 0, `n=${(st.json?.strip_blocks || []).length}`);
ok('自动附加默认开启', st.json?.auto_style_enabled !== false);

// 2) 预览最终提交内容：历史英文前缀被清掉、风格只出现一次
const legacy = 'photorealistic cinematic still, live-action film look, realistic human skin with natural texture and pores, true-to-life fabric and hair, natural lighting, shallow depth of field, 35mm film grain, color graded, masterpiece, best quality, highly detailed';
const userPrompt = `参考素材：@文件1是场景（第4集-站位1），@文件2是人物（林浩），@文件3是道具（椅子）。仅使用以上当前镜头物件，保持角色、场景、服装与关键道具一致。\n${legacy}\n林浩走进餐厅，在椅子前坐下，抬眼看向窗外。`;
const pv = await A.post('/api/video/preview-prompt', { project_id: pid, prompt: userPrompt, model_id: 'MiniMax-H3' });
const finalText = String(pv.json?.prompt_final || '');
ok('预览接口可用', pv.status === 200 && !!finalText, `status=${pv.status}`);
ok('最终提示词无图片向标签', !BANNED.test(finalText), BANNED.test(finalText) ? (finalText.match(BANNED) || [])[0] : '');
ok('视频风格只注入一次', frag ? finalText.split(frag).length - 1 === 1 : true, `count=${frag ? finalText.split(frag).length - 1 : 0}`);
ok('预览字数正确', Number(pv.json?.prompt_chars) === finalText.length, `chars=${pv.json?.prompt_chars} len=${finalText.length}`);
ok('参考素材说明保留', finalText.includes('@文件1') && finalText.includes('@文件3'));

// 3) 关闭自动附加：项目设置生效，预览不再带风格（随后恢复默认开启）
await A.put(`/api/projects/${pid}/creative-state`, { video_auto_style: false });
const pvOff = await A.post('/api/video/preview-prompt', { project_id: pid, prompt: '林浩走进餐厅。', model_id: 'MiniMax-H3' });
ok('关闭后不附加风格', frag ? !String(pvOff.json?.prompt_final || '').includes(frag) : true, `meta=${JSON.stringify(pvOff.json?.auto_style || {})}`);
await A.put(`/api/projects/${pid}/creative-state`, { video_auto_style: true });
const pvOn = await A.post('/api/video/preview-prompt', { project_id: pid, prompt: '林浩走进餐厅。', model_id: 'MiniMax-H3' });
ok('恢复后重新附加风格', frag ? String(pvOn.json?.prompt_final || '').includes(frag) : true);

// 4) 参考图不可读：拦截到具体 @文件N，且不提交、不扣费
const before = await A.get('/api/credit/balance');
const bad = await A.post('/api/video/routed-generate', {
  project_id: pid,
  model_id: 'MiniMax-H3',
  duration: 5,
  ratio: '16:9',
  resolution: '768P',
  prompt: '参考素材：@文件1是场景（餐厅），@文件2是人物（林浩）。仅使用以上当前镜头物件。',
  reference_images: ['/static/__r8_missing__.png', '/static/__r8_missing2__.png'],
});
const badMsg = String(bad.json?.error || bad.text || '');
ok('不可读参考图被预检拦截', bad.status === 400 && /参考素材/.test(badMsg), `status=${bad.status} msg=${badMsg.slice(0, 80)}`);
ok('拦截信息指明 @文件N 与素材名', /文件1/.test(badMsg) && /餐厅/.test(badMsg), badMsg.slice(0, 120));
const after = await A.get('/api/credit/balance');
ok('拦截不扣费', Number(after.json?.balance) === Number(before.json?.balance), `before=${before.json?.balance} after=${after.json?.balance}`);

// 5) 隔离：B 看不到 A 的项目与预览
const cross = await B.post('/api/video/preview-prompt', { project_id: pid, prompt: '林浩走进餐厅。' });
const crossStyle = String(cross.json?.prompt_final || '');
ok('用户 B 无法读取 A 的项目风格', cross.status === 404 || (cross.status === 200 && !frag) || crossStyle.indexOf(frag) < 0, `status=${cross.status}`);

// 6) 三种风格：视频最终提示词只含一份对应风格片段、无图片类标签
for (const [styleKey, label] of [['3d_anime', '3D动漫'], ['photoreal', '仿真人'], ['2d_anime', '2D动漫']]) {
  const mkStyle = await A.post('/api/projects', {
    name: `QA-R8-风格-${label}-${new Date().toISOString().slice(11, 19)}`,
    creative: { style_key: styleKey, aspect_ratio: '16:9' },
    request_id: `r8-${styleKey}-${new Date().toISOString().slice(0, 10)}`,
  });
  const spid = mkStyle.json?.project_id;
  const spv = await A.post('/api/video/preview-prompt', { project_id: spid, prompt: '林浩走进餐厅坐下。', model_id: 'MiniMax-H3' });
  const sfrag = String(spv.json?.auto_style?.fragment || '');
  const stext = String(spv.json?.prompt_final || '');
  ok(`${label}：只有一份视频风格片段`, !!sfrag && stext.split(sfrag).length - 1 === 1, `frag=${sfrag.slice(0, 24)}`);
  ok(`${label}：无图片向标签`, !BANNED.test(stext));
  ok(`${label}：风格与项目一致`, spv.json?.auto_style?.style_key === styleKey);
}

// 7) 各视频模式：拼装路径一致（都无图片向标签、风格只一次）
for (const [mode, extra] of [
  ['text_to_video', {}],
  ['image_to_video', { start_frame_file_id: 'https://northaigc.cn/static/library/images/ig_a97116ae.png' }],
  ['first_frame', { first_frame_url: 'https://northaigc.cn/static/library/images/ig_a97116ae.png' }],
  ['multi_reference', { reference_images: ['https://northaigc.cn/static/library/images/ig_a97116ae.png'] }],
]) {
  const r = await A.post('/api/video/routed-generate', {
    project_id: pid, model_id: 'MiniMax-H3', duration: 5, ratio: '16:9', resolution: '768P',
    prompt: '林浩走进餐厅坐下。', mode, dry_run: true, ...extra,
  });
  const txt = String(r.json?.prompt_final || '');
  ok(`${mode}：最终提示词干净且只一份风格`, !BANNED.test(txt) && (!frag || txt.split(frag).length - 1 === 1),
    `status=${r.status} chars=${r.json?.prompt_chars}`);
}


console.log(`\nR8 ${PASS.length} pass / ${FAIL.length} fail`);
if (FAIL.length) { console.log('FAILED:\n' + FAIL.join('\n')); process.exit(1); }
