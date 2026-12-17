// 故障注入：1) 主版参考图不可读 → 必须失败、不扣费、不退化成纯文生图
//           2) 状态词与身份冲突 → 409 拒绝
//           3) 空状态 → 400
//           4) 主版描述含遮脸临时状态（面膜）→ 409 提示先修主版
import { createClient, saveEvidence } from './lib.mjs';

const c = createClient('qa_a_1217');
await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
const pid = process.argv[2] || 'project_4500b2d8665b3d753172';
const out = {};

const bal0 = (await c.get('/api/credit/balance')).json?.balance;
const list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
const base = list.find((a) => a.name === 'QA林见月' && a.variant_type !== 'derivative');

// 1) 参考图不可读
const v = await c.post(`/api/extracted-assets/${base.id}/create-variant`, { state_description: '换穿灰色卫衣（参考图故障注入）' });
const vid = v.json?.asset?.id;
const g = await c.post('/api/generate-asset-image', { project_id: pid, id: vid, asset_type: '人物' });
let task = null;
if (g.json?.task_id) {
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    task = (await c.get(`/api/tasks/${g.json.task_id}`)).json;
    if (task && ['done', 'failed'].includes(String(task.status))) break;
  }
}
const after = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
const vAsset = after.find((a) => a.id === vid) || {};
const bal1 = (await c.get('/api/credit/balance')).json?.balance;
out.ref_unreadable = {
  create_status: v.status, gen_status: g.status, gen_body: g.text.slice(0, 200),
  task_status: task?.status, task_message: task?.message || task?.error || '',
  asset_status: vAsset.status, asset_error: vAsset.task_error || '', image_url: vAsset.image_url || '',
  balance: [bal0, bal1], charged: Number(bal0) - Number(bal1),
};

// 2) 状态词冲突（改发型）
out.identity_conflict = (await c.post(`/api/extracted-assets/${base.id}/create-variant`, { state_description: '换成短发并染成金色' })).text.slice(0, 260);
// 3) 空状态
out.empty_state = (await c.post(`/api/extracted-assets/${base.id}/create-variant`, {})).text.slice(0, 200);
// 4) 面膜主版
const maskBase = list.find((a) => a.name === 'QA面膜林薇' && a.variant_type !== 'derivative');
if (maskBase) {
  out.mask_base = (await c.post(`/api/extracted-assets/${maskBase.id}/create-variant`, { state_description: '换穿真丝睡袍' })).text.slice(0, 300);
}
out.balance_after = (await c.get('/api/credit/balance')).json?.balance;
saveEvidence('round6-fault-injection.json', out);
console.log(JSON.stringify(out, null, 1));
