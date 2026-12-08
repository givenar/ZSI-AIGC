const fs = require('fs');
const D = require('better-sqlite3');

const dbPath = '/opt/northaigc/data/db/drama_generator.db';
const db = new D(dbPath, { readonly: true });

// 各业务表的最早/最晚时间与行数
const tables = ['app_users','admin_users','dramas','na_projects','scripts','na_scripts','episodes','characters','scenes','props','image_generations','na_extracted_assets_v2','video_generations','site_sessions','credit_ledger','recharge_orders'];
console.log('=== TABLE TIME RANGE ===');
for (const t of tables) {
  try {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(x => x.name);
    const c = db.prepare(`select count(*) c from ${t}`).get().c;
    const tc = cols.includes('created_at') ? 'created_at' : (cols.includes('createdAt') ? 'createdAt' : null);
    let range = 'no-date';
    if (tc) { const r = db.prepare(`select min(${tc}) a, max(${tc}) b from ${t}`).get(); range = (r.a || '-') + ' ~ ' + (r.b || '-'); }
    console.log(t.padEnd(26), 'rows=' + String(c).padEnd(6), range);
  } catch (e) { console.log(t.padEnd(26), 'ERR', String(e.message).slice(0, 50)); }
}
db.close();

// 找云开发导出残留文件
console.log('=== CLOUDBASE EXPORT FILES ===');
function walk(dir, depth, out) {
  if (depth > 4) return;
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return; }
  for (const n of names) {
    if (/node_modules|\.git|public\/library|data\/storage/i.test(n)) continue;
    const p = dir + '/' + n;
    let st;
    try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.isDirectory()) walk(p, depth + 1, out);
    else if (/\.(json|sql|csv)$/i.test(n) && /cloud|tcb|云开发|export|migrat|backup|dump|old/i.test(p)) out.push(p);
  }
}
const hits = [];
for (const base of ['/opt/northaigc', '/home/ubuntu']) walk(base, 0, hits);
console.log(hits.length ? hits.slice(0, 30).join('\n') : 'none');
