const fs = require('fs');
const cp = require('child_process');

const apiPath = '/opt/northaigc/app/src/routes/naApi.js';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupDir = '/opt/northaigc/backups/asset-count-' + stamp;
fs.mkdirSync(backupDir, { recursive: true });
fs.copyFileSync(apiPath, backupDir + '/naApi.js');
let api = fs.readFileSync(apiPath, 'utf8');

// ============ 现象2：场景按每个【场景N】标记一条，与站位一一对应 ============
// 原 buildDeterministicScenes 用 byHeading（normName(heading)）去重：同名场景（不同集/不同序号）
// 被合并成一条，而站位按每个场景标记生成，导致场景数 21、站位数 24 对不上。
// 改为：按 (episode, sceneNo, heading) 逐条生成，id 带序号，与站位 id 口径一致。
const oldFn = `    const scenes = parseScriptStations(source);
    const byHeading = new Map();
    for (const sc of scenes) {
      const heading = String(sc.heading || '').trim();
      if (!heading) continue;
      // 直接用完整 heading 作为场景身份：每个【场景N：标题】是独立空间，
      // 不去重时空后缀——「正堂外 内 日」和「正堂 内 日」是两个不同空间（2026-12-05 修复）。
      const key = normName(heading);
      if (!byHeading.has(key)) byHeading.set(key, { heading, narrative: [...(sc.narrative || [])], episodes: new Set([sc.episode]) });
      else {
        const cur = byHeading.get(key);
        cur.narrative.push(...(sc.narrative || []));
        cur.episodes.add(sc.episode);
      }
    }
    const llmList = Array.isArray(llmScenes) ? llmScenes : [];
    const out = [];
    for (const { heading, narrative, episodes } of byHeading.values()) {
      let best = null, bestScore = 0;
      for (const a of llmList) {
        const sc = sceneNameScore(heading, a.name || '');
        if (sc > bestScore) { bestScore = sc; best = a; }
      }
      const narrativeText = narrative.slice(0, 6).join('；');
      // 场景图提示词必须是纯空间环境描写：优先用 LLM 写好的场景提示词，
      // 但它也常混入人物动作，故统一过一遍环境过滤；拿不到就用剧本环境句。
      const envPrompt = sceneEnvironmentPrompt(heading, best?.image_prompt || best?.description || narrative);
      const name = heading;
      const id = 'asset_scene_' + crypto.createHash('sha1').update(String(projectId) + '|scene|' + name).digest('hex').slice(0, 16);
      const old = S.getExtractedAsset(id);
      const asset = {
        id, type: '场景', name,
        description: envPrompt,
        image_prompt: envPrompt,
        episodes: [...episodes].sort((a, b) => a - b).map((n) => \`第\${n}集\`),
        status: 'idle',
      };
      if (old && old.image_url) {
        asset.image_url = old.image_url;
        asset.status = old.status || 'done';
        for (const k of ['task_id', 'task_phase', 'task_message', 'task_error', 'remote_image_url']) {
          if (old[k] !== undefined) asset[k] = old[k];
        }
      }
      out.push(asset);
    }
    return out;`;

const newFn = `    const scenes = parseScriptStations(source);
    const llmList = Array.isArray(llmScenes) ? llmScenes : [];
    const out = [];
    // 场景与站位一一对应：按每个【场景N】标记逐条生成，不再按 heading 去重。
    // 同名场景（不同集/不同序号）是不同空间，必须各占一条（2026-12-08）。
    for (const sc of scenes) {
      const heading = String(sc.heading || '').trim();
      if (!heading) continue;
      let best = null, bestScore = 0;
      for (const a of llmList) {
        const score = sceneNameScore(heading, a.name || '');
        if (score > bestScore) { bestScore = score; best = a; }
      }
      const narrative = sc.narrative || [];
      const narrativeText = narrative.slice(0, 6).join('；');
      const envPrompt = sceneEnvironmentPrompt(heading, best?.image_prompt || best?.description || narrative);
      const name = heading;
      // id 带集号+场景序号，与站位 id 口径一致，避免同名场景互相覆盖。
      const id = 'asset_scene_' + crypto.createHash('sha1')
        .update([projectId, sc.episode, sc.sceneNo, heading].join('|')).digest('hex').slice(0, 16);
      const old = S.getExtractedAsset(id)
        // 兼容旧 id（按 heading 生成）：重提时继承已生成的图，不重复扣费。
        || S.getExtractedAsset('asset_scene_' + crypto.createHash('sha1').update(String(projectId) + '|scene|' + heading).digest('hex').slice(0, 16));
      const asset = {
        id, type: '场景', name,
        description: envPrompt,
        image_prompt: envPrompt,
        episodes: [\`第\${sc.episode}集\`],
        status: 'idle',
        scene_no: sc.sceneNo,
      };
      if (old && old.image_url) {
        asset.image_url = old.image_url;
        asset.status = old.status || 'done';
        for (const k of ['task_id', 'task_phase', 'task_message', 'task_error', 'remote_image_url']) {
          if (old[k] !== undefined) asset[k] = old[k];
        }
      }
      out.push(asset);
    }
    return out;`;

if (api.includes(oldFn)) {
  api = api.replace(oldFn, newFn);
  console.log('PATCH scene one-per-marker OK');
} else {
  console.log('PATCH scene one-per-marker SKIP (exact block not found)');
}

fs.writeFileSync(apiPath, api);
console.log('BACKUP', backupDir);
