// 画布 DAG / 模板库 / MCP 工具集 / 3D 白盒预演 —— HTTP 接入层（挂在 /api 下）
// 全部接口默认关闭（global_settings.canvas_graph.enabled），按 account_id 做数据隔离。
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

const response = require('../response');
const requestContext = require('../services/requestContext');
const store = require('../services/canvasGraph/store');
const model = require('../services/canvasGraph/model');
const opsLib = require('../services/canvasGraph/ops');
const templates = require('../services/canvasGraph/templates');
const runner = require('../services/canvasGraph/runner');
const { createMediaExecutors } = require('../services/canvasGraph/mediaExecutors');
const { createMcp } = require('../services/canvasGraph/mcp');

const SNAPSHOT_MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_SNAPSHOT = new Set(['image/png', 'image/jpeg']);

function adminAccounts() {
  return String(process.env.NA_CANVAS_ADMIN_ACCOUNTS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function safeSegment(value) {
  return String(value || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'unknown';
}

function createCanvasGraphRouter({ config, db, log, uploadDir }) {
  const router = express.Router();
  const aiClient = require('../services/aiClient');
  // 媒体节点执行器：复用 naApi 同一套生图/视频能力与积分账本
  const executors = createMediaExecutors({ db, log });
  const mcp = createMcp({ db, log, aiClient, executors });
  const storageRoot = uploadDir || path.join(process.cwd(), 'data', 'uploads');
  const snapshotUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: SNAPSHOT_MAX_BYTES } });

  // 轻量限流：同一账号每 60 秒最多 120 次写操作，防止脚本刷图
  const hitWindow = new Map();
  function throttle(accountId, key, limit = 120) {
    const now = Date.now();
    const bucketKey = `${accountId}:${key}`;
    const list = (hitWindow.get(bucketKey) || []).filter((ts) => now - ts < 60000);
    if (list.length >= limit) return false;
    list.push(now);
    hitWindow.set(bucketKey, list);
    return true;
  }

  // multipart 请求（multer 读流）会丢失 AsyncLocalStorage 上下文，
  // 所以这里优先用挂在 req 上的用户，再退回请求级上下文与 Cookie 解析。
  function accountOf(req) {
    const fromReqUser = req.siteUser && req.siteUser.account_id ? String(req.siteUser.account_id) : '';
    if (fromReqUser) return fromReqUser;
    const fromCtx = requestContext.currentAccountId();
    if (fromCtx) return fromCtx;
    if (req.accountId) return String(req.accountId);
    try {
      const siteAuth = require('./siteAuth');
      const user = siteAuth.userFromRequest ? siteAuth.userFromRequest(req, db) : null;
      return user && user.account_id ? String(user.account_id) : '';
    } catch (_) {
      return '';
    }
  }

  /** 统一鉴权 + 开关判定；返回 null 表示已写响应。 */
  function guard(req, res, options = {}) {
    const accountId = accountOf(req);
    if (!accountId) {
      response.error(res, 401, 'UNAUTHORIZED', '请先登录');
      return null;
    }
    if (options.skipGate) return accountId;
    const access = store.accessFor(db, accountId);
    if (!access.allowed) {
      response.error(res, 403, 'FEATURE_DISABLED', access.reason, { enabled: false });
      return null;
    }
    return accountId;
  }

  // ---------------- 画布图 ----------------

  router.get('/canvas-graphs', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    try {
      response.success(res, { graphs: store.listGraphs(db, accountId, { projectId: req.query.project_id, limit: req.query.limit }) });
    } catch (err) {
      log.error('[canvas-graph] 列表失败', { error: err.message });
      response.internalError(res, '获取画布图失败');
    }
  });

  router.post('/canvas-graphs', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    try {
      const body = req.body || {};
      if (body.template_id) {
        const template = templates.getTemplate(body.template_id);
        if (!template) return response.notFound(res, '模板不存在');
        const created = store.createGraph(db, accountId, {
          title: body.title || template.name,
          projectId: body.project_id || body.projectId || '',
          document: { nodes: template.nodes, edges: template.edges },
          entityLocks: template.entity_locks || {},
        });
        if (!created.ok) return response.badRequest(res, created.error);
        store.recordInstance(db, accountId, {
          templateId: template.id,
          version: template.version,
          graphId: created.graph.id,
          projectId: body.project_id || body.projectId || '',
        });
        return response.created(res, { graph: created.graph, template_id: template.id });
      }
      const created = store.createGraph(db, accountId, {
        title: body.title,
        projectId: body.project_id || body.projectId,
        document: body.document || model.emptyDocument(),
        entityLocks: body.entity_locks,
      });
      if (!created.ok) return response.badRequest(res, created.error);
      response.created(res, { graph: created.graph });
    } catch (err) {
      log.error('[canvas-graph] 创建失败', { error: err.message });
      response.internalError(res, '创建画布图失败');
    }
  });

  router.get('/canvas-graphs/:id', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const graph = store.getGraph(db, accountId, req.params.id);
    if (!graph) return response.notFound(res, '画布图不存在');
    response.success(res, { graph });
  });

  router.patch('/canvas-graphs/:id', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    try {
      const body = req.body || {};
      const saved = store.saveGraph(db, accountId, req.params.id, body.revision, {
        document: body.document,
        entityLocks: body.entity_locks,
        title: body.title,
        projectId: body.project_id,
      });
      if (!saved.ok) {
        return saved.notFound ? response.notFound(res, saved.error) : response.badRequest(res, saved.error);
      }
      response.success(res, { graph: saved.graph });
    } catch (err) {
      log.error('[canvas-graph] 保存失败', { error: err.message });
      response.internalError(res, '保存画布图失败');
    }
  });

  router.delete('/canvas-graphs/:id', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const removed = store.deleteGraph(db, accountId, req.params.id);
    if (!removed.ok) return response.notFound(res, removed.error);
    response.success(res, { deleted: true });
  });

  router.post('/canvas-graphs/:id/ops', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    if (!throttle(accountId, 'ops')) return response.error(res, 429, 'RATE_LIMITED', '操作过于频繁，请稍后再试');
    try {
      const graph = store.getGraph(db, accountId, req.params.id);
      if (!graph) return response.notFound(res, '画布图不存在');
      const body = req.body || {};
      if (body.revision != null && Number(body.revision) !== graph.revision) {
        return response.badRequest(res, `revision 不匹配（当前 ${graph.revision}）`);
      }
      const applied = opsLib.applyOps(graph.document, body.ops);
      if (!applied.ok) return response.badRequest(res, applied.error);
      const saved = store.saveGraph(db, accountId, graph.id, graph.revision, { document: applied.document });
      if (!saved.ok) return response.badRequest(res, saved.error);
      response.success(res, { graph: saved.graph, touched: applied.touched });
    } catch (err) {
      log.error('[canvas-graph] 批量操作失败', { error: err.message });
      response.internalError(res, '画布操作失败');
    }
  });

  router.post('/canvas-graphs/:id/run', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    if (!throttle(accountId, 'run', 30)) return response.error(res, 429, 'RATE_LIMITED', '运行过于频繁，请稍后再试');
    try {
      const graph = store.getGraph(db, accountId, req.params.id);
      if (!graph) return response.notFound(res, '画布图不存在');
      const body = req.body || {};
      const scope = body.all === true ? { all: true } : { nodeIds: Array.isArray(body.node_ids) ? body.node_ids : [] };
      const started = runner.startRun({
        db, log, aiClient, accountId, graph, scope, executors,
        options: { dry_run: body.dry_run === true },
      });
      if (!started.ok) return response.badRequest(res, started.error);
      response.success(res, started);
    } catch (err) {
      log.error('[canvas-graph] 启动运行失败', { error: err.message });
      response.internalError(res, '启动运行失败');
    }
  });

  router.get('/canvas-graphs/:id/runs', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const graph = store.getGraph(db, accountId, req.params.id);
    if (!graph) return response.notFound(res, '画布图不存在');
    response.success(res, { runs: store.listRuns(db, accountId, graph.id, req.query.limit) });
  });

  router.get('/canvas-graphs/:id/takes', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const graph = store.getGraph(db, accountId, req.params.id);
    if (!graph) return response.notFound(res, '画布图不存在');
    response.success(res, { takes: store.listTakes(db, accountId, graph.id, req.query.node_id) });
  });

  router.get('/canvas-runs/:runId', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const run = store.getRun(db, accountId, req.params.runId);
    if (!run) return response.notFound(res, '运行记录不存在');
    response.success(res, { run });
  });

  router.post('/canvas-runs/:runId/cancel', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const run = store.getRun(db, accountId, req.params.runId);
    if (!run) return response.notFound(res, '运行记录不存在');
    if (['succeeded', 'failed', 'cancelled'].includes(run.status)) {
      return response.success(res, { run, note: '运行已结束' });
    }
    store.updateRun(db, run.id, { status: 'cancelling' });
    response.success(res, { run: store.getRun(db, accountId, run.id) });
  });

  // ---------------- 模板 ----------------

  router.get('/canvas-templates', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    response.success(res, { templates: templates.listTemplates() });
  });

  router.post('/canvas-templates/:templateId/instantiate', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const template = templates.getTemplate(req.params.templateId);
    if (!template) return response.notFound(res, '模板不存在');
    const body = req.body || {};
    const created = store.createGraph(db, accountId, {
      title: body.title || template.name,
      projectId: body.project_id || body.projectId || '',
      document: { nodes: template.nodes, edges: template.edges },
      entityLocks: template.entity_locks || {},
    });
    if (!created.ok) return response.badRequest(res, created.error);
    store.recordInstance(db, accountId, {
      templateId: template.id,
      version: template.version,
      graphId: created.graph.id,
      projectId: body.project_id || body.projectId || '',
    });
    response.created(res, { graph: created.graph, template_id: template.id });
  });

  // ---------------- 开关 ----------------

  router.get('/canvas-graph/settings', (req, res) => {
    const accountId = accountOf(req);
    if (!accountId) return response.error(res, 401, 'UNAUTHORIZED', '请先登录');
    const settings = store.readSettings(db);
    const access = store.accessFor(db, accountId);
    const canWrite = adminAccounts().includes(accountId) || String(settings.bootstrap_account || '') === accountId;
    response.success(res, {
      settings,
      access: { allowed: access.allowed, reason: access.reason },
      can_write: canWrite,
    });
  });

  router.put('/canvas-graph/settings', (req, res) => {
    const accountId = accountOf(req);
    if (!accountId) return response.error(res, 401, 'UNAUTHORIZED', '请先登录');
    const admins = adminAccounts();
    const current = store.readSettings(db);
    const bootstrapAccount = String(current.bootstrap_account || '');
    // 允许三类账号改开关：环境变量管理员 / 首次引导账号（首个写入者）/ 尚无任何配置时的首次写入
    const isBootstrap = bootstrapAccount === accountId;
    const firstWrite = !bootstrapAccount && admins.length === 0;
    if (!admins.includes(accountId) && !isBootstrap && !firstWrite) {
      return response.forbidden(res, '只有管理员账号可以修改开关（NA_CANVAS_ADMIN_ACCOUNTS 或首次配置账号）');
    }
    const body = req.body || {};
    const next = store.writeSettings(db, {
      enabled: body.enabled,
      allowlist: body.allowlist,
      media_execution: body.media_execution,
      max_global_concurrency: body.max_global_concurrency,
      max_per_account: body.max_per_account,
      pricing: body.pricing,
    }, accountId);
    log.warn('[canvas-graph] 开关变更', { by: accountId, enabled: next.enabled, allowlist: next.allowlist.length });
    response.success(res, { settings: next });
  });

  // ---------------- MCP 令牌 ----------------

  router.get('/mcp-tokens', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    response.success(res, { tokens: store.listTokens(db, accountId) });
  });

  router.post('/mcp-tokens', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    if (!throttle(accountId, 'token', 10)) return response.error(res, 429, 'RATE_LIMITED', '创建令牌过于频繁');
    const created = store.createToken(db, accountId, (req.body && req.body.name) || 'MCP 令牌');
    response.created(res, { token: created.token, id: created.id, prefix: created.prefix, note: '令牌只显示这一次，请立即保存' });
  });

  router.delete('/mcp-tokens/:id', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const ok = store.revokeToken(db, accountId, req.params.id);
    if (!ok) return response.notFound(res, '令牌不存在或已撤销');
    response.success(res, { revoked: true });
  });

  // ---------------- MCP JSON-RPC ----------------

  function mcpAccount(req) {
    const header = String(req.headers.authorization || '');
    const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    if (bearer) {
      const hit = store.accountForToken(db, bearer);
      if (!hit) return null;
      return hit.accountId;
    }
    return accountOf(req) || null;
  }

  router.get('/mcp', (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json({
      jsonrpc: '2.0',
      result: { serverInfo: { name: 'northaigc-canvas', version: '1.0.0' }, transport: 'http-jsonrpc', note: '请使用 POST + JSON-RPC 2.0，Authorization: Bearer <MCP 令牌>' },
    });
  });

  router.post('/mcp', express.json({ limit: '1mb' }), async (req, res) => {
    const accountId = mcpAccount(req);
    if (!accountId) return response.error(res, 401, 'UNAUTHORIZED', '缺少或无效的 MCP 令牌');
    const access = store.accessFor(db, accountId);
    if (!access.allowed) return response.error(res, 403, 'FEATURE_DISABLED', access.reason);
    if (!throttle(accountId, 'mcp', 240)) return response.error(res, 429, 'RATE_LIMITED', '调用过于频繁');
    try {
      const payload = req.body;
      const reply = Array.isArray(payload)
        ? (await Promise.all(payload.map((item) => mcp.handleRpc(item, accountId)))).filter(Boolean)
        : await mcp.handleRpc(payload, accountId);
      if (reply == null) return res.status(202).end();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('MCP-Session-Id', crypto.createHash('sha256').update(accountId).digest('hex').slice(0, 16));
      res.json(reply);
    } catch (err) {
      log.error('[canvas-graph][mcp] 请求失败', { error: err.message });
      response.internalError(res, 'MCP 请求失败');
    }
  });

  // ---------------- 3D 白盒预演 ----------------

  router.get('/previz/sets', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    response.success(res, { sets: store.listPrevizSets(db, accountId) });
  });

  router.post('/previz/sets', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const body = req.body || {};
    const saved = store.savePrevizSet(db, accountId, { id: body.id, name: body.name, spec: body.spec });
    if (!saved.ok) return response.badRequest(res, saved.error);
    response.success(res, saved);
  });

  router.delete('/previz/sets/:id', (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    const ok = store.deletePrevizSet(db, accountId, req.params.id);
    if (!ok) return response.notFound(res, '场景不存在或为内置场景');
    response.success(res, { deleted: true });
  });

  // 浏览器端渲染的预演快照：只收图片，随机文件名，按账号隔离目录
  router.post('/previz/snapshots', snapshotUpload.single('file'), async (req, res) => {
    const accountId = guard(req, res);
    if (!accountId) return;
    try {
      const file = req.file;
      if (!file || !file.buffer) return response.badRequest(res, '缺少图片文件');
      if (!ALLOWED_SNAPSHOT.has(String(file.mimetype || ''))) return response.badRequest(res, '只支持 PNG / JPEG');
      if (file.size > SNAPSHOT_MAX_BYTES) return response.badRequest(res, '图片不能超过 8MB');
      const ext = String(file.mimetype) === 'image/png' ? '.png' : '.jpg';
      const name = `previz-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      const dir = path.join(storageRoot, 'previz', safeSegment(accountId));
      fs.mkdirSync(dir, { recursive: true });
      const absPath = path.join(dir, name);
      fs.writeFileSync(absPath, file.buffer);
      const url = `/static/previz/${safeSegment(accountId)}/${name}`;
      const graphId = String((req.body && req.body.graph_id) || '');
      if (graphId) {
        const graph = store.getGraph(db, accountId, graphId);
        if (graph) {
          store.insertTake(db, accountId, {
            graphId: graph.id,
            nodeId: String((req.body && req.body.node_id) || 'previz'),
            runId: '',
            kind: 'previz',
            url,
            localPath: path.relative(storageRoot, absPath).split(path.sep).join('/'),
            meta: { staged: true },
          });
        }
      }
      response.created(res, { url, name });
    } catch (err) {
      log.error('[canvas-graph][previz] 快照保存失败', { error: err.message });
      response.internalError(res, '保存预演快照失败');
    }
  });

  return router;
}

module.exports = { createCanvasGraphRouter };
