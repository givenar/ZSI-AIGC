// 人物主体：把补全后的五官+服饰+禁止撞脸同步进 description，让描述面板可见且生图真正用上
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const p = path.join(APP, 'src/routes/naApi.js');
let s = fs.readFileSync(p, 'utf8');

const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const bak = '/opt/northaigc/backups/desc-face-' + ts;
fs.mkdirSync(bak, { recursive: true });
fs.copyFileSync(p, path.join(bak, 'naApi.js'));
console.log('BACKUP', bak);

const OLD = "        a.image_prompt = result;\n      }\n      const nameToId = new Map();";
const NEW = "        a.image_prompt = result;\n" +
  "        // 描述面板（description）也要有五官/服饰/禁止撞脸；且前端生图 description 优先，\n" +
  "        // 同步后补全的五官才真正喂给模型（2026-12-08 反馈）。\n" +
  "        if (result) {\n" +
  "          const action = String(a.description || '').trim();\n" +
  "          if (!/^【外貌设定】/.test(action)) {\n" +
  "            const consistency = '【一致性】该角色五官、脸型、眉眼、鼻子、肤色、发型、体态与服饰在本剧全部镜头中固定不变，与其他角色明显区分，禁止撞脸、禁止使用同一张脸。';\n" +
  "            a.description = '【外貌设定】' + result + consistency + (action ? '【剧情动作】' + action : '');\n" +
  "          }\n" +
  "        }\n" +
  "      }\n      const nameToId = new Map();";

const c = s.split(OLD).length - 1;
if (c !== 1) { console.log('ANCHOR_COUNT', c); process.exit(2); }
s = s.replace(OLD, NEW);
fs.writeFileSync(p, s);
console.log('PATCHED');
