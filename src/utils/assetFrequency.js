/**
 * 资产提取频次门槛：一集剧本内出现次数 < MIN 的人物/道具/场景不参与资产提取，
 * 避免为「一笔带过」的路人和道具生成无用资产图。
 *
 * 可通过环境变量 ASSET_MIN_MENTIONS 调整（默认 3）。
 */
function getMinMentions() {
  const v = Number(process.env.ASSET_MIN_MENTIONS);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 3;
}

function countMentions(text, term) {
  const t = String(text || '');
  const w = String(term || '').trim();
  if (!t || !w) return 0;
  let n = 0;
  let idx = 0;
  while ((idx = t.indexOf(w, idx)) !== -1) {
    n += 1;
    idx += w.length;
  }
  return n;
}

/**
 * 地点名按 2-gram 近似计数：剧本里常把「行驶中的囚车」只写成「囚车」，
 * 直接按全名匹配会全部算 0 次，故取全名与各 2 字片段的最大命中数。
 */
function countSceneMentions(text, location) {
  const loc = String(location || '').trim();
  if (!loc) return 0;
  let best = countMentions(text, loc);
  for (let i = 0; i + 2 <= loc.length; i += 1) {
    const gram = loc.slice(i, i + 2);
    if (!/[\u4e00-\u9fff]/.test(gram)) continue;
    const n = countMentions(text, gram);
    if (n > best) best = n;
  }
  return best;
}

/**
 * @returns {{ pass: boolean, count: number, min: number }}
 */
function checkFrequency(text, term, kind) {
  const min = getMinMentions();
  const count = kind === 'scene' ? countSceneMentions(text, term) : countMentions(text, term);
  return { pass: count >= min, count, min };
}

module.exports = {
  getMinMentions,
  countMentions,
  countSceneMentions,
  checkFrequency,
};
