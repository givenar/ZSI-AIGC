// 收紧口径后重跑比对（不扣积分），用于校准「一致」判定
import { createClient, saveEvidence } from './lib.mjs';

const out = [];
async function recheck(username, password, pid) {
  const c = createClient(username);
  const lg = await c.post('/api/auth/login', { username, password });
  if (!lg.json?.ok) { out.push({ username, error: 'login_failed' }); return; }
  const list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  for (const a of list) {
    if (a.variant_type !== 'derivative' || a.type !== '人物' || !a.image_url) continue;
    const r = await c.post(`/api/extracted-assets/${a.id}/variant-face-check/run`, {});
    const fc = r.json?.face_check || {};
    out.push({ username, name: a.name, status: fc.status, label: fc.label, reasons: fc.reasons, covered: fc.base_face_covered ?? null });
    console.log(username, a.name, '->', fc.status, (fc.reasons || []).join(' / ').slice(0, 90));
  }
}
await recheck('huang1', '12345678', 'project_2a332f47fd0621ceef0b');
await recheck('qa_a_1217', 'Qa123456x', 'project_4500b2d8665b3d753172');
saveEvidence('round6-recheck.json', out);
