const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
console.log('SCRIPT PROJECTS:');
console.log(JSON.stringify(db.prepare('select project_id,count(*) c from na_scripts group by project_id order by c desc limit 15').all(), null, 2));
console.log('PROJECT ACCOUNTS:');
try { console.log(JSON.stringify(db.prepare('select account_id,count(*) c from na_projects group by account_id').all(), null, 2)); } catch (e) { console.log(e.message); }
console.log('SITE SESSIONS:');
try { console.log(JSON.stringify(db.prepare('select token,account_id from site_sessions limit 5').all(), null, 2)); } catch (e) { console.log(e.message); }
