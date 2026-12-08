'use strict';
// 清理线上 storyboard_block_spec 模板的拒答指令，为接入 dreamman 分镜块链路做准备。
// 原文要求「未提供资产表→拒绝执行」「存在未登记资产→停止生成」「角色缺少 voice_tone→停止生成」，
// 而 dreamman 链路的 user prompt 只提供资产名字（无 voice_tone），直接接入会全线拒答。
// 本脚本基于线上原文精准替换这几段，其余内容原样保留，不删模板、id 不变。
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
  const cur = (list.items || []).find(it => it.code === 'storyboard_block_spec');
  if (!cur) throw new Error('模板不存在: storyboard_block_spec');
  let content = String(cur.content || '');

  content = replaceOnce(content,
    '【前置绑定步骤，优先执行】\n转换开始前，完整读取本次提供的人物资产表、场景资产表、道具资产表，记录每个角色对应的基础音色 voice_tone、默认语气风格。\n- 未提供人物资产表 / 场景资产表 / 道具资产表：拒绝执行分镜转换，输出提示【缺少资产表，无法生成】\n- 提供全部资产表，但剧本出现资产表里不存在、无法精准匹配的场景、人物、道具：停止生成，输出提示【存在未登记资产】\n- 资产表存在，但需要出镜的角色缺少 voice_tone：停止生成，输出提示【角色缺少基础音色】\n- 资产名称必须完全一致匹配，不自动匹配简称、别称、俗称，识别不到即判定未登记资产。',
    '【前置绑定步骤，优先执行】\n转换开始前，先读取本次提供的人物资产表、场景资产表、道具资产表，尽量按原名匹配人物、场景、道具。\n- 资产表已随请求提供；即使某个资产表里写「无」，也按剧本原文正常生成，不得因此拒绝执行。\n- 剧本出现资产表里没有精确登记的实体：不要写进块头的场景/人物/道具行，但必须继续生成分镜块，不得停止。\n- 角色缺少 voice_tone（基础音色）时：按剧本台词括号里的音色填写；剧本没写就用「平稳叙述」，不得停止生成。\n- 资产名称优先原样使用；识别到简称/别称时按最接近的登记名使用，不要自造新名。',
    'prebind-stop');

  // 硬约束第 7、8 条把 voice_tone 当强制项且「省略音色直接判定违规」，与上面兜底冲突。
  content = replaceOnce(content,
    '7. 音色、语气规则：角色基础音色固定取自人物资产表，全程不自行修改；资产表自带的默认语气作为兜底基准，再结合剧本括号标注、画面神态动作叠加情绪、语气风格。',
    '7. 音色、语气规则：角色基础音色优先取自人物资产表；资产表没有或剧本括号另有标注时，以剧本标注为准；两者都没有时用「平稳叙述」兜底，不得因此停止生成。',
    'voice-rule-7');
  content = replaceOnce(content,
    '8. 台词强制校验：任何带台词的镜号，角色后方必须带上完整括号（基础音色，情绪，语气风格），省略音色直接判定违规。VO、OS 台词同样遵守该音色规则。',
    '8. 台词格式：任何带台词的镜号，角色后方尽量带上完整括号（基础音色，情绪，语气风格）；剧本只写了部分信息时按第 7 条兜底补全，不得输出固定报错提示、不得停止生成。VO、OS 台词同样适用。',
    'voice-rule-8');
  content = replaceOnce(content,
    '输出格式严格遵守上面分镜块排版，不要额外解释、不要输出分析文字，只输出分镜块或上面约定的固定报错提示。',
    '输出格式严格遵守上面分镜块排版，不要额外解释、不要输出分析文字，只输出分镜块。任何情况下都必须输出分镜块，不得输出固定报错提示。',
    'output-rule');

  const payload = {
    id: cur.id, code: cur.code, category: cur.category, name: cur.name, content,
    variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
    enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
    sort_order: Number(cur.sort_order) || 0,
    updated_by: 'clean-storyboard-block-spec-2026-12-04',
  };
  const r = await fetch(BASE + '/config/admin/prompt', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error('保存失败: ' + JSON.stringify(d));
  console.log('SAVED storyboard_block_spec len=' + content.length);

  const pub = await (await fetch(BASE + '/config/public')).json();
  const t = String((pub.prompts || {}).storyboard_block_spec || '');
  console.log('CHECK 拒答指令已移除:', t.indexOf('拒绝执行') < 0 && t.indexOf('停止生成') < 0);
  console.log('CHECK voice_tone 强制已移除:', t.indexOf('角色缺少基础音色') < 0);
}

main().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
