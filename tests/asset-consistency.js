'use strict';
/**
 * 双账号一致性 + skill 启停对照（只读干跑，不写资产库）。
 * 同一份剧本，账号A/B 在 skill 开启/关闭下各提取 3 次，统计人物描述里混入
 * 场景/环境/动作/对白的比例，并输出两账号 diff。
 */
const fs = require('fs');
const path = require('path');
const D = require('/opt/northaigc/app/node_modules/better-sqlite3');
const assetPrompt = require('/opt/northaigc/app/src/services/assetPromptService.js');

const DB = '/opt/northaigc/data/db/drama_generator.db';
const BASE = 'http://127.0.0.1:5679';
const OUT = '/opt/northaigc/backups/fix-verify';
const SCRIPT = fs.readFileSync('/opt/northaigc/app/tests/skill-eval/fixtures/novel_xueye.md', 'utf8');

const ACCOUNTS = [
  { key: 'A', label: 'demo01(我)', user_id: 'usr_da31301f3592f16c2f6be753' },
  { key: 'B', label: 'demo(第二账号)', user_id: 'usr_6018150558ed8ce91431cc64' },
];
const ROUNDS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(p, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      'Content-Type': 'application/json',
      cookie: 'na_site_token=' + token,
      'x-forwarded-host': 'northaigc.cn',
      'x-forwarded-proto': 'https',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch (_) { json = { raw: text }; }
  if (!res.ok) throw new Error(`${p} -> ${res.status} ${text.slice(0, 160)}`);
  return json;
}
async function poll(token, p, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const d = await api(p, { token });
    if (d.state === 'done' || d.state === 'failed') return d;
    await sleep(4000);
  }
  throw new Error('extract timeout');
}

// 混入判定：命中任一「场景/动作/对白/镜头」特征即视为污染
const DIRTY_RES = [
  /▲/, /【场景/, /(?:^|[\s，,。；;])(?:内|外)\s*[日夜晨昏]/, /(?:女声|男声)[·：:]/, /[“"「『][^”"」』]{2,}[”"」』]/,
  /环境音/, /(?:站|坐|走|跑|跪|趴|躺|蹲|抱|拿|握|推|拉|抬|转身|低头|抬头|看向|盯着)(?:着|了|在)/,
  /镜头|特写|中景|近景|远景/,
];
function dirtyHits(text) {
  const s = String(text || '');
  const hits = [];
  for (const re of DIRTY_RES) { const m = re.exec(s); if (m) hits.push(m[0]); }
  return hits;
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const db = new D(DB);
  const tokens = {};
  for (const a of ACCOUNTS) {
    const token = 'site_cons_' + a.key + '_' + Date.now();
    db.prepare('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
      .run(token, a.user_id, new Date(Date.now() + 3 * 3600 * 1000).toISOString(), new Date().toISOString());
    tokens[a.key] = token;
  }
  const setSkill = (enabled) => {
    db.prepare("UPDATE na_skill_pack_config SET enabled=? WHERE skey='asset'").run(enabled ? 1 : 0);
  };
  const out = { script_chars: SCRIPT.length, modes: {}, diff: {} };
  try {
    const projects = {};
    for (const a of ACCOUNTS) {
      const created = await api('/api/projects', { method: 'POST', token: tokens[a.key], body: {
        name: `FIX-CONS-${a.key}-${Date.now().toString().slice(-5)}`,
        creative: { aspect_ratio: '16:9', style_key: 'photoreal', story_background: '遵循原文', storyboard_layout_mode: 'station' },
      } });
      projects[a.key] = created.project_id || created.id;
      await api('/api/script?projectId=' + encodeURIComponent(projects[a.key]), {
        method: 'POST', token: tokens[a.key], body: { content: SCRIPT },
      });
    }
    for (const mode of ['on', 'off']) {
      setSkill(mode === 'on');
      out.modes[mode] = {};
      for (const a of ACCOUNTS) {
        out.modes[mode][a.key] = [];
        for (let i = 0; i < ROUNDS; i++) {
          const token = tokens[a.key];
          const pid = projects[a.key];
          const gen = await api('/api/generate-asset-table?projectId=' + encodeURIComponent(pid), {
            method: 'POST', token, body: { episodes: [], dry_run: true },
          });
          const d = await poll(token, '/api/generate-asset-table/status?gen_id=' + encodeURIComponent(gen.gen_id) + '&projectId=' + encodeURIComponent(pid), 420000);
          const assets = (d.assets || []).filter((x) => x.type === '人物');
          const rows = assets.map((x) => {
            const raw = `${x.image_prompt || ''}\n${x.description || ''}`;
            const hits = dirtyHits(raw);
            const cleaned = assetPrompt.cleanCharacterText(raw);
            return { name: x.name, dirty: hits.length > 0, hits, kept_chars: cleaned.text.length, dropped: cleaned.dropped.length, raw: raw.slice(0, 400) };
          });
          const n = rows.length || 1;
          const dirtyCount = rows.filter((r) => r.dirty).length;
          out.modes[mode][a.key].push({ round: i + 1, characters: rows.length, dirty: dirtyCount, dirty_ratio: +(dirtyCount / n).toFixed(3), rows });
          console.log(`[skill=${mode}][${a.key}] #${i + 1} 人物=${rows.length} 含场景/动作=${dirtyCount}`);
        }
      }
    }
    // 一致性 diff：A vs B（skill 关闭态，第 1 轮）
    const flat = (arr) => arr.flatMap((r) => r.rows.map((x) => ({ name: x.name, text: x.raw })));
    const A = flat(out.modes.off.A), B = flat(out.modes.off.B);
    const norm = (s) => String(s || '').replace(/\s+/g, '');
    out.diff = {
      names_A: A.map((x) => x.name), names_B: B.map((x) => x.name),
      same_names: JSON.stringify(A.map((x) => x.name).sort()) === JSON.stringify(B.map((x) => x.name).sort()),
      same_text: norm(A.map((x) => x.text).join('|')) === norm(B.map((x) => x.text).join('|')),
      identical_rows: A.filter((a) => B.some((b) => b.name === a.name && norm(b.text) === norm(a.text))).map((x) => x.name),
    };
    fs.writeFileSync(path.join(OUT, 'asset-consistency.json'), JSON.stringify(out, null, 2));
    console.log('DIFF', JSON.stringify(out.diff));
  } finally {
    for (const a of ACCOUNTS) { try { db.prepare('DELETE FROM site_sessions WHERE token=?').run(tokens[a.key]); } catch (_) {} }
    db.close();
  }
  console.log('ALL DONE');
}
run().catch((e) => { console.error('FATAL', e); process.exit(1); });