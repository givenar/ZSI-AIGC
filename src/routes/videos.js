const response = require('../response');
const videoService = require('../services/videoService');
const taskService = require('../services/taskService');

function routes(db, log) {
  return {
    list: (req, res) => {
      try {
        const query = { ...req.query };
        const { items, total, page, pageSize } = videoService.list(db, query);
        response.successWithPagination(res, items, total, page, pageSize);
      } catch (err) {
        log.error('videos list', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    create: (req, res) => {
      try {
        const item = videoService.createGeneration(db, log, req.body || {});
        response.created(res, item);
      } catch (err) {
        log.error('videos create', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    get: (req, res) => {
      try {
        const item = videoService.getById(db, req.params.id);
        if (!item) return response.notFound(res, '记录不存在');
        response.success(res, item);
      } catch (err) {
        log.error('videos get', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    delete: (req, res) => {
      try {
        const ok = videoService.deleteById(db, log, req.params.id);
        if (!ok) return response.notFound(res, '记录不存在');
        response.success(res, { message: '删除成功' });
      } catch (err) {
        log.error('videos delete', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    /** 失败后复用 provider_task_id 继续轮询上游，避免浪费已提交任务 */
    resumePoll: (req, res) => {
      try {
        const result = videoService.resumeFailedVideoPoll(db, log, req.params.id);
        if (!result.ok) {
          if (result.status === 404) return response.notFound(res, result.error);
          return response.badRequest(res, result.error);
        }
        response.success(res, result.item);
      } catch (err) {
        log.error('videos resumePoll', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    // 图生视频：读取已生成图片作为首帧，真实提交视频生成任务
    fromImage: (req, res) => {
      try {
        const img = db.prepare('SELECT id, image_url, local_path, prompt, drama_id, storyboard_id FROM image_generations WHERE id = ? AND deleted_at IS NULL').get(Number(req.params.image_gen_id));
        if (!img) return response.notFound(res, '图片不存在');
        const imageUrl = img.image_url || (img.local_path ? '/static/' + String(img.local_path).replace(/^[/\\]+/, '') : '');
        if (!imageUrl) return response.badRequest(res, '该图片没有可用的 URL，无法作为首帧');
        const rec = videoService.createGeneration(db, log, {
          drama_id: img.drama_id || 0,
          storyboard_id: img.storyboard_id || null,
          prompt: String(req.body?.prompt || img.prompt || '').trim() || '画面轻微运动',
          image_url: imageUrl,
          first_frame_url: imageUrl,
          duration: req.body?.duration || 4,
          aspect_ratio: req.body?.aspect_ratio || '16:9',
        });
        response.created(res, rec);
      } catch (err) {
        log.error('videos fromImage', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    episodeBatch: (req, res) => {
      response.notImplemented(res, '批量生视频请逐条 POST /videos，本接口不返回模拟数据');
    },
  };
}

module.exports = routes;
