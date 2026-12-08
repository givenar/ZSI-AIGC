const fs = require('fs');
const { execSync } = require('child_process');
function show(title, file, range) {
  console.log('\n\n########## ' + title + ' ##########');
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const [a, b] = range;
    for (let i = a - 1; i < Math.min(b, lines.length); i++) console.log((i + 1) + ': ' + lines[i]);
  } catch (e) { console.log('ERR', e.message); }
}
// 站位图设置弹窗前端
show('station-image-settings.js FULL', '/opt/northaigc/app/src/public/workflow/station-image-settings.js', [1, 400]);
// 后端 buildStationManifest 及参考图排序
console.log('\n\n########## GREP buildStationManifest / 参考图顺序 / 场景排序 ##########');
try {
  const out = execSync("grep -rnE 'buildStationManifest|实际参考图顺序|station_manifest|reference_order|refOrder|场景.*排|sort.*场景|asset_image_station' src/routes src/services --include=*.js | head -120", { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 });
  console.log(out);
} catch (e) { console.log('grep err', String(e.stdout || e.message).slice(0, 3000)); }
