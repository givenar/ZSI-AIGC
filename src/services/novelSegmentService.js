/**
 * 小说分集规划服务（Novel Segmentation）
 *
 * 背景：旧实现是「一章 = 一集」的硬映射 + 用「第N章 / 「对话」」这类宽泛正则切章，
 * 结果把小说里的引号对话、拟声词当成章节标题，切成碎片；长章又塞不进一集，
 * 模型会自己输出「第2集/第3集」，与真实集号冲突，于是表现为「第一集的内容被分到第2、3、4集」。
 *
 * 本模块的职责边界：
 *   - 切章、切集的位置全部由**确定性规则**算出，可复现、可校对，不让模型决定边界。
 *   - AI 只负责「给已经切好的集起标题、写摘要、标钩子」这类语义补充。
 *
 * 核心概念：
 *   chapter  = 章节（小说自带的结构）
 *   unit     = 切分单元（整章，或长章按段落切开后的片段）
 *   episode  = 短剧的一集（1~N 个 unit 组成，控制在每集 targetChars 原著字数左右）
 */

/* ------------------------------------------------------------------ *
 * 基础工具
 * ------------------------------------------------------------------ */

/** 字数：去掉所有空白后的字符数（中文场景比 length 更接近真实体量） */
function countChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

function normalizeNewlines(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/* ------------------------------------------------------------------ *
 * 一、章节检测
 * ------------------------------------------------------------------ */

/** 行尾标点：出现这些说明是句子/对话，不是标题 */
const SENTENCE_END = /[。！？；，、：…—···"'"'）)】」』]$/;
/** 行内含这些，基本不可能是标题 */
const INLINE_PUNCT = /[，。！？；：、（）()「」『』【】《》""'']/;

/** 不带 # 的纯文本章节头 */
const PLAIN_HEAD_RE = /^第\s*[零一二三四五六七八九十百千两0-9０-９]+\s*[章节回卷话集]\s*[、.．:：]?\s*(.*)$/;
/** Markdown 标题：## 第1章 囚车 / # 第一章 */
const MD_HEAD_RE = /^#{1,6}\s*(第\s*[零一二三四五六七八九十百千两0-9０-９]+\s*[章节回卷话集]\s*[、.．:：]?\s*.*)$/;
/** Markdown 裸标题：## 囚车 */
const MD_BARE_RE = /^#{1,6}\s+(.{1,40})$/;
/** 英文 */
const EN_HEAD_RE = /^(chapter|part|episode)\s+\d+\b/i;
/** 特殊章节名 */
const SPECIAL_HEAD_RE = /^(序章|序言|楔子|引子|前言|尾声|结局|后记|番外)(\s|[:：、]|$)/;
/** 目录行 / 分隔线，直接跳过 */
const SKIP_LINE_RE = /^(?:[-=_*~—]{3,}|\.{3,}|\d+\s*\/\s*\d+)$/;

/**
 * 判断某一行是否可能是章节标题。
 * 返回 { isHead, title, confidence } —— 弱规则需要置信度达标才算。
 */
function judgeHeadLine(line, ctx) {
  const t = String(line || '').trim();
  if (!t) return { isHead: false };

  // 硬排除：对话、场景头、标注、句子
  if (/^[「『（(【]/.test(t)) return { isHead: false };
  if (SENTENCE_END.test(t)) return { isHead: false };
  if (t.length > 40) return { isHead: false };

  // 强规则：Markdown + 第N章
  let m = t.match(MD_HEAD_RE);
  if (m) {
    const title = m[1].replace(/^[*_\s]+|[*_\s]+$/g, '').trim();
    return { isHead: true, title: title || t, confidence: 99, strong: true };
  }
  // 强规则：纯文本 第N章
  m = t.match(PLAIN_HEAD_RE);
  if (m) {
    const tail = (m[1] || '').replace(/^[*_\s]+|[*_\s]+$/g, '').trim();
    // 「第一章讲述了他……」这种把标题写成句子的情况，靠 SENTENCE_END 已排除
    return { isHead: true, title: t, confidence: 95, strong: true };
  }
  // 强规则：英文
  if (EN_HEAD_RE.test(t)) return { isHead: true, title: t, confidence: 90, strong: true };
  // 强规则：序章 / 楔子 / 番外
  if (SPECIAL_HEAD_RE.test(t)) return { isHead: true, title: t, confidence: 92, strong: true };

  // 弱规则：Markdown 裸标题 ## 囚车
  m = t.match(MD_BARE_RE);
  if (m) {
    const title = m[1].replace(/^[*_\s]+|[*_\s]+$/g, '').trim();
    if (!title || title.length > 20 || INLINE_PUNCT.test(title)) return { isHead: false };
    let score = 6;
    if (ctx.prevBlank) score += 2;
    if (ctx.nextBlank) score += 2;
    return { isHead: score >= 6, title, confidence: score * 10, strong: true };
  }

  // 弱规则：纯数字编号 1、囚车 / 1. 囚车
  m = t.match(/^(\d{1,4})\s*[、.．]?\s*(\S.{0,18})$/);
  if (m) {
    const rest = m[2].trim();
    if (!rest || INLINE_PUNCT.test(rest)) return { isHead: false };
    let score = 0;
    if (ctx.prevBlank) score += 3;
    if (ctx.nextBlank) score += 2;
    if (rest.length <= 12) score += 2;
    if (/^[第0-9]/.test(rest)) score += 1;
    // 需要「前面空行 + 后面空行」这类排版证据，避免把正文列表切成章
    const ok = score >= 6 && ctx.prevBlank && (ctx.nextBlank || rest.length <= 10);
    return { isHead: ok, title: t, confidence: score * 10 };
  }

  return { isHead: false };
}

/**
 * 把正文按空行切成段落；超长段落再按句末标点二次切分。
 * 返回段落数组（已 trim，已去空）。
 */
function splitParagraphs(text, { maxParaChars = 800 } = {}) {
  const raw = normalizeNewlines(text)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const out = [];
  for (const p of raw) {
    if (countChars(p) <= maxParaChars) {
      out.push(p);
      continue;
    }
    // 长段落：按句末标点切，尽量不切断对话
    const sentences = p.split(/(?<=[。！？…」』"])\s*/).filter(Boolean);
    let buf = '';
    for (const s of sentences) {
      if (buf && countChars(buf) + countChars(s) > maxParaChars) {
        out.push(buf.trim());
        buf = s;
      } else {
        buf += s;
      }
    }
    if (buf.trim()) out.push(buf.trim());
  }
  return out.length ? out : [String(text || '').trim()].filter(Boolean);
}

/**
 * 章节检测主函数
 * @returns {{ chapters: Array<{index,title,content,chars,paragraphs,synthetic}> , hasHeads: boolean }}
 */
function splitChapters(text, { fallbackChunkChars = 2500 } = {}) {
  const src = normalizeNewlines(text).trim();
  if (!src) return { chapters: [], hasHeads: false };

  const lines = src.split('\n');
  const marks = []; // { lineIdx, title }

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t || SKIP_LINE_RE.test(t)) continue;
    const veredict = judgeHeadLine(t, {
      prevBlank: i === 0 || !lines[i - 1].trim(),
      nextBlank: i === lines.length - 1 || !lines[i + 1].trim(),
    });
    if (veredict.isHead) marks.push({ lineIdx: i, title: veredict.title });
  }

  // 没有任何章节头 → 按段落聚合成等长块，避免整本变一章
  if (marks.length === 0) {
    const paragraphs = splitParagraphs(src, { maxParaChars: 1200 });
    const chunks = [];
    let buf = [];
    let bufChars = 0;
    for (const p of paragraphs) {
      buf.push(p);
      bufChars += countChars(p);
      if (bufChars >= fallbackChunkChars) {
        chunks.push(buf);
        buf = [];
        bufChars = 0;
      }
    }
    if (buf.length) chunks.push(buf);

    return {
      hasHeads: false,
      chapters: chunks.map((ps, idx) => ({
        index: idx + 1,
        title: `第${idx + 1}部分`,
        content: ps.join('\n\n'),
        chars: countChars(ps.join('\n\n')),
        paragraphs: ps,
        synthetic: true,
      })),
    };
  }

  const chapters = [];
  // 第一个章节头之前的内容
  const preamble = lines.slice(0, marks[0].lineIdx).join('\n').trim();

  for (let k = 0; k < marks.length; k += 1) {
    const start = marks[k].lineIdx;
    const end = k + 1 < marks.length ? marks[k + 1].lineIdx : lines.length;
    // 正文从标题下一行开始
    const body = lines.slice(start + 1, end).join('\n').trim();
    // 标题行本身可能带正文（「第1章 囚车」后面直接跟内容），保留标题原文即可
    const content = body;
    if (!content && k + 1 < marks.length) continue; // 空章节（如只有标题），跳过
    const paragraphs = splitParagraphs(content);
    chapters.push({
      index: chapters.length + 1,
      title: marks[k].title,
      content,
      chars: countChars(content),
      paragraphs,
      synthetic: false,
    });
  }

  // 前言：够长就单独成章，否则并入第一章开头
  const preChars = countChars(preamble);
  if (preChars >= 200) {
    const paragraphs = splitParagraphs(preamble);
    chapters.unshift({
      index: 1,
      title: '序',
      content: preamble,
      chars: preChars,
      paragraphs,
      synthetic: false,
    });
    chapters.forEach((c, i) => { c.index = i + 1; });
  } else if (preChars > 0 && chapters.length) {
    chapters[0].content = `${preamble}\n\n${chapters[0].content}`.trim();
    chapters[0].paragraphs = splitParagraphs(chapters[0].content);
    chapters[0].chars = countChars(chapters[0].content);
  }

  return { hasHeads: true, chapters };
}

/* ------------------------------------------------------------------ *
 * 二、分集规划
 * ------------------------------------------------------------------ */

/**
 * 把一章按段落切成若干 unit。
 *
 * 切法：先算这一章该分几块（n = round(chars / targetChars)，至少 2），
 * 再让每块的目标字数 = chars / n，按段落贪心逼近。
 * 这样切口均匀，不会出现「第一块 2300、第二块 1200」这种一头沉的分配。
 */
function splitChapterIntoUnits(chapter, targetChars) {
  const total = chapter.chars || 0;
  const n = Math.max(2, Math.round(total / Math.max(1, targetChars)));
  const per = total / n;

  const units = [];
  let buf = [];
  let bufChars = 0;

  for (const p of chapter.paragraphs) {
    const pc = countChars(p);
    // 单段就超过单块目标 1.6 倍，独占一个 unit（否则会被硬塞，导致后面挤空）
    if (pc >= per * 1.6) {
      if (buf.length) {
        units.push({ paragraphs: buf, chars: bufChars });
        buf = [];
        bufChars = 0;
      }
      units.push({ paragraphs: [p], chars: pc });
      continue;
    }
    buf.push(p);
    bufChars += pc;
    if (bufChars >= per) {
      units.push({ paragraphs: buf, chars: bufChars });
      buf = [];
      bufChars = 0;
    }
  }
  if (buf.length) {
    // 尾块太薄时并回上一块，避免出现几百字的碎集
    const tailChars = bufChars;
    if (units.length && tailChars < per * 0.45) {
      const last = units[units.length - 1];
      last.paragraphs = last.paragraphs.concat(buf);
      last.chars += tailChars;
    } else {
      units.push({ paragraphs: buf, chars: tailChars });
    }
  }

  return units.map((u) => ({
    chapterIndex: chapter.index,
    chapterTitle: chapter.title,
    paragraphs: u.paragraphs,
    chars: u.chars,
    text: u.paragraphs.join('\n\n'),
  }));
}

/**
 * 分集规划
 *
 * 规则（按优先级）：
 *   1. 一章体量在 [minChars, maxChars] 内 → 一章一集（最符合小说改编习惯，边界最干净）
 *   2. 一章 < minChars → 与后一章合并，合并后不超过 maxChars
 *   3. 一章 > maxChars → 按段落切成多个 unit，按 unit 边界分集
 *   4. 无论哪种情况，绝不把一个 unit 拆到两集（保证不重复、不丢内容）
 *
 * @returns {Array<{episode,title,chars,sources,text,chapterTitles}>}
 */
function planEpisodes(chapters, {
  targetChars = 2200,
  minChars = 1200,
  maxChars = 3400,
} = {}) {
  if (!chapters || !chapters.length) return [];

  // 先展开成 unit 序列
  // 长章判定带 20% 容忍度：略超上限也整章一集，硬拆反而把情节切断、留下碎片集
  const hardMax = Math.round(maxChars * 1.2);
  const units = [];
  for (const ch of chapters) {
    if (ch.chars > hardMax) {
      units.push(...splitChapterIntoUnits(ch, targetChars));
    } else {
      units.push({
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        paragraphs: ch.paragraphs,
        chars: ch.chars,
        text: ch.content,
        wholeChapter: true,
      });
    }
  }

  // 贪心合并
  const groups = [];
  let buf = [];
  let bufChars = 0;

  const flush = () => {
    if (!buf.length) return;
    groups.push({ units: buf, chars: bufChars });
    buf = [];
    bufChars = 0;
  };

  for (const u of units) {
    if (!buf.length) {
      buf = [u];
      bufChars = u.chars;
      continue;
    }
    const wouldBe = bufChars + u.chars;
    // 合并后不超上限，且当前还没到舒适下限 → 继续合并
    if (wouldBe <= maxChars && bufChars < minChars) {
      buf.push(u);
      bufChars = wouldBe;
    } else {
      flush();
      buf = [u];
      bufChars = u.chars;
    }
  }
  flush();

  // 收尾：最后一集过短时并回上一集（若合得上）
  if (groups.length >= 2) {
    const last = groups[groups.length - 1];
    const prev = groups[groups.length - 2];
    if (last.chars < minChars * 0.6 && prev.chars + last.chars <= maxChars * 1.15) {
      prev.units.push(...last.units);
      prev.chars += last.chars;
      groups.pop();
    }
  }

  return groups.map((g, i) => {
    const texts = g.units.map((u) => u.text).filter(Boolean);
    const chapterTitles = [...new Set(g.units.map((u) => u.chapterTitle).filter(Boolean))];
    return {
      episode: i + 1,
      // 默认标题：单章成集用章节名，跨章用第一章名
      title: chapterTitles[0] || `第${i + 1}集`,
      chars: g.chars,
      chapterTitles,
      sources: g.units.map((u) => ({
        chapter_index: u.chapterIndex,
        chapter_title: u.chapterTitle,
        chars: u.chars,
      })),
      text: texts.join('\n\n'),
    };
  });
}

/* ------------------------------------------------------------------ *
 * 三、校验
 * ------------------------------------------------------------------ */

/**
 * 校验分集规划是否自洽：不重复、不丢失
 */
function validatePlan(chapters, plans) {
  const problems = [];
  const totalChars = chapters.reduce((s, c) => s + c.chars, 0);
  const planChars = plans.reduce((s, p) => s + p.chars, 0);

  // 逐字比对（去空白）确认覆盖完整
  const srcAll = chapters.map((c) => String(c.content || '').replace(/\s+/g, '')).join('');
  const planAll = plans.map((p) => String(p.text || '').replace(/\s+/g, '')).join('');
  if (srcAll !== planAll) {
    problems.push({
      code: 'CONTENT_MISMATCH',
      message: '分集正文与原文章节不完全一致',
      src_chars: srcAll.length,
      plan_chars: planAll.length,
    });
  }
  if (Math.abs(totalChars - planChars) > 0) {
    problems.push({
      code: 'CHARS_DRIFT',
      message: '字数统计存在偏差',
      total_chars: totalChars,
      plan_chars: planChars,
    });
  }
  for (const p of plans) {
    if (p.chars < 300) {
      problems.push({
        code: 'EPISODE_TOO_SHORT',
        message: `第${p.episode}集只有 ${p.chars} 字，可能是断章`,
        episode: p.episode,
        chars: p.chars,
      });
    }
  }
  return { ok: problems.length === 0, problems };
}

module.exports = {
  countChars,
  normalizeNewlines,
  splitParagraphs,
  judgeHeadLine,
  splitChapters,
  splitChapterIntoUnits,
  planEpisodes,
  validatePlan,
};
