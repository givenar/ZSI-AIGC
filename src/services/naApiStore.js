// 宙斯AIGC 自有 API 数据层：替代原站 /api/*，全部落在本地 SQLite。
// 字段命名与原站前端保持一致，做到前端零改动 1:1。
const crypto = require('crypto');
const styleService = require('./styleService.js');

const uid = (prefix = '') => prefix + crypto.randomBytes(10).toString('hex');
const now = () => new Date().toISOString();
// 小说转剧本队列任务类型（调度器与接口共用，避免字符串漂移）
const NOVEL_QUEUE_KIND = 'novel:chapter';
const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const stringify = (v) => JSON.stringify(v == null ? null : v);

// 创作设定：只允许这些枚举值，风格内容不信任前端（服务端按 key 从配置生成快照）
const VALID_RATIOS = ['16:9', '9:16'];
const VALID_BACKGROUNDS = ['遵循原文', '中国古装', '中国现代', '外国古装', '外国现代'];
const VALID_LAYOUTS = ['station', 'text'];
const DEFAULT_CREATIVE = {
  aspect_ratio: '16:9', style_key: '3d_anime', story_background: '遵循原文',
  storyboard_layout_mode: 'station', settings_version: 1,
};
// 创建幂等台账是否已建（每进程只需建一次）
let _projectRequestTableReady = false;

function createStore(db) {
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);

  // 创作设定字段是否已迁移（兼容未迁移的库：缺列时退回旧 INSERT，不崩溃）
  let _creativeCols = null;
  function hasCreativeColumns() {
    if (_creativeCols === null) {
      try {
        const cols = db.prepare('PRAGMA table_info(na_projects)').all().map((c) => c.name);
        _creativeCols = cols.includes('style_key') && cols.includes('aspect_ratio');
      } catch (_) { _creativeCols = false; }
    }
    return _creativeCols;
  }

  // 规范化创作设定：前端只可传枚举值；风格档案快照由服务端生成，忽略前端传来的内容。
  function buildCreativeRow(creative) {
    const c = creative || {};
    const ratio = VALID_RATIOS.indexOf(c.aspect_ratio) >= 0 ? c.aspect_ratio : DEFAULT_CREATIVE.aspect_ratio;
    const bg = VALID_BACKGROUNDS.indexOf(c.story_background) >= 0 ? c.story_background : DEFAULT_CREATIVE.story_background;
    const layout = VALID_LAYOUTS.indexOf(c.storyboard_layout_mode) >= 0 ? c.storyboard_layout_mode : DEFAULT_CREATIVE.storyboard_layout_mode;
    const known = styleService.listStyles().some((s) => s.key === c.style_key);
    const key = known ? c.style_key : styleService.loadPresets().default_key;
    const snapshot = JSON.stringify(styleService.getStyle(key));
    return {
      aspect_ratio: ratio, style_key: key, style_snapshot: snapshot,
      story_background: bg, storyboard_layout_mode: layout, settings_version: 1,
    };
  }

  function projectCreative(p) {
    if (!p || !p.style_key) return { ...DEFAULT_CREATIVE, style_snapshot: null };
    let snap = null;
    try { snap = p.style_snapshot ? JSON.parse(p.style_snapshot) : null; } catch (_) {}
    return {
      aspect_ratio: p.aspect_ratio || DEFAULT_CREATIVE.aspect_ratio,
      style_key: p.style_key,
      style_snapshot: snap,
      story_background: p.story_background || DEFAULT_CREATIVE.story_background,
      storyboard_layout_mode: p.storyboard_layout_mode || DEFAULT_CREATIVE.storyboard_layout_mode,
      settings_version: Number(p.settings_version) || 1,
    };
  }

  function insertProject(id, name, acc, creative) {
    const cr = buildCreativeRow(creative);
    const ts = now();
    const nm = name || '未命名项目';
    if (hasCreativeColumns()) {
      run(`INSERT INTO na_projects(id,name,account_id,creative_state,settings,created_at,updated_at,aspect_ratio,style_key,style_snapshot,story_background,storyboard_layout_mode,settings_version)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, nm, acc, '{}', '{}', ts, ts,
        cr.aspect_ratio, cr.style_key, cr.style_snapshot, cr.story_background, cr.storyboard_layout_mode, cr.settings_version);
    } else {
      run('INSERT INTO na_projects(id,name,account_id,creative_state,settings,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
        id, nm, acc, '{}', '{}', ts, ts);
    }
  }

  // 演示账户积分余额：默认 7657.3。
  // 旧版本默认值是 100000，这里做一次性迁移，避免已有账户仍显示旧余额。
  const DEMO_CREDITS = 7657.3;
  try {
    run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE available_credits=?', DEMO_CREDITS, now(), 100000);
  } catch (_) {}

  // ---------- 账号 / 钱包 ----------
  // 当前账户从请求级上下文取（AsyncLocalStorage），并发请求互不串号；
  // 未登录请求保持原有行为回退到本机测试账户 acc_northaigc_local。
  const requestContext = require('./requestContext.js');
  const ACCOUNT_ID = 'acc_northaigc_local';
  function currentAccountId() { return requestContext.currentAccountId(ACCOUNT_ID); }

  // ---- 归属校验辅助 ----
  // 项目是否属于当前用户：不存在或不属于都返回 false（调用方按 404 处理，避免泄露存在性）。
  function isProjectOwner(projectId, accountId) {
    if (!projectId) return false;
    const acc = accountId || currentAccountId();
    const r = get('SELECT account_id FROM na_projects WHERE id=?', projectId);
    return !!r && r.account_id === acc;
  }
  // 通用：某表的某行是否属于当前用户（行不存在也返回 false）。
  function isRowOwner(table, id, accountId) {
    if (!id) return false;
    const acc = accountId || currentAccountId();
    try {
      const r = get(`SELECT account_id FROM "${table}" WHERE id=?`, id);
      return !!r && r.account_id === acc;
    } catch (_) { return false; }
  }
  function session() {
    const accountId = currentAccountId();
    const user = requestContext.currentUser();
    let w = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
    if (!w) {
      run('INSERT INTO na_wallet(account_id,available_credits,updated_at) VALUES(?,?,?)', accountId, DEMO_CREDITS, now());
      w = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
    }
    return {
      authenticated: true,
      account: user
        ? { id: user.id, role: 'user', username: user.username }
        : { id: accountId, role: 'user', username: 'northaigc' },
      wallet: { id: accountId, available_credits: w.available_credits },
      account_id: accountId,
      remaining_credits: w.available_credits,
    };
  }
  function billingSummary() {
    const s = session();
    return { wallet: s.wallet, account_id: s.account_id, remaining_credits: s.remaining_credits };
  }
  function creditBalance() {
    const w = get('SELECT available_credits FROM na_wallet WHERE account_id=?', currentAccountId());
    return w ? Number(w.available_credits || 0) : 0;
  }
  function recordLedger(accountId, delta, balanceAfter, type, reference, note) {
    try {
      run(
        'INSERT INTO credit_ledger(id,account_id,delta,balance_after,type,reference,note,operator,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        uid('cled_'), accountId, Number(delta) || 0, Number(balanceAfter) || 0,
        String(type || ''), String(reference == null ? '' : reference), String(note || ''), '', now()
      );
    } catch (_) {}
  }

  function chargeCredits(amount, meta = {}) {
    const accountId = currentAccountId();
    const w = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
    const next = Math.max(0, (w ? w.available_credits : 0) - Number(amount || 0));
    run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', next, now(), accountId);
    recordLedger(accountId, -Math.abs(Number(amount) || 0), next,
      meta.type || 'video_generation', meta.reference || '', meta.note || '视频生成扣费');
    return next;
  }

  // ---------- 资产生图计费（一图一扣，失败可退）----------
  // 以 job.id 作为唯一扣费凭据：同一个任务重试/轮询复用同一条记录，避免重复扣费。
  let imageBillingReady = false;
  function ensureImageBilling() {
    if (imageBillingReady) return;
    run(`CREATE TABLE IF NOT EXISTS image_billing (
      gen_ref TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      credits REAL NOT NULL DEFAULT 0,
      refunded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT,
      refunded_at TEXT
    )`);
    imageBillingReady = true;
  }
  function getImageBilling(ref) {
    ensureImageBilling();
    return get('SELECT * FROM image_billing WHERE gen_ref=?', String(ref || ''));
  }
  // 返回 {ok:false, insufficient:true} 时不扣费；重复调用返回 idempotent，不重复扣。
  // 付款账号优先取项目所有者：自动续跑（变体等主版、站位延续）不在用户请求上下文里，
  // 只靠 currentAccountId() 会记到默认账号头上。
  function chargeImageCredits(ref, amount, note, projectId) {
    ensureImageBilling();
    const key = String(ref || '');
    if (!key) return { ok: false, error: '缺少扣费凭据' };
    const exist = getImageBilling(key);
    if (exist) return { ok: true, idempotent: true, balance: creditBalance(), charged: 0 };
    let accountId = currentAccountId();
    try {
      const owner = projectId ? findProjectRow(projectId) : null;
      if (owner && owner.account_id) accountId = String(owner.account_id);
    } catch (_) {}
    const price = Math.max(0, Number(amount) || 0);
    const w = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
    const balance = w ? Number(w.available_credits || 0) : 0;
    if (balance < price) return { ok: false, insufficient: true, balance, needed: price };
    if (price > 0) {
      const next = balance - price;
      run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', next, now(), accountId);
      recordLedger(accountId, -price, next, 'image_generation', key, note || '资产生图扣费');
      run('INSERT OR IGNORE INTO image_billing(gen_ref,account_id,credits,refunded,created_at) VALUES(?,?,?,0,?)',
        key, accountId, price, now());
      return { ok: true, charged: price, balance: next };
    }
    // 价格为 0（免费档）也记一条 0 元凭据，保证退款判断与幂等语义一致。
    run('INSERT OR IGNORE INTO image_billing(gen_ref,account_id,credits,refunded,created_at) VALUES(?,?,?,0,?)',
      key, accountId, 0, now());
    return { ok: true, charged: 0, balance };
  }
  // 幂等退款：同一凭据最多退一次；失败/取消/超时都走这里。
  function refundImageCredits(ref, reason) {
    ensureImageBilling();
    const key = String(ref || '');
    const row = key ? getImageBilling(key) : null;
    if (!row || Number(row.refunded) === 1) return { ok: true, refunded: false, credits: 0 };
    const credits = Math.max(0, Number(row.credits) || 0);
    run('UPDATE image_billing SET refunded=1, refunded_at=? WHERE gen_ref=? AND refunded=0', now(), key);
    if (credits <= 0) return { ok: true, refunded: true, credits: 0 };
    const accountId = row.account_id || currentAccountId();
    const w = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
    const next = (w ? Number(w.available_credits || 0) : 0) + credits;
    run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', next, now(), accountId);
    recordLedger(accountId, credits, next, 'image_refund', key, reason || '资产生图失败退款');
    return { ok: true, refunded: true, credits };
  }

  // 把历史上已扣费/已退款的视频任务补记到明细，保证升级后点开积分能看到旧记录
  function backfillVideoLedger() {
    try {
      const gens = all("SELECT id, charged_credits, billing_account_id, billing_refunded, status, created_at FROM video_generations WHERE charged_credits > 0");
      if (!gens.length) return;
      const items = [];
      for (const g of gens) {
        const accountId = g.billing_account_id || currentAccountId();
        const amount = Math.abs(Number(g.charged_credits) || 0);
        const at = g.created_at || now();
        items.push({ id: g.id, accountId, delta: -amount, type: 'video_generation', note: '视频生成扣费', at });
        if (String(g.status) === 'failed' && Number(g.billing_refunded) === 1) {
          items.push({ id: g.id, accountId, delta: amount, type: 'video_refund', note: '视频生成失败退款', at });
        }
      }
      items.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      // 历史补录前先清掉重复的通用扣费行（与明细行 reference 数字相同）
      run("DELETE FROM credit_ledger WHERE type='video_generation' AND note='视频生成扣费' AND EXISTS (SELECT 1 FROM credit_ledger b WHERE b.type='video_generation' AND b.note LIKE '视频生成 %' AND b.note <> '视频生成扣费' AND b.reference <> '' AND credit_ledger.reference <> '' AND CAST(b.reference AS REAL)=CAST(credit_ledger.reference AS REAL))");
      // 同一任务的退款重复行只保留最早一条
      run("DELETE FROM credit_ledger WHERE type='video_refund' AND reference <> '' AND EXISTS (SELECT 1 FROM credit_ledger b WHERE b.type='video_refund' AND b.reference <> '' AND b.id <> credit_ledger.id AND CAST(b.reference AS REAL)=CAST(credit_ledger.reference AS REAL) AND (b.created_at < credit_ledger.created_at OR (b.created_at = credit_ledger.created_at AND b.rowid < credit_ledger.rowid)))");
      const normRef = (v) => {
        const text = String(v == null ? '' : v).trim();
        const num = Number(text);
        return text !== '' && Number.isFinite(num) ? `n:${num}` : `s:${text}`;
      };
      const existing = new Set(all('SELECT type, reference FROM credit_ledger').map(row => `${row.type}|${normRef(row.reference)}`));
      let running = creditBalance() - items.reduce((sum, item) => sum + item.delta, 0);
      for (const item of items) {
        running += item.delta;
        if (existing.has(`${item.type}|${normRef(item.id)}`)) continue;
        existing.add(`${item.type}|${normRef(item.id)}`);
        run(
          'INSERT INTO credit_ledger(id,account_id,delta,balance_after,type,reference,note,operator,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          uid('cled_'), item.accountId, item.delta, running, item.type, item.id, item.note, '', item.at
        );
      }
    } catch (_) {}
  }

  function listCreditLedger(limit = 50) {
    const size = Math.min(200, Math.max(1, Number(limit) || 50));
    try {
      backfillVideoLedger();
      return all('SELECT * FROM credit_ledger WHERE account_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?',
        currentAccountId(), size);
    } catch (_) {
      return [];
    }
  }

  // ---------- 视频积分结算 ----------
  // 提交成功后把「本次扣了多少积分、扣的是谁」记在 video_generations 上；
  // 失败时按这条记录退回，避免重复退款。
  function setGenerationBilling(localId, credits, accountId) {
    try {
      run('UPDATE video_generations SET charged_credits=?, billing_account_id=?, billing_refunded=0 WHERE id=?',
        Number(credits) || 0, String(accountId || currentAccountId()), localId);
    } catch (_) {}
  }
  function settleVideoBilling(localId, options = {}) {
    let g = null;
    try {
      g = get('SELECT id, charged_credits, billing_account_id, billing_refunded FROM video_generations WHERE id=?', localId);
    } catch (_) { return { refunded: 0, charged: 0 }; }
    if (!g) return { refunded: 0, charged: 0 };
    const charged = Number(g.charged_credits) || 0;
    if (!(charged > 0) || Number(g.billing_refunded) === 1) return { refunded: 0, charged };
    let refunded = 0;
    if (options.refund) {
      const accountId = g.billing_account_id || currentAccountId();
      const w = get('SELECT * FROM na_wallet WHERE account_id=?', accountId);
      if (w) {
        const next = Number(w.available_credits || 0) + charged;
        run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?',
          next, now(), accountId);
        refunded = charged;
        recordLedger(accountId, charged, next, 'video_refund', localId, '视频生成失败退款');
      }
    }
    run('UPDATE video_generations SET billing_refunded=1 WHERE id=?', localId);
    return { refunded, charged };
  }

  // ---------- 空项目识别与清理（只标记 + 用户确认后删除） ----------
  const EMPTY_DEFAULT_NAMES = ['未命名项目', '未命名视频项目', ''];
  const countOf = (sql, ...args) => {
    try { return Number(get(sql, ...args)?.c || 0); } catch (_) { return 0; }
  };
  // 判定「疑似误建的空项目」：默认名 + 无创作设定改动 + 全链路零内容。
  // 任何一项不满足都不算空项目，绝不进入清理范围。
  function isEmptyProjectRow(p) {
    if (!p) return false;
    const name = String(p.name == null ? '' : p.name).trim();
    if (EMPTY_DEFAULT_NAMES.indexOf(name) < 0) return false;
    const cs = String(p.creative_state == null ? '' : p.creative_state).trim();
    if (cs && cs !== '{}' && cs !== 'null') return false;
    const st = String(p.settings == null ? '' : p.settings).trim();
    if (st && st !== '{}' && st !== 'null') return false;
    const checks = [
      'SELECT COUNT(*) c FROM na_novel_messages WHERE project_id=?',
      "SELECT COUNT(*) c FROM na_scripts WHERE project_id=? AND TRIM(COALESCE(content,''))<>''",
      "SELECT COUNT(*) c FROM na_novels WHERE project_id=? AND TRIM(COALESCE(text,''))<>''",
      'SELECT COUNT(*) c FROM na_extracted_assets WHERE project_id=?',
      'SELECT COUNT(*) c FROM na_extracted_assets_v2 WHERE project_id=?',
      'SELECT COUNT(*) c FROM na_canvas_storyboards WHERE project_id=?',
      'SELECT COUNT(*) c FROM na_jobs WHERE project_id=?',
      'SELECT COUNT(*) c FROM na_references WHERE project_id=?',
      'SELECT COUNT(*) c FROM na_submit_queue WHERE project_id=?',
      'SELECT COUNT(*) c FROM na_novel_creative WHERE project_id=?',
      "SELECT COUNT(*) c FROM na_storyboards WHERE project_id=? AND COALESCE(episodes,'{}') NOT IN ('{}','','null')",
      "SELECT COUNT(*) c FROM na_workbench_state WHERE project_id=? AND COALESCE(state,'') NOT IN ('','{}','null')",
    ];
    for (const sql of checks) if (countOf(sql, p.id) > 0) return false;
    return true;
  }
  function listEmptyProjects() {
    const rows = all('SELECT id,name,created_at,updated_at FROM na_projects WHERE account_id=? ORDER BY created_at ASC', currentAccountId());
    return rows.filter(isEmptyProjectRow)
      .map((p) => ({ id: p.id, project_id: p.id, title: p.name || '未命名项目', name: p.name || '未命名项目', created_at: p.created_at }));
  }
  function isProjectEmpty(projectId) {
    const p = findProjectRow(projectId);
    return !!p && isEmptyProjectRow(p);
  }
  // 删除项目实体（含其从属数据）；清理与手动删除共用，按当前账号隔离。
  function deleteProjectRow(id) {
    const p = findProjectRow(id);
    if (!p) return false;
    run('DELETE FROM na_projects WHERE id=? AND account_id=?', p.id, currentAccountId());
    for (const t of ['na_scripts', 'na_novels', 'na_extracted_assets', 'na_storyboards', 'na_jobs']) {
      try { run(`DELETE FROM ${t} WHERE project_id=?`, p.id); } catch (_) {}
    }
    try { deleteNovelCreative(p.id); } catch (_) {}
    return true;
  }
  // 批量清理空项目：只删「当前账号 + 判定为空」的，其余一律跳过。
  function deleteEmptyProjects(ids) {
    const list = Array.isArray(ids) ? ids : [];
    const deleted = [], skipped = [];
    for (const raw of list) {
      const id = String(raw == null ? '' : raw).trim();
      const p = findProjectRow(id);
      if (!p || !isEmptyProjectRow(p)) { skipped.push(id); continue; }
      if (deleteProjectRow(p.id)) deleted.push(p.id); else skipped.push(id);
    }
    return { deleted, skipped };
  }

  // ---------- 项目 ----------
  // 占位符/空值不是真实项目：读路径遇到它们必须"什么都不做"，绝不能落一条空项目。
  const isRealProjectId = (value) => {
    const s = String(value == null ? '' : value).trim();
    return !!s && s !== '__AUTO__' && s !== '__PROJECT_ID__' && s !== 'undefined' && s !== 'null';
  };
  // 读取当前账号名下真实存在的项目行；不存在/占位符/别人的 → null（只读，不创建）。
  function findProjectRow(id) {
    const s = String(id == null ? '' : id).trim();
    if (!isRealProjectId(s)) return null;
    return get('SELECT * FROM na_projects WHERE id=? AND account_id=?', s, currentAccountId()) || null;
  }
  // ensureProject 仅用于「新建/确保当前用户自己的项目」路径。传入的 id 若已存在
  // 且不属于当前用户，一律拒绝（返回 null），防止凭 id 越权占用他人的项目。
  // 注意：没有 id / 占位 id 一律拒绝，不再"没有项目就新建一个"（那是空项目污染的源头）。
  function ensureProject(id, name, creative) {
    const acc = currentAccountId();
    if (!isRealProjectId(id)) return null;
    const p = get('SELECT * FROM na_projects WHERE id=?', id);
    if (p) {
      if (p.account_id !== acc) return null;
      return p;
    }
    insertProject(id, name || '未命名项目', acc, creative);
    return get('SELECT * FROM na_projects WHERE id=?', id);
  }
  // 创建幂等台账：同一账号同一 request_id 只落一次库；顺带用于同参数短时防重。
  function ensureProjectRequestTable() {
    if (_projectRequestTableReady) return;
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS na_project_requests(
        account_id TEXT NOT NULL,
        request_id TEXT NOT NULL,
        params_hash TEXT NOT NULL DEFAULT '',
        project_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY(account_id, request_id))`);
      db.exec('CREATE INDEX IF NOT EXISTS idx_na_project_requests_dedupe ON na_project_requests(account_id, params_hash, created_at)');
      _projectRequestTableReady = true;
    } catch (_) { /* 建表失败不阻断创建，只是少一层幂等 */ }
  }
  function rememberProjectRequest(acc, rid, hash, projectId) {
    try {
      run(`INSERT INTO na_project_requests(account_id,request_id,params_hash,project_id,created_at)
           VALUES(?,?,?,?,?) ON CONFLICT(account_id,request_id) DO UPDATE SET project_id=excluded.project_id`,
        acc, rid, hash, projectId, now());
      // 幂等记录只保留 24 小时
      run('DELETE FROM na_project_requests WHERE created_at < ?', new Date(Date.now() - 24 * 3600 * 1000).toISOString());
    } catch (_) {}
  }
  function createdPayload(p, reused) {
    return {
      project_id: p.id, id: p.id, name: p.name,
      creative: projectCreative(p), reused: !!reused,
    };
  }
  // 创建项目（只允许用户明确操作触发）：request_id 幂等 24h + 同参数 10 秒防重。
  function createProject(name, creative, opts = {}) {
    const acc = currentAccountId();
    const rid = String(opts.requestId == null ? '' : opts.requestId).trim().slice(0, 120);
    const finalName = String(name == null ? '' : name).trim() || '未命名项目';
    const hash = crypto.createHash('sha1')
      .update(JSON.stringify({ n: finalName, c: creative || null })).digest('hex');
    ensureProjectRequestTable();
    if (rid) {
      const hit = get('SELECT project_id FROM na_project_requests WHERE account_id=? AND request_id=?', acc, rid);
      if (hit) {
        const p = get('SELECT * FROM na_projects WHERE id=? AND account_id=?', hit.project_id, acc);
        if (p) return createdPayload(p, true);
      }
    }
    const winStart = new Date(Date.now() - 10000).toISOString();
    const dup = get(`SELECT project_id FROM na_project_requests
      WHERE account_id=? AND params_hash=? AND created_at>=? ORDER BY created_at DESC LIMIT 1`, acc, hash, winStart);
    if (dup) {
      const p = get('SELECT * FROM na_projects WHERE id=? AND account_id=?', dup.project_id, acc);
      if (p) {
        if (rid) rememberProjectRequest(acc, rid, hash, p.id);
        return createdPayload(p, true);
      }
    }
    const id = uid('project_');
    insertProject(id, finalName, acc, creative);
    rememberProjectRequest(acc, rid || ('auto_' + id), hash, id);
    return createdPayload(get('SELECT * FROM na_projects WHERE id=?', id), false);
  }
  function getProject(id) {
    const p = get('SELECT * FROM na_projects WHERE id=? AND account_id=?', id, currentAccountId());
    if (!p) return null;
    return {
      id: p.id, project_id: p.id, name: p.name,
      creative_state: parse(p.creative_state, {}),
      creative: projectCreative(p),
    };
  }
  // 创作设定：读取项目当前设定（含快照）
  function getProjectSettings(id) {
    const p = get('SELECT * FROM na_projects WHERE id=? AND account_id=?', id, currentAccountId());
    return p ? projectCreative(p) : null;
  }
  // 创作设定：更新（归属校验）；有内容时由路由层决定是否需要二次确认
  function updateProjectSettings(id, patch) {
    if (!isProjectOwner(id)) return null;
    const p = get('SELECT * FROM na_projects WHERE id=? AND account_id=?', id, currentAccountId());
    if (!p) return null;
    if (!hasCreativeColumns()) return { ...DEFAULT_CREATIVE, name: p.name };
    // 合并：未提供的字段沿用当前值；风格变更时重生成快照
    const merged = {
      aspect_ratio: patch.aspect_ratio !== undefined ? patch.aspect_ratio : p.aspect_ratio,
      style_key: patch.style_key !== undefined ? patch.style_key : p.style_key,
      story_background: patch.story_background !== undefined ? patch.story_background : p.story_background,
      storyboard_layout_mode: patch.storyboard_layout_mode !== undefined ? patch.storyboard_layout_mode : p.storyboard_layout_mode,
    };
    const cr = buildCreativeRow(merged);
    const ver = (Number(p.settings_version) || 1) + 1;
    run(`UPDATE na_projects SET aspect_ratio=?,style_key=?,style_snapshot=?,story_background=?,storyboard_layout_mode=?,settings_version=?,updated_at=? WHERE id=? AND account_id=?`,
      cr.aspect_ratio, cr.style_key, cr.style_snapshot, cr.story_background, cr.storyboard_layout_mode, ver, now(), id, currentAccountId());
    return { ...cr, settings_version: ver, name: p.name };
  }
  function renameProject(id, name) {
    if (!isProjectOwner(id)) return null;
    run('UPDATE na_projects SET name=?, updated_at=? WHERE id=? AND account_id=?', name, now(), id, currentAccountId());
    return { name };
  }
  function listProjects(limit = 50) {
    return all('SELECT id, name, created_at, updated_at FROM na_projects WHERE account_id=? ORDER BY updated_at DESC LIMIT ?', currentAccountId(), limit)
      .map((p) => ({ ...p, project_id: p.id, result_count: 0 }));
  }
  function setCreativeState(id, patch) {
    if (!isProjectOwner(id)) return null;
    const p = get('SELECT * FROM na_projects WHERE id=? AND account_id=?', id, currentAccountId());
    const cs = { ...parse(p.creative_state, {}), ...patch };
    run('UPDATE na_projects SET creative_state=?, updated_at=? WHERE id=? AND account_id=?', stringify(cs), now(), id, currentAccountId());
    return { creative_state: cs };
  }

  // ---------- 小说创作状态 ----------
  const NOVEL_STATUSES = ['draft', 'questioning', 'requirement_confirmed', 'proposals_ready', 'proposal_selected', 'writing'];

  function getNovelCreative(projectId) {
    const r = get('SELECT * FROM na_novel_creative WHERE project_id=? AND account_id=?', projectId, currentAccountId());
    if (!r) return null;
    return {
      project_id: r.project_id, account_id: r.account_id, status: r.status, step: r.step,
      selected_proposal_id: r.selected_proposal_id, revision: r.revision,
      idea: r.idea, outline: r.outline || '', title: r.title, client_token: r.client_token,
      created_at: r.created_at, updated_at: r.updated_at,
    };
  }

  // 幂等建项：client_token 相同直接复用，避免快速连点创建多个项目
  function createNovelCreative({ idea = '', title = '', clientToken = '', accountId = '', creative = null } = {}) {
    const token = String(clientToken || '').trim();
    const acc = String(accountId || currentAccountId());
    if (token) {
      const exist = get('SELECT * FROM na_novel_creative WHERE client_token=? AND account_id=?', token, acc);
      if (exist) return { ...getNovelCreative(exist.project_id), reused: true };
    }
    const id = uid('project_');
    const ts = now();
    const finalTitle = String(title || '').trim() || String(idea || '').trim().slice(0, 12) || '未命名项目';
    run(`INSERT INTO na_novel_creative
      (project_id,account_id,status,step,selected_proposal_id,revision,idea,title,client_token,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      id, acc, 'draft', 'idea', '', 0, String(idea || ''), finalTitle, token, ts, ts);
    // 同步主项目表，让项目中心能立即看到这条草稿（带上创作设定）
    ensureProject(id, finalTitle, creative);
    return { ...getNovelCreative(id), reused: false };
  }

  function updateNovelCreative(projectId, patch = {}, expectedRevision = null) {
    const cur = getNovelCreative(projectId);
    if (!cur) return { notFound: true };
    if (expectedRevision != null && Number(expectedRevision) !== Number(cur.revision)) {
      return { conflict: true, state: cur };
    }
    const allowed = ['status', 'step', 'selected_proposal_id', 'idea', 'title', 'outline'];
    const sets = [], args = [];
    for (const k of allowed) {
      if (patch[k] !== undefined) {
        if (k === 'status' && NOVEL_STATUSES.indexOf(patch[k]) < 0) continue;
        sets.push(k + '=?');
        args.push(patch[k]);
      }
    }
    sets.push('revision=?'); args.push(Number(cur.revision) + 1);
    sets.push('updated_at=?'); args.push(now());
    args.push(projectId);
    run(`UPDATE na_novel_creative SET ${sets.join(',')} WHERE project_id=?`, ...args);
    try {
      if (patch.title !== undefined) run('UPDATE na_projects SET name=?, updated_at=? WHERE id=?', patch.title, now(), projectId);
      else run('UPDATE na_projects SET updated_at=? WHERE id=?', now(), projectId);
    } catch (_) {}
    return { conflict: false, state: getNovelCreative(projectId) };
  }

  function appendNovelMessage(projectId, role, content) {
    const id = uid('msg_');
    let order = 0;
    try { order = Number(get('SELECT COALESCE(MAX(sort_order),-1)+1 AS n FROM na_novel_messages WHERE project_id=?', projectId)?.n || 0); } catch (_) {}
    const text = String(content || '');
    run('INSERT INTO na_novel_messages(id,project_id,account_id,role,content,sort_order,created_at) VALUES(?,?,?,?,?,?,?)',
      id, projectId, currentAccountId(), role, text, order, now());
    try { run('UPDATE na_novel_creative SET updated_at=? WHERE project_id=?', now(), projectId); } catch (_) {}
    try { run('UPDATE na_projects SET updated_at=? WHERE id=?', now(), projectId); } catch (_) {}
    return { id, project_id: projectId, role, content: text, sort_order: order };
  }

  function listNovelMessages(projectId, limit = 200) {
    return all('SELECT * FROM na_novel_messages WHERE project_id=? ORDER BY sort_order ASC LIMIT ?', projectId, limit)
      .map((m) => ({ id: m.id, role: m.role, content: m.content, sort_order: m.sort_order, created_at: m.created_at }));
  }

  function saveNovelRequirements(projectId, data = {}, confirmed = false) {
    const ts = now();
    run(`INSERT INTO na_novel_requirements(project_id,account_id,data,confirmed,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(project_id) DO UPDATE SET data=excluded.data,confirmed=excluded.confirmed,updated_at=excluded.updated_at`,
      projectId, currentAccountId(), stringify(data), confirmed ? 1 : 0, ts);
    try { run('UPDATE na_novel_creative SET updated_at=? WHERE project_id=?', ts, projectId); } catch (_) {}
    return { project_id: projectId, data, confirmed: !!confirmed, updated_at: ts };
  }

  function getNovelRequirements(projectId) {
    const r = get('SELECT * FROM na_novel_requirements WHERE project_id=?', projectId);
    if (!r) return { data: {}, confirmed: false };
    return { data: parse(r.data, {}), confirmed: !!r.confirmed, updated_at: r.updated_at };
  }

  function saveNovelProposalBatch(projectId, batchId, proposals = []) {
    const ts = now();
    const insert = db.prepare('INSERT OR REPLACE INTO na_novel_proposals(batch_id,proposal_id,project_id,account_id,data,sort_order,created_at) VALUES(?,?,?,?,?,?,?)');
    for (let i = 0; i < proposals.length; i++) {
      const p = proposals[i] || {};
      insert.run(batchId, String(p.id || (batchId + '_p' + (i + 1))), projectId, currentAccountId(), stringify(p), i, ts);
    }
    return { batch_id: batchId, count: proposals.length };
  }

  function listNovelProposalBatches(projectId) {
    const rows = all('SELECT batch_id, MIN(created_at) AS created_at FROM na_novel_proposals WHERE project_id=? GROUP BY batch_id ORDER BY created_at DESC', projectId);
    return rows.map((r) => ({
      batch_id: r.batch_id,
      created_at: r.created_at,
      proposals: all('SELECT data FROM na_novel_proposals WHERE project_id=? AND batch_id=? ORDER BY sort_order ASC', projectId, r.batch_id)
        .map((x) => parse(x.data, {})),
    }));
  }

  function listUnfinishedNovelCreative(limit = 20) {
    const acc = currentAccountId();
    // 「未完成创作」只统计真实有内容的项目：空壳的「未命名项目」不算。
    return all(`SELECT nc.project_id FROM na_novel_creative nc
      JOIN na_projects p ON p.id=nc.project_id AND p.account_id=nc.account_id
      WHERE nc.account_id=? AND nc.status IN ('draft','questioning','requirement_confirmed','proposals_ready')
        AND (TRIM(COALESCE(nc.idea,''))<>'' OR TRIM(COALESCE(nc.outline,''))<>'')
        AND TRIM(COALESCE(p.name,'')) NOT IN ('未命名项目','未命名视频项目')
      ORDER BY nc.updated_at DESC LIMIT ?`, acc, limit).map((r) => getNovelCreative(r.project_id));
  }

  function deleteNovelCreative(projectId) {
    for (const t of ['na_novel_creative', 'na_novel_messages', 'na_novel_requirements', 'na_novel_proposals']) {
      try { run(`DELETE FROM ${t} WHERE project_id=?`, projectId); } catch (_) {}
    }
    return { deleted: true };
  }

  // ---------- 画布状态 ----------
  function getWorkbenchState(id) {
    const r = get('SELECT * FROM na_workbench_state WHERE project_id=?', id);
    if (!r) return { state: null, revision: 0, updated_at: null };
    return { state: parse(r.state, null), revision: r.revision, updated_at: r.updated_at };
  }
  function putWorkbenchState(id, state, expectedRevision) {
    const cur = getWorkbenchState(id);
    const rev = cur.revision;
    if (expectedRevision != null && Number(expectedRevision) !== rev) {
      return { conflict: true, revision: rev };
    }
    const nextRev = rev + 1;
    run('INSERT INTO na_workbench_state(project_id,account_id,state,revision,updated_at) VALUES(?,?,?,?,?) '
      + 'ON CONFLICT(project_id) DO UPDATE SET state=excluded.state, revision=excluded.revision, updated_at=excluded.updated_at',
      id, currentAccountId(), stringify(state), nextRev, now());
    return { revision: nextRev, saved: true, state_normalized: false };
  }

  // ---------- 提交队列 ----------
  function getSubmitQueue(id) {
    const r = get('SELECT * FROM na_submit_queue WHERE project_id=?', id);
    return r ? { state: parse(r.state, null), revision: r.revision } : { state: null, revision: 0 };
  }
  function putSubmitQueue(id, state, expectedRevision) {
    const cur = getSubmitQueue(id);
    if (expectedRevision != null && Number(expectedRevision) !== cur.revision) {
      return { conflict: true, revision: cur.revision };
    }
    const nextRev = cur.revision + 1;
    run('INSERT INTO na_submit_queue(project_id,account_id,state,revision,updated_at) VALUES(?,?,?,?,?) '
      + 'ON CONFLICT(project_id) DO UPDATE SET state=excluded.state, revision=excluded.revision, updated_at=excluded.updated_at',
      id, currentAccountId(), stringify(state), nextRev, now());
    return { revision: nextRev, saved: true };
  }

  // ---------- 剧本 ----------
  // 把「第一集 / 第十集 / 第1集」统一折算成阿拉伯集号，避免剧本用中文集号保存、
  // 分镜按数字集号读取时匹配不到而退回整份剧本，造成分镜内容和剧本对不上。
  function cnEpisodeToNumber(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return Number(s);
    const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
    let total = 0, section = 0, number = 0, matched = false;
    for (const ch of s) {
      if (digits[ch] != null) { number = digits[ch]; matched = true; continue; }
      if (units[ch] != null) {
        matched = true;
        const u = units[ch];
        if (u === 10000) { section = (section + number) * u; total += section; section = 0; }
        else { section += (number || 1) * u; }
        number = 0;
        continue;
      }
      return null;
    }
    return matched ? total + section + number : null;
  }
  function episodeKey(raw) {
    const n = cnEpisodeToNumber(raw);
    return n != null ? String(n) : String(raw == null ? '' : raw).trim();
  }
  function normalizeEpisodeKeys(map) {
    const out = {};
    Object.keys(map || {}).forEach((k) => { out[episodeKey(k)] = map[k]; });
    return out;
  }
  function getScript(projectId) {
    // 读路径不再"没有项目就建一个"：项目不存在/占位符 → 返回空剧本 + project_ready:false
    const projectRow = findProjectRow(projectId);
    if (!projectRow) {
      return { content: '', script_version: 0, script_episodes: {}, project_ready: false };
    }
    let r = get('SELECT * FROM na_scripts WHERE project_id=?', projectId);
    // 读路径绝不建空记录：旧逻辑会在用户只是打开项目时插入一条空剧本，
    // 之后若前端读取失败又自动保存，就会把空内容当成"用户的剧本"。
    if (!r) r = { content: '', script_episodes: '{}', script_version: 0, updated_at: '' };
    // 历史脏数据里同一集的分集头会叠好几行（剧本页每行一个「第1集」），读的时候先折叠，
    // 保证页面加载出来是干净的一行；下次保存会自动把干净内容写回。
    const content = collapseDuplicateEpisodeHeads(r.content);
    return {
      content,
      script_version: r.script_version,
      script_episodes: (() => {
        const eps = normalizeEpisodeKeys(parse(r.script_episodes, {}));
        // 历史脏数据可能含空 key（如 {"":"第27集…"}），会让前端只显示这一个片段。
        // 过滤非法 key；若过滤后为空，则从正文重新分集。
        const clean = {};
        Object.keys(eps).forEach((k) => {
          if (/^\d+$/.test(k) && Number(k) >= 1) clean[k] = eps[k];
        });
        return Object.keys(clean).length ? (() => {
          // 分集 key 与正文「第N集」标记不一致时以正文为准：历史上有整部剧本被塞进
          // 第 1 集，分镜页就会报「未找到第 N 集剧本」。
          const split = splitEpisodes(content);
          const keys = Object.keys(clean).sort((a, b) => Number(a) - Number(b));
          const splitKeys = Object.keys(split).sort((a, b) => Number(a) - Number(b));
          if (keys.length !== splitKeys.length || keys.some((k, i) => k !== splitKeys[i])) return split;
          return clean;
        })() : splitEpisodes(content);
      })(),
    };
  }
  function saveScript(projectId, content, expectedVersion, options = {}) {
    const projectRow = findProjectRow(projectId);
    if (!projectRow) return { ok: false, project_ready: false, error: '项目不存在，未保存' };
    const cur = getScript(projectId);
    // 折叠重复分集头：否则每次保存都会把「第1集」这类空标题行再存一遍。
    content = collapseDuplicateEpisodeHeads(stripChatPreamble(content));
    // 防"看起来像内容被清空"：页面读取失败时会把空编辑器自动保存回服务端，
    // 一旦覆盖，用户原剧本就真的没了。空内容覆盖非空内容一律拒绝，需用户显式确认清空。
    if (!String(content || '').trim() && String(cur.content || '').trim() && options.allowEmpty !== true) {
      return {
        ok: false, blocked_empty_overwrite: true, script_version: cur.script_version,
        error: '当前编辑内容为空，已阻止覆盖服务器上的剧本；如确需清空请使用「清空剧本」并二次确认。',
      };
    }
    if (expectedVersion != null && Number(expectedVersion) !== cur.script_version) {
      return { ok: false, error: '剧本版本冲突，请刷新后重试', script_version: cur.script_version };
    }
    const episodes = splitEpisodes(content);
    const nextV = cur.script_version + 1;
    // 归属以项目所有者为准：历史上大量剧本行的 account_id 被写成了本地测试账号，
    // 会导致按账号排查/隔离审计时对不上。保存时顺手纠正。
    const ownerId = String(projectRow.account_id || '') || currentAccountId();
    // 项目首次保存剧本时 na_scripts 还没有行，纯 UPDATE 会静默丢内容，这里统一 upsert。
    run(`INSERT INTO na_scripts(project_id,content,script_episodes,script_version,updated_at,account_id)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(project_id) DO UPDATE SET content=excluded.content, script_episodes=excluded.script_episodes,
        script_version=excluded.script_version, updated_at=excluded.updated_at, account_id=excluded.account_id`,
      projectId, content, stringify(episodes), nextV, now(), ownerId);
    return { ok: true, script_version: nextV };
  }
  // 「第1集 / 第1集 / 第1集《标题》」这类叠在一起的分集头，会让剧本页每行蹦出一个「第1集」，
  // 也会把分集边界算错。这里把连续的同集分集头折叠成一行（优先保留带《标题》的那行）。
  function collapseDuplicateEpisodeHeads(content) {
    const lines = String(content || '').split('\n');
    const headRe = /^第\s*([0-9一二三四五六七八九十百零〇]+)\s*集\s*(《[^》]*》)?\s*$/;
    const out = [];
    let pending = null; // { n, titled, line }
    const flush = () => { if (pending) { out.push(pending.line); pending = null; } };
    for (const line of lines) {
      const t = line.trim();
      const m = t.match(headRe);
      if (m) {
        const n = episodeKey(m[1]);
        const titled = !!m[2];
        if (pending && pending.n === n) {
          if (titled && !pending.titled) pending.titled = true;
          if (titled) pending.line = line.replace(/^\s+/, '');
          continue;
        }
        flush();
        pending = { n, titled, line };
        continue;
      }
      // 分集头之间夹的空行先吃掉，避免折叠后多出空行
      if (!t && pending) continue;
      flush();
      out.push(line);
    }
    flush();
    return out.join('\n');
  }
  // 单集正文统一成「一行第N集标题 + 正文」，已带同集标题的不再重复加，防止越存越多。
  function ensureEpisodeHead(n, text) {
    const ready = collapseDuplicateEpisodeHeads(text).trim();
    const headRe = /^第\s*([0-9一二三四五六七八九十百零〇]+)\s*集\s*(《[^》]*》)?/;
    const m = ready.match(headRe);
    if (m && episodeKey(m[1]) === String(n)) return ready;
    return `第${n}集\n${ready}`;
  }
  function splitEpisodes(content) {
    const out = {};
    const re = /第\s*([0-9一二三四五六七八九十百零〇]+)\s*集/g;
    const marks = [];
    let m;
    while ((m = re.exec(content)) !== null) marks.push({ ep: m[1], index: m.index });
    if (!marks.length) {
      // 剧本用「4-1 日 内 餐厅」这种场次编号、但没有「第N集」标题时，
      // 集号取场次编号的前一段，避免整部剧本被兜底成「第1集」（资产页会出现不存在的集）。
      const seq = new Set();
      for (const s of String(content || '').matchAll(/(?:^|\n)\s*#{0,6}\s*\**\s*(\d{1,3})\s*[-－—]\s*\d{1,3}/g)) {
        const k = Number(s[1]);
        if (k > 0) seq.add(String(k));
      }
      if (seq.size === 1) return { [[...seq][0]]: content };
      // 多个场次号前缀（4-1 / 5-1 …）时按前缀分组，避免整部剧本被兜底成「第1集」，
      // 分镜页按集取剧本就会报「未找到第 N 集剧本」。
      if (seq.size > 1) {
        const blockRe = /(?:^|\n)\s*#{0,6}\s*\**\s*(\d{1,3})\s*[-－—]\s*\d{1,3}/g;
        const blocks = [];
        let bm;
        while ((bm = blockRe.exec(content)) !== null) blocks.push({ n: Number(bm[1]), index: bm.index + (bm[0].startsWith('\n') ? 1 : 0) });
        if (blocks.length) {
          const grouped = {};
          blocks.forEach((bk, i) => {
            const end = i + 1 < blocks.length ? blocks[i + 1].index : content.length;
            const seg = content.slice(bk.index, end).trim();
            if (!seg) return;
            const key = String(bk.n);
            grouped[key] = grouped[key] ? grouped[key] + '\n\n' + seg : seg;
          });
          if (Object.keys(grouped).length) return grouped;
        }
      }
      return { 1: content };
    }
    marks.forEach((mk, i) => {
      const end = i + 1 < marks.length ? marks[i + 1].index : content.length;
      const key = episodeKey(mk.ep);
      // 空集号或无法解析的标记不能成为 key，否则前端加载会只显示这一个空 key 的片段。
      if (!key || !/^\d+$/.test(key)) return;
      const seg = content.slice(mk.index, end).trim();
      // 同一集出现多个分集头（历史脏数据常见「第1集\n第1集《标题》…」）时，
      // 保留正文更完整的那一段；否则后一个只有标题的重复头会把整集正文截掉。
      if (!out[key] || seg.length > String(out[key]).length) out[key] = seg;
    });
    // 若所有标记都非法，退回单集，绝不产生空 key。
    return Object.keys(out).length ? out : { 1: content };
  }

  // ---------- 小说创作（对话式）独立存储 ----------
  // 不动 na_projects 现有结构，新建 4 张表承载对话、需求卡、方案批次。
  try {
    run(`CREATE TABLE IF NOT EXISTS na_novel_creative (
      project_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      step TEXT NOT NULL DEFAULT 'idea',
      selected_proposal_id TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 0,
      idea TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      client_token TEXT NOT NULL DEFAULT '',
      created_at TEXT,
      updated_at TEXT
    )`);
    run('CREATE INDEX IF NOT EXISTS idx_na_novel_creative_account ON na_novel_creative(account_id, updated_at)');
    run(`CREATE TABLE IF NOT EXISTS na_novel_messages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT
    )`);
    run('CREATE INDEX IF NOT EXISTS idx_na_novel_messages_project ON na_novel_messages(project_id, sort_order)');
    run(`CREATE TABLE IF NOT EXISTS na_novel_requirements (
      project_id TEXT PRIMARY KEY,
      data TEXT NOT NULL DEFAULT '{}',
      confirmed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT
    )`);
    run(`CREATE TABLE IF NOT EXISTS na_novel_proposals (
      batch_id TEXT NOT NULL,
      proposal_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      data TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT
    )`);
    run('CREATE INDEX IF NOT EXISTS idx_na_novel_proposals_project ON na_novel_proposals(project_id, batch_id)');
    // 兼容已经建过表的环境：补列（SQLite 重复 ADD COLUMN 会报错，忽略即可）
    try { run("ALTER TABLE na_novel_creative ADD COLUMN outline TEXT NOT NULL DEFAULT ''"); } catch (_) {}
  } catch (_) {}

  // ---------- 提取资产 ----------
  // 历史库 na_extracted_assets 的 btree 曾因 CFS/WAL 损坏（DROP TABLE 也会失败），
  // 改用独立干净表 na_extracted_assets_v2，彻底绕开坏页。首次启动时容错迁移旧数据。
  const ASSET_TABLE = 'na_extracted_assets_v2';
  try {
    run(`CREATE TABLE IF NOT EXISTS ${ASSET_TABLE} (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, type TEXT, data TEXT NOT NULL, created_at TEXT, updated_at TEXT)`);
    run(`CREATE INDEX IF NOT EXISTS idx_naea_project_v2 ON ${ASSET_TABLE}(project_id)`);
  } catch (_) {}
  try {
    const v2Count = get(`SELECT COUNT(*) AS n FROM ${ASSET_TABLE}`)?.n || 0;
    if (v2Count === 0) {
      // 旧表可能整段损坏：逐行按主键索引取，跳过坏页，尽量抢救。
      let ids = [];
      try { ids = all('SELECT id FROM na_extracted_assets INDEXED BY sqlite_autoindex_na_extracted_assets_1').map(r => r.id); }
      catch (_) {}
      const insert = db.prepare(`INSERT OR IGNORE INTO ${ASSET_TABLE}(id,project_id,type,data,created_at,updated_at) VALUES(?,?,?,?,?,?)`);
      for (const id of ids) {
        try {
          const row = get('SELECT id,project_id,type,data,created_at,updated_at FROM na_extracted_assets INDEXED BY sqlite_autoindex_na_extracted_assets_1 WHERE id=?', id);
          if (row) insert.run(row.id, row.project_id, row.type, row.data, row.created_at, row.updated_at);
        } catch (_) {}
      }
    }
  } catch (_) {}

  // 道具/场景变体名字必须继承原版：历史脏数据里变体 name 只写了裸状态词（「折断」），
  // 显示、导出、参考素材都只看到状态词，看不出是哪件道具的变体。读取时统一归一为
  // 「原版名（状态）」，用 variant_of / variant_of_name 找原版，全局生效、无需重提取。
  const VARIANT_STATE_WORDS = /^(?:折断|断裂|碎裂|崩塌|熄灭|破损|损坏|血已干涸|受伤|湿透|染血)$/u;
  function normalizeVariantDisplayName(asset, idToName) {
    if (!asset || asset.variant_type !== 'derivative') return asset;
    const name = String(asset.name || '').trim();
    if (!VARIANT_STATE_WORDS.test(name)) return asset;
    const state = name;
    const baseName = String(asset.variant_of_name || '').trim()
      || (asset.variant_of ? idToName.get(String(asset.variant_of)) : '');
    if (!baseName) return asset;
    return {
      ...asset,
      name: baseName + '（' + state + '）',
      variant_of_name: asset.variant_of_name || baseName,
      variant_label: asset.variant_label || state,
      state_description: asset.state_description || state,
    };
  }
  // 站位序号排序键：第N集-站位M 的数字优先，缺失时退回 station_num / episodes。
  function stationOrderKey(a) {
    const name = String((a && a.name) || '').normalize('NFKC').trim();
    const m = name.match(/^(?:(?:站位图|人物站位)[ _-]+)?第\s*(\d+)\s*集\s*[-_·]?\s*站位(?:图)?\s*(\d+)/iu);
    const finite = v => Number.isFinite(Number(v)) ? Number(v) : Number.MAX_SAFE_INTEGER;
    const episode = m ? Number(m[1])
      : (Array.isArray(a && a.episodes) && a.episodes.length
        ? finite(String(a.episodes[0]).replace(/^E/i, '')) : Number.MAX_SAFE_INTEGER);
    const station = m ? Number(m[2]) : finite(a && a.station_num);
    return [episode, station, name.localeCompare(String((a && a.name) || ''), 'zh-CN', { numeric: true })];
  }
  function listExtractedAssets(projectId) {
    const rows = all(`SELECT data FROM ${ASSET_TABLE} WHERE project_id=? ORDER BY created_at ASC`, projectId)
      .map((r) => parse(r.data, {}));
    const idToName = new Map(rows.filter(a => a && a.id && a.name && a.variant_type !== 'derivative')
      .map(a => [String(a.id), String(a.name)]));
    const normalized = rows.map(a => normalizeVariantDisplayName(a, idToName));
    // created_at 代表提取批次，补提/重提会让编号乱序；只在站位资产内部重排，
    // 不改变人物/场景/道具原有顺序，避免影响其它页面的引用口径。
    const sortedStations = normalized.filter(a => a && a.type === '人物站位')
      .sort((x, y) => {
        const kx = stationOrderKey(x), ky = stationOrderKey(y);
        return kx[0] - ky[0] || kx[1] - ky[1] || kx[2] - ky[2];
      });
    if (!sortedStations.length) return normalized;
    let cursor = 0;
    return normalized.map(a => (a && a.type === '人物站位') ? sortedStations[cursor++] : a);
  }
  function getExtractedAsset(id) {
    const r = get(`SELECT data, project_id FROM ${ASSET_TABLE} WHERE id=? AND account_id=?`, id, currentAccountId());
    if (!r) return null;
    const a = parse(r.data, {});
    // 资产行本身带 project_id，但历史 data JSON 里没有。补回项目归属，
    // 否则 create-variant 之类以 base.project_id 为准的写操作会落到空项目（变体建了却看不见）。
    if (r.project_id) a.project_id = String(r.project_id);
    let baseName = String(a.variant_of_name || '').trim();
    if (!baseName && a.variant_of) {
      const base = get(`SELECT data FROM ${ASSET_TABLE} WHERE id=?`, String(a.variant_of));
      if (base) baseName = String(parse(base.data, {}).name || '').trim();
    }
    return normalizeVariantDisplayName(a, new Map(baseName && a.variant_of ? [[String(a.variant_of), baseName]] : []));
  }
  function upsertExtractedAsset(projectId, asset) {
    const id = asset.id || uid('asset_');
    const a = { ...asset, id };
    run(`INSERT INTO ${ASSET_TABLE}(id,project_id,account_id,type,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?) `
      + 'ON CONFLICT(id) DO UPDATE SET type=excluded.type, data=excluded.data, updated_at=excluded.updated_at',
      id, projectId, currentAccountId(), a.type || '', stringify(a), now(), now());
    return a;
  }
  function patchExtractedAsset(id, patch) {
    const a = getExtractedAsset(id);
    if (!a) return null;
    const next = { ...a, ...patch };
    run(`UPDATE ${ASSET_TABLE} SET type=?, data=?, updated_at=? WHERE id=? AND account_id=?`,
      next.type || '', stringify(next), now(), id, currentAccountId());
    return next;
  }
  function deleteExtractedAsset(id) {
    const r = run(`DELETE FROM ${ASSET_TABLE} WHERE id=? AND account_id=?`, id, currentAccountId());
    // 不存在或不属于当前账号时明确告知，避免"提示删除成功但数据还在"。
    return { ok: r.changes > 0, deleted: r.changes > 0 };
  }

  // ---------- 资产库 ----------
  function listAssetLibrary(group) {
    const acc = currentAccountId();
    const rows = group
      ? all('SELECT * FROM na_asset_library WHERE group_name=? AND account_id=? ORDER BY created_at DESC', group, acc)
      : all('SELECT * FROM na_asset_library WHERE account_id=? ORDER BY created_at DESC', acc);
    return rows.map((r) => ({
      id: r.id, asset_id: r.id, name: r.name, url: r.url, group: r.group_name,
      category: r.category, source_asset_id: r.source_asset_id, variant: r.variant,
      storage: r.storage || 'local', createdAt: r.created_at,
    }));
  }
  function libraryCategories(group) {
    const acc = currentAccountId();
    const rows = group
      ? all('SELECT DISTINCT category FROM na_asset_library WHERE group_name=? AND account_id=? AND category IS NOT NULL', group, acc)
      : all('SELECT DISTINCT category FROM na_asset_library WHERE account_id=? AND category IS NOT NULL', acc);
    return rows.map((r) => ({ category: r.category }));
  }
  function addToLibrary(item) {
    const id = item.id || uid('asset_');
    run('INSERT INTO na_asset_library(id,name,url,group_name,category,source_asset_id,variant,storage,account_id,created_at) '
      + 'VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, url=excluded.url',
      id, item.name || '未命名', item.url || '', item.group || item.group_name || '人物',
      item.category || '未分类', item.source_asset_id || null, item.variant || null,
      item.storage || 'local', currentAccountId(), now());
    const r = get('SELECT * FROM na_asset_library WHERE id=?', id);
    return { id: r.id, name: r.name, url: r.url, group: r.group_name, category: r.category, createdAt: r.created_at };
  }
  // 资产图已生成但 asset_id 为空/失效时（历史任务只回写了 image_url），
  // 资产页会误判「未生成」，站位图也不会把它作为参考图。统一在这里补建资产库
  // 记录并回写 asset_id，所有项目、所有读取入口自动生效。
  function ensureAssetLibraryLink(asset) {
    if (!asset || !asset.image_url) return null;
    const url = String(asset.image_url);
    const libId = String(asset.asset_id || '');
    if (libId) {
      const linked = get('SELECT id,url FROM na_asset_library WHERE id=? AND account_id=?', libId, currentAccountId());
      if (linked?.url) return linked.id;
    }
    const existing = all('SELECT id FROM na_asset_library WHERE url=? AND account_id=?', url, currentAccountId())[0];
    const id = existing ? existing.id : uid('asset_');
    if (!existing) {
      addToLibrary({
        id, name: asset.name || '未命名', url,
        group: asset.type || '人物', category: '资产图',
        source_asset_id: asset.id, variant: asset.variant || null,
      });
    }
    if (!libId || libId !== id) patchExtractedAsset(asset.id, { asset_id: id });
    return id;
  }
  function removeFromLibrary(id) { run('DELETE FROM na_asset_library WHERE id=? AND account_id=?', id, currentAccountId()); return { ok: true }; }

  // ---------- 自有资源 ----------
  function addAsset(a) {
    const id = a.id || uid('asset_');
    run('INSERT INTO na_assets(id,project_id,account_id,name,url,mime_type,media_type,group_name,thumbnail_url,provider,provider_file_id,source_job_id,media_probe,created_at) '
      + 'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, a.project_id || null, currentAccountId(), a.name || '未命名', a.url || '', a.mime_type || null,
      a.media_type || null, a.group_name || null, a.thumbnail_url || null,
      a.provider || 'local', a.provider_file_id || null, a.source_job_id || null,
      stringify(a.media_probe || null), now());
    return getAsset(id);
  }
  function getAsset(id) {
    const r = get('SELECT * FROM na_assets WHERE id=? AND account_id=?', id, currentAccountId());
    if (!r) return null;
    return {
      id: r.id, asset_id: r.id, name: r.name, url: r.url, result_url: r.url,
      mime_type: r.mime_type, media_type: r.media_type, provider: r.provider,
      provider_file_id: r.provider_file_id, local_job_id: r.source_job_id,
      thumbnail_url: r.thumbnail_url, media_probe: parse(r.media_probe, null),
      created_at: r.created_at,
    };
  }
  function listAssets(projectId, limit = 200) {
    const acc = currentAccountId();
    const rows = projectId
      ? all('SELECT * FROM na_assets WHERE project_id=? AND account_id=? ORDER BY created_at DESC LIMIT ?', projectId, acc, limit)
      : all('SELECT * FROM na_assets WHERE account_id=? ORDER BY created_at DESC LIMIT ?', acc, limit);
    return rows.map((r) => ({
      id: r.id, asset_id: r.id, name: r.name, url: r.url, result_url: r.url,
      mime_type: r.mime_type, media_type: r.media_type, provider: r.provider,
      thumbnail_url: r.thumbnail_url, created_at: r.created_at,
    }));
  }

  // ---------- 分镜 ----------
  function getStoryboard(projectId) {
    // 只读：项目不存在时返回空分镜，不建空项目
    if (!findProjectRow(projectId)) {
      return { episodes: {}, episode_rev: {}, inherited_prompt: '', deleted_episodes: {}, project_ready: false };
    }
    const r = get('SELECT * FROM na_storyboards WHERE project_id=?', projectId);
    return {
      episodes: parse(r?.episodes, {}),
      episode_rev: parse(r?.episode_rev, {}),
      inherited_prompt: r?.inherited_prompt || '',
      deleted_episodes: parse(r?.deleted_episodes, {}),
    };
  }
  function saveStoryboard(projectId, doc) {
    if (!findProjectRow(projectId)) return { ok: false, project_ready: false, error: '项目不存在，未保存' };
    run('INSERT INTO na_storyboards(project_id,episodes,episode_rev,inherited_prompt,deleted_episodes,updated_at) '
      + 'VALUES(?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET episodes=excluded.episodes, '
      + 'episode_rev=excluded.episode_rev, inherited_prompt=excluded.inherited_prompt, '
      + 'deleted_episodes=excluded.deleted_episodes, updated_at=excluded.updated_at',
      projectId, stringify(doc.episodes || {}), stringify(doc.episode_rev || {}),
      String(doc.inherited_prompt || ''), stringify(doc.deleted_episodes || {}), now());
    return { ok: true };
  }

  // ---------- 小说原文 ----------
  function getNovel(projectId) {
    if (!findProjectRow(projectId)) return { ok: true, title: '', text: '', project_ready: false };
    const r = get('SELECT title,text FROM na_novels WHERE project_id=?', projectId);
    return { ok: true, title: r?.title || '', text: r?.text || '' };
  }
  function saveNovel(projectId, title, text) {
    if (!findProjectRow(projectId)) return { ok: false, project_ready: false, error: '项目不存在，未保存' };
    run('INSERT INTO na_novels(project_id,title,text,updated_at) VALUES(?,?,?,?) '
      + 'ON CONFLICT(project_id) DO UPDATE SET title=excluded.title, text=excluded.text, updated_at=excluded.updated_at',
      projectId, String(title || ''), String(text || ''), now());
    return { ok: true };
  }

  // 小说转剧本的模型回复偶尔会把「好的，我…」「已更新为…文件已保存」这类对话话术
  // 一起写进正文。检测到开头的对话话术 + 后面才有「第N集/场次号」时，只保留正文。
  function stripChatPreamble(text) {
    const s = String(text || '');
    const head = s.slice(0, 800);
    const marker = head.search(/(?:^|\n)\s*#{0,6}\s*\*{0,2}\s*(?:第\s*[0-9一二三四五六七八九十百零〇]+\s*集|\d{1,3}\s*[-－—]\s*\d{1,3})/);
    if (marker <= 0) return s;
    const pre = head.slice(0, marker);
    if (!/(已更新|已保存|文件已保存|请查收|以下是|我已|好的，我|帮你|为你)/.test(pre)) return s;
    return s.slice(marker).trimStart();
  }

  // 仅更新某一集剧本，不覆盖其他集与用户手动编辑的正文
  function setScriptEpisode(projectId, episode, text) {
    // 新项目没有 na_scripts 行时，UPDATE 会静默影响 0 行，转剧本结果就"生成成功但落不了库"。
    // 这里按主键 upsert，并按项目所有者写 account_id（与 saveScript 口径一致）。
    const projectRow = findProjectRow(projectId);
    if (!projectRow) return { ok: false, project_ready: false, error: '项目不存在，未保存' };
    const cur = getScript(projectId);
    const key = episodeKey(episode);
    // 单集正文自身已经带「第N集《标题》」时不再补头，避免每次后台写入都多出一行「第N集」。
    const ready = ensureEpisodeHead(key, stripChatPreamble(text));
    // 一次生成如果返回的是整本剧本（正文里有多个「第N集」标题），按集拆开分别存，
    // 否则整部戏会被塞进第1集，剧本页刷新后只看到一集、资产提取也只提取一集。
    const multi = splitEpisodes(ready);
    const incoming = Object.keys(multi).length > 1 ? multi : { [key]: ready };
    const episodes = { ...cur.script_episodes, ...incoming };
    const content = collapseDuplicateEpisodeHeads(Object.keys(episodes).map(Number).sort((a, b) => a - b)
      .map((n) => episodes[n] || '').filter(Boolean).join('\n\n'));
    const nextV = cur.script_version + 1;
    const ownerId = String(projectRow.account_id || '') || currentAccountId();
    run(`INSERT INTO na_scripts(project_id,content,script_episodes,script_version,updated_at,account_id)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(project_id) DO UPDATE SET content=excluded.content, script_episodes=excluded.script_episodes,
        script_version=excluded.script_version, updated_at=excluded.updated_at, account_id=excluded.account_id`,
      projectId, content, stringify(episodes), nextV, now(), ownerId);
    return { ok: true, script_version: nextV };
  }

  // ---------- 任务 ----------
  function createJob(job) {
    const id = job.id || uid('job_');
    run('INSERT INTO na_jobs(id,project_id,account_id,kind,status,request,response,error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      id, job.project_id || null, currentAccountId(), job.kind || 'video', job.status || 'pending',
      stringify(job.request || {}), stringify(job.response || {}), job.error || null, now(), now());
    return getJob(id);
  }
  function getJob(id) {
    const r = get('SELECT * FROM na_jobs WHERE id=? AND account_id=?', id, currentAccountId());
    if (!r) return null;
    return {
      id: r.id, kind: r.kind, project_id: r.project_id, status: r.status,
      created_at: r.created_at, updated_at: r.updated_at, error: r.error,
      request: parse(r.request, {}), response: parse(r.response, {}),
    };
  }
  function updateJob(id, patch) {
    const cur = getJob(id);
    if (!cur) return null;
    const status = patch.status != null ? patch.status : cur.status;
    const request = patch.request != null ? patch.request : cur.request;
    const response = patch.response != null ? patch.response : cur.response;
    run('UPDATE na_jobs SET status=?, request=?, response=?, error=?, updated_at=? WHERE id=? AND account_id=?',
      status, stringify(request), stringify(response), patch.error != null ? patch.error : cur.error, now(), id, currentAccountId());
    return getJob(id);
  }
  function listJobs(projectId, kind, limit = 200, offset = 0) {
    let sql = 'SELECT id FROM na_jobs WHERE account_id=?';
    const args = [currentAccountId()];
    if (projectId) { sql += ' AND project_id=?'; args.push(projectId); }
    if (kind) { sql += ' AND (kind=? OR kind LIKE ?)'; args.push(kind, `%:${kind}`); }
    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'; args.push(limit, offset);
    const ids = all(sql, ...args).map((r) => r.id);
    return { jobs: ids.map(getJob), has_more: ids.length >= limit };
  }

  // ---------- 小说转剧本：服务端持久化队列 ----------
  // 调度器在后台运行，没有请求上下文，所以这些函数一律显式传 accountId，
  // 不依赖 currentAccountId()。任务归属始终按 account_id 校验。
  const QUEUE_STATE = { QUEUED: 'queued', RUNNING: 'running', DONE: 'done', FAILED: 'failed', CANCELLED: 'cancelled' };
  function hasQueueCols() {
    try { return !!get("SELECT 1 FROM pragma_table_info('na_jobs') WHERE name='queue_state'"); }
    catch (_) { return false; }
  }
  function queueRow(r) {
    if (!r) return null;
    return {
      id: r.id, project_id: r.project_id, account_id: r.account_id, kind: r.kind,
      status: r.status, queue_state: r.queue_state || '', order_no: Number(r.order_no) || 0,
      attempts: Number(r.attempts) || 0,
      started_at: r.started_at || '', finished_at: r.finished_at || '', heartbeat_at: r.heartbeat_at || '',
      cancel_reason: r.cancel_reason || '', charged_credits: Number(r.charged_credits) || 0,
      billing_refunded: Number(r.billing_refunded) || 0, queue_paused: Number(r.queue_paused) || 0,
      error: r.error || null, request: parse(r.request, {}), response: parse(r.response, {}),
      created_at: r.created_at, updated_at: r.updated_at,
    };
  }
  // 按账户+项目列出队列任务（按 order_no 稳定排序，保证结果展示不乱序）
  function listQueueJobs(accountId, projectId, limit = 500) {
    if (!hasQueueCols()) return [];
    let sql = 'SELECT * FROM na_jobs WHERE account_id=? AND kind=?';
    const args = [String(accountId || ''), NOVEL_QUEUE_KIND];
    if (projectId) { sql += ' AND project_id=?'; args.push(projectId); }
    sql += ' ORDER BY order_no ASC, created_at ASC LIMIT ?'; args.push(Math.max(1, Math.min(1000, Number(limit) || 500)));
    return all(sql, ...args).map(queueRow);
  }
  function getQueueJob(id, accountId) {
    if (!hasQueueCols()) return null;
    const r = get('SELECT * FROM na_jobs WHERE id=? AND account_id=? AND kind=?', id, String(accountId || ''), NOVEL_QUEUE_KIND);
    return queueRow(r);
  }
  // 后台调度器专用：仅取任务本体，归属由调用方在入队时锁定，用于无人上下文执行
  function getQueueJobRaw(id) {
    if (!hasQueueCols()) return null;
    return queueRow(get('SELECT * FROM na_jobs WHERE id=? AND kind=?', id, NOVEL_QUEUE_KIND));
  }
  function nextQueueOrder() {
    if (!hasQueueCols()) return 0;
    return Number(get('SELECT COALESCE(MAX(order_no),0) n FROM na_jobs')?.n || 0);
  }
  function createQueueJobs(accountId, projectId, batchId, chapters, texts, title, concurrency) {
    if (!hasQueueCols()) return [];
    const acc = String(accountId || '');
    let order = Number(get('SELECT COALESCE(MAX(order_no),0) n FROM na_jobs')?.n || 0);
    const created = [];
    const tx = db.transaction(() => {
      for (const chapter of chapters) {
        const id = uid('novel_');
        order += 1;
        run(`INSERT INTO na_jobs(id,project_id,account_id,kind,status,request,response,error,created_at,updated_at,
             queue_state,order_no,attempts,started_at,finished_at,heartbeat_at,cancel_reason,charged_credits,billing_refunded,queue_paused)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, projectId || null, acc, NOVEL_QUEUE_KIND, QUEUE_STATE.QUEUED,
          stringify({ project_id: projectId, batch_id: batchId, chapter: Number(chapter),
            text: String(texts[chapter] || ''), title: title || '', concurrency: Number(concurrency) || 5 }),
          '{}', null, now(), now(), QUEUE_STATE.QUEUED, order, 0, '', '', '', '', 0, 0, 0);
        created.push(id);
      }
    });
    tx();
    return created;
  }
  // 原子抢占：全局并发 < globalLimit 且该账户 < perUserLimit 时，取 order_no 最小的排队任务置为 running。
  // better-sqlite3 为同步单线程，db.transaction 内完成「检查 + 更新」，不会重复抢占。
  function claimNextQueueJob(globalLimit, perUserLimit) {
    if (!hasQueueCols()) return null;
    const g = Math.max(1, Number(globalLimit) || 5);
    const u = Math.max(1, Number(perUserLimit) || 5);
    const tx = db.transaction(() => {
      const runningGlobal = Number(get("SELECT COUNT(*) n FROM na_jobs WHERE queue_state=?", QUEUE_STATE.RUNNING)?.n || 0);
      if (runningGlobal >= g) return null;
      // 找每个账户里未暂停、有排队任务且未达个人账户上限的候选
      const rows = all(`SELECT account_id, COUNT(*) n FROM na_jobs WHERE queue_state=? AND queue_paused=0
        GROUP BY account_id ORDER BY MIN(order_no) ASC`, QUEUE_STATE.QUEUED);
      for (const row of rows) {
        const runningUser = Number(get('SELECT COUNT(*) n FROM na_jobs WHERE queue_state=? AND account_id=?',
          QUEUE_STATE.RUNNING, row.account_id)?.n || 0);
        if (runningUser >= u) continue;
        const next = get(`SELECT * FROM na_jobs WHERE queue_state=? AND account_id=? AND queue_paused=0
          ORDER BY order_no ASC, created_at ASC LIMIT 1`, QUEUE_STATE.QUEUED, row.account_id);
        if (!next) continue;
        const upd = run(`UPDATE na_jobs SET queue_state=?, started_at=?, heartbeat_at=?, attempts=attempts+1, updated_at=?
          WHERE id=? AND queue_state=?`, QUEUE_STATE.RUNNING, now(), now(), now(), next.id, QUEUE_STATE.QUEUED);
        if (upd.changes) return queueRow(get('SELECT * FROM na_jobs WHERE id=?', next.id));
      }
      return null;
    });
    return tx();
  }
  function updateQueueJob(id, accountId, patch) {
    if (!hasQueueCols()) return null;
    const cur = getQueueJob(id, accountId);
    if (!cur) return null;
    const allowed = ['queue_state', 'status', 'error', 'response', 'request', 'finished_at', 'heartbeat_at',
      'charged_credits', 'billing_refunded', 'queue_paused', 'cancel_reason', 'attempts', 'order_no'];
    const sets = [], args = [];
    for (const k of allowed) {
      if (patch[k] === undefined) continue;
      sets.push(`${k}=?`);
      args.push((k === 'response' || k === 'request') ? stringify(patch[k]) : patch[k]);
    }
    if (!sets.length) return cur;
    sets.push('updated_at=?'); args.push(now());
    args.push(id, String(accountId || ''));
    run(`UPDATE na_jobs SET ${sets.join(',')} WHERE id=? AND account_id=?`, ...args);
    return getQueueJob(id, accountId);
  }
  // 后台执行器在无请求上下文下更新任务（不校验 account_id，因为任务已锁定）
  function updateQueueJobRaw(id, patch) {
    if (!hasQueueCols()) return null;
    const cur = getQueueJobRaw(id);
    if (!cur) return null;
    const allowed = ['queue_state', 'status', 'error', 'response', 'finished_at', 'heartbeat_at',
      'charged_credits', 'billing_refunded', 'queue_paused', 'cancel_reason'];
    const sets = [], args = [];
    for (const k of allowed) {
      if (patch[k] === undefined) continue;
      sets.push(`${k}=?`);
      args.push((k === 'response' || k === 'request') ? stringify(patch[k]) : patch[k]);
    }
    if (!sets.length) return cur;
    sets.push('updated_at=?'); args.push(now());
    args.push(id);
    run(`UPDATE na_jobs SET ${sets.join(',')} WHERE id=?`, ...args);
    return getQueueJobRaw(id);
  }
  function touchHeartbeat(id) {
    if (!hasQueueCols()) return;
    run('UPDATE na_jobs SET heartbeat_at=?, updated_at=? WHERE id=?', now(), now(), id);
  }
  // 崩溃恢复：running 且心跳超过阈值的任务退回 queued（attempts 保留，用于判断是否耗尽）
  function recoverStaleRunning(timeoutMs = 90000) {
    if (!hasQueueCols()) return 0;
    const cutoff = new Date(Date.now() - Math.max(10000, Number(timeoutMs) || 90000)).toISOString();
    return run(`UPDATE na_jobs SET queue_state=?, heartbeat_at='', error=?, updated_at=?
      WHERE queue_state=? AND heartbeat_at<>'' AND heartbeat_at<?`,
      QUEUE_STATE.QUEUED, '任务中断，已自动重新排队', now(), QUEUE_STATE.RUNNING, cutoff).changes;
  }
  // 单个任务扣费：返回 { ok, balance, need }；余额不足时不扣费
  function chargeQueueJob(accountId, jobId, amount) {
    const acc = String(accountId || '');
    const cost = Math.max(0, Number(amount) || 0);
    return db.transaction(() => {
      const w = get('SELECT * FROM na_wallet WHERE account_id=?', acc);
      const balance = Number(w?.available_credits || 0);
      if (balance < cost) return { ok: false, balance, need: cost };
      const next = Math.max(0, balance - cost);
      run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', next, now(), acc);
      recordLedger(acc, -cost, next, 'novel_chapter', jobId, '小说转剧本队列扣费');
      return { ok: true, balance: next, need: cost };
    })();
  }
  // 失败/取消退款：仅退一次，幂等
  function refundQueueJob(accountId, jobId, amount) {
    const acc = String(accountId || '');
    const cost = Math.abs(Number(amount) || 0);
    if (!(cost > 0)) return 0;
    return db.transaction(() => {
      const job = get('SELECT id, billing_refunded FROM na_jobs WHERE id=? AND account_id=?', jobId, acc);
      if (!job || Number(job.billing_refunded) === 1) return 0;
      const w = get('SELECT * FROM na_wallet WHERE account_id=?', acc);
      const next = Number(w?.available_credits || 0) + cost;
      run('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?', next, now(), acc);
      recordLedger(acc, cost, next, 'novel_chapter_refund', jobId, '小说转剧本失败/取消退款');
      run('UPDATE na_jobs SET billing_refunded=1 WHERE id=?', jobId);
      return cost;
    })();
  }
  function pauseQueue(accountId, projectId, paused) {
    if (!hasQueueCols()) return 0;
    let sql = 'UPDATE na_jobs SET queue_paused=? WHERE account_id=? AND queue_state=?';
    const args = [paused ? 1 : 0, String(accountId || ''), QUEUE_STATE.QUEUED];
    if (projectId) { sql += ' AND project_id=?'; args.push(projectId); }
    return run(sql, ...args).changes;
  }
  function queueSummary(accountId, projectId) {
    const jobs = listQueueJobs(accountId, projectId);
    const sum = { total: jobs.length, queued: 0, running: 0, done: 0, failed: 0, cancelled: 0, paused: 0 };
    jobs.forEach((j) => {
      const s = j.queue_state || (j.status === 'done' ? 'done' : j.status === 'failed' ? 'failed' : 'queued');
      if (sum[s] !== undefined) sum[s] += 1;
      if (j.queue_paused) sum.paused += 1;
    });
    return { summary: sum, jobs };
  }

  // ---------- 参考素材 ----------
  function listReferences(projectId) {
    return all('SELECT data FROM na_references WHERE project_id=? ORDER BY created_at DESC', projectId)
      .map((r) => parse(r.data, {}));
  }
  function getReference(id) {
    const r = get('SELECT data FROM na_references WHERE id=? AND account_id=?', id, currentAccountId());
    return r ? parse(r.data, {}) : null;
  }
  function addReference(projectId, ref) {
    const id = ref.id || uid('ref_');
    const r = { ...ref, id };
    run('INSERT INTO na_references(id,project_id,account_id,name,media_type,asset_id,url,description,data,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      id, projectId, currentAccountId(), r.name || '', r.media_type || 'image', r.asset_id || null,
      r.url || '', r.description || '', stringify(r), now());
    return r;
  }
  function removeReference(id) { run('DELETE FROM na_references WHERE id=? AND account_id=?', id, currentAccountId()); return { ok: true }; }

  // ---------- 通用配置 ----------
  function getConfig(key, fallback) {
    const r = get('SELECT value FROM na_config WHERE key=?', key);
    return r ? parse(r.value, fallback) : fallback;
  }
  function setConfig(key, value) {
    run('INSERT INTO na_config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
      key, stringify(value), now());
    return { ok: true };
  }
  function getPromptConfig(projectId) {
    const r = get('SELECT config FROM na_prompt_config WHERE project_id=?', projectId);
    return r ? parse(r.config, {}) : {};
  }
  function setPromptConfig(projectId, config) {
    run('INSERT INTO na_prompt_config(project_id,account_id,config,updated_at) VALUES(?,?,?,?) '
      + 'ON CONFLICT(project_id) DO UPDATE SET config=excluded.config, updated_at=excluded.updated_at',
      projectId, currentAccountId(), stringify(config), now());
    return { ok: true };
  }

  return {
    ACCOUNT_ID, uid, now,
    session, billingSummary, creditBalance, chargeCredits, listCreditLedger, setGenerationBilling, settleVideoBilling,
    chargeImageCredits, refundImageCredits, getImageBilling,
    ensureProject, createProject, getProject, getProjectSettings, updateProjectSettings,
    renameProject, listProjects, setCreativeState,
    listEmptyProjects, isProjectEmpty, deleteProjectRow, deleteEmptyProjects,
    getNovelCreative, createNovelCreative, updateNovelCreative, appendNovelMessage, listNovelMessages,
    saveNovelRequirements, getNovelRequirements, saveNovelProposalBatch, listNovelProposalBatches,
    listUnfinishedNovelCreative, deleteNovelCreative,
    getWorkbenchState, putWorkbenchState, getSubmitQueue, putSubmitQueue,
    getScript, saveScript, setScriptEpisode, splitEpisodes,
    getStoryboard, saveStoryboard,
    getNovel, saveNovel,
    listExtractedAssets, getExtractedAsset, upsertExtractedAsset, patchExtractedAsset, deleteExtractedAsset,
    listAssetLibrary, libraryCategories, addToLibrary, ensureAssetLibraryLink, removeFromLibrary,
    addAsset, getAsset, listAssets,
    createJob, getJob, updateJob, listJobs,
    NOVEL_QUEUE_KIND, QUEUE_STATE, hasQueueCols, listQueueJobs, getQueueJob, getQueueJobRaw,
    createQueueJobs, nextQueueOrder, claimNextQueueJob, updateQueueJob, updateQueueJobRaw, touchHeartbeat,
    recoverStaleRunning, chargeQueueJob, refundQueueJob, pauseQueue, queueSummary,
    listReferences, getReference, addReference, removeReference,
    getConfig, setConfig, getPromptConfig, setPromptConfig,
    isProjectOwner, isRowOwner,
  };
}

module.exports = { createStore };
