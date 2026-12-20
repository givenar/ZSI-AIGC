'use strict';
/**
 * 声音行（voice line）识别与保留服务
 *
 * 目标：把「对白 / 内心独白 / 旁白（画外音） / 画外说话 / 叙述」当作同一类数据的不同类型来处理，
 * 任何语言、任何剧本/小说写法都不得把内心独白静默丢弃。
 *
 * 设计要点：
 * 1. 规则是「模式 + 示例」的数据，不针对任何具体剧本、台词或人名；
 * 2. 规则带版本号，可被 /opt/northaigc/config/voice-line-rules.json 覆盖扩展（新增语言/写法不用改代码）；
 * 3. 识别结果保留 source_marker（识别依据）与原文位置，便于核对与排查；
 * 4. 文本一律保持原文语言、原样保存，不做翻译、改写、总结；
 * 5. 默认不丢：无法区分时标 unclear，并按内心独白保留。
 */

const fs = require('fs');

const RULES_VERSION = 'voice-lines-1.0.0';
const RULES_PATH = process.env.NA_VOICE_RULES || '/opt/northaigc/config/voice-line-rules.json';

const VOICE_TYPES = ['dialogue', 'inner_monologue', 'voice_over', 'off_screen', 'narration', 'unclear'];

/** 类型标记（放在台词括号/行首标记里时用于判定声音行类型）
 * 顺序即优先级：画外说话要排在画外音前面，否则「画外说话」会被「画外音」先吃掉。
 */
const TYPE_MARKERS = [
  { type: 'inner_monologue', re: /内心独白|内心|心声|心里话|心理活动|脑海中|暗道|心想|暗自|默默(?:地想|想)|自言自语|monologue|inner[\s-]?(?:voice|thought)|thinking|thought|muse|心の声|モノローグ|独白|속마음|독백|혼잣말/i },
  { type: 'narration', re: /旁白|解说|叙述|画外解说|narration|narrator|ナレーション|내레이션/i },
  { type: 'off_screen', re: /画外说话|画外人声|场外|off[\s-]?screen|\bOS\b|\bO\.?S\.?\b|\bO\.?C\.?\b/i },
  { type: 'voice_over', re: /画外音|voice[\s-]?over|voiceover|\bVO\b|\bV\.?O\.?\b/i },
];

/** 声音行类型的中文展示名 */
const TYPE_LABELS = {
  dialogue: '对白',
  inner_monologue: '内心独白',
  voice_over: '画外音',
  off_screen: '画外说话',
  narration: '旁白',
  unclear: '未确定（按内心独白处理）',
};

const DEFAULT_RULES = {
  version: RULES_VERSION,
  // 剧本行：说话人（括号标记）："台词" —— 括号里出现标记词即判定为该类声音行
  scriptMeta: TYPE_MARKERS.map((m) => ({ type: m.type, pattern: m.re.source, flags: m.re.flags })),
  // 独立提示行：NAME (V.O.) / NAME (O.S.) / NAME (thinking) —— 下一行是台词
  cuePatterns: [
    { type: 'voice_over', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30})\\s*\\(\\s*(V\\.?O\\.?|VOICE ?OVER|NARRATOR)\\s*\\)\\s*$", flags: 'i', marker: 'V.O.' },
    { type: 'off_screen', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30})\\s*\\(\\s*(O\\.?S\\.?|O\\.?C\\.?|OFF ?SCREEN)\\s*\\)\\s*$", flags: 'i', marker: 'O.S.' },
    { type: 'inner_monologue', pattern: "^\\s*([A-Za-z][A-Za-z .'\\-]{0,30})\\s*\\(\\s*(THINKING|INTERNAL|INNER VOICE|THOUGHT)\\s*\\)\\s*$", flags: 'i', marker: '(thinking)' },
    { type: 'inner_monologue', pattern: '^\\s*([^\\s（(]{1,16}?)\\s*[（(]\\s*(内心独白|心声|心想|暗道|OS|心の声|モノローグ|속마음)\\s*[）)]\\s*$', flags: '', marker: '（内心独白）' },
    { type: 'narration', pattern: '^\\s*(NARRATOR|NARRATION|旁白|解说)\\s*$', flags: 'i', marker: '旁白' },
    // 好莱坞剧本常见：角色名单独一行（全大写），下一行起是台词；(CONT'D) 表示台词续写。
    { type: 'dialogue', pattern: "^\\s*([A-Z][A-Z'.-]{1,20}(?:\\s+[A-Z][A-Z'.-]{1,20}){0,3})\\s*(\\(\\s*CONT'?D\\s*\\))?\\s*$", flags: '', marker: '剧本角色提示' },
  ],
  // 行内声音标记：旁白：xxx / 画外音：xxx / INNER: xxx
  inlineMarkers: [
    { type: 'narration', pattern: '^\\s*(?:旁白|解说|画外解说|NARRATION|NARRATOR)\\s*[：:]\\s*(.+)$', flags: 'i', marker: '旁白：' },
    { type: 'voice_over', pattern: '^\\s*(?:画外音|VO|V\\.O\\.|VOICE ?OVER)\\s*[：:]\\s*(.+)$', flags: 'i', marker: '画外音：' },
    { type: 'inner_monologue', pattern: '^\\s*(?:内心独白|心声|OS|INNER(?: VOICE)?|THOUGHT)\\s*[：:]\\s*(.+)$', flags: 'i', marker: '内心独白：' },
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
  // 中文思想动词（心想 / 暗道 / 脑海里 …）
  thoughtVerbsZh: {
    pattern: '(心想|心中想|心里想|心里[^。！？\\n]{0,6}想|暗想|暗道|暗自想|默默想|脑海里|脑子里|心里嘀咕|自言自语道?|心の声|モノローグ|속마음)',
    flags: 'g',
    marker: '心理动词',
  },
  // 不带引号的自由间接引语（保守）：整段无引号，且出现「仿佛/似乎 + 心理动词」时不猜；
  // 仅在段首出现明显的心理视角词时，整段按内心独白候选保留，交由模型/用户确认。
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
  let rules = JSON.parse(JSON.stringify(DEFAULT_RULES));
  try {
    if (fs.existsSync(RULES_PATH)) {
      const ext = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));
      if (ext && typeof ext === 'object') {
        // 允许整体覆盖 version，以及按 key 追加（数组）或替换（对象）
        if (ext.version) rules.version = String(ext.version);
        for (const key of Object.keys(ext)) {
          if (key === 'version') continue;
          if (Array.isArray(ext[key]) && Array.isArray(rules[key])) rules[key] = rules[key].concat(ext[key]);
          else rules[key] = ext[key];
        }
      }
    }
  } catch (e) {
    // 配置写坏时退回默认规则，绝不让识别整体失效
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

function detectTypeFromMeta(meta) {
  const text = String(meta || '');
  if (!text) return { type: '', marker: '' };
  for (const item of loadRules().scriptMeta || []) {
    let re;
    try { re = new RegExp(item.pattern, item.flags || 'i'); } catch (e) { continue; }
    const m = text.match(re);
    if (m) return { type: item.type, marker: m[0] };
  }
  return { type: '', marker: '' };
}

function markerForType(type) {
  return {
    inner_monologue: '内心独白',
    voice_over: '画外音（V.O.）',
    off_screen: '画外说话（O.S.）',
    narration: '旁白',
    unclear: '未确定',
  }[type] || '';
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
 * @returns {{version, count, byType, items:Array}}
 */
function detectVoiceLines(text, opts = {}) {
  const rules = loadRules();
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const items = [];
  const seen = new Set();
  const push = (item) => {
    const body = compact(item.text);
    if (!body || body.length < 1) return;
    const key = `${item.type}|${item.speaker || ''}|${body}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      type: item.type || 'unclear',
      speaker: String(item.speaker || '').trim(),
      text: item.text,
      source_marker: String(item.source_marker || markerForType(item.type)),
      line_no: item.line_no || 0,
      source_excerpt: compact(item.source_excerpt || item.text).slice(0, 120),
    });
  };

  const lines = src.split('\n');
  // 1) 独立提示行（NAME (V.O.) 等）：下一行是台词
  const cueRes = (rules.cuePatterns || []).map((r) => {
    try { return { ...r, re: new RegExp(r.pattern, r.flags || '') }; } catch (e) { return null; }
  }).filter(Boolean);
  // 2) 行内标记（旁白：xxx / INNER: xxx）
  const inlineRes = (rules.inlineMarkers || []).map((r) => {
    try { return { ...r, re: new RegExp(r.pattern, r.flags || 'i') }; } catch (e) { return null; }
  }).filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;

    let hit = false;
    for (const cue of cueRes) {
      const m = line.match(cue.re);
      if (!m) continue;
      hit = true;
      // 找到下一个非空行作为台词正文
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j += 1;
      if (j >= lines.length) break;
      const body = lines[j].trim().replace(/^["“「『']|["”」』']$/g, '').trim();
      push({ type: cue.type, speaker: m[1] || '', text: body, source_marker: cue.marker || m[2] || markerForType(cue.type), line_no: j + 1 });
      break;
    }
    if (hit) continue;

    for (const inl of inlineRes) {
      const m = line.match(inl.re);
      if (!m) continue;
      hit = true;
      const body = String(m[1] || '').trim().replace(/^["“「『']|["”」』']$/g, '').trim();
      push({ type: inl.type, speaker: '', text: body, source_marker: inl.marker || markerForType(inl.type), line_no: i + 1 });
      break;
    }
    if (hit) continue;

    // 3) 「角色名（标记）："台词"」——沿用剧本格式
    const mScript = line.match(/^([^：:]{1,32}?)\s*[（(]([^）)]{0,120})[）)]\s*[：:]\s*["“「『'](.+?)["”」』']\s*$/);
    if (mScript) {
      const cls = detectTypeFromMeta(mScript[2]);
      if (cls.type) push({ type: cls.type, speaker: mScript[1].trim(), text: mScript[3], source_marker: cls.marker, line_no: i + 1 });
      continue;
    }
  }

  // 4) 斜体 / 星号包裹的思想（整行与行内两种写法）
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
        push({ type: 'inner_monologue', speaker: guessSpeaker(body), text: body, source_marker: ep.marker || '斜体/星号' });
      }
    } catch (e) { /* 忽略非法规则 */ }
  }

  // 5) 英文思想动词 / 中文心理动词：定位所在句子，整句作为内心独白
  const scanThought = (cfg, type) => {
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
        // 英文句号后跟空格视为句末，避免把整段英文当成一句
        if (prev === '.' && /\s/.test(src[s] || '')) break;
        s -= 1;
      }
      let e = end;
      while (e < src.length) {
        const ch = src[e];
        if (/[。！？!?；;\n]/.test(ch)) { e += 1; break; } // 句末标点一并保留，保证文本逐字一致
        if (ch === '.' && /^$|\s/.test(src[e + 1] || '')) { e += 1; break; }
        e += 1;
      }
      const sentence = src.slice(s, e).trim();
      if (!sentence || sentence.length > 300) continue;
      // 带引号的句子属于对白，交给剧本行处理，不再标为独白
      if (/["“「『]/.test(sentence)) continue;
      const lineNo = src.slice(0, start).split('\n').length;
      push({ type, speaker: guessSpeaker(sentence), text: sentence, source_marker: cfg.marker || '心理动词', line_no: lineNo });
    }
  };
  scanThought(rules.thoughtVerbsEn, 'inner_monologue');
  scanThought(rules.thoughtVerbsZh, 'inner_monologue');
  scanThought(rules.freeIndirect, 'unclear');

  const byType = {};
  for (const it of items) byType[it.type] = (byType[it.type] || 0) + 1;
  return { version: rules.version || RULES_VERSION, count: items.length, byType, items };
}

/**
 * 判定单行剧本行的声音行类型（供 scriptContract 复用）
 * @param {string} meta 括号里的标记（音色，情绪，说话方式…）
 */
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
    if (m) return { kind: 'cue', type: cue.type, speaker: (m[1] || '').trim(), marker: cue.marker || markerForType(cue.type) };
  }
  const m = s.match(/^([^：:]{1,32}?)\s*[（(]([^）)]{0,120})[）)]\s*[：:]\s*["“「『'](.+?)["”」』']\s*$/);
  if (!m) return null;
  const cls = detectTypeFromMeta(m[2]);
  return { kind: 'line', type: cls.type, speaker: m[1].trim(), text: m[3], marker: cls.marker };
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
    if (!VOICE_TYPES.includes(type)) {
      const cls = detectTypeFromMeta(`${type} ${raw.source_marker || ''}`);
      type = cls.type || (type === 'dialogue' ? 'dialogue' : 'unclear');
    }
    out.push({
      type,
      speaker: String(raw.speaker || '').trim(),
      text,
      source_marker: String(raw.source_marker || markerForType(type)),
      shot_number: raw.shot_number != null ? raw.shot_number : null,
      seconds: Number(raw.seconds || 0) || estimateSeconds(text),
    });
  }
  return out;
}

/** 声音行在视频提示词里的写法：明确画外音、角色不出声、嘴不动 */
function voiceLinePromptText(vl) {
  const t = String(vl && vl.text || '').trim();
  if (!t) return '';
  const type = String(vl.type || '').toLowerCase();
  const who = String(vl.speaker || '').trim();
  if (type === 'dialogue') return `台词：${who ? who + '：' : ''}"${t}"`;
  if (type === 'narration') return `旁白（画外音，叙述者不出镜、角色嘴不动）："${t}"`;
  if (type === 'voice_over') return `${who ? who + '的' : ''}画外音（V.O.，角色不出声、嘴不动）："${t}"`;
  if (type === 'off_screen') return `${who ? who + '的' : ''}画外说话（O.S.，人在画外，画面内人物嘴不动）："${t}"`;
  // inner_monologue / unclear
  return `${who ? who + '的' : ''}内心独白（画外音，角色不出声、嘴不动，只给表情与环境）："${t}"`;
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
  const missing = [];
  for (const it of src.items) {
    const t = norm(it.text);
    if (!t) continue;
    if (!hayNorm.includes(t)) missing.push(it);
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
  TYPE_LABELS,
  loadRules,
  rulesVersion,
  detectVoiceLines,
  classifyMeta,
  classifyScriptLine,
  estimateSeconds,
  normalizeVoiceLines,
  voiceLinePromptText,
  coverageReport,
  markerForType,
};
