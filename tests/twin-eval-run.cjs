'use strict';
/**
 * 双胞胎/重复面孔评测：阶段 2（真实站位图生成 + 生成后检测）+ 阶段 3（A/B 对照）。
 *
 * 阶段 2：在评测项目里建 9 张站位图（2 人 ×3、3 人 ×3、5 人 ×3），走真实链路
 *        （GET station_manifest → POST generate-asset-image → 生成后视觉检测），统计重复面孔率。
 * 阶段 3：直接调生图接口做 4 组对照（各 6 张）：整张多视图设定图 / 单人参考图 /
 *        单人参考图+逐人区分特征 / 再加否定句。每组用同一套文字骨架，只换变量。
 *
 * 只写评测项目（TWIN_EVAL_20261216）与 /opt/northaigc/backups/twin-eval/ 下的文件。
 */
const fs = require('fs');
const path = require('path');

const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const OUT_DIR = '/opt/northaigc/backups/twin-eval';
const STATE = path.join(OUT_DIR, 'eval-project.json');
const AB_DIR = path.join(OUT_DIR, 'ab');
const STATION_OUT = path.join(OUT_DIR, 'stations');

let COOKIE = '';
function log(...a) { console.log(new Date().toISOString().slice(11, 19), ...a); }

async function login() {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(r.headers.get('set-cookie') || '').split(';')[0];
  if (!r.ok || !cookie) throw new Error('登录失败 ' + r.status);
  return cookie;
}
async function api(pathname, body, method) {
  const r = await fetch(BASE + pathname, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Cookie: COOKIE },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch (_) { throw new Error('非 JSON ' + r.status + ' ' + text.slice(0, 160)); }
  if (!r.ok || d.ok === false) throw new Error((d.error && (d.error.message || d.error)) || d.message || ('HTTP ' + r.status));
  return d;
}
const state0 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const PROJECT = state0.projectId;

// 评测用的站位场景：2/3/5 人各 3 张，人物组合不同
const PLANS = [
  { name: '第1集-站位1', cast: ['沈砚', '苏翎'], action: '两人在长街中段相对而立，沈砚在左，苏翎在右，中间隔三步距离。' },
  { name: '第1集-站位2', cast: ['陆铁', '阿棠'], action: '陆铁站在街心偏左，阿棠站在右侧店铺檐下，两人侧身对视。' },
  { name: '第1集-站位3', cast: ['沈砚', '周伯'], action: '周伯拄杖站在台阶前，沈砚站在他侧后方半步，低头听他说话。' },
  { name: '第2集-站位1', cast: ['沈砚', '苏翎', '陆铁'], action: '三人在长街牌坊下呈三角站位：沈砚居中偏左，苏翎在右前，陆铁在右后方抱臂而立。' },
  { name: '第2集-站位2', cast: ['苏翎', '阿棠', '周伯'], action: '苏翎站在街口左侧，阿棠站在右侧摊位旁，周伯拄杖立于两人之间的靠后位置。' },
  { name: '第2集-站位3', cast: ['沈砚', '陆铁', '周伯'], action: '沈砚与陆铁在街心左右对峙，周伯站在画面右侧后方远处观望。' },
  { name: '第3集-站位1', cast: ['沈砚', '苏翎', '陆铁', '阿棠', '周伯'], action: '五人在长街上一字错开：从左到右依次是周伯、阿棠、沈砚、苏翎、陆铁，前后略有参差。' },
  { name: '第3集-站位2', cast: ['沈砚', '苏翎', '陆铁', '阿棠', '周伯'], action: '五人围成半圈：沈砚与苏翎在中间面对面，陆铁在其左，阿棠在其右，周伯在最外侧靠后。' },
  { name: '第3集-站位3', cast: ['沈砚', '苏翎', '陆铁', '阿棠', '周伯'], action: '五人在长街牌坊前分散站立，沈砚在最左，苏翎略靠前，陆铁居中，阿棠在右前，周伯在最右后方。' },
];

function stationDesc(plan, assetMap) {
  const who = plan.cast.map((n) => {
    const c = assetMap[n] || {};
    return `${n}（${c.gender || ''}，${c.age || ''}）`;
  }).join('、');
  return `青石长街 外 晨。画面中出场人物为${who}。${plan.action}`;
}

async function listAssets() {
  const d = await api('/api/extracted-assets?projectId=' + encodeURIComponent(PROJECT));
  return Array.isArray(d) ? d : (d.assets || []);
}
async function waitStation(id, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 10 * 60 * 1000)) {
    const list = await listAssets();
    const a = list.find((x) => x.id === id);
    if (a && a.image_url && a.status !== 'generating') return a;
    if (a && a.status === 'failed') throw new Error('出图失败：' + (a.task_error || ''));
    await new Promise((r) => setTimeout(r, 6000));
  }
  throw new Error('站位图出图超时');
}

async function runStations() {
  fs.mkdirSync(STATION_OUT, { recursive: true });
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const assetMap = {};
  for (const a of state.assets || []) if (a.type === '人物') assetMap[a.name] = a;
  const existing = await listAssets();
  const byName = new Map(existing.filter((a) => a.type === '人物站位').map((a) => [a.name, a]));
  const results = [];
  for (const plan of PLANS) {
    let st = byName.get(plan.name);
    if (!st) {
      const r = await api('/api/extracted-assets/create?projectId=' + encodeURIComponent(PROJECT), {
        type: '人物站位', name: plan.name,
        description: stationDesc(plan, assetMap),
        episodes: [plan.name.slice(0, plan.name.indexOf('集') + 1)],
        ref_scene_name: '青石长街',
        ref_characters: plan.cast,
        expected_subject_count: plan.cast.length,
      });
      st = r.asset || r;
      log('创建站位', plan.name, st.id);
    }
    const m = await api('/api/extracted-assets/' + encodeURIComponent(st.id) + '?station_manifest=1');
    const manifest = m.station_manifest || {};
    const rec = {
      name: plan.name, id: st.id, cast: plan.cast, expected: plan.cast.length,
      refs: (manifest.ref_urls || []).length,
      refs_single: (manifest.refs || []).filter((r) => r.single).length,
      prompt_has_count: /本张画面共\s*\d+\s*位人物/.test(String(manifest.prompt || '')),
      prompt_has_traits: String(manifest.prompt || '').includes('各不相同'),
      blocked_by_assets: !!manifest.blocked_by_assets,
      prompt: String(manifest.prompt || ''),
    };
    const cur = (await listAssets()).find((a) => a.id === st.id);
    if (!(cur && cur.image_url)) {
      if (manifest.blocked_by_assets) { rec.error = 'blocked_by_assets'; results.push(rec); continue; }
      try {
        await api('/api/generate-asset-image', {
          id: st.id, submission_id: 'twin-' + st.id + '-' + Date.now(),
          image_prompt: manifest.prompt, ref_urls: manifest.ref_urls,
          asset_name: plan.name, asset_type: '人物站位',
        });
        await waitStation(st.id);
      } catch (e) { rec.error = e.message; results.push(rec); log('生成失败', plan.name, e.message); continue; }
    }
    const after = (await listAssets()).find((a) => a.id === st.id);
    rec.image_url = after.image_url;
    try {
      const check = await api('/api/extracted-assets/' + encodeURIComponent(st.id) + '/station-face-check/run', {});
      rec.face = check.face_check || {};
      rec.duplicate = ['suspected_duplicate'].includes(rec.face.status);
      rec.count_mismatch = rec.face.status === 'count_mismatch';
      rec.person_count = rec.face.person_count;
      rec.reasons = rec.face.reasons;
      rec.detect_ms = rec.face.elapsed_ms;
    } catch (e) { rec.detect_error = e.message; }
    results.push(rec);
    const img = await fetch(BASE + rec.image_url, { headers: { Cookie: COOKIE } });
    if (img.ok) fs.writeFileSync(path.join(STATION_OUT, plan.name + '.png'), Buffer.from(await img.arrayBuffer()));
    log('站位完成', plan.name, 'refs=', rec.refs, 'single=', rec.refs_single,
      'count=', rec.person_count, '/', rec.expected, 'status=', rec.face && rec.face.status);
  }
  fs.writeFileSync(path.join(OUT_DIR, 'stations.json'), JSON.stringify(results, null, 2));
  const n = results.length;
  const dup = results.filter((r) => r.duplicate).length;
  const mis = results.filter((r) => r.count_mismatch).length;
  const ok = results.filter((r) => r.face && r.face.status === 'ok').length;
  const byCast = {};
  for (const r of results) {
    const k = r.expected + '人';
    byCast[k] = byCast[k] || { total: 0, dup: 0, mismatch: 0 };
    byCast[k].total += 1;
    if (r.duplicate) byCast[k].dup += 1;
    if (r.count_mismatch) byCast[k].mismatch += 1;
  }
  const summary = { total: n, duplicate: dup, duplicate_rate: n ? +(dup / n).toFixed(4) : null, count_mismatch: mis, ok, byCast };
  fs.writeFileSync(path.join(OUT_DIR, 'stations-summary.json'), JSON.stringify(summary, null, 2));
  console.log('STATIONS_SUMMARY', JSON.stringify(summary));
  return results;
}

// ── 阶段 3：A/B 对照 ────────────────────────────────────────────────────────
async function runAB() {
  fs.mkdirSync(AB_DIR, { recursive: true });
  const Database = require('/opt/northaigc/app/node_modules/better-sqlite3');
  const db = new Database('/opt/northaigc/data/db/drama_generator.db');
  const aiClient = require('/opt/northaigc/app/src/services/aiClient');
  const imageClient = require('/opt/northaigc/app/src/services/imageClient');
  const stationFace = require('/opt/northaigc/app/src/services/stationFaceService');
  const requestContext = require('/opt/northaigc/app/src/services/requestContext');
  const quietLog = { info() {}, warn() {}, error() {}, warnw() {}, errorw() {} };
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const accountId = 'acc_northaigc_local';
  const cast = state.assets.filter((a) => a.type === '人物' && ['沈砚', '苏翎', '陆铁'].includes(a.name));
  const whole = cast.map((c) => c.image_url);
  const single = cast.map((c) => c.station_ref_url || c.image_url);
  const baseUrl = 'https://northaigc.cn';

  const POSITIVE = '画面中共 3 位不同的人物，每位人物只出现一次：从左到右依次为沈砚、苏翎、陆铁。'
    + '三人是三个不同的人，脸型、五官、发型、发色、年龄感、体型各不相同。';
  const NO_TRAITS = '画面中共 3 位不同的人物，从左到右依次为沈砚、苏翎、陆铁。';
  const NEGATIVE = '严禁双胞胎，不要相同面孔，不要出现同一人物的分身或重复。';

  const scene = '青石长街 外 晨。三人在长街牌坊下呈三角站位：沈砚居中偏左，苏翎在右前，陆铁在右后方抱臂而立。'
    + '真实剧照质感，广角中远景，一景一画面，不输出分格、拼贴或多画面排版。';
  const conditions = [
    { key: 'A_多视图整张', refs: whole, prompt: `${scene}\n${NO_TRAITS}` },
    { key: 'B_单人参考图', refs: single, prompt: `${scene}\n${NO_TRAITS}` },
    { key: 'C_单人+逐人特征', refs: single, prompt: `${scene}\n${POSITIVE}` },
    { key: 'D_再加否定句', refs: single, prompt: `${scene}\n${POSITIVE}\n${NEGATIVE}` },
  ];
  const PER = Number(process.env.AB_PER || 6);
  const out = [];
  const tasks = [];
  for (const cond of conditions) {
    for (let i = 0; i < PER; i += 1) tasks.push({ cond, i });
  }
  const runOne = async ({ cond, i }) => {
    const refs = cond.refs.map((u) => (/^https?:/.test(u) ? u : baseUrl + u));
    const rec = { condition: cond.key, i: i + 1 };
    try {
      const r = await requestContext.runWithUser({ account_id: accountId }, () => imageClient.callImageApiWithRetry(db, quietLog, {
        prompt: cond.prompt, model: 'gpt-image-2', size: '1536x1024',
        reference_image_urls: refs, image_type: 'station', storage_local_path: '/opt/northaigc/data/storage',
        files_base_url: baseUrl,
      }));
      if (!r || r.error) throw new Error(r && r.error ? String(r.error) : '无返回');
      const imageUrl = String(r.image_url || '');
      const localPath = path.join(AB_DIR, `${cond.key}_${i + 1}.png`);
      if (imageUrl.startsWith('data:')) {
        fs.writeFileSync(localPath, Buffer.from(imageUrl.split(',')[1] || '', 'base64'));
      } else {
        const abs = imageUrl.startsWith('http') ? imageUrl : baseUrl + imageUrl;
        const resp = await fetch(abs);
        fs.writeFileSync(localPath, Buffer.from(await resp.arrayBuffer()));
      }
      rec.local = localPath;
      const det = await aiClient.generateTextWithVision(db, quietLog, 'text',
        '请按要求审阅这张站位图，并只输出 JSON。', stationFace.DETECT_PROMPT,
        { localAbsPath: localPath }, { max_tokens: 1000, temperature: 0.2 });
      const parsed = stationFace.parseJsonContent(det);
      const norm = stationFace.normalizeDetectResult(parsed, 3, { allowTwins: false });
      rec.status = norm.status;
      rec.person_count = norm.person_count;
      rec.duplicate_pairs = norm.duplicate_pairs;
    } catch (e) { rec.error = e.message; }
    out.push(rec);
    log('A/B', cond.key, i + 1, rec.status || ('ERR ' + rec.error));
  };
  const queue = tasks.slice();
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) await runOne(queue.shift());
  }));
  fs.writeFileSync(path.join(OUT_DIR, 'ab.json'), JSON.stringify(out, null, 2));
  const summary = {};
  for (const cond of conditions) {
    const rows = out.filter((r) => r.condition === cond.key);
    const done = rows.filter((r) => !r.error);
    const dup = done.filter((r) => r.status === 'suspected_duplicate').length;
    const mism = done.filter((r) => r.status === 'count_mismatch').length;
    summary[cond.key] = { total: rows.length, done: done.length, duplicate: dup, count_mismatch: mism, rate: done.length ? +(dup / done.length).toFixed(4) : null };
  }
  fs.writeFileSync(path.join(OUT_DIR, 'ab-summary.json'), JSON.stringify(summary, null, 2));
  console.log('AB_SUMMARY', JSON.stringify(summary));
}

(async () => {
  COOKIE = await login();
  const which = process.argv[2] || 'all';
  if (which === 'stations' || which === 'all') await runStations();
  if (which === 'ab' || which === 'all') await runAB();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
