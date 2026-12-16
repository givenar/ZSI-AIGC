// 只读基线：抽样站位图 → 视觉模型检测重复面孔
// 用法：node /opt/northaigc/app/tests/twin-baseline-detect.cjs [sampleCount] [concurrency]
const fs = require('fs');
const path = require('path');
const Database = require('/opt/northaigc/app/node_modules/better-sqlite3');

const DB = '/opt/northaigc/data/db/drama_generator.db';
const STORAGE = '/opt/northaigc/data/storage';
const OUT_DIR = '/opt/northaigc/backups/twin-eval';
const db = new Database(DB, { readonly: true });
const q = (s, ...a) => db.prepare(s).all(...a);

const CONC = Number(process.argv[3] || 5);
const LIMIT = Number(process.argv[2] || 0);
const PROGRESS = path.join(OUT_DIR, 'progress.log');
function say(...a) {
  try { fs.appendFileSync(PROGRESS, new Date().toISOString() + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n'); } catch (_) {}
}

const PROMPT = `你是影视分镜审图员。这张图是短剧分镜流程里的「站位图」（一幅静止画面，用来安排本镜头里多个人物的位置与动作），它通常带有多个角色参考图生成。
请只输出 JSON，不要解释：
{
  "person_count": 画面中清晰可辨的独立人物数量（前景主要人物；背景模糊路人单独计数）,
  "background_people": 背景/远处还能看清面孔的额外人物数量（看不清面孔记 0）,
  "faces": [{"slot":"位置","gender_age":"性别+年龄段","hair":"发型发色","face":"脸型五官概括","clothes":"服装与主色"}],
  "duplicate_pairs": [{"a":1,"b":2,"similarity":"high/medium/low","reason":"为什么像同一个人"}],
  "same_person_twice": 是否同一个人在同一张图里出现两次及以上（true/false）,
  "summary": "一句话结论"
}
判定标准：脸型、五官、发型发色、肤色、年龄感几项高度接近即视为重复（像双胞胎/克隆人）；同一角色的不同角度复制也算重复。`;

function pickSamples() {
  const rows = q(`SELECT id, project_id, data FROM na_extracted_assets_v2 WHERE json_extract(data,'$.type')='人物站位'
    AND json_extract(data,'$.image_url') IS NOT NULL AND json_extract(data,'$.image_url')<>''
    AND (json_extract(data,'$.obsolete') IS NULL OR json_extract(data,'$.obsolete')=0)`);
  const buckets = { 1: [], 2: [], 3: [], 4: [], '5+': [] };
  for (const r of rows) {
    let d; try { d = JSON.parse(r.data); } catch (_) { continue; }
    if (!/^\/static\//.test(String(d.image_url || ''))) continue;
    const abs = STORAGE + d.image_url.replace(/^\/static/, '');
    if (!fs.existsSync(abs)) continue;
    const n = Number(d.expected_subject_count) || 0;
    const key = n >= 5 ? '5+' : String(n);
    if (!buckets[key]) continue;
    buckets[key].push({ id: r.id, project_id: r.project_id, d, abs });
  }
  const quota = { 1: 5, 2: 8, 3: 12, 4: 5, '5+': 5 };
  const picked = [];
  for (const k of Object.keys(buckets)) {
    const arr = buckets[k];
    // 保留连续性样本配额：先把 continuity_confirmed 的挑出来
    const cont = arr.filter(x => x.d.continuity_confirmed === true && Array.isArray(x.d.continuity_refs) && x.d.continuity_refs.length);
    const rest = arr.filter(x => !cont.includes(x));
    const take = quota[k];
    const takeCont = Math.min(cont.length, Math.max(1, Math.round(take * 0.3)));
    const step = Math.max(1, Math.floor(rest.length / Math.max(1, take - takeCont)));
    for (let i = 0; i < takeCont && i < cont.length; i += Math.max(1, Math.floor(cont.length / takeCont))) picked.push({ ...cont[i], bucket: k, continuity: true });
    for (let i = 0; picked.filter(p => p.bucket === k).length < take && i < rest.length; i += step) picked.push({ ...rest[i], bucket: k, continuity: false });
  }
  return LIMIT > 0 ? picked.slice(0, LIMIT) : picked;
}

async function analyze(item, cfg) {
  const buf = fs.readFileSync(item.abs);
  const mime = /\.png$/i.test(item.abs) ? 'image/png' : (/\.webp$/i.test(item.abs) ? 'image/webp' : 'image/jpeg');
  const body = {
    model: cfg.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url: `data:${mime};base64,${buf.toString('base64')}` } }] }],
    max_tokens: 1200, temperature: 0.2,
  };
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 150000);
  let res;
  try {
    res = await fetch(cfg.base_url.replace(/\/$/, '') + '/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.api_key },
      body: JSON.stringify(body), signal: ac.signal,
    });
  } finally { clearTimeout(timer); }
  const txt = await res.text();
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + txt.slice(0, 200));
  const json = JSON.parse(txt);
  const content = json.choices?.[0]?.message?.content || '';
  const clean = String(content).replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  let parsed = null;
  try { parsed = JSON.parse(clean); } catch (_) {
    const m = clean.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch (_) {} }
  }
  return { parsed, raw: content.slice(0, 1500), ms: Date.now() - t0, usage: json.usage || null };
}

async function main() {
  const cfgRow = q("SELECT id,name,base_url,api_key,model,default_model FROM ai_service_configs WHERE service_type='text' AND is_active=1 ORDER BY is_default DESC LIMIT 1")[0];
  const cfg = { ...cfgRow, model: cfgRow.default_model || (JSON.parse(cfgRow.model || '[]')[0]) };
  const samples = pickSamples();
  console.log('samples:', samples.length, samples.map(s => s.bucket + (s.continuity ? 'c' : '')).join(','));
  say('samples', samples.length, samples.map(s => s.bucket + (s.continuity ? 'c' : '')).join(','));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results = [];
  let idx = 0;
  const auditStmt = db.prepare("SELECT model, provider, ref_count, prompt FROM na_prompt_audit WHERE asset_id=? AND asset_type='人物站位' ORDER BY rowid DESC LIMIT 1");
  async function worker() {
    while (idx < samples.length) {
      const item = samples[idx++];
      const d = item.d;
      const audit = auditStmt.get(item.id) || {};
      const rec = {
        asset_id: item.id, project_id: item.project_id, name: d.name, bucket: item.bucket, continuity: item.continuity,
        expected: Number(d.expected_subject_count) || 0,
        ref_characters: d.ref_characters || [], ref_scene: d.ref_scene_name || '',
        ref_count: audit.ref_count ?? null, model: audit.model || '', provider: audit.provider || '',
        prompt: String(audit.prompt || '').slice(0, 4000),
        image_url: d.image_url,
      };
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const r = await analyze(item, cfg);
          rec.detect = r.parsed; rec.detect_raw = r.raw; rec.ms = r.ms; rec.usage = r.usage;
          const pc = Number(r.parsed?.person_count) || 0;
          const dup = Array.isArray(r.parsed?.duplicate_pairs) ? r.parsed.duplicate_pairs.filter(x => x && (x.similarity === 'high' || x.similarity === 'medium')) : [];
          rec.count_mismatch = !!r.parsed && pc !== rec.expected;
          rec.duplicate = !!(r.parsed && (r.parsed.same_person_twice === true || dup.length > 0));
          break;
        } catch (e) {
          rec.error = e.message;
          await new Promise(r => setTimeout(r, 3000));
        }
      }
      results.push(rec);
      say(`[${results.length}/${samples.length}]`, rec.asset_id, 'exp=' + rec.expected, 'pc=' + (rec.detect && rec.detect.person_count), 'dup=' + rec.duplicate, 'mismatch=' + rec.count_mismatch, 'err=' + (rec.error || ''));
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  const out = { created_at: new Date().toISOString(), detector: { model: cfg.model, config: cfg.name }, samples: results };
  fs.writeFileSync(path.join(OUT_DIR, 'baseline.json'), JSON.stringify(out, null, 1));
  // 汇总
  const ok = results.filter(r => r.detect);
  const dup = ok.filter(r => r.duplicate);
  const byBucket = {};
  for (const r of ok) {
    byBucket[r.bucket] = byBucket[r.bucket] || { total: 0, dup: 0, mismatch: 0 };
    byBucket[r.bucket].total += 1;
    if (r.duplicate) byBucket[r.bucket].dup += 1;
    if (r.count_mismatch) byBucket[r.bucket].mismatch += 1;
  }
  const byCont = {};
  for (const r of ok) {
    const k = r.continuity ? 'cont' : 'plain';
    byCont[k] = byCont[k] || { total: 0, dup: 0 };
    byCont[k].total += 1; if (r.duplicate) byCont[k].dup += 1;
  }
  const byModel = {};
  for (const r of ok) {
    const k = (r.model || 'unknown');
    byModel[k] = byModel[k] || { total: 0, dup: 0 };
    byModel[k].total += 1; if (r.duplicate) byModel[k].dup += 1;
  }
  const byRef = {};
  for (const r of ok) {
    const k = String(r.ref_count == null ? 'unknown' : r.ref_count);
    byRef[k] = byRef[k] || { total: 0, dup: 0 };
    byRef[k].total += 1; if (r.duplicate) byRef[k].dup += 1;
  }
  const summary = {
    total: ok.length, failed: results.length - ok.length,
    dup: dup.length, dup_rate: ok.length ? +(dup.length / ok.length * 100).toFixed(1) : 0,
    mismatch: ok.filter(r => r.count_mismatch).length,
    byBucket, byCont, byModel, byRef,
    avg_ms: ok.length ? Math.round(ok.reduce((s, r) => s + (r.ms || 0), 0) / ok.length) : 0,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'baseline-summary.json'), JSON.stringify(summary, null, 1));
  console.log('\nSUMMARY', JSON.stringify(summary, null, 1));
}
main().catch(e => { console.error(e); process.exit(1); });
