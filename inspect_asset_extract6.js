const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 表结构');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});console.log(db.prepare("PRAGMA table_info(na_extracted_assets_v2)").all().map(x=>x.name).join(", "))'`));

section('B. 变体样本 image_prompt');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select * from na_extracted_assets_v2 where variant_type=? limit 2").all("derivative");for(const r of rows){console.log("name:",r.asset_name||r.name,"| age:",r.age,"| age_span:",r.age_span);console.log("PROMPT:",String(r.image_prompt||"").slice(0,900));console.log("---")}'`));

section('C. parseScriptStations 实现');
console.log(run(`grep -n 'function parseScriptStations' src/routes/naApi.js | head -5`));
console.log(run(`grep -n 'function parseScriptStations' -A55 src/routes/naApi.js | head -70`));

section('D. 同一剧本多次提取记录(jobs)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select project_id,count(*) times,max(created_at) last from na_jobs where kind=? group by project_id having times>1 order by times desc limit 10").all("creation:asset_table");for(const r of rows)console.log(r.project_id,"x"+r.times,r.last)'`));
