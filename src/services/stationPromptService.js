'use strict';
/**
 * 站位图提示词统一拼装 + 人物区分度检查（服务端唯一来源）。
 *
 * 产品要求：
 *  - 同一张站位图里不同人物必须是不同的脸；同一人物只出现一次（特例需用户手动允许）；
 *  - 提示词用正向写法：写清人数、逐人对应关系、每人区分特征（只用已有外貌字段）；
 *  - 站位图提示词不得含多视图 / 四宫格 / 多画面等会复制主体的指令；
 *  - 「延续上一张」只延续空间、陈设、道具与光线，不复制其中的人物脸；
 *  - 用户手写提示词只能追加，不能覆盖这段锁定内容。
 *
 * 本模块纯函数，不写库、不发请求，便于单测。
 */

const assetPrompt = require('./assetPromptService');

const PLACEHOLDER = /未描写|未提及|未设定|未提供|无原文外貌依据|无外貌依据|无描写|不详|未知|无资料|无$/;

// 内部标签：这些标签只用于我们自己的流程，不进模型
const LABEL_RULES = [
  [/第\s*\d+\s*集[：:·\-_\s]*/g, ''],
  [/(当前场景|本场场景|场景名|出现人物|出场人物|画面主体|固定道具)[：:]/g, ''],
  [/画面[：:]/g, ''],
  [/站位[：:]/g, '镜头与走位：'],
  [/道具[：:]/g, ''],
];

function stripPlaceholders(text) {
  const parts = String(text || '').split(/[，,]/).map((x) => x.trim()).filter(Boolean);
  return parts.filter((p) => p && !PLACEHOLDER.test(p)).join('，').replace(/[。.]$/, '');
}

/** 从已有资产字段提取外貌要素（只读，不新增任何特征）。 */
function traitsOf(asset) {
  const desc = assetPrompt.desexualizeWardrobe(String((asset && asset.description) || ''));
  let parsed = {};
  try { parsed = assetPrompt.parseIdentity(desc) || {}; } catch (_) { parsed = {}; }
  const stored = (asset && asset.identity && typeof asset.identity === 'object') ? asset.identity : {};
  const pick = (k) => stripPlaceholders(String(parsed[k] || stored[k] || ''));
  return {
    genderAge: pick('gender_age'), face: pick('face'), features: pick('features'),
    hair: pick('hair'), skin: pick('skin'), body: pick('body'), wardrobe: pick('wardrobe'),
    signature: pick('signature'),
  };
}

/** 一句话区分特征（按 性别年龄 → 体型 → 发型 → 脸型 → 服装 顺序，只取已有字段）。 */
function shortTraits(asset) {
  const t = traitsOf(asset);
  const parts = [t.genderAge, t.body, t.hair, t.face, t.wardrobe].filter(Boolean);
  return parts.join('，').slice(0, 120);
}

function ageBand(text) {
  const s = String(text || '');
  if (/婴|幼|儿童|孩童|女童|男童|小女|小儿|\d+\s*岁/.test(s)) {
    const m = s.match(/(\d+)\s*岁/);
    if (m && Number(m[1]) <= 12) return 'child';
    if (/婴|幼|儿童|孩童|女童|男童/.test(s)) return 'child';
  }
  if (/少年|少女|未成年|十五六|十六七/.test(s)) return 'teen';
  if (/青年|少年|二十|年轻|年少/.test(s)) return 'young';
  if (/中年|壮年|四十|五十/.test(s)) return 'middle';
  if (/老年|老妇|老者|花甲|花白|七旬|六旬/.test(s)) return 'old';
  return '';
}

function bigrams(text) {
  const s = String(text || '').replace(/[，,。\s]/g, '');
  const out = new Set();
  for (let i = 0; i < s.length - 1; i += 1) out.add(s.slice(i, i + 2));
  return out;
}

function similarity(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  A.forEach((x) => { if (B.has(x)) hit += 1; });
  return hit / Math.max(1, Math.min(A.size, B.size));
}

function genderOf(text) {
  const s = String(text || '');
  if (/女|姑娘|女子|夫人|小姐|母亲|她/.test(s) && !/男/.test(s)) return 'f';
  if (/男|男子|先生|父亲|他/.test(s) && !/女/.test(s)) return 'm';
  return '';
}

/**
 * 两两区分度检查（文字层，不耗图像额度）。
 * 只做判断与建议，不改任何已有描述。
 */
function checkDistinction(castAssets) {
  const list = (Array.isArray(castAssets) ? castAssets : []).filter((a) => a && a.name);
  const pairs = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const A = list[i], B = list[j];
      const ta = traitsOf(A), tb = traitsOf(B);
      const reasons = [];
      const ga = genderOf(ta.genderAge || A.gender), gb = genderOf(tb.genderAge || B.gender);
      if (ga && gb && ga !== gb) continue;
      if (!ga || !gb) {
        // 性别未知时只在发型与脸型都高度相似时才提示
        if (similarity(ta.hair, tb.hair) < 0.6 && similarity(ta.face, tb.face) < 0.5) continue;
      }
      reasons.push(ga && ga === gb ? '性别相同' : '性别未区分');
      const aa = ageBand(ta.genderAge), ab = ageBand(tb.genderAge);
      if (aa || ab) {
        if (aa && ab && aa !== ab) continue;
        reasons.push(aa && aa === ab ? `年龄段相同（${aa}）` : '年龄段未区分');
      }
      const hairSim = similarity(ta.hair, tb.hair);
      const emptyHair = !ta.hair && !tb.hair;
      if (!emptyHair && hairSim < 0.45) continue;
      reasons.push(emptyHair ? '两人都没有发型描述' : '发型发色描述近似');
      const faceSim = similarity(ta.face, tb.face);
      const emptyFace = !ta.face && !tb.face;
      const bodySim = similarity(ta.body, tb.body);
      if (!emptyFace && faceSim < 0.4 && bodySim < 0.5) continue;
      reasons.push(emptyFace ? '两人都没有脸型描述' : '脸型/五官描述近似');
      const wardrobeSim = similarity(ta.wardrobe, tb.wardrobe);
      const level = (hairSim >= 0.6 || emptyHair) && (faceSim >= 0.5 || emptyFace) && (wardrobeSim >= 0.5 || (!ta.wardrobe && !tb.wardrobe))
        ? 'high' : 'medium';
      pairs.push({
        a: { id: A.id, name: A.name }, b: { id: B.id, name: B.name },
        level, reasons,
        hint: `${A.name} 与 ${B.name} 在已有描述上区分度不足：${reasons.join('、')}。建议在不违背剧本的前提下，从发型/发色、体型、服装主色、年龄感中挑 1~2 项拉开差异（修改需你确认，已写明的特征不会被自动改写）。`,
      });
    }
  }
  return { pairs, max_level: pairs.some((p) => p.level === 'high') ? 'high' : (pairs.length ? 'medium' : 'none') };
}

/** 只把「画面」正文发给模型：剔除内部标签，但保留镜头与走位信息（那是站位图必需的）。 */
function sanitizeStationBody(text) {
  let s = String(text || '');
  for (const [re, rep] of LABEL_RULES) s = s.replace(re, rep);
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return s;
}

/**
 * 拼装站位图锁定指令块（服务端统一拼装，用户手写内容只能追加）。
 * opts:
 *  cast: [{name, asset, refIndex, single}]
 *  scene: {name, refIndex} | null
 *  props: [{name, refIndex}]
 *  continuity: [{name, refIndex}]
 *  allowTwins: boolean
 *  enhance: boolean  // 区分度不足时用户确认的「强化区分」
 *  groupNames: string[]
 */
function buildStationDirective(opts = {}) {
  const cast = (Array.isArray(opts.cast) ? opts.cast : []).filter((c) => c && c.name);
  const props = (Array.isArray(opts.props) ? opts.props : []).filter((p) => p && p.name);
  const continuity = (Array.isArray(opts.continuity) ? opts.continuity : []).filter((c) => c && c.name);
  const allowTwins = opts.allowTwins === true;
  const enhance = opts.enhance === true;
  const lines = ['【本张站位图的人物与画面约束】'];

  // 1) 人数 + 一一对应（正向写法）
  if (cast.length) {
    const order = opts.order && opts.order.length ? opts.order : cast.map((c) => c.name);
    const listed = cast.map((c, i) => {
      const traits = shortTraits(c.asset);
      const pos = opts.positions && opts.positions[c.name] ? `${opts.positions[c.name]}，` : '';
      return `${i + 1}. ${pos}${c.name}${traits ? `（${traits}）` : ''}`;
    });
    lines.push(`本张画面共 ${cast.length} 位人物，每位只出现一次，按以下顺序各就各位：`);
    lines.push(listed.join('；') + '。');
    if (cast.length > 1) {
      const names = cast.map((c) => c.name);
      lines.push(`这 ${cast.length} 位（${names.join('、')}）是 ${cast.length} 个不同的人：脸型、五官、发型发色、年龄感、体型各不相同，画面中每人各自出现一次，不复制、不分身。`);
      // 强区分（用户确认后启用）：把「必须不同」的维度点明，不虚构具体特征
      if (enhance) {
        lines.push(`强化区分：${names.join(' 与 ')} 之间，发型与发长、发色、服装主色、体型至少有两项在画面上明显不同，不能画成同一个人换了衣服。`);
      }
    }
    lines.push('画面中除上述人物外不新增其他人物；需要氛围群演时只作虚化陪衬，不刻画清晰面孔，且不得与上述任何一位长相相同。');
  } else {
    lines.push('本张画面不安排人物，只表现空间与陈设。');
  }

  // 2) 特例（剧本明确要求双胞胎/分身/镜像，且用户已手动允许）
  if (allowTwins) {
    lines.push('本镜为剧本特例（双胞胎 / 分身 / 镜像效果）：允许同一人物出现两次及以上，但两处必须在发型、服饰或神态上有明确区别，并由用户手动核对。');
  }

  // 3) 场景
  if (opts.scene && opts.scene.name) {
    const at = opts.scene.refIndex ? `文件${opts.scene.refIndex}的` : '';
    lines.push(`场景以${at}场景设定图（${opts.scene.name}）为准：建筑结构、陈设位置、材质与光线方向照抄，不新增画面段之外的建筑、门窗与家具；整张只取一个视角的空间关系，不输出四宫格或多画面版式。`);
  }

  // 4) 人物参考图职责（单人图 / 多视角图分别声明）
  for (const c of cast) {
    if (!c.refIndex) continue;
    lines.push(c.single
      ? `文件${c.refIndex}是${c.name}的单人参考图（只有一个视角）：只用于校正该人物的脸型、五官、发型与服装，画面里该人物只出现一次。`
      : `文件${c.refIndex}是${c.name}的多角度设定图，只用于参考外貌；画面中该人物只出现一次。`);
  }

  // 5) 道具
  for (const p of props) lines.push(`${p.name}的形制、材质与尺度以文件${p.refIndex}的道具设定图为准，不改变比例与结构。`);

  // 6) 延续上一张：只延续空间/陈设/道具/光线，明确不复制人物脸
  for (const c of continuity) {
    lines.push(`文件${c.refIndex}是上一张同场景站位图（${c.name}）：只延续空间布局、陈设与道具位置、光线与色调、镜头角度关系；不要复制上一张里的人物脸、发型与服装，本镜人物外貌以本镜的人物参考图为准；人物位置与动作按本镜文字重新安排，可以与上一张不同。`);
  }

  lines.push('只生成一个时刻的一幅完整画面：不分屏、不拼图、不输出多视角版式，也不把连续动作画成同一个人的多个分身。');
  lines.push('人物位置、朝向、相互距离与遮挡关系严格按本镜的文字描述执行；画外人物、文字之外的角色与陈设不添加。');
  return lines.join('\n');
}

/** 站位图模板附加段：单画面 + 参考图取用规则（正向写法优先）。 */
const SINGLE_FRAME_DIRECTIVE = '输出单张完整连续的电影画面：一景一画面，不输出分格、拼贴或多视角排版；'
  + '参考图只用于取主体信息——场景参考图取建筑、陈设与光线方向，人物参考图取该人物的脸型、发型与服装，道具参考图取本体形制。';

/**
 * A/B 对照的写法开关（默认正向；否定句是否保留由对照结果决定，值写在 na_config 的
 * station_face_wording 上：positive / positive_negative）。
 */
const NEGATIVE_LINE = '不要把同一张脸画成两个人，不要出现双胞胎或克隆人。';

function wordingSuffix(mode) {
  return String(mode || 'positive') === 'positive_negative' ? '\n' + NEGATIVE_LINE : '';
}

module.exports = {
  traitsOf, shortTraits, ageBand, similarity, checkDistinction,
  sanitizeStationBody, buildStationDirective, SINGLE_FRAME_DIRECTIVE, wordingSuffix, NEGATIVE_LINE,
};
