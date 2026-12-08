'use strict';
// 云端分镜模板升级为「专业分镜 + 导演思维」版：五大模块、1–3s 单镜、块≤15s、逐条覆盖与自检。
// 只改 content，保留模板 id/code/name/category/variables/enabled/sort_order。
const fs = require('fs');
const path = require('path');
const BASE = 'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com';
const HANDOFF = path.resolve(__dirname, '..', 'HANDOFF.md');

function readConfigKey() {
  const md = fs.readFileSync(HANDOFF, 'utf8');
  const line = md.split('\n').find((l) => l.indexOf('x-config-key') >= 0);
  return line.split('`').find((p) => p.indexOf('x-config-key:') === 0).split('x-config-key:')[1].trim();
}

const STORYBOARD_GENERATE = `你是影视分镜导演，不是剧本摘要员。请把【剧本】第 {{episode}} 集翻译成可拍摄、可剪辑、有节奏、有情绪的镜头序列。严格只输出 JSON 数组，不要 Markdown、不要解释。

【资产表使用】转换前先读取人物/场景/道具资产表。scene_name、characters、props 优先使用资产表登记原名；剧本出现但资产表没有的实体不要写进这三个字段，但 description 仍按剧本原文正常写，不得停止生成。没有资产表时按剧本原文填写，仍必须输出 JSON 数组。

【先设计，再拆镜】每个场景先内部确定核心情绪、情绪曲线（铺垫→升级→爆点→收尾）、视觉焦点及其转移时刻，再用镜头服务曲线，不平均分配镜头。

【覆盖铁律】
- 按剧本顺序逐条覆盖：每一条 ▲ 动作行、每一句对白都要落到某个镜头，不能省略、合并丢失或跳过。
- 一句台词一个镜头，多句不得塞进同一个 dialogue；两条 ▲ 不得合并到同一镜头；长台词按「说话者→听者反应→说话者」拆镜，每段仍逐字取自原文。
- 镜头数量由内容量决定，不设上限；10~15 条动作台词的场景通常 15~30 镜。

【每个镜头五大模块，字段必须齐全】
1 基础信息：scene_location（场景/地点，如「青云宗·祭天台 / 室外」）、time_of_day（日/夜+时段，如「白日·清晨」）。
2 画面内容：description（可见人物、动作、道具、环境，3~5 句）、performance（表情与肢体：眼神、面部肌肉、手部、站姿、重心变化）、composition（主体左/中/右或三分线、前景中景背景、留白、虚化）。
3 镜头语言：shot_type（大远景/远景/全景/中景/中近景/近景/特写/大特写）、camera_angle（平视/俯视/仰视/斜角/过肩/POV）、camera_movement（固定/推/拉/摇/移/跟/升/降/环绕/手持/甩镜/急推），运镜要有动机，固定镜头≤40%，相邻镜头景别不重复。
4 声音：sound（环境音+动作音）、narration（无则写「无」）、dialogue（台词原文整行，含说话人、语气、情绪；无则写「无」）。
5 时间：duration（见下）、rhythm（快切/常速/长镜头/静默留白/加速累积/骤停/余波留白）。

【导演思维】开场用大远景/远景建立空间，再全景/中景交代关系，逐步推向近景、特写；情绪越强景别越近、镜头越短。必须有建立镜头、反应镜头、插入特写、过肩/对切、主观镜头（按需）。不写「气氛凝重」这类抽象词，改写为可见细节：攥紧的指节、不敢抬头的弟子、微抖的衣角。保持 180 度轴线、动作接戏、视线指向；重要信息前用静默/停顿/特写蓄力；场景最后一镜要有收束感。

【动作戏专项】一招一式拆开：起势→蓄力→出手→冲击接触点→受力反应→余波；每个关键动作至少 3 镜，冲击瞬间 1~1.5s。写清动作方向、速度、力量、接触部位、物体轨迹与落点，以及尘土/碎片/衣袍/人群后退等环境联动。节奏提示必须标明快切/慢动作/骤停/余波留白。

【时长规则，覆盖之前所有要求】
- 单镜 1~3s，可精确到 0.5s（1.5s、2.5s）。插入特写/反应镜头/动作瞬间 1~1.5s，常规叙事 2~3s，不得超过 3s。
- 台词按中文约 4 字/秒：≤12 字放一镜；>12 字拆成多镜（说话者→听者反应→说话者），单镜台词不得超过 3s。
- 视频块是连续镜号的合并，总时长不超过 15s，按剧情节拍切块，不从中间切断完整动作或台词。
- 场景总时长 = 各镜头时长之和，输出前核对一致。

【输出字段】shot_number（纯数字序号）、scene_name、characters、props、scene_location、time_of_day、shot_type、camera_angle、camera_movement、composition、description、performance、sound、narration、dialogue、duration、rhythm。
剧本对白行形如「角色名（声线，情感）："台词"」时，dialogue 必须逐字照抄整行原文，一字不改；没有台词写「无」。

【生成后自检，不通过就重写】▲ 与台词无遗漏；每镜字段齐全；单镜 1~3s、块≤15s；相邻景别不重复；固定镜头≤40%；每镜有声音；动作戏拆到一招一式；有反应镜头和插入特写；场景总时长与各镜之和一致。`;

const BLOCK_SPEC = `【分镜块语法】一个分镜块 = 一次视频生成 = 4~15 秒，块时长等于块内各镜头时长之和。块内镜头共享场景、站位、人物、道具。
块头：
【分镜块N】
场景：<资产表场景名> - <内/外> - <日/夜>
站位：<谁在哪、朝哪、与谁的距离>
人物：<资产表人物名，逗号分隔>
道具：<资产表道具名，逗号分隔，没有写"无">
时长：<N>s

每个镜头必须写全：
【镜号NN】
场景/地点：<如 青云宗·祭天台 / 室外>
时间：<白日·清晨>
景别：<大远景/远景/全景/中景/中近景/近景/特写/大特写>
镜头角度：<平视/俯视/仰视/斜角/过肩/POV>
镜头运动：<固定/推/拉/摇/移/跟/升/降/环绕/手持/甩镜/急推，写动机>
构图：<主体位置、前景中景背景、留白、虚化>
画面描述：<可见人物、动作、道具、环境，3~5 句>
人物表情与肢体：<眼神、面部、手部、站姿、重心>
声音：<环境音+动作音>
旁白：<无则写"无">
台词：<原文整行，含说话人、语气、情绪；无则写"无">
时长：<1~3s，0.5 秒精度>
节奏提示：<快切/常速/长镜头/静默留白/加速累积/骤停/余波留白>

【硬约束】按剧本顺序逐条覆盖每条 ▲ 和每句对白，不得省略或合并；一句台词一个镜头；动作戏按起势→蓄力→出手→冲击→反应→余波拆开，关键动作至少 3 镜；单镜 1~3s 不得超过 3s，插入特写/反应 1~1.5s；块≤15s；相邻景别不重复；固定镜头≤40%；每镜有声音；总时长等于各镜头之和。生成后逐项自检，不合格重写。`;

const UPDATES = [
  { code: 'storyboard_generate', content: STORYBOARD_GENERATE },
  { code: 'storyboard_block_spec', content: BLOCK_SPEC },
];

(async () => {
  const headers = { 'x-config-key': readConfigKey(), 'Content-Type': 'application/json' };
  const list = await (await fetch(BASE + '/config/admin/prompts', { headers })).json();
  for (const update of UPDATES) {
    const item = (list.items || []).find((it) => it.code === update.code);
    if (!item) throw new Error('模板不存在: ' + update.code);
    const payload = {
      id: item.id,
      code: item.code,
      category: item.category,
      name: item.name,
      content: update.content,
      variables: typeof item.variables === 'string' ? item.variables : JSON.stringify(item.variables || []),
      enabled: item.enabled === 0 || item.enabled === '0' ? 0 : 1,
      sort_order: Number(item.sort_order) || 0,
      updated_by: 'storyboard-director-2026-12-04',
    };
    const r = await fetch(BASE + '/config/admin/prompt', { method: 'POST', headers, body: JSON.stringify(payload) });
    const d = await r.json();
    if (!r.ok || d.ok === false) throw new Error(update.code + ' 保存失败: ' + JSON.stringify(d));
    console.log('TEMPLATE_UPDATED', update.code, 'len=' + update.content.length);
  }
})().catch((e) => {
  console.error('FAILED', e.message);
  process.exitCode = 1;
});
