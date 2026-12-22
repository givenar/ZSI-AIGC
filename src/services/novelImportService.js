/**
 * 小说 / 长文 导入服务
 *
 * 流程（两阶段，切分位置由规则决定，AI 不碰边界）：
 *   1. 切章      splitChapters         —— 识别「第N章 / Markdown / Chapter」，排除对话与拟声词误伤
 *   2. 分集规划  planEpisodes          —— 按原著字数预算切集，优先章节边界，短章合并、长章均分
 *   3. （可选）分集命名 nameEpisodes   —— AI 只补标题/摘要/钩子
 *   4. （可选）逐集改写 summarizeEpisodeToScript —— 每集单独调用，强约束「只写这一集」
 *
 * 旧实现的问题（已修）：
 *   - 「一章 = 一集」硬映射，长章塞不下时模型自己输出第2、3、4集，集号冲突
 *   - 章节正则把 「对话」 和 「咚！」 这类拟声词当标题，切成碎片
 *   - 不支持 Markdown 标题，整本书变成一章
 *   - AI 失败时把原文前 500 字当剧本塞进去
 */
const aiClient = require('./aiClient');
const promptContracts = require('./promptContracts');
const remoteConfig = require('./remoteConfig');
const scriptContract = require('./scriptContract');
const segment = require('./novelSegmentService');
const voiceTag = require('./voiceTag');
const skillPack = require('./skillPackService');
const { safeParseAIJSON } = require('../utils/safeJson');

/**
 * 集头行：「第N集」单独成行，或后面紧跟标题分隔符（《【（·:：-—）或空格再跟标题。
 * 整行不超过 40 字。
 *
 * 必须严格要求分隔符，否则「第3集，我们走着瞧」这类台词、
 * 「第1集完」这类完结标记都会被误判成集头，把正文拦腰砍断。
 */
const EPISODE_HEAD_RE = /^[ \t]*第\s*([0-9０-９零一二三四五六七八九十百]+)\s*集(?:[ \t]*$|[ \t]*[《【\[（(·:：\-—][^\n]{0,40}$|[ \t]+[^\n]{0,40}$)/;

/** 中文数字转阿拉伯（只处理 1~99，够用于集号） */
function cnToNumber(s) {
  const str = String(s || '').trim();
  if (/^[0-9０-９]+$/.test(str)) return Number(str.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)));
  const map = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (str === '十') return 10;
  const m = str.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? map[m[1]] : 1) * 10 + (m[2] ? map[m[2]] : 0);
  if (str.length === 1) return map[str] ?? 0;
  return Number(str) || 0;
}

/** 从文本里抽出所有集头行（行号 + 集号 + 整行原文） */
function findEpisodeHeads(text) {
  const lines = segment.normalizeNewlines(text).split('\n');
  const heads = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(EPISODE_HEAD_RE);
    // 「第3集完」这类完结标记不是集头
    if (m && !END_MARK_RE.test(lines[i].trim())) heads.push({ lineIdx: i, number: cnToNumber(m[1]), raw: lines[i].trim() });
  }
  return { lines, heads };
}

/**
 * 尾注特征：模型常在正文末尾追加「自审 / 改写说明 / 本章说明：约2200字…」这类元信息。
 * 这些内容一旦入正文，会变成台词被送去分镜，必须清掉。
 * 只收「明显属于元信息」的词，避免误伤正文里「注：」「说明：」式的旁白。
 */
const TRAILING_META_RE = /^[ \t>*_#\-]{0,8}(自审|自查|改写说明|创作说明|本章说明|本集说明|作者说明|剧情说明|分集说明|本集自检|生成说明)\s*[:：]/;
/** 完稿标记：单独一行的「（第一章完）」「【第1集完】」 */
const END_MARK_RE = /^[（(【\[]?\s*第\s*[0-9０-９零一二三四五六七八九十百]+\s*[章集回节]\s*(完|完稿|结束)\s*[）)】\]]?\s*$/;
/** 分隔线：--- / *** / === */
const HR_RE = /^[ \t]*([-—–*=_]\s*){3,}$/;

/**
 * 清掉正文末尾的模型元信息（自审段、完稿标记、尾部分隔线）。
 * 只在末尾 40 行内回溯，避免误伤正文中间带「注：」的段落。
 */
function stripTrailingMeta(text) {
  let lines = String(text || '').split('\n');
  const scanFrom = Math.max(0, lines.length - 40);
  for (let i = lines.length - 1; i >= scanFrom; i -= 1) {
    if (TRAILING_META_RE.test(lines[i].trim())) {
      lines = lines.slice(0, i);
      break;
    }
  }
  while (lines.length) {
    const last = lines[lines.length - 1].trim();
    if (!last || HR_RE.test(last) || END_MARK_RE.test(last)) { lines.pop(); continue; }
    break;
  }
  return lines.join('\n').trimEnd();
}

/** 从集头行里取标题：《xxx》 或 空格后的部分 */
function extractTitleFromHead(headLine, fallback) {
  const m = String(headLine || '').match(/《([^》]{1,20})》/);
  if (m) return m[1].trim();
  const after = String(headLine || '').replace(/^[ \t]*第\s*[0-9０-９零一二三四五六七八九十百]+\s*集/, '').trim();
  return after.replace(/^[《【\[（(]|[》】\]）)]$/g, '').trim() || fallback;
}

/**
 * 校正模型输出：确保「只有一集、集号正确」。
 *
 * 三种情况：
 *   A. 输出里有多个集头 → 只保留第一个集头到第二个集头之间的内容
 *      （模型擅自把一集内容拆成多集时，第一个集头之后的部分才是这一集的正身）
 *   B. 输出里有且只有一个集头，但集号不对 → 改写成正确集号
 *   C. 完全没有集头 → 补一个集头
 */
function normalizeEpisodeOutput(raw, { episodeNumber, episodeTitle }) {
  const text = segment.normalizeNewlines(raw).trim();
  const n = Math.max(1, Number(episodeNumber) || 1);
  const fallbackTitle = String(episodeTitle || '').trim() || `第${n}集`;
  const headLine = `第${n}集《${fallbackTitle}》`;

  if (!text) return { script: '', truncatedEpisodes: 0, fixed: false };

  const { lines, heads } = findEpisodeHeads(text);

  // C. 没有集头
  if (!heads.length) {
    const cleaned = stripTrailingMeta(text);
    return { script: `${headLine}\n${cleaned}`, title: fallbackTitle, truncatedEpisodes: 0, fixed: true, reason: 'NO_HEAD' };
  }

  const first = heads[0];
  const bodyStart = first.lineIdx + 1;

  // A. 多个集头 → 砍掉第二个集头及之后全部内容
  let bodyEnd = lines.length;
  let truncatedEpisodes = 0;
  if (heads.length > 1) {
    bodyEnd = heads[1].lineIdx;
    truncatedEpisodes = heads.length - 1;
  }

  const rawBody = lines.slice(bodyStart, bodyEnd).join('\n').replace(/^\s*\n/, '').trimEnd();
  // 尾注清洗：命中特征即采用（特征词已收紧，误伤概率极低）；清空时退回原文
  const cleanedBody = stripTrailingMeta(rawBody);
  const body = cleanedBody.trim() ? cleanedBody : rawBody;

  // B. 集号/标题校正：原集头里的标题若有内容就沿用，否则用规划标题
  const originalTitle = extractTitleFromHead(first.raw, '');
  const useTitle = originalTitle && originalTitle.length <= 12 ? originalTitle : fallbackTitle;
  const newHead = `第${n}集《${useTitle}》`;

  const fixed = newHead !== first.raw || truncatedEpisodes > 0;
  const metaStripped = rawBody.length - body.length;

  return {
    script: `${newHead}\n${body}`,
    title: useTitle,
    truncatedEpisodes,
    fixed,
    metaStripped: metaStripped > 0 ? metaStripped : 0,
    reason: truncatedEpisodes > 0 ? 'MULTI_HEAD_TRIMMED' : (newHead !== first.raw ? 'HEAD_REWRITTEN' : ''),
  };
}

/**
 * 单集改写：一次调用只负责一集
 */
async function summarizeEpisodeToScript(db, log, {
  dramaTitle,
  plan,
  prevSummary,
  episodeNumber,
  styleHint,
  onProgress,
}) {
  let userPrompt = promptContracts.buildScriptWriteUserPrompt({
    title: dramaTitle,
    chapterTitle: (plan.chapterTitles || []).join('、') || `第${episodeNumber}集对应段落`,
    chapterContent: plan.text,
    episodeNumber,
    episodeTitle: plan.title,
    prevSummary,
  });
  // 创作设定注入：画面/场景/人物外貌的语言倾向（对白不受影响）
  if (styleHint) {
    userPrompt += `\n\n【创作设定 · 仅影响画面描写，不影响对白】\n${styleHint}\n- 对白必须逐字保留原文，不因风格改变措辞。`;
  }

  // 专业方法包（剧本环节）：后台可单独启停，停用即回滚到接入前提示词。
  // R10：结构标记与顺序约束必须随调用下发，否则模型会把【闪回】【闪出】【画面文字】抹掉、
  // 或把同一人物的声音行堆到文末（云端提示词未更新时也能生效，规则通用、不含具体剧本内容）。
  const scriptStructureRule = '\n\n【结构标记必须保留】原文里的【闪回】【闪出】【画面文字】（以及 FLASHBACK / END FLASHBACK / CUT TO / SUPER / TITLE 等英文写法）必须原样保留成独立一行，不得删除、合并或改写；【画面文字】后面紧跟一行上屏文字（原文内容逐字保留）。\n【顺序】对白与画外音按原文出现顺序穿插在动作之间输出，不得把同一个人物的声音行集中到文末或开头。\n【不影响原有要求】画外音、内心独白、旁白仍必须保留，并在角色名后的括号标记里写明（如「角色（音色，旁白）："原文"」），不得因为上面的结构/顺序要求而省略。';
  const scriptSystemPrompt = skillPack.apply(db, 'script',
    remoteConfig.getPrompt('script_write_system', promptContracts.SCRIPT_WRITE_SYSTEM) + scriptStructureRule);

  // 透传流式进度（已生成字符数），供队列把「静默 5%」变成可见的实时进度。
  // silence_timeout 提到 120s：该通道首字延迟实测可达 77s，60s 会误判超时触发重试。
  const result = await aiClient.generateText(db, log, 'text', userPrompt,
    scriptSystemPrompt, {
    scene_key: 'novel_import',
    temperature: 0.7,
    min_max_tokens: 4000,
    silence_timeout_ms: 300000,
    ...(typeof onProgress === 'function'
      ? { streamCallback: (accumulated) => { try { onProgress(String(accumulated || '').length); } catch (_) {} } }
      : {}),
  });

  const text = String(result || '').trim();
  if (!text) throw new Error('模型返回空文本');

  const normalized = normalizeEpisodeOutput(text, {
    episodeNumber,
    episodeTitle: plan.title,
  });

  // 模型偶尔漏写音色或写成「清柔/苍老」这类音质词，落库前确定性补全。
  // 只改括号第一项，引号里的台词原文不动。
  const voiced = voiceTag.ensureDialogueVoiceTags(normalized.script);
  normalized.script = voiced.text;
  if (voiced.fixed) log.info('[小说导入] 台词音色已补全', { episode: episodeNumber, count: voiced.fixed });

  // 声音行兜底：模型仍可能把内心独白/旁白吞掉（尤其英文原文）。对原文再扫一遍标记，
  // 只补回「内容校验通过」的真实声音行，并按原文场景位置插回（不按人物归堆、不编造标签内容）。
  let voiceAdded = 0;
  try {
    const voiceLine = require('./voiceLineService');
    const scriptElements = require('./scriptElementService');
    const cov = voiceLine.coverageReport(plan.text, normalized.script);
    const markerOf = (m) => {
      if (m.type === 'off_screen') return '画外说话';
      if (m.sub_type === 'narration') return '旁白';
      if (m.sub_type === 'remote_voice') return '画外音·电话';
      if (m.sub_type === 'flashback_voice') return '画外音·回忆';
      return '内心独白';
    };
    const valid = [];
    let skipped = 0;
    for (const m of (cov.missing || [])) {
      if (m.source_marker === '自由间接引语候选') continue;
      const check = scriptElements.validateVoiceContent(m.text, { speaker: m.speaker });
      if (!check.ok) { skipped += 1; continue; } // 内容为空/只是标签/结构标记：不补，也不编造
      valid.push({ ...m, text: check.text });
    }
    if (valid.length) {
      const items = valid.slice(0, 20).map((m) => ({
        scene_index: scriptElements.sourceSceneIndexOf(plan.text, m.line_no) || 1,
        line_no: m.line_no || 0,
        line: `${m.speaker || '角色'}（${markerOf(m)}，未分配）："${m.text}"`,
      }));
      normalized.script = scriptElements.insertMissingVoiceLines(normalized.script, items);
      voiceAdded = items.length;
      log.warnw?.('[小说导入] 已补回被漏掉的声音行', { episode: episodeNumber, added: voiceAdded, skipped, missing: cov.missing.length });
    } else if (skipped) {
      log.warnw?.('[小说导入] 声音行兜底跳过无效内容', { episode: episodeNumber, skipped });
    }
  } catch (e) {
    log.warn('[小说导入] 声音行兜底失败', { episode: episodeNumber, error: e.message });
  }

  const parsed = scriptContract.parseScript(normalized.script);
  if (!parsed.stats.scenes) {
    log.warn('[小说导入] 生成结果没有场景头，可能不符合契约', {
      episode: episodeNumber,
      chars: normalized.script.length,
    });
  }

  return {
    script: normalized.script,
    title: normalized.title,
    stats: parsed.stats,
    truncatedEpisodes: normalized.truncatedEpisodes,
    fixed: normalized.fixed,
    reason: normalized.reason || '',
    voiceAdded,
  };
}

/**
 * 分集命名：切分已完成，AI 只补 title / summary / hook
 * 失败时返回 null，调用方用章节名兜底，不影响导入
 */
async function nameEpisodes(db, log, { title, plans }) {
  try {
    const userPrompt = promptContracts.buildEpisodeNamingUserPrompt({ title, episodes: plans });
    // 后台「分集命名·系统提示词」(episode_naming_system) 优先，未配置回退硬编码契约。
    const namingSystem = remoteConfig.getPrompt('episode_naming_system', promptContracts.EPISODE_NAMING_SYSTEM);
    const result = await aiClient.generateText(db, log, 'text', userPrompt, namingSystem, {
      scene_key: 'novel_import',
      temperature: 0.6,
      min_max_tokens: 3000,
    });
    const parsed = safeParseAIJSON(String(result || ''));
    const list = Array.isArray(parsed) ? parsed : (parsed && (parsed.episodes || parsed.data || parsed.list));
    if (!Array.isArray(list) || !list.length) throw new Error('返回不是数组');

    const byEpisode = new Map();
    for (const item of list) {
      const ep = Number(item.episode ?? item.ep ?? item.index);
      if (ep > 0) byEpisode.set(ep, item);
    }
    let hit = 0;
    for (const plan of plans) {
      const item = byEpisode.get(plan.episode);
      if (!item) continue;
      const t = String(item.title || '').trim();
      if (t && t.length <= 12) { plan.title = t; hit += 1; }
      if (item.summary) plan.summary = String(item.summary).trim();
      if (item.hook) plan.hook = String(item.hook).trim();
    }
    log.info('[小说导入] 分集命名完成', { hit, total: plans.length });
    return { ok: true, hit, total: plans.length };
  } catch (err) {
    log.warn('[小说导入] 分集命名失败，改用章节名', { error: err.message });
    return { ok: false, error: err.message };
  }
}

/**
 * 主入口
 * @param {object} opts
 *   text          小说正文
 *   title         作品名
 *   maxChapters   集数上限（默认 30）
 *   aiSummarize   是否用 AI 把每集改写成剧本
 *   targetChars   每集对应的原著字数（默认 2200）
 *   nameEpisodes  是否用 AI 给每集起名（aiSummarize 时会自动开启）
 * @returns {{ chapters, total, plan_meta }}
 */
async function importNovel(db, log, {
  text,
  title,
  maxChapters,
  aiSummarize,
  targetChars,
  nameEpisodes: doNaming,
  onProgress,
}) {
  const report = (payload) => {
    if (typeof onProgress === 'function') {
      try { onProgress(payload); } catch (e) { /* 进度回调不能影响主流程 */ }
    }
  };

  if (!text || !text.trim()) throw new Error('小说内容不能为空');

  // ---------- 1. 切章 ----------
  const { chapters, hasHeads } = segment.splitChapters(text);
  if (!chapters.length) throw new Error('未能从文本中解析出任何正文内容');

  // ---------- 2. 分集规划 ----------
  const plans = segment.planEpisodes(chapters, {
    targetChars: Number(targetChars) || 2200,
  });
  if (!plans.length) throw new Error('分集规划结果为空');

  // 完整性校验：不丢字、不重复
  const validation = segment.validatePlan(chapters, plans);

  // ---------- 3. 集数上限 ----------
  const limit = Math.max(1, Number(maxChapters) || 30);
  let selected = plans;
  let truncated = false;
  if (plans.length > limit) {
    selected = plans.slice(0, limit);
    truncated = true;
    log.warn('[小说导入] 集数超过上限，已截断', { planned: plans.length, limit });
  }

  // ---------- 4. 分集命名（可选） ----------
  const wantNaming = doNaming !== false && (aiSummarize || doNaming === true);
  let namingResult = null;
  if (wantNaming) {
    report({ phase: 'naming', done: 0, total: selected.length, message: '正在为各集起标题…' });
    namingResult = await nameEpisodes(db, log, { title, plans: selected });
  }

  // ---------- 5. 逐集产出 ----------
  const result = [];
  let prevSummary = '';

  report({
    phase: 'writing',
    done: 0,
    total: selected.length,
    message: aiSummarize ? `开始生成 1/${selected.length} 集…` : '正在切分原文…',
  });

  for (let i = 0; i < selected.length; i += 1) {
    const plan = selected[i];
    const idx = plan.episode;
    let script = plan.text;      // 不勾 AI 时直接输出原文切片（用户可先看分集结构）
    let failed = false;
    let error = '';
    let stats = null;
    let fixInfo = null;
    let voiceAddedCount = 0;

    if (aiSummarize) {
      report({
        phase: 'writing',
        done: i,
        total: selected.length,
        message: `正在生成第 ${i + 1}/${selected.length} 集：${plan.title}`,
      });
      try {
        const gen = await summarizeEpisodeToScript(db, log, {
          dramaTitle: title,
          plan,
          prevSummary,
          episodeNumber: idx,
        });
        script = gen.script;
        stats = gen.stats;
        voiceAddedCount = gen.voiceAdded || 0;
        // 以模型实际写在集头里的标题为准，保证预览表与剧本正文一致
        if (gen.title) plan.title = gen.title;
        fixInfo = (gen.fixed || gen.metaStripped)
          ? { reason: gen.reason, truncated_episodes: gen.truncatedEpisodes, meta_stripped: gen.metaStripped || 0 }
          : null;
        prevSummary = plan.summary || `${plan.title}（第${idx}集）`;
      } catch (err) {
        failed = true;
        error = err.message || String(err);
        script = '';
        log.warn('[小说导入] 单集生成失败', { episode: idx, error });
      }
    }

    if (!stats) {
      stats = scriptContract.parseScript(script).stats;
    }

    result.push({
      index: idx,
      title: plan.title,
      // 前端沿用的字段名
      content: plan.text.slice(0, 300),
      script,
      chars: segment.countChars(script || plan.text),
      source_chars: plan.chars,
      sources: plan.sources,
      chapter_titles: plan.chapterTitles,
      summary: plan.summary || '',
      hook: plan.hook || '',
      failed,
      error,
      fix: fixInfo,
      voice_added: voiceAddedCount,
      contract: {
        ok: stats.scenes > 0,
        episodes: stats.episodes,
        scenes: stats.scenes,
        dialogues: stats.dialogues,
        visible_chars: stats.visibleChars,
      },
    });

    report({
      phase: 'writing',
      done: i + 1,
      total: selected.length,
      message: `已完成 ${i + 1}/${selected.length} 集`,
    });
  }

  // 全剧统一音色：跨集沿用同一角色已经确定过的音色，避免第1集漏标、第2集又换个写法。
  if (aiSummarize) {
    const generated = result.filter((r) => !r.failed).map((r) => r.script);
    const voiceMap = voiceTag.buildVoiceMapFromTexts(generated);
    let fixed = 0;
    for (const r of result) {
      if (r.failed) continue;
      const out = voiceTag.ensureDialogueVoiceTags(r.script, voiceMap);
      r.script = out.text;
      fixed += out.fixed;
    }
    if (fixed) log.info('[小说导入] 全剧音色一致性处理完成', { count: fixed, roles: voiceMap.size });

  }

  const failedCount = result.filter((r) => r.failed).length;

  return {
    chapters: result,
    total: result.length,
    plan_meta: {
      has_chapter_heads: hasHeads,
      chapter_count: chapters.length,
      planned_episodes: plans.length,
      returned_episodes: result.length,
      truncated,
      truncated_from: truncated ? plans.length : null,
      target_chars: Number(targetChars) || 2200,
      ai_summarized: !!aiSummarize,
      failed_episodes: failedCount,
      validation,
      naming: namingResult,
      // 章节结构，前端可展示「原文怎么切的」
      chapters_overview: chapters.map((c) => ({
        index: c.index,
        title: c.title,
        chars: c.chars,
        synthetic: !!c.synthetic,
      })),
    },
  };
}

module.exports = {
  importNovel,
  nameEpisodes,
  summarizeEpisodeToScript,
  normalizeEpisodeOutput,
  stripTrailingMeta,
  findEpisodeHeads,
  cnToNumber,
  // 兼容旧调用方
  detectChaptersByRules: (text) => segment.splitChapters(text).chapters,
};
