const cp = require('child_process');
function run(cmd) {
  try { return cp.execSync(cmd, { cwd: '/opt/northaigc/app', encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }); }
  catch (e) { return 'ERR ' + (e.stdout || '') + ' ' + e.message; }
}
function section(t) { console.log('\n========== ' + t + ' =========='); }

section('1. 变体提示词函数位置');
console.log(run(`grep -rn 'buildVariantPrompt\\|stripVariantMeta\\|ensureVariantBaseRef' src/routes/naApi.js src/public/page_asset-gen.html | head -40`));

section('2. 年龄/音色在变体与资产里的引用');
console.log(run(`grep -rn 'ageInfer\\|年龄段\\|voiceTag\\|音色\\|年龄' src/routes/naApi.js src/services/ageInfer.js src/services/voiceTag.js | head -80`));

section('3. 场景资产模板(配置库)');
console.log(run(`node -e 'const D=require("better-sqlite3");const db=new D("/opt/northaigc/data/config/config.db",{readonly:true});const rows=db.prepare("select key,value from templates where key like ? or key like ?").all("%scene%","%asset%");for(const r of rows){console.log("--- "+r.key+" ("+(r.value||"").length+" chars) ---");console.log((r.value||"").slice(0,1200))}'`));

section('4. 空镜/无人物约束');
console.log(run(`grep -rn '空镜\\|无人物\\|不含人物\\|没有人物\\|不要人物' src --include=*.js --include=*.html | head -40`));

section('5. 资产提取逻辑入口');
console.log(run(`grep -rn '提取资产\\|extractAsset\\|buildStationAssets\\|asset_image_scene\\|asset_image_character\\|scene_asset\\|character_asset' src/routes/naApi.js | head -80`));

section('6. 前端资产数量渲染');
console.log(run(`grep -rn '场景\\|人物\\|角色' src/public/page_asset-gen.html | grep -iE 'count|length|filter|assets|资产' | head -50`));
