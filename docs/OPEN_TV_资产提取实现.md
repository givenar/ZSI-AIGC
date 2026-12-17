# OpenTV · 小说/剧本 → 资产 的真实实现

> 相关：[研究笔记索引](OPEN_TV_研究笔记索引.md) · [许可证与安全审查](OPEN_TV_许可证与安全审查.md) · [取舍结论](OPEN_TV_取舍结论.md)

> 对应源码：`G:\AI\opentv`（行号基于 0.1.3-test.2）

## 1. 一句话

不是"正则抽词 + 频次统计"，而是**一次结构化 LLM 调用**：把剧本/节点文本连同一条 JSON few-shot 喂给模型，要求返回 `entities[]`，再做规范化、去重合并、落库，最后可选地自动建"角色三视图"节点。

## 2. 入口

MCP 工具 `opentv_extract_entities`（`server/mcp/tools.ts:2896-2951`），参数：

`projectId` / `canvasId` / `nodeId` / `text` / `createCharacterNodes` / `createMaterialPresets` / `model` / `expectedRevision`

agent 侧另有一个同义的 `extract_entities`（`server/agents/runtime.ts:728-744`），技能文档见 `skills/opentv-director/SKILL.md:49-52`。

## 3. 源文本从哪来（三级兜底，`server/projects/entities.ts:181-201`）

1. 显式 `text`；
2. 指定节点的 `outputText` + `prompt` + `scriptShots`（拼成 `标题: 场景 (对白)`）；
3. 扫全画布 `text` / `script` / `director` 节点拼接；
4. 最后退到 `project.description || project.name`。

## 4. 资产的数据模型（`shared/types.ts:143-152`）

```ts
interface StoryEntity {
  id: string;
  name: string;
  kind: 'character' | 'scene' | 'prop';
  description: string;      // 中文一句话，如「黑风衣侦探，右眉骨微疤」
  visualPrompt: string;     // 英文视觉提示词，供跨镜头一致
  voiceId?: string;         // Zephyr | Puck | Kore | Fenrir
  refAssetPath?: string;    // 资产图路径（生图后回填）
  refNodeId?: string;       // 画布节点 id（建三视图后回填）
}
```

规范化（`entities.ts:108-156`）：

- `name` 缺失或小写重名 → 丢弃（**同名不同设定会被吞掉，没有别名体系**）；
- `kind` 映射：`location→scene`、`item→prop`、其它一律 `character`；
- `description` 缺失 → 用 `name` 顶替；
- `visualPrompt` 缺失 → 依次退 `visual_prompt` → `description` → `name`；
- `voiceId` 非法 → 按 `CAST_VOICES` 轮询分配。

## 5. 提示词原文（`entities.ts:223-236`）

```
请从以下剧本/创意文本中提取所有核心角色（character）、关键场景（scene）与重要道具（prop），
并为每个角色生成用于保持跨镜头一致性的英文视觉提示词（visualPrompt）及分配音色
（voiceId 仅从 Zephyr, Puck, Kore, Fenrir 中选择且不同角色尽量错开）：

${sourceText}

严格返回 JSON：{"entities":[{"name":"林夜","kind":"character","description":"黑风衣侦探，右眉骨微疤",
"visualPrompt":"East Asian male detective late 20s, dark trench coat, subtle scar above right eyebrow, damp black hair","voiceId":"Fenrir"}]}
```

system：`你是 OpenDesign TV 影视制片美术总监。只输出合法 JSON 对象，确保 character 的 visualPrompt 精准、可直接用于角色三视图和分镜生成。`，`responseFormatJson: true`。

**提示词的缺口（重要）**：只有 1 条 few-shot；没有"禁止写动作/对白/场景"的约束；没有规定必须写年龄、性别、服饰；没有道具示例；"核心/关键/重要"完全交给模型判断。

## 6. 执行机制

| 机制 | 实现 |
| --- | --- |
| 并发保护 | 执行前后校验 `canvas.revision`，不一致抛 `CanvasRevisionConflictError`（`entities.ts:170-179`） |
| 幂等 | `sha256([sourceText, model, conversationKey, canvas.revision, entities])` 存 `.opentv/entity-extraction.json`，命中即返回（`entities.ts:205-216`） |
| 合并 | 按 `(name, kind)` 合并，**保留原 id / refAssetPath / refNodeId**，重跑不冲掉已生成资产图（`entities.ts:252-270`） |
| 自动建节点 | `createCharacterNodes=true` 时，每个角色建一个 `image` 节点：标题「角色三视图 · 名字」、16:9、文生图、坐标 `x=100+i*320, y=-220`，`refNodeId` 回写（`entities.ts:272-300`） |
| 落库 | 写 `project.entities`（项目 JSON，不是数据库表），并发 `project:updated` 事件 |
| 失败兜底 | 模型报错或结果为空 → `deterministicFallbackEntities` 硬造占位资产（`entities.ts:88-105`） |

## 7. 那个兜底的具体行为（必须知道）

模型挂掉时不会报错，而是产出：

- 角色「主角（自动提取）」+ 固定英文提示词；
- 场景「赛博朱雀夜街」（文本含"长安"）或「霓虹雨夜街头」，描述「核心主场景环境」。

也就是说**上游不可用时它会静默给你一批假资产**，画布上看起来"提取成功"。

## 8. 与下游的衔接

- 生图/分镜引用 `visualPrompt` + `refAssetPath`；
- 跨镜一致性靠 `ConsistencyLock { locked, characterIds, styleId, paletteId, stylePrompt }`（`shared/types.ts:154-160`）；
- 版本靠 `NodeTake { inputFingerprint, outputDigest, ... }`（`shared/types.ts:162+`），用指纹判断"输入变没变、要不要重跑"。
