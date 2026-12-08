const D = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB = '/opt/northaigc/data/db/drama_generator.db';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const bak = '/opt/northaigc/backups/station-desc-' + stamp + '.db';
fs.copyFileSync(DB, bak);
console.log('BACKUP', bak);

function stripHeading(text) {
  let s = String(text || '').trim();
  if (!s) return s;
  s = s.replace(/^第\s*[0-9\uFF10-\uFF19]+\s*集[\s，,。]*/, '');
  const m = s.match(/画面\s*[：:]\s*([\s\S]+)$/);
  if (m && m[1].trim()) return m[1].trim();
  return s.replace(/^[\s\S]{0,120}?出场人物\s*[：:][^\n]*?[。\n]\s*/, '').trim();
}
function still(text, names) {
  let s = String(text || '').trim();
  if (!s) return s;
  const parts = s.split(/(?<=[。！？；;!?])/).map(x => x.trim()).filter(Boolean);
  if (!parts.length) return s;
  let out = parts[0];
  const list = Array.isArray(names) ? names : [];
  const hasName = list.some(n => n && out.includes(String(n)));
  if ((out.length < 18 || !hasName) && parts[1]) out += parts[1];
  return out.slice(0, 200);
}

const db = new D(DB);
const rows = db.prepare("select id,data from na_extracted_assets_v2 where type='人物站位'").all();
let changed = 0, skipped = 0;
const update = db.prepare('UPDATE na_extracted_assets_v2 SET data=?, updated_at=? WHERE id=?');
const now = new Date().toISOString();
for (const r of rows) {
  let d; try { d = JSON.parse(r.data || '{}'); } catch (_) { skipped++; continue; }
  const names = Array.isArray(d.ref_characters) ? d.ref_characters : [];
  let dirty = false;
  for (const key of ['description', 'image_prompt', 'api_prompt']) {
    const v = d[key];
    if (typeof v !== 'string' || !v.trim()) continue;
    const first = still(stripHeading(v), names);
    if (first && first !== v) { d[key] = first; dirty = true; }
  }
  if (dirty) { update.run(JSON.stringify(d), now, r.id); changed++; }
}
console.log('总站位', rows.length, '回填', changed, '跳过', skipped);

// 验证样本
const sample = db.prepare("select id,data from na_extracted_assets_v2 where type='人物站位' and id='asset_station_c523d3a819_06d0a5af7061'").get();
if (sample) { const d = JSON.parse(sample.data); console.log('SAMPLE description:', d.description); console.log('SAMPLE image_prompt:', d.image_prompt); }
