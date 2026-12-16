'use strict';
/**
 * 站位图「重复面孔」检测（生成后自动审图）。
 *
 * 目标（产品要求）：
 *  1) 同一张站位图里不同人物必须是不同的脸，不得出现双胞胎 / 克隆人；
 *  2) 同一人物在同一张图里只出现一次（剧本明确要求的分身/双胞胎需用户在该镜头手动允许）；
 *  3) 未通过检测（疑似重复面孔 / 人数不符）的站位图不得标为「已完成」、不得被后续
 *     「延续上一张」引用、不得进入分镜参考，界面标出原因；
 *  4) 检测服务异常时降级为「未检测」，不阻塞用户使用。
 *
 * 实现约束：只读图片、只往资产上写 face_check 标记；不删除、不覆盖任何已有图片与资产；
 * 不自动重试重生（重新生成必须由用户点击，并在界面显示预计消耗）。
 */

const requestContext = require('./requestContext');
const aiClient = require('./aiClient');

const DETECT_VERSION = 'station-face-v1';
const QUEUE_CONCURRENCY = 1;
const MAX_QUEUE = 400;

// 只输出 JSON，便于结构化落库与界面展示。检测口径与人工抽查口径保持一致：
// 脸型 / 五官 / 发型发色 / 肤色 / 年龄感几项高度接近即视为重复。
const DETECT_PROMPT = `你是短剧分镜的审图员。这张图是「站位图」（一幅静止画面，用来安排本镜头里多个人物的位置与动作）。
请客观描述你在画面里看到的内容，只输出 JSON，不要解释、不要多余文字：
{
  "person_count": 画面中清晰可辨的独立人物数量（前景主要人物计入；背景远处人物不计入这里）,
  "background_people": 背景/远处还能看清面孔的额外人物数量（看不清面孔记 0）,
  "faces": [{"slot": "位置（左/中/右等）", "gender_age": "性别+年龄段", "hair": "发型发色", "face": "脸型五官概括", "clothes": "服装与主色"}],
  "duplicate_pairs": [{"a": 1, "b": 2, "similarity": "high/medium/low", "reason": "为什么看起来像同一个人"}],
  "same_person_twice": 是否同一个人在同一张图里出现两次及以上（true/false）,
  "background_same_as_main": 背景人物是否与主要人物长得一样（true/false）,
  "summary": "一句话结论"
}
判定标准：脸型、五官结构、发型发色、肤色、年龄感几项高度接近即视为重复（像双胞胎或克隆人）；同一角色的不同角度复制也算重复。`;

function parseJsonContent(text) {
  const clean = String(text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(clean); } catch (_) {}
  const m = clean.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

function normPairList(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({
      a: Number(x.a) || 0, b: Number(x.b) || 0,
      similarity: String(x.similarity || '').toLowerCase(),
      reason: String(x.reason || '').slice(0, 200),
    }))
    .filter((x) => x.similarity === 'high' || x.similarity === 'medium');
}

/**
 * 把模型返回整理成可展示、可判定的结构。
 * expected 为本站位预期人数（资产上的 expected_subject_count / 出场人物数）。
 */
function normalizeDetectResult(parsed, expected, options = {}) {
  const expectedCount = Number(expected) || 0;
  const allowTwins = options.allowTwins === true;
  const personCount = Number(parsed && parsed.person_count) || 0;
  const dupPairs = normPairList(parsed && parsed.duplicate_pairs);
  const sameTwice = parsed ? parsed.same_person_twice === true : false;
  const bgSame = parsed ? parsed.background_same_as_main === true : false;
  const faces = (Array.isArray(parsed && parsed.faces) ? parsed.faces : []).slice(0, 12).map((f) => ({
    slot: String((f && f.slot) || '').slice(0, 20),
    gender_age: String((f && f.gender_age) || '').slice(0, 40),
    hair: String((f && f.hair) || '').slice(0, 60),
    face: String((f && f.face) || '').slice(0, 80),
    clothes: String((f && f.clothes) || '').slice(0, 80),
  }));
  const countMismatch = expectedCount > 0 && personCount !== expectedCount;
  const duplicate = sameTwice || dupPairs.length > 0 || (!allowTwins && bgSame);
  let status = 'ok';
  if (duplicate) status = 'suspected_duplicate';
  else if (countMismatch) status = 'count_mismatch';
  // 允许特例（用户手动开启）时：重复面孔不算问题，只保留人数信息供参考。
  if (allowTwins && status === 'suspected_duplicate') status = 'ok';
  const reasons = [];
  if (duplicate && !allowTwins) {
    reasons.push(sameTwice ? '画面里出现同一人物的多个分身' : '画面里有两个以上外貌高度相似的人物');
    if (bgSame && !sameTwice) reasons.push('背景人物与主要人物长相相同');
  }
  if (countMismatch) reasons.push(`画面人数 ${personCount} 与预期 ${expectedCount} 不一致`);
  return {
    status,
    person_count: personCount,
    expected_count: expectedCount,
    background_people: Number(parsed && parsed.background_people) || 0,
    same_person_twice: sameTwice,
    background_same_as_main: bgSame,
    duplicate_pairs: dupPairs,
    faces,
    reasons,
    summary: String((parsed && parsed.summary) || '').slice(0, 200),
  };
}

async function callDetector(db, log, imageUrl, options = {}) {
  const t0 = Date.now();
  const content = await aiClient.generateTextWithVision(
    db, log, 'text',
    '请按要求审阅这张站位图，并只输出 JSON。',
    DETECT_PROMPT,
    { imageUrl: String(imageUrl) },
    { max_tokens: 1000, temperature: 0.2, model: options.model || undefined },
  );
  const parsed = parseJsonContent(content);
  return { parsed, raw: String(content || '').slice(0, 1500), elapsed_ms: Date.now() - t0 };
}

/**
 * 对一张站位图做一次检测并落库（face_check）。
 * assetId 必填；imageUrl 缺省取资产当前图片。
 * reason: 'auto'（生成后自动）/ 'manual'（用户点击）/ 'backfill'（存量标记）
 */
async function checkStation(db, log, assetId, options = {}) {
  // 必须是「存储实例」：旧代码把模块当 store，S.getExtractedAsset 不存在，
  // 异常被吞掉后统一返回「not a station asset」，检测永远跑不起来。
  const S = require('./naApiStore').createStore(db);
  const id = String(assetId || '');
  if (!id) return { ok: false, error: 'missing asset id' };
  let asset = null;
  try { asset = S.getExtractedAsset(id); } catch (e) { log.warnw?.('读取站位资产失败', { id, error: e.message }); }
  if (!asset || asset.type !== '人物站位') return { ok: false, error: 'not a station asset' };
  const imageUrl = String(options.imageUrl || asset.image_url || asset.remote_image_url || '');
  if (!imageUrl) return { ok: false, error: 'station has no image' };
  const expected = Number(asset.expected_subject_count)
    || (Array.isArray(asset.ref_characters) ? asset.ref_characters.filter(Boolean).length : 0);
  const allowTwins = asset.allow_station_twins === true;
  const model = String(options.model || '');
  let payload = null;
  let error = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const r = await callDetector(db, log, imageUrl, { model });
      if (!r.parsed) throw new Error('检测结果不是有效 JSON');
      payload = { ...normalizeDetectResult(r.parsed, expected, { allowTwins }), raw: r.raw, elapsed_ms: r.elapsed_ms, model };
      break;
    } catch (e) {
      error = String(e && e.message || e);
      if (attempt === 0) await new Promise((res) => setTimeout(res, 1500));
    }
  }
  const now = new Date().toISOString();
  // 资产 data 里不带 account_id；为空时若 runWithUser({account_id:''})，currentAccountId()
  // 会变成空串，UPDATE ... WHERE account_id='' 静默改不到任何行（检测结论会丢）。
  // 路由与批处理脚本本身已在正确账号上下文里，直接写库即可。
  const acc = String((asset && asset.account_id) || '').trim();
  const writeCheck = (fields) => {
    const doWrite = () => S.patchExtractedAsset(id, fields);
    if (!acc) { doWrite(); return; }
    requestContext.runWithUser({ account_id: acc }, doWrite);
  };
  if (!payload) {
    // 检测异常：降级为「未检测」，不阻塞用户，不覆盖上一次的人工核对结论。
    const prev = asset.face_check && typeof asset.face_check === 'object' ? asset.face_check : {};
    const next = {
      ...prev,
      status: prev.manual_ok ? 'ok' : 'not_checked',
      internal_status: 'not_checked',
      error,
      checked_at: now,
      checked_for_image: imageUrl,
      detector_version: DETECT_VERSION,
      detector_model: model,
      reason: String(options.reason || 'auto'),
    };
    try {
      writeCheck({ face_check: next });
    } catch (_) {}
    return { ok: false, error, face_check: next };
  }
  const prevManual = asset.face_check && typeof asset.face_check === 'object' ? asset.face_check : {};
  const manualOkKept = prevManual.manual_ok === true && String(prevManual.checked_for_image || '') === imageUrl;
  const next = {
    ...payload,
    status: manualOkKept ? 'ok' : payload.status,
    internal_status: payload.status,
    manual_ok: manualOkKept,
    manual_ok_at: manualOkKept ? prevManual.manual_ok_at || '' : '',
    checked_at: now,
    checked_for_image: imageUrl,
    detector_version: DETECT_VERSION,
    detector_model: model,
    reason: String(options.reason || 'auto'),
  };
  try {
    writeCheck({ face_check: next });
  } catch (e) {
    return { ok: false, error: String(e.message || e), face_check: next };
  }
  return { ok: true, face_check: next };
}

// ---------- 进程内队列：生成后自动检测不阻塞生图响应 ----------
const pending = [];
const running = new Set();

function enqueue(db, log, assetId, options = {}) {
  const id = String(assetId || '');
  if (!id) return false;
  if (running.has(id) || pending.some((x) => x.assetId === id)) return false;
  if (pending.length >= MAX_QUEUE) return false;
  // 队列在下一个 tick 执行，提交时的账号上下文已经结束；这里先把账号记下来，
  // 否则 S.getExtractedAsset 会因为 currentAccountId 不对而读不到资产（检测被静默跳过）。
  let accountId = String(options.accountId || '').trim();
  if (!accountId) {
    try { accountId = String((db.prepare('SELECT account_id FROM na_extracted_assets_v2 WHERE id=?').get(id) || {}).account_id || ''); } catch (_) {}
  }
  pending.push({ assetId: id, accountId, options: { ...options, reason: options.reason || 'auto' }, db, log });
  setImmediate(pump);
  return true;
}

function pump() {
  while (running.size < QUEUE_CONCURRENCY && pending.length) {
    const job = pending.shift();
    running.add(job.assetId);
    const run = () => checkStation(job.db, job.log, job.assetId, job.options);
    const p = Promise.resolve()
      .then(() => (job.accountId ? requestContext.runWithUser({ account_id: job.accountId }, run) : run()))
      .catch((e) => { try { job.log.warnw?.('站位图面孔检测失败', { assetId: job.assetId, error: e.message }); } catch (_) {} })
      .finally(() => { running.delete(job.assetId); setImmediate(pump); });
    void p;
  }
}

function queueStats() {
  return { pending: pending.length, running: running.size, concurrency: QUEUE_CONCURRENCY };
}

/** 是否被检测拦下（不得标为已完成 / 不得被延续引用 / 不得进分镜参考）。 */
function faceBlocked(asset) {
  if (!asset || asset.type !== '人物站位') return false;
  const fc = asset.face_check;
  if (!fc || typeof fc !== 'object') return false;
  if (fc.manual_ok === true) return false;
  return fc.status === 'suspected_duplicate' || fc.status === 'count_mismatch';
}

/** 面向界面的精简结论。 */
function faceSummary(asset) {
  if (!asset || asset.type !== '人物站位') return null;
  const fc = asset.face_check;
  if (!fc || typeof fc !== 'object') return { status: 'not_checked', label: '未检测', reasons: [] };
  const manual = fc.manual_ok === true;
  const status = manual ? 'ok' : (fc.status || 'not_checked');
  const label = status === 'ok' ? (manual ? '已核对通过' : '检测通过')
    : status === 'suspected_duplicate' ? '疑似重复面孔'
      : status === 'count_mismatch' ? '人数不符' : '未检测';
  return {
    status, label,
    reasons: Array.isArray(fc.reasons) ? fc.reasons : (fc.error ? ['检测失败：' + String(fc.error).slice(0, 120)] : []),
    person_count: fc.person_count || 0,
    expected_count: fc.expected_count || 0,
    checked_at: fc.checked_at || '',
    model: fc.detector_model || '',
    elapsed_ms: fc.elapsed_ms || 0,
    manual_ok: manual,
    blocked: faceBlocked(asset),
  };
}

module.exports = {
  DETECT_VERSION, DETECT_PROMPT,
  normalizeDetectResult, checkStation, enqueue, queueStats, faceBlocked, faceSummary, parseJsonContent,
};
