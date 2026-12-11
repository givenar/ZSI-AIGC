'use strict';
/** 为指定项目里的陈默/林薇/林菲 各生成一张仿真人主版图，输出 URL 到 JSON。 */
const fs = require('fs');
const D = require('/opt/northaigc/app/node_modules/better-sqlite3');
const DB = '/opt/northaigc/data/db/drama_generator.db';
const BASE = 'http://127.0.0.1:5679';
const PID = process.env.PID || '';
const USER = 'usr_da31301f3592f16c2f6be753';
const NAMES = (process.env.NAMES || '陈默,林薇,林菲').split(',');
const MODEL = 'gpt-image-2';
const SIZE = '1024x1024';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = new D(DB, { readonly: false });

async function api(p, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', cookie: 'na_site_token=' + token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await res.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { raw: t }; }
  if (!res.ok && !(j && j.ok)) throw new Error(`${p} -> ${res.status} ${t.slice(0, 160)}`);
  return j;
}

(async () => {
  if (!PID) { console.error('need PID'); process.exit(1); }
  const token = 'site_img_' + Date.now();
  db.prepare('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
    .run(token, USER, new Date(Date.now() + 3 * 3600e3).toISOString(), new Date().toISOString());
  const out = [];
  try {
    const list = await api('/api/extracted-assets?projectId=' + encodeURIComponent(PID), { token });
    const arr = Array.isArray(list) ? list : (list.assets || []);
    for (const nm of NAMES) {
      const a = arr.find((x) => x.type === '人物' && String(x.name).startsWith(nm) && x.variant_type !== 'derivative');
      if (!a) { out.push({ name: nm, error: 'no asset' }); continue; }
      const sub = await api('/api/generate-asset-image?projectId=' + encodeURIComponent(PID), {
        method: 'POST', token, body: { id: a.id, asset_type: '人物', projectId: PID, size: SIZE, model: MODEL },
      });
      const taskId = sub.task_id || sub.id;
      const t0 = Date.now(); let done = null;
      while (Date.now() - t0 < 420000) {
        const d = await api('/api/tasks/' + encodeURIComponent(taskId) + '?projectId=' + encodeURIComponent(PID), { token });
        if (['done', 'failed'].includes(d.status) || ['done', 'failed'].includes(d.phase)) { done = d; break; }
        await sleep(4000);
      }
      out.push({ name: nm, asset_id: a.id, desc: a.description, gender: a.gender, age: a.age, status: done && (done.status || done.phase), image_url: done && (done.image_url || ''), error: done && done.error });
      console.log(nm, '->', out[out.length - 1].status, out[out.length - 1].image_url || out[out.length - 1].error || '');
    }
  } finally {
    try { db.prepare('DELETE FROM site_sessions WHERE token=?').run(token); } catch (_) {}
    fs.mkdirSync('/opt/northaigc/backups/desc-eval', { recursive: true });
    fs.writeFileSync('/opt/northaigc/backups/desc-eval/images.json', JSON.stringify(out, null, 2));
    db.close();
  }
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });