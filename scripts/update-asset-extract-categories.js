'use strict';
// 修正线上 asset_extract_system：原文第一行写「只提取人物资产」，与资产提取接口
// （人物/场景/道具三品类）冲突。基于线上原文做精准替换，保留原有三次门槛、台词过滤、
// 性别年龄与 image_prompt 规则，不删除任何模板。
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
  const cur = (list.items || []).find(it => it.code === 'asset_extract_system');
  if (!cur) throw new Error('模板不存在: asset_extract_system');
  let content = String(cur.content || '');

  content = replaceOnce(content,
    '你是欧美市场影视剧制片统筹，本次任务：只提取【人物资产】。',
    '你是欧美市场影视剧制片统筹，本次任务：提取【人物资产】【场景资产】【道具资产】三类。',
    'task-categories');
  content = replaceOnce(content,
    '目标资产定义：必须提前定妆、多个镜头里外貌造型保持一致的出镜人物。',
    '目标资产定义：必须提前准备、多个镜头里保持一致的人物（定妆/服装）、场景（空间结构/陈设）或道具（外观/交互）。',
    'asset-definition');
  content = replaceOnce(content,
    '判断口诀：只提取镜头拍得到、需要提前定妆、多个镜头里造型要长得一样的人物；角色说的话不算，话里提到的人物也不算出镜。',
    '判断口诀：只提取镜头拍得到、需要提前准备、多个镜头里要长得一样的人物/场景/道具；角色说的话不算，话里提到的人物、地点、物件也不算出镜。',
    'summary');
  content = replaceOnce(content,
    '【人物准入总规则】',
    '【场景/道具准入规则】\n'
    + '1. 场景、道具同样必须在剧本叙述段（不含任何对白/台词）中有效出现不少于三次才提取；台词里提到的地点、物件一律不算次数。\n'
    + '2. 场景：叙述写明故事发生在该空间、并有空间结构或环境陈设描写；单纯路过、远景一闪而过不计次数。\n'
    + '3. 道具：叙述写明角色与该道具有交互（拿、握、打开、藏匿等），或镜头给到特写展示外观；只是背景顺带存在不计次数。\n'
    + '4. 不足三次的场景、道具一律不生成条目，宁可少提，不可凑数。\n\n'
    + '【人物准入总规则】',
    'scene-prop-rules');
  content = replaceOnce(content,
    '【硬性禁止】',
    '【image_prompt 写法（场景/道具）】\n'
    + '场景写空间结构、方位、陈设、光线与材质；道具写形状、尺寸、颜色、材质、磨损与标识。只写可渲染的外观，120~180 字，禁止写人物与风格词。\n\n'
    + '【硬性禁止】',
    'scene-prop-image-prompt');
  content = replaceOnce(content,
    '- 没有符合条件人物时，输出空数组 []，不能省略。',
    '- 没有符合条件资产时，输出空数组 []，不能省略。',
    'empty-result');

  const payload = {
    id: cur.id, code: cur.code, category: cur.category, name: cur.name, content,
    variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
    enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
    sort_order: Number(cur.sort_order) || 0,
    updated_by: 'asset-extract-categories-2026-12-04',
  };
  const r = await fetch(BASE + '/config/admin/prompt', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error('保存失败: ' + JSON.stringify(d));
  console.log('SAVED asset_extract_system len=' + content.length);

  const pub = await (await fetch(BASE + '/config/public')).json();
  const check = String((pub.prompts || {}).asset_extract_system || '');
  console.log('PUBLIC_HAS_THREE_CATEGORIES', check.indexOf('提取【人物资产】【场景资产】【道具资产】三类') >= 0);
  console.log('PUBLIC_HAS_SCENE_PROP_RULE', check.indexOf('【场景/道具准入规则】') >= 0);
}
main().catch(e => { console.error('ERR', e.message); process.exitCode = 1; });
