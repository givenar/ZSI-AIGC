'use strict';
// 1) storyboard_generate：台词改为逐字照抄剧本对白整行（含说话人/声线/情感），不拆 speaker/voice/emotion。
// 2) 恢复被误删的 code=code「场景提取」模板（按截图可见片段 + 同族模板结构重建）。
// 说明：原模板正文（2175 字）在会话记录/截图中只保留开头片段，本脚本重建的是语义等价版本，非逐字原文。
const fs = require('fs');
const path = require('path');
const BASE = 'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com';
const HANDOFF = path.resolve(__dirname, '..', 'HANDOFF.md');

function readConfigKey() {
  const md = fs.readFileSync(HANDOFF, 'utf8');
  const line = md.split(String.fromCharCode(10)).find(l => l.indexOf('x-config-key') >= 0);
  return line.split('`').find(p => p.indexOf('x-config-key:') === 0).split('x-config-key:')[1].trim();
}
function replaceOnce(text, from, to, label) {
  if (text.indexOf(from) < 0) throw new Error('替换锚点未找到: ' + label);
  return text.replace(from, to);
}

// 重建的「场景提取」模板：保留截图可见的开头原文，其余按 co（道具提取）同族结构补齐。
const SCENE_EXTRACT = `你是欧美市场影视剧制片统筹，本次任务：只提取【场景资产】。
目标资产定义：画面中显示、需要提前准备、镜头里外观结构保持一致的空间场景。

【过滤规则：对白/台词不作为资产名称来源，优先级最高】
提取前先在心里把所有对白整段划掉，对白、台词、VO、OS 里面提到的地点名称，**不拿来作为场景 name**；但如果叙述文字里明确描写了画面环境，该场景正常提取资产。对白里的地点名称不计入有效出镜、不计次数，不能只靠台词生成场景条目。

以下位置出现的地点名称，不能直接拿来作为 name：
- 中文引号「"…"」「『…』」和英文引号 "…" 里的文字；
- "台词："、"对白："、"画外音："、"旁白："、"VO："、"OS：" 后面的内容；
- 形如 "角色名（情绪/语气）：内容" 或 "角色名：内容" 的对白行；
- 歌词、唱词、字幕、短信、信件、手机屏幕上显示的文字内容。

唯一例外：某个场景同时满足两条才可以提取：
1. 在叙述段里真实出现在画面中，存在角色活动或镜头展示；
2. 台词只是顺带提到这个已经在画面里出现过的场景。
是否达标、次数统计全部以叙述段为准；台词里的名称提及不算有效证据，不算出镜次数。

【场景准入总规则】
1. 场景资产必须同时满足以下条件才允许生成条目：
   a. 在剧本叙述段中有效出镜次数 ≥3，镜头画面出现 3 次及以上的场景提取；不足 3 次直接过滤；
   b. 需要提前准备、搭建、选景或布置；
   c. 在镜头中空间结构、外观保持一致。
2. 有效出镜计数定义：
一次有效计数 = 一段叙述画面文字，明确写该场景在画面中出现，并且满足下面任一：
1. 角色在该空间内活动（走、坐、站、交谈、操作等）；
2. 镜头给到该空间、全景/远景明确展示它外观。
只在台词里一闪而过、没有画面描写、剧本只是顺带提一句，不计入有效次数。
3. 如果同一场景在不同场次外观明显不同（白天/夜晚、完好/破损、装修前后），视为两条独立场景资产，分开计数，image_prompt 标注变体。

【场景资产过滤规则】
以下场景即便满足次数要求也不建立条目：
- 纯抽象地点、台词里虚构的地名、没有画面描写的背景提及；
- 角色口中的"某地""那边"等指代，没有明确画面；
- 转场过渡的一闪而过空间，没有角色活动也没有镜头指向；
- 仅作为时间/天气描述的场所名词。

场景提取保留项：
- 主要剧情发生地，反复出现、角色在其中活动；
- 需要统一空间布置、陈设、光线基调的关键场景；
- 带有专属特征、绑定剧情的场景。

【JSON 结构】
严格只输出 JSON 数组，每个元素字段：
- type：固定为 "场景"；
- name：剧本叙述原文里的地点原字，一字不改；
- description：该场景在剧本中的空间 / 环境 / 陈设描述；
- image_prompt：空间外观描述，只写可渲染的画面元素，禁止风格词、高清、氛围感这类不可渲染描述；
- episodes：固定写 ["第N集"]，自动去重、顺序排列。

示例：
[
  {"type":"场景","name":"青云宗·祭天台","description":"...","image_prompt":"...","episodes":["第1集"]}
]

【提取规则】
1. name 必须取自剧本叙述画面文字，一字不改、不补全、不加书名号，后续分镜依靠这个名字匹配参考图；禁止直接使用台词里的地点作为 name。
2. description / image_prompt 只依据叙述段画面描写，不编造剧本不存在的陈设。
3. episodes 只填写该场景有效出镜对应的集号，格式固定 ["第1集","第3集"]，自动去重、顺序排列；台词提及所在集不算，单集多次出镜集号只写一次。
4. 不确定是否达标时保守判定：宁可少提，不强行生成临时背景场景。

【硬性禁止】
- 禁止编造剧本不存在的外观特征；剧本没有写明的内容不要自行添加。
- 禁止输出任何解释、说明、markdown、表格、多余文字，只输出合法 JSON。
- 没有符合条件场景时，输出空数组 []，不能省略。
- JSON 字符串转义正确，无尾随逗号、无注释。`;

async function main() {
  const headers = { 'x-config-key': readConfigKey(), 'Content-Type': 'application/json' };
  const list = await (await fetch(BASE + '/config/admin/prompts', { headers })).json();
  const byCode = new Map((list.items || []).map(it => [it.code, it]));

  const save = async (payload) => {
    const r = await fetch(BASE + '/config/admin/prompt', {
      method: 'POST', headers, body: JSON.stringify(payload),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error('保存失败: ' + JSON.stringify(d));
    console.log('SAVED', payload.code);
  };

  // ---- 1. storyboard_generate ----
  const cur = byCode.get('storyboard_generate');
  if (!cur) throw new Error('模板不存在: storyboard_generate');
  let sb = cur.content;
  sb = replaceOnce(sb,
    '- 剧本对白行形如「角色名（声线，情感）："台词"」时，必须把角色名、声线、情感分别写入 speaker、voice、emotion 字段；dialogue 只保留引号内台词正文，一字不改（含标点）。一句台词拆成一个镜头时，这三个字段随台词一起带到该镜头。',
    '- 剧本对白行形如「角色名（声线，情感）："台词"」时，dialogue 必须逐字照抄整行原文（含角色名、括号里的声线与情感、冒号、引号与标点），一字不改、不拆分、不改写。一句台词拆成一个镜头时，整行对白随台词一起带到该镜头。',
    'sb-dialogue-line');
  sb = replaceOnce(sb,
    '- 无台词、或剧本未标注声线/情感的镜头，speaker / voice / emotion 一律写空字符串，禁止编造。',
    '- 无台词的镜头 dialogue 写空字符串，禁止编造台词。',
    'sb-empty-rule');
  sb = replaceOnce(sb,
    '每个元素字段：shot_number、scene_name、characters、props、shot_type、description、speaker、voice、emotion、dialogue、duration。',
    '每个元素字段：shot_number、scene_name、characters、props、shot_type、description、dialogue、duration。',
    'sb-fields');
  sb = replaceOnce(sb,
    'dialogue 没有台词时写空字符串；speaker / voice / emotion 没有标注时写空字符串。',
    'dialogue 没有台词时写空字符串；有台词时必须逐字照抄剧本对白整行，不拆字段。',
    'sb-fields-empty');
  await save({
    id: cur.id, code: cur.code, category: cur.category, name: cur.name, content: sb,
    variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
    enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
    sort_order: Number(cur.sort_order) || 0,
    updated_by: 'restore-fix-2026-12-04-v3',
  });

  // ---- 2. 恢复 code=code「场景提取」----
  const dirty = byCode.get('code');
  if (dirty) {
    console.log('SKIP restore: code=code 已存在，当前内容长度=' + String(dirty.content || '').length);
  } else {
    await save({
      id: 'cfg_code', code: 'code', category: 'asset', name: '场景提取',
      content: SCENE_EXTRACT, variables: JSON.stringify(['style', 'name', 'episode']),
      enabled: 1, sort_order: 13, updated_by: 'restore-fix-2026-12-04-v3',
    });
  }

  // ---- 3. 校验 ----
  const pub = await (await fetch(BASE + '/config/public')).json();
  const p = pub.prompts || {};
  console.log('VERIFY storyboard no speaker field:', String(p.storyboard_generate || '').indexOf('speaker') < 0);
  console.log('VERIFY storyboard has 照抄整行:', String(p.storyboard_generate || '').indexOf('照抄整行原文') >= 0);
  console.log('VERIFY scene template restored:', String(p.code || '').indexOf('场景资产') >= 0);
}

main().catch(e => { console.error('ERROR', e.message); process.exit(1); });
