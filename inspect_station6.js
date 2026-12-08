const fs = require('fs');
const D = require('better-sqlite3');
console.log('=== 站位 data JSON 样本 ===');
try {
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const rows = db.prepare("select id,project_id,data from na_extracted_assets_v2 where type='人物站位' order by id desc limit 3").all();
  rows.forEach(r => {
    let d = {}; try { d = JSON.parse(r.data || '{}'); } catch (_) {}
    console.log('\n--- id=' + r.id + ' proj=' + r.project_id + ' ---');
    ['name','description','image_prompt','api_prompt','ref_scene_name','ref_characters','ref_props','use_base','prompt'].forEach(k => {
      const v = d[k]; console.log(k + ':', v == null ? '(空)' : String(v).slice(0, 800));
    });
  });
} catch (e) { console.log('ERR', e.message); }

console.log('\n=== imageClient 反宫格逻辑 1715-1745 ===');
try {
  const lines = fs.readFileSync('/opt/northaigc/app/src/services/imageClient.js', 'utf8').split(/\r?\n/);
  for (let i = 1715; i < 1748; i++) console.log((i + 1) + ': ' + lines[i]);
} catch (e) { console.log('ERR', e.message); }
