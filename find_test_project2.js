const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
console.log('SITE SESSIONS SCHEMA:');
console.log(JSON.stringify(db.prepare('PRAGMA table_info(site_sessions)').all(), null, 2));
console.log('SITE SESSIONS:');
console.log(JSON.stringify(db.prepare('select * from site_sessions limit 10').all(), null, 2));
console.log('NA PROJECTS sample:');
console.log(JSON.stringify(db.prepare('select * from na_projects limit 5').all(), null, 2).slice(0, 3000));
