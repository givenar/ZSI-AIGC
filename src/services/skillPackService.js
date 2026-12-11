'use strict';
/**
 * 专业方法包（Skill Pack）加载器
 *
 * 设计目标：
 * 1. 模块化：第三方 skill 只按环节切片注入（script / storyboard / asset），不整包塞提示词。
 * 2. 可开关：每个环节独立启用/停用，配置落库 na_skill_pack_config，后台可改。
 * 3. 可回滚：停用即回到接入前提示词；片段文件与代码分离，删目录也不会影响主链路。
 * 4. 体量可控：每个模块有 token 预算，超出按段落边界裁剪并记录日志，绝不截断剧本正文。
 * 5. 内容保护：片段只在服务端拼接，不通过任何接口返回原文（后台只返回统计与开关状态）。
 */
const fs = require('fs');
const path = require('path');

const PACK_DIR = path.join(__dirname, '..', 'skillpacks', 'manju-laoli-v8.2.0');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'manifest.json'), 'utf8'));

const PRIORITY_HEADER = [
  '【专业方法包 · 漫剧老李 V8.2.0（参考）】',
  '优先级：剧本/小说原文 > 项目设定（画幅、故事背景、画面风格、站位方式） > 本提示词已有的硬性规则 > 以下方法与检查清单。',
  '以下内容只用于提升专业度与判定标准：不得新增原文没有的人物、场景、道具、动作与台词，不得改变时代、地域与既有事实；与上文硬性规则或项目设定冲突时，一律以上文为准。',
  '',
  '',
].join('\n');

const bodyCache = new Map();
const stateCache = { db: null, ts: 0, map: new Map() };
const STATE_TTL_MS = 30000;

function ensureTable(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS na_skill_pack_config (
    skey TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    version TEXT,
    updated_at TEXT
  )`).run();
}

/** 精确估算 token：CJK 约 1.05 token/字，其余约 3.6 字符/token（与 skill 内 slice_context 同口径） */
function estimateTokens(text) {
  const s = String(text || '');
  let cjk = 0;
  for (const ch of s) if (/[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/.test(ch)) cjk += 1;
  const rest = Math.max(0, s.length - cjk);
  return Math.round(cjk * 1.05 + rest / 3.6);
}

function loadModuleBody(key) {
  if (bodyCache.has(key)) return bodyCache.get(key);
  const meta = MANIFEST.modules[key];
  if (!meta) return '';
  let raw = '';
  try {
    raw = fs.readFileSync(path.join(PACK_DIR, meta.file), 'utf8').trim();
  } catch (_) {
    raw = '';
  }
  const budget = Number(meta.token_budget) || 1200;
  // token 预算 → 字符上限（留 10% 余量给中文标点），超出时按段落边界裁剪
  const maxChars = Math.floor((budget * 1.1) / 1.05);
  if (raw.length > maxChars) {
    const cut = raw.lastIndexOf('\n', maxChars);
    raw = raw.slice(0, cut > maxChars * 0.6 ? cut : maxChars).trimEnd() + '\n（方法包内容按预算裁剪）';
  }
  bodyCache.set(key, raw);
  return raw;
}

function readState(db) {
  const now = Date.now();
  if (stateCache.db === db && now - stateCache.ts < STATE_TTL_MS) return stateCache.map;
  const map = new Map();
  try {
    ensureTable(db);
    for (const row of db.prepare('SELECT skey, enabled, version FROM na_skill_pack_config').all()) {
      map.set(String(row.skey), { enabled: Number(row.enabled) === 1, version: row.version || '' });
    }
  } catch (_) { /* 读配置失败按默认值处理，不影响主链路 */ }
  stateCache.db = db;
  stateCache.ts = now;
  stateCache.map = map;
  return map;
}

function invalidate() {
  stateCache.ts = 0;
  stateCache.db = null;
}

function isEnabled(db, key) {
  const meta = MANIFEST.modules[key];
  if (!meta) return false;
  const row = readState(db).get(key);
  if (!row) return meta.default_enabled !== false;
  return row.enabled;
}

const FORMAT_FOOTER = '【格式提醒】以上方法只用于内部判断与描写质量，不要输出方法说明、自检清单或任何额外字段；输出格式、字段名、数量与「只输出 JSON」等要求，严格按上文执行。';

/**
 * 把方法包注入到提示词末尾。未启用 / 片段缺失时原样返回，保证可回滚。
 */
function apply(db, key, prompt) {
  try {
    if (!prompt || !isEnabled(db, key)) return prompt;
    const body = loadModuleBody(key);
    if (!body) return prompt;
    return `${prompt}\n\n${PRIORITY_HEADER}${body}\n\n${FORMAT_FOOTER}`;
  } catch (_) {
    return prompt;
  }
}

function listModules(db) {
  return Object.entries(MANIFEST.modules).map(([key, meta]) => {
    const body = loadModuleBody(key);
    const row = readState(db).get(key);
    return {
      key,
      title: meta.title,
      enabled: row ? row.enabled : meta.default_enabled !== false,
      default_enabled: meta.default_enabled !== false,
      version: MANIFEST.version,
      source_files: MANIFEST.source_docs[key] || [],
      chars: body.length,
      est_tokens: estimateTokens(body),
      token_budget: meta.token_budget,
    };
  });
}

function setEnabled(db, key, enabled) {
  if (!MANIFEST.modules[key]) throw new Error('未知的方法包模块');
  ensureTable(db);
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO na_skill_pack_config (skey, enabled, version, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(skey) DO UPDATE SET enabled=excluded.enabled, version=excluded.version, updated_at=excluded.updated_at`)
    .run(key, enabled ? 1 : 0, MANIFEST.version, now);
  invalidate();
  return listModules(db).find((m) => m.key === key);
}

function packMeta() {
  return {
    pack: MANIFEST.pack,
    version: MANIFEST.version,
    vendor: MANIFEST.vendor,
    license: MANIFEST.license,
    integrated_at: MANIFEST.integrated_at,
  };
}

module.exports = { apply, isEnabled, listModules, setEnabled, packMeta, estimateTokens };