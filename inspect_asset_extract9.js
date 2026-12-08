const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. LLM 提取调用参数 (2260-2350)');
console.log(run(`sed -n '2260,2350p' src/routes/naApi.js`));

section('B. scene_count 全部来源');
console.log(run(`grep -n 'scene_count' src/routes/naApi.js src/public/page_asset-gen.html | head -30`));

section('C. 批量生图与失败处理 (4240-4290)');
console.log(run(`sed -n '4240,4295p' src/public/page_asset-gen.html`));

section('D. 生图接口 generate-asset-image 失败分支');
console.log(run(`grep -n "router.post('/generate-asset-image'" -A45 src/routes/naApi.js | head -60`));

section('E. parseScriptStations 同heading重复情况(真实剧本)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const r=db.prepare("select content from na_scripts where project_id=?").get("project_793ab81233838e17932b");if(!r){console.log("NO SCRIPT");process.exit(0)}const s=String(r.content||"");const re=/场景\\s*(\\d+)\\s*[：:]\\s*([^】]+)】/g;let m,n=0;while((m=re.exec(s))){console.log(m[1],m[2].trim());if(++n>30)break}'`));
