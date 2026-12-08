'use strict';

// 内存环形日志：记录前端调用的接口请求，以及后端对外部模型服务的调用。
// 重启后清空，避免把用户提示词等敏感内容长期落盘。

const MAX_ENTRIES = 500;
const entries = [];

function push(entry) {
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
}

// 前端请求日志：只记录方法、路径、状态码与耗时，不记录请求体
function inboundMiddleware() {
  return (req, res, next) => {
    const p = req.path || '';
    if (!(p.startsWith('/api') || p.startsWith('/admin/api'))) return next();
    if (p.includes('/request-logs')) return next();
    const start = Date.now();
    res.on('finish', () => {
      const qIndex = String(req.originalUrl || '').indexOf('?');
      const query = qIndex >= 0 ? req.originalUrl.slice(qIndex, qIndex + 121) : '';
      push({
        ts: new Date().toISOString(),
        kind: 'inbound',
        method: req.method,
        target: p + query,
        status: res.statusCode,
        ms: Date.now() - start,
        note: res.statusCode >= 400 ? '请求未成功，详见服务端日志' : '',
      });
    });
    next();
  };
}

// 外部模型调用日志：包裹全局 fetch，只记录非本站地址
function installFetchLogger() {
  if (globalThis.__naApiLogInstalled) return;
  const origin = globalThis.fetch;
  if (typeof origin !== 'function') return;
  globalThis.__naApiLogInstalled = true;

  globalThis.fetch = async function loggedFetch(input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    let host = '';
    try { host = new URL(url).host; } catch (_) { host = ''; }
    const isLocal = !host
      || /(^|\.)localhost(:\d+)?$/.test(host)
      || /^127\.0\.0\.1(:\d+)?$/.test(host)
      || /^0\.0\.0\.0(:\d+)?$/.test(host)
      || host.endsWith('.tcloudbase.com')
      || host.endsWith('.tcloudbaseapp.com');
    if (isLocal) return origin.apply(this, arguments);

    const start = Date.now();
    let status = 0;
    let note = '';
    try {
      const res = await origin.apply(this, arguments);
      status = res.status;
      if (!res.ok) note = `模型返回 HTTP ${res.status}`;
      return res;
    } catch (e) {
      note = e && (e.message || String(e));
      throw e;
    } finally {
      push({
        ts: new Date().toISOString(),
        kind: 'model',
        method: (init && init.method) || 'GET',
        target: url.slice(0, 300),
        status,
        ms: Date.now() - start,
        note: note.slice(0, 240),
      });
    }
  };
}

function list({ limit = 200, kind = '', q = '' } = {}) {
  const kw = String(q || '').toLowerCase();
  let rows = entries;
  if (kind) rows = rows.filter((r) => r.kind === kind);
  if (kw) {
    rows = rows.filter((r) => `${r.target} ${r.note} ${r.method} ${r.status}`.toLowerCase().includes(kw));
  }
  return rows.slice(-Math.max(1, Math.min(MAX_ENTRIES, Number(limit) || 200))).reverse();
}

module.exports = { push, inboundMiddleware, installFetchLogger, list };