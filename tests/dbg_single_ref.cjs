'use strict';
// 调试：单人参考图定位/裁剪/校验各步的真实输出
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const db = new Database('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const aiClient = require('../src/services/aiClient');
const refSvc = require('../src/services/stationRefImageService');
const log = { info() {}, warn() {}, error() {}, warnw() {}, errorw() {} };

(async () => {
  const row = db.prepare("select data from na_extracted_assets_v2 where json_extract(data,'$.name')='沈砚'").get();
  const a = JSON.parse(row.data);
  const abs = refSvc.localPathOf(a.image_url);
  console.log('image', a.image_url, abs, fs.existsSync(abs));
  const meta = await sharp(abs).metadata();
  console.log('size', meta.width, meta.height);
  const content = await aiClient.generateTextWithVision(db, log, 'text', '请按要求标注这张角色设定图。', refSvc.LOCATE_PROMPT, { localAbsPath: abs }, { max_tokens: 400, temperature: 0.1 });
  console.log('LOCATE_RAW', String(content).replace(/\s+/g, ' ').slice(0, 600));
  let box = null; try { box = JSON.parse(String(content).replace(/^```json\s*/i, '').replace(/```\s*$/i, '')); } catch (_) {}
  const b = box && box.front_full;
  if (b) {
    const W = meta.width, H = meta.height, pad = 0.015;
    const left = Math.max(0, Math.round((b.x - pad) * W));
    const top = Math.max(0, Math.round((b.y - pad) * H));
    const width = Math.min(W - left, Math.round((b.w + pad * 2) * W));
    const height = Math.min(H - top, Math.round((b.h + pad * 2) * H));
    console.log('CROP', { left, top, width, height });
    const out = '/tmp/dbg_shenyan_crop.png';
    await sharp(abs).extract({ left, top, width, height }).png().toFile(out);
    const v = await aiClient.generateTextWithVision(db, log, 'text', '请按要求审阅这张图。', refSvc.VERIFY_PROMPT, { localAbsPath: out }, { max_tokens: 200, temperature: 0.1 });
    console.log('VERIFY_RAW', String(v).replace(/\s+/g, ' ').slice(0, 400));
    fs.copyFileSync(out, '/opt/northaigc/backups/twin-eval/dbg_crop.png');
  }
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
