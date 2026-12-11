'use strict';
/**
 * 风格链路验证：2 个账号 × 3 种风格 → 新建项目 → 剧本 → 资产提取 → 人物/场景/道具各出 1 张。
 * 只用公开业务接口（与服务端真实链路一致），结果写入 JSON 供后续报告。
 */
const fs = require('fs');
const path = require('path');
const D = require('/opt/northaigc/app/node_modules/better-sqlite3');

const DB = '/opt/northaigc/data/db/drama_generator.db';
const BASE = 'http://127.0.0.1:5679';
const OUT_DIR = '/opt/northaigc/backups/fix-verify';
const MODEL = 'gpt-image-2';
const SIZE = '1024x1024';

const SCRIPT = `第1集

【场景1：旧书房 内 夜】
▲老周坐在书桌前，手里握着一支钢笔，钢笔笔帽有裂纹。
老周（男声·中年，低沉）："这笔该换了。"
▲林夏推门进来，短发被雨打湿，米色风衣肩上洇出深色水痕。
林夏（女声·青年，轻快）："外面雨大。"

【场景2：街口 外 日】
▲林夏站在公交站牌下，手里拎着一只旧帆布包。
`;

const STYLES = ['3d_anime', 'photoreal', '2d_anime'];
const ACCOUNTS = [
  { key: 'A', label: 'demo01(我)', user_id: 'usr_da31301f3592f16c2f6be753' },
  { key: 'B', label: 'demo(第二账号)', user_id: 'usr_6018150558ed8ce91431cc64' },
];

function dbOpen() { return new D(DB, { readonly: false }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(p, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', cookie: 'na_site_token=' + token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = { raw: text }; }
  if (!res.ok && !(json && json.ok)) throw new Error(`${p} -> ${res.status} ${text.slice(0, 200)}`);
  return json;
}

async function pollToken(token, p, done, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const d = await api(p, { token });
    if (done(d)) return d;
    await sleep(4000);
  }
  throw new Error(label + ' 超时');
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const db = dbOpen();
  // 临时会话（仅测试用，结束后删除）
  const tokens = {};
  for (const a of ACCOUNTS) {
    const token = 'site_test_' + a.key + '_' + Date.now();
    db.prepare('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
      .run(token, a.user_id, new Date(Date.now() + 3 * 3600 * 1000).toISOString(), new Date().toISOString());
    tokens[a.key] = token;
  }
  const results = [];
  const ONLY = String(process.env.ONLY || '').trim();
  try {
    for (const a of ACCOUNTS) {
      for (const style of STYLES) {
        if (ONLY && `${a.key}:${style}` !== ONLY) continue;
        const token = tokens[a.key];
        const row = { account: a.key, account_label: a.label, style, ok: false };
        try {
          const name = `FIX-VERIFY-${a.key}-${style}-${Date.now().toString().slice(-5)}`;
          const created = await api('/api/projects', { method: 'POST', token, body: {
            name, creative: { aspect_ratio: '16:9', style_key: style, story_background: '遵循原文', storyboard_layout_mode: 'station' },
          } });
          const projectId = created.project_id || created.id;
          row.project_id = projectId;
          const proj = db.prepare('select style_key, substr(style_snapshot,1,80) snap from na_projects where id=?').get(projectId);
          row.style_key_written = proj && proj.style_key;
          row.style_snapshot_written = !!(proj && proj.snap);
          await api('/api/script?projectId=' + encodeURIComponent(projectId), { method: 'POST', token, body: { content: SCRIPT } });
          const gen = await api('/api/generate-asset-table?projectId=' + encodeURIComponent(projectId), { method: 'POST', token, body: { episodes: [] } });
          await pollToken(token, '/api/generate-asset-table/status?gen_id=' + encodeURIComponent(gen.gen_id) + '&projectId=' + encodeURIComponent(projectId),
            (d) => d.state === 'done' || d.state === 'failed', 360000, '资产提取');
          const assets = await api('/api/extracted-assets?projectId=' + encodeURIComponent(projectId), { token });
          const list = Array.isArray(assets) ? assets : (assets.assets || []);
          const pick = (type) => list.find((x) => x.type === type && x.variant_type !== 'derivative' && !x.obsolete);
          const char = pick('人物'); const scene = pick('场景'); const prop = pick('道具');
          row.assets = { 人物: list.filter((x) => x.type === '人物').map((x) => x.name), 场景: list.filter((x) => x.type === '场景').map((x) => x.name), 道具: list.filter((x) => x.type === '道具').map((x) => x.name) };
          row.char = char ? { id: char.id, name: char.name, desc: String(char.description || '').slice(0, 200), prompt: String(char.image_prompt || '').slice(0, 200), flagged: !!char.desc_flagged } : null;
          row.scene = scene ? { id: scene.id, name: scene.name } : null;
          row.prop = prop ? { id: prop.id, name: prop.name } : null;
          row.images = {};
          for (const [type, item] of [['人物', char], ['场景', scene], ['道具', prop]]) {
            if (!item) { row.images[type] = { error: 'no asset' }; continue; }
            const sub = await api('/api/generate-asset-image?projectId=' + encodeURIComponent(projectId), {
              method: 'POST', token,
              body: { id: item.id, asset_type: item.type, projectId, size: SIZE, model: MODEL },
            });
            const taskId = sub.task_id || sub.id;
            const done = await pollToken(token, '/api/tasks/' + encodeURIComponent(taskId) + '?projectId=' + encodeURIComponent(projectId),
              (d) => d.status === 'done' || d.status === 'failed' || d.phase === 'done' || d.phase === 'failed', 420000, type + '生图');
            row.images[type] = { task: taskId, status: done.status, image_url: done.image_url || '' };
          }
          row.ok = true;
        } catch (e) {
          row.error = e.message;
        }
        const audit = db.prepare('select asset_type,asset_name,style_key,style_name,style_source,prompt,negative_prompt,ref_count,cleaned,removed_json,model,commit_hash from na_prompt_audit where project_id=? order by created_at').all(row.project_id || '');
        row.audit = audit.map((x) => ({ ...x, prompt: String(x.prompt || '').slice(0, 1200) }));
        results.push(row);
        fs.writeFileSync(path.join(OUT_DIR, 'style-matrix.json'), JSON.stringify(results, null, 2));
        console.log(`[${a.key}/${style}] ok=${row.ok} ${row.error || ''}`);
        if (row.audit) for (const x of row.audit) console.log('   audit', x.asset_type, x.asset_name, '| style=', x.style_key, x.style_source, '| cleaned=', x.cleaned, '| prompt=', String(x.prompt).slice(0, 160).replace(/\n/g, ' '));
      }
    }
  } finally {
    for (const a of ACCOUNTS) {
      try { db.prepare('DELETE FROM site_sessions WHERE token=?').run(tokens[a.key]); } catch (_) {}
    }
    fs.writeFileSync(path.join(OUT_DIR, 'style-matrix.json'), JSON.stringify(results, null, 2));
    db.close();
  }
  console.log('ALL DONE');
}
run().catch((e) => { console.error('FATAL', e); process.exit(1); });