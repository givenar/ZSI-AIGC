// 画布 DAG 执行器：按拓扑分层顺序执行，全程可取消；不做任何隐式扣费。
// 安全边界：
//  - 媒体节点（图片/视频/音频）默认不真正调用模型（media_execution=false），只做编排与校验；
//  - 文本节点走项目现有文本通道（aiClient），可用 dry_run 完全不调用外部模型；
//  - 单机 2C2G：默认同层串行（并发 1），避免多用户同时跑图把 north-api 拖垮。
const model = require('./model');
const store = require('./store');

const TEXT_TIMEOUT_MS = 90000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 超时（${ms}ms）`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function buildTextPrompt(graph, node, locks) {
  const { prompt, traits } = model.applyEntityLocks(graph, node, locks);
  const upstreamTexts = [];
  const up = model.upstreamOf(graph);
  const nodes = model.nodeMap(graph);
  const seen = new Set();
  const stack = (up.get(node.id) || []).slice();
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const source = nodes.get(id);
    if (!source) continue;
    const text = model.readTextView(source);
    if (text) upstreamTexts.push(`[${source.type}] ${text}`);
    for (const next of up.get(id) || []) stack.push(next);
  }
  const parts = [];
  parts.push('你是短剧导演。请只输出可直接使用的正文，不要解释。');
  if (upstreamTexts.length) parts.push('【上游输入】\n' + upstreamTexts.join('\n'));
  if (prompt) parts.push('【本节点要求】\n' + prompt);
  if (traits.length) parts.push('【一致性要求】同一人物在所有镜头中保持下列外观：' + traits.join('；'));
  return parts.join('\n\n');
}

function estimateCredits(db, nodes) {
  const settings = store.readSettings(db);
  const pricing = settings.pricing && typeof settings.pricing === 'object' ? settings.pricing : {};
  let total = 0;
  let priced = 0;
  let unpriced = 0;
  for (const node of nodes) {
    if (!node.executable) continue;
    let unit = null;
    if (node.type === 'image') unit = Number(pricing.image);
    else if (node.type === 'audio') unit = Number(pricing.audio);
    else if (node.type === 'video') unit = Number(pricing.video_per_second);
    if (unit && Number.isFinite(unit) && unit > 0) {
      total += unit;
      priced += 1;
    } else if (node.type !== 'text') {
      unpriced += 1;
    }
  }
  return { total: priced ? Math.round(total * 10) / 10 : null, priced_nodes: priced, unpriced_nodes: unpriced, note: '预估仅供参考，当前不扣费；价格待确认后在 global_settings.canvas_graph.pricing 配置' };
}

function createRunner({ db, log, aiClient }) {
  const settings = store.readSettings(db);
  const concurrency = Math.max(1, Math.min(settings.max_global_concurrency, settings.max_per_account, 2));

  async function executeText(ctx, node) {
    const prompt = buildTextPrompt(ctx.graph.document, node, ctx.graph.entity_locks);
    if (ctx.dryRun) {
      return { status: 'succeeded', output: { dry_run: true, prompt, text: '' }, jobRef: '' };
    }
    if (!aiClient || typeof aiClient.generateText !== 'function') {
      return { status: 'blocked', error: '文本通道不可用' };
    }
    const text = await withTimeout(
      aiClient.generateText(db, log, 'text', prompt, '你是短剧导演。只输出正文或 JSON，不要解释。', { model: node.data && node.data.model ? node.data.model : undefined }),
      TEXT_TIMEOUT_MS,
      '文本生成'
    );
    const output = typeof text === 'string' ? text : (text && (text.text || text.content)) || '';
    return { status: 'succeeded', output: { text: String(output || '') }, jobRef: '' };
  }

  async function executeMedia(ctx, node) {
    if (ctx.dryRun) {
      return { status: 'succeeded', output: { dry_run: true, type: node.type }, jobRef: '' };
    }
    if (!settings.media_execution) {
      return { status: 'blocked', error: '媒体执行未开启（global_settings.canvas_graph.media_execution=false）' };
    }
    const executor = ctx.executors && ctx.executors[node.type];
    if (typeof executor !== 'function') {
      return { status: 'blocked', error: `${node.type} 执行适配器未接入` };
    }
    const prompt = buildTextPrompt(ctx.graph.document, node, ctx.graph.entity_locks);
    // 视频节点需要上游图片作为首帧：优先节点 data.image_url，其次取上游 image 节点最近一条 take
    const upstreamMedia = [];
    const upMap = model.upstreamOf(ctx.graph.document);
    const nodeMap = model.nodeMap(ctx.graph.document);
    for (const sourceId of upMap.get(node.id) || []) {
      const sourceNode = nodeMap.get(sourceId);
      if (!sourceNode || sourceNode.type !== 'image') continue;
      const inline = sourceNode.data && typeof sourceNode.data.image_url === 'string' ? sourceNode.data.image_url : '';
      if (inline) { upstreamMedia.push(inline); continue; }
      const takes = store.listTakes(db, ctx.accountId, ctx.graph.id, sourceId);
      if (takes.length && takes[0].url) upstreamMedia.push(takes[0].url);
    }
    const result = await executor({ db, log, accountId: ctx.accountId, graphId: ctx.graph.id, node, prompt, runId: ctx.runId, upstreamMedia });
    const jobRef = String((result && (result.job_ref || result.task_id || result.jobRef || result.id)) || '');
    if (result && result.url) {
      store.insertTake(db, ctx.accountId, {
        graphId: ctx.graph.id, nodeId: node.id, runId: ctx.runId, kind: node.type,
        url: result.url, localPath: result.local_path || '', meta: { prompt },
      });
    }
    return { status: (result && result.status) || 'queued', jobRef, output: result || null };
  }

  async function runNode(ctx, node) {
    if (!model.EXECUTABLE.has(node.type)) {
      return { status: 'skipped', error: '该类型节点只作为上下文，不参与执行' };
    }
    if (node.type === 'text') return executeText(ctx, node);
    return executeMedia(ctx, node);
  }

  async function execute({ accountId, graph, runId, plan, dryRun, executors }) {
    const ctx = { accountId, graph, runId, dryRun: Boolean(dryRun), executors: executors || {} };
    const planById = new Map(plan.map((item) => [item.nodeId, item]));
    const levels = new Map();
    for (const item of plan) {
      if (!levels.has(item.level)) levels.set(item.level, []);
      levels.get(item.level).push(item);
    }
    const sortedLevels = [...levels.keys()].sort((a, b) => a - b);
    const results = [];
    let cancelled = false;

    store.updateRun(db, runId, { status: 'running' });
    for (const level of sortedLevels) {
      if (cancelled) break;
      const batch = levels.get(level).filter((item) => planById.has(item.nodeId));
      for (let index = 0; index < batch.length; index += concurrency) {
        if (store.isCancelled(db, runId)) {
          cancelled = true;
          break;
        }
        const chunk = batch.slice(index, index + concurrency);
        await Promise.all(chunk.map(async (item) => {
          const node = model.nodeMap(graph.document).get(item.nodeId);
          if (!node) {
            store.updateRunNode(db, runId, item.nodeId, { status: 'failed', error: '节点已不存在', finished_at: model.now() });
            results.push({ node_id: item.nodeId, status: 'failed', error: '节点已不存在' });
            return;
          }
          store.updateRunNode(db, runId, item.nodeId, { status: 'running', started_at: model.now() });
          try {
            const outcome = await runNode(ctx, node);
            const status = outcome.status || 'succeeded';
            store.updateRunNode(db, runId, item.nodeId, {
              status,
              job_ref: outcome.jobRef || '',
              error: outcome.error || '',
              finished_at: model.now(),
            });
            // 文本节点：原节点正文为空时，把生成结果写回（只写白名单字段）
            if (status === 'succeeded' && node.type === 'text' && outcome.output && outcome.output.text
              && !(node.data && String(node.data.text || '').trim())) {
              node.data = { ...(node.data || {}), text: String(outcome.output.text).slice(0, 20000) };
              store.saveGraph(db, accountId, graph.id, null, { document: graph.document });
            }
            if (status === 'succeeded' && outcome.output && node.type !== 'text') {
              store.insertTake(db, accountId, {
                graphId: graph.id, nodeId: node.id, runId, kind: node.type,
                url: outcome.output.url || '', localPath: outcome.output.local_path || '',
                meta: { status, job_ref: outcome.jobRef || '' },
              });
            }
            results.push({ node_id: item.nodeId, status, error: outcome.error || '' });
          } catch (err) {
            log.error('[canvas-graph] 节点执行失败', { run_id: runId, node_id: item.nodeId, error: err.message });
            store.updateRunNode(db, runId, item.nodeId, { status: 'failed', error: err.message || '执行失败', finished_at: model.now() });
            results.push({ node_id: item.nodeId, status: 'failed', error: err.message || '执行失败' });
          }
        }));
      }
    }

    if (cancelled || store.isCancelled(db, runId)) {
      const pending = plan.filter((item) => !results.some((r) => r.node_id === item.nodeId));
      for (const item of pending) {
        store.updateRunNode(db, runId, item.nodeId, { status: 'cancelled', error: '用户取消', finished_at: model.now() });
      }
      store.updateRun(db, runId, { status: 'cancelled', summary: `已取消，完成 ${results.length} 个节点`, finished_at: model.now() });
      return { status: 'cancelled', results };
    }

    const failed = results.filter((item) => item.status === 'failed');
    const blocked = results.filter((item) => item.status === 'blocked');
    const ok = results.filter((item) => item.status === 'succeeded');
    const status = failed.length ? 'failed' : 'succeeded';
    const summary = `成功 ${ok.length}，阻塞 ${blocked.length}，失败 ${failed.length}`;
    store.updateRun(db, runId, { status, summary, error: failed.length ? failed[0].error : '', finished_at: model.now() });
    return { status, results };
  }

  return { execute, estimateCredits };
}

/**
 * 创建并启动一次运行。返回 run_id 立即返回，执行在后台完成（状态由服务端回写）。
 * 并发闸门：全局与账号级都能配置，超限直接拒绝，避免 2C2G 被拖垮。
 */
function startRun({ db, log, aiClient, accountId, graph, scope, options = {}, executors }) {
  const settings = store.readSettings(db);
  if (store.countActiveRuns(db, accountId) >= settings.max_per_account) {
    return { ok: false, limited: true, error: `当前账号已有运行中的任务，最多 ${settings.max_per_account} 个` };
  }
  if (store.countActiveRunsGlobal(db) >= settings.max_global_concurrency) {
    return { ok: false, limited: true, error: '服务器当前运行中的画布任务已达上限，请稍后重试' };
  }
  const planResult = model.planRun(graph.document, scope);
  if (!planResult.ok) return { ok: false, error: planResult.error };
  const runId = store.createRun(db, accountId, { graphId: graph.id, projectId: graph.project_id, scope, options });
  store.insertRunNodes(db, runId, planResult.plan);
  const runner = createRunner({ db, log, aiClient });
  const estimate = runner.estimateCredits(db, planResult.plan);
  setImmediate(() => {
    runner.execute({
      accountId,
      graph,
      runId,
      plan: planResult.plan,
      dryRun: options.dry_run === true,
      executors,
    }).catch((err) => {
      log.error('[canvas-graph] 运行失败', { run_id: runId, error: err.message });
      store.updateRun(db, runId, { status: 'failed', error: err.message || '运行失败', finished_at: model.now() });
    });
  });
  return { ok: true, run_id: runId, plan: planResult.plan, levels: planResult.levels, estimate };
}

module.exports = { createRunner, estimateCredits, buildTextPrompt, startRun };
