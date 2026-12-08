'use strict';
// 修复「模型未返回有效分镜」：线上 storyboard_generate 模板要求「没有提供资产表 / 剧本出现
// 资产表外实体 → 停止生成，不输出 JSON」，而生成链路此前只传剧本。现后端已随提示词注入本集
// 资产表，但剧本里必然存在未登记实体（低次数资产已被过滤），若模型严格执行「停止生成」仍会
// 全部拒答。本脚本基于线上原文做精准替换，只改这几句致命指令，不删模板、id 不变。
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
  const cur = (list.items || []).find(it => it.code === 'storyboard_generate');
  if (!cur) throw new Error('模板不存在: storyboard_generate');
  let content = String(cur.content || '');

  content = replaceOnce(content,
    '【前置校验步骤，优先执行】\n转换前读取本次提供的人物资产表、场景资产表、道具资产表。\n- 剧本出现资产表里不存在的人物、场景、道具：停止生成，不输出 JSON。\n- 没有提供资产表：停止生成，不输出 JSON。\n- 分镜里的 scene_name、characters、props 只能原样使用资产表内登记名称，不允许别名改写、自创名称。',
    '【前置校验步骤，优先执行】\n转换前先读取本次提供的人物资产表、场景资产表、道具资产表。\n- 分镜里的 scene_name、characters、props 优先原样使用资产表内登记名称，不允许别名改写、自创名称。\n- 剧本出现但资产表未登记的人物、场景、道具：不要写进 scene_name / characters / props，但必须继续生成分镜，不得因此停止。\n- 没有提供资产表时：仍按剧本正常生成，这三个字段使用剧本原文名称，不得停止生成。',
    'precheck-stop');

  content = replaceOnce(content,
    '5. 如果剧本信息缺失，无法确认场景/人物，则停止生成，不输出 JSON，不自行补全。',
    '5. 如果剧本信息缺失，无法确认场景/人物，按剧本原文如实填写画面描述，不得停止生成；无论任何情况都必须输出 JSON 数组。',
    'missing-info-stop');

  const payload = {
    id: cur.id, code: cur.code, category: cur.category, name: cur.name, content,
    variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
    enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
    sort_order: Number(cur.sort_order) || 0,
    updated_by: 'fix-storyboard-no-asset-stop-2026-12-04',
  };
  const r = await fetch(BASE + '/config/admin/prompt', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error('保存失败: ' + JSON.stringify(d));
  console.log('SAVED storyboard_generate len=' + content.length);

  const pub = await (await fetch(BASE + '/config/public')).json();
  const t = String((pub.prompts || {}).storyboard_generate || '');
  console.log('CHECK stop-指令已移除:', t.indexOf('停止生成，不输出 JSON') < 0);
  console.log('CHECK 资产表注入占位兼容:', t.includes('{{assets}}'));
}

main().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
