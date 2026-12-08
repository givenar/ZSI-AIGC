const path = require('path');
const D = require('better-sqlite3');
const root = '/opt/northaigc';
const db = new D(path.join(root, 'data/db/drama_generator.db'), { readonly: true });

console.log('=== ASSET JSON SAMPLE ===');
const a = db.prepare('select id,account_id,project_id,type,data from na_extracted_assets_v2 where data is not null and data <> \'\' limit 3').all();
for (const r of a) console.log(JSON.stringify(r).slice(0, 700));

console.log('=== ASSET URL PATTERNS ===');
const assets = db.prepare('select data from na_extracted_assets_v2 where data is not null').all();
const pat = { local: 0, base64: 0, proxy: 0, remote: 0, empty: 0 };
for (const row of assets) {
  let s = String(row.data || '');
  if (/data:image/.test(s)) pat.base64++;
  else if (/imageproxy\.zhongzhuan\.chat/.test(s)) pat.proxy++;
  else if (/\/static\/|\/storage\//.test(s)) pat.local++;
  else if (/https?:\/\//.test(s)) pat.remote++;
  else pat.empty++;
}
console.log(JSON.stringify(pat), 'total', assets.length);

console.log('=== VIDEO URL EXPIRY ===');
const v = db.prepare("select id,status,video_url from video_generations where video_url is not null and video_url<>'' order by id desc limit 5").all();
for (const r of v) {
  const u = String(r.video_url);
  console.log(r.id, r.status, u.slice(0, 75), /expires=|exp=/.test(u) ? 'HAS_EXPIRY' : 'NO_EXPIRY');
}

console.log('=== STORAGE DIR SIZES ===');
const fs = require('fs');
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
for (const d of [path.join(root, 'data/storage'), path.join(root, 'app/data/storage'), path.join(root, 'data/db')]) {
  console.log(d, dirSize(d));
}
console.log('=== DB FILE SIZES ===');
for (const f of fs.readdirSync(path.join(root, 'data/db'))) {
  console.log(f, (fs.statSync(path.join(root, 'data/db', f)).size / 1048576).toFixed(1) + 'MB');
}
console.log('=== STATIC MAP ===');
const { execSync } = require('child_process');
try { console.log(execSync("grep -rn \"express.static\\|/static/\" /opt/northaigc/app/src/app.js | head -20").toString()); } catch (e) {}
console.log('=== IMAGE PROXY USAGE SITES ===');
try { console.log(execSync("grep -rln 'uploadToImageProxy' /opt/northaigc/app/src | head -20").toString()); } catch (e) {}
db.close();
