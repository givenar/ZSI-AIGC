const fs = require('fs');
const D = require('better-sqlite3');
const { execSync } = require('child_process');

// 1) 表结构
console.log('=== TABLE COLS ===');
try {
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  console.log(db.prepare("pragma table_info(na_extracted_assets_v2)").all().map(x => x.name).join(', '));
  // 2) 站位样本
  const rows = db.prepare("select * from na_extracted_assets_v2 where type='人物站位' order by id desc limit 2").all();
  rows.forEach(r => {
    console.log('\n--- id=' + r.id + ' name=' + r.name + ' ---');
    ['description','image_prompt','api_prompt','ref_scene_name','ref_characters','ref_props','use_base'].forEach(k => console.log(k + ':', String(r[k] == null ? '' : JSON.stringify(r[k])).slice(0, 600)));
  });
} catch (e) { console.log('ERR', e.message); }

// 3) 站位图生图链路：asset-gen 前端站位生成 + 后端 generate-asset-image 对站位处理
console.log('\n=== 站位生成链路 grep ===');
try {
  const out = execSync("grep -rnE 'generate-asset-image|人物站位|generateStation|stationPromptWithTemplate|station.*grid|quad|聚合法' src/public/page_asset-gen.html src/routes/naApi.js src/services/imageService.js | grep -iE 'station|站位|quad|宫格' | head -80", { encoding: 'utf8', maxBuffer: 1024 * 1024 * 6 });
  console.log(out);
} catch (e) { console.log('err', String(e.stdout || e.message).slice(0, 3000)); }

// 4) naApi generate-asset-image 站位分支（1730-1830）
console.log('\n=== naApi 1735-1840 ===');
try {
  const lines = fs.readFileSync('/opt/northaigc/app/src/routes/naApi.js', 'utf8').split(/\r?\n/);
  for (let i = 1735; i < 1845; i++) console.log((i + 1) + ': ' + lines[i]);
} catch (e) { console.log('ERR', e.message); }
