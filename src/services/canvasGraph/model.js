// 画布 DAG 模型层：文档校验 / 拓扑排序 / 实体锁解析
// 复用 freeCanvas/document.js 的节点类型与连线规则，保证与既有画布一致。
const doc = require('../freeCanvas/document');

const TYPES = doc.TYPES;
const RELATIONS = new Set(['prompt_for', 'media_input_for', 'context_for', 'composition_input_for']);
// 可在一次 run 中真正执行的节点类型（其余类型只作为上下文/容器）
const EXECUTABLE = new Set(['text', 'image', 'video', 'audio']);
const MAX_NODES = 200;
const MAX_EDGES = 400;

function now() {
  return new Date().toISOString();
}

function emptyDocument() {
  return { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] };
}

function readPosition(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Number(value.x);
  const y = Number(value.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function readTextView(node) {
  const data = node.data || {};
  const keys = ['prompt', 'text', 'action', 'premise', 'title', 'name'];
  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * 校验并规整画布文档。只保留白名单字段，防止客户端塞入任意数据。
 * @returns {{ok:boolean, error?:string, document?:object}}
 */
function normalizeDocument(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '文档必须是对象' };
  }
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
  if (rawNodes.length > MAX_NODES) return { ok: false, error: `节点不能超过 ${MAX_NODES} 个` };
  if (rawEdges.length > MAX_EDGES) return { ok: false, error: `连线不能超过 ${MAX_EDGES} 条` };

  const nodes = [];
  const nodeIds = new Set();
  for (const input of rawNodes) {
    if (!input || typeof input !== 'object') return { ok: false, error: '节点必须是对象' };
    const id = typeof input.id === 'string' ? input.id.trim() : '';
    if (!id) return { ok: false, error: '节点缺少 id' };
    if (nodeIds.has(id)) return { ok: false, error: `节点 id 重复：${id}` };
    if (!TYPES.includes(input.type)) return { ok: false, error: `不认识的节点类型：${input.type}` };
    const data = input.data && typeof input.data === 'object' && !Array.isArray(input.data) ? input.data : {};
    const reason = doc.checkPatch(input.type, data);
    if (reason) return { ok: false, error: reason };
    nodeIds.add(id);
    nodes.push({
      id,
      type: input.type,
      position: readPosition(input.position),
      parent_id: typeof input.parent_id === 'string' ? input.parent_id : null,
      status: typeof input.status === 'string' ? input.status : 'idle',
      error: typeof input.error === 'string' ? input.error : null,
      lock: input.lock === true,
      data: { ...data },
    });
  }

  const edges = [];
  const edgeIds = new Set();
  for (const input of rawEdges) {
    if (!input || typeof input !== 'object') return { ok: false, error: '连线必须是对象' };
    const source = typeof input.source === 'string' ? input.source : '';
    const target = typeof input.target === 'string' ? input.target : '';
    if (!nodeIds.has(source) || !nodeIds.has(target)) return { ok: false, error: '连线两端不存在' };
    if (source === target) return { ok: false, error: '连线不能连自己' };
    if (!RELATIONS.has(input.relation)) return { ok: false, error: `不认识的连线关系：${input.relation}` };
    const id = typeof input.id === 'string' && input.id ? input.id : `edge_${edges.length + 1}`;
    if (edgeIds.has(id)) return { ok: false, error: `连线 id 重复：${id}` };
    edgeIds.add(id);
    edges.push({ id, source, target, relation: input.relation });
  }

  const graph = { viewport: emptyDocument().viewport, nodes, edges };
  const cycle = findCycle(graph);
  if (cycle) return { ok: false, error: `连线成环：${cycle.join(' → ')}` };
  return { ok: true, document: graph };
}

function findCycle(graph) {
  const color = new Map();
  const stack = [];
  const outgoing = new Map();
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source).push(edge.target);
  }
  function visit(id) {
    const state = color.get(id) || 0;
    if (state === 1) {
      const at = stack.indexOf(id);
      return stack.slice(at).concat(id);
    }
    if (state === 2) return null;
    color.set(id, 1);
    stack.push(id);
    for (const next of outgoing.get(id) || []) {
      const hit = visit(next);
      if (hit) return hit;
    }
    stack.pop();
    color.set(id, 2);
    return null;
  }
  for (const node of graph.nodes) {
    const hit = visit(node.id);
    if (hit) return hit;
  }
  return null;
}

function nodeMap(graph) {
  const map = new Map();
  for (const node of graph.nodes) map.set(node.id, node);
  return map;
}

function upstreamOf(graph) {
  const map = new Map();
  for (const edge of graph.edges) {
    if (!map.has(edge.target)) map.set(edge.target, []);
    map.get(edge.target).push(edge.source);
  }
  return map;
}

function downstreamOf(graph) {
  const map = new Map();
  for (const edge of graph.edges) {
    if (!map.has(edge.source)) map.set(edge.source, []);
    map.get(edge.source).push(edge.target);
  }
  return map;
}

/**
 * 规划一次运行：把请求的 nodeIds 展开为「上游闭包」并分层（同层可并发）。
 * scope: { all:true } 或 { nodeIds:[...] }
 */
function planRun(graph, scope) {
  const nodes = nodeMap(graph);
  const up = upstreamOf(graph);
  const requested = Array.isArray(scope && scope.nodeIds) ? scope.nodeIds : [];
  const all = Boolean(scope && scope.all === true);
  if (!all && requested.length === 0) {
    return { ok: false, error: '必须指定 nodeIds，或显式传 all=true' };
  }
  const include = new Set();
  const queue = all ? graph.nodes.map((node) => node.id) : requested.slice();
  while (queue.length) {
    const id = queue.shift();
    if (!nodes.has(id)) return { ok: false, error: `节点不存在：${id}` };
    if (include.has(id)) continue;
    include.add(id);
    for (const source of up.get(id) || []) queue.push(source);
  }

  const level = new Map();
  const visiting = new Set();
  function depth(id) {
    if (level.has(id)) return level.get(id);
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let max = -1;
    for (const source of up.get(id) || []) {
      max = Math.max(max, depth(source));
    }
    visiting.delete(id);
    const value = max + 1;
    level.set(id, value);
    return value;
  }
  for (const id of include) depth(id);

  const ordered = [];
  for (const id of include) {
    const node = nodes.get(id);
    ordered.push({ nodeId: id, type: node.type, level: level.get(id) || 0, executable: EXECUTABLE.has(node.type) });
  }
  ordered.sort((a, b) => a.level - b.level || String(a.nodeId).localeCompare(String(b.nodeId)));
  return { ok: true, plan: ordered, levels: Math.max(0, ...ordered.map((item) => item.level)) + 1 };
}

/**
 * 实体锁：把 lock=true 的角色/场景/道具节点的描述注入到下游节点提示词，
 * 保证同一张图里同一个人始终用同一段外观描述（OpenTV consistencyLock 的等价物）。
 */
function applyEntityLocks(graph, node, locks) {
  const base = readTextView(node);
  const up = upstreamOf(graph);
  const nodes = nodeMap(graph);
  const seen = new Set();
  const stack = (up.get(node.id) || []).slice();
  const traits = [];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const source = nodes.get(id);
    if (!source) continue;
    const locked = source.lock === true || Boolean(locks && locks[id]);
    if (locked) {
      const text = (locks && locks[id] && locks[id].prompt) || readTextView(source);
      const name = (source.data && source.data.name) || '';
      if (text) traits.push(name ? `${name}：${text}` : text);
    }
    for (const next of up.get(id) || []) stack.push(next);
  }
  if (!traits.length) return { prompt: base, traits };
  const suffix = `【实体锁】${traits.join('；')}`;
  return { prompt: base ? `${base}\n${suffix}` : suffix, traits };
}

function summarize(graph) {
  const counts = {};
  for (const node of graph.nodes) counts[node.type] = (counts[node.type] || 0) + 1;
  return { nodes: graph.nodes.length, edges: graph.edges.length, by_type: counts };
}

module.exports = {
  TYPES,
  EXECUTABLE,
  emptyDocument,
  normalizeDocument,
  planRun,
  applyEntityLocks,
  readTextView,
  summarize,
  nodeMap,
  upstreamOf,
  downstreamOf,
  findCycle,
  now,
};
