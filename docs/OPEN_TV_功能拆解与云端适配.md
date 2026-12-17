# OpenTV 功能拆解 · 本地到云端适配 · 路线对比

> 范围：本任务实际落地的是你选定的两组能力 —— **画布 DAG 与 MCP 工具集**、**模板库与 3D 白盒预演**。
> 「云合成与字幕（FFmpeg）」「多轨时间线与多 Take」不在本次选定范围，但 Take 存储与运行记录已一并建好（见第 5 节）。

---

## 1. 功能拆解（最小单元）

### 1.1 画布 DAG 批量执行

| 单元 | 原理 | 输入 | 输出 | 依赖 | 资源占用 |
| --- | --- | --- | --- | --- | --- |
| 图文档校验 | 节点类型白名单 + 连线关系白名单 + 环检测（DFS 三色标记） | `document{nodes[],edges[]}` | 规整后的文档或 400 | 复用 `freeCanvas/document.js` 的类型与连线上限 | 纯 CPU，200 节点/400 连线，耗时 < 10ms |
| 拓扑规划 | 把「请求节点」展开为上游闭包，按最长路径分层 | `nodeIds[]` 或 `all:true` | `plan[{nodeId,type,level}]` | 无 | < 5ms |
| 运行编排 | 逐层串行/受控并发执行；取消在层间与层内检查 | plan | `na_canvas_runs` + `na_canvas_run_nodes` | SQLite 写 | 每次状态回写 < 1ms |
| 实体锁 | 把 `lock=true` 的上游角色/场景/道具描述拼进下游提示词 | 图 + `entity_locks` | 增强后的 prompt | 无 | < 2ms |
| 节点执行 | 文本节点走 `aiClient.generateText`；图片/视频/音频走可插拔 executor | 节点 + prompt | 状态 + `job_ref` + take | 我方通道池 | 文本 1 次调用约 2–15s；媒体默认不执行 |
| 取消 | 把运行置 `cancelling`，执行器在下一个检查点停止，未开始节点标 `cancelled` | run_id | 状态 | 无 | 即时 |
| 并发闸门 | 全局与账号级活动运行数上限（默认 2 / 1） | — | 超限 400 | 无 | 无 |

### 1.2 MCP 工具集

- 传输：HTTP + JSON-RPC 2.0（`POST /api/mcp`），实现 `initialize` / `notifications/initialized` / `ping` / `tools/list` / `tools/call`，`tools/call` 返回 `content[].text`。
- 鉴权：`Authorization: Bearer <令牌>`，令牌为 `nsg_` + 48 位十六进制，**只存 SHA-256**，创建时明文仅返回一次。
- 工具（13 个）：`canvas_graph_list` / `canvas_graph_get` / `canvas_graph_create` / `canvas_graph_apply_ops` / `canvas_graph_run` / `canvas_run_get` / `canvas_run_cancel` / `canvas_takes_list` / `template_list` / `template_instantiate` / `project_list` / `credit_balance` / `previz_set_list`。
- 全部工具强制以令牌所属 `account_id` 为作用域；他人的 `graph_id` 一律「不存在」。

### 1.3 模板库

- 结构：`{id, version, name, description, category, aspect_ratio, tags, nodes[], edges[], entity_locks}`。
- 内置 3 套（原创）：竖屏短剧 3 镜开场钩子（13 节点/18 连线）、角色资产锁定定妆图（3/2）、漫改四格分镜转动态（12/14）。
- 实例化：新建一张画布图（不动模板本身），记录 `na_template_instances`，模板版本随实例留档。

### 1.4 3D 白盒预演

| 单元 | 原理 | 资源 |
| --- | --- | --- |
| 场景数据 | 纯 JSON：地面尺寸、立方体（道具/墙）、演员站位（X/Z） | 每场景 < 2KB |
| 渲染 | **浏览器端** three.js（r160，MIT，1.27MB 静态文件），浏览器 GPU | 服务器 **0 CPU** |
| 机位预设 | 正面 / 反打 / 俯拍 / 侧面 + 拖拽环绕 | 前端计算 |
| 快照 | `canvas.toBlob` → `POST /api/previz/snapshots`（限 8MB，仅 PNG/JPEG）→ 随机文件名落 `uploads/previz/<account>/`，可选记入画布图 take | 单张约 100–400KB |
| 自定义场景 | `POST /api/previz/sets`（≤64KB）按账号存储 | SQLite |

> 明确未做：服务端 3D 渲染 / GLB 导出 / Sculta 建模。原因见第 6 节。

---

## 2. 本地到云端差异清单（逐项适配方案）

| 维度 | OpenTV 本地做法 | 我方云端做法（已实现） |
| --- | --- | --- |
| 文件存储 | 本项目文件夹 `assets/`、`data/storage/...` | 沿用 `uploads/` + `/static` 直链；文件名随机（`previz-<ts>-<rand>.png`）；目录按 `account_id` 白名单字符归一；**不接受客户端指定路径**，无 `..` 拼接面 |
| 数据存储 | `project.json` + 本地 canvas 文件 | 全部进 SQLite（`na_canvas_*` 等 7 张新表），每张表带 `account_id`（`na_canvas_run_nodes` 通过 `run_id` 归属），写入前校验归属 |
| 用户与权限 | 单用户桌面应用 | 全部接口走现有 `siteUser` / `requestContext`；无登录 401；他人资源 404；**MCP 令牌只映射到一个 account** |
| API 密钥 | `~/.opentv` 明文 + 自带 Key | 不引入；节点执行统一走我方通道池（`aiClient`），前端与日志不出现密钥 |
| 任务执行 | 本地同步 + 进程内 job | 运行记录入库；`POST /run` 立即返回 `run_id`，后台执行并按节点回写状态；**服务重启后运行记录仍可查**（状态为 running 的会被后续上线的人为标记，不做自动续跑，见残余风险） |
| 计费 | BYOK，无计费 | 新功能**默认不扣费**：`media_execution=false`，图片/视频/音频节点只编排不调用；`estimateCredits` 只读 `global_settings.canvas_graph.pricing`，未配置时返回 `null` 并提示「价格待确认」。**未改动任何现有积分规则** |
| 本地依赖 | FFmpeg、Sculta（npx）、Electron | 服务器无 ffmpeg、无 Rust、无 GPU：本次功能**不需要**任何本地二进制；3D 放浏览器；合成类需求留待第 6 节 |
| 前端 | Electron + React 无限画布 | 新增单页 `/previz`，深色主题变量与站内一致（`--bg/--panel/--text/--accent`），窄屏单列、宽屏左右分栏，文字对比度 ≥ 4.5:1 |
| 并发与限流 | 不限并发（本机） | 运行：全局 2 / 账号 1；写操作 120 次/分/账号；运行 30 次/分；MCP 240 次/分；令牌创建 10 次/分 |

---

## 3. 集成点设计

### 3.1 挂载位置（关键约束）

`src/routes/naApi.js` 末尾有 `router.all('/*')` 兜底（未知 GET 返回 `[]`，其余返回 `ok`）。因此新路由**必须挂在 naApi 之前**，否则新接口会被静默吞掉。本次在 [app.js](file:///opt/northaigc/app/src/app.js) 中把新路由插在 `createNaApiRouter` 之前，仅 8 行补丁。

### 3.2 新增数据表（`migrations/33_canvas_graph.sql`，可重复执行）

| 表 | 作用 | 关键列 |
| --- | --- | --- |
| `na_canvas_graphs` | 画布图 | `account_id, project_id, document, entity_locks, revision` |
| `na_canvas_runs` | 运行记录 | `account_id, graph_id, status, scope, options, summary` |
| `na_canvas_run_nodes` | 节点级状态 | `run_id, node_id, level, status, job_ref, error` |
| `na_canvas_takes` | 多版本结果 | `account_id, graph_id, node_id, kind, url, meta` |
| `na_template_instances` | 模板实例留档 | `account_id, template_id, template_version, graph_id` |
| `na_api_tokens` | MCP 令牌 | `account_id, token_hash, prefix, revoked_at` |
| `na_previz_sets` | 自定义 3D 场景 | `account_id, name, spec` |

未新增/修改任何既有表的列；`DROP` 语句写在文件头注释里（SQL 内无分号注释，避免现有迁移切分器误切）。

### 3.3 新增接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/api/canvas-graphs` | 列表 / 新建（可带 `template_id` 直接实例化） |
| GET/PATCH/DELETE | `/api/canvas-graphs/:id` | 读 / 存（带 `revision`）/ 删（连带 takes、runs、实例记录） |
| POST | `/api/canvas-graphs/:id/ops` | 批量增量操作（≤40 步，整批原子） |
| POST | `/api/canvas-graphs/:id/run` | 启动运行（`node_ids` 或 `all:true`，`dry_run`） |
| GET | `/api/canvas-graphs/:id/runs`、`/takes` | 运行历史 / 多版本 |
| GET/POST | `/api/canvas-runs/:id`、`/api/canvas-runs/:id/cancel` | 查 / 取消 |
| GET/POST | `/api/canvas-templates`、`/api/canvas-templates/:id/instantiate` | 模板目录 / 实例化 |
| GET/PUT | `/api/canvas-graph/settings` | 开关（读人人可用，写限引导账号或环境变量管理员） |
| GET/POST/DELETE | `/api/mcp-tokens`、`/api/mcp-tokens/:id` | 令牌管理 |
| POST/GET | `/api/mcp` | MCP JSON-RPC |
| GET/POST/DELETE | `/api/previz/sets`、`/api/previz/sets/:id` | 3D 场景 |
| POST | `/api/previz/snapshots` | 预演快照（multipart） |
| GET | `/previz` | 3D 白盒预演页面（需登录） |

### 3.4 复用的既有能力

- 图原语：`src/services/freeCanvas/document.js`（节点类型、连线合法性、成环判断）——沿用而非另造，保证与既有画布语义一致；
- 账号隔离：`requestContext.currentAccountId()` + `req.siteUser`（multipart 会丢 ALS，已做兜底）；
- 文本模型调用：`src/services/aiClient.generateText`；
- 静态资源：`/static` + `uploads/`；
- 开关存储：`global_settings`（现仅 `channel_pool_enabled` 一行，新增 `canvas_graph` 一行，不覆盖）。

### 3.5 复用但**未改动**的

`naApi.js`（626KB）、`freeCanvas/*`、`imageService`/`videoService`/`ttsService` 全部零改动。

---

## 4. 三种实现路线对比

| 维度 | A 直接移植 | **B 借鉴设计自行重写（采用）** | C 独立微服务 |
| --- | --- | --- | --- |
| 许可证 | 可行但需保留 NOTICE 并说明修改 | 最干净（无代码复制） | 最干净 |
| 与现有用户/积分打通 | 需重写其账号、钱包、通道池（几乎重做） | 原生复用 | 需跨服务鉴权与对账 |
| 2C2G 资源 | 需 Electron/Node22/Hono + ffmpeg + Rust 工具链 | 纯 Node，增量约 200KB 代码 | 多一个进程，内存 +80MB 起 |
| 工期 | 最长（适配桌面假设） | 中 | 长（联调 + 运维） |
| 风险 | 高（模板素材侵权、npx 执行、桌面 API） | 低 | 中（分布式一致性、部署复杂） |
| 结论 | 不采用 | **采用** | 留待 FFmpeg 合成类需求时采用 |

**推荐理由**：OpenTV 的价值在交互设计与数据模型，不在可直接复用的业务代码；其账号、计费、存储假设与我方完全相反。重写 4 个模块的核心（图模型/拓扑/模板/工具表）成本远低于改造其 15 万行 TS + Electron。

---

## 5. 分阶段计划与本次完成度

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| P0 | 许可证/供应链审查、功能拆解、适配表 | ✅ 本文档 |
| P1 | 7 张表 + 图模型 + 拓扑 + 运行编排 + 取消 + 实体锁 | ✅ 已上线（默认关闭） |
| P1 | 模板库（3 套原创）+ 实例化 | ✅ |
| P1 | MCP 13 工具 + 令牌 | ✅ |
| P1 | 3D 白盒预演（浏览器渲染 + 快照入库） | ✅ |
| P1 | 多版本 take 存储 | ✅（写入侧；切换/对比 UI 在 P2） |
| P2（未做） | 图片/视频/音频节点真正执行 | ⏸ 需要把 `naApi` 的生图/生视频能力抽成 service，或做带会话的内网调用；按「不改核心大文件」原则暂缓 |
| P2（未做） | 无限画布前端（拖拽编排 UI） | ⏸ 现有画布页是 1:1 原站页面，前端改造量大，需要你确认视觉方案 |
| P3（未做） | FFmpeg 云合成 / 字幕 / 混音 | ⏸ 服务器无 ffmpeg，2C2G 转码需独立 worker + 队列，属新增资源决策 |

---

## 6. 资源评估与成本

**实测（生产 2C2G，同一台机器）**

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| 部署后 north-api 健康检查 | `/health` 200、`/api/models/capabilities` 200 | 部署脚本实测 |
| pm2 重启次数 | 443 → 444（+1，即本次部署） | 无额外抖动 |
| 6 节点 DAG（dry_run） | 创建到 `succeeded` < 3 秒 | 无模型调用 |
| 新增静态文件 | three.module.js 1.27MB + previz.html 12KB | 一次性 |
| 新增代码 | 约 2,000 行（含测试） | — |
| 数据库增量 | 每张画布图约 2–8KB；每次运行约 1–2KB | SQLite，可忽略 |
| 3D 渲染 | 服务器 0 CPU（浏览器执行） | 快照上传单张 100–400KB |
| 内存 | 新模块常驻 < 5MB（Node 模块 + 少量索引） | 无缓存堆积 |

**新增费用**

- 模型调用：**0 元**（`media_execution=false`；自动化测试全部 `dry_run`）。
- 存储：快照按用户实际使用增长，单张 < 0.5MB，无固定成本。
- 流量：three.js 1.27MB 仅首次加载（浏览器缓存），按 1000 次访问约 1.3GB。
- 服务器：不需要升级配置；若 P2 要做真实生图/生视频，沿用现有通道池与批量队列，无新增机器。
- 唯一潜在新增成本：若未来启用 `media_execution`，每张图/每段视频按现有通道单价计费（价格待你定价，代码已留 `pricing` 配置位，未配置时不扣费）。
