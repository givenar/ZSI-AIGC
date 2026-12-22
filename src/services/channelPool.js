'use strict';
/**
 * AI 通道池（Provider Pool）
 *
 * 目标：同一模型的多把密钥（同一中转站、同一模型）组成一个池，按「在途最少 + 权重」分发，
 * 让剧本 / 分镜 / 资产提取 / 生图可以并发跑在不同 key 上，缩短总耗时。
 *
 * 约束：
 * 1. 池内只放同一 base_url + 同一模型的 key —— 跨模型会改变画风与人物长相，绝不自动混用。
 * 2. 业务代码不直接持有 key：所有调用通过 execute()/acquire() 拿到的是「临时 config 副本」。
 * 3. kill switch（global_settings.channel_pool_enabled=0）时完全退回单通道行为，即原代码路径。
 * 4. 失败重试最多 2 次（共 3 次尝试），只对暂态错误（429/5xx/超时/网络/空响应）切换通道；
 *    积分不足、内容不合规、参数错误等业务错误不重试、不切换、不重复扣费。
 */
const settingsService = require('./settingsService');

const TABLE = 'na_channel_keys';
const SWITCH_KEY = 'channel_pool_enabled';
const POOL_TTL_MS = 15000;
const DEFAULT_MAX_CONCURRENCY = 3;
const DEFAULT_WEIGHT = 10;
const MAX_ATTEMPTS = 3;          // 首次 + 2 次切换
const TRIP_THRESHOLD = 3;        // 连续失败 N 次熔断
const TRIP_MS = 60000;           // 熔断时长
const AUTH_TRIP_MS = 5 * 60000;  // 密钥失效摘除时长
const COOLDOWN_429_MS = 15000;   // 429 后的通道冷却
const AFFINITY_TTL_MS = 30 * 60 * 1000;

let schemaReady = false;
const pools = new Map();      // configId -> { ts, channels: [] }
const states = new Map();     // `${configId}:${keyId}` -> state
const affinity = new Map();   // affinityKey -> { keyId, ts }

function ensureSchema(db) {
  if (schemaReady) return;
  db.prepare(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    id TEXT PRIMARY KEY,
    config_id INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT ${DEFAULT_WEIGHT},
    max_concurrency INTEGER NOT NULL DEFAULT ${DEFAULT_MAX_CONCURRENCY},
    rpm_limit INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  )`).run();
  db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${TABLE}_uniq ON ${TABLE}(config_id, api_key)`).run();
  schemaReady = true;
}

function invalidate() {
  pools.clear();
}

// ---------- 开关 ----------
function isEnabled(db) {
  try {
    const v = settingsService.getGlobalSetting(db, SWITCH_KEY, 1);
    return String(v) !== '0' && v !== 0 && v !== false;
  } catch (_) { return true; }
}
function setEnabled(db, on) {
  settingsService.setGlobalSetting(db, SWITCH_KEY, on ? 1 : 0);
  invalidate();
  return isEnabled(db);
}

// ---------- 池加载 ----------
function maskKey(k) {
  const s = String(k || '');
  return s.length <= 4 ? '****' : '****' + s.slice(-4);
}

function stateOf(configId, keyId) {
  const id = `${configId}:${keyId}`;
  let st = states.get(id);
  if (!st) {
    st = {
      inflight: 0, maxConc: DEFAULT_MAX_CONCURRENCY, success: 0, fail: 0,
      consecutiveFails: 0, tripUntil: 0, cooldownUntil: 0, lastError: '', lastUsedAt: 0,
      totalMs: 0, calls: 0, rpm: [], successStreak: 0, ewmaMs: 0,
    };
    states.set(id, st);
  }
  return st;
}

function loadPool(db, config) {
  const now = Date.now();
  const cached = pools.get(config.id);
  if (cached && now - cached.ts < POOL_TTL_MS) return cached;
  ensureSchema(db);
  let rows = [];
  try {
    rows = db.prepare(`SELECT * FROM ${TABLE} WHERE config_id=? AND enabled=1 ORDER BY weight DESC, created_at ASC`).all(config.id);
  } catch (_) { rows = []; }
  const channels = rows.map((r) => ({
    keyId: r.id,
    name: r.name || maskKey(r.api_key),
    api_key: r.api_key,
    weight: Number(r.weight) || DEFAULT_WEIGHT,
    maxConcurrency: Math.max(1, Math.min(32, Number(r.max_concurrency) || DEFAULT_MAX_CONCURRENCY)),
    rpmLimit: Number(r.rpm_limit) || 0,
  }));
  // 原有单通道密钥保留为「主通道」，保证与接入前一致、可随时回退。
  // 主通道权重更高：它通常是延迟最稳的线路，平时承担主要流量，只有排队时才溢出到其他 key，
  // 避免把请求均匀撒到慢线路上反而抬高 p50。
  if (config.api_key && !channels.some((c) => c.api_key === config.api_key)) {
    channels.push({
      keyId: 'primary', name: '主通道（原有）', api_key: config.api_key,
      weight: 50, maxConcurrency: 8, rpmLimit: 0,
    });
  }
  const pool = { ts: now, configId: config.id, channels };
  pools.set(config.id, pool);
  return pool;
}

function usable(channel, st, now) {
  if (st.tripUntil > now) return false;
  if (st.cooldownUntil > now) return false;
  if (st.inflight >= st.maxConc) return false;
  if (channel.rpmLimit > 0) {
    st.rpm = st.rpm.filter((t) => now - t < 60000);
    if (st.rpm.length >= channel.rpmLimit) return false;
  }
  return true;
}

function pick(pool, preferKeyId) {
  const now = Date.now();
  let best = null;
  let bestScore = Infinity;
  for (const ch of pool.channels) {
    const st = stateOf(pool.configId, ch.keyId);
    if (!usable(ch, st, now)) continue;
    // 在途压力（占本通道并发上限的比例）最低者优先，权重越高可承受越多在途；
    // 叠加近期平均耗时惩罚：同一中转站不同 key 会落到不同上游线路，实测快线 9s、慢线 22s，
    // 让慢线路只在快线路排满后才承接，可显著降低中位耗时。同分时给「亲和通道」加分。
    const pressure = st.inflight / Math.max(1, st.maxConc * (ch.weight / DEFAULT_WEIGHT));
    const latencyPenalty = ((st.ewmaMs || 12000) / 12000) * 0.4;
    const score = pressure + latencyPenalty - (ch.keyId === preferKeyId ? 0.5 : 0);
    if (score < bestScore) { bestScore = score; best = { ch, st }; }
  }
  return best;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function acquire(pool, { preferKeyId = '', waitMs = 25000 } = {}) {
  const deadline = Date.now() + waitMs;
  while (true) {
    const hit = pick(pool, preferKeyId);
    if (hit) {
      hit.st.inflight += 1;
      hit.st.calls += 1;
      hit.st.lastUsedAt = Date.now();
      if (hit.ch.rpmLimit > 0) hit.st.rpm.push(Date.now());
      return { configId: pool.configId, channel: hit.ch, state: hit.st, startedAt: Date.now() };
    }
    if (Date.now() >= deadline) return null;
    await sleep(120);
  }
}

function succeed(lease) {
  const st = lease.state;
  const sample = Date.now() - lease.startedAt;
  st.inflight = Math.max(0, st.inflight - 1);
  st.success += 1;
  st.consecutiveFails = 0;
  st.totalMs += sample;
  st.ewmaMs = st.ewmaMs ? Math.round(st.ewmaMs * 0.7 + sample * 0.3) : sample;
  st.successStreak += 1;
  // 自适应恢复：连续成功逐步把并发抬回声明上限
  if (st.successStreak % 5 === 0 && st.maxConc < lease.channel.maxConcurrency) st.maxConc += 1;
}

function parseRetryAfterMs(msg) {
  const m = /retry-after["':\s]+(\d+)/i.exec(String(msg || ''));
  if (m) return Math.max(1000, Number(m[1]) * 1000);
  return COOLDOWN_429_MS;
}

function fail(lease, error) {
  const st = lease.state;
  const msg = String((error && error.message) || error || '');
  st.inflight = Math.max(0, st.inflight - 1);
  st.fail += 1;
  st.consecutiveFails += 1;
  st.successStreak = 0;
  st.totalMs += Date.now() - lease.startedAt;
  st.lastError = msg.slice(0, 300);
  if (isAuthError(msg)) {
    // 密钥失效：长时间摘除，避免每批任务都先撞一次 401
    st.tripUntil = Date.now() + AUTH_TRIP_MS;
    st.cooldownUntil = Date.now() + AUTH_TRIP_MS;
  } else if (/429|rate.?limit|限流|too many/i.test(msg)) {
    // 429：降并发 + 冷却，随后靠成功次数逐步恢复
    st.maxConc = Math.max(1, Math.floor(st.maxConc / 2));
    st.cooldownUntil = Date.now() + parseRetryAfterMs(msg);
  } else {
    // 任何失败都短暂让位，保证「切换重试」不会反复砸同一个通道
    st.cooldownUntil = Math.max(st.cooldownUntil, Date.now() + 1500);
    if (st.consecutiveFails >= TRIP_THRESHOLD && isRetryable(error)) st.tripUntil = Date.now() + TRIP_MS;
  }
}

function isAuthError(msg) {
  return /HTTP\s*401|HTTP\s*403|unauthorized|invalid token|invalid api key|authentication|forbidden/i.test(String(msg || ''));
}

function isRetryable(error) {
  const msg = String((error && error.message) || error || '');
  // 业务类 / 鉴权类错误：不重试、不切换（切换也用同一把钥匙，重试只会拖慢并浪费请求）
  if (/积分不足|余额不足|insufficient|额度|内容不合规|违规|敏感|不合规|参数错误|invalid.*param|400 Bad Request/i.test(msg)) return false;
  // 密钥失效属于「单通道不可用」，应切到池内其他 key 继续完成；fail() 会把它摘除 5 分钟。
  return /429|rate.?limit|限流|too many|\b(500|502|503|504|520|521|522|523|524|525)\b|timeout|超时|ECONN|ETIMEDOUT|EAI_AGAIN|socket|网络|fetch failed|返回内容为空|empty/i.test(msg) || isAuthError(msg);
}

async function execute(db, log, opts, fn) {
  const { config, serviceType, kind = 'text', affinityKey = '' } = opts;
  const startedAll = Date.now();
  if (!isEnabled(db)) {
    const result = await fn(config);
    return { result, channel: null, attempts: 1, elapsed_ms: Date.now() - startedAll };
  }
  const pool = loadPool(db, config);
  if (pool.channels.length <= 1) {
    const result = await fn(config);
    return { result, channel: pool.channels[0] ? pool.channels[0].name : null, attempts: 1, elapsed_ms: Date.now() - startedAll };
  }
  let aff = '';
  if (affinityKey) {
    const hit = affinity.get(affinityKey);
    if (hit && Date.now() - hit.ts < AFFINITY_TTL_MS) aff = hit.keyId;
  }
  let lastErr = null;
  let silenceRetries = 0;
  const maxAttempts = Math.min(MAX_ATTEMPTS, pool.channels.length);
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const lease = await acquire(pool, { preferKeyId: aff, waitMs: attempt === 0 ? 25000 : 12000 });
    if (!lease) break;
    try {
      const cfg = { ...config, api_key: lease.channel.api_key };
      const result = await fn(cfg);
      succeed(lease);
      if (affinityKey) affinity.set(affinityKey, { keyId: lease.channel.keyId, ts: Date.now() });
      return { result, channel: lease.channel.name, attempts: attempt + 1, elapsed_ms: Date.now() - startedAll };
    } catch (e) {
      fail(lease, e);
      lastErr = e;
      if (!isRetryable(e)) throw e;
      // 上游不真流式（整段生成完才下发）时会长时间静默：换通道只会从头再等一遍，
      // 因此静默超时最多再试 1 次，不做 3 次跨通道重试。
      if (/silence timeout/i.test(String(e.message || ''))) {
        silenceRetries += 1;
        if (silenceRetries >= 1) throw e;
      }
      if (log && log.warn) {
        log.warn('[通道池] 通道失败，切换重试', {
          kind, channel: lease.channel.name, attempt: attempt + 1,
          error: String(e.message || '').slice(0, 160),
        });
      }
      await sleep(300 * (attempt + 1) + Math.floor(Math.random() * 250));
    }
  }
  throw lastErr || new Error('所有 AI 通道繁忙，请稍后重试');
}

/** 图片链路使用：按服务类型取默认配置的池，返回低层租约（由调用方 succeed/fail/release） */
function poolForService(db, serviceType) {
  const aiConfigService = require('./aiConfigService');
  const configs = aiConfigService.listConfigs(db, serviceType || 'image').filter((c) => c.is_active);
  const config = configs.find((c) => c.is_default) || configs[0];
  if (!config) return null;
  const pool = loadPool(db, config);
  return pool.channels.length ? pool : null;
}
async function acquireForService(db, serviceType, opts2) {
  const pool = poolForService(db, serviceType);
  if (!pool) return null;
  return acquire(pool, opts2);
}
function release(lease) {
  if (lease && lease.state) lease.state.inflight = Math.max(0, lease.state.inflight - 1);
}

// ---------- 管理后台 ----------
function listChannels(db, log) {
  ensureSchema(db);
  const aiConfigService = require('./aiConfigService');
  const configs = aiConfigService.listConfigs(db).filter((c) => ['text', 'image', 'storyboard_image', 'vision'].includes(c.service_type));
  const groups = configs.map((config) => {
    const pool = loadPool(db, config);
    const rows = db.prepare(`SELECT * FROM ${TABLE} WHERE config_id=? ORDER BY created_at ASC`).all(config.id);
    const keys = rows.map((r) => {
      const st = stateOf(config.id, r.id);
      return {
        id: r.id, name: r.name, key_masked: maskKey(r.api_key),
        weight: Number(r.weight), max_concurrency: Number(r.max_concurrency),
        rpm_limit: Number(r.rpm_limit), enabled: Number(r.enabled) === 1,
        inflight: st.inflight, current_concurrency: st.maxConc,
        success: st.success, fail: st.fail,
        avg_ms: st.calls ? Math.round(st.totalMs / st.calls) : 0,
        tripped: st.tripUntil > Date.now(), cooldown: st.cooldownUntil > Date.now(),
        last_error: st.lastError, last_used_at: st.lastUsedAt ? new Date(st.lastUsedAt).toISOString() : '',
      };
    });
    const primary = stateOf(config.id, 'primary');
    return {
      config_id: config.id, service_type: config.service_type, name: config.name,
      base_url: config.base_url, default_model: config.default_model,
      is_active: config.is_active, is_default: config.is_default,
      pool_size: pool.channels.length,
      primary: {
        key_masked: maskKey(config.api_key), inflight: primary.inflight,
        current_concurrency: primary.maxConc, success: primary.success, fail: primary.fail,
      },
      keys,
    };
  });
  return { enabled: isEnabled(db), groups, now: new Date().toISOString() };
}

function saveKey(db, input) {
  ensureSchema(db);
  const b = input || {};
  const configId = Number(b.config_id);
  if (!configId) throw new Error('缺少 config_id');
  const existingId = String(b.id || '').trim();
  let apiKey = String(b.api_key || '').trim();
  if (!apiKey && existingId) {
    const row = db.prepare(`SELECT api_key FROM ${TABLE} WHERE id=?`).get(existingId);
    apiKey = row ? row.api_key : '';
  }
  if (!apiKey) throw new Error('请填写 API Key');
  const id = existingId || ('chk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const name = String(b.name || '').trim() || ('通道 ' + maskKey(apiKey));
  const weight = Math.max(1, Math.min(100, Number(b.weight) || DEFAULT_WEIGHT));
  const maxConc = Math.max(1, Math.min(32, Number(b.max_concurrency) || DEFAULT_MAX_CONCURRENCY));
  const rpm = Math.max(0, Math.min(100000, Number(b.rpm_limit) || 0));
  const enabled = b.enabled === false || b.enabled === 0 || b.enabled === '0' ? 0 : 1;
  const ts = new Date().toISOString();
  db.prepare(`INSERT INTO ${TABLE}(id,config_id,name,api_key,weight,max_concurrency,rpm_limit,enabled,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, api_key=excluded.api_key, weight=excluded.weight,
      max_concurrency=excluded.max_concurrency, rpm_limit=excluded.rpm_limit, enabled=excluded.enabled, updated_at=excluded.updated_at`)
    .run(id, configId, name, apiKey, weight, maxConc, rpm, enabled, ts, ts);
  invalidate();
  return id;
}

function deleteKey(db, id) {
  ensureSchema(db);
  db.prepare(`DELETE FROM ${TABLE} WHERE id=?`).run(String(id || ''));
  invalidate();
}
function setKeyEnabled(db, id, enabled) {
  ensureSchema(db);
  db.prepare(`UPDATE ${TABLE} SET enabled=?, updated_at=? WHERE id=?`).run(enabled ? 1 : 0, new Date().toISOString(), String(id || ''));
  invalidate();
}
function resetBreakers() {
  for (const st of states.values()) {
    st.tripUntil = 0;
    st.cooldownUntil = 0;
    st.consecutiveFails = 0;
    st.maxConc = DEFAULT_MAX_CONCURRENCY;
  }
  return states.size;
}

module.exports = {
  ensureSchema, isEnabled, setEnabled, invalidate,
  execute, acquire, acquireForService, succeed, fail, release,
  listChannels, saveKey, deleteKey, setKeyEnabled, resetBreakers, maskKey,
  MAX_ATTEMPTS, TABLE, SWITCH_KEY,
};
