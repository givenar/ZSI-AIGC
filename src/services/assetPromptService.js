'use strict';
/**
 * 资产生图提示词服务（服务端唯一入口）。
 *
 * 设计原则（2026-12-11 修复）：
 * 1. 风格只能由服务端按项目 style_snapshot / style_key 拼装，前端传来的提示词里
 *    任何风格段落（含历史写死的「3D国风动漫风格」）一律剔除，不参与最终提示词。
 * 2. 人物提示词走白名单：只保留性别年龄、五官、脸型、发型、肤色、体型、服饰、配饰、
 *    标志性特征；场景/地点、剧情动作、对白、镜头语言一律剔除并打标（保留原文供查看）。
 * 3. 变体的身份部分逐字复制主版，只允许改变服饰与状态。
 */
const styleService = require('./styleService.js');

// 历史上前端/模板写死的风格段落（两个版本都要能识别）
const LEGACY_STYLE_BLOCKS = [
  '中国3D动画电影角色设定：风格化CG建模，清晰简练的五官轮廓，动画材质与柔和棚光，皱纹以简洁雕刻形体表现，保持描述中的年龄、脸型和正常身体比例。纯白无景背景。',
  '3D国风动漫风格：中国3D动画电影角色设定，风格化CG建模，清晰简练的五官轮廓，动画材质与柔和棚光，圆润立体，饱和明快配色。纯白无景背景。',
  '3D国风动漫风格',
  '3D国漫动漫风格',
];

let presetStyleTextsCache = null;
function presetStyleTexts() {
  if (presetStyleTextsCache) return presetStyleTextsCache;
  const out = new Set(LEGACY_STYLE_BLOCKS);
  try {
    for (const s of styleService.loadPresets().styles) {
      for (const k of ['image_prompt_prefix', 'image_prompt_suffix', 'asset_style_zh']) {
        const v = String(s[k] || '').trim();
        if (v) out.add(v);
      }
    }
  } catch (_) {}
  presetStyleTextsCache = [...out].sort((a, b) => b.length - a.length);
  return presetStyleTextsCache;
}
// 风格配置可能热更新（后台「画面风格」），每次按 key 失效一次即可
function invalidateStyleTexts() { presetStyleTextsCache = null; }

/** 去掉文本里所有已知风格段落（保留其余内容），返回 {text, removed} */
function stripStyleText(input) {
  let text = String(input == null ? '' : input);
  let removed = 0;
  for (const block of presetStyleTexts()) {
    if (!block) continue;
    if (text.indexOf(block) < 0) continue;
    const parts = text.split(block);
    removed += parts.length - 1;
    text = parts.join('');
  }
  // 遗留的「XX风格：」空壳行
  text = text.replace(/^[\s,，。;；]*(?:\dD|2D|3D)?[^\n。，]{0,8}风格[：:]?\s*$/gm, '');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  text = text.replace(/^[\s,，。;；]+|[\s,，]+$/g, '');
  return { text, removed };
}

// 人物白名单：外貌/服饰字段
const LOOK_ALLOW = /男|女|性别|年龄|青年|中年|老年|少年|儿童|五官|脸型|脸|国字脸|鹅蛋脸|瓜子脸|圆脸|方脸|长脸|下颌|下巴|颧|眉|眼|鼻|唇|嘴|耳|肤色|皮肤|肤质|发|鬓|胡|须|体态|身形|身高|体型|身材|手|指节|服饰|衣|袍|裙|裤|衫|褂|鞋|靴|袜|帽|头巾|面纱|配饰|首饰|耳环|耳坠|项链|手镯|手链|领带|戒指|围巾|腰带|扣|补丁|刺青|纹身|疤|痣|胎记|伤痕|妆容|眼镜|斗笠|披风|斗篷|蓑衣|中山装|长袍|旗袍|唐装|汉服|襦裙|褙子|西装|风衣|大衣|夹克|毛衣|衬衫|衬衣|T恤|卫衣|连衣裙|长裙|短裙|吊带|牛仔裤|短裤|制服|病号服|睡衣|家居服|围裙|发簪|发冠|发带/;
// 场景/动作/剧情黑名单（命中即剔除；含道具名，避免「笔帽」被当成服饰「帽」）
const SCENE_ACTION_DENY = /▲|【|】|：|:|[“”「」『』"]|[（(]\s*(?:男|女)声|(?:男|女)声[·・：:]|场景\s*\d|第\s*\d+\s*集|(?:^|[\s，,。；;])(?:内|外)\s*[日夜晚晨昏]|室内|室外|客厅|卧室|厨房|浴室|走廊|楼道|楼梯|门口|院子|庭院|街道|马路|车内|办公室|病房|教室|酒店|餐厅|酒吧|仓库|储藏间|天花板|地板|地面|墙面|窗户|窗外|沙发|床上|桌前|桌边|椅子上|床头|钢笔|毛笔|铅笔|笔帽|手机|茶杯|茶壶|酒壶|折扇|铜钱|钥匙|香炉|灯笼|包袱|箱子|报纸|被雨|淋湿|湿了|沾着|蹭着|镜头|画面外|特写|中景|近景|远景|全景|俯拍|仰拍|运镜|推近|拉远|环境音|（(?:镜头|声音|画面)|(?:站|坐|走|跑|跪|趴|躺|蹲|靠|抱|拿|握|推|拉|抬|低|转|挥|伸|摸|拍|扔|塞|穿进|掏出|看向|盯着|望着|冲|扑|撞|踢|喊|叫|哭|笑|说|问|答|道|洇|渗|浸|贴|裹|拎|扶|撑|按|扯|拽|掀|抖|擦|抹|涂|踩|踏|跨|回头|转身)(?:着|了|在|向|上|下|进|出|过)/;

// 提示词指令/模板用语（不是人物外观），命中即剔除
const INSTRUCTION_DENY = /禁止|严禁|不得|必须|统一|一致|保持|参考图|原版|本剧|全部镜头|同一张脸|撞脸|【|】|画面中|输出|要求/;
function splitClauses(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .split(/[。；;\n]/)
    .map((x) => x.trim().replace(/^[，,、\s]+|[，,、\s]+$/g, ''))
    .filter(Boolean);
}

/**
 * 清掉人物文本里的场景/动作/对白/镜头内容，只留白名单内的外观与服饰。
 * @returns {{text:string, kept:string[], dropped:string[], changed:boolean}}
 */
// 变体状态文本的轻量清洗：只去掉场景标题、▲动作行、引号台词与镜头用语，保留服饰/伤势/落雪等状态词。
function lightStateText(input) {
  return stripStyleText(input).text
    .replace(/【[^】]*(?:场景|镜头|剧情动作)[^】]*】/g, '')
    .replace(/[▲△●]/g, '；')
    .replace(/[“"「『][^”"」』]{0,80}[”"」』]/g, '')
    .replace(/第\s*\d+\s*集/g, '')
    .replace(/[；;]{2,}/g, '；')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanCharacterText(input) {
  // 先剔掉「【一致性】…」「【剧情动作】…」这类模板段落，再逐句过白名单
  const stripped = stripStyleText(input).text
    .replace(/【一致性】[\s\S]*?(?=【|$)/g, '')
    .replace(/【剧情动作】[\s\S]*?(?=【|$)/g, '')
    .replace(/【外貌设定】/g, '');
  const kept = [];
  const dropped = [];
  const seen = new Set();
  for (const clause of splitClauses(stripped)) {
    // 单句里常混「穿家居服，坐在沙发上涂指甲油」：按逗号再切一层
    for (const piece of clause.split(/[，,]/).map((x) => x.trim()).filter(Boolean)) {
      if (INSTRUCTION_DENY.test(piece)) { dropped.push(piece); continue; }
      if (SCENE_ACTION_DENY.test(piece)) { dropped.push(piece); continue; }
      if (!LOOK_ALLOW.test(piece)) { dropped.push(piece); continue; }
      if (seen.has(piece)) continue;
      seen.add(piece);
      kept.push(piece);
    }
  }
  const text = kept.join('，').replace(/[，,]{2,}/g, '，').replace(/^[，,。；;\s]+|[，,。；;\s]+$/g, '');
  return { text, kept, dropped, changed: dropped.length > 0 };
}

// 从一句里抽出「服饰/状态」部分（变体允许变化的部分）
const WARDROBE_RE = /穿|衣|袍|裙|裤|衫|褂|鞋|靴|袜|帽|头巾|面纱|配饰|首饰|耳环|耳坠|项链|手镯|手链|戒指|围巾|腰带|外套|夹克|西装|T恤|毛衣|衬衣|衬衫|长裙|短裙|短袖|吊带|披风|斗篷|风衣|大衣|中山装|旗袍|汉服|制服|卫衣|补丁|赤脚|裸足|湿透|染血|破损|伤|疤|绷带|妆容|浴巾|毛巾|浴袍|家居服|睡衣|吊带裙/;

function wardrobeOf(text) {
  return splitClauses(text)
    .flatMap((c) => c.split(/[，,]/).map((x) => x.trim()))
    .filter((x) => x && WARDROBE_RE.test(x) && !SCENE_ACTION_DENY.test(x))
    .join('，');
}

/** 从自由文本解析结构化身份（性别/年龄/五官/脸型/发型/肤色/体型/特征） */
function parseIdentity(input) {
  const cleaned = cleanCharacterText(input).text;
  const clauses = cleaned ? cleaned.split(/[，,]/).map((x) => x.trim()).filter(Boolean) : [];
  const pick = (re) => clauses.filter((c) => re.test(c)).join('，');
  const genderAge = clauses.filter((c) => /^(?:男|女)|性别|年龄|青年|中年|老年|少年|儿童/.test(c)).join('，');
  const face = pick(/脸型|脸|颌|下巴|颧/);
  const browEye = pick(/眉|眼|鼻|唇|嘴|耳/);
  const hair = pick(/发|鬓/);
  const skin = pick(/肤色|皮肤|肤质/);
  const body = pick(/体态|身形|身高|体型|身材|肩/);
  const signature = pick(/刺青|纹身|疤|痣|胎记|伤痕|胡|须|眼镜|手|指节/);
  const wardrobe = clauses.filter((c) => WARDROBE_RE.test(c)).join('，');
  // 去重：字段间会重叠（如「鼻头圆润」同时命中五官与特征），按出现顺序只保留一次
  const appearanceParts = [];
  for (const rawPart of [genderAge, face, browEye, hair, skin, body, signature]) {
    for (const part of String(rawPart || '').split(/[，,]/).map((x) => x.trim()).filter(Boolean)) {
      if (!appearanceParts.includes(part)) appearanceParts.push(part);
    }
  }
  return {
    gender_age: genderAge, face, features: browEye, hair, skin, body, signature, wardrobe,
    appearance: appearanceParts.join('，'),
    cleaned,
  };
}

/** 身份文本（人物提示词/变体身份锁的唯一来源） */
function identityTextOf(asset, baseAsset) {
  const src = baseAsset || asset || {};
  // 身份以最新 description 为准（identity_text/image_prompt 可能是旧模板产物，会与描述不一致）
  const desc = String(src.description || '');
  if (desc) return parseIdentity(desc).appearance || cleanCharacterText(desc).text;
  const stored = src.identity || src.identity_text;
  if (stored) {
    if (typeof stored === 'string') return stripStyleText(stored).text.trim();
    const obj = stored;
    const parts = [obj.gender_age, obj.face, obj.features, obj.hair, obj.skin, obj.body, obj.signature]
      .map((x) => String(x || '').trim()).filter(Boolean);
    if (parts.length) return parts.join('，');
  }
  const raw = String(src.image_prompt || '');
  // 主版没存结构化身份时，退回清洗后的外观整句，保证变体仍能逐字沿用主版描述。
  return parseIdentity(raw).appearance || cleanCharacterText(raw).text;
}

/** 资产是否含场景/动作（用于存量资产打标，不改数据） */
function isContaminated(asset) {
  if (!asset) return false;
  if (asset.type !== '人物') return false;
  if (asset.prompt_cleanup && asset.prompt_cleanup.cleaned) return true;
  const raw = String(asset.image_prompt || '') + '\n' + String(asset.description || '');
  return cleanCharacterText(raw).changed;
}

const DEFAULT_CHAR_TEMPLATE = '角色肖像图，使用纯白无景背景，中国人，生成全身三视图以及一张面部特写(最左边占满三分之一的位置是超大面部特写)，右边三分之二放正视图、侧视图、后视图，左边脸部特写不要太窄，严禁在画面中生成任何文字。';
const DEFAULT_SCENE_TEMPLATE = '场景背景图，不要出现人物，每次生图必须严格按照以下 2x2 布局（四格）执行：图 1 (左上，主视图)：呈现完整的 [环境背景]，[核心主体] 位于其中。图 2 (右上，正面聚焦视图)：更正面的透视角度，拉近并聚焦于 [核心主体]，展现空间深度。图 3 (左下，高处俯视透视图)：高角度的透视图，从上方斜看 [核心主体] 和周围的地面/环境。图 4 (右下，正交平面顶视图)：垂直正上方的正交平面图，展示 [核心主体] 在地面上的精确形状和位置。一致性与限制要求：四个视角必须在同一张图片中生成，必须保持统一的光影类型、材质纹理和物体特征，严禁在画面中生成任何字母、数字、指示线或多余标记。';
const DEFAULT_PROP_TEMPLATE = '道具/物品参考图，纯色空白背景，写实质感，突出材质与细节纹理，生成三视图：左侧为正面图（完整展示道具全貌），中间为45度侧视图（展现立体轮廓与厚度），右侧为局部细节特写（放大展示关键纹理、文字、磨损痕迹等标志性特征）。三视图必须保持完全一致的材质、颜色、尺寸比例和光影风格，严禁在画面中生成任何多余的文字、编号或标注。';
const NEUTRAL_POSE = '中性站姿，双手自然下垂，不表现任何剧情动作、场景环境与陈设，画面内不出现其他人物。';

/**
 * 人物生图提示词：白名单结构化拼装。
 * @param {object} asset 资产记录（含 identity / image_prompt / description / edited_image_prompt）
 * @param {object} opts {template, baseAsset}
 */
function composeCharacterPrompt(asset, opts) {
  const opt = opts || {};
  const base = opt.baseAsset || null;
  const raw = String(
    (asset && (asset.description || asset.image_prompt)) || ''
  );
  const descText = String((asset && asset.description) || '').trim();
  let identity = descText || identityTextOf(asset, base) || '';
  if (!descText) {
    // 仅在没有 description 时清洗+限长，避免截掉 description 里的服饰
    identity = cleanCharacterText(identity).text;
    if (identity.length > 120) identity = identity.slice(0, 120).replace(/[，,][^，,]*$/, '');
  }
  const gender = String((asset && asset.gender) || '').trim();
  const age = String((asset && asset.age) || '').trim();
  const genderAge = [gender, age].filter((x) => x && x !== '信息未知').join('，');
  // 身份文本缺性别/年龄时用资产字段补齐（模型描述里经常不写）
  if (identity) {
    if (gender && gender !== '信息未知' && !/男|女/.test(identity)) identity = gender + '，' + identity;
    if (age && age !== '信息未知' && !/青年|中年|老年|少年|儿童/.test(identity)) identity = identity + '，' + age;
  }
  let wardrobe = descText ? '' : (String((asset && (asset.wardrobe || asset.wardrobe_text)) || '').trim()
      || wardrobeOf(String((asset && asset.image_prompt) || '')));
  wardrobe = cleanCharacterText(wardrobe).text;
  if (wardrobe.length > 80) wardrobe = wardrobe.slice(0, 80).replace(/[，,][^，,]*$/, '');
  const cleaned = cleanCharacterText(raw);
  const core = [identity || genderAge, wardrobe].filter(Boolean).join('，').replace(/[，,]{2,}/g, '，');
  const template = String(opt.template || DEFAULT_CHAR_TEMPLATE).trim();
  const editable = String(asset && asset.edited_image_prompt || '').trim();
  const parts = [
    core ? '【人物外观】' + core + '。' : '',
    NEUTRAL_POSE,
    template,
    editable && !identity.includes(editable) ? stripStyleText(editable).text : '',
  ].filter(Boolean);
  return {
    prompt: parts.join('\n'),
    cleaned: cleaned.changed,
    removed: cleaned.dropped,
    identity,
    wardrobe,
  };
}

/**
 * 人物变体提示词：身份逐字复制主版，只允许改变服饰/状态。
 * @param {object} base 主版资产（身份唯一真相）
 * @param {object} variant 变体资产（只存可变部分）
 */
function composeVariantPrompt(base, variant, opts) {
  const opt = opts || {};
  const baseName = String((base && base.name) || (variant && variant.variant_of_name) || '').trim();
  const identity = identityTextOf(null, base) || '';
  const baseWardrobe = wardrobeOf(String((base && (base.description || base.image_prompt)) || ''))
    || String((base && (base.wardrobe || base.wardrobe_text)) || '').trim();
  const stateRaw = String((variant && (variant.state_description || variant.variant_label)) || '');
  // 状态文本（换装/受伤/落雪等）只剔除场景标题、动作行与台词，不能用外观白名单硬过滤，
  // 否则「肩上落雪」这类合法状态会被丢掉。
  const stateCleaned = { text: lightStateText(stateRaw), changed: lightStateText(stateRaw) !== stateRaw, dropped: [] };
  const state = stateCleaned.text;
  const template = String(opt.template || '').trim();
  const parts = [
    `【人物变体·基于原版原图修改】以原版人物「${baseName}」为唯一基础，参考图就是原版原图，以这张原图为底直接修改，不得重新画成另一个人。`,
    // 默认不把身份描述写进生图提示词：A/B 实测（5 组）显示，文字身份一旦与主版图性别/年龄冲突，
// 模型会按文字重画脸（2/4 组漂移），而"以参考图为准"的写法 4/4 保持同一张脸。
    // 身份描述仍逐字保存在变体的 identity_text 与提示词审计日志里，供核对与追溯。
    (opt.includeIdentity && identity)
      ? `【主版身份存档·仅供核对】${identity}。以上文字只用于核对主版长相，不是重画依据；性别、年龄感、脸型、五官、发型、肤色、身形一律以参考图为准，文字与图冲突时以图为唯一准绳。`
      : '',
    '【长相以参考图为准】不得重新描述或设计五官，也不得改变性别与年龄；脸型、五官比例、发型与年龄感一律照搬参考图。',
    '【绝对不变】脸型、五官（眉眼鼻唇）、肤色、发型款式/颜色/长度、妆容、身形、年龄感与气质，任何情况下都必须与原版参考图完全一致，不得重新描述或改写主版长相。',
    baseWardrobe ? `原版服装（保留不变的部分）：${baseWardrobe}。` : '',
    state ? `【唯一允许改变】本状态的服饰/状态变化（依据剧本）：${state}。` : '【唯一允许改变】仅更换服饰与状态，其余一律不变。',
    '【版式与原版完全一致】参考图是什么排版，变体就必须是什么排版：原版若是全身三视图加左侧面部特写，变体必须同样是全身三视图加左侧面部特写；每个小图的位置、视角、朝向、大小比例、背景、留白都与参考图原版一一对应，禁止改成单张、禁止减少格数、禁止重新构图。',
    '以原版参考图为底做局部修改：只改上面【唯一允许改变】写出的服饰/状态，脸型五官肤色身形、发型头饰与三视图排版一律照抄原版参考图，禁止重新生成另一张脸，禁止整张图重画。',
    NEUTRAL_POSE,
    template,
  ].filter(Boolean);
  return {
    prompt: parts.join('\n'),
    cleaned: stateCleaned.changed,
    removed: stateCleaned.dropped,
    identity,
    wardrobe: baseWardrobe,
    state,
  };
}

module.exports = {
  stripStyleText, cleanCharacterText, parseIdentity, identityTextOf, wardrobeOf,
  isContaminated, composeCharacterPrompt, composeVariantPrompt, invalidateStyleTexts,
  DEFAULT_CHAR_TEMPLATE, DEFAULT_SCENE_TEMPLATE, DEFAULT_PROP_TEMPLATE, NEUTRAL_POSE,
};