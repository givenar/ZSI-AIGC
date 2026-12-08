'use strict';
// 更新线上 storyboard_generate 提示词模板：补上 {{script}} 占位符与强约束。
// 配置密钥从 HANDOFF.md 读取，不硬编码在脚本中。
const fs = require('fs');
const path = require('path');

const BASE = 'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com';
const HANDOFF = path.resolve(__dirname, '..', 'HANDOFF.md');

const NEW_CONTENT = `你是专业影视分镜师。请把下面【剧本】第 {{episode}} 集拆成可直接拍摄的分镜列表，严格只输出 JSON 数组，不要 Markdown、不要解释。

【最高优先级铁律】
- 只能使用下方剧本中出现的人物、场景、道具和台词，禁止编造、改写、补充剧本没有的内容。
- 台词必须逐字保留到 dialogue 字段，一字不改（含标点）。
- description 必须写清人物位置、动作、表情、环境与光线，不能为空。
- 每个场景至少 3 个镜头；整集基础区间 8–20 个镜头，长剧本可继续增加。
- 一个镜头只表达一个动作或一句台词，禁止把连续内容打包到同一个镜头。

拆分规则：
1. 人物、场景、道具使用剧本原文名称；characters / props 只填本镜头画面内出镜、参与动作的对象，没有则给空数组。
2. shot_type 写景别（远景/全景/中景/近景/特写）。
3. duration 估算：中文台词约 4 字/秒；英文台词约 2.5～3 词/秒；无台词镜头固定 2–3 秒。

每个元素字段：shot_number、scene_name、characters、props、shot_type、description、dialogue、duration。
dialogue 没有台词时写空字符串。

【剧本 · 第 {{episode}} 集】
{{script}}
`;

function readConfigKey() {
  const md = fs.readFileSync(HANDOFF, 'utf8');
  const line = md.split(String.fromCharCode(10)).find(l => l.indexOf('x-config-key') >= 0);
  if (!line) throw new Error('HANDOFF.md 中未找到 x-config-key');
  const marker = 'x-config-key:';
  const idx = line.indexOf(marker);
  if (idx < 0) throw new Error('x-config-key 行格式异常');
  const key = (line.slice(idx + marker.length).match(/[0-9a-f]{32,}/i) || [])[0];
  if (!key) throw new Error('无法解析 x-config-key');
  return key;
}

async function main() {
  const headers = {
    'x-config-key': readConfigKey(),
    'Content-Type': 'application/json',
  };

  const listRes = await fetch(BASE + '/config/admin/prompts', { headers });
  if (!listRes.ok) throw new Error('读取模板列表失败: HTTP ' + listRes.status);
  const list = await listRes.json();
  const cur = (list.items || []).find(it => it.code === 'storyboard_generate');
  if (!cur) throw new Error('云端未找到 storyboard_generate 模板');
  console.log('当前模板:', JSON.stringify({
    id: cur.id, category: cur.category, name: cur.name,
    contentLen: String(cur.content || '').length,
  }));

  const payload = {
    id: cur.id,
    code: 'storyboard_generate',
    category: cur.category || 'storyboard',
    name: cur.name || '分镜生成',
    content: NEW_CONTENT,
    variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
    enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
    sort_order: Number(cur.sort_order) || 0,
    updated_by: 'handoff-fix-2026-12-04',
  };

  const saveRes = await fetch(BASE + '/config/admin/prompt', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  const saved = await saveRes.json();
  if (!saveRes.ok || saved.ok === false) throw new Error('保存失败: ' + JSON.stringify(saved));
  console.log('保存成功:', JSON.stringify(saved));

  // 云端 public 有 30 秒缓存，校验可能略滞后；以最终 /config/public 为准。
  const pub = await (await fetch(BASE + '/config/public')).json();
  const actual = (pub.prompts || {}).storyboard_generate || '';
  console.log('即时校验: 含 {{script}} =', actual.indexOf('{{script}}') >= 0,
    '| 含剧本段落 =', actual.indexOf('【剧本') >= 0);
}

main().catch(e => { console.error('ERROR', e.message); process.exit(1); });
