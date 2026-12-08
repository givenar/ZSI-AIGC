const fs = require('fs');
function show(file, a, b) {
  console.log('\n########## ' + file + ' [' + a + '-' + b + '] ##########');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (let i = a - 1; i < Math.min(b, lines.length); i++) console.log((i + 1) + ': ' + lines[i]);
}
show('/opt/northaigc/app/src/routes/naApi.js', 1320, 1336);
show('/opt/northaigc/app/src/public/page_asset-gen.html', 3775, 3810);
show('/opt/northaigc/app/src/public/page_asset-gen.html', 3855, 3875);
show('/opt/northaigc/app/src/public/page_asset-gen.html', 5855, 5890);
show('/opt/northaigc/app/src/routes/naApi.js', 1468, 1482);
