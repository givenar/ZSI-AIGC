const fs = require('fs');
const path = require('path');
const D = require('better-sqlite3');

const root = '/opt/northaigc/backups';
const mainDb = '/opt/northaigc/data/db/drama_generator.db';

// 1. 列出 backups 下所有文件，按时间排序（找最早的那批）
function walkAll(dir, out = []) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return out; }
  for (const name of names) {
    const p = path.join(dir, name);
    let st;
    try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.isDirectory()) walkAll(p, out);
    else out.push({ p: p.replace(root, ''), size: st.size, mtime: st.mtime });
  }
  return out;
}
const all = walkAll(root).sort((a, b) => a.mtime - b.mtime);
console.log('=== BACKUP FILES: EARLIEST 20 ===');
for (const f of all.slice(0, 20)) console.log(f.mtime.toISOString().slice(0, 19), (f.size / 1048576).toFixed(1) + 'M', f.p);
console.log('TOTAL FILES', all.length);

// 2. id 级对比：备份有、主库无
const newestBackup = '/opt/northaigc/backups/station-desc-20261207150444.db';
function ids(db, table, col) {
  try { return new Set(db.prepare(`select ${col} v from ${table}`).all().map(r => String(r.v))); }
  catch (e) { return new Set(); }
}
const main = new D(mainDb, { readonly: true });
const bak = new D(newestBackup, { readonly: true });
const checks = [
  ['image_generations', 'id'],
  ['na_extracted_assets_v2', 'id'],
  ['video_generations', 'id'],
  ['na_jobs', 'id'],
  ['characters', 'id'],
];
console.log('=== ID DIFF: newest backup vs main (backup-only = deleted records) ===');
for (const [t, col] of checks) {
  const a = ids(main, t, col), b = ids(bak, t, col);
  const onlyBak = [...b].filter(x => !a.has(x));
  console.log(t, 'main=' + a.size, 'bak=' + b.size, 'backupOnly=' + onlyBak.length, onlyBak.length ? 'sample=' + onlyBak.slice(0, 8).join(',') : '');
}
main.close(); bak.close();

// 3. 主库里是否有云开发迁移痕迹（表名/特殊字段）
console.log('=== MAIN TABLES ===');
const m = new D(mainDb, { readonly: true });
const tabs = m.prepare(`select name from sqlite_master where type='table' order by name`).all().map(r => r.name);
console.log(tabs.join(', '));
const cloudish = tabs.filter(t => /cloud|云|tcb|env|migration|import|old|legacy/i.test(t));
console.log('CLOUD-ISH TABLES', cloudish.length ? cloudish.join(', ') : 'none');
m.close();
