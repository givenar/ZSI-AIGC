'use strict';
// 验证：触发按集资产提取，检查人物资产是否带 gender/age。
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

  // 先读现有资产，确认字段是否已入库
  const r = await fetch(BASE + '/api/extracted-assets?projectId=' + encodeURIComponent(PID), { headers: H });
  const d = await r.json();
  const items = Array.isArray(d) ? d : (d.items || d.assets || []);
  const people = items.filter(a => a.type === '人物');
  console.log('ASSETS_TOTAL', items.length, 'PEOPLE', people.length);
  console.log('WITH_GENDER', people.filter(a => a.gender).length, 'WITH_AGE', people.filter(a => a.age).length);
  console.log('SAMPLE', JSON.stringify(people.slice(0, 5).map(a => ({
    name: a.name, gender: a.gender, age: a.age, role: a.role,
  })), null, 2));
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
