const fs = require('fs');
const cp = require('child_process');

const apiPath = '/opt/northaigc/app/src/routes/naApi.js';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupDir = '/opt/northaigc/backups/asset-count2-' + stamp;
fs.mkdirSync(backupDir, { recursive: true });
fs.copyFileSync(apiPath, backupDir + '/naApi.js');
let api = fs.readFileSync(apiPath, 'utf8');

// ============ 现象1：人物条数每次不同 ============
// 根因：逐集 LLM 提取 temperature=0.2 有随机性，且无"名单完整性"约束。
// 低风险修复：temperature 降到 0（确定性），提示词强调"本集所有出场人物一个不漏、不要自行增删"。
const tempOld = `            model: 'claude-opus-4-8', max_tokens: 4096, temperature: 0.2,`;
const tempNew = `            model: 'claude-opus-4-8', max_tokens: 4096, temperature: 0,`;
const cnt = api.split(tempOld).length - 1;
if (cnt) { api = api.split(tempOld).join(tempNew); console.log('PATCH temperature x' + cnt + ' OK'); }
else console.log('PATCH temperature SKIP');

const promptOld = `          + '把这一集里所有真实出场的人物、空间、关键道具都列出来，不要遗漏。\\n'`;
const promptNew = `          + '把这一集里所有真实出场的人物、空间、关键道具都列出来，不要遗漏。\\n'
          + '【名单必须完整且稳定】同一份剧本每次提取必须得到相同数量的人物：本集所有说话人、所有在画面中出场并执行动作的人物，一个不漏全部列出；不达标的小角色一律不列；禁止凭印象增删人物、禁止合并或拆分同一人物。\\n'`;
if (api.includes(promptOld)) { api = api.replace(promptOld, promptNew); console.log('PATCH prompt completeness OK'); }
else console.log('PATCH prompt completeness SKIP');

// ============ 现象3：有图张数对不上 ============
// 根因：scene id 改造后旧场景的图按兼容 id 继承（已在上个补丁处理）。
// 另外：重新提取时，人物/道具走 upsertOne 会保留 old.image_url，但 merged 里 LLM 没提取到的
// 已有资产不会进 entries → 旧资产被丢弃。这里把"本次未被 LLM 提及但已有图的人物/道具"补回结果。
const keptAnchor = `      const kept = assets.filter((a) => a.type !== '场景');`;
const keptNew = `      // 保留已有图但本轮 LLM 未提及的人物/道具，避免"重新提取后图不见了"（2026-12-08）。
      const presentKeys = new Set(assets.map((a) => a.type + '|' + assetNameKey(a.name)));
      for (const old of existingAssets) {
        if (!old.image_url && !old.remote_image_url) continue;
        if (presentKeys.has(old.type + '|' + assetNameKey(old.name))) continue;
        if (old.type === '人物' && old.variant_type === 'derivative') continue;
        assets.push(old);
      }
      const kept = assets.filter((a) => a.type !== '场景');`;
if (!api.includes('本轮 LLM 未提及的人物/道具')) {
  if (api.includes(keptAnchor)) { api = api.replace(keptAnchor, keptNew); console.log('PATCH keep imaged assets OK'); }
  else console.log('PATCH keep imaged assets SKIP (anchor not found)');
} else console.log('PATCH keep imaged assets SKIP (already)');

fs.writeFileSync(apiPath, api);
console.log('BACKUP', backupDir);
