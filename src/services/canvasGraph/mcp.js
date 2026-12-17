// MCP 工具集（JSON-RPC 2.0 over HTTP，无状态）。
// 每个工具都强制落在令牌所属账号内：工具参数里的 graph_id / run_id 只要不属于该账号就返回 404。
const store = require('./store');
const model = require('./model');
const opsLib = require('./ops');
const templates = require('./templates');
const runner = require('./runner');

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'northaigc-canvas', version: '1.0.0' };

const TOOLS = [
  {
    name: 'canvas_graph_list',
    description: '列出当前账号的画布图（DAG）。可选按项目过滤。',
    inputSchema: {
      type: 'object',
      properties: { project_id: { type: 'string' }, limit: { type: 'number' } },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_graph_get',
    description: '读取一张画布图的完整节点与连线。',
    inputSchema: { type: 'object', properties: { graph_id: { type: 'string' } }, required: ['graph_id'], additionalProperties: false },
  },
  {
    name: 'canvas_graph_create',
    description: '新建画布图；可用 template_id 从内置模板实例化。',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, project_id: { type: 'string' }, template_id: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_graph_apply_ops',
    description: '批量修改画布图（add_node / update_node / connect / disconnect / move_node / delete_node），整批原子生效，需带 revision 防并发覆盖。',
    inputSchema: {
      type: 'object',
      properties: {
        graph_id: { type: 'string' },
        revision: { type: 'number' },
        ops: { type: 'array', items: { type: 'object' } },
      },
      required: ['graph_id', 'ops'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_graph_run',
    description: '按拓扑顺序批量执行画布图。必须显式给 node_ids，或 all=true；dry_run=true 只校验编排不调用模型。',
    inputSchema: {
      type: 'object',
      properties: {
        graph_id: { type: 'string' },
        node_ids: { type: 'array', items: { type: 'string' } },
        all: { type: 'boolean' },
        dry_run: { type: 'boolean' },
      },
      required: ['graph_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_run_get',
    description: '查询一次运行的节点级状态。',
    inputSchema: { type: 'object', properties: { run_id: { type: 'string' } }, required: ['run_id'], additionalProperties: false },
  },
  {
    name: 'canvas_run_cancel',
    description: '取消一次运行（已完成的节点保留，未开始的节点标记 cancelled）。',
    inputSchema: { type: 'object', properties: { run_id: { type: 'string' } }, required: ['run_id'], additionalProperties: false },
  },
  {
    name: 'canvas_takes_list',
    description: '列出某个节点（或整张图）的历史生成结果（多版本 take）。',
    inputSchema: {
      type: 'object',
      properties: { graph_id: { type: 'string' }, node_id: { type: 'string' } },
      required: ['graph_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'template_list',
    description: '列出内置画布模板。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'template_instantiate',
    description: '把模板实例化成一张新的画布图。',
    inputSchema: {
      type: 'object',
      properties: { template_id: { type: 'string' }, project_id: { type: 'string' }, title: { type: 'string' } },
      required: ['template_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'project_list',
    description: '列出当前账号的项目（只读，用于把画布图挂到项目上）。',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } }, additionalProperties: false },
  },
  {
    name: 'credit_balance',
    description: '查询当前账号积分余额（只读）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'previz_set_list',
    description: '列出 3D 白盒预演可用的场景（内置 + 自定义）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function notFound(message) {
  const err = new Error(message);
  err.code = 'NOT_FOUND';
  return err;
}

function badRequest(message) {
  const err = new Error(message);
  err.code = 'BAD_REQUEST';
  return err;
}

function createHandlers({ db, log, aiClient, executors }) {
  function requireGraph(accountId, graphId) {
    const graph = store.getGraph(db, accountId, graphId);
    if (!graph) throw notFound('画布图不存在');
    return graph;
  }

  function instantiateTemplate(accountId, templateId, { projectId, title } = {}) {
    const template = templates.getTemplate(templateId);
    if (!template) throw notFound('模板不存在');
    const created = store.createGraph(db, accountId, {
      title: title || template.name,
      projectId: projectId || '',
      document: { nodes: template.nodes, edges: template.edges },
      entityLocks: template.entity_locks || {},
    });
    if (!created.ok) throw badRequest(created.error);
    store.recordInstance(db, accountId, {
      templateId: template.id,
      version: template.version,
      graphId: created.graph.id,
      projectId: projectId || '',
    });
    return created.graph;
  }

  return {
    canvas_graph_list(args, accountId) {
      return { graphs: store.listGraphs(db, accountId, { projectId: args.project_id, limit: args.limit }) };
    },
    canvas_graph_get(args, accountId) {
      return { graph: requireGraph(accountId, args.graph_id) };
    },
    canvas_graph_create(args, accountId) {
      if (args.template_id) {
        const graph = instantiateTemplate(accountId, args.template_id, { projectId: args.project_id, title: args.title });
        return { graph };
      }
      const created = store.createGraph(db, accountId, { title: args.title, projectId: args.project_id, document: model.emptyDocument() });
      if (!created.ok) throw badRequest(created.error);
      return { graph: created.graph };
    },
    canvas_graph_apply_ops(args, accountId) {
      const graph = requireGraph(accountId, args.graph_id);
      if (args.revision != null && Number(args.revision) !== graph.revision) {
        throw badRequest(`revision 不匹配（当前 ${graph.revision}）`);
      }
      const applied = opsLib.applyOps(graph.document, args.ops);
      if (!applied.ok) throw badRequest(applied.error);
      const saved = store.saveGraph(db, accountId, graph.id, graph.revision, { document: applied.document });
      if (!saved.ok) throw badRequest(saved.error);
      return { graph: saved.graph, touched: applied.touched };
    },
    canvas_graph_run(args, accountId) {
      const graph = requireGraph(accountId, args.graph_id);
      const scope = args.all === true ? { all: true } : { nodeIds: Array.isArray(args.node_ids) ? args.node_ids : [] };
      const started = runner.startRun({
        db, log, aiClient, accountId, graph, scope,
        options: { dry_run: args.dry_run === true },
        executors,
      });
      if (!started.ok) throw badRequest(started.error);
      return { run_id: started.run_id, plan: started.plan, levels: started.levels, estimate: started.estimate };
    },
    canvas_run_get(args, accountId) {
      const run = store.getRun(db, accountId, args.run_id);
      if (!run) throw notFound('运行记录不存在');
      return { run };
    },
    canvas_run_cancel(args, accountId) {
      const run = store.getRun(db, accountId, args.run_id);
      if (!run) throw notFound('运行记录不存在');
      if (['succeeded', 'failed', 'cancelled'].includes(run.status)) {
        return { run, note: '运行已结束，无需取消' };
      }
      store.updateRun(db, run.id, { status: 'cancelling' });
      return { run: store.getRun(db, accountId, run.id) };
    },
    canvas_takes_list(args, accountId) {
      requireGraph(accountId, args.graph_id);
      return { takes: store.listTakes(db, accountId, args.graph_id, args.node_id) };
    },
    template_list() {
      return { templates: templates.listTemplates() };
    },
    template_instantiate(args, accountId) {
      const graph = instantiateTemplate(accountId, args.template_id, { projectId: args.project_id, title: args.title });
      return { graph };
    },
    project_list(args, accountId) {
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const rows = db.prepare('SELECT id,name,created_at,updated_at FROM na_projects WHERE account_id=? ORDER BY created_at ASC LIMIT ?')
        .all(accountId, limit);
      return { projects: rows };
    },
    credit_balance(_args, accountId) {
      const row = db.prepare('SELECT available_credits, updated_at FROM na_wallet WHERE account_id=?').get(accountId);
      return { account_id: accountId, available_credits: row ? Number(row.available_credits) : 0, updated_at: row ? row.updated_at : '' };
    },
    previz_set_list(_args, accountId) {
      return { sets: store.listPrevizSets(db, accountId) };
    },
  };
}

function createMcp({ db, log, aiClient, executors }) {
  const handlers = createHandlers({ db, log, aiClient, executors });

  function callTool(name, args, accountId) {
    const handler = handlers[name];
    if (typeof handler !== 'function') throw notFound(`工具不存在：${name}`);
    return handler(args && typeof args === 'object' ? args : {}, accountId);
  }

  async function handleRpc(body, accountId) {
    if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0') {
      return { jsonrpc: '2.0', id: body && body.id != null ? body.id : null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const id = body.id != null ? body.id : null;
    if (body.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
        },
      };
    }
    if (body.method === 'notifications/initialized') return null;
    if (body.method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (body.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    if (body.method === 'tools/call') {
      const name = body.params && body.params.name;
      const args = (body.params && body.params.arguments) || {};
      try {
        const result = callTool(name, args, accountId);
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(result) }], isError: false },
        };
      } catch (err) {
        log.warn('[canvas-graph][mcp] 工具执行失败', { tool: name, error: err.message });
        const code = err.code === 'NOT_FOUND' ? -32602 : -32603;
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }], isError: true, _meta: { code } },
        };
      }
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${body.method}` } };
  }

  return { handleRpc, tools: TOOLS };
}

module.exports = { createMcp, TOOLS, PROTOCOL_VERSION };
