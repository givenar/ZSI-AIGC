const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 模板表结构');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});console.log(JSON.stringify(db.prepare("PRAGMA table_info(na_config_prompts)").all(),null,2))'`));

section('B. asset_extract_system 全文 (人物主体要求)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});const r=db.prepare("select * from na_config_prompts where code=?").get("asset_extract_system");console.log(r?String(r.value||r.content||r.prompt||""):"NOT FOUND")'`));

section('C. asset_image_character / asset_image_scene 全文');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});for(const c of ["asset_image_character","asset_image_scene","code","co"]){const r=db.prepare("select * from na_config_prompts where code=?").get(c);console.log("=== "+c+" ===\\n"+(r?String(r.value||r.content||r.prompt||""):"NOT FOUND"))}'`));

section('D. 前端卡片年龄/描述渲染 (3000-3130)');
console.log(run(`sed -n '3000,3130p' src/public/page_asset-gen.html`));

section('E. 生成资产表落库收尾 (2440-2535)');
console.log(run(`sed -n '2440,2535p' src/routes/naApi.js`));

section('F. 人物主体生图提示词组装 (1620-1680)');
console.log(run(`sed -n '1620,1680p' src/routes/naApi.js`));
