// 方法对比：修复前现状（A：只给整张多视图设定图 + 不逐字沿用身份）
// 同一批人物、同一通道下与修复后（B：设定图 + 面部特写 + 正面全身 + 身份逐字复制）对比
import { createClient, saveEvidence } from './lib.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';

const c = createClient('qa_a_1217');
await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
const pid = process.argv[2] || 'project_4500b2d8665b3d753172';
const EVID = 'qa-report/evidence/round6';
mkdirSync(`${EVID}/images`, { recursive: true });

const PLAN = [
  { name: 'QA林见月', states: ['换穿浅粉色真丝睡袍', '白衬衫被雨水淋湿，发丝被打湿'] },
  { name: 'QA周淮', states: ['换穿黑色高领毛衣与深灰西裤', '外套被雨水淋透，发丝被打湿'] },
];

async function poll(taskId, maxMs = 150000) {
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    const st = (await c.get(`/api/tasks/${taskId}`)).json || {};
    if (['done', 'completed', 'failed', 'cancelled'].includes(String(st.status || ''))) return st;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { status: 'timeout' };
}

const out = { mode: 'A_sheet_no_identity', project_id: pid, items: [] };
for (const p of PLAN) {
  const list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  const base = list.find((a) => a.name === p.name && a.variant_type !== 'derivative');
  if (!base) { out.items.push({ name: p.name, error: 'base_not_found' }); continue; }
  for (const state of p.states) {
    const v = await c.post(`/api/extracted-assets/${base.id}/create-variant`, { state_description: `${state}（方式A）` });
    const vid = v.json?.asset?.id;
    if (!vid) { out.items.push({ name: p.name, state, error: v.text.slice(0, 160) }); continue; }
    const g = await c.post('/api/generate-asset-image', {
      project_id: pid, id: vid, asset_type: '人物', variant_ref_mode: 'sheet', variant_identity: false,
    });
    const res = g.json?.task_id ? await poll(g.json.task_id) : { status: 'submit_failed', message: g.text.slice(0, 160) };
    const after = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
    const vAsset = after.find((a) => a.id === vid) || {};
    const item = {
      base_name: p.name, state, gen_status: res.status, error: res.message || res.error || '',
      variant_ref: res.variant_ref || null, image_url: vAsset.image_url || '',
      base_image_url: base.image_url || '', face_check: vAsset.variant_face_check || null,
    };
    if (item.image_url && !item.face_check) {
      const manual = await c.post(`/api/extracted-assets/${vid}/variant-face-check/run`, {});
      item.face_check = manual.json?.face_check || null;
    }
    if (item.image_url) {
      const r = await c.get(item.image_url);
      if (r.status === 200) writeFileSync(`${EVID}/images/A_${p.name}_${out.items.length}.png`, Buffer.from(r.text, 'binary'));
    }
    out.items.push(item);
    console.log('A', p.name, state, res.status, item.face_check?.status || '-');
  }
}
const file = saveEvidence('round6-method-A.json', out);
console.log('evidence:', file, 'balance', (await c.get('/api/credit/balance')).json?.balance);
