const fs = require('fs');
const { execSync } = require('child_process');
function grep(cmd) {
  console.log('\n########## ' + cmd + ' ##########');
  try { console.log(execSync(cmd, { encoding: 'utf8', maxBuffer: 1024*1024*6 })); }
  catch (e) { console.log('err', String(e.stdout || e.message).slice(0, 2500)); }
}
grep("grep -n 'function selectedPositionRefs\\|selectedPositionRefs\\s*=\\|function cleanStationBody\\|function stripRefPrefix\\|basePrompts\\[' src/public/page_asset-gen.html | head -60");
grep("grep -n '文件[0-9]\\|文件\\${' src/public/page_asset-gen.html | head -40");
