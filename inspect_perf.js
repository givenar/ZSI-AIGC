const path = require('path');
const D = require('better-sqlite3');
const { execSync } = require('child_process');
const root = '/opt/northaigc';
const db = new D(path.join(root, 'data/db/drama_generator.db'), { readonly: true });

console.log('=== DB GROWTH HOTSPOTS ===');
try {
  const ig = db.prepare("select count(*) c, sum(length(image_url)) bytes from image_generations where image_url like 'data:image%'").get();
  console.log('image_generations base64:', ig.c, 'rows,', (ig.bytes / 1048576).toFixed(0) + 'MB');
} catch (e) { console.log('ig err', e.message); }
for (const t of ['image_generations', 'na_extracted_assets_v2', 'video_generations', 'na_projects', 'na_jobs']) {
  try { console.log(t, db.prepare('select count(*) c from ' + t).get().c, 'rows'); } catch (e) {}
}
console.log('db size MB', (require('fs').statSync(path.join(root, 'data/db/drama_generator.db')).size / 1048576).toFixed(0));

console.log('=== ASSET LIST PAGINATION ===');
for (const pat of [
  "grep -rn 'extracted-assets.*limit\\|LIMIT.*asset\\|assets.*limit' /opt/northaigc/app/src/routes/naApi.js | head -10",
  "grep -n 'api/extracted-assets\\|extracted-assets' /opt/northaigc/app/src/routes/naApi.js | head -12"
]) {
  try { console.log(execSync(pat).toString().trim().slice(0, 700) || '(none)'); } catch (e) { console.log('(none)'); }
}

console.log('=== NGINX STATIC CACHE ===');
for (const f of ['/etc/nginx/sites-enabled/default', '/etc/nginx/conf.d/northaigc.conf']) {
  if (require('fs').existsSync(f)) {
    try {
      const t = execSync(`grep -nE 'expires|cache|gzip|/static|location' ${f} | head -30`).toString().trim();
      console.log(f, t.slice(0, 900));
    } catch (e) {}
  }
}

console.log('=== UPLOAD SIZE LIMIT ===');
for (const pat of [
  "grep -rn 'fileSize\\|maxFileSize\\|limit.*mb\\|bodyParser.*limit\\|json.*limit' /opt/northaigc/app/src/app.js /opt/northaigc/app/src/routes/naApi.js | head -12"
]) {
  try { console.log(execSync(pat).toString().trim().slice(0, 700) || '(none)'); } catch (e) { console.log('(none)'); }
}

console.log('=== DISK ===');
console.log(execSync("df -h / | tail -1").toString().trim());
db.close();
