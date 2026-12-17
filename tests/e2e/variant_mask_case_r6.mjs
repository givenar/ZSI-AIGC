// 复现截图里的失败形态：主版描述里混进「面膜/水痕」等临时状态（与林薇主版一致），
// 对比修复前（A）与修复后（B）的变体是否还是同一个人。
import { createClient, saveEvidence } from './lib.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';

const c = createClient('qa_a_1217');
await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
const pid = process.argv[2] || 'project_4500b2d8665b3d753172';
const EVID = 'qa-report/evidence/round6';
mkdirSync(`${EVID}/images`, { recursive: true });

const DESC = '青年，女性，身材匀称偏纤细，身高约166厘米，肩线利落，深棕色及肩直发，发尾内扣，中分并以柔和弧度贴合脸侧，鹅蛋脸，细长自然眉，杏眼配深棕色瞳孔，鼻梁挺直且鼻尖小巧，唇形清晰，下颌线柔和，白皙偏暖，肤质细腻，带自然柔光，尖领、长袖、前襟纽扣款，系带收腰、宽袖口，白衬衫胸前可见冰水浸湿后的深色水痕，面部敷浅粉色水凝胶面膜，身穿修身白衬衫。';

async function poll(taskId, maxMs = 150000) {
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    const st = (await c.get(`/api/tasks/${taskId}`)).json || {};
    if (['done', 'completed', 'failed', 'cancelled'].includes(String(st.status || ''))) return st;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { status: 'timeout' };
}

async function gen(assetId, extra = {}) {
  const g = await c.post('/api/generate-asset-image', { project_id: pid, id: assetId, asset_type: '人物', ...extra });
  if (!g.json?.task_id) return { status: 'submit_failed', message: g.text.slice(0, 200) };
  return poll(g.json.task_id);
}

const out = { project_id: pid, base: null, variants: [] };
const created = await c.post('/api/extracted-assets/create', {
  project_id: pid, type: '人物', name: 'QA面膜林薇', description: DESC, gender: '女', age: '青年',
});
const baseId = created.json?.asset?.id;
const baseRes = await gen(baseId);
let list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
let base = list.find((a) => a.id === baseId) || {};
out.base = { id: baseId, gen_status: baseRes.status, image_url: base.image_url || '', identity_used: base.identity_text || '' };
if (out.base.image_url) {
  const r = await c.get(out.base.image_url);
  if (r.status === 200) writeFileSync(`${EVID}/images/mask_base.png`, Buffer.from(r.text, 'binary'));
}

for (const item of [
  { label: 'A_修复前', state: '换穿丝质睡袍', extra: { variant_ref_mode: 'sheet', variant_identity: false } },
  { label: 'B_修复后', state: '换穿丝质睡袍', extra: { variant_ref_mode: 'face_front' } },
]) {
  const v = await c.post(`/api/extracted-assets/${baseId}/create-variant`, { state_description: `${item.state}（${item.label}）` });
  const vid = v.json?.asset?.id;
  if (!vid) { out.variants.push({ label: item.label, error: v.text.slice(0, 200) }); continue; }
  const res = await gen(vid, item.extra);
  list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  const va = list.find((a) => a.id === vid) || {};
  let fc = va.variant_face_check || null;
  if (va.image_url && !fc) {
    const m = await c.post(`/api/extracted-assets/${vid}/variant-face-check/run`, {});
    fc = m.json?.face_check || null;
  }
  out.variants.push({ label: item.label, id: vid, gen_status: res.status, error: res.message || '', image_url: va.image_url || '', face_check: fc, variant_ref: res.variant_ref || null });
  if (va.image_url) {
    const r = await c.get(va.image_url);
    if (r.status === 200) writeFileSync(`${EVID}/images/mask_${item.label}.png`, Buffer.from(r.text, 'binary'));
  }
  console.log(item.label, res.status, fc?.status || '-');
}
saveEvidence('round6-mask-case.json', out);
console.log('done, balance', (await c.get('/api/credit/balance')).json?.balance);
