const fs = require('fs');
function show(file, a, b) {
  console.log('\n########## [' + a + '-' + b + '] ##########');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (let i = a - 1; i < Math.min(b, lines.length); i++) console.log((i + 1) + ': ' + lines[i]);
}
show('/opt/northaigc/app/src/public/page_asset-gen.html', 2024, 2115);
show('/opt/northaigc/app/src/public/page_asset-gen.html', 3808, 3855);
