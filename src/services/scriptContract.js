/**
 * 剧本契约解析器
 * 契约见 docs/script-contract.md
 *
 * 只做解析与结构化，不做生成、不碰数据库。
 * 生成侧（小说→剧本）只输出 A 型，解析侧对 B 型宽松兼容，保证旧数据能读。
 */

const voiceLine = require('./voiceLineService');
const elements = require('./scriptElementService');

const EPISODE_HEAD = /^第\s*([0-9]+|[零一二三四五六七八九十百千]+)\s*集\s*[《:：]?\s*(.*?)\s*[》]?\s*$/;
const SCENE_HEAD = /^【\s*场景\s*([0-9]+)?\s*[：:]\s*(.+?)\s*】\s*$/;
const SCENE_HEAD_LOOSE = /^【\s*(.+?)\s*】\s*$/;
const SCREEN_TEXT_OPEN = /^[（(]\s*画面文字\s*[，,、]\s*(.+?)\s*[）)]\s*$/;
// 台词：角色名（三项以内）："台词"   允许全角/半角括号与引号，允许无括号
// 说话人名放宽到 24 字、括号标记放宽到 120 字：英文剧本的 NAME (V.O.) 与长音色标注也能读。
const DIALOGUE_PAREN = /^(.{1,24}?)\s*[（(]\s*([^）)]{0,120})\s*[）)]\s*[：:]\s*["“「](.+?)["”」]\s*$/;
const DIALOGUE_PLAIN = /^(.{1,12}?)\s*[：:]\s*["“「](.+?)["”」]\s*$/;
// 独立提示行：NAME (V.O.) / NAME (O.S.) / 林浩（内心独白）——下一行才是台词正文。
const VOICE_CUE_RE = voiceLine.loadRules().cuePatterns || [];

const CN_NUM = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 中文数字 → 阿拉伯数字（覆盖 1~99，够用） */
function cnToNum(s) {
  if (!s) return 0;
  if (/^[0-9]+$/.test(s)) return Number(s);
  let total = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch === '十') {
      total += (cur || 1) * 10;
      cur = 0;
    } else if (ch === '百') {
      total += (cur || 1) * 100;
      cur = 0;
    } else if (CN_NUM[ch] !== undefined) {
      cur = CN_NUM[ch];
    }
  }
  return total + cur;
}

/** 从场景头内部文本里抽 内/外 与 日/夜 */
function parseSceneMeta(raw) {
  const text = String(raw || '').trim();
  const interior = /内/.test(text) ? '内' : (/外/.test(text) ? '外' : '');
  let time = '';
  if (/日|白天|清晨|早晨|上午|中午|下午|黄昏/.test(text)) time = '日';
  if (/夜|晚上|深夜|凌晨|傍晚/.test(text)) time = '夜';
  // 去掉地点后的内外/日夜标记，剩下的就是地点
  let location = text
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s*(内|外)\s*/g, ' ')
    .replace(/\s*(日|夜)\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // "地占 外 日" 这类写法：内外日夜可能在中间
  location = location.replace(/\b(内|外|日|夜)\b/g, '').replace(/\s+/g, ' ').trim();
  return { location: location || text, interior, time };
}

/** 台词括号三段：音色 / 情绪 / 说话方式（允许只写 1~3 段） */
function parseDialogueMeta(raw) {
  const parts = String(raw || '')
    .split(/[，,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    voice: parts[0] || '',
    emotion: parts[1] || '',
    manner: parts.slice(2).join('，') || '',
    raw: String(raw || '').trim(),
  };
}

function newScene(number, meta, rawHead) {
  return {
    number,
    location: meta.location || '',
    interior: meta.interior || '',
    time: meta.time || '',
    head: rawHead,
    lines: [],
  };
}

/**
 * 解析整篇剧本
 * @returns {{episodes: Array, stats: Object}}
 */
function parseScript(text) {
  const src = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = src.split('\n');

  const episodes = [];
  let ep = null;
  let scene = null;
  let flashbackDepth = 0;       // 【闪回】…【闪出】之间的声音行标为回忆声
  let pendingScreenText = null; // 已读到「（画面文字，…）」等待下一行的上屏内容
  let pendingVoiceCue = null;   // 已读到「NAME (V.O.)」这类提示行，等待下一行的声音正文

  const ensureEpisode = () => {
    if (!ep) {
      ep = { number: episodes.length + 1, title: '', raw_head: '', scenes: [], loose: [] };
      episodes.push(ep);
    }
    return ep;
  };
  const ensureScene = () => {
    const e = ensureEpisode();
    if (!scene) {
      scene = newScene(e.scenes.length + 1, { location: '', interior: '', time: '' }, '');
      e.scenes.push(scene);
    }
    return scene;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;

    // 0) 元素分类：先去 Markdown 包裹，再判定这一行是什么元素
    const el = elements.classifyLine(line);

    // 1) 集头
    if (el.kind === 'episode_head') {
      const mEp = el.text.match(EPISODE_HEAD);
      ep = {
        number: (mEp && cnToNum(mEp[1])) || episodes.length + 1,
        title: (mEp && mEp[2] || '').trim(),
        raw_head: el.text,
        scenes: [],
      };
      episodes.push(ep);
      scene = null;
      flashbackDepth = 0;
      pendingScreenText = null;
      pendingVoiceCue = null;
      continue;
    }

    // 1.5) 分隔线（--- / ***）：只是版式分隔，不产生元素
    if (el.kind === 'hr') continue;

    // 2) 结构标记（【闪回】【闪出】【画面文字】以外的转场/蒙太奇/淡入淡出等）：独立元素，
    //    只作边界保存，永不生成声音行。
    if (el.kind === 'structural') {
      const sc0 = ensureScene();
      sc0.lines.push({
        type: 'structural',
        structural: el.structural.kind,
        label: el.structural.label,
        text: el.structural.payload || '',
        raw,
      });
      if (el.structural.kind === 'flashback_start') flashbackDepth += 1;
      else if (el.structural.kind === 'flashback_end') flashbackDepth = Math.max(0, flashbackDepth - 1);
      pendingScreenText = null;
      pendingVoiceCue = null;
      continue;
    }

    // 2.2) 画面文字/字幕/标题卡：独立元素，内容保留，不属于声音。
    if (el.kind === 'screen_text') {
      const sc0 = ensureScene();
      const st = el.screenText;
      let content = String(st.payload || '').trim();
      let consumed = [raw];
      if (!content) {
        const got = elements.collectScreenTextContent(lines, i);
        if (got.content) {
          content = got.content;
          consumed = [raw, ...lines.slice(i + 1, got.endIndex + 1)];
          i = got.endIndex;
        }
      }
      content = content.replace(/^["“「『']+|["”』」']+$/g, '').replace(/^[【\[]|[】\]]$/g, '').trim();
      if (content) {
        sc0.lines.push({ type: 'screen_text', text: content, style: st.style || '', raw: consumed.join('\n') });
      } else {
        // 画面文字后面没有内容 → 识别异常，保留原始行，不静默吞掉
        sc0.lines.push({ type: 'screen_text_error', text: '', style: st.style || '', reason: 'EMPTY', raw });
      }
      pendingScreenText = null;
      pendingVoiceCue = null;
      continue;
    }

    // 3) 场景头
    if (el.kind === 'scene_head') {
      const mSc = el.text.match(SCENE_HEAD);
      const mScLoose = !mSc ? el.text.match(SCENE_HEAD_LOOSE) : null;
      const body = (mSc ? mSc[2] : (mScLoose ? mScLoose[1] : el.text)) || '';
      const meta = parseSceneMeta(body);
      const e = ensureEpisode();
      scene = newScene(mSc && mSc[1] ? cnToNum(mSc[1]) : e.scenes.length + 1, meta, el.text);
      e.scenes.push(scene);
      flashbackDepth = 0;
      pendingScreenText = null;
      pendingVoiceCue = null;
      continue;
    }

    // 人物表是角色档案行，不是场景内容，避免解析器为它创建空场景。
    if (/^\s*人物表\s*[：:]/.test(el.text)) continue;

    const sc = ensureScene();

    // 3.5) 音效/环境声：独立元素，不是台词
    if (el.kind === 'sfx') {
      sc.lines.push({ type: 'sfx', label: el.sfx.label, text: el.sfx.payload || '', raw });
      continue;
    }

    // 2.5) 独立提示行 → 按元素配对内容：
    //      同一行冒号后的文字，或下一行起，直到空行、下一个提示行、场景标题、结构标记为止；
    //      多行合并，括号说明保留为说明。内容为空/等于标签/只有标记时标「识别异常」，绝不编造内容。
    if (el.kind === 'cue') {
      let cueHit = null;
      for (const cue of VOICE_CUE_RE) {
        let re;
        try { re = new RegExp(cue.pattern, cue.flags || ''); } catch (e) { continue; }
        const m = el.text.match(re);
        if (!m) continue;
        if (cue.type === 'dialogue') break; // 普通角色提示（对白），不是声音行
        cueHit = {
          type: cue.type, sub_type: cue.sub_type || '',
          speaker: (el.cue.speaker || m[1] || '').trim(),
          marker: cue.marker || voiceLine.markerForType(cue.type, cue.sub_type),
        };
        break;
      }
      if (!cueHit) {
        const cls = voiceLine.classifyMeta(el.cue.meta, '');
        if (cls.type && cls.type !== 'dialogue') {
          cueHit = { type: cls.type, sub_type: cls.sub_type || '', speaker: el.cue.speaker, marker: cls.marker };
        }
      }
      const pair = elements.collectCueContent(lines, i, '');
      const v = elements.validateVoiceContent(pair.content, { cueLine: el.text, speaker: (cueHit && cueHit.speaker) || el.cue.speaker });
      const rawBlock = [raw, ...lines.slice(i + 1, pair.endIndex + 1)].join('\n');
      if (cueHit) {
        if (v.ok) {
          let sub = cueHit.sub_type || (cueHit.type === 'voice_over' ? voiceLine.inferSubTypeFromText(v.text) : '');
          if (flashbackDepth > 0 && cueHit.type === 'voice_over' && (!sub || sub === 'unclear' || sub === 'inner_monologue')) sub = 'flashback_voice';
          sc.lines.push({
            type: 'dialogue',
            voice_type: cueHit.type,
            voice_sub_type: sub,
            source_marker: cueHit.marker,
            speaker: cueHit.speaker,
            voice: '',
            emotion: '',
            manner: '',
            raw_meta: '',
            text: v.text,
            in_flashback: flashbackDepth > 0,
            raw: rawBlock,
          });
        } else {
          sc.lines.push({
            type: 'voice_error', voice_type: cueHit.type, voice_sub_type: cueHit.sub_type || '',
            source_marker: cueHit.marker, speaker: cueHit.speaker, reason: v.reason, raw,
          });
        }
      } else if (v.ok) {
        // 普通角色提示行 + 内容 → 对白
        sc.lines.push({
          type: 'dialogue', voice_type: 'dialogue', voice_sub_type: '', source_marker: '',
          speaker: el.cue.speaker, voice: '', emotion: '', manner: '', raw_meta: el.cue.meta || '',
          text: v.text, raw: rawBlock,
        });
      } else {
        sc.lines.push({
          type: 'voice_error', voice_type: '', voice_sub_type: '', source_marker: '',
          speaker: el.cue.speaker, reason: v.reason, raw,
        });
      }
      i = Math.max(i, pair.endIndex);
      continue;
    }

    // 3) 动作行
    if (el.kind === 'action' && /^[▲△]/.test(line)) {
      sc.lines.push({ type: 'action', text: el.text.replace(/^[▲△]/, '').trim(), raw });
      continue;
    }

    // 5) 台词（含画外音 V.O. / 画外说话 O.S.：类型与子类型分开存，旧数据兼容）
    //    支持：角色名（标记）："台词"、角色名（标记）：台词（无引号）、Markdown 包裹的角色名。
    if (el.kind === 'dialogue' && el.dialogue) {
      const d = el.dialogue;
      const meta = voiceLine.classifyMeta(d.meta, d.text);
      let sub = meta.sub_type || (meta.type === 'voice_over' ? voiceLine.inferSubTypeFromText(d.text) : '');
      if (flashbackDepth > 0 && meta.type === 'voice_over' && (!sub || sub === 'unclear' || sub === 'inner_monologue')) sub = 'flashback_voice';
      const v = elements.validateVoiceContent(d.text, { cueLine: el.text, speaker: d.speaker });
      if (!v.ok) {
        sc.lines.push({ type: 'voice_error', voice_type: meta.type || 'dialogue', voice_sub_type: sub, source_marker: meta.marker || '', speaker: d.speaker, reason: v.reason, raw });
        continue;
      }
      sc.lines.push({
        type: 'dialogue',
        voice_type: meta.type || 'dialogue',
        voice_sub_type: sub,
        source_marker: meta.marker || '',
        speaker: d.speaker,
        ...parseDialogueMeta(d.meta),
        text: v.text,
        in_flashback: flashbackDepth > 0,
        raw,
      });
      continue;
    }

    const mDlgParen = line.match(DIALOGUE_PAREN);
    if (mDlgParen) {
      const meta = voiceLine.classifyMeta(mDlgParen[2], mDlgParen[3]);
      const v = elements.validateVoiceContent(mDlgParen[3], { cueLine: el.text, speaker: mDlgParen[1].trim() });
      if (!v.ok) {
        sc.lines.push({ type: 'voice_error', voice_type: meta.type || 'dialogue', voice_sub_type: meta.sub_type || '', source_marker: meta.marker || '', speaker: mDlgParen[1].trim(), reason: v.reason, raw });
        continue;
      }
      let sub = meta.sub_type || (meta.type === 'voice_over' ? voiceLine.inferSubTypeFromText(v.text) : '');
      if (flashbackDepth > 0 && meta.type === 'voice_over' && (!sub || sub === 'unclear' || sub === 'inner_monologue')) sub = 'flashback_voice';
      sc.lines.push({
        type: 'dialogue',
        voice_type: meta.type || 'dialogue',
        voice_sub_type: sub,
        source_marker: meta.marker || '',
        speaker: mDlgParen[1].trim(),
        ...parseDialogueMeta(mDlgParen[2]),
        text: v.text,
        in_flashback: flashbackDepth > 0,
        raw,
      });
      continue;
    }
    const mDlgPlain = line.match(DIALOGUE_PLAIN);
    if (mDlgPlain) {
      sc.lines.push({
        type: 'dialogue',
        voice_type: 'dialogue',
        voice_sub_type: '',
        source_marker: '',
        speaker: mDlgPlain[1].trim(),
        voice: '',
        emotion: '',
        manner: '',
        raw_meta: '',
        text: mDlgPlain[2].trim(),
        raw,
      });
      continue;
    }

    // 6) 纯括号行 → 注释（画面文字以外的括号说明）
    if (el.kind === 'note') {
      sc.lines.push({ type: 'note', text: el.text.replace(/^[（(]|[）)]$/g, '').trim(), raw });
      continue;
    }

    // 7) 剩余：无 ▲ 的散文动作段（B 型剧本）
    sc.lines.push({ type: 'action', text: el.text || line, raw });
  }

  // 收尾：B 型场景头缺内外日夜时，从首句「日，外。」补
  for (const e of episodes) {
    for (const s of e.scenes) {
      if (s.interior && s.time) continue;
      const first = s.lines.find((l) => l.type === 'action');
      if (!first) continue;
      const head = first.text.slice(0, 12);
      if (!s.time && /[日昼]/.test(head)) s.time = '日';
      if (!s.time && /夜/.test(head)) s.time = '夜';
      if (!s.interior && /外[。，,.]/.test(head)) s.interior = '外';
      if (!s.interior && /内[。，,.]/.test(head)) s.interior = '内';
      // 去掉首句里的「日，外。」标记，避免进入画面描述
      first.text = first.text.replace(/^[日夜][，,]\s*[内外][。，,.]?\s*/, '').trim() || first.text;
    }
  }

  // 顺序与锚点：每条元素带集号/场景号/全篇顺序号；声音行额外带前后元素锚点。
  // 这样「声音行列表」与「正文」来自同一份数据，且默认就是剧本原文顺序，不按人物归堆。
  let order = 0;
  for (const e of episodes) {
    let sceneSeq = 0;
    for (const s of e.scenes) {
      sceneSeq += 1;
      s.scene_index = sceneSeq;
      s.lines.forEach((l, idx) => {
        order += 1;
        l.order = order;
        l.episode = e.number;
        l.scene_number = s.number;
        l.index_in_scene = idx + 1;
      });
      s.lines.forEach((l, idx) => {
        if (l.type !== 'dialogue' || !l.voice_type || l.voice_type === 'dialogue') return;
        const prev = s.lines[idx - 1];
        const next = s.lines[idx + 1];
        l.anchor_prev = prev ? `${prev.type}:${String(prev.text || prev.label || '').slice(0, 24)}` : '';
        l.anchor_next = next ? `${next.type}:${String(next.text || next.label || '').slice(0, 24)}` : '';
      });
    }
  }

  return { episodes, stats: scriptStats(episodes) };
}

/** 声音行列表（按原文顺序；供页面/接口复用，与正文同源） */
function listVoiceLines(parsed) {
  const out = [];
  for (const e of (parsed && parsed.episodes) || []) {
    for (const s of e.scenes || []) {
      for (const l of s.lines || []) {
        if (l.type !== 'dialogue') continue;
        if (!l.voice_type || l.voice_type === 'dialogue') continue;
        out.push({
          episode: l.episode != null ? l.episode : e.number,
          scene_number: l.scene_number != null ? l.scene_number : s.number,
          order: l.order || 0,
          type: l.voice_type,
          sub_type: l.voice_sub_type || '',
          speaker: l.speaker || '',
          text: l.text || '',
          source_marker: l.source_marker || '',
          in_flashback: !!l.in_flashback,
          anchor_prev: l.anchor_prev || '',
          anchor_next: l.anchor_next || '',
          status: 'assigned',
        });
      }
    }
  }
  return out.sort((a, b) => a.order - b.order);
}

/** 统计：场次数、台词数、可见字数 */
function scriptStats(episodes) {
  let scenes = 0;
  let lines = 0;
  let dialogues = 0;
  let visibleChars = 0;
  let voiceErrors = 0;
  let structural = 0;
  let screenTexts = 0;
  const voices = {};
  for (const e of episodes) {
    scenes += e.scenes.length;
    for (const s of e.scenes) {
      lines += s.lines.length;
      for (const l of s.lines) {
        if (l.type === 'dialogue') {
          dialogues += 1;
          // 统计键：画外音按子类型（内心独白/旁白/远端/回忆/未定）分桶，其余按类型；
          // 旧数据只有 voice_type（inner_monologue/narration）时也能直接归桶。
          const key = l.voice_sub_type || (l.voice_type && l.voice_type !== 'dialogue' ? l.voice_type : 'dialogue');
          voices[key] = (voices[key] || 0) + 1;
        }
        if (l.type === 'voice_error' || l.type === 'screen_text_error') voiceErrors += 1;
        if (l.type === 'structural') structural += 1;
        if (l.type === 'screen_text') screenTexts += 1;
        if (l.type === 'action' || l.type === 'dialogue' || l.type === 'screen_text') {
          visibleChars += String(l.text || '').length;
        }
      }
    }
  }
  const voiceLines = (voices.inner_monologue || 0) + (voices.voice_over || 0) + (voices.off_screen || 0)
    + (voices.narration || 0) + (voices.remote_voice || 0) + (voices.flashback_voice || 0) + (voices.unclear || 0);
  return { episodes: episodes.length, scenes, lines, dialogues, voiceLines, voices, visibleChars, voiceErrors, structural, screenTexts };
}

/**
 * 把单个场景还原成文本块（分镜生成时按场喂给模型）
 */
function sceneToText(scene) {
  const head = scene.head
    || `【场景${scene.number}：${scene.location} ${scene.interior} ${scene.time}】`.replace(/\s+/g, ' ').replace(' 】', '】');
  const out = [head];
  for (const l of scene.lines) {
    if (l.type === 'action') out.push(`▲${l.text}`);
    else if (l.type === 'dialogue') {
      let meta = l.raw_meta || [l.voice, l.emotion, l.manner].filter(Boolean).join('，');
      // 声音行（画外音 V.O./画外说话 O.S.）回写时必须带上标记，否则再次解析会退化成普通对白。
      if (l.voice_type && l.voice_type !== 'dialogue') {
        const cls = voiceLine.classifyMeta(meta, l.text);
        if (!cls.type) {
          meta = [meta, l.source_marker || voiceLine.markerForType(l.voice_type, l.voice_sub_type)].filter(Boolean).join('，');
        }
      }
      out.push(meta ? `${l.speaker}（${meta}）："${l.text}"` : `${l.speaker}："${l.text}"`);
    } else if (l.type === 'screen_text') out.push(l.style ? `（画面文字，${l.style}）\n"${l.text}"` : `（画面文字）\n"${l.text}"`);
    else if (l.type === 'screen_text_error') out.push(l.style ? `（画面文字，${l.style}）` : '（画面文字）');
    else if (l.type === 'structural') out.push(`【${l.label}${l.text ? '：' + l.text : ''}】`);
    else if (l.type === 'sfx') out.push(`（${l.label}${l.text ? '：' + l.text : ''}）`);
    else if (l.type === 'voice_error') out.push(l.raw || `${l.speaker || ''}（识别异常）`);
    else if (l.type === 'note') out.push(`（${l.text}）`);
  }
  return out.join('\n');
}

/** 整集还原成文本 */
function episodeToText(ep) {
  const head = ep.raw_head || `第${ep.number}集《${ep.title || '未命名'}》`;
  return [head, ...ep.scenes.map(sceneToText)].join('\n');
}

/** 整篇还原成文本 */
function scriptToText(parsed) {
  return (parsed.episodes || []).map(episodeToText).join('\n\n');
}

/**
 * 抽出剧本中出现的角色名（按出现顺序，含出场集）
 * 只认台词说话人；动作行里的名字不可靠，不参与。
 */
function collectSpeakers(parsed) {
  const map = new Map();
  for (const ep of parsed.episodes || []) {
    const eCode = `E${String(ep.number).padStart(2, '0')}`;
    for (const sc of ep.scenes) {
      for (const l of sc.lines) {
        if (l.type !== 'dialogue') continue;
        const name = String(l.speaker || '').replace(/[（(].*$/, '').trim();
        if (!name) continue;
        if (!map.has(name)) map.set(name, { name, episodes: new Set(), scenes: 0 });
        const item = map.get(name);
        item.episodes.add(eCode);
        item.scenes += 1;
      }
    }
  }
  return [...map.values()].map((v) => ({ name: v.name, episodes: [...v.episodes], scenes: v.scenes }));
}

/**
 * 剧本紧凑化：喂给"资产提取"时用，去掉空行与重复标记，保留全部可见信息
 * maxChars 为 0 表示不截断
 */
function compactForPrompt(parsed, maxChars = 0) {
  const blocks = [];
  for (const ep of parsed.episodes || []) {
    blocks.push(`### 第${ep.number}集《${ep.title || ''}》`);
    for (const sc of ep.scenes) {
      blocks.push(`【场景${sc.number}：${sc.location} ${sc.interior} ${sc.time}】`.replace(/\s+/g, ' ').replace(' 】', '】'));
      for (const l of sc.lines) {
        if (l.type === 'action') blocks.push(`▲${l.text}`);
        else if (l.type === 'dialogue') blocks.push(`${l.speaker}："${l.text}"`);
        else if (l.type === 'screen_text') blocks.push(`[上屏] ${l.text}`);
        else if (l.type === 'structural') blocks.push(`【${l.label}】`);
      }
    }
  }
  let text = blocks.join('\n');
  if (maxChars > 0 && text.length > maxChars) text = text.slice(0, maxChars) + '\n……（后文省略）';
  return text;
}

module.exports = {
  parseScript,
  scriptStats,
  listVoiceLines,
  sceneToText,
  episodeToText,
  scriptToText,
  collectSpeakers,
  compactForPrompt,
  cnToNum,
  parseSceneMeta,
};
