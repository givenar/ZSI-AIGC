'use strict';
/**
 * 存量站位图「重复面孔」只标记脚本（分批 / 限速 / 可暂停）。
 *
 * 只做一件事：对已有站位图跑一次视觉检测，把结论写进资产的 face_check 字段。
 * 不删除、不覆盖、不重生成任何图片；不改用户隔离与积分；按账号分别处理。
 *
 * 用法：
 *   node tests/twin-face-backfill.cjs --limit=50 --sleep=1500
 *   node tests/twin-face-backfill.cjs --dry-run           # 只统计待检测数量
 *   node tests/twin-face-backfill.cjs --account=acc_xxx    # 只处理指定账号
 *   touch /tmp/twin-backfill.pause                        # 暂停（当前一张跑完后停下）
 *   rm /tmp/twin-backfill.pause                           # 继续
 * 结果：追加写入 /opt/northaigc/backups/twin-eval/backfill.jsonl，并打印汇总。
 */
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = process.env.NA_DB || '/opt/northaigc/data/db/drama_generator.db';
const OUT_DIR = '/opt/northaigc/backups/twin-eval';
const OUT_FILE = OUT_DIR + '/backfill.jsonl';
const PAUSE_FILE = '/tmp/twin-backfill.pause';

const args = {};
for (const a of process.argv.slice(2)) {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  if (m) args[m[1]] = m[2] === undefined ? true : m[2];
}
const LIMIT = Number(args.limit) || 0;
const SLEEP = args.sleep === undefined ? 1200 : Number(args.sleep) || 0;
const DRY = !!args['dry-run'];
const ACCOUNT = String(args.account || '');

const db = new Database(DB_PATH);
const log = {
  info() {}, warn() {}, error() {},
  warnw(...a) { console.log('[warn]', ...a); },
  errorw(...a) { console.log('[error]', ...a); },
};
const requestContext = require('../src/services/requestContext');
const stationFace = require('../src/services/stationFaceService');

function rowsToCheck() {
  const where = [
    "type='人物站位'",
    "json_extract(data,'$.image_url') IS NOT NULL",
    "coalesce(json_extract(data,'$.face_check.status'),'')=''",
  ];
  const params = [];
  if (ACCOUNT) { where.push('account_id=?'); params.push(ACCOUNT); }
  const sql = `SELECT id, account_id FROM na_extracted_assets_v2 WHERE ${where.join(' AND ')} ORDER BY account_id, updated_at ASC`
    + (LIMIT ? ` LIMIT ${LIMIT}` : '');
  return db.prepare(sql).all(...params);
}

function totalStations() {
  return db.prepare("SELECT count(*) c FROM na_extracted_assets_v2 WHERE type='人物站位' AND json_extract(data,'$.image_url') IS NOT NULL").get().c;
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rows = rowsToCheck();
  const total = totalStations();
  console.log(JSON.stringify({ 站位图总数: total, 本次待检测: rows.length, dry_run: DRY, account: ACCOUNT || '(全部)' }));
  if (DRY || !rows.length) return;

  let ok = 0; let failed = 0; let stopped = false;
  for (let i = 0; i < rows.length; i += 1) {
    if (fs.existsSync(PAUSE_FILE)) { stopped = true; console.log('检测到暂停文件，已停止（可删除 ' + PAUSE_FILE + ' 后重跑续做）'); break; }
    const row = rows[i];
    let result;
    try {
      result = await requestContext.runWithUser({ account_id: row.account_id || '' },
        () => stationFace.checkStation(db, log, row.id, { reason: 'backfill' }));
    } catch (e) {
      result = { ok: false, error: String(e && e.message || e) };
    }
    const fc = result && result.face_check ? result.face_check : {};
    const line = {
      at: new Date().toISOString(), asset_id: row.id, account_id: row.account_id,
      ok: !!result.ok, status: fc.status || '', internal_status: fc.internal_status || '',
      person_count: fc.person_count || 0, expected: fc.expected_count || 0,
      reasons: fc.reasons || [], error: (result && result.error) || '',
    };
    fs.appendFileSync(OUT_FILE, JSON.stringify(line) + '\n');
    if (result.ok) ok += 1; else failed += 1;
    if ((i + 1) % 10 === 0 || i === rows.length - 1) console.log(`进度 ${i + 1}/${rows.length} ok=${ok} failed=${failed}`);
    if (SLEEP) await new Promise((r) => setTimeout(r, SLEEP));
  }
  console.log(JSON.stringify({ 完成: ok, 失败: failed, 提前停止: stopped, 结果文件: OUT_FILE }));
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
