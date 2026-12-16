'use strict';
/**
 * 集成验证（不产生付费调用）：
 *  1) 登录真实接口，建临时账号 + 项目；
 *  2) 写入带资产图前缀的分镜前置提示词，读回应已被服务端清洗；
 *  3) 用超限参考图提交视频 → 400 reference_over_limit，且没有新增视频记录、没有扣费。
 * 运行：node tests/video-capability-integration.test.cjs
 */
const http = require('http');
const assert = require('assert');
const Database = require('/opt/northaigc/app/node_modules/better-sqlite3');

const db = new Database('/opt/northaigc/data/db/drama_generator.db');
const BASE = 'http://127.0.0.1:5679';
const stamp = Date.now().toString(36);
const user = { username: 'vcap_' + stamp, password: 'Test12345' };
let cookie = '';

function request(path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const data = body == null ? '' : JSON.stringify(body);
    const req = http.request(BASE + path, {
      method,
      headers: {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
    }, (res) => {
      let s = '';
      res.on('data', (d) => { s += d; });
      res.on('end', () => {
        const setCookie = res.headers['set-cookie'];
        if (setCookie) cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
        let json = null;
        try { json = JSON.parse(s); } catch (_) {}
        resolve({ status: res.statusCode, json, raw: s });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  let passed = 0;
  const ok = (name) => { passed += 1; console.log('  ✓', name); };

  const reg = await request('/api/auth/register', 'POST', user);
  assert.ok([200, 201].includes(reg.status) || reg.json, '注册失败: ' + reg.raw.slice(0, 200));
  const login = await request('/api/auth/login', 'POST', user);
  assert.strictEqual(login.status, 200, '登录失败: ' + login.raw.slice(0, 200));
  ok('临时账号注册并登录');

  const project = await request('/api/projects', 'POST', { name: '能力同步测试项目 ' + stamp, request_id: 'req_' + stamp });
  const projectId = project.json?.project?.id || project.json?.data?.id || project.json?.id;
  assert.ok(projectId, '建项目失败: ' + project.raw.slice(0, 300));
  ok('创建临时项目 ' + projectId);

  const dirty = '仿真人写实摄影风格：真人电影级角色定妆照，真实皮肤纹理与毛孔。严禁卡通、动漫、二次元、3D渲染、塑料人偶感。纯白无景背景。\n\n第4集\n\n当前场景：夏薇卧室 内 夜\n出现人物：夏薇、陈野\n道具：床单\n站位图：3\n\n【镜号01】\n画面描述：夏薇侧过脸看陈野。';
  const save = await request('/api/storyboard/inherited-prompt?projectId=' + encodeURIComponent(projectId), 'POST', { inherited_prompt: dirty });
  assert.strictEqual(save.status, 200, '保存前置提示词失败: ' + save.raw.slice(0, 200));
  const readBack = await request('/api/storyboard?projectId=' + encodeURIComponent(projectId));
  const stored = String(readBack.json?.inherited_prompt || '');
  assert.ok(!/定妆照|纯白无景背景|第4集|当前场景：/.test(stored), '服务端未清洗存量前置提示词: ' + stored);
  ok('服务端清洗存量前置提示词（存量数据不被删除，仅规范视频提示词）');

  const before = db.prepare('SELECT count(*) c FROM video_generations').get().c;
  const submit = await request('/api/video/routed-generate?projectId=' + encodeURIComponent(projectId), 'POST', {
    model_id: 'metaso:pipi/seedance-2.0-mini',
    prompt: dirty,
    ratio: '16:9',
    duration: 5,
    resolution: '768P',
    reference_images: new Array(12).fill('/static/demo.png'),
  });
  const after = db.prepare('SELECT count(*) c FROM video_generations').get().c;
  assert.strictEqual(submit.status, 400, '超限应被拒绝: ' + submit.raw.slice(0, 300));
  assert.strictEqual(after, before, '被拒绝的提交不应产生视频记录');
  ok('参考图 12 张超限 → 本地预检拒绝（400），未产生记录、未扣费');

  // dry_run：合法配置只做预检，校正旧值并清洗提示词，不提交、不扣费
  const walletBefore = db.prepare('SELECT available_credits FROM na_wallet WHERE account_id = (SELECT account_id FROM app_users WHERE username = ?)').get(user.username);
  const dry = await request('/api/video/routed-generate?projectId=' + encodeURIComponent(projectId), 'POST', {
    model_id: 'metaso:pipi/seedance-2.0-mini',
    prompt: dirty,
    ratio: '16:9',
    duration: 8,
    resolution: '768P',
    reference_images: new Array(5).fill('/static/demo.png'),
    dry_run: true,
  });
  assert.strictEqual(dry.status, 200, '预检应成功: ' + dry.raw.slice(0, 300));
  assert.strictEqual(dry.json?.data?.ok ?? dry.json?.ok, true);
  const applied = dry.json?.data?.applied || dry.json?.applied || {};
  const notices = (dry.json?.data?.notices || dry.json?.notices || []).join('；');
  const preview = dry.json?.data?.prompt_preview || dry.json?.prompt_preview || '';
  assert.strictEqual(String(applied.resolution).toUpperCase(), '720P', '未把 768P 校正为 720P: ' + JSON.stringify(applied));
  assert.ok(notices.includes('768P 调整为 720P'), '缺少校正说明: ' + notices);
  assert.ok(!/定妆照|纯白无景背景|第4集|当前场景：/.test(preview), '预检提示词仍带资产前缀/内部标签');
  const walletAfter = db.prepare('SELECT available_credits FROM na_wallet WHERE account_id = (SELECT account_id FROM app_users WHERE username = ?)').get(user.username);
  assert.strictEqual(Number(walletAfter?.available_credits ?? 0), Number(walletBefore?.available_credits ?? 0), '预检不应扣费');
  ok('预检阻止超限、自动校正 768P→720P、提示词已清洗、未扣费');

  // 清理：删除临时账号与项目（测试数据只来自本用例）  db.prepare('DELETE FROM na_projects WHERE id = ?').run(projectId);
  db.prepare('DELETE FROM na_storyboards WHERE project_id = ?').run(projectId);
  const accountId = db.prepare('SELECT account_id FROM app_users WHERE username = ?').get(user.username)?.account_id;
  if (accountId) {
    db.prepare('DELETE FROM site_sessions WHERE user_id = ?').run(accountId);
    db.prepare('DELETE FROM app_users WHERE account_id = ?').run(accountId);
  }
  ok('清理临时账号与项目');

  console.log(`\n集成验证通过：${passed} 项`);
  process.exit(0);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });

