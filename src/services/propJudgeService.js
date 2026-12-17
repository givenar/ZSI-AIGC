'use strict';
/**
 * 道具判定服务（通用框架，跨题材/跨项目，不针对任何具体项目或物品写规则）。
 *
 * 目的：把「资产提取阶段出现的物件候选」按剧情功能分成六类，再用可配置的
 * 权重与阈值决定入库/折叠/丢弃：
 *   wardrobe 服饰穿戴、setpiece 场景陈设、plot 剧情道具、
 *   generic 泛指日用品、nonprop 人体部位/抽象概念/声光天气、group 群体物品。
 *
 * 规则只由「类别特征 + 打分信号 + 阈值」组成：
 *   - 分类用类名词根（衣/裙/家具/餐具/灯具…），不是具体物品名；
 *   - 打分信号全部要能在原文找到依据，模型给的信号先由服务端复核，编造的作废；
 *   - 阈值与权重放数据库（na_prop_judge_config），带版本号，可后台调整。
 *
 * 失败策略：判定模型失败/解析失败/漏判时明确报错或标「待核对」，绝不退化为「全部入库」。
 */

const CONFIG_TABLE = 'na_prop_judge_config';
const CONFIG_VERSION = '2026-12-17.1';

// ── 默认配置（写入库后以库为准；库里的版本号用于回溯）────────────────────
const DEFAULT_CONFIG = {
  version: CONFIG_VERSION,
  // 打分权重（原文依据 → 分值）
  weights: {
    operated: 2,      // 被角色明确操作/持有
    recurring: 2,     // 多场次/多集反复出现
    closeup: 2,       // 特写/强调描写或被剧情点名
    plot_driver: 3,   // 情节推动因素（信物/证据/凶器/钥匙/遗物/关键文件）
    symbolic: 1,      // 象征意义或主题功能
    state_effect: 2,  // 对人物状态或情绪转折有因果作用（药/毒/伤具）
    env_only: -2,     // 只在环境描写里一笔带过
    generic: -1,      // 泛指无特征的日用品
  },
  // 分级阈值（总分 ≥ core 核心；≥ minor 次要；≥ optional 可选；< optional 不提）
  thresholds: { core: 5, minor: 3, optional: 1 },
  // 服饰/陈设默认不进道具；只有达到 core 阈值（被剧情真正激活）才升级为道具。
  promote_by_score: true,
  // 题材权重档：默认通用档；可按题材微调权重（不改判定逻辑本身）。
  genre_profiles: {
    default: {},
    mystery: { plot_driver: 4, closeup: 3 },
    fantasy: { symbolic: 2, plot_driver: 3 },
    ancient: { plot_driver: 4 },
    scifi: { plot_driver: 3, closeup: 3 },
    workplace: { plot_driver: 4, operated: 2 },
  },
};

// ── 配置读写 ───────────────────────────────────────────────────────────
function ensureTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${CONFIG_TABLE} (
    version TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  )`);
}

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function mergeConfig(base, patch) {
  const out = clone(base);
  if (!patch || typeof patch !== 'object') return out;
  for (const key of ['version']) if (patch[key]) out[key] = String(patch[key]);
  for (const key of ['weights', 'thresholds']) {
    if (patch[key] && typeof patch[key] === 'object') {
      for (const [k, v] of Object.entries(patch[key])) {
        const n = Number(v);
        if (Number.isFinite(n)) out[key][k] = n;
      }
    }
  }
  if (patch.genre_profiles && typeof patch.genre_profiles === 'object') {
    for (const [k, v] of Object.entries(patch.genre_profiles)) {
      if (v && typeof v === 'object') out.genre_profiles[k] = { ...(out.genre_profiles[k] || {}), ...v };
    }
  }
  for (const key of ['promote_by_score']) {
    if (patch[key] !== undefined) out[key] = patch[key] !== false;
  }
  return out;
}

/** 读取最新版判定配置；库为空/损坏时回退内置默认并保持可用 */
function loadConfig(db) {
  try {
    ensureTable(db);
    const row = db.prepare(`SELECT payload FROM ${CONFIG_TABLE} ORDER BY updated_at DESC LIMIT 1`).get();
    if (row && row.payload) {
      const parsed = JSON.parse(row.payload);
      return mergeConfig(DEFAULT_CONFIG, parsed);
    }
  } catch (_) { /* 配置不可读不阻塞，使用内置默认 */ }
  return clone(DEFAULT_CONFIG);
}

/** 保存新版本配置（只增不改：旧版本保留，便于回滚与追查） */
function saveConfig(db, payload, updatedBy) {
  ensureTable(db);
  const merged = mergeConfig(loadConfig(db), payload);
  merged.version = String(payload && payload.version || new Date().toISOString());
  db.prepare(`INSERT OR REPLACE INTO ${CONFIG_TABLE} (version, payload, updated_at, updated_by) VALUES (?,?,?,?)`)
    .run(merged.version, JSON.stringify(merged), new Date().toISOString(), String(updatedBy || 'system'));
  return merged;
}

function configForGenre(config, genreKey) {
  const prof = config.genre_profiles && config.genre_profiles[genreKey];
  if (!prof) return config;
  const out = clone(config);
  for (const [k, v] of Object.entries(prof)) {
    const n = Number(v);
    if (Number.isFinite(n) && Object.prototype.hasOwnProperty.call(out.weights, k)) out.weights[k] = n;
  }
  return out;
}

// ── 题材/时代识别（只用于选权重档与提示词口径，不参与物品判断）────────────
function detectGenre(text) {
  const s = String(text || '');
  if (/悬疑|推理|侦探|凶杀|命案|密室|刑侦|法医|案件|证物/.test(s)) return 'mystery';
  if (/仙侠|修仙|玄幻|法术|灵根|宗门|妖族|神魔|秘籍/.test(s)) return 'fantasy';
  if (/宫廷|皇帝|皇后|贵妃|太子|王爷|衙门|江湖|客栈|镖局|县衙|朝代/.test(s)) return 'ancient';
  if (/星际|飞船|空间站|机甲|未来|赛博|外星|人工智能|实验室|殖民地/.test(s)) return 'scifi';
  if (/公司|职场|办公室|老板|上司|同事|面试|校园|学校|班级|老师|学生/.test(s)) return 'workplace';
  if (/都市|现代|公寓|地铁|手机|微信|外卖|医院|商场|小区/.test(s)) return 'modern';
  return 'default';
}

// ── 分类（类名词根，不是具体物品名）────────────────────────────────────
const CATEGORY_PATTERN = {
  // 服饰穿戴：衣裤鞋帽、外套、整件式穿着、随身首饰与穿戴配饰、妆容配饰
  wardrobe: /衣|衫|袍|裙|裤|鞋|靴|袜|帽|头巾|面纱|手套|外套|大衣|夹克|卫衣|西装|制服|睡衣|睡袍|浴袍|浴巾|披风|斗篷|盔甲|领带|领结|腰带|皮带|围巾|丝巾|首饰|项链|耳环|耳坠|手镯|手链|戒指|发簪|发冠|发带|胸针|眼镜|墨镜|面具/,
  // 场景陈设：家具、固定装置、陈设装饰、普通餐具器皿
  setpiece: /沙发|椅|凳|桌|茶几|床|榻|柜|书架|搁架|货架|灯具|台灯|吊灯|壁灯|地毯|挂画|壁画|装饰画|摆件|花瓶|盆栽|绿植|窗帘|屏风|餐具|碗|碟|盘|勺|筷子|杯|壶|水壶|茶壶|餐垫|杯垫/,
  // 人体部位 / 抽象概念 / 声光天气 / 建筑结构与环境现象：不属于道具
  nonprop: /人体|部位|手指|指尖|头发|发丝|眼泪|泪水|眼神|声音|嗓音|音效|光线|光影|影子|雾气|烟气|烟尘|香火|灰烬|血|风|雨|雪|阳光|月光|气味|温度|记忆|回忆|情绪|梦|横梁|石柱|石砖|墙面|墙纸|天花板|地板|地砖|地面|山雾|门窗|窗框|门框|屋檐|阶梯|台阶|走廊地面/,
  // 载具/大型设备：属于场景要素或调度工具，默认并入场景；不作为可携带道具升级。
  vehicle: /快艇|游艇|船|马车|轿子|汽车|摩托车|自行车|列车|火车|飞机|直升机|飞行器|飞船|电梯|卡车|面包车/,
  // 固定装置/不可移动设施：属于场景本体（如井、池、墙、门、窗、阶梯、控制台），不升级为道具。
  fixture: /井|池|墙|门|窗|阶梯|台阶|天花板|地板|地面|屋顶|屋檐|栏杆|楼梯|阳台|围墙|控制台|操作台|仪表台|工作台|试验台|控制面板|操作面板|配电箱/,
  // 可携带设备/器材：手机、电脑、仪器等，属于道具而非陈设。
  device: /电脑|笔记本|平板|手机|电话|通讯器|对讲机|相机|摄像机|录音|仪器|分析仪|扫描仪|投影仪|终端|播放器|硬盘|U盘|存储卡/,
  // 部件：属于某个整体的零件，不单建资产（并入所属整体）。
  part: /抽屉|门锁|抽屉锁|把手|拉手|扶手|靠背|椅腿|桌腿|灯罩|瓶盖|笔帽|按键|按钮|旋钮|开关|插头|插座|轮子|螺丝|铰链|合页/,
  // 群体/批量物品（合并成一个资产，不拆多条）
  group: /一堆|一批|若干|成堆|整箱|整排|多个|几只|数只|大量/,
};

function classifyCategory(name, description) {
  const n = String(name || '').replace(/\s+/g, '').trim();
  const d = String(description || '').trim();
  if (!n) return 'nonprop';
  if (CATEGORY_PATTERN.nonprop.test(n) && n.length <= 6) return 'nonprop';
  if (CATEGORY_PATTERN.vehicle.test(n)) return 'vehicle';
  if (CATEGORY_PATTERN.part.test(n)) return 'part';
  if (CATEGORY_PATTERN.fixture.test(n)) return 'fixture';
  if (CATEGORY_PATTERN.wardrobe.test(n)) return 'wardrobe';
  if (CATEGORY_PATTERN.device.test(n)) return 'device';
  if (CATEGORY_PATTERN.setpiece.test(n)) return 'setpiece';
  if (CATEGORY_PATTERN.nonprop.test(n)) return 'nonprop';
  if (CATEGORY_PATTERN.group.test(n) || CATEGORY_PATTERN.group.test(d)) return 'group';
  return 'plot';
}

// ── 原文证据与确定性信号（服务端复核用）──────────────────────────────────
const OPERATE_VERB = /拿|握|攥|递|接过|举起|抬起|放下|摔|砸|喝|饮|吞|咽|吃|咬|叼|含|藏|掖|塞|揣|装进|放进|收入|掏出|抽出|拔出|插进|插入|打开|关上|合上|翻开|翻动|拆开|撕开|写下|写了|画|点燃|吹灭|按下|按|拧|扣|锁上|锁进|锁住|解开|系上|贴上|贴|戴上|摘下|摘|挂上|挂|挥|刺|砍|劈|擦|抹|擦拭|摩挲|抚摸|敲|挖|埋|捞出|打捞|捡|拾|扔|抛|踢|踩|踩碎|注射|滴|摆放|搬|推|拉|抱|捧|拎|夹|别|换|抢|夺|递出|交给/;
const CLOSEUP_HINT = /特写|近景|镜头|聚焦|对准|细节|放大|展示|定格|推进|拉近|给到|摇向|叠化/;
const ENV_HINT = /背景|远处|墙边|角落里|陈设|摆设|环境|氛围/;

function normText(t) {
  return String(t || '').replace(/\s+/g, '');
}

/** 原文里是否逐字出现该片段（去空白后比较，避免换行/空格导致误判） */
function quoteExists(source, quote) {
  const q = normText(quote);
  if (!q || q.length < 2) return false;
  return normText(source).includes(q);
}

function occurrences(source, names) {
  const out = [];
  const s = String(source || '');
  for (const raw of names) {
    const name = String(raw || '').trim();
    if (!name || name.length < 2) continue;
    let from = 0;
    while (out.length < 40) {
      const idx = s.indexOf(name, from);
      if (idx < 0) break;
      out.push({ name, index: idx });
      from = idx + name.length;
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

function windowAround(source, index, nameLen, radius) {
  const r = Number(radius) || 36;
  return String(source || '').slice(Math.max(0, index - r), index + nameLen + r);
}

/** 确定性信号：只统计原文里能观察到的动作/镜头/环境线索 */
function deterministicSignals(source, name, aliases) {
  const names = [name, ...(Array.isArray(aliases) ? aliases : [])].filter(Boolean);
  const hits = occurrences(source, names);
  let operated = false, closeup = false, envOnly = hits.length > 0;
  let operatedSnippet = '', closeupSnippet = '';
  for (const h of hits) {
    const win = windowAround(source, h.index, h.name.length, 36);
    if (OPERATE_VERB.test(win)) {
      operated = true;
      if (!operatedSnippet) operatedSnippet = win;
    }
    if (CLOSEUP_HINT.test(win)) {
      closeup = true;
      if (!closeupSnippet) closeupSnippet = win;
    }
    if (!ENV_HINT.test(win)) envOnly = false;
  }
  return {
    occurrences: hits.length,
    operated, closeup, envOnly,
    operatedSnippet, closeupSnippet,
    firstSnippet: hits.length ? windowAround(source, hits[0].index, hits[0].name.length, 40) : '',
  };
}

// ── 打分与分级 ─────────────────────────────────────────────────────────
const SIGNAL_KEYS = ['operated', 'recurring', 'closeup', 'plot_driver', 'symbolic', 'state_effect', 'env_only', 'generic'];

function scoreSignals(signals, config) {
  const w = config.weights;
  let total = 0;
  const breakdown = {};
  for (const key of SIGNAL_KEYS) {
    if (!signals[key]) continue;
    const value = Number(w[key]) || 0;
    if (!value) continue;
    breakdown[key] = value;
    total += value;
  }
  return { total, breakdown };
}

function gradeOf(total, config) {
  const t = config.thresholds;
  if (total >= Number(t.core)) return 'core';
  if (total >= Number(t.minor)) return 'minor';
  if (total >= Number(t.optional)) return 'optional';
  return 'drop';
}

/**
 * 单条候选的最终决策。
 * @param {object} args {name, description, category, signals, score, grade, config}
 */
function decide({ category, grade, config }) {
  const promote = config.promote_by_score !== false;
  if (category === 'nonprop') return { importance: 'none', decision: 'drop', reason: '人体部位/抽象概念/声光天气，不属于道具' };
  if (category === 'part') return { importance: 'none', decision: 'drop', reason: '所属整体的部件，并入整体，不单建资产' };
  if (category === 'wardrobe') {
    if (promote && grade === 'core') return { importance: 'core', decision: 'keep', reason: '服饰被剧情单独当作物件使用，升级为核心道具' };
    return { importance: 'none', decision: 'merge_wardrobe', reason: '服饰穿戴，归入人物服饰字段，不作为独立道具' };
  }
  if (category === 'vehicle' || category === 'fixture') {
    return { importance: 'none', decision: 'merge_scene', reason: category === 'fixture' ? '固定装置/不可移动设施，归入场景本体，不作为道具' : '载具/大型设备，归入场景要素，不作为独立道具' };
  }
  if (category === 'setpiece') {
    if (promote && grade === 'core') return { importance: 'core', decision: 'keep', reason: '陈设被剧情激活（被操作/被破坏/藏有秘密等），升级为核心道具' };
    return { importance: 'none', decision: 'merge_scene', reason: '场景陈设，归入场景描述，不作为独立道具' };
  }
  if (category === 'generic') {
    if (grade === 'core' || grade === 'minor') return { importance: grade === 'core' ? 'core' : 'minor', decision: 'keep', reason: '泛指日用品因剧情功能升级为道具' };
    return { importance: 'none', decision: 'drop', reason: '泛指日用品/背景杂物，无剧情功能' };
  }
  if (grade === 'drop') return { importance: 'none', decision: 'drop', reason: '缺少剧情功能信号（总分 ≤ 0）' };
  if (grade === 'optional') return { importance: 'optional', decision: 'fold', reason: '剧情功能弱，默认折叠，可手动加入' };
  return { importance: grade === 'core' ? 'core' : 'minor', decision: 'keep', reason: grade === 'core' ? '核心剧情道具' : '次要剧情道具' };
}

// ── 关联人物/场景（用于「并入人物服饰 / 并入场景陈设」）──────────────────
function linkedCharacterOf(source, name, characterNames) {
  const hits = occurrences(source, [name]);
  if (!hits.length) return '';
  const idx = hits[0].index;
  const win = String(source || '').slice(Math.max(0, idx - 60), idx + 60);
  let best = '', bestPos = -1;
  for (const c of (characterNames || [])) {
    const nm = String(c || '').trim();
    if (!nm) continue;
    const p = win.lastIndexOf(nm);
    if (p > bestPos) { bestPos = p; best = nm; }
  }
  return best;
}

function linkedSceneOf(source, name, sceneNames) {
  const hits = occurrences(source, [name]);
  if (!hits.length) return '';
  const idx = hits[0].index;
  let best = '', bestPos = -1;
  const s = String(source || '');
  for (const sc of (sceneNames || [])) {
    const nm = String(sc || '').trim();
    if (!nm) continue;
    const p = s.lastIndexOf(nm, idx);
    if (p > bestPos) { bestPos = p; best = nm; }
  }
  return bestPos >= 0 && idx - bestPos < 4000 ? best : '';
}

// ── 判定模型提示词（只写类别与打分口径，不写具体物品名/项目名）────────────
function buildJudgePrompt(candidates, ctx) {
  const list = candidates.map((c, i) => {
    const eps = Array.isArray(c.episodes) ? c.episodes.join('、') : '';
    return `${i + 1}. 名称：${c.name}\n   提取描述：${String(c.description || '').slice(0, 120)}\n   出现集数：${eps || '未知'}\n   原文片段：${String(c.snippet || '').slice(0, 160) || '（无）'}`;
  }).join('\n');
  return `你是影视美术统筹，只做一件事：判断下面每个「候选物件」在剧情里属于哪一类、具备哪些剧情功能。\n`
    + `项目题材：${ctx.genreLabel || '通用'}；时代：${ctx.eraLabel || '遵循原文'}；故事背景：${String(ctx.background || '').slice(0, 300) || '未提供'}\n\n`
    + `【第一步·分类】每个候选只能选一类：\n`
    + `- wardrobe 服饰穿戴：穿在身上的衣物鞋帽、随身首饰与穿戴配饰；默认归入人物服饰，不作为独立道具；\n`
    + `- setpiece 场景陈设：构成空间的家具、固定装置、墙面装饰、普通餐具器皿、植物灯具；默认归入场景；\n`
    + `- vehicle 载具与大型设备：车船飞行器等交通工具与大型固定设备；默认归入场景要素；\n`
    + `- device 可携带设备/器材：手持或随身可携带的电子/仪器/工具类物件；按剧情功能分级；\n`
    + `- plot 剧情道具：对情节有作用的物件；\n`
    + `- generic 泛指日用品/背景杂物：无特征的日常消耗品、背景杂物；\n`
    + `- nonprop 非道具：人体部位、抽象概念、声音/光线/天气现象；\n`
    + `- group 群体物品：成批出现的同类物件（合并为一个资产，不拆条）。\n`
    + `注意：服饰/陈设只有在剧情把它们单独当物件使用时（被递出、被藏匿、被丢弃、作为信物或证据、被特写强调、被破坏）才算 plot，同时在 signals 里如实标出依据。\n\n`
    + `【第二步·信号】逐项判断，只依据给出的原文，禁止脑补：\n`
    + `- operated：被角色明确操作或持有（拿起、递出、摔碎、喝下、藏起、交换等）；\n`
    + `- recurring：在多个场次或多集反复出现；\n`
    + `- closeup：有特写/强调描写，或被剧情点名；\n`
    + `- plot_driver：是情节推动因素（信物、证据、凶器、钥匙、遗物、关键文件、导致冲突或转折）；\n`
    + `- symbolic：原文明示有象征意义或主题功能；\n`
    + `- state_effect：对人物状态或情绪转折有因果作用（药、毒、伤具等）；\n`
    + `- env_only：只在环境描写里一笔带过、无人操作；\n`
    + `- generic：泛指无特征的日用品。\n\n`
    + `【输出】严格只输出 JSON 数组，每项字段：name（原样抄回名称）、category、signals{operated,recurring,closeup,plot_driver,symbolic,state_effect,env_only,generic}（布尔）、evidence（支撑判断的原文逐字片段，≤40字；没有就空字符串）、linked_character（服饰类写关联人物名，没有空字符串）、linked_scene（陈设类写关联场景名，没有空字符串）、reason（一句话理由，≤30字）。\n`
    + `每个候选必须且只能输出一条，不得遗漏、不得新增、不得改名。找不到原文依据时把 evidence 留空，不要编造。\n\n`
    + `候选清单：\n${list}`;
}

function parseJudgeArray(text) {
  const cleaned = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('[');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '[') depth += 1;
    else if (ch === ']') { depth -= 1; if (depth === 0) { end = i; break; } }
  }
  const body = end > start ? cleaned.slice(start, end + 1) : cleaned.slice(start);
  try {
    const arr = JSON.parse(body);
    if (Array.isArray(arr)) return arr;
  } catch (_) { /* 落到截断修复 */ }
  const lastObj = body.lastIndexOf('}');
  if (lastObj > 0) {
    const repaired = body.slice(0, lastObj + 1) + ']';
    try {
      const arr = JSON.parse(repaired.replace(/,\s*]/g, ']'));
      if (Array.isArray(arr)) return arr;
    } catch (_) {}
  }
  return null;
}

/**
 * 对候选执行判定：模型给分类与信号 → 服务端复核 → 打分 → 决策。
 * @param {object} args
 *   {db, log, callModel, projectId, candidates, source, narration, characters, scenes, background}
 * @returns {Promise<{version, genre, judgments: Array, summary: object}>}
 */
async function judgeProps({ db, log, callModel, candidates, source, narration, characters, scenes, background }) {
  const baseConfig = loadConfig(db);
  const genre = detectGenre(`${background || ''}\n${String(source || '').slice(0, 4000)}`);
  const config = configForGenre(baseConfig, genre);
  const sourceText = String(source || '');
  const narrationText = String(narration || sourceText);
  const genreLabel = ({ mystery: '悬疑推理', fantasy: '奇幻玄幻', ancient: '古装宫廷', scifi: '科幻', workplace: '职场校园', modern: '现代都市', default: '通用' })[genre] || '通用';
  const era = /古|朝|皇帝|王爷|仙|妖|宗/.test(sourceText.slice(0, 3000)) ? '古装/架空古代' : '现代';
  const prompt = buildJudgePrompt(candidates.map((c) => ({
    ...c,
    snippet: c.snippet || deterministicSignals(sourceText, c.name, c.aliases).firstSnippet,
  })), { genreLabel, eraLabel: era, background });
  const raw = await callModel(prompt, '你是影视美术统筹，只输出 JSON 数组，不输出解释。');
  const parsed = Array.isArray(raw) ? raw : parseJudgeArray(raw);
  if (!Array.isArray(parsed)) {
    const err = new Error('道具判定模型未返回可解析结果（可能被截断），已停止入库以避免把服饰/陈设误当道具；请重试');
    err.code = 'PROP_JUDGE_PARSE_FAILED';
    throw err;
  }
  const byKey = new Map();
  for (const row of parsed) {
    const nm = String(row && row.name || '').trim();
    if (nm) byKey.set(nm, row);
  }
  const judgments = [];
  const missing = [];
  for (const c of candidates) {
    const row = byKey.get(c.name) || byKey.get(String(c.name || '').trim());
    if (!row) { missing.push(c.name); continue; }
    const det = deterministicSignals(narrationText, c.name, c.aliases);
    const catFromName = classifyCategory(c.name, c.description);
    const modelCat = String(row.category || '').trim();
    // 分类以「类名词根 + 模型判断」合并：类名词根命中服饰/陈设时，除非模型判为 plot 且有原文依据，否则按类名词根
    let category = ['wardrobe', 'setpiece', 'vehicle', 'fixture', 'part', 'device', 'plot', 'generic', 'nonprop', 'group'].includes(modelCat) ? modelCat : catFromName;
    // 类名词根命中服饰/陈设/载具/固定装置/部件/设备时，以类名词根为准：
    // 剧情激活的例外交给打分（≥核心阈值才升级），避免模型把陈设直接标成剧情道具。
    if (['wardrobe', 'setpiece', 'vehicle', 'fixture', 'part', 'device'].includes(catFromName)) category = catFromName;
    if (catFromName === 'nonprop' && modelCat !== 'plot') category = 'nonprop';
    // 信号复核：模型说不存在的不采信；模型说存在的必须有可核验依据
    const modelSignals = row.signals && typeof row.signals === 'object' ? row.signals : {};
    const evidence = String(row.evidence || '').trim();
    const evidenceOk = evidence ? quoteExists(sourceText, evidence) : false;
    const recurringByMeta = (Array.isArray(c.episodes) ? c.episodes.length : 0) >= 2 || det.occurrences >= 2;
    const signals = {
      // 「被操作/持有」是可以在原文里客观核验的动作，以服务端扫描为准（模型漏判不抹掉事实）。
      operated: det.operated,
      recurring: recurringByMeta,
      closeup: !!(modelSignals.closeup && det.closeup),
      plot_driver: !!(modelSignals.plot_driver && evidenceOk),
      symbolic: !!(modelSignals.symbolic && evidenceOk),
      state_effect: !!(modelSignals.state_effect && evidenceOk),
      env_only: !!(modelSignals.env_only && det.envOnly),
      generic: !!modelSignals.generic,
    };
    const { total, breakdown } = scoreSignals(signals, config);
    const grade = gradeOf(total, config);
    const verdict = decide({ category, grade, config });
    // 没有可核验原文出处 → 不入库，标「待核对」，不静默丢弃
    const evidenceText = evidenceOk ? evidence : (det.firstSnippet || '');
    let decision = verdict.decision;
    let importance = verdict.importance;
    let reason = String(row.reason || verdict.reason || '').trim() || verdict.reason;
    if (!evidenceText && decision !== 'drop') {
      decision = 'pending';
      importance = 'none';
      reason = '原文出处无法核对，标为待核对，不自动入库';
    }
    judgments.push({
      name: c.name,
      category,
      category_from_name: catFromName,
      signals,
      score: total,
      breakdown,
      grade,
      importance,
      decision,
      reason,
      evidence: evidenceText,
      evidence_verified: evidenceOk,
      linked_character: String(row.linked_character || '').trim() || linkedCharacterOf(sourceText, c.name, characters),
      linked_scene: String(row.linked_scene || '').trim() || linkedSceneOf(sourceText, c.name, scenes),
      occurrences: det.occurrences,
      episodes: Array.isArray(c.episodes) ? c.episodes : [],
      judge_version: config.version,
      genre,
    });
  }
  for (const nm of missing) {
    const det = deterministicSignals(narrationText, nm, []);
    judgments.push({
      name: nm, category: classifyCategory(nm, ''), category_from_name: classifyCategory(nm, ''),
      signals: {}, score: 0, breakdown: {}, grade: 'drop', importance: 'none',
      decision: 'pending', reason: '判定模型未覆盖该候选，标为待核对，不自动入库',
      evidence: det.firstSnippet || '', evidence_verified: false,
      linked_character: '', linked_scene: '', occurrences: det.occurrences,
      episodes: [], judge_version: config.version, genre,
    });
  }
  const summary = { total: judgments.length, core: 0, minor: 0, optional: 0, merged_wardrobe: 0, merged_scene: 0, dropped: 0, pending: 0 };
  for (const j of judgments) {
    if (j.decision === 'keep' && j.importance === 'core') summary.core += 1;
    else if (j.decision === 'keep') summary.minor += 1;
    else if (j.decision === 'fold') summary.optional += 1;
    else if (j.decision === 'merge_wardrobe') summary.merged_wardrobe += 1;
    else if (j.decision === 'merge_scene') summary.merged_scene += 1;
    else if (j.decision === 'pending') summary.pending += 1;
    else summary.dropped += 1;
  }
  log?.info?.('道具判定完成', { genre, version: config.version, ...summary });
  return { version: config.version, genre, judgments, summary, missing };
}

// ── 存量资产标记（纯文本，不调用生图，不改动数据）────────────────────────
/**
 * 对已有道具资产做一次同口径的文本判定，产出建议动作：
 * keep / merge_wardrobe / merge_scene / remove，附理由。
 * @returns {{action:string, category:string, reason:string, linked_character:string, linked_scene:string, score:number}}
 */
function tagLegacyAsset({ asset, source, characters, scenes, config }) {
  const name = String(asset && asset.name || '').trim();
  const desc = String(asset && (asset.description || asset.image_prompt) || '').trim();
  const category = classifyCategory(name, desc);
  const src = String(source || '');
  const det = deterministicSignals(src, name, Array.isArray(asset.aliases) ? asset.aliases : []);
  const recurring = (Array.isArray(asset.episodes) ? asset.episodes.length : 0) >= 2 || det.occurrences >= 2;
  const signals = {
    operated: det.operated, recurring, closeup: det.closeup,
    plot_driver: false, symbolic: false, state_effect: false,
    env_only: det.envOnly && !det.operated, generic: category === 'generic',
  };
  const cfg = config || clone(DEFAULT_CONFIG);
  const { total } = scoreSignals(signals, cfg);
  const grade = gradeOf(total, cfg);
  const linkedCharacter = linkedCharacterOf(src, name, characters);
  const linkedScene = linkedSceneOf(src, name, scenes);
  if (category === 'nonprop') return { action: 'remove', category, reason: '非道具（人体部位/抽象概念/声光天气）', linked_character: '', linked_scene: '', score: total };
  if (category === 'part') return { action: 'remove', category, reason: '所属整体的部件，应并入整体，不单建资产', linked_character: '', linked_scene: '', score: total };
  if (category === 'wardrobe') return {
    action: linkedCharacter ? 'merge_wardrobe' : 'remove', category,
    reason: linkedCharacter ? `服饰穿戴，建议并入人物「${linkedCharacter}」的服饰` : '服饰穿戴，且未定位到关联人物',
    linked_character: linkedCharacter, linked_scene: '', score: total,
  };
  if (category === 'setpiece' || category === 'vehicle' || category === 'fixture') return {
    action: linkedScene ? 'merge_scene' : 'remove', category,
    reason: linkedScene ? '场景陈设/固定装置/载具，建议并入关联场景' : '场景陈设/固定装置/载具，且未定位到关联场景',
    linked_character: '', linked_scene: linkedScene, score: total,
  };
  if (category === 'generic' && grade === 'drop') return { action: 'remove', category, reason: '泛指日用品/背景杂物，无剧情功能', linked_character: '', linked_scene: '', score: total };
  if (grade === 'drop') return { action: 'remove', category, reason: '缺少剧情功能依据（总分 ≤ 0）', linked_character: '', linked_scene: '', score: total };
  return { action: 'keep', category, reason: '有剧情功能依据，建议保留', linked_character: '', linked_scene: '', score: total };
}

function loadConfigSafe(db) {
  try { return db ? loadConfig(db) : clone(DEFAULT_CONFIG); } catch (_) { return clone(DEFAULT_CONFIG); }
}
module.exports = {
  CONFIG_VERSION, DEFAULT_CONFIG,
  ensureTable, loadConfig, saveConfig, configForGenre,
  detectGenre, classifyCategory,
  deterministicSignals, quoteExists,
  scoreSignals, gradeOf, decide,
  buildJudgePrompt, parseJudgeArray, judgeProps,
  tagLegacyAsset,
};
