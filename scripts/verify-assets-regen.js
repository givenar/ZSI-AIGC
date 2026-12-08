'use strict';
// 验证：重新触发按集资产提取，检查新入库人物是否带 gender/age。
const BASE = 'https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com';
const PID = 'project_302a08ee140424fb43b4';

(async () => {
  const lr = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(lr.headers.get('set-cookie') || '').split(';')[0];
  if (!lr.ok || !cookie) throw new Error('登录失败');
  const H = { 'Content-Type': 'application/json', Cookie: cookie };

  const before = await (await fetch(BASE + '/api/extracted-assets?projectId=' + encodeURIComponent(PID), { headers: H })).json();
  const beforeList = Array.isArray(before) ? before : [];
  const beforeIds = new Set(beforeList.map(a => a.id));

  const gr = await fetch(BASE + '/api/generate-asset-table?projectId=' + encodeURIComponent(PID), {
    method: 'POST', headers: H, body: JSON.stringify({ episodes: [1], projectId: PID }),
  });
  const gd = await gr.json();
  console.log('SUBMIT', gr.status, JSON.stringify(gd));
  if (!gd.gen_id) throw new Error('提交失败');

  let done = false;
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 5000));
    const pd = await (await fetch(BASE + '/api/generate-asset-table/status?gen_id=' + encodeURIComponent(gd.gen_id), { headers: H })).json();
    if (i % 4 === 0) console.log('POLL', i, pd.state);
    if (pd.done) { done = true; break; }
  }
  if (!done) throw new Error('提取超时');

  const after = await (await fetch(BASE + '/api/extracted-assets?projectId=' + encodeURIComponent(PID), { headers: H })).json();
  const afterList = Array.isArray(after) ? after : [];
  const people = afterList.filter(a => a.type === '人物' && (a.gender || a.age));
  const fresh = afterList.filter(a => !beforeIds.has(a.id) && a.type === '人物');
  console.log('RESULT', JSON.stringify({
    资产总数: afterList.length,
    带性别年龄的人物: people.length,
    本次新增人物: fresh.length,
  }));
  console.log('SAMPLE', JSON.stringify(people.slice(0, 8).map(a => ({
    name: a.name, gender: a.gender, age: a.age, role: a.role,
  })), null, 2));
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
