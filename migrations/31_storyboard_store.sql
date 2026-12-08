-- 分镜数据持久化（/api/storyboard）：按项目保存每集分镜与版本号
CREATE TABLE IF NOT EXISTS na_storyboards (
  project_id TEXT PRIMARY KEY,
  episodes TEXT NOT NULL DEFAULT '{}',
  episode_rev TEXT NOT NULL DEFAULT '{}',
  inherited_prompt TEXT NOT NULL DEFAULT '',
  deleted_episodes TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT
);
