'use strict';
/**
 * 小说转剧本：台词音色兜底与一致性处理。
 *
 * 模型偶尔会漏写音色，或用「清柔 / 苍老 / 低沉」这类音质词代替音色。
 * 这里在生成结果落库前做一次确定性修正：
 * 1. 只改角色名后面括号里的第一项，引号里的台词原文一个字不动；
 * 2. 同一角色优先沿用本剧本里已经写对的音色，保证前后一致；
 * 3. 完全没写过音色的角色，按姓名和上下文关键词推断性别/年龄段。
 */

const VOICE_SET = new Set([
  '女声·儿童', '女声·少年', '女声·青年', '女声·中年', '女声·老年',
  '男声·儿童', '男声·少年', '男声·青年', '男声·中年', '男声·老年',
  '童声·儿童', '童声·女童', '童声·男童',
  '系统音·中性', '旁白·中性',
]);

// 角色名（音色，情绪，说话方式）："台词"
const DIALOGUE_RE = /^(\s*)([^（(\n]{1,24}?)\s*[（(]([^）)]*)[）)]\s*([：:])\s*(.*)$/;
const QUOTE_RE = /^["“「『]/;

function canonicalVoice(value) {
  const s = String(value || '')
    .replace(/[·•・．.]/g, '·')
    .replace(/\s+/g, '')
    .trim();
  return VOICE_SET.has(s) ? s : null;
}

function parseDialogue(line) {
  const m = DIALOGUE_RE.exec(String(line || ''));
  if (!m) return null;
  const rest = m[5] || '';
  // 只处理带引号的台词行，避免误伤动作/音效/画面文字
  if (!QUOTE_RE.test(rest.trim())) return null;
  return {
    indent: m[1] || '',
    name: (m[2] || '').trim(),
    inner: m[3] || '',
    colon: m[4] || '：',
    rest,
  };
}

function splitParts(inner) {
  return String(inner || '')
    .split(/[,，、]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function addVote(map, name, voice) {
  if (!name || !voice) return;
  if (!map.has(name)) map.set(name, new Map());
  const votes = map.get(name);
  votes.set(voice, (votes.get(voice) || 0) + 1);
}

function pickVoice(map, name) {
  const votes = map && map.get(name);
  if (!votes) return null;
  // buildVoiceMapFromTexts 返回的是「角色 -> 最终音色」字符串；
  // 兼容旧的「角色 -> 投票 Map」结构。
  if (typeof votes === 'string') return canonicalVoice(votes) || null;
  if (!votes.size) return null;
  let best = null;
  let count = 0;
  for (const [voice, n] of votes.entries()) {
    if (n > count) { best = voice; count = n; }
  }
  return best;
}

/** 从一段或多段剧本里统计「角色 -> 最常用合规音色」 */
function buildVoiceMapFromTexts(texts) {
  const map = new Map();
  const list = Array.isArray(texts) ? texts : [texts];
  for (const text of list) {
    for (const line of String(text || '').split('\n')) {
      const d = parseDialogue(line);
      if (!d) continue;
      for (const part of splitParts(d.inner)) {
        const voice = canonicalVoice(part);
        if (voice) { addVote(map, d.name, voice); break; }
      }
    }
  }
  const result = new Map();
  for (const [name, votes] of map.entries()) {
    let best = null; let count = 0;
    for (const [voice, n] of votes.entries()) {
      if (n > count) { best = voice; count = n; }
    }
    if (best) result.set(name, best);
  }
  return result;
}

function inferVoice(name, line, fullText, map) {
  const known = pickVoice(map, name);
  if (known) return known;

  const n = String(name || '').replace(/\s+/g, '');
  const context = [];
  for (const l of String(fullText || '').split('\n')) {
    if (l.includes(n)) context.push(l);
    if (context.length >= 12) break;
  }
  const ctx = `${line || ''}\n${context.join('\n')}`;
  const has = (re) => re.test(ctx);

  if (has(/系统|播报|AI|字幕|机械音/)) return '系统音·中性';

  const isFemale = has(/她|夫人|娘|妈|姨|姐|妹|婆|媳|嫂|姑娘|小姐|太太|女儿|女声|女童/);
  const isMale = has(/他|爷|爹|爸|哥|弟|叔|伯|公|先生|大人|少爷|公子|官人|男声|男童/);
  const gender = isFemale && !isMale ? '女声' : (isMale && !isFemale ? '男声'
    : (/[妈娘姨姐妹婆夫人女]/.test(n) ? '女声' : (/[爷爹哥弟叔伯公]/.test(n) ? '男声' : '女声')));

  const isElder = has(/老夫人|老太|奶奶|爷爷|公公|婆婆|大爷|大娘|老者|老汉|老人|苍老/) || /老/.test(n);
  const isChild = has(/小孩|孩子|稚|娃娃|宝宝|女童|男童/) && !isElder;
  const isTeen = has(/少年|学生|少爷|公子|姑娘|小姐/) && !isElder && !isChild;
  const isMiddle = has(/中年|大娘|大爷|妈|姨|叔|伯|嫂/) && !isElder && !isChild && !isTeen;

  if (isChild) return gender === '男声' ? '男声·儿童' : '女声·儿童';
  if (isElder) return `${gender}·老年`;
  if (isTeen) return `${gender}·少年`;
  if (isMiddle) return `${gender}·中年`;
  return `${gender}·青年`;
}

/**
 * 修正剧本里所有台词行的音色。
 * @param {string} text 剧本正文
 * @param {Map<string,string>} [externalMap] 其它集数已经确定的角色音色表
 * @returns {string} 修正后的剧本正文（台词引号内原文不变）
 */
function ensureDialogueVoiceTags(text, externalMap) {
  const lines = String(text || '').split('\n');
  const map = buildVoiceMapFromTexts(lines);
  if (externalMap && typeof externalMap.forEach === 'function') {
    for (const [name, voice] of externalMap.entries()) {
      const v = canonicalVoice(voice);
      if (!v) continue;
      // 全剧已经确定过的音色优先于本集零散投票，直接覆盖即可。
      map.set(String(name || '').trim(), v);
    }
  }

  let fixed = 0;
  const out = lines.map((line) => {
    const d = parseDialogue(line);
    if (!d) return line;
    const parts = splitParts(d.inner);
    const idx = parts.findIndex((p) => canonicalVoice(p));
    const originalVoice = idx >= 0 ? canonicalVoice(parts[idx]) : null;
    let voice = originalVoice;
    const mapped = pickVoice(map, d.name);
    if (mapped && mapped !== voice) voice = mapped;
    if (!voice) voice = inferVoice(d.name, line, text, map);
    if (voice !== originalVoice) fixed += 1;
    if (idx >= 0) parts.splice(idx, 1);
    parts.unshift(voice);
    return `${d.indent}${d.name}（${parts.join('，')}）${d.colon}${d.rest}`;
  });

  return { text: out.join('\n'), fixed };
}

module.exports = {
  VOICE_SET,
  canonicalVoice,
  parseDialogue,
  splitParts,
  buildVoiceMapFromTexts,
  inferVoice,
  ensureDialogueVoiceTags,
};
