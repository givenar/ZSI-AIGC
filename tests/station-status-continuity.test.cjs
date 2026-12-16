#!/usr/bin/env node
/**
 * 回归：① 站位图「后台已完成、前端仍等待」不再出现（服务端结算 + 对账不变量）
 *       ② 站位图「延续上一张」候选/持久化/依赖等待/失败降级/隔离
 *
 * 运行：node tests/station-status-continuity.test.cjs
 * 可重复运行；只在临时账号 + 临时项目里写入测试数据，结束即清理，不触碰任何已有资产。
 * 不调用任何付费生图接口。
 */
'use strict';
const { randomBytes } = require('crypto');
let Database;
try { Database = require('/opt/northaigc/app/node_modules/better-sqlite3'); } catch (_) { Database = require('better-sqlite3'); }

const DB_PATH = process.env.NA_DB || '/opt/northaigc/data/db/drama_generator.db';
const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const db = new Database(DB_PATH);
const tag = 'st' + randomBytes(3).toString('hex');

let failures = 0;
function check(name, ok, extra = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' | ' + extra : ''}`);
}

function client(initialCookie = '') {
  let cookie = initialCookie;
  return async function req(method, url, body) {
    const headers = { 'content-type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    const res = await fetch(BASE + url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual',
    });
    for (const c of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
      const m = /^([^=]+)=([^;]*)/.exec(c);
      if (m) cookie = m[1] + '=' + m[2];
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, json, text };
  };
}
// 为「另一个账号」临时铸造一次会话：只读调用其接口验证隔离，结束立即删除会话。
function mintSessionForOtherAccount(ownAccountId) {
  const u = db.prepare("SELECT id, account_id FROM app_users WHERE status='active' AND account_id<>? LIMIT 1").get(ownAccountId);
  if (!u) return null;
  const token = 'site_qa_' + randomBytes(18).toString('hex');
  const exp = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
    .run(token, u.id, exp, new Date().toISOString());
  return { token, cookie: 'na_site_token=' + token, accountId: u.account_id };
}

const now = () => new Date().toISOString();
function insertAsset(id, projectId, accountId, data) {
  db.prepare('INSERT INTO na_extracted_assets_v2(id,project_id,type,data,created_at,updated_at,account_id,style_key) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, projectId, data.type, JSON.stringify(data), now(), now(), accountId, '3d_anime');
}
function station(id, name, scene, chars, props, imageUrl) {
  return {
    id, type: '人物站位', name, display_name: name,
    description: scene + '。出场人物：' + chars.join('、') + '。画面：人物在' + scene + '内按本镜站位。',
    image_prompt: scene + '。出场人物：' + chars.join('、') + '。',
    station_plan: '机位：正面平视\n人物走位：按本镜安排',
    episodes: ['第1集'], status: imageUrl ? 'done' : 'idle',
    ref_scene_name: scene, ref_scene_names: [scene], ref_characters: chars, ref_props: props,
    sort_order: Number(String(name).match(/(\d+)$/)?.[1] || 1),
    image_url: imageUrl || undefined,
    task_phase: imageUrl ? '生成完成' : '',
  };
}

(async () => {
  const testStart = new Date(Date.now() - 60 * 1000).toISOString();
  const cleanup = { accounts: [], projects: [], assets: [], jobs: [], gens: [], sessions: [] };
  try {
    // ---------- 1. 服务端结算不变量（只读） ----------
    const stuck = db.prepare(`
      SELECT COUNT(*) c FROM na_extracted_assets_v2 a
      JOIN na_jobs j ON j.kind='asset_image' AND json_extract(j.request,'$.id')=a.id
      JOIN image_generations g ON g.id = json_extract(j.response,'$.gen_id')
      WHERE a.type='人物站位' AND g.status='completed'
        AND json_extract(a.data,'$.status') <> 'done'
    `).get().c;
    check('不存在「图片已生成但站位资产仍等待」的记录', stuck === 0, 'count=' + stuck);

    const zombie = db.prepare(`
      SELECT COUNT(*) c FROM na_jobs
      WHERE kind='asset_image' AND status='processing' AND created_at < ?
    `).get(new Date(Date.now() - 25 * 60 * 1000).toISOString()).c;
    check('没有超过 25 分钟仍停在 processing 的资产图任务（僵尸任务已被结算）', zombie === 0, 'count=' + zombie);

    const rawStuck = db.prepare(`
      SELECT COUNT(*) c FROM na_extracted_assets_v2
      WHERE type='人物站位' AND json_extract(data,'$.status') IN ('generating','queued','pending')
        AND json_extract(data,'$.task_id') IS NOT NULL
    `).get().c;
    check('没有资产停在生成中且挂着任务号（对账应已纠正）', rawStuck === 0, 'count=' + rawStuck);

    // ---------- 2. 准备临时账号与项目 ----------
    const reqA = client();
    const username = 'qa_' + tag;
    let r = await reqA('POST', '/api/auth/register', { username, password: 'Qa' + tag + '123' });
    if (r.status !== 200 || !(r.json?.ok || r.json?.user)) {
      r = await reqA('POST', '/api/auth/register', { username, password: 'Qa' + tag + '123' });
    }
    const me = await reqA('GET', '/api/auth/me');
    const accountId = me.json?.user?.account_id || me.json?.account_id;
    check('临时账号注册成功', !!accountId, 'account=' + accountId);
    if (!accountId) throw new Error('无法创建临时账号');
    cleanup.accounts.push(accountId);

    const projectId = 'project_' + tag;
    db.prepare(`INSERT INTO na_projects(id,name,account_id,creative_state,settings,created_at,updated_at,
      aspect_ratio,style_key,style_snapshot,story_background,storyboard_layout_mode,settings_version)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(projectId, 'QA-' + tag, accountId, '{}', '{}', now(), now(), '16:9', '3d_anime', '', '', '', 1);
    cleanup.projects.push(projectId);

    // 资产：人物 / 场景 / 道具 各一张有图
    insertAsset('asset_char_' + tag, projectId, accountId, {
      id: 'asset_char_' + tag, type: '人物', name: '林舟', description: '男，二十岁，短发',
      image_url: '/static/library/images/ig_testchar.png', status: 'done', episodes: ['第1集'],
    });
    insertAsset('asset_scene_' + tag, projectId, accountId, {
      id: 'asset_scene_' + tag, type: '场景', name: '咖啡馆', description: '临街咖啡馆，木桌',
      image_url: '/static/library/images/ig_testscene.png', status: 'done', episodes: ['第1集'],
    });
    insertAsset('asset_prop_' + tag, projectId, accountId, {
      id: 'asset_prop_' + tag, type: '道具', name: '咖啡杯', description: '白色陶瓷杯',
      image_url: '/static/library/images/ig_testprop.png', status: 'done', episodes: ['第1集'],
    });
    const sA = station('asset_st_' + tag + '_1', '第1集-站位1', '咖啡馆 内 日', ['林舟'], ['咖啡杯'], '/static/library/images/ig_testA.png');
    const sB = station('asset_st_' + tag + '_2', '第1集-站位2', '咖啡馆 内 日', ['林舟'], ['咖啡杯'], null);
    const sC = station('asset_st_' + tag + '_3', '第1集-站位3', '咖啡馆 内 夜', ['林舟'], [], null);
    const sD = station('asset_st_' + tag + '_4', '第1集-站位4', '街道 外 日', ['林舟'], [], null);
    for (const s of [sA, sB, sC, sD]) { insertAsset(s.id, projectId, accountId, s); cleanup.assets.push(s.id); }

    // ---------- 3. 候选识别 ----------
    const cont = await reqA('GET', `/api/extracted-assets/${sB.id}/station-continuity`);
    const cB = cont.json?.continuity;
    check('接口可用并识别到同场景候选', cont.status === 200 && !!cB, 'status=' + cont.status);
    check('推荐锚点 = 第1集-站位1', String(cB?.anchor?.id || '') === sA.id, 'anchor=' + (cB?.anchor?.name || ''));
    check('默认引用 = 锚点 + 上一张（此处同为站位1）', (cB?.default_refs || []).some((x) => x.station_id === sA.id));
    const cand = (cB?.candidates || []).find((x) => x.id === sA.id);
    check('候选带共享要素标签', !!cand && cand.shared.some((t) => t.includes('同一场景')), JSON.stringify(cand?.shared || []));

    const contC = await reqA('GET', `/api/extracted-assets/${sC.id}/station-continuity`);
    check('日→夜时段变化不推荐延续', contC.json?.continuity?.recommended === false, 'reason=' + (contC.json?.continuity?.reason || ''));
    const contD = await reqA('GET', `/api/extracted-assets/${sD.id}/station-continuity`);
    check('换场景不推荐延续', contD.json?.continuity?.recommended === false, 'reason=' + (contD.json?.continuity?.reason || ''));

    // ---------- 4. 一键全集应用 + 持久化 ----------
    const applied = await reqA('POST', '/api/extracted-assets/station-continuity/apply-episode?projectId=' + encodeURIComponent(projectId), { episode: 1, only_unconfirmed: true });
    check('一键全集应用成功', applied.status === 200 && applied.json?.applied >= 1, 'applied=' + applied.json?.applied);
    const after = await reqA('GET', `/api/extracted-assets/${sB.id}/station-continuity`);
    check('引用关系已持久化（confirmed + applied_refs）',
      after.json?.continuity?.confirmed === true && (after.json?.continuity?.applied_refs || []).length >= 1);
    const reload = await reqA('GET', '/api/extracted-assets?projectId=' + encodeURIComponent(projectId));
    const bRow = (Array.isArray(reload.json) ? reload.json : []).find((x) => x.id === sB.id);
    check('刷新后引用仍在（列表接口下发）', Array.isArray(bRow?.continuity_refs) && bRow.continuity_refs.length >= 1);

    // ---------- 5. manifest：参考图编号 + 提示词 + 上限舍弃 ----------
    const man = await reqA('GET', `/api/extracted-assets/${sB.id}?station_manifest=1`);
    const refs = man.json?.station_manifest?.refs || [];
    const continuityRef = refs.find((x) => x.continuity);
    check('延续引用进入参考图列表', !!continuityRef, 'refs=' + refs.map((x) => x.type).join(','));
    check('提示词含锁定延续指令', /延续参考图中的场景空间布局/.test(String(man.json?.station_manifest?.prompt || '')));
    check('参考图数量不超过上限', refs.length <= (man.json?.station_manifest?.reference_limit || 9), 'count=' + refs.length);

    // ---------- 6. 依赖等待 + 失败降级（不调用付费接口） ----------
    // 站位2 引用一个「还没出图」的站位，提交时必须挂起等待，而不是直接调用生图。
    const sWait = station('asset_st_' + tag + '_5', '第1集-站位5', '咖啡馆 内 日', ['林舟'], [], null);
    insertAsset(sWait.id, projectId, accountId, sWait);
    cleanup.assets.push(sWait.id);
    await reqA('POST', `/api/extracted-assets/${sB.id}/station-continuity`, {
      enabled: true, confirmed: true, refs: [{ station_id: sWait.id, role: 'anchor', order: 1 }],
    });
    const genBefore = db.prepare('SELECT COUNT(*) c FROM image_generations WHERE created_at>=?').get(testStart).c;
    const genRes = await reqA('POST', '/api/generate-asset-image?projectId=' + encodeURIComponent(projectId), {
      id: sB.id, asset_type: '人物站位', project_id: projectId,
      image_prompt: man.json?.station_manifest?.prompt || '', asset_name: sB.name,
      ref_urls: refs.map((x) => x.url).filter(Boolean),
    });
    const waitPhase = genRes.json?.phase || genRes.json?.meta?.phase;
    check('引用未完成的站位时进入「等待前张站位」', waitPhase === 'waiting_previous', 'phase=' + waitPhase);
    const genAfter = db.prepare('SELECT COUNT(*) c FROM image_generations WHERE created_at>=?').get(testStart).c;
    check('等待状态不触发付费生图调用', genAfter === genBefore, `before=${genBefore} after=${genAfter}`);
    const bJobId = genRes.json?.task_id;
    if (bJobId) cleanup.jobs.push(bJobId);
    // 诊断：确认等待任务与引用关系都已落库（对账释放依赖这两个事实）
    const dbgJob = bJobId ? db.prepare('SELECT id,status,request FROM na_jobs WHERE id=?').get(bJobId) : null;
    const dbgB = JSON.parse(db.prepare('SELECT data FROM na_extracted_assets_v2 WHERE id=?').get(sB.id)?.data || '{}');
    console.log('   [debug] waitJob=', dbgJob?.status, 'reqId=', JSON.parse(dbgJob?.request || '{}').id,
      'confirmed=', dbgB.continuity_confirmed, 'refs=', JSON.stringify(dbgB.continuity_refs));

    // 上游失败：写入一条失败任务，等对账把它结算为 failed，等待中的下游应被标记 blocked_previous。
    const upJob = 'job_' + tag + 'up';
    db.prepare('INSERT INTO na_jobs(id,project_id,account_id,kind,status,request,response,error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(upJob, projectId, accountId, 'asset_image', 'processing', JSON.stringify({ id: sWait.id }), JSON.stringify({ gen_id: 0 }), null, new Date(Date.now() - 15 * 60 * 1000).toISOString(), now());
    cleanup.jobs.push(upJob);
    console.log('   等待对账周期（约 70 秒）…');
    await new Promise((r2) => setTimeout(r2, 70000));
    const curB = db.prepare('SELECT data FROM na_extracted_assets_v2 WHERE id=?').get(sB.id);
    const bData = JSON.parse(curB?.data || '{}');
    check('上游失败后下游标记「无法延续」（blocked_previous）', bData.task_phase === 'blocked_previous', 'phase=' + bData.task_phase);

    // ---------- 7. 批量状态接口 + 用户隔离 ----------
    const st = await reqA('POST', '/api/extracted-assets/station-status', { ids: [sA.id, sB.id] });
    check('批量状态接口返回本人站位', st.status === 200 && (st.json?.tasks || []).length === 2);
    const other = mintSessionForOtherAccount(accountId);
    const reqB = client(other ? other.cookie : '');
    const stB = await reqB('POST', '/api/extracted-assets/station-status', { ids: [sA.id] });
    check('他人无法读取我的站位状态（隔离）', (stB.json?.tasks || []).length === 0);
    const contB = await reqB('GET', `/api/extracted-assets/${sB.id}/station-continuity`);
    check('他人读取我的站位延续设置返回 404', contB.status === 404, 'status=' + contB.status);
    const refB = await reqB('POST', `/api/extracted-assets/${sB.id}/station-continuity`, { refs: [{ station_id: sA.id }] });
    check('他人不能引用我的站位（404）', refB.status === 404, 'status=' + refB.status);
    if (other) cleanup.sessions.push(other.token);
  } catch (e) {
    failures += 1;
    console.error('❌ 测试异常：', e.message);
  } finally {
    // 清理测试自己创建的记录（只删本测试 tag 的数据）
    try { for (const id of cleanup.jobs) db.prepare('DELETE FROM na_jobs WHERE id=?').run(id); } catch (_) {}
    try { for (const t of cleanup.sessions) db.prepare('DELETE FROM site_sessions WHERE token=?').run(t); } catch (_) {}
    try { for (const id of cleanup.assets) db.prepare('DELETE FROM na_extracted_assets_v2 WHERE id=?').run(id); } catch (_) {}
    try { for (const id of cleanup.projects) db.prepare('DELETE FROM na_projects WHERE id=?').run(id); } catch (_) {}
    try { for (const acc of cleanup.accounts) db.prepare('DELETE FROM app_users WHERE account_id=?').run(acc); } catch (_) {}
    console.log(failures ? `\n❌ 失败 ${failures} 项` : '\n✅ 全部通过');
    process.exit(failures ? 1 : 0);
  }
})();
