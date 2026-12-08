#!/usr/bin/env node
/**
 * NorthAIGC 创作设定迁移脚本（画幅/风格/背景/站位）
 *
 * 作用：给项目表增加创作设定字段，给资产/分镜记录增加风格版本字段，
 *       存量项目填默认值（画幅16:9、风格3d_anime快照、背景"遵循原文"、站位图）。
 *
 * 特性：
 *   - 幂等：重复执行安全，已存在的列会跳过。
 *   - 可回滚：--rollback 删除本次新增的列（SQLite 3.35+）。
 *   - 可预演：--dry-run 只打印计划，不改库。
 *   - 不删数据：只加列和回填默认值，不动任何已有内容。
 *
 * 用法：
 *   node migrate-creative-settings.js [数据库路径] [--dry-run|--rollback]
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

// 项目表新增字段：默认值（存量项目）
const PROJECT_COLS = [
  { name: 'aspect_ratio', type: "TEXT NOT NULL DEFAULT '16:9'" },
  { name: 'style_key', type: "TEXT NOT NULL DEFAULT '3d_anime'" },
  { name: 'style_snapshot', type: "TEXT NOT NULL DEFAULT ''" },
  { name: 'story_background', type: "TEXT NOT NULL DEFAULT '遵循原文'" },
  { name: 'storyboard_layout_mode', type: "TEXT NOT NULL DEFAULT 'station'" },
  { name: 'settings_version', type: "INTEGER NOT NULL DEFAULT 1" },
];
// 资产/分镜记录：风格标记字段
const CONTENT_COLS = [
  { table: 'na_extracted_assets_v2', name: 'style_key', type: "TEXT NOT NULL DEFAULT '3d_anime'" },
  { table: 'na_canvas_storyboards', name: 'style_key', type: "TEXT NOT NULL DEFAULT '3d_anime'" },
  { table: 'na_assets', name: 'style_key', type: "TEXT NOT NULL DEFAULT '3d_anime'" },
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
    const all = [
      ...PROJECT_COLS.map((c) => ({ table: 'na_projects', ...c })),
      ...CONTENT_COLS,
    ];
    for (const c of all) {
      if (!exists(c.table)) { console.log(`  [跳过] 表不存在：${c.table}`); continue; }
      const cur = cols(c.table);
      if (rollback) {
        if (cur.includes(c.name)) {
          console.log(`  [回滚] ALTER TABLE ${c.table} DROP COLUMN ${c.name}`);
          if (!dryRun) db.exec(`ALTER TABLE "${c.table}" DROP COLUMN "${c.name}"`);
          changed++;
        } else {
          console.log(`  [跳过] 列不存在：${c.table}.${c.name}`);
        }
        continue;
      }
      if (cur.includes(c.name)) { console.log(`  [跳过] 已存在：${c.table}.${c.name}`); continue; }
      console.log(`  [执行] ALTER TABLE ${c.table} ADD COLUMN ${c.name} ${c.type}`);
      if (!dryRun) db.exec(`ALTER TABLE "${c.table}" ADD COLUMN "${c.name}" ${c.type}`);
      changed++;
    }

    // 回填：存量项目的 style_snapshot 写入当时的默认档案快照（3d_anime）
    if (!rollback && !dryRun) {
      let preset = null;
      try {
        const raw = fs.readFileSync(path.join(__dirname, 'styles', 'presets.json'), 'utf8');
        const parsed = JSON.parse(raw);
        preset = parsed.styles.find((s) => s.key === parsed.default_key) || parsed.styles[0];
      } catch (_) {}
      if (preset) {
        const snap = JSON.stringify(preset);
        const n = db.prepare("UPDATE na_projects SET style_snapshot=? WHERE style_snapshot='' OR style_snapshot IS NULL").run(snap);
        console.log(`  [回填] ${n.changes} 个存量项目写入风格快照：${preset.name}`);
      } else {
        console.log('  [警告] 无法读取风格配置，style_snapshot 留空（运行时会自动回退默认风格）');
      }
    }
  });

  tx();
  db.close();
  console.log(`\n完成：${dryRun ? '预演未改库' : rollback ? '已回滚' : '已执行'}，变更 ${changed} 处。`);
}

main();
