'use strict';
/**
 * 剧本人物表：从台词音色标签确定性生成角色档案。
 *
 * 目标：让剧本正文在集头后直接给出每个说话人的
 *   性别 / 年龄段（青年·中年·老年等） / 音色 / 声音特点 / 首次外形。
 * 原则：只新增「人物表：」行，不改写任何台词整行，也不动原文顺序。
 */

const voiceTag = require('./voiceTag');

const TABLE_PREFIX = '人物表：';
const EPISODE_HEAD_RE = /^\s*第[0-9一二三四五六七八九十百零〇两]+集[《<]/;

function clean(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

/** 把音色标签拆成性别、年龄段；系统音/旁白不进入人物表 */
function parseVoice(voice) {
  const v = voiceTag.canonicalVoice(voice);
  if (!v) return null;
  if (/^(系统音|旁白)·/.test(v)) return null;
  const m = /^(女声|男声|童声)·(儿童|少年|青年|中年|老年|女童|男童)$/.exec(v);
  if (!m) return null;
  const genderWord = m[1];
  const ageWord = m[2];
  const gender = genderWord === '女声' ? '女' : genderWord === '男声' ? '男'
    : (ageWord === '女童' ? '女' : ageWord === '男童' ? '男' : '未知');
  const age = ageWord === '女童' || ageWord === '男童' ? '儿童' : ageWord;
  return { voice: v, gender, age };
}

/** 从首次出场动作行里截取与该角色相关的短句，避免整行塞进人物表 */
function extractAppearance(line, name) {
  const body = clean(String(line || '').replace(/^\s*▲\s*/, ''));
  const clauses = body.split(/[，。！？；;]/).map((x) => x.trim()).filter(Boolean);
  const candidates = clauses
    .map((c, i) => ({ c, i, at: c.indexOf(name) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at || a.i - b.i);
  if (!candidates.length) return body.length > 50 ? `${body.slice(0, 50)}…` : body;
  const chosen = candidates[0];
  let idx = chosen.i;
  let part = chosen.c.slice(chosen.at);
  if (idx + 1 < clauses.length && part.length + clauses[idx + 1].length + 1 <= 56) {
    part = `${part}，${clauses[idx + 1]}`;
  }
  return part.length > 60 ? `${part.slice(0, 60)}…` : part;
}

function topVote(map, limit = 2) {
  if (!map || !map.size) return [];
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([k]) => k);
}

function vote(map, key, weight = 1) {
  const k = clean(key);
  if (!k) return;
  map.set(k, (map.get(k) || 0) + weight);
}

/**
 * 统计剧本中的角色档案。
 * @param {string[]} texts 各集剧本文本
 * @param {Map<string,string>} [externalVoiceMap] 已确定的全剧角色音色
 */
function buildProfileMap(texts, externalVoiceMap) {
  const list = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t || ''));
  const voiceMap = voiceTag.buildVoiceMapFromTexts(list);
  if (externalVoiceMap && typeof externalVoiceMap.forEach === 'function') {
    externalVoiceMap.forEach((voice, name) => {
      const v = voiceTag.canonicalVoice(voice);
      if (v && name) voiceMap.set(clean(name), v);
    });
  }

  const profiles = new Map();
  const ensure = (name) => {
    const n = clean(name);
    if (!profiles.has(n)) {
      profiles.set(n, {
        name: n,
        voices: new Map(),
        descriptors: new Map(),
        appearance: '',
        dialogues: 0,
      });
    }
    return profiles.get(n);
  };

  for (const text of list) {
    const lines = text.split('\n');
    for (const line of lines) {
      const d = voiceTag.parseDialogue(line);
      if (!d || !d.name) continue;
      const p = ensure(d.name);
      p.dialogues += 1;
      const parts = voiceTag.splitParts(d.inner);
      const idx = parts.findIndex((x) => voiceTag.canonicalVoice(x));
      const v = idx >= 0 ? voiceTag.canonicalVoice(parts[idx]) : voiceMap.get(p.name);
      if (v) vote(p.voices, v, idx >= 0 ? 2 : 1);
      for (let i = idx + 1; i < parts.length; i += 1) {
        const word = clean(parts[i]);
        if (word.length >= 2 && word.length <= 10 && !/^(无|未描述|信息未知)$/.test(word)) {
          vote(p.descriptors, word);
        }
      }
      if (!p.appearance) {
        const hit = lines.find((l) => /^\s*▲/.test(l) && l.includes(p.name));
        if (hit) p.appearance = extractAppearance(hit, p.name);
      }
    }
  }

  const result = new Map();
  for (const [name, p] of profiles.entries()) {
    const voice = topVote(p.voices, 1)[0] || voiceMap.get(name) || '';
    const parsed = parseVoice(voice);
    if (!parsed) continue; // 系统音、旁白或无法识别的，不写进人物表
    result.set(name, {
      name,
      gender: parsed.gender,
      age: parsed.age,
      voice: parsed.voice,
      descriptors: topVote(p.descriptors, 2),
      appearance: p.appearance,
      dialogues: p.dialogues,
    });
  }
  return result;
}

function isTableLine(line) {
  return /^\s*人物表\s*[：:]/.test(String(line || ''));
}

/** 解析已存在的「人物表：」行，保留模型写得更好的声音/外形描述 */
function parseTableLine(line) {
  const s = clean(String(line || '').replace(/^\s*人物表\s*[：:]/, ''));
  const parts = s.split('｜').map((x) => x.trim()).filter(Boolean);
  const out = { name: parts.shift() || '', voice: '', descriptors: [], appearance: '' };
  for (const seg of parts) {
    if (seg.startsWith('音色：')) out.voice = seg.slice(3).trim();
    else if (seg.startsWith('声音：')) {
      out.descriptors = seg.slice(3).split(/[、,，]/).map((x) => x.trim()).filter(Boolean).slice(0, 3);
    } else if (seg.startsWith('外形：')) out.appearance = seg.slice(3).trim();
  }
  return out;
}

function formatProfileLine(p) {
  const bits = [`${p.gender}，${p.age}`, `音色：${p.voice}`];
  if (p.descriptors.length) bits.push(`声音：${p.descriptors.join('、')}`);
  if (p.appearance) bits.push(`外形：${p.appearance}`);
  return `${TABLE_PREFIX}${p.name}｜${bits.join('｜')}`;
}

/**
 * 在每集集头后插入/刷新人物表。台词整行保持不变。
 * @returns {{text:string, added:number, updated:number}}
 */
function ensureCharacterTables(text, externalVoiceMap) {
  const source = String(text || '');
  const lines = source.split('\n');
  const allProfiles = buildProfileMap([source], externalVoiceMap);
  if (!allProfiles.size) return { text: source, added: 0, updated: 0 };

  const heads = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (EPISODE_HEAD_RE.test(lines[i])) heads.push(i);
  }
  if (!heads.length) return { text: source, added: 0, updated: 0 };

  const output = [];
  let added = 0;
  let updated = 0;
  for (let h = 0; h < heads.length; h += 1) {
    const start = heads[h];
    const end = h + 1 < heads.length ? heads[h + 1] : lines.length;
    output.push(lines[start]);

    const body = lines.slice(start + 1, end);
    const oldTable = body.filter(isTableLine);
    const rest = body.filter((l) => !isTableLine(l));

    const names = [];
    const seen = new Set();
    for (const line of rest) {
      const d = voiceTag.parseDialogue(line);
      if (d && d.name && allProfiles.has(d.name) && !seen.has(d.name)) {
        seen.add(d.name);
        names.push(d.name);
      }
    }
    // 只在动作里出现、但全剧有档案的角色也列进来（如本集无台词的关键人物）
    for (const [name] of allProfiles.entries()) {
      if (seen.has(name)) continue;
      if (rest.some((l) => /^\s*▲/.test(l) && l.includes(name))) {
        seen.add(name);
        names.push(name);
      }
    }

    const oldByName = new Map(oldTable.map((l) => {
      const p = parseTableLine(l);
      return [p.name, p];
    }));
    const table = names.map((n) => {
      const p = { ...allProfiles.get(n) };
      const old = oldByName.get(n);
      if (old) {
        if (old.descriptors.length) p.descriptors = old.descriptors;
        if (old.appearance) p.appearance = old.appearance;
      }
      return formatProfileLine(p);
    });
    if (table.length) {
      output.push('', ...table);
      if (oldTable.length) updated += 1; else added += 1;
    }
    output.push(...rest);
  }

  return { text: output.join('\n'), added, updated };
}

module.exports = {
  TABLE_PREFIX,
  parseVoice,
  buildProfileMap,
  isTableLine,
  parseTableLine,
  formatProfileLine,
  ensureCharacterTables,
};
