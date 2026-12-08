// 看清导入预览确认时 description 与 image_prompt 的流转，以及预览框渲染
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const lines = fs.readFileSync(path.join(APP, 'src/public/page_asset-gen.html'), 'utf8').split(/\r?\n/);

function show(a, b) { for (let i=a;i<=b;i++) console.log(String(i).padStart(5), lines[i-1]||''); }

console.log('========== 预览渲染 5190-5255 ==========');
show(5190, 5255);
console.log('\n========== 导入确认 5835-5895 ==========');
show(5835, 5895);
console.log('\n========== description/image_prompt 组装 1640-1730 ==========');
show(1640, 1730);
console.log('\n========== 1950-1975 ==========');
show(1950, 1975);
