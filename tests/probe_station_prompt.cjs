'use strict';
// 站位图提示词拼装探针：登录后拉取若干站位图的 station_manifest，检查是否满足新规则。
// 只读，不触发生成、不改数据。
const Database = require('better-sqlite3');
const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const DB = '/opt/northaigc/data/db/drama_generator.db';

async function login() {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(r.headers.get('set-cookie') || '').split(';')[0];
  if (!r.ok || !cookie) throw new Error('登录失败 ' + r.status);
  return cookie;
}

const BANNED = ['定妆照', '纯白无景背景'];
const REQUIRED = '本张画面共';

(async () => {
  const cookie = await login();
  const H = { Cookie: cookie };
  const db = new Database(DB, { readonly: true });
  const rows = db.prepare(`SELECT s.id, s.project_id, json_extract(s.data,'$.name') AS name,
      json_array_length(s.data,'$.ref_characters') AS nchar
    FROM na_extracted_assets_v2 s
    WHERE s.type='人物站位' AND json_extract(s.data,'$.image_url') IS NOT NULL
      AND s.account_id='acc_northaigc_local'
      AND json_array_length(s.data,'$.ref_characters') >= 1
    ORDER BY nchar DESC, s.updated_at DESC LIMIT 12`).all();
  console.log('候选', rows.length);
  for (const row of rows) {
    const pc = db.prepare("SELECT COUNT(*) c FROM na_extracted_assets_v2 WHERE project_id=? AND type='人物' AND json_extract(data,'$.image_url') IS NOT NULL").get(row.project_id);
    if (!pc.c) continue;
    const r = await fetch(BASE + '/api/extracted-assets/' + row.id + '?station_manifest=1', { headers: H });
    const d = await r.json();
    const m = d.station_manifest || {};
    const p = String(m.prompt || '');
    console.log('====', row.id, row.name, 'nchar=', row.nchar, 'refs=', (m.ref_urls || []).length,
      'banned=', JSON.stringify(BANNED.filter((x) => p.includes(x))), 'hasCount=', p.includes(REQUIRED));
    console.log(p.slice(0, 1200));
    console.log('...');
  }
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
