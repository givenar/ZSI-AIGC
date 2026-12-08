const path = require('path');
const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const cols = db.prepare('PRAGMA table_info(video_generations)').all().map(x => x.name);
console.log('COLS', cols.join(','));
const localCol = cols.find(c => /local/i.test(c));
const urlCol = cols.find(c => /video_url/i.test(c));
const rows = db.prepare(`select id,status,${urlCol} u,${localCol} l from video_generations order by id desc limit 15`).all();
for (const r of rows) {
  const u = r.u ? String(r.u) : '';
  const l = r.l ? String(r.l) : '';
  console.log(r.id, r.status, 'url=', u.slice(0, 55), 'local=', l.slice(0, 55) || '(empty)');
}
console.log('=== VIDEO SERVICE DOWNLOAD LOGIC ===');
const { execSync } = require('child_process');
try { console.log(execSync("sed -n '180,270p' /opt/northaigc/app/src/services/videoService.js").toString().slice(0, 2600)); } catch (e) {}
db.close();
