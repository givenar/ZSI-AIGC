# 术语 · V.O.（画外音）与 O.S.（画外说话）

> 版本：`voice-lines-2.0.0` ｜ 配置位置：`/opt/northaigc/config/voice-line-rules.json`（glossary 段）｜ 代码：`src/services/voiceLineService.js`

## 1. 定义

- **V.O. / VO = Voice Over = 画外音**：声音不属于画面中的物理空间，观众能听到、**场景里的角色听不到**。它是比「内心独白」更大的类别，包含：
  - 内心独白（角色未出声的想法，`inner_monologue`）；
  - 叙述者旁白（第三人称或第一人称叙述，`narration`）；
  - 远程声音（电话、广播、录音、视频通话的另一端，`remote_voice`）；
  - 回忆、闪回、梦境中的声音（`flashback_voice`）。
- **O.S. / O.C.（英文剧本）= 画外说话**：说话人在场景里但不在镜头内，**场景里的人能听到**；不等于内心独白，也不等于 V.O.。
- **中文剧本里的 OS**：常被用来表示画外音/内心独白，与英文 O.S. 含义不同。判定依据：文本语言、项目设置、上下文（有无其他角色回应）；无法确定时标 `unclear` 并保留，不得丢弃。

## 2. 类型与子类型

| type | 含义 | sub_type |
| --- | --- | --- |
| `dialogue` | 对白：人在画面内、说出口、场景里的人能听到 | — |
| `voice_over` | 画外音 V.O. | `inner_monologue` / `narration` / `remote_voice` / `flashback_voice` / `unclear` |
| `off_screen` | 画外说话 O.S./O.C.：人在场景内、不在镜头里 | — |

旧数据兼容：原先把 `inner_monologue`、`narration` 当平级类型存储的记录，读取时自动规范为 `voice_over` + 对应 `sub_type`，不改库。

## 3. 标记识别（不写死具体剧本）

- 变体写法（不区分大小写，容忍空格、点号、斜杠、括号与全半角）：`V.O.` / `V.O` / `VO` / `V/O` / `v.o.` / `(V.O.)` / `(VO)` / `（VO）` / `(voice over)` / `(voiceover)` / `(voice-over)` / `V.O. (CONT'D)` / `NAME (V.O.)` / `NAME (V.O., whispering)` / `NAME (cont'd) (V.O.)`。
- 位置：只认**角色名之后的括号扩展**（角色标题行）或**独立括号标记**；正文叙述里出现的字母组合不算声音标记。
- 只有 `V.O.` 时按文本语言与第一人称推断子类型：含 `I/我` 或心理动词 → `inner_monologue`；否则 `unclear`（默认按画外音保留）。
- `O.S./O.C.`：英文语境 → `off_screen`；中文语境（标记或台词含中文）→ `voice_over` + `unclear` 保留。
- 语义标记优先：`电话/广播/录音/对讲` → `remote_voice`；`回忆/闪回/梦境` → `flashback_voice`；`内心独白/心声/心想/暗道/心の声/속마음` → `inner_monologue`；`旁白/解说/ナレーション/내레이션` → `narration`；`画外说话/场外` → `off_screen`。

## 4. 下游口径

- 视频提示词：所有 `voice_over` 与 `off_screen` 都写「角色不出声、嘴不动」；`off_screen` 额外写「人在场景内但不在画面里，剧中人能听到」；`remote_voice` 写「电话/广播/录音」；`flashback_voice` 写「回忆/闪回/梦境」。不得写成「角色说……」。
- 转分镜：`voice_lines` 数组元素 = `{type, sub_type, speaker, text, source_marker}`；`text` 原文逐字、不翻译不改写；不得塞进 `dialogue`。
- 资产提取：剔除对白只用于防止人名被误提，不改声音行数据。
