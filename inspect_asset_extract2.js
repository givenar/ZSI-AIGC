const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('A. 变体提示词 buildVariantPrompt 全文 (370-425)');
console.log(run(`sed -n '370,425p' src/routes/naApi.js`));

section('B. extractWardrobeText / 年龄在变体的注入 (2350-2440)');
console.log(run(`sed -n '2350,2440p' src/routes/naApi.js`));

section('C. 场景资产提示词生成 (1330-1360)');
console.log(run(`sed -n '1325,1360p' src/routes/naApi.js`));

section('D. 配置库表清单');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});console.log(db.prepare("select name from sqlite_master where type=?").all("table").map(r=>r.name).join(", "))'`));

section('E. 提取资产的落库/覆盖逻辑 (2106-2260)');
console.log(run(`sed -n '2106,2260p' src/routes/naApi.js`));
