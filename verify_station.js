const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
// 找一条有多个人物+场景参考的站位（截图里客厅那条）
const rows = db.prepare("select id,data from na_extracted_assets_v2 where type='人物站位'").all();
const hit = rows.map(r => { let d={}; try{d=JSON.parse(r.data);}catch(_){} return {id:r.id,d}; })
  .filter(x => (x.d.ref_characters||[]).length >= 2 && /客厅/.test(x.d.ref_scene_name||''))[0];
if (!hit) { console.log('NO SAMPLE'); process.exit(0); }
console.log('SAMPLE', hit.id, hit.d.name, '| chars:', (hit.d.ref_characters||[]).join(','));
console.log('description:', hit.d.description);
console.log('image_prompt:', hit.d.image_prompt);
console.log('\n预期 manifest: refs 场景排第一；prompt 单句（无连续动作流水账）');
