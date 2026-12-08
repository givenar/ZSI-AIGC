/**
 * 资产层接口
 * 契约：docs/script-contract.md
 */
const response = require('../response');
const assetLayerService = require('../services/assetLayerService');
const taskService = require('../services/taskService');

function routes(db, log) {
  return {
    list: (req, res) => {
      try {
        const data = assetLayerService.listAssets(db, {
          drama_id: req.query.drama_id,
          type: req.query.type,
          status: req.query.status,
        });
        response.success(res, data);
      } catch (err) {
        log.error('asset-layer list', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    summary: (req, res) => {
      try {
        const data = assetLayerService.listAssets(db, { drama_id: req.query.drama_id });
        response.success(res, data.summary);
      } catch (err) {
        log.error('asset-layer summary', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    gate: (req, res) => {
      try {
        const data = assetLayerService.checkGate(db, req.query.drama_id, { episode_id: req.query.episode_id });
        response.success(res, data);
      } catch (err) {
        log.error('asset-layer gate', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    get: (req, res) => {
      try {
        const item = assetLayerService.getAsset(db, req.params.type, req.params.id);
        if (!item) return response.notFound(res, '资产不存在');
        response.success(res, item);
      } catch (err) {
        log.error('asset-layer get', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    create: (req, res) => {
      try {
        const item = assetLayerService.createAsset(db, req.params.type, req.body || {});
        response.created(res, item);
      } catch (err) {
        log.error('asset-layer create', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    update: (req, res) => {
      try {
        const item = assetLayerService.updateAsset(db, req.params.type, req.params.id, req.body || {});
        if (!item) return response.notFound(res, '资产不存在');
        response.success(res, item);
      } catch (err) {
        log.error('asset-layer update', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    remove: (req, res) => {
      try {
        const ok = assetLayerService.deleteAsset(db, req.params.type, req.params.id);
        if (!ok) return response.notFound(res, '资产不存在');
        response.success(res, { message: '已删除' });
      } catch (err) {
        log.error('asset-layer delete', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    confirm: (req, res) => {
      try {
        const body = req.body || {};
        if (!body.drama_id) return response.badRequest(res, 'drama_id 必填');
        const data = assetLayerService.confirmAssets(db, body.drama_id, body.items);
        response.success(res, data);
      } catch (err) {
        log.error('asset-layer confirm', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    imagePrompt: (req, res) => {
      try {
        const data = assetLayerService.buildImagePrompt(db, req.params.type, req.params.id, req.query.style);
        if (!data) return response.notFound(res, '资产不存在');
        response.success(res, data);
      } catch (err) {
        log.error('asset-layer image-prompt', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    /** 把三段拼装结果写进生图字段，让生图不依赖文字 AI */
    preparePrompt: (req, res) => {
      try {
        const body = req.body || {};
        const data = assetLayerService.prepareAssetPrompt(db, req.params.type, req.params.id, {
          style: body.style,
          force: !!body.force,
        });
        if (!data) return response.notFound(res, '资产不存在');
        response.success(res, data);
      } catch (err) {
        log.error('asset-layer prepare-prompt', { error: err.message });
        response.badRequest(res, err.message);
      }
    },

    /** 启动提取任务（异步）：同一项目同时只允许一个在跑 */
    extract: (req, res) => {
      try {
        const body = req.body || {};
        const dramaId = Number(body.drama_id);
        if (!dramaId) return response.badRequest(res, 'drama_id 必填');

        const existing = db.prepare(
          `SELECT id FROM async_tasks
           WHERE resource_id = ? AND type = 'asset_extraction'
             AND status IN ('pending', 'processing') AND deleted_at IS NULL
           ORDER BY created_at DESC LIMIT 1`
        ).get(String(dramaId));
        if (existing) return response.success(res, { task_id: existing.id, reused: true });

        const task = taskService.createTask(db, log, 'asset_extraction', String(dramaId));
        const payload = {
          drama_id: dramaId,
          episode_ids: body.episode_ids || null,
          types: body.types || null,
          model: body.model || null,
          overwrite: !!body.overwrite,
        };

        setImmediate(() => {
          (async () => {
            taskService.updateTaskStatus(db, task.id, 'processing', 10, '正在读取剧本…');
            const result = await assetLayerService.extractAssets(db, log, payload);
            taskService.updateTaskResult(db, task.id, result);
            log.info('[资产提取] 任务完成', { task_id: task.id, created: result.created, updated: result.updated });
          })().catch((err) => {
            log.error('[资产提取] 任务失败', { task_id: task.id, error: err.message });
            taskService.updateTaskError(db, task.id, err.message || '资产提取失败');
          });
        });

        response.success(res, { task_id: task.id, reused: false });
      } catch (err) {
        log.error('asset-layer extract', { error: err.message });
        response.badRequest(res, err.message);
      }
    },
  };
}

module.exports = routes;
