'use strict';

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const {
  db, now, uid, hashPassword, verifyPassword, hashApiKey,
  get, all, run,
} = require('./lib/db');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
// 后台接口禁止缓存，保证保存后列表能立刻读到最新配置。
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const PORT = Number(process.env.PORT || 5680);
const SESSION_HOURS = 12;

function ok(res, extra = {}) { res.json({ ok: true, ...extra }); }
function fail(res, message, status = 400) { res.status(status).json({ ok: false, error: String(message || '请求失败') }); }
function asyncRoute(fn) { return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next); }
function str(v, d = '') { return v === undefined || v === null ? d : String(v); }
function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function parseJson(s, fallback) { try { return JSON.parse(s); } catch (_) { return fallback; } }

// ---------- 登录会话 ----------
function readToken(req) {
  const header = str(req.headers['x-admin-token']);
  if (header) return header;
  const cookie = str(req.headers.cookie);
  const m = /(?:^|;\s*)na_admin_token=([^;]+)/.exec(cookie);
  return m ? decodeURIComponent(m[1]) : '';
}

function createSession(res, adminId) {
  const token = uid('sess_') + crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600 * 1000).toISOString();
  run('INSERT INTO admin_sessions(token, admin_id, expires_at, created_at) VALUES (?,?,?,?)',
    token, adminId, expiresAt, now());
  res.cookie('na_admin_token', token, {
    httpOnly: true, sameSite: 'lax', maxAge: SESSION_HOURS * 3600 * 1000,
    path: '/',
  });
  return token;
}

function auth(req, res, next) {
  const token = readToken(req);
  if (!token) return fail(res, '请先登录', 401);
  const session = get('SELECT * FROM admin_sessions WHERE token=?', token);
  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    return fail(res, '登录已过期，请重新登录', 401);
  }
  const admin = get('SELECT * FROM admin_users WHERE id=?', session.admin_id);
  if (!admin || admin.status !== 'active') return fail(res, '账号不可用', 403);
  req.admin = admin;
  req.token = token;
  next();
}

function superadminOnly(req, res, next) {
  if (req.admin.role !== 'superadmin') return fail(res, '仅超级管理员可执行此操作', 403);
  next();
}

// ---------- 积分账本：同时更新 na_wallet（宙斯AIGC 使用的表）与流水 ----------
function adjustCredits(accountId, delta, meta = {}) {
  const amount = Number(delta);
  if (!Number.isFinite(amount) || amount === 0) throw new Error('积分变动值无效');
  const tx = db.transaction(() => {
    let wallet = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
    if (!wallet) {
      run('INSERT INTO na_wallet(account_id, available_credits, updated_at) VALUES (?,0,?)', accountId, now());
      wallet = { available_credits: 0 };
    }
    const balance = Math.max(0, Number(wallet.available_credits || 0) + amount);
    run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', balance, now(), accountId);
    run(`INSERT INTO credit_ledger(id, account_id, delta, balance_after, type, reference, note, operator, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      uid('led_'), accountId, amount, balance,
      str(meta.type, 'adjust'), str(meta.reference), str(meta.note), str(meta.operator), now());
    return balance;
  });
  return tx();
}

function balanceOf(accountId) {
  const w = get('SELECT available_credits FROM na_wallet WHERE account_id=?', accountId);
  return w ? Number(w.available_credits || 0) : 0;
}

// ================= 公开接口 =================

app.post('/api/login', asyncRoute(async (req, res) => {
  const username = str(req.body?.username).trim();
  const password = str(req.body?.password);
  const newPassword = str(req.body?.newPassword);
  if (!username || !password) return fail(res, '请输入账号和密码');
  const admin = get('SELECT * FROM admin_users WHERE username=?', username);
  if (!admin || !verifyPassword(password, admin.password_hash)) return fail(res, '账号或密码错误', 401);
  if (admin.status !== 'active') return fail(res, '账号已被禁用', 403);
  if (admin.must_change_password) {
    if (!newPassword) return fail(res, '首次登录需要设置新密码', 428);
    if (String(newPassword).length < 8) return fail(res, '新密码至少 8 位');
    run('UPDATE admin_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=?',
      hashPassword(newPassword), now(), admin.id);
  }
  run('UPDATE admin_users SET last_login_at=? WHERE id=?', now(), admin.id);
  createSession(res, admin.id);
  ok(res, { admin: safeAdmin(get('SELECT * FROM admin_users WHERE id=?', admin.id)) });
}));

app.post('/api/logout', (req, res) => {
  const token = readToken(req);
  if (token) run('DELETE FROM admin_sessions WHERE token=?', token);
  res.clearCookie('na_admin_token', { path: '/' });
  ok(res);
});

app.get('/api/health', (_req, res) => ok(res, { service: 'northadmin', time: now() }));

// 支付回调：商户密钥未配置/未验签成功时绝不入账。
app.post('/api/pay/:provider/notify', asyncRoute(async (req, res) => {
  const provider = str(req.params.provider);
  if (!['wechat', 'alipay'].includes(provider)) return fail(res, '不支持的支付渠道', 404);
  const cfgRow = get('SELECT * FROM payment_configs WHERE provider=?', provider);
  const cfg = parseJson(cfgRow?.config, {});
  if (!cfgRow?.enabled || !cfg.api_v3_key && !cfg.app_private_key) {
    return res.status(501).json({ ok: false, error: '支付渠道尚未完成商户配置，回调未受理' });
  }
  // 验签实现需要接入商户证书/公钥；未验证签名的请求一律拒绝，防止伪造充值。
  return res.status(501).json({
    ok: false,
    error: '支付回调验签尚未启用：请提供商户证书并完成验签配置，或暂用管理员手动确认订单',
  });
}));

// ================= 以下接口需要管理员登录 =================
app.use('/api', auth);

function safeAdmin(a) {
  return {
    id: a.id, username: a.username, role: a.role, display_name: a.display_name,
    status: a.status, last_login_at: a.last_login_at,
    must_change_password: Number(a.must_change_password || 0),
    created_at: a.created_at,
  };
}

app.get('/api/me', (req, res) => ok(res, { admin: safeAdmin(req.admin) }));

app.post('/api/change-password', (req, res) => {
  const oldPassword = str(req.body?.oldPassword);
  const newPassword = str(req.body?.newPassword);
  if (!verifyPassword(oldPassword, req.admin.password_hash)) return fail(res, '原密码不正确');
  if (newPassword.length < 8) return fail(res, '新密码至少 8 位');
  run('UPDATE admin_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=?',
    hashPassword(newPassword), now(), req.admin.id);
  ok(res);
});

// ---------- 专业方法包（第三方 Skill）开关 ----------
// 只暴露模块开关与体量统计，不返回方法包原文（第三方内容仅服务端使用）。
const skillPack = require('../src/services/skillPackService');

app.get('/api/skill-packs', (_req, res) => {
  try {
    res.json({ ok: true, pack: skillPack.packMeta(), modules: skillPack.listModules(db) });
  } catch (e) { fail(res, e.message || '读取方法包配置失败'); }
});

app.post('/api/skill-packs/toggle', (req, res) => {
  const key = str(req.body?.key).trim();
  if (!key) return fail(res, '缺少模块 key');
  try {
    const enabled = req.body?.enabled === true || req.body?.enabled === 1 || req.body?.enabled === '1';
    const m = skillPack.setEnabled(db, key, enabled);
    res.json({ ok: true, module: m, updated_by: str(req.admin?.username, 'admin') });
  } catch (e) { fail(res, e.message || '更新失败'); }
});

app.post('/api/skill-packs/reset', (req, res) => {
  const key = str(req.body?.key).trim();
  if (!key) return fail(res, '缺少模块 key');
  try {
    const cur = skillPack.listModules(db).find((m) => m.key === key);
    if (!cur) return fail(res, '未知模块');
    res.json({ ok: true, module: skillPack.setEnabled(db, key, cur.default_enabled !== false) });
  } catch (e) { fail(res, e.message || '重置失败'); }
});

// ---------- 生图提示词审计（证据链，仅管理员可见）----------
// 记录每次资产生成服务端最终发给模型的完整提示词、风格来源、参考图、模型与提交号。
// 普通用户接口不暴露这张表；此处也不返回给非管理员会话。
app.get('/api/prompt-audit', (req, res) => {
  try {
    const limit = Math.max(1, Math.min(200, num(req.query.limit, 50)));
    const where = [];
    const args = [];
    const projectId = str(req.query.project_id).trim();
    const assetId = str(req.query.asset_id).trim();
    const accountId = str(req.query.account_id).trim();
    if (projectId) { where.push('project_id=?'); args.push(projectId); }
    if (assetId) { where.push('asset_id=?'); args.push(assetId); }
    if (accountId) { where.push('account_id=?'); args.push(accountId); }
    const rows = all(
      'SELECT * FROM na_prompt_audit ' + (where.length ? 'WHERE ' + where.join(' AND ') + ' ' : '')
      + 'ORDER BY created_at DESC LIMIT ?', ...args, limit
    ).map((r) => ({
      ...r,
      ref_ids: parseJson(r.ref_ids, []),
      removed: parseJson(r.removed_json, []),
    }));
    res.json({ ok: true, count: rows.length, rows });
  } catch (e) { fail(res, e.message || '读取提示词审计失败'); }
});

// ---------- 概览 ----------
app.get('/api/dashboard', (_req, res) => {
  const today = now().slice(0, 10);
  const userCount = get('SELECT COUNT(*) c FROM app_users').c;
  const adminCount = get('SELECT COUNT(*) c FROM admin_users').c;
  const totalCredits = get('SELECT COALESCE(SUM(available_credits),0) c FROM na_wallet').c;
  const modelCount = get("SELECT COUNT(*) c FROM ai_service_configs WHERE deleted_at IS NULL AND is_active=1").c;
  const keyCount = get("SELECT COUNT(*) c FROM api_keys WHERE status='active'").c;
  const ordersCount = get('SELECT COUNT(*) c FROM recharge_orders').c;
  const pendingOrders = get("SELECT COUNT(*) c FROM recharge_orders WHERE status='pending'").c;
  const todayCalls = get('SELECT COUNT(*) c FROM api_call_logs WHERE substr(created_at,1,10)=?', today).c;
  const paidAmount = get("SELECT COALESCE(SUM(amount_cny),0) c FROM recharge_orders WHERE status='paid'").c;
  const feedbackNew = get("SELECT COUNT(*) c FROM site_feedback WHERE status='new'").c;
  const recentOrders = all('SELECT * FROM recharge_orders ORDER BY created_at DESC LIMIT 6');
  const recentLedger = all('SELECT * FROM credit_ledger ORDER BY created_at DESC LIMIT 6');
  ok(res, {
    stats: {
      userCount, adminCount, totalCredits, modelCount, keyCount,
      ordersCount, pendingOrders, todayCalls, paidAmount, feedbackNew,
    },
    recentOrders, recentLedger,
  });
});

// ---------- 提示词 / 界面配置：云端为唯一数据源，本地镜像仅作读取兜底 ----------
const CONFIG_API = process.env.NA_CONFIG_API ||
  'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com/config';
const CONFIG_KEY = process.env.NA_CONFIG_KEY ||
  '169c0f307014235522c98ea24a8bc09e3c276d4d83101c99';

async function cloudConfig(path, method = 'GET', body) {
  const r = await fetch(CONFIG_API + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-config-key': CONFIG_KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('配置服务 HTTP ' + r.status));
  return d;
}
function mirrorPrompt(p) {
  run(`INSERT INTO na_config_prompts_local
    (id, category, code, name, content, variables, enabled, sort_order, updated_at, updated_by)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET category=excluded.category, name=excluded.name,
      content=excluded.content, variables=excluded.variables, enabled=excluded.enabled,
      sort_order=excluded.sort_order, updated_at=excluded.updated_at, updated_by=excluded.updated_by`,
    p.id, p.category, p.code, p.name, p.content, p.variables, p.enabled, p.sort_order, p.updated_at, p.updated_by);
}
function mirrorKv(k) {
  run(`INSERT INTO na_config_kv_local (key, value, description, updated_at, updated_by)
    VALUES (?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, description=excluded.description,
      updated_at=excluded.updated_at, updated_by=excluded.updated_by`,
    k.key, k.value, k.description, k.updated_at, k.updated_by);
}

app.get('/api/config/prompts', asyncRoute(async (_req, res) => {
  try {
    const d = await cloudConfig('/admin/prompts');
    ok(res, { items: d.items || [], source: 'cloud' });
  } catch (e) {
    ok(res, {
      items: all('SELECT * FROM na_config_prompts_local ORDER BY category, sort_order'),
      source: 'local', warning: e.message,
    });
  }
}));

app.post('/api/config/prompts', asyncRoute(async (req, res) => {
  const b = req.body || {};
  const code = str(b.code).trim();
  if (!code) return fail(res, '缺少模板 code');
  const isCreate = !str(b.id).trim();
  // 云端按 code upsert，格式校验必须覆盖所有保存路径（新增 + 编辑），避免写入非法 code。
  if (!/^[a-zA-Z0-9_]{2,64}$/.test(code)) {
    return fail(res, '标识 code 只能包含英文、数字、下划线，长度 2-64 位');
  }
  if (isCreate) {
    // 新增时若 code 已存在会静默覆盖旧模板，这里必须拦下。
    let dup = false;
    try {
      const cur = await cloudConfig('/admin/prompts');
      dup = (cur.items || []).some(it => String(it.code || '').toLowerCase() === code.toLowerCase());
    } catch (_) {
      dup = !!all('SELECT code FROM na_config_prompts_local WHERE lower(code)=lower(?) LIMIT 1', code)[0];
    }
    if (dup) return fail(res, `标识 ${code} 已存在：继续新增会覆盖原模板。请换一个唯一的 code，或直接编辑原模板`);
  }
  const p = {
    id: str(b.id).trim() || ('cfg_' + code.replace(/[^a-zA-Z0-9_-]/g, '_')),
    code,
    category: str(b.category, 'other'),
    name: str(b.name) || code,
    content: str(b.content),
    variables: typeof b.variables === 'string' ? b.variables : JSON.stringify(b.variables || []),
    enabled: b.enabled === false || b.enabled === '0' ? 0 : 1,
    sort_order: num(b.sort_order),
    updated_at: now(),
    updated_by: str(req.admin?.username, 'admin'),
  };
  await cloudConfig('/admin/prompt', 'POST', p);
  mirrorPrompt(p);
  ok(res, { source: 'cloud' });
}));

app.post('/api/config/prompts/delete', asyncRoute(async (req, res) => {
  const id = str(req.body?.id).trim();
  if (!id) return fail(res, '缺少 id');
  await cloudConfig('/admin/prompt-delete', 'POST', { id });
  run('DELETE FROM na_config_prompts_local WHERE id=?', id);
  ok(res);
}));

app.get('/api/config/kv', asyncRoute(async (_req, res) => {
  try {
    const d = await cloudConfig('/admin/kv');
    ok(res, { items: d.items || [], source: 'cloud' });
  } catch (e) {
    ok(res, {
      items: all('SELECT key, value, description, updated_at FROM na_config_kv_local').map(r => ({ ...r, value: parseJson(r.value, {}) })),
      source: 'local', warning: e.message,
    });
  }
}));

app.post('/api/config/kv', asyncRoute(async (req, res) => {
  const key = str(req.body?.key).trim();
  if (!key) return fail(res, '缺少 key');
  const k = {
    key,
    value: typeof req.body.value === 'string' ? req.body.value : JSON.stringify(req.body.value ?? {}),
    description: str(req.body.description),
    updated_at: now(),
    updated_by: str(req.admin?.username, 'admin'),
  };
  await cloudConfig('/admin/kv', 'POST', k);
  mirrorKv(k);
  ok(res, { source: 'cloud' });
}));

// ---------- 管理员账号 ----------
app.get('/api/admins', (_req, res) => ok(res, {
  items: all('SELECT * FROM admin_users ORDER BY created_at').map(safeAdmin),
}));

app.post('/api/admins', superadminOnly, (req, res) => {
  const username = str(req.body?.username).trim();
  const password = str(req.body?.password);
  if (!username || !/^[A-Za-z0-9_.-]{3,32}$/.test(username)) return fail(res, '账号需为 3-32 位字母、数字、下划线、点或短横线');
  if (get('SELECT 1 FROM admin_users WHERE username=?', username)) return fail(res, '账号已存在');
  if (password.length < 8) return fail(res, '密码至少 8 位');
  const id = uid('adm_');
  run(`INSERT INTO admin_users(id,username,password_hash,role,display_name,status,must_change_password,created_at,updated_at)
       VALUES (?,?,?,?,?,'active',1,?,?)`,
    id, username, hashPassword(password), str(req.body?.role, 'admin') === 'superadmin' ? 'superadmin' : 'admin',
    str(req.body?.display_name, username), now(), now());
  ok(res, { id });
});

app.put('/api/admins/:id', superadminOnly, (req, res) => {
  const a = get('SELECT * FROM admin_users WHERE id=?', req.params.id);
  if (!a) return fail(res, '管理员不存在', 404);
  if (a.username === 'admin' && str(req.body?.status) === 'disabled') return fail(res, '不能禁用初始超级管理员');
  const password = str(req.body?.password);
  if (password && password.length < 8) return fail(res, '密码至少 8 位');
  run(`UPDATE admin_users SET display_name=?, role=?, status=?, password_hash=?, updated_at=? WHERE id=?`,
    str(req.body?.display_name, a.display_name),
    str(req.body?.role, a.role) === 'superadmin' ? 'superadmin' : 'admin',
    str(req.body?.status, a.status) === 'disabled' ? 'disabled' : 'active',
    password ? hashPassword(password) : a.password_hash,
    now(), a.id);
  if (str(req.body?.status) === 'disabled') run('DELETE FROM admin_sessions WHERE admin_id=?', a.id);
  ok(res);
});

app.delete('/api/admins/:id', superadminOnly, (req, res) => {
  const a = get('SELECT * FROM admin_users WHERE id=?', req.params.id);
  if (!a) return fail(res, '管理员不存在', 404);
  if (a.id === req.admin.id) return fail(res, '不能删除当前登录账号');
  if (a.username === 'admin') return fail(res, '不能删除初始超级管理员');
  run('DELETE FROM admin_sessions WHERE admin_id=?', a.id);
  run('DELETE FROM admin_users WHERE id=?', a.id);
  ok(res);
});

// ---------- AI 模型通道（直接管理 宙斯AIGC 的 ai_service_configs） ----------
const MODEL_FIELDS = ['service_type', 'provider', 'name', 'base_url', 'api_key', 'model', 'default_model',
  'endpoint', 'query_endpoint', 'priority', 'is_default', 'is_active', 'api_protocol', 'settings'];

function modelItem(row) {
  return {
    ...row,
    models: parseJson(row.model, []),
    settings: parseJson(row.settings, {}),
  };
}

app.get('/api/models', (_req, res) => ok(res, {
  items: all('SELECT * FROM ai_service_configs WHERE deleted_at IS NULL ORDER BY service_type, priority DESC, id').map(modelItem),
}));

function normalizeModelBody(body) {
  const out = {};
  for (const f of MODEL_FIELDS) if (body[f] !== undefined) out[f] = body[f];
  if (Array.isArray(out.model)) out.model = JSON.stringify(out.model);
  if (out.settings && typeof out.settings !== 'string') out.settings = JSON.stringify(out.settings);
  out.priority = num(out.priority, 0);
  out.is_default = num(out.is_default, 0) ? 1 : 0;
  out.is_active = num(out.is_active, 1) ? 1 : 0;
  out.updated_at = now();
  return out;
}

function insertModel(fields) {
  const cols = Object.keys(fields);
  const vals = cols.map(c => fields[c]);
  run(`INSERT INTO ai_service_configs(${cols.join(',')},created_at) VALUES (${cols.map(() => '?').join(',')},?)`,
    ...vals, now());
  return get('SELECT last_insert_rowid() id').id;
}

app.post('/api/models', (req, res) => {
  const fields = normalizeModelBody(req.body || {});
  if (!str(fields.name).trim()) return fail(res, '请填写通道名称');
  if (!str(fields.service_type).trim()) return fail(res, '请选择服务类型');
  fields.created_at = now();
  // created_at 已由 insertModel 补，移除避免重复列
  delete fields.created_at;
  const id = insertModel(fields);
  ok(res, { id });
});

app.put('/api/models/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT 1 FROM ai_service_configs WHERE id=? AND deleted_at IS NULL', id)) return fail(res, '通道不存在', 404);
  const fields = normalizeModelBody(req.body || {});
  const cols = Object.keys(fields);
  run(`UPDATE ai_service_configs SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`, ...cols.map(c => fields[c]), id);
  ok(res);
});

app.delete('/api/models/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT 1 FROM ai_service_configs WHERE id=? AND deleted_at IS NULL', id)) return fail(res, '通道不存在', 404);
  run('UPDATE ai_service_configs SET deleted_at=?, is_active=0 WHERE id=?', now(), id);
  ok(res);
});

app.post('/api/models/:id/test', asyncRoute(async (req, res) => {
  const cfg = get('SELECT * FROM ai_service_configs WHERE id=? AND deleted_at IS NULL', Number(req.params.id));
  if (!cfg) return fail(res, '通道不存在', 404);
  const base = str(cfg.base_url).replace(/\/+$/, '');
  if (!base) return fail(res, '未配置 API 地址');
  const url = /\/v\d+$/.test(base) ? base + '/models' : base + '/v1/models';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${str(cfg.api_key)}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    const text = (await response.text()).slice(0, 400);
    ok(res, {
      status: response.status,
      latency_ms: Date.now() - started,
      reachable: response.ok,
      preview: text,
    });
  } catch (e) {
    ok(res, { status: 0, reachable: false, latency_ms: Date.now() - started, preview: String(e.message || e) });
  } finally {
    clearTimeout(timer);
  }
}));

app.get('/api/model-mappings', (_req, res) => ok(res, {
  items: all('SELECT * FROM ai_model_map ORDER BY service_type, key'),
}));

app.post('/api/model-mappings', (req, res) => {
  const key = str(req.body?.key).trim();
  if (!key) return fail(res, '请填写映射 key');
  if (get('SELECT 1 FROM ai_model_map WHERE key=?', key)) return fail(res, '映射 key 已存在');
  run(`INSERT INTO ai_model_map(key,service_type,config_id,model_override,description,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?)`,
    key, str(req.body?.service_type, 'text'), num(req.body?.config_id, 0) || null,
    str(req.body?.model_override), str(req.body?.description), now(), now());
  ok(res);
});

app.put('/api/model-mappings/:key', (req, res) => {
  const key = req.params.key;
  if (!get('SELECT 1 FROM ai_model_map WHERE key=?', key)) return fail(res, '映射不存在', 404);
  run(`UPDATE ai_model_map SET service_type=?, config_id=?, model_override=?, description=?, updated_at=? WHERE key=?`,
    str(req.body?.service_type, 'text'), num(req.body?.config_id, 0) || null,
    str(req.body?.model_override), str(req.body?.description), now(), key);
  ok(res);
});

app.delete('/api/model-mappings/:key', (req, res) => {
  run('DELETE FROM ai_model_map WHERE key=?', req.params.key);
  ok(res);
});

// ---------- API 接入 ----------
app.get('/api/api-keys', (_req, res) => ok(res, {
  items: all('SELECT id,name,key_prefix,user_id,permissions,quota_credits,used_credits,status,last_used_at,created_at,updated_at FROM api_keys ORDER BY created_at DESC'),
}));

app.post('/api/api-keys', (req, res) => {
  const name = str(req.body?.name).trim();
  if (!name) return fail(res, '请填写 Key 名称');
  const raw = 'nask_' + crypto.randomBytes(24).toString('hex');
  const id = uid('key_');
  run(`INSERT INTO api_keys(id,name,key_hash,key_prefix,user_id,permissions,quota_credits,used_credits,status,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,0,'active',?,?)`,
    id, name, hashApiKey(raw), raw.slice(0, 12),
    str(req.body?.user_id), JSON.stringify(Array.isArray(req.body?.permissions) ? req.body.permissions : []),
    num(req.body?.quota_credits, 0), now(), now());
  // 明文只返回这一次
  ok(res, { id, key: raw });
});

app.put('/api/api-keys/:id', (req, res) => {
  const k = get('SELECT * FROM api_keys WHERE id=?', req.params.id);
  if (!k) return fail(res, 'Key 不存在', 404);
  run(`UPDATE api_keys SET name=?, user_id=?, permissions=?, quota_credits=?, status=?, updated_at=? WHERE id=?`,
    str(req.body?.name, k.name), str(req.body?.user_id, k.user_id),
    JSON.stringify(Array.isArray(req.body?.permissions) ? req.body.permissions : parseJson(k.permissions, [])),
    num(req.body?.quota_credits, k.quota_credits),
    str(req.body?.status, k.status) === 'disabled' ? 'disabled' : 'active', now(), k.id);
  ok(res);
});

app.delete('/api/api-keys/:id', (req, res) => {
  run('DELETE FROM api_keys WHERE id=?', req.params.id);
  run('DELETE FROM api_call_logs WHERE api_key_id=?', req.params.id);
  ok(res);
});

app.get('/api/api-logs', (req, res) => ok(res, {
  items: all('SELECT * FROM api_call_logs ORDER BY created_at DESC LIMIT 300'),
}));

// ---------- 平台用户与积分 ----------
function userItem(u) {
  return { ...u, balance: balanceOf(u.account_id) };
}

app.get('/api/users', (_req, res) => ok(res, {
  // 不返回 password_hash：前端注册用户的密码哈希不应出现在任何接口响应里。
  items: all('SELECT id,username,display_name,email,phone,status,account_id,note,created_at,updated_at FROM app_users ORDER BY created_at DESC').map(userItem),
}));

app.post('/api/users', (req, res) => {
  const username = str(req.body?.username).trim();
  if (!username) return fail(res, '请填写用户名');
  if (get('SELECT 1 FROM app_users WHERE username=?', username)) return fail(res, '用户名已存在');
  const id = uid('usr_');
  const accountId = uid('acc_');
  const initial = num(req.body?.initial_credits, 0);
  const tx = db.transaction(() => {
    run(`INSERT INTO app_users(id,username,display_name,email,phone,status,account_id,note,created_at,updated_at)
         VALUES (?,?,?,?,?,'active',?,?,?,?)`,
      id, username, str(req.body?.display_name, username), str(req.body?.email), str(req.body?.phone),
      accountId, str(req.body?.note), now(), now());
    run('INSERT INTO na_wallet(account_id, available_credits, updated_at) VALUES (?,?,?)', accountId, initial, now());
    if (initial) {
      run(`INSERT INTO credit_ledger(id,account_id,delta,balance_after,type,reference,note,operator,created_at)
           VALUES (?,?,?,?,'adjust','','初始积分',?,?)`, uid('led_'), accountId, initial, initial, req.admin.username, now());
    }
  });
  tx();
  ok(res, { id, account_id: accountId });
});

app.put('/api/users/:id', (req, res) => {
  const u = get('SELECT * FROM app_users WHERE id=?', req.params.id);
  if (!u) return fail(res, '用户不存在', 404);
  run(`UPDATE app_users SET display_name=?, email=?, phone=?, status=?, note=?, updated_at=? WHERE id=?`,
    str(req.body?.display_name, u.display_name), str(req.body?.email, u.email), str(req.body?.phone, u.phone),
    str(req.body?.status, u.status) === 'disabled' ? 'disabled' : 'active',
    str(req.body?.note, u.note), now(), u.id);
  ok(res);
});

// 重置平台用户密码：与主站共用 scrypt 哈希格式，重置后旧会话立即失效。
app.post('/api/users/:id/password', (req, res) => {
  const u = get('SELECT * FROM app_users WHERE id=?', req.params.id);
  if (!u) return fail(res, '用户不存在', 404);
  const newPassword = str(req.body?.password);
  if (newPassword.length < 8) return fail(res, '新密码至少 8 位');
  const tx = db.transaction(() => {
    run('UPDATE app_users SET password_hash=?, updated_at=? WHERE id=?',
      hashPassword(newPassword), now(), u.id);
    run('DELETE FROM site_sessions WHERE user_id=?', u.id);
  });
  tx();
  ok(res);
});

app.post('/api/users/:id/points', (req, res) => {
  const u = get('SELECT * FROM app_users WHERE id=?', req.params.id);
  if (!u) return fail(res, '用户不存在', 404);
  const delta = num(req.body?.delta);
  if (!delta) return fail(res, '请输入积分变动值');
  const balance = adjustCredits(u.account_id, delta, {
    type: str(req.body?.type, 'adjust'),
    note: str(req.body?.note, '管理员调整'),
    operator: req.admin.username,
  });
  ok(res, { balance });
});

app.delete('/api/users/:id', (req, res) => {
  const u = get('SELECT * FROM app_users WHERE id=?', req.params.id);
  if (!u) return fail(res, '用户不存在', 404);
  if (u.account_id === 'acc_northaigc_local') return fail(res, '不能删除 宙斯AIGC 原始本地账户');
  run('DELETE FROM app_users WHERE id=?', u.id);
  ok(res);
});

app.get('/api/ledger', (req, res) => {
  const accountId = str(req.query.account_id);
  const rows = accountId
    ? all('SELECT * FROM credit_ledger WHERE account_id=? ORDER BY created_at DESC LIMIT 500', accountId)
    : all('SELECT * FROM credit_ledger ORDER BY created_at DESC LIMIT 500');
  ok(res, { items: rows });
});

// ---------- 充值套餐 ----------
app.get('/api/packages', (_req, res) => ok(res, {
  items: all('SELECT * FROM recharge_packages ORDER BY sort_order, created_at'),
}));

app.post('/api/packages', (req, res) => {
  const name = str(req.body?.name).trim();
  const credits = num(req.body?.credits);
  const price = num(req.body?.price_cny);
  if (!name || credits <= 0 || price <= 0) return fail(res, '请填写有效的套餐名称、积分和金额');
  const id = uid('pkg_');
  run(`INSERT INTO recharge_packages(id,name,credits,price_cny,bonus_credits,status,sort_order,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    id, name, credits, price, num(req.body?.bonus_credits),
    str(req.body?.status, 'active') === 'disabled' ? 'disabled' : 'active',
    num(req.body?.sort_order), now(), now());
  ok(res, { id });
});

app.put('/api/packages/:id', (req, res) => {
  const p = get('SELECT * FROM recharge_packages WHERE id=?', req.params.id);
  if (!p) return fail(res, '套餐不存在', 404);
  run(`UPDATE recharge_packages SET name=?, credits=?, price_cny=?, bonus_credits=?, status=?, sort_order=?, updated_at=? WHERE id=?`,
    str(req.body?.name, p.name), num(req.body?.credits, p.credits), num(req.body?.price_cny, p.price_cny),
    num(req.body?.bonus_credits, p.bonus_credits),
    str(req.body?.status, p.status) === 'disabled' ? 'disabled' : 'active',
    num(req.body?.sort_order, p.sort_order), now(), p.id);
  ok(res);
});

app.delete('/api/packages/:id', (req, res) => {
  run('DELETE FROM recharge_packages WHERE id=?', req.params.id);
  ok(res);
});

// ---------- 充值配置（收款码 / 客服） ----------
app.get('/api/recharge-config', (_req, res) => {
  const map = {};
  all("SELECT key,value FROM na_config WHERE key LIKE 'recharge_%'").forEach((r) => {
    map[String(r.key).replace('recharge_', '')] = r.value;
  });
  ok(res, { config: map });
});

app.patch('/api/recharge-config', (req, res) => {
  const body = req.body || {};
  const allowed = ['qr_wechat', 'qr_alipay', 'customer_wechat', 'payee_note'];
  const stmt = db.prepare('INSERT OR REPLACE INTO na_config(key,value,updated_at) VALUES (?,?,?)');
  allowed.forEach((k) => { if (body[k] !== undefined) stmt.run('recharge_' + k, str(body[k]), now()); });
  ok(res);
});

// ---------- 兑换码（SDK 码） ----------
app.get('/api/redeem-codes', (_req, res) => ok(res, {
  items: all('SELECT * FROM redeem_codes ORDER BY created_at DESC LIMIT 500'),
}));

app.post('/api/redeem-codes', (req, res) => {
  const credits = num(req.body?.credits);
  if (credits <= 0) return fail(res, '请填写有效的积分面额');
  const count = Math.min(200, Math.max(1, Math.floor(num(req.body?.count, 1))));
  const prefix = (str(req.body?.prefix, 'NA').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NA').slice(0, 8);
  const batch = str(req.body?.batch).trim() || ('B' + Date.now().toString(36).toUpperCase());
  const note = str(req.body?.note).trim();
  const expiresAt = str(req.body?.expires_at).trim();
  const genCode = () => {
    const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
    return `${prefix}-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  };
  const insert = db.prepare(`INSERT INTO redeem_codes
    (id,code,credits,status,batch,note,expires_at,used_by,used_account_id,used_at,created_at,updated_at)
    VALUES (?,?,?,'active',?,?,?, '', '', '', ?, ?)`);
  const codes = [];
  const tx = db.transaction(() => {
    for (let i = 0; i < count; i += 1) {
      let code = genCode();
      while (get('SELECT 1 FROM redeem_codes WHERE code=?', code)) code = genCode();
      insert.run(uid('rc_'), code, credits, batch, note, expiresAt, now(), now());
      codes.push(code);
    }
  });
  try { tx(); } catch (e) { return fail(res, '生成失败：' + e.message); }
  ok(res, { codes, batch, count });
});

// 按套餐面额批量生成：每个在售套餐各生成 count 组
app.post('/api/redeem-codes/batch-by-packages', (req, res) => {
  const count = Math.min(100, Math.max(1, Math.floor(num(req.body?.count, 10))));
  const prefix = (str(req.body?.prefix, 'NA').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NA').slice(0, 8);
  const pkgs = all("SELECT name,credits,bonus_credits FROM recharge_packages WHERE status='active' ORDER BY sort_order, created_at");
  if (!pkgs.length) return fail(res, '请先配置充值套餐');
  const batch = 'PKG' + Date.now().toString(36).toUpperCase();
  const genCode = () => {
    const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
    return `${prefix}-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  };
  const insert = db.prepare(`INSERT INTO redeem_codes
    (id,code,credits,status,batch,note,expires_at,used_by,used_account_id,used_at,created_at,updated_at)
    VALUES (?,?,?,'active',?,?,?,'','','',?,?)`);
  const created = [];
  const tx = db.transaction(() => {
    pkgs.forEach((p) => {
      const credits = Number(p.credits) + Number(p.bonus_credits || 0);
      for (let i = 0; i < count; i += 1) {
        let code = genCode();
        while (get('SELECT 1 FROM redeem_codes WHERE code=?', code)) code = genCode();
        insert.run(uid('rc_'), code, credits, batch, p.name, '', now(), now());
        created.push({ code, credits });
      }
    });
  });
  try { tx(); } catch (e) { return fail(res, '生成失败：' + e.message); }
  ok(res, { count: created.length, groups: pkgs.length, batch });
});

// 已使用的兑换码：按原面额重新生成一张可用码（旧码保留用于追溯）
app.post('/api/redeem-codes/:id/regenerate', (req, res) => {
  const row = get('SELECT * FROM redeem_codes WHERE id=?', req.params.id);
  if (!row) return fail(res, '兑换码不存在', 404);
  if (row.status !== 'used') return fail(res, '仅已使用的兑换码需要重新生成');
  const genCode = () => {
    const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
    return `NA-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  };
  let code = genCode();
  while (get('SELECT 1 FROM redeem_codes WHERE code=?', code)) code = genCode();
  const newId = uid('rc_');
  run(`INSERT INTO redeem_codes
    (id,code,credits,status,batch,note,expires_at,used_by,used_account_id,used_at,created_at,updated_at)
    VALUES (?,?,?,'active',?,?,?,'','','',?,?)`,
    newId, code, row.credits, row.batch, row.note, row.expires_at, now(), now());
  ok(res, { id: newId, code, credits: row.credits });
});

app.patch('/api/redeem-codes/:id', (req, res) => {
  const row = get('SELECT * FROM redeem_codes WHERE id=?', req.params.id);
  if (!row) return fail(res, '兑换码不存在', 404);
  if (row.status === 'used') return fail(res, '已使用的兑换码不能修改');
  const status = str(req.body?.status, row.status) === 'disabled' ? 'disabled' : 'active';
  run('UPDATE redeem_codes SET status=?, note=?, expires_at=?, updated_at=? WHERE id=?',
    status, str(req.body?.note, row.note), str(req.body?.expires_at, row.expires_at), now(), row.id);
  ok(res);
});

app.delete('/api/redeem-codes/:id', (req, res) => {
  const row = get('SELECT * FROM redeem_codes WHERE id=?', req.params.id);
  if (row && row.status === 'used') return fail(res, '已使用的兑换码不能删除');
  run('DELETE FROM redeem_codes WHERE id=?', req.params.id);
  ok(res);
});

// ---------- 充值订单 ----------
app.get('/api/orders', (_req, res) => ok(res, {
  items: all('SELECT * FROM recharge_orders ORDER BY created_at DESC LIMIT 500'),
}));

app.post('/api/orders', (req, res) => {
  const u = get('SELECT * FROM app_users WHERE id=?', str(req.body?.user_id));
  if (!u) return fail(res, '请选择有效用户');
  const pkg = get('SELECT * FROM recharge_packages WHERE id=?', str(req.body?.package_id));
  if (!pkg) return fail(res, '请选择有效套餐');
  const method = str(req.body?.pay_method, 'manual');
  if (method !== 'manual') {
    const cfg = get('SELECT * FROM payment_configs WHERE provider=?', method);
    if (!cfg?.enabled) return fail(res, `${method === 'wechat' ? '微信支付' : '支付宝'}尚未配置商户资料，暂不能发起在线支付`);
  }
  const id = uid('ord_');
  const orderNo = 'RC' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
  run(`INSERT INTO recharge_orders(id,order_no,user_id,account_id,package_id,credits,amount_cny,pay_method,status,note,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,'pending',?,?,?)`,
    id, orderNo, u.id, u.account_id, pkg.id,
    num(pkg.credits) + num(pkg.bonus_credits), num(pkg.price_cny), method, str(req.body?.note), now(), now());
  ok(res, { id, order_no: orderNo });
});

app.post('/api/orders/:id/confirm', (req, res) => {
  const o = get('SELECT * FROM recharge_orders WHERE id=?', req.params.id);
  if (!o) return fail(res, '订单不存在', 404);
  if (o.status === 'paid') return fail(res, '订单已到账，请勿重复确认');
  if (o.status === 'cancelled' || o.status === 'refunded') return fail(res, '订单已关闭');
  adjustCredits(o.account_id, num(o.credits), {
    type: 'recharge', reference: o.order_no,
    note: str(req.body?.note, '管理员确认充值'), operator: req.admin.username,
  });
  run(`UPDATE recharge_orders SET status='paid', paid_at=?, transaction_id=?, operator=?, note=?, updated_at=? WHERE id=?`,
    now(), str(req.body?.transaction_id, str(o.transaction_id)), req.admin.username,
    str(req.body?.note, o.note), now(), o.id);
  ok(res);
});

app.post('/api/orders/:id/cancel', (req, res) => {
  const o = get('SELECT * FROM recharge_orders WHERE id=?', req.params.id);
  if (!o) return fail(res, '订单不存在', 404);
  if (o.status === 'paid') return fail(res, '已到账订单不能取消，请使用积分扣减');
  run(`UPDATE recharge_orders SET status='cancelled', operator=?, updated_at=? WHERE id=?`,
    req.admin.username, now(), o.id);
  ok(res);
});

// ---------- 支付配置 ----------
app.get('/api/pay-configs', (_req, res) => ok(res, {
  items: all('SELECT provider, enabled, config, updated_at, updated_by FROM payment_configs').map(r => ({
    ...r, config: parseJson(r.config, {}),
  })),
}));

app.put('/api/pay-configs/:provider', (req, res) => {
  const provider = str(req.params.provider);
  if (!['wechat', 'alipay'].includes(provider)) return fail(res, '不支持的支付渠道', 404);
  const cfg = parseJson(get('SELECT config FROM payment_configs WHERE provider=?', provider)?.config, {});
  const next = { ...cfg, ...(req.body?.config || {}) };
  run('UPDATE payment_configs SET enabled=?, config=?, updated_at=?, updated_by=? WHERE provider=?',
    num(req.body?.enabled, 0) ? 1 : 0, JSON.stringify(next), now(), req.admin.username, provider);
  ok(res);
});

// ---------- 积分定价 / 换算 ----------
app.get('/api/pricing', (_req, res) => ok(res, {
  items: all('SELECT * FROM pricing_rules ORDER BY service_type, model'),
}));

app.post('/api/pricing', (req, res) => {
  const model = str(req.body?.model).trim();
  if (!model) return fail(res, '请填写模型名称');
  if (get('SELECT 1 FROM pricing_rules WHERE service_type=? AND model=?', str(req.body?.service_type, 'text'), model)) {
    return fail(res, '该模型的定价规则已存在');
  }
  const id = uid('prc_');
  run(`INSERT INTO pricing_rules(id,service_type,model,credits_per_unit,unit,enabled,updated_at) VALUES (?,?,?,?,?,1,?)`,
    id, str(req.body?.service_type, 'text'), model, num(req.body?.credits_per_unit, 1),
    str(req.body?.unit, 'call'), now());
  ok(res, { id });
});

app.put('/api/pricing/:id', (req, res) => {
  if (!get('SELECT 1 FROM pricing_rules WHERE id=?', req.params.id)) return fail(res, '规则不存在', 404);
  run(`UPDATE pricing_rules SET service_type=?, model=?, credits_per_unit=?, unit=?, enabled=?, updated_at=? WHERE id=?`,
    str(req.body?.service_type, 'text'), str(req.body?.model), num(req.body?.credits_per_unit, 1),
    str(req.body?.unit, 'call'), num(req.body?.enabled, 1) ? 1 : 0, now(), req.params.id);
  ok(res);
});

app.delete('/api/pricing/:id', (req, res) => {
  run('DELETE FROM pricing_rules WHERE id=?', req.params.id);
  ok(res);
});

// ---------- 用户反馈 ----------
app.get('/api/feedback', (req, res) => {
  const status = str(req.query.status).trim();
  const category = str(req.query.category).trim();
  const filters = [];
  const params = [];
  if (status) { filters.push('status=?'); params.push(status); }
  if (category) { filters.push('category=?'); params.push(category); }
  const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
  const items = all(`SELECT * FROM site_feedback${where} ORDER BY created_at DESC LIMIT 300`, ...params);
  ok(res, { items });
});

app.post('/api/feedback/:id', (req, res) => {
  const item = get('SELECT * FROM site_feedback WHERE id=?', req.params.id);
  if (!item) return fail(res, '反馈不存在', 404);
  const allowed = new Set(['new', 'processing', 'fixed', 'ignored']);
  const status = req.body?.status === undefined ? item.status : str(req.body.status);
  if (!allowed.has(status)) return fail(res, '处理状态无效');
  const reply = req.body?.reply === undefined ? item.reply : str(req.body.reply).slice(0, 1000);
  run('UPDATE site_feedback SET status=?, reply=?, operator=?, updated_at=? WHERE id=?',
    status, reply, req.admin?.username || '', now(), item.id);
  ok(res);
});

// ---------- 接口与模型调用日志 ----------
app.get('/api/request-logs', auth, (req, res) => {
  const apiLog = require('../src/services/apiLog.js');
  ok(res, {
    items: apiLog.list({
      limit: num(req.query.limit, 200),
      kind: str(req.query.kind),
      q: str(req.query.q),
    }),
  });
});

// ---------- 静态资源与错误处理 ----------
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: 0 }));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return fail(res, '接口不存在', 404);
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use((err, _req, res, _next) => {
  console.error('[NorthAdmin]', err);
  if (!res.headersSent) fail(res, err?.message || '服务器内部错误', 500);
});

// 已并入主站进程（挂载在 /admin），仅在独立运行时才监听端口
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[NorthAdmin] 管理后台已启动：http://0.0.0.0:${PORT}`);
    console.log(`[NorthAdmin] 共享数据库：${require('./lib/db').DB_PATH}`);
  });
}

module.exports = app;
