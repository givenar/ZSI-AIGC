'use strict';
// NorthAIGC 反馈助手 · CloudBase HTTP 云函数
// 基于 Node SDK v4.2+ 的 app.rdb() 操作 PostgreSQL
// 路由：POST /submit 提交反馈；GET /mine?visitor_id=xxx 查询我的反馈；GET /health 健康检查
import { createServer } from 'node:http';
import cloudbase from '@cloudbase/node-sdk';

const ENV_ID = process.env.CLOUDBASE_ENV_ID || 'old-woodpecker-d8g621cus47459bea';
const app = cloudbase.init({ env: ENV_ID });
const db = app.rdb();

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
}
function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function bodyOf(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({ __parseError: true }); }
    });
  });
}
function trim(s, n) { return String(s == null ? '' : s).slice(0, n || 4000); }

const server = createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url || '/', 'http://localhost');
  const path = url.pathname;

  try {
    if (path === '/health') return send(res, 200, { ok: true, service: 'northaigc-feedback', env: ENV_ID });

    if (path === '/submit' && req.method === 'POST') {
      const b = await bodyOf(req);
      if (b.__parseError) return send(res, 400, { ok: false, error: '请求格式错误' });
      const content = trim(b.content).trim();
      if (!content) return send(res, 400, { ok: false, error: '反馈内容不能为空' });
      const id = 'fb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      const { error } = await db.from('site_feedback').insert({
        id,
        visitor_id: trim(b.visitor_id, 100),
        user_id: trim(b.user_id, 100),
        account_id: trim(b.account_id, 100),
        category: trim(b.category, 40) || 'other',
        content,
        page_url: trim(b.page_url, 1000),
        project_id: trim(b.project_id, 100),
        status: 'new',
      });
      if (error) return send(res, 500, { ok: false, error: String(error.message || error) });
      return send(res, 200, { ok: true, success: true, id, message: '已收到反馈，我们会先记录再安排修复。' });
    }

    if (path === '/mine' && req.method === 'GET') {
      const vid = trim(url.searchParams.get('visitor_id'), 100);
      if (!vid) return send(res, 400, { ok: false, error: '缺少 visitor_id' });
      const { data, error } = await db.from('site_feedback')
        .select('id, category, content, status, reply, created_at')
        .eq('visitor_id', vid)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) return send(res, 500, { ok: false, error: String(error.message || error) });
      return send(res, 200, { ok: true, items: data || [] });
    }

    return send(res, 404, { ok: false, error: '未知操作' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
});

server.listen(9000, '0.0.0.0', () => {
  console.log('feedbackApi listening on 9000, env=' + ENV_ID);
});
