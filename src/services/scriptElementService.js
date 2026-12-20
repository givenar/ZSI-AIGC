'use strict';
/**
 * 剧本元素分类服务（script-elements-1.0.0）
 *
 * 职责：把剧本的每一行先归类为「元素」，再决定它能不能生成声音行。
 * 只有「角色提示行 + 非空内容」的配对才允许生成声音行；
 * 结构标记（闪回/闪出/切至/淡入淡出/蒙太奇…）与画面文字（画面文字/字幕/标题卡/SUPER/TITLE…）
 * 是独立元素，永远不生成声音行。
 *
 * 设计约束：
 * 1. 规则是「标签 + 模式」的数据，不针对任何具体剧本、台词、人名；
 * 2. 规则带版本号，可被 /opt/northaigc/config/script-element-rules.json 覆盖/追加（扩展语言不用改代码）；
 * 3. 保留原文位置（line_no）与顺序号（order），供「按原文顺序」展示与锚定；
 * 4. 识别不了（内容为空 / 等于标签 / 只有标记）时显式返回错误原因，交给上层标「识别异常」，不静默吞掉。
 */

const fs = require('fs');

const RULES_VERSION = 'script-elements-1.0.0';
const RULES_PATH = process.env.NA_SCRIPT_ELEMENT_RULES || '/opt/northaigc/config/script-element-rules.json';

/** 结构标记：作为边界/元素保存，不生成声音行 */
const DEFAULT_STRUCTURAL = [
  { kind: 'flashback_start', labels: ['闪回', '进入回忆', '回忆开始', '回忆', '开始回忆', '闪回开始', 'flashback', 'flash back', 'begin flashback', 'into flashback', 'flashback begins', 'start flashback'] },
  { kind: 'flashback_end', labels: ['闪出', '回到现实', '回到现在', '结束回忆', '回忆结束', '闪回结束', 'end flashback', 'back to present', 'back to reality', 'flashback ends', 'end of flashback'] },
  { kind: 'montage', labels: ['蒙太奇', 'montage', 'montage sequence'] },
  { kind: 'cut', labels: ['切至', '切到', '硬切', '转场', 'match cut', 'smash cut', 'cut to', 'cut back to', 'cut away to', 'intercut'] },
  { kind: 'dissolve', labels: ['叠化', 'dissolve to', 'dissolve'] },
  { kind: 'fade', labels: ['淡入', '淡出', 'fade in', 'fade out', 'fade to black', 'fade from black', 'fade to'] },
];

/** 画面文字/字幕/标题卡：独立元素，内容保留，不是台词 */
const DEFAULT_SCREEN_TEXT = ['画面文字', '屏幕文字', '上屏文字', '字幕', '插入字幕', '标题卡', '片头字幕', '片尾字幕', 'text on screen', 'on screen text', 'title card', 'title', 'super', 'chiron', 'caption', 'subtitle', 'lower third'];

/** 音效/环境声：独立元素，不是台词 */
const DEFAULT_SFX = ['音效', '环境音', '环境声', '配乐', 'sfx', 'sound effect', 'sound effects', 'foley', 'sound cue'];

const DEFAULT_RULES = {
  version: RULES_VERSION,
  structural: DEFAULT_STRUCTURAL,
  screen_text: DEFAULT_SCREEN_TEXT,
  sfx: DEFAULT_SFX,
};

let _rulesCache = null;

function loadRules() {
  if (_rulesCache) return _rulesCache;
  const rules = JSON.parse(JSON.stringify(DEFAULT_RULES));
  try {
    if (fs.existsSync(RULES_PATH)) {
      const ext = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));
      if (ext && typeof ext === 'object') {
        if (ext.version) rules.version = String(ext.version);
        if (Array.isArray(ext.structural)) rules.structural = rules.structural.concat(ext.structural);
        if (Array.isArray(ext.screen_text)) rules.screen_text = rules.screen_text.concat(ext.screen_text);
        if (Array.isArray(ext.sfx)) rules.sfx = rules.sfx.concat(ext.sfx);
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

/** 去掉 Markdown 粗体/斜体包裹与行首尾的多余标记（保留内部文本） */
function stripWrappers(line) {
  let s = String(line == null ? '' : line).trim();
  let bold = false;
  let italic = false;
  const wrappers = [
    [/^\*\*\*([\s\S]*?)\*\*\*$/, 'both'],
    [/^\*\*([\s\S]*?)\*\*$/, 'bold'],
    [/^__([\s\S]*?)__$/, 'bold'],
    [/^\*([\s\S]*?)\*$/, 'italic'],
    [/^_([\s\S]*?)_$/, 'italic'],
  ];
  for (const [re, kind] of wrappers) {
    const m = s.match(re);
    if (m && m[1] != null) {
      s = m[1].trim();
      if (kind === 'bold' || kind === 'both') bold = true;
      if (kind === 'italic' || kind === 'both') italic = true;
    }
  }
  // 行首的 Markdown 标题/引用/列表符号
  s = s.replace(/^#{1,6}\s*/, '').replace(/^>\s*/, '').replace(/^[-*+]\s+(?=\S)/, '').trim();
  return { text: s, bold, italic };
}

/** 去掉包裹元素名的括号与结尾冒号，得到纯标签文本 */
function innerLabel(text) {
  let s = compact(text);
  s = s.replace(/^[【\[（(〔]+\s*/, '').replace(/\s*[】\]）)〕]+$/, '').trim();
  s = s.replace(/[：:]\s*$/, '').trim();
  return s;
}

/** 标签是否命中：整行等于标签，或标签后紧跟分隔符（避免「闪回的记忆」被误判） */
function matchLabel(labelList, raw, labelOf) {
  const s = compact(raw);
  const lower = s.toLowerCase();
  for (const item of labelList) {
    const labels = labelOf ? labelOf(item) : [item];
    for (const lb of labels) {
      const L = String(lb || '').toLowerCase();
      if (!L) continue;
      if (lower === L) return { item, label: lb, payload: '' };
      if (!lower.startsWith(L)) continue;
      const rest = s.slice(lb.length);
      if (/^[\s:：，,、\-—－·.。!！?？]+/.test(rest)) {
        return { item, label: lb, payload: rest.replace(/^[\s:：，,、\-—－·.。!！?？]+/, '').trim() };
      }
    }
  }
  return null;
}

/** 结构标记识别：支持 【闪回】 [FLASHBACK] （淡出） FLASHBACK: / CUT TO: 街道 */
function matchStructural(text) {
  const s = innerLabel(stripWrappers(text).text);
  if (!s) return null;
  const hit = matchLabel(loadRules().structural, s, (item) => item.labels);
  if (!hit) return null;
  return { kind: hit.item.kind, label: hit.label, payload: hit.payload };
}

/** 画面文字识别：返回 { label, style, payload } */
function matchScreenText(text) {
  const stripped = stripWrappers(text).text;
  const s = innerLabel(stripped);
  if (!s) return null;
  const hit = matchLabel(loadRules().screen_text, s, null);
  if (!hit) return null;
  // 括号里的第二段（如「画面文字，白色字幕」）作为样式
  let style = '';
  const paren = compact(stripped).match(/^(?:【|\[|（|\()\s*([^,，、:：]+)[,，、]\s*([^】\]）)]+)[】\]）)]$/);
  if (paren && paren[2]) style = paren[2].trim();
  // 「（画面文字，白色字幕）」：括号第二段是样式，不是内容
  if (style) return { label: hit.label, style, payload: '' };
  return { label: hit.label, style, payload: hit.payload };
}

/** 音效/环境声识别 */
function matchSfx(text) {
  const s = innerLabel(text);
  if (!s) return null;
  const hit = matchLabel(loadRules().sfx, s, null);
  if (!hit) return null;
  return { label: hit.label, payload: hit.payload };
}

const EPISODE_HEAD = /^第\s*([0-9]+|[零一二三四五六七八九十百千]+)\s*集\s*[《:：]?\s*(.*?)\s*[》]?\s*$/;
const SCENE_HEAD = /^【\s*场景\s*([0-9]+)?\s*[：:]\s*(.+?)\s*】\s*$/;
const SCENE_HEAD_LOOSE = /^【\s*(.+?)\s*】\s*$/;

function isEpisodeHead(text) {
  return EPISODE_HEAD.test(compact(text));
}

function isSceneHead(text) {
  const s = compact(text);
  if (SCENE_HEAD.test(s)) return true;
  const loose = s.match(SCENE_HEAD_LOOSE);
  if (!loose) return false;
  const body = loose[1].trim();
  // 松散的【…】只有在「像场景标题」时才算：带内外/日夜/场景地点，或短标题且没有句子标点。
  if (/(内|外)\s*[日夜]|[日夜]\s*[内外]|场景|地点|时空/.test(body)) return true;
  if (body.length <= 20 && !/[。！？!?，,；;]/.test(body)) return true;
  return false;
}

/** Markdown 分场标题：1-1 墓园 日 外 / ## 2. 街道 夜 */
function isNumberedSceneHead(text) {
  const s = compact(text);
  return /^\d{1,3}\s*[-—.]\s*\d{1,3}\s+\S/.test(s) && s.length <= 40
    || /^(?:场景|分场)\s*\d+\s*[-—.]\s*\d+/.test(s);
}

/** 纯括号注释行 */
function isParenOnly(text) {
  return /^[（(][\s\S]*[）)]$/.test(compact(text));
}

/** 说话人名字是否像名字（不含句读，长度受限） */
function looksLikeSpeakerName(name) {
  const s = compact(name);
  if (!s) return false;
  if (!/[A-Za-z\u4e00-\u9fa5]/.test(s)) return false; // 纯符号/分隔线不是名字
  if (/[。！？!?，,；;、]/.test(s)) return false;
  if (/^[A-Z][A-Z0-9 .'\-]{0,30}$/.test(s)) return true; // 全大写英文名（好莱坞剧本）
  // 中文（可混英文）名字：短、无句读
  if (/[\u4e00-\u9fa5]/.test(s) && /^[\u4e00-\u9fa5A-Za-z0-9·.\- ]{1,12}$/.test(s)) return true;
  return false;
}

/** 括号里的标记是否像「提示标记」（V.O./内心/旁白/音色/情绪…），用于区分提示行与动作行 */
const CUE_META_RE = /(v\s*[.\/／]?\s*o|voice\s*over|o\s*[.\/／]\s*[sc]|cont'?d|内心|心声|旁白|画外|独白|thinking|internal|monologue|narrat|耳语|低语|whisper|音色|男声|女声|童声|老年|青年|中年|冷淡|平静|激动|颤抖|哽咽|克制|压抑|苦涩|坚定|温柔|愤怒|惊喜|催促|质问|冷声|疏离|缓慢|急促|低声|高声)/i;

const CUE_WITH_META = /^(.{1,32}?)\s*[（(]\s*([^）)]{0,160})\s*[）)]\s*$/;
const CUE_WITH_META_PAYLOAD = /^(.{1,32}?)\s*[（(]\s*([^）)]{0,160})\s*[）)]\s*[：:]\s*([\s\S]*)$/;
const DIALOGUE_PLAIN = /^(.{1,24}?)\s*[：:]\s*["“「『]([\s\S]*?)["”」』']\s*$/;

/** 台词：角色名（标记）：内容（允许无引号） */
function matchDialogueWithMeta(text) {
  const m = compact(text).match(CUE_WITH_META_PAYLOAD);
  if (!m) return null;
  if (!looksLikeSpeakerName(m[1])) return null;
  const meta = m[2].trim();
  if (!CUE_META_RE.test(meta) && !looksLikeSpeakerName(m[1])) return null;
  return { speaker: m[1].trim(), meta, text: stripQuotes(m[3]) };
}

function stripQuotes(s) {
  return String(s == null ? '' : s).trim().replace(/^["“「『'']+|["”』」'']+$/g, '').trim();
}

/** 提示行：NAME (V.O.) / 艾薇（VO） / 神父 / IVY */
function matchCue(text) {
  const s = compact(text);
  const m = s.match(CUE_WITH_META);
  if (m) {
    const rawName = m[1].trim();
    // 名字后面可能再跟一个括号说明（如 NAME (CONT'D) (V.O.)），去掉后续括号只留名字
    const name = rawName.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim() || rawName;
    if (looksLikeSpeakerName(name)) {
      const meta = m[2].trim();
      if (CUE_META_RE.test(meta)) return { speaker: name, meta };
      return null;
    }
  }
  if (DIALOGUE_PLAIN.test(s)) return null;
  if (looksLikeSpeakerName(s) && s.length <= 16 && !/[，,、；;。！？!?]/.test(s)) {
    // 独立角色名一行（好莱坞剧本写法）
    return { speaker: s, meta: '' };
  }
  return null;
}

/**
 * 单行元素归类
 * @param {string} rawLine 原始行
 * @returns {{kind:string, text:string, bold:boolean, structural?:object, screenText?:object, cue?:object, dialogue?:object, sfx?:object}}
 */
function classifyLine(rawLine) {
  const raw = String(rawLine == null ? '' : rawLine);
  const { text, bold, italic } = stripWrappers(raw);
  if (!text) return { kind: 'blank', text: '', bold, italic };

  if (isEpisodeHead(text)) return { kind: 'episode_head', text, bold, italic };

  // 分隔线（--- / *** / ===）：结构分隔，不是元素内容
  if (/^[-—–*=_·\s]{3,}$/.test(text) && !/[A-Za-z\u4e00-\u9fa5]/.test(text)) return { kind: 'hr', text, bold, italic };

  if (isNumberedSceneHead(text)) return { kind: 'scene_head', text, bold, italic };

  const structural = matchStructural(text);
  if (structural) return { kind: 'structural', text, bold, italic, structural };

  const screenText = matchScreenText(text);
  if (screenText) return { kind: 'screen_text', text, bold, italic, screenText };

  if (isSceneHead(text)) return { kind: 'scene_head', text, bold, italic };

  const sfx = matchSfx(text);
  if (sfx) return { kind: 'sfx', text, bold, italic, sfx };

  if (isParenOnly(text)) return { kind: 'note', text, bold, italic };

  const dlg = matchDialogueWithMeta(text);
  if (dlg) return { kind: 'dialogue', text, bold, italic, dialogue: dlg };

  const plain = compact(text).match(DIALOGUE_PLAIN);
  if (plain && looksLikeSpeakerName(plain[1])) {
    return { kind: 'dialogue', text, bold, italic, dialogue: { speaker: plain[1].trim(), meta: '', text: stripQuotes(plain[2]) } };
  }

  const cue = matchCue(text);
  if (cue) return { kind: 'cue', text, bold, italic, cue };

  return { kind: 'action', text, bold, italic };
}

/** 只由标记/括号/标点组成的文本（不算内容） */
function onlyMarkers(text) {
  const s = String(text || '')
    .replace(/[【】\[\]（）()〔〕“”「」『』"'‘’]/g, '')
    .replace(/[\s\u3000]/g, '')
    .replace(/[，。！？；：、,.!?;:~·\-—_*#]/g, '');
  return !s;
}

/**
 * 声音行内容校验：内容必须是原文里的真实内容
 * @returns {{ok:boolean, reason:string, text:string}}
 */
function validateVoiceContent(content, opts = {}) {
  const text = compact(content);
  const cueText = compact(stripWrappers(opts.cueLine || '').text);
  const speaker = compact(opts.speaker || '');
  if (!text) return { ok: false, reason: 'EMPTY', text };
  if (cueText && text === cueText) return { ok: false, reason: 'LABEL_AS_CONTENT', text };
  if (speaker && text === speaker) return { ok: false, reason: 'LABEL_AS_CONTENT', text };
  if (onlyMarkers(text)) return { ok: false, reason: 'MARKER_ONLY', text };
  if (matchStructural(text)) return { ok: false, reason: 'STRUCTURAL_MARKER', text };
  if (matchScreenText(text)) return { ok: false, reason: 'SCREEN_TEXT', text };
  if (matchSfx(text)) return { ok: false, reason: 'SFX', text };
  if (isEpisodeHead(text) || isSceneHead(text)) return { ok: false, reason: 'HEADING', text };
  // 「角色名（VO）」这类提示行本身不是台词内容
  if (matchCue(text)) return { ok: false, reason: 'LABEL_AS_CONTENT', text };
  return { ok: true, reason: '', text };
}

/** 该行是不是「不该生成声音行」的标签（供声音识别过滤） */
function isNonVoiceLabel(text) {
  const { text: t } = stripWrappers(text);
  if (!t) return true;
  if (/^[-—–*=_·\s]{3,}$/.test(t) && !/[A-Za-z\u4e00-\u9fa5]/.test(t)) return true;
  if (isEpisodeHead(t) || isSceneHead(t)) return true;
  if (matchStructural(t) || matchScreenText(t) || matchSfx(t)) return true;
  if (isParenOnly(t)) return true;
  const cue = matchCue(t);
  if (cue) return true;
  // 全大写英文小标题 / 「人物表」等剧本头部
  if (/^[A-Z0-9 .'\-:]{2,40}$/.test(compact(t)) && !/[.!?]/.test(t.slice(-1))) return true;
  if (/^(人物表|人物|角色|时间|地点|场景说明)\s*[：:]/.test(t)) return true;
  return false;
}

const BOUNDARY_KINDS = new Set(['blank', 'structural', 'scene_head', 'episode_head', 'cue', 'dialogue', 'screen_text', 'sfx']);

/**
 * 提示行之后的内容配对
 * 合同：同一行冒号后 / 下一行起，直到空行、下一个提示行、场景标题、结构标记为止；多行合并；括号说明保留为说明。
 * @param {string[]} lines 全部行
 * @param {number} index 提示行下标
 * @param {string} sameLinePayload 同一行冒号后的内容（可空）
 */
function collectCueContent(lines, index, sameLinePayload) {
  const notes = [];
  let content = String(sameLinePayload || '');
  let endIndex = index;
  if (compact(content)) {
    return { content: stripQuotes(content), notes, endIndex, contentLines: [] };
  }
  const contentLines = [];
  let j = index + 1;
  while (j < lines.length) {
    const li = String(lines[j] || '');
    const t = li.trim();
    if (!t) break;
    const el = classifyLine(t);
    if (el.kind === 'note') {
      notes.push(el.text);
      j += 1;
      endIndex = j;
      continue;
    }
    if (BOUNDARY_KINDS.has(el.kind)) break;
    if (el.kind === 'action') {
      // ▲ 开头的显式动作行不是台词内容；其余未加引号的散文按「内容」继续接，
      // 直到空行 / 下一个提示行 / 场景标题 / 结构标记（与契约一致）。
      if (/^[▲△]/.test(t) || /^[A-Z][a-z]+ (?:walks|stands|sits|looks|turns|enters|leaves|grabs)\b/.test(t)) break;
      contentLines.push(stripQuotes(t));
      endIndex = j;
      j += 1;
      continue;
    }
    contentLines.push(stripQuotes(t));
    endIndex = j;
    j += 1;
  }
  content = contentLines.join(' ');
  return { content: compact(content), notes, endIndex, contentLines };
}

/** 画面文字内容配对：下一行的引号文本或【】文本 */
function collectScreenTextContent(lines, index) {
  const out = [];
  let endIndex = index;
  let j = index + 1;
  while (j < lines.length) {
    const t = String(lines[j] || '').trim();
    if (!t) break;
    const el = classifyLine(t);
    // 连续出现多个画面文字标记（如【画面文字】后面又跟一行（画面文字，白色字幕））：合并样式，继续找内容
    if (el.kind === 'screen_text' && !(el.screenText && el.screenText.payload)) {
      j += 1;
      endIndex = j;
      continue;
    }
    if (el.kind === 'structural' || el.kind === 'scene_head' || el.kind === 'episode_head' || el.kind === 'cue' || el.kind === 'dialogue' || el.kind === 'screen_text' || el.kind === 'sfx') break;
    // ▲ 动作行不是上屏文字；画面文字后面没有内容时按「识别异常」处理
    if (el.kind === 'action' && /^[▲△]/.test(t)) break;
    const bracket = t.match(/^[【\[]\s*([\s\S]+?)\s*[】\]]$/);
    const quoted = t.match(/^["“「『']([\s\S]+?)["”」』']$/);
    if (!out.length && bracket) { out.push(bracket[1].trim()); endIndex = j; j += 1; continue; }
    if (!out.length && quoted) { out.push(quoted[1].trim()); endIndex = j; j += 1; continue; }
    if (!out.length && el.kind === 'action') { out.push(t); endIndex = j; j += 1; continue; }
    break;
  }
  return { content: out.join(' '), endIndex, contentLines: out };
}

/** 原文中某行之前出现过几个场景标题（1 基；0 表示还在集头/序场之前） */
const SOURCE_SCENE_ANY = /^\s*(?:#{1,6}\s*\d+\s*[-—.]\s*\d+.*|【\s*场景.*】|(?:INT|EXT|I\/E)[.\s/]|(?:场景|场)\s*[0-9０-９一二三四五六七八九十百]+)/i;

function sourceSceneIndexOf(text, lineNo) {
  const lines = String(text || '').split('\n');
  const end = Math.max(0, Math.min(lines.length, Number(lineNo) || 0));
  let n = 0;
  for (let i = 0; i < end; i += 1) {
    if (SOURCE_SCENE_ANY.test(lines[i])) n += 1;
  }
  return n;
}

/**
 * 把「兜底补回」的声音行插回对应场景的末尾（按原文顺序），不按人物归堆。
 * @param {string} scriptText 剧本全文
 * @param {Array<{scene_index:number, line:string, line_no:number}>} items
 */
function insertMissingVoiceLines(scriptText, items) {
  const lines = String(scriptText || '').split('\n');
  const headIdx = [];
  lines.forEach((l, i) => { if (/^\s*【\s*场景/.test(l) || /^\s*【[^】]*场景[^】]*】/.test(l)) headIdx.push(i); });
  const inserts = new Map();
  const sorted = [...(items || [])].sort((a, b) => (a.scene_index - b.scene_index) || (a.line_no - b.line_no));
  for (const it of sorted) {
    let target;
    if (!headIdx.length) target = lines.length;
    else {
      const si = Math.min(Math.max(1, Number(it.scene_index) || 1), headIdx.length);
      target = si < headIdx.length ? headIdx[si] : lines.length;
      while (target - 1 > headIdx[si - 1] && !lines[target - 1].trim()) target -= 1;
    }
    if (!inserts.has(target)) inserts.set(target, []);
    inserts.get(target).push(it.line);
  }
  const out = [];
  for (let i = 0; i <= lines.length; i += 1) {
    if (inserts.has(i)) out.push(...inserts.get(i));
    if (i < lines.length) out.push(lines[i]);
  }
  return out.join('\n');
}

module.exports = {
  RULES_VERSION,
  RULES_PATH,
  loadRules,
  rulesVersion,
  stripWrappers,
  matchStructural,
  matchScreenText,
  matchSfx,
  isEpisodeHead,
  isSceneHead,
  isParenOnly,
  isNonVoiceLabel,
  classifyLine,
  collectCueContent,
  collectScreenTextContent,
  validateVoiceContent,
  sourceSceneIndexOf,
  insertMissingVoiceLines,
  looksLikeSpeakerName,
};
