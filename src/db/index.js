const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

let db = null;

function getDb(config) {
  if (db) return db;
  const dbPath = config.path;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  db = new Database(dbPath, {
    verbose: config.type === 'sqlite' && process.env.DEBUG ? console.log : undefined,
  });
  // 数据库可能位于网络文件系统（CFS）上，WAL 依赖 mmap 共享内存，跨主机不安全，改用回滚日志模式。
  // 发布期间新旧容器并存时切换会被锁占用，故失败仅告警，待旧容器下线后重启即可完成切换。
  db.pragma('busy_timeout = 10000');
  try {
    db.pragma('journal_mode = DELETE');
  } catch (e) {
    console.warn('[db] 切换 journal_mode 失败（可能仍有其他实例占用）:', e.message);
  }
  try {
    console.log('[db] journal_mode =', db.pragma('journal_mode', { simple: true }));
  } catch (_) {}
  return db;
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = { getDb, closeDb };
