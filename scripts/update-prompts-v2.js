'use strict';
// 更新线上两条模板：
//  1. storyboard_generate —— 增加 speaker / voice / emotion 字段要求
//  2. asset_extract_system —— JSON 结构对齐代码的扁平数组，并增加 gender / age
// 同时删除 code=code 的脏数据模板。
// 基于线上现有原文做精准替换，保留原有规则。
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

async function main() {
  const headers = { 'x-config-key': readConfigKey(), 'Content-Type': 'application/json' };
  const list = await (await fetch(BASE + '/config/admin/prompts', { headers })).json();
  const byCode = new Map((list.items || []).map(it => [it.code, it]));

  const save = async (code, content) => {
    const cur = byCode.get(code);
    if (!cur) throw new Error('模板不存在: ' + code);
    const payload = {
      id: cur.id, code, category: cur.category, name: cur.name, content,
      variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
      enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
      sort_order: Number(cur.sort_order) || 0,
      updated_by: 'handoff-fix-2026-12-04-v2',
    };
    const r = await fetch(BASE + '/config/admin/prompt', {
      method: 'POST', headers, body: JSON.stringify(payload),
    });
    const d = await r.json();
    if (!r.ok || d.ok === false) throw new Error('保存失败 ' + code + ': ' + JSON.stringify(d));
    console.log('SAVED', code, 'len=' + content.length);
  };

  // ---- 1. storyboard_generate ----
  let sb = byCode.get('storyboard_generate').content;
  sb = replaceOnce(sb,
    '- 台词必须逐字保留到 dialogue 字段，一字不改（含标点）。',
    '- 剧本对白行形如「角色名（声线，情感）："台词"」时，必须把角色名、声线、情感分别写入 speaker、voice、emotion 字段；dialogue 只保留引号内台词正文，一字不改（含标点）。一句台词拆成一个镜头时，这三个字段随台词一起带到该镜头。\n- 无台词、或剧本未标注声线/情感的镜头，speaker / voice / emotion 一律写空字符串，禁止编造。',
    'sb-dialogue-rule');
  sb = replaceOnce(sb,
    '每个元素字段：shot_number、scene_name、characters、props、shot_type、description、dialogue、duration。',
    '每个元素字段：shot_number、scene_name、characters、props、shot_type、description、speaker、voice、emotion、dialogue、duration。',
    'sb-fields');
  sb = replaceOnce(sb,
    'dialogue 没有台词时写空字符串。',
    'dialogue 没有台词时写空字符串；speaker / voice / emotion 没有标注时写空字符串。',
    'sb-empty-rule');
  await save('storyboard_generate', sb);

  // ---- 2. asset_extract_system ----
  let ae = byCode.get('asset_extract_system').content;
  ae = replaceOnce(ae,
    'episodes 只填写该人物有效出镜对应的集号，格式固定 ["E01","E03"]，自动去重、顺序排列；台词提及所在集不算，单集多次出镜集号只写一次。',
    'episodes 只填写该资产有效出镜对应的集号，格式固定 ["第1集","第3集"]，自动去重、顺序排列；台词提及所在集不算，单集多次出镜集号只写一次。',
    'ae-episodes');
  const jsonStart = ae.indexOf('【JSON 结构】');
  const jsonEnd = ae.indexOf('【提取规则】');
  if (jsonStart < 0 || jsonEnd < 0 || jsonEnd <= jsonStart) throw new Error('未找到 JSON 结构段落');
  const newJsonBlock = `【JSON 结构】
严格只输出 JSON 数组，每个元素字段：
- type：固定为 "人物" / "场景" / "道具" 之一；
- name：剧本主名称（别称），一字不改；
- gender：仅人物填写，"男" / "女" / "信息未知"，剧本没写就填"信息未知"，禁止编造；
- age：仅人物填写，只能是 幼年/少年/青年/中年/老年/信息未知，剧本没写就填"信息未知"；
- role：仅人物填写，主角/配角/群像；
- aliases：仅人物填写，其它称呼数组，没有就写 []；
- description：该资产在剧本中的外貌 / 空间 / 道具描述；
- image_prompt：外貌描述（人物按下方写法；场景 / 道具按空间 / 外观写）；
- episodes：固定写 ["第N集"]，自动去重、顺序排列。
场景、道具不需要 gender / age / role / aliases，直接省略。

示例：
[
  {"type":"人物","name":"玄冥","gender":"男","age":"中年","role":"配角","aliases":[],"description":"...","image_prompt":"...","episodes":["第1集"]}
]

`;
  ae = ae.slice(0, jsonStart) + newJsonBlock + ae.slice(jsonEnd);
  await save('asset_extract_system', ae);

  // ---- 3. 删除 code=code 脏数据 ----
  const dirty = byCode.get('code');
  if (dirty && dirty.name === '场景提取') {
    const r = await fetch(BASE + '/config/admin/prompt-delete', {
      method: 'POST', headers, body: JSON.stringify({ id: dirty.id }),
    });
    console.log('DELETED dirty template code=code:', r.status);
  } else {
    console.log('SKIP dirty template (not matched)');
  }

  // ---- 4. 校验 ----
  const pub = await (await fetch(BASE + '/config/public')).json();
  const p = pub.prompts || {};
  console.log('VERIFY storyboard speaker:', String(p.storyboard_generate || '').includes('speaker'));
  console.log('VERIFY asset gender:', String(p.asset_extract_system || '').includes('gender'));
}

main().catch(e => { console.error('ERROR', e.message); process.exit(1); });
