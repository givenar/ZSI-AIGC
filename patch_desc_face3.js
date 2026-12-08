// 放宽同步条件：人物主体只要 image_prompt 有实质外观内容就同步，覆盖蒙面/遮挡角色
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const p = path.join(APP, 'src/routes/naApi.js');
let s = fs.readFileSync(p, 'utf8');
const OLD = "        if (!look || !/脸型|眉|鼻|肤色|五官/.test(look)) continue;";
const NEW = "        if (!look || look.length < 20 || !/男|女|身|发|衣|袍|服|裙|裤|蒙面|遮挡|脸|貌|体/.test(look)) continue;";
const c = s.split(OLD).length - 1;
if (c !== 1) { console.log('COUNT', c); process.exit(2); }
s = s.replace(OLD, NEW);
fs.writeFileSync(p, s);
console.log('PATCHED');
