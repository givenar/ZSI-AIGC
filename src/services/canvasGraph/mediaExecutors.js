// 画布媒体节点执行器：直接复用 naApi 同一套底层能力
//   生图 → imageClient.createAndGenerateImage（与 /api/generate-asset-image 同源）
//   视频 → videoService.createGeneration/getById（与 /api/videos/generate 同源）
//   计费 → billing.js（同 na_wallet / credit_ledger / image_billing，幂等 + 失败退款）
// 服务器 2C2G：单次 run 内节点串行（runner 已限并发 1），轮询有超时，失败必退款。
const billing = require('./billing');
const imageClient = require('../imageClient');
const videoService = require('../videoService');

const IMAGE_CREDITS = 2;               // 与站内资产生图同价（naApi ASSET_IMAGE_CREDITS）
const IMAGE_TIMEOUT_MS = 5 * 60 * 1000;
const VIDEO_TIMEOUT_MS = 12 * 60 * 1000;
const POLL_INTERVAL_MS = 3000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickImageUrl(row) {
  if (!row) return '';
  if (row.local_path) return '/static/' + String(row.local_path).replace(/^\/+/, '');
  return String(row.image_url || '');
}

function createMediaExecutors({ db, log }) {
  // 视频计费复用 naApi 的定价函数，保证与「视频生成」按钮完全同价
  function videoCost(model, duration, resolution) {
    try {
      const naApi = require('../../routes/naApi');
      if (typeof naApi.videoCostCredits === 'function') return Number(naApi.videoCostCredits(model, duration, resolution)) || 0;
    } catch (err) {
      log.warn('[canvas-graph][media] 取视频单价失败，按 0 计', { error: err.message });
    }
    return 0;
  }

  async function runImage(ctx) {
    const ref = `canvas:${ctx.runId}:${ctx.node.id}`;
    const pay = billing.charge(db, ctx.accountId, {
      ref, amount: IMAGE_CREDITS, type: 'image_generation',
      note: `画布生图（${ctx.node.id}）`,
    });
    if (!pay.ok) {
      return {
        status: 'blocked',
        error: pay.insufficient
          ? `积分不足：本次需要 ${pay.needed} 积分，当前余额 ${pay.balance}`
          : (pay.error || '扣费失败'),
      };
    }
    let genId = null;
    try {
      const result = await imageClient.createAndGenerateImage(db, log, {
        drama_id: 0,
        prompt: ctx.prompt,
        model: (ctx.node.data && ctx.node.data.model) || undefined,
        size: (ctx.node.data && ctx.node.data.size) || '1024x1024',
      });
      genId = result && result.id ? Number(result.id) : null;
    } catch (err) {
      billing.refund(db, ref, '画布生图提交失败退款');
      log.error('[canvas-graph][media] 生图提交失败', { error: err.message, node: ctx.node.id });
      return { status: 'failed', error: `生图提交失败：${err.message}` };
    }
    if (!genId) {
      billing.refund(db, ref, '画布生图未拿到任务 id');
      return { status: 'failed', error: '生图未返回任务 id' };
    }
    const deadline = Date.now() + IMAGE_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      let row = null;
      try {
        row = db.prepare('SELECT id, status, image_url, local_path, error_msg FROM image_generations WHERE id=?').get(genId);
      } catch (_) { row = null; }
      if (!row) continue;
      if (String(row.status) === 'completed') {
        const url = pickImageUrl(row);
        if (!url) {
          billing.refund(db, ref, '画布生图完成但无图片地址');
          return { status: 'failed', error: '生图完成但没有图片地址' };
        }
        return { status: 'succeeded', url, jobRef: String(genId), meta: { charged: pay.charged || 0 } };
      }
      if (String(row.status) === 'failed') {
        billing.refund(db, ref, '画布生图失败退款');
        return { status: 'failed', error: String(row.error_msg || '生图失败') };
      }
    }
    billing.refund(db, ref, '画布生图超时退款');
    return { status: 'failed', error: `生图超时（${Math.round(IMAGE_TIMEOUT_MS / 60000)} 分钟未完成，已退款）` };
  }

  async function runVideo(ctx) {
    const data = ctx.node.data || {};
    const duration = Math.max(4, Math.round(Number(data.duration) || 5));
    const model = data.model || '';
    const resolution = data.resolution || '720P';
    const ref = `canvas:${ctx.runId}:${ctx.node.id}`;
    const cost = videoCost(model, duration, resolution);
    const pay = billing.charge(db, ctx.accountId, {
      ref, amount: cost, type: 'video_generation',
      note: `画布视频生成 ${duration}s${model ? ' · ' + model : ''}`,
    });
    if (!pay.ok) {
      return {
        status: 'blocked',
        error: pay.insufficient
          ? `积分不足：本次需要 ${pay.needed} 积分，当前余额 ${pay.balance}`
          : (pay.error || '扣费失败'),
      };
    }
    // 上游 image 节点的产物作为首帧
    const startFrame = typeof data.image_url === 'string' && data.image_url
      ? data.image_url
      : (ctx.upstreamMedia && ctx.upstreamMedia[0]) || undefined;
    let generation = null;
    try {
      generation = videoService.createGeneration(db, log, {
        prompt: ctx.prompt,
        model: model || undefined,
        duration,
        aspect_ratio: data.aspect_ratio || '16:9',
        resolution,
        image_url: startFrame,
        first_frame_url: startFrame,
      });
    } catch (err) {
      billing.refund(db, ref, '画布视频提交失败退款');
      log.error('[canvas-graph][media] 视频提交失败', { error: err.message, node: ctx.node.id });
      return { status: 'failed', error: `视频提交失败：${err.message}` };
    }
    const localId = generation && generation.id ? generation.id : null;
    if (!localId) {
      billing.refund(db, ref, '画布视频未拿到任务 id');
      return { status: 'failed', error: '视频未返回任务 id' };
    }
    const deadline = Date.now() + VIDEO_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS * 2);
      let live = null;
      try { live = videoService.getById(db, localId); } catch (_) { live = null; }
      if (!live) continue;
      const status = String(live.status || '');
      if (status === 'completed' && live.video_url) {
        return { status: 'succeeded', url: String(live.video_url), jobRef: String(localId), meta: { charged: pay.charged || 0 } };
      }
      if (status === 'failed' || status === 'cancelled') {
        billing.refund(db, ref, '画布视频失败退款');
        return { status: 'failed', error: String(live.error_msg || '视频生成失败') };
      }
    }
    billing.refund(db, ref, '画布视频超时退款');
    return { status: 'failed', error: `视频超时（${Math.round(VIDEO_TIMEOUT_MS / 60000)} 分钟未完成，已退款）` };
  }

  async function runAudio() {
    return {
      status: 'blocked',
      error: '站点暂无独立配音通道（/api/voice-library 返回空），音频节点暂不支持执行；对白可在剪辑流程里处理',
    };
  }

  return { image: runImage, video: runVideo, audio: runAudio };
}

module.exports = { createMediaExecutors, IMAGE_CREDITS };
