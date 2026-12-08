const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const rows = db.prepare("select data from na_extracted_assets_v2 where project_id=? and type='人物' and data is not null").all('project_3164267bb3f7d0ffa5a4');
for (const r of rows) {
  let d; try { d = typeof r.data==='string'?JSON.parse(r.data):r.data; } catch(e){continue;}
  if (d.variant_type === 'derivative') continue;
  const desc = String(d.description||'');
  if (/脸型|眉|鼻|肤色|五官/.test(desc)) continue;
  console.log('---', d.name, '| gender', d.gender, '| age', d.age, '| role', d.role);
  console.log('DESC  :', desc.slice(0, 300));
  console.log('PROMPT:', String(d.image_prompt||'').slice(0, 500));
}
db.close();
