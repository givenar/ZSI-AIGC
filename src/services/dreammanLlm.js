/**
 * 独立自建版 · LLM 生成层（真实模型，无模拟数据）
 *
 * 复用项目已有的 aiClient（Key 从 ai_service_configs 表读）与 promptContracts，
 * 把小说→剧本、剧本→资产、剧本→分镜块三个环节全部交由真实模型完成。
 *
 * 无 Key / 调用失败 / 输出不合规时一律抛出明确错误，绝不返回占位假数据。
 * dreammanChain.js 仅保留解析、质检、时长整改、提示词渲染等纯函数工具。
 */
const aiClient = require('./aiClient');
const promptContracts = require('./promptContracts');
const remoteConfig = require('./remoteConfig');
const scriptContract = require('./scriptContract');
const chain = require('./dreammanChain');
const voiceTag = require('./voiceTag');
const { safeParseAIJSON } = require('../utils/safeJson');

const SCENE_KEYS = {
  script: 'dreamman_script',
  assets: 'dreamman_assets',
  blocks: 'dreamman_storyboard',
};

/** 是否有可用的文本模型配置（不消耗 token，只查库） */
function hasTextConfig(db) {
  try {
    const cfg = aiClient.getDefaultConfig(db, 'text');
    return !!(cfg && (cfg.api_key || cfg.apiKey));
  } catch (e) {
    return false;
  }
}

/** 无模型配置时抛出明确错误，不再静默降级到假数据 */
function requireConfig() {
  throw new Error('未配置可用的文本模型：请在 AI 配置页添加文本模型（service_type=text）并填入 API Key。本版本不使用模拟数据。');
}

/* ------------------------------------------------------------------ *
 * 0. 一句话想法 → 故事大纲（只出大纲，不写正文）
 * ------------------------------------------------------------------ */
async function novelOutlineWithLlm(db, log, { idea } = {}) {
  if (!hasTextConfig(db)) requireConfig();
  const src = String(idea || '').trim();
  if (!src) throw new Error('创作想法不能为空');

  const system = remoteConfig.getPrompt('novel_outline_system', promptContracts.NOVEL_OUTLINE_SYSTEM);
  const userPrompt = `用户的一句话想法：\n${src}\n\n请严格按系统要求输出故事大纲，不要写小说正文。`;
  try {
    const raw = await aiClient.generateText(db, log, 'text', userPrompt, system, {
      scene_key: 'dreamman_novel_outline',
      temperature: 0.8,
      min_max_tokens: 3000,
    });
    const text = String(raw || '').trim();
    if (!text) throw new Error('模型返回空文本');
    if (!/《[^》]+》/.test(text)) throw new Error('模型输出缺少《书名》');
    if (!/分章大纲/.test(text)) throw new Error('模型输出缺少分章大纲');
    return { ok: true, text, source: 'llm' };
  } catch (e) {
    throw new Error(`小说大纲生成失败：${e.message}`);
  }
}

/* ------------------------------------------------------------------ *
 * 1. 小说 → 剧本（多集，逐集调用 LLM）
 * ------------------------------------------------------------------ */
async function scriptFromNovelWithLlm(db, log, { text, maxEpisodes = 10, title = '' } = {}) {
  if (!hasTextConfig(db)) requireConfig();

  const src = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const marks = [...src.matchAll(/^#{0,3}\s*第[一二三四五六七八九十百零\d]+[章节回话集][^\n]*$/gm)];
  const chapters = [];
  if (marks.length) {
    marks.forEach((m, i) => {
      const end = i + 1 < marks.length ? marks[i + 1].index : src.length;
      chapters.push({ title: m[0].trim(), text: src.slice(m.index, end).trim() });
    });
  } else {
    chapters.push({ title: '', text: src });
  }

  const used = chapters.slice(0, Math.max(1, Number(maxEpisodes) || 10));
  const episodes = [];
  let prevSummary = '';

  for (let i = 0; i < used.length; i++) {
    const n = i + 1;
    const ch = used[i];
    const userPrompt = promptContracts.buildScriptWriteUserPrompt({
      title: title || '未命名',
      chapterTitle: ch.title || `第${n}集对应段落`,
      chapterContent: ch.text,
      episodeNumber: n,
      episodeTitle: ch.title.replace(/^第[一二三四五六七八九十百零\d]+[章节回话集]\s*/, ''),
      prevSummary,
    });
    try {
      const raw = await aiClient.generateText(db, log, 'text', userPrompt,
        remoteConfig.getPrompt('script_write_system', promptContracts.SCRIPT_WRITE_SYSTEM), {
        scene_key: SCENE_KEYS.script,
        temperature: 0.7,
        min_max_tokens: 4000,
      });
      const script = String(raw || '').trim();
      if (!script) throw new Error('模型返回空文本');

      // 用集头校验：只允许一个「第N集」，且集号正确
      const heads = [...script.matchAll(/^第(\d+)集[《【]/gm)].map((m) => Number(m[1]));
      if (heads.length && (heads.length > 1 || heads[0] !== n)) {
        throw new Error(`模型输出集号不符（期望第${n}集，实际 ${heads.join('/')}）`);
      }
      const parsed = scriptContract.parseScript(script);
      if (!parsed.stats.scenes) throw new Error('模型输出缺少场景头，不符合 A 型剧本契约');

      episodes.push(script);
      const lastLines = script.split('\n').filter((l) => l.trim() && !/^【|^▲|^第\d+集|^（画面文字/.test(l.trim()));
      prevSummary = lastLines.slice(-2).join(' ').slice(0, 120);
    } catch (e) {
      // 单集失败直接抛错，不产出「画面待补」之类的假剧本
      throw new Error(`第${n}集剧本生成失败：${e.message}`);
    }
  }

  // 音色兜底：模型可能漏写或用音质词代替「性别·年龄段」，按角色全篇统一。
  const voiceMap = voiceTag.buildVoiceMapFromTexts(episodes);
  const fixedEpisodes = episodes.map((ep) => voiceTag.ensureDialogueVoiceTags(ep, voiceMap).text);
  if (fixedEpisodes.join('') !== episodes.join('')) {
    log.info('[独立链路] 台词音色已补全', { episodes: fixedEpisodes.length, roles: voiceMap.size });
  }

  return {
    episodes: fixedEpisodes,
    text: fixedEpisodes.join('\n\n'),
    chapterCount: chapters.length,
    source: 'llm',
  };
}

/* ------------------------------------------------------------------ *
 * 2. 剧本 → 资产（JSON）
 * ------------------------------------------------------------------ */
async function assetsFromScriptWithLlm(db, log, scriptText) {
  if (!hasTextConfig(db)) requireConfig();

  try {
    const userPrompt = promptContracts.buildAssetExtractUserPrompt({ scriptText: String(scriptText || '').slice(0, 60000) });
    const raw = await aiClient.generateText(db, log, 'text', userPrompt, promptContracts.ASSET_EXTRACT_SYSTEM, {
      scene_key: SCENE_KEYS.assets,
      temperature: 0.3,
      min_max_tokens: 8000,
    });
    const parsed = safeParseAIJSON(raw, log);
    if (!parsed || typeof parsed !== 'object') throw new Error('模型没有返回资产表');

    let data = parsed;
    if (Array.isArray(data)) data = { characters: data };
    else if (!data.characters && !data.scenes && !data.props) {
      const inner = Object.values(data).find((v) => v && typeof v === 'object');
      if (inner) data = inner;
    }

    const normalizeList = (arr, type) => (Array.isArray(arr) ? arr : [])
      .filter((x) => x && typeof x === 'object' && x.name)
      .map((x, i) => ({
        code: `${type === 'character' ? 'CHAR' : type === 'scene' ? 'SCENE' : 'PROP'}_${String(i + 1).padStart(3, '0')}`,
        type,
        name: String(x.name).trim(),
        aliases: Array.isArray(x.aliases) ? x.aliases.map(String) : [],
        role: x.role || '',
        image_prompt: String(x.image_prompt || '').trim(),
        episodes: Array.isArray(x.episodes) ? x.episodes.map(String) : [],
      }));

    const characters = normalizeList(data.characters, 'character');
    const scenes = normalizeList(data.scenes, 'scene');
    const props = normalizeList(data.props, 'prop');
    if (!characters.length && !scenes.length && !props.length) throw new Error('资产表为空');

    const parsedScript = scriptContract.parseScript(scriptText);
    return { characters, scenes, props, stats: parsedScript.stats, source: 'llm' };
  } catch (e) {
    throw new Error(`LLM 资产提取失败：${e.message}`);
  }
}

/* ------------------------------------------------------------------ *
 * 3. 剧本 → 分镜块（LLM 输出块文本，用现有严格解析器校验）
 * ------------------------------------------------------------------ */
const STORYBOARD_LLM_SYSTEM = `你是短剧分镜导演。你的任务是把一集剧本拆成若干「分镜块」，每个块是一次视频生成的单位。
你只输出分镜块文本，不写任何解释、不写开场白、不写 markdown 代码块。

${remoteConfig.getPrompt('storyboard_block_spec', promptContracts.STORYBOARD_BLOCK_SPEC)}

【输出要求】
- 严格按块头五行 + 镜号行的格式输出，块与块之间空一行。
- 人物、场景、道具只能用【资产表】里出现的名字原字，禁止使用代词、禁止新造名字。
- 站位一句话必须具体：谁在画面的什么位置、朝向、与另一人的距离或相对关系。
- 台词行必须保留剧本里的原话，包括括号里的音色、情绪、说话方式。
- 块时长取 4~15 秒，镜号秒数之和必须等于块时长；单个镜头 1~3 秒（0.5 秒精度），不得超过 3s。
- 按剧本顺序逐条覆盖：每一条 ▲ 动作行、每一句对白都要落到某个镜头，不能省略、合并丢失或跳过；每一句对白单独一个镜头，禁止把多句台词合并进同一行；两条 ▲ 不得合并到同一镜头；一个场景拆多少镜头由内容量决定。
- 画面描述必须具体：人物站位、朝向、动作过程、表情眼神；道具、环境细节、光线氛围；景别和运镜（推、拉、摇、移、固定）。
- 单镜时长：动作或台词少 4~6s；有台词或动作复杂 7~10s；多人调度或情绪铺垫最长 15s；超过 15s 拆镜，不足 4s 合并或补细节。
- 台词必须保留剧本原话整行，注明说话人、语气和情绪，禁止拆成独立字段。
- 不要改写、不要总结剧情，把剧本里的动作和台词全部覆盖到；生成后自检每个镜头 1~3s、块≤15s 且总时长等于各镜之和。`;

function buildStoryboardUserPrompt({ scriptText, assets, style, episode }) {
  const lines = [
    `集号：第${episode}集`,
    `画面风格：${style || '写实短剧风格'}`,
    '',
    '【资产表（只能用这里的名字）】',
    '人物：' + (assets.filter((a) => ['character', '人物', '角色'].includes(String(a.type || '').toLowerCase()) || /人物|角色|char/.test(String(a.type || ''))).map((a) => a.name).join('、') || '无'),
    '场景：' + (assets.filter((a) => /场景|scene/i.test(String(a.type || ''))).map((a) => a.name).join('、') || '无'),
    '道具：' + (assets.filter((a) => /道具|prop/i.test(String(a.type || ''))).map((a) => a.name).join('、') || '无'),
    '',
    '【本集剧本文本】',
    String(scriptText || '').slice(0, 30000),
  ];
  return lines.join('\n');
}

/**
 * 时长贴合：LLM 写完台词后，把每个镜头的秒数按实际台词字数重算，
 * 让质检公式（可用字数 ≈ 台词字数）自然成立。纯确定性后处理，不改内容。
 * - 有台词镜：秒数 = 字数 / 4，限制在 1~3 秒
 * - 无台词镜：按内容量 2~3 秒
 * - 块总时长 = 各镜头时长之和
 */
function fitDurationsToDialogue(blocks) {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  return (blocks || []).map((block) => {
    const shots = (block.shots || []).map((sh) => {
      const chars = chain.visibleDialogueChars(sh.dialogue);
      const hasDialogue = !!sh.dialogue && sh.dialogue !== '（无）' && chars > 0;
      // 目标 4 字/秒；单镜 1~3s，插入特写/反应 1~1.5s。
      const spoken = Math.ceil(chars / 4);
      const duration = hasDialogue
        ? clamp(Math.round(Math.max(1, spoken) * 2) / 2, 1, 3)
        : 2;
      return { ...sh, duration };
    });
    const total = shots.reduce((s, sh) => s + sh.duration, 0);
    return { ...block, shots, duration: Math.round(total) };
  });
}

function pickEpisodeScript(scriptText, episode) {
  const parsed = scriptContract.parseScript(scriptText);
  const ep = (parsed.episodes || []).find((e) => e.number === Number(episode)) || (parsed.episodes || [])[0];
  if (!ep) return '';
  const lines = [ep.raw_head].concat(
    (ep.scenes || []).flatMap((sc) => [sc.head].concat((sc.lines || []).map((l) => l.raw || '')))
  );
  return lines.filter(Boolean).join('\n');
}

async function blocksFromScriptWithLlm(db, log, { scriptText, assets = [], style = '', episode = 1, withStationGuard = false } = {}) {
  if (!hasTextConfig(db)) requireConfig();

  const epText = pickEpisodeScript(scriptText, episode);
  if (!epText) throw new Error('剧本中没有可生成的集，请先生成剧本');

  try {
    const userPrompt = buildStoryboardUserPrompt({ scriptText: epText, assets, style, episode });
    const raw = await aiClient.generateText(db, log, 'text', userPrompt, STORYBOARD_LLM_SYSTEM, {
      scene_key: SCENE_KEYS.blocks,
      temperature: 0.5,
      min_max_tokens: 12000,
    });
    const text = String(raw || '').trim();
    const parsed = chain.parseStoryboardBlocks(text);
    if (!parsed.ok || !parsed.blocks.length) {
      throw new Error(`分镜块格式校验失败：${(parsed.errors || []).slice(0, 3).join('；')}`);
    }
    // 时长贴合：镜头秒数按实际台词字数重算，使质检公式自然成立
    const fitted = fitDurationsToDialogue(parsed.blocks);
    const prompts = fitted.map((b) => chain.renderBlockPrompt({
      block: b, style, episode: Number(episode) || 1, withStationGuard,
    }));
    return { ok: true, blocks: fitted, prompts, text: chain.blocksToText(fitted), source: 'llm' };
  } catch (e) {
    throw new Error(`LLM 分镜生成失败：${e.message}`);
  }
}

module.exports = {
  SCENE_KEYS,
  hasTextConfig,
  novelOutlineWithLlm,
  scriptFromNovelWithLlm,
  assetsFromScriptWithLlm,
  blocksFromScriptWithLlm,
};
