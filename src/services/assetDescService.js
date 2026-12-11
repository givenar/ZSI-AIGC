'use strict';
/**
 * 人物 description 的拼装与校验（唯一规范，版本 2026-12-11.1）。
 * 目标：description 只写"长什么样、穿什么"，一段话 60–180 字；
 * 禁止场景/动作/对白/其他人物/剧本符号/"未知"；与 gender、age 字段一致。
 * 出图提示词另由 assetPromptService 拼装，绝不把提示词回写进 description。
 */

const DESC_SPEC_VERSION = '2026-12-11.1';

const SCENE_WORDS = /书房|客厅|卧室|厨房|教室|办公室|走廊|大厅|院子|街道|街口|巷子|门口|屋内|房间|窗外|沙发|书桌|椅子|床|柜子|茶几|餐桌|公交站|站牌|楼道|电梯|车内|车内饰|地板|地砖|天花|墙面|灯下|灯前/;
const ACTION_WORDS = /坐|站|跪|躺|蹲|抱|拿|握|推门|走进|走出|跑|转身|低头|抬头|看向|盯着|擦|(?<![水干])洗(?![过旧涤得成白])|递|接|喝|吃|抬|举|抓|扯|摔|抱紧|回头|点头|摇头|说话|问道|答道|喊道|哭|笑|叹|沉默|皱眉|咬牙/;
const FORMAT_MARKS = /[▲△●]|【|】|第\s*\d+\s*集|\b(?:内|外)\s*[日夜晨昏]/;
const UNKNOWN_WORDS = /信息未知|未知|不详|待补充|不确定|无法判断|未明确|未有明确|为空字符串|为空|推断|推测|推定/;
const DIALOGUE_RE = /[“"「『][^”"」』]{2,}[”"」』]|[\u4e00-\u9fa5A-Za-z]{1,6}\s*[（(][^）)]{1,20}[）)]\s*[：:]/;

// 外貌覆盖类别：年龄性别 / 体型 / 发型 / 五官 / 肤色 / 服饰
const CATEGORY_RES = [
  ['年龄性别', /(男|女)[性人]?|儿童|少年|青年|中年|老年|孩童|少女|妇人|老人/],
  ['体型', /身材|体型|身量|高挑|瘦|胖|魁梧|纤|修长|矮|壮|匀称|单薄|结实/],
  ['发型', /发|辫|髻|刘海|寸头|长发|短发|卷发|束发|盘发/],
  ['五官', /脸|眼|眉|鼻|唇|嘴|下颌|颧骨|五官|面容|额头|耳/],
  ['肤色', /肤色|皮[肤色]|白|黑|蜡黄|苍白|古铜|麦色|红润/],
  ['服饰', /穿|衣|衫|袍|裙|裤|鞋|靴|外套|披风|斗篷|甲|帽|围巾|手套|腰带|配饰|耳环|项链|浴巾|毛巾|裹|身着|身披/],
];

const OUTFIT_KEYS = ['top', 'bottom', 'outerwear', 'shoes', 'accessories'];
const APPEARANCE_KEYS = ['build', 'hair', 'face', 'skin'];

function clean(v) {
  return String(v == null ? '' : v)
    .replace(/(?:推断|推测|推定)(?:为|是|约)?/g, '')
    .replace(/结合[^，。；]{0,8}/g, '')
    .replace(/\s+/g, ' ').replace(/[；;]{2,}/g, '；').trim();
}

/** 「长度及颜色未说明」「为空字符串」「（颜色为推断）」这类占位短语没有信息量，拼装前剔除。 */
function dropUnknownPhrases(s) {
  return String(s || '')
    // 先去掉「（…为推断）」这类模型自注
    .replace(/[（(][^）)]{0,12}(?:推断|推测|未知|待确认)[^）)]*[）)]/g, '')
    .split(/[，,；;]/)
    .map((x) => x.trim())
    .filter((x) => x && !/未说明|未描述|未提及|未明确|未有明确|不明|不详|未知|无法判断|待补充|待确认|为空字符串|为空|无内容|暂无|剧本|原文/.test(x))
    .join('，');
}

function joinParts(parts) {
  return parts.map((x) => dropUnknownPhrases(clean(x))).filter(Boolean).join('，')
    .replace(/，{2,}/g, '，')
    .replace(/([，。])\s*[，。]/g, '$1')
    .replace(/[，。]$/, '');
}

/** 用结构化字段按固定顺序拼 description；字段缺就跳过，不写"未知"。 */
function buildDescription(fields) {
  const f = fields || {};
  const ap = f.appearance || {};
  const of = f.outfit || {};
  const gender = clean(f.gender) === '男' || clean(f.gender) === '女' ? clean(f.gender) : '';
  const age = clean(f.age_group || f.age);
  const head = joinParts([age, gender ? gender + '性' : '']);
  const body = joinParts([
    clean(ap.build),
    clean(ap.hair),
    clean(ap.face),
    clean(ap.skin),
  ]);
  const ov = (v) => dropUnknownPhrases(clean(v));
  const CLOTH_RE = /衣|衫|袍|裙|裤|鞋|靴|外套|铠甲|短甲|软甲|皮甲|帽|斗篷|披风|大褂|衬衫|T恤|卫衣|西装|风衣|制服|背心|短袖|长袖|夹克|牛仔|浴巾|毛巾|睡衣|围裙|手套|赤脚|裸足/;
  const cw = (v) => { const x = ov(v); return CLOTH_RE.test(x) ? x : ''; };
  const ACC_RE = /眼镜|耳环|耳钉|项链|手镯|手链|腰带|围巾|帽子|戒指|发簪|发带|头饰|胸针|领带|领结|手套/;
  const accText = ov(of.accessories);
  const wholeText = ov(of.top) || ov(of.bottom);
  const isWhole = /浴巾|浴袍|浴衣/.test(wholeText);
  let outfit;
  if (isWhole) {
    // 浴巾/浴袍是整件式，不能拆成上装+下装
    let w = wholeText.replace(/^(?:身上|只|裹着|一条|条|上装为|下装为)\s*/g, '').replace(/^一条/, '')
      .replace(/(?:裹身|裹着|披身|披着)[。，,]*$/, '').trim();
    outfit = joinParts([
      w ? `身上只裹着一条${w}` : '',
      cw(of.shoes) ? (/未穿|赤脚|无鞋/.test(cw(of.shoes)) ? '赤脚' : `脚穿${cw(of.shoes)}`) : '',
      accText && ACC_RE.test(accText) ? `配饰为${accText}` : '',
    ]);
  } else {
    outfit = joinParts([
      cw(of.top) ? `上装为${cw(of.top)}` : '',
      cw(of.bottom) ? `下装为${cw(of.bottom)}` : '',
      cw(of.outerwear) ? `外套为${cw(of.outerwear)}` : '',
      cw(of.shoes) ? (/未穿|赤脚|无鞋/.test(cw(of.shoes)) ? '赤脚' : `脚穿${cw(of.shoes)}`) : '',
      accText && ACC_RE.test(accText) ? `配饰为${accText}` : '',
    ]);
  }
  const marks = Array.isArray(f.marks) ? f.marks.map(clean).filter(Boolean) : [];
  const text = joinParts([head, body, outfit, marks.join('，')]);
  return text ? text + '。' : '';
}

/** 从已有自由文本里尽量抽出结构化字段（用于存量资产和模型没给结构的情况）。 */
function parseFieldsFromText(text, gender, age) {
  const t = clean(text)
    // 旧描述里的模板块先整段丢掉，否则会把「五官、脸型…在本剧全部镜头中固定不变」当成外貌
    .replace(/【一致性】[\s\S]*?(?=【|$)/g, '')
    .replace(/【剧情动作】[\s\S]*?(?=【|$)/g, '')
    .replace(/【外貌设定】/g, '')
    .split(/[，,；;。]/)
    .filter((x) => !/本剧|全部镜头|禁止|固定不变|一致|统一|参考图|不得|严禁/.test(x))
    .join('，');
  const pick = (re) => {
    const m = t.match(re);
    return m ? clean(m[0]) : '';
  };
  const stripPrefix = (s) => clean(s).replace(/^(?:上装|下装|上衣|裤子|外套|鞋|配饰)(?:为|是)?/, '').replace(/^(?:身穿|穿着|身着|脚穿)/, '');
  const GARMENT = /衣|衫|袍|裙|裤|鞋|靴|外套|甲|帽|斗篷|披风|大褂|衬衫|T恤|卫衣|西装|风衣|制服|背心|短袖|长袖|夹克|牛仔|围巾|腰带|眼镜|耳环|项链|手镯|戒指|发簪/;
  const raw = (re) => {
    const m = t.match(re);
    const v = m ? stripPrefix(m[0]) : '';
    // 正则容易把「从口袋里摸出」这类动作片段当成服饰，必须含服饰词才接受
    return GARMENT.test(v) ? v : '';
  };
  return {
    gender: gender || '',
    age_group: age || '',
    appearance: {
      build: pick(/(?:身材|体型|身量)[^，。；]{0,12}/),
      hair: pick(/(?:[^，。；]{0,6}?(?:长发|短发|卷发|寸头|辫子|发髻|束发|盘发|刘海|白发|黑发|金发|栗发)[^，。；]{0,8})/),
      face: pick(/(?:脸型|脸庞|面庞|面容|五官)[^，。；]{0,16}/),
      skin: pick(/(?:肤色|皮肤)[^，。；]{0,12}/),
    },
    outfit: {
      top: raw(/(?:上装|上衣|身穿|穿着|身着|身上只裹着|只裹着|裹着|披着)[^，。；]{0,18}/),
      bottom: raw(/(?:下装|裤子|长裤|短裤|裙)[^，。；]{0,14}/),
      outerwear: raw(/(?:外套|外衣|斗篷|披风|大衣|夹克|甲)[^，。；]{0,14}/),
      shoes: raw(/(?:鞋|靴)[^，。；]{0,12}/),
      accessories: raw(/(?:眼镜|耳环|项链|手镯|腰带|围巾|帽子|戒指|发簪)/),
    },
    marks: (t.match(/(?:伤疤|疤痕|刀疤|胎记|痣|纹身|划伤|伤口|病斑|残疾|断臂|瞎)[^，。；]{0,8}/g) || []).slice(0, 3),
    inferred_fields: [],
  };
}

/** 校验 description；返回 { ok, reasons[], coverage[], length } */
function validateDescription(text, opts) {
  const o = opts || {};
  const t = clean(text);
  const reasons = [];
  if (!t) reasons.push('描述为空');
  if (t.length < 12) reasons.push(`长度不足（${t.length}<12）`);
  if (t.length > 220) reasons.push(`长度超限（${t.length}>220）`);
  if (FORMAT_MARKS.test(t)) reasons.push('含剧本格式符号（▲/【】/第X集/场景头）');
  if (DIALOGUE_RE.test(t)) reasons.push('含对白或"人名（…）："格式');
  if (UNKNOWN_WORDS.test(t)) reasons.push('含"未知/不详/待补充"');
  if (SCENE_WORDS.test(t)) reasons.push('含场景/地点/陈设');
  if (ACTION_WORDS.test(t)) reasons.push('含动作/事件动词');
  // 主版一条造型：出现「另有/此前/随后换穿/换上/脱下」等换装叙述即为两套混写
  if (/另有|另穿|另着|另换|另配|此前(?:裹|穿|身)|随后(?:换穿|换上)|换穿|换上|再穿上|再穿|脱下了?/.test(t)) reasons.push('主版混入第二套服饰或换装过程');
  for (const nm of (o.otherNames || [])) {
    if (nm && nm.length > 1 && nm !== o.name && t.includes(nm)) { reasons.push(`含其他人物名「${nm}」`); break; }
  }
  if (t && /[，、；：]$|[,;:]$/.test(t)) reasons.push('句子在半句处被截断');
  const coverage = CATEGORY_RES.filter(([, re]) => re.test(t)).map(([k]) => k);
  if (coverage.length < 2) reasons.push(`外貌类别覆盖不足（${coverage.length}<2：${coverage.join('/') || '无'}）`);
  // 衣物必须落到具体描述，否则「外套为甲油」这类脏数据会溜过校验
  if (!/上装|下装|外套|脚穿|赤脚|裹着|披着|身着|身穿/.test(t)) reasons.push('缺少具体服饰');
  if (o.gender && (o.gender === '男' || o.gender === '女') && !new RegExp(o.gender === '男' ? '男' : '女').test(t)) {
    reasons.push('与 gender 字段不一致');
  }
  if (o.age && /儿童|少年|青年|中年|老年/.test(o.age) && !t.includes(o.age)) {
    reasons.push('与 age 字段不一致');
  }
  return { ok: reasons.length === 0, reasons, coverage, length: t.length };
}

/** 变体描述：基于X，+ 仅变化。 */
function buildVariantDescription(baseName, changes) {
  const c = clean(changes).replace(/^基于[^，,]{1,20}[，,：:]/, '').replace(/^[，,；;]+/, '');
  return `基于${baseName}，${c}`.replace(/，$/, '') + (c ? '' : '服饰与状态同主版');
}

function validateVariantDescription(text, baseName, baseWardrobe) {
  const reasons = [];
  const t = clean(text);
  if (!t.startsWith(`基于${baseName}`)) reasons.push('缺少「基于主版名」前缀');
  const body = t.replace(new RegExp(`^基于${baseName}[，,：:]?`), '');
  if (!body || body.length < 4) reasons.push('变体变化描述为空');
  // 「叙述另有…」「未作为独立资产」这类是说明文字，不是可见变化
  if (/叙述|原文|另见|未作为|无独立|同上|没有变化|与主版相同/.test(body)) reasons.push('变体只写相对主版的变化（说明性文字不算）');
  if (FORMAT_MARKS.test(t)) reasons.push('含剧本格式符号');
  if (DIALOGUE_RE.test(t)) reasons.push('含对白');
  if (SCENE_WORDS.test(t)) reasons.push('含场景/地点');
  if (ACTION_WORDS.test(body)) reasons.push('含动作/事件');
  const bw = clean(baseWardrobe);
  if (bw && clean(body) === bw) reasons.push('与主版服饰/状态完全相同');
  // 变体只写变化：不得重复主版那一套服饰（例如主版浴巾、变体又写浴巾）
  if (bw && !/换穿|换上|换成|改穿/.test(body)) {
    const baseNouns = (bw.match(/浴巾|浴袍|毛巾|衬衫|T恤|卫衣|外套|风衣|西装|制服|睡衣|家居服|吊带裙|连衣裙|短裙|长裙|长裤|短裤|牛仔裤|皮靴|皮鞋|布鞋|拖鞋|大衣|夹克|背心/g) || []);
    if (baseNouns.some((n) => body.includes(n))) reasons.push('变体重复了主版服饰，只写换成什么');
  }
  return { ok: reasons.length === 0, reasons };
}

/** 最小干净兜底：性别+年龄段+已知服饰，绝不回退到剧本原文。 */
function minimalDescription(fields) {
  const f = fields || {};
  const g = clean(f.gender) === '男' || clean(f.gender) === '女' ? clean(f.gender) : '';
  const a = clean(f.age_group || f.age);
  const of = f.outfit || {};
  const CLOTH_RE2 = /衣|衫|袍|裙|裤|鞋|靴|外套|铠甲|短甲|软甲|皮甲|帽|斗篷|披风|浴巾|毛巾|睡衣|围裙|手套|赤脚|裸足/;
  const ACC_RE2 = /眼镜|耳环|耳钉|项链|手镯|手链|腰带|围巾|帽子|戒指|发簪|发带|头饰|胸针|领带|领结|手套/;
  const cwv = (v) => { const x = dropUnknownPhrases(clean(v)); return CLOTH_RE2.test(x) ? x : ''; };
  const accv = (v) => { const x = dropUnknownPhrases(clean(v)); return ACC_RE2.test(x) ? x : ''; };
  const whole = cwv(of.top) || cwv(of.bottom) || '';
  const isWhole = /浴巾|浴袍|浴衣/.test(whole);
  const outfit = isWhole
    ? joinParts([
      `身上只裹着一条${whole.replace(/^(?:身上|只|裹着|一条|条|上装为|下装为)\s*/g, '').replace(/^一条/, '').replace(/(?:裹身|裹着)[。，,]*$/, '')}`,
      cwv(of.shoes) ? (/未穿|赤脚|无鞋/.test(cwv(of.shoes)) ? '赤脚' : `脚穿${cwv(of.shoes)}`) : '',
      accv(of.accessories) ? `配饰为${accv(of.accessories)}` : '',
    ])
    : joinParts([
      cwv(of.top) ? `上装为${cwv(of.top)}` : '',
      cwv(of.bottom) ? `下装为${cwv(of.bottom)}` : '',
      cwv(of.outerwear) ? `外套为${cwv(of.outerwear)}` : '',
      cwv(of.shoes) ? (/未穿|赤脚|无鞋/.test(cwv(of.shoes)) ? '赤脚' : `脚穿${cwv(of.shoes)}`) : '',
      accv(of.accessories) ? `配饰为${accv(of.accessories)}` : '',
    ]);
  const head = joinParts([a, g ? g + '性' : '']);
  // 不堆砌「体态匀称/脸型端正/五官平和/肤色自然」这类无依据套话，只写剧本可确认的服饰
  const cloth = outfit || '身着常见日常服装';
  const text = joinParts([head, cloth]);
  return (text || '人物外貌待补充') + '。';
}

module.exports = {
  DESC_SPEC_VERSION,
  SCENE_WORDS, ACTION_WORDS,
  clean, buildDescription, parseFieldsFromText, validateDescription,
  buildVariantDescription, validateVariantDescription, minimalDescription,
};