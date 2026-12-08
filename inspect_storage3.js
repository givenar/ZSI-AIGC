const path = require('path');
const fs = require('fs');
const D = require('better-sqlite3');
const root = '/opt/northaigc';
const db = new D(path.join(root, 'data/db/drama_generator.db'), { readonly: true });

console.log('=== VIDEO DOWNLOAD TO LOCAL? ===');
const { execSync } = require('child_process');
for (const pat of ['downloadVideo', 'video.*downloadBuffer', 'writeFileSync.*video', 'saveVideo', 'video.*fs\\.write', '\\.mp4']) {
  try {
    const out = execSync(`grep -rn '${pat}' /opt/northaigc/app/src/services/videoClient.js /opt/northaigc/app/src/services/videoService.js /opt/northaigc/app/src/routes/naApi.js | head -8`).toString().trim();
    console.log(pat, '=>', out.slice(0, 500) || '(none)');
  } catch (e) { console.log(pat, '(none)'); }
}

console.log('=== LOCAL VIDEO FILES ===');
function walk(p, ext, out, depth) {
  if (depth > 4 || out.length > 15) return;
  try {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      if (e.isDirectory()) walk(f, ext, out, depth + 1);
      else if (ext.test(e.name)) out.push(f);
    }
  } catch (e) {}
}
const vidFiles = [];
walk(path.join(root, 'data/storage'), /\.(mp4|mov|webm)$/i, vidFiles, 0);
console.log('videos in data/storage:', vidFiles.length, vidFiles.slice(0, 6));

console.log('=== ACCOUNT ISOLATION ===');
const acc = db.prepare('select account_id, count(*) c from na_extracted_assets_v2 group by account_id').all();
console.log('asset accounts:', acc.length, acc.slice(0, 8));
const proj = db.prepare('select account_id, count(*) c from na_projects group by account_id').all();
console.log('project accounts:', proj.length, proj.slice(0, 8));

console.log('=== STORAGE URL CONFIG ===');
try {
  const rows = db.prepare("select key,value from na_config where key like '%storage%' or key like '%base_url%' or key like '%proxy%'").all();
  for (const r of rows) console.log(r.key, String(r.value).replace(/https?:\/\/[^ ]+/g, u => u.startsWith('https://imageproxy') ? u : '<url>').slice(0, 150));
} catch (e) { console.log('na_config err', e.message); }
db.close();
