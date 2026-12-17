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
const LOOK_ALLOW = /男|女|性别|年龄|青年|中年|老年|少年|儿童|五官|脸型|脸|国字脸|鹅蛋脸|瓜子脸|圆脸|方脸|长脸|下颌|下巴|颧|眉|眼|鼻|唇|嘴|耳|肤色|皮肤|肤质|白皙|偏暖|偏冷|冷白|暖白|小麦色|白净|气色|发|鬓|胡|须|体态|身形|身高|体型|身材|手|指节|服饰|衣|袍|裙|裤|衫|褂|鞋|靴|袜|帽|头巾|面纱|配饰|首饰|耳环|耳坠|项链|手镯|手链|领带|戒指|围巾|腰带|扣|补丁|刺青|纹身|疤|痣|胎记|伤痕|妆容|眼镜|斗笠|披风|斗篷|蓑衣|中山装|长袍|旗袍|唐装|汉服|襦裙|褙子|西装|风衣|大衣|夹克|毛衣|衬衫|衬衣|T恤|卫衣|连衣裙|长裙|短裙|吊带|牛仔裤|短裤|制服|病号服|睡衣|家居服|围裙|发簪|发冠|发带/;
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

// 性化/暴露服饰改写：小说原文里常写「黑色蕾丝内衣」「情趣内衣」，
// 直接进生图会出情色画面、被上游审核 400 拒绝，下游站位图也会跟着跑偏。
// 只替换服饰词、保留「上装/下装/外套」结构，避免删掉整句后模型画成裸体。
const WARDROBE_SANITIZE = [
  [/黑色蕾丝内衣/g, '黑色棉质长袖家居上衣'],
  [/蕾丝内衣裤|情趣内衣|性感内衣|蕾丝内衣/g, '棉质长袖家居上衣'],
  [/蕾丝内裤|丁字裤|情趣内裤/g, '棉质家居长裤'],
  [/文胸|胸罩|罩杯/g, '家居上衣'],
  [/内衣裤|内衣|内裤/g, '家居服'],
  [/比基尼/g, '家居服'],
  [/吊带袜|渔网袜/g, '棉袜'],
  [/蕾丝|镂空|透视|半透明|薄纱/g, ''],
  [/半裸|裸露|赤身|裸体/g, '正常着装'],
];
function desexualizeWardrobe(input) {
  let text = String(input == null ? '' : input);
  if (!text) return text;
  for (const [re, to] of WARDROBE_SANITIZE) text = text.replace(re, to);
  return text
    .replace(/[，,]\s*(?=[，,。；;])/g, '')
    .replace(/[，,]{2,}/g, '，')
    .replace(/为(?=[，,。；;])/g, '')
    .replace(/[，,]\s*$/, '')
    .trim();
}

function wardrobeOf(text) {
  return splitClauses(text)
    .flatMap((c) => c.split(/[，,]/).map((x) => x.trim()))
    .filter((x) => x && WARDROBE_RE.test(x) && !SCENE_ACTION_DENY.test(x))
    .join('，');
}

/** 从自由文本解析结构化身份（性别/年龄/五官/脸型/发型/肤色/体型/特征） */
// 身份只允许「不随剧情状态变化」的外观。面膜/水痕/湿发/汗/伤痕/妆容这类临时状态
// 混进身份会被变体原样搬走（主版敷着面膜 → 变体摘掉面具就成了另一张脸，2026-12-17 实测）。
const TRANSIENT_STATE_RE = /面膜|水痕|水渍|湿|淋|浸|汗|泪|血迹|血渍|红血丝|淤|红肿|绷带|纱布|妆容|口红|唇釉|粉底|油光|妆面/;

function parseIdentity(input) {
  const cleaned = cleanCharacterText(input).text;
  const clauses = cleaned ? cleaned.split(/[，,]/).map((x) => x.trim()).filter(Boolean) : [];
  // 临时状态不参与身份（服饰/状态走变体），只保留稳定外观。
  const stable = clauses.filter((c) => !TRANSIENT_STATE_RE.test(c));
  const pick = (re) => stable.filter((c) => re.test(c)).join('，');
  const genderAge = stable.filter((c) => /^(?:男|女)|性别|年龄|青年|中年|老年|少年|儿童/.test(c)).join('，');
  const face = pick(/脸型|脸|颌|下巴|颧/);
  const browEye = pick(/眉|眼|鼻|唇|嘴|耳/);
  const hair = pick(/发|鬓/);
  const skin = pick(/肤色|皮肤|肤质|白皙|偏暖|偏冷|冷白|暖白|小麦色|白净|气色/);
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
// 道具模板（2026-12-17 R7）：单一物件产品级展示，不写人物/场景/剧情；
// 多角度按需（正/侧/细节），不强制三视图，避免和「四视图人物设定」混在一起。
const DEFAULT_PROP_TEMPLATE = '单一物件产品级展示图，纯白无景背景，画面中只有这一件物品：无人物、无人影、无手部、无人物身体部位；材质、颜色、结构、磨损与关键细节清晰可辨；必要时附正面、45度侧面与局部细节特写，各视角材质与比例保持一致；画面中不生成任何文字、编号或标注。';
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
  // 人物描述直接来自小说原文时（有 description 会跳过 cleanCharacterText），
  // 内衣/蕾丝等性化服饰必须改写，否则资产图和下游站位图都会跑成暴露画面。
  identity = desexualizeWardrobe(identity);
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
  wardrobe = desexualizeWardrobe(cleanCharacterText(wardrobe).text);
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
  const baseWardrobeRaw = wardrobeOf(String((base && (base.description || base.image_prompt)) || ''))
    || String((base && (base.wardrobe || base.wardrobe_text)) || '').trim();
  // 原版服装只留「服装本体」：湿痕/血迹/面膜等临时状态不写进来，否则变体会把这些状态当成固定设定。
  const baseWardrobe = baseWardrobeRaw.split(/[，,]/).map((x) => x.trim())
    .filter((x) => x && !TRANSIENT_STATE_RE.test(x)).join('，');
  const stateRaw = String((variant && (variant.state_description || variant.variant_label)) || '');
  // 状态文本（换装/受伤/落雪等）只剔除场景标题、动作行与台词，不能用外观白名单硬过滤，
  // 否则「肩上落雪」这类合法状态会被丢掉。
  const stateCleaned = { text: lightStateText(stateRaw), changed: lightStateText(stateRaw) !== stateRaw, dropped: [] };
  const state = stateCleaned.text;
  const template = String(opt.template || '').trim();
  // 服饰类变体 vs 状态类变体（受伤/落雪等）用不同的「唯一改动」措辞，
  // 避免把「肩上落雪」说成「只改布料」。
  const isOutfit = !state || /换穿|换上|换成|改穿|穿上|披上|换装|服装|衣服|裙|衣|外套/.test(state);
  const changeLine = state
    ? `【唯一改动】${state}${isOutfit ? '，只改躯干与四肢的布料与配饰。' : '，只改与该状态相关的部位。'}`
    : '【唯一改动】仅更换服饰，其他一律不动。';
  // 单人参考图（从原版设定图裁出的面部特写 / 正面全身）由服务端裁剪并校验，编号按真实提交顺序：
  // 参考图1 = 原版整张设定图（编辑底图），参考图2 = 面部特写，参考图3 = 正面全身。
  const faceRefNo = Number(opt.faceRefNo) || 0;
  const frontRefNo = Number(opt.frontRefNo) || 0;
  const faceRefLine = faceRefNo > 0
    ? `【面部参考图】参考图${faceRefNo}是从参考图1同一张设定图裁出的原版面部特写，未做任何修改。脸必须与参考图${faceRefNo}是同一个人：脸型、眉形、眼睛、鼻子、嘴唇、肤色基调逐项一致，禁止重新设计五官。`
    : '';
  const frontRefLine = frontRefNo > 0
    ? `【全身参考图】参考图${frontRefNo}是原版正面全身视图（同一个人），变体正面全身的体型、头身比、发型长度与它一致。`
    : '';
  // 身份描述逐字沿用主版（单一真相源）：变体不再自行描述五官/肤色/发型，
  // 只把主版身份原句贴进提示词，避免「模型重新描述一遍 → 换了个人」。
  const identityLine = (identity && opt.includeIdentity !== false) ? `【身份·逐字沿用主版】${identity}。` : '';
  const baseWardrobeLine = baseWardrobe ? `【原版服装】${baseWardrobe}。` : '';
  // 实测（同账号 gpt-image-2，2026-12-12）：把「左侧面部特写禁止重绘」写成硬约束后，
  // 变体面部与原版一致；写成「以原图为底直接修改」的泛化措辞会重画成另一个人。
  const parts = [
    `【底图】参考图1是原版人物「${baseName}」的角色定妆三视图，本次只做一次局部修改，其他一律不动。`,
    faceRefLine,
    frontRefLine,
    identityLine,
    baseWardrobeLine,
    '【左侧面部特写·禁止重绘】画面最左侧三分之一是超大面部特写，必须与参考图1左侧的面部特写完全一致：同一个人、同一张脸、同一角度同一光线，眉毛、眼睛、鼻子、嘴唇逐项相同，禁止重塑五官，禁止美颜，禁止换脸。',
    '【右侧三视图】正视图、侧视图、后视图同样是这个人，脸型五官与左侧面部特写一致。',
    changeLine,
    '【不变】脸型五官、发型（发色/发长/发型与发丝走向）、肤色、体态、站姿、纯白背景、多格排版与格位比例全部与参考图1一致，严禁重排构图，严禁改成单张，严禁在画面中出现文字。',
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
  desexualizeWardrobe,
  isContaminated, composeCharacterPrompt, composeVariantPrompt, invalidateStyleTexts,
  DEFAULT_CHAR_TEMPLATE, DEFAULT_SCENE_TEMPLATE, DEFAULT_PROP_TEMPLATE, NEUTRAL_POSE,
};