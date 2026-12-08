const fs = require('fs');
const cp = require('child_process');
const D = require('better-sqlite3');

const cfgDbPath = '/opt/northaigc/data/config/config.db';
const apiPath = '/opt/northaigc/app/src/routes/naApi.js';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupDir = '/opt/northaigc/backups/asset-face-' + stamp;
fs.mkdirSync(backupDir, { recursive: true });

// ---- 备份 ----
fs.copyFileSync(apiPath, backupDir + '/naApi.js');
const cfgDb = new D(cfgDbPath);
cfgDb.backup(backupDir + '/config.db').then(() => {}).catch(() => {});
const before = {};
for (const code of ['asset_extract_system', 'asset_image_character']) {
  const r = cfgDb.prepare('select content from na_config_prompts where code=?').get(code);
  before[code] = r ? r.content : '';
  fs.writeFileSync(backupDir + '/' + code + '.txt', before[code] || '');
}

// ---- 1. 模板：asset_extract_system 要求补可区分面容、禁止撞脸 ----
let s = before.asset_extract_system || '';
const oldTail = '剧本未描述的项目如实写剧本未描述，禁止编造。';
const newTail = '剧本未描述的项目不得留空占位。'
  + '\n【面容可区分·强制】剧本没有写明五官、脸型、肤色、发型、身高体态时，禁止写「剧本未描述」占位；'
  + '必须按该人物的性别、身份、年龄与角色定位，补一组具体、可渲染、在本剧内固定的五官与体态特征（脸型、眉眼、鼻子、肤色、发型发色、身高体态都要写具体），'
  + '使每个角色仅凭这段文字就能画出互不相同的面部。'
  + '\n【禁止撞脸·强制】不同角色之间的脸型、眉眼、鼻子、肤色、发型必须有明显区别，严禁把多个人物写成同一组面容，严禁撞脸或同一张脸。'
  + '剧本已写明的外观特征优先照写，补充内容不得与剧本冲突。';
if (s.includes(oldTail)) {
  s = s.replace(oldTail, newTail);
  cfgDb.prepare('update na_config_prompts set content=?, updated_at=? where code=?')
    .run(s, new Date().toISOString(), 'asset_extract_system');
  console.log('PATCH extract_system OK');
} else {
  console.log('PATCH extract_system SKIP (tail not found)');
}

// ---- 2. 模板：asset_image_character 出生图时禁止撞脸 ----
let c = before.asset_image_character || '';
if (!/禁止撞脸/.test(c)) {
  c = c.replace(/严禁在画面中生成任何文字\s*$/, '严禁在画面中生成任何文字；人物五官须有明确辨识度，同一项目不同角色之间禁止撞脸、禁止同一张脸。');
  cfgDb.prepare('update na_config_prompts set content=?, updated_at=? where code=?')
    .run(c, new Date().toISOString(), 'asset_image_character');
  console.log('PATCH image_character OK');
} else {
  console.log('PATCH image_character SKIP (already)');
}
cfgDb.close();

// ---- 3. naApi.js：确定性面容补全函数 + 落库前对人物原版去重 ----
let api = fs.readFileSync(apiPath, 'utf8');

const anchor = '  // 变体提示词统一骨架：五官锁死在原版，服装/外观必须按剧情改变。';
const helper = `  // 人物主体面容可区分：剧本没写五官时按人名 hash 补一组稳定特征。
  // 同一人名永远得到同一组特征（不会每次提取都变），不同人名组合不同（禁止撞脸）。
  function faceHash(s) {
    let h = 2166136261;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function facePick(pool, seed, salt) { return pool[(seed + salt * 7) % pool.length]; }
  const FACE_POOLS = {
    height: ['身形高大挺拔', '身形中等匀称', '身形清瘦修长', '身形矮小结实', '身形高挑纤细'],
    hair: ['黑色长发束起', '黑色短发利落', '深棕长发披肩', '黑发高束发冠', '发色乌黑、发丝柔顺'],
    face: ['鹅蛋脸', '国字脸', '瓜子脸', '圆脸', '长脸', '方脸'],
    brow: ['剑眉浓目', '柳叶细眉', '平直浓眉', '弯眉杏眼', '眉骨明显、目光锐利'],
    nose: ['鼻梁挺直', '鼻头圆润', '鼻梁高挺', '鼻翼微宽'],
    skin: ['肤色白皙', '肤色偏小麦', '肤色红润', '肤色偏黄', '肤质细腻白净'],
  };
  function ensureDistinctFace(name, text, gender, salt) {
    let s = String(text || '');
    if (!s) return s;
    const seed = faceHash(name);
    const n = Number(salt) || 0;
    const rep = (re, val) => { s = s.replace(re, val); };
    rep(/(?:身高体态|身形)[^，,；;。]*?(?:剧本未描述|信息未知)/g, facePick(FACE_POOLS.height, seed, n + 1));
    rep(/发型发色与发丝状态[^，,；;。]*?(?:剧本未描述|信息未知)/g, facePick(FACE_POOLS.hair, seed, n + 2));
    rep(/脸型[^，,；;。]*?(?:剧本未描述|信息未知)/g, facePick(FACE_POOLS.face, seed, n + 3));
    rep(/眉骨与眉眼[^，,；;。]*?(?:剧本未描述|信息未知)/g, facePick(FACE_POOLS.brow, seed, n + 4));
    rep(/鼻子[^，,；;。]*?(?:剧本未描述|信息未知)/g, facePick(FACE_POOLS.nose, seed, n + 5));
    rep(/肤色与肤质[^，,；;。]*?(?:剧本未描述|信息未知)/g, facePick(FACE_POOLS.skin, seed, n + 6));
    return s;
  }
  function faceComboOf(text) {
    const s = String(text || '');
    const grab = (re) => { const m = re.exec(s); return m ? m[0] : ''; };
    return [FACE_POOLS.face, FACE_POOLS.brow, FACE_POOLS.nose]
      .map(pool => grab(new RegExp('(?:' + pool.join('|') + ')'))).join('|');
  }
`;
if (!api.includes('function ensureDistinctFace')) {
  if (api.includes(anchor)) {
    api = api.replace(anchor, helper + anchor);
    console.log('PATCH helper OK');
  } else { console.log('PATCH helper SKIP (anchor not found)'); }
} else { console.log('PATCH helper SKIP (already)'); }

const entryAnchor = '      const entries = [...merged.entries()].map(([key, value]) => ({ ...value, __key: key }));';
const entryNew = entryAnchor + `
      // 人物主体：补可区分面容并按组合去重，保证不同角色不撞脸（2026-12-08）。
      const usedFaceCombos = new Set();
      for (const a of entries) {
        if (a.type !== '人物' || a.variant_type === 'derivative') continue;
        let result = '';
        for (let attempt = 0; attempt < 40; attempt++) {
          result = ensureDistinctFace(a.name, a.image_prompt || a.description || '', a.gender, attempt);
          const combo = faceComboOf(result);
          if (combo.includes('|')) {
            if (usedFaceCombos.has(combo)) continue;
            usedFaceCombos.add(combo);
          }
          break;
        }
        a.image_prompt = result;
      }`;
if (!api.includes('const usedFaceCombos = new Set()')) {
  if (api.includes(entryAnchor)) {
    api = api.replace(entryAnchor, entryNew);
    console.log('PATCH entries OK');
  } else { console.log('PATCH entries SKIP (anchor not found)'); }
} else { console.log('PATCH entries SKIP (already)'); }

fs.writeFileSync(apiPath, api);
console.log('BACKUP', backupDir);
