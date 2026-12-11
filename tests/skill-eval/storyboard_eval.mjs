// 分镜环节评测：同一份剧本，对比方法包关闭/开启时的镜头质量结构指标
// 用法：node storyboard_eval.mjs <fixtureName> <label> <runs>
import fs from 'node:fs';
import path from 'node:path';
import { setSkill } from './skill_toggle.mjs';

const BASE = 'http://127.0.0.1:5679/api';
const COOKIE = 'na_site_token=site_4d9399205983ee3697e18514fac80f30e123b9d010baf846c943b3ea';
const headers = { Cookie: COOKIE, 'Content-Type': 'application/json' };
const HERE = path.dirname(new URL(import.meta.url).pathname);
const FIXTURE_DIRS = ['/opt/northaigc/app/tests/asset-extract-eval/fixtures', path.join(HERE, 'fixtures')];
const OUT = path.join(HERE, 'results');
fs.mkdirSync(OUT, { recursive: true });

const [, , fixtureName = 'duanxiang01_demo', label = 'on', runsArg = '3'] = process.argv;
const runs = Number(runsArg) || 3;
const fixtureDir = FIXTURE_DIRS.map((d) => path.join(d, fixtureName)).find((d) => fs.existsSync(d));
if (!fixtureDir) throw new Error('fixture not found: ' + fixtureName);
const scriptText = fs.readFileSync(path.join(fixtureDir, 'script.md'), 'utf8');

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

// ---------- 指标 ----------
const norm = (s) => String(s || '').replace(/[\s，。；：、！？""''（）()《》【】·—…,.!?"'`-]/g, '');

function scriptDialogues(text) {
  const out = [];
  const speakerRe = /^\s*([^：:\n]{1,12})[：:]\s*(.+)$/gm;
  let m;
  const skipSpeaker = /^(场景|时间|地点|人物|道具|\d+[-\d]*|第.{1,4}[集场幕])/;
  while ((m = speakerRe.exec(text)) !== null) {
    const who = m[1].trim();
    const line = m[2].trim();
    if (skipSpeaker.test(who)) continue;
    if (line.length < 2) continue;
    out.push(line.replace(/^[\u201c"]|[\u201d"]$/g, ''));
  }
  if (out.length) return out;
  const re = /["\u201c]([^"\u201d]{2,})["\u201d]/g;
  while ((m = re.exec(text)) !== null) out.push(m[1].trim());
  return out;
}
function dice(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (s) => { const m = new Map(); for (const c of s) m.set(c, (m.get(c) || 0) + 1); return m; };
  const ma = grams(a), mb = grams(b);
  let common = 0; for (const [c, n] of ma) common += Math.min(n, mb.get(c) || 0);
  return (2 * common) / (a.length + b.length);
}

function score(scenes) {
  const blocks = (scenes || []).filter((s) => Array.isArray(s.shots) && s.shots.length);
  const shots = blocks.flatMap((b) => b.shots.map((s) => ({ ...s, _block: b })));
  const n = shots.length || 1;
  const CORE = ['action', 'scene_location', 'time_of_day', 'shot_type', 'camera_angle', 'camera_movement', 'composition', 'performance', 'sound', 'rhythm'];
  const complete = shots.filter((s) => CORE.every((k) => String(s[k] || '').trim())).length / n;

  const types = shots.map((s) => String(s.shot_type || '').trim()).filter(Boolean);
  const typeSet = new Set(types);
  let maxSameType = 0, cur = 1;
  for (let i = 1; i < types.length; i++) { if (types[i] === types[i - 1]) { cur += 1; maxSameType = Math.max(maxSameType, cur); } else cur = 1; }
  maxSameType = Math.max(maxSameType, types.length ? 1 : 0);

  const moves = shots.map((s) => String(s.camera_movement || '').trim()).filter(Boolean);
  const fixed = moves.filter((m) => /^(固定|static)$/i.test(m)).length;
  const near = shots.filter((s) => /近景|特写/.test(String(s.shot_type || '')));
  const nearFixed = near.filter((s) => /^(固定|static)$/i.test(String(s.camera_movement || '').trim())).length;

  const durations = shots.map((s) => Number(s.duration)).filter((x) => Number.isFinite(x));
  const durOk = durations.filter((d) => d >= 1 && d <= 3).length / Math.max(1, durations.length);

  const dlg = scriptDialogues(scriptText);
  const shotDlg = shots.map((s) => String(s.dialogue || '')).filter(Boolean);
  const allDlg = shotDlg.join('\n');
  const covered = dlg.filter((d) => {
    const nd = norm(d);
    if (!nd) return true;
    if (norm(allDlg).includes(nd)) return true;
    return shotDlg.some((sd) => dice(d, sd) >= 0.82);
  }).length;

  // 脑补检测：characters / props 里出现剧本完全没有的名字
  const scriptNorm = norm(scriptText);
  const named = blocks.flatMap((b) => [
    ...(Array.isArray(b.characters) ? b.characters : []).map((x) => ({ kind: 'char', name: String(x?.name || x) })),
    ...(Array.isArray(b.props) ? b.props : []).map((x) => ({ kind: 'prop', name: String(x?.name || x) })),
  ]).filter((x) => x.name);
  const fabricated = named.filter((x) => { const nm = norm(x.name); return nm.length >= 2 && !scriptNorm.includes(nm); });

  const avgDesc = shots.reduce((a, s) => a + String(s.action || '').length, 0) / n;
  const avgPerf = shots.reduce((a, s) => a + String(s.performance || '').length, 0) / n;

  return {
    shots: shots.length,
    blocks: blocks.length,
    field_completeness: +(complete * 100).toFixed(1),
    shot_type_distinct: typeSet.size,
    shot_type_max_same: maxSameType,
    movement_distinct: new Set(moves).size,
    fixed_ratio: +(fixed / Math.max(1, moves.length) * 100).toFixed(1),
    near_shot_fixed_ratio: +(nearFixed / Math.max(1, near.length) * 100).toFixed(1),
    duration_ok_ratio: +(durOk * 100).toFixed(1),
    dialogue_lines_script: dlg.length,
    dialogue_coverage: +(covered / Math.max(1, dlg.length) * 100).toFixed(1),
    fabricated_names: fabricated.length,
    fabricated_sample: fabricated.slice(0, 5).map((x) => `${x.kind}:${x.name}`),
    avg_action_chars: +avgDesc.toFixed(1),
    avg_performance_chars: +avgPerf.toFixed(1),
  };
}

// ---------- 执行 ----------
const projName = 'SKILL-EVAL-SB-' + fixtureName;
const projectId = await ensureProject(projName);
await j('/script', { method: 'POST', body: JSON.stringify({ projectId, content: scriptText }) });
const before = await j('/extracted-assets?projectId=' + projectId);
if (!Array.isArray(before) || before.length < 3) {
  console.log('[setup] 资产表为空，先做一次真实资产提取…');
  const g = await j('/generate-asset-table', { method: 'POST', body: JSON.stringify({ projectId }) });
  if (g.gen_id) {
    const t0 = Date.now();
    while (Date.now() - t0 < 10 * 60 * 1000) {
      await sleep(5000);
      const s = await j('/generate-asset-table/status?projectId=' + projectId + '&gen_id=' + g.gen_id);
      if (s.done) { console.log('[setup] 资产提取完成', JSON.stringify(s.extraction_stats || {})); break; }
    }
  }
}

await setSkill(['storyboard'], label === 'on');
console.log(`[eval] storyboard skill=${label} fixture=${fixtureName} runs=${runs}`);
const out = [];
for (let i = 1; i <= runs; i++) {
  const t0 = Date.now();
  const start = await j('/process-storyboard', { method: 'POST', body: JSON.stringify({ projectId, episode: 1 }) });
  if (!start.gen_id) { console.log('start failed', JSON.stringify(start).slice(0, 200)); continue; }
  let status = null;
  while (Date.now() - t0 < 15 * 60 * 1000) {
    await sleep(5000);
    status = await j('/process-storyboard/status?projectId=' + projectId + '&gen_id=' + start.gen_id);
    if (status.done) break;
  }
  let scenes = [];
  try { scenes = JSON.parse(status?.c || '[]'); } catch (_) {}
  const m = score(scenes);
  m.run = i; m.seconds = Math.round((Date.now() - t0) / 1000); m.state = status?.state; m.error = status?.error || null;
  out.push(m);
  console.log(`run${i}`, JSON.stringify(m));
}
fs.writeFileSync(path.join(OUT, `sb_${fixtureName}_${label}.json`), JSON.stringify(out, null, 2));
const avg = (k) => +(out.reduce((a, x) => a + (Number(x[k]) || 0), 0) / Math.max(1, out.length)).toFixed(2);
console.log(`[avg ${label}]`, JSON.stringify({
  shots: avg('shots'), completeness: avg('field_completeness'), type_distinct: avg('shot_type_distinct'),
  max_same_type: avg('shot_type_max_same'), near_fixed: avg('near_shot_fixed_ratio'), duration_ok: avg('duration_ok_ratio'),
  dialogue_cov: avg('dialogue_coverage'), fabricated: avg('fabricated_names'), avg_action: avg('avg_action_chars'),
}));