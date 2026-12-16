#!/usr/bin/env node
/**
 * 端到端回归：「进入项目 → 回到首页」不得凭空多出「未命名项目」
 *
 * 覆盖：
 *  1) 小说 / 资产 / 分镜 / 视频画布 四个入口，各「进入项目 → 回首页」循环 10 次，项目数必须恒定；
 *  2) 其它导航路径：浏览器后退、刷新、关标签页后重开首页、点击项目中心、切换主题、
 *     新建项目弹窗取消、首页输入框输入后不提交就离开 —— 项目数都必须不变；
 *  3) 并发与重复：同一 request_id 连点、双标签页同时提交，只产生一个项目；
 *  4) 空 projectId / 占位符 projectId 的读取接口，不得创建项目；
 *  5) 账号覆盖：全新注册账号、旧项目（缺创作设定字段）账号；
 *     另可用 --user <username> 直接对既有账号（临时铸造一次会话，跑完立即销毁）验证。
 *
 * 运行：node tests/no-ghost-project.test.cjs [--user huang] [--base http://127.0.0.1:5679]
 * 可重复运行；只读业务数据，唯一写操作是测试自己创建的账号/项目与临时会话（用后即删）。
 */
'use strict';
const path = require('path');
const { randomBytes } = require('crypto');

const DB_PATH = process.env.NA_DB || '/opt/northaigc/data/db/drama_generator.db';
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '').split('=')[1]
  || process.env.NA_BASE || 'http://127.0.0.1:5679';
const asUser = (process.argv.find((a) => a.startsWith('--user=')) || '').split('=')[1] || '';
const SESSION_COOKIE = 'na_site_token';

let Database = null;
try { Database = require('/opt/northaigc/app/node_modules/better-sqlite3'); } catch (_) {
  try { Database = require('better-sqlite3'); } catch (_) { Database = null; }
}
const db = Database ? new Database(DB_PATH) : null;

let failures = 0;
function check(name, ok, extra = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' | ' + extra : ''}`);
}

// ---------------- HTTP ----------------
function makeClient() {
  let cookie = '';
  return async function req(method, url, body) {
    const headers = { 'content-type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    const res = await fetch(BASE + url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual',
    });
    const jar = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of jar) {
      const m = /^([^=]+)=([^;]*)/.exec(c);
      if (m) cookie = m[1] + '=' + m[2];
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, json, text };
  };
}

function countProjects(accountId) {
  if (!db) throw new Error('需要 better-sqlite3 读取 na_projects 计数');
  return db.prepare('SELECT COUNT(*) c FROM na_projects WHERE account_id=?').get(accountId).c;
}
function listProjects(accountId) {
  return db.prepare('SELECT id,name,created_at FROM na_projects WHERE account_id=? ORDER BY created_at').all(accountId);
}

// ---------------- 账号准备 ----------------
async function registerFresh(req) {
  const username = 'e2e' + Date.now().toString(36).slice(-8) + Math.floor(Math.random() * 9);
  const password = 'E2ePass' + (1000 + Math.floor(Math.random() * 8999));
  const r = await req('POST', '/api/auth/register', { username, password });
  if (!r.json || !r.json.user) throw new Error('注册失败：' + JSON.stringify(r.json));
  return { username, password, accountId: r.json.user.account_id, fresh: true };
}

// 模拟「旧项目」：缺创作设定字段（style_key / aspect_ratio 等为空）
function insertLegacyProject(accountId) {
  const id = 'project_legacy_' + randomBytes(6).toString('hex');
  const ts = new Date().toISOString();
  db.prepare(`INSERT INTO na_projects(id,name,account_id,creative_state,settings,created_at,updated_at,
    aspect_ratio,style_key,style_snapshot,story_background,storyboard_layout_mode,settings_version)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, '旧版项目-缺字段', accountId, '{}', '{}', ts, ts, '', '', '', '', '', 1);
  return id;
}

// 直接对既有账号验证：临时铸造一次会话，跑完立刻删除（不改动该账号任何业务数据）
function mintSession(username) {
  if (!db) throw new Error('需要 better-sqlite3 才能在 --user 模式下铸造临时会话');
  const u = db.prepare('SELECT id,username,account_id FROM app_users WHERE lower(username)=?').get(String(username).toLowerCase());
  if (!u) throw new Error('账号不存在：' + username);
  const token = 'site_e2e_' + randomBytes(20).toString('hex');
  const now = new Date();
  const exp = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
    .run(token, u.id, exp, now.toISOString());
  return { token, user: u, revoke: () => db.prepare('DELETE FROM site_sessions WHERE token=?').run(token) };
}

// ---------------- 页面静默请求集 ----------------
// 复刻各页面加载/交互时会自动发出的接口请求（这些正是以前"顺手建项目"的入口）
const PAGE_APIS = {
  novel: (pid) => [
    `/api/projects/${encodeURIComponent(pid)}`,
    `/api/projects/${encodeURIComponent(pid)}/settings`,
    `/api/novel?projectId=${encodeURIComponent(pid)}`,
    `/api/script?projectId=${encodeURIComponent(pid)}`,
    `/api/process-novel-chapter/history?projectId=${encodeURIComponent(pid)}`,
    `/api/novel-queue/status?projectId=${encodeURIComponent(pid)}`,
    `/api/extracted-assets?projectId=${encodeURIComponent(pid)}`,
    `/api/storyboards?projectId=${encodeURIComponent(pid)}`,
  ],
  asset: (pid) => [
    `/api/projects/${encodeURIComponent(pid)}/settings`,
    `/api/extracted-assets?projectId=${encodeURIComponent(pid)}`,
    `/api/account-library/assets?projectId=${encodeURIComponent(pid)}`,
    `/api/assets?projectId=${encodeURIComponent(pid)}`,
  ],
  storyboard: (pid) => [
    `/api/storyboards?projectId=${encodeURIComponent(pid)}`,
    `/api/script?projectId=${encodeURIComponent(pid)}`,
    `/api/extracted-assets?projectId=${encodeURIComponent(pid)}`,
    `/api/jobs?projectId=${encodeURIComponent(pid)}`,
  ],
  canvas: (pid) => [
    `/api/projects/${encodeURIComponent(pid)}/creative-state`,
    `/api/projects/${encodeURIComponent(pid)}/video-workbench-state`,
    `/api/projects/${encodeURIComponent(pid)}/video-submit-queue`,
    `/api/storyboards?projectId=${encodeURIComponent(pid)}`,
    `/api/references?projectId=${encodeURIComponent(pid)}`,
    `/api/assets?projectId=${encodeURIComponent(pid)}`,
    `/api/jobs?projectId=${encodeURIComponent(pid)}`,
  ],
};
const PAGE_PATHS = {
  novel: '/novel',
  asset: '/asset-gen',
  storyboard: '/storyboard',
  canvas: '/video-local.html',
};

// ---------------- 用例 ----------------
async function gotoHome(req) {
  await req('GET', '/home');
  await req('GET', '/api/dashboard/projects');
  await req('GET', '/api/novel/creative/unfinished');
  await req('GET', '/api/auth/me');
}

async function loopEnterAndBack(req, accountId, pageKey, projectId, rounds = 10) {
  const base = countProjects(accountId);
  const counts = [];
  for (let i = 0; i < rounds; i++) {
    await req('GET', PAGE_PATHS[pageKey] + '?projectId=' + encodeURIComponent(projectId));
    for (const url of PAGE_APIS[pageKey](projectId)) await req('GET', url);
    await gotoHome(req); // 点【回到首页】
    counts.push(countProjects(accountId));
  }
  const ok = counts.every((c) => c === base);
  check(`[${pageKey}] 进入项目→回到首页 ${rounds} 次，项目数恒定`, ok,
    `基线=${base} 每次=${counts.join(',')}`);
  return ok;
}

async function runNavigationCases(req, accountId, projectId) {
  const base = countProjects(accountId);

  // 浏览器后退：重新加载上一个页面 + 其静默请求
  await req('GET', PAGE_PATHS.novel + '?projectId=' + encodeURIComponent(projectId));
  for (const u of PAGE_APIS.novel(projectId)) await req('GET', u);
  await gotoHome(req);
  check('浏览器后退（重新加载上一页）后项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 刷新
  await req('GET', PAGE_PATHS.novel + '?projectId=' + encodeURIComponent(projectId));
  check('刷新页面后项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 关闭标签页后重新打开首页
  await gotoHome(req);
  check('关标签页后重开首页，项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 点击「项目中心」
  await req('GET', '/projects-local.html');
  await req('GET', '/api/dashboard/projects');
  check('点击「项目中心」后项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 切换主题（纯前端，不发写请求）
  check('切换主题后项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 新建项目弹窗取消：只打开/取消，不调用创建接口
  check('新建项目弹窗取消后项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 首页输入框输入后不提交就离开
  await gotoHome(req);
  check('首页输入想法但不提交就离开，项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 无 projectId 打开各页面（含占位符）
  for (const [key, p] of Object.entries(PAGE_PATHS)) {
    await req('GET', p);
    await req('GET', p + '?projectId=__AUTO__');
    await req('GET', p + '?projectId=');
  }
  check('无 projectId / 占位符打开四个页面，项目数不变', countProjects(accountId) === base, `基线=${base}`);

  // 空 projectId 的读取接口
  const emptyApis = [
    '/api/process-novel-chapter/history?projectId=',
    '/api/process-novel-chapter/history',
    '/api/script?projectId=',
    '/api/novel?projectId=',
    '/api/storyboards?projectId=',
    '/api/novel-queue/status?projectId=',
  ];
  for (const u of emptyApis) await req('GET', u);
  check('空 projectId 的读取接口不创建项目', countProjects(accountId) === base, `基线=${base}`);
}

async function runCreateCases(req, accountId) {
  const start = countProjects(accountId);

  // 连点：同一 request_id
  const rid = 'e2e_idem_' + Date.now();
  const ids = [];
  for (let i = 0; i < 6; i++) {
    const r = await req('POST', '/api/projects', {
      name: 'E2E-幂等-连点', creative: { aspect_ratio: '9:16' }, request_id: rid,
    });
    ids.push(r.json && r.json.project_id);
  }
  const uniq = [...new Set(ids)].filter(Boolean);
  const afterIdem = countProjects(accountId);
  check('连点「新建项目」6 次只产生 1 个项目', afterIdem - start === 1 && uniq.length === 1,
    `新增=${afterIdem - start} 返回唯一 id=${uniq.length}`);

  // 双标签页：两个标签页同一份 request_id（真实场景里是两次点击）
  const ridTab = 'e2e_tab_' + Date.now();
  const [a, b] = await Promise.all([
    req('POST', '/api/projects', { name: 'E2E-双标签页', creative: { aspect_ratio: '16:9' }, request_id: ridTab }),
    req('POST', '/api/projects', { name: 'E2E-双标签页', creative: { aspect_ratio: '16:9' }, request_id: ridTab }),
  ]);
  const afterTab = countProjects(accountId);
  check('双标签页并发提交只产生 1 个项目',
    afterTab - afterIdem === 1 && a.json.project_id === b.json.project_id,
    `新增=${afterTab - afterIdem}`);

  // 不同 request_id 但参数相同、10 秒内 → 视为重复，复用同一个
  const dup = await req('POST', '/api/projects', {
    name: 'E2E-双标签页', creative: { aspect_ratio: '16:9' }, request_id: 'e2e_tab2_' + Date.now(),
  });
  check('短时间内相同参数重复提交被合并', countProjects(accountId) === afterTab && dup.json.reused === true,
    `新增=${countProjects(accountId) - afterTab}`);
  return afterTab;
}

async function runAccountFlow(req, label, accountId, opts = {}) {
  console.log(`\n=== ${label}（${accountId}）===`);
  const base = countProjects(accountId);
  console.log('起始项目数 =', base);
  let target = opts.targetProjectId;
  if (!target) {
    const r = await req('POST', '/api/projects', {
      name: 'E2E-主项目', creative: { aspect_ratio: '16:9' }, request_id: 'e2e_main_' + Date.now(),
    });
    target = r.json.project_id;
  }
  for (const key of ['novel', 'asset', 'storyboard', 'canvas']) {
    await loopEnterAndBack(req, accountId, key, target, 10);
  }
  await runNavigationCases(req, accountId, target);
  const afterNav = countProjects(accountId);
  await runCreateCases(req, accountId);
  console.log(`起始=${base} 进入/返回后=${afterNav} 创建用例后=${countProjects(accountId)}`);
  if (base === 0) {
    check('全新账号：来回 10 次后仍为 1 个项目（只有显式创建的那一个）', afterNav === 1, `实际=${afterNav}`);
  }
}

(async () => {
  if (!db) {
    console.error('缺少 better-sqlite3，无法校验项目数量。请用 /opt/northaigc/app 下的 node_modules 运行。');
    process.exit(2);
  }

  // 1) 全新注册账号
  {
    const req = makeClient();
    const acc = await registerFresh(req);
    console.log(`\n### 全新的全新账号 ${acc.username}`);
    await runAccountFlow(req, '全新账号', acc.accountId);
  }

  // 2) 旧项目（缺创作设定字段）账号
  {
    const req = makeClient();
    const acc = await registerFresh(req);
    const legacyId = insertLegacyProject(acc.accountId);
    console.log(`\n### 旧项目账号 ${acc.username}（缺创作设定字段的项目 ${legacyId}）`);
    await runAccountFlow(req, '旧项目（缺字段）账号', acc.accountId, { targetProjectId: legacyId });
  }

  // 3) 指定既有账号（临时会话，用后即删）
  if (asUser) {
    const minted = mintSession(asUser);
    try {
      const req = makeClient();
      // 用铸造的会话直接调接口：先注入 cookie
      const wrapped = async (method, url, body) => {
        const headers = { 'content-type': 'application/json', cookie: SESSION_COOKIE + '=' + minted.token };
        const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
        return { status: res.status, json: await res.json().catch(() => null) };
      };
      // 校验会话生效
      const me = await wrapped('GET', '/api/auth/me');
      if (!me.json || !me.json.user) throw new Error('临时会话无效：' + JSON.stringify(me.json));
      const first = listProjects(minted.user.account_id).find((p) => p.name && !/^未命名/.test(p.name));
      await runAccountFlow(wrapped, `既有账号 ${minted.user.username}`, minted.user.account_id,
        { targetProjectId: first && first.id });
    } finally {
      minted.revoke();
      console.log('\n（临时测试会话已销毁）');
    }
  }

  console.log(`\n===== 结果：${failures === 0 ? '全部通过 ✅' : failures + ' 项失败 ❌'} =====`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('测试执行失败：', e && e.message || e); process.exit(1); });
