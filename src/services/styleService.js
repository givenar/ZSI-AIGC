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
      // 视频专用风格片段（2026-12-18 R8）：只描述画面质感/光影/镜头风格，
      // 与资产图/站位图/道具图的「定妆照、纯白背景、still」等图片向话术彻底分开。
      video_style_fragment: String(s.video_style_fragment || base.video_style_fragment || ''),
      // 按资产类型拆分的风格片段（道具/场景不用人物定妆前缀）；后台没配时用本地档案兜底。
      asset_style_zh_prop: String(s.asset_style_zh_prop || base.asset_style_zh_prop || ''),
      asset_style_zh_scene: String(s.asset_style_zh_scene || base.asset_style_zh_scene || ''),
      image_prompt_prefix_prop: String(s.image_prompt_prefix_prop || base.image_prompt_prefix_prop || ''),
      image_prompt_prefix_scene: String(s.image_prompt_prefix_scene || base.image_prompt_prefix_scene || ''),
      image_prompt_suffix_prop: String(s.image_prompt_suffix_prop || base.image_prompt_suffix_prop || ''),
      image_prompt_suffix_scene: String(s.image_prompt_suffix_scene || base.image_prompt_suffix_scene || ''),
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
    video_style_fragment: String(s.video_style_fragment || ''),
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
  // 视频不使用图片类前缀/后缀（2026-12-18 R8）：视频风格只由 videoStyleFragment 注入一次，
  // 避免「photorealistic cinematic still / masterpiece」这类图片标签进入视频提示词。
  video: [],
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
function assetStyleText(project, assetType) {
  const { style } = resolveStyle(project);
  const typeKey = assetType === '道具' ? 'prop' : (assetType === '场景' ? 'scene' : (assetType === '人物站位' ? 'station' : ''));
  if (typeKey) {
    const typed = String(style['asset_style_zh_' + typeKey] || '').trim();
    if (typed) return typed;
    const base = String(style.asset_style_zh || '').trim();
    if (base) return typeKey === 'prop' ? neutralAssetStyleZh(base, 'prop') : neutralAssetStyleZh(base, 'scene');
  }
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

// 人物类的风格词（皮肤毛孔/发丝/体态/定妆/五官）不适用于道具与场景：
// 按分句过滤掉这些描述，只保留风格、光影、质感、配色等通用部分。
const HUMAN_STYLE_SEGMENT = /皮肤|毛孔|发丝|发质|体态|体型|身材|定妆|五官|人像|角色|人物|面容|表情/;
function neutralAssetStyleZh(zh, kind) {
  const parts = String(zh || '').split(/[，,。；;]/).map((x) => x.trim()).filter(Boolean);
  const kept = parts.filter((p) => !HUMAN_STYLE_SEGMENT.test(p));
  const head = kept.length ? kept.join('，') : String(zh || '').trim();
  const tail = kind === 'prop'
    ? '单一物件产品级展示图，纯白无景背景，无人物、无手部，材质与细节清晰，必要时多角度展示。'
    : '场景环境图，纯空镜，无人物，空间结构与陈设清晰。';
  return head ? head.replace(/[。.]?$/, '。') + tail : tail;
}

/** 资产图英文前缀/后缀按资产类型拆分（人物 / 场景 / 道具）；缺配置时从人物前缀剔除人体词 */
const HUMAN_PREFIX_SEGMENT = /skin|pores|hair|body|proportion|facial|face|character|human|costume continuity|fabric and hair|expressive eyes?|eyes?|expression|background art/i;
function assetPrefixFor(style, assetType) {
  if (assetType === '道具') {
    const typed = String(style.image_prompt_prefix_prop || '').trim();
    if (typed) return typed;
    const base = String(style.image_prompt_prefix || '').split(',').map((x) => x.trim()).filter(Boolean)
      .filter((x) => !HUMAN_PREFIX_SEGMENT.test(x)).join(', ');
    return [base, 'single object product shot, pure white seamless background', 'no people, no hands', 'clear material and surface details'].filter(Boolean).join(', ');
  }
  if (assetType === '场景') {
    const typed = String(style.image_prompt_prefix_scene || '').trim();
    if (typed) return typed;
    const base = String(style.image_prompt_prefix || '').split(',').map((x) => x.trim()).filter(Boolean)
      .filter((x) => !HUMAN_PREFIX_SEGMENT.test(x)).join(', ');
    return [base, 'empty environment plate, no people'].filter(Boolean).join(', ');
  }
  return String(style.image_prompt_prefix || '');
}
function assetSuffixFor(style, assetType) {
  if (assetType === '道具') {
    return String(style.image_prompt_suffix_prop || '').trim()
      || 'consistent object details across views, stable color, material and proportions';
  }
  if (assetType === '场景') {
    return String(style.image_prompt_suffix_scene || '').trim()
      || 'consistent spatial layout, materials and lighting across views';
  }
  return String(style.image_prompt_suffix || '');
}

/**
 * 资产类型专用拼装：风格前缀 + 用户提示词 + 风格后缀。
 * 道具/场景不使用人物定妆与皮肤发丝类前缀（2026-12-17 R7）。
 */
function composeAssetPrompt(project, assetType, userPrompt) {
  const { style, warnings } = resolveStyle(project);
  const prefix = assetPrefixFor(style, assetType);
  const suffix = assetSuffixFor(style, assetType);
  const user = String(userPrompt || '').trim();
  return {
    prompt: [prefix, user, suffix].filter(Boolean).join(', '),
    negative_prompt: String(style.negative_prompt || ''),
    warnings,
    style,
    prefix,
    suffix,
  };
}

/**
 * 视频专用风格片段（2026-12-18 R8）。
 * 只含画面质感/光影/镜头语言，不得含角色定妆照、纯白背景、毛孔特写、三视图、
 * still/静帧、masterpiece/best quality/highly detailed 等图片向词汇。
 * 老项目快照没有该字段时按 key 取当前档案，再退回内置兜底，保证风格仍然贯穿。
 */
const VIDEO_FRAGMENT_FALLBACK = {
  '3d_anime': '3D动画电影画面：圆润立体的造型与干净的模型质感，柔和通透的光影与体积感，明快饱满的配色，镜头运动连贯自然。',
  'photoreal': '真人电影画面：真实的皮肤与布料质感、自然光影与景深、35mm胶片颗粒与电影调色，人物比例与实拍一致。',
  '2d_anime': '2D日系动画画面：清晰线稿与平涂色块、明快配色、动画化运镜与前后景分层，保持赛璐璐质感。',
};
const VIDEO_FRAGMENT_BANNED = /定妆照|角色设定|三视图|纯白|无景背景|空白背景|毛孔|still|静帧|masterpiece|best quality|highly detailed|\b8k\b|\b4k\b/i;

function sanitizeVideoStyleFragment(value) {
  const parts = String(value || '').split(/[。；;\n]/).map((x) => x.trim()).filter(Boolean)
    .filter((x) => !VIDEO_FRAGMENT_BANNED.test(x));
  return parts.length ? parts.join('。').replace(/。+$/, '') + '。' : '';
}

function videoStyleFragment(project) {
  const { style } = resolveStyle(project);
  let frag = String(style.video_style_fragment || '').trim();
  if (!frag && style.key) {
    const fresh = getStyle(style.key);
    if (fresh && !fresh.fallback) frag = String(fresh.video_style_fragment || '').trim();
  }
  if (!frag) frag = VIDEO_FRAGMENT_FALLBACK[String(style.key || '')] || '';
  return sanitizeVideoStyleFragment(frag);
}

module.exports = {
  loadPresets, listStyles, getStyle, resolveStyle, buildStylePrompt,
  composePrompt, detectConflict, ratioSize, shotRange, assetStyleText,
  composeAssetPrompt, assetPrefixFor, assetSuffixFor,
  videoStyleFragment, sanitizeVideoStyleFragment,
  get loadError() { return loadError; },
};
