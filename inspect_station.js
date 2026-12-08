const fs = require('fs');
const D = require('better-sqlite3');
const { execSync } = require('child_process');

// 1) 配置库里的站位相关模板
try {
  const cfg = new D('/opt/northaigc/data/config/config.db', { readonly: true });
  const rows = cfg.prepare("select code,content from na_config_prompts where code in ('asset_image_station','station_generation_logic')").all();
  console.log('=== CONFIG PROMPTS ===');
  rows.forEach(r => console.log('\n--- ' + r.code + ' (len=' + String(r.content || '').length + ') ---\n' + r.content));
} catch (e) { console.log('CFG ERR', e.message); }

// 2) 源码关键词定位
console.log('\n=== GREP KEYWORDS ===');
try {
  const out = execSync("grep -rnE '四宫格|宫格|实际参考图顺序|使用基准站位图|恢复原始描述|基准站位|站位图|station' src/public src/routes src/services --include=*.js --include=*.html | head -160", { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 });
  console.log(out);
} catch (e) { console.log('grep err', String(e.stdout || e.message).slice(0, 3000)); }
