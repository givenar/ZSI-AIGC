-- NorthAIGC 自有 API 数据层：替代原站 /api/*，完全本地存储，不依赖镜像。

-- 项目（原站 /api/projects）
CREATE TABLE IF NOT EXISTS na_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '未命名视频项目',
  creative_state TEXT,
  settings TEXT,
  created_at TEXT,
  updated_at TEXT
);

-- 剧本（原站 /api/script）
CREATE TABLE IF NOT EXISTS na_scripts (
  project_id TEXT PRIMARY KEY,
  content TEXT NOT NULL DEFAULT '',
  script_episodes TEXT NOT NULL DEFAULT '{}',
  script_version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

-- 画布工作区状态（原站 /api/projects/:id/video-workbench-state）
CREATE TABLE IF NOT EXISTS na_workbench_state (
  project_id TEXT PRIMARY KEY,
  state TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

-- 提交队列（原站 /api/projects/:id/video-submit-queue）
CREATE TABLE IF NOT EXISTS na_submit_queue (
  project_id TEXT PRIMARY KEY,
  state TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

-- 提取出的资产（原站 /api/extracted-assets）—— JSON 整条存储，字段与原站对齐
CREATE TABLE IF NOT EXISTS na_extracted_assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  type TEXT,
  data TEXT NOT NULL,
  created_at TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_naea_project ON na_extracted_assets(project_id);

-- 资产库（原站 /api/asset-library）
CREATE TABLE IF NOT EXISTS na_asset_library (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT,
  group_name TEXT,
  category TEXT,
  source_asset_id TEXT,
  variant TEXT,
  storage TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_nal_group ON na_asset_library(group_name);

-- 自有资源（原站 /api/assets）—— 图片/视频/音频上传与生成产物
CREATE TABLE IF NOT EXISTS na_assets (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  name TEXT,
  url TEXT NOT NULL,
  mime_type TEXT,
  media_type TEXT,
  group_name TEXT,
  thumbnail_url TEXT,
  provider TEXT,
  provider_file_id TEXT,
  source_job_id TEXT,
  media_probe TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_naa_project ON na_assets(project_id);

-- 生成任务（原站 /api/jobs 与 /api/tasks/:id）
CREATE TABLE IF NOT EXISTS na_jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  kind TEXT,
  status TEXT,
  request TEXT,
  response TEXT,
  error TEXT,
  created_at TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_naj_project_kind ON na_jobs(project_id, kind);

-- 参考素材（原站 /api/references）
CREATE TABLE IF NOT EXISTS na_references (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  name TEXT,
  media_type TEXT,
  asset_id TEXT,
  url TEXT,
  description TEXT,
  data TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_nar_project ON na_references(project_id);

-- 额度账本（原站 /api/billing/summary、/api/credit/estimate）
CREATE TABLE IF NOT EXISTS na_wallet (
  account_id TEXT PRIMARY KEY,
  available_credits REAL NOT NULL DEFAULT 100000,
  updated_at TEXT
);

-- 提示词配置（原站 /api/project-prompt-config）
CREATE TABLE IF NOT EXISTS na_prompt_config (
  project_id TEXT PRIMARY KEY,
  config TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT
);

-- 通用键值配置（license / asset-prompt-config / queue policy 等）
CREATE TABLE IF NOT EXISTS na_config (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);
