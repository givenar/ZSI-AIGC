const fs = require('fs');
const D = require('better-sqlite3');
console.log('=== 定位截图站位资产 ===');
try {
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const all = db.prepare("select id,project_id,data from na_extracted_assets_v2 where type='人物站位'").all();
  const hits = all.filter(r => /散着几张纸|黑色礼盒|陆凡|书房|真丝睡裙|镶嵌绿宝石/.test(r.data || ''));
  console.log('总站位资产:', all.length, '命中:', hits.length);
  hits.slice(0, 4).forEach(r => {
    let d = {}; try { d = JSON.parse(r.data || '{}'); } catch (_) {}
    console.log('\n--- id=' + r.id + ' proj=' + r.project_id + ' name=' + d.name + ' ---');
    ['description','image_prompt','api_prompt','ref_scene_name','ref_characters','ref_props','use_base','prompt','station_manifest_ready'].forEach(k => {
      const v = d[k]; console.log(k + ':', v == null ? '(空)' : String(v).slice(0, 1000));
    });
  });
} catch (e) { console.log('ERR', e.message); }

console.log('\n=== 站位资产写入逻辑 naApi 1140-1270 ===');
try {
  const lines = fs.readFileSync('/opt/northaigc/app/src/routes/naApi.js', 'utf8').split(/\r?\n/);
  for (let i = 1140; i < 1270; i++) console.log((i + 1) + ': ' + lines[i]);
} catch (e) { console.log('ERR', e.message); }
