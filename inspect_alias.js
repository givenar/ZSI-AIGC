// 探查人物资产字段结构与描述面板渲染，为加入"别名"字段定位改动点
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));

function read(rel, from, to) {
  const p = path.join(APP, rel);
  if (!fs.existsSync(p)) { console.log('NOFILE', rel); return; }
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  const s = Math.max(1, from || 1), e = Math.min(lines.length, to || lines.length);
  for (let i = s; i <= e; i++) console.log(String(i).padStart(5), lines[i-1]);
}

console.log('========== 1. FRONTEND alias/别名 references ==========');
{
  const p = path.join(APP, 'src/public/page_asset-gen.html');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  lines.forEach((l, i) => {
    if (/别名|alias|外貌|五官|性格|身份|音色|年龄段|性别/.test(l)) {
      console.log(String(i+1).padStart(5), l.slice(0, 220));
    }
  });
}

console.log('\n========== 2. BACKEND alias/别名 references ==========');
for (const rel of ['src/routes/naApi.js', 'src/services/ageInfer.js', 'src/services/voiceTag.js']) {
  const p = path.join(APP, rel);
  if (!fs.existsSync(p)) continue;
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  const hits = [];
  lines.forEach((l, i) => { if (/别名|alias|nickname/.test(l)) hits.push(String(i+1).padStart(5) + ' ' + l.slice(0, 200)); });
  console.log('---', rel, 'hits', hits.length);
  hits.slice(0, 40).forEach(h => console.log(h));
}

console.log('\n========== 3. TEMPLATE asset_extract_system ==========');
{
  const db = new D('/opt/northaigc/data/config/config.db', { readonly: true });
  try {
    const tables = db.prepare("select name from sqlite_master where type='table'").all().map(r => r.name);
    console.log('tables:', tables.join(','));
    for (const t of tables) {
      let cols;
      try { cols = db.prepare('PRAGMA table_info(' + t + ')').all().map(c => c.name); } catch(e) { continue; }
      const keyCol = cols.includes('key') ? 'key' : cols.includes('name') ? 'name' : null;
      if (!keyCol) continue;
      const rows = db.prepare('select * from ' + t + ' where ' + keyCol + ' like ?').all('%asset_extract%');
      for (const r of rows) {
        console.log('--- TABLE', t, 'KEY', r[keyCol]);
        const valCol = cols.find(c => ['value','content','prompt','template','text','body'].includes(c));
        if (valCol) console.log(String(r[valCol] || '').slice(0, 4000));
      }
    }
  } catch(e) { console.log('ERR', e.message); }
  db.close();
}

console.log('\n========== 4. REAL CHARACTER ASSET SAMPLE ==========');
{
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const cols = db.prepare('PRAGMA table_info(na_extracted_assets_v2)').all().map(c => c.name);
  console.log('cols:', cols.join(','));
  const rows = db.prepare("select * from na_extracted_assets_v2 where asset_type='character' and data is not null and data <> '' order by updated_at desc limit 3").all();
  for (const r of rows) {
    console.log('--- id', r.id, 'project', r.project_id, 'name', r.name || r.asset_name);
    let d; try { d = JSON.parse(r.data); } catch(e) { console.log('parse err'); continue; }
    console.log('data keys:', Object.keys(d).join(','));
    console.log('data snippet:', JSON.stringify(d).slice(0, 1200));
  }
  db.close();
}
