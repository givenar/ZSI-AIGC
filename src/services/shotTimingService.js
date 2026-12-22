'use strict';
/**
 * 分镜时长引擎（程序层，零模型调用）
 *
 * 解决的问题：剧本转分镜时，模型给出的 duration 常常与台词/旁白实际朗读时长无关
 * （典型：37 个英文单词的旁白被塞进 3 秒镜头）。只改提示词治不住，必须由程序计算。
 *
 * 本模块只做四件事，全部确定性、可单测：
 * 1. 朗读时长估算：按语言语速 + 情绪系数 + 标点停顿，算出「这段声音至少要几秒」。
 * 2. 镜头时长推导：有声音的镜头取「动作下限」与「朗读时长」的较大值；没声音的镜头仍按 1~3s。
 * 3. 长旁白拆镜：连续旁白（V.O./独白/旁白）超过单镜上限时，按语义边界拆成多个镜头，
 *    原文一字不改、不重复，并记录每段在整段旁白里的时间区间。
 * 4. 质检：重新独立计算一遍，输出「语音超出镜长 / 块超限 / 时长非法」等问题清单。
 *
 * 与平台既有契约的关系：
 * - 分镜块（视频生成单元）仍是 4~15s；镜头（剪辑单元）不再一刀切 3s，
 *   有声音的镜头可以到 15s（必要时先按语义拆镜），无声音镜头仍 1~3s。
 */

// ── 语速表（可被配置覆盖）────────────────────────────────────────────────
// 中文按「字/秒」，英文按「词/秒」，日文按「拍（モーラ）/秒」。
const RATES = {
  zh: { slow: 3, normal: 4, fast: 5.5 },
  en: { slow: 2, normal: 2.5, fast: 3 },
  ja: { slow: 5, normal: 7, fast: 9 },
};

// ── 情绪系数（只乘朗读时长，不乘停顿）──────────────────────────────────
// 值取区间中位数；命中多条取最大系数，避免重复相乘导致时长爆炸。
const EMOTION_RULES = [
  { key: 'grief', re: /悲伤|悲痛|哽咽|抽泣|哭泣|落泪|哀痛|绝望|崩溃|葬礼|墓园|遗像/, factor: 1.35 },
  { key: 'memory', re: /回忆|追忆|往事|曾经|那年|童年|闪回|内心|独白|思绪/, factor: 1.2 },
  { key: 'hesitate', re: /犹豫|迟疑|欲言又止|难以启齿|吞吞吐吐/, factor: 1.3 },
  { key: 'tender', re: /温柔|轻声|低语|呢喃|喃喃|耳语/, factor: 1.15 },
  { key: 'angry', re: /愤怒|争吵|怒吼|咆哮|怒斥|质问|摔/, factor: 0.92 },
  { key: 'tense', re: /紧张|急促|慌乱|惊慌|焦急|追|逃|喘/, factor: 0.88 },
];
const EMOTION_BY_LABEL = [
  { re: /悲|哀|痛|哭|泪/, factor: 1.35 },
  { re: /回忆|独白|内心/, factor: 1.2 },
  { re: /犹|迟/, factor: 1.3 },
  { re: /温柔|低语/, factor: 1.15 },
  { re: /怒|愤|斥/, factor: 0.92 },
  { re: /紧|急|慌/, factor: 0.88 },
];

// ── 标点停顿（秒）──────────────────────────────────────────────────────
const PAUSE_RULES = [
  { re: /[。！？!?]+/g, seconds: 0.45 },
  { re: /[…]+|\.{3,}/g, seconds: 0.7 },
  { re: /[，,、；;：:]/g, seconds: 0.22 },
  { re: /[—–]{1,}/g, seconds: 0.3 },
  { re: /\n+/g, seconds: 0.35 },
];

const DEFAULTS = {
  zhCharsPerSecond: RATES.zh.normal,
  enWordsPerSecond: RATES.en.normal,
  jaMorasPerSecond: RATES.ja.normal,
  tempo: 'normal',            // slow | normal | fast
  emotionFactor: 1,           // 显式情绪系数（不给则按文本/情绪词推断）
  pauseScale: 1,              // 停顿缩放（0=不留停顿）
  minShotSeconds: 1,
  maxSpeechShotSeconds: 15,   // 有声音的镜头上限（与分镜块上限一致）
  maxSilentShotSeconds: 3,    // 无声音镜头上限
  speechChunkMaxSeconds: 7,   // 单镜承载的连续旁白上限，超过就按语义拆镜
  blockMinSeconds: 4,
  blockMaxSeconds: 15,
  minShotsPerBlock: 2,
};

const CJK_RE = /[\u4e00-\u9fa5]/g;
const KANA_RE = /[\u3040-\u30ff]/g;
const LATIN_WORD_RE = /[A-Za-z][A-Za-z'’\-]*/g;

function clamp(n, min, max) {
  const v = Number(n);
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function roundHalf(n) {
  return Math.round((Number(n) || 0) * 2) / 2;
}

/** 配置合并：调用方可传项目/全站语速口径，缺省用默认表 */
function resolveConfig(input = {}) {
  const raw = input || {};
  const tempo = ['slow', 'normal', 'fast'].includes(String(raw.tempo || '')) ? String(raw.tempo) : DEFAULTS.tempo;
  return {
    ...DEFAULTS,
    ...raw,
    tempo,
    zhCharsPerSecond: clamp(raw.zhCharsPerSecond ?? DEFAULTS.zhCharsPerSecond, 1, 8),
    enWordsPerSecond: clamp(raw.enWordsPerSecond ?? DEFAULTS.enWordsPerSecond, 0.8, 6),
    jaMorasPerSecond: clamp(raw.jaMorasPerSecond ?? DEFAULTS.jaMorasPerSecond, 2, 12),
    pauseScale: clamp(raw.pauseScale ?? DEFAULTS.pauseScale, 0, 2),
    maxSpeechShotSeconds: clamp(raw.maxSpeechShotSeconds ?? DEFAULTS.maxSpeechShotSeconds, 3, 60),
    maxSilentShotSeconds: clamp(raw.maxSilentShotSeconds ?? DEFAULTS.maxSilentShotSeconds, 1, 10),
    speechChunkMaxSeconds: clamp(raw.speechChunkMaxSeconds ?? DEFAULTS.speechChunkMaxSeconds, 2, 30),
    minShotSeconds: clamp(raw.minShotSeconds ?? DEFAULTS.minShotSeconds, 0.5, 5),
    blockMinSeconds: clamp(raw.blockMinSeconds ?? DEFAULTS.blockMinSeconds, 1, 30),
    blockMaxSeconds: clamp(raw.blockMaxSeconds ?? DEFAULTS.blockMaxSeconds, 4, 60),
    minShotsPerBlock: clamp(raw.minShotsPerBlock ?? DEFAULTS.minShotsPerBlock, 1, 10),
  };
}

/** 去掉引号、说话人前缀、括号里的声线/情绪说明，只留真正要读出来的字
 * @param {string} text
 * @param {{stripSpeaker?:boolean}} opts stripSpeaker 只对「角色（语气）："台词"」这种对白行生效，
 *        旁白/独白/画外音一律不剥前缀，避免把「发件人全部来自同一个名字：」当成说话人删掉
 */
function spokenBody(text, opts = {}) {
  let s = String(text || '').trim();
  if (!s) return '';
  const quoted = s.match(/["“「『']([^"”」』']+)["”」』']/);
  if (quoted) s = quoted[1];
  else if (opts.stripSpeaker) s = s.replace(/^[^：:\n]{1,16}[：:]\s*/, '');
  return s
    .replace(/（[^）]*）|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 各语种发音量 */
function countUnits(text) {
  const s = String(text || '');
  const cjk = (s.match(CJK_RE) || []).length;
  const kana = (s.match(KANA_RE) || []).length;
  const latinWords = (s.match(LATIN_WORD_RE) || []).length;
  const latinLetters = (s.match(/[A-Za-z]/g) || []).length;
  return { cjk, kana, latinWords, latinLetters };
}

/** 语言判定：只决定「以哪个语速为主」，混排文本仍分段累加 */
function detectLanguage(text) {
  const { cjk, kana, latinWords } = countUnits(text);
  if (kana > 0 && kana >= Math.max(2, cjk * 0.2)) return 'ja';
  if (cjk === 0 && latinWords === 0) return 'zh';
  if (cjk >= latinWords) return 'zh';
  return latinWords > 0 ? 'en' : 'zh';
}

function languageLabel(lang) {
  if (lang === 'en') return '英文';
  if (lang === 'ja') return '日文';
  return '中文';
}

/** 标点停顿总秒数 */
function pauseSeconds(text, cfg) {
  const s = String(text || '');
  let total = 0;
  for (const rule of PAUSE_RULES) {
    const hits = s.match(rule.re);
    if (hits) total += hits.length * rule.seconds;
  }
  // 停顿不超过朗读时长的 35%，避免标点密的长句被放大成两倍时长
  return total * (cfg ? cfg.pauseScale : 1);
}

/** 情绪系数：显式 > 情绪标签 > 文本关键词 */
function emotionFactor(shot, text, cfg) {
  if (cfg && Number(cfg.emotionFactor) > 0 && Number(cfg.emotionFactor) !== 1) {
    return clamp(cfg.emotionFactor, 0.6, 2);
  }
  const labels = [shot && shot.emotion, shot && shot.performance, shot && shot.rhythm]
    .filter(Boolean).join(' ');
  let factor = 1;
  for (const rule of EMOTION_BY_LABEL) {
    if (rule.re.test(labels)) factor = Math.max(factor, rule.factor);
  }
  const hay = `${labels} ${text || ''}`;
  for (const rule of EMOTION_RULES) {
    if (rule.re.test(hay)) factor = Math.max(factor, rule.factor);
  }
  return clamp(factor, 0.6, 2);
}

function rateFor(lang, cfg) {
  if (lang === 'en') return { unit: '词', rate: cfg.enWordsPerSecond };
  if (lang === 'ja') return { unit: '拍', rate: cfg.jaMorasPerSecond };
  return { unit: '字', rate: cfg.zhCharsPerSecond };
}

/**
 * 朗读时长估算（核心）
 * @returns {{text:string, lang:string, units:number, unit:string, rate:number,
 *            speechSeconds:number, pauseSeconds:number, emotionFactor:number, seconds:number}}
 */
function estimateSpeech(text, options = {}) {
  const cfg = options.config && options.config.__resolved ? options.config : resolveConfig(options.config || {});
  const body = spokenBody(text);
  if (!body) {
    return { text: '', lang: 'zh', units: 0, unit: '字', rate: cfg.zhCharsPerSecond, speechSeconds: 0, pauseSeconds: 0, emotionFactor: 1, seconds: 0 };
  }
  const lang = options.lang || detectLanguage(body);
  const { cjk, kana, latinWords, latinLetters } = countUnits(body);
  // 逐语种累加：混排（中文剧本夹英文人名/英文旁白）也能算准
  let units = 0;
  if (cjk > 0) units += cjk / cfg.zhCharsPerSecond;
  if (kana > 0) units += kana / cfg.jaMorasPerSecond;
  if (latinWords > 0) units += latinWords / cfg.enWordsPerSecond;
  else if (latinLetters > 0) units += latinLetters / 5 / cfg.enWordsPerSecond; // 无空格的长词按 5 字母≈1 词折算
  const speech = units;
  const pausesRaw = pauseSeconds(body, cfg);
  const pauses = Math.min(pausesRaw, speech * 0.35 + 0.2);
  const factor = emotionFactor(options.shot, body, cfg);
  const seconds = speech * factor + pauses;
  const primary = rateFor(lang, cfg);
  return {
    text: body,
    lang,
    units: lang === 'en' ? latinWords : (lang === 'ja' ? kana : cjk),
    unit: primary.unit,
    rate: primary.rate,
    speechSeconds: roundHalf(speech * factor),
    pauseSeconds: roundHalf(pauses),
    emotionFactor: factor,
    seconds: Math.max(0.5, roundHalf(seconds)),
  };
}

/** 兼容旧接口：只要秒数 */
function estimateSeconds(text, options = {}) {
  return estimateSpeech(text, options).seconds;
}

/**
 * 一个镜头里所有「要读出来的声音」：台词 + 旁白 + 声音行（V.O./独白/画外音）。
 * 同一段文本同时在 narration 与 voice_lines 出现时只算一次（避免中英/原文重复计时）。
 */
function collectVoiceItems(shot) {
  const items = [];
  const seen = new Set();
  const push = (kind, raw, extra) => {
    const text = spokenBody(raw, { stripSpeaker: kind === 'dialogue' });
    if (!text) return;
    const key = text.replace(/[\s\p{P}]/gu, '');
    if (!key || seen.has(key)) return;
    seen.add(key);
    items.push({ kind, text, raw: String(raw || ''), ...(extra || {}) });
  };
  if (shot) {
    push('dialogue', shot.dialogue);
    push('narration', shot.narration);
    for (const vl of (Array.isArray(shot.voice_lines) ? shot.voice_lines : [])) {
      push('voice', vl && vl.text, { type: vl && vl.type, sub_type: vl && vl.sub_type, speaker: vl && vl.speaker });
    }
  }
  return items;
}

/** 镜头里全部声音的朗读时长 */
function shotSpeechSeconds(shot, config) {
  const cfg = config && config.__resolved ? config : resolveConfig(config || {});
  const items = collectVoiceItems(shot);
  let total = 0;
  const detail = [];
  for (const item of items) {
    const est = estimateSpeech(item.raw, { shot, config: cfg });
    total += est.seconds;
    detail.push({ ...item, ...est });
  }
  return { seconds: roundHalf(total), items: detail, lang: detail[0] ? detail[0].lang : detectLanguage(shot && shot.dialogue) };
}

// ── 动作/镜头下限：画面本身需要的时长 ──────────────────────────────────
function actionFloorSeconds(shot) {
  const text = [shot && shot.action, shot && shot.description, shot && shot.performance].filter(Boolean).join(' ');
  const shotType = String((shot && shot.shot_type) || '');
  const movement = String((shot && (shot.camera_movement || shot.movement)) || '');
  const rhythm = String((shot && shot.rhythm) || '');
  const len = text.replace(/\s+/g, '').length;
  if (/打斗|搏斗|追|逃|摔|翻滚|爆炸|搏|撕扯|奔跑/.test(text) && len > 40) return 4.5;
  if (/大远景|远景|全景|建立|空镜|横移|摇|升降|环绕/.test(shotType + movement)) return 2.5;
  if (/特写|插入|反应|冲击|快切|骤停/.test(shotType + rhythm)) return 1;
  if (/近景|中近景/.test(shotType)) return 1.5;
  if (/中景|过肩|主观/.test(shotType)) return 2;
  return len > 60 ? 2 : 1.5;
}

/** 无声音镜头的时长：动作下限，封顶 maxSilentShotSeconds（默认仍 3s） */
function silentShotSeconds(shot, cfg) {
  const floor = actionFloorSeconds(shot);
  return clamp(roundHalf(floor), cfg.minShotSeconds, cfg.maxSilentShotSeconds);
}

/** 单镜建议时长（有声音按朗读时长，无声音按动作下限） */
function requiredShotSeconds(shot, config) {
  const cfg = config && config.__resolved ? config : resolveConfig(config || {});
  const speech = shotSpeechSeconds(shot, cfg);
  if (!speech.seconds) return { seconds: silentShotSeconds(shot, cfg), speech: 0, floor: actionFloorSeconds(shot), silent: true, detail: speech };
  const floor = actionFloorSeconds(shot);
  const seconds = clamp(roundHalf(Math.max(floor, speech.seconds)), cfg.minShotSeconds, cfg.maxSpeechShotSeconds);
  return { seconds, speech: speech.seconds, floor, silent: false, detail: speech };
}

// ── 语义拆句：不切断句子、不丢标点、不改一个字 ──────────────────────────
const SENTENCE_END = /[。！？!?；;\n]/;
const CLAUSE_END = /[，,、：:—–…]/;

function splitKeepDelimiters(text, isBoundary) {
  const s = String(text || '');
  const out = [];
  let buf = '';
  for (const ch of s) {
    buf += ch;
    if (isBoundary(ch)) {
      if (buf.trim()) out.push(buf);
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf);
  return out;
}

/** 超长句再按词/字硬切（英文按空格、中文按字），仅作最后手段 */
function hardSplit(text, maxSeconds, cfg) {
  const s = String(text || '').trim();
  if (!s) return [];
  if (estimateSpeech(s, { config: cfg }).seconds <= maxSeconds) return [s];
  const tokens = /[A-Za-z0-9'’\-]+|\s+|[\s\S]/gu;
  const parts = s.match(tokens) || [];
  const out = [];
  let buf = '';
  for (const tk of parts) {
    const next = buf + tk;
    if (buf && estimateSpeech(next, { config: cfg }).seconds > maxSeconds) {
      out.push(buf);
      buf = tk;
    } else {
      buf = next;
    }
  }
  if (buf) out.push(buf);
  return out;
}

/**
 * 把一段旁白按语义拆成若干段，每段朗读时长 ≤ maxSeconds。
 * 保证：拼接结果与原文一致（只可能多/少空白），不截断单词、不丢句号。
 */
function splitTextForSpeech(text, maxSeconds, config) {
  const cfg = config && config.__resolved ? config : resolveConfig(config || {});
  const limit = clamp(maxSeconds || cfg.speechChunkMaxSeconds, 1, cfg.maxSpeechShotSeconds);
  const source = String(text || '');
  if (!source.trim()) return [];
  if (estimateSpeech(source, { config: cfg }).seconds <= limit) return [source];

  let units = splitKeepDelimiters(source, (ch) => SENTENCE_END.test(ch));
  let pieces = [];
  for (const u of units) {
    if (estimateSpeech(u, { config: cfg }).seconds <= limit) { pieces.push(u); continue; }
    const clauses = splitKeepDelimiters(u, (ch) => CLAUSE_END.test(ch));
    if (clauses.length > 1) {
      for (const c of clauses) {
        if (estimateSpeech(c, { config: cfg }).seconds <= limit) pieces.push(c);
        else pieces.push(...hardSplit(c, limit, cfg));
      }
    } else {
      pieces.push(...hardSplit(u, limit, cfg));
    }
  }
  // 贪心合并相邻碎段，避免出现「I'm」「Ivy」这种 1 秒碎镜
  const merged = [];
  for (const p of pieces) {
    if (!merged.length) { merged.push(p); continue; }
    const candidate = merged[merged.length - 1] + p;
    if (estimateSpeech(candidate, { config: cfg }).seconds <= limit) merged[merged.length - 1] = candidate;
    else merged.push(p);
  }
  return merged.filter((x) => String(x).trim());
}

// ── 拆镜时的景别轮换：避免连续几镜同景别、同画面 ────────────────────────
const SPLIT_SHOT_TYPES = ['中景', '近景', '特写', '中近景'];
const FIXED_TYPES = /近景|特写|大特写|中近景/;

function variantShotType(base, index) {
  const b = String(base || '').trim();
  // 保留原景别语义：原镜是全景/远景时，后续镜头在中景与近景之间递进
  if (/大远景|远景|全景/.test(b)) return index === 0 ? b : (index === 1 ? '中景' : '近景');
  const pick = SPLIT_SHOT_TYPES[index % SPLIT_SHOT_TYPES.length];
  return pick || b;
}

function cloneForSplit(shot, chunk, index, total) {
  const type = variantShotType(shot.shot_type, index);
  const isFixed = FIXED_TYPES.test(type);
  return {
    ...shot,
    id: `${shot.id || 'shot'}_v${index + 1}`,
    shot_type: type,
    camera_movement: isFixed ? '固定' : String(shot.camera_movement || shot.movement || ''),
    movement: isFixed ? '固定' : (shot.movement || shot.camera_movement || ''),
    _split_part: index + 1,
    _split_total: total,
  };
}

/**
 * 单个镜头按语音时长重排：
 * - 无声音 → 1~3s
 * - 有声音且在 chunkMax 内 → 一段，时长 = max(动作下限, 朗读时长)
 * - 旁白/独白超过 chunkMax → 按语义拆成多镜（每镜各自有时长与时间区间），原文合起来不丢字
 * @returns {Array} 新的镜头数组（可能比原来多）
 */
function retimeShot(shot, config) {
  const cfg = config && config.__resolved ? config : resolveConfig(config || {});
  const voice = shotSpeechSeconds(shot, cfg);
  if (!voice.seconds) {
    return [{ ...shot, duration: silentShotSeconds(shot, cfg), voice_timing: null }];
  }
  const floor = actionFloorSeconds(shot);

  // 单镜承载上限内（≤7s）：整行照抄，只把镜长补到朗读时长，不切文本
  const dialogueItems = voice.items.filter((i) => i.kind === 'dialogue');
  const contItems = voice.items.filter((i) => i.kind !== 'dialogue');
  const dialogueSecondsTotal = dialogueItems.reduce((s, i) => s + i.seconds, 0);
  const contSecondsTotal = contItems.reduce((s, i) => s + i.seconds, 0);
  const total = roundHalf(dialogueSecondsTotal + contSecondsTotal);

  if (total <= cfg.speechChunkMaxSeconds) {
    const seconds = clamp(roundHalf(Math.max(floor, total)), cfg.minShotSeconds, cfg.maxSpeechShotSeconds);
    return [{
      ...shot,
      duration: seconds,
      voice_timing: {
        lang: voice.lang,
        seconds: total,
        emotion_factor: (contItems[0] || dialogueItems[0] || {}).emotionFactor || 1,
        range: { start: 0, end: seconds },
        parts: 1,
        auto: true,
      },
    }];
  }

  // 超长：把「台词 + 旁白 + 声音行」按原始顺序逐段按语义切开，一段一镜。
  // 原文一字不改、不重复，切点只落在句末或逗号、顿号等语义边界上。
  const chunks = [];
  for (const item of voice.items) {
    for (const piece of splitTextForSpeech(item.raw, cfg.speechChunkMaxSeconds, cfg)) {
      chunks.push({ ...item, raw: piece, est: estimateSpeech(piece, { shot, config: cfg }) });
    }
  }
  if (chunks.length <= 1) {
    const seconds = clamp(roundHalf(Math.max(floor, total)), cfg.minShotSeconds, cfg.maxSpeechShotSeconds);
    return [{ ...shot, duration: seconds, voice_timing: { lang: voice.lang, seconds: total, parts: 1, auto: true } }];
  }

  const out = [];
  let cursor = 0;
  chunks.forEach((chunk, index) => {
    const seconds = clamp(roundHalf(Math.max(cfg.minShotSeconds, chunk.est.seconds)), cfg.minShotSeconds, cfg.maxSpeechShotSeconds);
    const base = cloneForSplit(shot, chunk, index, chunks.length);
    // 每个镜头只保留属于自己那一段声音，避免同一句旁白在多镜重复出现
    const voiceFields = {
      dialogue: chunk.kind === 'dialogue' ? chunk.raw : '',
      narration: chunk.kind === 'narration' ? chunk.raw : '',
      voice_lines: chunk.kind === 'voice'
        ? [{
          type: chunk.type || 'voice_over',
          sub_type: chunk.sub_type || '',
          speaker: chunk.speaker || '',
          text: chunk.raw,
          source_marker: '智能拆分',
          shot_number: null,
          seconds,
        }]
        : [],
    };

    out.push({
      ...base,
      dialogue: voiceFields.dialogue,
      narration: voiceFields.narration,
      voice_lines: voiceFields.voice_lines,
      duration: seconds,
      voice_timing: {
        lang: chunk.est.lang || voice.lang,
        seconds,
        emotion_factor: chunk.est.emotionFactor || 1,
        range: { start: roundHalf(cursor), end: roundHalf(cursor + seconds) },
        part: index + 1,
        parts: chunks.length,
        auto: true,
        source_seconds: total,
      },
    });
    cursor += seconds;
  });
  return out;
}

/** 块内镜头总时长 */
function sumShots(shots) {
  return roundHalf((Array.isArray(shots) ? shots : []).reduce((s, x) => s + (Number(x && x.duration) || 0), 0));
}

/**
 * 整集重排：逐镜算时长 → 长旁白拆镜 → 重新切块（4~15s，块内 ≥2 镜）
 * 不改变镜头顺序、不删除镜头、不改台词原文。
 * @param {Array} scenes 分镜块数组（每块含 shots）
 * @returns {{scenes:Array, stats:Object}}
 */
function retimeScenes(scenes, options = {}) {
  const cfg = resolveConfig(options.config || {});
  cfg.__resolved = true;
  const list = Array.isArray(scenes) ? scenes : [];
  const stats = { blocks: 0, shotsBefore: 0, shotsAfter: 0, splitShots: 0, retimed: 0, blocksSplit: 0 };

  // 1. 逐块逐镜重排（保持镜头在所属块内）
  const staged = list.map((block) => {
    const shots = Array.isArray(block && block.shots) ? block.shots : [];
    stats.shotsBefore += shots.length;
    const nextShots = [];
    for (const shot of shots) {
      const before = Number(shot && shot.duration) || 0;
      const after = retimeShot(shot, cfg);
      if (after.length > 1) stats.splitShots += after.length - 1;
      if (after.length === 1 && Math.abs((Number(after[0].duration) || 0) - before) > 0.01) stats.retimed += 1;
      nextShots.push(...after);
    }
    stats.shotsAfter += nextShots.length;
    return { ...block, shots: nextShots, duration: sumShots(nextShots) };
  });

  // 2. 重新切块：超 15s 在镜头边界切开；不足 4s 或单镜块并入相邻块
  const out = [];
  const usedIds = new Set();
  const uniqueId = (base, seq) => {
    let id = seq === 0 ? String(base || `sb_${out.length}`) : `${base || 'sb'}_g${seq + 1}`;
    let n = 1;
    while (usedIds.has(id)) id = `${base || 'sb'}_g${seq + 1}_${n++}`;
    usedIds.add(id);
    return id;
  };
  for (const block of staged) {
    const shots = Array.isArray(block.shots) ? block.shots : [];
    if (!shots.length) { out.push({ ...block, duration: 0 }); continue; }
    let cur = [];
    let curSeconds = 0;
    let groupSeq = 0;
    const pushGroup = () => {
      if (!cur.length) return;
      out.push({
        ...block,
        id: uniqueId(block.id, groupSeq),
        shots: cur,
        duration: roundHalf(curSeconds),
      });
      groupSeq += 1;
      cur = [];
      curSeconds = 0;
    };
    for (const shot of shots) {
      const d = Number(shot.duration) || 0;
      if (cur.length && curSeconds + d > cfg.blockMaxSeconds + 0.001) pushGroup();
      cur.push(shot);
      curSeconds += d;
    }
    pushGroup();
  }

  // 3. 单镜块：平台要求块内至少 2 个镜号。有旁白的单镜块先按语义对半拆开，
  //    拆不动（没有声音/太短）才走下面的并入逻辑，避免为了合规硬塞一个 15s 大镜。
  const expanded = [];
  for (const block of out) {
    const shots = Array.isArray(block.shots) ? block.shots : [];
    if (shots.length !== 1) { expanded.push(block); continue; }
    const shot = shots[0];
    const speech = shotSpeechSeconds(shot, cfg).seconds;
    if (!speech || speech < 2) { expanded.push(block); continue; }
    const tightCfg = { ...cfg, __resolved: true, speechChunkMaxSeconds: Math.max(1.5, Math.ceil((speech / 2) * 2) / 2) };
    const pieces = retimeShot(shot, tightCfg);
    if (pieces.length > 1 && sumShots(pieces) <= cfg.blockMaxSeconds + 0.001) {
      expanded.push({ ...block, shots: pieces, duration: sumShots(pieces) });
    } else {
      expanded.push(block);
    }
  }

  // 4. 块下限：不足 4s 或单镜块的并入相邻块（不丢镜头；实在并不进 15s 才允许略超）
  const fixed = [];
  for (const block of expanded) {
    if (!fixed.length) { fixed.push(block); continue; }
    const prev = fixed[fixed.length - 1];
    const seconds = Number(block.duration) || 0;
    const deficient = seconds < cfg.blockMinSeconds || (block.shots || []).length < cfg.minShotsPerBlock;
    if (!deficient) { fixed.push(block); continue; }
    const merged = sumShots((prev.shots || []).concat(block.shots || []));
    if (merged <= cfg.blockMaxSeconds + 0.001) {
      prev.shots = (prev.shots || []).concat(block.shots || []);
      prev.duration = merged;
    } else if ((prev.shots || []).length === 1) {
      // 上一块也是单镜：两块合并（宁可略超 15s 也不留 1 镜碎块）
      prev.shots = (prev.shots || []).concat(block.shots || []);
      prev.duration = merged;
    } else {
      fixed.push(block);
    }
  }
  // 末块过小：并回上一块（宁可略超 15s 也不留 1 镜碎块）
  if (fixed.length >= 2) {
    const last = fixed[fixed.length - 1];
    const prev = fixed[fixed.length - 2];
    if ((Number(last.duration) || 0) < cfg.blockMinSeconds || (last.shots || []).length < cfg.minShotsPerBlock) {
      prev.shots = (prev.shots || []).concat(last.shots || []);
      prev.duration = sumShots(prev.shots);
      fixed.pop();
    }
  }

  // 5. 统一镜号，并给每个镜头写它在整段旁白里的时间区间（供后续配音/剪辑对齐）
  let n = 0;
  for (const block of fixed) {
    let offset = 0;
    for (const shot of (block.shots || [])) {
      n += 1;
      shot.shot_number = n;
      const d = Number(shot.duration) || 0;
      if (shot.voice_timing && shot.voice_timing.range) {
        shot.voice_timing.block_range = { start: roundHalf(offset), end: roundHalf(offset + d) };
      }
      offset += d;
    }
    block.duration = sumShots(block.shots);
  }
  stats.blocks = fixed.length;
  return { scenes: fixed, stats };
}

// ── 质检：独立重算，不复用已有 duration ────────────────────────────────
const ISSUE_LABELS = {
  SPEECH_OVER_DURATION: '台词/旁白读不完（镜长不足）',
  SHOT_OVER_LIMIT: '单镜时长超出上限',
  DURATION_INVALID: '时长非法或未按 0.5s 对齐',
  BLOCK_OVER_LIMIT: '分镜块超过 15s（视频生成不支持）',
  BLOCK_UNDER_FLOOR: '分镜块不足 4s 或只有 1 个镜号',
  BLOCK_TOTAL_MISMATCH: '块时长与各镜之和不一致',
  VOICE_DUPLICATED: '同一句旁白在多个镜头重复出现',
  TEXT_LOST: '旁白原文不完整（疑似被截断）',
};

/**
 * 时长质检
 * @returns {{ok:boolean, issueCount:number, issues:Array, summary:Object}}
 */
function qcScenes(scenes, options = {}) {
  const cfg = resolveConfig(options.config || {});
  cfg.__resolved = true;
  const issues = [];
  const blocks = Array.isArray(scenes) ? scenes : [];
  let shotTotalSeconds = 0;
  let shotCount = 0;
  const voiceTexts = new Map();

  blocks.forEach((block, bi) => {
    const shots = Array.isArray(block && block.shots) ? block.shots : [];
    const blockSum = sumShots(shots);
    const declared = Number(block && block.duration) || 0;
    if (declared && Math.abs(declared - blockSum) > 0.05) {
      issues.push({ code: 'BLOCK_TOTAL_MISMATCH', block: bi + 1, detail: `块声明 ${declared}s，实为 ${blockSum}s` });
    }
    if (blockSum > cfg.blockMaxSeconds + 0.001) {
      issues.push({ code: 'BLOCK_OVER_LIMIT', block: bi + 1, need: blockSum, duration: cfg.blockMaxSeconds, detail: `块 ${bi + 1} 共 ${blockSum}s，超过 ${cfg.blockMaxSeconds}s，视频模型无法一次生成` });
    }
    if (shots.length && (blockSum < cfg.blockMinSeconds || shots.length < cfg.minShotsPerBlock)) {
      issues.push({ code: 'BLOCK_UNDER_FLOOR', block: bi + 1, need: blockSum, detail: `块 ${bi + 1} 只有 ${shots.length} 镜 / ${blockSum}s，低于 ${cfg.blockMinSeconds}s 或不足 ${cfg.minShotsPerBlock} 镜` });
    }
    shots.forEach((shot) => {
      shotCount += 1;
      const d = Number(shot && shot.duration) || 0;
      shotTotalSeconds += d;
      const need = requiredShotSeconds(shot, cfg);
      if (!Number.isFinite(d) || d <= 0) {
        issues.push({ code: 'DURATION_INVALID', shot: shot && shot.shot_number, detail: '时长为空或非法' });
      } else if (Math.abs(d * 2 - Math.round(d * 2)) > 0.001) {
        issues.push({ code: 'DURATION_INVALID', shot: shot && shot.shot_number, duration: d, detail: '时长未按 0.5s 对齐' });
      } else if (!need.silent && need.speech > d + 0.51) {
        issues.push({
          code: 'SPEECH_OVER_DURATION',
          shot: shot && shot.shot_number,
          block: bi + 1,
          need: need.speech,
          duration: d,
          detail: `语音需 ${need.speech}s，镜长仅 ${d}s（约 ${Math.round((need.speech / Math.max(d, 0.5)) * 100)}% 语速压缩）`,
        });
      } else if (d > cfg.maxSpeechShotSeconds + 0.001) {
        issues.push({ code: 'SHOT_OVER_LIMIT', shot: shot && shot.shot_number, duration: d, detail: `单镜 ${d}s 超过 ${cfg.maxSpeechShotSeconds}s` });
      }
      for (const item of collectVoiceItems(shot)) {
        const key = item.text.replace(/[\s\p{P}]/gu, '');
        if (!key) continue;
        voiceTexts.set(key, (voiceTexts.get(key) || 0) + 1);
      }
    });
  });

  for (const [text, count] of voiceTexts) {
    if (count > 1) {
      issues.push({ code: 'VOICE_DUPLICATED', count, detail: `同一句声音行出现 ${count} 次：${text.slice(0, 24)}…` });
    }
  }

  const summary = {
    shotCount,
    blockCount: blocks.length,
    shotTotalSeconds: roundHalf(shotTotalSeconds),
    issueCount: issues.length,
    errors: issues.length,
  };
  return { ok: issues.length === 0, issueCount: issues.length, issues, summary, labels: ISSUE_LABELS };
}

/** 修复前后对比（给验证脚本/前端用） */
function compareScenes(beforeScenes, afterScenes, options = {}) {
  const pick = (scenes) => {
    const flat = [];
    (Array.isArray(scenes) ? scenes : []).forEach((b) => (Array.isArray(b && b.shots) ? b.shots : []).forEach((s) => flat.push({
      shot_number: s.shot_number,
      duration: Number(s.duration) || 0,
      dialogue: String((s && s.dialogue) || '').slice(0, 60),
      voice: collectVoiceItems(s).map((i) => i.text).join(' ').slice(0, 80),
    })));
    return flat;
  };
  const b = pick(beforeScenes);
  const a = pick(afterScenes);
  return {
    before: { shots: b, total: roundHalf(b.reduce((s, x) => s + x.duration, 0)) },
    after: { shots: a, total: roundHalf(a.reduce((s, x) => s + x.duration, 0)) },
    qcBefore: qcScenes(beforeScenes, options),
    qcAfter: qcScenes(afterScenes, options),
  };
}

module.exports = {
  RATES,
  DEFAULTS,
  ISSUE_LABELS,
  resolveConfig,
  spokenBody,
  countUnits,
  detectLanguage,
  languageLabel,
  estimateSpeech,
  estimateSeconds,
  collectVoiceItems,
  shotSpeechSeconds,
  actionFloorSeconds,
  requiredShotSeconds,
  splitTextForSpeech,
  retimeShot,
  retimeScenes,
  qcScenes,
  compareScenes,
  sumShots,
  roundHalf,
};
