'use strict';
/**
 * 视频提示词专用拼装 / 清洗（独立于资产图拼装，不复用「定妆照、纯白无景背景」前缀）。
 *
 * 背景（2026-12-16）：分镜页把项目「资产风格中文段（asset_style_zh）」当作视频前置提示词，
 * 于是视频提示词带上了「真人电影级角色定妆照…纯白无景背景」，与本镜场景描述矛盾；
 * 同时拼接了「第4集 / 当前场景： / 出现人物： / 道具： / 站位图：」这些内部标签。
 *
 * 2026-12-18 R8：
 *   1. 视频风格只取风格档案的 video_style_fragment（videoStylePrompt），不再拼接
 *      image_prompt_prefix / image_prompt_suffix / asset_style_zh，杜绝中英文两份重复；
 *   2. stripImageStyle 会剥掉历史/外部注入的图片向段落（含 masterpiece/best quality/
 *      highly detailed、still 等），保证提交前只剩用户原文 + 参考素材说明；
 *   3. composeVideoPrompt 统一拼装：用户原文 > 参考素材说明 > 风格片段的优先级裁剪，
 *      超长时按句边界裁剪并回报被裁掉的内容，不截断到半句。
 */

const ASSET_WORDING = [
  [/真人电影级角色定妆照/g, '真人电影级画面'],
  [/角色定妆照/g, '人物画面'],
  [/定妆照/g, '人物画面'],
  [/角色肖像图/g, '人物画面'],
  [/全身三视图以及一张面部特写[^。\n]*?严禁在画面中生成任何文字/g, ''],
  [/三视图/g, ''],
  [/纯白无景背景/g, ''],
  [/纯白或纯色无景背景/g, ''],
  [/无景背景/g, ''],
  [/空白背景/g, ''],
  [/角色设定/g, '人物设定'],
  [/人物五官与服饰质感保持统一/g, '人物五官与服饰保持一致'],
];

// 否定式清单改成正向描述（视频模型对「严禁…」列表更容易过度反应）。
const NEGATIVE_SWAPS = [
  [/严禁卡通、动漫、二次元、3D渲染、塑料人偶感。?/g, '画面为写实摄影质感。'],
  [/严禁卡通、动漫、二次元、3D渲染、塑料人偶感/g, '画面为写实摄影质感'],
  [/严禁[^。\n]{0,30}卡通[^。\n]{0,40}。?/g, '画面为写实摄影质感。'],
];

const INTERNAL_LABEL_RULES = [
  [/^第\s*\d+\s*集\s*$/gmu, ''],
  [/^站位图\s*[：:].*$/gmu, ''],
  [/^当前场景\s*[：:]\s*(.+)$/gmu, '场景为$1。'],
  [/^出现人物\s*[：:]\s*(.+)$/gmu, '画面中的人物是$1。'],
  [/^道具\s*[：:]\s*(.+)$/gmu, '关键道具是$1。'],
  [/^站位描述\s*[：:]\s*(.+)$/gmu, '人物站位：$1'],
];

// 图片向画质标签（整句剔除）：只匹配「明显属于图片模型」的独立标签，
// 避免误伤用户自己写的画面描述。
const IMAGE_QUALITY_LINE = /^[\s,，、;；:：]*((?:photorealistic cinematic still|cinematic still|film still|masterpiece|best quality|highly detailed|ultra detailed|8k|4k|uhd|hdr|sharp focus|studio lighting|product shot|character sheet|character reference sheet|turnaround|three[- ]view|model sheet)[\s,，、;；]*)+$/i;

function styleService() {
  try { return require('./styleService'); } catch (_) { return null; }
}

/** 图片向风格段落清单（风格档案里的图片前缀/后缀/资产中文段） */
let imageBlockCache = null;
function imageStyleBlocks() {
  if (imageBlockCache) return imageBlockCache;
  const svc = styleService();
  const out = new Set();
  const add = (v) => {
    const s = String(v || '').trim();
    if (s.length >= 8) out.add(s);
  };
  try {
    for (const s of svc.loadPresets().styles) {
      for (const k of ['image_prompt_prefix', 'image_prompt_suffix', 'asset_style_zh',
        'image_prompt_prefix_prop', 'image_prompt_prefix_scene',
        'image_prompt_suffix_prop', 'image_prompt_suffix_scene',
        'asset_style_zh_prop', 'asset_style_zh_scene']) {
        add(s[k]);
      }
    }
  } catch (_) {}
  // 历史写死过的段落（档案改过之后也要能识别）
  add('3D anime style, clean CG render, soft lighting, vibrant colors, masterpiece, best quality');
  add('中国3D动画电影角色设定：风格化CG建模，清晰简练的五官轮廓，动画材质与柔和棚光，皱纹以简洁雕刻形体表现，保持描述中的年龄、脸型和正常身体比例。纯白无景背景。');
  add('3D国风动漫风格：中国3D动画电影角色设定，风格化CG建模，清晰简练的五官轮廓，动画材质与柔和棚光，圆润立体，饱和明快配色。纯白无景背景。');
  imageBlockCache = [...out].sort((a, b) => b.length - a.length);
  return imageBlockCache;
}
/** 风格配置热更新后清缓存（后台改「画面风格」时调用） */
function invalidateImageStyleBlocks() { imageBlockCache = null; }

// 历史注入的中文资产风格段（与当前档案不完全一致时按「风格抬头行」整行剔除）。
const STYLE_HEADER_LINE = /^(?:仿真人写实摄影风格|3D国风动漫风格|2D日系动漫风格|3D国漫动漫风格|写实摄影风格|国风动漫风格|日系动漫风格)[：:].*$/gmu;

/**
 * 剥掉历史/外部注入的图片向风格段落（幂等）。
 * @returns {{text:string, removed:Array<{block:string,count:number}>}}
 */
function stripImageStyle(input) {
  let text = String(input == null ? '' : input).replace(/\r\n?/g, '\n');
  const removed = [];
  if (!text.trim()) return { text: '', removed };
  for (const block of imageStyleBlocks()) {
    if (text.indexOf(block) < 0) continue;
    const count = text.split(block).length - 1;
    text = text.split(block).join('\n');
    removed.push({ block: block.slice(0, 40), count });
  }
  const headerHits = (text.match(STYLE_HEADER_LINE) || []).length;
  if (headerHits) {
    text = text.replace(STYLE_HEADER_LINE, '');
    removed.push({ block: '资产图中文风格段', count: headerHits });
  }
  text = text.split('\n')
    .map((line) => (IMAGE_QUALITY_LINE.test(line.trim()) ? '' : line))
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[，,、;；\s]+/gm, '')
    .replace(/[，,]{2,}/g, '，')
    .replace(/。。+/g, '。')
    .trim();
  return { text, removed };
}

/** 视频画面风格片段（只有 video_style_fragment，不再含图片前缀/后缀） */
function videoStylePrompt(project) {
  const svc = styleService();
  if (!svc) return '';
  const proj = project && typeof project === 'object' ? project : {};
  try { return String(svc.videoStyleFragment(proj) || '').trim(); } catch (_) { return ''; }
}

function sanitizeVideoPrompt(value) {
  let text = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
  if (!text.trim()) return '';
  text = stripImageStyle(text).text;
  for (const [re, repl] of ASSET_WORDING) text = text.replace(re, repl);
  for (const [re, repl] of NEGATIVE_SWAPS) text = text.replace(re, repl);
  const lines = text.split('\n').map((line) => {
    let out = line;
    for (const [re, repl] of INTERNAL_LABEL_RULES) out = out.replace(re, repl);
    return out;
  });
  text = lines.join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[，,、;；\s]+/gm, '')
    .replace(/[，,]{2,}/g, '，')
    .trim();
  return text;
}

/** 按句边界截断（不截到半句）：优先 。！？换行，其次 ；， */
function cutAtSentence(text, limit) {
  const s = String(text || '');
  if (s.length <= limit) return { text: s, cut: 0 };
  const window = s.slice(0, limit);
  const marks = ['。', '！', '？', '\n', '；', ';', '，', ','];
  for (const mark of marks) {
    const idx = window.lastIndexOf(mark);
    if (idx >= Math.max(20, Math.floor(limit * 0.3))) {
      return { text: window.slice(0, idx + 1), cut: s.length - (idx + 1) };
    }
  }
  return { text: window, cut: s.length - window.length };
}

/**
 * 视频最终提示词唯一拼装入口。
 * @param {object} opts {project, userPrompt, autoStyle=true, maxChars=0, fragment}
 * @returns {{prompt:string, user_prompt:string, auto_style_fragment:string, auto_style_applied:boolean,
 *            clipped:Array<{part:string,chars:number}>, chars:number, removed:Array}}
 */
function composeVideoPrompt(opts) {
  const opt = opts || {};
  const stripped = stripImageStyle(opt.userPrompt || '');
  let body = sanitizeVideoPrompt(stripped.text);
  const fragment = opt.autoStyle === false
    ? ''
    : String(opt.fragment != null ? opt.fragment : videoStylePrompt(opt.project)).trim();
  const clipped = [];
  const maxChars = Number(opt.maxChars) || 0;
  // 只注入一次：原文里已经带了同一段视频风格，就不再重复追加。
  let applied = false;
  if (fragment && body.indexOf(fragment) >= 0) {
    // 已有：只保留第一份，删掉后续重复份
    const first = body.indexOf(fragment);
    const head = body.slice(0, first + fragment.length);
    const tail = body.slice(first + fragment.length).split(fragment).join('');
    body = head + tail;
  } else if (fragment) {
    body = body ? body + '\n' + fragment : fragment;
    applied = true;
  }
  let prompt = body;
  if (maxChars && prompt.length > maxChars) {
    // 优先级：用户原文 > 参考素材说明 > 风格片段 → 先砍风格片段
    if (applied && fragment && prompt.endsWith(fragment)) {
      prompt = prompt.slice(0, prompt.length - fragment.length).replace(/\s+$/, '');
      clipped.push({ part: 'style_fragment', chars: fragment.length });
      applied = false;
    }
    if (prompt.length > maxChars) {
      const cut = cutAtSentence(prompt, maxChars);
      prompt = cut.text;
      clipped.push({ part: 'user_prompt', chars: cut.cut });
    }
  }
  return {
    prompt: prompt.trim(),
    user_prompt: sanitizeVideoPrompt(stripped.text),
    auto_style_fragment: fragment,
    auto_style_applied: applied,
    clipped,
    chars: prompt.trim().length,
    removed: stripped.removed,
  };
}

const INTERNAL_LABEL_TESTS = [
  [/^\s*第\s*\d+\s*集\s*$/mu, '含「第N集」内部集号'],
  [/^\s*当前场景\s*[：:]/mu, '含「当前场景：」内部标签'],
  [/^\s*出现人物\s*[：:]/mu, '含「出现人物：」内部标签'],
  [/^\s*道具\s*[：:]/mu, '含「道具：」内部标签'],
  [/^\s*站位图\s*[：:]/mu, '含「站位图：」内部标签'],
];
const IMAGE_STYLE_TESTS = [
  [/定妆照|三视图|纯白无景背景/, '含资产图专用前缀（定妆照/三视图/纯白无景背景）'],
  [/photorealistic cinematic still|cinematic still|film still/i, '含图片向 still（静帧）描述'],
  [/masterpiece|best quality|highly detailed/i, '含图片质量标签（masterpiece/best quality/highly detailed）'],
  [/realistic human skin with natural texture and pores/i, '含图片向皮肤毛孔描述'],
];

function inspectVideoPrompt(text) {
  const raw = String(text || '');
  const issues = [];
  for (const [re, label] of INTERNAL_LABEL_TESTS) if (re.test(raw)) issues.push(label);
  for (const [re, label] of IMAGE_STYLE_TESTS) if (re.test(raw)) issues.push(label);
  const cleaned = sanitizeVideoPrompt(raw);
  const changed = cleaned !== raw.trim();
  if (changed && !issues.length) issues.push('已自动清理历史注入的图片风格段落');
  return { issues, cleaned, changed };
}

module.exports = {
  videoStylePrompt, sanitizeVideoPrompt, inspectVideoPrompt,
  stripImageStyle, composeVideoPrompt, invalidateImageStyleBlocks,
  cutAtSentence, imageStyleBlocks,
};
