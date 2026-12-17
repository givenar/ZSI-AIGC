# THIRD_PARTY_NOTICES

本文件记录 NorthAIGC（宙斯AIGC）引入的第三方组件、来源、许可证与改动说明。新增第三方内容必须在此登记。

---

## 1. three.js

| 项 | 内容 |
| --- | --- |
| 项目 | three.js |
| 版本 | r160（`three@0.160.0`） |
| 许可证 | MIT |
| 来源 | https://github.com/mrdoob/three.js ，文件取自 `https://unpkg.com/three@0.160.0/build/three.module.js` |
| 落地路径 | `src/public/vendor/three/three.module.js`（1,272,972 字节）、`src/public/vendor/three/LICENSE` |
| 用途 | `/previz` 3D 白盒预演页面（浏览器端渲染，服务端不执行） |
| 改动 | 未修改源码；仅通过 importmap 以 ES Module 方式引入 |
| 义务 | 保留 `vendor/three/LICENSE` 与版权头；MIT 不要求公开我方源码 |

---

## 2. OpenTV（nexu-io/opentv）—— **仅设计参考，未引入代码或素材**

| 项 | 内容 |
| --- | --- |
| 项目 | OpenTV / OpenDesign TV |
| 版本 | `0.1.3-test.2`（审计时主线） |
| 许可证 | Apache-2.0（代码）；模板与示例素材**不适用**该许可证 |
| 来源 | https://github.com/nexu-io/opentv |
| 引入内容 | **无代码复制、无素材复制**。仅借鉴以下设计概念并在本仓库独立实现：模板=可实例化节点图、运行范围显式声明（`nodeIds` / `all:true`）、图级 revision 乐观并发、实体一致性锁、take 与运行记录分离、3D 白盒只用于构图验证 |
| 我方实现位置 | `src/services/canvasGraph/*`、`src/routes/canvasGraph.js`、`src/public/previz.html`（全部原创编写） |
| 明确排除 | 194 套社区模板及其提示词/封面/视频（版权归原作者）、`examples/sets/*.glb`、FFmpeg 打包方案、Sculta（`npx` 动态执行）、OpenDesign Go 账号登录、`server/tracking.ts` 统计上报、Prism 模板 CDN 同步 |
| 结论依据 | `docs/OPEN_TV_许可证与安全审查.md` |

> 若未来引入其 Apache-2.0 代码，需在此补记：具体文件、改动说明，并保留其 `LICENSE` 与 `NOTICE`（其中包含 OpenDesign / OpenGame / OpenMotion 的上游署名）。

---

## 3. 既有依赖

站点原有的第三方依赖（Express、better-sqlite3、multer、js-yaml 等）不在本次新增范围，沿用仓库 `package.json` / `package-lock.json` 与既有许可；如后续做完整 SBOM，应以此文件为入口补齐。
