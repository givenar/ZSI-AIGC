#!/usr/bin/env node
/**
 * 场景古装词批量清理工具（第二轮 2b）
 * 仅改文字、不重新生图。针对「现代题材项目里被硬编码写入的『中式古装剧场景』」。
 *
 * 用法（在 app 目录执行）：
 *   node clean_scene_era.js preview [projectId]      # 预览改动对比，不写库
 *   node clean_scene_era.js apply   [projectId]      # 写入历史版本 + 执行替换（先自动备份库）
 *   node clean_scene_era.js rollback <batchId>       # 按批次一键回退
 *   node clean_scene_era.js history                  # 列出批次
 *
 * 安全设计：
 *  - preview 只输出对比，绝不写库。
 *  - apply 每条旧文案先写入 na_scene_text_history 历史表，再替换；不删除任何资产、不碰 image_url。
 *  - 只处理 story_background 为「中国现代/当代/现代都市」等项目，且仅替换精确短语「中式古装剧场景」。
 *  - rollback 依据历史表原样还原，可反复回退/重做。
 */
const path = require('path');
const fs = require('fs');
const Database = require('/opt/northaigc/app/node_modules/better-sqlite3');

const DB_PATH = '/opt/northaigc/data/db/drama_generator.db';
const BAD = '中式古装剧场景';
const MODERN_BG = /中国现代|现代|当代|都市|现代都市/;

const cmd = process.argv[2] || 'preview';
const arg = process.argv[3] || '';

const db = new Database(DB_PATH);

function ensureHistoryTable() {
  db.exec(`CREATE TABLE IF NOT EXISTS na_scene_text_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    field TEXT NOT NULL,
    old_value TEXT NOT NULL,
    new_value TEXT NOT NULL,
    applied_at TEXT NOT NULL,
    reverted INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_scene_hist_batch ON na_scene_text_history(batch_id);`);
}

function isModernProject(projectId) {
  const p = db.prepare('SELECT story_background FROM na_projects WHERE id=?').get(projectId);
  return MODERN_BG.test(String((p && p.story_background) || ''));
}

function collectTargets(projectId) {
  let rows;
  if (projectId) {
    rows = db.prepare('SELECT id, project_id, data FROM na_extracted_assets_v2 WHERE project_id=? AND data LIKE ?').all(projectId, '%' + BAD + '%');
  } else {
    rows = db.prepare('SELECT id, project_id, data FROM na_extracted_assets_v2 WHERE data LIKE ?').all('%' + BAD + '%');
  }
  const targets = [];
  for (const r of rows) {
    if (!isModernProject(r.project_id)) continue; // 只清现代项目，古装戏原样保留
    let d;
    try { d = JSON.parse(r.data); } catch (_) { continue; }
    for (const field of ['description', 'image_prompt']) {
      const v = String(d[field] || '');
      if (!v.includes(BAD)) continue;
      // 现代项目：把硬编码古装短语替换为「现代都市场景」，正向描述，不用反向词。
      const nv = v.split(BAD).join('现代都市场景');
      targets.push({ asset_id: r.id, project_id: r.project_id, field, old_value: v, new_value: nv, name: d.name || '' });
    }
  }
  return targets;
}

let batchId = '';
function runApply() {
  ensureHistoryTable();
  const targets = collectTargets(arg);
  if (!targets.length) { console.log('NO_TARGETS'); db.close(); return; }
  batchId = 'scene_era_' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  // 先备份库再写
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const dst = path.join('/opt/northaigc/backups', `drama_generator.before-scene-era-${ts}.db`);
  const tmp = new Database(DB_PATH, { readonly: true });
  tmp.backup(dst).then(() => { tmp.close(); console.log('DB_BACKUP=' + dst); applyNow(targets); })
    .catch((e) => { console.error('BACKUP FAILED', e); process.exit(1); });
}

function applyNow(targets) {
  const now = new Date().toISOString();
  const insHist = db.prepare(`INSERT INTO na_scene_text_history
    (batch_id,asset_id,project_id,field,old_value,new_value,applied_at,reverted) VALUES(?,?,?,?,?,?,?,0)`);
  const getAsset = db.prepare('SELECT data FROM na_extracted_assets_v2 WHERE id=?');
  const updAsset = db.prepare('UPDATE na_extracted_assets_v2 SET data=? WHERE id=?');
  const byAsset = new Map();
  for (const t of targets) {
    if (!byAsset.has(t.asset_id)) byAsset.set(t.asset_id, { project_id: t.project_id, fields: [] });
    byAsset.get(t.asset_id).fields.push(t);
  }
  let n = 0;
  const tx = db.transaction(() => {
    for (const [assetId, info] of byAsset) {
      const row = getAsset.get(assetId);
      if (!row) continue;
      let d;
      try { d = JSON.parse(row.data); } catch (_) { continue; }
      for (const f of info.fields) {
        insHist.run(batchId, assetId, info.project_id, f.field, f.old_value, f.new_value, now);
        d[f.field] = f.new_value;
        n++;
      }
      updAsset.run(JSON.stringify(d), assetId);
    }
  });
  tx();
  console.log('APPLY_DONE batch=' + batchId + ' fields=' + n + ' assets=' + byAsset.size);
  console.log('ROLLBACK_CMD=node clean_scene_era.js rollback ' + batchId);
  db.close();
}

function runPreview() {
  const targets = collectTargets(arg);
  console.log('PREVIEW targets=' + targets.length + (arg ? ' project=' + arg : ' (all modern projects)'));
  for (const t of targets) {
    console.log('---\n[' + t.name + '] field=' + t.field + ' asset=' + t.asset_id);
    console.log('OLD: ' + t.old_value);
    console.log('NEW: ' + t.new_value);
  }
  console.log('\nNOTE: preview 不写库。确认后执行 apply。');
  db.close();
}

function runRollback() {
  const rows = db.prepare('SELECT * FROM na_scene_text_history WHERE batch_id=? AND reverted=0').all(arg);
  if (!rows.length) { console.log('NOTHING_TO_ROLLBACK batch=' + arg); db.close(); return; }
  const getAsset = db.prepare('SELECT data FROM na_extracted_assets_v2 WHERE id=?');
  const updAsset = db.prepare('UPDATE na_extracted_assets_v2 SET data=? WHERE id=?');
  const mark = db.prepare('UPDATE na_scene_text_history SET reverted=1 WHERE id=?');
  const byAsset = new Map();
  for (const r of rows) {
    if (!byAsset.has(r.asset_id)) byAsset.set(r.asset_id, []);
    byAsset.get(r.asset_id).push(r);
  }
  let n = 0;
  const tx = db.transaction(() => {
    for (const [assetId, list] of byAsset) {
      const row = getAsset.get(assetId);
      if (!row) continue;
      let d;
      try { d = JSON.parse(row.data); } catch (_) { continue; }
      for (const h of list) { d[h.field] = h.old_value; mark.run(h.id); n++; }
      updAsset.run(JSON.stringify(d), assetId);
    }
  });
  tx();
  console.log('ROLLBACK_DONE batch=' + arg + ' fields=' + n + ' assets=' + byAsset.size);
  db.close();
}

function runHistory() {
  const rows = db.prepare(`SELECT batch_id, count(*) n, sum(reverted) rev, min(applied_at) t
    FROM na_scene_text_history GROUP BY batch_id ORDER BY min(applied_at) DESC`).all();
  console.log(JSON.stringify(rows, null, 2));
  db.close();
}

if (cmd === 'preview') runPreview();
else if (cmd === 'apply') runApply();
else if (cmd === 'rollback') runRollback();
else if (cmd === 'history') runHistory();
else { console.log('UNKNOWN COMMAND: ' + cmd); db.close(); }
