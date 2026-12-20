'use strict';
/**
 * 声音行（voice line）识别与保留服务
 *
 * 术语（voice-lines-2.0.0）：
 * - dialogue 对白：角色在场景里说出口、场景里的人能听到，且人在画面内。
 * - voice_over 画外音（V.O. / VO）：声音不属于画面中的物理空间，观众能听到、场景里的角色听不到。
 *   子类型 sub_type：inner_monologue 内心独白 / narration 叙述旁白 / remote_voice 电话广播录音等远端声音 /
 *   flashback_voice 回忆闪回梦境中的声音 / unclear 无法判断。
 * - off_screen 画外说话（O.S. / O.C.）：说话人在场景里但不在镜头内，场景里的人能听到。
 * - 中文剧本里的「OS」常被用来表示画外音/内心独白，与英文 O.S. 含义不同：中文语境下无法确定时标 unclear 并保留。
 *
 * 设计要点：
 * 1. 规则是「模式 + 示例」的数据，不针对任何具体剧本、台词或人名；
 * 2. 规则带版本号，可被 /opt/northaigc/config/voice-line-rules.json 覆盖扩展（新增语言/写法不用改代码）；
 * 3. 识别结果保留 source_marker（识别依据）与原文位置，便于核对与排查；
 * 4. 文本一律保持原文语言、原样保存，不做翻译、改写、总结；
 * 5. 默认不丢：无法区分时标 unclear，并按画外音保留；旧数据（inner_monologue / narration 平级类型）兼容读取。
 */

const fs = require('fs');
const elements = require('./scriptElementService');

const RULES_VERSION = 'voice-lines-2.1.0';
const RULES_PATH = process.env.NA_VOICE_RULES || '/opt/northaigc/config/voice-line-rules.json';

const VOICE_TYPES = ['dialogue', 'voice_over', 'off_screen'];
const VOICE_SUBTYPES = ['inner_monologue', 'narration', 'remote_voice', 'flashback_voice', 'unclear'];

/** 类型展示名（前端/提示词共用） */
const TYPE_LABELS = {
  dialogue: '对白',
  voice_over: '画外音（V.O.）',
  off_screen: '画外说话（O.S.）',
};
const SUBTYPE_LABELS = {
  inner_monologue: '内心独白',
  narration: '旁白',
  remote_voice: '远端声音',
  flashback_voice: '回忆/闪回声',
  unclear: '未确定（按画外音保留）',
};

/** 术语表：写入配置库与文档，带版本号，便于全站统一口径 */
const GLOSSARY = {
  version: RULES_VERSION,
  VO: 'Voice Over 画外音：声音不属于画面物理空间，观众听到、场景里的角色听不到；包含内心独白、叙述旁白、电话/广播/录音等远端声音、回忆闪回梦境中的声音。',
  OS_EN: 'O.S. / O.C.（英文剧本）：说话人在场景里但不在镜头内，场景里的人能听到；不等于内心独白，也不等于 V.O.。',
  OS_ZH: '中文剧本的 OS：常用来表示画外音/内心独白，与英文 O.S. 含义不同；依据文本语言、项目设置、上下文（有无其他角色回应）判定，无法确定时标 unclear 并保留。',
  types: VOICE_TYPES,
  sub_types: VOICE_SUBTYPES,
};

/** 规则数据（可被外部配置扩展） */
const DEFAULT_RULES = {
  version: RULES_VERSION,
  glossary: GLOSSARY,
  // 剧本行/括号标记：「模式 + 目标类型」，顺序即优先级。
  scriptMeta: [
    { type: 'voice_over', sub_type: 'flashback_voice', marker: '回忆/闪回', pattern: '回忆|闪回|梦境|梦中的声音|画外回忆|flashback|memory|dream|echo', flags: 'i' },
    { type: 'voice_over', sub_type: 'remote_voice', marker: '远端声音', pattern: '电话|听筒|手机里|广播|电台|录音|对讲|无线电|视频通话|免提|phone|telephone|radio|recording|intercom|voicemail|speakerphone', flags: 'i' },
    { type: 'voice_over', sub_type: 'inner_monologue', marker: '内心独白', pattern: '内心独白|内心|心声|心里话|心理活动|脑海中|暗道|心想|暗自|默默(?:地想|想)|自言自语|monologue|inner[\\s-]?(?:voice|thought)|thinking|thought|muse|心の声|モノローグ|独白|속마음|독백|혼잣말', flags: 'i' },
    { type: 'voice_over', sub_type: 'narration', marker: '旁白', pattern: '旁白|解说|叙述|画外解说|narration|narrator|ナレーション|내레이션', flags: 'i' },
    { type: 'off_screen', sub_type: '', marker: '画外说话（O.S.）', pattern: '画外说话|画外人声|场外|off[\\s-]?screen', flags: 'i' },
    // 「画外音」本身是 V.O. 的中文写法（模型常直接写「画外音」而不带 V.O.），子类型按文本再判
    { type: 'voice_over', sub_type: '', marker: '画外音', pattern: '画外音|画外旁白|voice[\\s-]?over', flags: 'i' },
  ],
  // V.O. / O.S. 的变体写法（容忍大小写、空格、点号、斜杠、全半角）
  cuePatterns: [
    { type: 'voice_over', sub_type: '', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30}(?:\\s*\\([^)]*\\))?)\\s*\\(([^)]*\\bV\\s*[.\\/／]?\\s*O\\.?\\b[^)]*)\\)\\s*$", flags: 'i', marker: 'V.O.' },
    { type: 'voice_over', sub_type: '', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30}(?:\\s*\\([^)]*\\))?)\\s*\\(([^)]*voice[\\s-]?over[^)]*)\\)\\s*$", flags: 'i', marker: 'voice over' },
    { type: 'off_screen', sub_type: '', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30}(?:\\s*\\([^)]*\\))?)\\s*\\(([^)]*\\bO\\s*[.\\/／]\\s*[SC]\\.?\\b[^)]*)\\)\\s*$", flags: 'i', marker: 'O.S.' },
    { type: 'voice_over', sub_type: 'inner_monologue', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30})\\s*\\(\\s*(THINKING|INTERNAL|INNER VOICE|THOUGHT)\\s*\\)\\s*$", flags: 'i', marker: '(thinking)' },
    { type: 'voice_over', sub_type: 'inner_monologue', pattern: '^\\s*([^\\s（(]{1,16}?)\\s*[（(]\\s*(内心独白|心声|心想|暗道|心の声|モノローグ|속마음)\\s*[）)]\\s*$', flags: '', marker: '（内心独白）' },
    { type: 'voice_over', sub_type: 'narration', pattern: '^\\s*(NARRATOR|NARRATION|旁白|解说)\\s*$', flags: 'i', marker: '旁白' },
    // 好莱坞剧本常见：角色名单独一行（全大写），下一行起是台词；(CONT'D) 表示台词续写。
    { type: 'dialogue', sub_type: '', pattern: "^\\s*([A-Z][A-Z'.-]{1,20}(?:\\s+[A-Z][A-Z'.-]{1,20}){0,3})\\s*(\\(\\s*CONT'?D\\s*\\))?\\s*$", flags: '', marker: '剧本角色提示' },
  ],
  // 行内声音标记：旁白：xxx / 画外音(V.O.)：xxx / INNER: xxx
  inlineMarkers: [
    { type: 'voice_over', sub_type: 'narration', pattern: '^\\s*(?:旁白|解说|画外解说|NARRATION|NARRATOR)\\s*[：:]\\s*(.+)$', flags: 'i', marker: '旁白：' },
    { type: 'voice_over', sub_type: 'inner_monologue', pattern: '^\\s*(?:内心独白|心声|INNER(?: VOICE)?|THOUGHT)\\s*[：:]\\s*(.+)$', flags: 'i', marker: '内心独白：' },
    { type: 'voice_over', sub_type: '', pattern: '^\\s*(?:画外音|VO|V\\.?O\\.?|VOICE[\\s-]?OVER)\\s*[：:]\\s*(.+)$', flags: 'i', marker: '画外音：' },
    { type: 'voice_over', sub_type: '', pattern: '^\\s*(?:OS)\\s*[：:]\\s*(.+)$', flags: 'i', marker: 'OS：' },
  ],
  // 斜体 / 星号 / 下划线包裹的思想（小说写法）：整行强调 + 行内强调两种
  emphasisThought: {
    patterns: [
      { pattern: '(?:^|[\\n\\r])[ \\t]*(?:\\*{1,2}|_{1,2})([^*_\\n]{2,300})(?:\\*{1,2}|_{1,2})[ \\t]*(?=[\\n\\r]|$)', flags: 'g', marker: '斜体/星号（整行）' },
      { pattern: '(?<![*\\w])\\*([^*\\n]{2,300})\\*(?![*\\w])', flags: 'g', marker: '斜体/星号（行内）' },
    ],
  },
  // 英文思想动词（he thought / she wondered / told herself …）
  thoughtVerbsEn: {
    pattern: "\\b(he|she|i|they|[A-Z][a-z]{1,20})\\s+(thought|wondered|mused|reflected|realized|remembered|recalled|told (?:himself|herself|themselves)|said to (?:himself|herself|themselves)|asked (?:himself|herself))\\b",
    flags: 'gi',
    marker: 'thought 动词',
  },
  // 中文/日韩思想动词（心想 / 暗道 / 脑海里 …）
  thoughtVerbsZh: {
    pattern: '(心想|心中想|心里想|心里[^。！？\\n]{0,6}想|暗想|暗道|暗自想|默默想|脑海里|脑子里|心里嘀咕|自言自语道?|心の声|モノローグ|속마음)',
    flags: 'g',
    marker: '心理动词',
  },
  // 自由间接引语（保守）：只标候选，交由模型/用户确认，绝不丢弃
  freeIndirect: {
    pattern: '^\\s*(?:他|她|我|They|He|She|I)\\s*(?:只)?(?:觉得|感到|意识到|明白|知道|记得|想起)\\b',
    flags: 'gm',
    marker: '自由间接引语候选',
  },
};

let _rulesCache = null;

/** 合并默认规则与外部配置文件（外部文件可覆盖/追加，用于扩展语言与写法） */
function loadRules() {
  if (_rulesCache) return _rulesCache;
  const rules = JSON.parse(JSON.stringify(DEFAULT_RULES));
  try {
    if (fs.existsSync(RULES_PATH)) {
      const ext = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));
      if (ext && typeof ext === 'object') {
        if (ext.version) rules.version = String(ext.version);
        for (const key of Object.keys(ext)) {
          if (key === 'version') continue;
          if (Array.isArray(ext[key]) && Array.isArray(rules[key])) rules[key] = rules[key].concat(ext[key]);
          else if (key === 'glossary' && ext.glossary && typeof ext.glossary === 'object') rules.glossary = { ...rules.glossary, ...ext.glossary };
          else rules[key] = ext[key];
        }
      }
    }
  } catch (e) {
    rules.load_error = String(e.message || e);
  }
  _rulesCache = rules;
  return rules;
}

function rulesVersion() {
  return loadRules().version || RULES_VERSION;
}

function compact(s) {
  return String(s == null ? '' : s).replace(/[\s\u3000]+/g, ' ').trim();
}

function hasCjk(text) {
  return /[\u3040-\u30ff\u4e00-\u9fa5\uac00-\ud7af]/.test(String(text || ''));
}

/** 把标记文本里的 V.O./VO/V/O/O.S./O.C./voice over 统一成可判定的 token */
function normalizeMarkerToken(text) {
  let s = String(text || '').toUpperCase();
  s = s.replace(/[．。]/g, '.');
  s = s.replace(/\bV\s*[.\/／]\s*O\.?(?![A-Z])/g, 'VO');
  s = s.replace(/\bV\s+O(?![A-Z])/g, 'VO');
  s = s.replace(/\bO\s*[.\/／]\s*S\.?(?![A-Z])/g, 'OS');
  s = s.replace(/\bO\s*[.\/／]\s*C\.?(?![A-Z])/g, 'OC');
  s = s.replace(/VOICE[\s\-_/]*OVER/g, 'VO');
  return s;
}

/** 从括号标记/来源标记里判定类型与子类型
 * @param {string} meta 括号里的标记文本
 * @param {string} contextText 台词/上下文（用于判断中文语境的 OS 与第一人称）
 */
function detectTypeFromMeta(meta, contextText) {
  const raw = String(meta || '');
  if (!raw) return { type: '', sub_type: '', marker: '' };
  const tokenized = normalizeMarkerToken(raw);
  const rules = loadRules();
  const context = String(contextText || '');

  // 1) 明确的中文/英文语义标记（回忆、远端、内心、旁白、画外说话）
  for (const item of rules.scriptMeta || []) {
    let re;
    try { re = new RegExp(item.pattern, item.flags || 'i'); } catch (e) { continue; }
    const m = raw.match(re);
    if (m) return { type: item.type, sub_type: item.sub_type || '', marker: m[0] };
  }

  // 2) 只有 V.O./VO 标记：按文本语言与第一人称推断子类型，判不出标 unclear
  if (/\bVO\b/.test(tokenized)) {
    const sub = inferSubTypeFromText(`${raw} ${context}`);
    return { type: 'voice_over', sub_type: sub, marker: 'V.O.' };
  }
  // 3) O.S./O.C.：英文语境是画外说话；中文语境常被当作画外音/内心独白，标 unclear 保留
  if (/\bOS\b|\bOC\b/.test(tokenized)) {
    if (hasCjk(`${raw} ${context}`)) return { type: 'voice_over', sub_type: 'unclear', marker: 'OS（中文语境）' };
    return { type: 'off_screen', sub_type: '', marker: 'O.S.' };
  }
  return { type: '', sub_type: '', marker: '' };
}

/** 只凭文本无法区分时：第一人称/心理动词 → 内心独白；否则 unclear（默认按画外音保留） */
function inferSubTypeFromText(text) {
  const s = String(text || '');
  if (/(内心独白|心声|心想|暗道|thought|thinking|monologue|inner)/i.test(s)) return 'inner_monologue';
  if (/(旁白|解说|narration|narrator)/i.test(s)) return 'narration';
  if (/\b(I|my|me|we|our)\b/.test(s) || /(我|俺|咱)/.test(s)) return 'inner_monologue';
  return 'unclear';
}

/** Markdown 粗体内容是否像「想法/独白」（而不是角色名、小标题） */
function looksLikeThought(text) {
  const s = String(text || '');
  if (!s) return false;
  if (/(内心|心声|心想|暗道|脑海里|独白|thought|thinking|wonder|imagine|monologue|realize|remember)/i.test(s)) return true;
  return /(^|[^\w])(I|my|me|we|our)([^\w]|$)/.test(s) || /(我|俺|咱)/.test(s);
}

/** 内容是否为有效声音行文本（供上游兜底/前端复用） */
function isValidVoiceContent(text, opts = {}) {
  return elements.validateVoiceContent(text, opts);
}

/** 类型/子类型 → 可回写的标记文本 */
function markerForType(type, subType) {
  if (!type || type === 'dialogue') return '';
  if (type === 'off_screen') return '画外说话（O.S.）';
  if (subType === 'inner_monologue') return '内心独白（V.O.）';
  if (subType === 'narration') return '旁白（V.O.）';
  if (subType === 'remote_voice') return '画外音·远端（V.O.）';
  if (subType === 'flashback_voice') return '画外音·回忆（V.O.）';
  return '画外音（V.O.，含义不确定）';
}

/** 推断说话人：中文「心想/暗道」取句首人名；英文 thought 动词取主语 */
function guessSpeaker(text, matchedVerb) {
  const s = String(text || '');
  const zh = s.match(/^([\u4e00-\u9fa5A-Za-z·]{1,12})(?:心里|心中|暗|默默|脑海|心里想|心想|暗道)/);
  if (zh && !/^(他|她|我|他们|她们|我们|你)$/.test(zh[1])) return zh[1];
  const en = s.match(/^([A-Z][A-Za-z.'-]{1,24}(?:\s+[A-Z][A-Za-z.'-]{1,24})?)\s+(?:thought|wondered|mused|reflected|realized|remembered|recalled|told|said|asked)\b/);
  if (en && !/^(he|she|they|i)$/i.test(en[1])) return en[1];
  return '';
}

/** 句子切分（中英混排，尽量不破坏原文） */
function splitSentences(text) {
  return String(text || '').split(/(?<=[。！？!?；;])\s*|\n+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * 从任意文本（小说原文 / 剧本 / 混合格式）识别声音行
 * @returns {{version, count, byType, bySubType, items:Array}}
 */
function detectVoiceLines(text, opts = {}) {
  const rules = loadRules();
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const items = [];
  const seen = new Set();
  const push = (item) => {
    const body = compact(item.text);
    if (!body || body.length < 1) return;
    // 内容校验：不能是标签本身、不能为空、不能只由标记/括号组成、不能是结构标记或画面文字。
    const check = elements.validateVoiceContent(body, { speaker: item.speaker, cueLine: item.cue_line || '' });
    if (!check.ok) return;
    const key = `${item.type}|${item.sub_type || ''}|${item.speaker || ''}|${body}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      type: item.type || 'voice_over',
      sub_type: String(item.sub_type || ''),
      speaker: String(item.speaker || '').trim(),
      text: check.text,
      source_marker: String(item.source_marker || markerForType(item.type, item.sub_type)),
      line_no: item.line_no || 0,
      source_excerpt: compact(item.source_excerpt || item.text).slice(0, 120),
    });
  };

  const lines = src.split('\n');
  const cueRes = (rules.cuePatterns || []).map((r) => {
    try { return { ...r, re: new RegExp(r.pattern, r.flags || '') }; } catch (e) { return null; }
  }).filter(Boolean);
  const inlineRes = (rules.inlineMarkers || []).map((r) => {
    try { return { ...r, re: new RegExp(r.pattern, r.flags || 'i') }; } catch (e) { return null; }
  }).filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    // 先做元素分类：结构标记（闪回/闪出/切至/淡入淡出/蒙太奇…）、画面文字/字幕/标题卡、
    // 音效、集头场次头都是独立元素，永远不生成声音行。
    const el = elements.classifyLine(line);
    if (el.kind === 'structural' || el.kind === 'screen_text' || el.kind === 'sfx'
      || el.kind === 'episode_head' || el.kind === 'scene_head' || el.kind === 'blank'
      || el.kind === 'hr') continue;

    // 「角色名（标记）：内容」写法（同一行带内容）
    if (el.kind === 'dialogue' && el.dialogue) {
      const cls = detectTypeFromMeta(el.dialogue.meta, el.dialogue.text);
      if (!cls.type) continue;
      const v = elements.validateVoiceContent(el.dialogue.text, { cueLine: line, speaker: el.dialogue.speaker });
      if (!v.ok) continue;
      const sub = cls.sub_type || (cls.type === 'voice_over' ? inferSubTypeFromText(v.text) : '');
      push({ type: cls.type, sub_type: sub, speaker: el.dialogue.speaker, text: v.text, source_marker: cls.marker, line_no: i + 1 });
      continue;
    }

    // 独立提示行：NAME (V.O.) / 艾薇（VO）——内容在下一行起，直到空行/下一个提示行/场景标题/结构标记。
    if (el.kind === 'cue') {
      let cueType = null;
      for (const cue of cueRes) {
        const m = line.match(cue.re);
        if (m) {
          if (cue.type === 'dialogue') break;
          const subCue = cue.sub_type || '';
          cueType = {
            type: cue.type, sub_type: subCue,
            speaker: (el.cue.speaker || m[1] || '').trim(),
            marker: cue.marker || markerForType(cue.type, subCue),
          };
          break;
        }
      }
      if (!cueType) {
        const cls = detectTypeFromMeta(el.cue.meta, '');
        if (cls.type && cls.type !== 'dialogue') {
          cueType = { type: cls.type, sub_type: cls.sub_type, speaker: el.cue.speaker, marker: cls.marker };
        }
      }
      if (!cueType) continue; // 普通角色提示行（对白），不是声音行

      const pair = elements.collectCueContent(lines, i, '');
      const v = elements.validateVoiceContent(pair.content, { cueLine: line, speaker: cueType.speaker });
      if (!v.ok) continue; // 内容无效：交给剧本解析标「识别异常」，不在这里编造
      const sub = cueType.sub_type || (cueType.type === 'voice_over' ? inferSubTypeFromText(v.text) : '');
      push({ type: cueType.type, sub_type: sub, speaker: cueType.speaker, text: v.text, source_marker: cueType.marker, line_no: pair.endIndex + 1 });
      continue;
    }

    let hit = false;
    for (const inl of inlineRes) {
      const m = line.match(inl.re);
      if (!m) continue;
      hit = true;
      const body = String(m[1] || '').trim().replace(/^["“「『']|["”」』']$/g, '').trim();
      const sub = inl.sub_type || (inl.type === 'voice_over' ? inferSubTypeFromText(body) : '');
      push({ type: inl.type, sub_type: sub, speaker: '', text: body, source_marker: inl.marker || markerForType(inl.type, sub), line_no: i + 1 });
      break;
    }
    if (hit) continue;

    // 「角色名（标记）："台词"」——沿用剧本格式
    const mScript = line.match(/^([^：:]{1,32}?)\s*[（(]([^）)]{0,120})[）)]\s*[：:]\s*["“「『'](.+?)["”」』']\s*$/);
    if (mScript) {
      const cls = detectTypeFromMeta(mScript[2], mScript[3]);
      if (cls.type) {
        // 括号里只有 V.O. 时，用台词文本再判一次子类型
        const sub = cls.sub_type || (cls.type === 'voice_over' ? inferSubTypeFromText(mScript[3]) : '');
        push({ type: cls.type, sub_type: sub, speaker: mScript[1].trim(), text: mScript[3], source_marker: cls.marker, line_no: i + 1 });
      }
      continue;
    }
  }

  // 斜体 / 星号包裹的思想（整行与行内两种写法）
  const emph = rules.emphasisThought || {};
  const emphPatterns = Array.isArray(emph.patterns) ? emph.patterns : (emph.pattern ? [emph] : []);
  for (const ep of emphPatterns) {
    if (!ep.pattern) continue;
    try {
      const re = new RegExp(ep.pattern, ep.flags || 'gm');
      let m;
      while ((m = re.exec(src)) !== null) {
        const body = String(m[1] || m[2] || '').trim();
        if (compact(body).length < 2) continue;
        // 标签型内容（角色提示行、结构标记、画面文字、场景/集标题、人物表等）不是内心独白。
        if (elements.isNonVoiceLabel(body)) continue;
        // Markdown 粗体 **…** 在剧本里常用于角色名/小标题，只有像「想法」时才当独白。
        const bold = /^\s*\*\*/.test(m[0] || '');
        if (bold && !looksLikeThought(body)) continue;
        push({ type: 'voice_over', sub_type: 'inner_monologue', speaker: guessSpeaker(body), text: body, source_marker: ep.marker || '斜体/星号' });
      }
    } catch (e) { /* 忽略非法规则 */ }
  }

  // 英文/中文思想动词：定位所在句子，整句作为内心独白
  const scanThought = (cfg, subType) => {
    if (!cfg || !cfg.pattern) return;
    let re;
    try { re = new RegExp(cfg.pattern, cfg.flags || 'g'); } catch (e) { return; }
    let m;
    while ((m = re.exec(src)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      let s = start;
      while (s > 0) {
        const prev = src[s - 1];
        if (/[。！？!?；;\n]/.test(prev)) break;
        if (prev === '.' && /\s/.test(src[s] || '')) break;
        s -= 1;
      }
      let e = end;
      while (e < src.length) {
        const ch = src[e];
        if (/[。！？!?；;\n]/.test(ch)) { e += 1; break; }
        if (ch === '.' && /^$|\s/.test(src[e + 1] || '')) { e += 1; break; }
        e += 1;
      }
      const sentence = src.slice(s, e).trim();
      if (!sentence || sentence.length > 300) continue;
      if (/["“「『]/.test(sentence)) continue;
      if (elements.isNonVoiceLabel(sentence)) continue;
      const lineNo = src.slice(0, start).split('\n').length;
      push({ type: 'voice_over', sub_type: subType, speaker: guessSpeaker(sentence), text: sentence, source_marker: cfg.marker || '心理动词', line_no: lineNo });
    }
  };
  scanThought(rules.thoughtVerbsEn, 'inner_monologue');
  scanThought(rules.thoughtVerbsZh, 'inner_monologue');
  scanThought(rules.freeIndirect, 'unclear');

  // 同一段被多条规则命中（例如整段提示行 + 段落内 thought 动词）时，只保留更长的那条，避免重复。
  const deduped = items.filter((it) => {
    const t = compact(it.text);
    return !items.some((other) => other !== it && compact(other.text).length > t.length && compact(other.text).includes(t));
  });
  items.length = 0;
  items.push(...deduped);

  const byType = {};
  const bySubType = {};
  for (const it of items) {
    byType[it.type] = (byType[it.type] || 0) + 1;
    if (it.type === 'voice_over') bySubType[it.sub_type || 'unclear'] = (bySubType[it.sub_type || 'unclear'] || 0) + 1;
  }
  return { version: rules.version || RULES_VERSION, count: items.length, byType, bySubType, items };
}

/** 判定单行剧本行的声音行类型（供 scriptContract 复用） */
function classifyMeta(meta) {
  return detectTypeFromMeta(meta);
}

/** 单行判定：形如 角色名（…）："台词" 或独立提示行 */
function classifyScriptLine(line) {
  const s = String(line || '').trim();
  if (!s) return null;
  const rules = loadRules();
  for (const cue of rules.cuePatterns || []) {
    let re;
    try { re = new RegExp(cue.pattern, cue.flags || ''); } catch (e) { continue; }
    const m = s.match(re);
    if (m) {
      return {
        kind: 'cue', type: cue.type, sub_type: cue.sub_type || '',
        speaker: (m[1] || '').trim(), marker: cue.marker || markerForType(cue.type, cue.sub_type),
      };
    }
  }
  const m = s.match(/^([^：:]{1,32}?)\s*[（(]([^）)]{0,120})[）)]\s*[：:]\s*["“「『'](.+?)["”」』']\s*$/);
  if (!m) return null;
  const cls = detectTypeFromMeta(m[2], m[3]);
  if (!cls.type) return { kind: 'line', type: '', sub_type: '', speaker: m[1].trim(), text: m[3], marker: '' };
  const sub = cls.sub_type || (cls.type === 'voice_over' ? inferSubTypeFromText(m[3]) : '');
  return { kind: 'line', type: cls.type, sub_type: sub, speaker: m[1].trim(), text: m[3], marker: cls.marker };
}

/** 估算朗读时长（秒）：英文约 2~3 词/秒，中日韩约 3~4 字/秒 */
function estimateSeconds(text) {
  const s = String(text || '');
  if (!s.trim()) return 0;
  const cjk = (s.match(/[\u3040-\u30ff\u4e00-\u9fa5\uac00-\ud7af]/g) || []).length;
  const words = (s.replace(/[\u3040-\u30ff\u4e00-\u9fa5\uac00-\ud7af]/g, ' ').match(/[A-Za-z0-9']+/g) || []).length;
  const sec = cjk / 3.5 + words / 2.5;
  return Math.max(0.5, Math.round(sec * 2) / 2);
}

/** 规范化声音行数组（模型/前端/旧数据都走这里），保持文本原样 */
function normalizeVoiceLines(list) {
  let arr = list;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch (e) { arr = []; }
  }
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const raw of arr) {
    if (!raw) continue;
    const text = String(raw.text != null ? raw.text : (raw.content || '')).trim();
    if (!text) continue;
    let type = String(raw.type || raw.voice_type || '').toLowerCase();
    let sub = String(raw.sub_type || raw.subType || raw.voice_sub_type || '').toLowerCase();
    // 旧数据兼容：inner_monologue / narration 曾是平级类型，读成 voice_over 的子类型
    if (type === 'inner_monologue') { type = 'voice_over'; sub = sub || 'inner_monologue'; }
    else if (type === 'narration') { type = 'voice_over'; sub = sub || 'narration'; }
    else if (type === 'unclear') { type = 'voice_over'; sub = sub || 'unclear'; }
    if (!VOICE_TYPES.includes(type)) {
      const cls = detectTypeFromMeta(`${type} ${raw.source_marker || ''} ${sub}`);
      type = cls.type || 'voice_over';
      sub = sub || cls.sub_type || '';
    }
    if (type === 'voice_over' && !VOICE_SUBTYPES.includes(sub)) sub = 'unclear';
    if (type !== 'voice_over') sub = '';
    out.push({
      type,
      sub_type: sub,
      speaker: String(raw.speaker || '').trim(),
      text,
      source_marker: String(raw.source_marker || markerForType(type, sub)),
      shot_number: raw.shot_number != null ? raw.shot_number : null,
      seconds: Number(raw.seconds || 0) || estimateSeconds(text),
    });
  }
  return out;
}

/** 声音行在视频提示词里的写法：明确画外音/画外说话，避免驱动口型 */
function voiceLinePromptText(vl) {
  const t = String(vl && vl.text || '').trim();
  if (!t) return '';
  const type = String(vl.type || 'voice_over').toLowerCase();
  const sub = String(vl.sub_type || '').toLowerCase();
  const who = String(vl.speaker || '').trim();
  if (type === 'dialogue') return `台词：${who ? who + '：' : ''}"${t}"`;
  if (type === 'off_screen') return `${who ? who + '的' : ''}画外说话（O.S.，人在场景内但不在画面里，画面内人物嘴不动、可听见）："${t}"`;
  if (sub === 'inner_monologue') return `${who ? who + '的' : ''}内心独白（画外音 V.O.，角色不出声、嘴不动，只给表情与环境）："${t}"`;
  if (sub === 'narration') return '旁白（画外音 V.O.，叙述者不出镜、画面内人物嘴不动）：' + `"${t}"`;
  if (sub === 'remote_voice') return `${who ? who + '的' : ''}画外音·远端声音（V.O.，来自电话/广播/录音，不在画面空间内，画面内人物嘴不动）："${t}"`;
  if (sub === 'flashback_voice') return `${who ? who + '的' : ''}画外音·回忆声（V.O.，回忆/闪回/梦境中的声音，不属于当前画面空间，人物嘴不动）："${t}"`;
  return `${who ? who + '的' : ''}画外音（V.O.，不属于画面空间，角色听不到，嘴不动）："${t}"`;
}

/**
 * 覆盖度自检：原文里识别到的声音行，是否都在结果里保留
 * @param {string} sourceText 原文
 * @param {Array<string>|string} preserved 结果侧的全部声音文本（或整段结果文本）
 */
function coverageReport(sourceText, preserved) {
  const src = detectVoiceLines(sourceText);
  const hay = Array.isArray(preserved) ? preserved.join('\n') : String(preserved || '');
  const norm = (s) => compact(s).replace(/[，。！？；：、,.!?;:"“”「」『』'’\s]/g, '');
  const hayNorm = norm(hay);
  // 段落级匹配：整段命中算保留；否则按句子统计覆盖比例（模型常把一段独白拆成多条旁白）。
  const sentenceUnits = (text) => String(text || '')
    .split(/(?<=[。！？!?；;])|(?<=\.)\s+|\n+/)
    .map((s) => norm(s)).filter((s) => s.length >= 4);
  const clauseUnits = (text) => String(text || '')
    .split(/(?<=[。！？!?；;，,])|(?<=\.)\s+|\n+/)
    .map((s) => norm(s)).filter((s) => s.length >= 6);
  const missing = [];
  for (const it of src.items) {
    const t = norm(it.text);
    if (!t) continue;
    if (hayNorm.includes(t)) continue;
    const units = sentenceUnits(it.text);
    if (units.length) {
      const hit = units.filter((u) => hayNorm.includes(u)).length;
      if (hit / units.length >= 0.5) continue;
    }
    const clauses = clauseUnits(it.text);
    if (clauses.length) {
      const hit = clauses.filter((u) => hayNorm.includes(u)).length;
      if (hit / clauses.length >= 0.6) continue;
    }
    missing.push(it);
  }
  const kept = src.count - missing.length;
  return {
    version: src.version,
    expected: src.count,
    kept: Math.max(0, kept),
    missing,
    recall: src.count ? Number((Math.max(0, kept) / src.count).toFixed(4)) : 1,
  };
}

module.exports = {
  RULES_VERSION,
  RULES_PATH,
  VOICE_TYPES,
  VOICE_SUBTYPES,
  TYPE_LABELS,
  SUBTYPE_LABELS,
  GLOSSARY,
  loadRules,
  rulesVersion,
  detectVoiceLines,
  classifyMeta,
  classifyScriptLine,
  inferSubTypeFromText,
  isValidVoiceContent,
  looksLikeThought,
  estimateSeconds,
  normalizeVoiceLines,
  voiceLinePromptText,
  coverageReport,
  markerForType,
};
