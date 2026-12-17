'use strict';
/**
 * 站位用「单人参考图」：从人物主版设定图（三视图 + 面部特写）里裁出正视图单人区域。
 *
 * 为什么要做：人物主版设定图里同一个人出现 4~5 次（多视角 + 特写），
 * 整张作为站位图参考时，模型会把「多视角」当成「多个人」，画出重复面孔。
 *
 * 铁律：
 *  - 原设定图不覆盖、不删除，继续用于资产展示；
 *  - 裁剪必须先由视觉模型定位，再校验「裁出来只有一个人」，校验失败即回退整张设定图；
 *  - 结果按资产缓存（station_ref_url），只对本人数据生效。
 */

const fs = require('fs');
const path = require('path');
const requestContext = require('./requestContext');
const aiClient = require('./aiClient');

const CROP_VERSION = 'station-single-ref-v1';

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

function parseJson(text) {
  const clean = String(text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(clean); } catch (_) {}
  const m = clean.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

// 让视觉模型给出「正面全身视图」的归一化包围盒（0~1）。
const LOCATE_PROMPT = `这张图是角色设定图，通常包含同一个角色的多个视角（正面全身 / 侧面 / 背面）以及一张面部特写。
请只输出 JSON，不要解释：
{"front_full": {"x": 左边界, "y": 上边界, "w": 宽度, "h": 高度}, "person_total": 图中该角色一共出现了几次, "notes": "补充说明"}
坐标用 0~1 的归一化比例（相对整张图的宽高）。front_full 必须框住「正面朝向观众、完整全身」的那一次，不要包含旁边的侧面 / 背面 / 面部特写，也不要包含其他人物。`;

const VERIFY_PROMPT = `请只输出 JSON，不要解释：
{"person_count": 这张图里清晰可辨的人物数量, "is_card_sheet": 是否仍是多视角拼图（true/false）, "notes": "补充说明"}
只数画面里能看到的人物（含面部特写里的人），不要统计背景。`;

async function locateFrontView(db, log, absPath) {
  const content = await aiClient.generateTextWithVision(
    db, log, 'text', '请按要求标注这张角色设定图。', LOCATE_PROMPT,
    { localAbsPath: absPath }, { max_tokens: 400, temperature: 0.1 },
  );
  const parsed = parseJson(content);
  const box = parsed && parsed.front_full;
  const x = Number(box && box.x), y = Number(box && box.y), w = Number(box && box.w), h = Number(box && box.h);
  if (![x, y, w, h].every((n) => Number.isFinite(n)) || w <= 0.02 || h <= 0.02) return null;
  return { x, y, w, h, person_total: Number(parsed.person_total) || 0, notes: String(parsed.notes || '') };
}

async function verifySingle(db, log, absPath) {
  const content = await aiClient.generateTextWithVision(
    db, log, 'text', '请按要求审阅这张图。', VERIFY_PROMPT,
    { localAbsPath: absPath }, { max_tokens: 200, temperature: 0.1 },
  );
  const parsed = parseJson(content);
  const count = Number(parsed && parsed.person_count);
  return { count: Number.isFinite(count) ? count : -1, sheet: parsed ? parsed.is_card_sheet === true : true };
}

/**
 * 确保某个人物资产有「站位用单人参考图」。
 * 返回 { url, status: 'single'|'fallback_multi'|'unsupported', reason, cached }
 * 只写资产的 station_ref_url 等字段，不动原图。
 */
async function ensureSingleSubjectRef(db, log, asset) {
  // 注意：这里要的是「存储实例」，不是模块本身——旧代码把模块当成 store 传进 patch()，
  // 导致 S.patchExtractedAsset 不存在、写入抛错被吞掉，单人参考图一直没落库。
  const S = require('./naApiStore').createStore(db);
  if (!asset || asset.type !== '人物') return { url: '', status: 'unsupported', reason: 'not_character' };
  if (asset.station_ref_url && asset.station_ref_status === 'single') {
    const abs = localPathOf(asset.station_ref_url);
    if (abs && fs.existsSync(abs)) return { url: asset.station_ref_url, status: 'single', cached: true };
  }
  const srcUrl = String(asset.image_url || '');
  const abs = localPathOf(srcUrl);
  if (!abs || !fs.existsSync(abs)) return { url: '', status: 'unsupported', reason: 'image_not_local' };
  let sharp;
  try { sharp = require('sharp'); } catch (_) { return { url: '', status: 'unsupported', reason: 'sharp_missing' }; }
  let box = null;
  try { box = await locateFrontView(db, log, abs); } catch (e) {
    log.warnw?.('单人参考图定位失败', { asset_id: asset.id, error: e.message });
  }
  if (!box) {
    patch(S, asset, { station_ref_status: 'fallback_multi', station_ref_note: '视觉模型未能定位正视图，回退整张设定图', station_ref_version: CROP_VERSION });
    return { url: '', status: 'fallback_multi', reason: 'locate_failed' };
  }
  const meta = await sharp(abs).metadata();
  const W = meta.width || 0, H = meta.height || 0;
  // 外扩只留一点点：外扩太多会把相邻视角的局部带进来，视觉校验会判成「不止一个人」。
  const pad = 0.008;
  const left = Math.max(0, Math.round((box.x - pad) * W));
  const top = Math.max(0, Math.round((box.y - pad) * H));
  const width = Math.min(W - left, Math.round((box.w + pad * 2) * W));
  const height = Math.min(H - top, Math.round((box.h + pad * 2) * H));
  if (width < 160 || height < 200) {
    patch(S, asset, { station_ref_status: 'fallback_multi', station_ref_note: '定位区域过小，回退整张设定图', station_ref_version: CROP_VERSION });
    return { url: '', status: 'fallback_multi', reason: 'bbox_too_small' };
  }
  const outFile = abs.replace(/\.[^.]+$/, `_stationref.png`);
  try {
    await sharp(abs).extract({ left, top, width, height }).png().toFile(outFile);
  } catch (e) {
    patch(S, asset, { station_ref_status: 'fallback_multi', station_ref_note: '裁剪失败：' + String(e.message || e).slice(0, 100), station_ref_version: CROP_VERSION });
    return { url: '', status: 'fallback_multi', reason: 'crop_failed' };
  }
  // 校验：裁出来的图里必须只有一个人。第一次判成多人时向内收一圈重裁一次，
  // 排除「相邻视角的局部被算成第二个人」这种误判；仍不通过才回退整张设定图。
  let verify = { count: -1, sheet: true };
  try { verify = await verifySingle(db, log, outFile); } catch (e) {
    log.warnw?.('单人参考图校验失败', { asset_id: asset.id, error: e.message });
  }
  if (verify.count !== 1) {
    const inset = 0.02;
    const left2 = Math.max(0, Math.round((box.x + inset) * W));
    const top2 = Math.max(0, Math.round((box.y + inset) * H));
    const width2 = Math.min(W - left2, Math.round((box.w - inset * 2) * W));
    const height2 = Math.min(H - top2, Math.round((box.h - inset * 2) * H));
    if (width2 >= 160 && height2 >= 200) {
      try {
        await sharp(abs).extract({ left: left2, top: top2, width: width2, height: height2 }).png().toFile(outFile);
        verify = await verifySingle(db, log, outFile);
      } catch (e) {
        log.warnw?.('单人参考图重裁失败', { asset_id: asset.id, error: e.message });
      }
    }
  }
  if (verify.count !== 1) {
    patch(S, asset, {
      station_ref_status: 'fallback_multi',
      station_ref_note: `裁出的图里检测到 ${verify.count < 0 ? '未知' : verify.count} 个人（要求 1 个），已回退整张设定图`,
      station_ref_version: CROP_VERSION,
      station_ref_rejected_file: '/static/' + path.relative(storageRoot(), outFile).replace(/\\/g, '/'),
    });
    return { url: '', status: 'fallback_multi', reason: 'verify_failed' };
  }
  const url = '/static/' + path.relative(storageRoot(), outFile).replace(/\\/g, '/');
  patch(S, asset, {
    station_ref_url: url, station_ref_status: 'single',
    station_ref_note: '已从设定图裁出单人正视图并校验通过',
    station_ref_verified_at: new Date().toISOString(),
    station_ref_version: CROP_VERSION,
    station_ref_source_image: srcUrl,
  });
  return { url, status: 'single', cached: false, box };
}

// ── 变体参考图：从原版设定图裁「面部特写」与「正面全身」两张单人图 ──────────────
// 变体直接用整张多视图设定图当参考时，模型分不清该抄哪一部分，常把脸重画成另一个人。
// 这里在原图上另外裁两张单人图（原图不动、不覆盖），裁剪后逐张校验「只有一个人」，
// 校验不过就不使用并让调用方回退整张设定图。
const VARIANT_CROP_VERSION = 'variant-single-ref-v1';

const VARIANT_LOCATE_PROMPT = `这张图是角色设定图，同一个角色出现了多次（正面全身 / 侧面 / 背面 + 一张超大面部特写）。
请只输出 JSON，不要解释：
{"face_closeup": {"x": 左边界, "y": 上边界, "w": 宽度, "h": 高度}, "front_full": {"x": 左边界, "y": 上边界, "w": 宽度, "h": 高度}, "person_total": 图中该角色一共出现了几次, "notes": "补充说明"}
坐标用 0~1 的归一化比例（相对整张图的宽高）。
face_closeup 必须框住「最大的那张面部特写」（通常在最左侧，约占画面三分之一宽度），尽量贴紧脸部，不要包含身体、肩膀和旁边的其他视角；
front_full 必须框住「正面朝向观众、完整全身」的那一次，不要包含侧面 / 背面 / 面部特写。`;

async function locateVariantBoxes(db, log, absPath) {
  const content = await aiClient.generateTextWithVision(
    db, log, 'text', '请按要求标注这张角色设定图。', VARIANT_LOCATE_PROMPT,
    { localAbsPath: absPath }, { max_tokens: 500, temperature: 0.1 },
  );
  const parsed = parseJson(content) || {};
  const norm = (box) => {
    const x = Number(box && box.x), y = Number(box && box.y), w = Number(box && box.w), h = Number(box && box.h);
    if (![x, y, w, h].every((n) => Number.isFinite(n)) || w <= 0.02 || h <= 0.02) return null;
    return {
      x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)),
      w: Math.min(1, w), h: Math.min(1, h),
    };
  };
  return { face: norm(parsed.face_closeup), front: norm(parsed.front_full), notes: String(parsed.notes || '') };
}

async function cropAndVerify(db, log, absPath, box, outFile, minW, minH) {
  let sharp;
  try { sharp = require('sharp'); } catch (_) { return { ok: false, reason: 'sharp_missing' }; }
  const meta = await sharp(absPath).metadata();
  const W = meta.width || 0, H = meta.height || 0;
  if (!W || !H) return { ok: false, reason: 'bad_image' };
  const pad = 0.004;
  const left = Math.max(0, Math.round((box.x - pad) * W));
  const top = Math.max(0, Math.round((box.y - pad) * H));
  const width = Math.min(W - left, Math.round((box.w + pad * 2) * W));
  const height = Math.min(H - top, Math.round((box.h + pad * 2) * H));
  if (width < minW || height < minH) return { ok: false, reason: 'bbox_too_small' };
  try {
    await sharp(absPath).extract({ left, top, width, height }).png().toFile(outFile);
  } catch (e) {
    return { ok: false, reason: 'crop_failed:' + String(e.message || e).slice(0, 80) };
  }
  let verify = { count: -1, sheet: true };
  try { verify = await verifySingle(db, log, outFile); } catch (e) {
    log?.warnw?.('变体参考图校验失败', { error: e.message });
  }
  if (verify.count !== 1) return { ok: false, reason: `verify_failed:${verify.count}` };
  return { ok: true };
}

/**
 * 确保原版人物有「变体用单人参考图」：面部特写 + 正面全身。
 * 返回 { status: 'ok'|'fallback_multi'|'unsupported', faceUrl, frontUrl, note, cached }
 * 只写原版资产的 variant_ref_* 字段，不覆盖、不删除原设定图。
 */
async function ensureVariantRefs(db, log, baseAsset, opts) {
  const opt = opts || {};
  const S = require('./naApiStore').createStore(db);
  if (!baseAsset || baseAsset.type !== '人物') return { status: 'unsupported', faceUrl: '', frontUrl: '', note: 'not_character' };
  // 已裁过且文件还在：直接复用，避免每次出图都调用视觉模型。
  if (!opt.force && baseAsset.variant_ref_status === 'ok' && baseAsset.variant_ref_face_url && baseAsset.variant_ref_front_url) {
    const f1 = localPathOf(baseAsset.variant_ref_face_url);
    const f2 = localPathOf(baseAsset.variant_ref_front_url);
    if (f1 && f2 && fs.existsSync(f1) && fs.existsSync(f2)) {
      return { status: 'ok', faceUrl: baseAsset.variant_ref_face_url, frontUrl: baseAsset.variant_ref_front_url, cached: true };
    }
  }
  const abs = localPathOf(String(baseAsset.image_url || ''));
  if (!abs || !fs.existsSync(abs)) return { status: 'unsupported', faceUrl: '', frontUrl: '', note: 'image_not_local' };
  let boxes = null;
  try { boxes = await locateVariantBoxes(db, log, abs); } catch (e) {
    log?.warnw?.('变体参考图定位失败', { asset_id: baseAsset.id, error: e.message });
  }
  if (!boxes || (!boxes.face && !boxes.front)) {
    patch(S, baseAsset, {
      variant_ref_status: 'fallback_multi', variant_ref_note: '视觉模型未能定位面部特写/正视图，回退整张设定图',
      variant_ref_version: VARIANT_CROP_VERSION,
    });
    return { status: 'fallback_multi', faceUrl: '', frontUrl: '', note: 'locate_failed' };
  }
  const faceFile = abs.replace(/\.[^.]+$/, '_vface.png');
  const frontFile = abs.replace(/\.[^.]+$/, '_vfront.png');
  const faceOut = boxes.face ? await cropAndVerify(db, log, abs, boxes.face, faceFile, 120, 120) : { ok: false, reason: 'no_box' };
  const frontOut = boxes.front ? await cropAndVerify(db, log, abs, boxes.front, frontFile, 160, 200) : { ok: false, reason: 'no_box' };
  const rel = (f) => '/static/' + path.relative(storageRoot(), f).replace(/\\/g, '/');
  const faceUrl = faceOut.ok ? rel(faceFile) : '';
  const frontUrl = frontOut.ok ? rel(frontFile) : '';
  const status = faceUrl ? 'ok' : 'fallback_multi';
  patch(S, baseAsset, {
    variant_ref_status: status,
    variant_ref_face_url: faceUrl,
    variant_ref_front_url: frontUrl,
    variant_ref_note: faceUrl
      ? `已裁出${frontUrl ? '面部特写与正面全身' : '面部特写'}并逐张校验通过`
      : `面部特写裁剪不可用（${faceOut.reason}），回退整张设定图`,
    variant_ref_verified_at: new Date().toISOString(),
    variant_ref_version: VARIANT_CROP_VERSION,
    variant_ref_source_image: String(baseAsset.image_url || ''),
  });
  return { status, faceUrl, frontUrl, note: faceUrl ? 'ok' : String(faceOut.reason || ''), boxes };
}

function patch(S, asset, fields) {
  // 资产 data 里不带 account_id；为空时不能 runWithUser({account_id:''})，
  // 否则 currentAccountId() 变成空串，UPDATE ... WHERE account_id='' 静默改不到任何行。
  // 路由与批处理脚本都已经在正确的账号上下文里，直接写库即可。
  const acc = String((asset && asset.account_id) || '').trim();
  const write = () => S.patchExtractedAsset(asset.id, fields);
  if (!acc) { write(); return; }
  requestContext.runWithUser({ account_id: acc }, write);
}

/**
 * 场景资产是 2x2 四宫格：站位图只取左上格（主视图）作为环境参考。
 * 只写 station_ref_url，不改原图；返回空串表示不可裁（前端会回退整张图）。
 */
async function ensureSceneStationRef(db, log, asset) {
  const S = require('./naApiStore').createStore(db);
  if (!asset || asset.type !== '场景') return { url: '', status: 'unsupported' };
  if (asset.station_ref_url && asset.station_ref_status === 'single_scene') {
    const abs0 = localPathOf(asset.station_ref_url);
    if (abs0 && fs.existsSync(abs0)) return { url: asset.station_ref_url, status: 'single_scene', cached: true };
  }
  const abs = localPathOf(String(asset.image_url || ''));
  if (!abs || !fs.existsSync(abs)) return { url: '', status: 'unsupported' };
  let sharp;
  try { sharp = require('sharp'); } catch (_) { return { url: '', status: 'unsupported' }; }
  try {
    const meta = await sharp(abs).metadata();
    const W = meta.width || 0, H = meta.height || 0;
    if (!W || !H) return { url: '', status: 'unsupported' };
    const outFile = abs.replace(/\.[^.]+$/, '_stationref.png');
    await sharp(abs).extract({ left: 0, top: 0, width: Math.floor(W / 2), height: Math.floor(H / 2) }).png().toFile(outFile);
    const url = '/static/' + path.relative(storageRoot(), outFile).replace(/\\/g, '/');
    patch(S, asset, {
      station_ref_url: url, station_ref_status: 'single_scene',
      station_ref_note: '场景设定图为四宫格，已取左上格作为站位参考',
      station_ref_version: CROP_VERSION, station_ref_source_image: String(asset.image_url || ''),
    });
    return { url, status: 'single_scene' };
  } catch (e) {
    log.warnw?.('场景参考图裁剪失败', { asset_id: asset.id, error: e.message });
    return { url: '', status: 'unsupported' };
  }
}

module.exports = {
  CROP_VERSION, ensureSingleSubjectRef, ensureSceneStationRef, ensureVariantRefs,
  localPathOf, storageRoot, LOCATE_PROMPT, VERIFY_PROMPT,
};
