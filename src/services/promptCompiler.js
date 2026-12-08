/**
 * promptCompiler.js — 分镜 → 图/视频提示词编译器
 *
 * 旧实现（generateImagePrompt / generateVideoPrompt）是把内部字段用「，」「。」拼起来：
 *   「场景：X。动作：Y。情绪强度：2。镜头角度：特写·平视·左侧（close-up shot (face/bust framing)…）。=VideoRatio: 16:9」
 * 这是数据字典的字符串化，不是提示词：
 *   - 模型会把「情绪强度：2」当成画面内容去画
 *   - 动作被截断成半句（「试图抬手摸」后面没了）
 *   - 中英混排的长括号打断语义
 *   - 多个动作挤在一句里，模型无法分辨先后，出片糊成一团
 *   - 没有任何主体外观锚定，每镜人物长得都不一样
 *
 * 本模块按短剧分镜的行业做法重写（参考 novel-to-storyboard-sd2 / fangkuaidirector /
 * ai-video-micro-detail-director / de-ai-enhancer-mm 等技能的方法论）：
 *   视频 = 主体锚定 + 场景 + 光线 + 动作时序（Time-Filling）+ 镜头 + 表演 + 声音 + 风格 + 负向
 *   图片 = 主体 + 动作起始帧 + 场景 + 构图 + 光线 + 质感 + 风格 + 负向
 *
 * 设计约束：
 *   1. 纯中文视频提示词（可灵/即梦/Seedance 等国产模型），不附英文版；
 *   2. 保留独立的 `=VideoRatio: 16:9` 行——下游 routes/storyboards.js 依赖它取画幅；
 *   3. 保留【】段落标记——润色流程按段落提取「必须保留的信息点」；
 *   4. 不编造字段里没有的信息；缺失就跳过对应段落。
 */
const angleService = require('./angleService');

/* ------------------------------------------------------------------ *
 * 词表
 * ------------------------------------------------------------------ */

/** 景别 → 构图说明（写进图片提示词，比单写「远景」更能约束画面比例） */
const SHOT_FRAMING = {
  大远景: '环境占满画面，人物只占极小比例，用于交代空间与氛围',
  远景: '人物全身入画，环境清晰可辨，主体不占满画面',
  全景: '人物全身入画，环境清晰可辨，主体不占满画面',
  中景: '人物腰部以上入画，能看清上半身动作与手部细节',
  近景: '人物胸部以上入画，面部表情是画面重点',
  特写: '面部或局部物件占满画面，背景虚化',
  大特写: '单一局部（眼睛/手/物件细节）占满画面',
};

/** 运镜枚举 → 中文说明（视频模型吃中文动词） */
const MOVEMENT_ZH = {
  static: '固定镜头，机位不动',
  push: '推镜，镜头缓慢向前推进',
  pull: '拉镜，镜头缓慢向后拉开',
  pan: '横摇，镜头水平转动',
  tilt: '纵摇，镜头垂直转动',
  tracking: '跟镜，镜头跟随主体移动',
  crane_up: '升镜，镜头缓缓上升',
  crane_dn: '降镜，镜头缓缓下降',
  orbit: '环绕，镜头绕主体旋转',
  handheld: '手持，镜头轻微晃动',
  zoom: '变焦，机位不动只有焦段变化',
  roll: '旋转，镜头沿光轴翻滚',
  whip_pan: '甩镜，镜头快速甩动',
  spiral: '螺旋，边旋转边升降',
  hitchcock_zoom: '希区柯克变焦，推近同时拉焦，制造眩晕',
  bullet_time: '子弹时间，环绕加慢动作',
  dutch_angle_move: '荷兰角加运镜，画面倾斜平移',
  dolly_track: '推轨，推近同时横向移动',
  slowmo_orbit: '升格环绕，慢动作绕主体旋转',
};

/** 布光风格 → 中文光线描述 */
const LIGHTING_ZH = {
  natural: '自然光，光源方向与场景环境一致',
  front: '顺光，光从摄影机方向打来，面部均匀受光',
  side: '侧光，光从一侧打来，形成明暗分区与立体轮廓',
  backlit: '逆光，主体边缘被勾出亮边，面部偏暗',
  top: '顶光，光从上方垂直落下，眼窝与下颌投下阴影',
  under: '底光，光从下方打来，制造不安与压迫感',
  soft: '柔光，光线经过漫射，阴影过渡柔和',
  dramatic: '戏剧光，高反差明暗对比，暗部大面积留黑',
  golden_hour: '黄金时段，低角度暖橙色日光，长投影',
  blue_hour: '蓝调时刻，日落后冷蓝色环境光，天空偏青',
  night: '夜景，低照度，靠实用光源（灯/火/月光）照明',
  neon: '霓虹光，彩色光源从多方向投射，高饱和反射',
};

/** 景深 → 中文描述 */
const DOF_ZH = {
  extreme_shallow: '极浅景深，只有主体一小块清晰，前后强烈虚化',
  shallow: '浅景深，主体清晰，背景柔和虚化',
  medium: '中等景深，主体与近处环境都在焦内',
  deep: '大景深，从前景到远景都清晰',
};

/**
 * 情绪 → 可见的生理表现。
 * 直接把「疼痛警觉」写进画面描述，生图模型只会画个标签式表情；
 * 换成「眉心紧锁、牙关咬紧」这类具体肌肉动作，才有可能真的画出来。
 */
const EMOTION_VISIBLE = [
  { keys: ['惊醒', '惊愕', '震惊', '错愕'], look: '双眼骤然睁大、瞳孔收缩、呼吸一顿' },
  { keys: ['恐惧', '惊恐', '害怕', '骇然'], look: '瞳孔放大、下颌微颤、身体本能后缩' },
  { keys: ['疼痛', '痛苦', '剧痛'], look: '眉心紧锁、牙关咬紧、太阳穴青筋隐现' },
  { keys: ['愤怒', '暴怒', '怨恨'], look: '下颌绷紧、鼻翼翕张、目光锐利直逼对方' },
  { keys: ['悲伤', '悲痛', '哀伤', '绝望'], look: '眼睑下垂、嘴角下压、目光失焦' },
  { keys: ['紧张', '不安', '忐忑'], look: '喉结滚动、指尖微抖、视线游移不定' },
  { keys: ['茫然', '困惑', '疑惑'], look: '眉头微蹙、眼神失焦、嘴唇轻启' },
  { keys: ['警觉', '戒备', '警惕'], look: '眼神斜向观察、肩背绷紧、身体保持半侧' },
  { keys: ['疲惫', '虚弱', '无力'], look: '眼窝深陷、眼皮沉重、肩背塌落' },
  { keys: ['冷峻', '冷淡', '漠然'], look: '面部肌肉松弛、目光平直、嘴角不动' },
  { keys: ['决绝', '坚定', '狠厉'], look: '眼神定住一点、咬肌隆起、下颌前送' },
  { keys: ['欣喜', '兴奋', '激动'], look: '眼角上扬、呼吸加快、面部肌肉放松' },
];

/** 通用负向提示词：这些是 AI 出图出片最常翻车的地方 */
const NEGATIVE_IMAGE = '水印、字幕、logo、画面文字、边框、拼图分格、多余人物、肢体变形、多手多指、手指畸变、面部扭曲、塑料感皮肤、过度磨皮、卡通化、3D渲染感、过曝、死黑、噪点';
const NEGATIVE_VIDEO = '水印、字幕、logo、画面闪烁、人物变形、面部崩坏、手指畸变、多余肢体、人物穿模、动作卡顿、风格突变、镜头抖动失控';

/* ------------------------------------------------------------------ *
 * 工具
 * ------------------------------------------------------------------ */

function str(v) {
  return v == null ? '' : String(v).trim();
}

/** 去掉句末标点，便于拼进长句 */
function trimEndPunct(s) {
  return str(s).replace(/[。．.！!？?；;，,、\s]+$/, '');
}

function normalizeDuration(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 5;
  return Math.min(120, Math.max(1, Math.round(n)));
}

/** 取景别中文名（优先 shot_type，其次结构化 angle_s） */
function shotSizeZh(sb) {
  const raw = str(sb.shot_type || sb.camera_shot_type);
  if (raw) {
    // 「远景·俯拍·正面」这种复合串只取第一段
    const first = raw.split(/[·・|/]/)[0].trim();
    if (SHOT_FRAMING[first]) return first;
    const hit = Object.keys(SHOT_FRAMING).find((k) => first.includes(k));
    if (hit) return hit;
  }
  const s = str(sb.angle_s);
  if (s === 'close_up') return '特写';
  if (s === 'wide') return '远景';
  if (s === 'medium') return '中景';
  return '';
}

/** 取机位角度中文（不含景别） */
function angleZh(sb) {
  if (sb.angle_h && sb.angle_v) {
    const label = angleService.toChineseLabel(sb.angle_h, sb.angle_v, sb.angle_s || 'medium');
    const parts = String(label).split('·');
    return parts.slice(1).join('·'); // 去掉景别，只留 俯拍·正面
  }
  const raw = str(sb.angle || sb.camera_angle);
  if (!raw) return '';
  // 「远景·俯拍·正面」→「俯拍·正面」
  const parts = raw.split(/[·・|/]/).map((x) => x.trim()).filter(Boolean);
  const noShot = parts.filter((p) => !SHOT_FRAMING[p]);
  return noShot.join('·');
}

/** 运镜中文说明 */
function movementZh(sb) {
  const key = str(sb.movement ?? sb.camera_movement).toLowerCase();
  if (!key) return '';
  // 兼容「跟镜tracking」「推镜push」这类历史写法
  for (const [k, v] of Object.entries(MOVEMENT_ZH)) {
    if (key === k || key.includes(k)) return v;
  }
  return str(sb.movement ?? sb.camera_movement);
}

/** 情绪强度 → 表演力度描述 */
function intensityZh(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  if (n >= 3) return '情绪推到极致，面部与呼吸都在发力';
  if (n === 2) return '情绪明显外放，观众一眼能读出';
  if (n === 1) return '情绪克制，只在细微处流露';
  if (n === 0) return '';
  return '情绪收住，呈回落状态';
}

/** 情绪词 → 可见表现 */
function emotionToVisible(emotion) {
  const e = str(emotion);
  if (!e) return '';
  const hit = EMOTION_VISIBLE.find((m) => m.keys.some((k) => e.includes(k)));
  return hit ? hit.look : '';
}

/**
 * 把动作拆成可执行的时序片段。
 * 模型对「一句话里五个动作」是无感的，拆成 0-2 秒 / 2-5 秒它才排得开。
 */
function splitBeats(action) {
  const raw = str(action);
  if (!raw) return [];
  const sentences = raw.split(/[。；;]/).map((s) => s.trim()).filter(Boolean);
  const beats = [];
  for (const s of sentences) {
    if (s.length <= 34) { beats.push(trimEndPunct(s)); continue; }
    const clauses = s.split(/[，,]/).map((x) => x.trim()).filter(Boolean);
    let buf = '';
    for (const c of clauses) {
      if (!buf) buf = c;
      else if (buf.length < 14) buf = `${buf}，${c}`;
      else { beats.push(trimEndPunct(buf)); buf = c; }
    }
    if (buf) beats.push(trimEndPunct(buf));
  }
  return beats.filter(Boolean);
}

/** 把 beats 压到 targetCount 段（相邻合并，不丢信息） */
function mergeBeats(beats, targetCount) {
  if (beats.length <= targetCount) return beats.slice();
  const n = Math.max(1, targetCount);
  const per = beats.length / n;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const start = Math.round(i * per);
    const end = Math.round((i + 1) * per);
    const chunk = beats.slice(start, Math.max(start + 1, end));
    if (chunk.length) out.push(chunk.join('，'));
  }
  return out;
}

/**
 * 生成动作时序表：[{from, to, text}]
 * 段数按总时长决定：越长的镜头，越值得分段
 */
function buildTimeline(action, durationSec) {
  const beats = splitBeats(action);
  if (!beats.length) return [];
  const total = normalizeDuration(durationSec);
  let target = total <= 2 ? 1 : total <= 4 ? 2 : total <= 6 ? 3 : 4;
  target = Math.min(target, Math.max(1, beats.length));
  const merged = mergeBeats(beats, target);

  // 均分秒数，余数补给前几段
  const base = Math.floor(total / merged.length);
  let rest = total - base * merged.length;
  const spans = merged.map(() => {
    const extra = rest > 0 ? 1 : 0;
    if (rest > 0) rest -= 1;
    return base + extra;
  });

  let cursor = 0;
  return merged.map((text, i) => {
    const len = Math.max(1, spans[i]);
    const seg = { from: cursor, to: cursor + len, text };
    cursor += len;
    return seg;
  });
}

/** 角色造型行 → 数组 */
function characterLines(sb) {
  const raw = str(sb.character_appearances || sb.characterAppearances);
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((x) => cleanCharacterLook(x))
    .filter(Boolean);
}

/**
 * 角色造型清洗。
 *
 * 资产的 polished_prompt 是**生图用的整段设定**，直接塞进视频主体段会带来三类污染：
 *   1. 元话语：「「陈炎」以下为视觉拟设，原文未详述青年容貌：」
 *   2. 跨时期描述：「青年至暮年」「前期穿粗布短褐，后期着简洁官服」——一个镜头只可能出现一种年龄一种衣服
 *   3. 画质/画幅词：「4K超清」「八千级锐度」「画幅十六比九」——那是出图参数，写成画面内容只会互相打架
 */
const LOOK_META_PREFIX_RE = /^\s*(?:[「『【][^」』】]{1,14}[」』】])?\s*(?:以下为)?(?:视觉拟设|形象设定|角色设定|人物设定)?\s*[，,]?\s*(?:原文未详述[^：:，,]{0,12})?\s*[：:]?\s*/;
const LOOK_STYLE_NOISE_RE = /(超写实|超清|高清|8K|8k|4K|4k|八千|专业摄影|摄影机|RAW|原片|画幅|比例|分辨率|锐度|摄影棚|白底|空白背景|三视图|九宫格|精准自然光|毛孔|皮肤纹理)/i;
/** 跨时期/年龄跨度的短语，单镜里无法同时成立 */
const LOOK_SPAN_RE = /(青年至暮年|从少年到|少年至|前期|后期|中期|暮年|老年时|年龄跨度|容貌变化|皱纹|白发|花白)/;
/**
 * 神态词。资产卡写「目光专注沉稳」是给角色设定图用的，
 * 但分镜里的角色可能正在昏迷、痛哭、被绑——把神态写进主体会与动作直接冲突。
 * 造型只保留静态外形（骨相、发型、服装、配饰），神态交给【表演】段。
 */
const LOOK_EXPRESSION_RE = /(目光|眼神|眼波|表情|神情|神态|气质|气场|看起来|显得|给人一种)/;

function cleanCharacterLook(line) {
  let s = str(line);
  if (!s) return '';
  // 1. 去掉元话语前缀（「陈炎」以下为视觉拟设，原文未详述青年容貌：）
  s = s.replace(/^[「『【][^」』】]{1,14}[」』】]\s*/, '');
  s = s.replace(/^(?:以下为)?(?:视觉拟设|形象设定|角色设定|人物设定)[，,]?\s*(?:原文未详述[^：:，,]{0,12})?\s*[：:]\s*/, '');
  s = s.replace(/^原文未详述[^：:，,]{0,12}[：:]\s*/, '');

  // 2. 拆短语，逐条过滤噪声
  //    「前期穿粗布短褐」这类分时期描述：去掉时期前缀、留下第一个时期的穿着，
  //    否则整句被过滤，主体就丢了服装（服装是跨镜一致性的关键锚点）
  const phrases = s
    .split(/[，,、；;。]/)
    .map((x) => trimEndPunct(x))
    .filter(Boolean)
    .map((p) => p.replace(/^(?:前期|后期|中期|少年时|青年时|暮年|老年时?|小时候)[，,]?\s*(?=[穿着戴披])/, ''))
    .filter((p) => !LOOK_STYLE_NOISE_RE.test(p))
    .filter((p) => !LOOK_SPAN_RE.test(p))
    .filter((p) => !LOOK_EXPRESSION_RE.test(p));

  // 只保留第一套穿着：去时期前缀后可能同时留下「穿粗布短褐」和「着官服」，
  // 一个镜头不可能同时穿两套，模型会画成叠穿。
  let wearSeen = false;
  const finalPhrases = phrases.filter((p) => {
    if (!/[穿着戴披]/.test(p)) return true;
    if (wearSeen) return false;
    wearSeen = true;
    return true;
  });
  return finalPhrases.join('，');
}

/**
 * 动作里常混着运镜描述（「镜头贴车轮跟行」「镜头从他侧脸缓推至胸前」）。
 * 这些是摄影机的运动，不是画面内容：
 *   - 写进首帧图提示词 → 图模型会试图画一台摄影机或凭空偏移构图
 *   - 写进动作时序 → 与【镜头】段重复，模型收到两条冲突指令
 * 所以剥出来单独归到镜头段。
 *
 * 注意：「透过栅栏看见陈炎侧趴在地板上」这种句子虽然是运镜带出来的，
 * 但「看见…」之后是真实画面内容，必须摘出来还给动作，否则首帧就没主体姿态了。
 */
// 以「镜头/摄影机/机位」开头，或以「再/随后/接着」接运镜方向动词的延续句
const CAMERA_CLAUSE_RE = /^(镜头|摄影机|机位)|^(再|又|随后|接着|然后)?(回落到|移向|移过|转向|扫过|掠过|回到|推进到|拉远到|抬到|降到|摇到)/;
const SEE_THROUGH_RE = /(?:看见|看到|只见|画面里|画面中|镜头里)[，,]?(.{4,})$/;
/**
 * 转场/剪辑指令（「以闭眼的动作切入记忆」）。这是给剪辑台看的，不是画面内容：
 * 写进首帧图会画成双重曝光，写进动作时序模型也不知道该怎么演。
 */
const TRANSITION_RE = /(切入|切至|切到|转场|闪回|画面转为|镜头切|叠化|淡入|淡出)/;
/** 体位词：出现它们的分句更接近「动作发生前」的静止画面（注意别收「蜷」这种会误命中「蜷动」的字） */
const STATIC_POSE_RE = /(侧趴|趴|躺|伏地|伏在|蜷缩|蜷成|坐着|坐着|站着|跪|背靠|倚|蹲|仰面|俯身|侧身|背影)/;

/** 把一句话按分号/逗号切成短语，尽量保留完整语义 */
function clausesOf(sentence) {
  return str(sentence).split(/[，,]/).map((x) => x.trim()).filter(Boolean);
}

function separateCameraFromAction(action) {
  const beats = splitBeats(action);
  const body = [];
  const camera = [];
  for (const b of beats) {
    if (TRANSITION_RE.test(b)) {
      camera.push(b);
      continue;
    }
    if (!CAMERA_CLAUSE_RE.test(b) && !/(取景|机位)/.test(b)) {
      body.push(b);
      continue;
    }
    camera.push(b);
    // 运镜句里夹着的「看见 X 在做 Y」是画面事实，摘出来还给动作
    const m = b.match(SEE_THROUGH_RE);
    if (m) {
      const seen = trimEndPunct(m[1]);
      if (seen.length >= 4) body.push(seen);
    }
  }
  return { body, camera };
}

/**
 * atmosphere 字段经常被写成「光线 + 声音」混合体
 *（「右上方5200K日光照亮尘土；碎石摩擦、木轴吱响持续」）。
 * 拆开分别进【光线】与【声音·环境】，否则视频模型会把声音描述当画面元素。
 */
function splitAtmosphere(atmo) {
  const raw = str(atmo);
  if (!raw) return { light: '', sound: '' };
  const clauses = raw.split(/[；;]/).map((x) => x.trim()).filter(Boolean);
  const light = [];
  const sound = [];
  for (const c of clauses) {
    const isSound = /声|响|噪|回响|嗡|喘息/.test(c) && !/光照|日光|光线|色温|明暗|照亮|投下|阴影/.test(c);
    if (isSound) sound.push(trimEndPunct(c));
    else light.push(trimEndPunct(c));
  }
  return { light: light.filter(Boolean).join('；'), sound: sound.filter(Boolean).join('；') };
}

/* ------------------------------------------------------------------ *
 * 图片提示词
 * ------------------------------------------------------------------ */

/**
 * 首帧图提示词：主体 + 动作起始态 + 场景 + 构图 + 光线 + 质感 + 风格 + 负向
 * 一镜一张，用于图生视频的首帧，所以必须写「动作发生前」的状态。
 */
function compileImagePrompt(sb, style) {
  const s = sb || {};
  const shot = shotSizeZh(s);
  const angle = angleZh(s);
  const sentences = [];

  // 1. 主体：角色造型是第一优先级，没有它每次生图都是另一个人
  const chars = characterLines(s);
  if (chars.length) {
    sentences.push(chars.join('；'));
  }

  // 2. 动作起始态（首帧 = 动作还没发生）；运镜分句剔除，静帧里没有摄影机运动
  //    优先挑「体位句」（侧趴/蜷/跪…），它才是这一镜真正的起始画面；
  //    否则容易抓到动作高潮那句（如「猛然睁眼」），首帧就画成了高潮瞬间。
  const { body: actBeats } = separateCameraFromAction(s.action);
  const poseBeat = actBeats.find((b) => STATIC_POSE_RE.test(b)) || actBeats[0] || '';
  const visible = emotionToVisible(s.emotion);
  const poseBits = [poseBeat, visible].filter(Boolean);
  if (poseBits.length) sentences.push(poseBits.join('，'));

  // 3. 场景与时间
  const sceneBits = [str(s.location), str(s.time)].filter(Boolean);
  if (sceneBits.length) sentences.push(sceneBits.join('，'));

  // 4. 构图
  const comp = [];
  if (shot) comp.push(SHOT_FRAMING[shot] || shot);
  if (angle) comp.push(`${angle}机位`);
  const layout = str(s.layout_description);
  if (layout) comp.push(layout);
  if (comp.length) sentences.push(comp.join('，'));

  // 5. 光线（atmosphere 里常把光源方向与色温写得很好，优先用它；声音部分剔掉）
  const { light: atmosLight } = splitAtmosphere(s.atmosphere);
  const light = LIGHTING_ZH[str(s.lighting_style)] || '';
  const lightBits = [atmosLight, light].filter(Boolean);
  if (lightBits.length) sentences.push(lightBits.join('，'));

  // 6. 质感与景深
  const dof = DOF_ZH[str(s.depth_of_field)] || '';
  const texture = ['真实皮肤纹理与毛孔', '织物与麻绳的纤维质感', '材质边缘有自然磨损', dof]
    .filter(Boolean)
    .join('，');
  sentences.push(texture);

  // 7. 风格 token（英文，图片模型兼容性最好）
  const styleText = str(style);
  if (styleText) sentences.push(styleText);

  const body = sentences.filter(Boolean).join('。');
  return `${body}。排除：${NEGATIVE_IMAGE}，首帧静止画面`;
}

/* ------------------------------------------------------------------ *
 * 视频提示词
 * ------------------------------------------------------------------ */

/**
 * 视频提示词：分段指令，而不是字段字典。
 * 段落标记（【】）保留给下游润色流程做信息点提取，勿随意改名。
 */
function compileVideoPrompt(sb, style, videoRatio) {
  const s = sb || {};
  const duration = normalizeDuration(s.duration);
  const blocks = [];

  // 主体锚定：图生视频时模型靠这一段保持人物一致
  const chars = characterLines(s);
  if (chars.length) blocks.push(`【主体】${chars.join('；')}`);

  // 场景
  const sceneBits = [str(s.location), str(s.time)].filter(Boolean);
  if (sceneBits.length) blocks.push(`【场景】${sceneBits.join('，')}`);

  // 光线（从 atmosphere 里剥出声音部分）
  const atmo = splitAtmosphere(s.atmosphere);
  const light = LIGHTING_ZH[str(s.lighting_style)] || '';
  if (atmo.light || light) blocks.push(`【光线】${[atmo.light, light].filter(Boolean).join('，')}`);

  // 动作时序（运镜分句剔除，归到【镜头】）
  const { body: actBeats, camera: camBeats } = separateCameraFromAction(s.action);
  const timeline = buildTimeline(actBeats.join('。'), duration);
  if (timeline.length) {
    const lines = timeline.map((t) => `${t.from}-${t.to}秒：${t.text}`);
    blocks.push(`【动作时序｜共${duration}秒】\n${lines.join('\n')}`);
  }

  // 结果（动作收束后的画面）
  const result = trimEndPunct(s.result);
  if (result) blocks.push(`【收束】画面停在：${result}`);

  // 镜头
  const shot = shotSizeZh(s);
  const angle = angleZh(s);
  const move = movementZh(s);
  const camBits = [];
  if (shot) camBits.push(shot);
  if (angle) camBits.push(angle);
  if (move) camBits.push(move);
  if (camBeats.length) camBits.push(camBeats.join('；'));
  if (camBits.length) blocks.push(`【镜头】${camBits.join('，')}`);

  // 表演（把情绪翻译成肌肉动作）
  const visible = emotionToVisible(s.emotion);
  const intensity = intensityZh(s.emotion_intensity);
  if (visible || intensity) {
    const perf = [visible, intensity].filter(Boolean).join('，');
    blocks.push(`【表演】${perf}`);
  }

  // 台词（视频模型不负责配音，但要知道口型与停顿）
  const dialogue = str(s.dialogue);
  const narration = str(s.narration);
  const voiceBits = [];
  if (dialogue) voiceBits.push(`${dialogue}（说这句时口型与停顿要清楚）`);
  if (narration) voiceBits.push(`画外解说：${narration}`);
  if (voiceBits.length) blocks.push(`【声音·台词】${voiceBits.join('；')}`);

  // 环境声与配乐（含从 atmosphere 剥出来的声音层）
  const soundBits = [atmo.sound, str(s.sound_effect), str(s.bgm_prompt)].filter(Boolean);
  if (soundBits.length) blocks.push(`【声音·环境】${soundBits.join('；')}`);

  // 风格
  const styleText = str(style);
  if (styleText) blocks.push(`【风格】${styleText}`);

  blocks.push(`【负向】${NEGATIVE_VIDEO}`);

  let out = blocks.join('\n');
  if (videoRatio) out += `\n=VideoRatio: ${videoRatio}`;
  return out;
}

/* ------------------------------------------------------------------ *
 * 分镜脚本（九列文本）
 * ------------------------------------------------------------------ */

/**
 * 卡片正文用九列分镜脚本，比「【镜头类型】【运镜】【动作】…」更接近现场用的本子。
 * 前端按行展示时可以直接读字段名。
 */
function compileDescription(sb) {
  const s = sb || {};
  const duration = normalizeDuration(s.duration);
  const shot = shotSizeZh(s);
  const angle = angleZh(s);
  const move = str(s.movement ?? s.camera_movement);
  const rows = [
    ['景别', shot],
    ['机位', angle],
    ['运镜', move],
    ['时长', `${duration}s`],
    ['画面', trimEndPunct(s.action)],
  ];
  if (str(s.dialogue)) rows.push(['台词', str(s.dialogue)]);
  if (str(s.narration)) rows.push(['解说', str(s.narration)]);
  if (trimEndPunct(s.result)) rows.push(['收束', trimEndPunct(s.result)]);
  if (str(s.sound_effect)) rows.push(['音效', str(s.sound_effect)]);
  if (str(s.emotion)) rows.push(['情绪', str(s.emotion)]);
  return rows.filter(([, v]) => v).map(([k, v]) => `【${k}】${v}`).join('\n');
}

module.exports = {
  compileImagePrompt,
  compileVideoPrompt,
  compileDescription,
  // 供测试/复用的内部能力
  splitBeats,
  buildTimeline,
  emotionToVisible,
  NEGATIVE_IMAGE,
  NEGATIVE_VIDEO,
};
