# OpenTV · 整体流程与运行方式

> 相关：[研究笔记索引](OPEN_TV_研究笔记索引.md) · [资产提取实现](OPEN_TV_资产提取实现.md) · [取舍结论](OPEN_TV_取舍结论.md)

> 源码：`G:\AI\opentv`

## 1. 本质：谁在编排谁

**人发起，agent 执行，画布留痕。**

- 外部 agent（Claude Code / Codex 等本地 CLI）通过 **MCP** 连进来（`mcp/index.ts:17-55`，stdio 或 turn bridge）；
- agent 读技能说明（`skills/opentv-director/SKILL.md` 等），再调用工具把节点一个个搭到画布上；
- 画布是这份"项目 JSON"的可视化，人再手动微调、逐个跑。

不是"点一个按钮跑完整条流水线"，也没有服务端排队的自动驾驶。

## 2. 七种节点类型（`docs/PRODUCT_SPEC.md:46-57`）

```
text → script → director → image / video / audio → editor
```

| 节点 | 职责 |
| --- | --- |
| `text` | 小说原文/创意文本，一切的源头 |
| `script` | 拆场；`scriptShots[]`（标题、场景、对白） |
| `director` | 导演表：镜头、景别、时长；可再拆成 image/video |
| `image` | 关键帧/角色三视图，文生图或图生图 |
| `video` | 片段生成，首帧/尾帧/参考图 |
| `audio` | 对白与配音（voiceId） |
| `editor` | 多轨时间线 → FFmpeg 合成导出 |

节点之间靠 `edges` 连依赖，执行按依赖顺序；结果以 **take**（多版本）存，节点本身只保留当前版本。

## 3. MCP 工具面（41 个，按用途归类）

| 类别 | 代表工具 |
| --- | --- |
| 环境自检 | `opentv_doctor` |
| 项目/画布 | 建项目、读写画布、加节点、连线、查询 revision |
| 剧本 | 文本转剧本、拆场、镜头表 |
| 资产 | `opentv_extract_entities`、导入资产 `opentv_import_asset` |
| 媒体 | 生图、生视频、音频、`opentv_inspect_media` |
| 对标复刻 | `opentv_adapt_analyze`（支持 videoUrl / filePath / sampleId / **storyText**）、`opentv_adapt_build_workflow`（`server/mcp/adapt-tools.ts:42-94 / 175-210`） |
| 3D 预演 | `opentv_build_3d_sculta` / `opentv_render_3d_views` / `opentv_stage_update` |
| 导出 | 打包 `.opentv.zip`、导出成片 |

## 4. 内置技能（skills/ 目录，作为 MCP Resource 暴露）

`opentv-director`（导演总控）、`opentv-short-drama`（竖屏短剧）、`opentv-drama-adaptation`（剧集改编）、`opentv-comic-drama`（漫剧）、`opentv-3d-sculta`（三维白盒预演）。

每个技能是一份 Markdown 指令 + 允许调用的工具清单，agent 按它决定下一步。

## 5. 一条主链路的真实顺序

```
① 导入小说文本                → text 节点
② 文本转剧本（拆场/对白）      → script 节点（scriptShots）
③ 导演表（镜头/景别/时长）      → director 节点
④ opentv_extract_entities     → project.entities（角色/场景/道具）
                                └─ 可选：自动建「角色三视图」image 节点
⑤ 资产图（三视图/场景/道具）    → image 节点 + refAssetPath
⑥ 分镜关键帧                   → image 节点（引用 visualPrompt + 实体锁）
⑦ 片段生成                     → video 节点（首尾帧/参考图）
⑧ 配音                        → audio 节点（voiceId 四选一）
⑨ 多轨时间线 + 合成            → editor 节点 → FFmpeg 导出
```

## 6. 稳定性设计（值得借鉴的部分）

| 机制 | 位置 |
| --- | --- |
| 画布 revision 乐观锁，冲突即拒 | `server/workflows/execution-guard.ts:27-88` |
| 运行前指纹（输入 + 上游 take），变了才重跑 | `server/workflows/run-review.ts:20-65` |
| 任务凭证 `.pending/.done` + SHA-256，防重复执行与崩溃残留 | `execution-guard.ts:105-183` |
| 并发容量上限，超限返回 429 + Retry-After | `server/workflows/http-jobs.ts:236-255` |
| 成片素材可审计（每次生成记录提示词与配置版本） | `promptAudit` 相关模块 |

## 7. 与云端化的天然冲突（我们移植时绕开的点）

1. 密钥在 `~/.opentv` 明文、单用户假设 → 我们用服务端加密配置 + 通道池；
2. 模板目录从 `r.open-design.ai` 远端同步 → 我们内置模板，不外呼；
3. Sculta 用 `npx -y -p sculta-3d` 动态执行 → 我们改为浏览器端 three.js；
4. Electron 桌面依赖（本地路径、诊断、sidecar）→ 云端无用，未引入。
