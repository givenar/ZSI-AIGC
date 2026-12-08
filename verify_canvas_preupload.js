'use strict';
const Database = require('better-sqlite3');

const db = new Database('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const rows = db.prepare(`SELECT id, data FROM na_extracted_assets_v2 ORDER BY updated_at DESC LIMIT 200`).all();
let row = null;
for (const item of rows) {
  try {
    const data = JSON.parse(item.data || '{}');
    const imageUrl = String(data.image_url || data.remote_image_url || '').trim();
    if (imageUrl) { row = { name: String(data.name || item.id), image_url: imageUrl }; break; }
  } catch (_) {}
}
if (!row) { console.log('NO_SAMPLE'); process.exit(1); }
db.close();

const url = 'https://northaigc.cn/api/media/cloudify';
const cookie = 'na_site_token=site_ce25ac646c0aee119af6322dd0c89057d1d2be83273d442b90e5a3de';
async function call() {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ index: 0, url: row.image_url, name: row.name }] }),
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  console.log('HTTP', res.status, text.slice(0, 600));
}

(async () => {
  console.log('SAMPLE', row.name, row.image_url);
  await call();
  await call();
})().catch((e) => { console.log('FATAL', e.message); process.exit(1); });
