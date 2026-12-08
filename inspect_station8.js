const fs = require('fs');
const { execSync } = require('child_process');
function show(file, a, b) {
  console.log('\n########## ' + file + ' [' + a + '-' + b + '] ##########');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (let i = a - 1; i < Math.min(b, lines.length); i++) console.log((i + 1) + ': ' + lines[i]);
}
function grep(cmd) {
  console.log('\n########## GREP: ' + cmd + ' ##########');
  try { console.log(execSync(cmd, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 6 })); }
  catch (e) { console.log('err', String(e.stdout || e.message).slice(0, 2500)); }
}
// stripStationHeading 定义
grep("grep -n 'function stripStationHeading' src/routes/naApi.js");
// createAndGenerateImage 签名 / system_prompt
grep("grep -nE 'createAndGenerateImage|system_prompt|systemPrompt' src/services/imageClient.js | head -50");
// station_manifest PATCH 逻辑
show('/opt/northaigc/app/src/routes/naApi.js', 1480, 1550);
// 配置库 station 模板完整
console.log('\n########## CONFIG station prompts ##########');
try {
  const D = require('better-sqlite3');
  const cfg = new D('/opt/northaigc/data/config/config.db', { readonly: true });
  const rows = cfg.prepare("select code,content from na_config_prompts where code in ('asset_image_station','station_generation_logic')").all();
  rows.forEach(r => console.log('\n--- ' + r.code + ' ---\n' + r.content));
} catch (e) { console.log('ERR', e.message); }
