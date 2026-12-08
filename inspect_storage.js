const fs = require('fs');
const path = require('path');
const D = require('better-sqlite3');

const root = '/opt/northaigc';
console.log('=== CONFIG FILES ===');
for (const f of [path.join(root, 'app/data/config.json'), path.join(root, 'app/config.json'), path.join(root, 'config/config.json'), path.join(root, 'data/config/config.json')]) {
  if (fs.existsSync(f)) {
    let raw = fs.readFileSync(f, 'utf8');
    try {
      const o = JSON.parse(raw);
      console.log(f, JSON.stringify(o.storage || o.image_proxy || o, (k, v) => /key|secret|token|password/i.test(k) ? '<hidden>' : v).slice(0, 900));
    } catch (e) { console.log(f, 'RAW', raw.slice(0, 400)); }
  }
}

console.log('=== STORAGE FILES ON DISK ===');
const dirs = [path.join(root, 'data/storage'), path.join(root, 'app/data/storage'), path.join(root, 'data'), path.join(root, 'app/src/public/library')];
for (const d of dirs) {
  if (!fs.existsSync(d)) { console.log(d, 'NOT_EXIST'); continue; }
  const ents = fs.readdirSync(d, { withFileTypes: true }).slice(0, 20);
  console.log(d, ents.map(e => e.name + (e.isDirectory() ? '/' : '')).join(' '));
}

console.log('=== DB IMAGE/VIDEO URL SAMPLES ===');
const db = new D(path.join(root, 'data/db/drama_generator.db'), { readonly: true });
for (const [table, col] of [['image_generations', 'image_url'], ['video_generations', 'video_url'], ['na_extracted_assets_v2', 'image_url']]) {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(x => x.name);
    if (!cols.includes(col)) { console.log(table, 'no col', col, cols.join(',')); continue; }
    const rows = db.prepare(`select ${col} u from ${table} where ${col} is not null and ${col}<>'' order by rowid desc limit 8`).all();
    console.log(table, rows.map(r => String(r.u).slice(0, 110)));
  } catch (e) { console.log(table, 'ERR', e.message); }
}
console.log('=== USER/PROJECT ISOLATION ===');
for (const t of ['na_users', 'na_projects', 'site_users', 'users', 'projects']) {
  try {
    const n = db.prepare(`select count(*) c from ${t}`).get().c;
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(x => x.name);
    console.log(t, n, cols.slice(0, 14).join(','));
  } catch (e) {}
}
db.close();
