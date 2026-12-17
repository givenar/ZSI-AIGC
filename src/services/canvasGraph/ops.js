// 画布图增量操作：与 freeCanvas/commands 同一套节点/连线规则，但只做图内变更（不落库、不调模型）。
const doc = require('../freeCanvas/document');
const model = require('./model');

function fail(error) {
  return { ok: false, error };
}

function resolveTemp(tempMap, id) {
  return tempMap.has(id) ? tempMap.get(id) : id;
}

function applyAddNode(graph, op, idFactory, tempMap) {
  const created = doc.createNode(graph, { type: op.type, data: op.data, position: op.position }, idFactory);
  if (!created.ok) return created;
  if (op.lock === true) {
    const target = doc.findNode(created.graph, created.node.id);
    if (target) target.lock = true;
  }
  if (op.temp_id) tempMap.set(String(op.temp_id), created.node.id);
  return { ok: true, graph: created.graph, created: [created.node.id] };
}

function applyUpdateNode(graph, op, tempMap) {
  const id = resolveTemp(tempMap, op.id || op.node_id);
  const node = doc.findNode(graph, id);
  if (!node) return fail(`节点不存在：${id}`);
  const patch = op.data && typeof op.data === 'object' ? op.data : {};
  const reason = doc.checkPatch(node.type, patch);
  if (reason) return fail(reason);
  const next = JSON.parse(JSON.stringify(graph));
  const target = doc.findNode(next, id);
  Object.assign(target.data, patch);
  if (op.lock !== undefined) target.lock = op.lock === true;
  return { ok: true, graph: next, updated: [id] };
}

function applyConnect(graph, op, idFactory, tempMap) {
  const source = resolveTemp(tempMap, op.source);
  const target = resolveTemp(tempMap, op.target);
  const added = doc.addEdge(graph, { source, target, relation: op.relation }, idFactory);
  if (!added.ok) return added;
  return { ok: true, graph: added.graph, created: [added.edge.id] };
}

function applyDisconnect(graph, op, tempMap) {
  const candidates = Array.isArray(op.edge_ids) ? op.edge_ids.slice() : [];
  const hasTriplet = op.source !== undefined || op.target !== undefined || op.edge_id !== undefined;
  if (op.edge_id !== undefined) candidates.push(op.edge_id);
  if (!candidates.length && !hasTriplet) return fail('必须指定 edge_id 或 source/target');
  const next = JSON.parse(JSON.stringify(graph));
  const before = next.edges.length;
  next.edges = next.edges.filter((edge) => {
    if (candidates.includes(edge.id)) return false;
    if (!hasTriplet) return true;
    const source = resolveTemp(tempMap, op.source);
    const target = resolveTemp(tempMap, op.target);
    const sourceHit = op.source === undefined || edge.source === source;
    const targetHit = op.target === undefined || edge.target === target;
    const relationHit = op.relation === undefined || edge.relation === op.relation;
    return !(sourceHit && targetHit && relationHit);
  });
  if (next.edges.length === before) return fail('没有匹配的连线');
  return { ok: true, graph: next, removed: before - next.edges.length };
}

function applyDeleteNode(graph, op, tempMap) {
  if (op.approved !== true) return fail('删除节点需要显式 approved=true');
  const id = resolveTemp(tempMap, op.id || op.node_id);
  if (!doc.findNode(graph, id)) return fail(`节点不存在：${id}`);
  const next = JSON.parse(JSON.stringify(graph));
  next.nodes = next.nodes.filter((node) => node.id !== id);
  next.edges = next.edges.filter((edge) => edge.source !== id && edge.target !== id);
  return { ok: true, graph: next, removed: id };
}

function applyMoveNode(graph, op, tempMap) {
  const id = resolveTemp(tempMap, op.id || op.node_id);
  const node = doc.findNode(graph, id);
  if (!node) return fail(`节点不存在：${id}`);
  const position = op.position || {};
  if (!Number.isFinite(Number(position.x)) || !Number.isFinite(Number(position.y))) return fail('坐标不正确');
  const next = JSON.parse(JSON.stringify(graph));
  doc.findNode(next, id).position = { x: Number(position.x), y: Number(position.y) };
  return { ok: true, graph: next, updated: [id] };
}

function applyOp(graph, op, idFactory, tempMap) {
  if (!op || typeof op.op !== 'string') return fail('操作缺少 op');
  switch (op.op) {
    case 'add_node': return applyAddNode(graph, op, idFactory, tempMap);
    case 'update_node': return applyUpdateNode(graph, op, tempMap);
    case 'connect': return applyConnect(graph, op, idFactory, tempMap);
    case 'disconnect': return applyDisconnect(graph, op, tempMap);
    case 'delete_node': return applyDeleteNode(graph, op, tempMap);
    case 'move_node': return applyMoveNode(graph, op, tempMap);
    default: return fail(`不认识的 op：${op.op}`);
  }
}

/** 批量执行图变更，整批原子：任一失败则整批不生效。 */
function applyOps(graph, ops) {
  if (!Array.isArray(ops) || !ops.length) return fail('ops 必须是非空数组');
  if (ops.length > 40) return fail('一批最多 40 步');
  let working = JSON.parse(JSON.stringify(graph));
  const idFactory = doc.runtimeIdFactory();
  const tempMap = new Map();
  const touched = [];
  for (const op of ops) {
    const result = applyOp(working, op, idFactory, tempMap);
    if (!result.ok) return fail(result.error);
    working = result.graph;
    if (result.created) touched.push(...result.created);
    if (result.updated) touched.push(...result.updated);
  }
  const normalized = model.normalizeDocument(working);
  if (!normalized.ok) return fail(normalized.error);
  return { ok: true, document: normalized.document, touched };
}

module.exports = { applyOps };
