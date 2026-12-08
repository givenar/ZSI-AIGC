// 用正确的中文 type 查别名真实分布 + 找出所有"描述面板"渲染点
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));

console.log('========== 1. ALIAS DISTRIBUTION (type=人物) ==========');
{
  const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
  const rows = db.prepare("select id,project_id,data from na_extracted_assets_v2 where type='人物' and data is not null and data <> '' order by updated_at desc").all();
  let withAlias = 0, total = 0;
  const samples = [], emptySamples = [];
  for (const r of rows) {
    try {
      const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      total++;
      const a = d.aliases;
      const arr = Array.isArray(a) ? a.filter(Boolean) : String(a||'').split(/[,，、;；]/).map(s=>s.trim()).filter(Boolean);
      if (arr.length) { withAlias++; if (samples.length < 12) samples.push(d.name + ' => ' + JSON.stringify(arr)); }
      else if (emptySamples.length < 6) emptySamples.push(d.name);
    } catch(e) {}
  }
  console.log('total', total, 'with aliases', withAlias, 'without', total - withAlias);
  console.log('--- samples with alias ---');
  samples.forEach(s => console.log('  ', s));
  console.log('--- samples without alias ---');
  emptySamples.forEach(s => console.log('  ', s));
  db.close();
}

console.log('\n========== 2. ALL RENDER POINTS OF aliases / description ==========');
{
  const p = path.join(APP, 'src/public/page_asset-gen.html');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  lines.forEach((l, i) => {
    if (/ag-desc|ag-aliases|别名|assetEditAliases|外貌 \/ 场景描述/.test(l)) {
      console.log(String(i+1).padStart(5), l.trim().slice(0, 200));
    }
  });
}

console.log('\n========== 3. VARIANT CARD RENDER FUNC (renderVariantCard) ==========');
{
  const p = path.join(APP, 'src/public/page_asset-gen.html');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  lines.forEach((l, i) => { if (/function renderVariant|function .*VariantCard|variantCard|isDerivative/.test(l)) console.log(String(i+1).padStart(5), l.trim().slice(0,160)); });
}

console.log('\n========== 4. EDIT MODAL OPEN - alias fill ==========');
{
  const p = path.join(APP, 'src/public/page_asset-gen.html');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  for (let i = 4880; i <= 4910; i++) console.log(String(i+1).padStart(5), lines[i]||'');
}
