-- 33_canvas_graph.sql
-- 画布 DAG 工作流 / 模板库 / MCP 工具集 / 3D 白盒预演
-- 可重复执行，全部使用 CREATE TABLE IF NOT EXISTS 与 CREATE INDEX IF NOT EXISTS
-- 回滚（确认无数据后手工执行）：DROP TABLE na_canvas_run_nodes na_canvas_runs na_canvas_takes na_canvas_graphs na_template_instances na_api_tokens na_previz_sets
-- 本迁移不修改任何既有表结构，不触碰存量数据

CREATE TABLE IF NOT EXISTS na_canvas_graphs (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL,
  project_id   TEXT NOT NULL DEFAULT '',
  title        TEXT NOT NULL DEFAULT '',
  document     TEXT NOT NULL DEFAULT '{}',
  entity_locks TEXT NOT NULL DEFAULT '{}',
  revision     INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_na_canvas_graphs_account ON na_canvas_graphs(account_id, updated_at);

CREATE TABLE IF NOT EXISTS na_canvas_runs (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  graph_id    TEXT NOT NULL,
  project_id  TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'queued',
  scope       TEXT NOT NULL DEFAULT '',
  options     TEXT NOT NULL DEFAULT '{}',
  summary     TEXT NOT NULL DEFAULT '',
  error       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT '',
  finished_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_na_canvas_runs_account ON na_canvas_runs(account_id, created_at);

CREATE INDEX IF NOT EXISTS idx_na_canvas_runs_status ON na_canvas_runs(status);

CREATE TABLE IF NOT EXISTS na_canvas_run_nodes (
  run_id      TEXT NOT NULL,
  node_id     TEXT NOT NULL,
  node_type   TEXT NOT NULL DEFAULT '',
  level       INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'queued',
  job_ref     TEXT NOT NULL DEFAULT '',
  error       TEXT NOT NULL DEFAULT '',
  started_at  TEXT NOT NULL DEFAULT '',
  finished_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (run_id, node_id)
);

CREATE TABLE IF NOT EXISTS na_canvas_takes (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  graph_id   TEXT NOT NULL,
  node_id    TEXT NOT NULL,
  run_id     TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL DEFAULT '',
  url        TEXT NOT NULL DEFAULT '',
  local_path TEXT NOT NULL DEFAULT '',
  meta       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_na_canvas_takes_node ON na_canvas_takes(account_id, graph_id, node_id, created_at);

CREATE TABLE IF NOT EXISTS na_template_instances (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL,
  template_id      TEXT NOT NULL,
  template_version TEXT NOT NULL DEFAULT '',
  graph_id         TEXT NOT NULL,
  project_id       TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_na_template_instances_account ON na_template_instances(account_id, created_at);

CREATE TABLE IF NOT EXISTS na_api_tokens (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL,
  name         TEXT NOT NULL DEFAULT '',
  token_hash   TEXT NOT NULL UNIQUE,
  prefix       TEXT NOT NULL DEFAULT '',
  scopes       TEXT NOT NULL DEFAULT '',
  last_used_at TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT '',
  revoked_at   TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_na_api_tokens_account ON na_api_tokens(account_id, created_at);

CREATE TABLE IF NOT EXISTS na_previz_sets (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  name       TEXT NOT NULL DEFAULT '',
  spec       TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_na_previz_sets_account ON na_previz_sets(account_id, updated_at);
