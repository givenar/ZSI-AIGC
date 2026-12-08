const fs = require('fs');
const path = require('path');
const D = require('better-sqlite3');

const root = '/opt/northaigc/backups';
const mainDb = '/opt/northaigc/data/db/drama_generator.db';
const coreTables = ['projects','users','accounts','image_generations','na_extracted_assets_v2','video_generations','na_jobs','redeem_codes','scripts','characters','na_config'];

function walk(dir, out = []) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return out; }
  for (const name of names) {
    const p = path.join(dir, name);
    let st;
    try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.isDirectory()) {
      if (st.size < 200000) walk(p, out);
    } else if (st.size > 100 * 1024 * 1024) {
      out.push({ p, size: st.size, mtime: st.mtime });
    }
  }
  return out;
}

function analyze(p) {
  let db;
  try { db = new D(p, { readonly: true, fileMustExist: true }); }
  catch (e) { return { openError: String(e.message).slice(0, 100) }; }
  const r = {};
  for (const t of coreTables) {
    try { r[t] = db.prepare(`select count(*) c from ${t}`).get().c; } catch (e) { r[t] = '-'; }
  }
  try {
    const cols = db.prepare(`PRAGMA table_info(projects)`).all().map(x => x.name);
    if (cols.includes('created_at')) r.projTime = db.prepare(`select min(created_at) a, max(created_at) b from projects`).get();
    if (cols.includes('account_id')) r.projAccounts = db.prepare(`select account_id, count(*) c from projects group by account_id order by c desc limit 8`).all();
  } catch (e) {}
  try {
    const cols = db.prepare(`PRAGMA table_info(image_generations)`).all().map(x => x.name);
    if (cols.includes('created_at')) r.imgTime = db.prepare(`select min(created_at) a, max(created_at) b from image_generations`).get();
  } catch (e) {}
  db.close();
  return r;
}

console.log('=== MAIN DB ===');
console.log(analyze(mainDb));
console.log('=== BACKUP DBs (>100M) ===');
const files = walk(root).sort((a, b) => b.size - a.size);
for (const f of files) {
  console.log('---', f.p.replace(root, ''), (f.size / 1048576).toFixed(0) + 'M', f.mtime.toISOString().slice(0, 19));
  console.log(analyze(f.p));
}
