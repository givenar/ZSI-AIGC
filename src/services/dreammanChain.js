/**
 * 独立自建版契约工具（按《梦漫AI-小说转剧本分镜-链路拆解》P0~P3 实现）
 *
 * 本文件只保留纯函数工具：站位净化/守卫、分镜块严格解析与文本互转、
 * 结构化提示词渲染、字/秒质检、时长整改四步算法、资产类型归一化。
 * 生成环节（小说→剧本、剧本→资产、剧本→分镜）全部由 dreammanLlm.js 调用真实模型完成，
 * 本版本不使用任何确定性/占位假数据。
 */
const scriptContract = require('./scriptContract');

const SHOT_TYPES = ['大远景', '全景', '中景', '中近景', '近景', '特写', '大特写'];
const MOVEMENTS = ['固定', '缓推', '固定', '横移', '轻微手持'];
const COMPOSITIONS = ['三分法构图', '纵深构图', '中心构图', '充满式构图', '紧凑对角线构图'];

const APPEARANCE_WORDS = /男性|女性|体态|肩宽|身材|脸型|发型|长发|短发|身穿|穿着|眉骨|眼睛|鼻梁|肤色|皮肤|夹克|长裤|外套|皮鞋|三视图|特写|证件照/g;

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function round1(v) { return Math.round(num(v) * 10) / 10; }
function pad2(n) { return String(n).padStart(2, '0'); }
function uniq(arr) { return [...new Set((arr || []).filter(Boolean).map((x) => String(x).trim()))]; }

function normalizeAssetType(type) {
  const t = String(type || '').toLowerCase();
  if (/人物|角色|char/.test(t)) return 'character';
  if (/场景|场景图|scene/.test(t)) return 'scene';
  if (/道具|物品|prop/.test(t)) return 'prop';
  if (/站位|position|station/.test(t)) return 'station';
  return '';
}
function normalizeAssets(assets) {
  return (Array.isArray(assets) ? assets : []).map((a, i) => ({
    id: a.id || `a${i + 1}`,
    type: normalizeAssetType(a.type),
    name: String(a.name || a.location || '').trim(),
    aliases: Array.isArray(a.aliases) ? a.aliases.map(String) : [],
    image_prompt: String(a.image_prompt || a.description || a.prompt || ''),
    asset_status: a.asset_status || a.status || 'draft',
  })).filter((a) => a.name);
}
function assetNames(assets, type) {
  return normalizeAssets(assets).filter((a) => a.type === type).map((a) => ({ name: a.name, aliases: a.aliases }));
}
function nameHit(text, item) {
  if (!item.name) return false;
  if (String(text).includes(item.name)) return true;
  return (item.aliases || []).some((alias) => alias && String(text).includes(alias));
}

/* ------------------------------------------------------------------ *
 * 站位层：剔除描写外貌的词，只保留空间关系
 * ------------------------------------------------------------------ */
function cleanStationBody(text) {
  return String(text || '')
    .replace(APPEARANCE_WORDS, '')
    .replace(/^(文件\d+是|图\d+是|主体身份硬约束[：:]|场景白名单[：:]|画面主体白名单[：:]|固定道具白名单[：:]|禁止项[：:]).*$/gm, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[，,]\s*[，,]/g, '，')
    .trim();
}

function buildStationGuard(block) {
  const scene = block.scene || '当前场景';
  const chars = uniq(block.characters || []);
  const props = uniq(block.props || []);
  return [
    `场景白名单：仅允许${scene}。`,
    `画面主体白名单：必须且只能出现${chars.length || 1}个主体：${chars.join('、') || '画面主体'}。`,
    `固定道具白名单：${props.length ? props.join('、') : '无'}。`,
    '禁止项：禁止加入其他站位、其他场景、其他人物或动物；禁止合并、替换、复制或重复主体。',
  ].join('\n');
}

/* ------------------------------------------------------------------ *
 * 分镜块文本解析（严格：任一块解析失败则整体失败）
 * ------------------------------------------------------------------ */
function parseStoryboardBlocks(input) {
  const text = String(input || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const blocks = [];
  const errors = [];
  let current = null;
  let currentShot = null;

  const closeBlock = () => {
    if (!current) return;
    const sum = current.shots.reduce((s, sh) => s + num(sh.duration), 0);
    if (!current.scene) errors.push(`分镜块${current.index}：缺少「场景」`);
    if (!current.shots.length) errors.push(`分镜块${current.index}：至少需要一个镜头`);
    if (Math.abs(sum - num(current.duration)) > 0.6) {
      errors.push(`分镜块${current.index}：镜头秒数之和 ${sum}s 与块时长 ${current.duration}s 不一致`);
    }
    current = null;
    currentShot = null;
  };

  lines.forEach((line) => {
    let m;
    if ((m = line.match(/^【\s*分镜块\s*(\d+)\s*】$/))) {
      closeBlock();
      current = { index: num(m[1]), scene: '', station: '', characters: [], props: [], duration: 0, station_num: blocks.length + 1, shots: [] };
      blocks.push(current);
      return;
    }
    if (!current) {
      if (!/^[─—=_-]{4,}$/.test(line)) errors.push(`行「${line.slice(0, 30)}」不在任何分镜块内`);
      return;
    }
    if (/^[─—=_-]{4,}$/.test(line)) return;
    if ((m = line.match(/^场景\s*[：:]\s*(.+)$/))) { current.scene = m[1].trim(); return; }
    if ((m = line.match(/^站位\s*[：:]\s*(.+)$/))) { current.station = cleanStationBody(m[1]); return; }
    if ((m = line.match(/^人物\s*[：:]\s*(.+)$/))) { current.characters = uniq(m[1].split(/[，,、]/)); return; }
    if ((m = line.match(/^道具\s*[：:]\s*(.+)$/))) { current.props = m[1].trim() === '无' ? [] : uniq(m[1].split(/[，,、]/)); return; }
    if ((m = line.match(/^时长\s*[：:]\s*([\d.]+)\s*(?:s|秒)?$/i))) { current.duration = num(m[1]); return; }
    if ((m = line.match(/^镜头\s*(\d+)\s*[｜|]\s*([^｜|]+)\s*[｜|]\s*([^｜|]+)\s*[｜|]\s*([\d.]+)\s*(?:s|秒)?\s*[｜|]\s*(.+)$/))) {
      currentShot = {
        number: num(m[1]),
        shot_type: m[2].trim(),
        movement: m[3].trim(),
        duration: num(m[4]),
        action: m[5].trim(),
        dialogue: '',
      };
      current.shots.push(currentShot);
      return;
    }
    if ((m = line.match(/^台词\s*[：:]\s*(.+)$/))) {
      if (!currentShot) { errors.push(`分镜块${current.index}：台词行没有对应镜头`); return; }
      currentShot.dialogue = m[1].trim() === '（无）' ? '' : m[1].trim();
      return;
    }
    errors.push(`分镜块${current.index}：无法识别的行「${line.slice(0, 30)}」`);
  });
  closeBlock();

  // 契约硬校验
  blocks.forEach((b) => {
    if (b.shots.length > 7) errors.push(`分镜块${b.index}：镜号数 ${b.shots.length} 超过 7`);
    if (num(b.duration) < 4 || num(b.duration) > 15) errors.push(`分镜块${b.index}：块时长 ${b.duration}s 超出 4~15s`);
    b.shots.forEach((s) => {
      if (num(s.duration) < 1 || num(s.duration) > 3) errors.push(`分镜块${b.index}：镜头${s.number} 时长 ${s.duration}s 超出 1~3s`);
      if (!s.action) errors.push(`分镜块${b.index}：镜头${s.number} 缺少画面描述`);
    });
  });
  if (!blocks.length) errors.push('未解析到任何分镜块');
  return { blocks, errors, ok: errors.length === 0 };
}

/** 分镜块 → 契约文本（可供人工编辑后再 parse） */
function blocksToText(blocks) {
  return (blocks || []).map((b, bi) => {
    const lines = [
      `【分镜块${b.index || bi + 1}】`,
      `场景：${b.scene || ''}`,
      `站位：${cleanStationBody(b.station || '')}`,
      `人物：${uniq(b.characters || []).join('、') || '无'}`,
      `道具：${uniq(b.props || []).join('、') || '无'}`,
      `时长：${num(b.duration)}s`,
      '─────────────────────────────',
    ];
    (b.shots || []).forEach((s, i) => {
      lines.push(`镜头${s.number || i + 1}｜${s.shot_type || '中景'}｜${s.movement || '固定'}｜${num(s.duration)}s｜${s.action || ''}`);
      lines.push(`台词：${s.dialogue || '（无）'}`);
    });
    return lines.join('\n');
  }).join('\n\n');
}

/* ------------------------------------------------------------------ *
 * 结构化提示词渲染：改字段 → 重新渲染，不让模型自由发挥格式
 * ------------------------------------------------------------------ */
function renderBlockPrompt({ block, style = '', episode = 1, withStationGuard = false } = {}) {
  const parts = [];
  if (String(style || '').trim()) parts.push(String(style).trim());
  parts.push(`第${num(episode, 1)}集`);
  parts.push('');
  parts.push(`当前场景：${block.scene || ''}`);
  const chars = uniq(block.characters || []);
  const props = uniq(block.props || []);
  if (chars.length) parts.push(`出现人物：${chars.join('、')}`);
  if (props.length) parts.push(`道具：${props.join('、')}`);
  parts.push(`站位图：${num(block.station_num, 1)}`);
  if (block.station) parts.push(`站位描述：${cleanStationBody(block.station)}`);
  if (withStationGuard) parts.push(buildStationGuard(block));
  (block.shots || []).forEach((s, i) => {
    parts.push(`【镜号${pad2(i + 1)}】`);
    parts.push(`景别：${s.shot_type || '中景'}`);
    if (s.movement) parts.push(`运镜：${s.movement}`);
    parts.push(`画面描述：${s.action || ''}`);
    const lines = s.dialogue ? String(s.dialogue).split('\n') : ['（无）'];
    lines.forEach((d) => parts.push(`台词/音效：${d}`));
    parts.push(`时长：${num(s.duration)}秒`);
  });
  return parts.join('\n');
}

/* ------------------------------------------------------------------ *
 * 字/秒质检：梦漫公式（总秒数扣非台词镜号）+ 单镜 6 字/秒双校验
 * ------------------------------------------------------------------ */
function visibleDialogueChars(text) {
  return String(text || '')
    .replace(/^[^（(]*[（(][^）)]*[）)]\s*[：:]\s*/, '')
    .replace(/["“”]/g, '')
    .replace(/[，。！？、；：\s.,!?;:（）()]/g, '')
    .length;
}
function qcBlocks(blocks, options = {}) {
  const charsPerSecond = num(options.charsPerSecond, 4);
  const tolerance = num(options.tolerance, 0.2);
  const maxPerSecond = num(options.maxPerSecond, 6);
  const results = [];
  const allIssues = [];
  (blocks || []).forEach((b, bi) => {
    const issues = [];
    const shots = b.shots || [];
    const totalSec = shots.reduce((s, sh) => s + num(sh.duration), 0);
    const nonDialogueShots = shots.filter((sh) => !sh.dialogue || sh.dialogue === '（无）').length;
    const effectiveSec = Math.max(0, totalSec - nonDialogueShots);
    const expectedChars = Math.max(1, effectiveSec * charsPerSecond);
    const dialogueChars = shots.reduce((s, sh) => s + visibleDialogueChars(sh.dialogue), 0);
    // 纯动作块（整块没有台词）不适用「字/秒」公式，跳过字数偏差检查
    const diffPct = dialogueChars > 0 ? Math.abs(dialogueChars - expectedChars) / expectedChars : 0;
    if (dialogueChars > 0 && diffPct > tolerance) issues.push(`台词 ${dialogueChars} 字与预期 ${expectedChars.toFixed(1)} 字相差 ${(diffPct * 100).toFixed(0)}%，超过 ±${(tolerance * 100).toFixed(0)}%`);
    if (num(b.duration) < 4 || num(b.duration) > 15) issues.push(`块时长 ${b.duration}s 超出 4~15s`);
    shots.forEach((s, si) => {
      const chars = visibleDialogueChars(s.dialogue);
      const rate = num(s.duration) > 0 ? chars / num(s.duration) : 0;
      if (rate > maxPerSecond) issues.push(`镜头${si + 1} 语速 ${rate.toFixed(1)} 字/秒，超过 ${maxPerSecond} 字/秒`);
    });
    const item = {
      index: b.index || bi + 1,
      totalSec: round1(totalSec),
      expectedChars: round1(expectedChars),
      dialogueChars,
      diffPct: round1(diffPct * 1000) / 10,
      ok: issues.length === 0,
      issues,
    };
    results.push(item);
    issues.forEach((msg) => allIssues.push(`分镜块${item.index}：${msg}`));
  });
  return { ok: allIssues.length === 0, blocks: results, issues: allIssues };
}

/* ------------------------------------------------------------------ *
 * 时长整改四步算法：系数 → 合并同站位 → 借镜头 → 超长拆块
 * ------------------------------------------------------------------ */
function cloneBlocks(blocks) { return JSON.parse(JSON.stringify(blocks || [])); }
function recomputeDuration(b) { b.duration = round1((b.shots || []).reduce((s, sh) => s + num(sh.duration), 0)); return b.duration; }

function adjustBlockDurations(blocks, options = {}) {
  const nonDialogueCoef = num(options.nonDialogueCoef, 0.8);
  const dialogueCoef = num(options.dialogueCoef, 1);
  const minBlock = num(options.minBlock, 4);
  const maxBlock = num(options.maxBlock, 15);
  const changes = [];
  let result = cloneBlocks(blocks);

  // Step 1 按系数重算
  result.forEach((b) => {
    (b.shots || []).forEach((sh) => {
      const hasDialogue = !!sh.dialogue && sh.dialogue !== '（无）';
      const coef = hasDialogue ? dialogueCoef : nonDialogueCoef;
      const before = num(sh.duration);
      sh.duration = round1(before * coef);
      if (Math.abs(before - sh.duration) > 0.001) changes.push(`块${b.index} 镜头${sh.number || '?'} ${before}s → ${sh.duration}s（系数 ${coef}）`);
    });
    b.duration = Math.round(recomputeDuration(b));
  });

  // Step 2 贪心合并相邻同站位
  const merged = [];
  result.forEach((b) => {
    const prev = merged[merged.length - 1];
    if (prev && cleanStationBody(prev.station) === cleanStationBody(b.station) && num(prev.duration) + num(b.duration) <= maxBlock) {
      prev.shots = (prev.shots || []).concat(b.shots || []);
      recomputeDuration(prev);
      changes.push(`块${b.index} 与块${prev.index} 同站位合并（${prev.duration}s）`);
    } else {
      merged.push(b);
    }
  });
  result = merged;

  // Step 3 不足 4 秒从上一块借镜头
  result.forEach((b, i) => {
    if (i === 0 || num(b.duration) >= minBlock) return;
    let guard = 0;
    while (num(b.duration) < minBlock && (result[i - 1].shots || []).length > 1 && guard < 20) {
      const borrowed = result[i - 1].shots.pop();
      b.shots.unshift(borrowed);
      recomputeDuration(result[i - 1]);
      recomputeDuration(b);
      changes.push(`块${b.index} 从块${result[i - 1].index} 借入镜头${borrowed.number || '?'}`);
      guard += 1;
    }
    while (num(b.duration) < minBlock && guard < 30) {
      b.shots.push({ shot_type: '特写', movement: '固定', duration: 3, action: '画面细节保持，环境声持续。', dialogue: '' });
      recomputeDuration(b);
      changes.push(`块${b.index} 补入空镜至 ${b.duration}s`);
      guard += 1;
    }
  });

  // Step 4 超长拆块
  const final = [];
  result.forEach((b) => {
    let work = b;
    let guard = 0;
    while (num(work.duration) > maxBlock && guard < 30) {
      let acc = 0;
      let cut = 0;
      (work.shots || []).forEach((sh, idx) => {
        if (!cut && idx > 0 && acc + num(sh.duration) > maxBlock) cut = idx;
        if (!cut) acc += num(sh.duration);
      });
      if (!cut) cut = Math.max(1, (work.shots || []).length - 1);
      const tail = Object.assign({}, work, {
        shots: work.shots.slice(cut),
        station_num: num(work.station_num, 1) + 1,
      });
      work = Object.assign({}, work, { shots: work.shots.slice(0, cut) });
      recomputeDuration(work);
      recomputeDuration(tail);
      changes.push(`块${work.index} 超过 ${maxBlock}s，拆出续块 ${tail.duration}s`);
      final.push(work);
      work = tail;
      guard += 1;
    }
    final.push(work);
  });

  final.forEach((b, i) => { b.index = i + 1; b.station_num = i + 1; });
  return { blocks: final, changes, ok: true };
}


module.exports = {
  cleanStationBody,
  buildStationGuard,
  parseStoryboardBlocks,
  blocksToText,
  renderBlockPrompt,
  qcBlocks,
  adjustBlockDurations,
  normalizeAssets,
  visibleDialogueChars,
};
