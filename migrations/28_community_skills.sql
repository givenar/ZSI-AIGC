-- 社区 Skill 库（从源站真实数据导入，非模拟数据）
CREATE TABLE IF NOT EXISTS community_skills (
  dir TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  cover_url TEXT,
  categories TEXT,
  version TEXT,
  uploader_name TEXT,
  activation_count INTEGER DEFAULT 0,
  like_count INTEGER DEFAULT 0,
  favorite_count INTEGER DEFAULT 0,
  share_count INTEGER DEFAULT 0,
  avg_rating REAL,
  rating_count INTEGER DEFAULT 0,
  ctime TEXT,
  mtime TEXT,
  review_status TEXT,
  local_available INTEGER DEFAULT 0,
  enabled INTEGER DEFAULT 1,
  detail_schema TEXT,
  plugin_summary TEXT,
  imported_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_cs_categories ON community_skills(categories);
CREATE INDEX IF NOT EXISTS idx_cs_name ON community_skills(name);
