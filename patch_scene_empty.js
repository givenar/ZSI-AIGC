const fs = require('fs');
const cp = require('child_process');

const apiPath = '/opt/northaigc/app/src/routes/naApi.js';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupDir = '/opt/northaigc/backups/scene-empty-' + stamp;
fs.mkdirSync(backupDir, { recursive: true });
fs.copyFileSync(apiPath, backupDir + '/naApi.js');
let api = fs.readFileSync(apiPath, 'utf8');

// 后端：场景生图 rawPrompt 强制注入空镜无人物约束（不管前端传什么）
const anchor = `      const rawPrompt = String(b.asset_type || '') === '人物站位'
        ? stationPromptWithTemplate(b.image_prompt || b.prompt || b.asset_name || '', b.station_prompt_override)
        : (b.image_prompt || b.prompt || b.asset_name || '');`;
const newBlock = `      let rawPrompt = String(b.asset_type || '') === '人物站位'
        ? stationPromptWithTemplate(b.image_prompt || b.prompt || b.asset_name || '', b.station_prompt_override)
        : (b.image_prompt || b.prompt || b.asset_name || '');
      // 场景资产必须是纯空镜：无论前端传来什么，都强制注入无人物约束（2026-12-08）。
      if (String(b.asset_type || '') === '场景' && !/无人物|空镜|无需人物/.test(rawPrompt)) {
        rawPrompt = rawPrompt.replace(/[。.]?$/, '') + '，纯空镜环境画面，画面内不出现任何人物、人影、人物剪影或手部特写，只表现空间结构与陈设';
      }`;
if (!api.includes('纯空镜环境画面，画面内不出现任何人物')) {
  if (api.includes(anchor)) { api = api.replace(anchor, newBlock); console.log('PATCH backend scene guard OK'); }
  else console.log('PATCH backend scene guard SKIP (anchor not found)');
} else console.log('PATCH backend scene guard SKIP (already)');

// sceneEnvironmentPrompt 的兜底也强化：即使 envLines 里混进人物动作句，也强制无人物
const oldTail = 'return `${body}，中式古装剧场景，写实电影感，无人物，环境空镜`;';
const newTail = 'return `${body}，中式古装剧场景，写实电影感，纯空镜环境画面，画面内不出现任何人物、人影、人物剪影或手部特写`;';
const c = api.split(oldTail).length - 1;
if (c) { api = api.split(oldTail).join(newTail); console.log('PATCH sceneEnvironmentPrompt x' + c + ' OK'); }
else console.log('PATCH sceneEnvironmentPrompt SKIP');

fs.writeFileSync(apiPath, api);
console.log('BACKUP', backupDir);
