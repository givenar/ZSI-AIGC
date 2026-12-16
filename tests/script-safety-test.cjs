'use strict';
// 验证：剧本读取/保存的权限与"空内容覆盖"保护
const fs = require('fs');
const BASE = 'http://127.0.0.1:5679';
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, d || ''); } };
(async () => {
  const lr = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'north', password: 'northaigc2026' }) });
  const cookie = String(lr.headers.get('set-cookie') || '').split(';')[0];
  const H = { 'Content-Type': 'application/json', Cookie: cookie };
  // 0) 先写入一份内容（评测项目），保证后续断言有基线
  const seed = '第4集\n04-1 夜 内 卧室\n人物：陈野、夏薇\n△夏薇看清桌下是保姆陈野，当场尖叫。\n夏薇：陈野？！你什么时候进来的？';
  await fetch(BASE + '/api/script', { method: 'POST', headers: H, body: JSON.stringify({ projectId: 'project_eadffced9583412e0e47', content: seed, allow_empty: true }) });
  // 1) 别人的项目：必须 403/404，而不是返回空
  const foreign = await fetch(BASE + '/api/script?projectId=project_ca57f67e5e2731f4b223', { headers: H });
  const fdata = await foreign.json().catch(() => ({}));
  ok('他人项目读取被拒（403/404）', foreign.status === 403 || foreign.status === 404, 'status=' + foreign.status);
  ok('403 带明确错误文案', /无权|不存在/.test(String(fdata.error || '')), JSON.stringify(fdata).slice(0, 120));
  const foreignSave = await fetch(BASE + '/api/script', { method: 'POST', headers: H, body: JSON.stringify({ projectId: 'project_ca57f67e5e2731f4b223', content: 'x' }) });
  ok('他人项目写入被拒（403/404）', foreignSave.status === 403 || foreignSave.status === 404, 'status=' + foreignSave.status);
  // 2) 自己的评测项目：正常返回内容
  const own = await fetch(BASE + '/api/script?projectId=project_eadffced9583412e0e47', { headers: H });
  const od = await own.json();
  ok('本人项目读取正常', own.status === 200 && String(od.content || '').includes('第4集'), 'len=' + String(od.content || '').length);
  // 3) 空内容覆盖非空：409 + 内容不变
  const emptySave = await fetch(BASE + '/api/script', { method: 'POST', headers: H, body: JSON.stringify({ projectId: 'project_eadffced9583412e0e47', content: '' }) });
  const ed = await emptySave.json().catch(() => ({}));
  ok('空内容覆盖被拦截 409', emptySave.status === 409 && ed.blocked_empty_overwrite === true, 'status=' + emptySave.status);
  const after = await (await fetch(BASE + '/api/script?projectId=project_eadffced9583412e0e47', { headers: H })).json();
  ok('拦截后原内容仍在', String(after.content || '').includes('第4集'), 'len=' + String(after.content || '').length);
  // 4) 显式确认清空：allow_empty 生效
  const cleared = await fetch(BASE + '/api/script', { method: 'POST', headers: H, body: JSON.stringify({ projectId: 'project_eadffced9583412e0e47', content: '', allow_empty: true }) });
  ok('显式确认后可清空', cleared.status === 200, 'status=' + cleared.status);
  // 5) 读取不存在项目：404
  const missing = await fetch(BASE + '/api/script?projectId=project_0000000000000000dead', { headers: H });
  ok('不存在项目返回 404', missing.status === 404, 'status=' + missing.status);
  const summary = { pass, fail };
  fs.writeFileSync('/opt/northaigc/backups/twin-eval/script-safety-test.json', JSON.stringify(summary));
  console.log('SUMMARY', JSON.stringify(summary));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
