// 1) 存量变体：只做一次粗略比对并打标（不删除、不覆盖、不重生成）
// 2) 主版重新生成后：变体自动标「主版已更新，建议重新生成」
// 3) 跨风格冒烟：3d_anime / 2d_anime 各 1 人 × 2 变体
import { createClient, saveEvidence } from './lib.mjs';

const out = { legacy_tags: [], base_update: {}, cross_style: [] };

async function tagLegacy(username, password, pid, names) {
  const c = createClient(username);
  const lg = await c.post('/api/auth/login', { username, password });
  if (!lg.json?.ok) { out.legacy_tags.push({ username, error: 'login_failed' }); return; }
  const list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  for (const a of list) {
    if (a.variant_type !== 'derivative' || a.type !== '人物') continue;
    if (names && !names.some((n) => String(a.name).includes(n))) continue;
    if (!a.image_url) continue;
    const r = await c.post(`/api/extracted-assets/${a.id}/variant-face-check/run`, {});
    const fc = r.json?.face_check;
    out.legacy_tags.push({
      username, project: pid, name: a.name, id: a.id, image: a.image_url,
      status: fc?.status || null, label: fc?.label || null, reasons: fc?.reasons || [],
      http: r.status,
    });
    console.log('TAG', username, a.name, fc?.status);
  }
}

// 截图里的三张图（两个账号各自的项目）+ 同项目其它变体
await tagLegacy('huang1', '12345678', 'project_2a332f47fd0621ceef0b', ['林薇']);
await tagLegacy('demo', '12345678', 'project_df2102b6d3975e61ff48', ['林薇']);

// 2) 主版重新生成 → 变体打「主版已更新」
{
  const c = createClient('qa_a_1217');
  await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
  const pid = 'project_4500b2d8665b3d753172';
  let list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  const base = list.find((a) => a.name === 'QA周淮' && a.variant_type !== 'derivative');
  const g = await c.post('/api/generate-asset-image', { project_id: pid, id: base.id, asset_type: '人物' });
  let status = '';
  if (g.json?.task_id) {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const st = (await c.get(`/api/tasks/${g.json.task_id}`)).json || {};
      if (['done', 'failed'].includes(String(st.status))) { status = st.status; break; }
    }
  }
  list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  out.base_update = {
    base: base.name, gen_status: status,
    variants: list.filter((a) => a.variant_of === base.id).map((v) => ({ name: v.name, base_updated: !!v.base_updated, message: v.task_message || '' })),
  };
}

// 3) 跨风格冒烟
for (const style of ['3d_anime', '2d_anime']) {
  const c = createClient('qa_a_1217');
  await c.post('/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
  const p = await c.post('/api/projects', { name: `QA-变体一致性-${style}`, creative: { style_key: style, aspect_ratio: '9:16', story_background: '中国现代' } });
  const pid = p.json?.id || p.json?.project?.id;
  const row = { style, project_id: pid, base: null, variants: [] };
  const created = await c.post('/api/extracted-assets/create', {
    project_id: pid, type: '人物', name: `QA跨风格-${style}`,
    description: '青年，女性，身高约163厘米，身形匀称，黑色长发扎成低马尾，瓜子脸，细眉，杏眼，鼻梁小巧，唇形饱满，白皙肤色，身穿米白色针织衫与深色长裤。',
    gender: '女', age: '青年',
  });
  const baseId = created.json?.asset?.id;
  if (!baseId) { out.cross_style.push({ ...row, error: created.text.slice(0, 160) }); continue; }
  const genOne = async (id) => {
    const g = await c.post('/api/generate-asset-image', { project_id: pid, id, asset_type: '人物' });
    if (!g.json?.task_id) return { status: 'submit_failed', message: g.text.slice(0, 160) };
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const st = (await c.get(`/api/tasks/${g.json.task_id}`)).json || {};
      if (['done', 'failed'].includes(String(st.status))) return st;
    }
    return { status: 'timeout' };
  };
  const bres = await genOne(baseId);
  let list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
  const baseAsset = list.find((a) => a.id === baseId) || {};
  row.base = { image_url: baseAsset.image_url || '', gen_status: bres.status };
  for (const state of ['换穿酒红色丝绒长裙', '外衣被雨水淋湿，发丝被打湿']) {
    const v = await c.post(`/api/extracted-assets/${baseId}/create-variant`, { state_description: state });
    const vid = v.json?.asset?.id;
    if (!vid) { row.variants.push({ state, error: v.text.slice(0, 160) }); continue; }
    const vr = await genOne(vid);
    list = (await c.get(`/api/extracted-assets?project_id=${pid}`)).json || [];
    const va = list.find((a) => a.id === vid) || {};
    let fc = va.variant_face_check || null;
    if (va.image_url && !fc) fc = (await c.post(`/api/extracted-assets/${vid}/variant-face-check/run`, {})).json?.face_check || null;
    row.variants.push({ state, gen_status: vr.status, image_url: va.image_url || '', face_check: fc });
    console.log('CROSS', style, vr.status, fc?.status || '-');
  }
  out.cross_style.push(row);
}

saveEvidence('round6-legacy-and-cross.json', out);
console.log('saved');
