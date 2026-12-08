'use strict';
// 二次清理 storyboard_block_spec 的 voice_tone 强约束（拆解规则第 5 条残留）。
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
  let content = String(cur.content || '');
  content = replaceOnce(content,
    '   - 括号第一项固定为资产表登记的【基础音色】，不可改写；',
    '   - 括号第一项为【基础音色】：优先用资产表登记值；资产表缺失或剧本另有标注时按第 7 条兜底；',
    'rule5-voice');
  content = replaceOnce(content,
    '   - 如果剧本台词括号内写了音色，和资产表一致保留；不一致时，以资产表基础音色为准，原有备注内容拆分归入情绪、语气风格；',
    '   - 如果剧本台词括号内写了音色，优先保留；与资产表不一致时以剧本标注为准；',
    'rule5-conflict');
  content = replaceOnce(content,
    '   - 只要存在台词，角色后面必须带上完整（基础音色，情绪，语气风格），禁止只写角色名、缺字段；',
    '   - 有台词时角色后面尽量写完整（基础音色，情绪，语气风格）；信息不足时按第 7 条兜底，不得因此停止生成；',
    'rule5-required');
  const payload = {
    id: cur.id, code: cur.code, category: cur.category, name: cur.name, content,
    variables: typeof cur.variables === 'string' ? cur.variables : JSON.stringify(cur.variables || []),
    enabled: cur.enabled === 0 || cur.enabled === '0' ? 0 : 1,
    sort_order: Number(cur.sort_order) || 0,
    updated_by: 'clean-block-spec-rules-2026-12-04',
  };
  const r = await fetch(BASE + '/config/admin/prompt', { method: 'POST', headers, body: JSON.stringify(payload) });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error('保存失败: ' + JSON.stringify(d));
  console.log('SAVED storyboard_block_spec len=' + content.length);
}
main().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
