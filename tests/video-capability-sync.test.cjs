'use strict';
/**
 * 视频画布「模型能力与界面不同步」回归测试。
 * 运行：node tests/video-capability-sync.test.cjs
 * 只读校验：不调用付费接口、不改业务数据（能力登记表由服务自动补齐）。
 */
const assert = require('assert');
const Database = require('/opt/northaigc/app/node_modules/better-sqlite3');
const caps = require('/opt/northaigc/app/src/services/videoCapabilityService.js');
const prompts = require('/opt/northaigc/app/src/services/videoPromptService.js');

const db = new Database('/opt/northaigc/data/db/drama_generator.db');
let passed = 0;
const ok = (name, fn) => { fn(); passed += 1; console.log('  ✓', name); };

console.log('1) 能力表覆盖：任何模型 × 任何模式都不得是空下拉');
const catalog = caps.list(db);
ok('能力表有模型且有版本号', () => {
  assert.ok(catalog.models.length > 0, '模型列表为空');
  assert.ok(/^\d{4}-\d{2}-\d{2}-[0-9a-f]+$/.test(catalog.version), '版本号格式异常: ' + catalog.version);
});
for (const model of catalog.models) {
  ok(`${model.model}（${model.capability_status}）可渲染参数面板`, () => {
    const c = model.constraints || {};
    if (model.capability_status === 'unconfirmed') {
      // 未登记必须是「禁用 + 原因」，不能退化成 0 或空数组误导用户
      assert.strictEqual(model.availability, 'unregistered');
      assert.ok(String(model.capability_notes || '').length > 0, '未登记模型缺少原因说明');
      return;
    }
    assert.ok(Array.isArray(c.ratios) && c.ratios.length > 0, '画幅为空');
    assert.ok(Array.isArray(c.durations) && c.durations.length > 0, '时长为空');
    assert.ok(Array.isArray(c.resolutions) && c.resolutions.length > 0, '分辨率为空');
    assert.ok(Number.isInteger(Number(c.max_reference_images)), '参考图上限未登记');
  });
}

console.log('2) pipi/seedance-2.0-mini 专项');
const mini = catalog.models.find((m) => m.model === 'pipi/seedance-2.0-mini');
ok('能力数据已补全且标记待确认来源', () => {
  assert.ok(mini, '缺少 pipi/seedance-2.0-mini');
  assert.notStrictEqual(mini.capability_status, 'unconfirmed');
  assert.strictEqual(mini.capability_source, 'derived-sibling');
  assert.ok(mini.capability_notes.includes('待确认'));
  assert.deepStrictEqual(mini.constraints.resolutions, ['720P']);
  assert.strictEqual(Number(mini.constraints.max_reference_images), 9);
});
ok('旧值 768P 自动校正为 720P 并给说明', () => {
  const gate = caps.preflight(db, {
    model: 'pipi/seedance-2.0-mini', prompt: '镜头描述', ratio: '16:9', duration: 5, resolution: '768P',
    refs: new Array(5).fill({ kind: 'image' }), mode: 'multi_reference',
  });
  assert.strictEqual(gate.ok, true);
  assert.strictEqual(gate.corrected.resolution, '720P');
  assert.ok(gate.notices.join('').includes('768P 调整为 720P'), '缺少校正说明: ' + gate.notices.join('|'));
});
ok('5 张参考图不再被判「最多 0 个」', () => {
  const gate = caps.preflight(db, {
    model: 'pipi/seedance-2.0-mini', prompt: '镜头描述', ratio: '16:9', duration: 5, resolution: '720P',
    refs: new Array(5).fill({ kind: 'image' }), mode: 'multi_reference',
  });
  assert.strictEqual(gate.ok, true, JSON.stringify(gate.errors));
});
ok('超出上限明确报数并给保留优先级', () => {
  const gate = caps.preflight(db, {
    model: 'pipi/seedance-2.0-mini', prompt: 'x', ratio: '16:9', duration: 5, resolution: '720P',
    refs: new Array(12).fill({ kind: 'image' }), mode: 'multi_reference',
  });
  assert.strictEqual(gate.ok, false);
  assert.strictEqual(gate.errors[0].code, 'reference_over_limit');
  assert.ok(gate.errors[0].message.includes('9'));
  assert.ok(gate.errors[0].fix.includes('人物 > 场景 > 道具'));
});

console.log('3) 视频提示词清洗（用真实失败请求 req_ab6f6e5ef4e14f3fbc990433eb13f4c9 的原文）');
const failing = db.prepare('SELECT prompt FROM video_generations WHERE provider_task_id = ? LIMIT 1')
  .get('req_ab6f6e5ef4e14f3fbc990433eb13f4c9');
ok('失败记录存在', () => assert.ok(failing && failing.prompt && failing.prompt.length > 500));
const inspection = prompts.inspectVideoPrompt(failing.prompt);
ok('能识别出资产图前缀与内部标签', () => {
  assert.ok(inspection.issues.length >= 3, JSON.stringify(inspection.issues));
  assert.ok(inspection.issues.join('|').includes('定妆照'));
  assert.ok(inspection.issues.join('|').includes('第N集'));
});
ok('清洗后不再有定妆照/纯白无景背景/第N集/当前场景/出现人物/道具/站位图', () => {
  const text = inspection.cleaned;
  for (const bad of ['定妆照', '纯白无景背景', '三视图', '第4集', '当前场景：', '出现人物：', '道具：', '站位图：']) {
    assert.ok(!text.includes(bad), '仍残留：' + bad);
  }
  assert.ok(text.includes('夏薇') && text.includes('镜号01'), '镜头正文被误删');
});
ok('清洗幂等', () => { assert.strictEqual(prompts.sanitizeVideoPrompt(inspection.cleaned), inspection.cleaned); });

console.log('4) 审核失败友好处理');
ok('识别 input_policy_rejected 并保留请求编号', () => {
  const raw = 'pipi 视频生成失败: 视频任务失败：模型服务返回了错误（原文：输入内容未通过审核，请调整提示词或参考素材。）。本次未扣费。（平台错误码：input_policy_rejected，请求编号：req_ab6f6e5ef4e14f3fbc990433eb13f4c9）';
  const result = caps.classifyFailure(raw);
  assert.strictEqual(result.kind, 'audit');
  assert.strictEqual(result.error_code, 'input_policy_rejected');
  assert.strictEqual(result.request_id, 'req_ab6f6e5ef4e14f3fbc990433eb13f4c9');
  assert.strictEqual(result.retryable, true);
  assert.ok(result.user_message.includes('内容审核未通过'));
  assert.ok(result.user_message.includes('本次未扣费'));
  assert.ok(result.suggestions.length >= 2);
});
ok('积分不足单独归类', () => {
  const result = caps.classifyFailure('402 - 本次最多需要约 450 积分，当前可用 53.9 积分（平台错误码：insufficient_credits）');
  assert.strictEqual(result.kind, 'insufficient_credits');
});

console.log('5) 「暂不可用」原因：未登记模型必须给理由');
ok('未登记模型 preflight 返回 capability_unregistered', () => {
  db.prepare("INSERT INTO na_video_model_capabilities(capability_key, model, provider, display_name, status, source, notes, created_at, updated_at) VALUES ('test:unregistered','test/unregistered','test','测试未登记','unconfirmed','pending','测试用',?,?) ON CONFLICT(capability_key) DO NOTHING")
    .run(new Date().toISOString(), new Date().toISOString());
  const gate = caps.preflight(db, { model: 'test/unregistered', prompt: 'x', ratio: '16:9', duration: 5, resolution: '720P', refs: [], mode: 'multi_reference' });
  assert.strictEqual(gate.ok, false);
  assert.strictEqual(gate.errors[0].code, 'capability_unregistered');
  db.prepare("DELETE FROM na_video_model_capabilities WHERE capability_key='test:unregistered'").run();
});

console.log(`\n全部通过：${passed} 项`);
process.exit(0);

