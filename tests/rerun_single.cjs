'use strict';
// 重新生成评测项目的「站位用单人参考图」（修复 account 写入后重跑），并打印结果。
const fs = require('fs');
const BASE = 'http://127.0.0.1:5679';
const STATE = '/opt/northaigc/backups/twin-eval/eval-project.json';
(async () => {
  const lr = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(lr.headers.get('set-cookie') || '').split(';')[0];
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const r = await fetch(BASE + '/api/projects/' + encodeURIComponent(state.projectId) + '/station-single-refs', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{}',
  });
  const d = await r.json();
  console.log('SINGLE_REFS', JSON.stringify({ total: d.total, single: d.single }));
  console.log(JSON.stringify((d.items || []).map((x) => ({ n: x.name, t: x.type, s: x.status, reason: x.reason || '', url: x.url || '' })), null, 1));
  state.singleRefs = d; state.singleRefsDone = true;
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
