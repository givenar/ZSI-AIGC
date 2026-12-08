#!/usr/bin/env node
/**
 * NorthAIGC 小说转剧本任务队列迁移脚本
 *
 * 作用：给 na_jobs 增加服务端队列所需字段（状态机 / 顺序 / 重试 / 心跳 / 计费）。
 *       存量任务 queue_state 留空，按旧 status 兼容读取，不会重置任何历史结果。
 *
 * 特性：幂等（重复执行安全）、可回滚（--rollback 删本次新增列）、可预演（--dry-run）、不删数据。
 *
 * 用法：
 *   node migrate-novel-queue.js [数据库路径] [--dry-run|--rollback]
 * 默认数据库路径：data/drama_generator.db
 */
'use strict';

const path = require('path');
const fs = require('fs');

const args = process.argv.slice(2);
const flag = args.find((a) => a.startsWith('--')) || '';
const dryRun = flag === '--dry-run';
const rollback = flag === '--rollback';
const dbArg = args.find((a) => !a.startsWith('--'));
const DB_PATH = path.resolve(dbArg || path.join(__dirname, 'data', 'drama_generator.db'));

const JOB_COLS = [
  { name: 'queue_state', type: "TEXT NOT NULL DEFAULT ''" },
  { name: 'order_no', type: 'INTEGER NOT NULL DEFAULT 0' },
  { name: 'attempts', type: 'INTEGER NOT NULL DEFAULT 0' },
  { name: 'started_at', type: "TEXT NOT NULL DEFAULT ''" },
  { name: 'finished_at', type: "TEXT NOT NULL DEFAULT ''" },
  { name: 'heartbeat_at', type: "TEXT NOT NULL DEFAULT ''" },
  { name: 'cancel_reason', type: "TEXT NOT NULL DEFAULT ''" },
  { name: 'charged_credits', type: 'INTEGER NOT NULL DEFAULT 0' },
  { name: 'billing_refunded', type: 'INTEGER NOT NULL DEFAULT 0' },
  { name: 'queue_paused', type: 'INTEGER NOT NULL DEFAULT 0' },
];

function main() {
  if (!fs.existsSync(DB_PATH)) { console.error('数据库不存在：' + DB_PATH); process.exit(1); }
  const Database = require('better-sqlite3');
  const db = new Database(DB_PATH);
  console.log(`数据库：${DB_PATH}`);
  console.log(`SQLite：${db.prepare('select sqlite_version() v').get().v}；模式：${rollback ? '回滚' : dryRun ? '预演' : '执行'}`);
  const exists = (t) => !!db.prepare("select 1 from sqlite_master where type='table' and name=?").get(t);
  const cols = (t) => db.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);

  let changed = 0;
  const tx = db.transaction(() => {
    if (!exists('na_jobs')) { console.log('  [跳过] 表不存在：na_jobs'); return; }
    const cur = cols('na_jobs');
    // 回滚必须先删索引：SQLite 不允许 DROP COLUMN 被索引引用的列
    if (rollback) {
      for (const idx of ['idx_naj_queue', 'idx_naj_queue_acc']) {
        const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(idx);
        if (has) {
          console.log(`  [回滚] DROP INDEX ${idx}`);
          if (!dryRun) db.exec(`DROP INDEX IF EXISTS "${idx}"`);
          changed++;
        }
      }
    }
    for (const c of JOB_COLS) {
      if (rollback) {
        if (cur.includes(c.name)) {
          console.log(`  [回滚] ALTER TABLE na_jobs DROP COLUMN ${c.name}`);
          if (!dryRun) db.exec(`ALTER TABLE "na_jobs" DROP COLUMN "${c.name}"`);
          changed++;
        } else console.log(`  [跳过] 列不存在：na_jobs.${c.name}`);
        continue;
      }
      if (cur.includes(c.name)) { console.log(`  [跳过] 已存在：na_jobs.${c.name}`); continue; }
      console.log(`  [执行] ALTER TABLE na_jobs ADD COLUMN ${c.name} ${c.type}`);
      if (!dryRun) db.exec(`ALTER TABLE "na_jobs" ADD COLUMN "${c.name}" ${c.type}`);
      changed++;
    }
    if (!rollback && !dryRun) {
      try {
        db.exec('CREATE INDEX IF NOT EXISTS idx_naj_queue ON na_jobs(queue_state, order_no)');
        db.exec('CREATE INDEX IF NOT EXISTS idx_naj_queue_acc ON na_jobs(account_id, queue_state)');
        console.log('  [执行] 创建队列索引');
      } catch (e) { console.log('  [警告] 索引创建失败：' + e.message); }
    }
  });
  tx();
  db.close();
  console.log(`\n完成：${dryRun ? '预演未改库' : rollback ? '已回滚' : '已执行'}，变更 ${changed} 处。`);
}
main();
