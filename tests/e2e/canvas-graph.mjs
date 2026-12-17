// 画布 DAG / 模板 / MCP / 3D 预演 —— 真实 HTTP 端到端测试
// 用法：node tests/e2e/canvas-graph.mjs
// 环境：NA_BASE（默认 http://127.0.0.1:5679）
// 说明：全部使用 dry_run 与无模型路径，不产生任何模型费用；账号 A/B 为随机临时账号。
const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

function client() {
  let cookie = '';
  return {
    get cookie() { return cookie; },
    async request(method, path, body, headers = {}) {
      const init = { method, headers: { ...headers }, redirect: 'manual' };
      if (cookie) init.headers.cookie = cookie;
      if (body !== undefined) {
        if (body instanceof FormData) init.body = body;
        else { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
      }
      const res = await fetch(BASE + path, init);
      const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const item of setCookie) {
        const pair = String(item).split(';')[0];
        if (/^na_site_token=/.test(pair)) cookie = pair;
      }
      let json = null;
      const text = await res.text();
      try { json = text ? JSON.parse(text) : null; } catch (_) { json = { raw: text.slice(0, 200) }; }
      return { status: res.status, body: json };
    },
  };
}

function data(res) {
  return res.body && res.body.data != null ? res.body.data : res.body;
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function main() {
  const suffix = Date.now().toString(36);
  const a = client();
  const b = client();
  const anon = client();

  // 0. 未登录拦截
  const anonList = await anon.request('GET', '/api/canvas-graphs');
  record('未登录访问画布图返回 401', anonList.status === 401, `status=${anonList.status}`);

  // 1. 注册两个临时账号（隔离测试用）
  const userA = await a.request('POST', '/api/auth/register', { username: `cga_${suffix}`, password: `Pass${suffix}x` });
  const userB = await b.request('POST', '/api/auth/register', { username: `cgb_${suffix}`, password: `Pass${suffix}x` });
  record('注册测试账号 A', userA.status === 200, `status=${userA.status}`);
  record('注册测试账号 B', userB.status === 200, `status=${userB.status}`);
  if (userA.status !== 200 || userB.status !== 200) return;

  const meA = data(await a.request('GET', '/api/auth/me'));
  const meB = data(await b.request('GET', '/api/auth/me'));
  const accountA = meA && meA.user && meA.user.account_id;
  const accountB = meB && meB.user && meB.user.account_id;
  record('拿到 A/B 的 account_id', Boolean(accountA && accountB), `${accountA} / ${accountB}`);

  // 2. 默认关闭：任何账号访问都被拦
  const gated = await a.request('GET', '/api/canvas-graphs');
  record('默认关闭时返回 403', gated.status === 403, `status=${gated.status} code=${gated.body?.error?.code}`);

  // 3. 首次可引导写入开关（仅当没有任何配置行时），随后开启并只灰度 A
  const settingsA = data(await a.request('GET', '/api/canvas-graph/settings'));
  record('读到开关状态', Boolean(settingsA && settingsA.settings), `can_write=${settingsA && settingsA.can_write}`);
  const enabled = await a.request('PUT', '/api/canvas-graph/settings', { enabled: true, allowlist: [accountA], media_execution: false });
  record('开启功能并只灰度 A 账号', enabled.status === 200, `status=${enabled.status}`);

  const bGated = await b.request('GET', '/api/canvas-graphs');
  record('灰度外账号 B 仍被拦（403）', bGated.status === 403, `status=${bGated.status}`);

  // 4. 模板实例化
  const tplList = data(await a.request('GET', '/api/canvas-templates'));
  record('模板列表至少 3 个', Boolean(tplList && tplList.templates && tplList.templates.length >= 3), `count=${tplList?.templates?.length}`);
  const instantiated = await a.request('POST', '/api/canvas-templates/tpl-vertical-hook/instantiate', { project_id: '' });
  const graph = data(instantiated)?.graph;
  record('模板实例化成功', instantiated.status === 201 && Boolean(graph && graph.id), `status=${instantiated.status}`);
  if (!graph) return;
  record('模板节点/连线数量正确', graph.document.nodes.length === 13 && graph.document.edges.length === 18,
    `nodes=${graph.document.nodes.length} edges=${graph.document.edges.length}`);

  // 5. 图变更：新增节点 + 连线；成环必须被拒
  const opsOk = await a.request('POST', `/api/canvas-graphs/${graph.id}/ops`, {
    revision: graph.revision,
    ops: [
      { op: 'add_node', type: 'text', temp_id: 'tmp1', data: { text: '新增的旁白' }, position: { x: 0, y: 0 } },
      { op: 'connect', source: 'tmp1', target: 's-1', relation: 'prompt_for' },
    ],
  });
  record('批量新增 + 连线成功', opsOk.status === 200, `status=${opsOk.status} msg=${opsOk.body?.error?.message || ''}`);
  const rev2 = data(opsOk)?.graph?.revision;

  const cycle = await a.request('POST', `/api/canvas-graphs/${graph.id}/ops`, {
    revision: rev2,
    ops: [{ op: 'connect', source: 't-premise', target: 'tmp1', relation: 'prompt_for' }],
  });
  record('成环连线被拒绝（400）', cycle.status === 400, `status=${cycle.status} msg=${cycle.body?.error?.message}`);

  const stale = await a.request('POST', `/api/canvas-graphs/${graph.id}/ops`, {
    revision: rev2 - 1,
    ops: [{ op: 'move_node', id: 't-premise', position: { x: 1, y: 1 } }],
  });
  record('旧 revision 被拒绝（防并发覆盖）', stale.status === 400, `status=${stale.status}`);

  // 6. 运行 DAG（dry_run，不调用模型）：只请求一个图片节点，应自动带上上游
  const runStart = await a.request('POST', `/api/canvas-graphs/${graph.id}/run`, { node_ids: ['i-1'], dry_run: true });
  const run = data(runStart);
  record('DAG 运行已创建', runStart.status === 200 && Boolean(run?.run_id), `status=${runStart.status}`);
  record('运行计划包含上游闭包', Boolean(run && run.plan.length >= 4), `plan=${run?.plan?.length}`);

  let runState = null;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const poll = data(await a.request('GET', `/api/canvas-runs/${run.run_id}`));
    runState = poll?.run;
    if (runState && ['succeeded', 'failed', 'cancelled'].includes(runState.status)) break;
  }
  record('运行在 10 秒内结束', Boolean(runState && ['succeeded', 'failed', 'cancelled'].includes(runState.status)), `status=${runState?.status}`);
  record('运行成功且无失败节点', runState?.status === 'succeeded' && !runState.nodes.some((n) => n.status === 'failed'),
    `node_status=${runState?.nodes?.map((n) => n.status).join(',')}`);
  record('前置文本节点执行成功（dry_run）', runState?.nodes?.some((n) => n.node_id === 't-premise' && n.status === 'succeeded'));
  record('分镜节点作为上下文被跳过', runState?.nodes?.some((n) => n.node_id === 's-1' && n.status === 'skipped'));

  // 7. 越权：B 通过灰度后仍无法读/跑/删 A 的图（返回 404 而不是 403，避免泄露资源是否存在）
  const addB = await a.request('PUT', '/api/canvas-graph/settings', { enabled: true, allowlist: [accountA, accountB], media_execution: false });
  record('把 B 也加入灰度（用于越权测试）', addB.status === 200, `status=${addB.status}`);
  const bWrite = await b.request('PUT', '/api/canvas-graph/settings', { enabled: false });
  record('灰度内普通账号 B 不能改开关（403）', bWrite.status === 403, `status=${bWrite.status}`);
  const bList = await b.request('GET', '/api/canvas-graphs');
  record('B 灰度内可访问自己的列表', bList.status === 200, `status=${bList.status}`);
  const bRead = await b.request('GET', `/api/canvas-graphs/${graph.id}`);
  record('B 读 A 的图返回 404', bRead.status === 404, `status=${bRead.status}`);
  const bRun = await b.request('POST', `/api/canvas-graphs/${graph.id}/run`, { all: true, dry_run: true });
  record('B 跑 A 的图返回 404', bRun.status === 404, `status=${bRun.status}`);
  const bTakes = await b.request('GET', `/api/canvas-graphs/${graph.id}/takes`);
  record('B 读 A 的结果返回 404', bTakes.status === 404, `status=${bTakes.status}`);

  // 8. MCP：令牌 + tools/list + tools/call + 越权
  const tokenRes = await a.request('POST', '/api/mcp-tokens', { name: 'test' });
  const token = data(tokenRes)?.token;
  record('创建 MCP 令牌', tokenRes.status === 201 && Boolean(token));
  const headers = { authorization: `Bearer ${token}` };
  const init = await fetch(BASE + '/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  });
  const initBody = await init.json();
  record('MCP initialize 成功', initBody?.result?.serverInfo?.name === 'northaigc-canvas');
  const listRes = await (await fetch(BASE + '/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  })).json();
  record('MCP 工具数 = 13', listRes?.result?.tools?.length === 13, `count=${listRes?.result?.tools?.length}`);

  const callOk = await (await fetch(BASE + '/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'canvas_graph_list', arguments: {} } }),
  })).json();
  record('MCP 工具调用返回本账号图列表', callOk?.result?.isError === false && /"graphs"/.test(callOk?.result?.content?.[0]?.text || ''));

  const callCross = await (await fetch(BASE + '/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'canvas_graph_get', arguments: { graph_id: 'not-exist' } } }),
  })).json();
  record('MCP 读不存在/他人图返回 isError', callCross?.result?.isError === true);

  const noToken = await fetch(BASE + '/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/list' }),
  });
  record('MCP 无令牌返回 401', noToken.status === 401, `status=${noToken.status}`);

  // 9. 3D 预演：场景 + 快照
  const sets = data(await a.request('GET', '/api/previz/sets'));
  record('内置预演场景至少 3 个', Boolean(sets && sets.sets && sets.sets.filter((s) => !s.custom).length >= 3));
  const savedSet = await a.request('POST', '/api/previz/sets', {
    name: '测试场景',
    spec: { floor: { width: 10, depth: 10 }, boxes: [], figures: [{ id: 'A', position: [0, 0, 0] }] },
  });
  record('保存自定义预演场景', savedSet.status === 200, `status=${savedSet.status}`);

  const form = new FormData();
  form.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'shot.png');
  form.append('graph_id', graph.id);
  const snap = await a.request('POST', '/api/previz/snapshots', form);
  const snapUrl = data(snap)?.url;
  record('上传预演快照', snap.status === 201 && Boolean(snapUrl), `status=${snap.status}`);
  if (snapUrl) {
    const fileRes = await fetch(BASE + snapUrl);
    record('快照可直接读取（200）', fileRes.status === 200, `status=${fileRes.status}`);
  }

  // 10. 清理
  const del = await a.request('DELETE', `/api/canvas-graphs/${graph.id}`);
  record('删除画布图', del.status === 200, `status=${del.status}`);
  await a.request('DELETE', `/api/mcp-tokens/${data(tokenRes)?.id}`);
}

main()
  .catch((err) => {
    console.error('测试异常：', err);
    results.push({ name: '测试异常', ok: false, detail: err.message });
  })
  .finally(() => {
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n结果：${passed}/${results.length} 通过`);
    if (passed !== results.length) process.exitCode = 1;
  });
