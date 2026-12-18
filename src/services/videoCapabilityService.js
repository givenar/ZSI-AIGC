'use strict';
/**
 * 统一视频模型能力表（唯一数据源）。
 *
 * 背景（2026-12-16 用户反馈）：视频画布切到新接入通道 pipi/seedance-2.0-mini 后，
 * 比例下拉空白、时长/分辨率显示「不支持」、参考图上限变成 0、生成按钮「暂不可用」。
 * 根因是能力数据只存在于 ai_service_configs.settings 里：新通道没有登记 settings，
 * 能力接口取出空数组/0，前端又把 0 当成「最多 0 张参考图」。
 *
 * 本服务把能力收敛到一张可版本化、可在管理后台编辑的登记表：
 *   na_video_model_capabilities  每个模型一行（modes/ratios/durations/resolutions/limits）
 *   na_video_capability_meta     表版本号与种子时间
 * 读取优先级：登记表 > 通道 settings > 家族推导（标记待确认）。
 * 未登记的模型返回 capability_status='unconfirmed'，绝不退化成 0 或空数组。
 */

const crypto = require('crypto');

const MODE_LABELS = {
  text_to_video: '文生视频',
  image_to_video: '图生视频',
  first_frame: '首帧',
  last_frame: '尾帧',
  multi_reference: '全部参考',
  reference_video: '参考视频',
  reference_audio: '参考音频',
};

const DEFAULT_MODES = ['text_to_video', 'image_to_video', 'first_frame', 'multi_reference'];

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (_) { return fallback; }
}

function uniqueInts(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    .sort((a, b) => a - b);
}

// R8：参考图默认限制（上游文档未逐项公示，按 H3 常见规格保守取值，后台可按通道覆盖）
const DEFAULT_IMAGE_SPEC = {
  formats: ['JPEG', 'PNG', 'WEBP'],
  min_edge: 64,
  max_edge: 4096,
  ratio_min: 0.2,
  ratio_max: 5,
  max_bytes: 10 * 1024 * 1024,
};

function uniqueStrings(list) {
  return [...new Set((Array.isArray(list) ? list : []).map((v) => String(v || '').trim()).filter(Boolean))];
}

function upperStrings(list) {
  return uniqueStrings(list).map((v) => v.toUpperCase());
}

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS na_video_model_capabilities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    capability_key TEXT NOT NULL UNIQUE,
    model TEXT NOT NULL,
    provider TEXT,
    display_name TEXT,
    channel_id INTEGER,
    modes TEXT,
    ratios TEXT,
    durations TEXT,
    resolutions TEXT,
    default_ratio TEXT,
    default_duration INTEGER,
    default_resolution TEXT,
    limits TEXT,
    max_prompt_chars INTEGER,
    supports_audio INTEGER DEFAULT 0,
    status TEXT DEFAULT 'registered',
    source TEXT,
    notes TEXT,
    created_at TEXT,
    updated_at TEXT
  )`);
  // R8：提示词语言与风格片段长度预算（老库按需补列，不改旧数据）
  for (const [col, type] of [['prompt_lang', 'TEXT'], ['style_fragment_max_chars', 'INTEGER']]) {
    try {
      const cols = db.prepare('PRAGMA table_info(na_video_model_capabilities)').all().map((c) => c.name);
      if (!cols.includes(col)) db.exec(`ALTER TABLE na_video_model_capabilities ADD COLUMN ${col} ${type}`);
    } catch (_) {}
  }
  db.exec(`CREATE TABLE IF NOT EXISTS na_video_capability_meta (
    key TEXT PRIMARY KEY,
    value TEXT
  )`);
}

function activeVideoConfigs(db) {
  try {
    return db.prepare("SELECT * FROM ai_service_configs WHERE service_type = 'video' AND is_active = 1 AND deleted_at IS NULL ORDER BY priority DESC, id").all();
  } catch (_) { return []; }
}

function parseModelList(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  const text = String(value || '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch (_) {}
  }
  return [text];
}

function configModel(row) {
  const names = parseModelList(row.model);
  return String(row.default_model || '').trim() || names[0] || '';
}

function inferProvider(row, model) {
  const explicit = String(row.provider || '').trim();
  if (explicit) return explicit;
  const m = String(model || '');
  const slash = m.indexOf('/');
  if (slash > 0) return m.slice(0, slash);
  const protocol = String(row.api_protocol || '').trim();
  if (/^https?:/i.test(protocol)) return '';
  return protocol;
}

/** 从通道 settings 推导能力（settings 是各通道自己的规格声明）。 */
function specFromSettings(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const limits = {};
  for (const [field, key] of [['max_image_refs', 'image'], ['max_video_refs', 'video'], ['max_audio_refs', 'audio']]) {
    if (s[field] !== undefined && s[field] !== null && s[field] !== '') {
      const n = Number(s[field]);
      if (Number.isFinite(n) && n >= 0) limits[key] = n;
    }
  }
  return {
    ratios: uniqueStrings(s.ratios),
    durations: uniqueInts(s.durations),
    resolutions: upperStrings(s.resolutions),
    limits,
    defaultRatio: String(s.default_ratio || '').trim(),
    defaultDuration: Number.isFinite(Number(s.default_duration)) ? Number(s.default_duration) : null,
    defaultResolution: String(s.default_resolution || '').trim().toUpperCase(),
    maxPromptChars: Number.isFinite(Number(s.prompt_max_chars)) ? Number(s.prompt_max_chars) : null,
    frames: s.frames === true,
    supportsAudio: s.supports_audio === true,
    // R8：参考图限制（格式/边长/比例/体积）与提示词语言预算
    imageSpec: s.image_limits && typeof s.image_limits === 'object' ? s.image_limits : null,
    promptLang: ['zh', 'en', 'auto'].includes(String(s.prompt_lang || '').toLowerCase())
      ? String(s.prompt_lang).toLowerCase() : '',
    styleFragmentMaxChars: Number.isFinite(Number(s.style_fragment_max_chars))
      ? Number(s.style_fragment_max_chars) : null,
  };
}

function specStatus(spec) {
  const complete = spec.ratios.length && spec.durations.length && spec.resolutions.length
    && spec.limits.image !== undefined;
  if (complete) return 'registered';
  const any = spec.ratios.length || spec.durations.length || spec.resolutions.length
    || spec.limits.image !== undefined || spec.limits.video !== undefined || spec.limits.audio !== undefined;
  return any ? 'partial' : 'unconfirmed';
}

/**
 * 家族推导：新接入通道常常只填了 base_url/model，规格是空。
 * 用同通道其它型号（同 provider 前缀）的规格兜底，并显式标记「待确认」。
 */
function siblingSpec(configs, model) {
  const signature = String(model || '').toLowerCase();
  const family = signature.includes('seedance-2.0-mini') ? 'seedance-2.0-mini'
    : signature.includes('seedance-2.5') ? 'seedance-2.5'
      : signature.includes('seedance-2.0') ? 'seedance-2.0' : '';
  if (!family) return null;
  let best = null;
  for (const row of configs) {
    const name = configModel(row);
    if (!name || name === model) continue;
    if (!String(name).toLowerCase().includes(family)) continue;
    const spec = specFromSettings(parseJson(row.settings, {}));
    if (specStatus(spec) === 'unconfirmed') continue;
    // 保守取值：多候选时取「时长区间更窄、分辨率更少」的那个（宁可少给，不给错）。
    if (!best
      || spec.durations[spec.durations.length - 1] < best.spec.durations[best.spec.durations.length - 1]
      || (spec.durations[spec.durations.length - 1] === best.spec.durations[best.spec.durations.length - 1]
        && spec.resolutions.length < best.spec.resolutions.length)) {
      best = { name, spec };
    }
  }
  if (!best) return null;
  let spec = { ...best.spec, from: best.name };
  // 保守取值：Seedance 2.0 家族按时长上限 15 秒、且不接受 auto 画幅处理，
  // 宁可少给可选档位，也不把未核验的档位放给用户（上游文档核验后再在后台放开）。
  if (family === 'seedance-2.0-mini' || family === 'seedance-2.0') {
    const capped = spec.durations.filter((n) => n <= 15);
    if (capped.length) spec.durations = capped;
    spec.ratios = spec.ratios.filter((r) => r !== 'auto');
  }
  return spec;
}

function seed(db, options = {}) {
  ensureSchema(db);
  const configs = activeVideoConfigs(db);
  const existing = new Map();
  for (const row of db.prepare('SELECT capability_key, model, status, source, updated_at FROM na_video_model_capabilities').all()) {
    existing.set(String(row.capability_key), row);
  }
  const now = new Date().toISOString();
  const insert = db.prepare(`INSERT INTO na_video_model_capabilities
    (capability_key, model, provider, display_name, channel_id, modes, ratios, durations, resolutions,
     default_ratio, default_duration, default_resolution, limits, max_prompt_chars, supports_audio,
     status, source, notes, created_at, updated_at, prompt_lang, style_fragment_max_chars)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let added = 0;
  for (const row of configs) {
    const model = configModel(row);
    if (!model) continue;
    const provider = inferProvider(row, model);
    const key = `${provider || 'configured'}:${model}`;
    if (existing.has(key)) continue;
    const settings = parseJson(row.settings, {}) || {};
    let spec = specFromSettings(settings);
    let status = specStatus(spec);
    let source = status === 'registered' ? 'channel-settings' : (status === 'partial' ? 'channel-settings' : 'pending');
    let notes = '';
    // MiniMax-H3 的规格在代码里是内置的（settings 为 null），不是通道声明，按内置规格登记。
    const isH3 = String(row.api_protocol || '').trim().toLowerCase() === 'minimax_h3' || /minimax[-_ ]?h3/i.test(model);
    if (isH3 && status === 'unconfirmed') {
      spec = {
        ratios: ['16:9', '9:16', '4:3', '3:4', '1:1'],
        durations: Array.from({ length: 12 }, (_, i) => i + 4),
        resolutions: ['768P', '2K'],
        limits: { image: 9, video: 3, audio: 3 },
        defaultRatio: '', defaultDuration: 5, defaultResolution: '768P',
        maxPromptChars: 2000, frames: false, supportsAudio: true,
        // R8：H3 参考图限制（保守取值；上游文档未逐项公示的字段按「待确认」保守处理）
        imageSpec: {
          formats: ['JPEG', 'PNG', 'WEBP'],
          min_edge: 64, max_edge: 4096,
          ratio_min: 0.2, ratio_max: 5,
          max_bytes: 10 * 1024 * 1024,
          notes: '待确认：按 H3 常见规格保守取值（JPEG/PNG/WEBP、短边≥64、长边≤4096、体积≤10MB）',
        },
        // 语言：H3 为国内模型，中文提示词实测可用，默认中文（英文仅在通道显式声明时启用）
        promptLang: 'zh',
        styleFragmentMaxChars: 300,
      };
      status = 'registered';
      source = 'builtin-spec';
      notes = '内置规格（与旧能力接口的 H3 常量一致）。';
    }
    if (status === 'unconfirmed' || (status === 'partial' && !spec.limits.image)) {
      const sib = siblingSpec(configs, model);
      if (sib) {
        const keepLimits = { ...sib.limits, ...spec.limits };
        spec = {
          ...sib,
          limits: keepLimits,
          ratios: spec.ratios.length ? spec.ratios : sib.ratios,
          durations: spec.durations.length ? spec.durations : sib.durations,
          resolutions: spec.resolutions.length ? spec.resolutions : sib.resolutions,
        };
        status = 'partial';
        source = 'derived-sibling';
        notes = `待确认：上游文档未核验，能力沿用同族型号「${sib.from}」的保守档位（${spec.resolutions.join('/')}，`
          + `${spec.durations[0]}–${spec.durations[spec.durations.length - 1]}s，参考图 ${spec.limits.image ?? '未知'} 张）。`;
      } else {
        status = 'unconfirmed';
        source = 'pending';
        notes = '待确认：该通道未声明任何规格，且无同族型号可参照。请在管理后台补全后再启用该模型。';
      }
    }
    const modes = [...DEFAULT_MODES];
    if (spec.frames) modes.push('last_frame');
    if (spec.limits.video) modes.push('reference_video');
    if (spec.limits.audio) modes.push('reference_audio');
    insert.run(
      key, model, String(row.provider || '').trim(), String(settings.display_name || row.name || model).trim(), row.id,
      JSON.stringify(modes), JSON.stringify(spec.ratios), JSON.stringify(spec.durations), JSON.stringify(spec.resolutions),
      spec.defaultRatio, spec.defaultDuration, spec.defaultResolution,
      JSON.stringify({
        image: spec.limits.image, video: spec.limits.video, audio: spec.limits.audio,
        ...(spec.imageSpec ? { image_spec: spec.imageSpec } : {}),
      }),
      spec.maxPromptChars, spec.supportsAudio ? 1 : 0,
      status, source, notes, now, now,
      spec.promptLang || '', spec.styleFragmentMaxChars != null ? spec.styleFragmentMaxChars : null,
    );
    added += 1;
    existing.set(key, { capability_key: key, model, status, source, updated_at: now });
  }
  // 老库补齐：已登记但缺提示词语言/风格预算的行按 H3 默认值补齐（只补空值，不改已有配置）。
  try {
    db.prepare(`UPDATE na_video_model_capabilities
      SET prompt_lang = COALESCE(NULLIF(prompt_lang,''), ?),
          style_fragment_max_chars = COALESCE(style_fragment_max_chars, ?)
      WHERE model LIKE '%MiniMax-H3%' OR model LIKE '%minimax-h3%'`).run('zh', 300);
  } catch (_) {}
  if (added || options.forceVersion) bumpVersion(db);
  return { added, total: existing.size };
}

function bumpVersion(db) {
  const rows = db.prepare('SELECT capability_key, model, modes, ratios, durations, resolutions, limits, status, notes FROM na_video_model_capabilities ORDER BY capability_key').all();
  const hash = crypto.createHash('sha1').update(JSON.stringify(rows)).digest('hex').slice(0, 12);
  const version = `${new Date().toISOString().slice(0, 10)}-${hash}`;
  db.prepare('INSERT INTO na_video_capability_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('version', version);
  db.prepare('INSERT INTO na_video_capability_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('updated_at', new Date().toISOString());
  return version;
}

function version(db) {
  try {
    const row = db.prepare("SELECT value FROM na_video_capability_meta WHERE key='version'").get();
    if (row && row.value) return String(row.value);
  } catch (_) {}
  return '';
}

function registryRows(db) {
  try { return db.prepare('SELECT * FROM na_video_model_capabilities ORDER BY capability_key').all(); } catch (_) { return []; }
}

function entryFromRegistry(row, configRow) {
  const limits = parseJson(row.limits, {}) || {};
  const modes = uniqueStrings(parseJson(row.modes, DEFAULT_MODES));
  const ratios = uniqueStrings(parseJson(row.ratios, []));
  const durations = uniqueInts(parseJson(row.durations, []));
  const resolutions = upperStrings(parseJson(row.resolutions, []));
  const status = String(row.status || 'registered');
  const imageLimit = limits.image;
  const capabilities = [];
  if (modes.includes('text_to_video')) capabilities.push('text_to_video');
  if (modes.includes('image_to_video')) capabilities.push('image_to_video');
  if (modes.includes('first_frame')) capabilities.push('first_frame');
  if (modes.includes('last_frame')) capabilities.push('last_frame');
  if (modes.includes('multi_reference')) capabilities.push('multi_reference');
  if (limits.video) capabilities.push('reference_video');
  if (limits.audio) capabilities.push('reference_audio');
  const constraints = {
    input_types: ['text', 'image', 'first_frame', ...(modes.includes('last_frame') ? ['last_frame'] : []),
      ...(limits.video ? ['ref_videos'] : []), ...(limits.audio ? ['audio_urls'] : [])],
    max_prompt_chars: Number(row.max_prompt_chars) || 2000,
    ratios,
    ratios_by_resolution: resolutions.reduce((acc, res) => { acc[res] = ratios; return acc; }, {}),
    durations,
    duration_min: durations[0],
    duration_max: durations[durations.length - 1],
    resolutions,
    available_resolutions: resolutions,
    // 关键：未登记时保持 undefined，不能落成 0，否则前端会提示「最多使用 0 个参考图」
    ...(imageLimit !== undefined && imageLimit !== null ? { max_reference_images: Number(imageLimit) } : {}),
    ...(limits.video !== undefined && limits.video !== null ? { max_reference_videos: Number(limits.video) } : {}),
    ...(limits.audio !== undefined && limits.audio !== null ? { max_reference_audios: Number(limits.audio) } : {}),
  };
  const channelProvider = String(row.provider || '').trim();
  // R8：参考图限制与提示词语言/风格预算（老行无配置时用保守默认值）
  const imageLimits = (limits.image_spec && typeof limits.image_spec === 'object')
    ? limits.image_spec : { ...DEFAULT_IMAGE_SPEC };
  const promptLang = ['zh', 'en', 'auto'].includes(String(row.prompt_lang || '').toLowerCase())
    ? String(row.prompt_lang).toLowerCase() : 'zh';
  const styleFragmentMaxChars = Number(row.style_fragment_max_chars) || 300;
  constraints.image_limits = imageLimits;
  constraints.prompt_lang = promptLang;
  constraints.style_fragment_max_chars = styleFragmentMaxChars;
  // 兼容历史 id：旧接口在 provider 为空时兜底 'metaso'，画布节点里已经存了 metaso:xxx，
  // 这里保持同样的 id 口径，避免存量节点找不到模型。
  const provider = channelProvider || 'metaso';
  return {
    id: `${provider}:${row.model}`,
    name: String(row.model),
    model: String(row.model),
    label: String(row.display_name || (configRow && configRow.name) || row.model),
    provider,
    channel_provider: channelProvider,
    kind: 'video',
    channel_id: row.channel_id || (configRow && configRow.id) || null,
    availability: status === 'unconfirmed' ? 'unregistered' : 'ready',
    capability_status: status,
    capability_source: row.source || '',
    capability_notes: row.notes || '',
    modes,
    mode_labels: Object.fromEntries(modes.filter((m) => MODE_LABELS[m]).map((m) => [m, MODE_LABELS[m]])),
    capabilities,
    constraints,
    limits_by_mode: modes.reduce((acc, mode) => {
      acc[mode] = {
        image: imageLimit === undefined || imageLimit === null ? null : Number(imageLimit),
        video: limits.video === undefined || limits.video === null ? null : Number(limits.video),
        audio: limits.audio === undefined || limits.audio === null ? null : Number(limits.audio),
      };
      return acc;
    }, {}),
    defaults: {
      ratio: String(row.default_ratio || ratios[0] || ''),
      duration: Number(row.default_duration) || durations[0] || null,
      resolution: String(row.default_resolution || resolutions[0] || ''),
    },
    supports_audio: Number(row.supports_audio) === 1,
    prompt_lang: promptLang,
    style_fragment_max_chars: styleFragmentMaxChars,
    image_limits: imageLimits,
  };
}

function list(db, options = {}) {
  ensureSchema(db);
  const seeded = seed(db);
  const configs = activeVideoConfigs(db);
  const byKey = new Map(configs.map((row) => [`${inferProvider(row, configModel(row)) || 'configured'}:${configModel(row)}`, row]));
  const models = [];
  for (const row of registryRows(db)) {
    const entry = entryFromRegistry(row, byKey.get(String(row.capability_key)));
    if (options.includeCost !== false) {
      // 兼容旧字段：画布下拉与积分估算会读 model.cost / region
      const configRow = byKey.get(String(row.capability_key));
      const settings = configRow ? (parseJson(configRow.settings, {}) || {}) : {};
      if (settings.region) entry.region = settings.region;
      entry.config_settings_present = Object.keys(settings).length > 0;
    }
    models.push(entry);
  }
  models.sort((a, b) => String(a.label).localeCompare(String(b.label), 'zh-Hans-CN'));
  return {
    models,
    version: version(db) || (seeded.added ? version(db) : ''),
    seeded,
    warnings: models.filter((m) => m.capability_status !== 'registered')
      .map((m) => ({ model: m.model, id: m.id, status: m.capability_status, notes: m.capability_notes })),
  };
}

function resolve(db, modelId) {
  if (!modelId) return null;
  // 懒加载：首次调用时确保登记表存在并已从通道配置推导（幂等，不改已有数据）。
  try {
    const count = db.prepare('SELECT count(*) c FROM na_video_model_capabilities').get();
    if (!count || !count.c) seed(db);
  } catch (_) { try { seed(db); } catch (__) {} }
  const raw = String(modelId).trim();
  const bare = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
  try {
    const row = db.prepare('SELECT * FROM na_video_model_capabilities WHERE model = ? OR capability_key = ? LIMIT 1').get(bare, raw)
      || db.prepare('SELECT * FROM na_video_model_capabilities WHERE model = ? OR capability_key = ? LIMIT 1').get(raw, raw);
    if (!row) return null;
    return entryFromRegistry(row, null);
  } catch (_) { return null; }
}

function nearest(value, listValues, numeric) {
  if (!Array.isArray(listValues) || !listValues.length) return value;
  if (numeric) {
    const target = Number(value);
    if (!Number.isFinite(target)) return listValues[0];
    return listValues.reduce((best, cur) => (Math.abs(Number(cur) - target) < Math.abs(Number(best) - target) ? cur : best), listValues[0]);
  }
  return listValues.includes(value) ? value : listValues[0];
}

function ratioDistance(a, b) {
  const parse = (v) => { const [w, h] = String(v || '').split(':').map(Number); return w > 0 && h > 0 ? w / h : 0; };
  const ta = parse(a), tb = parse(b);
  if (!ta || !tb) return 99;
  return Math.abs(Math.log(ta / tb));
}

function nearestRatio(value, ratios) {
  if (!Array.isArray(ratios) || !ratios.length) return value;
  if (ratios.includes(value)) return value;
  return ratios.reduce((best, cur) => (ratioDistance(cur, value) < ratioDistance(best, value) ? cur : best), ratios[0]);
}

/**
 * 提交前本地预检：能力、参数、参考素材数量与提示词。
 * 不通过时返回结构化原因，调用方直接拒绝提交（不占用额度、不进队列）。
 */
function preflight(db, request = {}) {
  const errors = [];
  const notices = [];
  const corrected = { ratio: request.ratio, duration: request.duration, resolution: request.resolution };
  const entry = resolve(db, request.model);
  if (!entry) {
    errors.push({ code: 'capability_unregistered', message: `模型「${request.model || '未知'}」的能力未登记，暂不能提交生成。请到管理后台补全能力表后重试。` });
    return { ok: false, errors, notices, corrected, capability: null };
  }
  if (entry.capability_status === 'unconfirmed') {
    errors.push({ code: 'capability_unregistered', message: `模型「${entry.label || entry.model}」的能力未登记（${entry.capability_notes || '通道未声明规格'}），已禁用提交。请到管理后台补全能力表。` });
    return { ok: false, errors, notices, corrected, capability: entry };
  }
  const c = entry.constraints || {};
  const resolutions = Array.isArray(c.resolutions) ? c.resolutions : [];
  const durations = Array.isArray(c.durations) ? c.durations : [];
  const ratios = Array.isArray(c.ratios) ? c.ratios : [];

  if (corrected.resolution && resolutions.length) {
    const wanted = String(corrected.resolution).toUpperCase();
    if (!resolutions.includes(wanted)) {
      const fixed = nearest(wanted, resolutions, false);
      notices.push(`已将分辨率由 ${wanted} 调整为 ${fixed}（该模型支持：${resolutions.join('/')}）`);
      corrected.resolution = fixed;
    }
  } else if (!corrected.resolution && resolutions.length) {
    corrected.resolution = entry.defaults?.resolution || resolutions[0];
  }
  if (corrected.duration != null && durations.length) {
    const wanted = Number(corrected.duration);
    if (!durations.includes(wanted)) {
      const fixed = nearest(wanted, durations, true);
      notices.push(`已将时长由 ${wanted} 秒调整为 ${fixed} 秒（该模型支持：${durations.join('/')} 秒）`);
      corrected.duration = fixed;
    }
  }
  if (corrected.ratio && ratios.length) {
    const wanted = String(corrected.ratio);
    if (!ratios.includes(wanted)) {
      const fixed = nearestRatio(wanted, ratios);
      notices.push(`已将画幅由 ${wanted} 调整为 ${fixed}（该模型支持：${ratios.join('、')}）`);
      corrected.ratio = fixed;
    }
  }

  const refs = Array.isArray(request.refs) ? request.refs : [];
  const mode = String(request.mode || 'multi_reference');
  const limits = (entry.limits_by_mode && entry.limits_by_mode[mode]) || {};
  const count = (kind) => refs.filter((r) => String(r?.kind || r?.media_type || 'image') === kind).length;
  const images = count('image'), videos = count('video'), audios = count('audio');
  for (const [kind, used, limit, field] of [['image', images, c.max_reference_images, '参考图'], ['video', videos, c.max_reference_videos, '参考视频'], ['audio', audios, c.max_reference_audios, '参考音频']]) {
    const cap = limits[kind] !== undefined && limits[kind] !== null ? limits[kind] : limit;
    if (cap === undefined || cap === null) continue;
    if (used > Number(cap)) {
      errors.push({
        code: 'reference_over_limit',
        field: kind,
        message: `该模型最多使用 ${cap} 个${field}，当前已选 ${used} 个。`,
        fix: '移除多余素材，或按「人物 > 场景 > 道具 > 其他」优先级保留',
      });
    }
  }
  const promptCap = Number(c.max_prompt_chars) || 0;
  if (promptCap && String(request.prompt || '').length > promptCap) {
    errors.push({ code: 'prompt_too_long', message: `提示词 ${String(request.prompt).length} 字，超过该模型上限 ${promptCap} 字。` });
  }
  return { ok: errors.length === 0, errors, notices, corrected, capability: entry, mode };
}

/* ----------------------------- 失败分类 ----------------------------- */

const AUDIT_PATTERNS = [/input_policy_rejected/i, /content[_ ]?policy/i, /moderation/i, /未通过审核/, /内容审核/, /敏感内容/, /policy_rejected/i];

function extractFailure(message) {
  const text = String(message || '');
  const code = (/平台错误码[:：]\s*([A-Za-z0-9_.-]+)/.exec(text) || [])[1] || '';
  const requestId = (/请求编号[:：]\s*([A-Za-z0-9_.-]+)/.exec(text) || [])[1] || '';
  return { code, requestId, text };
}

/** 审核类失败只做识别与友好解释，不做任何规避审核的改写。 */
function classifyFailure(message) {
  const { code, requestId, text } = extractFailure(message);
  const isAudit = AUDIT_PATTERNS.some((re) => re.test(text)) || /input_policy_rejected/i.test(code);
  if (isAudit) {
    return {
      kind: 'audit',
      error_code: code || 'input_policy_rejected',
      request_id: requestId,
      retryable: true,
      charged: false,
      user_message: '内容审核未通过：模型方认为本次提交的文字或参考素材不符合其内容规范。本次未扣费。',
      suggestions: [
        '检查并简化提示词，去掉与画面无关的设定与标签',
        '减少参考素材，或换掉可能被判定违规的图片',
        '用「逐项排查」只提交文字或只提交场景图，定位是哪一部分被拒',
      ],
    };
  }
  if (/insufficient_credits|积分不足|余额不足/i.test(text) || /insufficient_credits/i.test(code)) {
    return {
      kind: 'insufficient_credits', error_code: code || 'insufficient_credits', request_id: requestId,
      retryable: true, charged: false,
      user_message: '积分不足，本次任务未提交、未扣费。请充值后重试。', suggestions: ['充值后再提交'],
    };
  }
  return { kind: 'other', error_code: code, request_id: requestId, retryable: true, charged: null, user_message: text, suggestions: [] };
}

/** 维护用：清掉自动种子（保留后台手改的行）后重新推导。 */
function reseed(db) {
  ensureSchema(db);
  db.prepare("DELETE FROM na_video_model_capabilities WHERE COALESCE(source,'') <> 'manual'").run();
  const result = seed(db, { forceVersion: true });
  bumpVersion(db);
  return result;
}

module.exports = {
  MODE_LABELS, ensureSchema, seed, reseed, list, resolve, preflight, classifyFailure,
  version, bumpVersion, specFromSettings, specStatus, inferProvider, configModel,
  nearest, nearestRatio,
};

