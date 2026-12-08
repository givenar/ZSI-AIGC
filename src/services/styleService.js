'use strict';
/**
 * 统一风格服务（创作设定全流程贯穿的核心）。
 *
 * 设计原则：
 * 1. 风格档案来自 styles/presets.json，可配置、可删减，不写死在组件或页面里。
 * 2. 项目创建时保存 style_key + style_snapshot（当时档案快照），旧项目不受后续配置变更影响。
 * 3. 所有生成请求由服务端统一调用 buildStylePrompt / composePrompt 拼装风格，
 *    不信任前端传来的风格内容；用户手写提示词只能「追加」，不能覆盖风格前缀。
 * 4. 配置缺失 / 文件损坏时回退默认风格并给出警告，绝不阻塞生成。
 */
const fs = require('fs');
const path = require('path');

const PRESETS_PATH = process.env.NA_STYLE_PRESETS ||
  path.join(__dirname, '..', '..', 'styles', 'presets.json');

let cache = null;
let loadError = null;
let remoteSig = '';

// 本地文件兜底档案（配置中心不可用时保证生成不中断）
function fallbackPresets() {
  return {
    version: 0,
    default_key: '3d_anime',
    styles: [{
      key: '3d_anime', name: '3D动漫', desc: '内置默认风格',
      preview: '', examples: [], tags: [], asset_style_zh: '',
      image_prompt_prefix: '3D anime style, clean CG render, soft lighting, vibrant colors, masterpiece, best quality',
      image_prompt_suffix: '',
      negative_prompt: 'photorealistic human skin, real photo, low quality, blurry, deformed hands, watermark, text',
      storyboard_style_hint: '', script_visual_hint: '', character_consistency_rule: '', recommended_models: [],
    }],
  };
}

// 把后台配置的精简风格档案补全成内部完整结构（缺失字段用本地同名预设或空串兜底）
function normalizeRemoteStyles(remote) {
  let localByKey = {};
  try {
    const raw = JSON.parse(fs.readFileSync(PRESETS_PATH, 'utf8'));
    for (const s of (raw.styles || [])) localByKey[s.key] = s;
  } catch (_) {}
  const styles = (remote.styles || []).filter(s => s && s.key).map(s => {
    const base = localByKey[s.key] || {};
    return {
      key: String(s.key), name: String(s.name || s.key), desc: String(s.desc || ''),
      preview: String(s.preview || ''), examples: Array.isArray(s.examples) ? s.examples : [],
      tags: Array.isArray(s.tags) ? s.tags : [],
      asset_style_zh: String(s.asset_style_zh || base.asset_style_zh || ''),
      image_prompt_prefix: String(s.image_prompt_prefix || base.image_prompt_prefix || ''),
      image_prompt_suffix: String(s.image_prompt_suffix || base.image_prompt_suffix || ''),
      negative_prompt: String(s.negative_prompt || base.negative_prompt || ''),
      storyboard_style_hint: String(s.storyboard_style_hint || base.storyboard_style_hint || ''),
      script_visual_hint: String(s.script_visual_hint || base.script_visual_hint || ''),
      character_consistency_rule: String(s.character_consistency_rule || base.character_consistency_rule || ''),
      recommended_models: Array.isArray(s.recommended_models) ? s.recommended_models : (base.recommended_models || []),
    };
  });
  return { version: Number(remote.version) || 2, default_key: String(remote.default_key || styles[0]?.key || '3d_anime'), styles };
}

function loadPresets(force) {
  // 后台「画面风格」配置（配置中心 style_presets）优先；有变化则重建缓存。
  let remote = null;
  try { remote = require('./remoteConfig').cache?.style_presets; } catch (_) {}
  const sig = remote && Array.isArray(remote.styles) && remote.styles.length ? JSON.stringify(remote) : '';
  if (sig && sig !== remoteSig) { cache = null; remoteSig = sig; }
  if (sig && (!cache || force)) {
    const parsed = normalizeRemoteStyles(remote);
    if (parsed.styles.length) {
      cache = parsed;
      loadError = null;
      return cache;
    }
  }
  if (cache && !force) return cache;
  try {
    const raw = fs.readFileSync(PRESETS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.styles) || !parsed.styles.length) throw new Error('风格配置为空');
    cache = parsed;
    loadError = null;
  } catch (e) {
    loadError = e && e.message ? e.message : String(e);
    cache = fallbackPresets();
  }
  return cache;
}

function listStyles() {
  const p = loadPresets();
  return p.styles.map((s) => ({
    key: s.key, name: s.name, desc: s.desc || '', preview: s.preview || '',
    examples: Array.isArray(s.examples) ? s.examples : [],
    tags: Array.isArray(s.tags) ? s.tags : [],
    recommended_models: Array.isArray(s.recommended_models) ? s.recommended_models : [],
    asset_style_zh: String(s.asset_style_zh || ''),
    image_prompt_prefix: String(s.image_prompt_prefix || ''),
    image_prompt_suffix: String(s.image_prompt_suffix || ''),
    negative_prompt: String(s.negative_prompt || ''),
  }));
}

function getStyle(key) {
  const p = loadPresets();
  const found = p.styles.find((s) => s.key === key);
  if (found) return { ...found, fallback: false };
  const def = p.styles.find((s) => s.key === p.default_key) || p.styles[0];
  return { ...def, fallback: true, requested: key || '' };
}

/**
 * 从项目行解析风格档案：优先用项目保存的快照，避免全局配置变更影响旧项目。
 * project 可以是 na_projects 行（含 style_key / style_snapshot），也可以是普通对象。
 */
function resolveStyle(project) {
  const warnings = [];
  const snap = project && (project.style_snapshot || project.styleSnapshot);
  if (snap) {
    try {
      const obj = typeof snap === 'string' ? JSON.parse(snap) : snap;
      if (obj && obj.key) return { style: { ...obj, fallback: false, from_snapshot: true }, warnings };
    } catch (_) {
      warnings.push('项目风格快照解析失败，已回退到当前配置');
    }
  }
  const key = project && (project.style_key || project.styleKey);
  const style = getStyle(key || loadPresets().default_key);
  if (style.fallback && key) warnings.push('风格「' + key + '」已不存在，已回退到默认风格');
  if (loadError) warnings.push('风格配置加载失败：' + loadError);
  return { style, warnings };
}

/** 画幅比例 → 生成尺寸（供分镜/图片生成使用） */
const RATIO_SIZE = {
  '16:9': { width: 1344, height: 768 },
  '9:16': { width: 768, height: 1344 },
  '1:1': { width: 1024, height: 1024 },
  '4:3': { width: 1152, height: 864 },
};
function ratioSize(ratio) {
  return RATIO_SIZE[String(ratio || '16:9')] || RATIO_SIZE['16:9'];
}

/** 站位方式 → 可用景别范围（纯文字站位只用中景/近景/特写） */
function shotRange(layoutMode) {
  if (layoutMode === 'text') {
    return ['中景', '近景', '特写'];
  }
  return ['远景', '全景', '中景', '近景', '特写', '特写'];
}

// 不同用途下，风格档案里参与拼装的字段
const PURPOSE_FIELDS = {
  script: ['script_visual_hint'],
  character: ['image_prompt_prefix', 'image_prompt_suffix', 'negative_prompt', 'character_consistency_rule'],
  asset: ['image_prompt_prefix', 'image_prompt_suffix', 'negative_prompt'],
  storyboard: ['image_prompt_prefix', 'image_prompt_suffix', 'negative_prompt', 'storyboard_style_hint'],
  prompt: ['image_prompt_prefix', 'image_prompt_suffix', 'negative_prompt'],
  video: ['image_prompt_prefix', 'image_prompt_suffix', 'negative_prompt'],
};

/**
 * 统一风格提示词构建器 —— 所有生成入口必须经过这里。
 * @param {object} project 项目对象（含 style_snapshot / aspect_ratio / storyboard_layout_mode / story_background）
 * @param {string} purpose script|character|asset|storyboard|prompt|video
 * @returns {{prefix,suffix,negative,hint,style,warnings,ratio,size,shots}}
 */
function buildStylePrompt(project, purpose) {
  const { style, warnings } = resolveStyle(project);
  const fields = PURPOSE_FIELDS[purpose] || PURPOSE_FIELDS.asset;
  const has = (f) => fields.indexOf(f) >= 0;
  const ratio = (project && (project.aspect_ratio || project.aspectRatio)) || '16:9';
  return {
    prefix: has('image_prompt_prefix') ? String(style.image_prompt_prefix || '') : '',
    suffix: has('image_prompt_suffix') ? String(style.image_prompt_suffix || '') : '',
    negative: has('negative_prompt') ? String(style.negative_prompt || '') : '',
    hint: has('script_visual_hint') ? String(style.script_visual_hint || '')
      : has('storyboard_style_hint') ? String(style.storyboard_style_hint || '') : '',
    consistency: has('character_consistency_rule') ? String(style.character_consistency_rule || '') : '',
    style,
    warnings,
    ratio,
    size: ratioSize(ratio),
    shots: shotRange((project && (project.storyboard_layout_mode || project.storyboardLayoutMode)) || 'station'),
    background: (project && (project.story_background || project.storyBackground)) || '遵循原文',
  };
}

/**
 * 用户提示词与风格冲突检测（温和提示，不阻断生成）。
 * 例：3D动漫项目里写「真实照片」；仿真人项目里写「卡通」。
 */
function detectConflict(project, userPrompt) {
  const { style } = resolveStyle(project);
  const text = String(userPrompt || '').toLowerCase();
  const photoWords = ['真实照片', '真人照片', '写实照片', 'photorealistic', 'real photo', 'live action', '写真'];
  const cartoonWords = ['卡通', '动漫', '动画风', '二次元', 'cartoon', 'anime', 'cel shading'];
  let conflict = '';
  if (style.key === '3d_anime' || style.key === '2d_anime') {
    if (photoWords.some((w) => text.includes(w))) conflict = '当前项目是「' + style.name + '」风格，提示词里出现了写实照片类描述，可能与项目风格冲突。';
  } else if (style.key === 'photoreal') {
    if (cartoonWords.some((w) => text.includes(w))) conflict = '当前项目是「' + style.name + '」风格，提示词里出现了卡通/动漫类描述，可能与项目风格冲突。';
  }
  return conflict;
}

/**
 * 最终拼装：风格前缀 + 用户提示词（追加）+ 风格后缀。
 * 用户提示词永远拼在风格前缀之后，不覆盖、不删除前缀。
 * @returns {{prompt,negative_prompt,warnings,conflict,meta}}
 */
function composePrompt(project, purpose, userPrompt, options) {
  const opt = options || {};
  const built = buildStylePrompt(project, purpose);
  const user = String(userPrompt || '').trim();
  const parts = [built.prefix, user, built.suffix].filter(Boolean).join(', ');
  const conflict = opt.skipConflict ? '' : detectConflict(project, user);
  return {
    prompt: parts,
    hint: built.hint,
    negative_prompt: built.negative,
    warnings: built.warnings,
    conflict,
    meta: {
      style_key: built.style.key,
      style_name: built.style.name,
      from_snapshot: !!built.style.from_snapshot,
      purpose,
      ratio: built.ratio,
    },
  };
}

/**
 * 资产图专用中文风格前缀：资产页按项目风格取这段，避免写死 3D 国风。
 * 优先用风格档案的 asset_style_zh；老档案没配时按 name 兜底，绝不出现 3D 写死。
 */
function assetStyleText(project) {
  const { style } = resolveStyle(project);
  let zh = String(style.asset_style_zh || '').trim();
  // 老项目快照里没有 asset_style_zh 字段：按快照的 key 取当前档案补全，
  // 保证历史项目改一次风格后也能立刻拿到正确的中文风格词（不是 3D 写死）。
  const key = String(style.key || '').trim();
  if (!zh && key) {
    const fresh = getStyle(key);
    if (fresh && !fresh.fallback) zh = String(fresh.asset_style_zh || '').trim();
  }
  if (zh) return zh;
  const name = String(style.name || '').trim();
  if (name) return name + '风格：严格遵循本项目的画面风格，人物五官与服饰质感保持统一。纯白无景背景。';
  return '';
}

module.exports = {
  loadPresets, listStyles, getStyle, resolveStyle, buildStylePrompt,
  composePrompt, detectConflict, ratioSize, shotRange, assetStyleText,
  get loadError() { return loadError; },
};
