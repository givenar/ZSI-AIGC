const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 配置库 prompts 全部 key');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});const rows=db.prepare("select * from na_config_prompts").all();for(const r of rows){console.log("KEY:",r.code||r.key,"| len:",String(r.value||r.content||"").length)}'`));

section('B. asset_extract_system 模板全文');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});const r=db.prepare("select * from na_config_prompts where code=? or key=?").get("asset_extract_system","asset_extract_system");if(r){const v=r.value||r.content||"";console.log(v.slice(0,6000))}else console.log("NOT FOUND")'`));

section('C. 人物主体生图提示词模板');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});for(const code of ["asset_image_character","asset_image_scene","code","co","asset_dialogue_filter"]){const r=db.prepare("select * from na_config_prompts where code=? or key=?").get(code,code);console.log("=== "+code+" ===");console.log(r?(r.value||r.content||"").slice(0,3000):"NOT FOUND")}'`));

section('D. 前端变体卡片年龄显示');
console.log(run(`grep -n 'age\\|年龄' src/public/page_asset-gen.html | head -60`));

section('E. 真实资产数量分布(近期项目)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select project_id,type,count(*) c from na_extracted_assets_v2 group by project_id,type order by project_id desc limit 40").all();for(const r of rows)console.log(r.project_id,r.type,r.c)'`));
