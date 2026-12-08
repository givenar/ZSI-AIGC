const fs = require('fs');
const cp = require('child_process');

const apiPath = '/opt/northaigc/app/src/routes/naApi.js';
const uiPath = '/opt/northaigc/app/src/public/page_asset-gen.html';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupDir = '/opt/northaigc/backups/variant-age-' + stamp;
fs.mkdirSync(backupDir, { recursive: true });
fs.copyFileSync(apiPath, backupDir + '/naApi.js');
fs.copyFileSync(uiPath, backupDir + '/page_asset-gen.html');

let api = fs.readFileSync(apiPath, 'utf8');
let ui = fs.readFileSync(uiPath, 'utf8');
const patAbs = '【绝对不变】脸型、五官（眉眼鼻唇）、肤色、妆容、身形、年龄感、气质与神态，任何情况下都必须与原版参考图完全一致。';
const patNew = '【绝对不变】脸型、五官（眉眼鼻唇）、肤色、妆容、身形、气质与神态，任何情况下都必须与原版参考图完全一致（年龄已由原版人物主体确定，此处不再重复描述）。';

// 后端 buildVariantPrompt
let apiCount = api.split(patAbs).length - 1;
if (apiCount) { api = api.split(patAbs).join(patNew); console.log('PATCH api abs x' + apiCount + ' OK'); }
else console.log('PATCH api abs SKIP');

// 前端 composeNativeAssetPrompt
let uiCount = ui.split(patAbs).length - 1;
if (uiCount) { ui = ui.split(patAbs).join(patNew); console.log('PATCH ui abs x' + uiCount + ' OK'); }
else console.log('PATCH ui abs SKIP');

// 前端变体 detail 清理链：剥掉 LLM 写的年龄短语
const detailAnchor = "          .replace(/[^。；;\\n]{0,40}(?:画面中|镜头中|出现在|出镜)[^。；;\\n]{0,60}/g, '')";
const detailNew = detailAnchor + "\n          .replace(/[^。；;\\n]{0,30}?(?:年龄段|年龄信息未知|年龄)[^。；;\\n]{0,30}/g, '')";
if (!ui.includes('年龄段|年龄信息未知|年龄')) {
  if (ui.includes(detailAnchor)) { ui = ui.replace(detailAnchor, detailNew); console.log('PATCH ui detail age OK'); }
  else console.log('PATCH ui detail age SKIP (anchor not found)');
} else console.log('PATCH ui detail age SKIP (already)');

// 后端 stripVariantMeta 也剥年龄短语（用于 state/detail）
const stripAnchor = "      .filter(x => x && !/(?:该外观|此外观|本外观|出现在|出镜|画面中|镜头中)/.test(x)).join('；');";
const stripNew = "      .filter(x => x && !/(?:该外观|此外观|本外观|出现在|出镜|画面中|镜头中)/.test(x))\n      .map(x => x.replace(/[^，,]{0,20}?(?:年龄段|年龄信息未知|年龄)[^，,]{0,20}/g, '').trim())\n      .filter(Boolean).join('；');";
if (!api.includes('年龄段|年龄信息未知|年龄')) {
  if (api.includes(stripAnchor)) { api = api.replace(stripAnchor, stripNew); console.log('PATCH api strip age OK'); }
  else console.log('PATCH api strip age SKIP (anchor not found)');
} else console.log('PATCH api strip age SKIP (already)');

fs.writeFileSync(apiPath, api);
fs.writeFileSync(uiPath, ui);
console.log('BACKUP', backupDir);
