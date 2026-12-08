#!/usr/bin/env node
/**
 * NorthAIGC 数据归属迁移脚本（多用户隔离 · 第二步）
 *
 * 作用：给核心业务表补 account_id 列与索引，历史数据统一归到
 *       acc_northaigc_local（即 north 测试账号），满足"账号不变、数据保留"。
 *
 * 特性：
 *   - 幂等：重复执行安全，已存在的列/索引会跳过。
 *   - 向后兼容：加列用 NOT NULL DEFAULT 'acc_northaigc_local'，
 *     历史行自动归属，现有不带 account_id 的查询不受影响。
 *   - 可回滚：--rollback 删除本次新增的列与索引（SQLite 3.35+）。
 *   - 可预演：--dry-run 只打印计划，不改库。
 *
 * 用法：
 *   node migrate-ownership.js [数据库路径] [--dry-run|--rollback]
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
const OWNER = 'acc_northaigc_local';

// 顶层资源表：项目/剧集/画布/任务本身。
// 子表冗余 account_id：便于直接按归属过滤，避免每次 join 顶层表。
const TABLES = [
  // —— 对话式 / 小说创作体系（顶层 na_projects）——
  'na_projects',
  'na_novel_messages', 'na_novel_requirements', 'na_novel_proposals',
  'na_scripts', 'na_storyboards', 'na_canvas_storyboards', 'na_workbench_state',
  'na_references', 'na_extracted_assets_v2', 'na_jobs', 'na_novels',
  'na_submit_queue', 'na_prompt_config',
  // —— 短剧创作体系（顶层 dramas）——
  'dramas', 'episodes', 'characters', 'scenes', 'props', 'storyboards',
  'video_generations', 'image_generations', 'video_merges', 'episode_characters',
  'frame_prompts', 'dreamman_blocks',
  // —— 视频画布与异步任务 ——
  'free_canvases', 'async_tasks',
  // —— 资产库 ——
  'assets', 'na_assets', 'na_asset_library',
  'character_libraries', 'scene_libraries', 'prop_libraries',
];

function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error('数据库不存在：' + DB_PATH);
    process.exit(1);
  }
  const Database = require('better-sqlite3');
  const db = new Database(DB_PATH);
  const ver = db.prepare('select sqlite_version() v').get().v;
  console.log(`数据库：${DB_PATH}`);
  console.log(`SQLite：${ver}；模式：${rollback ? '回滚' : dryRun ? '预演' : '执行'}`);

  const exists = (t) => !!db.prepare("select 1 from sqlite_master where type='table' and name=?").get(t);
  const cols = (t) => db.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);
  const idxName = (t) => `idx_${t}_account`;

  let changed = 0;
  const tx = db.transaction(() => {
    for (const t of TABLES) {
      if (!exists(t)) { console.log(`  [跳过] 表不存在：${t}`); continue; }
      const colList = cols(t);
      const hasCol = colList.includes('account_id');
      const hasIdx = !!db.prepare("select 1 from sqlite_master where type='index' and name=?").get(idxName(t));

      if (rollback) {
        if (hasIdx) { if (!dryRun) db.exec(`DROP INDEX IF EXISTS "${idxName(t)}"`); console.log(`  [回滚索引] ${idxName(t)}`); changed++; }
        if (hasCol) { if (!dryRun) db.exec(`ALTER TABLE "${t}" DROP COLUMN account_id`); console.log(`  [回滚列] ${t}.account_id`); changed++; }
        continue;
      }

      if (!hasCol) {
        if (!dryRun) {
          db.exec(`ALTER TABLE "${t}" ADD COLUMN account_id TEXT NOT NULL DEFAULT '${OWNER}'`);
        }
        console.log(`  [加列] ${t}.account_id  DEFAULT '${OWNER}'`);
        changed++;
      } else {
        console.log(`  [已有] ${t}.account_id`);
      }
      if (!hasIdx) {
        if (!dryRun) db.exec(`CREATE INDEX IF NOT EXISTS "${idxName(t)}" ON "${t}"(account_id)`);
        console.log(`  [建索引] ${idxName(t)}`);
        changed++;
      }
    }
  });

  // 事务始终执行以便打印每项计划/结果；真正的 DDL 在循环内由 !dryRun 保护。
  tx();

  console.log(`\n${dryRun ? '【预演】' : rollback ? '【回滚】' : '【完成】'}变更项：${changed}`);
  if (!dryRun && !rollback) {
    console.log(`历史数据归属：${OWNER}（north 测试账号），账号与现有数据均未改动。`);
  }
  db.close();
}

main();
