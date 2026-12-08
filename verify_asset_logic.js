// 服务器端纯逻辑验证：从 naApi.js 抽出改动后的函数体，验证行为
const fs = require('fs');
const src = fs.readFileSync('/opt/northaigc/app/src/routes/naApi.js', 'utf8');
const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/config/config.db', { readonly: true });

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail || ''); }
}

// 1. 人物主体补可区分面容
check('face helper exists', src.includes('function ensureDistinctFace'));
check('face dedup applied', src.includes('const usedFaceCombos = new Set()'));
// 实际调用 ensureDistinctFace：eval 其定义
const faceFnMatch = src.match(/  function faceHash[\s\S]*?  function faceComboOf[\s\S]*?\n  }\n/);
if (faceFnMatch) {
  const code = faceFnMatch[0].replace(/^  /gm, '');
  eval(code);
  const t1 = ensureDistinctFace('陆凡', '脸型剧本未描述；眉骨与眉眼剧本未描述；鼻子剧本未描述；肤色与肤质剧本未描述', '男', 0);
  const t2 = ensureDistinctFace('林语桐', '脸型剧本未描述；眉骨与眉眼剧本未描述；鼻子剧本未描述；肤色与肤质剧本未描述', '女', 0);
  check('face filled (no placeholder)', !/脸型剧本未描述|眉骨与眉眼剧本未描述/.test(t1), t1);
  check('faces differ across names', t1 !== t2, t1 + ' ||| ' + t2);
  const t3 = ensureDistinctFace('陆凡', t1, '男', 0);
  check('same name stable', t3 === t1);
  console.log('  face1:', t1);
  console.log('  face2:', t2);
} else check('face helper extractable', false);

// 2. 变体提示词无年龄
check('api variant no age', src.includes('年龄已由原版人物主体确定，此处不再重复描述'));
const ui = fs.readFileSync('/opt/northaigc/app/src/public/page_asset-gen.html', 'utf8');
check('ui variant no age', ui.includes('年龄已由原版人物主体确定，此处不再重复描述'));
check('ui detail strips age', ui.includes('年龄段|年龄信息未知|年龄'));

// 3. 场景空镜
check('scene backend guard', src.includes('纯空镜环境画面，画面内不出现任何人物'));
check('scene env prompt', src.includes('纯空镜环境画面，画面内不出现任何人物、人影、人物剪影或手部特写'));

// 4. 场景一一对应 + 数量稳定
check('scene one per marker', src.includes('场景与站位一一对应：按每个【场景N】标记逐条生成'));
check('scene id has sceneNo', src.includes("[projectId, sc.episode, sc.sceneNo, heading].join('|')"));
check('temperature 0', src.includes("max_tokens: 4096, temperature: 0,"));
check('keep imaged assets', src.includes('本轮 LLM 未提及的人物/道具'));

// 5. 模板
for (const code of ['asset_extract_system','asset_image_character']) {
  const r = db.prepare('select content from na_config_prompts where code=?').get(code);
  check('template ' + code + ' has 禁止撞脸', r && /禁止撞脸/.test(r.content));
}

console.log('\nRESULT', pass, 'passed,', fail, 'failed');
db.close();
process.exit(fail ? 1 : 0);
