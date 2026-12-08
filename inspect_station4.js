const fs = require('fs');
const D = require('better-sqlite3');
const { execSync } = require('child_process');

// 1) station 兜底模板
console.log('=== promptContracts station template ===');
try {
  const out = execSync("grep -rnE 'ASSET_IMAGE_TEMPLATES|station:' src/services/promptContracts.js | head -30", { encoding: 'utf8' });
  console.log(out);
} catch (e) { console.log('err', e.message); }
try {
  const s = fs.readFileSync('/opt/northaigc/app/src/services/promptContracts.js', 'utf8');
  const i = s.indexOf('ASSET_IMAGE_TEMPLATES');
  console.log(s.slice(i, i + 2600));
} catch (e) { console.log('ERR', e.message); }

// 2) use_base / 基准站位图 逻辑位置
console.log('\n=== use_base / 基准站位图 grep ===');
try {
  const out = execSync("grep -rnE 'use_base|base_off|基准站位|基线站位|base_station' src --include=*.js --include=*.html | head -80", { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 });
  console.log(out);
} catch (e) { console.log('err', String(e.stdout || e.message).slice(0, 2000)); }

// 3) 一条真实站位资产数据
console.log('\n=== 站位资产样本 ===');
try {
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const rows = db.prepare("select id,name,type,description,image_prompt,api_prompt,ref_scene_name,ref_characters,use_base from na_extracted_assets_v2 where type='人物站位' and (name like '%站位3%' or name like '%站位%') order by id desc limit 3").all();
  rows.forEach(r => {
    console.log('\n--- id=' + r.id + ' name=' + r.name + ' use_base=' + r.use_base + ' ---');
    console.log('ref_scene_name:', r.ref_scene_name, '| ref_characters:', r.ref_characters);
    console.log('description:', String(r.description || '').slice(0, 700));
    console.log('image_prompt:', String(r.image_prompt || '').slice(0, 700));
    console.log('api_prompt:', String(r.api_prompt || '').slice(0, 700));
  });
} catch (e) { console.log('ERR', e.message); }

// 4) 四宫格关键词全局
console.log('\n=== 宫格/四宫格 grep ===');
try {
  const out = execSync("grep -rnE '四宫格|4宫格|2×2|2x2|多宫格|九格|3x3|宫格|分镜格' src --include=*.js --include=*.html | head -80", { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 });
  console.log(out);
} catch (e) { console.log('err', String(e.stdout || e.message).slice(0, 2000)); }
