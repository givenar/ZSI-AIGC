// 别名健壮性：规范化函数 + 跨集合并取并集 + 落库规范化，避免"提取了也存不住"
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const p = path.join(APP, 'src/routes/naApi.js');
let s = fs.readFileSync(p, 'utf8');

function rep(oldStr, newStr, label, expect) {
  const c = s.split(oldStr).length - 1;
  const want = expect == null ? 1 : expect;
  if (c !== want) { console.log('SKIP', label, 'count', c, 'want', want); return; }
  s = s.split(oldStr).join(newStr);
  console.log('PATCHED', label);
}

// 1) 新增 normalizeAliases 辅助函数（放在 assetNameKey 后）
rep(
  "  function assetNameKey(name) { return String(name || '').trim().toLowerCase().replace(/\\s+/g, ''); }",
  "  function assetNameKey(name) { return String(name || '').trim().toLowerCase().replace(/\\s+/g, ''); }\n" +
  "  function normalizeAliases(v) {\n" +
  "    let arr = [];\n" +
  "    if (Array.isArray(v)) arr = v;\n" +
  "    else if (typeof v === 'string') arr = v.split(/[,，、;；]+/);\n" +
  "    return [...new Set(arr.map(x => String(x || '').trim())\n" +
  "      .filter(x => x && x !== '无' && x !== '未知' && !/^剧本/.test(x)))].slice(0, 12);\n" +
  "  }",
  'normalizeAliases-fn'
);

// 2) 合并循环：aliases 单独并集合并，不进通用 !prev[k] 循环
rep(
  "              for (const k of ['gender', 'age', 'role', 'aliases']) {\n" +
  "                if (!prev[k] && a[k]) prev[k] = a[k];\n" +
  "              }",
  "              for (const k of ['gender', 'age', 'role']) {\n" +
  "                if (!prev[k] && a[k]) prev[k] = a[k];\n" +
  "              }\n" +
  "              prev.aliases = normalizeAliases([...(prev.aliases || []), ...normalizeAliases(a.aliases)]);",
  'merge-union'
);

// 3) entry 创建两处：aliases 用规范化（原来只收数组）
rep(
  "aliases: Array.isArray(a.aliases) ? a.aliases : [],",
  "aliases: normalizeAliases(a.aliases),",
  'entry-normalize', 2
);

// 4) 落库：新旧别名并集规范化
rep(
  "            aliases: a.aliases || old?.aliases || [],",
  "            aliases: normalizeAliases([...(a.aliases || []), ...(old?.aliases || [])]),",
  'save-normalize'
);

fs.writeFileSync(p, s);
console.log('DONE');
