'use strict';
/**
 * R8 单元校验（服务端本地跑，不联网、不扣费）：
 *   node tests/unit/video_prompt_r8.cjs
 * 覆盖：视频提示词独立拼装、图片风格剥除、只注入一次、优先级裁剪、
 *       参考图魔数识别与 content[N] 索引换算。
 */
const assert = require('assert');
const path = require('path');

const root = process.env.NA_APP_ROOT || path.join(__dirname, '..', '..');
const styleService = require(path.join(root, 'src/services/styleService.js'));
const videoPrompt = require(path.join(root, 'src/services/videoPromptService.js'));
const referenceMedia = require(path.join(root, 'src/services/referenceMediaService.js'));

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log('PASS ' + name);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log('FAIL ' + name + ' :: ' + e.message);
  }
}

const IMAGE_TAGS = /photorealistic cinematic still|cinematic still|film still|masterpiece|best quality|highly detailed|35mm film grain|realistic human skin with natural texture and pores|定妆照|三视图|纯白无景背景/i;
const photoreal = { style_key: 'photoreal' };
const anime3d = { style_key: '3d_anime' };
const anime2d = { style_key: '2d_anime' };

check('独立拼装函数存在（防被覆盖）', () => {
  for (const fn of ['videoStylePrompt', 'stripImageStyle', 'composeVideoPrompt', 'cutAtSentence']) {
    assert.strictEqual(typeof videoPrompt[fn], 'function', fn + ' 缺失');
  }
  assert.strictEqual(typeof styleService.videoStyleFragment, 'function');
  assert.strictEqual(typeof referenceMedia.prepareImages, 'function');
  assert.strictEqual(typeof referenceMedia.refIndexFromError, 'function');
  // 资产图拼装函数仍在（视频不再复用它们）
  assert.strictEqual(typeof styleService.composeAssetPrompt, 'function');
});

check('视频风格片段不含图片向词汇', () => {
  for (const project of [photoreal, anime3d, anime2d]) {
    const frag = videoPrompt.videoStylePrompt(project);
    assert.ok(frag && frag.length > 5, '片段为空：' + project.style_key);
    assert.ok(!IMAGE_TAGS.test(frag), '片段含图片向词汇：' + frag);
    assert.ok(!/still|静帧/i.test(frag), '片段含 still：' + frag);
  }
});

check('历史注入的英文图片前缀被剥除', () => {
  const legacy = 'photorealistic cinematic still, live-action film look, realistic human skin with natural texture and pores, true-to-life fabric and hair, natural lighting, shallow depth of field, 35mm film grain, color graded, masterpiece, best quality, highly detailed';
  const out = videoPrompt.stripImageStyle('参考素材：@文件1是场景（第4集-站位1），@文件2是人物（林浩）。\n' + legacy);
  assert.ok(out.text.indexOf('photorealistic cinematic still') < 0, '英文前缀未被剥除');
  assert.ok(out.text.indexOf('masterpiece') < 0, 'masterpiece 残留');
  assert.ok(out.text.indexOf('参考素材') >= 0, '参考素材说明被误删');
});

check('三百六十度：视频提示词只注入一份风格片段', () => {
  const fragment = videoPrompt.videoStylePrompt(photoreal);
  const out = videoPrompt.composeVideoPrompt({
    project: photoreal,
    userPrompt: '参考素材：@文件1是场景（餐厅）。\n林浩走进餐厅，坐下。',
  });
  assert.ok(out.prompt.indexOf(fragment) >= 0, '风格片段未注入');
  assert.strictEqual(out.prompt.split(fragment).length - 1, 1, '风格片段重复注入');
  assert.ok(!IMAGE_TAGS.test(out.prompt), '最终提示词含图片向词汇');
  // 原文已含同一片段时不重复
  const twice = videoPrompt.composeVideoPrompt({
    project: photoreal,
    userPrompt: '林浩走进餐厅。\n' + fragment + '\n' + fragment,
  });
  assert.strictEqual(twice.prompt.split(fragment).length - 1, 1, '同一片段出现多份');
});

check('关闭自动附加后不注入风格', () => {
  const out = videoPrompt.composeVideoPrompt({ project: photoreal, userPrompt: '林浩走进餐厅。', autoStyle: false });
  assert.ok(!out.prompt.includes(videoPrompt.videoStylePrompt(photoreal)));
  assert.strictEqual(out.auto_style_applied, false);
});

check('历史注入的中文资产风格段被整行剔除', () => {
  const legacyZh = '仿真人写实摄影风格：真人电影级角色定妆照，真实皮肤纹理与毛孔、自然发丝与布料质感，真实光影与浅景深，35mm胶片质感，自然体态比例。严禁卡通、动漫、二次元、3D渲染、塑料人偶感。纯白无景背景。';
  const out = videoPrompt.composeVideoPrompt({
    project: photoreal,
    userPrompt: '参考素材：@文件1是场景（餐厅）。\n' + legacyZh + '\n林浩坐下。',
  });
  assert.ok(out.prompt.indexOf('定妆照') < 0, '定妆照残留');
  assert.ok(out.prompt.indexOf('毛孔') < 0, '毛孔描述残留');
  assert.ok(out.prompt.indexOf('纯白') < 0, '纯白背景残留');
  assert.ok(out.prompt.indexOf('写实摄影风格') < 0, '资产风格抬头残留');
  assert.ok(out.prompt.indexOf('林浩坐下') >= 0, '用户原文被误删');
  assert.ok(out.prompt.indexOf('。。') < 0, '出现重复句号');
});

check('超长按优先级裁剪且不截半句', () => {
  const user = '第一句画面描述。'.repeat(30);
  const out = videoPrompt.composeVideoPrompt({ project: photoreal, userPrompt: user, maxChars: 120 });
  assert.ok(out.chars <= 120, '未按上限裁剪：' + out.chars);
  assert.ok(out.clipped.length >= 1, '未回报裁剪内容');
  assert.ok(/[。！？\n]$/.test(out.prompt) || out.prompt.length < 120, '截断到半句：' + out.prompt.slice(-8));
});

check('内部标签仍然不出现', () => {
  const out = videoPrompt.composeVideoPrompt({
    project: anime3d,
    userPrompt: '第4集\n当前场景：餐厅\n出现人物：林浩\n道具：椅子\n林浩坐下。',
    autoStyle: true,
  });
  assert.ok(!/^第\s*\d+\s*集\s*$/mu.test(out.prompt), '仍有第N集标签');
  assert.ok(!/^当前场景\s*[：:]/mu.test(out.prompt), '仍有当前场景标签');
});

check('参考图魔数与 content[N] 索引换算', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]);
  const html = Buffer.from('<!doctype html><html><body>404</body></html>');
  assert.strictEqual(referenceMedia.magicFormat(jpeg), 'JPEG');
  assert.strictEqual(referenceMedia.magicFormat(png), 'PNG');
  assert.strictEqual(referenceMedia.magicFormat(html), 'HTML');
  assert.strictEqual(referenceMedia.refIndexFromError('content[2].image_url: media metadata is invalid'), 1);
  assert.strictEqual(referenceMedia.refIndexFromError('content[6].image_url: media metadata is invalid'), 5);
  assert.strictEqual(referenceMedia.refIndexFromError('no index'), -1);
});

check('参考图限制判定：HTML/0 字节/格式不在白名单', () => {
  const limits = { formats: ['JPEG', 'PNG', 'WEBP'], min_edge: 64, max_edge: 4096, ratio_min: 0.2, ratio_max: 5, max_bytes: 10 * 1024 * 1024 };
  assert.ok(referenceMedia.issueOf({ format: 'HTML', bytes: 20, width: 0, height: 0, decodable: false }, limits).includes('网页'));
  assert.ok(referenceMedia.issueOf({ format: '', bytes: 0, width: 0, height: 0, decodable: false }, limits).includes('0 字节'));
  assert.ok(referenceMedia.issueOf({ format: 'GIF', bytes: 100, width: 200, height: 200, decodable: true }, limits).includes('格式'));
  assert.strictEqual(referenceMedia.issueOf({ format: 'JPEG', bytes: 1000, width: 800, height: 600, decodable: true }, limits), '');
});

const failed = results.filter((r) => !r.ok);
console.log(`\nUNIT ${results.length - failed.length} pass / ${failed.length} fail`);
if (failed.length) process.exit(1);
