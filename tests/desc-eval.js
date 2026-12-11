'use strict';
/**
 * 人物 description 评测：
 *  - 三套剧本（陈默/林菲、断香、现代多集）各提取 RUNS 次
 *  - 陈默剧本额外做 skill 开/关对照
 *  - 用 assetDescService.validateDescription 统一量化：通过率、场景/动作/对白/符号/"未知"数量、
 *    外貌覆盖、性别年龄一致、变体格式与重复变体
 * 输出：/opt/northaigc/backups/desc-eval/report.json
 */
const fs = require('fs');
const D = require('/opt/northaigc/app/node_modules/better-sqlite3');
const desc = require('/opt/northaigc/app/src/services/assetDescService.js');

const DB = '/opt/northaigc/data/db/drama_generator.db';
const BASE = 'http://127.0.0.1:5679';
const OUT = '/opt/northaigc/backups/desc-eval';
const RUNS = Number(process.env.RUNS || 3);
const USER = process.env.USER_ID || 'usr_da31301f3592f16c2f6be753';
const ONLY = String(process.env.ONLY || '').trim();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = new D(DB, { readonly: false });

async function api(p, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', cookie: 'na_site_token=' + token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = { raw: text }; }
  if (!res.ok && !(json && json.ok)) throw new Error(`${p} -> ${res.status} ${text.slice(0, 180)}`);
  return json;
}

function setSkill(enabled) {
  db.prepare("UPDATE na_skill_pack_config SET enabled=? WHERE skey='asset'").run(enabled ? 1 : 0);
}

function fixtures() {
  const list = [];
  const p1 = '/opt/northaigc/app/tests/fixtures/chenmo_linfei.txt';
  if (fs.existsSync(p1)) list.push({ key: 'chenmo', text: fs.readFileSync(p1, 'utf8') });
  const duan = db.prepare("select s.content from na_scripts s join na_projects p on p.id=s.project_id where p.name like '%duanxiang%' or p.name like '%断香%' order by s.rowid desc limit 1").get();
  if (duan && duan.content) list.push({ key: 'duanxiang', text: String(duan.content) });
  const p4 = '/opt/northaigc/app/tests/fixtures/modern_multi.txt';
  if (fs.existsSync(p4)) list.push({ key: 'modern', text: fs.readFileSync(p4, 'utf8') });
  const f3 = ['/opt/northaigc/app/tests/asset-extract-eval/fixtures/modern_multi.txt',
    '/opt/northaigc/app/tests/asset-extract-eval/fixtures/modern_multi.md'];
  const hit = f3.find((p) => fs.existsSync(p));
  if (hit) list.push({ key: 'modern', text: fs.readFileSync(hit, 'utf8') });
  return list;
}

function analyse(list) {
  const chars = list.filter((x) => x.type === '人物');
  const mains = chars.filter((x) => x.variant_type !== 'derivative');
  const variations = chars.filter((x) => x.variant_type === 'derivative');
  const names = mains.map((x) => x.name);
  const rows = mains.map((x) => {
    const v = desc.validateDescription(x.description || '', { name: x.name, gender: x.gender, age: x.age, otherNames: names });
    const t = String(x.description || '');
    return {
      name: x.name, gender: x.gender, age: x.age,
      desc: t, ok: v.ok, reasons: v.reasons, coverage: v.coverage,
      scene: desc.SCENE_WORDS.test(t), action: desc.ACTION_WORDS.test(t),
      format: /[▲△●]|【|】|第\s*\d+\s*集/.test(t), dialogue: /[“"「『]/.test(t) || /[（(][^）)]{1,12}[）)]\s*[：:]/.test(t),
      unknown: /信息未知|未知|不详|待补充/.test(t),
    };
  });
  const vrows = variations.map((x) => {
    const base = String(x.variant_of_name || String(x.name || '').split('（')[0] || '');
    const v = desc.validateVariantDescription(String(x.description || ''), base, '');
    return { name: x.name, base, desc: String(x.description || ''), ok: v.ok, reasons: v.reasons };
  });
  return {
    chars: mains.length, variants: variations.length, rows, vrows,
    pass: rows.filter((r) => r.ok).length,
    pass_rate: rows.length ? +(rows.filter((r) => r.ok).length / rows.length * 100).toFixed(1) : 0,
    scene_n: rows.filter((r) => r.scene).length,
    action_n: rows.filter((r) => r.action).length,
    format_n: rows.filter((r) => r.format).length,
    dialogue_n: rows.filter((r) => r.dialogue).length,
    unknown_n: rows.filter((r) => r.unknown).length,
    unknown_gender: rows.filter((r) => !r.gender || r.gender === '信息未知').length,
    coverage_ok: rows.filter((r) => (r.coverage || []).length >= 4).length,
    variant_ok: vrows.filter((r) => r.ok).length,
    names,
  };
}

async function extractOnce(token, fixture, style) {
  const name = `DESC-EVAL-${fixture.key}-${Date.now().toString().slice(-6)}`;
  const created = await api('/api/projects', { method: 'POST', token, body: {
    name, creative: { aspect_ratio: '16:9', style_key: style, story_background: '遵循原文', storyboard_layout_mode: 'station' },
  } });
  const pid = created.project_id || created.id;
  await api('/api/script?projectId=' + encodeURIComponent(pid), { method: 'POST', token, body: { content: fixture.text } });
  const gen = await api('/api/generate-asset-table?projectId=' + encodeURIComponent(pid), { method: 'POST', token, body: { episodes: [] } });
  const t0 = Date.now();
  while (Date.now() - t0 < 420000) {
    const d = await api('/api/generate-asset-table/status?gen_id=' + encodeURIComponent(gen.gen_id) + '&projectId=' + encodeURIComponent(pid), { token });
    if (d.state === 'done' || d.state === 'failed') break;
    await sleep(4000);
  }
  const list = await api('/api/extracted-assets?projectId=' + encodeURIComponent(pid), { token });
  const arr = Array.isArray(list) ? list : (list.assets || []);
  return { pid, list: arr };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync('/opt/northaigc/app/tests/fixtures/.keep', '');
  const token = 'site_desc_' + Date.now();
  db.prepare('INSERT INTO site_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
    .run(token, USER, new Date(Date.now() + 6 * 3600e3).toISOString(), new Date().toISOString());
  const report = { version: desc.DESC_SPEC_VERSION, runs: RUNS, fixtures: {}, skill: {} };
  const fx = fixtures();
  console.log('fixtures:', fx.map((f) => f.key + '(' + f.text.length + ')').join(', '));
  try {
    for (const f of fx) {
      if (ONLY && !ONLY.split(',').includes(f.key)) continue;
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        setSkill(true);
        try {
          const { pid, list } = await extractOnce(token, f, 'photoreal');
          const a = analyse(list);
          a.project_id = pid; a.run = i + 1;
          runs.push(a);
          console.log(`[${f.key} #${i + 1}] chars=${a.chars} pass=${a.pass_rate}% scene=${a.scene_n} action=${a.action_n} format=${a.format_n} dialogue=${a.dialogue_n} unknown=${a.unknown_n} gender_unknown=${a.unknown_gender} cov4=${a.coverage_ok}/${a.chars} variants=${a.variants} v_ok=${a.variant_ok}`);
        } catch (e) { runs.push({ error: e.message }); console.log(`[${f.key} #${i + 1}] ERR`, e.message); }
      }
      report.fixtures[f.key] = { runs };
      if (f.key === 'chenmo') {
        const off = [];
        for (let i = 0; i < RUNS; i++) {
          setSkill(false);
          try {
            const { pid, list } = await extractOnce(token, f, 'photoreal');
            const a = analyse(list); a.project_id = pid; a.run = i + 1;
            off.push(a);
            console.log(`[chenmo skill=off #${i + 1}] chars=${a.chars} pass=${a.pass_rate}% scene=${a.scene_n} action=${a.action_n} unknown=${a.unknown_n}`);
          } catch (e) { off.push({ error: e.message }); }
        }
        setSkill(true);
        report.skill.chenmo = { off };
      }
    }
  } finally {
    setSkill(true);
    try { db.prepare('DELETE FROM site_sessions WHERE token=?').run(token); } catch (_) {}
    fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
    db.close();
    console.log('DONE ->', OUT + '/report.json');
  }
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });