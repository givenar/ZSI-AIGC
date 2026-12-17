'use strict';
/**
 * 变体「与主版是不是同一个人」的粗略比对（生成后自动跑，也可手动触发）。
 *
 * 做法：把主版与变体的「左侧面部特写」各裁出来，横向拼成一张对比图，
 * 交给站内视觉模型判断是否同一个人，结论写回变体资产的 variant_face_check。
 *
 * 铁律：
 *  - 只打标签，不改图、不删除、不覆盖任何已有资产/版本；
 *  - 结论只是「AI 粗略比对，仅供参考」，用户可手动标记「已核对通过」；
 *  - 默认不自动重试；检测异常降级为「未检测」，不阻塞用户；
 *  - 走进程内队列、单并发，避免把视觉模型打满。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const aiClient = require('./aiClient');

const DETECTOR_VERSION = 'variant-face-v1';
const FACE_SLICE_RATIO = 0.36; // 设定图最左侧约三分之一是超大面部特写

const COMPARE_PROMPT = `这是一张对比图：左半部分是「原版人物」的面部特写，右半部分是「同一角色的变体（换了服饰/状态）」的面部特写。
请逐项比对后判断两张脸是不是同一个人，只输出 JSON，不要解释：
{"same_person": "same" 或 "suspected" 或 "different", "face_shape": "脸型（脸长宽比、下颌宽窄）是否一致", "brows": "眉形与浓淡是否一致", "eyes": "眼型与两眼间距是否一致", "nose": "鼻梁宽窄与鼻头是否一致", "lips": "唇形厚薄是否一致", "hair": "发型款式/分缝/长度/颜色是否一致", "skin": "肤色基调是否一致", "covered": true/false（左图脸部是否被面膜/面罩/口罩等遮住）, "reasons": ["主要差异，逐条简短"]}
判定口径（从严）：
1) 只有「脸型、眉形、眼型与眼距、鼻型、唇形」五项都基本一致，才可判 same；
2) 任意一项有明显差别（如下颌更宽/更窄、眉毛更浓或更平、两眼间距不同、唇更厚）→ suspected 或 different；
3) 若左图（原版）脸部被面膜/面罩/口罩等遮住、看不清五官 → 必须判 suspected，并在 reasons 写「主版面部被遮挡，无法确认是同一个人」；
4) 打光、妆容深浅、表情、发丝被打湿这类临时差异不算不同，但发型款式/发长/分缝改变要写进 hair 并计入差异；
5) 拿不准时判 suspected，不要判 same。`;

function storageRoot() {
  try {
    const cfg = require('../config').loadConfig();
    return String((cfg.storage && cfg.storage.local_path) || '');
  } catch (_) { return ''; }
}

function localPathOf(url) {
  const m = String(url || '').match(/^\/static\/(.+)$/);
  if (!m) return '';
  const root = storageRoot();
  if (!root) return '';
  return path.join(root, decodeURIComponent(m[1]));
}

function relUrl(absFile) {
  return '/static/' + path.relative(storageRoot(), absFile).replace(/\\/g, '/');
}

function parseJson(text) {
  const clean = String(text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(clean); } catch (_) {}
  const m = clean.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

/** 裁出设定图最左侧的面部特写（等比缩放后横向拼接） */
async function buildCompareImage(baseAbs, variantAbs, outFile) {
  let sharp;
  try { sharp = require('sharp'); } catch (_) { return { error: 'sharp_missing' }; }
  const H = 640;
  const slice = async (abs) => {
    const meta = await sharp(abs).metadata();
    const W = meta.width || 0, Hh = meta.height || 0;
    if (!W || !Hh) throw new Error('bad_image');
    const w = Math.max(80, Math.round(W * FACE_SLICE_RATIO));
    return sharp(abs).extract({ left: 0, top: 0, width: w, height: Hh })
      .resize({ height: H, fit: 'inside', withoutEnlargement: false }).png().toBuffer();
  };
  const [a, b] = await Promise.all([slice(baseAbs), slice(variantAbs)]);
  const metaA = await sharp(a).metadata();
  const metaB = await sharp(b).metadata();
  const gap = 16;
  await sharp({
    create: {
      width: metaA.width + gap + metaB.width, height: H, channels: 3, background: { r: 255, g: 255, b: 255 },
    },
  }).composite([
    { input: a, left: 0, top: Math.round((H - metaA.height) / 2) },
    { input: b, left: metaA.width + gap, top: Math.round((H - metaB.height) / 2) },
  ]).png().toFile(outFile);
  return { ok: true };
}

async function compareOnce(db, log, assetId) {
  const S = require('./naApiStore').createStore(db);
  const asset = S.getExtractedAsset(assetId);
  if (!asset) return { ok: false, error: '资产不存在' };
  if (asset.type !== '人物' || asset.variant_type !== 'derivative') return { ok: false, error: '只有人物变体支持一致性比对' };
  const base = asset.variant_of ? S.getExtractedAsset(asset.variant_of) : null;
  if (!base || !base.image_url) return { ok: false, error: '找不到主版或主版还没有图' };
  if (!asset.image_url) return { ok: false, error: '变体还没有图' };
  const baseAbs = localPathOf(base.image_url);
  const varAbs = localPathOf(asset.image_url);
  if (!baseAbs || !varAbs || !fs.existsSync(baseAbs) || !fs.existsSync(varAbs)) {
    return { ok: false, error: '图片不在本地，无法比对' };
  }
  const dir = path.join(storageRoot(), 'library', 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  const outFile = path.join(dir, `vcmp_${crypto.randomBytes(5).toString('hex')}.png`);
  try {
    const built = await buildCompareImage(baseAbs, varAbs, outFile);
    if (built.error) return { ok: false, error: built.error };
    const content = await aiClient.generateTextWithVision(
      db, log, 'text',
      '请比较这两张脸是否同一个人，并按要求的 JSON 输出。',
      COMPARE_PROMPT,
      { localAbsPath: outFile },
      { max_tokens: 500, temperature: 0.1 },
    );
    const parsed = parseJson(content);
    if (!parsed) return { ok: false, error: '视觉模型未返回可解析结论' };
    const raw = String(parsed.same_person || '').toLowerCase();
    let status = raw === 'same' ? 'ok' : (raw === 'suspected' ? 'suspected' : (raw === 'different' ? 'mismatch' : 'not_checked'));
    const covered = parsed.covered === true;
    // 主版脸部被面膜/面罩遮住时看不清五官，不能判「一致」，按疑似处理（用户可人工核对）。
    if (covered && status === 'ok') status = 'suspected';
    const reasons = (Array.isArray(parsed.reasons) ? parsed.reasons : []).map((x) => String(x || '').slice(0, 80)).filter(Boolean).slice(0, 6);
    if (covered && !reasons.some((r) => /遮|面膜|面罩|口罩/.test(r))) reasons.unshift('主版面部被遮挡，无法确认是同一个人');
    const check = {
      status,
      label: status === 'ok' ? '一致' : status === 'suspected' ? '疑似不一致' : status === 'mismatch' ? '不一致' : '未检测',
      reasons,
      face: String(parsed.face_shape || ''),
      brows: String(parsed.brows || ''),
      eyes: String(parsed.eyes || ''),
      nose: String(parsed.nose || ''),
      lips: String(parsed.lips || ''),
      hair: String(parsed.hair || ''),
      skin: String(parsed.skin || ''),
      base_face_covered: covered,
      features: String(parsed.features || ''),
      checked_at: new Date().toISOString(),
      checked_for_image: String(asset.image_url || ''),
      checked_for_base_image: String(base.image_url || ''),
      detector_version: DETECTOR_VERSION,
      manual_ok: false,
      manual_ok_at: '',
      reason: 'auto',
    };
    S.patchExtractedAsset(assetId, { variant_face_check: check });
    log?.info?.('变体一致性比对完成', { asset_id: assetId, status });
    return { ok: true, check };
  } catch (e) {
    log?.warnw?.('变体一致性比对失败', { asset_id: assetId, error: e.message });
    return { ok: false, error: e.message };
  } finally {
    try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch (_) {}
  }
}

// ── 队列：单并发，只跑最新一次；同一资产在队列里只排一次 ───────────────
const queue = [];
const queued = new Set();
let running = false;

function pump(log) {
  if (running) return;
  const next = queue.shift();
  if (!next) return;
  running = true;
  queued.delete(next.assetId);
  setImmediate(async () => {
    try {
      await compareOnce(next.db, next.log, next.assetId);
    } catch (e) {
      next.log?.warnw?.('变体一致性比对异常', { asset_id: next.assetId, error: e.message });
    } finally {
      running = false;
      pump(log);
    }
  });
}

/** 生成成功后自动入队（不阻塞生图响应） */
function enqueue(db, log, assetId, options = {}) {
  const id = String(assetId || '');
  if (!id) return { queued: false };
  if (queued.has(id)) return { queued: false, reason: 'already_queued' };
  queued.add(id);
  queue.push({ db, log, assetId: id, options });
  pump(log);
  return { queued: true, position: queue.length };
}

function queueStats() {
  return { queued: queue.length, running: running ? 1 : 0 };
}

/** 前端展示用的精简结论 */
function faceSummary(asset) {
  const fc = asset && asset.variant_face_check && typeof asset.variant_face_check === 'object' ? asset.variant_face_check : null;
  if (!fc) return null;
  return {
    status: String(fc.status || 'not_checked'),
    label: String(fc.label || ''),
    reasons: Array.isArray(fc.reasons) ? fc.reasons : [],
    manual_ok: !!fc.manual_ok,
    checked_at: String(fc.checked_at || ''),
    checked_for_image: String(fc.checked_for_image || ''),
    detector_version: String(fc.detector_version || ''),
  };
}

/** 是否应默认阻断下游引用（用户手动核对通过的不阻断） */
function blockedForDownstream(asset) {
  const fc = asset && asset.variant_face_check;
  if (!fc || fc.manual_ok) return false;
  return fc.status === 'mismatch' || fc.status === 'suspected';
}

module.exports = {
  DETECTOR_VERSION, compareOnce, enqueue, queueStats, faceSummary, blockedForDownstream,
  buildCompareImage, COMPARE_PROMPT,
};
