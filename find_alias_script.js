// 找一个剧本里带明确别称线索、且 north 用户有权访问的项目，用于别名提取验证
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });

const cols = db.prepare('PRAGMA table_info(na_scripts)').all().map(c => c.name);
console.log('na_scripts cols:', cols.join(','));

// north 项目
const projCols = db.prepare('PRAGMA table_info(na_projects)').all().map(c => c.name);
console.log('na_projects cols:', projCols.join(','));
const northProjects = db.prepare("select id,name from na_projects where account_id='acc_northaigc_local'").all();
console.log('north projects:', northProjects.length);

// 别名线索正则：X总/X哥/X姐/X少爷/X小姐/人称X/绰号X/外号X/大家叫她X
const RE = /(?:人称|绰号|外号|大家叫[他她]?|都叫[他她]?|叫作?|被称为)([\u4e00-\u9fa5]{2,4})|([\u4e00-\u9fa5]{1,2})(?:总|哥|姐|少爷|小姐|公子|夫人|老板|师傅|警官|医生|老师)/g;

const rows = db.prepare('select project_id, content from na_scripts').all();
console.log('scripts:', rows.length);
const found = [];
for (const r of rows) {
  const text = String(r.content || '');
  if (text.length < 500) continue;
  const hits = new Set();
  let m;
  RE.lastIndex = 0;
  while ((m = RE.exec(text)) !== null) {
    const name = (m[1] || m[2] || '').trim();
    if (name && name.length >= 1 && name.length <= 4) hits.add(name + (m[0].match(/(总|哥|姐|少爷|小姐|公子|夫人|老板|师傅|警官|医生|老师)$/) ? ['总','哥','姐','少爷','小姐','公子','夫人','老板','师傅','警官','医生','老师'].find(x=>m[0].endsWith(x)) : ''));
  }
  if (hits.size) {
    const isNorth = northProjects.some(p => p.id === r.project_id);
    found.push({ project_id: r.project_id, len: text.length, isNorth, hits: [...hits].slice(0, 12) });
  }
}
found.sort((a,b) => (b.isNorth - a.isNorth) || (b.len - a.len));
console.log('--- projects with alias hints (top 12) ---');
found.slice(0, 12).forEach(f => console.log(JSON.stringify(f)));
db.close();
