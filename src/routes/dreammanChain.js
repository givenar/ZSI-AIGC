'use strict';
/** 独立自建版链路 API：小说→剧本→资产→站位→分镜块→提示词→质检/整改 */
const express = require('express');
const response = require('../response');
const chain = require('../services/dreammanChain');
const llm = require('../services/dreammanLlm');
const promptContracts = require('../services/promptContracts');
const scriptContract = require('../services/scriptContract');

function bodyBlocks(body) {
  if (Array.isArray(body.blocks)) return { blocks: body.blocks, errors: [] };
  if (body.text) {
    const parsed = chain.parseStoryboardBlocks(body.text);
    return { blocks: parsed.blocks, errors: parsed.errors };
  }
  return { blocks: [], errors: ['请提供 blocks 数组或 text 文本'] };
}

module.exports = function dreammanChainRoutes(db, log) {
  const r = express.Router();

  r.get('/spec', (_req, res) => {
    response.success(res, {
      llm_available: llm.hasTextConfig(db),
      block_rule: '4~15s / 块，块内 1~7 镜，单镜 1~6s',
      dialogue_rule: '梦漫公式：可用字数=(块秒数-非台词镜数)×每秒字数；默认 4 字/秒，容差 ±20%',
      asset_templates: promptContracts.ASSET_IMAGE_TEMPLATES,
      storyboard_spec: promptContracts.STORYBOARD_BLOCK_SPEC,
    });
  });

  // Skill 库：从源站导入的真实数据（154 个），支持分类/关键词筛选
  r.get('/skills', (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const cat = String(req.query.category || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Number(req.query.page_size) || 24);
      const where = ['enabled = 1'];
      const args = [];
      if (q) { where.push('(name LIKE ? OR description LIKE ? OR uploader_name LIKE ?)'); args.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); }
      if (cat) { where.push('categories LIKE ?'); args.push('%' + cat + '%'); }
      const w = where.join(' AND ');
      const total = db.prepare(`SELECT count(*) n FROM community_skills WHERE ${w}`).get(...args).n;
      const rows = db.prepare(`SELECT dir,name,description,icon_url,cover_url,categories,version,uploader_name,activation_count,like_count,favorite_count,avg_rating,rating_count,ctime,local_available,detail_schema FROM community_skills WHERE ${w} ORDER BY activation_count DESC, name LIMIT ? OFFSET ?`)
        .all(...args, pageSize, (page - 1) * pageSize)
        .map((x) => ({ ...x, categories: (() => { try { return JSON.parse(x.categories || '[]'); } catch (_) { return []; } })(), detail_schema: (() => { try { return JSON.parse(x.detail_schema || '{}'); } catch (_) { return {}; } })() }));
      response.success(res, { items: rows, total, page, page_size: pageSize, has_more: page * pageSize < total });
    } catch (err) { response.internalError(res, err.message); }
  });

  r.get('/skill-categories', (_req, res) => {
    try {
      const rows = db.prepare('SELECT categories FROM community_skills WHERE enabled = 1').all();
      const map = {};
      rows.forEach((x) => { try { JSON.parse(x.categories || '[]').forEach((c) => { map[c] = (map[c] || 0) + 1; }); } catch (_) {} });
      response.success(res, Object.entries(map).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count));
    } catch (err) { response.internalError(res, err.message); }
  });

  // 首页创意 → 故事大纲（只出大纲，不写正文）
  r.post('/novel/outline', async (req, res) => {
    try {
      const idea = String(req.body.idea || req.body.text || '').trim();
      if (!idea) return response.badRequest(res, '创作想法不能为空');
      response.success(res, await llm.novelOutlineWithLlm(db, log, { idea }));
    } catch (err) { response.badRequest(res, err.message); }
  });

  r.post('/script/from-novel', async (req, res) => {
    try {
      const args = {
        text: req.body.text || '',
        maxEpisodes: req.body.max_episodes,
        title: req.body.title || '',
      };
      if (!args.text.trim()) return response.badRequest(res, '小说内容不能为空');
      response.success(res, await llm.scriptFromNovelWithLlm(db, log, args));
    } catch (err) { response.badRequest(res, err.message); }
  });

  r.post('/script/parse', (req, res) => {
    try {
      const parsed = scriptContract.parseScript(req.body.text || '');
      response.success(res, parsed);
    } catch (err) { response.internalError(res, err.message); }
  });

  r.post('/assets/suggest', async (req, res) => {
    try {
      if (!String(req.body.text || '').trim()) return response.badRequest(res, '剧本内容不能为空');
      response.success(res, await llm.assetsFromScriptWithLlm(db, log, req.body.text || ''));
    } catch (err) { response.badRequest(res, err.message); }
  });

  r.post('/assets/image-prompt', (req, res) => {
    try {
      const { type, style, image_prompt, template } = req.body || {};
      response.success(res, {
        prompt: promptContracts.buildAssetImagePrompt({
          type: chain.normalizeAssets([{ type, image_prompt }])[0]?.type || type,
          style,
          imagePrompt: image_prompt,
          template,
        }),
      });
    } catch (err) { response.internalError(res, err.message); }
  });

  r.post('/storyboard/generate', async (req, res) => {
    try {
      const args = {
        scriptText: req.body.text || '',
        assets: req.body.assets || [],
        style: req.body.style || '',
        episode: req.body.episode || 1,
        withStationGuard: !!req.body.with_station_guard,
      };
      const result = await llm.blocksFromScriptWithLlm(db, log, args);
      if (!result.ok) return response.badRequest(res, (result.errors || []).join('；') || '分镜生成失败');
      response.success(res, result);
    } catch (err) {
      log.error('[独立链路] 分镜生成失败', { error: err.message });
      response.internalError(res, err.message);
    }
  });

  r.post('/storyboard/parse', (req, res) => {
    try {
      const result = chain.parseStoryboardBlocks(req.body.text || '');
      response.success(res, result);
    } catch (err) { response.internalError(res, err.message); }
  });

  r.post('/storyboard/render', (req, res) => {
    try {
      const { blocks, errors } = bodyBlocks(req.body || {});
      if (errors.length) return response.badRequest(res, errors.join('；'));
      const prompts = blocks.map((b) => chain.renderBlockPrompt({
        block: b,
        style: req.body.style || '',
        episode: req.body.episode || 1,
        withStationGuard: !!req.body.with_station_guard,
      }));
      response.success(res, { prompts, text: prompts.join('\n\n'), blocks });
    } catch (err) { response.internalError(res, err.message); }
  });

  r.post('/storyboard/qc', (req, res) => {
    try {
      const { blocks, errors } = bodyBlocks(req.body || {});
      if (errors.length) return response.badRequest(res, errors.join('；'));
      response.success(res, chain.qcBlocks(blocks, {
        charsPerSecond: req.body.chars_per_second,
        tolerance: req.body.tolerance,
        maxPerSecond: req.body.max_per_second,
      }));
    } catch (err) { response.internalError(res, err.message); }
  });

  r.post('/storyboard/adjust', (req, res) => {
    try {
      const { blocks, errors } = bodyBlocks(req.body || {});
      if (errors.length) return response.badRequest(res, errors.join('；'));
      response.success(res, chain.adjustBlockDurations(blocks, {
        nonDialogueCoef: req.body.non_dialogue_coef,
        dialogueCoef: req.body.dialogue_coef,
        minBlock: req.body.min_block,
        maxBlock: req.body.max_block,
      }));
    } catch (err) { response.internalError(res, err.message); }
  });

  r.get('/workspaces', (_req, res) => {
    try {
      // 过滤掉初始化种子数据（drama_id 8888/999 为旧模拟工作区），只返回真实工作台存档。
      const rows = db.prepare(`
        SELECT id, drama_id, episode_number, style,
               substr(script_text, 1, 60) AS script_preview,
               blocks_json, updated_at
        FROM dreamman_blocks
        WHERE drama_id NOT IN (8888, 999)
        ORDER BY updated_at DESC LIMIT 50
      `).all().map((row) => {
        let count = 0;
        try { count = JSON.parse(row.blocks_json || '[]').length; } catch (_) { /* ignore */ }
        const { blocks_json, ...rest } = row;
        return { ...rest, block_count: count };
      });
      response.success(res, rows);
    } catch (err) { response.internalError(res, err.message); }
  });

  r.get('/workspace/:dramaId', (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM dreamman_blocks WHERE drama_id = ? ORDER BY updated_at DESC LIMIT 1').get(numId(req.params.dramaId));
      if (!row) return response.success(res, null);
      response.success(res, {
        id: row.id,
        drama_id: row.drama_id,
        episode_id: row.episode_id,
        episode_number: row.episode_number,
        style: row.style,
        script_text: row.script_text,
        blocks: JSON.parse(row.blocks_json || '[]'),
        updated_at: row.updated_at,
      });
    } catch (err) { response.internalError(res, err.message); }
  });

  r.post('/workspace', (req, res) => {
    try {
      const b = req.body || {};
      const dramaId = numId(b.drama_id);
      if (!dramaId) return response.badRequest(res, '缺少 drama_id');
      const now = new Date().toISOString();
      const blocksJson = JSON.stringify(b.blocks || []);
      const existing = db.prepare('SELECT id FROM dreamman_blocks WHERE drama_id = ? ORDER BY updated_at DESC LIMIT 1').get(dramaId);
      let id;
      if (existing) {
        db.prepare(`UPDATE dreamman_blocks SET episode_id=?, episode_number=?, style=?, script_text=?, blocks_json=?, updated_at=? WHERE id=?`)
          .run(b.episode_id || null, b.episode_number || 1, b.style || '', b.script_text || '', blocksJson, now, existing.id);
        id = existing.id;
      } else {
        const info = db.prepare(`INSERT INTO dreamman_blocks (drama_id, episode_id, episode_number, style, script_text, blocks_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
          .run(dramaId, b.episode_id || null, b.episode_number || 1, b.style || '', b.script_text || '', blocksJson, now, now);
        id = info.lastInsertRowid;
      }
      response.success(res, { id, drama_id: dramaId });
    } catch (err) { response.internalError(res, err.message); }
  });

  return r;
};

function numId(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
