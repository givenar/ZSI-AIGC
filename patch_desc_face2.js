// 修正：description 同步对所有人物主体生效（不只补全分支），LLM 本就写出五官的也能同步
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const p = path.join(APP, 'src/routes/naApi.js');
let s = fs.readFileSync(p, 'utf8');

// 删除补全分支内的同步块（改为在循环统一处理）
const OLD_INNER =
  "        // 描述面板（description）也要有五官/服饰/禁止撞脸；且前端生图 description 优先，\n" +
  "        // 同步后补全的五官才真正喂给模型（2026-12-08 反馈）。\n" +
  "        if (result) {\n" +
  "          const action = String(a.description || '').trim();\n" +
  "          if (!/^【外貌设定】/.test(action)) {\n" +
  "            const consistency = '【一致性】该角色五官、脸型、眉眼、鼻子、肤色、发型、体态与服饰在本剧全部镜头中固定不变，与其他角色明显区分，禁止撞脸、禁止使用同一张脸。';\n" +
  "            a.description = '【外貌设定】' + result + consistency + (action ? '【剧情动作】' + action : '');\n" +
  "          }\n" +
  "        }\n";
const c1 = s.split(OLD_INNER).length - 1;
if (c1 !== 1) { console.log('INNER_COUNT', c1); process.exit(2); }
s = s.replace(OLD_INNER, '');

// 在循环收尾（a.image_prompt = result; 之后的 } 前）加统一同步
const OLD_TAIL =
  "        a.image_prompt = result;\n" +
  "      }\n" +
  "      const nameToId = new Map();";
const NEW_TAIL =
  "        a.image_prompt = result;\n" +
  "      }\n" +
  "      // 所有人物主体的 description 都要有完整五官/服饰/禁止撞脸（2026-12-08）：\n" +
  "      // 描述面板展示它，且前端生图 description 优先，不同步则补全的五官喂不进模型。\n" +
  "      for (const a of entries) {\n" +
  "        if (a.type !== '人物' || a.variant_type === 'derivative') continue;\n" +
  "        const look = String(a.image_prompt || '').trim();\n" +
  "        if (!look || !/脸型|眉|鼻|肤色|五官/.test(look)) continue;\n" +
  "        const action = String(a.description || '').trim();\n" +
  "        if (/^【外貌设定】/.test(action)) continue;\n" +
  "        const consistency = '【一致性】该角色五官、脸型、眉眼、鼻子、肤色、发型、体态与服饰在本剧全部镜头中固定不变，与其他角色明显区分，禁止撞脸、禁止使用同一张脸。';\n" +
  "        a.description = '【外貌设定】' + look + consistency + (action ? '【剧情动作】' + action : '');\n" +
  "      }\n" +
  "      const nameToId = new Map();";
const c2 = s.split(OLD_TAIL).length - 1;
if (c2 !== 1) { console.log('TAIL_COUNT', c2); process.exit(2); }
s = s.replace(OLD_TAIL, NEW_TAIL);
fs.writeFileSync(p, s);
console.log('PATCHED');
