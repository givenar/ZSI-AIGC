const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const t = db.prepare("select token,expires_at from site_sessions where user_id=? and expires_at>datetime('now') order by expires_at desc limit 1").get('usr_2feee3dbd80581a59fa4bdbe');
console.log('TOKEN', JSON.stringify(t));
const projs = db.prepare("select id,name from na_projects where account_id=? limit 15").all('acc_northaigc_local');
console.log('PROJECTS', JSON.stringify(projs));
// 找有脚本的
for (const p of projs) {
  const s = db.prepare('select length(content) len from na_scripts where project_id=?').get(p.id);
  if (s) console.log('HAS SCRIPT', p.id, s.len);
}
