const fs = require('fs');
const path = require('path');
const root = '/opt/northaigc/backups';

function dirSize(p) {
  let n = 0, c = 0;
  try {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      if (e.isDirectory()) { const s = dirSize(f); n += s.n; c += s.c; }
      else { n += fs.statSync(f).size; c++; }
    }
  } catch (e) {}
  return { n, c };
}
function mb(n) { return (n / 1048576).toFixed(0) + 'M'; }

const rows = [];
for (const name of fs.readdirSync(root)) {
  const full = path.join(root, name);
  let st;
  try { st = fs.statSync(full); } catch (e) { continue; }
  const isDir = st.isDirectory();
  const { n, c } = isDir ? dirSize(full) : { n: st.size, c: 1 };
  // 判断内容类型
  let kind = '';
  if (isDir) {
    try {
      const files = fs.readdirSync(full);
      const hasDb = files.some(f => /\.db$|database/i.test(f));
      const hasJs = files.some(f => /\.(js|html|json)$/.test(f));
      kind = hasDb && hasJs ? 'db+code' : hasDb ? 'db' : hasJs ? 'code' : files.slice(0, 3).join(',');
    } catch (e) {}
  } else if (/\.db$/.test(name)) kind = 'db';
  rows.push({ name, size: n, count: c, mtime: st.mtime, kind });
}
rows.sort((a, b) => b.size - a.size);
const fmt = d => d.toISOString().slice(0, 16).replace('T', ' ');
console.log('TOTAL', rows.length, 'items,', mb(rows.reduce((s, r) => s + r.size, 0)));
console.log('name'.padEnd(52), 'size'.padStart(7), 'type'.padEnd(8), 'modified');
for (const r of rows) {
  console.log(r.name.padEnd(52), mb(r.size).padStart(7), String(r.kind).padEnd(8), fmt(r.mtime));
}
