// 深入：真实别名数据、描述面板结构、提取模板全文、后端落库
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));

function showLines(rel, from, to) {
  const p = path.join(APP, rel);
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  for (let i = from; i <= Math.min(lines.length, to); i++) console.log(String(i).padStart(5), lines[i-1]);
}

console.log('========== 1. REAL CHARACTER aliases data ==========');
{
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const rows = db.prepare("select id,project_id,data from na_extracted_assets_v2 where type='character' and data is not null and data <> '' order by updated_at desc limit 5").all();
  for (const r of rows) {
    console.log('--- id', r.id, 'project', r.project_id);
    let d; try { d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; } catch(e) { console.log('parse err', e.message); continue; }
    console.log('keys:', Object.keys(d).join(','));
    console.log('aliases:', JSON.stringify(d.aliases), '| name:', d.name, '| base_name:', d.base_name);
  }
  // 统计有多少人物资产有 aliases
  const stat = db.prepare("select data from na_extracted_assets_v2 where type='character' and data is not null and data <> ''").all();
  let withAlias = 0, total = 0, samples = [];
  for (const r of stat) {
    try { const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      total++;
      const a = d.aliases;
      const has = Array.isArray(a) ? a.length > 0 : !!String(a||'').trim();
      if (has) { withAlias++; if (samples.length < 8) samples.push(d.name + ' => ' + JSON.stringify(a)); }
    } catch(e) {}
  }
  console.log('STAT character total', total, 'with aliases', withAlias);
  samples.forEach(s => console.log('  ', s));
  db.close();
}

console.log('\n========== 2. CARD RENDER + DESC PANEL ==========');
showLines('src/public/page_asset-gen.html', 2435, 2460);
console.log('--- DESC PANEL 2940-2985 ---');
showLines('src/public/page_asset-gen.html', 2940, 2990);
console.log('--- EDIT MODAL 325-350 ---');
showLines('src/public/page_asset-gen.html', 325, 350);

console.log('\n========== 3. CONFIG TEMPLATE asset_extract_system ==========');
{
  const db = new D('/opt/northaigc/data/config/config.db', { readonly: true });
  for (const t of ['na_config_prompts','na_config_kv']) {
    const cols = db.prepare('PRAGMA table_info('+t+')').all().map(c=>c.name);
    console.log('TABLE', t, 'cols', cols.join(','));
    const keyCol = cols.includes('key') ? 'key' : cols.includes('name') ? 'name' : cols[0];
    const rows = db.prepare('select * from '+t).all();
    for (const r of rows) {
      const kv = String(r[keyCol]||'');
      if (/asset_extract|extract_system|资产提取|asset_image_character/.test(kv)) {
        const valCol = cols.find(c => ['value','content','prompt','template','text','body'].includes(c));
        console.log('--- KEY', kv, 'VAL:', valCol ? String(r[valCol]||'').slice(0,5000) : JSON.stringify(r).slice(0,1000));
      }
    }
  }
  db.close();
}

console.log('\n========== 4. BACKEND EXTRACT PROMPT + SAVE ==========');
showLines('src/routes/naApi.js', 2290, 2320);
console.log('--- 2395-2440 ---');
showLines('src/routes/naApi.js', 2395, 2440);
console.log('--- 2450-2475 ---');
showLines('src/routes/naApi.js', 2450, 2475);
console.log('--- 2515-2535 ---');
showLines('src/routes/naApi.js', 2515, 2535);
