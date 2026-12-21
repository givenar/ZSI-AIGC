// 冒烟套件（无生成、无扣费）：每次上线前后必跑
// 运行：node tests/e2e/smoke.mjs
import { createClient, BASE } from './lib.mjs';

const PASS = [];
const FAIL = [];
const ok = (name, cond, detail = '') => { (cond ? PASS : FAIL).push(name + (detail ? ' :: ' + detail : '')); console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); };
const PASSWORD = 'Qa123456x';

async function login(name) {
  const c = createClient(name);
  const r = await c.post('/api/auth/login', { username: name, password: PASSWORD });
  if (r.status !== 200) throw new Error('登录失败 ' + name + ' ' + r.status);
  return c;
}

const anon = createClient('anon');
for (const p of ['/api/projects', '/api/script?project_id=x', '/api/extracted-assets?project_id=x']) {
  const r = await anon.get(p);
  ok('未登录拦截 ' + p, r.status === 401, 'status=' + r.status);
}
const pub = await anon.get('/api/models/capabilities');
ok('模型能力表可达', pub.status === 200 && Array.isArray(pub.json?.models) && pub.json.models.length > 0, 'models=' + (pub.json?.models || []).length);

const A = await login('qa_a_1217');
const B = await login('qa_b_1217');

// 新建项目（幂等 request_id，避免重复堆积）
const rid = 'smoke-' + new Date().toISOString().slice(0, 10);
const mk = await A.post('/api/projects', { name: 'QA-冒烟-' + new Date().toISOString().slice(11, 19), creative: { style_key: 'photoreal', aspect_ratio: '9:16' }, request_id: rid });
const pid = mk.json?.project_id;
ok('新建项目', !!pid && mk.json?.creative?.style_key === 'photoreal', `pid=${pid} style=${mk.json?.creative?.style_key}`);

// R8：视频提示词自动附加风格（独立视频片段、可关闭、无图片向标签）
const vs = await A.get(`/api/project-asset-style?purpose=video&projectId=${pid}`);
const vfrag = String(vs.json?.auto_style_fragment || '');
ok('视频风格片段为视频口径', vs.status === 200 && vfrag.length > 5 && !/still|masterpiece|best quality|定妆照|三视图|纯白/i.test(vfrag), `len=${vfrag.length}`);
const pv = await A.post('/api/video/preview-prompt', { project_id: pid, prompt: '林浩走进餐厅。', model_id: 'MiniMax-H3' });
ok('最终提交内容预览可用', pv.status === 200 && !!pv.json?.prompt_final
  && Number(pv.json?.prompt_chars) === String(pv.json.prompt_final).length, `chars=${pv.json?.prompt_chars}`);
ok('预览只含一份视频风格', vfrag ? String(pv.json?.prompt_final || '').split(vfrag).length - 1 === 1 : true);
ok('能力表含提示词语言与参考图限制', (() => {
  const m = (pub.json?.models || []).find((x) => /minimax[-_ ]?h3/i.test(String(x.model || x.id || '')));
  return !m || (m.prompt_lang === 'zh' && m.image_limits && Array.isArray(m.image_limits.formats));
})());

// 小说保存 + 读回
const text = '第一章 冒烟\n\n这是一段冒烟用的原文，用于验证保存与读回。😀\n';
await A.post(`/api/novel?projectId=${pid}`, { projectId: pid, title: '冒烟', text });
const back = await A.get(`/api/novel?projectId=${pid}`);
ok('小说保存/读回一致', back.json?.text === text, `len=${(back.json?.text || '').length}`);

// 缺字段必须报错
const bad = await A.post(`/api/novel?projectId=${pid}`, { content: 'x' });
ok('缺 text 字段返回 400', bad.status === 400, 'status=' + bad.status);

// 越权
for (const p of [`/api/projects/${pid}`, `/api/script?project_id=${pid}`, `/api/extracted-assets?project_id=${pid}`]) {
  const r = await B.get(p);
  ok('越权 404 ' + p, r.status === 404, 'status=' + r.status);
}
const del = await B.del(`/api/projects/${pid}`);
ok('越权删除项目 404', del.status === 404, 'status=' + del.status);

// 积分
const bal = await A.get('/api/credit/balance');
const led = await A.get('/api/credits/ledger');
const sum = (led.json?.entries || []).reduce((s, e) => s + Number(e.delta || 0), 0);
ok('积分流水=余额', Number.isFinite(bal.json?.balance) && sum === Number(bal.json?.balance), `sum=${sum} balance=${bal.json?.balance}`);

// 剧本接口可读（新项目为空但必须 200 且结构正确）
const sc = await A.get(`/api/script?projectId=${pid}`);
ok('剧本接口结构正确', sc.status === 200 && typeof sc.json?.script_episodes === 'object', 'v=' + sc.json?.script_version);

// R9：含内心独白的原文 → 重新识别 → 写入 → 回退（零模型调用、零生成费用，防止独白再被吞掉）
const voiceNovel = '第一章 夜\n\n他心想，这单跑完就回家。\n\n*也许她早就走了。*\n\n"师傅，走吗？"有人在车外敲窗。\n';
await A.post(`/api/novel?projectId=${pid}`, { projectId: pid, title: '冒烟独白', text: voiceNovel });
await A.post(`/api/script?projectId=${pid}`, { projectId: pid, content: '第1集《冒烟》\n【场景1：屋里 内 夜】\n▲他坐下。\n' });
const vr = await A.post('/api/voice-lines/redetect', { project_id: pid, episode: 1 });
const sugg = vr.json?.suggestions || [];
ok('独白重新识别有建议', vr.status === 200 && sugg.length >= 2, 'n=' + sugg.length);
const vapply = await A.post('/api/voice-lines/apply', { project_id: pid, episode: 1, lines: sugg });
ok('独白建议可写入（带备份）', vapply.status === 200 && !!vapply.json?.backup_id && Number(vapply.json?.added) >= 2, 'added=' + vapply.json?.added);
const vrb = await A.post('/api/voice-lines/rollback', { project_id: pid, backup_id: vapply.json?.backup_id });
const afterRollback = await A.get(`/api/script?projectId=${pid}`);
ok('独白写入可回退', vrb.status === 200 && vrb.json?.ok === true && !/内心独白/u.test(String(afterRollback.json?.content || '')), 'status=' + vrb.status);
// 无效 CDK
const cdk = await A.post('/api/recharge/redeem', { code: 'QA-INVALID-' + Date.now() });
ok('无效兑换码拒绝', cdk.status >= 400 && cdk.status < 500, 'status=' + cdk.status);

// 静态素材不可列目录 / 路径穿越被拦
const d = await anon.get('/static/');
ok('静态目录不可列举', !/Index of|Directory listing/i.test(d.text), 'status=' + d.status);
const t = await anon.get('/static/..%2f..%2fconfigs%2fconfig.yaml');
ok('路径穿越被拦', t.status >= 400 && !/base_url|providers:/.test(t.text), 'status=' + t.status);

// R10：声音行体检（结构标记/画面文字不进声音行、不出现「标签即内容」）
const r10script = '第1集《冒烟R10》\n【场景1：墓园 外 日】\n▲艾薇站在棺前。\n艾薇（VO）："I am Ivy."\n【闪回】\n▲雨夜。\n【闪出】\n【画面文字】\n【欢迎回来。】\n';
await A.post(`/api/script?projectId=${pid}`, { projectId: pid, content: r10script });
const vs10 = await A.get(`/api/voice-lines/status?projectId=${pid}&episode=1`);
const st10 = vs10.json || {};
const vl10 = st10.voice_lines || [];
ok('R10 声音行体检可用', vs10.status === 200 && vs10.json?.ok === true, 'status=' + vs10.status);
ok('R10 声音行内容不含标签/结构标记', vl10.length >= 1 && vl10.every((v) => v.text && !/^【|】$|闪回|闪出|画面文字/.test(v.text)), 'n=' + vl10.length);
ok('R10 结构标记与画面文字被单独保存', (st10.structural || []).length === 2 && (st10.screen_texts || []).length === 1, 'structural=' + (st10.structural || []).length + ' screen=' + (st10.screen_texts || []).length);
ok('R10 识别异常为 0', (st10.errors || []).length === 0, 'errors=' + (st10.errors || []).length);
ok('R10 声音行保持原文顺序', vl10.every((v, i, arr) => i === 0 || Number(v.order) >= Number(arr[i - 1].order)));
const { spawnSync } = await import('node:child_process');
const ut10 = spawnSync(process.execPath, ['tests/unit/script_elements_r10.cjs'], { cwd: process.cwd(), encoding: 'utf8' });
ok('R10 单元测试全通过', ut10.status === 0 && /FAIL 0/.test(String(ut10.stdout || '')), String(ut10.stdout || '').trim().split('\n').pop());

// R11：分镜导演规范（storyboard-director-1.0.0）
// 只读配置接口 + 导入分镜落库回读，零模型调用、零生成费用。
const sdc = await A.get(`/api/storyboard-director/config?projectId=${pid}`);
ok('R11 分镜导演规范配置可读', sdc.status === 200 && sdc.json?.version === 'storyboard-director-1.0.0'
  && Array.isArray(sdc.json?.fields) && sdc.json.fields.length === 4, `v=${sdc.json?.version} fields=${(sdc.json?.fields || []).join(',')}`);
const sbRows = [{
  shot_number: 1, scene_name: '冒烟场景', characters: [], props: [],
  scene_location: '冒烟场景', time_of_day: '夜', shot_type: '中景', camera_angle: '平视',
  camera_movement: '固定', composition: '主体居中，前景虚化，焦点在手上', description: '他把车停在路边',
  performance: '手指敲方向盘，视线飘向窗外', sound: '夜风底声，发动机怠速', narration: '', dialogue: '',
  voice_lines: [], duration: 2, rhythm: '常速', station_num: 1, camera_position: '南侧平视',
  axis: '人物在画面左，机位在轴线南侧', blocking: '人物位于画面左三分之一',
  scene_brief: '本场目标：交代犹豫；信息揭示：第一镜；情绪曲线：平→紧；结尾变化：决定回家；空间基准：驾驶位在左；声音计划：夜风底声',
  shot_purpose: '交代主角处境与犹豫', action_chain: '初态握方向盘→触发手机响→动作低头看→接触屏幕→结果皱眉→反应他长出一口气',
  state_link: '末态皱眉，下镜接车内特写', lighting: '路灯从左侧车窗打入，右脸在阴影里',
}];
const imp = await A.post('/api/storyboard/import-text', { project_id: pid, episode: 9, raw: JSON.stringify(sbRows) });
const backSb = await A.get(`/api/storyboard?projectId=${pid}`);
const ep9 = (backSb.json?.episodes || {})['9'] || [];
const shot9 = (ep9[0]?.shots || [])[0] || {};
ok('R11 导演字段可落库回读', imp.status === 200
  && shot9.shot_purpose === sbRows[0].shot_purpose && shot9.action_chain === sbRows[0].action_chain
  && shot9.state_link === sbRows[0].state_link && shot9.lighting === sbRows[0].lighting,
  `purpose=${String(shot9.shot_purpose || '').slice(0, 12)}`);
ok('R11 场次规划上提到分镜块', String(ep9[0]?.scene_brief || '').includes('本场目标'));
await A.del(`/api/storyboard?episode=9`);
const ut11 = spawnSync(process.execPath, ['tests/unit/storyboard_director_r11.cjs'], { cwd: process.cwd(), encoding: 'utf8' });
ok('R11 单元测试全通过', ut11.status === 0 && /0 fail/.test(String(ut11.stdout || '')), String(ut11.stdout || '').trim().split('\n').pop());

console.log(`\nSMOKE ${PASS.length} pass / ${FAIL.length} fail | ${BASE}`);
if (FAIL.length) { console.log('FAILED:\n' + FAIL.join('\n')); process.exit(1); }
