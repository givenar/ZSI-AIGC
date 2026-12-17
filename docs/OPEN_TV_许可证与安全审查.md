# OpenTV 许可证与供应链安全审查报告

> 审查对象：https://github.com/nexu-io/opentv（本地只读克隆，版本 `0.1.3-test.2`，审计时间 2026-12-17）
> 方式：只读源码 + `package.json` + `LICENSE` / `NOTICE` / `docs/TEMPLATE_CREDITS.md`；**未执行仓库内任何脚本**，未安装其依赖。
> 结论先行：**代码可商用（Apache-2.0），但模板与示例素材不可搬用；本次采用路线 B（借鉴设计、自行重写），未复制任何 OpenTV 代码或素材。**

---

## 1. 项目本体许可证

| 项目 | 内容 |
| --- | --- |
| 仓库根 `LICENSE` | Apache License 2.0 |
| `NOTICE` | 声明本体为 Apache-2.0，并列出上游：OpenDesign / OpenGame（Apache-2.0）、OpenMotion `signed-config`（Apache-2.0） |
| `package.json` `license` 字段 | `Apache-2.0` |

**Apache-2.0 对本项目的含义**：

- 允许商用、允许闭源分发衍生物；
- 需保留 `LICENSE`、`NOTICE`、版权声明，并对修改过的文件作出说明；
- 不要求公开我方源码（非 copyleft）；
- 不含非商用条款。

结论：**许可证本身不构成商用阻断**。

## 2. 关键依赖许可证

抽查 `package.json` 直接依赖：

| 依赖 | 版本 | 许可证（判断） | 风险 |
| --- | --- | --- | --- |
| react / react-dom | ^19.2.9 | MIT | 无 |
| hono / @hono/node-server | ^5.0.3 | MIT | 无 |
| @xyflow/react | ^12.10.2 | MIT | 无 |
| zod / zustand / jszip / busboy / yauzl / proper-lockfile | — | MIT | 无 |
| three | ^0.187.0 | MIT | 无 |
| typescript / puppeteer-core | — | Apache-2.0 | 无 |
| electron / electron-builder / electron-updater | — | MIT | 无 |
| `@opendesignai/contracts` `@opendesignai/shell-sdk` | 0.1.0-alpha.4 | **未在仓库内标明，需向上游确认** | 中（alpha 私有协议包） |
| `@powerformer/*`（lens / prism-client / vela-cli） | — | **未标明** | 中 |
| `@earendil-works/pi-coding-agent` | 1.10.0 | NOTICE 记为 MIT | 低 |
| FFmpeg / FFprobe（外部二进制） | — | LGPL-2.1+（部分构建为 GPL） | **中**：若打包 GPL 构建并随产品分发需开源；本项目本次**不使用 FFmpeg** |
| Sculta（3D 建模，`npx -y -p sculta-3d`） | 0.4.7 | **仓库外独立程序**，许可证未在 NOTICE 中列明 | **高**（且需运行时从 npm 拉取） |

> 注：`@opendesignai/*`、`@powerformer/*`、Sculta 三项均属「运行时从公网获取或来源不明」的组件，已在本次方案中**全部排除**（不安装、不调用）。

## 3. 素材与模板授权（重点风险，已阻断）

`docs/TEMPLATE_CREDITS.md` 开篇明确：

> All copyrights and rights to third-party videos, artwork, prompts, and workflow templates remain with their **original creators and rights holders** — they are **not** licensed under this repository's Apache-2.0 code license.

即：**194 套模板（含提示词、封面、视频、示例成片）不随代码开源，不能搬运到我方商用产品。** 模板目录为 140 位创作者的作品索引。

`examples/sets/*.glb`（5 个 3D 白盒场景，总约 168 KB）虽由仓库内 Sculta 预设脚本生成，但 README 同时引用 Kenney/PolyHaven 等第三方素材与说明「转发其他内容前请查看各自来源页条款」。

**处理决定（保守路线）**：
- 不复制任何 OpenTV 模板内容、提示词、封面、示例视频；
- 不复制其 `.glb` 场景，改为在 `previz.html` 里用 three.js 基本体（地面/立方体/胶囊人）自建 3 套白盒场景；
- 我方内置的 3 个画布模板为原创编写（节点/连线/提示词全部自写）。

## 4. 供应链与运行时风险（只读代码审查结果）

| 位置 | 行为 | 风险 | 我方处置 |
| --- | --- | --- | --- |
| `server/tracking.ts`（约 40KB） | 统计分析上报 | 数据外发（用户内容可能被采集） | 不引入 |
| `server/github-stars.ts`、`server/pricing-cms.ts`、`server/recharge*.ts` | 启动后访问外网 | 不可控外呼 | 不引入 |
| `server/index.ts` + `docs/MCP.md` | OAuth 登录 OpenDesign Go 账号 | 把模型账单挂到第三方账号 | 不引入，改用我方通道池 |
| `~/.opentv/` 本地配置 | API Key 明文存本地 | 云端多用户场景下会变成密钥泄漏 | 不引入，沿用我方服务端加密配置 |
| `server/media/sculta.ts` | `npx -y -p sculta-3d` 动态拉取并执行第三方包 | **远程代码执行 / 供应链投毒** | 不引入；3D 改为浏览器端 three.js |
| `server/child-processes.ts` | 通用子进程调用 | 命令注入面 | 不引入（本次无服务端转码） |
| `server/projects/prism-templates.ts` | 从 `r.open-design.ai` 同步模板目录与 zip | 远端内容直入项目 | 不引入，模板内置在代码里 |
| `desktop/*`（Electron sidecar、诊断） | 本机路径、本机进程 | 桌面专属，云端无意义 | 不引入 |

**安装/版本策略**（若后续确需引入其某个纯前端组件）：锁定版本 + lockfile + 不使用 14 天内新发布版本；安装前跑一次 `npm audit` 并离线复核。

## 5. 审查结论

| 问题 | 结论 |
| --- | --- |
| 能否用于商用在线服务？ | **能**（代码 Apache-2.0） |
| 是否含 GPL/AGPL/非商用条款？ | 代码本身不含；**FFmpeg 分发构建可能含 GPL**，Sculta 与 `@opendesignai/*` 来源不明 |
| 是否要求公开源码？ | 不要求（但修改过的 Apache 文件需说明改动） |
| 模型权重/素材授权？ | 素材**不可商用**（归原作者）；模型为第三方 API，按厂商条款 |
| 是否存在利用阻断 | 无阻断；采用「路线 B 自行重写 + 自建素材」后风险最低 |

**最终路线：B（借鉴设计思路自行重写）**，仅借鉴以下设计概念（不复制代码）：
1. 模板 = 可实例化的节点图（`nodes` + `edges` + 默认提示词）；
2. 运行范围必须显式（`nodeIds` 或 `all:true`），拒绝空/歧义范围；
3. 图级别的乐观并发（revision）+ 实体一致性锁；
4. take（多版本历史）与运行记录分离存储；
5. 3D 白盒预演只做「构图/轴线验证」，不追求渲染质量。
