// 画布 DAG 存储层：所有读写强制带 account_id，越权一律当作不存在（404）。
const crypto = require('crypto');
const model = require('./model');

const SETTINGS_KEY = 'canvas_graph';
const DEFAULT_SETTINGS = {
  enabled: false,          // 总开关：默认关闭
  allowlist: [],           // 灰度账号白名单；为空且 enabled=true 表示全量
  media_execution: false,  // 图片/视频/音频节点是否真正调用模型（默认只做编排与校验）
  max_global_concurrency: 2,
  max_per_account: 1,
  run_timeout_ms: 600000,
  bootstrap_account: '',   // 首次配置开关的账号，之后只有它和环境变量里的管理员能继续改
};

function now() {
  return new Date().toISOString();
}

function newId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch (_) {
    return fallback;
  }
}

// ---------- 功能开关 ----------

function readSettings(db) {
  const row = db.prepare('SELECT value FROM global_settings WHERE key=?').get(SETTINGS_KEY);
  const saved = parseJson(row && row.value, {});
  return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
}

function writeSettings(db, patch, accountId) {
  const next = { ...readSettings(db), ...(patch || {}) };
  if (!next.bootstrap_account) next.bootstrap_account = String(accountId || '');
  if (!Array.isArray(next.allowlist)) next.allowlist = [];
  next.allowlist = next.allowlist.map((item) => String(item || '').trim()).filter(Boolean);
  next.max_global_concurrency = Math.min(8, Math.max(1, Number(next.max_global_concurrency) || 2));
  next.max_per_account = Math.min(4, Math.max(1, Number(next.max_per_account) || 1));
  next.run_timeout_ms = Math.min(1800000, Math.max(30000, Number(next.run_timeout_ms) || 600000));
  db.prepare(
    `INSERT INTO global_settings(key, value, updated_at) VALUES(?,?,?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`
  ).run(SETTINGS_KEY, JSON.stringify(next), now());
  return next;
}

/** 灰度判定：总开关关 = 全站不可用；开 + 白名单 = 仅白名单账号；开 + 空白名单 = 全量。 */
function accessFor(db, accountId) {
  const settings = readSettings(db);
  if (!settings.enabled) return { allowed: false, reason: '功能未开启', settings };
  if (settings.allowlist.length && !settings.allowlist.includes(String(accountId || ''))) {
    return { allowed: false, reason: '当前账号未在灰度名单内', settings };
  }
  return { allowed: true, reason: '', settings };
}

// ---------- 画布图 ----------

function mapGraph(row, withDocument = true) {
  if (!row) return null;
  const graph = {
    id: row.id,
    project_id: row.project_id,
    title: row.title,
    revision: row.revision,
    entity_locks: parseJson(row.entity_locks, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (withDocument) graph.document = parseJson(row.document, model.emptyDocument());
  return graph;
}

function listGraphs(db, accountId, options = {}) {
  const limit = Math.min(200, Math.max(1, Number(options.limit) || 50));
  const rows = options.projectId
    ? db.prepare('SELECT * FROM na_canvas_graphs WHERE account_id=? AND project_id=? ORDER BY updated_at DESC LIMIT ?').all(accountId, String(options.projectId), limit)
    : db.prepare('SELECT * FROM na_canvas_graphs WHERE account_id=? ORDER BY updated_at DESC LIMIT ?').all(accountId, limit);
  return rows.map((row) => {
    const graph = mapGraph(row);
    return { ...graph, summary: model.summarize(graph.document) };
  });
}

function getGraphRow(db, accountId, id) {
  return db.prepare('SELECT * FROM na_canvas_graphs WHERE id=? AND account_id=?').get(String(id || ''), accountId) || null;
}

function getGraph(db, accountId, id) {
  return mapGraph(getGraphRow(db, accountId, id));
}

function createGraph(db, accountId, input = {}) {
  const normalized = model.normalizeDocument(input.document || model.emptyDocument());
  if (!normalized.ok) return { ok: false, error: normalized.error };
  const id = newId('cg');
  const ts = now();
  db.prepare(
    `INSERT INTO na_canvas_graphs(id,account_id,project_id,title,document,entity_locks,revision,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?)`
  ).run(
    id,
    accountId,
    String(input.projectId || input.project_id || ''),
    String(input.title || '未命名画布图').slice(0, 80),
    JSON.stringify(normalized.document),
    JSON.stringify(input.entityLocks && typeof input.entityLocks === 'object' ? input.entityLocks : {}),
    1,
    ts,
    ts
  );
  return { ok: true, graph: getGraph(db, accountId, id) };
}

function saveGraph(db, accountId, id, expectedRevision, patch = {}) {
  const row = getGraphRow(db, accountId, id);
  if (!row) return { ok: false, notFound: true, error: '画布图不存在' };
  if (expectedRevision != null && Number(expectedRevision) !== row.revision) {
    return { ok: false, conflict: true, error: '画布图已被更新', revision: row.revision };
  }
  const sets = [];
  const params = [];
  if (patch.document !== undefined) {
    const normalized = model.normalizeDocument(patch.document);
    if (!normalized.ok) return { ok: false, error: normalized.error };
    sets.push('document=?');
    params.push(JSON.stringify(normalized.document));
  }
  if (patch.entityLocks !== undefined) {
    sets.push('entity_locks=?');
    params.push(JSON.stringify(patch.entityLocks && typeof patch.entityLocks === 'object' ? patch.entityLocks : {}));
  }
  if (patch.title !== undefined) {
    sets.push('title=?');
    params.push(String(patch.title || '').slice(0, 80));
  }
  if (patch.projectId !== undefined) {
    sets.push('project_id=?');
    params.push(String(patch.projectId || ''));
  }
  if (!sets.length) return { ok: true, graph: mapGraph(row) };
  sets.push('revision = revision + 1', 'updated_at=?');
  params.push(now(), String(id), accountId, row.revision);
  const result = db.prepare(
    `UPDATE na_canvas_graphs SET ${sets.join(', ')} WHERE id=? AND account_id=? AND revision=?`
  ).run(...params);
  if (result.changes === 0) return { ok: false, conflict: true, error: '画布图已被更新' };
  return { ok: true, graph: getGraph(db, accountId, id) };
}

function deleteGraph(db, accountId, id) {
  const row = getGraphRow(db, accountId, id);
  if (!row) return { ok: false, notFound: true, error: '画布图不存在' };
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM na_canvas_takes WHERE graph_id=? AND account_id=?').run(String(id), accountId);
    db.prepare('DELETE FROM na_template_instances WHERE graph_id=? AND account_id=?').run(String(id), accountId);
    db.prepare('DELETE FROM na_canvas_run_nodes WHERE run_id IN (SELECT id FROM na_canvas_runs WHERE graph_id=? AND account_id=?)').run(String(id), accountId);
    db.prepare('DELETE FROM na_canvas_runs WHERE graph_id=? AND account_id=?').run(String(id), accountId);
    db.prepare('DELETE FROM na_canvas_graphs WHERE id=? AND account_id=?').run(String(id), accountId);
  });
  tx();
  return { ok: true };
}

// ---------- 运行记录 ----------

function createRun(db, accountId, { graphId, projectId, scope, options }) {
  const id = newId('run');
  const ts = now();
  db.prepare(
    `INSERT INTO na_canvas_runs(id,account_id,graph_id,project_id,status,scope,options,summary,error,created_at,updated_at,finished_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(id, accountId, graphId, String(projectId || ''), 'queued', JSON.stringify(scope || {}), JSON.stringify(options || {}), '', '', ts, ts, '');
  return id;
}

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    graph_id: row.graph_id,
    project_id: row.project_id,
    status: row.status,
    scope: parseJson(row.scope, {}),
    options: parseJson(row.options, {}),
    summary: row.summary,
    error: row.error,
    created_at: row.created_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
  };
}

function getRun(db, accountId, id) {
  const row = db.prepare('SELECT * FROM na_canvas_runs WHERE id=? AND account_id=?').get(String(id || ''), accountId);
  if (!row) return null;
  const run = mapRun(row);
  run.nodes = db.prepare('SELECT * FROM na_canvas_run_nodes WHERE run_id=? ORDER BY level ASC, node_id ASC').all(row.id).map((item) => ({
    node_id: item.node_id,
    node_type: item.node_type,
    level: item.level,
    status: item.status,
    job_ref: item.job_ref,
    error: item.error,
    started_at: item.started_at,
    finished_at: item.finished_at,
  }));
  return run;
}

function listRuns(db, accountId, graphId, limit = 20) {
  const rows = db.prepare('SELECT * FROM na_canvas_runs WHERE account_id=? AND graph_id=? ORDER BY created_at DESC LIMIT ?')
    .all(accountId, String(graphId || ''), Math.min(100, Math.max(1, Number(limit) || 20)));
  return rows.map(mapRun);
}

function updateRun(db, runId, patch = {}) {
  const sets = [];
  const params = [];
  for (const key of ['status', 'summary', 'error', 'finished_at']) {
    if (patch[key] !== undefined) {
      sets.push(`${key}=?`);
      params.push(String(patch[key]));
    }
  }
  if (!sets.length) return;
  sets.push('updated_at=?');
  params.push(now(), runId);
  db.prepare(`UPDATE na_canvas_runs SET ${sets.join(', ')} WHERE id=?`).run(...params);
}

function insertRunNodes(db, runId, plan) {
  const stmt = db.prepare(
    'INSERT OR REPLACE INTO na_canvas_run_nodes(run_id,node_id,node_type,level,status,job_ref,error,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?,?)'
  );
  const tx = db.transaction(() => {
    for (const item of plan) {
      stmt.run(runId, item.nodeId, item.type, item.level, 'queued', '', '', '', '');
    }
  });
  tx();
}

function updateRunNode(db, runId, nodeId, patch = {}) {
  const sets = [];
  const params = [];
  for (const key of ['status', 'job_ref', 'error', 'started_at', 'finished_at']) {
    if (patch[key] !== undefined) {
      sets.push(`${key}=?`);
      params.push(String(patch[key]));
    }
  }
  if (!sets.length) return;
  params.push(runId, nodeId);
  db.prepare(`UPDATE na_canvas_run_nodes SET ${sets.join(', ')} WHERE run_id=? AND node_id=?`).run(...params);
}

function countActiveRuns(db, accountId) {
  const row = db.prepare("SELECT count(*) c FROM na_canvas_runs WHERE account_id=? AND status IN ('queued','running','cancelling')").get(accountId);
  return Number(row && row.c) || 0;
}

function countActiveRunsGlobal(db) {
  const row = db.prepare("SELECT count(*) c FROM na_canvas_runs WHERE status IN ('queued','running','cancelling')").get();
  return Number(row && row.c) || 0;
}

function isCancelled(db, runId) {
  const row = db.prepare('SELECT status FROM na_canvas_runs WHERE id=?').get(String(runId || ''));
  return !row || row.status === 'cancelled' || row.status === 'cancelling';
}

// ---------- 多版本 take ----------

function insertTake(db, accountId, { graphId, nodeId, runId, kind, url, localPath, meta }) {
  const id = newId('take');
  db.prepare(
    'INSERT INTO na_canvas_takes(id,account_id,graph_id,node_id,run_id,kind,url,local_path,meta,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
  ).run(id, accountId, graphId, nodeId, String(runId || ''), String(kind || ''), String(url || ''), String(localPath || ''), JSON.stringify(meta || {}), now());
  return id;
}

function listTakes(db, accountId, graphId, nodeId) {
  const rows = nodeId
    ? db.prepare('SELECT * FROM na_canvas_takes WHERE account_id=? AND graph_id=? AND node_id=? ORDER BY created_at DESC').all(accountId, graphId, nodeId)
    : db.prepare('SELECT * FROM na_canvas_takes WHERE account_id=? AND graph_id=? ORDER BY created_at DESC').all(accountId, graphId);
  return rows.map((row) => ({
    id: row.id,
    node_id: row.node_id,
    run_id: row.run_id,
    kind: row.kind,
    url: row.url,
    local_path: row.local_path,
    meta: parseJson(row.meta, {}),
    created_at: row.created_at,
  }));
}

// ---------- MCP 令牌 ----------

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function createToken(db, accountId, name) {
  const raw = 'nsg_' + crypto.randomBytes(24).toString('hex');
  const id = newId('tok');
  db.prepare(
    'INSERT INTO na_api_tokens(id,account_id,name,token_hash,prefix,scopes,last_used_at,created_at,revoked_at) VALUES(?,?,?,?,?,?,?,?,?)'
  ).run(id, accountId, String(name || 'MCP 令牌').slice(0, 40), hashToken(raw), raw.slice(0, 8), 'canvas', '', now(), '');
  return { id, token: raw, prefix: raw.slice(0, 8) };
}

function listTokens(db, accountId) {
  return db.prepare('SELECT id,name,prefix,scopes,last_used_at,created_at,revoked_at FROM na_api_tokens WHERE account_id=? ORDER BY created_at DESC')
    .all(accountId)
    .map((row) => ({ ...row, revoked: Boolean(row.revoked_at) }));
}

function revokeToken(db, accountId, id) {
  const result = db.prepare('UPDATE na_api_tokens SET revoked_at=? WHERE id=? AND account_id=? AND revoked_at=?')
    .run(now(), String(id || ''), accountId, '');
  return result.changes > 0;
}

function accountForToken(db, token) {
  const value = String(token || '').trim();
  if (!value) return null;
  const row = db.prepare('SELECT * FROM na_api_tokens WHERE token_hash=? AND revoked_at=?').get(hashToken(value), '');
  if (!row) return null;
  db.prepare('UPDATE na_api_tokens SET last_used_at=? WHERE id=?').run(now(), row.id);
  return { accountId: row.account_id, tokenId: row.id, scopes: row.scopes };
}

// ---------- 3D 白盒预演场景 ----------

const DEFAULT_PREVIZ_SETS = [
  {
    id: 'stage-room',
    name: '室内排练场',
    spec: {
      floor: { width: 12, depth: 12, color: '#2a3340' },
      boxes: [
        { id: 'wall-n', position: [0, 1.5, -6], size: [12, 3, 0.2], color: '#3d4a5c' },
        { id: 'wall-w', position: [-6, 1.5, 0], size: [0.2, 3, 12], color: '#3d4a5c' },
        { id: 'pillar', position: [-2.5, 1.5, -1], size: [0.8, 3, 0.8], color: '#55627a' },
        { id: 'table', position: [2.5, 0.4, 1.5], size: [2.4, 0.8, 1.2], color: '#6b5b45' }
      ],
      figures: [
        { id: 'A', position: [-3, 0.9, 2] },
        { id: 'B', position: [3, 0.9, 2] }
      ]
    }
  },
  {
    id: 'street-night',
    name: '夜街机位',
    spec: {
      floor: { width: 20, depth: 20, color: '#161a20' },
      boxes: [
        { id: 'lamp-post', position: [-4, 3, -2], size: [0.3, 6, 0.3], color: '#8a8f99' },
        { id: 'lamp-head', position: [-4, 6, -2], size: [1.2, 0.3, 0.6], color: '#c9a24d' },
        { id: 'shopfront', position: [5, 2, -6], size: [6, 4, 0.3], color: '#33414f' }
      ],
      figures: [{ id: 'A', position: [0, 0.9, 0] }]
    }
  },
  {
    id: 'corridor',
    name: '走廊对峙',
    spec: {
      floor: { width: 4, depth: 24, color: '#20242b' },
      boxes: [
        { id: 'wall-l', position: [-2, 1.6, 0], size: [0.2, 3.2, 24], color: '#39424f' },
        { id: 'wall-r', position: [2, 1.6, 0], size: [0.2, 3.2, 24], color: '#39424f' },
        { id: 'door', position: [2, 1.2, -8], size: [0.1, 2.4, 1.2], color: '#4d5b6b' }
      ],
      figures: [
        { id: 'A', position: [-0.6, 0.9, 3] },
        { id: 'B', position: [0.6, 0.9, -6] }
      ]
    }
  }
];

function listPrevizSets(db, accountId) {
  const rows = db.prepare('SELECT * FROM na_previz_sets WHERE account_id=? ORDER BY updated_at DESC').all(accountId);
  const custom = rows.map((row) => ({ id: row.id, name: row.name, spec: parseJson(row.spec, {}), custom: true }));
  return DEFAULT_PREVIZ_SETS.map((item) => ({ ...item, custom: false })).concat(custom);
}

function savePrevizSet(db, accountId, { id, name, spec }) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { ok: false, error: '场景数据必须是对象' };
  const raw = JSON.stringify(spec);
  if (raw.length > 64 * 1024) return { ok: false, error: '场景数据不能超过 64KB' };
  const setId = id || newId('pv');
  const ts = now();
  const existing = db.prepare('SELECT id FROM na_previz_sets WHERE id=? AND account_id=?').get(setId, accountId);
  if (existing) {
    db.prepare('UPDATE na_previz_sets SET name=?, spec=?, updated_at=? WHERE id=? AND account_id=?')
      .run(String(name || '').slice(0, 60), raw, ts, setId, accountId);
  } else {
    db.prepare('INSERT INTO na_previz_sets(id,account_id,name,spec,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(setId, accountId, String(name || '自定义场景').slice(0, 60), raw, ts, ts);
  }
  return { ok: true, set: { id: setId, name: String(name || '').slice(0, 60), spec } };
}

function deletePrevizSet(db, accountId, id) {
  const result = db.prepare('DELETE FROM na_previz_sets WHERE id=? AND account_id=?').run(String(id || ''), accountId);
  return result.changes > 0;
}

// ---------- 模板实例 ----------

function recordInstance(db, accountId, { templateId, version, graphId, projectId }) {
  const id = newId('tpl');
  db.prepare('INSERT INTO na_template_instances(id,account_id,template_id,template_version,graph_id,project_id,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, accountId, templateId, String(version || ''), graphId, String(projectId || ''), now());
  return id;
}

module.exports = {
  SETTINGS_KEY,
  DEFAULT_SETTINGS,
  DEFAULT_PREVIZ_SETS,
  readSettings,
  writeSettings,
  accessFor,
  listGraphs,
  getGraph,
  getGraphRow,
  createGraph,
  saveGraph,
  deleteGraph,
  createRun,
  getRun,
  listRuns,
  updateRun,
  insertRunNodes,
  updateRunNode,
  countActiveRuns,
  countActiveRunsGlobal,
  isCancelled,
  insertTake,
  listTakes,
  createToken,
  listTokens,
  revokeToken,
  accountForToken,
  listPrevizSets,
  savePrevizSet,
  deletePrevizSet,
  recordInstance,
  parseJson,
};
