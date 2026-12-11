// 剧本环节评测：同一篇小说原文，对比方法包关闭/开启时的小说转剧本产出指标
// 用法：node script_eval.mjs <novelFixtureName> <label> <runs>
import fs from 'node:fs';
import path from 'node:path';
import { setSkill } from './skill_toggle.mjs';

const BASE = 'http://127.0.0.1:5679/api';
const COOKIE = 'na_site_token=site_4d9399205983ee3697e18514fac80f30e123b9d010baf846c943b3ea';
const headers = { Cookie: COOKIE, 'Content-Type': 'application/json' };
const HERE = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(HERE, 'results');
fs.mkdirSync(OUT, { recursive: true });

const [, , fixtureName = 'novel_xueye', label = 'on', runsArg = '3'] = process.argv;
const runs = Number(runsArg) || 3;
const novelText = fs.readFileSync(path.join(HERE, 'fixtures', fixtureName + '.md'), 'utf8');

const j = async (url, opt = {}) => {
  const r = await fetch(BASE + url, { headers, ...opt });
  const t = await r.text();
  try { return JSON.parse(t); } catch (_) { return { raw: t.slice(0, 300) }; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureProject(name) {
  const list = await j('/projects?limit=300');
  const hit = (list.projects || []).find((p) => p.name === name);
  if (hit) return hit.id;
  const r = await j('/projects', { method: 'POST', body: JSON.stringify({ name }) });
  return r.id || r.project_id || r.project?.id;
}

function score(script) {
  const s = String(script || '');
  const scenes = (s.match(/【场景\s*\d+\s*[：:]/g) || []).length;
  const dlgLines = [...s.matchAll(/^(.{1,30}?)[：:]\s*[“"]([^”"\n]+)[”"]/gm)]
    .filter((m) => !/^[▲【（]/.test(m[1].trim()));
  const bodies = dlgLines.map((m) => m[2]);
  const avgLen = bodies.length ? +(bodies.reduce((a, x) => a + x.length, 0) / bodies.length).toFixed(1) : 0;
  const shortOk = bodies.filter((x) => x.length <= 20).length;
  const heads = [...new Set((s.match(/第\s*[0-9一二三四五六七八九十]+\s*集/g) || []).map((x) => x.replace(/\s/g, '')))];
  const negPseudo = (s.match(/非但没|看都没看|连眼角都没|头都没抬|动都没动|理都没理/g) || []).length;
  const handover = (s.match(/接过[^，。；\n]{0,12}/g) || []).filter((x) => !/从|手|递|取|掏/.test(x)).length;
  const ghostQ = (s.match(/什么[^，。；\n？]{1,8}？/g) || []).length;
  const psych = (s.match(/想到|心里一沉|回忆起|意识到|心中暗想/g) || []).length;
  const keyObjects = ['青瓷花瓶', '铜钥匙', '账册', '地契'];
  const kept = keyObjects.filter((k) => s.includes(k)).length;
  const hookTail = s.trim().slice(-160);
  const hook = /[？?！!…]|三天|再来|未完|原来|发现/.test(hookTail) ? 1 : 0;
  const voiceOk = dlgLines.filter((m) => /（[^）]*(声|童声)[^）]*）/.test(m[1] || '')).length;
  return {
    chars: s.length,
    scenes,
    dialogue_lines: bodies.length,
    dialogue_avg_chars: avgLen,
    dialogue_short_ratio: +(shortOk / Math.max(1, bodies.length) * 100).toFixed(1),
    episode_heads: heads.length,
    negative_pseudo_action: negPseudo,
    handover_no_source: handover,
    ghost_question: ghostQ,
    psychology_words: psych,
    key_objects_kept: `${kept}/${keyObjects.length}`,
    hook: hook,
    voice_tag_ratio: +(voiceOk / Math.max(1, dlgLines.length) * 100).toFixed(1),
    action_lines: (s.match(/^▲/gm) || []).length,
    ambient_beats: (s.match(/（环境音/g) || []).length,
  };
}

const projectId = await ensureProject('SKILL-EVAL-SCRIPT-' + fixtureName);
await j('/novel', { method: 'POST', body: JSON.stringify({ projectId, title: 'SKILL评测原文', text: novelText }) });
await setSkill(['script'], label === 'on');
console.log(`[eval] script skill=${label} fixture=${fixtureName} runs=${runs}`);

const out = [];
for (let i = 1; i <= runs; i++) {
  const t0 = Date.now();
  const batch = await j('/process-novel-chapter/batch', { method: 'POST', body: JSON.stringify({ projectId, chapters: [1], concurrency: 1 }) });
  const batchId = batch.batch_id;
  if (!batchId || batch.ok === false) { console.log('batch failed', JSON.stringify(batch).slice(0, 200)); continue; }
  let status = null;
  while (Date.now() - t0 < 6 * 60 * 1000) {
    await sleep(4000);
    status = await j('/process-novel-chapter/batch/status?projectId=' + projectId + '&batch_id=' + batchId);
    const tasks = status?.tasks || [];
    if (tasks.length && tasks.every((t) => ['done', 'failed', 'cancelled'].includes(t.state))) break;
  }
  const task = (status?.tasks || [])[0] || {};
  const scriptDoc = await j('/script?projectId=' + projectId);
  const ep = String(task.episode ?? 1);
  const script = (scriptDoc.script_episodes && scriptDoc.script_episodes[ep]) || task.c || task.content || '';
  const m = score(script);
  m.run = i; m.seconds = Math.round((Date.now() - t0) / 1000); m.state = task.state; m.error = task.error || null;
  m.excerpt = String(script || '').slice(0, 320);
  m.tail = String(script || '').slice(-160);
  out.push(m);
  console.log(`run${i}`, JSON.stringify(m));
}
fs.writeFileSync(path.join(OUT, `script_${fixtureName}_${label}.json`), JSON.stringify(out, null, 2));
const avg = (k) => +(out.reduce((a, x) => a + (Number(x[k]) || 0), 0) / Math.max(1, out.length)).toFixed(2);
console.log(`[avg ${label}]`, JSON.stringify({
  chars: avg('chars'), scenes: avg('scenes'), dialogues: avg('dialogue_lines'), avg_len: avg('dialogue_avg_chars'),
  short_ratio: avg('dialogue_short_ratio'), neg_pseudo: avg('negative_pseudo_action'), handover: avg('handover_no_source'),
  ghost_q: avg('ghost_question'), psych: avg('psychology_words'), hook: avg('hook'), voice: avg('voice_tag_ratio'),
  actions: avg('action_lines'), ambient: avg('ambient_beats'),
}));