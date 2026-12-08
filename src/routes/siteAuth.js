'use strict';

// NorthAIGC 前端用户体系：注册 / 登录 / 积分余额 / 充值下单。
// 与 NorthAdmin 共用 app_users、na_wallet、recharge_packages、recharge_orders、credit_ledger。
const express = require('express');
const crypto = require('crypto');

const COOKIE = 'na_site_token';
const uid = (p) => p + crypto.randomBytes(12).toString('hex');
const now = () => new Date().toISOString();
const str = (v, d = '') => v === undefined || v === null ? d : String(v);

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(plain, stored) {
  try {
    const [algo, salt, hash] = String(stored || '').split('$');
    if (algo !== 'scrypt' || !salt || !hash) return false;
    const a = crypto.scryptSync(String(plain), salt, 64);
    const b = Buffer.from(hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (_) { return false; }
}

function initSiteAuth(db, log) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_attempts (
      key TEXT NOT NULL,
      kind TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      fail_count INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (key, kind)
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON site_sessions(user_id);
    CREATE TABLE IF NOT EXISTS app_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      account_id TEXT NOT NULL UNIQUE,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS credit_ledger (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      type TEXT NOT NULL,
      reference TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      operator TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recharge_packages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      credits REAL NOT NULL,
      price_cny REAL NOT NULL,
      bonus_credits REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recharge_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL DEFAULT '',
      account_id TEXT NOT NULL,
      package_id TEXT NOT NULL DEFAULT '',
      credits REAL NOT NULL,
      amount_cny REAL NOT NULL,
      pay_method TEXT NOT NULL DEFAULT 'manual',
      status TEXT NOT NULL DEFAULT 'pending',
      paid_at TEXT NOT NULL DEFAULT '',
      transaction_id TEXT NOT NULL DEFAULT '',
      operator TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS redeem_codes (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      credits REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      batch TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL DEFAULT '',
      used_by TEXT NOT NULL DEFAULT '',
      used_account_id TEXT NOT NULL DEFAULT '',
      used_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_redeem_codes_status ON redeem_codes(status, created_at);
    CREATE TABLE IF NOT EXISTS payment_configs (
      provider TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      config TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS site_feedback (
      id TEXT PRIMARY KEY,
      visitor_id TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL DEFAULT '',
      account_id TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'bug',
      content TEXT NOT NULL DEFAULT '',
      page_url TEXT NOT NULL DEFAULT '',
      project_id TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      reply TEXT NOT NULL DEFAULT '',
      operator TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_status ON site_feedback(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_feedback_visitor ON site_feedback(visitor_id, created_at);
  `);
  const cols = db.prepare('PRAGMA table_info(app_users)').all().map(c => c.name);
  if (!cols.includes('password_hash')) db.exec("ALTER TABLE app_users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''");

  // 初始登录账号：绑定到内置本地账户，登录后可直接看到已有项目与积分。
  // 默认用户名 north / 密码 northaigc2026。
  // 只在首次创建（或历史数据缺密码哈希）时写入默认密码；绝不覆盖用户已修改的密码。
  // 应急重置：启动时设置环境变量 NA_RESET_NORTH_PASSWORD=1。
  try {
    const localAccount = 'acc_northaigc_local';
    const defaultPass = hashPassword('northaigc2026');
    const forceReset = process.env.NA_RESET_NORTH_PASSWORD === '1';
    const north = db.prepare('SELECT * FROM app_users WHERE username=?').get('north');
    if (north) {
      // 历史数据可能没有密码哈希，此时补齐；否则保持原密码不变。
      if (forceReset || !north.password_hash) {
        db.prepare("UPDATE app_users SET password_hash=?, status='active', updated_at=? WHERE id=?")
          .run(defaultPass, now(), north.id);
        if (forceReset && log) log.warn?.('[siteAuth] 已按 NA_RESET_NORTH_PASSWORD=1 强制重置 north 密码为默认值');
      }
    } else {
      const owner = db.prepare('SELECT * FROM app_users WHERE account_id=?').get(localAccount);
      if (owner) {
        // 本地账户已被其他用户名占用：改用 north 登录，保留原有项目与积分；已有密码时不覆盖。
        const ownerPass = (forceReset || !owner.password_hash) ? defaultPass : owner.password_hash;
        db.prepare("UPDATE app_users SET username='north', display_name=CASE WHEN display_name='' THEN 'NorthAIGC 管理员' ELSE display_name END, password_hash=?, status='active', updated_at=? WHERE id=?")
          .run(ownerPass, now(), owner.id);
        if (log) log.info?.(`[siteAuth] 已将本地账户登录名调整为 north（原 ${owner.username}）`);
      } else {
        db.prepare(`INSERT INTO app_users(id,username,display_name,email,phone,status,account_id,note,password_hash,created_at,updated_at)
          VALUES (?,?,?,?,?,'active',?,?,?,?,?)`).run(
          uid('usr_'), 'north', 'NorthAIGC 管理员', '', '', localAccount, '系统初始账号',
          defaultPass, now(), now(),
        );
      }
    }
    const users = db.prepare('SELECT username, account_id, length(password_hash) AS plen, status FROM app_users').all();
    if (log) log.info?.('[siteAuth] 登录用户：' + JSON.stringify(users));
    // 清理诊断期间创建的临时账号
    const diag = db.prepare('SELECT account_id FROM app_users WHERE username=?').get('diag_user_01');
    if (diag) {
      db.prepare('DELETE FROM credit_ledger WHERE account_id=?').run(diag.account_id);
      db.prepare('DELETE FROM na_wallet WHERE account_id=?').run(diag.account_id);
      db.prepare('DELETE FROM site_sessions WHERE user_id IN (SELECT id FROM app_users WHERE username=?)').run('diag_user_01');
      db.prepare('DELETE FROM app_users WHERE username=?').run('diag_user_01');
    }
  } catch (e) {
    if (log) log.error?.('[siteAuth] 初始化登录账号失败：' + e.message);
  }

  // 默认充值套餐：固定比例 1 元 = 10 积分，共 8 档。
  // 通过 na_config 标记只执行一次；已存在同批 seed 套餐会被替换，自定义套餐不受影响。
  try {
    const fixKey = 'datafix_packages_ratio_20261203_v3';
    const done = db.prepare('SELECT value FROM na_config WHERE key=?').get(fixKey);
    if (!done) {
      const tiers = [
        ['100 积分', 100, 0, 10],
        ['500 积分', 500, 0, 50],
        ['1,000 积分', 1000, 0, 100],
        ['5,000 积分', 5000, 0, 500],
        ['8,000 积分', 8000, 0, 800],
        ['10,000 积分', 10000, 0, 1000],
        ['30,000 积分', 30000, 0, 3000],
        ['50,000 积分', 50000, 0, 5000],
      ];
      db.prepare("DELETE FROM recharge_packages WHERE id LIKE 'pkg_seed_%'").run();
      const insert = db.prepare(`INSERT INTO recharge_packages
        (id,name,credits,price_cny,bonus_credits,status,sort_order,created_at,updated_at)
        VALUES (?,?,?,?,?,'active',?,?,?)`);
      tiers.forEach(([name, credits, bonus, price], i) => {
        insert.run(`pkg_seed_${i + 1}`, name, credits, price, bonus, i + 1, now(), now());
      });
      db.prepare('INSERT OR REPLACE INTO na_config(key,value,updated_at) VALUES (?,?,?)').run(fixKey, '1', now());
    }
  } catch (_) {}

  // 默认演示兑换码：方便开箱即用；后台可停用或删除。使用 OR IGNORE，重启不会覆盖已用状态。
  try {
    const demoCodes = [
      ['NORTHAIGC-DEMO-2026', 1000],
      ['NORTHAIGC-VIP-5000', 5000],
      ['SDK-TRIAL-500', 500],
    ];
    const insert = db.prepare(`INSERT OR IGNORE INTO redeem_codes
      (id,code,credits,status,batch,note,expires_at,used_by,used_account_id,used_at,created_at,updated_at)
      VALUES (?,?,?,'active','默认','演示兑换码','','','','',?,?)`);
    demoCodes.forEach(([code, credits]) => insert.run(uid('rc_'), code, credits, now(), now()));
  } catch (_) {}

  // 一次性数据修正：清理充值功能联调期间产生的测试流水/订单，把本机账户恢复到 7030.3。
  // 通过 na_config 标记保证只执行一次，之后正常充值不再受影响。
  try {
    const fixKey = 'datafix_reset_balance_20261203_v2';
    const done = db.prepare('SELECT value FROM na_config WHERE key=?').get(fixKey);
    if (!done) {
      const accountId = 'acc_northaigc_local';
      const since = '2026-12-03T03:00:00.000Z';
      db.prepare('INSERT OR IGNORE INTO na_wallet(account_id,available_credits,updated_at) VALUES(?,7030.3,?)').run(accountId, now());
      db.prepare('UPDATE na_wallet SET available_credits=7030.3, updated_at=? WHERE account_id=?').run(now(), accountId);
      db.prepare('DELETE FROM credit_ledger WHERE account_id=? AND created_at >= ?').run(accountId, since);
      db.prepare('DELETE FROM recharge_orders WHERE account_id=? AND created_at >= ?').run(accountId, since);
      // 恢复演示兑换码为可用，页面标注的兑换码仍然有效
      db.prepare("UPDATE redeem_codes SET status='active', used_by='', used_account_id='', used_at='' WHERE code IN ('NORTHAIGC-DEMO-2026','SDK-TRIAL-500','NORTHAIGC-VIP-5000')").run();
      db.prepare('INSERT OR REPLACE INTO na_config(key,value,updated_at) VALUES (?,?,?)').run(fixKey, '1', now());
    }
  } catch (_) {}

  // 一次性数据修正（v3）：再次清理测试充值余额与充值/兑换流水，恢复到 7030.3。
  try {
    const fixKey3 = 'datafix_reset_balance_20261203_v3';
    const done3 = db.prepare('SELECT value FROM na_config WHERE key=?').get(fixKey3);
    if (!done3) {
      const accountId = 'acc_northaigc_local';
      db.prepare('INSERT OR IGNORE INTO na_wallet(account_id,available_credits,updated_at) VALUES(?,7030.3,?)').run(accountId, now());
      db.prepare('UPDATE na_wallet SET available_credits=7030.3, updated_at=? WHERE account_id=?').run(now(), accountId);
      db.prepare("DELETE FROM credit_ledger WHERE account_id=? AND type IN ('recharge','redeem')").run(accountId);
      db.prepare('DELETE FROM recharge_orders WHERE account_id=?').run(accountId);
      db.prepare('INSERT OR REPLACE INTO na_config(key,value,updated_at) VALUES (?,?,?)').run(fixKey3, '1', now());
    }
  } catch (_) {}

  // 初始化兑换码：按每个在售套餐面额各生成 10 组，方便后台直接发放。只执行一次。
  try {
    const seedKey = 'datafix_seed_codes_per_pkg_20261203';
    const seeded = db.prepare('SELECT value FROM na_config WHERE key=?').get(seedKey);
    if (!seeded) {
      const pkgs = db.prepare("SELECT name,credits,bonus_credits FROM recharge_packages WHERE status='active' ORDER BY sort_order, created_at").all();
      const genCode = () => {
        const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
        return `NA-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
      };
      const exists = db.prepare('SELECT 1 FROM redeem_codes WHERE code=?');
      const insert = db.prepare(`INSERT INTO redeem_codes
        (id,code,credits,status,batch,note,expires_at,used_by,used_account_id,used_at,created_at,updated_at)
        VALUES (?,?,?,'active','初始批量',?,'','','','',?,?)`);
      const tx = db.transaction(() => {
        pkgs.forEach((p) => {
          const credits = Number(p.credits) + Number(p.bonus_credits || 0);
          for (let i = 0; i < 10; i += 1) {
            let code = genCode();
            while (exists.get(code)) code = genCode();
            insert.run(uid('rc_'), code, credits, p.name, now(), now());
          }
        });
      });
      tx();
      db.prepare('INSERT OR REPLACE INTO na_config(key,value,updated_at) VALUES (?,?,?)').run(seedKey, '1', now());
    }
  } catch (_) {}

  if (log) log.info?.('[siteAuth] 用户体系已就绪');
}

// 纯解析：从 Cookie 解析出当前用户并挂到 req.siteUser，不再写 globalThis。
// 真正的作用域隔离由 app.js 的 requestContext.runWithUser 完成。
function accountFromRequest(req, db) {
  const cookie = String(req.headers.cookie || '');
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(cookie);
  if (!m) { req.siteUser = null; return null; }
  let token;
  try { token = decodeURIComponent(m[1]); } catch (_) { token = m[1]; }
  const s = db.prepare('SELECT * FROM site_sessions WHERE token=?').get(token);
  if (!s || new Date(s.expires_at).getTime() < Date.now()) { req.siteUser = null; return null; }
  const u = db.prepare('SELECT * FROM app_users WHERE id=?').get(s.user_id);
  if (!u || u.status !== 'active' || !u.password_hash) { req.siteUser = null; return null; }
  req.siteUser = {
    id: u.id, username: u.username, display_name: u.display_name || u.username, account_id: u.account_id,
  };
  return u.account_id;
}

function userFromRequest(req, db) {
  if (req && Object.prototype.hasOwnProperty.call(req, 'siteUser')) return req.siteUser;
  accountFromRequest(req, db);
  return req.siteUser || null;
}

function createSiteAuthRouter({ db, log }) {
  const router = express.Router();
  const get = (s, ...a) => db.prepare(s).get(...a);
  const all = (s, ...a) => db.prepare(s).all(...a);
  const run = (s, ...a) => db.prepare(s).run(...a);
  const ok = (res, extra = {}) => res.json({ success: true, ok: true, ...extra });
  const fail = (res, msg, status = 400) => res.status(status).json({ success: false, ok: false, error: String(msg) });
  const balance = (accountId) => {
    const w = get('SELECT available_credits FROM na_wallet WHERE account_id=?', accountId);
    return w ? Number(w.available_credits || 0) : 0;
  };

  // 当前账户一律从请求上下文取：登录用户用其 account_id；未登录请求保持
  // 原有行为落到本机测试账户 acc_northaigc_local（页面层仍由登录门禁引导登录）。
  const requestContext = require('../services/requestContext.js');
  const LOCAL_ACCOUNT = 'acc_northaigc_local';
  const currentAccountId = () => requestContext.currentAccountId(LOCAL_ACCOUNT);
  const currentSiteUser = () => requestContext.currentUser() || null;

  // 写入钱包余额并记一条积分流水
  function creditWallet(accountId, credits, meta = {}) {
    const amount = Number(credits) || 0;
    const w = get('SELECT available_credits FROM na_wallet WHERE account_id=?', accountId);
    const next = (w ? Number(w.available_credits) || 0 : 0) + amount;
    if (w) run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', next, now(), accountId);
    else run('INSERT INTO na_wallet(account_id,available_credits,updated_at) VALUES(?,?,?)', accountId, next, now());
    run(`INSERT INTO credit_ledger(id,account_id,delta,balance_after,type,reference,note,operator,created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      uid('cled_'), accountId, amount, next, meta.type || 'recharge',
      str(meta.reference), str(meta.note), str(meta.operator), now());
    return next;
  }

  function requireUser(req, res, next) {
    const u = userFromRequest(req, db);
    if (!u) return fail(res, '请先登录', 401);
    req.siteUser = u;
    next();
  }

  // 线上 HTTPS 时给 Cookie 加 Secure；本地 HTTP 开发自动省略，避免登录后 Cookie 被丢弃。
  const secureCookie = () => process.env.NA_COOKIE_SECURE === '1'
    || String(process.env.NODE_ENV || '') === 'production'
    || process.env.HTTPS === 'true';
  function startSession(res, user) {
    const token = uid('site_') + crypto.randomBytes(16).toString('hex');
    const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    run('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES (?,?,?,?)', token, user.id, expires, now());
    res.cookie(COOKIE, token, {
      httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600 * 1000,
      path: '/', secure: secureCookie(),
    });
  }

  // 保留词：不允许注册为这些系统账号名（大小写不敏感）。
  const RESERVED_USERNAMES = new Set(['admin', 'root', 'system', 'support', 'administrator', 'test', 'null', 'undefined']);
  const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    || req.ip || req.socket?.remoteAddress || 'unknown';

  // 同一 IP 对登录/注册接口的限频：每分钟最多 10 次。
  function rateLimited(req, res, kind) {
    const key = `${kind}:${clientIp(req)}`;
    const row = get('SELECT * FROM auth_attempts WHERE key=? AND kind=?', key, 'rate');
    const minute = Math.floor(Date.now() / 60000);
    if (!row || row.window_start !== minute) {
      run(`INSERT INTO auth_attempts(key,kind,window_start,fail_count,locked_until) VALUES(?,'rate',?,1,0)
           ON CONFLICT(key,kind) DO UPDATE SET window_start=excluded.window_start, fail_count=1, locked_until=0`,
        key, minute);
      return false;
    }
    if (row.fail_count >= 10) return true;
    run(`UPDATE auth_attempts SET fail_count=fail_count+1 WHERE key=? AND kind=?`, key, 'rate');
    return false;
  }
  // 同一用户名+IP 连续失败 5 次锁定 15 分钟。
  function isLocked(username, ip) {
    const row = get('SELECT locked_until FROM auth_attempts WHERE key=? AND kind=?', `${username}:${ip}`, 'login');
    return !!row && row.locked_until > Date.now();
  }
  function recordLoginFail(username, ip) {
    const key = `${username}:${ip}`;
    const row = get('SELECT * FROM auth_attempts WHERE key=? AND kind=?', key, 'login');
    const count = (row?.fail_count || 0) + 1;
    const lockedUntil = count >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
    run(`INSERT INTO auth_attempts(key,kind,window_start,fail_count,locked_until) VALUES(?,'login',?,?,?)
         ON CONFLICT(key,kind) DO UPDATE SET fail_count=excluded.fail_count, locked_until=excluded.locked_until`,
      key, Date.now(), count, lockedUntil);
    return count;
  }
  function clearLoginFail(username, ip) {
    run("DELETE FROM auth_attempts WHERE key=? AND kind='login'", `${username}:${ip}`);
  }

  router.post('/auth/register', (req, res) => {
    if (rateLimited(req, res, 'register')) return fail(res, '操作过于频繁，请稍后再试', 429);
    const username = str(req.body?.username).trim();
    const password = str(req.body?.password);
    const lower = username.toLowerCase();
    // 用户名：4-20 位字母、数字、下划线；保留词禁用。
    if (!/^[A-Za-z0-9_]{4,20}$/.test(username)) return fail(res, '用户名需为 4-20 位字母、数字或下划线');
    if (RESERVED_USERNAMES.has(lower)) return fail(res, '该用户名为系统保留，请更换');
    // 密码：至少 8 位，同时含字母和数字，且不能与用户名相同。
    if (password.length < 8) return fail(res, '密码至少 8 位');
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return fail(res, '密码需同时包含字母和数字');
    if (password.toLowerCase() === lower) return fail(res, '密码不能与用户名相同');
    // 大小写不敏感唯一：查小写匹配。
    if (get('SELECT 1 FROM app_users WHERE lower(username)=?', lower)) return fail(res, '用户名已被使用');
    const id = uid('usr_');
    const accountId = uid('acc_');
    const bonus = 1000;
    const tx = db.transaction(() => {
      run(`INSERT INTO app_users(id,username,display_name,email,phone,status,account_id,note,password_hash,created_at,updated_at)
           VALUES (?,?,?,?,?,'active',?,?,?,?,?)`,
        id, lower, str(req.body?.display_name, username), str(req.body?.email), str(req.body?.phone),
        accountId, '前端注册用户', hashPassword(password), now(), now());
      run('INSERT INTO na_wallet(account_id, available_credits, updated_at) VALUES (?,?,?)', accountId, bonus, now());
      run(`INSERT INTO credit_ledger(id,account_id,delta,balance_after,type,reference,note,operator,created_at)
           VALUES (?,?,?,?,'register','','注册赠送积分',?,?)`, uid('led_'), accountId, bonus, bonus, lower, now());
    });
    try { tx(); } catch (e) {
      // 唯一索引兜底：并发连点只创建一个账号。
      if (/UNIQUE/i.test(e.message)) return fail(res, '用户名已被使用');
      return fail(res, '注册失败：' + e.message);
    }
    const user = { id, username: lower, display_name: username, account_id: accountId };
    startSession(res, user);
    ok(res, { user: { ...user, balance: bonus } });
  });

  router.post('/auth/login', (req, res) => {
    if (rateLimited(req, res, 'login')) return fail(res, '操作过于频繁，请稍后再试', 429);
    const username = str(req.body?.username).trim();
    const password = str(req.body?.password);
    const lower = username.toLowerCase();
    const ip = clientIp(req);
    if (isLocked(lower, ip)) return fail(res, '登录失败次数过多，请 15 分钟后再试', 429);
    const u = get('SELECT * FROM app_users WHERE lower(username)=?', lower);
    if (!u || !u.password_hash || !verifyPassword(password, u.password_hash)) {
      recordLoginFail(lower, ip);
      return fail(res, '用户名或密码错误', 401);
    }
    if (u.status !== 'active') return fail(res, '账号已被禁用', 403);
    clearLoginFail(lower, ip);
    const user = { id: u.id, username: u.username, display_name: u.display_name || u.username, account_id: u.account_id };
    startSession(res, user);
    ok(res, { user: { ...user, balance: balance(u.account_id) } });
  });

  router.post('/auth/logout', (req, res) => {
    const cookie = String(req.headers.cookie || '');
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(cookie);
    if (m) run('DELETE FROM site_sessions WHERE token=?', decodeURIComponent(m[1]));
    res.clearCookie(COOKIE, { path: '/' });
    if (req) req.siteUser = null;
    ok(res);
  });

  router.get('/auth/me', (req, res) => {
    const u = userFromRequest(req, db);
    if (!u) return ok(res, { user: null });
    ok(res, { user: { ...u, balance: balance(u.account_id) } });
  });

  // 修改密码：需验证旧密码；成功后让该用户其他所有会话失效（保留当前会话）。
  router.post('/auth/change-password', (req, res) => {
    const u = userFromRequest(req, db);
    if (!u) return fail(res, '请先登录', 401);
    const oldPass = str(req.body?.old_password);
    const newPass = str(req.body?.new_password);
    if (newPass.length < 8) return fail(res, '新密码至少 8 位');
    if (!/[A-Za-z]/.test(newPass) || !/\d/.test(newPass)) return fail(res, '新密码需同时包含字母和数字');
    if (newPass.toLowerCase() === String(u.username || '').toLowerCase()) return fail(res, '新密码不能与用户名相同');
    const row = get('SELECT password_hash FROM app_users WHERE id=?', u.id);
    if (!row || !verifyPassword(oldPass, row.password_hash)) return fail(res, '旧密码不正确', 400);
    // 解析当前会话 token，改密后删除该用户其余会话。
    const cookie = String(req.headers.cookie || '');
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(cookie);
    let currentToken = '';
    try { currentToken = m ? decodeURIComponent(m[1]) : ''; } catch (_) { currentToken = m ? m[1] : ''; }
    const tx = db.transaction(() => {
      run('UPDATE app_users SET password_hash=?, updated_at=? WHERE id=?', hashPassword(newPass), now(), u.id);
      run('DELETE FROM site_sessions WHERE user_id=? AND token<>?', u.id, currentToken);
    });
    try { tx(); } catch (e) { return fail(res, '修改失败：' + e.message); }
    ok(res, { message: '密码已修改，其他设备需重新登录' });
  });

  router.get('/recharge/packages', (_req, res) => ok(res, {
    items: all("SELECT id,name,credits,price_cny,bonus_credits FROM recharge_packages WHERE status='active' ORDER BY sort_order, created_at"),
  }));

  // 收款码 / 客服配置（由后台维护，公开读取给充值页使用）
  router.get('/recharge/config', (_req, res) => {
    const map = {};
    all("SELECT key,value FROM na_config WHERE key IN ('recharge_qr_wechat','recharge_qr_alipay','recharge_customer_wechat','recharge_payee_note')")
      .forEach((r) => { map[r.key] = r.value; });
    ok(res, {
      wechat_qr: map.recharge_qr_wechat || '',
      alipay_qr: map.recharge_qr_alipay || '',
      customer_wechat: map.recharge_customer_wechat || '',
      payee_note: map.recharge_payee_note || '',
    });
  });

  router.get('/recharge/orders', (req, res) => {
    const accountId = currentAccountId();
    const items = all('SELECT order_no,credits,amount_cny,pay_method,status,created_at,paid_at FROM recharge_orders WHERE account_id=? ORDER BY created_at DESC LIMIT 50', accountId);
    ok(res, { items, balance: balance(accountId) });
  });

  router.post('/recharge/orders', (req, res) => {
    const pkg = get("SELECT * FROM recharge_packages WHERE id=? AND status='active'", str(req.body?.package_id));
    if (!pkg) return fail(res, '套餐不存在或已停用');
    const method = str(req.body?.pay_method, 'manual');
    if (method !== 'manual' && method !== 'demo') {
      const cfg = get('SELECT enabled FROM payment_configs WHERE provider=?', method);
      if (!cfg?.enabled) return fail(res, '在线支付尚未开通，请先使用管理员确认方式');
    }
    const accountId = currentAccountId();
    const user = currentSiteUser();
    const orderNo = 'RC' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
    const totalCredits = Number(pkg.credits) + Number(pkg.bonus_credits || 0);
    const id = uid('ord_');
    run(`INSERT INTO recharge_orders(id,order_no,user_id,account_id,package_id,credits,amount_cny,pay_method,status,note,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,'pending',?,?,?)`,
      id, orderNo, user ? user.id : '', accountId, pkg.id,
      totalCredits, Number(pkg.price_cny), method, str(req.body?.note), now(), now());
    // 体验支付仅用于本地联调，默认关闭；只有显式设置 RECHARGE_DEMO_PAY=1 才会立即到账。
    // 线上默认走「扫码付款 → 管理员核实 → 发放 CDK」流程，不会一点击就到账。
    if (method === 'demo' && process.env.RECHARGE_DEMO_PAY === '1') {
      const nextBalance = creditWallet(accountId, totalCredits, {
        type: 'recharge', reference: orderNo, operator: 'demo',
        note: `充值到账 · ${pkg.name}（体验支付）`,
      });
      run("UPDATE recharge_orders SET status='paid', paid_at=?, operator=?, updated_at=? WHERE id=?", now(), 'demo', now(), id);
      return ok(res, { order_no: orderNo, status: 'paid', credits: totalCredits, balance: nextBalance });
    }
    ok(res, { order_no: orderNo, status: 'pending', credits: totalCredits, balance: balance(accountId) });
  });

  // SDK / 兑换码兑换积分
  router.post('/recharge/redeem', (req, res) => {
    // 兑换频率限制：同一 IP 每分钟最多 10 次，防暴力枚举兑换码。
    if (rateLimited(req, res, 'redeem')) return fail(res, '操作过于频繁，请稍后再试', 429);
    const code = str(req.body?.code).trim().toUpperCase();
    if (!code) return fail(res, '请输入兑换码');
    const row = get('SELECT * FROM redeem_codes WHERE code=?', code);
    if (!row) return fail(res, '兑换码无效', 404);
    if (row.status !== 'active') return fail(res, '该兑换码已被使用或已停用');
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return fail(res, '兑换码已过期');
    const accountId = currentAccountId();
    const user = currentSiteUser();
    const credits = Number(row.credits) || 0;
    let nextBalance = 0;
    const tx = db.transaction(() => {
      const changed = run("UPDATE redeem_codes SET status='used', used_by=?, used_account_id=?, used_at=?, updated_at=? WHERE id=? AND status='active'",
        user ? (user.display_name || user.username) : '本机账号', accountId, now(), now(), row.id);
      if (!changed.changes) throw new Error('该兑换码已被使用');
      nextBalance = creditWallet(accountId, credits, {
        type: 'redeem', reference: code, note: `SDK码兑换 ${credits} 积分`,
      });
    });
    try { tx(); } catch (e) { return fail(res, e.message || '兑换失败'); }
    ok(res, { credits, balance: nextBalance, message: `兑换成功，已到账 ${credits} 积分` });
  });

  // ---------- 用户反馈：不合理 / 不协调 / Bug / 建议 ----------
  const FEEDBACK_CATEGORIES = new Set(['unreasonable', 'inconsistent', 'bug', 'suggestion', 'other']);
  router.post('/feedback', (req, res) => {
    const category = str(req.body?.category, 'bug');
    if (!FEEDBACK_CATEGORIES.has(category)) return fail(res, '反馈分类无效');
    const content = str(req.body?.content).trim();
    if (!content) return fail(res, '请先描述遇到的问题');
    if (content.length > 2000) return fail(res, '反馈内容请控制在 2000 字以内');
    const u = userFromRequest(req, db);
    const id = uid('fb_');
    const ts = now();
    run(`INSERT INTO site_feedback
      (id,visitor_id,user_id,username,account_id,category,content,page_url,project_id,user_agent,status,reply,operator,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'new','','',?,?)`,
      id,
      str(req.body?.visitor_id).slice(0, 64),
      u ? u.id : '',
      u ? (u.display_name || u.username) : str(req.body?.username).slice(0, 64),
      u ? u.account_id : '',
      category,
      content,
      str(req.body?.page_url).slice(0, 500),
      str(req.body?.project_id).slice(0, 100),
      str(req.headers['user-agent']).slice(0, 300),
      ts, ts);
    ok(res, {
      id,
      message: '已收到反馈，我们会先记录再安排修复。可在反馈窗口查看处理状态。',
    });
  });

  router.get('/feedback/mine', (req, res) => {
    const u = userFromRequest(req, db);
    const visitorId = str(req.query.visitor_id).slice(0, 64);
    if (!u && !visitorId) return ok(res, { items: [] });
    const items = u
      ? all('SELECT id,category,content,page_url,status,reply,created_at,updated_at FROM site_feedback WHERE user_id=? ORDER BY created_at DESC LIMIT 30', u.id)
      : all('SELECT id,category,content,page_url,status,reply,created_at,updated_at FROM site_feedback WHERE visitor_id=? ORDER BY created_at DESC LIMIT 30', visitorId);
    ok(res, { items });
  });

  return router;
}

module.exports = { initSiteAuth, accountFromRequest, userFromRequest, createSiteAuthRouter };
