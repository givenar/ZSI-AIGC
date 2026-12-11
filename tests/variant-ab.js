'use strict';
/**
 * 变体一致性 A/B 对比（真实图像模型）：
 *  A = 旧策略（自由文本骨架，身份只靠参考图 + “绝对不变”）
 *  B = 新策略（主版身份描述逐字复制 + 只允许改服饰/状态）
 * 5 组人物：主版图作参考图，各出 A/B 两张变体图，输出并排数据。
 */
const fs = require('fs');
const path = require('path');
const D = require('/opt/northaigc/app/node_modules/better-sqlite3');
const imageClient = require('/opt/northaigc/app/src/services/imageClient.js');
const assetPrompt = require('/opt/northaigc/app/src/services/assetPromptService.js');

const DB = '/opt/northaigc/data/db/drama_generator.db';
const OUT = '/opt/northaigc/backups/fix-verify';
const MODEL = 'gpt-image-2';
const SIZE = '1024x1024';
const BASE_URL = 'http://127.0.0.1:5679';

const log = { infow: () => {}, warnw: (...a) => console.log('[warn]', ...a), errorw: (...a) => console.log('[err]', ...a), info: () => {}, warn: () => {}, error: (...a) => console.log(...a) };

function legacyPrompt(name, wardrobe, state) {
  return [
    `【人物变体·基于原版原图修改】以原版人物「${name}」为唯一基础，参考图就是原版原图，以这张原图为底直接修改，人物长相以参考图为准，不得重新画成另一个人。`,
    '【绝对不变】脸型、五官（眉眼鼻唇）、肤色、妆容、身形、气质与神态，任何情况下都必须与原版参考图完全一致（年龄已由原版人物主体确定，此处不再重复描述）。',
    '【版式与原版完全一致】参考图是什么排版，变体就必须是什么排版。',
    wardrobe ? `原版服装（保留不变的部分）：${wardrobe}。` : '',
    `【唯一允许改变】本状态服饰变化（依据剧本）：${state}。`,
    '以原版参考图为底做局部修改：只改服饰，脸型五官照抄原版参考图。',
  ].filter(Boolean).join('');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function abs(u) { const s = String(u || ''); return s.startsWith('/') ? 'https://northaigc.cn' + s : s; }

async function genOne(db, prompt, refUrl, tag) {
  const r = await imageClient.createAndGenerateImage(db, log, {
    drama_id: 0, prompt, model: MODEL, size: SIZE,
    reference_image_urls: [abs(refUrl)], files_base_url: 'https://northaigc.cn', storage_local_path: '/opt/northaigc/data/files',
  });
  const id = r && r.id;
  for (let i = 0; i < 90; i++) {
    await sleep(5000);
    const g = db.prepare('SELECT id,status,image_url,local_path,error_msg FROM image_generations WHERE id=?').get(Number(id));
    if (!g) continue;
    if (g.status === 'completed') return { id, url: g.local_path ? '/static/' + g.local_path : g.image_url };
    if (g.status === 'failed') return { id, error: g.error_msg };
  }
  return { id, error: 'timeout' };
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const db = new D(DB);
  // 取 5 个「已有主版图」的人物，风格各异
  const rows = db.prepare(`SELECT id, project_id, data FROM na_extracted_assets_v2
    WHERE type='人物' ORDER BY updated_at DESC LIMIT 400`).all();
  const picked = [];
  for (const r of rows) {
    let a; try { a = JSON.parse(r.data); } catch (_) { continue; }
    if (!a || a.type !== '人物' || a.variant_type === 'derivative') continue;
    const img = a.image_url || a.remote_image_url;
    if (!img) continue;
    if (picked.some((p) => p.id === a.id)) continue;
    const styleKey = (db.prepare('SELECT style_key FROM na_projects WHERE id=?').get(r.project_id) || {}).style_key || '';
    if (picked.some((p) => p.styleKey === styleKey && picked.length >= 3)) continue;
    picked.push({ id: a.id, name: a.name, project_id: r.project_id, styleKey, image: img, data: a });
    if (picked.length >= (Number(process.env.PICK || 0) || 5)) break;
  }
  console.log('picked:', JSON.stringify(picked.map((p) => ({ id: p.id, name: p.name, style: p.styleKey }))));
  const out = [];
  for (const p of picked) {
    const state = p.styleKey === 'photoreal' ? '换成深色西装，袖口有磨损' : '换成黑色长风衣，肩上落雪';
    const baseIdentity = assetPrompt.identityTextOf(p.data);
    const oldPrompt = legacyPrompt(p.name, assetPrompt.wardrobeOf(p.data.image_prompt || p.data.description || ''), state);
    const newPrompt = assetPrompt.composeVariantPrompt(p.data, { state_description: state, variant_label: 'A/B' },
      { template: assetPrompt.DEFAULT_CHAR_TEMPLATE }).prompt;
    const row = { base: { id: p.id, name: p.name, style: p.styleKey, image: abs(p.image), identity: baseIdentity }, state, oldPrompt, newPrompt };
    console.log('--- generating A/B for', p.name);
    row.A = await genOne(db, oldPrompt, p.image, 'A');
    row.B = await genOne(db, newPrompt, p.image, 'B');
    console.log('   A=', row.A.url || row.A.error, ' B=', row.B.url || row.B.error);
    out.push(row);
    fs.writeFileSync(path.join(OUT, 'variant-ab.json'), JSON.stringify(out, null, 2));
  }
  db.close();
  console.log('ALL DONE');
}
run().catch((e) => { console.error('FATAL', e); process.exit(1); });