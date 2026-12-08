'use strict';
// 新增「站位图生成逻辑」提示词模板（code=station_generation_logic）。
// 背景：用户希望在管理后台提示词模板板块能直接修改站位图的生成逻辑框架。
// 现有 asset_image_station 只管「画质/风格约束」，本模板负责「如何把剧本站位描述
// + 参考图编译成一张站位图」的逻辑，两者叠加使用，原模板保留不动。
//
// 重要输入契约：后端 stationPromptWithTemplate 只提供纯文本 prompt（集号+场景标题+
// 出场人物+剧本画面描述）与参考图文件，没有 {{变量}} 替换。因此本模板必须是纯规则，
// 不得出现「若未提供 XX 字段就停止生成」这类前置拒答指令（前车之鉴：分镜全线罢工）。
const fs = require('fs');
const path = require('path');
const BASE = 'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com';
const HANDOFF = path.resolve(__dirname, '..', 'HANDOFF.md');
const CODE = 'station_generation_logic';

function readConfigKey() {
  const md = fs.readFileSync(HANDOFF, 'utf8');
  const line = md.split(String.fromCharCode(10)).find(l => l.indexOf('x-config-key') >= 0);
  return line.split('`').find(p => p.indexOf('x-config-key:') === 0).split('x-config-key:')[1].trim();
}

const CONTENT = `你在生成「影视分镜站位图」：一张能直接指导现场调度与镜头布局的单张电影剧照，不是平面示意图。

【一、你会收到什么】
1. 一段文字描述：通常形如「第N集 场景标题，出场人物：甲、乙、丙。<剧本里的动作/位置/氛围描写>」；若用户在生图设置里改写过画面描述，以改写过的内容为准。
2. 一组参考图，按下列分工使用（参考图的具体身份以画面内容为准）：
   - 场景参考图：锁定环境空间、建筑结构、地面透视、陈设、光源方向与整体色调。
   - 人物参考图：只锁定对应角色的脸型五官、发型、年龄感、体型与服装造型。
   - 道具参考图：只锁定道具的外形、尺寸、材质、颜色与磨损标识。
3. 一段画质与风格约束（另一条模板提供），与本逻辑叠加生效。

【二、站位如何编译成画面】
1. 主次分明：文字中排在首位或承担动作的人物是视觉重心，必须完整清晰、位于画面主体位置；其余人物按描述的人数与相对关系安排在合理位置，不得凭空增加或减少人物。
2. 空间关系落地：把文字里的「左/右、前/后、远/近、朝向、间距、围坐、并肩、对峙」等关系，翻译成同一透视体系下的真实站位；人物远近比例符合镜头透视，双脚落地并有与光源一致的投影。
3. 动作可见：人物姿态、手势、视线方向要服务于剧本此刻的动作与情绪，不照搬参考图原有姿势；同时出现的人物之间要有符合剧情的互动关系（对视、递物、搀扶、背对等）。
4. 环境一致：所有人物与道具处在同一场景、同一光源、同一焦平面；建筑线条与地面透视统一，不出现漂浮、踩空、身体融合或尺度错乱。
5. 道具交互：文字点名的道具必须出现在画面中，并与其使用者形成可信的接触与比例；未点名的道具不要添加。

【三、参考图使用纪律】
- 场景参考图决定「在哪里、什么光线色调」，人物参考图只决定「谁长什么样」，道具参考图只决定「物件长什么样」；三者不可串用。
- 参考图只提供身份与外观，站位、朝向、动作一律服从本次文字描述。
- 若某类参考图没有提供，就按文字描述合理呈现，不要因此停止生成或拒绝输出。

【四、输出约束】
- 只输出最终成图本身，不要输出任何解释、清单、JSON 或标注。
- 画面中不要出现角色名、机位图标、箭头、网格、文字、字幕、水印或 UI 元素。
- 保持单张完整构图，不输出拼贴、分格或多宫格。`;

async function main() {
  const headers = { 'x-config-key': readConfigKey(), 'Content-Type': 'application/json' };
  const list = await (await fetch(BASE + '/config/admin/prompts', { headers })).json();
  const items = list.items || [];
  const existing = items.find(it => it.code === CODE);
  const payload = {
    id: existing ? existing.id : ('cfg_' + CODE),
    code: CODE,
    category: 'asset_image',
    name: '站位图·生成逻辑框架',
    content: CONTENT,
    variables: '[]',
    enabled: 1,
    sort_order: existing ? Number(existing.sort_order) || 0 : 9,
    updated_by: 'add-station-generation-logic-2026-12-04',
  };
  const r = await fetch(BASE + '/config/admin/prompt', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  const d = await r.json();
  console.log('SAVE_STATUS', r.status, JSON.stringify(d).slice(0, 300));
  if (!r.ok && !d.ok) throw new Error('保存失败');

  // 校验：/config/public 必须能拿到新模板（服务端从此读取）
  const pub = await (await fetch(BASE + '/config/public')).json();
  const t = String((pub.prompts || {})[CODE] || '');
  console.log('PUBLIC_HAS_TEMPLATE', !!t, 'LEN', t.length);
  console.log('HAS_INPUT_CONTRACT', t.includes('你会收到什么'));
  console.log('HAS_NO_REFUSE', !/停止生成|拒绝输出/.test(t.replace(/不要因此停止生成或拒绝输出/g, '')));
  if (!t) throw new Error('云端 public 配置未下发新模板');
}

main().catch(e => { console.error('ERR', e.message); process.exitCode = 1; });
