const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 真实变体 image_prompt 样本(看年龄从哪来)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select name,age,variant_type,substr(image_prompt,1,700) ip from na_extracted_assets_v2 where variant_type=? and image_prompt like ? limit 3").all("derivative","%年龄%");for(const r of rows){console.log("NAME:",r.name,"| age:",r.age);console.log(r.ip);console.log("---")}'`));

section('B. buildDeterministicScenes 全文');
console.log(run(`sed -n '1358,1425p' src/routes/naApi.js`));

section('C. buildStationAssets 场景数来源');
console.log(run(`sed -n '1248,1335p' src/routes/naApi.js`));

section('D. 前端可见资产过滤与计数');
console.log(run(`grep -n 'function visibleAssets\\|function filteredAssets\\|function updateCounts' -A18 src/public/page_asset-gen.html | head -90`));

section('E. 场景数量不一致: 是否每次提取都清旧场景');
console.log(run(`sed -n '2535,2575p' src/routes/naApi.js`));
