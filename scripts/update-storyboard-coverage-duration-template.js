'use strict';
// 同步云端分镜模板：逐条覆盖 ▲ 与对白、画面描述具体、单镜 4–15s、总时长自检。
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

const STORYBOARD_GENERATE = `你是专业影视分镜师。请把下面【剧本】第 {{episode}} 集拆成可直接拍摄的分镜列表，严格只输出 JSON 数组，不要 Markdown、不要解释。

【资产表使用】
转换前先读取本次提供的人物资产表、场景资产表、道具资产表。
- scene_name、characters、props 优先原样使用资产表登记名称，不允许别名改写或自创名称。
- 剧本出现但资产表未登记的实体：不要写进 characters、props、scene_name 三个字段；description 仍按剧本原文正常书写，不得停止生成。
- 没有提供资产表时：仍按剧本正常生成，三个字段使用剧本原文名称，不得停止生成。

【覆盖度铁律】
- 按剧本行文顺序逐条覆盖：每一条 ▲ 动作叙述段、每一句对白都必须落到某个镜头里，不能省略、合并丢失或跳过。
- 每一句对白单独一个镜头，禁止把多句台词合并进同一个 dialogue；每一条 ▲ 叙述段至少有一个镜头，禁止把两条 ▲ 合并到同一镜头（可与其后紧接的一句对白同镜）。
- 先逐条列出本集所有 ▲ 叙述段和所有对白行，确认每一条都有对应镜头，再开始写画面描述。
- 一个场景拆多少镜头由剧本内容量决定，不固定条数；连续多个动作、多个信息点必须拆成多个镜头。
- 禁止新增剧本没有的空镜、动作或台词来凑数；镜头顺序严格跟随剧本顺序。

【画面描述要求】description 至少包含：
- 人物的站位、朝向、动作过程、表情和眼神；
- 道具、环境细节，以及光线和氛围；
- 景别和运镜（推、拉、摇、移、固定等）。
shot_type 写景别（远景/全景/中景/近景/特写）。剧本没写的内容不要编造，不要把整段叙述压缩成一句笼统概括。

【台词/音效】保留原剧本完整台词，注明说话人、语气和情绪。剧本对白行形如「角色名（声线，情感）："台词"」时，dialogue 必须逐字照抄整行原文（含角色名、括号里的声线与情感、冒号、引号与标点），一字不改、不拆分、不改写；没有台词时写空字符串。说话人、语气、情绪已包含在该整行里，禁止拆成独立字段。VO、OS 旁白同样放入对应镜头的 dialogue。

【时长规则】单个镜头 duration 必须是 4–15 秒的数字，禁止 2s、3s 这类过短镜头：
- 动作或台词少的镜头取 4–6s；
- 有台词或动作复杂的镜头取 7–10s；
- 多人调度或情绪铺垫的镜头最长可到 15s；
- 内容超过 15s 就拆成两个镜头；不足 4s 就与相邻镜头合并或补充细节让它达到 4s。
时长按引号内真正说出来的台词计算（中文约 4 字/秒，英文约 2.5～3 词/秒），角色名、声线、情绪括号内容不计入；动作只做少量补偿。

【输出字段】shot_number（纯数字序号）、scene_name、characters、props、shot_type、description、dialogue、duration（纯数字）。
展示格式由前端统一渲染为「【镜号01】景别：远景 ｜ 时长：5s」，不要在 JSON 里写死这个标题。

【生成后自检】逐条确认：每个镜头 duration 都在 4–15s；本集所有 ▲ 行和每句台词都已覆盖；总时长等于各镜头时长之和。不满足就修正后再输出。无论任何情况都必须输出 JSON 数组。`;

const BLOCK_SPEC = `【分镜块语法】
一个分镜块 = 一次视频生成 = 4~15 秒。块内镜头共享场景、站位、人物、道具。块时长等于块内各镜头时长之和。

块头：
【分镜块N】
场景：<原样使用资产表里的场景名> - <内/外> - <日/夜>
站位：<谁在哪、朝哪、与谁的距离，只写静态布局>
人物：<资产表里的人物名，逗号分隔>
道具：<资产表里的道具名，逗号分隔，没有写"无">
时长：<N>s

每个镜号：
镜头N｜<景别>｜<运镜>｜<秒数>s｜<画面内容>
台词：<角色名（音色，情绪，语气）："台词"；没有写"（无）">

【硬约束】
- 按剧本顺序逐条覆盖：每一条 ▲ 动作叙述段、每一句对白都要落到某个镜头，不能省略、合并丢失或跳过；每一句对白单独一个镜头，禁止把多句台词合并进同一个 dialogue；两条 ▲ 不得合并到同一镜头。一个场景拆多少镜头由内容量决定，不固定条数。
- 画面描述必须具体：人物站位、朝向、动作过程、表情和眼神；道具、环境细节、光线和氛围；景别和运镜（推、拉、摇、移、固定）。
- 台词保留剧本原话整行（含说话人、语气、情绪），禁止拆成独立字段；VO/OS 同样照抄。
- 单个镜头 4~15 秒，禁止 2s/3s：动作或台词少 4~6s，有台词或动作复杂 7~10s，多人调度或情绪铺垫最长 15s；超过 15s 拆镜，不足 4s 合并或补细节。
- 块时长 4~15 秒，镜号秒数之和必须等于块时长；单镜台词可见字数 ÷ 镜秒数 ≤ 6 字/秒，超出拆镜。
- 人物、场景、道具只能用资产表里的名字原字，不许用代词或自创名称。
- 一个块只发生一件事，不换场景。生成后自检：每个镜头 4~15s，总时长等于各镜头之和。`;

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
      updated_by: 'storyboard-coverage-duration-2026-12-04',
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
