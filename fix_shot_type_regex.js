const fs = require('fs');
const p = 'src/public/page_storyboard.html';
let s = fs.readFileSync(p, 'utf8');
const crlf = s.includes('\r\n');
let t = s.replace(/\r\n/g, '\n');
const o = "if (/近景/.test(t) && !/固定镜头/.test(t)) return t + '（固定镜头）';";
const n = "if (/^近景/.test(t) && !/固定镜头/.test(t)) return t + '（固定镜头）';";
if (t.split(o).length - 1 !== 1) { console.log('MATCH_FAIL', t.split(o).length - 1); process.exit(2); }
t = t.replace(o, n);
fs.writeFileSync(p, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('PATCHED', 'crlf=' + crlf);
