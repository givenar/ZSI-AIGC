const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
// 用有有效会话的用户，找他有脚本的项目
const s = db.prepare('select user_id,token from site_sessions order by expires_at desc limit 1').get();
console.log('USER', s && s.user_id, 'TOKEN', s && s.token);
console.log('APP_USERS:');
console.log(JSON.stringify(db.prepare('select * from app_users limit 10').all(), null, 2).slice(0, 2500));
// app_users 里找 user_id 对应 account_id
const u = db.prepare('select * from app_users where id=?').get(s.user_id);
console.log('THIS USER:', JSON.stringify(u));
if (u) {
  const acc = u.account_id;
  console.log('ACCOUNT', acc);
  console.log('PROJECTS:', JSON.stringify(db.prepare('select id,name,account_id from na_projects where account_id=?').all(acc), null, 2));
}
