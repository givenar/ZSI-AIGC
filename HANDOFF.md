# 项目交接文档：AI 短剧创作平台（LocalMiniDrama）

- 文档日期：2026-12-04
- 当前线上版本：**099**（CloudRun `northaigc-api`，`Status=normal`，`HasTraffic=true`）
- 适用范围：后端、前端页面、管理后台、云端配置函数、部署与运维

> 本文档包含部署密钥等敏感信息，仅限项目内部交接使用，请勿外传；如已泄露请立即更换。

---

## 1. 项目概览

一个 AI 短剧/分镜创作平台，主流程：

```
登录 → 项目 → 剧本 → 资产（人物/场景/道具/站位图）→ 分镜 → 视频画布 → 成片
```

附带能力：
- 全站登录门禁、积分体系（可用积分/充值/积分明细）
- 管理后台：提示词模板、模型通道、用户与配置管理
- 云端全局配置：提示词模板以 `code` 为键下发到前端全局变量
- 异步生图任务：站位图、资产图、批量生成

技术栈：
- 后端：Node.js + Express + better-sqlite3（SQLite）
- 前端：`src/public` 下的多页 HTML + 原生 JS（无构建步骤）
- 管理后台：`admin-app`（Express，挂载在主站 `/admin`）
- 云端配置：独立云函数 `cloudfunctions/configApi`
- 部署：腾讯云 CloudBase CloudRun（`old-woodpecker-d8g621cus47459bea`）

---

## 2. 快速开始

### 2.1 本地路径

| 用途 | 路径 |
| --- | --- |
| 后端主目录 | `F:\1\work buddy\demo\LocalMiniDrama\backend-node` |
| 前端页面 | `...\backend-node\src\public` |
| 后端路由 | `...\backend-node\src\routes`（核心 `naApi.js`） |
| 服务层 | `...\backend-node\src\services` |
| 管理后台 | `...\backend-node\admin-app` |
| 云端配置函数 | `...\backend-node\cloudfunctions\configApi\index.js` |
| 服务入口 | `...\backend-node\src\server.js`（Dockerfile CMD：`node src/server.js`） |
| 部署暂存目录 | `C:\Users\windows\AppData\Local\Temp\cb-mgr\stage-api` |
| 部署脚本 | `C:\Users\windows\AppData\Local\Temp\cb-mgr\deploy-api.js` |
| 部署凭据 | `C:\Users\windows\AppData\Local\Temp\cb-mgr\creds.json` |
| CloudBase 登录态 | `C:\Users\windows\.config\.cloudbase\auth.json` |
| 项目记忆 | `c:\Users\windows\.trae-cn\memory\projects\-f-1-Demo-loop--p2-6bd97b916d4ac3420992` |

### 2.2 线上地址

| 用途 | 地址 |
| --- | --- |
| 主站 | `https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com` |
| 管理后台 | `https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com/admin/` |
| 云端配置服务 | `https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com/config` |

### 2.3 账号与密钥

| 项 | 值 |
| --- | --- |
| 云开发环境 ID | `old-woodpecker-d8g621cus47459bea` |
| CloudRun 服务名 | `northaigc-api` |
| 主站账号 | `north / northaigc2026` |
| 主站绑定账户 | `acc_northaigc_local`（初始余额 7,030.3） |
| 管理后台账号 | `admin`（默认密码 `Admin@123456` **已被修改**，需向项目所有者索取） |
| 配置服务管理密钥 | 请求头 `x-config-key: 169c0f307014235522c98ea24a8bc09e3c276d4d83101c99`（敏感） |

### 2.4 本地启动（如需要）

```powershell
cd "F:\1\work buddy\demo\LocalMiniDrama\backend-node"
npm install
npm start
```

注意：本地若未设置 `NA_DB_PATH`，管理后台可能退回使用 `admin-app` 自己的数据库副本，与主站数据不一致。

---

## 3. 目录结构（关键部分）

```
backend-node/
├─ src/
│  ├─ server.js                 # 服务入口
│  ├─ app.js                    # Express 装配、登录门禁、挂载 /admin
│  ├─ config/index.js           # 配置加载（含 database.path）
│  ├─ routes/
│  │  ├─ siteAuth.js            # 登录/注册/退出/me
│  │  ├─ naApi.js               # 核心业务 API（剧本、分镜、资产、生图任务、配置）
│  │  ├─ aiConfig.js            # /ai-configs（模型服务）
│  │  └─ ...
│  ├─ services/
│  │  ├─ naApiStore.js          # SQLite 存取（剧本分集、资产、分镜、任务）
│  │  ├─ remoteConfig.js        # 服务端全局配置（约 60s 刷新）
│  │  ├─ imageClient.js         # 生图通道（超时、重试、轮询、落盘）
│  │  ├─ promptContracts.js     # 资产图提示词模板绑定
│  │  └─ episodeStoryboardService.js # 分镜入库/推导
│  └─ public/                   # 所有前端页面（无构建）
├─ admin-app/                   # 管理后台
│  ├─ server.js                 # 后台 API + 提示词/模型/用户
│  ├─ lib/db.js                 # 后台数据库连接（NA_DB_PATH 优先）
│  └─ public/{index.html,app.js}
├─ cloudfunctions/configApi/    # 云端配置函数（提示词/公开配置）
├─ Dockerfile
├─ .npmrc                       # Dockerfile 会 COPY，部署时必须存在
└─ HANDOFF.md                   # 本文档
```

---

## 4. 关键机制

### 4.1 登录与门禁
- 中间件在 `src/app.js`：未登录访问页面 302 到 `/login?next=...`。
- 放行：`/api`、`/admin`、`/assets`、静态文件扩展名。
- 登录接口在 `src/routes/siteAuth.js`：`/api/auth/login|register|logout|me`，会话 Cookie。
- 登录页：`src/public/login.html`。
- 初始账号逻辑：`north` 存在则重置密码；否则接管本地账户或新建。

### 4.2 用户栏
- 文件：`src/public/site-user.js`，全站注入。
- 形式：36px 圆形头像 + 弹层（完整名称、`@username`、可用积分、充值、退出）。
- 各页顶栏预留 `su-slot` 占位，脚本回来只替换内容，避免切换页面时导航跳动。
- 头像点击 → 弹层；点积分 → 动态加载 `credit-detail.js` 打开「积分明细」；退出 → `/login`。

### 4.3 提示词模板（全局变量）★重点
- 存储：云端 `configApi` 的 `na_config_prompts` 表。
- 前端：每页请求 `/config/public`，全部模板挂到 `window.NA_PROMPTS`。
- 服务端：`src/services/remoteConfig.js` 约 60 秒刷新一次。
- 生成逻辑按固定 `code` 读取模板。已支持的 code：
  - `storyboard_generate`：分镜生成（支持 `{{episode}}`、`{{script}}`）
  - `asset_image_station`：站位图
  - `asset_image_character` / `asset_image_scene` / `asset_image_prop`：资产图
  - 其他剧本/视频相关 code 见 `remoteConfig` 调用点
- **新增一个全新 code**：会进入全局变量，但只有某个生成环节读取该 code 才生效。
- 后台新增模板时：
  - `code` 必须唯一，且只能英文/数字/下划线（2–64 位）
  - 重复 code 会被拒绝（防止静默覆盖旧模板）
  - 保存后自动切到对应分类标签
- 生效时间：云端 public 缓存约 30 秒 + 服务端约 60 秒，合计约 1 分钟内。

### 4.4 剧本与分镜
- 剧本：`na_scripts`，字段 `content` + `script_episodes`（按集号存）。
- 分集键已做归一化：「第一集 / 第1集 / 01」统一成 `"1"`，历史数据读取时也归一化。
- 分镜生成入口：`naApi.js` 的 `runStoryboardGeneration`。
  - 取本集剧本失败时才退回整份剧本（已尽量降低误用）。
  - 默认提示词强制：每场景 ≥3 镜、整集 8–20 镜、台词逐字保留、画面描述不能为空。
  - 空分镜会直接报错，不会入库。
  - 剧本输入上限 30000 字符，输出上限 8192 tokens。
- 分镜文本展示：每个 `【镜号】` 下不再显示「时长：X秒」；分镜块整体时长仍保留用于生成。

### 4.5 资产与站位图
- 资产编辑弹窗「出现位置」默认只显示已涉及的集数，未涉及集数收起；「显示全部集数（N）」可展开。
- 站位图参考图：`naApi.js` 的 `buildStationManifest()` 按结构化字段匹配人物/场景/道具。
- 跨类型子串去重已限制为同类型，避免「小辰」被「小辰卧室」误删。
- 导入资产预览的黄色提示已修复被 flex 压扁的问题。

### 4.6 生图任务与轮询
- 任务：`na_jobs` + `image_generations`。
- 接口 `GET /api/tasks/:id`：
  - 完成后优先返回 `/static/...` 地址，**不再返回 base64 大图**（此前单张约 7MB，轮询会卡死页面）
  - 返回真实阶段：排队 10% → 生成中 45% → 完成 100%，并带已等待秒数
  - 超过 15 分钟未完成 → 标记失败并提示重试
- 批量提交：按 `concurrency` 有界并发（最多 4 路），避免串行等待。
- 超时/重试参数在 `imageClient.js`：单次 HTTP 超时 10 分钟、最多重试 3 次。

### 4.7 数据库
- SQLite，部署时通过 `NA_DB_PATH` 指向 CFS 上的库。
- 主站与管理后台在部署环境共用同一个库。
- `admin-app/lib/db.js` 解析顺序：`NA_DB_PATH` → 共享路径 → 本地副本。
- 不要删除/重建线上库；涉及迁移先备份。

---

## 5. 部署手册

### 5.1 部署前检查（每次必做）

`stage-api` 会周期性丢失文件（`.npmrc`、`src/server.js`、`src/utils/preferIpv4Dns.js` 等），**部署前必须补齐**：

```powershell
$src="F:\1\work buddy\demo\LocalMiniDrama\backend-node"
$dst="C:\Users\windows\AppData\Local\Temp\cb-mgr\stage-api"

Copy-Item "$src\.npmrc" "$dst\.npmrc" -Force
Copy-Item "$src\src\*" "$dst\src" -Recurse -Force
Copy-Item "$src\admin-app\server.js" "$dst\admin-app\server.js" -Force
Copy-Item "$src\admin-app\public\app.js" "$dst\admin-app\public\app.js" -Force
Copy-Item "$src\admin-app\public\index.html" "$dst\admin-app\public\index.html" -Force
```

### 5.2 刷新临时凭证（约 2 小时过期）

```powershell
cloudbase env:list    # 触发自动刷新 auth.json

$a=Get-Content "C:\Users\windows\.config\.cloudbase\auth.json" -Raw | ConvertFrom-Json
$c=$a.credential
$json=([ordered]@{
  secretId=$c.tmpSecretId
  secretKey=$c.tmpSecretKey
  token=$c.tmpToken
  envId='old-woodpecker-d8g621cus47459bea'
} | ConvertTo-Json -Compress)
# 必须无 BOM，否则部署脚本读取 JSON 失败
[System.IO.File]::WriteAllText(
  "C:\Users\windows\AppData\Local\Temp\cb-mgr\creds.json",
  $json,
  (New-Object System.Text.UTF8Encoding($false))
)
```

### 5.3 部署与轮询

```powershell
cd "C:\Users\windows\AppData\Local\Temp\cb-mgr"
node deploy-api.js creds.json stage-api
# 成功：PS_UPLOAD 200 + DEPLOY_OK

node -e "const m=require('@cloudbase/manager-node');const CB=m.default||m;const c=require('./creds.json');const mgr=new CB(c);(async()=>{const r=await mgr.cloudrun.getDeployRecords({serverName:'northaigc-api'});const d=r.DeployRecords[0];console.log(d.DeployId,d.Status,d.HasTraffic);})();"
```

等待 `Status=normal` 且 `HasTraffic=true`。构建约 5–10 分钟。

### 5.4 常见故障

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 构建失败：`.npmrc not found` | stage 缺 `.npmrc` | 按 5.1 补齐后重试 |
| 容器启动失败：`Cannot find module '/app/src/server.js'` | stage 缺入口/工具文件 | 全量复制 `src` 后重试 |
| `deploy_failed` + 日志 `mount source mismatch` | 平台 CFS 挂载冲突 | 非代码问题，直接重试部署 |
| 构建通过但服务 502 | 启动报错/端口/健康检查 | 查 `getProcessLog` 尾部错误 |
| 接口 401 | 管理后台未登录/会话过期 | 重新登录 `/admin` |
| PowerShell JSON 报错 | 引号转义 | 用 `curl.exe --data-binary @file.json` |

### 5.5 查看构建/运行日志

```powershell
# 构建日志
node -e "const m=require('@cloudbase/manager-node');const CB=m.default||m;const mgr=new CB(require('./creds.json'));(async()=>{const r=await mgr.cloudrun.getDeployRecords({serverName:'northaigc-api'});const d=r.DeployRecords[0];const b=await mgr.cloudrun.getBuildLog({serverName:'northaigc-api',buildId:d.BuildId});console.log((b.Log.Text||'').slice(-2500));})();"

# 运行日志
node -e "const m=require('@cloudbase/manager-node');const CB=m.default||m;const mgr=new CB(require('./creds.json'));(async()=>{const r=await mgr.cloudrun.getDeployRecords({serverName:'northaigc-api'});const d=r.DeployRecords[0];const p=await mgr.cloudrun.getProcessLog({serverName:'northaigc-api',RunId:d.RunId});console.log((p.Logs||[]).join('\n').slice(-2500));})();"
```

---

## 6. 管理后台使用说明

- 入口：`/admin/`
- 提示词模板页：
  - 左侧按分类（资产提取/资产图/剧本/分镜/视频等）筛选
  - 新增时 `code` 必须唯一；建议命名如 `asset_image_station`
  - 修改现有行为要编辑对应 code，而不是新增一个新 code
  - 保存后自动切到该模板所在分类
- 模型服务：
  - 后台读写 `ai_service_configs`
  - 前端 `/api/ai-configs` 每次加载读取
  - 当前线上该接口返回空数组；若后台新增通道后前端看不到，优先排查两边是否共用同一个库
- 用户管理：目前没有修改默认密码的入口（待办）

### 常用提示词 code 对照

| code | 作用环节 |
| --- | --- |
| `storyboard_generate` | 分镜生成（全局，已创建） |
| `asset_image_station` | 站位图生成 |
| `asset_image_character` | 人物资产图 |
| `asset_image_scene` | 场景资产图 |
| `asset_image_prop` | 道具资产图 |

---

## 7. 当前状态（已完成）

- 登录页、全站门禁、初始账号 `north`
- 首页内嵌项目中心，移除旧架构说明与 MODULE 卡片
- 用户栏头像化 + 积分明细 + 充值/退出，切换页面不跳动
- 站位图人物参考误删修复
- 导入资产预览黄色提示被压扁修复
- 生图任务轮询体积优化（7MB → 约 440B）、真实进度、15 分钟超时、批量并发
- 分镜：中文集号归一化、空分镜拦截、剧本输入 30k / 输出 8192、全局分镜模板（每场景≥3 镜、整集 8–20 镜、台词逐字保留）
- 分镜文本去掉每个镜号下的「时长：X秒」
- 资产编辑弹窗默认只显示已涉及集数，未涉及集数收起
- 后台提示词：保存后切分类、接口禁缓存、新增 code 唯一性校验、code 格式校验
- 导航移除「Skill 库」入口（页面与接口保留）

---

## 8. 待办与已知问题（按优先级）

1. **分镜质量验证**
   - 新分镜提示词刚上线，需要对问题集重新「转分镜」验证密度与还原度
   - 测试项目 `project_302a08ee140424fb43b4` 有 40 集，其中第 6、7 集没有分镜数据，需要补生成

2. **后台新增模型服务是否到前端**
   - `/api/ai-configs` 线上返回空数组
   - 若后台新增模型通道后前端模型下拉看不到，检查后台与主站是否共用同一 `NA_DB_PATH` 数据库

3. **后台脏数据清理**
   - 存在一条名称「场景提取」、`code=code` 的错误模板，建议删除后按唯一 code 重建

4. **后台密码修改入口**
   - 「用户管理」里尚未提供修改默认密码的功能

5. **云端定时巡检**
   - `stage-qa/`、`stage-qa-fn/`、`deploy-qa.js` 仍是暂停状态，`QA_URL` 仍为占位

6. **部署暂存目录治理**
   - 建议新增 `prepare-stage` 脚本，每次部署自动全量同步 `src` + `.npmrc` + `admin-app`，避免手工补文件

---

## 9. 验证与自检

### 9.1 登录并保存 Cookie

`login.json`（UTF-8，无 BOM）：

```json
{"username":"north","password":"northaigc2026"}
```

```powershell
curl.exe -s -c "$env:TEMP\nacookies.txt" -H "Content-Type: application/json" --data-binary "@login.json" "https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com/api/auth/login"
```

### 9.2 页面健康

```powershell
$base="https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com"
foreach($u in @("/","/script?projectId=project_302a08ee140424fb43b4","/storyboard?projectId=project_302a08ee140424fb43b4","/asset-gen?projectId=project_302a08ee140424fb43b4")){
  curl.exe -s -o NUL -w "$u -> %{http_code}`n" -b "$env:TEMP\nacookies.txt" -L "$base$u"
}
```

### 9.3 全局提示词是否下发

```powershell
curl.exe -s "https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com/config/public"
```

应能看到 `prompts` 中包含 `storyboard_generate`、`asset_image_station` 等。

### 9.4 生图任务接口体积

```powershell
curl.exe -s -o NUL -w "%{size_download}" -b "$env:TEMP\nacookies.txt" "$base/api/tasks/<任务ID>"
```

正常情况下应在几百字节到几 KB，不应出现数 MB。

---

## 10. 高风险操作与约定

- 不要删除/重建线上 SQLite 库；改动数据结构前先备份。
- 不要在前端直接写死提示词；统一走后台模板或 `remoteConfig`。
- 新增提示词 code 前，先确认有生成环节读取它，否则只是“存起来不生效”。
- 部署前必须完成 5.1 的补齐；否则大概率构建/启动失败。
- `creds.json`、`x-config-key`、账号密码属于敏感信息，不要提交到公开仓库。
- 修改 `page_storyboard.html`、`site-user.js` 等静态文件后，提醒使用者 `Ctrl+F5` 强刷。
- 如仓库有 Git，提交前先确认分支与未提交改动，避免覆盖他人工作。

---

## 11. 关键文件索引

| 功能 | 文件 |
| --- | --- |
| 服务入口 / 门禁 | `src/server.js`、`src/app.js` |
| 登录/注册 | `src/routes/siteAuth.js`、`src/public/login.html` |
| 用户栏 | `src/public/site-user.js`、`src/public/reset.css`、`src/public/assets/site.css` |
| 核心业务 API | `src/routes/naApi.js` |
| 数据存取 | `src/services/naApiStore.js` |
| 全局配置（服务端） | `src/services/remoteConfig.js` |
| 生图通道 | `src/services/imageClient.js` |
| 分镜服务 | `src/services/episodeStoryboardService.js` |
| 资产页 | `src/public/page_asset-gen.html` |
| 分镜页 | `src/public/page_storyboard.html` |
| 剧本页 | `src/public/page_script.html` |
| 管理后台 | `admin-app/server.js`、`admin-app/public/app.js` |
| 云端配置函数 | `cloudfunctions/configApi/index.js` |
| 部署脚本 | `C:\Users\windows\AppData\Local\Temp\cb-mgr\deploy-api.js` |

---

## 12. 近期版本记录

| 版本 | 内容 |
| --- | --- |
| 081 | 登录页、全站门禁、初始账号 |
| 082 | 用户栏内嵌页头，避免遮挡导航 |
| 083 | 站位图参考图跨类型误删修复 |
| 084 | 导入资产预览黄色提示被压扁修复 |
| 085 | 用户信息改为头像 + 弹层 |
| 086–089 | 头像位置/切换页面跳动修复、顶栏预留 `su-slot` |
| 090 | 生图任务轮询瘦身、真实进度、15 分钟超时、批量并发 |
| 091–094 | 部署故障排查（`.npmrc`、`src/server.js` 缺失、CFS 挂载冲突） |
| 095 | 后台提示词保存后切分类、禁缓存；全量同步 `src` |
| 096 | 分镜中文集号归一化、空分镜拦截、镜号文本去时长、输入/输出上限提升 |
| 097–098 | `stage` 恢复后重新部署；后台新增模板 code 唯一性校验 |
| 099 | 全局 `storyboard_generate` 模板与高密度分镜提示词；资产编辑隐藏未涉及集数 |

---

## 13. 接手后建议的第一步

1. 用主站账号登录，打开 `/storyboard?projectId=project_302a08ee140424fb43b4`，对第 6、7 集重新转分镜，验证密度与还原度。
2. 打开 `/admin/`，确认「提示词模板 → 分镜」里能看到 `storyboard_generate` 并可编辑。
3. 检查 `/api/ai-configs` 是否仍为空；若后台有模型通道但前端为空，按第 8 节第 2 条排查数据库。
4. 跑一遍第 9 节自检，确认页面与配置正常。

---

如需继续扩展，优先保持两条原则：
- **提示词统一走后台模板**，不要散落在代码里；
- **部署前先补齐 stage**，再提交构建。