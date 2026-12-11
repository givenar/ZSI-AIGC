'use strict';
/**
 * 生图提示词审计（证据链）：记录每次资产生成「服务端最终发给模型的完整提示词」，
 * 以及风格来源、参考图、模型、代码提交号、提示词配置版本。
 * 只给管理员看（/admin/api/prompt-audit），普通用户接口不暴露。
 */
const { execSync } = require('child_process');

let commitCache = null;
function commitHash() {
  if (commitCache !== null) return commitCache;
  try {
    commitCache = String(execSync('git rev-parse --short HEAD', { cwd: __dirname + '/../..', timeout: 2000 }) || '').trim() || 'unknown';
  } catch (_) { commitCache = 'unknown'; }
  return commitCache;
}

let ensured = false;
function ensureTable(db) {
  if (ensured) return;
  db.exec(`CREATE TABLE IF NOT EXISTS na_prompt_audit (
    id TEXT PRIMARY KEY,
    created_at TEXT,
    account_id TEXT,
    project_id TEXT,
    asset_id TEXT,
    asset_type TEXT,
    asset_name TEXT,
    job_id TEXT,
    purpose TEXT,
    style_key TEXT,
    style_name TEXT,
    style_source TEXT,
    ratio TEXT,
    model TEXT,
    provider TEXT,
    size TEXT,
    prompt TEXT,
    negative_prompt TEXT,
    ref_count INTEGER,
    ref_ids TEXT,
    cleaned INTEGER,
    removed_json TEXT,
    config_version TEXT,
    commit_hash TEXT
  )`);
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_prompt_audit_project ON na_prompt_audit(project_id, created_at)'); } catch (_) {}
  ensured = true;
}

function record(db, log, row) {
  try {
    ensureTable(db);
    const id = 'pa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    db.prepare(`INSERT INTO na_prompt_audit(
      id,created_at,account_id,project_id,asset_id,asset_type,asset_name,job_id,purpose,
      style_key,style_name,style_source,ratio,model,provider,size,prompt,negative_prompt,
      ref_count,ref_ids,cleaned,removed_json,config_version,commit_hash
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, new Date().toISOString(),
      String(row.account_id || ''), String(row.project_id || ''), String(row.asset_id || ''),
      String(row.asset_type || ''), String(row.asset_name || ''), String(row.job_id || ''),
      String(row.purpose || 'asset'),
      String(row.style_key || ''), String(row.style_name || ''), String(row.style_source || ''),
      String(row.ratio || ''), String(row.model || ''), String(row.provider || ''),
      String(row.size || ''), String(row.prompt || ''), String(row.negative_prompt || ''),
      Number(row.ref_count) || 0, JSON.stringify(row.ref_ids || []),
      row.cleaned ? 1 : 0, JSON.stringify(row.removed || []),
      String(row.config_version || ''), commitHash()
    );
    return id;
  } catch (e) {
    if (log?.warnw) log.warnw('提示词审计写入失败', { error: e.message });
    return null;
  }
}

module.exports = { record, ensureTable, commitHash };