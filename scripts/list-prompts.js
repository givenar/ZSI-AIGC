'use strict';
// 列出云端全部提示词模板（含 id / code / 分类 / 内容长度 / 关键特征）。
const fs = require('fs');
const path = require('path');
const BASE = 'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com';
const HANDOFF = path.resolve(__dirname, '..', 'HANDOFF.md');

function readConfigKey() {
  const md = fs.readFileSync(HANDOFF, 'utf8');
  const line = md.split(String.fromCharCode(10)).find(l => l.indexOf('x-config-key') >= 0);
  const parts = line.split('`');
  const key = parts.find(p => p.indexOf('x-config-key:') === 0)
    .split('x-config-key:')[1].trim();
  return key;
}

(async () => {
  const r = await fetch(BASE + '/config/admin/prompts', {
    headers: { 'x-config-key': readConfigKey() },
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = await r.json();
  if (process.argv[2]) {
    const only = (d.items || []).find(it => it.code === process.argv[2]);
    console.log(only ? only.content : 'NOT_FOUND');
    return;
  }
  for (const it of d.items || []) {
    const c = String(it.content || '');
    console.log(JSON.stringify({
      id: it.id,
      code: it.code,
      name: it.name,
      category: it.category,
      enabled: it.enabled,
      sort: it.sort_order,
      len: c.length,
      hasScript: c.includes('{{script}}'),
      hasEpisode: c.includes('{{episode}}'),
      mentionsGender: c.includes('性别') || c.includes('gender'),
      mentionsAge: c.includes('年龄') || c.includes('age'),
      mentionsVoice: c.includes('声线') || c.includes('音色'),
      mentionsEmotion: c.includes('情感') || c.includes('情绪'),
      mentionsSpeaker: c.includes('说话人') || c.includes('角色名'),
    }));
  }
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
