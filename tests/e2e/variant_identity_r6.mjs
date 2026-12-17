// 真实出图验证：变体与主版是否为同一个人（修复后方法 B：整张设定图 + 面部特写 + 正面全身 + 身份逐字复制）
// 运行：node tests/e2e/variant_identity_r6.mjs
import { createClient, saveEvidence } from './lib.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';

const c = createClient('qa_a_1217');
const login = await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
if (!login.json?.ok) { console.error('登录失败', login.status, login.text.slice(0, 200)); process.exit(1); }

const EVID = 'qa-report/evidence/round6';
mkdirSync(`${EVID}/images`, { recursive: true });

const CHARS = [
  {
    key: 'f_young', name: 'QA林见月', gender: '女', age: '青年',
    description: '青年，女性，身高约165厘米，身形纤细，深棕色齐肩直发，中分，发尾内扣，鹅蛋脸，细长自然眉，杏眼，鼻梁挺直，唇形清晰，白皙偏冷的肤色，肤质细腻，身穿浅灰色针织开衫与白色直筒长裤，脚穿白色板鞋。',
    variants: ['换穿浅粉色真丝睡袍', '白衬衫被雨水淋湿，发丝被打湿'],
  },
  {
    key: 'm_mid', name: 'QA周淮', gender: '男', age: '中年',
    description: '中年，男性，身高约180厘米，身形偏壮，黑色短发，鬓角略白，方脸，浓眉，单眼皮，鼻梁宽挺，唇薄，偏黄的健康肤色，下巴有短须，身穿深蓝色工装夹克与黑色长裤，脚穿棕色工装靴。',
    variants: ['换穿黑色高领毛衣与深灰西裤', '外套被雨水淋透，发丝被打湿'],
  },
  {
    key: 'f_older', name: 'QA沈玉琴', gender: '女', age: '老年',
    description: '老年，女性，身高约158厘米，身形瘦削，银白色盘发，鬓角整齐，圆脸，弯眉，眼神温和，鼻梁略塌，唇色偏淡，白皙偏黄的肤色，眼周有细纹，身穿藏青色对襟上衣与黑色长裤，脚穿黑色布鞋。',
    variants: ['换穿米白色棉质家居袍', '手臂缠着白色绷带，衣裳沾了泥水'],
  },
  {
    key: 'm_young', name: 'QAChen野', gender: '男', age: '青年',
    description: '青年，男性，身高约175厘米，身形清瘦，自然棕色短发，刘海略长，长脸，剑眉，双眼皮，鼻梁高挺，唇形薄，小麦色肤色，左耳戴一枚银色耳钉，身穿白色宽松T恤与浅蓝色牛仔裤。',
    variants: ['换穿黑色皮夹克与黑色长裤', 'T恤被汗水浸透，发丝被打湿'],
  },
];

async function poll(taskId, maxMs = 150000) {
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    const st = (await c.get(`/api/tasks/${taskId}`)).json || {};
    const status = String(st.status || '');
    if (['done', 'completed', 'failed', 'cancelled'].includes(status)) return st;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { status: 'timeout' };
}

async function gen(projectId, assetId, extra = {}) {
  const g = await c.post('/api/generate-asset-image', { project_id: projectId, id: assetId, asset_type: '人物', ...extra });
  if (!g.json?.task_id) return { error: g.text.slice(0, 200), status: g.status };
  return poll(g.json.task_id);
}

async function download(url, name) {
  if (!url) return '';
  const r = await c.get(url);
  if (r.status !== 200) return '';
  const file = `${EVID}/images/${name}.png`;
  writeFileSync(file, Buffer.from(r.text, 'binary'));
  return file;
}

const out = { project_id: '', chars: [], started_at: new Date().toISOString() };

const proj = await c.post('/api/projects', { name: 'QA-变体一致性-R6', creative: { style_key: 'photoreal', aspect_ratio: '9:16', story_background: '中国现代' } });
const pid = proj.json?.id || proj.json?.project?.id;
out.project_id = pid;
if (!pid) { console.error('建项目失败', proj.status, proj.text.slice(0, 300)); process.exit(1); }
console.log('project', pid);

for (const ch of CHARS) {
  const row = { key: ch.key, name: ch.name, base: null, variants: [] };
  const created = await c.post('/api/extracted-assets/create', {
    project_id: pid, type: '人物', name: ch.name, description: ch.description, gender: ch.gender, age: ch.age,
  });
  const baseId = created.json?.asset?.id;
  if (!baseId) { row.error = created.text.slice(0, 200); out.chars.push(row); continue; }
  const baseRes = await gen(pid, baseId);
  row.base = { id: baseId, gen_status: baseRes.status, error: baseRes.message || baseRes.error || '' };
  let list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  let baseAsset = list.find((a) => a.id === baseId);
  row.base.image_url = baseAsset?.image_url || '';
  row.base.gen_model = baseAsset?.gen_model || '';
  row.base.identity = baseAsset?.identity_text || '';
  await download(row.base.image_url, `${ch.key}_base`);
  if (!row.base.image_url) { out.chars.push(row); continue; }

  for (let i = 0; i < ch.variants.length; i++) {
    const state = ch.variants[i];
    const v = await c.post(`/api/extracted-assets/${baseId}/create-variant`, { state_description: state });
    const vid = v.json?.asset?.id;
    if (!vid) { row.variants.push({ state, error: v.text.slice(0, 200) }); continue; }
    const vr = await gen(pid, vid, { variant_ref_mode: 'face_front' });
    list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
    const vAsset = list.find((a) => a.id === vid) || {};
    const item = {
      id: vid, state, gen_status: vr.status, error: vr.message || vr.error || '',
      image_url: vAsset.image_url || '',
      variant_ref: vr.variant_ref || null,
      face_check: vAsset.variant_face_check || null,
    };
    await download(item.image_url, `${ch.key}_v${i + 1}`);
    // 生成后自动比对可能还在队列里，补测一次（不扣积分）
    if (!item.face_check) {
      const manual = await c.post(`/api/extracted-assets/${vid}/variant-face-check/run`, {});
      item.face_check = manual.json?.face_check || null;
    }
    row.variants.push(item);
    console.log(ch.key, 'variant', i + 1, vr.status, item.face_check?.status || '-');
  }
  out.chars.push(row);
}

out.balance_after = (await c.get('/api/credit/balance')).json?.balance ?? null;
out.finished_at = new Date().toISOString();
const file = saveEvidence('round6-variant-identity.json', out);
const flat = out.chars.flatMap((x) => x.variants.map((v) => v.face_check?.status || 'none'));
const tally = flat.reduce((m, s) => { m[s] = (m[s] || 0) + 1; return m; }, {});
console.log('\n=== 结论分布 ===', JSON.stringify(tally));
console.log('evidence:', file);
