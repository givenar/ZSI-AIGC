# CHANGELOG

> 补建说明：本文件原不存在（服务器仓库没有 `docs/`、也没有 CHANGELOG）。以下从本次交付开始记录；更早的历史见服务器 `git log`。

## 2026-12-18（R8）· 视频提示词自动追加英文图片风格 + 参考图 media metadata is invalid

**分支**：`fix/video-prompt-refs`（基线 `911902b`）
**备份**：`/opt/northaigc/backups/qa-r8-video-20261218-120504`（naApi、style/video 服务、画布前端、`styles/presets.json`、`prompts.json`、`data/db/*.db`）
**报告**：`docs/轮次报告-R8-视频提示词与参考图.md`；缺陷：`docs/BUGS.md` BUG-029 / BUG-030

### 修复（问题 A：视频提示词被注入图片风格）

- `styles/presets.json`：三种风格新增 `video_style_fragment`（只描述画面质感/光影/镜头语言，不含定妆照、纯白背景、毛孔、三视图、still、masterpiece/best quality/highly detailed）。
- `src/services/styleService.js`：`PURPOSE_FIELDS.video` 清空（视频不再取 `image_prompt_prefix/suffix`）；新增 `videoStyleFragment()`（快照缺字段时按 key 回退当前档案 → 内置兜底，并二次过滤图片向词汇）。
- `src/services/videoPromptService.js`：重写为视频唯一拼装入口——`stripImageStyle()` 剥掉历史注入的英文前缀/中文资产风格段/质量标签；`composeVideoPrompt()` 只注入一次视频风格并按「用户原文 > 参考素材说明 > 风格片段」优先级裁剪（按句边界，不截半句）；`inspectVideoPrompt()` 增加图片向标签检查。
- `src/routes/naApi.js`：`/video/routed-generate` 不再调用 `styled('video')`，改用 `composeVideoPrompt`；`/project-asset-style?purpose=video` 只返回视频片段并下发 `strip_blocks` / `auto_style_enabled`；新增 `POST /api/video/preview-prompt`（不提交、不扣费）。
- 前端 `page_canvas.html` / `video-canvas.js` / `video-canvas.css`：提示词框只显示用户可编辑内容；下方只读标签「自动附加：仿真人·视频风格」，可查看全文；「自动附加」开关写入项目 `creative-state.video_auto_style`（默认开启）；新增「预览最终提交内容」弹窗（最终全文 + 字数 + 裁剪说明）。

### 修复（问题 B：content[N].image_url: media metadata is invalid）

- 根因：画布参考包里的 `reference://ref_x` 未被解析，被拼成 `https://站点/reference://ref_x`，上游取到 HTML → 报该错。
- `src/routes/naApi.js`：`absoluteMediaUrl` 增加 `reference://` → `na_references.url` 解析（按项目限权）。
- `src/services/referenceMediaService.js`：参考图统一预检与「模型读取版」转码（真实魔数/宽高/体积/可解码/非 HTML；WebP、带 alpha、CMYK、超大、极端比例、超体积 → JPEG sRGB 去 alpha/EXIF，必要时缩放或补边不裁切；原图不动）；解码像素上限 60MP、下载体积上限 25MB（服务器 2GB 内存，避免大图 OOM）。
- `/video/routed-generate`：提交前逐张预检，不合格直接拦截并指名 `@文件N（素材名）` + 原因 + 处理办法，不提交不扣费；`videoService` 对上游 `media metadata is invalid` 自动转码出错那一张并重试 1 次，仍失败则人话报错、可重试、失败不扣费。
- 能力表 `na_video_model_capabilities` 新增 `prompt_lang`、`style_fragment_max_chars` 列；`constraints.image_limits`（格式/最短边/最长边/比例范围/体积）与 `limits.image_spec` 随接口下发。老行只补空值，不改已有配置。

### 验证

- 单元 `tests/unit/video_prompt_r8.cjs`：10/10 通过（独立拼装函数存在性、无图片标签、只注入一次、可关闭、中文资产风格段整行剔除、按句裁剪、`content[N]` 索引换算）。
- 远程 `tests/e2e/video_prompt_r8.mjs`：29/29 通过（三风格、四种视频模式、预览字数、开关、拦截到 @文件N、不扣费、用户隔离）。
- 参考图故障注入 `tests/e2e/r8_ref_faults.cjs`（服务器上跑）：10/10 通过（WebP/alpha/CMYK/超大/极端比例自动转码放行；损坏/HTML/HEIC/缺失文件拦截且不扣费）。
- 真实镜头（project_dbb0f743c856881b15f5）：修复前 `content[2].image_url: media metadata is invalid`；修复后同一提示词与参考图提交**成功出片**（MiniMax-H3 768P 9s，扣 97.5 积分）。
- 冒烟 `tests/e2e/smoke.mjs`：20 项中 **19 通过**，唯一失败仍是「积分流水=余额」（流水接口只返回最近 50 条，测试自身局限，R7 起既有）。


## 2026-12-17（R7 热修）· 资产页因前端 ReferenceError 白屏/资产计数为 0

**现象**：项目「01」资产页显示「全部 0 / 人物 0 / 场景 0 / 道具 0」与「暂无资产」，但库里资产与图片都在。
**根因**：R7 给 `loadPromptConfig()` 加项目参数时引用了外部变量 `currentProjectId`，该变量在初始化阶段尚未声明，脚本抛 `ReferenceError: currentProjectId is not defined`，后续资产加载与按钮初始化全部中断。不是数据被删除。
**修复**：`src/public/page_asset-gen.html` 在函数内用 `meta[name="workflow-project-id"]` 自行取项目 id（`styleProjectId`），不再依赖外部变量。
**验证**：huang1 登录进入 `project_2a332f47fd0621ceef0b`，页面显示 全部 14 / 人物 6 / 场景 3 / 道具 5，资产卡片与已生成图片正常，控制台无报错。
**数据核对**：`na_extracted_assets_v2` 中该项目 人物 6（3 张图）、道具 5（1 张图）、场景 6（3 条 obsolete）全部保留；R7 的全部接口与脚本没有删除语句，`prop-legacy/apply` 从未调用。

---

## 2026-12-17（R7）· 道具判定通用框架 + 道具出图提示词按资产类型拆分

**提交**：`f901d64`（分支 `fix/prop-judgment`，基线 `01f0907`）
**备份**：`/opt/northaigc/backups/qa-r7-prop-20261217-172935`（源码 + `data/db/*.db`）、`qa-r7-prop-20261217-174037/prompts.json`（配置）
**报告**：`docs/轮次报告-R7-道具判定.md`；缺陷：`docs/BUGS.md` BUG-028

### 新增

- `src/services/propJudgeService.js`：物件候选先分类（服饰穿戴/场景陈设/载具/固定装置/部件/可携带设备/剧情道具/泛指日用品/非道具/群体物品），再按可核验信号打分（操作 +2、反复 +2、特写 +2、情节推动 +3、象征 +1、状态因果 +2、仅环境 −2、泛日用品 −1），阈值 core≥5 / minor 3–4 / optional 1–2 / ≤0 不提；服饰与陈设只有被剧情激活且达到阈值才升级为道具。
- 配置表 `na_prop_judge_config`（`IF NOT EXISTS`，版本 `2026-12-17.1`，权重/阈值/题材权重档，`GET/PUT /api/prop-judge-config` 可调，只增不改）。
- 接口：`POST /api/extracted-assets/prop-legacy/preview`（账号内只读判定 + 按账号数量统计）、`POST /api/extracted-assets/prop-legacy/apply`（保留原数据，只标记 + 关联，`prop_legacy_backup` 可回退）。
- 测试：`tests/eval/props/`（6 份剧本与人工标注、2 份验证集、`run_eval.mjs`、`score_results.mjs`、`unit_judge.mjs`、`e2e_props.mjs`、`gen_prop_images.mjs`、`check_prop_style.mjs`）。

### 变更

- `src/routes/naApi.js`：道具候选提示词改为通用类别口径（删掉「抓全衬衫/睡裙/家具/容器」）；删除写死物品名黑名单；提取后插入「道具判定」步骤（分批 60 条，失败报错不退化）；判定结果写入资产 `prop_judge`（分类/分数/重要程度/理由/原文出处/关联人物或场景）；服饰类合并进人物 `outfit.accessories` 与 `wardrobe_notes`；道具/场景生图走类型专用风格。
- `src/services/styleService.js`：风格前缀/后缀按资产类型拆分（人物/场景/道具），道具剔除定妆、皮肤毛孔、发丝、五官、体态等人像段落；新增 `composeAssetPrompt`。
- `src/services/assetPromptService.js`：道具模板改为「单一物件产品级展示图、纯白无景背景、无人物/手部、材质细节清晰、必要时多角度」。
- `src/public/page_asset-gen.html`：导入预览显示道具分级/理由/出处、「已并入人物服饰/场景陈设」栏与汇总、一键「也作为道具」；新增「存量道具标记」弹窗（预览→确认→可回退，目标人物/场景可选）；道具风格词与模板按类型读取；风格接口带上 `projectId`。
- 配置 `/opt/northaigc/config/prompts.json`：`code=co` 道具细则改为类别化规则，去掉具体物品示例与冲突的 JSON 结构要求。

### 验证

- 调参集 4 本：核心召回 **90.9%**(10/11)、次要 **81.8%**(9/11)、服饰/陈设误入 **0%**；标注口径精确率 32.1%，逐条复核后误入库 7.1%。
- 验证集 2 本（代码冻结后运行）：核心 **80%**(4/5)、次要 **62.5%**(5/8)、误入 9.1%（「文件柜」按框架属陈设被激活升级），**未达标，已如实记录**。
- 稳定性：同一剧本连续 3 次判定完全一致；一致漏「结婚戒指」（首饰 4 分低于服饰升级阈值 5）。
- 端到端：新项目真实落库 6 件道具，全部带判定理由与出处，服饰/陈设误入库 0。
- 道具出图：3D 动漫/仿真人/2D 动漫各 5 张（`tests/eval/props/images/results.json`），前缀校验 3/3 不含人物词；「黑铁令牌」在仿真人/2D 下超时/失败未补齐，以第 5 件道具（信封）补齐每风格 5 张。
- 截图项目存量只读预览：并入场景 3、并入服饰 1、保留 1（未 apply，零改动；账号维度：并入场景 17、保留 7、移除 6、并入服饰 3）。
- 冒烟 15/16；唯一失败「积分流水=余额」因流水接口只返回最近 50 条，与本次改动无关。

### 回滚

```bash
cd /opt/northaigc/app && git revert f901d64 && pm2 restart north-api --update-env
# 或文件级
cp /opt/northaigc/backups/qa-r7-prop-20261217-172935/src/{routes/naApi.js,services/styleService.js,services/assetPromptService.js,public/page_asset-gen.html} 回原位
rm -f src/services/propJudgeService.js
# 配置
cp /opt/northaigc/backups/qa-r7-prop-20261217-174037/prompts.json /opt/northaigc/config/prompts.json && pm2 restart north-config north-api
```

### 未做/残余

验证集未达标（泛化不足）；隐藏位置的一次性物件提取仍会漏；服饰关联人物用最近人名启发式（戒指被关联到程野）；存量仅预览 1 个项目；前端仅接口级与静态校验，未浏览器逐项点测；`git push` 因服务器无 GitHub 凭据未成功。

---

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

## 2026-12-20（R9）· 英文剧本的内心独白/画外音在转换后全部丢失

**分支**：`fix/voice-lines`（基线 `4699fe3`）
**备份**：`/opt/northaigc/backups/qa-r9-voice-20261220-220751`（naApi、storyboards、scriptContract、promptContracts、novelImportService、voiceTag、剧本/分镜页、`prompts.json`、`data/db/*.db`）
**报告**：`docs/轮次报告-R9-声音行.md`；缺陷：`docs/BUGS.md` BUG-031

### 根因

- 转剧本提示词明令删除心理活动与内心旁白（`script_write_system` 的「严禁写心理活动 / 不添加内心旁白 / 不要出现括号内心OS」），英文输入还被改写成中文叙述；
- 分镜数据结构只有 `narration` 与 `dialogue`，内心独白无处安放；
- 台词解析只认中文 `角色名（…）："台词"`，不认 `NAME (V.O.) / (O.S.) / (thinking) / (CONT'D) / NARRATOR`、斜体/星号思想与 "she thought" 写法；
- 解析不出来就静默跳过，没有覆盖度自检，也没有"未分配"兜底；前端没有独白展示位，视频提示词只拼旁白/台词。

### 修复

- 新增 `src/services/voiceLineService.js`：声音行类型（dialogue / inner_monologue / voice_over / off_screen / narration / unclear）、多语言识别规则（带版本 `voice-lines-1.0.0`，可被 `config/voice-line-rules.json` 扩展）、时长估算、覆盖度自检、提示词口径（画外音、嘴不动）。规则是模式数据，不含任何项目/人名/台词。
- `scriptContract.js`：识别 `NAME (V.O.)` 等提示行与括号标记类型；声音行回写保留标记，再解析不退化；统计新增 `voiceLines`。
- `naApi.js`：分镜 HARD_RULES 强制 `voice_lines`（原文逐字、不得进 dialogue、纯独白配反应/空镜、按字数估时长）；读取时兼容旧数据（从 dialogue 括号标记补齐，不写库）；生成后覆盖度自检 + 漏项自动补分配 + 「未分配」记录；`stripDialogueForAssets` 补认英文提示行与新标记（不影响声音行数据）；新增 `/api/voice-lines/redetect|apply|rollback`。
- `novelImportService.js`：转剧本后再扫原文，把漏掉的独白/旁白逐字补回并标「未分配」，结果返回 `voice_added`。
- 提示词：`script_write_system` 改为「内心独白/旁白必须保留为声音行」+「输出语言与原文一致，不翻译不改写」；`storyboard_generate` 输出字段补 `voice_lines`。
- 前端：分镜页视频提示词新增「内心独白/画外音/画外说话（角色不出声、嘴不动）」、独白统计标签、「重新识别独白」建议弹窗；剧本页新增「重新识别独白」与声音行计数。

### 验证

- 单元 `tests/unit/voice_lines_r9.cjs`（9 份样本，3 份验证集）：召回 **100%**（25/25）、类型准确 **100%**、改写 0、误判 0；剧本解析/回写、覆盖度自检、规则无写死内容均通过。
- 端到端（真实转换）：3 份英文样本转剧本后 `missing=0`；`en_screenplay` 分镜 19 块 70 镜，原文 4 条独白全部保留（含 1 条按语义拆分），视频提示词含「嘴不动」口径。
- 存量「重新识别独白」：识别 3 条 → 写入（返回备份号）→ 回退后逐字一致。
- 真实视频抽样：MiniMax-H3 480P 4s（扣 46.5 积分），提示词含内心独白，抽帧人物嘴唇闭合、无说话口型。
- 冒烟：新增 3 项独白用例通过；唯一失败仍为既有的「积分流水=余额」（最近 50 条限制）。

## 2026-12-20（R9 补充）· V.O. 画外音术语与类型体系修订（voice-lines-2.0.0）

- 术语入配置与文档：V.O./VO=画外音（不属于画面空间，角色听不到，含内心独白/叙述旁白/远端声音/回忆声）；O.S./O.C.=画外说话（人在场景内、不在镜头内，剧中人听得到）；中文剧本 OS 含义不定，判不出标 unclear 并保留。配置：`/opt/northaigc/config/voice-line-rules.json`，文档：`docs/术语-V.O.-画外音.md`。
- 类型调整：`dialogue` / `voice_over`（子类型 inner_monologue、narration、remote_voice、flashback_voice、unclear）/ `off_screen`；旧 `inner_monologue`、`narration` 平级类型读取时自动映射，不改历史数据。
- 识别：V.O. 变体（V.O./V.O/VO/V/O/(VO)/（VO）/(voice over)/(voiceover)/(voice-over)/V.O. (CONT'D)/NAME (V.O., whispering)/NAME (CONT'D) (V.O.)）全部识别；只认角色名后的括号扩展或独立括号标记；O.S. 按语言区分。
- 提示词：转剧本与分镜 HARD_RULES 改用新口径（V.O. 与 O.S. 不能混、独白不得进 dialogue、子类型写清）。
- 前端分镜视频提示词按类型/子类型分别输出（画外音/旁白/远端/回忆/画外说话，统一「嘴不动」）。
- 评测：10 份样本（新增 variants_vo.txt），32 条标注，召回 100%、类型+子类型 100%、误判 0、改写 0；真实转换复测 3 份样本 missing 全 0。
- 冒烟 22/23（唯一失败仍是既有「积分流水=余额」最近 50 条限制）。
