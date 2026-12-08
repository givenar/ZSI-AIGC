const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 前端提取完成后如何装 assets');
console.log(run(`grep -n 'generated_assets\\|payload.assets\\|d.assets\\|\\.assets = ' src/public/page_asset-gen.html | head -40`));

section('B. monitorGenerateTask / 轮询处理');
console.log(run(`grep -n 'function monitorGenerate\\|function handleGenerateResult\\|function applyGenerateResult' -A40 src/public/page_asset-gen.html | head -120`));

section('C. 场景去重 vs 站位不去重 对照(真实剧本统计)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const r=db.prepare("select content from na_scripts where project_id=?").get("project_793ab81233838e17932b");const s=String(r.content||"");const re=/场景\\s*(\\d+)\\s*[：:]\\s*([^】]+)】/g;let m;const all=[],head=new Set();while((m=re.exec(s))){all.push(m[2].trim());head.add(m[2].trim())}console.log("场景标记数(站位)",all.length,"唯一heading(场景)",head.size);const dup={};for(const h of all)dup[h]=(dup[h]||0)+1;console.log("重复:",Object.entries(dup).filter(([k,v])=>v>1).map(([k,v])=>k+"x"+v).join(", "))'`));

section('D. 落库时是否保留未提及的旧资产');
console.log(run(`grep -n 'obsolete\\|deleteExtractedAsset' src/routes/naApi.js | head -30`));

section('E. /api/extracted-assets 返回口径');
console.log(run(`grep -n "router.get('/extracted-assets'" -A12 src/routes/naApi.js`));
