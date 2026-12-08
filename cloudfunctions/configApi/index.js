'use strict';
// NorthAIGC 配置中心 · CloudBase HTTP 云函数
// 用 Node SDK 的 app.rdb() 操作 PostgreSQL。
// 读取公开（前端页面/主站服务器用），写入需 x-config-key。
// 路由：
//   GET  /health
//   GET  /public                      组装后的公开配置（主题/风格/提示词/生成逻辑）
//   GET  /admin/prompts               全部提示词模板
//   POST /admin/prompt                新增或更新模板
//   POST /admin/prompt-delete         删除模板
//   GET  /admin/kv                    全部键値配置
//   POST /admin/kv                    写入键值配置
import { createServer } from 'node:http';
import cloudbase from '@cloudbase/node-sdk';

const ENV_ID = process.env.CLOUDBASE_ENV_ID || 'old-woodpecker-d8g621cus47459bea';
const ADMIN_KEY = '169c0f307014235522c98ea24a8bc09e3c276d4d83101c99';
const app = cloudbase.init({ env: ENV_ID });
const db = app.rdb();

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Config-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
}
function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function bodyOf(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 500000) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { resolve({ __parseError: true }); }
    });
  });
}
function trim(s, n) { return String(s == null ? '' : s).slice(0, n || 20000); }
function text(v, fallback = '') {
  if (v == null) return fallback;
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}
function authorized(req) {
  return String(req.headers['x-config-key'] || '') === ADMIN_KEY;
}
function parseVal(raw) {
  try { return JSON.parse(raw); } catch (_) { return {}; }
}

// /public 短缓存，避免前端每次打开页面都打数据库
let cache = null;
let cacheAt = 0;
const CACHE_MS = 30000;

async function publicConfig() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  const [{ data: prompts, error: e1 }, { data: kvRows, error: e2 }] = await Promise.all([
    db.from('na_config_prompts').select('code, name, content, category, enabled, sort_order')
      .eq('enabled', 1).order('sort_order', { ascending: true }),
    db.from('na_config_kv').select('key, value'),
  ]);
  if (e1) throw new Error(String(e1.message || e1));
  if (e2) throw new Error(String(e2.message || e2));
  const pmap = {};
  for (const p of (prompts || [])) pmap[p.code] = String(p.content || '');
  const kv = {};
  for (const r of (kvRows || [])) kv[r.key] = parseVal(r.value);
  cache = {
    ok: true,
    version: Date.now(),
    prompts: pmap,
    styles: Array.isArray(kv.styles) ? kv.styles : [],
    theme: kv.theme && typeof kv.theme === 'object' ? kv.theme : {},
    logic: kv.logic && typeof kv.logic === 'object' ? kv.logic : {},
  };
  cacheAt = Date.now();
  return cache;
}
function invalidate() { cache = null; cacheAt = 0; }

async function upsertRow(table, keyCol, keyVal, payload) {
  const { data: existing, error: qerr } = await db.from(table).select(keyCol).eq(keyCol, keyVal);
  if (qerr) throw new Error(String(qerr.message || qerr));
  if (existing && existing.length) {
    const { error } = await db.from(table).update(payload).eq(keyCol, keyVal);
    if (error) throw new Error(String(error.message || error));
  } else {
    const { error } = await db.from(table).insert(payload);
    if (error) throw new Error(String(error.message || error));
  }
  return keyVal;
}

const server = createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url || '/', 'http://localhost');
  const path = url.pathname;

  try {
    if (path === '/health') return send(res, 200, { ok: true, service: 'northaigc-config', env: ENV_ID });

    if (path === '/public' && req.method === 'GET') {
      return send(res, 200, await publicConfig());
    }

    if (path.startsWith('/admin/')) {
      if (!authorized(req)) return send(res, 401, { ok: false, error: '配置写入密钥无效' });

      if (path === '/admin/prompts' && req.method === 'GET') {
        const { data, error } = await db.from('na_config_prompts')
          .select('id, category, code, name, content, variables, enabled, sort_order, updated_at, updated_by')
          .order('category', { ascending: true }).order('sort_order', { ascending: true });
        if (error) throw new Error(String(error.message || error));
        return send(res, 200, { ok: true, items: data || [] });
      }

      if (path === '/admin/prompt' && req.method === 'POST') {
        const b = await bodyOf(req);
        if (b.__parseError) return send(res, 400, { ok: false, error: '请求格式错误' });
        const code = trim(b.code, 100).trim();
        if (!code) return send(res, 400, { ok: false, error: '缺少模板 code' });
        if (!/^[a-zA-Z0-9_]{2,64}$/.test(code)) {
          return send(res, 400, { ok: false, error: '标识 code 只能包含英文、数字、下划线，长度 2-64 位' });
        }
        const id = trim(b.id, 100).trim() || ('cfg_' + code.replace(/[^a-zA-Z0-9_-]/g, '_'));
        // 防止新增模板静默覆盖已有模板。
        // upsertRow 按 code 更新：新模板若填了已被占用的 code，会直接改写原模板正文。
        // 后台转发时会补一个生成的 id，所以不能只看 id 是否为空，必须看该 id 在库里是否真实存在：
        //  - id 不存在（新建）→ code 已被任何记录占用就拒绝
        //  - id 存在（编辑）→ code 属于另一条记录才拒绝
        const { data: byCode, error: dupErr } = await db.from('na_config_prompts').select('id').eq('code', code);
        if (dupErr) throw new Error(String(dupErr.message || dupErr));
        const { data: byId, error: idErr } = await db.from('na_config_prompts').select('id').eq('id', id);
        if (idErr) throw new Error(String(idErr.message || idErr));
        const isEdit = !!(byId && byId.length);
        const occupied = (byCode || []).find(r => String(r.id) !== id);
        if (occupied || (!isEdit && (byCode || []).length)) {
          return send(res, 409, { ok: false, error: `标识 ${code} 已被占用：新增会覆盖原模板。请换一个唯一 code，或直接编辑原模板` });
        }
        const payload = {
          id,
          code,
          category: trim(b.category, 40) || 'other',
          name: trim(b.name, 100) || code,
          content: String(b.content ?? ''),
          variables: typeof b.variables === 'string' ? b.variables : JSON.stringify(b.variables || []),
          enabled: b.enabled === false || b.enabled === '0' ? 0 : 1,
          sort_order: Number(b.sort_order) || 0,
          updated_by: trim(b.updated_by, 100) || 'admin',
        };
        const savedId = await upsertRow('na_config_prompts', 'code', code, payload);
        invalidate();
        return send(res, 200, { ok: true, id: savedId });
      }

      if (path === '/admin/prompt-delete' && req.method === 'POST') {
        const b = await bodyOf(req);
        const id = trim(b.id, 100).trim();
        if (!id) return send(res, 400, { ok: false, error: '缺少 id' });
        const { error } = await db.from('na_config_prompts').delete().eq('id', id);
        if (error) throw new Error(String(error.message || error));
        invalidate();
        return send(res, 200, { ok: true });
      }

      if (path === '/admin/kv' && req.method === 'GET') {
        const { data, error } = await db.from('na_config_kv').select('key, value, description, updated_at');
        if (error) throw new Error(String(error.message || error));
        return send(res, 200, { ok: true, items: (data || []).map(r => ({ ...r, value: parseVal(r.value) })) });
      }

      if (path === '/admin/kv' && req.method === 'POST') {
        const b = await bodyOf(req);
        const key = trim(b.key, 100).trim();
        if (!key) return send(res, 400, { ok: false, error: '缺少 key' });
        const payload = {
          key,
          value: typeof b.value === 'string' ? b.value : JSON.stringify(b.value ?? {}),
          description: trim(b.description, 300),
          updated_by: trim(b.updated_by, 100) || 'admin',
        };
        await upsertRow('na_config_kv', 'key', key, payload);
        invalidate();
        return send(res, 200, { ok: true });
      }
    }

    return send(res, 404, { ok: false, error: '未知操作' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
});

server.listen(9000, '0.0.0.0', () => {
  console.log('configApi listening on 9000, env=' + ENV_ID);
});
