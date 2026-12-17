// 媒体节点真实执行测试（会产生真实模型调用与积分扣减）
// 用法：NA_BASE=http://127.0.0.1:5691 node tests/e2e/canvas-media-live.mjs
// 成本：默认只跑 1 张图（站内同价 2 积分）；视频默认跳过（单价高、耗时几分钟）
const BASE = process.env.NA_BASE || 'http://127.0.0.1:5691';
const RUN_VIDEO = process.env.NA_MEDIA_VIDEO === '1';
const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

function client() {
  let cookie = '';
  return {
    async req(method, path, body) {
      const init = { method, headers: {}, redirect: 'manual' };
      if (cookie) init.headers.cookie = cookie;
      if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
      const res = await fetch(BASE + path, init);
      for (const item of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
        const pair = String(item).split(';')[0];
        if (/^na_site_token=/.test(pair)) cookie = pair;
      }
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch (_) { json = { raw: text.slice(0, 300) }; }
      return { status: res.status, body: json };
    },
  };
}
const data = (r) => (r.body && r.body.data != null ? r.body.data : r.body);

async function main() {
  const accountId = process.env.NA_PROBE_ACCOUNT || '';
  const c = client();
  const login = await c.req('POST', '/api/auth/login', { username: process.env.NA_PROBE_USER, password: process.env.NA_PROBE_PASS });
  record('探针账号登录', login.status === 200, `status=${login.status}`);
  if (login.status !== 200) return;
  const me = data(await c.req('GET', '/api/auth/me'));
  record('账号一致', Boolean(accountId) && me?.user?.account_id === accountId, `${me?.user?.account_id}`);

  const before = data(await c.req('GET', '/api/credit/balance'));
  const balanceBefore = Number(before?.available_credits ?? before?.balance ?? 0);
  record('读取到积分余额', Number.isFinite(balanceBefore), `balance=${balanceBefore}`);

  const created = await c.req('POST', '/api/canvas-graphs', { title: '媒体执行测试' });
  const graph = data(created)?.graph;
  record('建图', created.status === 201 && Boolean(graph?.id), `status=${created.status}`);
  if (!graph) return;

  const ops = await c.req('POST', `/api/canvas-graphs/${graph.id}/ops`, {
    revision: graph.revision,
    ops: [{ op: 'add_node', type: 'image', temp_id: 'img1', data: { prompt: '一间空房间，木质地板，柔和晨光，真实摄影质感' }, position: { x: 0, y: 0 } }],
  });
  const nodeId = data(ops)?.touched?.[0];
  record('加图片节点', ops.status === 200 && Boolean(nodeId), `node=${nodeId}`);

  const started = await c.req('POST', `/api/canvas-graphs/${graph.id}/run`, { node_ids: [nodeId], dry_run: false });
  record('触发生图运行', started.status === 200 && Boolean(data(started)?.run_id), `status=${started.status}`);
  const runId = data(started)?.run_id;
  if (!runId) return;

  let run = null;
  for (let i = 0; i < 120; i += 1) {
    await new Promise((r) => setTimeout(r, 3000));
    run = data(await c.req('GET', `/api/canvas-runs/${runId}`))?.run;
    if (run && ['succeeded', 'failed', 'cancelled'].includes(run.status)) break;
  }
  record('运行在 6 分钟内结束', Boolean(run) && ['succeeded', 'failed', 'cancelled'].includes(run.status), `status=${run?.status}`);
  record('图片节点产出成功', run?.status === 'succeeded', `node=${run?.nodes?.map((n) => `${n.node_id}:${n.status}`).join(',')}`);

  const takes = data(await c.req('GET', `/api/canvas-graphs/${graph.id}/takes`))?.takes || [];
  const take = takes.find((item) => item.node_id === nodeId);
  record('生成结果进入 take', Boolean(take && take.url), take ? take.url.slice(0, 80) : 'none');
  if (take && take.url) {
    const file = await fetch(BASE + take.url);
    record('生成图片可直读', file.status === 200, `status=${file.status}`);
  }

  const after = data(await c.req('GET', '/api/credit/balance'));
  const balanceAfter = Number(after?.available_credits ?? after?.balance ?? 0);
  const charged = balanceBefore - balanceAfter;
  const expected = run?.status === 'succeeded' ? 2 : 0;
  record(`扣费与结果一致（期望 ${expected}）`, charged === expected, `charged=${charged}`);

  const ledger = data(await c.req('GET', '/api/credits/ledger?limit=20'));
  const rows = Array.isArray(ledger) ? ledger : (ledger?.items || ledger?.ledger || []);
  const hit = rows.find((row) => String(row.reference || '').includes(runId));
  record('积分流水有对应记录', Boolean(hit), hit ? `${hit.delta}/${hit.type}` : 'none');

  if (RUN_VIDEO) {
    const ops2 = await c.req('POST', `/api/canvas-graphs/${graph.id}/ops`, {
      revision: data(await c.req('GET', `/api/canvas-graphs/${graph.id}`))?.graph?.revision,
      ops: [{ op: 'add_node', type: 'video', temp_id: 'vid1', data: { prompt: '缓慢推近空房间的窗', duration: 5 }, position: { x: 300, y: 0 } }],
    });
    const vidNode = data(ops2)?.touched?.[0];
    const run2 = data(await c.req('POST', `/api/canvas-graphs/${graph.id}/run`, { node_ids: [vidNode], dry_run: false }));
    let r2 = null;
    for (let i = 0; i < 200; i += 1) {
      await new Promise((r) => setTimeout(r, 5000));
      r2 = data(await c.req('GET', `/api/canvas-runs/${run2.run_id}`))?.run;
      if (r2 && ['succeeded', 'failed', 'cancelled'].includes(r2.status)) break;
    }
    record('视频节点执行结束', Boolean(r2) && r2.status !== undefined, `status=${r2?.status}`);
  }

  await c.req('DELETE', `/api/canvas-graphs/${graph.id}`);
}

main()
  .catch((err) => { console.error('异常：', err); results.push({ name: '异常', ok: false }); })
  .finally(() => {
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n结果：${passed}/${results.length} 通过`);
    if (passed !== results.length) process.exitCode = 1;
  });
