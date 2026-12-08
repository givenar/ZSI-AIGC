'use strict';
/**
 * 人物资产「大概年龄」：只输出年龄段文字（儿童/少年/青年/中年/老年）。
 * 不写阿拉伯数字、不写"大概"、不写"岁"、不写"信息未知"。
 */

const STAGES = ['儿童', '少年', '青年', '中年', '老年'];

// 有明确称谓的身份 → 年龄段（顺序：老→幼→身份）
const ROLE_STAGE = [
  [/太监|太医|老臣|老夫人|老太|老朽|老人|老者|祖父|祖母|爷爷|奶奶|婆婆|公公/, '老年'],
  [/小姑娘|小女孩|小童|孩童|小孩|女童|男童|幼童/, '儿童'],
  [/书生|学生|少年|少女|学子|童生|学徒/, '少年'],
  [/皇子|公主|少爷|小姐|公子|少东家|世子|郡主|千金/, '青年'],
  [/丫鬟|侍女|婢女|书童|小厮|家丁/, '青年'],
  [/姨娘|夫人|娘子|少妇|媳妇|掌柜|娘亲|父亲|母亲/, '中年'],
  [/县令|知府|大人|官人|将军|捕头|师爷|先生|大夫|郎中/, '中年'],
];

function isUnknown(v) {
  const s = String(v == null ? '' : v).trim();
  return !s || /^(信息未知|未知|未描述|剧本未描述|无|N\/A|none|null)$/i.test(s);
}

/** 数字年龄 → 年龄段 */
function numToStage(n) {
  const x = Number(n);
  if (!Number.isFinite(x) || x < 1 || x > 120) return '';
  if (x <= 12) return '儿童';
  if (x <= 17) return '少年';
  if (x <= 35) return '青年';
  if (x <= 59) return '中年';
  return '老年';
}

function cnNumber(raw) {
  const cn = { 零:0, 〇:0, 一:1, 二:2, 两:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9 };
  let total = 0, section = 0, num = 0, matched = false;
  for (const ch of String(raw).split('')) {
    if (cn[ch] != null) { num = cn[ch]; matched = true; continue; }
    if (ch === '十') { section += (num || 1) * 10; num = 0; matched = true; continue; }
    if (ch === '百') { section += (num || 1) * 100; num = 0; matched = true; continue; }
    return 0;
  }
  return matched ? total + section + num : 0;
}

/**
 * 把任意历史取值统一成标准年龄段：
 * "35"/"35岁"/"八岁" → 中年/中年/儿童；"青年" → 青年；"信息未知" → ''。
 */
function normalizeAge(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || isUnknown(s)) return '';
  if (STAGES.includes(s)) return s;
  if (s === '幼年' || s === '童年') return '儿童';
  if (s === '中老年') return '老年';
  if (s === '成年') return '青年';
  let m = s.match(/^(\d{1,3})\s*岁?$/);
  if (m) return numToStage(Number(m[1]));
  m = s.match(/^(\d{1,3})/);
  if (m) return numToStage(Number(m[1]));
  m = s.match(/^([零〇一二两三四五六七八九十百]{1,5})\s*岁?$/);
  if (m && cnNumber(m[1])) return numToStage(cnNumber(m[1]));
  return '';
}

/** 推断大概年龄段，返回儿童/少年/青年/中年/老年之一 */
function inferApproxAge(p) {
  const person = p || {};
  const direct = normalizeAge(person.age);
  if (direct) return direct;

  const name = String(person.name || '');
  const role = String(person.role || '');
  const desc = `${name} ${role} ${String(person.description || '')} ${String(person.image_prompt || '')}`;
  const gender = String(person.gender || '');

  // 正文里明确写 "X岁" / "八岁" 的，优先采用
  let m = desc.match(/(\d{1,3})\s*岁/);
  if (m) {
    const stage = numToStage(Number(m[1]));
    if (stage) return stage;
  }
  m = desc.match(/([零〇一二两三四五六七八九十]{1,4})\s*岁/);
  if (m) {
    const stage = numToStage(cnNumber(m[1]));
    if (stage) return stage;
  }
  // 称谓关键词
  for (const [re, stage] of ROLE_STAGE) {
    if (re.test(desc)) return stage;
  }
  // 按定位兜底：主角偏青年，成年配角按中年
  if (/主角/.test(role)) return '青年';
  return '中年';
}

module.exports = { inferApproxAge, normalizeAge, numToStage, isUnknown, STAGES };
