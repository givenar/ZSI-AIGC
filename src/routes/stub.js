// 兼容路由处理器（文件名沿用 stub.js 以保持 require 路径不变）
// 已移除全部「返回空数组 / 写死结果 / setTimeout 假任务」的桩实现；只保留真实 handler。
const response = require('../response');
const taskService = require('../services/taskService');
const assetLayerService = require('../services/assetLayerService');

module.exports = function routeHandlers(db, cfg, log) {
  return {
    // POST /episodes/:episode_id/characters/extract
    // 真实调用 LLM 从本集剧本提取人物/场景/道具资产，结果写入 task 供前端轮询
    episodeCharactersExtract: async (req, res) => {
      const episodeId = Number(req.params.episode_id);
      const ep = db.prepare('SELECT id, drama_id FROM episodes WHERE id = ? AND deleted_at IS NULL').get(episodeId);
      if (!ep) return response.notFound(res, '剧集不存在');
      const task = taskService.createTask(db, log, 'character_extraction', String(episodeId));
      setImmediate(async () => {
        try {
          await assetLayerService.extractAssets(db, log, {
            drama_id: ep.drama_id,
            episode_ids: [episodeId],
            types: ['character', 'scene', 'prop'],
          });
          const assets = assetLayerService.listAssets(db, { drama_id: ep.drama_id });
          taskService.updateTaskResult(db, task.id, {
            characters: assets.characters || [],
            scenes: assets.scenes || [],
            props: assets.props || [],
            count: (assets.characters || []).length + (assets.scenes || []).length + (assets.props || []).length,
          });
        } catch (e) {
          log.error('[资产提取] 失败', { error: e.message, episode_id: episodeId });
          taskService.updateTaskError(db, task.id, e.message);
        }
      });
      response.success(res, { task_id: task.id });
    },
  };
};
