const fs = require('fs');
function show(file, a, b) {
  console.log('\n########## ' + file + ' [' + a + '-' + b + '] ##########');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (let i = a - 1; i < Math.min(b, lines.length); i++) console.log((i + 1) + ': ' + lines[i]);
}
show('/opt/northaigc/app/src/routes/naApi.js', 1335, 1470);
show('/opt/northaigc/app/src/routes/naApi.js', 1650, 1735);
