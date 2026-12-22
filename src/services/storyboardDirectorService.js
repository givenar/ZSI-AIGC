'use strict';
/**
 * 分镜导演规范服务（剧本 → 分镜）
 *
 * 目标：把「导演分镜规范」做成可配置、带版本号、跟着项目走的一份规格，而不是写死在
 * src/routes/naApi.js 的提示词里。项目差异（画幅/风格/故事背景/语言/资产/站位方式）
 * 由调用方传入，规范本身只描述方法与字段，不含任何具体剧本、人物、台词。
 *
 * 配置来源（优先级从高到低）：
 * 1. 项目级：na_projects.creative_state.storyboard_director（PUT /api/projects/:id/creative-state 可写）
 * 2. 全站级：配置中心提示词 code = storyboard_director_config（JSON 字符串，后台可改，不用发版）
 * 3. 代码默认值：DEFAULTS
 *
 * 平台契约（4~15 秒分镜块、块内 ≥2 镜、近景固定、站位图）由既有链路强制执行，
 * 本服务只负责把它们写进提示词与自检口径，不改变执行逻辑。
 */

const VERSION = 'storyboard-director-1.2.0';

/** 平台硬契约：与 naApi.resolveShotDuration / shotTimingService 保持一致 */
const PLATFORM = {
  minShotSeconds: 1,
  maxShotSeconds: 3,          // 只约束「没有说话/旁白」的画面镜头
  maxSpeechShotSeconds: 15,   // 带台词/旁白/声音行的镜头，按朗读时长可到 15s
  speechChunkMaxSeconds: 7,   // 单镜承载的连续朗读上限，超过按语义拆镜
  blockMinSeconds: 4,
  blockMaxSeconds: 15,
  minShotsPerBlock: 2,
};

const DEFAULTS = {
  enabled: true,
  // 2026-12-21 用户口径：分镜文本要短，只保留镜号（含人物）/场景/时间/景别/画面描述/声音/对白旁白/时长。
  // 下面这些「单列导演字段」默认关闭，改为并进画面描述与运镜；需要时可在项目或全站配置里打开。
  sceneBrief: false,
  shotPurpose: false,
  actionChain: false,
  stateLink: false,
  lighting: false,
  // 朗读语速（用于判断台词/旁白是否放得进镜头时长）
  zhCharsPerSecond: 4,
  enWordsPerSecond: 2.5,
  jaMorasPerSecond: 7,
  dialogueToleranceSeconds: 0.5,
  // 项目补充要求（由项目配置填写，空则不追加）
  extraNotes: '',
};

/** 逐镜新增字段（与既有 22 字段并列；关闭某项时对应字段不要求） */
const DIRECTOR_SHOT_FIELDS = ['shot_purpose', 'action_chain', 'state_link', 'lighting'];
const SCENE_BRIEF_FIELD = 'scene_brief';

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function toBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return fallback;
}

function safeJson(text) {
  if (!text) return null;
  if (typeof text === 'object') return text;
  try {
    const v = JSON.parse(String(text));
    return v && typeof v === 'object' ? v : null;
  } catch (_) {
    return null;
  }
}

/**
 * 合并配置：代码默认 ← 全站配置 ← 项目配置
 * @param {{globalText?: string|object, creativeState?: object}} input
 */
function resolveConfig(input = {}) {
  const globalCfg = safeJson(input.globalText) || {};
  const state = input.creativeState && typeof input.creativeState === 'object' ? input.creativeState : {};
  const projectCfg = safeJson(state.storyboard_director) || {};
  const merged = { ...DEFAULTS, ...globalCfg, ...projectCfg };
  const cfg = {
    version: VERSION,
    enabled: toBool(merged.enabled, DEFAULTS.enabled),
    sceneBrief: toBool(merged.sceneBrief ?? merged.scene_brief, DEFAULTS.sceneBrief),
    shotPurpose: toBool(merged.shotPurpose ?? merged.shot_purpose, DEFAULTS.shotPurpose),
    actionChain: toBool(merged.actionChain ?? merged.action_chain, DEFAULTS.actionChain),
    stateLink: toBool(merged.stateLink ?? merged.state_link, DEFAULTS.stateLink),
    lighting: toBool(merged.lighting, DEFAULTS.lighting),
    zhCharsPerSecond: clampNumber(merged.zhCharsPerSecond ?? merged.zh_chars_per_second, 2, 6, DEFAULTS.zhCharsPerSecond),
    enWordsPerSecond: clampNumber(merged.enWordsPerSecond ?? merged.en_words_per_second, 1, 5, DEFAULTS.enWordsPerSecond),
    jaMorasPerSecond: clampNumber(merged.jaMorasPerSecond ?? merged.ja_moras_per_second, 3, 12, DEFAULTS.jaMorasPerSecond),
    dialogueToleranceSeconds: clampNumber(merged.dialogueToleranceSeconds ?? merged.dialogue_tolerance_seconds, 0, 2, DEFAULTS.dialogueToleranceSeconds),
    extraNotes: String(merged.extraNotes ?? merged.extra_notes ?? '').trim().slice(0, 2000),
    source: projectCfg && Object.keys(projectCfg).length ? 'project' : (globalCfg && Object.keys(globalCfg).length ? 'global' : 'default'),
  };
  return cfg;
}

/** 语言判定：以剧本正文为主，不改写原文，只决定语速口径 */
function detectLanguage(scriptText) {
  const s = String(scriptText || '');
  const kana = (s.match(/[\u3040-\u30ff]/g) || []).length;
  const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latinWords = (s.match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;
  if (!cjk && !latinWords && !kana) return 'zh';
  if (kana > 0 && kana >= Math.max(2, cjk * 0.2)) return 'ja';
  return cjk >= latinWords * 2 ? 'zh' : 'en';
}

function languageLabel(lang) {
  if (lang === 'en') return '英文（台词按 2~2.5 词/秒朗读，悲伤/回忆再放慢）';
  if (lang === 'ja') return '日文（台词按 7 拍/秒朗读）';
  return '中文（台词按 3~4 字/秒朗读，悲伤/回忆再放慢）';
}

/** 本次启用的新增字段清单 */
function enabledDirectorFields(config) {
  const cfg = config || DEFAULTS;
  const out = [];
  if (cfg.shotPurpose) out.push('shot_purpose');
  if (cfg.actionChain) out.push('action_chain');
  if (cfg.stateLink) out.push('state_link');
  if (cfg.lighting) out.push('lighting');
  return out;
}

/** 字段说明（提示词与自检共用一份口径，避免两处写法不一致） */
function fieldGuide(config) {
  const cfg = config || DEFAULTS;
  const lines = [];
  if (cfg.shotPurpose) lines.push('shot_purpose（本镜主要作用：观众看什么/听什么、为什么在这里切，≤30 字）');
  if (cfg.actionChain) lines.push('action_chain（动作链：初态→触发→动作：谁/哪只手/作用物/方向→接触或受力→结果→反应，只写看得见的）');
  if (cfg.stateLink) lines.push('state_link（本镜末态 + 与下镜的接入状态 + 切点：切在哪个动作节点；上镜末态必须等于本镜初态）');
  if (cfg.lighting) lines.push('lighting（光影：光源位置、方向、强度、色温、受光面与阴影落点；切机位后阴影与受光按同一空间变化）');
  return lines;
}

/**
 * 生成注入分镜提示词的「导演规范」文本块。
 * @param {{config: object, aspectRatio?: string, styleName?: string, styleHint?: string,
 *          background?: string, scriptText?: string, language?: string}} input
 */
function buildSpec(input = {}) {
  const cfg = input.config || resolveConfig();
  const lang = input.language || detectLanguage(input.scriptText);
  const ratio = String(input.aspectRatio || '').trim();
  const styleName = String(input.styleName || '').trim();
  const styleHint = String(input.styleHint || '').trim();
  const background = String(input.background || '').trim();
  const guide = fieldGuide(cfg);

  const projectLines = [
    ratio ? `- 画幅：${ratio}（构图与留白按这个比例设计，主体不贴边、不被界面裁切）` : '',
    styleName ? `- 画面风格：${styleName}${styleHint ? '（' + styleHint + '）' : ''}；风格只影响画面描写，不改台词原文` : '',
    background ? `- 故事背景：${background}；原文写明的时间/地域优先于本设置` : '',
    `- 剧本语言：${languageLabel(lang)}；台词与声音行一律保持原文语言，不翻译、不改写`,
    '- 人物/服装/道具/场景只用资产表登记的原文名称；剧本有、资产表没有的实体不写进 scene_name/characters/props',
  ].filter(Boolean);

  const briefLine = cfg.sceneBrief
    ? `- 这些结论写成 ${SCENE_BRIEF_FIELD}，只在每场第一个镜头输出一次，格式为一句话六段：「本场目标：…；信息揭示：…；情绪曲线：…；结尾变化：…；空间基准：…；声音计划：…」；同场后续镜头必须遵守，不得自相矛盾`
    : '- 整体规划只在内部完成，不单独输出字段';

  const sections = [];
  sections.push(`【导演分镜规范 · ${VERSION}】配置来源：${cfg.source}。以下规范与前面的硬约束同时生效；冲突时以剧本原文与平台契约（分镜块时长/镜数、资产名、独白不算台词）为准。`);

  sections.push(`一、本片设定（跟项目走，禁止写死）
${projectLines.join('\n')}`);

  sections.push(`二、整体视听规划（每场先想清楚，再分镜）
- 本场要让观众看清/听清的一件事；观众在哪一镜、通过什么方式获得关键信息（画面/台词/声音/道具）
- 情绪走向：起→升→爆点或转折→收尾；结尾局势相对开场发生了什么改变
- 空间基准：出入口、主要活动区、人物初始位置/朝向/相互距离、遮挡与移动路径；同一场所有机位共用这套空间与轴线
- 人物、服装、道具、时间、天气、光源、场景结构在本场锁定
- 声音计划：现实声源、持续底声、触发反应的声音、需要跨镜延续的声音
${briefLine}`);

  sections.push(`三、镜头叙事（一镜只做一件事）
- 每个镜头只承担一个主要作用：交代空间 / 揭示信息 / 推进动作 / 表现反应 / 转场；这个作用写进画面描述的开头一句，不单列字段
- 开场镜头交代空间与人物关系；反应镜头交代情绪；道具或局部特写交代信息；空镜交代时间与环境
- 同一信息不重复展示，除非重复本身承担叙事功能（强调、反转、呼应）；不要用台词复述画面已经说清的内容
- 切点服务信息与情绪：该让观众看见的瞬间必须在画面里，不靠台词解释`);

  sections.push(`四、摄影与运镜
- 画面描述（description）要让人只看文字就能看到画面：画面内容 + 机位与运镜 + 光线 + 人物姿态，一段话说清，不堆抽象形容词
- 构图与焦点写进 composition：主体位置、前景/中景/背景、留白、遮挡、焦点与景深
- 运镜写起点→方向→跟随对象→速度→终点（camera_movement）；固定镜头写「固定」，用表演、光影或声音产生变化
- 区分摄影机移动、变焦与焦点转移；主体比例、背景视差、遮挡必须符合机位变化；不臆造精确焦段与光圈参数
- 平台契约：近景/特写/大特写一律固定机位，运镜只在中景以上的建立/跟随镜头按动机使用；相邻镜头景别不重复`);

  sections.push(`五、动作设计与跨镜接续
- 关键动作按「初态→触发→动作→接触或受力→结果→反应」写进画面描述；标明谁在动、哪只手、作用物、方向与末态
- 上镜末态 = 下镜初态；换机位写明「切镜」；同一动作与关键接触在成片里只发生一次
- 保持持物手、接触点、物体高度与朝向、重心、视线、速度、动作相位、服装、伤势、道具数量、光影与声音连续
- 源素材有重叠时，在画面描述里写明成片切在哪个动作节点
- 需要越轴时，先用移动镜头或中性镜头在同一场内重新交代空间，再切
- 动作戏按起势→蓄力→出手→冲击接触点→受力反应→余波拆开，冲击瞬间 1~1.5s`);

  sections.push(`六、表演、对白与声音
- 情绪写成可见动作：眼神落点、呼吸、停顿、重心、手部与语速；不写「他很伤心」这类结论
- 台词整行逐字照抄，长度必须匹配镜长：${lang === 'en' ? `英文约 ${cfg.enWordsPerSecond} 词/秒` : (lang === 'ja' ? `日文约 ${cfg.jaMorasPerSecond} 拍/秒` : `中文约 ${cfg.zhCharsPerSecond} 字/秒`)}（悲伤/回忆再放慢），放不下就按完整分句拆镜（画面可以是说话者、听者反应、环境），不删句、不改字、不重复
- 声音分层写进 sound：持续环境底声 + 动作与道具音 + 触发反应的声音 + 需要跨镜延续的声音（声桥：提前进入、跨切、延续到下一镜）；切镜不重复同一关键音效
- 有对白与无对白都不等于无声；无对白、无配乐的镜头也要写清环境底声
- 画外声（V.O./O.S.）写清来源与谁能听见，与对白分列（voice_lines）；画外音不占口型
- 结构标记（闪回/闪出/切至等）与画面文字不生成声音行：闪回段内的声音行标 flashback_voice，画面文字写进该镜 description 并标注「画面文字：…」`);

  sections.push(`七、光影、风格与连续性
- 光影写进画面描述（或 composition）：光源位置（窗、灯、火、天光）、方向、强度、色温、受光面与阴影落点；切机位后阴影与受光按同一空间变化，光源不得凭空移动
- 服化道、天气、时间、伤势、道具数量在同一场与同一集内连续；闪回段用可识别但不过度的光色区分
- 风格只影响画面与光影，不影响台词原文与声音行文本`);

  sections.push(`八、时长与制作适配（按声音算时长，禁止一刀切 3 秒）
- 先算这一镜要读多久：${lang === 'en' ? `英文约 ${cfg.enWordsPerSecond} 词/秒` : (lang === 'ja' ? `日文约 ${cfg.jaMorasPerSecond} 拍/秒` : `中文约 ${cfg.zhCharsPerSecond} 字/秒`)}；句号/问号停顿约 0.45s、逗号顿号约 0.2s、省略号约 0.7s
- 情绪会改变语速：悲伤/哽咽/回忆/内心独白 ×1.2~1.35（放慢），愤怒/争吵 ×0.92，紧张/急促 ×0.88
- 有声音的镜头：duration ≥ 朗读时长（含停顿），并与动作运镜所需时间取较大值，上限 ${PLATFORM.maxSpeechShotSeconds}s
- 没有声音的镜头：${PLATFORM.minShotSeconds}~${PLATFORM.maxShotSeconds}s，0.5s 精度；插入特写/反应/冲击 1~1.5s，常规叙事 2~3s
- 一句读不完就按完整分句拆镜：同一句旁白可以跨多个不同画面的镜头（近景/特写/反应/环境），原文一字不改、不截断、不重复
- 分镜块（视频生成单元）总时长 ${PLATFORM.blockMinSeconds}~${PLATFORM.blockMaxSeconds}s，块内至少 ${PLATFORM.minShotsPerBlock} 个镜号；块内不换场景、不换站位、不切断完整动作、台词或一句旁白
- 场景总时长 = 各镜之和；块时长 = 块内各镜之和；输出前两边都要对上
- 分镜、图像、视频、声音、剪辑分别交付；没有实测就不写「已验证」`);

  sections.push(`九、输出前自检（不通过就改到通过）
1 覆盖：每条 ▲ 动作行、每句台词、每条声音行、画面文字与结构标记都落到镜头，无遗漏、无合并、无跳过
2 字段：${['shot_number', 'scene_name', 'characters', 'props', 'scene_location', 'time_of_day', 'shot_type', 'camera_angle', 'camera_movement', 'composition', 'description', 'performance', 'sound', 'narration', 'dialogue', 'voice_lines', 'duration', 'rhythm', 'station_num', 'camera_position', 'axis', 'blocking', ...enabledDirectorFields(cfg), ...(cfg.sceneBrief ? [SCENE_BRIEF_FIELD] : [])].join('、')} 一个不缺；无内容的写 ""
3 连续性：上镜末态=下镜初态、轴线与站位号一致、持物手与道具数量一致、光影与服装连续
4 时长：有声音镜头 duration ≥ 朗读时长且 ≤${PLATFORM.maxSpeechShotSeconds}s、无声音镜头 ${PLATFORM.minShotSeconds}~${PLATFORM.maxShotSeconds}s、块 ${PLATFORM.blockMinSeconds}~${PLATFORM.blockMaxSeconds}s 且每块 ≥${PLATFORM.minShotsPerBlock} 镜、总时长对得上、台词与旁白读得完
5 摄影：相邻景别不重复、有建立镜头与反应镜头与插入特写、近景固定机位
6 声音：每镜有声音设计；画外音不进 dialogue；结构标记与画面文字不生成声音行
7 叙事：每镜 shot_purpose 成立；同一信息没有无意义重复；场景结尾局势有变化`);

  let tail = '';
  if (guide.length) {
    tail += `\n\n【本版新增导演字段口径】\n- ${guide.join('\n- ')}\n这些字段写短句、不写抽象评价，空缺即视为不合格。`;
  } else {
    tail += `\n\n【输出精简要求】\n- 分镜文本只保留：镜号（人物写在镜号后）、场景、时间、景别、画面描述、声音、对白与旁白、时长；不要额外单列镜头作用/光影/动作接续/末态/场次规划等展示字段。
- 但站位相关字段仍必须写全：station_num、camera_position、axis、blocking 一个都不能空（它们是站位图与视频生成的依据，只是不显示在分镜文本里）。
- 画面描述要自己就把画面内容、机位运镜、光影、动作起止与末态说清楚；人物只在镜号后写一次，正文里不重复罗列同一人物名。`;
  }
  if (cfg.extraNotes) tail += `\n\n【项目补充要求】\n${cfg.extraNotes}`;

  return sections.join('\n\n') + tail;
}

// ── 自检（零模型调用，只做结构与口径核对） ────────────────────────────────

function countReadableChars(text) {
  return String(text || '').replace(/[\s\p{P}]/gu, '').length;
}

function countEnglishWords(text) {
  return (String(text || '').match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;
}

/** 只取用于计时的台词本体：去掉说话人前缀、括号里的声线/情绪说明，有引号时取引号内 */
function dialogueTextForTiming(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const quoted = s.match(/[“"「『']([^”"」』']+)[”"」』']/);
  if (quoted) return quoted[1].trim();
  return s
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .replace(/^[^：:]{1,16}[：:]\s*/, '')
    .trim();
}

/** 台词朗读秒数：优先用统一时长引擎（含标点停顿与情绪系数），保证与分镜落库口径一致 */
function dialogueSeconds(text, cfg) {
  try {
    const timing = require('./shotTimingService');
    const sec = timing.estimateSpeech(text, {
      config: {
        zhCharsPerSecond: cfg.zhCharsPerSecond,
        enWordsPerSecond: cfg.enWordsPerSecond,
        jaMorasPerSecond: cfg.jaMorasPerSecond,
      },
    }).seconds;
    if (sec > 0) return sec;
  } catch (_) { /* 引擎不可用时退回粗算 */ }
  const body = dialogueTextForTiming(text);
  if (!body) return 0;
  const zh = countReadableChars(body) / Math.max(1, cfg.zhCharsPerSecond);
  const en = countEnglishWords(body) / Math.max(1, cfg.enWordsPerSecond);
  return Math.max(zh, en);
}

function flattenShots(scenes) {
  const out = [];
  (Array.isArray(scenes) ? scenes : []).forEach((block) => {
    (Array.isArray(block && block.shots) ? block.shots : []).forEach((shot) => out.push({ shot, block }));
  });
  return out;
}

/**
 * 导演口径自检：字段完整性、场次规划、台词朗读时长、站位连续性。
 * 返回结构化计数 + 明细，供 selfCheck 展示与测试断言。
 */
function validate(input = {}) {
  const cfg = input.config || resolveConfig();
  const lang = input.language || detectLanguage(input.scriptText);
  const scenes = Array.isArray(input.scenes) ? input.scenes : [];
  const flat = flattenShots(scenes);
  const check = {
    version: VERSION,
    language: lang,
    shotCount: flat.length,
    sceneCount: scenes.length,
    fieldsMissing: 0,
    fieldsMissingDetail: [],
    sceneBriefMissing: 0,
    dialogueTooLong: 0,
    dialogueTooLongDetail: [],
    stationMissing: 0,
    stateLinkBreak: 0,
    durationInvalid: 0,
  };
  const enabled = enabledDirectorFields(cfg);
  flat.forEach(({ shot }, index) => {
    const missing = [];
    if (!String(shot && shot.shot_type || '').trim()) missing.push('shot_type');
    if (!String(shot && (shot.action || shot.description) || '').trim()) missing.push('description');
    if (!String(shot && shot.sound || '').trim()) missing.push('sound');
    for (const f of enabled) {
      if (!String(shot && shot[f] || '').trim()) missing.push(f);
    }
    if (missing.length) {
      check.fieldsMissing += 1;
      if (check.fieldsMissingDetail.length < 20) {
        check.fieldsMissingDetail.push({ index: index + 1, shot_number: shot && shot.shot_number, missing });
      }
    }
    const d = Number(shot && shot.duration);
    // 时长合法性：没声音的镜头 1~3s；有声音的镜头按朗读时长可放宽到 maxSpeechShotSeconds
    let speechNeed = 0;
    try {
      const timing = require('./shotTimingService');
      speechNeed = timing.shotSpeechSeconds(shot, {
        zhCharsPerSecond: cfg.zhCharsPerSecond,
        enWordsPerSecond: cfg.enWordsPerSecond,
        jaMorasPerSecond: cfg.jaMorasPerSecond,
      }).seconds;
    } catch (_) {
      speechNeed = dialogueSeconds(shot && shot.dialogue, cfg);
    }
    const upper = speechNeed > 0 ? PLATFORM.maxSpeechShotSeconds : PLATFORM.maxShotSeconds;
    if (!Number.isFinite(d) || d < PLATFORM.minShotSeconds || d > upper) check.durationInvalid += 1;
    if (speechNeed > 0 && Number.isFinite(d) && speechNeed > d + cfg.dialogueToleranceSeconds) {
      check.dialogueTooLong += 1;
      if (check.dialogueTooLongDetail.length < 20) {
        check.dialogueTooLongDetail.push({ index: index + 1, shot_number: shot && shot.shot_number, need: Math.round(speechNeed * 10) / 10, duration: d });
      }
    }
    if (shot && (shot.station_num == null || !String(shot.station_num).trim())) check.stationMissing += 1;
    // 接续：本镜末态应等于下镜初态（文本层只校验字段是否写了，逐字比对由人工/整改完成）
    if (cfg.stateLink && !String(shot && shot.state_link || '').trim()) check.stateLinkBreak += 1;
  });
  if (cfg.sceneBrief) {
    // 场次规划按「同一场」判断：一个场景常被拆成多个分镜块（换站位），
    // 只要该场任意一个分镜块带了规划就算合格，避免误报。
    const byScene = new Map();
    scenes.forEach((block) => {
      const key = String(block && block.scene_name || '').trim() || `__idx_${scenes.indexOf(block)}`;
      const brief = String(block && block[SCENE_BRIEF_FIELD] || '').trim()
        || (Array.isArray(block && block.shots) ? String((block.shots.find((s) => s && s[SCENE_BRIEF_FIELD]) || {})[SCENE_BRIEF_FIELD] || '') : '');
      byScene.set(key, (byScene.get(key) || false) || !!brief);
    });
    check.sceneBriefMissing = Array.from(byScene.values()).filter((has) => !has).length;
  }
  check.passed = check.fieldsMissing === 0 && check.sceneBriefMissing === 0
    && check.dialogueTooLong === 0 && check.stationMissing === 0 && check.durationInvalid === 0;
  return check;
}

module.exports = {
  VERSION,
  PLATFORM,
  DEFAULTS,
  DIRECTOR_SHOT_FIELDS,
  SCENE_BRIEF_FIELD,
  resolveConfig,
  detectLanguage,
  languageLabel,
  enabledDirectorFields,
  fieldGuide,
  buildSpec,
  dialogueSeconds,
  validate,
};
