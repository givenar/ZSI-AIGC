# 架构说明（补建基线版）

> 补建说明：服务器 `/opt/northaigc/app` 原先没有 `docs/` 目录，本文件依据**当前生产代码**（基线 `c93bfd1`，随本次功能提交 `3d1ef30`）反向整理。凡标注「实测」的结论都来自本机对生产库/接口的只读查证。

## 1. 运行时形态

| 项 | 现状 |
| --- | --- |
| 正式站 | https://northaigc.cn（Nginx → 127.0.0.1:5679） |
| 进程（pm2） | `north-api`（:5679，主站 + 管理后台）、`north-admin`（:5680，独立管理端）、`north-config`（配置/提示词服务） |
| Node | v22.22.1 |
| 数据库 | SQLite（better-sqlite3），**运行时真实路径 `/opt/northaigc/data/db/drama_generator.db`**（由 pm2 环境变量 `NA_DB_PATH` 指定）。`/opt/northaigc/app/data/drama_generator.db` 是历史遗留副本，**不是运行库**（实测两者内容不同，写错库会静默无效） |
| 存储 | `NA_STORAGE_PATH=/opt/northaigc/data/storage` + `data/uploads`（`/static` 直链） |
| 机器 | 2 vCPU / 2GB（常驻约 750–820MB）/ 磁盘 39GB（已用 23GB）；**未安装 ffmpeg** |

## 2. 请求链路（`src/app.js`）

```
请求
 ├─ 品牌替换 / 原站代理（仅 NA_SELF_HOSTED=0 时启用，默认关闭）
 ├─ express.json / urlencoded / cors
 ├─ 静态：/static（storageRoot，再挂 uploads）
 ├─ apiLog 入站日志
 ├─ siteAuth.accountFromRequest → requestContext.runWithUser(ALS)   ← 账号上下文的唯一来源
 ├─ 页面登录门禁（/、/login、/api、/static、/admin 等放行）
 ├─ /api      → siteAuth 路由（登录/注册/充值/兑换/反馈）
 ├─ /api/v1   → setupRouter（旧版 drama/资产/分镜链路）
 ├─ /api      → 画布 DAG / 模板 / MCP / 预演（本次新增，**必须在 naApi 之前**）
 ├─ /api      → createNaApiRouter（自建主链路，末尾 router.all('/*') 兜底）
 ├─ /admin    → 管理后台
 ├─ 本地页面   → /home /novel /script /asset-gen /storyboard /video-local.html /projects /skills /previz
 └─ 前端 dist → 兜底 SPA
```

**顺序约束**：`naApi` 末尾的 `router.all('/*')` 会把未匹配的 `/api/*` 吞掉（GET 返回 `[]`，其它返回 `ok`）。任何新增 `/api` 路由都必须挂载在它之前。

## 3. 数据层

- `src/services/naApiStore.js`：主链路数据层（项目、钱包、积分、任务队列、工作台状态）。账号来自 `requestContext`，`na_projects.account_id` 在启动时由 `ensureAllColumns` 兜底补列。
- `src/db/migrate.js`：启动时按文件名顺序执行 `migrations/*.sql`，按 `;` 切分语句，忽略 `duplicate column` / `already exists`。
- 关键既有表：`na_projects`、`na_jobs`、`na_submit_queue`、`na_wallet`、`credit_ledger`、`na_canvas_storyboards`、`na_extracted_assets_v2`、`assets`、`app_users`、`site_sessions`、`global_settings`。
- 登录态：Cookie `na_site_token` → `site_sessions(token,user_id,expires_at,created_at)`。

## 4. 本次新增

### 4.1 模块

```
src/services/canvasGraph/
  model.js      图文档校验（类型/连线白名单、环检测）、拓扑分层、实体锁
  store.js      账号隔离 CRUD、开关（global_settings）、运行/节点状态、take、令牌、预演场景
  ops.js        批量增量操作（add_node/update_node/connect/disconnect/move_node/delete_node）
  templates.js  3 套原创内置模板
  runner.js     执行器（分层执行、取消、并发闸门、dry_run、预估积分）
  mcp.js        MCP 工具表与 JSON-RPC 分发（13 工具）
src/routes/canvasGraph.js   HTTP 接入（鉴权/开关/限流/快照上传）
src/public/previz.html      three.js 浏览器端 3D 白盒预演
src/public/vendor/three/    three.module.js r160（MIT）
migrations/33_canvas_graph.sql  7 张新表
tests/e2e/canvas-graph.mjs      37 项端到端测试
```

### 4.2 数据表

见 `docs/OPEN_TV_功能拆解与云端适配.md` 第 3.2 节。全部带 `account_id`（`na_canvas_run_nodes` 通过 `run_id` 归属），删除画布图时级联清理 takes / runs / 实例记录。

### 4.3 开关与配置

`global_settings` 键 `canvas_graph`：

```json
{
  "enabled": true,
  "allowlist": ["acc_northaigc_local"],
  "media_execution": false,
  "max_global_concurrency": 2,
  "max_per_account": 1,
  "run_timeout_ms": 600000,
  "bootstrap_account": "acc_northaigc_local"
}
```

- `enabled=false` → 所有新接口 403（默认值）。
- `allowlist` 为空且 `enabled=true` → 全量放开。
- `media_execution=false` → 图片/视频/音频节点只编排、不调用模型、不扣费。
- 写开关的权限：环境变量 `NA_CANVAS_ADMIN_ACCOUNTS`（逗号分隔）或首次配置账号（`bootstrap_account`）。

### 4.4 账号上下文注意点

`multer` 解析 multipart 时会丢失 AsyncLocalStorage 上下文。新路由统一按 `req.siteUser → ALS → Cookie` 的优先级取账号，`/api/previz/snapshots` 已验证。

## 5. 已知问题（非本次引入，供后续排期）

| 编号 | 现象 | 位置 | 影响 |
| --- | --- | --- | --- |
| K-1 | 启动日志出现 `恢复重启遗留任务失败 no such column: account_id` | `taskService` / `videoService` 的重启恢复逻辑 | 只在 DB 中存在遗留任务时触发；生产当前日志未见，属潜在缺陷 |
| K-2 | 文档提到的 `tests/e2e/smoke.mjs`（16 项冒烟）**在服务器上不存在** | `tests/` | 上线前必跑清单的第 3 节实际无法执行，需要补建 |
| K-3 | 双 DB 文件（运行库 / 历史副本）容易写错 | 见第 1 节 | 本次已踩到一次（开关写入了历史副本），已在文档与脚本中固定真实路径 |
| K-4 | `north-api` 历史累计重启 443 次（OOM 主因见 BUG-002） | — | 新功能的运行编排已做并发上限，避免加剧 |
| K-5 | 管理后台与主站共用库但独立进程 | pm2 三进程共用 SQLite | 历史架构；新表只由主站写入 |
