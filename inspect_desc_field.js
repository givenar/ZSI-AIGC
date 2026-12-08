// 探查 description 字段：真实内容、来源、使用范围，以及和 image_prompt 的差异
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));

console.log('========== 1. 柳姨娘真实数据 ==========');
{
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const rows = db.prepare("select id,project_id,data from na_extracted_assets_v2 where type='人物' and data is not null").all();
  let found = 0;
  for (const r of rows) {
    let d; try { d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; } catch(e) { continue; }
    if (/柳姨娘|董徽|沈云窬|昭昭/.test(d.name || '')) {
      console.log('---', d.name, '| project', r.project_id, '| type', d.variant_type || 'primary');
      console.log('desc    :', String(d.description||'').slice(0, 500));
      console.log('prompt  :', String(d.image_prompt||'').slice(0, 700));
      console.log('aliases :', JSON.stringify(d.aliases));
      found++;
      if (found >= 6) break;
    }
  }
  console.log('found', found);
  db.close();
}

console.log('\n========== 2. description 字段的写入来源（后端） ==========');
{
  const p = path.join(APP, 'src/routes/naApi.js');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  lines.forEach((l, i) => {
    if (/description:|prev\.description|\.description\s*=|description:/.test(l) && i > 2250 && i < 2650) {
      console.log(String(i+1).padStart(5), l.trim().slice(0, 200));
    }
  });
}

console.log('\n========== 3. 导入预览面板的数据来源（前端） ==========');
{
  const p = path.join(APP, 'src/public/page_asset-gen.html');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  lines.forEach((l, i) => {
    if (/导入资产表预览|currentGenAssets|preview.*asset|genAssets|a\.description|item\.description|\.description\b/.test(l)) {
      console.log(String(i+1).padStart(5), l.trim().slice(0, 200));
    }
  });
}

console.log('\n========== 4. 面容补全函数用在哪 ==========');
{
  for (const rel of ['src/routes/naApi.js','src/public/page_asset-gen.html']) {
    const p = path.join(APP, rel);
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    lines.forEach((l, i) => {
      if (/faceHash|facePick|ensureDistinctFace|faceComboOf|补.*面容|剧本未描述/.test(l)) {
        console.log(rel, String(i+1).padStart(5), l.trim().slice(0, 200));
      }
    });
  }
}
