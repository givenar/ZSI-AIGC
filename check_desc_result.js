// 检查重提后人物 description 是否含五官/服饰/禁止撞脸
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const pid = process.argv[2] || 'project_3164267bb3f7d0ffa5a4';
const rows = db.prepare("select data from na_extracted_assets_v2 where project_id=? and type='人物' and data is not null").all(pid);
let n = 0, withFace = 0, withWardrobe = 0, withNoClone = 0;
for (const r of rows) {
  let d; try { d = typeof r.data==='string'?JSON.parse(r.data):r.data; } catch(e){continue;}
  if (d.variant_type === 'derivative') continue;
  n++;
  const desc = String(d.description||'');
  const hasFace = /脸型|眉|鼻|肤色|五官|鹅蛋脸|国字脸|瓜子脸|圆脸|长脸|方脸/.test(desc);
  const hasWardrobe = /身穿|上身|下身|外套|鞋|服饰|衣物|袍|袄|裙|衣/.test(desc);
  const hasNoClone = /禁止撞脸|禁止使用同一张脸|明显区分/.test(desc);
  if (hasFace) withFace++;
  if (hasWardrobe) withWardrobe++;
  if (hasNoClone) withNoClone++;
  if (n <= 4) {
    console.log('---', d.name);
    console.log('DESC:', desc.slice(0, 600));
    console.log('FLAGS face=' + hasFace + ' wardrobe=' + hasWardrobe + ' noClone=' + hasNoClone);
  }
}
console.log('SUMMARY people=' + n + ' withFace=' + withFace + ' withWardrobe=' + withWardrobe + ' withNoClone=' + withNoClone);
db.close();
