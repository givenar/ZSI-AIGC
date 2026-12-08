const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 生图请求组装 buildAssetImageRequest (1638-1706)');
console.log(run(`sed -n '1638,1706p' src/public/page_asset-gen.html`));

section('B. withVariantBasePrefix');
console.log(run(`grep -n 'function withVariantBasePrefix' -A12 src/routes/naApi.js`));

section('C. 变体真实样本(JS解析data)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select data from na_extracted_assets_v2 limit 4000").all();let n=0;for(const r of rows){let o;try{o=JSON.parse(r.data)}catch(e){continue}if(o.variant_type!=="derivative")continue;console.log("name:",o.name,"| age:",o.age);console.log("PROMPT:",String(o.image_prompt||"").slice(0,900));console.log("---");if(++n>=2)break}'`));

section('D. 场景资产真实样本(看是否含人物)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select data from na_extracted_assets_v2 limit 4000").all();let n=0;for(const r of rows){let o;try{o=JSON.parse(r.data)}catch(e){continue}if(o.type!=="场景")continue;console.log("name:",o.name);console.log("PROMPT:",String(o.image_prompt||"").slice(0,500));console.log("---");if(++n>=3)break}'`));
