const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 真实变体 data 样本');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select data from na_extracted_assets_v2 where json_extract(data,?.variant_type)=? limit 2").all("$","derivative");for(const r of rows){const o=JSON.parse(r.data);console.log("name:",o.name,"| age:",o.age,"| type:",o.variant_type);console.log("PROMPT:",String(o.image_prompt||"").slice(0,1000));console.log("---")}'`));

section('B. 生图提示词组装 (generateImage)');
console.log(run(`grep -n 'async function generateImage' -A75 src/public/page_asset-gen.html | head -95`));

section('C. 生图时 age 注入点');
console.log(run(`grep -n -E 'age|年龄段|年龄' src/public/page_asset-gen.html | grep -iE 'prompt|image_prompt|basePrompt|append|push|\\+' | head -40`));

section('D. 同一项目人物/场景随提取次数变化?');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/db/drama_generator.db",{readonly:true});const rows=db.prepare("select id,response from na_jobs where kind=? and project_id=? and status=? order by created_at").all("creation:asset_table","project_793ab81233838e17932b","done");for(const r of rows){let a=[];try{a=JSON.parse(r.response).assets||[]}catch(e){}const c={};for(const x of a){c[x.type]=(c[x.type]||0)+1}console.log(r.id,JSON.stringify(c))}'`));
