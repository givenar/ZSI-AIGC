'use strict';
// 更新线上 storyboard_generate 模板：覆盖每一条 ▲ 叙述段与每句台词、时长按引号内台词折算。
const fs = require('fs');
const path = require('path');
const BASE = 'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com';
const HANDOFF = path.resolve(__dirname, '..', 'HANDOFF.md');

function readConfigKey() {
  const md = fs.readFileSync(HANDOFF, 'utf8');
  const line = md.split('\n').find((l) => l.indexOf('x-config-key') >= 0);
  return line.split('`').find((p) => p.indexOf('x-config-key:') === 0).split('x-config-key:')[1].trim();
}

function replaceOnce(text, from, to, label) {
  if (text.indexOf(from) < 0) throw new Error('替换锚点未找到: ' + label);
  return text.replace(from, to);
}

(async () => {
  const headers = { 'x-config-key': readConfigKey(), 'Content-Type': 'application/json' };
  const list = await (await fetch(BASE + '/config/admin/prompts', { headers })).json();
  const item = (list.items || []).find((it) => it.code === 'storyboard_generate');
  if (!item) throw new Error('模板不存在: storyboard_generate');
  let content = String(item.content || '');

  content = replaceOnce(
    content,
    '- description 只写客观可见内容：人物位置、动作、表情、环境；剧本没有写明的光线、天气、表情、特效、主观氛围感形容词一律不得捏造，不能为空。',
    '- description 只写客观可见内容，并且必须直接取自剧本叙述：人物位置、服装与道具、动作、神态、环境与光线。禁止把一整段 ▲ 叙述压缩成一句笼统概括；剧本没有写明的光线、天气、表情、特效、主观氛围感形容词一律不得捏造，不能为空。',
    'description-detail'
  );

  content = replaceOnce(
    content,
    '- 同一场景下的镜头组合，整体时长尽量规划为 15s；不是单镜头强制 15s。\n- 单镜头时长上限固定 15s。',
    '- 覆盖度优先：剧本里每一条 ▲ 叙述段至少拆出 1 个镜头，每一句对白单独 1 个镜头；连续多个动作或信息变化必须拆成多个镜头，禁止把整段剧本压缩成一两句描述。\n- 镜头数量按剧本信息密度决定，不设硬上限，但禁止凭空增加剧本没有的空镜凑数。\n- 单镜头时长 2–6 秒，长台词最多 8 秒；一句话 13 秒这类时长是不合理的，必须按台词字数重算。\n- 同一场景下的镜头组合，整体时长尽量规划为 15s；不是单镜头强制 15s。',
    'coverage-and-cap'
  );

  content = replaceOnce(
    content,
    '拆分规则：\n1. 人物、场景、道具使用资产表原文名称；',
    '拆分规则：\n0. 先逐条列出本集所有 ▲ 叙述段和所有对白行，确保每一条都有对应镜头，再开始写画面描述；禁止跳过或合并。\n1. 人物、场景、道具使用资产表原文名称；',
    'coverage-checklist'
  );

  content = replaceOnce(
    content,
    '3. 时长逻辑：以场景为单位，一组镜头合计尽量贴近 15s；\n   中文台词约 4 字/秒，英文台词约 2.5～3 词/秒，计算后取整数；\n   连贯动作镜头按动作节奏核算时长；\n   单个镜头最长不超过 15s。',
    '3. 时长逻辑：只按引号内真正说出来的台词计算（中文约 4 字/秒，英文约 2.5～3 词/秒），角色名、声线、情绪括号内容一律不计入；动作只做少量补偿。结果取整数：有台词镜头 2–6 秒，长台词最多 8 秒；无台词镜头 2–5 秒。禁止出现一句话 13 秒这种不合理时长；服务端还会按同一规则重新核算。',
    'duration-rule'
  );

  const payload = {
    id: item.id,
    code: item.code,
    category: item.category,
    name: item.name,
    content,
    variables: typeof item.variables === 'string' ? item.variables : JSON.stringify(item.variables || []),
    enabled: item.enabled === 0 || item.enabled === '0' ? 0 : 1,
    sort_order: Number(item.sort_order) || 0,
    updated_by: 'storyboard-duration-fix-2026-12-04',
  };
  const r = await fetch(BASE + '/config/admin/prompt', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error('保存失败: ' + JSON.stringify(d));
  console.log('STORYBOARD_TEMPLATE_UPDATED', 'len=' + content.length);
})().catch((e) => {
  console.error('FAILED', e.message);
  process.exitCode = 1;
});
