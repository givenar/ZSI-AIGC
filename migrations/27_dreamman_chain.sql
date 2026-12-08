-- 独立自建版链路工作区：保存小说→剧本→资产→分镜块的中间产物
CREATE TABLE IF NOT EXISTS dreamman_blocks (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  drama_id        INTEGER NOT NULL DEFAULT 0,
  episode_id      INTEGER,
  episode_number  INTEGER DEFAULT 1,
  style           TEXT DEFAULT '',
  script_text     TEXT,
  blocks_json     TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT,
  updated_at      TEXT
);

CREATE INDEX IF NOT EXISTS idx_dreamman_blocks_drama ON dreamman_blocks(drama_id);
