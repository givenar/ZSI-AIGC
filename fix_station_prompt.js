// 站位图提示词修复：
// 1) 开头只保留「画面：」后的正文，去掉场景标题/出场人物/「画面：」标签
// 2) 后台两条模板保留机制，但内容缩短为精简版
const fs = require('fs');
const D = require('better-sqlite3');

const API = '/opt/northaigc/app/src/routes/naApi.js';
let src = fs.readFileSync(API, 'utf8');

// ---- 1. 加清理函数 ----
const marker = '  function buildStationManifest(a) {';
if (!src.includes(marker)) throw new Error('buildStationManifest marker not found');
if (!src.includes('function stripStationHeading')) {
  const fn = [
    '  // 站位图提示词只保留画面正文：去掉「第N集 场景 内 日。出场人物：…。画面：」这类头部。',
    '  // 用户反馈：前缀+后台长模板导致描述过多、出图人物错乱。',
    '  function stripStationHeading(text) {',
    '    let s = String(text || \'\').trim();',
    '    if (!s) return s;',
    '    s = s.replace(/^第\\s*[0-9\\uFF10-\\uFF19]+\\s*集[\\s，,。]*/, \'\');',
    '    const m = s.match(/画面\\s*[：:]\\s*([\\s\\S]+)$/);',
    '    if (m && m[1].trim()) return m[1].trim();',
    '    return s.replace(/^[\\s\\S]{0,120}?出场人物\\s*[：:][^\\n]*?[。\\n]\\s*/, \'\').trim();',
    '  }',
    '',
  ].join('\n');
  src = src.replace(marker, fn + marker);
  console.log('ADDED stripStationHeading');
} else {
  console.log('stripStationHeading already present');
}

// ---- 2. 用清理函数处理 body / prompt ----
const oldBlock = [
  "    const baseBody = String(a.description || a.image_prompt || a.prompt || '').trim();",
  "    // 用户在「生图设置」里编辑的画面描述（api_prompt）优先于原始描述",
  "    const savedPrompt = typeof a.api_prompt === 'string' ? a.api_prompt.trim() : '';",
  "    const prompt = savedPrompt || String(a.image_prompt || a.description || a.prompt || '').trim();",
].join('\n');
const newBlock = [
  '    // 只把画面正文发给模型：场景标题、出场人物列表、「画面：」标签一律不进提示词。',
  '    const baseBody = stripStationHeading(a.description || a.image_prompt || a.prompt);',
  '    // 用户在「生图设置」里编辑的画面描述（api_prompt）优先于原始描述',
  '    const savedPrompt = stripStationHeading(a.api_prompt);',
  '    const prompt = savedPrompt || stripStationHeading(a.image_prompt || a.description || a.prompt);',
].join('\n');
if (!src.includes(oldBlock)) throw new Error('baseBody/prompt block not found');
src = src.replace(oldBlock, newBlock);
console.log('PATCHED baseBody/prompt');

fs.writeFileSync(API, src);
console.log('WROTE', API);

// ---- 3. 缩短后台两条模板 ----
const cfg = new D('/opt/northaigc/data/config/config.db');
const shortened = {
  station_generation_logic: [
    '生成单张影视分镜站位图：按文字描述安排人物的左右、前后、远近站位与朝向，人物与道具处在同一场景、同一光线下。',
    '参考图只用于锁定角色身份外观、场景环境与道具外形；同一人物只出现一次，画面不出现文字、标注或多宫格。',
  ].join('\n'),
  asset_image_station: [
    '真实剧照质感，广角中远景，人物完整清晰、双脚落地、比例正常，道具与手部接触可信，无畸形、无分身、无文字水印。',
  ].join('\n'),
};
const upd = cfg.prepare('UPDATE na_config_prompts SET content = ? WHERE code = ?');
for (const [code, content] of Object.entries(shortened)) {
  const before = cfg.prepare('SELECT content FROM na_config_prompts WHERE code = ?').get(code);
  if (!before) { console.log('SKIP missing template', code); continue; }
  const info = upd.run(content, code);
  console.log('SHORTENED', code, 'from', before.content.length, 'to', content.length, 'chars; rows', info.changes);
}
cfg.close();
console.log('DONE');
