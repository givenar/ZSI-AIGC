'use strict';
/**
 * 视频提示词专用拼装 / 清洗（独立于资产图拼装，不复用「定妆照、纯白无景背景」前缀）。
 *
 * 背景（2026-12-16）：分镜页把项目「资产风格中文段（asset_style_zh）」当作视频前置提示词，
 * 于是视频提示词带上了「真人电影级角色定妆照…纯白无景背景」，与本镜场景描述矛盾；
 * 同时拼接了「第4集 / 当前场景： / 出现人物： / 道具： / 站位图：」这些内部标签。
 * 上游据此报 input_policy_rejected。
 *
 * 这里提供三件事：
 *   1. videoStylePrompt(project)  取适用于视频画面的风格（画面质感/光影/镜头风格），去掉资产图话术；
 *   2. sanitizeVideoPrompt(text)  把历史/前端送来的脏提示词清洗成可提交文本（幂等）；
 *   3. inspectVideoPrompt(text)   提交前本地预检，返回内部标签/矛盾前缀等问题。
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

function styleService() {
  try { return require('./styleService'); } catch (_) { return null; }
}

function videoStylePrompt(project) {
  const svc = styleService();
  const proj = project && typeof project === 'object' ? project : {};
  if (!svc) return '';
  let built = null;
  try { built = svc.buildStylePrompt(proj, 'video'); } catch (_) { built = null; }
  const parts = [];
  if (built && built.prefix) parts.push(String(built.prefix).trim());
  let zh = '';
  try { zh = svc.assetStyleText(proj); } catch (_) { zh = ''; }
  const cleaned = sanitizeVideoPrompt(zh);
  if (cleaned) parts.push(cleaned);
  // 只保留画面质感/光影/镜头语言，去掉资产图专用的「人物定妆」口径。
  return parts.filter(Boolean).join('，').replace(/，{2,}/g, '，').trim();
}

function sanitizeVideoPrompt(value) {
  let text = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
  if (!text.trim()) return '';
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

const INTERNAL_LABEL_TESTS = [
  [/^\s*第\s*\d+\s*集\s*$/mu, '含「第N集」内部集号'],
  [/^\s*当前场景\s*[：:]/mu, '含「当前场景：」内部标签'],
  [/^\s*出现人物\s*[：:]/mu, '含「出现人物：」内部标签'],
  [/^\s*道具\s*[：:]/mu, '含「道具：」内部标签'],
  [/^\s*站位图\s*[：:]/mu, '含「站位图：」内部标签'],
];

function inspectVideoPrompt(text) {
  const raw = String(text || '');
  const issues = [];
  for (const [re, label] of INTERNAL_LABEL_TESTS) if (re.test(raw)) issues.push(label);
  if (/定妆照|三视图|纯白无景背景/.test(raw)) issues.push('含资产图专用前缀（定妆照/三视图/纯白无景背景）');
  const cleaned = sanitizeVideoPrompt(raw);
  return { issues, cleaned, changed: cleaned !== raw.trim() };
}

module.exports = { videoStylePrompt, sanitizeVideoPrompt, inspectVideoPrompt };

