'use strict';
const fs = require('fs');
const p = '/opt/northaigc/app/src/routes/naApi.js';
let s = fs.readFileSync(p, 'utf8');
const pairs = [
  ['    const results = [];\n    for (const [pos, item] of rawItems.entries()) {',
   '    const results = await Promise.all(rawItems.map(async (item, pos) => {'],
  ["      if (!raw) { results.push({ index: resultIndex, url: '', error: '缺少素材地址' }); continue; }",
   "      if (!raw) return { index: resultIndex, url: '', error: '缺少素材地址' };"],
  ['      if (isCloudProxyUrl(raw)) { results.push({ index: resultIndex, url: raw, cached: true, skipped: true }); continue; }',
   '      if (isCloudProxyUrl(raw)) return { index: resultIndex, url: raw, cached: true, skipped: true };'],
  ['        if (cached) { results.push({ index: resultIndex, url: cached, cached: true }); continue; }',
   '        if (cached) return { index: resultIndex, url: cached, cached: true };'],
  ['        results.push({ index: resultIndex, url: proxyUrl, cached: false });',
   '        return { index: resultIndex, url: proxyUrl, cached: false };'],
  ["        results.push({ index: resultIndex, url: '', error: String(e?.message || e) });",
   "        return { index: resultIndex, url: '', error: String(e?.message || e) };"],
  ['    }\n    ok(res, { results });',
   '    }));\n    ok(res, { results });'],
];
for (const [o, n] of pairs) {
  const c = s.split(o).length - 1;
  if (c !== 1) throw new Error('marker count ' + c + ' for ' + o.slice(0, 70));
  s = s.replace(o, n);
}
fs.writeFileSync(p, s);
console.log('PARALLEL_FIXED');
