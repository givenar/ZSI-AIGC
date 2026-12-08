-- 小说原文持久化（/api/novel）：与项目一一对应，供转剧本任务按段读取
CREATE TABLE IF NOT EXISTS na_novels (
  project_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  updated_at TEXT
);
