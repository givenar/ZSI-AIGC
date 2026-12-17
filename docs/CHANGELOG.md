# CHANGELOG

> 补建说明：本文件原不存在（服务器仓库没有 `docs/`、也没有 CHANGELOG）。以下从本次交付开始记录；更早的历史见服务器 `git log`。

## 2026-12-17（二）· 媒体节点接入 naApi 真实生成能力

**提交**：`e9ab1f8`　**备份**：`/opt/northaigc/backups/canvas-media-20261217-142509`
**开关**：`media_execution` 仍为 `false`（代码就绪，等你把开关打开即生效）

### 新增

- `src/services/canvasGraph/mediaExecutors.js`
  - 生图：`imageClient.createAndGenerateImage`（与 `/api/generate-asset-image` 同源），轮询 `image_generations` 取图，5 分钟超时；
  - 视频：`videoService.createGeneration` + `getById`（与 `/api/videos/generate` 同源），12 分钟超时；上游 image 节点产物自动作为首帧；
  - 音频：明确返回「暂不支持」（站点 `/api/voice-library` 为空，无独立配音通道）。
- `src/services/canvasGraph/billing.js`：复用 `na_wallet` / `credit_ledger` / `image_billing`，`ref = canvas:<run_id>:<node_id>` 幂等扣费（重跑不重复扣），失败/超时/取消必退款。
- `tests/e2e/canvas-media-live.mjs`：真实调用测试（默认只跑 1 张图，2 积分；视频需显式 `NA_MEDIA_VIDEO=1`）。

### 变更

- `src/services/canvasGraph/runner.js`：媒体节点执行时带上「上游 image 节点的结果」作为视频首帧；兼容执行器返回 `jobRef`。
- `src/routes/canvasGraph.js`：注入 executors（REST 与 MCP 两条入口共用）。
- `src/routes/naApi.js`：**仅新增一行导出** `videoCostCredits`（保证画布视频与站内视频同价），既有逻辑零改动。
- 修复 `3b026d8`：媒体节点成功后原本会写两条 take（executor 与上层各写一次），已改为只由上层写一条。

### 验证

- 预发实例：原 37 项回归 **37/37 通过**（`dry_run`）。
- 真实生图：请求已正确到达上游、进入 `image_generations(id=2755)`，但上游返回 **429 `no available image quota`**（通道额度耗尽），节点按设计判失败并**全额退款**（余额 60 → 60，净扣 0）。
- 价格函数：`videoCostCredits('MiniMax-H3', 5, '720P') = 56.7` 积分（与站内一致）。
- 生产：`/health` 200、`/api/models/capabilities` 200、匿名 `/api/canvas-graphs` 仍 401。

### 回滚

```bash
cd /opt/northaigc/app && git revert e9ab1f8 && pm2 restart north-api --update-env
# 或文件级：cp /opt/northaigc/backups/canvas-media-20261217-142509/{naApi.js,canvasGraph.route.js,runner.js} 回原位，删 mediaExecutors.js / billing.js 后重启
```

### 启用方式

```sql
-- 打开媒体执行（只对灰度账号）
UPDATE global_settings SET value=json_set(value,'$.media_execution',json('true')) WHERE key='canvas_graph';
```

---

## 2026-12-17 · 画布 DAG / 模板库 / MCP 工具集 / 3D 白盒预演

**提交**：`3d1ef30`（分支 `fix/station-twin-faces`，部署前基线 `c93bfd1`）
**开关**：`global_settings.canvas_graph`，默认关闭；本次仅 `acc_northaigc_local` 灰度，`media_execution=false`
**备份**：`/opt/northaigc/backups/canvas-graph-deploy-20261217-131408`（含 `app.js`、`prod-db.sqlite`、基线哈希）

### 新增

- `migrations/33_canvas_graph.sql`：7 张新表（`na_canvas_graphs`、`na_canvas_runs`、`na_canvas_run_nodes`、`na_canvas_takes`、`na_template_instances`、`na_api_tokens`、`na_previz_sets`），全部 `IF NOT EXISTS`，未修改任何既有表。
- `src/services/canvasGraph/`：图模型（白名单校验 + 环检测 + 拓扑分层 + 实体锁）、账号隔离存储、批量增量操作、3 套原创模板、分层执行器（取消 / 并发闸门 / dry_run / 积分预估）、13 个 MCP 工具。
- `src/routes/canvasGraph.js`：`/api/canvas-graphs*`、`/api/canvas-templates*`、`/api/canvas-runs*`、`/api/canvas-graph/settings`、`/api/mcp-tokens*`、`/api/mcp`、`/api/previz/*`。
- `src/public/previz.html` + `src/public/vendor/three/`：浏览器端 three.js 3D 白盒预演（正面/反打/俯拍/侧面机位、演员站位、快照入库）。
- `tests/e2e/canvas-graph.mjs`：37 项真实 HTTP 端到端测试。

### 变更

- `src/app.js`：**8 行接入补丁** —— 新路由挂在 `createNaApiRouter` 之前（naApi 末尾 `router.all('/*')` 会吞掉未知 `/api` 路径）；新增 `/previz` 页面与 `/vendor/three` 静态目录。

### 未改动

- `src/routes/naApi.js`、`src/services/naApiStore.js`、`freeCanvas/*`、`imageService`/`videoService`/`ttsService`：零改动。
- 积分规则、扣费逻辑：零改动（新功能不扣费）。

### 验证

- 预发实例（生产机 + DB 副本 + 端口 5691）：`tests/e2e/canvas-graph.mjs` **37/37 通过**，全程 `dry_run`，零模型费用。
- 生产探针账号验证：模板实例化 201、DAG 运行 `succeeded`、快照 201 且可直读、MCP `tools/list` 13 个、无令牌 401；验证后已清理探针账号与其数据。
- 生产健康检查：`/health` 200、`/api/models/capabilities` 200；`pm2` restarts 443 → 444。

### 回滚

```bash
cd /opt/northaigc/app && git revert 3d1ef30 && pm2 restart north-api --update-env
```

代码回滚后：删表（确认无数据后执行）

```sql
DROP TABLE IF EXISTS na_canvas_run_nodes, na_canvas_runs, na_canvas_takes, na_canvas_graphs,
  na_template_instances, na_api_tokens, na_previz_sets;
DELETE FROM global_settings WHERE key='canvas_graph';
```

文件级兜底：`cp /opt/northaigc/backups/canvas-graph-deploy-20261217-131408/app.js /opt/northaigc/app/src/app.js` 后重启，并删除 `src/services/canvasGraph`、`src/routes/canvasGraph.js`、`src/public/previz.html`、`src/public/vendor`。

### 已知限制

- 图片/视频/音频节点**不真正执行**（`media_execution=false`），只做编排与校验；真实执行需把 `naApi` 的多模态能力抽成 service（见待决策 D-9）。
- 无限画布前端（拖拽编排）未做；当前通过 REST / MCP / 模板实例化操作图。
- FFmpeg 云合成与字幕未包含在本次范围（服务器无 ffmpeg）。
