const fs = require('fs');
const D = require('better-sqlite3');

function readSafe(p) {
  try {
    let s = fs.readFileSync(p, 'utf8');
    // 脱敏所有疑似密钥
    s = s.replace(/("?(?:secret|secretId|secretKey|token|apiKey|password)"?\s*[:=]\s*)"[^"]+"/gi, '$1"<hidden>"');
    s = s.replace(/(ftk_|sk-)[A-Za-z0-9_-]+/g, '$1<hidden>');
    return s.slice(0, 1500);
  } catch (e) { return 'ERR ' + e.message; }
}
console.log('=== cloudbaserc.json (app) ===');
console.log(readSafe('/opt/northaigc/app/cloudbaserc.json'));

console.log('=== cloudfunctions dir ===');
try { console.log(fs.readdirSync('/opt/northaigc/app/cloudfunctions').join(', ')); } catch (e) { console.log(e.message); }

console.log('=== cloudbase SDK installed? ===');
for (const p of ['/opt/northaigc/app/node_modules/@cloudbase/node-sdk', '/opt/northaigc/admin/node_modules/@cloudbase/node-sdk']) {
  console.log(p, fs.existsSync(p));
}

console.log('=== cloudbase env usage in code ===');
function grep(dir, depth, out) {
  if (depth > 3) return;
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return; }
  for (const n of names) {
    if (/node_modules|\.git|library|storage|backups/i.test(n)) continue;
    const p = dir + '/' + n;
    let st;
    try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.isDirectory()) grep(p, depth + 1, out);
    else if (/\.(js|json|env)$/i.test(n)) {
      try {
        const s = fs.readFileSync(p, 'utf8');
        if (/cloudbase|cloudfunctions|envId|tcb-/i.test(s)) out.push(p);
      } catch (e) {}
    }
  }
}
const hits = [];
grep('/opt/northaigc/app/src', 0, hits);
grep('/opt/northaigc/app/cloudfunctions', 0, hits);
console.log(hits.length ? hits.slice(0, 25).join('\n') : 'none');

console.log('=== 11-26 era data identity check (main vs oldest big backup) ===');
const main = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const old = new D('/opt/northaigc/backups/db-before-epfix-20261207-133143.db', { readonly: true });
for (const t of ['dramas','episodes','characters','scenes','props']) {
  let a = 0, b = 0;
  try { a = main.prepare(`select count(*) c from ${t}`).get().c; } catch (e) {}
  try { b = old.prepare(`select count(*) c from ${t}`).get().c; } catch (e) {}
  console.log(t, 'main=' + a, 'oldestBigBackup=' + b, a === b ? 'SAME' : 'DIFF');
}
main.close(); old.close();
