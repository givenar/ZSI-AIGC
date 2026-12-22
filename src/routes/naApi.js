// 宙斯AIGC 自有 API 路由：完全替代原站 /api/*，前端零改动 1:1。
// 数据落自有 SQLite（naApiStore），生成走用户配置的 ai.qingman.lat。
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createStore } = require('../services/naApiStore');
const { decodeUploadName } = require('../utils/uploadName');
const requestContext = require('../services/requestContext.js');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 80 * 1024 * 1024 } });

// 资产图单价（与 /api/asset-image-models 的 credits_per_image 保持一致）
const ASSET_IMAGE_CREDITS = 2;

/**
 * 变体描述前缀：基于原版创建的变体，描述里必须标明原版角色。
 * 已有同义前缀时不重复添加。
 */
function withVariantBasePrefix(baseName, description) {
  const base = String(baseName == null ? '' : baseName).trim();
  let desc = String(description == null ? '' : description).trim();
  if (!base) return desc;
  // 新格式「基于X，仅变化」已经是最终形态，原样返回，避免被旧逻辑截成只剩前缀。
  if (/^基于[^，,]{1,20}[，,]/.test(desc)) return desc;
  const prefix = `基于${base}：`;
  if (desc.startsWith('基于')) {
    // 兼容旧格式「基于原版「XX」创建的变体；实际描述」，只保留实际描述
    const m = desc.match(/^基于[^；;：:]*[；;：:]\s*([\s\S]+)$/);
    const rest = m ? m[1].trim() : '';
    return rest ? `${prefix}${rest}` : prefix;
  }
  return desc ? `${prefix}${desc}` : prefix;
}

function createNaApiRouter({ config, db, log, uploadDir }) {
  const router = express.Router();
  const S = createStore(db);
  const imageClient = require('../services/imageClient');
  const { uploadToImageProxy } = require('../services/uploadService');
  const videoService = require('../services/videoService');
  const aiClient = require('../services/aiClient');
  const channelPool = require('../services/channelPool');
  const safeJson = require('../utils/safeJson');
  const novelImportService = require('../services/novelImportService');
  const promptContracts = require('../services/promptContracts');
  const skillPack = require('../services/skillPackService');
  const remoteConfig = require('../services/remoteConfig');
  const { inferApproxAge, normalizeAge } = require('../services/ageInfer');
  // 资产生图提示词的唯一拼装/清洗入口（白名单 + 风格剔除 + 变体身份锁）
  const assetPrompt = require('../services/assetPromptService.js');
  const assetDesc = require('../services/assetDescService.js');
  const promptAudit = require('../services/promptAuditService.js');
  // 站位图：不同人物必须是不同的脸（禁双胞胎/分身）；生成后用视觉模型审图并打标。
  const stationPrompt = require('../services/stationPromptService.js');
  const stationFace = require('../services/stationFaceService.js');
  const stationRefImage = require('../services/stationRefImageService.js');
  // 变体与主版「是不是同一个人」的粗略比对（生成后自动跑，只打标签）
  const variantFace = require('../services/variantFaceService.js');
  // 道具判定（分类 + 打分 + 阈值；配置在库，规则只有类别与特征，不写具体物品名）
  const propJudge = require('../services/propJudgeService.js');
  // 声音行（对白/内心独白/旁白）识别与保留：全站唯一的识别入口，规则带版本号。
  const voiceLine = require('../services/voiceLineService.js');
  // 分镜时长引擎：按语速/情绪/停顿算朗读时长，长旁白按语义拆镜（程序层，零模型调用）
  const shotTiming = require('../services/shotTimingService.js');
  const scriptElement = require('../services/scriptElementService');
  const scriptContract = require('../services/scriptContract.js');
  // 剧本→分镜的导演规范（整体规划/叙事/摄影/动作接续/表演声音/光影/时长/自检）。
  // 规范跟项目走、带版本号、可配置，不含任何具体剧本或人物，避免写死。
  const storyboardDirector = require('../services/storyboardDirectorService.js');

  // ── 资产提取任务治理（2026-12-06）──────────────────────────────────────
  // PM2 重启会打断进程内所有正在跑的资产提取任务。
  // 旧做法是启动时直接标失败，用户会以为资产丢了、反复重提（2026-12-08）。
  // 现在改为自动恢复执行：从 na_jobs.request 还原参数，重新跑完并落库。
  // 运行中的任务定期刷新 updated_at，超过阈值仍未刷新的由定时扫描回收。
  const ASSET_TABLE_STALE_MS = 8 * 60 * 1000;
  const ASSET_TABLE_MAX_CONCURRENT = 2;
  let assetTableActive = 0;
  const assetTableWaiters = [];
  function acquireAssetTableSlot() {
    if (assetTableActive < ASSET_TABLE_MAX_CONCURRENT) {
      assetTableActive += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => assetTableWaiters.push(resolve));
  }
  function releaseAssetTableSlot() {
    assetTableActive = Math.max(0, assetTableActive - 1);
    if (assetTableWaiters.length) {
      assetTableActive += 1;
      assetTableWaiters.shift()();
    }
  }
  function recoverStaleAssetTableJobs() {
    try {
      const cutoff = new Date(Date.now() - ASSET_TABLE_STALE_MS).toISOString();
      const r = db.prepare("UPDATE na_jobs SET status='failed', error=? WHERE kind='creation:asset_table' AND status='processing' AND updated_at < ?")
        .run('任务长时间无响应，已自动结束，请重新点击生成资产', cutoff);
      if (r.changes) log?.warnw?.('已回收超时资产提取任务', { count: r.changes });
    } catch (e) {
      log?.errorw?.('回收超时资产提取任务失败', { error: e.message });
    }
  }
  // 服务重启后自动恢复未完成的资产提取任务，而不是让用户以为资产丢失（2026-12-08）。
  try {
    const pending = db.prepare("SELECT id, project_id, account_id, request FROM na_jobs WHERE kind='creation:asset_table' AND status='processing'").all();
    for (const job of pending) {
      let body = {};
      try { body = JSON.parse(job.request || '{}'); } catch (_) {}
      // 恢复执行没有 HTTP 请求上下文，必须显式用 job 的提交账号包裹，
      // 否则 currentAccountId() 回退到 acc_northaigc_local，把资产写进本地测试账号名下
      // （listExtractedAssets 只看 project_id，这些脏数据会串到正式账号的项目里）。
      const jobAccountId = job.account_id
        || (db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(job.project_id) || {}).account_id;
      setImmediate(() => {
        void acquireAssetTableSlot().then(async () => {
          const keepAlive = setInterval(() => {
            try { db.prepare('UPDATE na_jobs SET updated_at=? WHERE id=?').run(new Date().toISOString(), job.id); } catch (_) {}
          }, 30000);
          const run = async () => {
            try {
              await generateAssetTable(db, log, S, job.project_id, job.id, body);
            } catch (e) {
              S.updateJob(job.id, { status: 'failed', error: e?.message || '恢复执行失败' });
            } finally {
              clearInterval(keepAlive);
              releaseAssetTableSlot();
            }
          };
          if (jobAccountId) await requestContext.runWithUser({ account_id: jobAccountId }, run);
          else await run();
        });
      });
    }
    if (pending.length) log?.warnw?.('已自动恢复重启前的资产提取任务', { count: pending.length });
  } catch (e) {
    log?.errorw?.('恢复重启遗留任务失败', { error: e.message });
  }
  const assetTableStaleTimer = setInterval(recoverStaleAssetTableJobs, 60000);
  assetTableStaleTimer.unref?.();

  // ── 分镜任务治理（2026-12-08 第九轮）──────────────────────────────
  // 与资产提取同口径的两道防线。旧实现分镜任务没有任何兜底：PM2 重启杀掉
  // 进程内任务后，na_jobs 永远停在 processing，前端每 2 秒轮询永远显示
  // 「后台生成中…」，失败也永远等不到错误说明（用户实测卡了 5 小时+）。
  // 1) 服务启动时自动恢复重启前未完成的分镜任务；
  // 2) 运行中任务 30s 心跳刷新 updated_at，超 20 分钟无心跳的定时标失败
  //    （分镜单集 4-6 分钟、含重试最长约 15 分钟，阈值放宽避免误杀长任务）。
  const SB_JOB_KIND = 'storyboard_batch';
  const SB_STALE_MS = 20 * 60 * 1000;
  function recoverStaleStoryboardJobs() {
    try {
      const cutoff = new Date(Date.now() - SB_STALE_MS).toISOString();
      const r = db.prepare("UPDATE na_jobs SET status='failed', error=? WHERE kind=? AND status='processing' AND updated_at < ?")
        .run('任务长时间无响应（服务可能已重启中断），已自动结束，请重新点击生成分镜', SB_JOB_KIND, cutoff);
      if (r.changes) log?.warnw?.('已回收超时分镜任务', { count: r.changes });
    } catch (e) {
      log?.errorw?.('回收超时分镜任务失败', { error: e.message });
    }
  }
  (async () => {
    try {
      const pending = db.prepare("SELECT id, project_id, account_id, request FROM na_jobs WHERE kind=? AND status='processing'").all(SB_JOB_KIND);
      let sbCursor = 0;
      const sbWorker = async () => {
        while (sbCursor < pending.length) {
          const job = pending[sbCursor++];
          let body = {};
          try { body = JSON.parse(job.request || '{}'); } catch (_) {}
          const jobAccountId = job.account_id
            || (db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(job.project_id) || {}).account_id;
          await new Promise((resolve) => setImmediate(resolve));
          const keepAlive = setInterval(() => {
            try { db.prepare('UPDATE na_jobs SET updated_at=? WHERE id=?').run(new Date().toISOString(), job.id); } catch (_) {}
          }, 30000);
          try {
            const run = async () => {
              try {
                await runStoryboardGeneration({ ...job, request: body });
              } catch (e) {
                S.updateJob(job.id, { status: 'failed', error: e?.message || '恢复执行失败' });
              }
            };
            if (jobAccountId) await requestContext.runWithUser({ account_id: jobAccountId }, run);
            else await run();
          } finally {
            clearInterval(keepAlive);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, pending.length) }, sbWorker));
      if (pending.length) log?.warnw?.('已自动恢复重启前的分镜任务', { count: pending.length });
    } catch (e) {
      log?.errorw?.('恢复重启遗留分镜任务失败', { error: e.message });
    }
  })();
  const sbStaleTimer = setInterval(recoverStaleStoryboardJobs, 60000);
  sbStaleTimer.unref?.();

  // 历史资产图以 data:image base64 存库（单张 2-5MB）。列表接口若原样返回，
  // 几十个资产会形成 70MB+ 的 JSON，导入视频画布时会被网关截断/超时，
  // 前端表现为“接口未返回有效数据”。这里把 base64 落成 /static 文件，只回传 URL。
  const materializedImageUrls = new Map();
  function materializeAssetImageUrl(req, raw) {
    const s = String(raw || '');
    const m = s.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (!m) return s;
    const ext = /jpe?g/i.test(m[1]) ? 'jpg' : (/webp/i.test(m[1]) ? 'webp' : 'png');
    const hash = crypto.createHash('sha1').update(m[2]).digest('hex');
    const rel = `assets/${hash}.${ext}`;
    if (!materializedImageUrls.has(rel)) {
      // 必须写到 /static 实际挂载的目录（config.storage.local_path），否则会被前端兜底页接走。
      const dir = path.join(imageStoragePaths().storageLocalPath, 'assets');
      const file = path.join(dir, `${hash}.${ext}`);
      try {
        if (!fs.existsSync(file)) {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
        }
        materializedImageUrls.set(rel, true);
      } catch (e) {
        log?.errorw?.('资产图落盘失败，回退 base64', { error: e.message });
        return s;
      }
    }
    return `${publicBaseUrl(req)}/static/${rel}`;
  }
  // 生图服务只稳定接受 base64 data URL：本站 /static 读文件，远程 URL 先下载再转 base64，
  // 否则会把 URL 当 base64 解析，上游报 “invalid base64 image data”。
  const remoteRefDataUrls = new Map();
  async function providerSafeRefUrl(rawUrl) {
    const s = String(rawUrl || '');
    if (!s || s.startsWith('data:')) return s;
    const marker = '/static/';
    const index = s.indexOf(marker);
    if (index >= 0) {
      try {
        const rel = decodeURIComponent(s.slice(index + marker.length).split('?')[0]);
        const roots = [imageStoragePaths().storageLocalPath, uploadDir].filter(Boolean);
        let file = '';
        for (const root of roots) {
          const base = path.resolve(root);
          const candidate = path.resolve(base, rel);
          if (candidate.startsWith(base + path.sep) && fs.existsSync(candidate)) { file = candidate; break; }
        }
        if (file) {
          const buf = fs.readFileSync(file);
          const ext = path.extname(file).toLowerCase();
          const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : (ext === '.webp' ? 'image/webp' : 'image/png');
          return `data:${mime};base64,${buf.toString('base64')}`;
        }
        // 本站 /static 文件找不到时直接丢弃这条参考图，避免把 URL 当 base64 发给上游导致整张失败。
        return '';
      } catch (_) {}
    }
    if (/^https?:\/\//i.test(s)) {
      if (remoteRefDataUrls.has(s)) return remoteRefDataUrls.get(s);
      try {
        const resp = await fetch(s, { signal: AbortSignal.timeout(15000) });
        if (resp.ok) {
          const mime = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
          const buf = Buffer.from(await resp.arrayBuffer());
          if (buf.length && mime.startsWith('image/')) {
            const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
            if (remoteRefDataUrls.size > 24) remoteRefDataUrls.clear();
            remoteRefDataUrls.set(s, dataUrl);
            return dataUrl;
          }
        }
      } catch (_) {}
    }
    return s;
  }
  const pid = (req) => req.query?.projectId || req.query?.project_id || req.body?.projectId || req.body?.project_id || '';
  // 服务端渲染时的占位符（__AUTO__ / __PROJECT_ID__）不是真实项目。以前剧本/小说接口
  // 会照单全收并建一条假记录：页面看起来空白、保存也"成功"，刷新回真实项目就发现
  // 粘贴的原文和删改都没了。这里统一拦住，让前端先等到真实 projectId。
  const isUnreadyProject = (value) => {
    const id = String(value || '').trim();
    return !id || id === '__AUTO__' || id === '__PROJECT_ID__';
  };

  // ---- 多用户数据隔离：请求级鉴权 + 项目归属校验 ----
  const requestContext = require('../services/requestContext.js');
  const videoCapabilityService = require('../services/videoCapabilityService.js');
  const videoPromptService = require('../services/videoPromptService.js');
  const referenceMediaService = require('../services/referenceMediaService.js');
  // 无需登录/无需归属校验的公开接口（配置、模型列表、支付配置等公共数据）。
  const PUBLIC_PATHS = new Set([
    '/config/public', '/license/status', '/license/profile',
    '/models/capabilities', '/asset-image-models', '/voice-library', '/voices',
    '/recharge/config', '/recharge/packages', '/recharge/orders', '/recharge/redeem',
    '/skills/community', '/public-library/assets', '/reference-packs',
    '/credit/estimate',
    // 能力表管理接口自身用管理端 token 鉴权（requireAdminToken），不走普通用户会话。
    '/admin/video-capabilities',
  ]);
  router.use((req, res, next) => {
    const p = String(req.path || '');
    if (PUBLIC_PATHS.has(p)) return next();
    const user = requestContext.currentUser();
    // 未登录：业务接口一律 401（前端 auth-shell 收到 401 会静默跳登录页）。
    if (!user) return fail(res, '请先登录', 401);
    // multipart（multer）处理完文件后 AsyncLocalStorage 上下文可能丢失，
    // 这里把账号挂在 req 上，上传类接口用它恢复上下文。
    req.accountId = user.account_id;
    // 携带 projectId 的请求：校验项目归属，不属于当前用户返回 404（不泄露存在性）。
    // __AUTO__ / __PROJECT_ID__ 是服务端渲染时的占位符（真实 id 由前端引导脚本异步创建），
    // 不能当成真实项目校验，否则新账号首次打开页面时会话等接口会被连累返回 404。
    const isPlaceholder = (v) => v === '__AUTO__' || v === '__PROJECT_ID__';
    const projectId = pid(req);
    // 账号会话检查与项目无关：前端引导脚本会给所有 /api/* 自动补 projectId，
    // 打开别人的项目链接时这里会 404，auth-shell 误判成"账号状态异常"并锁死工作区。
    const skipProjectGuard = p === '/accounts/session';
    if (!skipProjectGuard && projectId && !isPlaceholder(projectId) && !S.isProjectOwner(projectId, user.account_id)) {
      return fail(res, '项目不存在或无权访问', 404);
    }
    // 路径参数 :id 形式的项目接口（/projects/:id 等）。
    const m = p.match(/^\/projects\/([^/]+)/);
    if (m && m[1] && m[1] !== ':id' && !isPlaceholder(m[1]) && !S.isProjectOwner(m[1], user.account_id)) {
      return fail(res, '项目不存在或无权访问', 404);
    }
    next();
  });
  const imageStoragePaths = () => {
    const st = config?.storage || {};
    return {
      filesBaseUrl: st.base_url ? String(st.base_url).replace(/\/$/, '') : '',
      storageLocalPath: path.isAbsolute(String(st.local_path || ''))
        ? String(st.local_path)
        : path.join(process.cwd(), st.local_path || './data/storage'),
    };
  };
  const ok = (res, data) => res.json({ ok: true, ...(data || {}) });
  const fail = (res, msg, code = 400, extra = {}) => res.status(code).json({ ok: false, error: msg, detail: msg, ...extra });

  // 视频参考素材：画布提交的是 asset://ID 或上传返回的 /static 路径，统一转成公网绝对地址
  const publicBaseUrl = (req) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim() || 'https';
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    return host ? proto + '://' + host : '';
  };
  const absoluteMediaUrl = (req, raw) => {
    let u = String(raw || '').trim();
    if (!u) return '';
    // 画布参考包引用 reference://ref_x（2026-12-18 R8）：
    // 旧逻辑会把它拼成 https://站点/reference://ref_x，上游取到 HTML 后报
    // 「media metadata is invalid」。这里按 na_references.url 解析成真实图片地址。
    if (u.startsWith('reference://')) {
      const refId = u.slice('reference://'.length).trim().replace(/^[/]+/, '');
      let resolved = '';
      if (refId) {
        try {
          const projectId = pid(req);
          const row = projectId
            ? db.prepare('SELECT url FROM na_references WHERE id=? AND project_id=?').get(refId, projectId)
            : db.prepare('SELECT url FROM na_references WHERE id=?').get(refId);
          resolved = String(row?.url || '').trim();
        } catch (_) {}
      }
      u = resolved;
      if (!u) return '';
    }
    if (u.startsWith('asset://')) {
      const rawId = u.slice('asset://'.length).trim();
      let resolved = '';
      if (rawId) {
        // 提取资产的 id 形如 asset_xxx，图片存在 data.image_url 里；
        // 旧数据也可能是数字 id 存在 assets 表。两种都要能解析，不能再按数字截断。
        try {
          const extracted = S.getExtractedAsset(rawId);
          resolved = String(extracted?.image_url || extracted?.remote_image_url || extracted?.url || '').trim();
        } catch (_) {}
        if (!resolved) {
          try {
            const asset = db.prepare('SELECT url FROM assets WHERE id = ?').get(/^\d+$/.test(rawId) ? Number(rawId) : rawId);
            resolved = String(asset?.url || '').trim();
          } catch (_) {}
        }
      }
      u = resolved;
      if (!u) return '';
    }
    if (/^(https?:|data:|blob:)/i.test(u)) return u;
    const base = publicBaseUrl(req);
    return base ? base + (u.startsWith('/') ? u : '/' + u) : u;
  };
  const mediaList = (req, value) => {
    const list = Array.isArray(value) ? value : (value ? [value] : []);
    return list.map((item) => absoluteMediaUrl(req, item)).filter(Boolean);
  };
  const asyncRoute = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    log.errorw('naApi error', { error: e.message, path: req.originalUrl });
    if (!res.headersSent) fail(res, e.message || '内部错误', 500);
  });

  // ---------- 画布素材预上传：导入时先把参考图转成公网图床地址 ----------
  const CLOUD_PROXY_HOST = 'imageproxy.zhongzhuan.chat';
  const isCloudProxyUrl = (value) => {
    try { return new URL(String(value || '')).hostname.toLowerCase() === CLOUD_PROXY_HOST; }
    catch (_) { return false; }
  };
  const cloudMimeFromPath = (file) => ({
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp',
  }[path.extname(String(file || '')).toLowerCase()] || 'image/jpeg');
  const cloudCacheKey = (raw, resolved) => {
    const s = String(raw || '').trim();
    const idx = s.indexOf('/static/');
    if (idx >= 0) return s.slice(idx + '/static/'.length).split(/[?#]/)[0];
    if (/^data:/i.test(s)) return 'sha256:' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);
    return 'url:' + crypto.createHash('sha256').update(String(resolved || s)).digest('hex').slice(0, 32);
  };
  async function resolveCloudifySource(req, raw) {
    const u = absoluteMediaUrl(req, raw);
    if (!u) return null;
    const dataMatch = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(u);
    if (dataMatch) {
      try { return { buffer: Buffer.from(dataMatch[2], 'base64'), mime: dataMatch[1], key: '' }; }
      catch (_) { return null; }
    }
    let rel = '';
    try {
      const pathname = decodeURIComponent(new URL(u).pathname);
      const idx = pathname.indexOf('/static/');
      if (idx >= 0) rel = pathname.slice(idx + '/static/'.length).replace(/^\/+/, '');
    } catch (_) {
      const idx = String(u).indexOf('/static/');
      if (idx >= 0) rel = String(u).slice(idx + '/static/'.length).split(/[?#]/)[0].replace(/^\/+/, '');
    }
    if (rel) {
      for (const root of [imageStoragePaths().storageLocalPath, uploadDir]) {
        const fp = path.join(root, rel.split(/[?#]/)[0]);
        try {
          if (fs.existsSync(fp)) return { buffer: fs.readFileSync(fp), mime: cloudMimeFromPath(fp), key: rel };
        } catch (_) {}
      }
    }
    if (/^https?:\/\//i.test(u) && !isCloudProxyUrl(u)) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length && buf.length <= 20 * 1024 * 1024) {
            return { buffer: buf, mime: String(r.headers.get('content-type') || 'image/jpeg').split(';')[0], key: '' };
          }
        }
      } catch (_) {}
    }
    return null;
  }
  // 自有公网静态地址（storage.base_url + /static 之后的相对路径），永久有效
  const publicStaticUrlForRel = (rel) => {
    try {
      const base = String(require('../config').loadConfig()?.storage?.base_url || '').replace(/\/$/, '');
      const key = String(rel || '').replace(/^\/+/, '');
      if (!base || !key || /^(url:|sha256:|https?:)/i.test(key)) return '';
      return base + '/' + key;
    } catch (_) {
      return '';
    }
  };
  router.post('/media/cloudify', asyncRoute(async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];
    const results = await Promise.all(rawItems.map(async (item, pos) => {
      const resultIndex = Number.isFinite(Number(item?.index)) ? Number(item.index) : pos;
      const raw = String(item?.url || (item?.assetId ? 'asset://' + item.assetId : '') || '').trim();
      if (!raw) return { index: resultIndex, url: '', error: '缺少素材地址' };
      if (isCloudProxyUrl(raw)) {
        // 第三方图床会定期清图：能反查到本地素材就换回自有公网地址
        try {
          const key = imageClient.getProxyCacheKeyByUrl(db, raw);
          const pub = key ? publicStaticUrlForRel(key) : '';
          const rel = String(key || '').replace(/^\/+/, '');
          const root = imageStoragePaths().storageLocalPath;
          if (pub && rel && root && fs.existsSync(path.join(root, rel))) {
            return { index: resultIndex, url: pub, cached: false, healed: true };
          }
        } catch (_) {}
        return { index: resultIndex, url: raw, cached: true, skipped: true };
      }
      try {
        const resolved = absoluteMediaUrl(req, raw);
        const cacheKey = cloudCacheKey(raw, resolved);
        // 本地素材一律返回自有公网地址，不再依赖第三方图床
        const cachePub = publicStaticUrlForRel(cacheKey);
        if (cachePub) {
          imageClient.setProxyCache(db, cacheKey, cachePub);
          return { index: resultIndex, url: cachePub, cached: true, self_hosted: true };
        }
        const cached = imageClient.getProxyCache(db, cacheKey);
        if (cached) return { index: resultIndex, url: cached, cached: true };
        const source = await resolveCloudifySource(req, raw);
        if (!source?.buffer?.length) throw new Error('素材文件不可读取');
        const selfPub = source.key ? publicStaticUrlForRel(source.key) : '';
        if (selfPub) {
          imageClient.setProxyCache(db, source.key, selfPub);
          return { index: resultIndex, url: selfPub, cached: false, self_hosted: true };
        }
        const proxyUrl = await uploadToImageProxy(source.buffer, source.mime, log,
          'canvas_preupload_' + Date.now() + '_' + resultIndex);
        if (!proxyUrl) throw new Error('图床上传失败');
        imageClient.setProxyCache(db, source.key || cacheKey, proxyUrl);
        return { index: resultIndex, url: proxyUrl, cached: false };
      } catch (e) {
        return { index: resultIndex, url: '', error: String(e?.message || e) };
      }
    }));
    ok(res, { results });
  }));

  // ---------- 小说转剧本：本地队列 + 自有 LLM ----------
  const countChars = (s) => (s || '').replace(/\s/g, '').length;

  // 集数归一化：资产可能来自 LLM（"第1集"）、旧数据（"E01"）、剧本表键（"1"/"一"）。
  // 全链路统一成数字，否则「按集生成资产」「按集查看」会把不同写法当成不同集。
  const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  function chineseNumberToInt(text) {
    const s = String(text || '').trim();
    if (!s) return 0;
    if (/^\d+$/.test(s)) return Number(s);
    let total = 0, section = 0, current = 0;
    for (const ch of s) {
      if (CN_DIGITS[ch] !== undefined) current = CN_DIGITS[ch];
      else if (ch === '十') { section += (current || 1) * 10; current = 0; }
      else if (ch === '百') { section += (current || 1) * 100; current = 0; }
      else if (ch === '千') { section += (current || 1) * 1000; current = 0; }
      else if (ch === '万') { total += (section + current || 1) * 10000; section = 0; current = 0; }
      else return 0;
    }
    return total + section + current;
  }
  function episodeNumberAny(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    let m = /^E(\d+)(?:_S\d+)?$/i.exec(s);
    if (m) return Number(m[1]);
    m = /第\s*([0-9一二两三四五六七八九十百千万零〇]+)\s*集/.exec(s);
    if (m) return /^\d+$/.test(m[1]) ? Number(m[1]) : chineseNumberToInt(m[1]) || null;
    if (/^[0-9一二两三四五六七八九十百千万零〇]+$/.test(s)) return chineseNumberToInt(s) || null;
    return null;
  }
  function episodeTag(n) { return `第${Number(n)}集`; }
  // 资产提取结果缓存（2026-12-10）：同一段剧本 + 同一提示词 30 分钟内直接复用，
  // 任务重试/重复提取时不必把已成功的块再喂一次模型。Key 用完整 prompt 的 sha1，
  // 后台模板一改 prompt 就变，缓存自然失效。
  const ASSET_EXTRACT_CACHE_TTL_MS = 30 * 60 * 1000;
  const ASSET_EXTRACT_CACHE_MAX = 300;
  const assetExtractCache = new Map();
  function assetCacheGet(key) {
    const hit = assetExtractCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > ASSET_EXTRACT_CACHE_TTL_MS) { assetExtractCache.delete(key); return null; }
    assetExtractCache.delete(key);
    assetExtractCache.set(key, hit); // LRU：命中后挪到队尾
    return JSON.parse(JSON.stringify(hit.arr)); // 深拷贝，避免调用方往数组里 push 污染缓存
  }
  function assetCacheSet(key, arr) {
    if (assetExtractCache.has(key)) assetExtractCache.delete(key);
    while (assetExtractCache.size >= ASSET_EXTRACT_CACHE_MAX) {
      const oldest = assetExtractCache.keys().next().value;
      assetExtractCache.delete(oldest);
    }
    assetExtractCache.set(key, { at: Date.now(), arr: JSON.parse(JSON.stringify(arr)) });
  }
  function assetNameKey(name) { return String(name || '').trim().toLowerCase().replace(/\s+/g, ''); }
  // 「林菲（换装）」→「林菲」：历史变体数据缺 variant_of_name 时，用名字里的状态后缀反推原版名。
  // 只认状态类后缀，避免把「陈默（青年）」这类正常名字误拆。
  function baseNameFromVariantName(name) {
    const s = String(name || '').trim();
    const m = s.match(/^(.+?)[（(]([^）)]{1,12})[）)]\s*$/);
    if (!m) return '';
    if (!/装|态|后|前|版|伤|湿|醉|孕|病|雪|血|绑|裸|浴|礼服|西装|睡衣|病号|裙|衫|裤|鞋|袍|服|衣|T恤|背心/.test(m[2])) return '';
    return m[1].trim();
  }
  // 变体标签：用具体服饰/状态命名（林菲（吊带裙）），不再统一叫「换装」。
  // 只取服饰名词，去掉颜色/长短/材质等修饰，保证标签短、可读、跨项目通用。
  const VARIANT_GARMENT_WORDS = [
    '吊带裙', '连衣裙', '包臀裙', '半身裙', '长裙', '短裙', '睡裙', '裙',
    '白大褂', '大褂', '衬衫', 'T恤', '卫衣', '旗袍', '礼服', '校服', '制服',
    '西装', '西服', '外套', '风衣', '大衣', '夹克', '毛衣', '针织衫', '开衫',
    '睡衣', '睡袍', '浴袍', '浴巾', '泳衣', '内衣', '背心', '吊带',
    '家居服', '居家服', '运动服', '羽绒服', '病号服',
    '长裤', '短裤', '牛仔裤', '运动裤', '阔腿裤', '打底裤', '裤',
    '高跟鞋', '拖鞋', '袜', '围裙', '棉衣', '旧衣', '上衣',
  ];
  // 状态类变体（受伤/湿透/被绑…）优先用状态词做标签，比服饰词更贴切
  const VARIANT_STATE_WORDS = [
    '衣物凌乱', '衣衫凌乱', '湿透', '淋湿', '打湿', '汗湿', '湿身', '受伤', '重伤', '染血', '血迹',
    '被绑', '捆绑', '蒙眼', '孕肚', '怀孕', '病斑', '病号', '破口', '撕裂', '脏污', '赤膊',
    '包扎', '绷带', '病容', '疲惫', '憔悴', '灰头土脸', '断臂', '瘸腿', '昏迷', '失明', '醉态', '受制',
  ];
  // 人物变体统一命名：服饰与状态都标注成「名字（变体--受伤）」「名字（变体--睡袍）」，
  // 页面一眼能看出这是变体、变的是什么；variant_label 仍只存状态词本身，供匹配逻辑使用。
  function characterVariantName(baseName, label) {
    return `${String(baseName || '').trim()}（变体--${String(label || '').trim()}）`;
  }
  function annotateCharacterVariantNames(entries) {
    for (const e of entries || []) {
      if (!e || e.type !== '人物' || e.variant_type !== 'derivative') continue;
      const base = String(e.variant_of_name || baseNameFromVariantName(e.name) || '').trim();
      const label = variantOutfitLabel(e.variant_label || e.state_description || e.name);
      if (!base || !label || label === '换装') continue;
      e.variant_label = label;
      e.name = characterVariantName(base, label);
      e.display_name = e.name;
      e.variant_tag = `变体--${label}`;
      e.variant_kind = VARIANT_STATE_WORDS.includes(label) ? 'state' : 'outfit';
    }
    return entries;
  }
  function variantOutfitLabel(text) {
    let s = String(text || '').replace(/\s+/g, '');
    s = s.replace(/^(?:基于[^，,]*[，,])/, '');
    s = s.replace(/^(?:换穿|换上|换成|改穿|穿上|披上|再穿|另穿)(?:了|上)?/, '');
    s = s.replace(/^一(?:条|件|套|身|双|只|顶)/, '');
    s = s.replace(/^(?:本集|这一集|此时|此刻|身上|穿着|衣物)/, '');
    s = s.replace(/(?:极短|超短|短款|长款|修身|宽松|紧身|性感|薄款|厚款|浅色|深色|黑色|白色|红色|蓝色|粉色|米色|灰色|绿色|黄色|紫色|棕色|碎花|印花|纯色|细肩带|宽肩带|无袖|丝质|棉质|针织|雪纺|蕾丝|露肩|一字肩)/g, '');
    for (const w of VARIANT_STATE_WORDS) {
      if (s.includes(w)) return w;
    }
    for (const w of VARIANT_GARMENT_WORDS) {
      if (s.includes(w)) return w;
    }
    const fallback = s.replace(/[，。,.;；].*$/, '').trim().slice(0, 8);
    // 兜底标签必须真的像服饰/状态词，否则退回「换装」，避免出现「左手」「本集穿着」这类噪音标签
    return /[衣裙裤衫鞋袜袍服装帽巾套]|湿|伤|绑|孕|凌乱|血|破/.test(fallback) ? fallback : '换装';
  }

  // ── 人物造型/变体归一化（2026-12-14，对标梦漫：主版固定首套造型，变体只保留剧本真实变化）──
  const OUTFIT_NOUN_RE = /衣|衫|袍|裙|裤|鞋|靴|外套|西装|T恤|卫衣|背心|夹克|大衣|风衣|家居服|居家服|运动服|睡衣|浴袍|制服|校服|婚纱|礼服|袜|赤脚|浴巾|毛巾|围裙/;
  function cleanOutfitPhrase(s) {
    return String(s || '')
      .replace(/[「“"『][^」”"』]*[」”"』]/g, '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/^[，,。；;：:\s]+/, '')
      .replace(/^(?:了|着|上|一件|一条|一套|一身|一双|只|一)/, '')
      .replace(/[，,。；;：:].*$/, '')
      .replace(/\s+/g, '')
      .trim();
  }
  function isOutfitClause(p) {
    const s = String(p || '').trim();
    if (!s || !OUTFIT_NOUN_RE.test(s)) return false;
    return /^(?:上装|下装|上衣|裤子|外套|脚穿|身穿|穿着|身着|穿|裹着|披着|配饰|赤脚|未穿)/.test(s)
      || /^(?:米白|黑色|白色|红色|深灰|深蓝|浅蓝|灰色|蓝色|粉色|紫色|绿色|黄色|棕色|碎花|印花|纯色|真丝|丝质|棉质|针织)/.test(s);
  }
  // 人物第一次出镜时穿的整套造型：主版只能取这一套，不能取后续换装，也不能把多套合并。
  function firstOutfitFromSource(source, name) {
    const src = String(source || '');
    const nm = String(name || '').trim();
    if (!src || !nm) return '';
    const idx = src.indexOf(nm);
    if (idx < 0) return '';
    const seg = src.slice(Math.max(0, idx - 60), idx + 240);
    const clauses = seg.split(/[。；;\n]/).map((s) => s.trim()).filter(Boolean);
    const re = /(?:身穿|穿着|身着|穿|换上|换穿|换成|改穿|披着|裹着)([^，。；\n]{2,28})/;
    for (const c of clauses) {
      if (!c.includes(nm)) continue;
      const m = c.match(re);
      if (!m) continue;
      const t = cleanOutfitPhrase(m[1]);
      if (t && OUTFIT_NOUN_RE.test(t)) return t;
    }
    for (const c of clauses) {
      if (!c.includes(nm)) continue;
      const m = c.match(/([^，。；\n]{2,28}(?:开衫|衬衫|西装|卫衣|外套|裙|裤|袍|鞋|靴|制服|校服|家居服|睡衣))/);
      if (m) {
        const t = cleanOutfitPhrase(m[1]);
        if (t) return t;
      }
    }
    return '';
  }
  // 只替换描述里的服饰分句，外貌/五官/发型原样保留。
  function rewriteOutfitClause(desc, outfit) {
    const text = String(desc || '').trim();
    const of = cleanOutfitPhrase(outfit);
    if (!text || !of) return text;
    const parts = text.split(/[，,]/).map((s) => s.trim()).filter(Boolean);
    const kept = parts.filter((p) => !isOutfitClause(p)
      && !/^(?:上装|下装|外套|脚穿|身穿|穿着|身着|穿)(?:为|是)?/.test(p));
    const base = kept.join('，').replace(/[。.；;，,]+$/, '');
    const next = `${base ? `${base}，` : ''}身穿${of}。`;
    return next.length > 220 ? text : next;
  }
  function outfitObjectFromText(outfit, prev) {
    const of = cleanOutfitPhrase(outfit);
    const parts = of.split(/和|与|、/).map((s) => cleanOutfitPhrase(s)).filter(Boolean);
    let top = '';
    let bottom = '';
    for (const p of parts) {
      if (!bottom && /裤|裙/.test(p)) bottom = p;
      else if (!top) top = p;
    }
    if (!top && parts.length) top = parts[0];
    return {
      top, bottom, outerwear: '',
      shoes: prev && prev.shoes ? prev.shoes : '',
      accessories: prev && prev.accessories ? prev.accessories : '',
    };
  }
  const STATE_VARIANT_RULES = [
    { re: /湿透|淋湿|打湿|湿了|湿漉漉|浸透|浇透/, label: '湿透' },
    { re: /受伤|伤口|血迹|染血|淤青|划伤|负伤/, label: '受伤' },
    { re: /包扎|绷带|缠着纱布/, label: '包扎' },
    { re: /病容|面色苍白|咳血|病重|高烧|发烧/, label: '病容' },
    { re: /疲惫|憔悴|筋疲力尽|疲惫不堪/, label: '疲惫' },
    { re: /灰头土脸|满脸灰|满身尘土/, label: '灰头土脸' },
    { re: /断臂|断手|失去一臂/, label: '断臂' },
    { re: /瘸腿|跛脚|一瘸一拐/, label: '瘸腿' },
    { re: /昏迷|昏倒|失去意识/, label: '昏迷' },
    { re: /失明|双目失明|看不见/, label: '失明' },
    { re: /病斑/, label: '病斑' },
    { re: /孕肚|怀孕/, label: '孕肚' },
    { re: /醉酒|酒醉|微醺/, label: '醉态' },
    { re: /被绑|被反绑|反绑|捆绑|蒙眼|蒙着眼|蒙住眼/, label: '受制' },
  ];
  function cleanStateChange(raw, label) {
    let s = String(raw || '').replace(/▲/g, '，').replace(/【[^】]*】/g, '，')
      .replace(/^基于[^，,]{0,20}[，,]/, '')
      .replace(/[，,；;]+/g, '，');
    const parts = s.split(/[，,]/).map((x) => x.trim()).filter(Boolean)
      .filter((x) => !/脸型|五官|眉眼|鼻梁|肤色|身形|发型|发质|年龄|性别|气质|神态|剧本未|原文未|信息未知/.test(x));
    const withState = parts.filter((x) => x.includes(label)
      || /衣|衫|袍|裙|裤|湿|伤|血|斑|孕|酒|绑|蒙|病|疲|憔|灰|断|瘸|昏|盲|包扎|绷带/.test(x));
    const out = (withState.length ? withState : parts).join('，').slice(0, 40).replace(/[，,]$/, '');
    return out || (label === '湿透' ? '衣物湿透' : label);
  }
  // 剧本里真实写出的变化：X 换上/换穿… + 湿透/受伤等状态（必须与角色名同一句）
  function collectScriptVariants(source, name) {
    const src = String(source || '');
    const nm = String(name || '').trim();
    const out = [];
    const seen = new Set();
    if (!src || !nm) return out;
    const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${esc}[^。；\\n]{0,24}?(?:换上|换穿|换成|改穿|穿上|披上|换好)(?:了)?(?:一[条件套双身])?([^，。；\\n]{2,18})`, 'g');
    let m;
    while ((m = re.exec(src))) {
      const rawGarment = cleanOutfitPhrase(m[1]);
      const label = variantOutfitLabel(rawGarment);
      if (!label || label === '换装' || seen.has(label)) continue;
      seen.add(label);
      out.push({ kind: 'outfit', label, change: `换穿${rawGarment || label}` });
    }
    for (const rule of STATE_VARIANT_RULES) {
      if (seen.has(rule.label)) continue;
      const re2 = new RegExp(rule.re.source, 'g');
      let s;
      while ((s = re2.exec(src))) {
        // 同一句内（可跨逗号分句）既出现角色名又出现状态词，且两者相距不远才算：
        // 「周珩连续三天未眠，疲惫不堪」要算到周珩头上，但别人的状态不能算进来。
        const sentences = src.slice(Math.max(0, s.index - 120), s.index + 120)
          .split(/[。；\n▲]/).map((x) => x.trim()).filter(Boolean);
        const hit = sentences.find((x) => {
          if (!rule.re.test(x)) return false;
          const ni = x.indexOf(nm);
          if (ni < 0) return false;
          const si = x.search(rule.re);
          return si >= 0 && Math.abs(si - ni) <= 60;
        });
        if (!hit) continue;
        const change = cleanStateChange(hit.replace(new RegExp(`^${esc}`), '').replace(/^的/, ''), rule.label);
        // 同一处剧情只建一个状态变体：「划伤手臂…包扎了伤口」不要同时出受伤+包扎两张重复卡。
        const changeKey = 'change|' + change;
        if (seen.has(changeKey)) break;
        seen.add(changeKey);
        seen.add(rule.label);
        out.push({ kind: 'state', label: rule.label, change });
        break;
      }
    }
    return out;
  }
  // 变体归一化：同义标签合并、与主版同款丢弃、只保留剧本真实变化。
  function normalizeCharacterVariants(entries, source) {
    const mains = entries.filter((e) => e.type === '人物' && e.variant_type !== 'derivative');
    if (!mains.length) return entries;
    const byName = new Map();
    for (const m of mains) byName.set(assetNameKey(m.name), m);
    const keep = [];
    const planned = new Map();
    const add = (base, rec) => {
      if (!base || !rec || !rec.label) return;
      const baseWardrobe = String(base.description || base.wardrobe || '');
      // 变体标签就是主版当前这套服饰 → 不是变化，不建变体（例：主版穿深灰西装，就不再建「周珩（西装）」）
      if (rec.kind === 'outfit' && baseWardrobe.includes(rec.label)) return;
      if (rec.kind === 'state' && baseWardrobe.includes(rec.label)) return;
      const key = `${assetNameKey(base.name)}|${assetNameKey(rec.label)}`;
      const prev = planned.get(key);
      if (!prev || (!prev.clean && rec.clean)) planned.set(key, { base, ...rec });
    };
    for (const e of entries) {
      if (e.type !== '人物' || e.variant_type !== 'derivative') { keep.push(e); continue; }
      const base = byName.get(assetNameKey(e.variant_of_name));
      const raw = String(e.state_description || e.variant_label || '').trim();
      const label = variantOutfitLabel(e.variant_label || raw);
      if (!base || !label || label === '换装') continue;
      const kind = VARIANT_STATE_WORDS.includes(label) ? 'state' : 'outfit';
      add(base, {
        kind, label, clean: false,
        change: kind === 'outfit' ? `换穿${label}` : cleanStateChange(raw, label),
      });
    }
    for (const m of mains) {
      for (const v of collectScriptVariants(source, m.name)) add(m, { ...v, clean: true });
    }
    const perBase = new Map();
    for (const rec of planned.values()) {
      const { base, kind, label } = rec;
      const baseKey = assetNameKey(base.name);
      const count = perBase.get(baseKey) || 0;
      // 每个角色最多 3 个真实变化，防止状态词把变体列表刷爆
      if (count >= 3) continue;
      perBase.set(baseKey, count + 1);
      const change = kind === 'outfit' ? (rec.change || `换穿${label}`) : cleanStateChange(rec.change, label);
      keep.push({
        type: '人物',
        name: characterVariantName(base.name, label),
        variant_type: 'derivative',
        variant_of_name: base.name,
        variant_label: label,
        state_description: change,
        description: assetDesc.buildVariantDescription(base.name, change),
        image_prompt: buildVariantPrompt(base.name, extractWardrobeText(base.description || ''), change, ''),
        gender: base.gender,
        age: base.age,
        role: base.role || '',
        aliases: [],
        episodes: [...(base.episodes || [])],
        __key: `人物|变体|${assetNameKey(base.name)}|${assetNameKey(label)}`,
      });
    }
    return keep;
  }

  // ── 道具变体（2026-12-14，对标梦漫：完好→折断/破碎/破损/染血出衍生图）──
  // 场景变体由确定性场景链路生成（见 buildDeterministicScenes），LLM 提取的场景会被整体替换，
  // 所以这里不再给场景建变体，避免产生一批马上被淘汰的孤儿变体。
  const PROP_STATE_RULES = [
    { re: /折断|断裂|断成|碎成两截|碎成两段|砸断|斩断|打断|击断/, label: '折断', change: '断成两截' },
    { re: /破碎|砸碎|击碎|劈碎|摔碎|打碎|撞碎/, label: '破碎', change: '碎裂成多块' },
    { re: /破损|损坏|裂口|缺口|崩口/, label: '破损', change: '出现缺口与破损' },
    { re: /裂开|开裂|裂纹/, label: '裂开', change: '表面出现裂纹' },
    { re: /染血|沾血|血迹|血污/, label: '染血', change: '表面沾有血迹' },
    { re: /烧毁|烧焦|焚毁|焦黑/, label: '烧毁', change: '表面焦黑、边缘碳化' },
    { re: /浸湿|打湿|淋湿|湿透/, label: '浸湿', change: '表面被水浸透' },
    { re: /翻倒|倾倒|倒地/, label: '翻倒', change: '倾倒在地上' },
  ];
  // 道具变体：只认「物件名 + 近距状态词」，且排除鞘/柄/盖这类部件，避免把刀鞘裂开算到刀头上。
  function collectPropStates(source, name) {
    const nm = String(name || '').trim();
    if (!nm) return [];
    const out = [];
    const seen = new Set();
    const DAMAGE = new Set(['折断', '破碎', '破损', '裂开']);
    for (const s of String(source || '').split(/[。！？；\n]/)) {
      if (!s.includes(nm)) continue;
      const idx = s.indexOf(nm);
      const near = s.slice(Math.max(0, idx - 6), idx + nm.length + 12);
      const next = s.charAt(idx + nm.length);
      for (const r of PROP_STATE_RULES) {
        if (seen.has(r.label) || !r.re.test(near)) continue;
        // 同一句话里「摔碎/断成两截」只算一个损坏状态，避免同一事件建两条变体
        if (DAMAGE.has(r.label) && out.some((o) => DAMAGE.has(o.label))) continue;
        if (/^[鞘柄盖口身面角边环带座底头尾穗匣盒]$/.test(next)) continue;
        seen.add(r.label);
        out.push({ label: r.label, change: r.change });
      }
      if (out.length >= 2) break;
    }
    return out;
  }
  function buildPropVariantPrompt(base, change) {
    const baseText = String(base.image_prompt || base.description || '').replace(/\s+/g, ' ').slice(0, 220);
    return `【道具变体·基于原版原图修改】沿用原版道具的形制、材质、颜色、尺寸比例、拍摄角度与背景，不得换成另一件物品。原道具：${baseText || base.name}。仅允许变化：${change}。`;
  }
  // 道具变体：只给 LLM 提取出的道具补变体；场景变体由确定性场景链路生成。
  function normalizePropVariants(entries, source) {
    const list = entries.slice();
    // 同义标签合并：模型写「碎裂/破碎」时不再重复建一条
    const canonLabelOf = (label) => canonicalPropStateLabel(String(label || '').trim());
    const add = (v) => {
      const exists = list.find((e) => e.name === v.name);
      if (exists) {
        // 更早的链路（单集确定性兜底）也会建同名变体，但描述是剧本原文、缺「基于主版名」前缀，
        // 落地时会被变体描述校验丢弃。这里用规范化描述覆盖它，避免「变体建了却存不进去」。
        if (!String(exists.description || '').trim().startsWith('基于')) Object.assign(exists, v);
        return;
      }
      const dup = list.some((e) => e && e.type === v.type && e.variant_type === 'derivative'
        && assetNameKey(e.variant_of_name) === assetNameKey(v.variant_of_name)
        && assetNameKey(canonLabelOf(e.variant_label)) === assetNameKey(canonLabelOf(v.variant_label)));
      if (!dup) list.push(v);
    };
    for (const b of entries.filter((e) => e.type === '道具' && e.variant_type !== 'derivative')) {
      for (const st of collectPropStates(source, b.name).slice(0, 2)) {
        add({
          type: '道具', name: `${b.name}（${st.label}）`,
          description: assetDesc.buildVariantDescription(b.name, st.change),
          image_prompt: buildPropVariantPrompt(b, st.change),
          variant_type: 'derivative', variant_of_name: b.name, variant_label: st.label,
          state_description: st.change, episodes: [...(b.episodes || [])],
          __key: `道具|变体|${assetNameKey(b.name)}|${assetNameKey(st.label)}`,
        });
      }
    }
    // 主版=完好：给某道具建了「（折断/破碎/破损…）」衍生图之后，把主版描述里的状态句剥离。
    // 否则主版图本身就是坏的（如描述写「断裂成两截」），衍生图再坏一次，两张图没差别
    // （对标梦漫：环首刀 = 完好，环首刀（折断）= 断成两截）。
    const CLAUSE_RE = {
      折断: /折断|断裂|断成|碎成两|断口|折成/,
      破碎: /破碎|碎成|碎裂|摔碎|砸碎|碎片|裂纹|断口|成数块|成多块/,
      破损: /破损|凹陷|损坏|缺口|磕碰|磨损/,
      裂开: /裂开|开裂|裂纹/,
      染血: /血/,
      烧毁: /烧毁|焦黑|焦糊|焚毁/,
      浸湿: /湿透|浸湿|打湿|淋湿|湿漉/,
      翻倒: /翻倒|倾倒|倒地/,
    };
    for (const b of list.filter((e) => e.type === '道具' && e.variant_type !== 'derivative')) {
      const labels = [...new Set(list.filter((e) => e.type === '道具' && e.variant_type === 'derivative'
        && assetNameKey(e.variant_of_name) === assetNameKey(b.name))
        .map((e) => canonicalPropStateLabel(e.variant_label)))];
      if (!labels.length) continue;
      const res = labels.map((l) => CLAUSE_RE[l]).filter(Boolean);
      if (!res.length) continue;
      const strip = (text) => {
        const src = String(text || '');
        if (!src) return src;
        const keep = src.split(/[，,；;。]/).map((x) => x.trim())
          .filter((x) => x && !res.some((re) => re.test(x)));
        const out = keep.join('，').replace(/[，,]{2,}/g, '，').replace(/^[，,]+|[，,]+$/g, '').trim();
        return out.length >= 8 ? out : `${b.name}，完好状态，材质与工艺符合年代，纯色背景，产品级特写`;
      };
      b.description = strip(b.description);
      b.image_prompt = strip(b.image_prompt);
    }
    return list;
  }

  // 最长公共子串长度：判断同一实体的不同叫法（黑衣人/黑衣男子、瓷瓶/金纹瓷瓶）。
  function commonSubstrLen(a, b) {
    a = String(a || ''); b = String(b || '');
    if (!a || !b) return 0;
    let best = 0;
    const dp = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      for (let j = b.length; j >= 1; j--) {
        if (a[i - 1] === b[j - 1]) { dp[j] = (dp[j - 1] || 0) + 1; best = Math.max(best, dp[j]); }
        else dp[j] = 0;
      }
    }
    return best;
  }

  // ── 场景资产关系字段（对标梦漫 set-gen 的四组绑定）────────────────────────
  // 场景不再是孤立记录：从站位图的 ref_scene_name 聚合出镜角色/道具，
  // 从 variant_of 建父子场景关系。source_shot_ids 我方无数据源，恒为空数组，
  // 不编造；待分镜侧产出镜头 id 后再接。纯函数，便于单测与存量回填共用。
  function deriveSceneRelations(allAssets) {
    const list = Array.isArray(allAssets) ? allAssets : [];
    const scenes = list.filter(a => a && a.type === '场景');
    if (!scenes.length) return list;
    const stations = list.filter(a => a && a.type === '人物站位');
    const byScene = new Map();
    for (const st of stations) {
      const sname = String(st.ref_scene_name || '').trim();
      if (!sname) continue;
      const k = assetNameKey(sname);
      if (!byScene.has(k)) byScene.set(k, { characters: new Set(), props: new Set(), stationIds: new Set() });
      const bucket = byScene.get(k);
      for (const c of (Array.isArray(st.ref_characters) ? st.ref_characters : [])) {
        const v = String(c || '').trim(); if (v) bucket.characters.add(v);
      }
      for (const p of (Array.isArray(st.ref_props) ? st.ref_props : [])) {
        const v = String(p || '').trim(); if (v) bucket.props.add(v);
      }
      if (st.id) bucket.stationIds.add(st.id);
    }
    // 只做精确匹配：站位的 ref_scene_name 与场景资产名一一对应。
    // 不做前缀扩散——"山神庙中央""山神庙门外"是独立子场景，角色不能混进"山神庙"。
    const matchSceneBucket = (name) => {
      const k = assetNameKey(name);
      return k ? (byScene.get(k) || null) : null;
    };
    const sceneByName = new Map();
    const sceneById = new Map();
    for (const sc of scenes) { sceneByName.set(assetNameKey(sc.name), sc); if (sc.id) sceneById.set(sc.id, sc); }
    for (const sc of scenes) {
      // 变体场景继承原版的绑定，保证"山神庙（崩塌）"也有同样的出镜角色。
      const parentScene = sc.variant_of ? sceneById.get(sc.variant_of) : null;
      const parentName = sc.variant_of_name || parentScene?.name || '';
      const rootKey = parentName ? assetNameKey(parentName) : assetNameKey(sc.name);
      const bucket = matchSceneBucket(parentName || sc.name) || matchSceneBucket(sc.name) || { characters: new Set(), props: new Set(), stationIds: new Set() };
      sc.ref_characters = [...bucket.characters];
      sc.ref_assets = [...bucket.props];
      sc.source_station_ids = [...bucket.stationIds];
      sc.source_shot_ids = Array.isArray(sc.source_shot_ids) ? sc.source_shot_ids : [];
      // 父子场景：变体指向原版；非变体列出自己的衍生场景。
      if (sc.variant_type === 'derivative' && (sc.variant_of || sc.variant_of_name)) {
        sc.linked_scenes = parentName ? [parentName] : [];
        sc.linked_scene_role = 'child';
      } else {
        const children = scenes.filter(x => x !== sc && x.variant_type === 'derivative'
          && assetNameKey(x.variant_of_name || (sceneById.get(x.variant_of) || {}).name || '') === assetNameKey(sc.name)).map(x => x.name);
        sc.linked_scenes = children;
        sc.linked_scene_role = children.length ? 'parent' : 'standalone';
      }
    }
    return list;
  }
  // 台词呼语/代称，不是别名。别名必须是"这个名字本身"的另一种正式叫法。
  const ALIAS_STOP = /^(我|你|您|他|她|它|我们|你们|他们|她们|大家|众人|诸位|各位|客官|客倌|公子|姑娘|小姐|大人|夫人|老爷|太太|掌柜|老板|先生|女士|哥|大哥|二哥|姐|大姐|妹|妹妹|弟|弟弟|爹|娘|爸爸|妈妈|叔|婶|伯|姨|舅|爷|奶奶|爷爷|姐姐|哥哥|弟弟|嫂子|弟妹|姑妈|姑母|小姨|姑姑|舅舅|叔叔|婶婶|伯父|伯母|岳母|婆婆|公公|儿媳|女婿|老婆|老公|媳妇|丈夫|妻子|儿子|女儿|妈妈|爸爸|外婆|外公|大肚婆|小娘子|师父|师傅|师叔|师兄|师姐|兄台|阿婆|婆婆|老头|老丈|小娘子|汉子|少年|孩子|小子|丫头|丫鬟|仆妇|侍卫|护卫|来人|救命|谁|有人|喂)$/;
  // 称呼语/身份职业：这些是"别人怎么叫他"，不是名字本身的另一种叫法，不能进 aliases。
  const ALIAS_ADDRESS = /^(我|你|您|他|她|它|我们|你们|他们|她们|大家|众人|诸位|各位|客官|客倌|公子|姑娘|小姐|大人|夫人|老爷|太太|少爷|掌柜|老板|先生|女士|师父|师傅|师叔|师兄|师姐|师弟|师妹|兄台|殿下|陛下|王爷|娘娘|长老|掌门|大侠|军爷|汉子|少年|孩子|小子|丫头|丫鬟|仆妇|侍卫|护卫|来人|救命|谁|有人|喂|阿婆|婆婆|老头|老丈|小娘子|婆娘|娘子|相公|夫君|丈夫|妻子|爹|娘|哥|姐|妹|弟|叔|伯|姨|舅|婶|嫂|爷|奶奶|爷爷|父亲|母亲|儿子|女儿|掌柜|东家|小二|伙计|车夫|管家|仆人|下人|侍卫|太医|大夫)$/;
  // 「沈公子」「云蘅姑娘」「陆大人」这类"名+称呼"组合同样是呼语，整条丢掉。
  const ALIAS_ADDRESS_SUFFIX = /(公子|姑娘|小姐|大人|夫人|老爷|太太|少爷|掌柜|老板|先生|女士|师父|师傅|师叔|师兄|师姐|师弟|师妹|兄台|殿下|陛下|王爷|娘娘|长老|掌门|大侠|军爷|客官|小娘子|汉子|丫头|丫鬟|仆妇|侍卫|护卫|姐姐|哥哥|妹妹|弟弟|嫂子|婶婶|叔叔|伯伯|舅舅|姑姑|爷爷|奶奶|婆婆)$/;
  // 别名只保留"名字本身"的另一种正式叫法；呼语、亲属称谓、身份职业一律剔除（2026-12-10）。
  function normalizeAliases(v, canonicalName) {
    const baseKey = assetNameKey(canonicalName || '');
    let arr = [];
    if (Array.isArray(v)) arr = v;
    else if (typeof v === 'string') arr = v.split(/[,，、;；]+/);
    return [...new Set(arr.map(x => String(x || '').trim())
      .filter(x => x && x !== '无' && x !== '未知' && !/^剧本/.test(x))
      .filter(x => !ALIAS_STOP.test(x) && !/^(你|您|我|他|她)/.test(x) && x.length <= 8)
      // 纯称呼语（客官/公子/师父/娘…）直接丢弃
      .filter(x => !ALIAS_ADDRESS.test(x))
      // 「名+称呼」组合（沈公子/云蘅姑娘）直接丢弃
      .filter(x => !ALIAS_ADDRESS_SUFFIX.test(x))
      // 与本人同名不算别名
      .filter(x => !baseKey || assetNameKey(x) !== baseKey)
      // 描述性短语（"新来的凡人""外来凡人""第三亲传"）不是名字
      .filter(x => !/[的之]/.test(x))
      .filter(x => !/(凡人|弟子|外门|内门|亲传|新来的|外来|路人|村民|百姓|众人|旁人|手下|随从)$/.test(x)))].slice(0, 5);
  }
  // ── 性别推断（2026-12-10）─────────────────────────────────────────────
  // 模型长期把"剧本没直接写男女"当成"信息未知"，导致资产卡性别几乎全是未知。
  // 实际剧本里称谓、代词、身份、描写都足以判断；这里做确定性兜底，仅在完全无线索时保留未知。
  const GENDER_MALE_RE = /(男声|男性|男子|男青年|男童|男孩|少年|公子|少爷|老爷|先生|军爷|父亲|父王|儿子|兄弟|哥哥|弟弟|叔父|伯父|舅舅|爷爷|外公|丈夫|夫君|王爷|皇子|太子|皇上|皇帝|陛下|太监|和尚|道士|师兄|师弟|大侠|侠客)/;
  const GENDER_FEMALE_RE = /(女声|女性|女子|女青年|女童|女孩|少女|姑娘|小姐|妇人|夫人|太太|娘子|婆婆|阿婆|老妇|嬷嬷|丫鬟|宫女|妃子|公主|皇后|太后|娘娘|姐姐|妹妹|嫂子|婶婶|姨妈|姑姑|娘亲|母亲|女儿|妻子|婆娘|尼姑|道姑|师太|师姐|师妹|奶奶|外婆|岳母|儿媳|寡妇|媒婆)/;
  function normalizeGenderValue(v) {
    const s = String(v || '').trim();
    if (/^(男|男性|男生|male|m)$/i.test(s)) return '男';
    if (/^(女|女性|女生|female|f)$/i.test(s)) return '女';
    return '';
  }
  function genderFromWindow(win) {
    const w = String(win || '');
    if (!w) return '';
    const male = GENDER_MALE_RE.test(w);
    const female = GENDER_FEMALE_RE.test(w);
    if (male && !female) return '男';
    if (female && !male) return '女';
    if (male && female) return ''; // 一段里有男女两种线索，不硬猜
    return '';
  }
  // 以人名为锚判断性别：只看「人名所在句」+「紧接的下一句开头代词」，
  // 避免把同一段里其他角色（如"应愿君（男声）"）的性别算到本人头上。
  function genderEvidence(name, text) {
    const nm = String(name || '').trim();
    const t = String(text || '');
    if (!nm || !t) return null;
    const idx = t.indexOf(nm);
    if (idx < 0) {
      // 描述里没有人名（模型单独写的"她…/他…"）：只在整段唯一线索时采用
      const w = t.slice(0, 140);
      const cue = genderFromWindow(w);
      if (cue) return { gender: cue, level: 'strong' };
      const hasMale = /他/.test(w);
      const hasFemale = /她/.test(w);
      if (hasFemale && !hasMale) return { gender: '女', level: 'weak' };
      if (hasMale && !hasFemale) return { gender: '男', level: 'weak' };
      return null;
    }
    const tail = t.slice(idx, idx + 200);
    const stop = tail.search(/[。！？\n]/);
    const first = stop >= 0 ? tail.slice(0, stop + 1) : tail.slice(0, 90);
    const cue1 = genderFromWindow(first);
    if (cue1) return { gender: cue1, level: 'strong' };
    // 人名后紧跟的代词：「陆沉，他…」
    const rightAfter = first.slice(nm.length, nm.length + 10);
    const p2 = rightAfter.match(/[他她]/);
    if (p2) return { gender: p2[0] === '他' ? '男' : '女', level: 'strong' };
    // 紧接的下一句以他/她开头：「……。他走过村口」
    const rest = stop >= 0 ? tail.slice(stop + 1) : '';
    const next = rest.slice(0, 40).replace(/^[\s▲△■【（(]+/, '');
    const pron = next.match(/^([他她])/);
    if (pron) return { gender: pron[1] === '他' ? '男' : '女', level: 'strong' };
    // 下一句不以下一个角色为主体时，不拿它的称谓判本人性别（避免"幼童。…妇人（女声）"串味）。
    return null;
  }
  function inferGender(name, text) {
    const ev = genderEvidence(name, text);
    return ev ? ev.gender : '';
  }
  // 剧本里「林夏（女声·青年）」「林薇（青年女音 骂）」这类音色标注是最硬的性别证据，优先于其他推断。
  // 旧正则只认「女声」，写成「女音/青年女音」就判不出来，女性角色会被当成男性出图。
  function genderFromVoiceTag(name, text) {
    const nm = String(name || '').trim();
    const t = String(text || '');
    if (!nm || !t) return '';
    const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(esc + '\\s*[（(][^）)]{0,8}?(男|女)(?:声|音)').exec(t);
    if (m) return m[1];
    const m2 = new RegExp(esc + '\\s*[（(]\\s*(男|女)(?:声|音)').exec(t);
    return m2 ? m2[1] : '';
  }
  // 名字用字兜底：只在没有任何剧本证据时使用，防止女性角色按男性出图。
  const NAME_FEMALE_CHARS = '婉媚菲薇晴琳瑶婷娜芳娟玲丽媛妍悦霜雪梅兰菊荷莲蓉萍霞艳娇怡欣彤琪萱蕊蕾姗妮姝倩诗萌茜露婧娅婕妤雅静慧敏洁颖筱婷妙嫣小';
  const NAME_MALE_CHARS = '浩强军伟刚勇磊峰涛超鹏杰斌亮明建国志宏宇轩昊睿泽凯威龙虎彪森岩山川海波阳锋钢坚定鑫旭辉震毅';
  function genderFromName(name) {
    const n = String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
    if (!n || n.length < 2) return '';
    const last = n.slice(-1);
    const f = NAME_FEMALE_CHARS.includes(last);
    const m = NAME_MALE_CHARS.includes(last);
    if (f && !m) return '女';
    if (m && !f) return '男';
    return '';
  }
  // 同一句里的亲属/身份称谓：「大舅哥林浩」→男，「妈，陈默…」→女。
  function genderFromRelation(name, text) {
    const nm = String(name || '').trim();
    const t = String(text || '');
    if (!nm || !t) return '';
    const FEM = /(妈妈|母亲|娘|姐姐|妹妹|嫂子|媳妇|妻子|老婆|女儿|姑姑|姨妈|阿姨|女生|女孩|女人|少女|妇)/;
    const MALE = /(爸爸|父亲|哥哥|弟弟|大舅哥|舅舅|叔叔|丈夫|老公|儿子|男生|男孩|男人|少年|汉子)/;
    for (const line of t.split(/[。！？；\n]/)) {
      if (!line.includes(nm)) continue;
      const f = FEM.test(line);
      const m = MALE.test(line);
      if (f && !m) return '女';
      if (m && !f) return '男';
    }
    return '';
  }
  // 综合判断：音色标注 > 句内代词/称谓 > 亲属关系 > 名字用字。
  function inferGenderSmart(name, text) {
    return genderFromVoiceTag(name, text)
      || inferGender(name, text)
      || genderFromRelation(name, text)
      || genderFromName(name);
  }
  // 主版基准锁定：删掉「；后续…」「后续状态为…」这类跨集叙述，主版只留首次出镜造型。
  function stripLaterStates(text) {
    let t = String(text || '');
    if (!t) return t;
    t = t.replace(/[；;]\s*后续(状态)?(为|是)?[^。]*。/g, '。');
    t = t.replace(/后续(状态)?(为|是)[^。]*。/g, '');
    t = t.replace(/；\s*后续[^。]*$/g, '');
    // 道具/场景主版只写首次出镜外观：剧本后续才发生的破损句（受击后裂口、击后碎裂等）
    // 一律不进主版，那是变体条目的事（2026-12-08 第八轮·全局兜底）。
    t = t.replace(/[；;]?\s*(?:受击后|击后|被击后|摔碎后|折断后|贯穿后)[^。；]*[。；]/g, '');
    return t.replace(/。{2,}/g, '。').trim();
  }

  // 人物状态变体：受伤 / 染血 / 衣损 / 换装等。只认括号里带状态词的写法，
  // 避免把「童老夫人（老年）」这类普通描述误判成变体。
  // 湿发仅头发湿，不算独立形象状态，不生成变体（2026-12-08）；衣物湿透仍算。
  const VARIANT_STATE_LABELS = ['衣衫破损', '衣服破损', '受伤', '负伤', '伤病', '病愈', '染血', '血迹', '撕裂', '破损', '包扎', '膝伤', '擦破', '划破', '鲜血', '伤口', '流血', '伤重', '绷带', '换装', '更衣', '素服', '便装', '西装', '礼服', '戎装', '盔甲', '病容', '灰头土脸', '断臂', '瘸腿', '被绑', '捆绑', '孕肚', '沾血', '沾污', '囚服', '丧服', '孝服', '睡袍', '赤脚', '病斑褪去', '褪成浅痕', '血迹干涸', '血已干涸'];
  const VARIANT_STATE_RE = /受伤|负伤|染血|血迹|病斑褪去|褪成浅痕|血迹干涸|血已干涸|病斑消失|衣衫破损|衣服破损|破损|撕裂|换装|更衣|素服|便装|西装|礼服|戎装|盔甲|湿透|包扎|绷带|病容|灰头土脸|断臂|瘸腿/;
  // 括号里写的是服装/外观状态（丝质睡袍、白衬衫、基准日常、宽大的白T恤等）也算变体，
  // 否则模型按提示词输出「林语歆（丝质睡袍）」会被当成独立人物，一个角色裂成多张卡。
  const VARIANT_CLOTHES_RE = /袍|衫|衣|裤|裙|服|装|褂|服|休|常|日常|基底|基准|赤脚|赤上身|睡衣|夹克|外套|背心|文胸|孕肚|隆起|凌乱|汗湿|沾水|沾灰|沾污|干净|散乱|湿透|蒙眼|塞布|状态|白大褂|液体|红痕|结痂|疤痕/;
  // 变体标签归一：同一处外观变化被模型写成「病斑褪去/褪成浅痕/病斑褪去状态」时，
  // 会各建一张卡（一次重提就多出 4 个同义变体）。这里合并成标准词。
  const VARIANT_LABEL_CANON = [
    [/病斑|黑斑/, /褪|浅痕|淡|消失/, '病斑褪成浅痕'],
    [/浅痕/, null, '病斑褪成浅痕'],
    [/血/, /干涸|干透|凝固|褪/, '血迹干涸'],
    [/伤|疤/, /褪|消失|消退|愈合/, '伤痕消退'],
    [/受伤|负伤|伤病|染病|染斑|受创/, null, '受伤'],
    [/被绑|捆绑|绑缚|绳索|捆/, null, '被绑'],
    [/孕肚|怀孕|孕期/, null, '孕肚'],
    [/破损|撕裂|衣衫|衣服破|衣损/, null, '衣衫破损'],
    [/湿透|淋湿|浸湿|浸水/, null, '湿透'],
    [/断刀|残刀/, null, '持断刀'],
  ];
  function canonicalVariantLabel(raw, context) {
    let t = String(raw || '').trim().replace(/[（(）)]/g, '');
    if (!t) return '变体';
    // 「褪成浅痕」这类没主语的说法，用上下文补主语
    if (!/病斑|伤|疤/.test(t) && /褪/.test(t) && /病斑|黑斑/.test(String(context || ''))) t = '病斑' + t;
    for (const [need, also, canon] of VARIANT_LABEL_CANON) {
      if (!need.test(t)) continue;
      if (also && !also.test(t)) continue;
      return canon;
    }
    return t.length > 10 ? t.slice(0, 10) : t;
  }
  // 道具状态词归一（2026-12-08 第八轮）：折断/断裂/碎裂是同一状态的不同写法，
  // 不归一的话同一道具在不同集会各建一条变体（环首刀（折断）+ 环首刀（断裂））。
  function canonicalPropStateLabel(raw) {
    const t = String(raw || '').trim();
    if (/碎成两截|碎成两段|断成两截|断成两段/.test(t)) return '折断';
    if (/折断|断裂|碎裂|断成|砸断|斩断|打断|击断/.test(t)) return '折断';
    if (/破损|损坏|裂口/.test(t)) return '破损';
    if (/破碎|砸碎|击碎|劈碎|摔碎|打碎|撞碎|碎裂/.test(t)) return '破碎';
    if (/裂开|开裂/.test(t)) return '裂开';
    return t;
  }

  function variantNameParts(name) {
    const m = /^(.+?)[（(]([^（）()]{1,20})[）)]$/.exec(String(name || '').trim());
    if (!m) return null;
    const label = m[2].trim();
    // 年龄段/性别是属性不是状态，避免「童老夫人（老年）」被误判。
    if (/^(儿童|少年|青年|中年|老年|男|女|信息未知|妹妹|姐姐|夫人|大人)$/.test(label)) return null;
    if (!VARIANT_STATE_RE.test(label) && !VARIANT_CLOTHES_RE.test(label)) return null;
    return { base: m[1].trim(), label };
  }
  // 从人物原始生图提示词里抽出「服装/身体标记」字段，供状态变体做前后对比。
  // 模型写变体时经常只写「保持原版一致」，不写原版到底是什么衣服——把原版服装
  // 显式拼进变体提示词，生图模型才知道该改哪一处，否则变体图会和原版一模一样。
  function extractWardrobeText(text) {
    const s = String(text || '');
    const fields = ['上身衣物', '下身衣物', '外套', '鞋', '随身配饰', '身体标记'];
    const stop = '上身|下身|外套|鞋|随身配饰|身体标记|发型|脸型|肤色|眉骨|鼻子|身高|年龄段|性别';
    const out = [];
    for (const f of fields) {
      const m = new RegExp(f + '(?:[：:]|为|是)\\s*([^；;。]+?)(?=(?:' + stop + ')|[；;。]|$)').exec(s);
      if (!m) continue;
      const v = m[1].trim()
        .replace(/[，,]\s*$/, '')
        .replace(/[，,].*(?:未描述|信息未知)\s*$/, '')
        .trim();
      if (!v || /^(?:剧本未描述|信息未知|未描述|无|无明显身体标记)/.test(v)) continue;
      out.push(f.replace('衣物', '') + '：' + v);
    }
    if (!out.length) {
      const loose = /(?:身穿|上身穿|穿着|身着)([^；;。，]+)/.exec(s);
      if (loose && !/剧本未描述/.test(loose[1])) out.push('上身：' + loose[1].trim());
    }
    return out.join('；');
  }
  // 人物主体面容可区分：剧本没写五官时按人名 hash 补一组稳定特征。
  // 同一人名永远得到同一组特征（不会每次提取都变），不同人名组合不同（禁止撞脸）。
  function faceHash(s) {
    let h = 2166136261;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function facePick(pool, seed, salt) { return pool[(seed + salt * 7) % pool.length]; }
  const FACE_POOLS = {
    height: ['身形高大挺拔', '身形中等匀称', '身形清瘦修长', '身形矮小结实', '身形高挑纤细'],
    hair: ['黑色长发束起', '黑色短发利落', '深棕长发披肩', '黑发高束发冠', '发色乌黑、发丝柔顺'],
    face: ['鹅蛋脸', '国字脸', '瓜子脸', '圆脸', '长脸', '方脸'],
    brow: ['剑眉浓目', '柳叶细眉', '平直浓眉', '弯眉杏眼', '眉骨明显、目光锐利'],
    nose: ['鼻梁挺直', '鼻头圆润', '鼻梁高挺', '鼻翼微宽'],
    skin: ['肤色白皙', '肤色偏小麦', '肤色红润', '肤色偏黄', '肤质细腻白净'],
  };
  function ensureDistinctFace(name, text, gender, salt) {
    let s = String(text || '');
    if (!s) return s;
    const seed = faceHash(name);
    const n = Number(salt) || 0;
    const rep = (re, val) => { s = s.replace(re, val); };
    rep(/(?:身高体态|身形)[^，,；;。]*?(?:剧本未描述|信息未知|未作具体描写|未见明确描述|未明确描述|未有明确描述|未描述)/g, facePick(FACE_POOLS.height, seed, n + 1));
    rep(/发型发色与发丝状态[^，,；;。]*?(?:剧本未描述|信息未知|未作具体描写|未见明确描述|未明确描述|未有明确描述|未描述)/g, facePick(FACE_POOLS.hair, seed, n + 2));
    rep(/脸型[^，,；;。]*?(?:剧本未描述|信息未知|未作具体描写|未见明确描述|未明确描述|未有明确描述|未描述)/g, facePick(FACE_POOLS.face, seed, n + 3));
    rep(/眉骨与眉眼[^，,；;。]*?(?:剧本未描述|信息未知|未作具体描写|未见明确描述|未明确描述|未有明确描述|未描述)/g, facePick(FACE_POOLS.brow, seed, n + 4));
    rep(/鼻子[^，,；;。]*?(?:剧本未描述|信息未知|未作具体描写|未见明确描述|未明确描述|未有明确描述|未描述)/g, facePick(FACE_POOLS.nose, seed, n + 5));
    rep(/肤色与肤质[^，,；;。]*?(?:剧本未描述|信息未知|未作具体描写|未见明确描述|未明确描述|未有明确描述|未描述)/g, facePick(FACE_POOLS.skin, seed, n + 6));
    return s;
  }
  // 服饰占位清洗（2026-12-08）：剧本没写到的服饰项直接省略，不写占位文字、不脑补。
  // 历史模板强制「按顺序写全」，模型写满「下身衣物未作具体描写/外套未见明确描述」等，
  // 这些文字既不是剧本内容又会被生图模型当提示词，必须整段删除。
  function stripWardrobePlaceholders(text) {
    let s = String(text || '');
    const miss = '未作具体描写|未见明确描述|未明确描述|未有明确描述|剧本未描述|不作具体描写|未描述';
    const rules = [
      '(?:上身衣物|下身衣物|下身|外套|鞋|随身配饰)[^，,；;。]{0,40}?(?:' + miss + ')',
      '(?:颜色|材质|款式|颜色、材质和款式细节|颜色与材质)[^，,；;。]{0,24}?(?:' + miss + ')',
    ];
    for (const p of rules) {
      s = s.replace(new RegExp('[，,；;]\s*' + p, 'g'), '');
      s = s.replace(new RegExp(p + '(?=[，,；;。]|$)', 'g'), '');
    }
    s = s.replace(/^[，,；;、\s]+/, '').replace(/[，,]{2,}/g, '，').replace(/[；;]{2,}/g, '；');
    return s;
  }
  function faceComboOf(text) {
    const s = String(text || '');
    const grab = (re) => { const m = re.exec(s); return m ? m[0] : ''; };
    return [FACE_POOLS.face, FACE_POOLS.brow, FACE_POOLS.nose]
      .map(pool => grab(new RegExp('(?:' + pool.join('|') + ')'))).join('|');
  }
  // 变体提示词统一骨架：五官锁死在原版，服装/外观必须按剧情改变。
  function stripVariantMeta(text) {
    return String(text || '').split(/[；;\n]/).map(x => x.trim())
      .filter(x => x && !/(?:该外观|此外观|本外观|出现在|出镜|画面中|镜头中)/.test(x))
      .map(x => x.replace(/[^，,]{0,20}?(?:年龄段|年龄信息未知|年龄)[^，,]{0,20}/g, '').trim())
      .filter(Boolean).join('；');
  }
  function buildVariantPrompt(baseName, wardrobe, stateText, extra) {
    const state = stripVariantMeta(stateText || '').replace(/[。.;；]+$/, '');
    let detail = String(extra || '');
    if (/^【人物变体/.test(detail.trim())) detail = '';
    detail = stripVariantMeta(detail).trim();
    const head = variantHeadLock(state, detail);
    return [
      `【人物变体·基于原版原图修改】以原版人物「${baseName}」为唯一基础，参考图就是原版原图，以这张原图为底直接修改，人物长相以参考图为准，不得重新画成另一个人。`,
      '【绝对不变】脸型、五官（眉眼鼻唇）、肤色、妆容、身形、气质与神态，任何情况下都必须与原版参考图完全一致（年龄已由原版人物主体确定，此处不再重复描述）。',
      '【版式与原版完全一致】参考图是什么排版，变体就必须是什么排版：原版若是全身三视图加左侧面部特写，变体必须同样是全身三视图加左侧面部特写；每个小图的位置、视角、朝向、大小比例、背景、留白都与参考图原版一一对应，禁止改成单张、禁止减少格数、禁止重新构图。',
      wardrobe ? `原版服装（保留不变的部分）：${wardrobe}。` : '',
      state ? `【唯一允许改变】本状态变化（依据剧本）：${state}。` : '',
      head ? `【剧情特别说明的发型/头饰变化，仅此一处允许改】${head}；未写在其中的发型、头饰一律保持原版原图不变。` : '【发型头饰】剧本未特别说明发型或头饰变化，发型、发色、发丝状态、头饰、发髻必须与原版参考图完全一致，禁止改动。',
      '以原版参考图为底做局部修改：只改上面【唯一允许改变】写出的服饰，脸型五官肤色身形、发型头饰与三视图排版一律照抄原版参考图，禁止重新生成另一张脸，禁止整张图重画。',
    ].filter(Boolean).join('');
  }
  // stateText 只放状态词（崩塌/折断/熄灭…），不要整段剧本：剧本片段混着对白与人物动作，
  // 会让空镜、道具图里画出人来。变体名本身已写明状态，这里只做轻度清洗（2026-12-08）。
  function buildObjectVariantPrompt(baseName, stateText, type) {
    const isScene = String(type || '') === '场景';
    const state = String(stateText || '')
      .replace(/[「“"『][^」”"』\n]*[」”"』]/g, '')
      .replace(/[（(][^）)]*声[^）)]*[）)]/g, '')
      .replace(/▲/g, '，')
      .replace(/[，,]{2,}/g, '，')
      .replace(/^[，,：:\s]+/, '')
      .replace(/[。.;；，,：:\s]+$/, '');
    return [
      `【基于原版原图修改】以原版「${baseName}」为唯一基础，参考图就是原版原图，以这张原图为底直接修改，${isScene ? '空间结构、建筑材料与陈设' : '结构与材质'}以参考图为准。`,
      isScene
        ? '【绝对不变】整体空间布局、建筑结构、材质、颜色、表面纹理与构图视角与原版参考图完全一致，禁止重新画成另一个地点。'
        : '【绝对不变】整体结构、比例、材质、颜色、表面纹理与构图视角与原版参考图完全一致，禁止重新画成另一个物件。',
      isScene
        ? '【版式与原版完全一致】原版是四格场景图就保持四格；每个小图的位置、视角、留白全部照搬，禁止改成单张、禁止重新构图。'
        : '【版式与原版完全一致】原版是三视图道具图就保持三视图；每个小图的位置、视角、留白全部照搬，禁止改成单张、禁止重新构图。',
      state ? (isScene
        ? `【唯一允许改变】本变体只表现场景状态变化：${state}之后的样子，破败程度、残骸、烟尘与光线按此状态呈现。`
        : `【唯一允许改变】本变体只表现道具状态变化：${state}之后的形态，裂口、断口、碎片与材质细节按此状态呈现。`) : '',
      isScene
        ? '【空镜要求】场景变体仍然是空镜：画面内不出现任何人物、人影、人物剪影或手部特写，只表现空间、建筑与陈设的变化。'
        : '【只画本体】画面内不出现任何人物、人影、人物剪影、手部特写或人物身体部位，只表现道具本体的变化。',
      '仅修改上面写出的状态变化，其余细节照抄原版参考图。',
    ].filter(Boolean).join('');
  }
  // 只认剧本明确写出的发型/头饰变化（湿发、发髻散乱、摘下头饰等），
  // 且必须是「本状态」的变化；脸型五官永不进入这里。
  function variantHeadLock(state, detail) {
    const text = `${state || ''} ${detail || ''}`;
    const re = /(?:发型|发色|发丝|头发|发髻|头饰|簪子|发钗|首饰|帽子|头冠|玉冠)[^，。；;]{0,24}/g;
    const hits = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      const s = m[0].trim();
      if (!s || /剧本未描述|信息未知|未描述|与原版一致|保持原版|按原版/.test(s)) continue;
      if (!/(湿|乱|散|披|变|改|摘|取|拆|散开|凌乱|松开|染|增添|新增|换成|变为)/.test(s)) continue;
      hits.push(s);
    }
    return [...new Set(hits)].join('；');
  }
  // 对白行/字幕行不作为资产来源；顺手删掉叙述行里的引号内容，减少误提取和 token。
  function stripDialogueForAssets(text) {
    return String(text || '').split('\n').filter((line) => {
      const t = line.trim();
      if (!t) return true;
      if (/^(台词|对白|画外音|旁白|VO|OS|歌词|唱词|字幕|内心独白|心声|NARRATION|INNER(?: VOICE)?|THOUGHT)\s*[：:]/i.test(t)) return false;
      // 声音行提示行（NAME (V.O.) / NAME (O.S.) / NAME (thinking)）本身不是叙述，剔除。
      if (/^[A-Za-z][A-Za-z .'\-]{0,30}\s*\(\s*(V\.?O\.?|O\.?S\.?|O\.?C\.?|THINKING|INTERNAL|INNER VOICE|THOUGHT)[^)]*\)\s*$/i.test(t)) return false;
      // 说话人描述可能很长（声线/情感/动作），不能只认 24 字以内的前缀。
      if (/^[^：:]{1,60}[：:]\s*["“「『]/.test(t)) return false;
      // 无引号台词行：角色名 + 说话动词 + 冒号，整行剥离，避免台词里的名字混进资产统计。
      if (/^[^：:]{1,60}(?:说道|说|问道|问|答道|答|喊道|喊|叫道|叫|低声道|低声|喃喃道|喃喃|喝道|叹道)[：:]/.test(t)) return false;
      if (/^[（(].*[）)]$/.test(t)) return false;
      return true;
    }).join('\n').replace(/[「“"『][^」”"』\n]*[」”"』]/g, '');
  }
  // 只供 aliases 提取使用：取回被 stripDialogueForAssets 剔除的台词行。
  // 严禁用于人物准入、description/image_prompt、出镜计数，否则台词里提到的人会被误提为资产。
  function extractDialogueForAliases(text) {
    const out = [];
    for (const line of String(text || '').split('\n')) {
      const t = line.trim();
      if (!t) continue;
      if (/^(台词|对白|画外音|旁白|VO|OS|歌词|唱词|字幕)\s*[：:]/i.test(t)
        || /^[^：:]{1,60}[：:]\s*["“「『]/.test(t)
        || /^[^：:]{1,60}(?:说道|说|问道|问|答道|答|喊道|喊|叫道|叫|低声道|低声|喃喃道|喃喃|喝道|叹道)[：:]/.test(t)) {
        out.push(t);
      }
      const quoted = t.match(/[「“"『][^」”"』]{1,120}[」”"』]/g);
      if (quoted) out.push(...quoted);
    }
    return [...new Set(out)].join('\n');
  }
  // 资产名可能写成「主名称（别称）」，正文里通常只出现主名或别称，拆开后一起统计。
  function assetNamesForCount(name, aliases) {
    const values = [name, ...(Array.isArray(aliases) ? aliases : [])];
    const names = [];
    for (const raw of values) {
      const text = String(raw || '').trim();
      if (!text) continue;
      names.push(text);
      const match = /^(.*?)[（(]([^）)]+)[）)]$/.exec(text);
      if (match) {
        if (match[1].trim()) names.push(match[1].trim());
        names.push(match[2].trim());
      }
    }
    return [...new Set(names)].filter(item => assetNameKey(item).length >= 2);
  }
  function narrationOccurrences(name, aliases, text) {
    let count = 0;
    for (const item of assetNamesForCount(name, aliases)) {
      let index = 0;
      while ((index = text.indexOf(item, index)) >= 0) {
        count += 1;
        index += item.length;
      }
    }
    return count;
  }
  // 分段标记：第X章 / 第X段 / 第X节 / 第X集 / 第X卷 / 第X篇 / 第X话 / 第X回，
  // 也兼容「Chapter/Section/Part N」「EP N」以及 Markdown 标题、加粗、书名号写法。
  const NOVEL_SECTION_HEAD_RE = /^(?:#{1,6}\s*)?(?:\*+)?\s*(?:第\s*[零〇一二两三四五六七八九十百千万\d]+\s*(?:集|章|段|节|卷|篇|话|回|部|折|幕)(?:[：:·.\s]*[^。！？\n]{0,40})?|(?:EP|Episode|Chapter|Section|Part|Vol(?:ume)?)\s*\.?\s*\d+)/i;
  const NOVEL_JOB_KIND = 'novel:chapter';

  function splitNovelSections(text) {
    const lines = String(text || '').split('\n');
    const isHead = (line) => {
      const clean = line.trim().replace(/^\*+/, '').replace(/\*+$/, '').trim();
      return NOVEL_SECTION_HEAD_RE.test(clean);
    };
    const starts = [];
    lines.forEach((line, i) => { if (isHead(line)) starts.push(i); });
    if (!starts.length) return { 1: String(text || '').trim() };
    // 同一集常有「第1集」+「第1集《标题》」两行连着写。旧实现把它们当成两集，
    // 切出一个只有标题的空集，导致「共 1 集」却显示「第 1、2 集」、后续集错位。
    // 规则：若当前标题到下一个标题之间没有正文（只有空行/标题行），当前标题并入下一节。
    const merged = [];
    for (let i = 0; i < starts.length; i++) {
      const cur = starts[i];
      const nxt = starts[i + 1];
      let hasBody = false;
      if (nxt !== undefined) {
        for (let j = cur + 1; j < nxt; j++) {
          const t = lines[j].trim();
          if (t && !isHead(lines[j])) { hasBody = true; break; }
        }
      }
      if (nxt !== undefined && !hasBody) continue;
      merged.push(cur);
    }
    const use = merged.length ? merged : starts;
    const out = {};
    use.forEach((start, idx) => {
      const end = idx + 1 < use.length ? use[idx + 1] : lines.length;
      let chunkLines = lines.slice(start, end);
      if (idx === 0 && start > 0) {
        const prefix = lines.slice(0, start).join('\n').trim();
        if (prefix) chunkLines = [prefix, '', ...chunkLines];
      }
      out[idx + 1] = chunkLines.join('\n').trim();
    });
    return out;
  }

  function listNovelChapterJobs() {
    const ids = db.prepare('SELECT id FROM na_jobs WHERE kind=? ORDER BY created_at ASC').all(NOVEL_JOB_KIND).map((r) => r.id);
    return ids.map((id) => S.getJob(id)).filter(Boolean);
  }

  function novelTaskFromJob(j) {
    // 队列任务用 queue_state（queued/running/done/failed/cancelled），旧任务按 status 兼容映射。
    const Q = S.QUEUE_STATE;
    const qs = j.queue_state || '';
    let state;
    if (qs === Q.DONE) state = 'done';
    else if (qs === Q.FAILED) state = 'error';
    else if (qs === Q.CANCELLED) state = 'cancelled';
    else if (qs === Q.RUNNING) state = 'running';
    else if (qs === Q.QUEUED) state = j.queue_paused ? 'paused' : 'queued';
    else state = j.status === 'done' || j.status === 'completed' ? 'done' : (j.status === 'failed' ? 'error' : 'running');
    const c = j.response?.c || '';
    return {
      chapter: Number(j.request?.chapter) || 1,
      gen_id: j.id,
      task_id: j.id,
      state,
      status: state,
      done: state === 'done' || state === 'error' || state === 'cancelled',
      error: j.error || null,
      c,
      order_no: Number(j.order_no) || 0,
      attempts: Number(j.attempts) || 0,
      queue_paused: Number(j.queue_paused) || 0,
      charged_credits: Number(j.charged_credits) || 0,
      billing_refunded: Number(j.billing_refunded) === 1,
      input_chars: countChars(j.request?.text || ''),
      output_chars: countChars(c),
      final_chars: countChars(c),
      progress: state === 'done' ? 100
        : (state === 'error' || state === 'cancelled') ? 0
          : state === 'running' ? Math.min(95, 8 + Math.round((novelLiveProgress.get(j.id) || 0) / 25))
            : 5,
      stream_chars: state === 'running' ? (novelLiveProgress.get(j.id) || 0) : 0,
    };
  }

  // ── 小说转剧本：服务端持久化队列 ────────────────────────────────
  // 每段扣费固定 2 分（用户确认）；失败/超时/取消退还；余额不足暂停该账户队列。
  const NOVEL_CHAPTER_CREDITS = 2;
  // 并发：全局 10 / 每用户 10。通道实测可同时承接 6+ 路无衰减（资产提取日常 18 路在途），
  // 从 5 提到 10 可把十几万字小说的转剧本总时长压到约 40–50%。
  const QUEUE_GLOBAL_LIMIT = 10;
  const QUEUE_PER_USER_LIMIT = 10;
  const QUEUE_MAX_ATTEMPTS = 3;      // 首次 + 自动重试最多 2 次
  const QUEUE_STALE_MS = 90000;      // 心跳超时：判定进程中断，退回队列
  const QUEUE_TASK_TIMEOUT_MS = 8 * 60 * 1000; // 单任务超时
  const QUEUE_TICK_MS = 2000;
  const inFlight = new Set();        // 正在执行的任务 id，防止重复拉起
  // 运行中任务的实时生成进度（job id → 已生成字符数）。仅在进程内存里，用于状态接口回报。
  const novelLiveProgress = new Map();

  // 生成单段（在调用方已包裹 runWithUser 的上下文中执行）
  async function generateNovelChapterText(job, onProgress) {
    const r = job.request || {};
    const chapter = Number(r.chapter) || 1;
    const source = String(r.text || '');
    if (!source.trim()) throw new Error('未找到该段小说原文');
    let script = '';
    // 剧本风格注入：画面描写倾向 + 故事背景（对白不受影响）；排队期间改设定也能生效。
    // 提到 try 外：契约校验失败时 fallback 也要用同一段 styleHint（旧代码在 catch 里引用了 try 作用域变量）。
    let styleHint = '';
    try {
      const scriptStyle = styled('script', job.project_id || '', '');
      const scriptBg = (job.project_id && S.getProjectSettings(job.project_id) || {}).story_background || '遵循原文';
      // composePrompt 返回 { hint, meta:{style_name} }，没有 .style 字段；做多重兜底避免 undefined.name
      const styleName = scriptStyle.meta && scriptStyle.meta.style_name ? scriptStyle.meta.style_name : '项目风格';
      styleHint = '画面与人物外貌描写倾向：' + (scriptStyle.hint || styleName)
        + '。故事背景：' + scriptBg + '（原文明确写出的内容优先于此设置）。';
      const result = await novelImportService.summarizeEpisodeToScript(db, log, {
        dramaTitle: r.title || '未命名',
        plan: { text: source, title: `第${chapter}段`, chapterTitles: [] },
        prevSummary: '',
        episodeNumber: chapter,
        styleHint,
        onProgress,
      });
      script = String(result?.script || '').trim();
    } catch (contractError) {
      log.warnw('小说转剧本契约校验未通过，改用直连 LLM', { chapter, error: contractError.message });
      const raw = await aiClient.generateText(db, log, 'text',
        `把下面的小说第${chapter}段改写成可直接拍摄的剧本。保留人物对白与关键动作，按场景分段，输出中文剧本。\n\n【创作设定 · 仅影响画面描写，对白逐字保留】\n${styleHint}\n\n小说原文：\n${source.slice(0, 30000)}`,
        '你是专业短剧编剧，只输出剧本文本，不要解释。',
        { temperature: 0.7, min_max_tokens: 4000, silence_timeout_ms: 300000,
          ...(typeof onProgress === 'function'
            ? { streamCallback: (acc) => { try { onProgress(String(acc || '').length); } catch (_) {} } }
            : {}) });
      script = String(raw || '').trim();
    }
    if (!script) throw new Error('模型返回空剧本');
    if (!/^第\d+集/.test(script)) script = `第${chapter}集《第${chapter}段》\n${script}`;
    return script;
  }

  // 判断是否可自动重试（临时错误：超时/限流/5xx/网络；业务错误不重试）
  function isRetryableError(message) {
    const s = String(message || '');
    return /超时|timeout|限流|rate.?limit|429|5\d\d|网络|ECONN|ETIMEDOUT|暂时|繁忙|服务不可用/i.test(s)
      && !/积分不足|内容不合规|违规|敏感|余额不足/i.test(s);
  }

  // 执行单个队列任务：扣费 → 生成 → 成功落库 / 失败退款并按策略重试。
  async function runQueueJob(job) {
    const id = job.id;
    if (inFlight.has(id)) return;
    inFlight.add(id);
    const accountId = job.account_id;
    const chapter = Number(job.request?.chapter) || 1;
    let expired = false;
    let settled = false;
    // 仅用于「终态结算」（done/failed/queued-retry/cancelled）：一次性，释放并发名额。
    // 注意：标记 RUNNING 不走这里（claimNextQueueJob 已在 DB 原子抢占），否则 settled 会提前置真，
    // 导致后续成功结果被 `if (expired || settled) return` 丢弃、任务永远卡在 running。
    const finish = (patch) => {
      if (settled) return;
      settled = true;
      novelLiveProgress.delete(id);
      S.updateQueueJobRaw(id, patch);
      inFlight.delete(id);
    };
    // 扣费：任务启动时才扣，余额不足则暂停该账户队列并保留任务
    const charge = S.chargeQueueJob(accountId, id, NOVEL_CHAPTER_CREDITS);
    if (!charge.ok) {
      S.pauseQueue(accountId, job.project_id, 1);
      finish({ queue_state: S.QUEUE_STATE.QUEUED, error: '积分不足，队列已暂停', charged_credits: 0 });
      log.warnw?.('小说转剧本队列：积分不足已暂停', { accountId, chapter, need: charge.need, balance: charge.balance });
      return;
    }
    // RUNNING 标记：直接写库，不触发一次性结算。
    S.updateQueueJobRaw(id, { charged_credits: NOVEL_CHAPTER_CREDITS, error: null, queue_state: S.QUEUE_STATE.RUNNING });
    // 心跳 + 单任务超时看门狗
    const startedAt = Date.now();
    const watchdog = setInterval(() => {
      if (expired || settled) return;
      if (Date.now() - startedAt > QUEUE_TASK_TIMEOUT_MS) {
        expired = true;
        S.refundQueueJob(accountId, id, NOVEL_CHAPTER_CREDITS);
        const canRetry = Number(job.attempts || 0) < QUEUE_MAX_ATTEMPTS;
        finish({
          queue_state: canRetry ? S.QUEUE_STATE.QUEUED : S.QUEUE_STATE.FAILED,
          error: '任务超时，已自动' + (canRetry ? '重试' : '标记为失败'),
        });
        log.warnw?.('小说转剧本队列：任务超时', { accountId, chapter, attempts: job.attempts });
      } else S.touchHeartbeat(id);
    }, 15000);
    try {
      // 流式进度回调：把已生成字符数写进内存表，状态接口据此回报 8%→95%。
      const onProgress = (chars) => {
        if (expired || settled) return;
        novelLiveProgress.set(id, Number(chars) || 0);
      };
      const script = await requestContext.runWithUser({ account_id: accountId }, () => generateNovelChapterText(job, onProgress));
      if (expired || settled) return; // 超时已结算，忽略迟到结果
      const response = { c: script, chapter, output_chars: countChars(script) };
      // 落库需在正确账户上下文中（setScriptEpisode 走 currentAccountId 校验）
      await requestContext.runWithUser({ account_id: accountId }, () => {
        if (job.project_id) S.setScriptEpisode(job.project_id, chapter, script);
      });
      finish({ queue_state: S.QUEUE_STATE.DONE, status: 'done', response, finished_at: S.now(), error: null });
    } catch (e) {
      if (expired || settled) return;
      log.errorw?.('小说转剧本队列任务失败', { accountId, chapter, error: e.message });
      S.refundQueueJob(accountId, id, NOVEL_CHAPTER_CREDITS);
      const canRetry = isRetryableError(e.message) && Number(job.attempts || 0) < QUEUE_MAX_ATTEMPTS;
      finish({
        queue_state: canRetry ? S.QUEUE_STATE.QUEUED : S.QUEUE_STATE.FAILED,
        status: canRetry ? 'pending' : 'failed',
        error: e.message || '生成失败',
      });
    } finally {
      clearInterval(watchdog);
      novelLiveProgress.delete(id);
      inFlight.delete(id); // 兜底：任何路径都释放并发名额
    }
  }

  // 调度器 tick：恢复僵死任务 → 按「全局<10 且 每用户<10」拉起排队任务
  let schedulerTimer = null;
  let ticking = false;
  function queueTick() {
    if (ticking) return;
    ticking = true;
    try {
      S.recoverStaleRunning(QUEUE_STALE_MS);
      while (inFlight.size < QUEUE_GLOBAL_LIMIT) {
        const job = S.claimNextQueueJob(QUEUE_GLOBAL_LIMIT, QUEUE_PER_USER_LIMIT);
        if (!job) break;
        void runQueueJob(job);
      }
    } catch (e) {
      log.errorw?.('小说转剧本队列调度异常', { error: e.message });
    } finally {
      ticking = false;
    }
  }
  function ensureScheduler() {
    if (schedulerTimer) return;
    schedulerTimer = setInterval(queueTick, QUEUE_TICK_MS);
    if (schedulerTimer.unref) schedulerTimer.unref();
    setTimeout(queueTick, 300);
  }
  ensureScheduler();

  // 兼容旧调用（历史 fallback 路径）：直接创建队列任务，由调度器执行
  async function runNovelChapterJobs(jobs, concurrency) {
    // jobs 已是旧式 job 数组，取其 request 内容重建为队列任务
    const byAcc = new Map();
    jobs.forEach((j) => {
      const acc = j.account_id || requestContext.currentAccountId();
      if (!byAcc.has(acc)) byAcc.set(acc, []);
      byAcc.get(acc).push(j);
    });
    for (const [acc, list] of byAcc) {
      const texts = {}, chapters = [];
      list.forEach((j) => { chapters.push(Number(j.request?.chapter)); texts[Number(j.request?.chapter)] = j.request?.text || ''; });
      requestContext.runWithUser({ account_id: acc }, () => {
        S.createQueueJobs(acc, list[0].project_id, list[0].request?.batch_id || S.uid('novel_batch_'),
          chapters, texts, list[0].request?.title || '', concurrency || 5);
      });
    }
    queueTick();
  }

  // ---------- 账号 / 钱包 / License ----------
  router.get('/accounts/session', (req, res) => res.json(S.session()));
  router.get('/billing/summary', (req, res) => res.json(S.billingSummary()));
  router.get('/credit/balance', (req, res) => res.json({ balance: S.creditBalance(), available_credits: S.creditBalance() }));
  // 积分明细：视频生成扣费 / 失败退款记录
  router.get('/credits/ledger', (req, res) => {
    const entries = S.listCreditLedger(req.query.limit || 50).map((row) => ({
      id: row.id,
      type: row.type,
      delta: row.delta,
      balance_after: row.balance_after,
      reference: row.reference,
      note: row.note,
      created_at: row.created_at,
    }));
    ok(res, { balance: S.creditBalance(), entries });
  });
  router.post('/accounts/logout', (req, res) => ok(res));
  router.get('/license/status', (req, res) => res.json({ ok: true, missing_profile_fields: [] }));
  router.post('/license/profile', (req, res) => ok(res));
  router.get('/credit/estimate', (req, res) => {
    const q = req.query || {};
    const dur = Number(q.duration || 5);
    const qty = Number(q.quantity || 1);
    let est = Math.round((q.service_type === 'VIDEO' ? 12 : 2) * dur * qty * 10) / 10;
    res.json({ data: { estimated_credits: est }, estimated_credits: est });
  });

  // ---------- 项目 ----------
  // 统一风格注入辅助：所有生成入口都从这里取风格，不信任前端传来的风格内容。
  // 返回 composePrompt 结果（prompt 含风格前缀/后缀、negative_prompt、meta），
  // 并合并 buildStylePrompt 的明细字段（style/hint/prefix/shots 等），
  // 供分镜等按字段拼装的调用点使用；历史调用点不受影响。
  // 2026-12-08：现代题材人物被画成古装，根因是风格词只有「中国人/布料质感」，
  // 缺时代约束，模型按中文古装语料脑补。这里从剧本/项目设定判断时代，
  // 人物生图强制追加服饰口径 + 负向排除古装；无法确认时不注入（避免误伤古装戏）。
  const MODERN_RE = /手机|电脑|笔记本|电话|微信|短信|电梯|地铁|公交|汽车|开车|打车|空调|冰箱|电视|公寓|写字楼|办公室|警局|派出所|医院|学校|短袖|T恤|牛仔裤|西装|衬衫|卫衣|连衣裙|高跟鞋|运动鞋|眼镜|现代|当代|都市|职场|白领|直播|网红|老板|员工|经理|警察|医生|护士|老师|学生/i;
  const ANCIENT_RE = /古装|汉服|唐装|明朝|清朝|宋朝|唐朝|皇帝|皇上|娘娘|王爷|公主|太子|太监|衙门|县衙|知府|大人|少爷|小姐|丫鬟|姨娘|褙子|襦裙|广袖|束冠|发髻|官服|龙袍|宫殿|王府|镖局|江湖|侠客|书生|秀才|进京|赶考/i;
  function detectStoryEra(projectId, promptText) {
    let script = '';
    try {
      const p = projectId ? S.getProject(projectId) : null;
      if (p) {
        const bg = String(p.story_background || (p.creative && p.creative.story_background) || '');
        script += bg;
      }
      const row = db.prepare('SELECT content FROM na_scripts WHERE project_id=?').get(projectId || '');
      if (row) script += String(row.content || '');
    } catch (_) {}
    const text = script + '\n' + String(promptText || '');
    const mScore = (text.match(new RegExp(MODERN_RE.source, 'gi')) || []).length;
    const aScore = (text.match(new RegExp(ANCIENT_RE.source, 'gi')) || []).length;
    if (aScore > 0 && aScore >= mScore) return 'ancient';
    if (mScore > 0) return 'modern';
    return 'unknown';
  }
  // 把推断出的时代结论落到项目 creative_state（"遵循原文"项目也有结论可查）。
  // 直接按 projectId 更新，绕开请求账户上下文（提取恢复任务不在 HTTP 上下文里执行）。
  function saveStoryEra(projectId, era) {
    if (!projectId || !era || era === 'unknown') return;
    try {
      const row = db.prepare('SELECT creative_state FROM na_projects WHERE id=?').get(projectId);
      const cs = row ? JSON.parse(String(row.creative_state || '{}')) : {};
      if (cs.story_era_resolved === era) return;
      cs.story_era_resolved = era;
      db.prepare('UPDATE na_projects SET creative_state=? WHERE id=?').run(JSON.stringify(cs), projectId);
    } catch (_) {}
  }
  // ---------- 地域 / 人种口径（2026-12-22）----------
  // 现象：中文提示词下图片模型默认把人物画成亚洲面孔，欧美剧本（英文场景头、Ivy/Alex、
  // 欧洲律所等）也生成亚洲脸。这里从剧本与项目背景确定性地判断地域，并且只在证据足够时
  // 生效；判不出来保持原样，避免误伤。结论会落 creative_state.story_region_resolved。
  const WEST_CONTEXT_RE = /欧洲|欧美|美国|英国|法国|德国|意大利|西班牙|葡萄牙|荷兰|瑞士|瑞典|挪威|丹麦|俄罗斯|加拿大|澳大利亚|新西兰|纽约|伦敦|巴黎|柏林|罗马|马德里|好莱坞|白宫|FBI|CIA|教堂|神父|牧师|修女|庄园|律所|律师|华尔街|美元|欧元|英镑|西式|欧式|美式|白人|高加索|金发|碧眼/;
  const WEST_NAME_RE = /艾薇|亚历克斯|凯瑟琳|阿斯特|伊森|艾米丽|艾玛|安娜|露西|莉莉|索菲亚|奥利维亚|伊莎贝拉|夏洛特|爱丽丝|维多利亚|克里斯|丹尼尔|马克|史蒂夫|托尼|尼克|大卫|迈克尔|詹姆斯|罗伯特|威廉|理查德|约瑟夫|托马斯|查尔斯|亨利|彼得|保罗|乔治|爱德华|约翰|杰克|玛丽|汤姆/;
  const WEST_EN_NAME_RE = /\b(?:Ivy|Alex|Alexander|Katherine|Catherine|Aster|Ethan|Emily|Emma|Anna|Lucy|Lily|Sophia|Olivia|Isabella|Charlotte|Alice|Victoria|Chris|Daniel|Mark|Steve|Tony|Nick|David|Michael|James|Robert|William|Richard|Joseph|Thomas|Charles|Henry|Peter|Paul|George|Edward|John|Jack|Mary|Tom|Grace|Rose|Sam)\b/gi;
  const EAST_CONTEXT_RE = /中国|华夏|国内|本市|省城|县城|乡镇|派出所|居委会|村委会|国企|机关|大院|胡同|弄堂|小区|物业|微信|支付宝|淘宝|抖音|高考|人民币|块钱|中式|国风|汉服|旗袍|四合院|单位|工厂|厂里|街道办/;
  const EN_SUBTITLE_RE = /^[ \t]*(?:EN|英)[ \t]*[:：]/gm;
  function detectStoryRegion(projectId, extraText) {
    let cs = {};
    try {
      const row = db.prepare('SELECT creative_state FROM na_projects WHERE id=?').get(projectId || '');
      cs = row ? JSON.parse(String(row.creative_state || '{}')) : {};
    } catch (_) {}
    const saved = cs.story_region_resolved;
    if (saved === 'west' || saved === 'east') return saved;
    let text = String(extraText || '');
    try {
      const p = projectId ? S.getProject(projectId) : null;
      if (p) text += '\n' + String(p.story_background || (p.creative && p.creative.story_background) || '');
      const row = db.prepare('SELECT content FROM na_scripts WHERE project_id=?').get(projectId || '');
      if (row) text += '\n' + String(row.content || '');
    } catch (_) {}
    if (!text.trim()) return 'unknown';
    const westCtx = (text.match(new RegExp(WEST_CONTEXT_RE.source, 'g')) || []).length;
    const westNames = (text.match(WEST_NAME_RE) || []).length;
    const westEn = (text.match(WEST_EN_NAME_RE) || []).length;
    const enLines = (text.match(EN_SUBTITLE_RE) || []).length;
    const eastCtx = (text.match(EAST_CONTEXT_RE) || []).length;
    const west = westCtx + westNames * 2 + westEn * 2 + (enLines >= 3 ? 3 : 0);
    const east = eastCtx + (enLines ? 0 : 2);
    if (west >= 4 && west >= east * 1.3) return 'west';
    if (east >= 3 && west <= 1) return 'east';
    return 'unknown';
  }
  function saveStoryRegion(projectId, region) {
    if (!projectId || (region !== 'west' && region !== 'east')) return;
    try {
      const row = db.prepare('SELECT creative_state FROM na_projects WHERE id=?').get(projectId);
      const cs = row ? JSON.parse(String(row.creative_state || '{}')) : {};
      if (cs.story_region_resolved === region) return;
      cs.story_region_resolved = region;
      db.prepare('UPDATE na_projects SET creative_state=? WHERE id=?').run(JSON.stringify(cs), projectId);
    } catch (_) {}
  }
  const REGION_CONSTRAINT = {
    west: '【地域与人种硬约束·欧美】本项目为欧美（西方）背景（角色名、英文场景头、剧情地点可证）。所有人物必须是欧美白人/高加索人种面孔：深眼窝、高鼻梁、薄唇、浅色瞳孔、偏白肤色、立体骨相；description 与 image_prompt 必须写明「白人/欧美面孔/高加索人种特征」。严禁写成亚洲人、东亚人、中国人面孔，严禁黑发黑瞳的中式五官。场景必须是欧美建筑与陈设（欧式别墅、石材立面、拱窗、壁炉、深色木作、西式家具），道具符合欧美生活语境。',
    east: '【地域与人种硬约束·亚洲】本项目为亚洲（东亚）背景。所有人物必须是东亚人种面孔：黑发黑瞳、黄种人肤色、五官柔和；description 与 image_prompt 写明「亚洲/东亚面孔」。严禁欧美白人面孔、金发碧眼。场景与道具符合中国/东亚生活语境。',
  };

  // 人物资产生图：注入时代服饰口径（只加约束，不改风格档案）。
  function eraSafeCharacterPrompt(projectId, promptText) {
    const era = detectStoryEra(projectId, promptText);
    const region = detectStoryRegion(projectId, promptText);
    let prompt = String(promptText || '');
    let negative = '';
    if (era === 'modern') {
      prompt = prompt.replace(/[。.]?$/, '')
        + '。服装必须是剧情所述现代日常服饰，严禁古装、汉服、唐装、戏服、古风服饰与历史装束；发型为现代日常发型。';
      negative = '古装, 汉服, 唐装, 古风服饰, 历史服饰, 戏服, 戏台服装, traditional chinese costume, ancient costume, hanfu, historical clothing';
    } else if (era === 'ancient') {
      prompt = prompt.replace(/[。.]?$/, '')
        + '。服装必须是剧情所述时代的古装造型，严禁现代服饰、短袖T恤、牛仔裤、西装与手机等现代物件。';
      negative = '现代服装, 短袖, T恤, 牛仔裤, 西装, 手机, 现代物件, modern clothing, t-shirt, jeans, smartphone';
    }
    // 地域口径：欧美剧本必须出白人面孔，亚洲剧本必须出东亚面孔（2026-12-22）。
    if (region === 'west') {
      prompt = prompt.replace(/[。.]?$/, '')
        + '。人物必须是欧美白人（高加索人种）面孔：深眼窝、高鼻梁、薄唇、浅色瞳孔、偏白肤色、立体骨相；严禁亚洲人、东亚人、中国人面孔，严禁黑发黑瞳的中式五官。';
      negative = [negative, '亚洲面孔, 中国人, 东亚人, 亚洲人, asian face, chinese face, korean face, japanese face'].filter(Boolean).join(', ');
    } else if (region === 'east') {
      prompt = prompt.replace(/[。.]?$/, '')
        + '。人物必须是东亚（亚洲）面孔：黑发黑瞳、黄种人肤色、五官柔和；严禁欧美白人面孔、金发碧眼。';
      negative = [negative, '白人, 欧美面孔, 高加索人种, caucasian, blonde hair, blue eyes'].filter(Boolean).join(', ');
    }
    return { prompt, negative, era, region };
  }

  function styled(purpose, projectId, userPrompt) {
    const p = projectId ? S.getProject(projectId) : null;
    const proj = p ? { ...p, ...(p.creative || {}) } : {};
    const out = styleService.composePrompt(proj, purpose, userPrompt);
    try {
      const built = styleService.buildStylePrompt(proj, purpose);
      Object.assign(out, {
        style: built.style, hint: built.hint, prefix: built.prefix, suffix: built.suffix,
        consistency: built.consistency, shots: built.shots, ratio: built.ratio,
        size: built.size, background: built.background,
      });
    } catch (_) { /* 明细字段缺失不影响 composePrompt 主结果 */ }
    if (out.conflict) log.warnw && log.warnw('风格冲突提示', { purpose, projectId, conflict: out.conflict });
    return out;
  }
  // 道具资产只画物件本体：风格档案里的「人像/皮肤/发丝/体态」词不适用于道具。
  // 与前端 assetRenderStyle 的道具分支保持一致（2026-12-08）。
  function propSafeStylePrompt(prompt) {
    return String(prompt || '')
      .replace(/realistic human skin with natural texture and pores/gi, 'realistic material texture and fine details')
      .replace(/true-to-life fabric and hair/gi, 'true-to-life fabric and material')
      .replace(/natural body proportions/gi, 'natural object proportions')
      .replace(/consistent facial identity across shots/gi, 'consistent object details across views')
      .replace(/真人电影级角色定妆照/g, '真人电影级道具产品摄影')
      .replace(/真实皮肤纹理与毛孔/g, '真实材质纹理与细节')
      .replace(/自然发丝与布料质感/g, '自然材质与布料质感')
      .replace(/自然体态比例/g, '真实结构比例')
      .replace(/角色设定/g, '道具设定')
      .replace(/五官轮廓/g, '轮廓与结构');
  }
  // 场景生图提示词不能带人物定妆/三视图话术：风格档案的 asset 前缀是给人物用的。
  function sceneSafeStylePrompt(prompt) {
    // 2026-12-08：原来只做 3 处 cherry-pick，场景提示词里仍留着「真人电影级角色定妆照…
    // 真实皮肤纹理与毛孔…自然卷曲发丝」，等于给空镜套了人物定妆照。改为整句口径改写，
    // 与前端 sceneSafeStyleText 保持同一套规则。
    const out = propSafeStylePrompt(prompt)
      .replace(/真人电影级道具产品摄影/g, '真人电影级场景环境摄影')
      .replace(/真人电影级角色定妆照/g, '真人电影级场景环境摄影')
      .replace(/道具产品摄影/g, '场景环境摄影')
      .replace(/道具设定/g, '场景设定')
      .replace(/自然卷曲发丝与有机质感/g, '自然光影层次与空间质感')
      .replace(/真实材质纹理与细节/g, '真实材质纹理与表面细节')
      .replace(/真实结构比例/g, '真实空间比例')
      .replace(/自然体态比例/g, '真实空间比例')
      .replace(/自然动态比例/g, '真实空间比例')
      .replace(/塑料人偶感/g, '塑料模型感')
      .replace(/角色肖像图/g, '场景环境图')
      .replace(/全身三视图以及一张面部特写[^，。]*?严禁在画面中生成任何文字/g, '纯空镜环境画面，画面内不出现任何人物');
    return sceneBackdropPhrase(out);
  }
  // 与前端 sceneBackdropPhrase 同规则：区分"禁止列表里的白底"与"白底要求"。
  function sceneBackdropPhrase(text) {
    const idx = text.lastIndexOf('纯白无景背景');
    if (idx < 0) return text;
    const forbid = text.lastIndexOf('严禁', idx);
    const negated = forbid >= 0 && !/[。；;]/.test(text.slice(forbid, idx));
    const repl = negated ? '纯白或纯色无景背景' : '具体场景环境背景，必须画出剧本所述的具体空间、建筑与陈设，不得纯白或纯色底';
    return text.slice(0, idx) + repl + text.slice(idx + 6);
  }
  // 创建项目：只允许用户明确操作（新建项目弹窗 / 开始创作）触发；
  // request_id 幂等 24h + 同参数 10 秒防重，连点/双标签页不会多建。
  router.post('/projects', (req, res) => {
    const b = req.body || {};
    // 未知画风键不再静默回落默认（否则用户选错/老客户端传错会得到另一套画风）。
    const wantedStyle = String((b.creative && b.creative.style_key) || '').trim();
    if (wantedStyle) {
      let keys = [];
      try { keys = (styleService.listStyles() || []).map((s) => String(s.key)); } catch (_) {}
      if (keys.length && !keys.includes(wantedStyle)) {
        return fail(res, `不支持的画风：${wantedStyle}`, 400, { code: 'INVALID_STYLE_KEY', valid_style_keys: keys });
      }
    }
    res.json(S.createProject(b.name, b.creative, {
      requestId: b.request_id || b.requestId || b.client_token || b.clientToken,
    }));
  });
  router.get('/projects', (req, res) => res.json({ projects: S.listProjects(Number(req.query.limit) || 50) }));

  // ---------- 创作设定（画幅/风格/背景/站位）----------
  const styleService = require('../services/styleService.js');
  // 内容表的 style_key 是否已迁移（容错未迁移的库）
  const _contentCols = {};
  function hasContentCol(table) {
    if (_contentCols[table] === undefined) {
      try {
        _contentCols[table] = db.prepare('PRAGMA table_info(' + table + ')').all().some((c) => c.name === 'style_key');
      } catch (_) { _contentCols[table] = false; }
    }
    return _contentCols[table];
  }
  // 统计项目已生成的资产/分镜数量（用于风格变更二次确认）
  function countProjectContent(projectId) {
    let assets = 0, storyboards = 0;
    try { assets = Number(db.prepare('SELECT count(*) c FROM na_extracted_assets_v2 WHERE project_id=?').get(projectId)?.c || 0); } catch (_) {}
    try { storyboards = Number(db.prepare('SELECT count(*) c FROM na_canvas_storyboards WHERE project_id=?').get(projectId)?.c || 0); } catch (_) {}
    return { assets, storyboards };
  }
  // 把已有内容标记为「旧风格」：把当前风格 key 写入 style_key，
  // 之后项目风格变了，两者不一致即为过期（不删除任何内容）。
  function markContentStyleOutdated(projectId, oldStyleKey) {
    if (!hasContentCol('na_extracted_assets_v2') && !hasContentCol('na_canvas_storyboards')) return { changes: 0 };
    let changes = 0;
    try {
      if (hasContentCol('na_extracted_assets_v2')) {
        changes += db.prepare('UPDATE na_extracted_assets_v2 SET style_key=? WHERE project_id=? AND (style_key IS NULL OR style_key=?)').run(oldStyleKey, projectId, oldStyleKey).changes;
      }
      if (hasContentCol('na_canvas_storyboards')) {
        changes += db.prepare('UPDATE na_canvas_storyboards SET style_key=? WHERE project_id=? AND (style_key IS NULL OR style_key=?)').run(oldStyleKey, projectId, oldStyleKey).changes;
      }
    } catch (_) {}
    return { changes };
  }
  function clearContentStyleOutdated(projectId) {
    let changes = 0;
    try {
      if (hasContentCol('na_extracted_assets_v2')) {
        changes += db.prepare('UPDATE na_extracted_assets_v2 SET style_key=? WHERE project_id=?').run('', projectId).changes;
      }
      if (hasContentCol('na_canvas_storyboards')) {
        changes += db.prepare('UPDATE na_canvas_storyboards SET style_key=? WHERE project_id=?').run('', projectId).changes;
      }
    } catch (_) {}
    return { changes };
  }
  // 可用风格档案（前端弹窗从这里读取，不再写死在组件里）
  router.get('/style-presets', (_req, res) => res.json({
    ok: true, default_key: styleService.loadPresets().default_key, styles: styleService.listStyles(),
  }));
  // 资产页专用：按当前项目风格返回资产图中文风格前缀。
  // 这是资产图风格的唯一权威来源，前端不再写死 3D 国风/CG 建模段落。
  router.get('/project-asset-style', (req, res) => {
    const projectId = pid(req);
    const p = projectId ? S.getProject(projectId) : null;
    const proj = p ? { ...p, ...(p.creative || {}) } : {};
    const resolved = styleService.resolveStyle(proj);
    // purpose=video：分镜 → 视频画布的「前置风格」必须用视频口径，
    // 不能把资产图的「定妆照 / 三视图 / 纯白无景背景」带进视频提示词。
    if (String(req.query.purpose || '').toLowerCase() === 'video') {
      const fragment = videoPromptService.videoStylePrompt(proj);
      const cs = (p && p.creative_state) || {};
      const autoStyle = !(cs.video_auto_style === false || cs.video_auto_style === 0
        || cs.video_auto_style === '0' || cs.video_auto_style === 'off');
      return res.json({
        ok: true,
        purpose: 'video',
        style_key: (resolved.style.key || ''),
        style_name: (resolved.style.name || ''),
        style_text: fragment,
        // R8：前端用这三项做「提示词框只放可编辑内容 + 自动附加标签 + 预览」。
        auto_style_fragment: fragment,
        auto_style_enabled: autoStyle,
        strip_blocks: videoPromptService.imageStyleBlocks(),
      });
    }
    // type=道具/场景 时下发类型专用风格词：道具不使用人物定妆/皮肤发丝类前缀（2026-12-17 R7）。
    const assetType = String(req.query.type || req.query.asset_type || '').trim();
    res.json({
      ok: true,
      purpose: 'asset',
      style_key: (resolved.style.key || ''),
      style_name: (resolved.style.name || ''),
      asset_style_zh: assetType
        ? styleService.assetStyleText(proj, assetType)
        : styleService.assetStyleText(proj),
      asset_style_by_type: {
        人物: styleService.assetStyleText(proj, '人物'),
        场景: styleService.assetStyleText(proj, '场景'),
        道具: styleService.assetStyleText(proj, '道具'),
        人物站位: styleService.assetStyleText(proj, '人物站位'),
      },
    });
  });
  // 读取项目创作设定（归属校验在 S 层）
  router.get('/projects/:id/settings', (req, res) => {
    const s = S.getProjectSettings(req.params.id);
    if (!s) return fail(res, '项目不存在', 404);
    ok(res, { creative: s });
  });
  // 更新创作设定：有资产/分镜时风格变更需要 confirm=1（二次确认），否则返回 409 与影响数量
  router.put('/projects/:id/settings', (req, res) => {
    const patch = req.body?.creative || req.body || {};
    const cur = S.getProjectSettings(req.params.id);
    if (!cur) return fail(res, '项目不存在', 404);
    const styleChanged = patch.style_key !== undefined && patch.style_key !== cur.style_key;
    const ratioChanged = patch.aspect_ratio !== undefined && patch.aspect_ratio !== cur.aspect_ratio;
    if (styleChanged || ratioChanged) {
      const counts = countProjectContent(req.params.id);
      const needsConfirm = (counts.assets > 0 || counts.storyboards > 0) && req.body?.confirm !== 1 && req.body?.confirm !== true;
      if (needsConfirm) {
        return fail(res, '该项目已有生成内容，修改设定会影响已生成的资产与分镜', 409, {
          code: 'SETTINGS_CONFIRM_REQUIRED', counts, confirm_text:
            `修改后，已生成的 ${counts.assets} 张资产和 ${counts.storyboards} 个分镜会标记为「风格已过期」，不会自动删除。`,
        });
      }
    }
    const updated = S.updateProjectSettings(req.params.id, patch);
    if (!updated) return fail(res, '项目不存在', 404);
    // 风格变更后，把已有内容打上旧风格标记（style_key 留旧值即视为过期）
    if (styleChanged) markContentStyleOutdated(req.params.id, cur.style_key);
    ok(res, { creative: updated, outdated: styleChanged ? countProjectContent(req.params.id) : null });
  });
  // 查询项目内容数量（供前端判断是否提示二次确认）
  router.get('/projects/:id/content-count', (req, res) => {
    ok(res, { counts: countProjectContent(req.params.id) });
  });
  // 免费批量按新风格重新生成：清除旧风格标记，交由前端逐项重新提交生成
  router.post('/projects/:id/regenerate-style', (req, res) => {
    if (!S.isProjectOwner(req.params.id)) return fail(res, '项目不存在', 404);
    const n = clearContentStyleOutdated(req.params.id);
    ok(res, { ok: true, reset: n.changes, message: '已清除旧风格标记，请逐个重新生成（本次不消耗积分）' });
  });

  // ---------- 小说创作（对话式）状态：点击即建项目，所有内容落库 ----------
  router.post('/novel/creative/projects', (req, res) => {
    try {
      const idea = String(req.body?.idea || '').trim();
      if (!idea) return fail(res, '创作想法不能为空');
      const r = S.createNovelCreative({
        idea,
        title: req.body?.title,
        clientToken: req.body?.client_token || req.body?.clientToken,
        accountId: req.body?.account_id,
        creative: req.body?.creative,
      });
      try { S.appendNovelMessage(r.project_id, 'user', idea); } catch (_) {}
      ok(res, { creative: r, project_id: r.project_id, reused: !!r.reused });
    } catch (e) { fail(res, e.message || '创建项目失败', 500); }
  });

  router.get('/novel/creative/unfinished', (req, res) => {
    try {
      const list = S.listUnfinishedNovelCreative(Number(req.query.limit) || 20);
      ok(res, { projects: list, count: list.length });
    } catch (e) { fail(res, e.message || '读取未完成创作失败', 500); }
  });

  router.get('/novel/creative/projects/:id/state', (req, res) => {
    try {
      const creative = S.getNovelCreative(req.params.id);
      if (!creative) return fail(res, '创作项目不存在', 404);
      ok(res, {
        creative,
        messages: S.listNovelMessages(req.params.id),
        requirements: S.getNovelRequirements(req.params.id),
        batches: S.listNovelProposalBatches(req.params.id),
      });
    } catch (e) { fail(res, e.message || '读取创作状态失败', 500); }
  });

  router.put('/novel/creative/projects/:id/state', (req, res) => {
    try {
      const patch = req.body?.patch || {};
      const expected = req.body?.expected_revision != null ? req.body.expected_revision
        : (req.body?.expectedRevision != null ? req.body.expectedRevision : null);
      const r = S.updateNovelCreative(req.params.id, patch, expected);
      if (r.notFound) return fail(res, '创作项目不存在', 404);
      if (r.conflict) return res.status(409).json({ ok: false, conflict: true, state: r.state, error: '该项目在另一窗口被修改' });
      ok(res, { creative: r.state });
    } catch (e) { fail(res, e.message || '保存创作状态失败', 500); }
  });

  router.post('/novel/creative/projects/:id/messages', (req, res) => {
    try {
      const role = String(req.body?.role || 'user');
      const content = String(req.body?.content || '').trim();
      if (!content) return fail(res, '消息内容不能为空');
      if (!S.getNovelCreative(req.params.id)) return fail(res, '创作项目不存在', 404);
      ok(res, { message: S.appendNovelMessage(req.params.id, role, content) });
    } catch (e) { fail(res, e.message || '保存消息失败', 500); }
  });

  router.put('/novel/creative/projects/:id/requirements', (req, res) => {
    try {
      if (!S.getNovelCreative(req.params.id)) return fail(res, '创作项目不存在', 404);
      const r = S.saveNovelRequirements(req.params.id, req.body?.data || {}, !!req.body?.confirmed);
      ok(res, { requirements: r });
    } catch (e) { fail(res, e.message || '保存需求卡失败', 500); }
  });

  // 统一项目看板：合并「工作流项目(na_projects)」与「影视项目(dramas)」两张真实表，
  // 供首页「最近工作区」与项目中心使用，绝不返回模拟数据。
  router.get('/dashboard/projects', (req, res) => {
    try {
      const out = [];
      // 数据隔离：只列出当前账号自己的项目，绝不跨账号泄露。
      const viewerAcc = (requestContext.currentUser() || {}).account_id || S.session().account_id;
      const safeCount = (sql, ...args) => {
        try { return Number(db.prepare(sql).get(...args)?.c || 0); } catch (_) { return 0; }
      };
      // 小说转剧本队列进度：按项目聚合一次查询，首页卡片显示「处理中 3/12」
      const queueProgress = {};
      try {
        if (S.hasQueueCols()) {
          db.prepare(`SELECT project_id,
            COUNT(*) total,
            SUM(CASE WHEN queue_state='done' THEN 1 ELSE 0 END) done,
            SUM(CASE WHEN queue_state='running' THEN 1 ELSE 0 END) running,
            SUM(CASE WHEN queue_state IN ('queued','paused') THEN 1 ELSE 0 END) queued
            FROM na_jobs WHERE account_id=? AND kind=? GROUP BY project_id`)
            .all(viewerAcc, S.NOVEL_QUEUE_KIND).forEach((r) => {
              queueProgress[r.project_id] = { total: Number(r.total) || 0, done: Number(r.done) || 0,
                running: Number(r.running) || 0, queued: Number(r.queued) || 0 };
            });
        }
      } catch (_) {}
      // 1) 工作流项目（小说→剧本→资产→分镜→画布链路，projectId 为字符串）
      let workflow = [];
      try {
        workflow = db.prepare('SELECT id, name, created_at, updated_at FROM na_projects WHERE account_id=? ORDER BY updated_at DESC LIMIT ?')
          .all(viewerAcc, Number(req.query.limit) || 100);
      } catch (_) {}
      for (const p of workflow) {
        const id = p.id;
        if (!id || id === '__AUTO__') continue;
        // 小说创作项目有独立状态，优先按对话页入口展示
        let novel = null;
        try { novel = S.getNovelCreative(id); } catch (_) {}
        if (novel) {
          out.push({
            source: 'novel',
            project_id: id,
            id,
            title: novel.title || p.name || '未命名项目',
            description: novel.idea || '',
            updated_at: novel.updated_at || p.updated_at || p.created_at,
            status: novel.status,
            step: novel.step,
            revision: novel.revision,
            queue_progress: queueProgress[id] || null,
            href: `/dreamman?projectId=${encodeURIComponent(id)}`,
          });
          continue;
        }
        let isEmptyProject = false;
        try { isEmptyProject = S.isProjectEmpty(id); } catch (_) {}
        out.push({
          source: 'workflow',
          project_id: id,
          id,
          title: p.name || '未命名项目',
          updated_at: p.updated_at || p.created_at,
          href: `/novel?projectId=${encodeURIComponent(id)}`,
          empty: isEmptyProject,
          script_chars: safeCount('SELECT COALESCE(SUM(LENGTH(content)),0) c FROM na_scripts WHERE project_id=?', id),
          asset_count: safeCount('SELECT COUNT(*) c FROM na_extracted_assets_v2 WHERE project_id=?', id),
          block_count: safeCount('SELECT COUNT(*) c FROM na_jobs WHERE project_id=? AND kind=?', id, 'storyboard_batch'),
          queue_progress: queueProgress[id] || null,
        });
      }
      // 2) 影视项目（Vue 影视画布体系，id 为数字）
      let films = [];
      try {
        films = db.prepare('SELECT id, title, description, updated_at, deleted_at FROM dramas WHERE account_id=? ORDER BY updated_at DESC LIMIT ?')
          .all(viewerAcc, Number(req.query.limit) || 100);
      } catch (_) {}
      for (const d of films) {
        if (d.deleted_at) continue;
        out.push({
          source: 'film',
          project_id: String(d.id),
          id: d.id,
          title: d.title || '未命名项目',
          description: d.description || '',
          updated_at: d.updated_at,
          href: `/drama/${d.id}`,
          episode_count: safeCount('SELECT COUNT(*) c FROM episodes WHERE drama_id=? AND deleted_at IS NULL', d.id),
        });
      }
      out.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
      res.json({ ok: true, projects: out, total: out.length });
    } catch (e) {
      fail(res, e.message || '项目看板读取失败', 500);
    }
  });
  router.delete('/projects/:id', (req, res) => {
    try {
      const id = req.params.id;
      db.prepare('DELETE FROM na_projects WHERE id=?').run(id);
      for (const t of ['na_scripts', 'na_novels', 'na_extracted_assets', 'na_storyboards', 'na_jobs']) {
        try { db.prepare(`DELETE FROM ${t} WHERE project_id=?`).run(id); } catch (_) {}
      }
      try { S.deleteNovelCreative(id); } catch (_) {}
      ok(res, { deleted: true, id });
    } catch (e) { fail(res, e.message || '删除失败', 500); }
  });
  router.get('/projects/:id', (req, res) => res.json(S.getProject(req.params.id)));
  router.put('/projects/:id/settings/name', (req, res) => res.json(S.renameProject(req.params.id, req.body?.name)));

  // ---------- 空项目清理（只标记 + 预览确认后删除，按账号隔离） ----------
  router.get('/project-maintenance/empty-projects', (req, res) => {
    try {
      const list = S.listEmptyProjects();
      ok(res, { projects: list, count: list.length });
    } catch (e) { fail(res, e.message || '读取空项目失败', 500); }
  });
  router.post('/project-maintenance/empty-projects/cleanup', (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (!ids.length) return fail(res, '没有选择要清理的空项目');
      const r = S.deleteEmptyProjects(ids);
      ok(res, { deleted: r.deleted, deleted_count: r.deleted.length, skipped: r.skipped });
    } catch (e) { fail(res, e.message || '清理空项目失败', 500); }
  });
  router.get('/projects/:id/creative-state', (req, res) => res.json(S.getProject(req.params.id)));
  router.put('/projects/:id/creative-state', (req, res) => res.json(S.setCreativeState(req.params.id, req.body || {})));

  // 画布工作区状态
  router.get('/projects/:id/video-workbench-state', (req, res) => res.json(S.getWorkbenchState(req.params.id)));
  router.put('/projects/:id/video-workbench-state', (req, res) => {
    const r = S.putWorkbenchState(req.params.id, req.body?.state, req.body?.expected_revision);
    if (r.conflict) return res.status(409).json(r);
    res.json(r);
  });
  router.get('/projects/:id/video-submit-queue', (req, res) => res.json(S.getSubmitQueue(req.params.id)));
  router.put('/projects/:id/video-submit-queue', (req, res) => {
    const r = S.putSubmitQueue(req.params.id, req.body?.state, req.body?.expected_revision);
    if (r.conflict) return res.status(409).json(r);
    res.json(r);
  });

  // ---------- 剧本 ----------
  router.get('/script', (req, res) => {
    const projectId = pid(req);
    // 项目还没就绪：不建假记录，直接告诉前端"还没有内容"，等真实 id 到了再读。
    if (isUnreadyProject(projectId)) return res.json({ content: '', script_version: 0, script_episodes: {}, project_ready: false });
    // 显式区分「项目不存在」「不是我的项目」「我的项目但还没有剧本」：
    // 旧逻辑把后两种都返回空内容，页面看起来就像"剧本被清空了"。
    const row = db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId);
    if (!row) return res.status(404).json({ ok: false, error: '项目不存在或已被删除', project_ready: false });
    if (String(row.account_id || '') !== String(requestContext.currentAccountId() || '')) {
      return res.status(403).json({ ok: false, error: '当前账号无权访问该项目', project_ready: false });
    }
    res.json(S.getScript(projectId));
  });
  router.post('/script', (req, res) => {
    const projectId = pid(req);
    // 绝不把用户编辑写进占位项目：否则前端显示"已保存"，刷新后内容全丢。
    // 拿不到真实 projectId 时静默跳过：不建项目、不打扰用户，只留一条调试日志。
    if (isUnreadyProject(projectId)) {
      try { log.warnw && log.warnw('自动保存跳过：缺少 projectId', { route: 'POST /api/script' }); } catch (_) {}
      return res.json({ ok: true, skipped: true, project_ready: false, script_version: 0 });
    }
    const row = db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId);
    if (!row) return res.status(404).json({ ok: false, error: '项目不存在或已被删除' });
    if (String(row.account_id || '') !== String(requestContext.currentAccountId() || '')) {
      return res.status(403).json({ ok: false, error: '当前账号无权写入该项目' });
    }
    const r = S.saveScript(projectId, String(req.body?.content || ''), req.body?.expected_script_version, { allowEmpty: req.body?.allow_empty === true });
    // 空内容覆盖非空剧本：返回 409，让前端明确提示而不是显示"已自动保存"。
    if (r && r.blocked_empty_overwrite) return res.status(409).json(r);
    res.json(r);
  });

  // ---------- 声音行（内心独白/旁白）：重新识别 ----------
  // 只从原文补识别，先以「建议新增」返回；用户确认后才写入，写入前留备份可回退。
  const VOICE_BACKUP_DIR = process.env.NA_VOICE_BACKUP_DIR || '/opt/northaigc/data/voice-line-backups';
  function voiceBackupWrite(projectId, episode, prevContent, added) {
    try {
      fs.mkdirSync(VOICE_BACKUP_DIR, { recursive: true });
      const id = `vl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      fs.writeFileSync(path.join(VOICE_BACKUP_DIR, `${id}.json`), JSON.stringify({
        id, project_id: projectId, episode: String(episode), created_at: new Date().toISOString(),
        prev_content: prevContent, added,
      }), 'utf8');
      return id;
    } catch (e) {
      log?.warnw?.('声音行备份写入失败', { error: e.message });
      return '';
    }
  }
  function voiceBackupRead(projectId, id) {
    const safe = String(id || '').replace(/[^A-Za-z0-9_\-]/g, '');
    if (!safe) return null;
    const file = path.join(VOICE_BACKUP_DIR, `${safe}.json`);
    try {
      if (!fs.existsSync(file)) return null;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (String(data.project_id) !== String(projectId)) return null;
      return data;
    } catch (_) { return null; }
  }
  const normVoice = (s) => String(s || '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？；：、,.!?;:"“”「」『』'’—\-]/g, '');
  function episodeTextOf(doc, ep) {
    const map = doc.script_episodes || {};
    if (map[ep] != null) return String(map[ep] || '');
    return '';
  }
  // 剧本声音行体检（只读）：正文/统计/列表来自同一份解析，默认按原文顺序。
  // 识别异常（内容为空、内容等于标签、结构标记被当内容）单列并保留原始行，不静默吞掉。
  router.get('/voice-lines/status', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const row = db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId);
    if (!row) return res.status(404).json({ ok: false, error: '项目不存在或已被删除' });
    if (String(row.account_id || '') !== String(requestContext.currentAccountId() || '')) {
      return res.status(403).json({ ok: false, error: '当前账号无权访问该项目' });
    }
    const ep = String(req.query?.episode ?? '1');
    const scriptDoc = S.getScript(projectId) || {};
    const content = episodeTextOf(scriptDoc, ep) || String(scriptDoc.content || '');
    const parsed = scriptContract.parseScript(content);
    const errors = [];
    const structural = [];
    const screenTexts = [];
    parsed.episodes.forEach((e) => (e.scenes || []).forEach((s) => (s.lines || []).forEach((l) => {
      if (l.type === 'voice_error' || l.type === 'screen_text_error') {
        errors.push({ kind: l.type, reason: l.reason || '', speaker: l.speaker || '', scene_number: s.number, raw: l.raw || '' });
      } else if (l.type === 'structural') {
        structural.push({ structural: l.structural || '', label: l.label || '', text: l.text || '', scene_number: s.number, order: l.order || 0 });
      } else if (l.type === 'screen_text') {
        screenTexts.push({ style: l.style || '', text: l.text || '', scene_number: s.number, order: l.order || 0 });
      }
    })));
    res.json({
      ok: true,
      version: scriptElement.rulesVersion(),
      episode: ep,
      stats: parsed.stats,
      voice_lines: scriptContract.listVoiceLines(parsed),
      errors,
      structural,
      screen_texts: screenTexts,
    });
  }));
  router.post('/voice-lines/redetect', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const row = db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId);
    if (!row) return res.status(404).json({ ok: false, error: '项目不存在或已被删除' });
    if (String(row.account_id || '') !== String(requestContext.currentAccountId() || '')) {
      return res.status(403).json({ ok: false, error: '当前账号无权访问该项目' });
    }
    const ep = String(req.body?.episode ?? '1');
    const novel = S.getNovel(projectId) || {};
    const scriptDoc = S.getScript(projectId) || {};
    const source = String(novel.text || scriptDoc.content || '');
    const scriptText = episodeTextOf(scriptDoc, ep) || String(scriptDoc.content || '');
    const detected = voiceLine.detectVoiceLines(source);
    const keptNorm = normVoice(scriptText);
    const suggestions = [];
    for (const item of detected.items) {
      const n = normVoice(item.text);
      if (n && keptNorm.includes(n)) continue;
      // 旁白/画外音在剧本里常以「旁白（…）："…"」出现，逐字比对已覆盖；这里只出未保留的。
      suggestions.push({
        type: item.type, speaker: item.speaker, text: item.text,
        source_marker: item.source_marker, line_no: item.line_no,
        seconds: voiceLine.estimateSeconds(item.text),
      });
    }
    res.json({
      ok: true, version: detected.version, episode: ep,
      stats: { expected: detected.count, by_type: detected.byType, missing: suggestions.length },
      suggestions: suggestions.slice(0, 200),
      note: '仅建议，尚未写入；确认后调用 /api/voice-lines/apply，写入前会自动备份可回退。',
    });
  }));
  router.post('/voice-lines/apply', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const row = db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId);
    if (!row) return res.status(404).json({ ok: false, error: '项目不存在或已被删除' });
    if (String(row.account_id || '') !== String(requestContext.currentAccountId() || '')) {
      return res.status(403).json({ ok: false, error: '当前账号无权写入该项目' });
    }
    const ep = String(req.body?.episode ?? '1');
    const lines = voiceLine.normalizeVoiceLines(req.body?.lines || []);
    if (!lines.length) return fail(res, '没有要写入的声音行');
    const scriptDoc = S.getScript(projectId) || {};
    const content = String(scriptDoc.content || '');
    if (!content.trim()) return fail(res, '剧本为空，请先生成剧本');
    const markerOf = (vl) => {
      if (vl.type === 'narration') return '旁白';
      if (vl.type === 'voice_over') return '画外音';
      if (vl.type === 'off_screen') return '画外说话';
      return '内心独白';
    };
    const addLines = lines.map((vl) => `${vl.speaker || '旁白'}（${markerOf(vl)}）："${vl.text}"`);
    // 插到指定集正文末尾（下一个集头之前），保持原有内容一字不动。
    const srcLines = content.split('\n');
    const headRe = /^第\s*([0-9一二三四五六七八九十百零〇]+)\s*集/;
    let epStart = -1;
    let insertAt = srcLines.length;
    for (let i = 0; i < srcLines.length; i += 1) {
      const m = srcLines[i].trim().match(headRe);
      if (!m) continue;
      const n = scriptContract.cnToNum(m[1]) || 0;
      if (epStart < 0 && String(n) === ep) { epStart = i; continue; }
      if (epStart >= 0) { insertAt = i; break; }
    }
    if (epStart < 0) {
      // 没有集头（单集剧本）：直接追加到末尾
      insertAt = srcLines.length;
    }
    const nextContent = [...srcLines.slice(0, insertAt), ...addLines, ...srcLines.slice(insertAt)].join('\n');
    const backupId = voiceBackupWrite(projectId, ep, content, addLines);
    const saved = S.saveScript(projectId, nextContent);
    if (!saved || saved.ok === false) return fail(res, saved?.error || '保存失败', 500);
    res.json({ ok: true, added: addLines.length, backup_id: backupId, script_version: saved.script_version });
  }));
  router.post('/voice-lines/rollback', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const backup = voiceBackupRead(projectId, req.body?.backup_id);
    if (!backup) return fail(res, '找不到可回退的备份（可能已过期或已被回退）', 404);
    const saved = S.saveScript(projectId, String(backup.prev_content || ''), null, { allowEmpty: true });
    if (!saved || saved.ok === false) return fail(res, saved?.error || '回退失败', 500);
    res.json({ ok: true, restored: true, script_version: saved.script_version });
  }));

  // ---------- 提取资产 ----------
  // 轮询可能因切集/关页中断，导致底层图已生成完成、资产却仍停在 generating 且无图。
  // 资产列表每次读取时做一次低成本自愈：只要 job 对应的 image_generations 已完成，
  // 就把图片地址与完成状态补回资产，避免"图明明生成了但列表里看不到、也点不了重生成"。
  function healStalledAssetImages(projectId) {
    let healed = 0;
    const rows = S.listExtractedAssets(projectId) || [];
    for (const a of rows) {
      if (!['generating', 'processing', 'pending'].includes(String(a.status || ''))) continue;
      if (!a.task_id || a.image_url) continue;
      let job = null;
      try { job = S.getJob(a.task_id); } catch (_) { continue; }
      if (!job) continue;
      let genId = null;
      try {
        const resp = typeof job.response === 'string' ? JSON.parse(job.response) : job.response;
        genId = resp?.gen_id || resp?.raw?.id || null;
      } catch (_) {}
      if (!genId) continue;
      let ig = null;
      try {
        ig = db.prepare('SELECT id,status,local_path,image_url FROM image_generations WHERE id=?').get(Number(genId));
      } catch (_) {}
      if (!ig || ig.status !== 'completed') continue;
      const raw = ig.local_path ? '/static/' + ig.local_path : String(ig.image_url || '');
      if (!raw || raw.startsWith('data:')) continue;
      try {
        S.patchExtractedAsset(a.id, {
          image_url: raw, status: 'done', task_phase: '生成完成',
          task_message: '图片已生成并保存', task_error: '',
          asset_id: ig.id, reference_id: ig.id,
        });
        const healedAsset = S.getExtractedAsset(a.id);
        if (healedAsset) S.ensureAssetLibraryLink(healedAsset);
        S.updateJob(job.id, { status: 'done' });
        healed++;
      } catch (_) {}
    }
    return healed;
  }
  router.get('/extracted-assets', (req, res) => {
    const projectId = pid(req);
    try { healStalledAssetImages(projectId); } catch (_) {}
    try { syncAssetReferenceImages(projectId); } catch (_) {}
    // 已失效（重提取未覆盖/重复合并）与拼图索引行不下发：旧实现把 obsolete 的行也发给前端，
    // 页面上就会出现「餐厅×5、客厅×5」这种假重复，看着像资产提取重复且不全。
    const rows = S.listExtractedAssets(projectId).filter((a) => !a.obsolete && !a.sheet_index);
    const decorated = decorateAssetsForClient(rows);
    // 列表里把 base64 图落成 /static URL，避免几十 MB 的响应导致分镜页导入画布失败。
    res.json(decorated.map((row) => {
      const image = row?.image_url;
      if (!image || !String(image).startsWith('data:')) return row;
      return { ...row, image_url: materializeAssetImageUrl(req, image), has_image: true };
    }));
  });
  // ---------- 道具判定：配置读写（阈值/权重在库，带版本号）----------
  router.get('/prop-judge-config', (req, res) => {
    try { res.json({ ok: true, config: propJudge.loadConfig(db) }); }
    catch (e) { fail(res, e.message || '读取道具判定配置失败', 500); }
  });
  router.put('/prop-judge-config', (req, res) => {
    if (!requireAdminToken(req, res)) return;
    try { ok(res, { config: propJudge.saveConfig(db, req.body || {}, req.body?.updated_by || 'admin') }); }
    catch (e) { fail(res, e.message || '保存道具判定配置失败', 500); }
  });

  // ---------- 道具判定：存量资产标记（纯文本判定，只标记；应用前预览，可回退）----------
  function ownedProject(projectId) {
    if (!projectId) return null;
    const row = db.prepare('SELECT id, account_id, name FROM na_projects WHERE id=?').get(String(projectId));
    if (!row) return null;
    if (String(row.account_id || '') !== String(requestContext.currentAccountId() || '')) return null;
    return row;
  }
  function legacyTagForProject(projectId, config) {
    const script = String((S.getScript(projectId) || {}).content || '');
    const rows = S.listExtractedAssets(projectId).filter((a) => !a.sheet_index);
    const chars = rows.filter((a) => a.type === '人物' && a.variant_type !== 'derivative').map((a) => a.name);
    const scenes = rows.filter((a) => a.type === '场景').map((a) => a.name);
    return rows.filter((a) => a.type === '道具' && !a.obsolete).map((a) => {
      const tag = propJudge.tagLegacyAsset({ asset: a, source: script, characters: chars, scenes, config });
      return {
        id: a.id, name: a.name, has_image: !!a.image_url,
        episodes: Array.isArray(a.episodes) ? a.episodes : [],
        already_tagged: a.prop_legacy_tag ? a.prop_legacy_tag.action : '',
        ...tag,
      };
    });
  }
  router.post('/extracted-assets/prop-legacy/preview', (req, res) => {
    const projectId = String(req.body?.project_id || pid(req) || '');
    const project = ownedProject(projectId);
    if (!project) return fail(res, '项目不存在或不属于当前账号', 403);
    try {
      const config = propJudge.loadConfig(db);
      const items = legacyTagForProject(projectId, config);
      const counts = {};
      for (const it of items) counts[it.action] = (counts[it.action] || 0) + 1;
      // 账号维度只给数量，不返回任何项目/资产内容（用户隔离）。
      const accountCounts = {};
      try {
        const projects = db.prepare('SELECT id FROM na_projects WHERE account_id=?').all(requestContext.currentAccountId());
        for (const p of projects) {
          for (const it of legacyTagForProject(p.id, config)) accountCounts[it.action] = (accountCounts[it.action] || 0) + 1;
        }
      } catch (_) {}
      ok(res, { project_id: projectId, judge_version: config.version, counts, account_counts: accountCounts, items });
    } catch (e) { fail(res, e.message || '存量道具标记失败', 500); }
  });
  router.post('/extracted-assets/prop-legacy/apply', (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return fail(res, '没有选择要处理的资产');
    const results = [];
    const now = new Date().toISOString();
    for (const it of items) {
      const id = String(it.id || '').trim();
      const action = String(it.action || '').trim();
      if (!id || ['keep', 'merge_wardrobe', 'merge_scene', 'remove', 'revert'].indexOf(action) < 0) continue;
      const asset = S.getExtractedAsset(id);
      if (!asset || asset.type !== '道具') { results.push({ id, ok: false, error: '资产不存在或不属于当前账号' }); continue; }
      if (action === 'revert') {
        const backup = asset.prop_legacy_backup;
        if (!backup) { results.push({ id, ok: false, error: '没有可回退的标记记录' }); continue; }
        const restored = S.patchExtractedAsset(id, {
          obsolete: !!backup.obsolete,
          obsolete_reason: backup.obsolete_reason || '',
          merged_into: backup.merged_into || '',
          merged_into_id: backup.merged_into_id || '',
          prop_legacy_tag: backup.tag || null,
          prop_legacy_backup: null,
        });
        results.push({ id, ok: !!restored, action });
        continue;
      }
      const backup = asset.prop_legacy_backup || {
        obsolete: !!asset.obsolete, obsolete_reason: asset.obsolete_reason || '',
        merged_into: asset.merged_into || '', merged_into_id: asset.merged_into_id || '',
        tag: asset.prop_legacy_tag || null,
      };
      const tag = {
        action, by: 'user', at: now,
        version: (propJudge.loadConfig(db) || {}).version || '',
        reason: String(it.reason || '').slice(0, 120),
      };
      if (action === 'keep') {
        S.patchExtractedAsset(id, { prop_legacy_tag: tag, prop_legacy_backup: backup, obsolete: false });
        results.push({ id, ok: true, action });
        continue;
      }
      if (action === 'remove') {
        S.patchExtractedAsset(id, {
          prop_legacy_tag: tag, prop_legacy_backup: backup,
          obsolete: true, obsolete_reason: '道具判定：标记为非道具/无剧情功能（可回退）',
        });
        results.push({ id, ok: true, action });
        continue;
      }
      // 并入人物服饰 / 场景陈设：保留图片与资产记录，只做关联 + 隐藏（可回退）。
      const projectId = String(asset.project_id || '');
      const targetName = String(it.target_name || '').trim();
      const wantType = action === 'merge_wardrobe' ? '人物' : '场景';
      const siblings = S.listExtractedAssets(projectId).filter((a) => a.type === wantType && a.variant_type !== 'derivative' && !a.obsolete);
      const target = targetName ? siblings.find((a) => a.name === targetName) : null;
      if (!target) { results.push({ id, ok: false, error: `没有找到要并入的${wantType}${targetName ? `「${targetName}」` : ''}` }); continue; }
      const imageUrl = String(asset.image_url || asset.remote_image_url || '');
      if (action === 'merge_wardrobe') {
        const refs = Array.isArray(target.wardrobe_ref_images) ? target.wardrobe_ref_images.slice() : [];
        if (imageUrl && !refs.some((r) => r && r.asset_id === asset.id)) {
          refs.push({ asset_id: asset.id, url: imageUrl, name: asset.name, note: '由道具判定并入的服饰参考图' });
        }
        const notes = Array.isArray(target.wardrobe_notes) ? target.wardrobe_notes.slice() : [];
        const note = `${asset.name}：${String(asset.description || '').slice(0, 60)}`;
        if (!notes.includes(note)) notes.push(note);
        S.patchExtractedAsset(target.id, { wardrobe_ref_images: refs, wardrobe_notes: notes });
      } else {
        const refs = Array.isArray(target.ref_assets) ? target.ref_assets.slice() : [];
        if (!refs.includes(asset.name)) refs.push(asset.name);
        const notes = Array.isArray(target.setpiece_notes) ? target.setpiece_notes.slice() : [];
        const note = `${asset.name}：${String(asset.description || '').slice(0, 60)}`;
        if (!notes.includes(note)) notes.push(note);
        S.patchExtractedAsset(target.id, { ref_assets: refs, setpiece_notes: notes });
      }
      S.patchExtractedAsset(id, {
        prop_legacy_tag: tag, prop_legacy_backup: backup,
        merged_into: target.name, merged_into_id: target.id,
        obsolete: true,
        obsolete_reason: `道具判定：并入${wantType}「${target.name}」（图片保留，可回退）`,
      });
      results.push({ id, ok: true, action, target_id: target.id, target_name: target.name });
    }
    ok(res, { applied: results.filter((r) => r.ok).length, results });
  });
  // 站位图批量状态：页面只发一个请求，统一轮询所有进行中的任务（2–3 秒），
  // 不再每张图各开一个轮询。只返回当前账号自己的资产，别人的 id 一律不下发（等同 404）。
  router.post('/extracted-assets/station-status', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? Array.from(new Set(req.body.ids.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 300)
      : [];
    const tasks = [];
    for (const id of ids) {
      let a = null;
      try { a = S.getExtractedAsset(id); } catch (_) {}
      if (!a || a.type !== '人物站位') continue;
      tasks.push({
        id: a.id, name: a.name || '',
        status: a.status || '', task_phase: a.task_phase || '',
        task_progress: a.task_progress === undefined ? null : a.task_progress,
        task_message: a.task_message || '', task_error: a.task_error || '',
        task_id: a.task_id || '', updated_at: a.updated_at || '',
        image_url: a.image_url || '', has_image: !!a.image_url,
        continuity: a.continuity_refs || null,
        continuity_upstream_updated: !!a.continuity_upstream_updated,
      });
    }
    res.json({ ok: true, server_time: new Date().toISOString(), tasks });
  });
  router.get('/extracted-assets/episode-table', (req, res) => {
    const projectId = pid(req);
    const script = S.getScript(projectId);
    const assets = S.listExtractedAssets(projectId) || [];
    // 归一化集数：兼容 "第1集" / "1" / "E01" / "E01_S02" / 中文数字集号。
    // 每条资产可能出现在多集；按集分组，并记录原始场次的 code 便于展示。
    const tables = {};
    for (const a of assets) {
      if (['人物', '场景', '道具'].indexOf(a.type) < 0 || a.obsolete || a.sheet_index) continue;
      const codes = Array.isArray(a.episodes) ? a.episodes.slice() : [];
      // 老数据/LLM 偶尔把集数写进 description，episodes 为空时兜底扫描一次。
      if (!codes.length) {
        const text = [a.description, a.image_prompt].filter(Boolean).join(' ');
        const found = String(text).match(/第\s*\d+\s*集/g) || [];
        codes.push(...found);
      }
      for (const code of codes) {
        const n = episodeNumberAny(code);
        if (n == null) continue;
        if (!tables[String(n)]) tables[String(n)] = { characters: [], scenes: [], props: [] };
        const bucket = a.type === '人物' ? 'characters' : a.type === '场景' ? 'scenes' : 'props';
        tables[String(n)][bucket].push({
          id: a.id,
          name: a.name || '',
          code: String(code || ''),
          variant_type: a.variant_type || (a.variant === '变体' ? 'derivative' : 'primary'),
          image_url: a.image_url || a.remote_image_url || '',
        });
      }
    }
    // 集数列表：优先剧本里的集，再并入资产里出现过但剧本没有的集。
    const epSet = new Set(Object.keys(script.script_episodes || {}).map(n => String(episodeNumberAny(n) ?? n)));
    Object.keys(tables).forEach(n => epSet.add(String(n)));
    const episodes = [...epSet].filter(n => /^\d+$/.test(n)).sort((a, b) => Number(a) - Number(b));
    res.json({ episodes, tables });
  });
  router.post('/extracted-assets/create', (req, res) => {
    const a = S.upsertExtractedAsset(pid(req), req.body || {});
    ok(res, { asset: a });
  });
  router.post('/extracted-assets/import-table', (req, res) => {
    // 这里必须有明确的 projectId：早前前端漏传时 pid(req) 退化成 ''，
    // 资产被静默写进一个空字符串的幽灵项目，页面读真实项目自然「导入后毫无变化」。
    const projectId = pid(req);
    if (!projectId) return fail(res, '导入失败：缺少项目标识，请刷新页面后重试', 400, { code: 'missing_project_id' });
    const items = Array.isArray(req.body?.assets) ? req.body.assets : [];
    const created = items.map((a) => S.upsertExtractedAsset(projectId, a));
    ok(res, { count: created.length, total_count: created.length, partial: false, import_review: [], asset_episode_numbers: [] });
  });
  // ---------- 站位图清单（station_manifest）----------
  // 分镜站位脚本提交生成前会读取 GET /api/extracted-assets/:id?station_manifest=1，
  // 期望返回 { station_manifest: { prompt, ref_urls, reference_count, ... } }。
  // 自建版此前没有实现，落到通用 :id 路由返回裸资产对象，导致 submitOne 里
  // `let m = data.station_manifest` 为 undefined，抛「请先重新拆镜并标注站位」，
  // 于是点「生成未完成站位图」永远 0/1 张——表现就是"点击无响应"。
  function normName(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ''); }

  // 剧本场景标题（如「火坛 内 夜」）与资产名（如「废弃祭坛」）字面常常不一致，
  // 单靠 includes 会漏掉场景参考图。这里做宽松相似度：先归一、去掉内外日夜等修饰，
  // 再按包含关系 / 共有场景名词（坛、室、馆…）/ 字符重合度打分。
  const SCENE_NOUN_CHARS = '坛室厅馆场园林山街店屋房楼桥洞仓站廊厨院台池阁亭店铺巷路河湖海城村寨';
  function sceneNameScore(heading, assetName) {
    const hRaw = normName(heading);
    const h = hRaw.replace(/(?:内|外|日|夜|晨|昏|上午|下午|傍晚|清晨|白天|凌晨|雨|晴|雪)/g, '');
    const n = normName(assetName);
    const nClean = n.replace(/(?:内|外|日|夜|晨|昏|上午|下午|傍晚|清晨|白天|凌晨|雨|晴|雪)/g, '');
    if (!h || !n) return 0;
    // 去掉“内/外/日/夜”后完全一致优先（山门外 vs 山门石阶 不再打平）。
    if (nClean && nClean === h) return 1.2;
    if (hRaw === n) return 1.2;
    if (h.includes(nClean)) return 1 + nClean.length / 1000;
    if (nClean.includes(h)) return 1 + h.length / 1000;
    for (const ch of n) {
      if (h.includes(ch) && SCENE_NOUN_CHARS.indexOf(ch) >= 0) return 0.85;
    }
    let common = 0;
    for (const ch of n) if (h.includes(ch)) common++;
    return common / Math.max(h.length, n.length);
  }

  // ---------- 站位确定性解析 ----------
  // 剧本格式：第N集 / 【场景M：场景名 内 夜】 / ▲叙述行 / 角色（情绪）："对白"
  // 站位必须按「集 + 场景」切分，每条只包含该场景 ▲ 叙述行里实际出场的人物/场景/道具。
  // 旧实现交给 LLM 从全文自由提取：每次条数随机、把全集角色塞进一条、随机 id 累积。
  // 场景标题里的内外景/时段词（「内/外 + 日/夜/黎明」），用于场景资产命名与时段继承。
  const SCENE_TIME_PART = /^(?:内|外|内外|内景|外景|日|夜|晨|昏|日夜|黎明|黎明前|清晨|黄昏|白天|夜晚|傍晚|午后|上午|下午)$/;
  // 海外剧本（英文场景头）用的内外景/时段词：INT./EXT. + DAY/NIGHT…。
  // 旧实现只认中文「内/外」与「日/夜」，纯英文剧本一场都识别不到，
  // 场景资产只能退回 LLM 抽取（数量随机、名字不稳定），表现为「外国项目资产提取不全」。
  const EN_IO_PART = /^(?:INT|EXT|INT\/EXT|I\/E|INTERIOR|EXTERIOR)\.?$/i;
  const EN_TIME_PART = /^(?:DAY|NIGHT|MORNING|EVENING|AFTERNOON|DAWN|DUSK|NOON|MIDNIGHT|SUNSET|SUNRISE|CONTINUOUS|LATER|MOMENTS LATER)\.?$/i;
  const EN_TIME_CN = [
    [/AFTERNOON/i, '下午'], [/EVENING/i, '昏'], [/MORNING/i, '晨'], [/DAWN|SUNRISE/i, '黎明'],
    [/DUSK|SUNSET/i, '黄昏'], [/NOON/i, '日'], [/MIDNIGHT|NIGHT/i, '夜'], [/DAY/i, '日'],
  ];
  function enTimeToCn(word) {
    const w = String(word || '').replace(/\./g, '').trim();
    if (!w) return '';
    for (const [re, cn] of EN_TIME_CN) if (re.test(w)) return cn;
    return '';
  }
  function enIoToCn(word) {
    const w = String(word || '').replace(/\./g, '').trim().toUpperCase();
    if (!w) return '';
    return /^(EXT|EXTERIOR)/.test(w) ? '外' : '内';
  }
  function parseScriptStations(scriptText) {
    const lines = String(scriptText || '').replace(/\r\n?/g, '\n').split('\n');
    const scenes = [];
    // V3.3 分场剧本用 ## S01｜标题 + **地点：** 分场，而不是【场景N：】。
    // 两种格式都要认，否则整部剧本会被兜底成「第1集」，场景名永远是占位符。
    const hasSections = lines.some((l) => /^\s*##\s*S\d+\s*[｜|]/.test(l));
    let episode = 1;
    let sectionHeading = '';
    // 最近一个合法空间名：非空间标题（神像右臂/香灰侵蚀）归并到它
    let lastScenePlace = '';
    let lastSceneTime = '';
    let sectionPlace = '';
    let cur = null;
    const flush = () => {
      if (!cur) return;
      const narrative = cur.lines
        .map((l) => l.trim())
        .filter((l) => {
          if (!l) return false;
          // 剧本里画面描写行有的用 ▲，有的用 △（分场分镜格式很常见），两种都要算叙述。
          if (/^[▲△]/.test(l)) return true;
          if (!hasSections) return false;
          if (/^(#|\*\*|---|【|（|\()/.test(l)) return false;
          if (/^[^：:]{1,30}[：:]\s*[“"「『]/.test(l)) return false;
          if (/^[“"「『]/.test(l)) return false;
          return true;
        })
        .map((l) => l.replace(/^[▲△]\s*/, '').trim())
        .filter(Boolean);
      // 对白行形如「角色（情绪）："台词"」，收集本场说话人，供人物参考图精确匹配。
      const speakers = [];
      // 出场人物名单：「人物：陈默、林薇、林菲」这类整行标注是剧本给的最稳定信号。
      // 只在名单里、全程不说话的配角也必须进人物资产，否则会出现「剧本标了、资产没有」。
      const castNames = [];
      for (const line of cur.lines) {
        const cleanLine = line.trim().replace(/\*\*/g, '').trim();
        const castMatch = cleanLine.match(/^(?:出场人物|登场人物|人物|角色)\s*[：:]\s*(.+)$/);
        if (castMatch) {
          for (const raw of castMatch[1].split(/[、，,／/|；;]+/)) {
            const nm = raw.replace(/[（(][^）)]*[）)]/g, '').replace(/[\s"'“”‘’]+/g, '').trim();
            if (!nm || nm.length > 12) continue;
            if (/^(无|略|同上|全员|众人|群众|群演|路人|路人甲|所有人)$/.test(nm)) continue;
            castNames.push(nm);
          }
          continue;
        }
        const m = cleanLine.match(/^([^：:▲【】（）()*\s]{1,12})(?:[（(][^）)]*[）)])?\s*[：:]\s*(?:\*\*)?\s*["“「『]/);
        if (m && !/^(场景|画面|镜头|字幕|旁白|画外音|音效|BGM|地点|时间|人物)$/.test(m[1])
          && !/^第[0-9一二两三四五六七八九十百零〇]+集$/.test(m[1])
          && !/^(片名|标题|黑场|淡入|淡出|全片终|剧终|完|待续|闪回|回忆|转场)/.test(m[1])) speakers.push(m[1].trim());
      }
      const people = [...new Set([...castNames, ...speakers])];
      // 「客厅 / 一楼储藏间」这类同一场戏里的多个空间要各自建场景，否则会漏掉后一个地点。
      const heads = [{ heading: cur.heading, location: cur.location || '' }, ...(cur.moreScenes || [])];
      for (const hd of heads) {
        if (!hd || !hd.heading) continue;
        scenes.push({ episode, sceneNo: cur.sceneNo, heading: hd.heading, location: hd.location || '', sectionPlace, shotTitle: cur.shotTitle || '', narrative, speakers: people });
      }
      cur = null;
    };
    for (const line of lines) {
      // 集标题兼容「第2集：标题」「第2集 标题」「第2集《标题》」与中文数字集号。
      // 旧正则只认空格/《，冒号写法会被当成对白说话人，生成「第2集」这种假人物。
      const epMatch = line.match(/^\s*第\s*([0-9一二两三四五六七八九十百零〇]+)\s*集(?=\s|$|《|：|:|、|。)/);
      if (epMatch) {
        if (cur) flush();
        episode = episodeNumberAny(epMatch[1]) || 1;
        lastSceneTime = '';
        continue;
      }
      // 分场分镜剧本格式：「4-1 日 内 餐厅」「**4-2 日 内 客厅 / 一楼储藏间**」。
      // 旧解析只认【场景N：】与 ## S01，这种剧本会被整部兜底成「第1集」，
      // 于是场景资产为 0、站位全叠成一集。这里按「集-场 + 时段 + 内外 + 地点」建场。
      {
        // 剧本常用 Markdown 写法「### **4-1 日 内 餐厅**」，要先去掉 # 与 ** 再匹配，
        // 否则整部剧本一场都识别不到 → 场景/人物资产为空、提取直接判失败。
        const seqLine = line.replace(/^\s*#{1,6}\s*/, '').replace(/^#+\s*/, '')
          .replace(/^\s*\*+\s*/, '').replace(/\s*\*+\s*$/, '').replace(/\s*#+\s*$/, '').trim();
        const seqMatch = seqLine.match(/^(\d+)\s*[-－—]\s*(\d+)[\s\u3000]*([^\s].*)$/);
        // 场次头准入：中文「内/外」，或带时段词（日/夜/晨/昏…），或英文 DAY/NIGHT/INT/EXT。
        // 旧实现只认「内/外」，「1-3 别墅 夜」这类写法会被整段丢掉（海外剧本常见）。
        const seqTail = seqMatch ? seqMatch[3] : '';
        const seqHasIoOrTime = !!seqMatch && (/(内|外)/.test(seqTail)
          || /(日|夜|晨|昏|黎明|清晨|黄昏|白天|夜晚|傍晚|午后|上午|下午)/.test(seqTail)
          || seqTail.split(/[\s·•,，\-–—]+/).some((w) => EN_TIME_PART.test(w) || EN_IO_PART.test(w)));
        if (seqMatch && seqHasIoOrTime) {
          // 「客厅 / 一楼储藏间」是一个场次里的两个空间，要拆成两个场景资产，
          // 只取第一个会让剧本明确写了的地点整段丢失。
          const segs = seqMatch[3].split(/[／/｜|、]+/).map((x) => x.trim()).filter(Boolean);
          const parseSeg = (seg) => {
            const ws = seg.split(/[\s·•,，]+/).filter((w) => w && !/^[-–—]+$/.test(w));
            // 英文内外景/时段词统一折成中文，场景命名口径与中文剧本保持一致。
            const io = ws.map((w) => (/^(内|外|内外|内景|外景)$/.test(w) ? w : (EN_IO_PART.test(w) ? enIoToCn(w) : ''))).filter(Boolean);
            const tm = ws.map((w) => {
              if (/^(内|外|内外|内景|外景)$/.test(w)) return '';
              if (SCENE_TIME_PART.test(w)) return w;
              return EN_TIME_PART.test(w) ? enTimeToCn(w) : '';
            }).filter(Boolean);
            const pl = ws.filter((w) => !/^(内|外|内外|内景|外景)$/.test(w) && !SCENE_TIME_PART.test(w)
              && !EN_IO_PART.test(w) && !EN_TIME_PART.test(w)).join(' ');
            return { io, tm, pl };
          };
          const first = parseSeg(segs[0] || '');
          const rest = segs.slice(1).map(parseSeg).filter((x) => x.pl);
          const inout = first.io.length ? first.io : (rest.find((x) => x.io.length)?.io || []);
          const times = first.tm.length ? first.tm : (rest.find((x) => x.tm.length)?.tm || []);
          const place = first.pl;
          if (place) {
            if (cur) flush();
            episode = Number(seqMatch[1]) || 1;
            cur = {
              sceneNo: Number(seqMatch[2]) || scenes.length + 1,
              heading: place,
              location: [place, ...inout, ...times].filter(Boolean).join(' '),
              shotTitle: '',
              lines: [],
              // 同场次的其它空间：共用本场叙述与人物，但各自成场景。
              moreScenes: rest.map((x) => ({
                heading: x.pl,
                location: [x.pl, ...(x.io.length ? x.io : inout), ...(x.tm.length ? x.tm : times)].filter(Boolean).join(' '),
              })),
            };
            continue;
          }
        }
        // 纯英文场景头：INT. CEMETERY - DAY / EXT. GRAY RESIDENCE - NIGHT / INT./EXT. CAR - DAY。
        // 海外剧本常只写英文场景头（没有对应的中文场次编号行），旧解析一场都识别不到，
        // 场景资产退回 LLM 抽取后数量随机，用户看到的就是「资产提取不全」。
        const enHead = seqLine.match(/^(INT|EXT|INT\.\s*\/\s*EXT|I\/E|INTERIOR|EXTERIOR)\.?\s*[:：]?\s*(.+)$/i);
        if (enHead && /[A-Za-z]/.test(enHead[2])) {
          const ioCn = enIoToCn(enHead[1]);
          const body = String(enHead[2]).trim();
          // 「CEMETERY - DAY」按破折号切地点与时段；没有破折号就把尾部的时段/内外景词摘掉。
          const segParts = body.split(/\s+[-–—]\s+|\s*[-–—]\s*/).map((x) => x.trim()).filter(Boolean);
          let placeWords = (segParts[0] || '').split(/\s+/).filter((w) => w && !EN_TIME_PART.test(w.replace(/\.$/, '')) && !EN_IO_PART.test(w.replace(/\.$/, '')));
          let timeWords = [];
          for (const seg of segParts.slice(1)) {
            for (const w of seg.split(/\s+/)) {
              if (EN_TIME_PART.test(w.replace(/\.$/, ''))) timeWords.push(w);
              else if (EN_IO_PART.test(w.replace(/\.$/, ''))) { /* 内外景以行首为准 */ }
              else if (w) placeWords.push(w);
            }
          }
          const place = placeWords.join(' ').trim();
          const times = [...new Set(timeWords.map((w) => enTimeToCn(w)).filter(Boolean))];
          if (place) {
            if (cur) flush();
            cur = {
              sceneNo: scenes.length + 1,
              heading: place,
              location: [place, ioCn, ...times].filter(Boolean).join(' '),
              shotTitle: '',
              lines: [],
            };
            continue;
          }
        }
      }
      if (hasSections) {
        const secMatch = line.match(/^\s*##\s*S(\d+)\s*[｜|]\s*(.*)$/);
        if (secMatch) {
          // 大场景标题只作为上下文，不建站位：真正的站位由下面的 ### 镜头段生成。
          // 旧实现在这里 flush 出一个空 narrative 场景，与 ### 站位 sceneNo 重复、id 冲突互相覆盖。
          if (cur) flush();
          cur = null;
          sectionHeading = secMatch[2].trim() || ('场景' + (scenes.length + 1));
          sectionPlace = '';
          continue;
        }
        // 梦漫式细粒度：### N. 地点·时间·内外 是独立的镜头段，每段一张站位图。
        // 一个大场景（## Sxx）里往往有 3~5 个镜头段，合并成一张会让站位提示词变成流水账。
        const detailMatch = line.match(/^\s*###\s*(\d+)\s*[.．、]\s*(.+)$/);
        if (detailMatch) {
          flush();
          const rawHeading = detailMatch[2].trim();
          // 场景名必须是空间地点：道具局部/状态/动作类标题归到所属空间，
          // 只记为该空间的镜次（shotTitle），不单独建场景资产。
          const resolved = resolveScenePlace(rawHeading, lastScenePlace, sectionHeading);
          const place = resolved.place || rawHeading.split(/[·•]/)[0].trim() || sectionHeading;
          if (!resolved.degraded && place) lastScenePlace = place;
          const tw = rawHeading.split(/[·•\s]+/).map((x) => x.trim()).filter((x) => SCENE_TIME_PART.test(x));
          if (!resolved.degraded && tw.length) lastSceneTime = tw.join(' ');
          cur = { sceneNo: Number(detailMatch[1]) || scenes.length + 1,
            heading: place,
            // 场景资产命名要保留内外景与时段；细标题没写时段时沿用本节上一段的时段。
            location: resolved.degraded
              ? [place, lastSceneTime].filter(Boolean).join(' ')
              : [rawHeading, tw.length ? '' : lastSceneTime].filter(Boolean).join(' '),
            shotTitle: resolved.degraded ? (rawHeading.split(/[·•]/)[0].trim() || rawHeading) : '', lines: [] };
          continue;
        }
        if (/^\s*#{1,3}\s/.test(line) || /^\s*\*\*/.test(line)) {
          const loc = line.match(/^\s*\*\*\s*地点\s*[：:]\s*([^*]+)\*\*/);
          if (loc) {
            sectionPlace = loc[1].trim();
            if (cur) cur.location = sectionPlace;
          }
          continue;
        }
        if (cur) cur.lines.push(line);
        continue;
      }
      const sceneMatch = line.match(/^\s*【\s*场景\s*([0-9一二两三四五六七八九十百零〇]+)\s*[：:]\s*([^】]+)】/);
      if (sceneMatch) {
        flush();
        const legacyRaw = sceneMatch[2].trim();
        const legacy = resolveScenePlace(legacyRaw, lastScenePlace, sectionHeading);
        const legacyPlace = legacy.place || legacyRaw;
        if (!legacy.degraded && legacyPlace) lastScenePlace = legacyPlace;
        cur = { sceneNo: episodeNumberAny(sceneMatch[1]) || scenes.length + 1, heading: legacyPlace,
          location: legacyRaw, shotTitle: legacy.degraded ? legacyRaw : '', lines: [] };
        continue;
      }
      if (cur) cur.lines.push(line);
    }
    flush();
    // 没有场景标记的老剧本：按集兜底，每集一条，排除对白行
    if (!scenes.length) {
      const byEp = new Map();
      let ep = 1, epHeading = '';
      for (const line of lines) {
        const m = line.match(/^\s*第\s*([0-9一二两三四五六七八九十百零〇]+)\s*集(?=\s|$|《|：|:|、|。)/);
        if (m) {
          ep = episodeNumberAny(m[1]) || 1;
          // 「第1集 侯府内院 夜 内景」——从集标题里取出地点做场景名。
          epHeading = normalizeSceneHeading(line.replace(/^\s*第[0-9一二两三四五六七八九十百零〇]+集[：:]?\s*/, '')) || '';
          continue;
        }
        const t = line.trim();
        if (!t || t.startsWith('【') || /^[（(]/.test(t)) continue;
        if (/^[^：:]{1,20}[：:]\s*["“]/.test(t)) continue;
        if (!byEp.has(ep)) byEp.set(ep, []);
        byEp.get(ep).push(t);
      }
      for (const [e, narrative] of byEp) {
        // 无【场景N】标记的分镜式剧本：一条 ▲/△ 动态行就是一个站位。
        const dyn = narrative.filter((l) => /^[△▲]/.test(l));
        const heading = epHeading || ('第' + e + '集');
        if (dyn.length > 1) {
          dyn.forEach((line, i) => scenes.push({
            episode: e, sceneNo: i + 1, heading, narrative: [line], speakers: [],
          }));
        } else {
          scenes.push({ episode: e, sceneNo: 1, heading, narrative, speakers: [] });
        }
      }
    }
    return scenes;
  }

  // ===== 剧情节拍归并（2026-12-08 第六轮）=====
  // 剧本里的【场景N】只是排版分段，不等于「一个站位」：断香 18 段中有 11 段都在山神庙中央，
  // 按段落直接建资产就会得到 11 张同名站位图，看着像重复资产。
  // 站位应按剧情节拍切分：同一场面里连续、人物与位置没有实质变化的段落合成一个站位；
  // 换场地、换人、大幅位移才另起。判断交给模型按剧情内容做，不按场景名写死规则；
  // 模型失败才回退成「一段一站位」，保证不丢剧情。
  const STATION_BEAT_SYSTEM = [
    '你是影视分镜的场面调度师。任务：判断剧本相邻段落里哪些属于同一个「站位」（同一个固定机位的场面调度），并给每个站位起一个剧情标题。',
    '严格只输出一个 JSON 对象，不要 Markdown、不要解释、不要多余文字。',
    'JSON 结构：{"站位":[{"段落":[7,8,9],"场景":"山神庙中央","标题":"阿禾跪求神像"}]}',
    '判断标准（按剧情内容判断，不要按场景名机械合并）：',
    '1. 同一场地内、人物站位与朝向基本不变、只是动作延续或台词推进的相邻段落 → 合成为一个站位。',
    '2. 出现以下任一情况必须另起站位：换场地；主要人物进出场改变了画面构成；人物从画面一侧移到另一侧或远近明显变化；打斗、攀爬、坍塌等造成大幅位移的转折。',
    '3. 段落号只能取自输入清单，「1..N」每个段落号恰好出现一次，不得遗漏、不得重复、不得编造。',
    '4. 一个站位内只能有一个场景名，且必须沿用输入给出的场景名，不得改写。',
    '5. 标题 4~10 个汉字，概括该站位正在发生的剧情动作（如「陆沉验药遇阿禾」「众人围神像」），必须来自该段剧情，不得编造剧本里没有的人或事；不要写成场景名。',
  ].join('\n');

  function normalizeStationBeats(raw, scenes) {
    const n = scenes.length;
    const used = new Set();
    const beats = [];
    for (const item of (Array.isArray(raw) ? raw : [])) {
      if (!item) continue;
      const nums = (Array.isArray(item['段落']) ? item['段落'] : [])
        .map((x) => Number(x))
        .filter((x) => Number.isInteger(x) && x >= 1 && x <= n && !used.has(x));
      if (!nums.length) continue;
      // 场景以剧本为准：模型给的场景名只作参考，一个站位跨了场地就按剧本再切开。
      const byScene = new Map();
      for (const k of nums) {
        const place = String(scenes[k - 1].heading || '').trim();
        if (!byScene.has(place)) byScene.set(place, []);
        byScene.get(place).push(k);
      }
      const title = String(item['标题'] || '')
        .replace(/[\s"'“”‘’《》【】（）()、，。！!？?：:；;·]+/g, '').slice(0, 12);
      const groups = [...byScene.entries()].sort((a, b) => a[1][0] - b[1][0]);
      groups.forEach(([place, list], gi) => {
        list.sort((a, b) => a - b);
        list.forEach((k) => used.add(k));
        beats.push({ segs: list, heading: place, title: gi === 0 ? title : '' });
      });
    }
    // 模型漏掉的段落：各自单独成站位，绝不丢剧情。
    for (let k = 1; k <= n; k++) {
      if (!used.has(k)) beats.push({ segs: [k], heading: String(scenes[k - 1].heading || '').trim(), title: '' });
    }
    beats.sort((a, b) => a.segs[0] - b.segs[0]);
    // 一个站位最多 4 段：一张静态站位图塞不下更多动作，超出的按顺序切开。
    const capped = [];
    for (const b of beats) {
      for (let i = 0; i < b.segs.length; i += 4) {
        capped.push({ segs: b.segs.slice(i, i + 4), heading: b.heading, title: i === 0 ? b.title : '' });
      }
    }
    return capped;
  }

  async function planStationBeats(db, log, scenes) {
    if (!scenes || scenes.length <= 1) return null;
    const lines = scenes.map((sc, i) => {
      const chars = (sc.ref_characters || sc.speakers || []).join('、') || '无';
      const narr = String((sc.narrative || []).join(' ')).replace(/\s+/g, ' ').slice(0, 220);
      return (i + 1) + '. 第' + sc.episode + '集｜场景：' + sc.heading + '｜人物：' + chars + '｜叙述：' + narr;
    });
    const prompt = [
      '剧本段落清单（共 ' + scenes.length + ' 段，按剧情顺序）：',
      lines.join('\n'),
      '',
      '请按剧情内容把这些段落归并成若干「站位」，并给每个站位起一个剧情标题。',
    ].join('\n');
    let parsed = null;
    for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
      try {
        const out = await aiClient.generateText(db, log, 'text', prompt, STATION_BEAT_SYSTEM, {
          model: 'claude-opus-4-8', max_tokens: 4096, temperature: 0.1, silence_timeout_ms: 120000,
        });
        const fences = String.fromCharCode(96).repeat(3);
        const cleaned = String(out || '').split(fences + 'json').join('').split(fences).join('').trim();
        let obj = null;
        try { obj = JSON.parse(cleaned); } catch (_) {
          const m = cleaned.match(/\{[\s\S]*\}/);
          if (m) { try { obj = JSON.parse(m[0]); } catch (_) {} }
        }
        if (obj && Array.isArray(obj['站位']) && obj['站位'].length) parsed = obj;
      } catch (e) {
        log.warnw?.('站位节拍归并调用失败', { error: e.message });
      }
    }
    if (!parsed) return null;
    const beats = normalizeStationBeats(parsed['站位'], scenes);
    // 归并不动（段数没减）说明模型没找到可合并的情节，等价于失败，交给上层回退。
    if (!beats.length || beats.length >= scenes.length) return null;
    return beats;
  }

  // ===== 梦漫式 6 段式站位规划 =====
  // 全局共享：机位/尺度/参考图/限制；按场景：轴线/光线；按站位：画面。
  // 一次 LLM 调用产出整部剧规范，再拼到每个确定性站位上——避免每个站位单独调模型导致数量/质量漂移。
  const STATION_PLAN_SYSTEM = [
    '你是影视分镜的站位规划师。任务：为给定剧本的每个站位设计「一个静态画面」的精确空间布局。',
    '严格只输出一个 JSON 对象，不要 Markdown、不要解释、不要多余文字。',
    'JSON 结构：',
    '{',
    '  "机位": "全项目统一：固定机位全景，成人平视高度约1.5米，一律平视不俯不仰，地平线在画面中线附近；中广角，无鱼眼畸变、无长焦压缩、无景深虚化；人物全身入画、双脚踩实地面、不得悬浮、不得被边缘裁切；构图稳定平衡，无运动模糊、无光斑、无特效滤镜。",',
    '  "尺度": "全项目统一：列出剧中特殊体量物件（神像/巨掌/横梁等）与随身道具（刀/牌/盏等）的固定尺度，并声明所有固定陈设与各人物比例在全部站位间一致、不得变化。",',
    '  "参考图": "人物长相与服装严格照对应参考图，不得重新设计。",',
    '  "限制": "严禁画面中出现水印、字幕、UI 与标注线。",',
    '  "场景规范": [ {"场景": "场景名", "轴线": "摄影机固定在场景的哪个方位；门/窗/神龛/供桌等固定元素恒在画面哪一侧；主要人物左右位置恒定；绝对不得镜像翻转", "光线": "时段、主光源方向与色温、明暗对比"} ],',
    '  "站位画面": [ "每个站位一段：谁在画面左/中/右、前/中/后景，朝向、相互距离（约N步）、关键道具与场景元素的位置关系。150~250字。" ]',
    '}',
    '硬要求：',
    '- 站位画面数组顺序、数量必须与输入站位清单完全一致，一项对一个站位。',
    '- 画面只写「一个静态画面」，不是分镜序列、不是四宫格/多画面拼接；只描述位置与状态，不写抽象氛围词。',
    '- 人物名只能用输入清单里给出的名字，不得改写、不得新增剧本没有的人物；出场人物全部写进画面。',
    '- 场景规范覆盖输入的所有场景名；同一场景在所有站位里的轴线与光线必须一致。',
    '- 站位画面开头不要写「画面：」等标签，直接写内容。',
  ].join('\n');

  async function planStationSixSections(db, log, projectId, source, scenes) {
    const global = {
      机位: '固定机位全景，成人平视高度约1.5米，一律平视、不俯不仰，地平线保持在画面中线附近；中广角，无鱼眼畸变、无长焦压缩、无景深虚化。人物全身入画，双脚踩实地面，不得悬浮，不得被画面边缘裁切。构图稳定平衡，无运动模糊、无镜头光斑、无特效滤镜。',
      尺度: '人物与随身道具、固定陈设在所有相关站位图中比例必须一致，各站位图之间不得变化。',
      参考图: '人物长相与服装严格照对应参考图，不得重新设计。',
      限制: '严禁画面中出现水印、字幕、UI 与标注线。',
    };
    const lines = scenes.map((sc, i) => {
      const chars = (sc.ref_characters || []).join('、') || '无';
      const props = (sc.ref_props || []).join('、') || '无';
      const narr = (Array.isArray(sc.narrative) ? sc.narrative.join(' ') : String(sc.narrative || ''))
        .replace(/\s+/g, ' ').slice(0, 400);
      const segTip = Array.isArray(sc.segs) && sc.segs.length > 1 ? '｜覆盖剧本段：' + sc.segs.join(',') : '';
      return (i + 1) + '. 第' + sc.episode + '集-站位' + (i + 1) + '｜场景：' + sc.heading
        + '｜出场人物：' + chars + '｜道具：' + props + segTip + '｜画面叙述：' + narr;
    });
    const sceneNames = [...new Set(scenes.map(sc => sc.heading))];
    const prompt = [
      '剧本站位清单（共 ' + scenes.length + ' 个站位）：',
      lines.join('\n'),
      '',
      '本项目场景列表：' + sceneNames.join('、'),
      '',
      '请为这 ' + scenes.length + ' 个站位输出 6 段式规范 JSON。',
    ].join('\n');
    let parsed = null;
    let lastErr = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = await aiClient.generateText(db, log, 'text', prompt, STATION_PLAN_SYSTEM, {
          model: 'claude-opus-4-8', max_tokens: 8192, temperature: 0.2, silence_timeout_ms: 180000,
        });
        const fences = String.fromCharCode(96).repeat(3);
        const cleaned = String(out || '').split(fences + 'json').join('').split(fences).join('').trim();
        let obj = null;
        try { obj = JSON.parse(cleaned); } catch (_) {
          const m = cleaned.match(/\{[\s\S]*\}/);
          if (m) { try { obj = JSON.parse(m[0]); } catch (_) {} }
        }
        if (obj && Array.isArray(obj['站位画面']) && obj['站位画面'].length) { parsed = obj; break; }
        lastErr = '站位规划未返回可解析 JSON';
      } catch (e) {
        lastErr = e.message || '站位规划模型调用失败';
      }
    }
    if (!parsed) {
      log.warnw?.('站位6段式规划失败，回退短描述', { error: lastErr, station_count: scenes.length });
      return null;
    }
    const sceneSpecs = {};
    for (const sp of (parsed['场景规范'] || [])) {
      if (sp && sp['场景']) sceneSpecs[String(sp['场景']).trim()] = sp;
    }
    return { global: Object.assign({}, global, {
      机位: String(parsed['机位'] || global.机位),
      尺度: String(parsed['尺度'] || global.尺度),
      参考图: String(parsed['参考图'] || global.参考图),
      限制: String(parsed['限制'] || global.限制),
    }), sceneSpecs, pictures: parsed['站位画面'] };
  }

  function composeStationDescription(scene, plan, index) {
    if (!plan) return null;
    let picture = String(plan.pictures[index] || '').trim();
    if (!picture) picture = String((scene && scene.narrative && scene.narrative.join(' ')) || '').trim();
    if (!picture) return null;
    const spec = (scene && plan.sceneSpecs[scene.heading]) || {};
    const axis = String(spec['轴线'] || '').trim();
    const light = String(spec['光线'] || '').trim();
    const g = plan.global;
    return [
      '画面：' + picture,
      '机位：' + g.机位,
      '轴线：' + (axis || '摄影机固定，场景各元素位置在全部站位中保持一致，绝对不得镜像翻转。'),
      '光线：' + (light || '光线遵循场景自然环境，全部站位保持一致。'),
      '尺度：' + g.尺度,
      '参考图：' + g.参考图,
      '限制：' + g.限制,
    ].join('\n');
  }

  // 分镜块 → 站位资产：转分镜时已规划 station_num / 机位 / 轴线 / 人物走位，
  // 这里直接按分镜块生成站位（一块一张），保证与分镜页、视频画布的「第X集-站位N」一一对应。
  // 不再从剧本段落另起一套编号，避免站位数量和顺序与分镜对不上。
  function buildStationAssetsFromStoryboard(S, projectId, projectAssets, prefix) {
    let doc = null;
    try { doc = S.getStoryboard(projectId); } catch (_) { return []; }
    const episodes = (doc && doc.episodes) || {};
    const keys = Object.keys(episodes)
      .map((k) => ({ k, n: episodeNumberAny(k) }))
      .filter((x) => Number.isFinite(x.n))
      .sort((a, b) => a.n - b.n);
    const pick = (type, name) => {
      const key = normName(name);
      if (!key) return null;
      const exact = projectAssets.find((a) => a.type === type && normName(a.name) === key);
      if (exact) return exact;
      return projectAssets.find((a) => a.type === type && (normName(a.name).includes(key) || key.includes(normName(a.name)))) || null;
    };
    const out = [];
    for (const { k, n: ep } of keys) {
      const blocks = Array.isArray(episodes[k]) ? episodes[k] : [];
      const used = new Set();
      let cursor = 1;
      blocks.forEach((b, bi) => {
        if (!b || typeof b !== 'object') return;
        const shots = Array.isArray(b.shots) ? b.shots : [];
        if (!shots.length) return;
        let no = Number(b.station_num);
        if (!Number.isFinite(no) || no <= 0 || used.has(no)) {
          while (used.has(cursor)) cursor += 1;
          no = cursor;
        }
        used.add(no);
        const sceneName = String(b.scene_name || '').trim();
        const namesOf = (arr) => (Array.isArray(arr) ? arr : [])
          .map((x) => (typeof x === 'string' ? x : (x && x.name) || '')).map((x) => String(x || '').trim()).filter(Boolean);
        // 站位图只认分镜「首镜画面描述的第一句」（2026-12-16 用户口径）：
        // 出场人物/场景/道具与画面正文都以这一句为准，后面几句才出现的角色和道具不再带进站位。
        const first = shots[0] || {};
        const openingText = firstSentenceOf(String(first.action || first.description || first.prompt || b.prompt || ''));
        const openingKey = normName(openingText);
        const inOpening = (name) => {
          const k = normName(name);
          return k.length >= 2 && openingKey.includes(k);
        };
        const declaredChars = [...new Set(namesOf(b.characters).map((n) => (pick('人物', n) || {}).name || n))];
        const declaredProps = [...new Set(namesOf(b.props).map((n) => (pick('道具', n) || {}).name || n))];
        const assetNamesOf = (type) => projectAssets
          .filter((a) => a && a.type === type && a.name)
          .map((a) => String(a.name).trim());
        // 人物：以「首句点到名字的人」为准（分镜块名单 + 项目资产名都作为候选），
        // 首句没点名的分镜块名单才整份兜底，避免站位一张人物参考图都没有。
        const charPool = [...new Set([...declaredChars, ...assetNamesOf('人物')])];
        let refChars = [...new Set(charPool.filter(inOpening).map((n) => (pick('人物', n) || {}).name || n))];
        if (!refChars.length) refChars = declaredChars;
        // 道具：同样只看首句，首句没出现的道具不进站位图。
        const propPool = [...new Set([...declaredProps, ...assetNamesOf('道具')])];
        const refProps = [...new Set(propPool.filter(inOpening).map((n) => (pick('道具', n) || {}).name || n))];
        // 场景：首句点了具体空间就用它，否则用分镜块的场景。
        const openingScene = projectAssets
          .filter((a) => a && a.type === '场景' && a.name && inOpening(a.name))
          .sort((x, y) => String(y.name).length - String(x.name).length)[0];
        const sceneAsset = pick('场景', openingScene ? openingScene.name : '') || pick('场景', sceneName);
        const plan = b.station_plan && typeof b.station_plan === 'object' ? b.station_plan : {};
        // 分镜的 station_plan 常把「门外/画外」的角色也写进人物走位（A3林清浅在房门外），
        // 而这些角色不在本块 characters 里、也没有参考图。原样进生图提示词，模型会凭空
        // 多画一个人并穿错衣服（站位图与分镜对不上）。这里按出场名单剔除这类走位分句。
        const castKeys = new Set(refChars.map(normName));
        const otherCharNames = projectAssets
          .filter((a) => a && a.type === '人物' && a.name && !castKeys.has(normName(a.name)))
          .map((a) => String(a.name).trim());
        const stripOffCast = (text) => {
          const src = String(text || '');
          if (!src || !otherCharNames.length) return src;
          return src.split(/[；;]/).map((seg) => {
            const hitOther = otherCharNames.some((n) => seg.includes(n));
            const hitCast = refChars.some((n) => seg.includes(n));
            return hitOther && !hitCast ? '' : seg.trim();
          }).filter(Boolean).join('；');
        };
        const blockingText = stripOffCast(String(plan.blocking || '').trim());
        // 旧分镜没有 station_plan 时，用首镜的机位/景别补一份，站位图至少不会丢机位信息。
        const camFallback = [first.camera_angle, first.camera_movement, first.shot_type].filter(Boolean).join('，');
        const planLines = [
          String(plan.camera_position || '').trim() ? `机位：${String(plan.camera_position).trim()}`
            : (camFallback ? `机位：${camFallback}` : ''),
          String(plan.axis || '').trim() ? `轴线：${String(plan.axis).trim()}` : '',
          blockingText ? `人物走位：${blockingText}`
            : (refChars.length ? `人物走位：出场人物 ${refChars.join('、')}，位置与朝向按分镜画面执行` : ''),
        ].filter(Boolean);
        const stationPlan = planLines.join('\n');
        // 画面正文只取首句，不再「首句太短就并入第二句」（那是站位图画面跑偏的主因）。
        const picture = openingText.slice(0, 200);
        const id = prefix + crypto.createHash('sha1')
          .update([projectId, 'block', ep, no, sceneName].join('|')).digest('hex').slice(0, 12);
        const signature = crypto.createHash('sha1')
          .update([projectId, ep, no, sceneName, refChars.join('|')].join('|')).digest('hex').slice(0, 16);
        const asset = {
          id, type: '人物站位',
          name: `第${ep}集-站位${no}`,
          display_name: `第${ep}集 站位${no}`,
          description: `${sceneName || '场景'}。出场人物：${refChars.join('、') || '无'}。${stationPlan ? `站位：${stationPlan}。` : ''}画面：${picture}`,
          image_prompt: `${sceneName || ''}。出场人物：${refChars.join('、') || '无'}。${stationPlan ? `站位：${stationPlan}。` : ''}画面：${picture}`,
          station_plan: stationPlan,
          episodes: [`第${ep}集`],
          status: 'idle',
          ref_scene_name: sceneAsset ? sceneAsset.name : sceneName,
          ref_scene_names: sceneAsset ? [sceneAsset.name] : (sceneName ? [sceneName] : []),
          ref_characters: refChars,
          ref_props: refProps,
          station_signature: signature,
          expected_subject_count: refChars.length,
          sort_order: Number(ep) * 100000 + no,
          scene_order: no,
          scene_name: sceneName || '全剧',
          source_heading: sceneName,
          source_scene_nos: [bi + 1],
          source_block_index: bi + 1,
          source_shot_ids: shots.map((s) => s && s.id).filter(Boolean),
        };
        const old = S.getExtractedAsset(id);
        if (old && old.image_url) {
          asset.image_url = old.image_url;
          asset.status = old.status || 'done';
          for (const key of ['task_id', 'task_phase', 'task_message', 'task_error', 'remote_image_url']) {
            if (old[key] !== undefined) asset[key] = old[key];
          }
        }
        out.push(asset);
      });
    }
    // 每个场景内的站位序号/总数（前端按场景分组展示站位 x/y）
    const totals = {};
    out.forEach((a) => { totals[a.scene_name] = (totals[a.scene_name] || 0) + 1; });
    const seen = {};
    out.forEach((a) => {
      seen[a.scene_name] = (seen[a.scene_name] || 0) + 1;
      a.in_scene_index = seen[a.scene_name];
      a.scene_station_total = totals[a.scene_name];
    });
    return out;
  }

  // 站位图自动生成：转分镜保存 / 识别站位后立即出图。
  // 只补「还没有图」的站位；提示词与参考图都走 buildStationManifest + submitImageGeneration，
  // 即人物/场景资产图作为参考（图生图），参考不齐就跳过并写明原因，绝不退化成纯文生图。
  const stationAutoState = new Map();
  async function autoGenerateStationImages(projectId) {
    const stations = S.listExtractedAssets(projectId)
      .filter((a) => a && a.type === '人物站位' && !a.obsolete);
    let submitted = 0, skipped = 0, failed = 0;
    for (const a of stations) {
      if (a.image_url) continue;
      if (a.status === 'generating' || a.status === 'waiting_base') { skipped++; continue; }
      let manifest = null;
      try { manifest = buildStationManifest(a); } catch (_) {}
      const refUrls = ((manifest && manifest.ref_urls) || []).filter(Boolean).slice(0, STATION_MAX_REFERENCE_IMAGES);
      if (!manifest || manifest.blocked_by_assets || !refUrls.length) {
        skipped++;
        try {
          S.patchExtractedAsset(a.id, {
            task_phase: '等待参考图',
            task_message: (manifest && manifest.blocking_reason) || '站位图需要人物和场景资产图作为参考，未自动生成',
            task_error: '',
          });
        } catch (_) {}
        continue;
      }
      const body = {
        id: a.id, asset_type: '人物站位', asset_name: a.name,
        ref_urls: refUrls, auto_station: true,
      };
      const job = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'processing', request: body });
      try {
        await submitImageGeneration(body, projectId, job);
        submitted++;
      } catch (e) {
        failed++;
        try {
          S.updateJob(job.id, { status: 'failed', error: e.message });
          S.patchExtractedAsset(a.id, { status: 'failed', task_error: e.message });
        } catch (_) {}
      }
    }
    return { submitted, skipped, failed, total: stations.length };
  }
  function scheduleStationAutoImages(projectId, accountId) {
    if (!projectId) return;
    const prev = stationAutoState.get(projectId);
    if (prev && prev.timer) clearTimeout(prev.timer);
    const state = { timer: null, running: false };
    // 转分镜按集连续保存，4 秒防抖：等这一批分镜存完再统一建站位、出图。
    state.timer = setTimeout(() => {
      const run = async () => {
        if (state.running) return;
        state.running = true;
        try {
          const script = S.getScript(projectId);
          await buildStationAssets(S, projectId, String(script.content || ''));
          const result = await autoGenerateStationImages(projectId);
          log.info?.('站位图自动生成', { project_id: projectId, ...result });
        } catch (e) {
          log.warnw?.('站位图自动生成失败', { project_id: projectId, error: e.message });
        } finally {
          state.running = false;
        }
      };
      if (accountId) void requestContext.runWithUser({ account_id: accountId }, run); else void run();
    }, 4000);
    stationAutoState.set(projectId, state);
  }

  async function buildStationAssets(S, projectId, source) {    const projectAssets = S.listExtractedAssets(projectId).filter((a) => !a.obsolete && !a.sheet_index);
    const prefix = 'asset_station_' + crypto.createHash('sha1').update(String(projectId)).digest('hex').slice(0, 10) + '_';
    // 优先按分镜块生成站位：转分镜已规划站位，站位图必须紧跟分镜，不能再从剧本段落另编号。
    const boardAssets = buildStationAssetsFromStoryboard(S, projectId, projectAssets, prefix);
    if (boardAssets.length) {
      const keepIds = new Set(boardAssets.map((a) => a.id));
      for (const old of S.listExtractedAssets(projectId)) {
        if (old.type === '人物站位' && !keepIds.has(old.id)) S.deleteExtractedAsset(old.id);
      }
      const assets = boardAssets.map((a) => S.upsertExtractedAsset(projectId, a));
      return {
        assets,
        scene_count: new Set(boardAssets.map((a) => a.ref_scene_name).filter(Boolean)).size,
        beat_count: boardAssets.length,
        skipped_empty: 0,
        source: 'storyboard',
      };
    }
    const scenes = parseScriptStations(source);
    if (!scenes.length) throw new Error('剧本里没有找到场景标记（【场景N：...】），无法识别站位');
    // 按剧情节拍归并（2026-12-08 第六轮）：不再一段一站位。
    // 断香剧本 18 个【场景N】段里有 11 段都在山神庙中央，按段落建资产就是 11 张重名站位图；
    // 先让模型按剧情判断哪些相邻段落属于同一场调度（换场地/换人/大幅位移才另起），模型失败才回退。
    let beats = null;
    try {
      beats = await planStationBeats(db, log, scenes);
    } catch (e) {
      log.warnw?.('站位节拍归并异常，回退一段一站位', { error: e.message });
    }
    const beatList = beats && beats.length
      ? beats
      : scenes.map((sc, i) => ({ segs: [i + 1], heading: sc.heading, title: '' }));
    const beatScenes = beatList.map((b) => {
      const segScenes = b.segs.map((k) => scenes[k - 1]).filter(Boolean);
      const first = segScenes[0] || scenes[0];
      return {
        episode: first.episode,
        sceneNo: first.sceneNo,
        heading: b.heading || first.heading,
        narrative: [...new Set(segScenes.flatMap((s) => s.narrative || []))],
        speakers: [...new Set(segScenes.flatMap((s) => s.speakers || []))],
        segs: b.segs,
        beatTitle: b.title || '',
      };
    });
    // 站位命名与排序（2026-12-08 第五轮）：排序必须按剧本秩序的数字大小，不能被前端按字符串排成 1,10,11,…,2。
    // 第六轮改：标题用集内顺序号（第1集 站位3），场景名只作副标签/分组头，避免同场景连出重名卡片。
    const stationSceneSeq = [];
    {
      const orderOf = new Map();
      const within = new Map();
      for (const sc of beatScenes) {
        const k = assetNameKey(sc.heading || '');
        if (!orderOf.has(k)) orderOf.set(k, orderOf.size + 1);
        const n = (within.get(k) || 0) + 1;
        within.set(k, n);
        stationSceneSeq.push({ order: orderOf.get(k), inScene: n, sceneKey: k });
      }
      const totalOf = new Map();
      for (const sq of stationSceneSeq) totalOf.set(sq.sceneKey, (totalOf.get(sq.sceneKey) || 0) + 1);
      for (const sq of stationSceneSeq) sq.sceneTotal = totalOf.get(sq.sceneKey) || 1;
    }
    const epCounter = new Map();
    const stationAssets = beatScenes.map((scene, sceneIndex) => {
      const narrativeText = scene.narrative.join(' ');
      const hay = normName(narrativeText);
      const lower = narrativeText.toLowerCase();
      const matched = { 人物: [], 场景: [], 道具: [] };
      const sceneScores = [];
      const speakers = new Set((scene.speakers || []).map(normName).filter(Boolean));
      const sceneAssetCount = projectAssets.filter((a) => a.type === '场景').length;
      const textHit = (name) => hay.includes(name) || lower.includes(String(name).toLowerCase());
      const nameHits = [];
      for (const a of projectAssets) {
        if (['人物', '场景', '道具'].indexOf(a.type) < 0) continue;
        const n = normName(a.name);
        if (!n) continue;
        if (a.type === '场景') {
          const score = Math.max(sceneNameScore(scene.heading, a.name), sceneNameScore(hay, a.name) * 0.9);
          sceneScores.push({ name: a.name, score });
          continue;
        }
        // 人物：对白说话人精确命中，或名称（≥2 字）出现在 ▲ 叙述里；道具只看叙述文本。
        const hit = (a.type === '人物' && speakers.has(n)) || (n.length >= 2 && textHit(n));
        if (hit) nameHits.push({ type: a.type, name: a.name, norm: n });
      }
      // 长名优先：短名如果只是某个已命中长名的子串（“玄真” vs “玄真子”），不再重复带入。
      nameHits.sort((x, y) => y.norm.length - x.norm.length);
      for (const hit of nameHits) {
        if (matched[hit.type].indexOf(hit.name) >= 0) continue;
        const covered = nameHits.some((other) => other !== hit && other.norm.length > hit.norm.length
          && other.norm.indexOf(hit.norm) >= 0);
        if (covered) continue;
        matched[hit.type].push(hit.name);
      }
      // 字幕/转场提示不是人物，不能作为站位参考图（片名浮现/黑场/淡入淡出等）。
      const FAKE_CHAR_RE = /^(片名|标题|字幕|黑场|淡入|淡出|画面渐|全片终|剧终|完|待续|闪回|回忆|镜头|特写|转场)[\s\S]*$/;
      matched.人物 = matched.人物.filter((n) => !FAKE_CHAR_RE.test(String(n).trim()));
      // 道具不能与已命中人物同名或互为子串（避免把人物名当道具再带一张无关图）。
      matched.道具 = matched.道具.filter((name) => {
        const n = normName(name);
        return !matched.人物.some((p) => {
          const pn = normName(p);
          return pn === n || pn.indexOf(n) >= 0 || n.indexOf(pn) >= 0;
        });
      });
      // 梦漫口径：站位白名单守卫要求 expected_subject_count ≥ 1（必须且只能出现
      // 列出的主体）。纯场景空镜不生成站位资产——否则提示词里只有全局尺度说明
      // 提到的人名，却没有人物参考图，生成出来也只是一张场景图。
      if (!matched.人物.length) return null;
      // 场景只保留最相关的一张：避免一个站位带入多个无关场景参考图。
      sceneScores.sort((x, y) => y.score - x.score);
      const bestScene = sceneScores[0];
      if (bestScene && (bestScene.score >= 0.5 || sceneAssetCount === 1)) matched.场景.push(bestScene.name);
      const id = prefix + crypto.createHash('sha1')
        .update([scene.episode, scene.segs[0], scene.heading].join('|')).digest('hex').slice(0, 12);
      const signature = crypto.createHash('sha1')
        .update([projectId, scene.episode, scene.segs.join(','), scene.heading, matched.人物.join('|')].join('|'))
        .digest('hex').slice(0, 16);
      const seq = stationSceneSeq[sceneIndex] || { order: sceneIndex + 1, inScene: 1, sceneTotal: 1 };
      const sceneLabel = String(scene.heading || '').trim() || '未命名场景';
      // 剧本没有可识别场景（整部剧只有集号）时用「全剧」，避免出现「第1集 第1集」
      const sceneLabelRaw = /^第[0-9一二两三四五六七八九十百零〇]+集$/.test(sceneLabel) ? '全剧' : sceneLabel;
      // 集内顺序号：站位主标题唯一（第1集 站位1…N），不再用场景名当标题。
      // 旧方案「山神庙中央-1 … -11」会让同一场景连出 11 张重名卡片，看着像重复资产。
      const epKey = String(scene.episode || 1);
      const seqInEp = (epCounter.get(epKey) || 0) + 1;
      epCounter.set(epKey, seqInEp);
      // name 是跨页面协议键（分镜页按「第X集-站位N」精确匹配站位资产），格式不变；
      // 场景名/节拍标题放 display_name 与 beat_title（2026-12-08 第六轮）。
      const name = `第${scene.episode}集-站位${seqInEp}`;
      const displayName = `第${scene.episode}集 站位${seqInEp}`;
      const picture = stationStillFrame(narrativeText, matched.人物);
      const asset = {
        id, type: '人物站位', name,
        description: `${scene.heading || '场景'}。出场人物：${matched.人物.join('、') || '无'}。画面：${picture}`,
        image_prompt: `第${scene.episode}集 ${scene.heading}，出场人物：${matched.人物.join('、') || '无'}。${picture}`,
        episodes: [`第${scene.episode}集`],
        status: 'idle',
        ref_scene_name: scene.heading,
        ref_scene_names: matched.场景,
        ref_characters: matched.人物,
        ref_props: matched.道具,
        station_signature: signature,
        expected_subject_count: matched.人物.length,
        // 排序与分组：sort_order = 集号*10万 + 该站位首段号（严格按剧本秩序）
        sort_order: Number(scene.episode || 1) * 100000 + (Number(scene.segs[0]) || 0),
        scene_order: seq.order,
        in_scene_index: seq.inScene,
        scene_station_total: seq.sceneTotal,
        scene_name: sceneLabelRaw,
        display_name: displayName,
        beat_title: scene.beatTitle || '',
        source_scene_nos: scene.segs,
        source_heading: scene.heading,
      };
      asset.__sceneIndex = sceneIndex;
      // 同名重提时保留已生成的图片与任务状态，不因重新识别而丢图。
      const old = S.getExtractedAsset(id);
      if (old && old.image_url) {
        asset.image_url = old.image_url;
        asset.status = old.status || 'done';
        for (const key of ['task_id', 'task_phase', 'task_message', 'task_error', 'remote_image_url']) {
          if (old[key] !== undefined) asset[key] = old[key];
        }
      }
      return asset;
    }).filter(Boolean);
    // 清掉旧站位（LLM 随机 id / 上一轮残留），保证数量 == 剩余有效剧情节拍数。
    for (const old of S.listExtractedAssets(projectId)) {
      if (old.type === '人物站位' && !stationAssets.some((n) => n.id === old.id)) {
        S.deleteExtractedAsset(old.id);
      }
    }
    // 梦漫式 6 段式：一次 LLM 规划全剧规范，再拼到每个站位。失败则回退短描述，不影响可用性。
    let plan = null;
    try {
      // 把已匹配出的人物/道具回填给 beatScenes，规划模型才知道每个节拍实际有谁在场。
      beatScenes.forEach((bs) => { bs.ref_characters = []; bs.ref_props = []; });
      for (const a of stationAssets) {
        const bs = beatScenes[a.__sceneIndex];
        if (bs) { bs.ref_characters = a.ref_characters; bs.ref_props = a.ref_props; }
      }
      plan = await planStationSixSections(db, log, projectId, source, beatScenes);
    } catch (e) {
      log.warnw?.('站位6段式规划异常，回退短描述', { error: e.message });
    }
    if (plan) {
      for (const a of stationAssets) {
        const desc = composeStationDescription(a.__sceneIndex !== undefined ? beatScenes[a.__sceneIndex] : null, plan, a.__sceneIndex);
        if (desc) {
          a.description = desc;
          a.image_prompt = desc;
        }
        delete a.__sceneIndex;
      }
    } else {
      for (const a of stationAssets) delete a.__sceneIndex;
    }
    const assets = stationAssets.map((a) => S.upsertExtractedAsset(projectId, a));
    return {
      assets, scene_count: scenes.length, beat_count: beatScenes.length,
      skipped_empty: beatScenes.length - stationAssets.length,
    };
  }

  // 从场景叙述里只挑「空间环境描写」，剔除人物动作/对白——否则场景生图会画出人物（2026-12-05 修复）。
  // 剧本里 ▲ 开头的画面描写行，有的是环境（灯笼/圆桌/门楼），有的是人物动作（谁站在哪、谁走出来），
  // 场景资产只需要前者。用「含环境名词且不含人物动作词」双条件筛选，都没有时用标题+通用空镜描述兜底。
  function sceneEnvironmentPrompt(heading, narrative, projectId) {
    const ENV_WORDS = /院|廊|门|楼|桌|椅|窗|墙|瓦|砖|阶|柱|梁|庭|路|甬道|花轿|灯笼|烛|供桌|牌位|竹|树|花|池|井|床|柜|案|帘|地面|台阶|屋|房|室|堂|厅|厢|阁|亭|桥|巷|街/;
    // 含这些词说明这句话在写人物动作/情绪，不是环境本身
    const HUMAN_ACTION = /(站|走|来|去|进|出|抬|停|望|看|说|问|答|喊|笑|哭|攥|握|指|跪|磕|躲|迎|护|转|伸|收|垂|僵|颤|换|坐|躺|敷|聊|端|泼|踹|捂|扯|探|抖|哼|骂|喝|围坐|下楼|上楼|吃饭|背后|身侧|面前|眼神|脸色|嘴唇|手指|手背|衣袖|胸口|肩背|手|众人|仆妇|姑娘|人影|身影|视线|低头|归来|一支|只簪|穿着|衣裙|衣袍)/;
    const lines = (Array.isArray(narrative) ? narrative : String(narrative || '').split(/[；\n]/))
      .map((s) => String(s || '').replace(/^[\s▲●·\-]+/, '').trim())
      .filter(Boolean);
    const envLines = lines.filter((s) => ENV_WORDS.test(s) && !HUMAN_ACTION.test(s)).slice(0, 6);
    const body = envLines.length ? envLines.join('；') : `${heading}的空间环境`;
    // 场景时代正向描述（2026-12-08 第二轮）：去掉写死的"中式古装剧场景"，按项目时代给出正向场景基调。
    // 现代项目写"现代都市场景"，古装项目写"中式古装场景"，判不出时不写时代词（不误伤）。
    // 不用"严禁古装"这类反向词——反向词在部分模型上反而激活古装概念。
    const sceneEra = detectStoryEra(projectId, `${heading} ${body}`);
    if (sceneEra !== 'unknown') saveStoryEra(projectId, sceneEra);
    const eraWord = sceneEra === 'modern' ? '现代都市场景'
      : sceneEra === 'ancient' ? '中式古装场景' : '';
    return `${body}${eraWord ? '，' + eraWord : ''}，写实电影感，纯空镜环境画面，画面内不出现任何人物、人影、人物剪影或手部特写`;
  }

  // 确定性场景资产：场景名是剧本【场景N：标题】写死的，不该交给 LLM 随机提取
  // （2026-12-05 修复：同一剧本有时模型返回5场景、有时只返回人物，导致「场地」时有时无）。
  // 按场景标题去重生成，description/image_prompt 优先复用 LLM 提取的同类场景，取不到再用场景叙述兜底。
  // ── 场景资产准入（2026-12-08 第三轮）────────────────────────────────────
  // 剧本分镜标题形如「### 8. 神像右臂·连续动作」，前半段是地点，但也常写成
  // 道具局部（神像右臂/胸膛/双掌）、状态（香灰侵蚀）、动作（山神像反击）、
  // 零件（倾斜横梁/壁画）。这些不是"能容纳人物与事件的空间"，建成场景会产生
  // 一张"一尊神像胳膊"的空镜，完全不可用。这里只放行空间地名。
  const SCENE_PLACE_HINT = /(庙|寺|观|殿|堂|厅|室|房|屋|院|廊|门|楼|阁|亭|塔|桥|街|巷|路|道|场|台|园|林|山|河|湖|江|谷|洞|崖|坡|田|野|村|镇|城|府|衙|宅|宫|馆|店|铺|厂|校|学|医|站|码头|车厢|车|船舱|飞机|电梯|楼梯|走廊|过道|大厅|客厅|卧室|卧|厨房|洗手间|卫生间|浴室|阳台|天台|地下|密室|牢|仓|库|营地|棚|井|战场|刑场|祭坛|龛|墙|顶|层|角|间|处|区|厢|玄关|池|径|缝|港|埠|峰|岭|谷|内|外|墅|寓|所|庭|墓)/;
  const SCENE_NOT_PLACE = /(胸腔|胸膛|胸口|腹腔|下盘|双掌|手掌|双手|指尖|手指|手臂|右臂|左臂|肩膀|肩头|腰间|膝盖|双腿|背影|脸部|面部|额头|眼神|嘴部|尸体|残肢|反击|攻击|拥抱|亲吻|动作|特写|近景|远景|中景|全景|俯拍|仰拍|跟拍|摇镜|推镜|拉镜|变焦|慢镜|定格|闪回|回忆|梦境|转场|空镜|字幕|画外|侵蚀|崩塌|熄灭|碎裂|断裂|折断|燃烧|点燃|烟尘|香灰|残骸|废墟|横梁|瓦片|砖块|石阶|供桌|香炉|牌位|画像|壁画|残刀|断剑|衣角|袖口)/;
  function isScenePlaceName(name) {
    const t = String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
    if (!t) return false;
    if (SCENE_NOT_PLACE.test(t)) return false;
    // 纯拉丁文场景名（海外剧本的 CEMETERY / GRAY RESIDENCE / ASTER CONFERENCE ROOM）：
    // 中文场景名词白名单天然覆盖不到，直接按「是地点」放行，否则整部英文剧本 0 场景。
    if (/^[A-Za-z][A-Za-z0-9 '’&.\-]{1,40}$/.test(t)) return true;
    return SCENE_PLACE_HINT.test(t);
  }
  // 非法标题归到所属空间：先在该标题的所有分段里找第一个合法地点
  // （「山洪壁画前·山神庙内」→ 山神庙），找不到就用上一处合法地点。
  function resolveScenePlace(rawHeading, lastPlace, sectionHeading) {
    const parts = String(rawHeading || '').split(/[·•\|｜]/).map((x) => x.trim()).filter(Boolean);
    for (const p of parts) {
      let clean = p.replace(/[（(][^）)]*[）)]/g, '').trim();
      // 「山神庙内」这种带方位词的写成「山神庙」；「门外/檐下/中央」保留（是有意义的位置）
      if (clean.length > 3 && clean.endsWith('内')) clean = clean.slice(0, -1);
      if (isScenePlaceName(clean)) return { place: clean, degraded: false };
    }
    for (const fb of [lastPlace, sectionHeading]) {
      if (isScenePlaceName(fb)) return { place: String(fb).trim(), degraded: true };
    }
    return { place: '', degraded: true };
  }

  function normalizeSceneHeading(heading, keepTime = false) {
    let n = String(heading || '').replace(/[（(][^）)]*[）)]/g, '').trim();
    // 「山神庙中央/广场中央」是同一地点的方位描述，不是新地点；去掉尾部方位词再合并。
    n = n.replace(/(?:中央|中心|内部|深处)$/, '').trim();
    const parts = n.split(/[\s·•,，]+/).filter(Boolean);
    // 时间/内外景是修饰词，不是场景名的一部分（补全「内景/外景/晨/昏」）。
    const stop = new Set(['内', '外', '内外', '内景', '外景', '日', '夜', '晨', '昏', '日夜', '黎明', '黎明前', '清晨', '黄昏', '白天', '夜至黎明', '傍晚', '午后', '上午', '下午']);
    const meaningful = parts.filter((p) => !stop.has(p));
    // 场景资产需要保留"内/外 + 日/夜"来区分同一地点的不同时段；
    // 站位与合并键仍用纯地点名，避免把同一地点的站位拆散。
    const timeParts = keepTime ? [...new Set(parts.filter((p) => stop.has(p)))] : [];
    // 场景标题常把地点重复一遍（「萧倦书房·夜·内景·萧倦书房」），
    // 或写成「黑市巷尾·京城地下黑市巷尾」——互为子串时取较短的真实地点名。
    const uniq = [];
    for (const p of meaningful) if (!uniq.includes(p)) uniq.push(p);
    const out = [];
    for (const p of uniq) {
      const idx = out.findIndex((x) => x.includes(p) || p.includes(x));
      if (idx < 0) out.push(p);
      else if (p.length < out[idx].length) out[idx] = p;
    }
    return [out.join(' '), ...timeParts].filter(Boolean).join(' ') || uniq[0] || n;
  }
  function inferPropCandidates(text) {
    const out = [];
    // 物件词根（类别特征，不含具体物品名）：用来把「一/那把…」后面的候选捞出来，
    // 是否算道具由 propJudge 统一判定；现代题材的物件也走同一套词根。
    const suffix = /(刀|剑|鞘|牌|盏|炉|碗|杯|瓶|罐|盒|匣|符|绳|链|骨|烛|灯|镜|珠|玉|簪|帕|囊|袋|杖|枪|弓|箭|甲|盔|面具|书|信|纸|笔|墨|砚|钱|钥|匙|锁|鼎|壶|盘|碟|勺|扇|伞|箱|柜|幡|旗|碑|印|令|简|册|机|单|套|鞋|靴|袜|裙|袍|裤|衫|衣|被|枕|巾|包|垫|佩|丹|香|粉|药|位|台|叶|钉|斧|锤|筐|篮|笼|席|帘|帐|榻|案|几|架|桶|盆|缸|瓮|筏|缆|钩|钳|锯|锹|铲|鞭|棍|棒|镖|弩|矛|戟|盾|环|镯|坠)$/;
    const trim = (s) => s.replace(/^(漆黑|雪亮|暗红|暗黑|黑色|白色|红色|青色|旧的|旧|残|断|破|小|大|半|一|两|几|那|这|褪色|粗布|青铜|铁|木|石|陶|瓷|整块|整个|半块)/, '').trim();
    const add = (raw, snippet) => {
      let n = trim(String(raw || '').trim()).replace(/[，。；：、！？\s]/g, '');
      // 「端起一杯冰水」会被截成「杯冰水」这类量词粘连，去掉开头多出来的量词/容器字。
      if (n.length > 2 && /^[杯碗盘碟瓶罐包袋只双张块枚把条件]/.test(n)) n = n.slice(1);
      // 部件并入整体物件：沙发扶手 → 沙发；剥不出整体名的直接丢弃。
      const partHit = /(扶手|靠背|椅背|桌腿|椅腿|桌角|桌脚|椅脚|把手|拉手|轮子|灯罩|瓶盖)$/.exec(n);
      if (partHit) {
        const parent = n.slice(0, n.length - partHit[1].length);
        if (parent.length < 2) return;
        n = parent;
      }
      if (!n || n.length < 2 || n.length > 8) return;
      // 人体部位/环境现象/建筑结构统一由判定服务的类别规则拒绝，不在这里写死名称。
      if (propJudge.classifyCategory(n, '') === 'nonprop') return;
      if (!suffix.test(n)) return;
      if (out.some((x) => x.name === n)) return;
      out.push({ name: n, snippet: String(snippet || '').replace(/\s+/g, ' ').trim() });
    };
    const patterns = [
      /(?:腰悬|腰间挂着|系着|挂着|佩着)([\u4e00-\u9fa5]{1,6})/g,
      /(?:拿起|抓起|握着|握紧|捧着|端着|放下|递给|给|扔出|砸碎|砸断|刺入|插进|悬在|摆在|放在|摆着|放着|供着|抄起|举起|拎起|端起|拖着|拎着|推着)([\u4e00-\u9fa5]{1,6})/g,
      /(?:一小包|一包|一袋|一块|一枚|一把|一杯|一碗|一碟|一瓶|一罐|一条|一件|一双|一只|一张)([\u4e00-\u9fa5]{1,6})/g,
      /(?:端起|舀起|盛了?|倒了?|泼了?|敷着|披着|换上|换好|穿着|穿着一条|只穿)(?:一[条件双只杯碗])?([\u4e00-\u9fa5]{1,6})/g,
      /([\u4e00-\u9fa5]{1,6}(?:刀|剑|鞘|牌|盏|炉|碗|骨))(?=系着|挂|放|被|早已|已经|折断|断裂|碎裂)/g,
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(text)) !== null) {
        const start = Math.max(0, m.index - 30);
        add(m[1], text.slice(start, m.index + m[0].length + 50));
      }
    }
    // 祭祀/丹药类器具常以静态陈设出现（无动作句），按名词出现补提，避免整类为 0。
    for (const kw of ['香炉', '烛台', '丹药', '牌位', '玉佩']) {
      const idx = text.indexOf(kw);
      if (idx >= 0) add(kw, text.slice(Math.max(0, idx - 30), idx + kw.length + 50));
    }
    return out;
  }
  function buildDeterministicScenes(S, projectId, source, llmScenes) {
    const scenes = parseScriptStations(source);
    const llmList = Array.isArray(llmScenes) ? llmScenes : [];
    const out = [];
    // 同一场景名在全剧只保留一条资产，episodes 合并所有出现过它的集数（2026-12-08）。
    // 之前按每个【场景N】标记逐条生成，导致「KTV包厢 内 夜」这类高频场景出现十几张重复图。
    const groups = new Map();
    for (const sc of scenes) {
      // 地点以细标题为准，段落没写内外/时段时沿用同一场上一段的写法；
      // 旧实现整段用 **地点：** 覆盖，V3.3 剧本里不同房间/时段会被合并成同一个场景。
      const placeName = normalizeSceneHeading(sc.heading || sc.sectionPlace || '', false);
      const words = String(sc.location || sc.heading || '').split(/[\s·•,，]+/).map((x) => x.trim()).filter(Boolean);
      let inout = [...new Set(words.flatMap((w) => {
        if (/^(内|外|内外|内景|外景)$/.test(w)) return [w];
        // 「山神庙内 / 山神庙外」这类把内外景粘在地点后的写法，也要识别出内/外。
        const m = /^.{2,6}(内|外)$/.exec(w);
        return m ? [m[1]] : [];
      }))];
      if (!inout.length && sc.sectionPlace) {
        inout = [...new Set(String(sc.sectionPlace).split(/[\s·•,，]+/).filter((w) => /^(内|外|内外|内景|外景)$/.test(w)))];
      }
      const times = [...new Set(words.filter((w) => SCENE_TIME_PART.test(w) && !/^(内|外|内外|内景|外景)$/.test(w)))];
      const rawHeading = [placeName || sc.sectionPlace, ...inout, ...times].filter(Boolean).join(' ');
      const heading = normalizeSceneHeading(rawHeading, true);
      if (!heading || /^第\s*[0-9一二两三四五六七八九十百零〇]+\s*[集段节]/.test(heading)) continue;
      const key = assetNameKey(heading);
      let g = groups.get(key);
      if (!g) { g = { heading, episodes: new Set(), narrative: [], shotTitles: new Set(), firstEpisode: sc.episode, firstNo: sc.sceneNo }; groups.set(key, g); }
      if (sc.shotTitle) g.shotTitles.add(sc.shotTitle);
      g.episodes.add(`第${sc.episode}集`);
      if (Array.isArray(sc.narrative)) g.narrative.push(...sc.narrative.slice(0, 6));
    }
    const pending = [];
    const scenePlaceOf = (h) => String(h || '').split(/\s+/).filter(Boolean)
      .filter((w) => !/^(内|外|内外|内景|外景|日|夜|晨|昏|黎明前|黎明|清晨|黄昏|白天|夜晚|傍晚|午后|上午|下午)$/.test(w))
      .map((w) => w.replace(/(?:侧|旁|门口|门前|门外|檐下|内部|中央|中心|深处)$/g, ''))
      .join('');
    const sceneTimeOf = (h) => String(h || '').split(/\s+/).filter((w) => /^(内|外|内外|内景|外景|日|夜|晨|昏|黎明前|黎明|清晨|黄昏|白天|夜晚|傍晚|午后|上午|下午)$/.test(w)).sort().join('|');
    for (const g of groups.values()) {
      const heading = normalizeSceneHeading(g.heading, true);
      if (!heading) continue;
      // 「岩缝外 / 古道岩缝」「青云山门 / 青云宗山门」是同一地点的缩写，时段一致时合并。
      const alias = pending.find((p) => {
        if (p.heading === heading) return true;
        const pa = scenePlaceOf(p.heading), pb = scenePlaceOf(heading);
        if (!pa || !pb) return false;
        if (sceneTimeOf(p.heading) !== sceneTimeOf(heading)) return false;
        if (pa === pb) return true;
        if (pa.includes(pb) || pb.includes(pa)) return Math.abs(pa.length - pb.length) <= 2;
        // 短地名（餐厅/客厅、卧房/客房）只差一个字时最长公共子串也很短，
        // 旧的「公共子串 ≥ 较短名 -1」会把不同房间误并成一条（客厅被吞进餐厅）。
        if (Math.min(pa.length, pb.length) < 4) return false;
        return commonSubstrLen(pa, pb) >= Math.min(pa.length, pb.length) - 1;
      });
      if (alias) {
        for (const epTag of g.episodes) alias.g.episodes.add(epTag);
        for (const t of g.shotTitles) alias.g.shotTitles.add(t);
        alias.g.narrative.push(...g.narrative);
        if (scenePlaceOf(heading).length > scenePlaceOf(alias.heading).length) alias.heading = heading;
        continue;
      }
      pending.push({ g, heading });
    }
    // 双保险：解析阶段已归并过一次，这里再挡一遍历史数据里的非空间场景名；
    // 若一个都不剩（说明这部剧场景写法不在白名单），整体不过滤，避免出现 0 场景。
    const keptPending = pending.filter((x) => isScenePlaceName(x.heading));
    // 白名单只用于挡掉「神像右臂」这类非空间标题；若一个都不剩，说明这部剧的场景写法
    // 整体不在白名单里（海外剧本 / 地方性地名），此时不过滤，避免「剧本有场景、
    // 资产里 0 场景」这种最严重的提取不全。
    const finalPending = keptPending.length ? keptPending : pending;
    // ── 同一地点合并为「主版 + 时段/天气/状态衍生图」（2026-12-14 对标梦漫）──
    // 梦漫一个地点只有一张主版（山神庙），时段与破坏状态都是它的衍生图
    // （山神庙（夜晚）/（破损崩塌）/（香火熄灭））。旧实现把「X 内 日」「X 内 夜」
    // 当成两条互不相干的主版，既重复，出图时也各画一版，和梦漫对不上。
    const placeOfHeading = (h) => {
      const parts = String(h || '').split(/[\s·•,，]+/).filter(Boolean);
      const keep = parts.filter((p) => !SCENE_TIME_PART.test(p) && !/^(?:雨|雪|晴|雨天|雪天|雨夜|雪夜)$/.test(p));
      return (keep.length ? keep : parts).join(' ').trim() || String(h || '').trim();
    };
    // 时段标签只认标题里的时段词，避免「夜市」「日光温室」这类地点名被误判成夜晚/白天。
    const timeLabelOfHeading = (h) => {
      const toks = String(h || '').split(/[\s·•,，]+/)
        .filter((x) => SCENE_TIME_PART.test(x) || /^(?:雨|雪|晴|雨天|雪天|雨夜|雪夜)$/.test(x));
      const joined = toks.join('');
      if (!joined) return '';
      const night = /夜/.test(joined);
      if (/雨|雪/.test(joined)) return (/雨/.test(joined) ? '雨' : '雪') + (night ? '夜' : '天');
      if (night) return '夜晚';
      if (/晨|黎明|早/.test(joined)) return '清晨';
      if (/昏|傍晚/.test(joined)) return '黄昏';
      if (/日|白天|午后|上午|下午/.test(joined)) return '白天';
      return '';
    };
    const placeGroups = new Map();
    for (const item of finalPending) {
      const place = placeOfHeading(item.heading) || item.heading;
      const key = assetNameKey(place);
      if (!placeGroups.has(key)) placeGroups.set(key, { place, items: [] });
      placeGroups.get(key).items.push(item);
    }
    const sceneIdOf = (name) => 'asset_scene_' + crypto.createHash('sha1')
      .update([projectId, 'scene', name].join('|')).digest('hex').slice(0, 16);
    // 旧版场景名带「内 日 / 内 夜」，合并后主版名变了，这里把旧图迁移过来，避免重提丢图。
    let oldSceneRows = [];
    try {
      oldSceneRows = S.listExtractedAssets(projectId).filter((x) => x && x.type === '场景');
    } catch (_) { oldSceneRows = []; }
    const legacySceneOf = (headings) => {
      for (const h of headings) {
        const hit = oldSceneRows.find((x) => assetNameKey(x.name) === assetNameKey(h) && (x.image_url || x.remote_image_url));
        if (hit) return hit;
      }
      return null;
    };
    for (const { place, items } of placeGroups.values()) {
      // 同地点所有时段并成一条主版：分集、原分镜标题、叙述都合并。
      const episodesSet = new Set();
      const shotTitleSet = new Set();
      const narrative = [];
      for (const it of items) {
        for (const e of it.g.episodes) episodesSet.add(e);
        for (const t of it.g.shotTitles) shotTitleSet.add(t);
        narrative.push(...it.g.narrative.slice(0, 6));
      }
      let best = null, bestScore = 0;
      for (const it of items) {
        for (const a of llmList) {
          const score = sceneNameScore(it.heading, a.name || '');
          if (score > bestScore) { bestScore = score; best = a; }
        }
      }
      const headingAliases = items.map((it) => it.heading);
      // 只认「去时段后名字完全一致」的 LLM 场景：山神庙的 LLM 场景不能拿来当山神庙外的描述。
      const strictLlm = llmList.find((a) => assetNameKey(placeOfHeading(a.name || '')) === assetNameKey(place)) || null;
      const envPrompt = sceneEnvironmentPrompt(
        place,
        (strictLlm?.image_prompt || strictLlm?.description) || narrative.slice(0, 6),
        projectId,
      );
      // 描述只放「这个空间长什么样」；空镜/电影感这类是出图指令，只留在 image_prompt。
      // 旧实现把两者混在一起，面板上就出现「现代都市场景，写实电影感，纯空镜环境画面…」。
      const SCENE_TAIL_RE = /[，,]?\s*(现代都市场景|中式古装场景)?[，,]?\s*写实电影感[，,]?\s*纯空镜环境画面[^。]*$/;
      const leakRe = /\*\*|▲|△|镜\s*\d|人物：|音效：|男音|女音/;
      const DAMAGE_RE = /烧毁|焚毁|焦黑|废墟|灰烬|坍塌|崩塌|倒塌|塌陷|熄灭|破损|残破|破败|荒废/;
      const cleanDescOf = (a) => {
        const d = String((a && a.description) || '').replace(SCENE_TAIL_RE, '').trim();
        return (d && !leakRe.test(d) && d.length <= 120 && !DAMAGE_RE.test(d)) ? d : '';
      };
      // 只有「破损后」描述时，把带破坏词的分句剥掉，剩下的常态部分仍可作主版描述，
      // 避免主版描述退化成「空间结构完整、陈设正常」这种占位话。
      const neutralDescOf = (a) => {
        const d = String((a && a.description) || '').replace(SCENE_TAIL_RE, '').trim();
        if (!d || leakRe.test(d) || d.length > 120 || !DAMAGE_RE.test(d)) return '';
        const keep = d.split(/[，,；;。]/).map((x) => x.trim()).filter((x) => x && !DAMAGE_RE.test(x));
        const out = keep.join('，').replace(/[，,]{2,}/g, '，').replace(/^[，,]+|[，,]+$/g, '').trim();
        return out.length >= 8 ? out : '';
      };
      // 主版只表现「这个空间原本长什么样」：模型常把火灾/崩塌后的状态写进主版，
      // 那样主版图本身就是烧毁的，再出「（烧毁）」衍生图就完全重复。破坏状态一律交给衍生图。
      let envDesc = cleanDescOf(strictLlm);
      if (!envDesc) {
        // 退一步只认「清理时段后完全一致」（分数 1.2），不接受仅包含关系的近似场景。
        const cand = llmList.map((a) => ({ a, s: sceneNameScore(place, a.name || '') }))
          .sort((x, y) => y.s - x.s)
          .find((x) => x.s >= 1.1 && cleanDescOf(x.a));
        if (cand) envDesc = cleanDescOf(cand.a);
      }
      if (!envDesc) envDesc = neutralDescOf(strictLlm) || (bestScore >= 1.1 ? neutralDescOf(best) : '') || '';
      if (!envDesc) {
        const fromNarrative = String(envPrompt).replace(SCENE_TAIL_RE, '').replace(/[，,]\s*$/, '').trim();
        envDesc = (fromNarrative && !DAMAGE_RE.test(fromNarrative) && !leakRe.test(fromNarrative))
          ? fromNarrative
          : '';
      }
      if (!envDesc) envDesc = `${place}，空间结构完整、陈设正常，光线与年代基调统一`;
      // 主版出图同样要常态：叙述里只有火灾后/崩塌后画面时，提示词退回「地点 + 空镜模板」。
      const imagePrompt = (DAMAGE_RE.test(String(envPrompt)) && !DAMAGE_RE.test(String(envDesc)))
        ? sceneEnvironmentPrompt(place, '', projectId)
        : envPrompt;
      // 主版名保留「内 日 / 内 夜」：用户要靠它一眼分辨室内白天/室内夜晚，不能只剩光秃秃的地点名。
      const baseName = items[0].heading;
      // id 只由 projectId + 主版名决定：重提时同名场景稳定复用同一条资产和已生成的图。
      const id = sceneIdOf(baseName);
      const old = S.getExtractedAsset(id);
      const episodes = [...episodesSet].sort((x, y) => episodeNumberAny(x) - episodeNumberAny(y));
      const asset = {
        id, type: '场景', name: baseName,
        description: envDesc,
        image_prompt: imagePrompt,
        // 场景别名：剧本原始场景标题（含内外景/时段）+ LLM 同名场景的别名，
        // 站位按「公寓客厅 内 夜」这种旧标题也能找回这张主版图。
        aliases: normalizeAliases([...(old?.aliases || []), ...headingAliases, ...(best?.aliases || [])]),
        episodes,
        status: 'idle',
        scene_no: items[0].g.firstNo,
        // 归并进本场景的原分镜标题（神像右臂/香灰侵蚀…），后续接"关联镜次"用
        source_shot_titles: [...shotTitleSet].slice(0, 20),
      };
      const img = (old && old.image_url) ? old : legacySceneOf(headingAliases);
      if (img) {
        asset.image_url = img.image_url;
        if (img.remote_image_url) asset.remote_image_url = img.remote_image_url;
        asset.status = img.status || 'done';
        for (const k of ['task_id', 'task_phase', 'task_message', 'task_error']) {
          if (img[k] !== undefined) asset[k] = img[k];
        }
      }
      out.push(asset);
      // ── 衍生图：时段/天气（白天→夜晚）+ 剧本写明的破坏状态，最多 3 张（与梦漫一致）──
      const variants = [];
      const seenLabels = new Set();
      const baseLabel = timeLabelOfHeading(items[0].heading);
      for (const it of items.slice(1)) {
        const label = timeLabelOfHeading(it.heading);
        if (!label || label === baseLabel || seenLabels.has(label)) continue;
        seenLabels.add(label);
        // 时段衍生图直接沿用剧本标题（公寓客厅 内 夜），名字本身就写明室内/室外与白天/夜晚。
        variants.push({ label, name: it.heading, change: `时间与光线变为${label}，空间结构、陈设位置与拍摄机位保持不变` });
      }
      // 破坏状态只认「同一行剧本里同时出现本地点和状态词」的情况：
      // 用 ±200 字窗口会把隔壁房间道具的「凹陷破损」算到卧室头上（实测误建过「公寓卧室（破损）」）。
      const placeToken = String(place).split(/\s+/).sort((a, b) => b.length - a.length)[0] || String(place);
      const sourceLines = String(source || '').split(/\n/);
      const STATE_RULES = [
        { re: /烧毁|焚毁|焦黑|化为废墟|化为灰烬/, label: '烧毁' },
        { re: /倒塌|塌陷|崩塌|坍塌|塌了|炸毁/, label: '破损崩塌' },
        { re: /香火熄灭|烛火熄灭|油灯熄灭|灯火熄灭|香火断了|香火断绝/, label: '香火熄灭' },
        { re: /破损|残破|破败|荒废|落满灰尘/, label: '破损' },
      ];
      // 一行只算一次状态变化：同一句「烧毁…崩塌…」不重复出「（烧毁）」和「（破损崩塌）」两张。
      const usedStateLines = new Set();
      for (const rule of STATE_RULES) {
        if (variants.length >= 3) break;
        if (seenLabels.has(rule.label)) continue;
        let snippet = '';
        let matchedLine = '';
        for (const line of sourceLines) {
          if (usedStateLines.has(line)) continue;
          if (!line.includes(placeToken) || !rule.re.test(line)) continue;
          snippet = line.replace(/^[▲△\s]+/, '').replace(/^【[^】]*】\s*/, '').trim();
          matchedLine = line;
          break;
        }
        // 「香火熄灭」常写成不带地点名的独立叙述行（▲ 香火熄灭，供桌蒙上灰），
        // 这类词本身就绑定庙/祠/龛，允许在 ±80 字窗口内命中。
        if (!snippet && rule.label === '香火熄灭') {
          let from = 0;
          while (!snippet) {
            const i = source.indexOf(placeToken, from);
            if (i < 0) break;
            const near = source.slice(Math.max(0, i - 80), i + 80);
            const hit = near.match(rule.re);
            if (hit) {
              snippet = near.slice(Math.max(0, hit.index - 10), hit.index + hit[0].length + 24)
                .replace(/^[▲△\s]+/, '').replace(/\s+/g, ' ').trim();
            }
            from = i + placeToken.length;
          }
        }
        if (!snippet) continue;
        if (matchedLine) usedStateLines.add(matchedLine);
        seenLabels.add(rule.label);
        variants.push({ label: rule.label, change: `空间状态变为${rule.label}（${snippet.slice(0, 36)}）` });
      }
      for (const v of variants.slice(0, 3)) {
        const vname = v.name || `${baseName}（${v.label}）`;
        const vid = 'asset_scene_variant_' + crypto.createHash('sha1')
          .update([projectId, 'scene_variant', vname].join('|')).digest('hex').slice(0, 16);
        const vold = S.getExtractedAsset(vid);
        const vAsset = {
          id: vid, type: '场景', name: vname,
          description: assetDesc.buildVariantDescription(baseName, v.change),
          image_prompt: buildObjectVariantPrompt(baseName, v.change, '场景'),
          episodes: [...episodes],
          status: 'idle',
          variant_type: 'derivative', variant_of: id, variant_of_name: baseName,
          variant_label: v.label, state_description: v.change,
          scene_no: items[0].g.firstNo,
        };
        if (vold && vold.image_url) {
          vAsset.image_url = vold.image_url;
          if (vold.remote_image_url) vAsset.remote_image_url = vold.remote_image_url;
          vAsset.status = vold.status || 'done';
          for (const k of ['task_id', 'task_phase', 'task_message', 'task_error']) {
            if (vold[k] !== undefined) vAsset[k] = vold[k];
          }
        }
        out.push(vAsset);
      }
    }
    if (!out.length) {
      // 确定性解析失败时回退 LLM 场景，绝不能留下"第N集"占位名或 0 场景。
      for (const a of llmList) {
        const nm = normalizeSceneHeading(a.name || '');
        if (!nm || /^第\s*[0-9一二两三四五六七八九十百零〇]+\s*[集段节]/.test(nm)) continue;
        const id = 'asset_scene_' + crypto.createHash('sha1')
          .update([projectId, 'scene', nm].join('|')).digest('hex').slice(0, 16);
        out.push({
          id, type: '场景', name: nm,
          description: a.description || a.image_prompt || nm,
          image_prompt: a.image_prompt || a.description || nm,
          aliases: normalizeAliases(a.aliases),
          episodes: Array.isArray(a.episodes) ? a.episodes : [],
          status: 'idle',
        });
      }
    }
    return out;
  }

  // 站位图提示词只保留画面正文：去掉「第N集 场景 内 日。出场人物：…。画面：」这类头部。
  // 用户反馈：前缀+后台长模板导致描述过多、出图人物错乱。
  function stripStationHeading(text) {
    let s = String(text || '').trim();
    if (!s) return s;
    s = s.replace(/^第\s*[0-9\uFF10-\uFF19]+\s*集[\s，,。]*/, '');
    const m = s.match(/画面\s*[：:]\s*([\s\S]+)$/);
    if (m && m[1].trim()) return m[1].trim();
    return s.replace(/^[\s\S]{0,120}?出场人物\s*[：:][^\n]*?[。\n]\s*/, '').trim();
  }
  // 取分镜画面描述的第一句：站位图的人物/场景/道具与画面正文都只认这一句。
  // 去掉剧本标记（▲△）、「画面：」标签与行内换行，避免把整段连续动作当成首句。
  function firstSentenceOf(text) {
    let s = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!s) return '';
    s = s.replace(/^[▲△●•·\s]+/, '').replace(/^(?:画面(?:描述)?|镜头画面)\s*[：:]\s*/, '');
    const parts = s.split(/(?<=[。！？；;!?…])/).map((x) => x.trim()).filter(Boolean);
    return String(parts[0] || '').replace(/[。；;\s]+$/, '').trim();
  }
  // 站位图只要「一个静态画面」：按句切分取首句；首句过短（多为纯环境）或没点到出场人物时并入第二句，
  // 不再把整段连续动作流水账塞进提示词。已有资产回填也复用这个函数（names 传该站位出场人物）。
  function stationStillFrame(text, names) {
    let s = String(text || '').trim();
    if (!s) return s;
    const parts = s.split(/(?<=[。！？；;!?])/).map(x => x.trim()).filter(Boolean);
    if (!parts.length) return s;
    let out = parts[0];
    const list = Array.isArray(names) ? names : [];
    const hasName = list.some(n => n && out.includes(String(n)));
    if ((out.length < 18 || !hasName) && parts[1]) out += parts[1];
    return out.slice(0, 200);
  }
  // ── 站位延续：引用上一张同场景站位图 ────────────────────────────────
  // 目标：同一集里同一场景的多张站位图保持空间布局/陈设/道具位置/光线一致，
  // 人物外貌仍以人物主版资产为准，人物位置与动作按本镜文字重新安排。
  // 防漂移：默认同时引用「场景锚点（该场景第一张已完成）+ 上一张」，引用链深度最多 2 张。
  const STATION_CONTINUITY_MAX_REFS = 2;
  function stationEpisodeKeyOf(a) {
    const eps = Array.isArray(a && a.episodes) ? a.episodes : [];
    const first = String(eps[0] || '').trim();
    const m = first.match(/第\s*(\d+)\s*集/) || String((a && a.name) || '').match(/第\s*(\d+)\s*集/);
    if (m) return Number(m[1]);
    return null;
  }
  function stationIndexOf(a) {
    const name = String((a && a.name) || '').normalize('NFKC');
    const m = name.match(/第\s*\d+\s*集\s*[-_·]?\s*站位(?:图)?\s*(\d+)/);
    if (m) return Number(m[1]);
    const so = Number(a && a.sort_order);
    return Number.isFinite(so) ? so : Number.MAX_SAFE_INTEGER;
  }
  function stationSceneKeyOf(a) {
    return normName(String((a && (a.ref_scene_name || a.scene_name || a.source_heading)) || ''));
  }
  // 去掉日/夜等时段词后的场景名：用于识别「同场景但换了时段」。
  function stationSceneBaseKeyOf(a) {
    return stationSceneKeyOf(a).replace(/(黎明|清晨|白天|上午|午后|下午|傍晚|夜晚|夜|日|晨|昏)/g, '');
  }
  function stationTimeWordOf(text) {
    const m = String(text || '').match(/(黎明|清晨|白天|上午|午后|下午|傍晚|夜晚|夜|日|晨|昏)/);
    return m ? m[1] : '';
  }
  function stationisContinuityRef(r) {
    return !!(r && r.continuity);
  }
  // 两张站位图的共享要素：同场景 / 共同人物 / 共同道具（用于面板标注「共享了什么」）。
  function stationSharedElements(self, other) {
    const tags = [];
    const s1 = stationSceneKeyOf(self);
    const s2 = stationSceneKeyOf(other);
    const sameScene = !!s1 && s1 === s2;
    if (sameScene) tags.push('同一场景「' + String(self.ref_scene_name || self.scene_name || '').trim() + '」');
    const otherChars = new Set((Array.isArray(other.ref_characters) ? other.ref_characters : []).map(normName));
    const chars = (Array.isArray(self.ref_characters) ? self.ref_characters : [])
      .filter((n) => otherChars.has(normName(n)));
    if (chars.length) tags.push('人物 ' + chars.join('、'));
    const otherProps = new Set((Array.isArray(other.ref_props) ? other.ref_props : []).map(normName));
    const props = (Array.isArray(self.ref_props) ? self.ref_props : [])
      .filter((n) => otherProps.has(normName(n)));
    if (props.length) tags.push('道具 ' + props.join('、'));
    return { tags, sameScene, sharedCharacters: chars, sharedProps: props };
  }
  // 候选：本集内「已完成（有图）」的站位图，按镜头顺序；默认推荐锚点 + 上一张。
  function buildStationContinuity(a, projectAssets) {
    const list = Array.isArray(projectAssets) ? projectAssets : [];
    const episodeNo = stationEpisodeKeyOf(a);
    const selfIndex = stationIndexOf(a);
    const selfScene = stationSceneKeyOf(a);
    const selfTime = stationTimeWordOf(a.ref_scene_name || a.scene_name || a.source_heading || '');
    const done = list.filter((x) => x && x.id !== a.id && x.type === '人物站位' && !x.obsolete && !x.sheet_index
      && (x.image_url || x.remote_image_url)
      && ['done', 'completed', 'succeeded', 'success'].includes(String(x.status || ''))
      // 检测为「疑似重复面孔 / 人数不符」的站位图不得被延续引用（否则会把重复的脸带进下一张）；
      // 用户手动核对通过（face_check.manual_ok）后重新可用。
      && !stationFace.faceBlocked(x))
      .filter((x) => (episodeNo == null ? true : stationEpisodeKeyOf(x) === episodeNo));
    done.sort((x, y) => (stationIndexOf(x) - stationIndexOf(y)) || String(x.created_at || '').localeCompare(String(y.created_at || '')));
    const sameScene = selfScene ? done.filter((x) => stationSceneKeyOf(x) === selfScene) : [];
    // 时段变化（日→夜）时空间布局不能直接沿用，只推荐资产图。
    const timeChanged = sameScene.filter((x) => {
      const t = stationTimeWordOf(x.ref_scene_name || x.scene_name || x.source_heading || '');
      return !!selfTime && !!t && t !== selfTime;
    });
    const sameSceneSameTime = sameScene.filter((x) => !timeChanged.includes(x));
    const anchor = sameSceneSameTime.length ? sameSceneSameTime[0] : null;
    // 「上一张」必须是镜头顺序上在本张之前的同场景已完成站位（不能引用后面的镜头，
    // 否则会形成前向依赖、且与「延续上一张」的语义不符）。
    const previous = sameSceneSameTime
      .filter((x) => x.id !== (anchor && anchor.id) && stationIndexOf(x) < selfIndex)
      .slice(-1)[0] || null;
    const candidates = [];
    const pushCandidate = (x, recommended) => {
      if (!x || candidates.some((c) => c.id === x.id)) return;
      const shared = stationSharedElements(a, x);
      candidates.push({
        id: x.id, name: x.name || '', image_url: x.image_url || x.remote_image_url || '',
        station_index: stationIndexOf(x),
        same_scene: shared.sameScene, shared: shared.tags,
        recommended: !!recommended,
      });
    };
    pushCandidate(anchor, true);
    pushCandidate(previous, true);
    // 其余同集已完成站位作为手动候选（最多再列 6 张），标注共享要素但不默认勾选
    for (const x of done) pushCandidate(x, false);
    const defaultRefs = [];
    if (anchor) defaultRefs.push({ station_id: anchor.id, role: 'anchor' });
    if (previous && previous.id !== (anchor && anchor.id)) defaultRefs.push({ station_id: previous.id, role: 'previous' });
    let reason = '';
    const sameSceneBase = selfScene ? done.filter((x) => stationSceneBaseKeyOf(x) === stationSceneBaseKeyOf(a)) : [];
    if (!sameScene.length) reason = sameSceneBase.length
      ? '同场景的已完成站位图时段不同（日/夜变化），不推荐延续，只推荐资产图。'
      : selfScene
        ? '本集还没有同一场景的已完成站位图，本次只推荐人物/场景资产图。'
        : '本站位没有识别到场景名，无法判断是否为同一场景，本次只推荐资产图。';
    else if (timeChanged.length && !sameSceneSameTime.length) reason = '同场景的已完成站位图时段不同（日/夜变化），不推荐延续，只推荐资产图。';
    const persisted = Array.isArray(a.continuity_refs) ? a.continuity_refs : [];
    const confirmed = a.continuity_confirmed === true && a.continuity_enabled !== false;
    const appliedRefs = confirmed ? persisted.map((r, i) => ({
      station_id: String(r.station_id || r.id || ''), role: String(r.role || 'previous'), order: Number(r.order) || i + 1,
    })).filter((r) => r.station_id) : [];
    const chainWarning = appliedRefs.length > STATION_CONTINUITY_MAX_REFS
      ? '引用链过长可能偏离：建议只保留「锚点 + 上一张」。' : '';
    return {
      episode: episodeNo,
      scene: String(a.ref_scene_name || a.scene_name || a.source_heading || '').trim(),
      recommended: !!(anchor || previous) && sameSceneSameTime.length > 0,
      reason,
      anchor: anchor ? { id: anchor.id, name: anchor.name || '', image_url: anchor.image_url || '' } : null,
      previous: previous ? { id: previous.id, name: previous.name || '', image_url: previous.image_url || '' } : null,
      default_refs: defaultRefs,
      candidates: candidates.slice(0, 8),
      applied_refs: appliedRefs,
      enabled: a.continuity_enabled !== false,
      confirmed,
      chain_warning: chainWarning,
      upstream_updated: !!a.continuity_upstream_updated,
      degraded: !!a.continuity_degraded,
    };
  }
  // 已确认生效的延续引用（旧数据没这些字段时返回空数组 = 按「无引用」兼容读取）。
  function stationContinuityRefs(a) {
    if (!a || a.type !== '人物站位') return [];
    if (a.continuity_enabled === false || a.continuity_confirmed !== true) return [];
    const list = Array.isArray(a.continuity_refs) ? a.continuity_refs : [];
    return list.map((r, i) => ({
      station_id: String((r && (r.station_id || r.id)) || ''),
      role: String((r && r.role) || 'previous'),
      order: Number(r && r.order) || i + 1,
    })).filter((r) => r.station_id).slice(0, 3);
  }
  // 强制延续（2026-12-22 用户口径）：同场景、同人物、同时段的连续站位默认绑定「上一张」，
  // 不再需要逐张手动确认；换场景（或日/夜时段变化）自然断开、只推资产图。
  // 新增人物不打断延续：人物/场景资产图仍按本张站位重新拼，上一张站位图只负责空间布局、机位与轴线。
  function stationAutoChainRef(a) {
    try {
      if (!a || a.type !== '人物站位' || a.continuity_enabled === false) return [];
      const pid = a.project_id || (db.prepare('SELECT project_id FROM na_extracted_assets_v2 WHERE id=?').get(a.id) || {}).project_id || '';
      if (!pid) return [];
      const list = S.listExtractedAssets(pid) || [];
      const ep = stationEpisodeKeyOf(a);
      const scene = stationSceneKeyOf(a);
      const idx = stationIndexOf(a);
      const selfTime = stationTimeWordOf(a.ref_scene_name || a.scene_name || a.source_heading || '');
      const prev = list
        .filter((x) => x && x.id !== a.id && x.type === '人物站位' && !x.obsolete && !x.sheet_index)
        .filter((x) => (ep == null ? true : stationEpisodeKeyOf(x) === ep))
        .filter((x) => !!scene && stationSceneKeyOf(x) === scene)
        .filter((x) => stationIndexOf(x) < idx)
        .filter((x) => {
          const t = stationTimeWordOf(x.ref_scene_name || x.scene_name || x.source_heading || '');
          return !(selfTime && t && t !== selfTime);
        })
        .sort((x, y) => stationIndexOf(x) - stationIndexOf(y));
      const last = prev.slice(-1)[0];
      return last ? [{ station_id: String(last.id), role: 'previous', order: 1 }] : [];
    } catch (_) { return []; }
  }
  // 生效的延续引用：已确认的按存储值；未确认时按「同场景上一张」强制生效。
  function effectiveContinuityRefs(a) {
    const persisted = stationContinuityRefs(a);
    if (persisted.length) return persisted;
    if (!a || a.type !== '人物站位' || a.continuity_enabled === false) return [];
    return stationAutoChainRef(a);
  }
  // 依赖门：引用的站位图还没出图 → 等待；已失败 → 本次降级为只用资产图。
  function stationContinuityGate(a, projectAssets) {
    const refs = effectiveContinuityRefs(a);
    if (!refs.length) return { waiting: false, failed: null, refs: [] };
    const list = Array.isArray(projectAssets) ? projectAssets : [];
    for (const ref of refs) {
      const target = list.find((x) => x && String(x.id) === ref.station_id);
      if (!target) continue;
      const hasImage = !!(target.image_url || target.remote_image_url)
        && ['done', 'completed', 'succeeded', 'success'].includes(String(target.status || ''));
      if (hasImage) continue;
      if (String(target.status || '') === 'failed') {
        return { waiting: false, failed: { id: target.id, name: target.name || '' }, refs };
      }
      return { waiting: { id: target.id, name: target.name || '' }, failed: null, refs };
    }
    return { waiting: false, failed: null, refs };
  }
  function stationContinuityRefUrl(a, refs) {
    const out = [];
    try {
      const projectId = a.project_id || (db.prepare('SELECT project_id FROM na_extracted_assets_v2 WHERE id=?').get(a.id) || {}).project_id || '';
      const list = S.listExtractedAssets(projectId) || [];
      for (const ref of refs) {
        const target = list.find((x) => x && String(x.id) === ref.station_id);
        if (!target || !(target.image_url || target.remote_image_url)) continue;
        out.push({
          station_id: target.id, name: target.name || '', role: ref.role,
          url: target.image_url || target.remote_image_url,
        });
      }
    } catch (_) {}
    return out;
  }

  function buildStationManifest(a) {
    // 资产的 project_id 存在表列上、不在 data JSON 里，必须回表查询，
    // 否则 a.project_id 为 undefined、listExtractedAssets('') 取不到任何同项目资产。
    let projectId = a.project_id || '';
    if (!projectId) {
      try {
        const row = db.prepare('SELECT project_id FROM na_extracted_assets_v2 WHERE id=?').get(a.id);
        projectId = row?.project_id || '';
      } catch (_) {}
    }
    const projectAssets = S.listExtractedAssets(projectId);
    const text = [a.description, a.image_prompt, a.name].filter(Boolean).join(' ');
    const haystacks = [normName(text), String(text || '').toLowerCase()];
    // 历史数据里这两个字段可能被写成了字符串/对象；直接 .map 会抛 TypeError，
    // 同步路由没有 try/catch，最终落到全局错误中间件返回对象 error（前端显示 [object Object]）。
    const asArray = v => Array.isArray(v) ? v : [];
    const excluded = new Set(asArray(a.station_excluded_refs || a.excluded_refs).map(normName));
    const manualIds = new Set(asArray(a.manual_ref_asset_ids).map(String));
    const refs = [];
    const seen = new Set();
    const pushRef = (asset, manual) => {
      if (!asset || !asset.image_url || seen.has(asset.id)) return;
      seen.add(asset.id);
      // 人物/场景优先用「站位用单人参考图」（单人正视图 / 四宫格左上格），
      // 与真正提交给模型的图一致；没有单人图时仍用整张设定图，并在提示词里声明只出现一次。
      const single = !!asset.station_ref_url && (asset.station_ref_status === 'single' || asset.station_ref_status === 'single_scene');
      refs.push({
        name: asset.name, label: `${asset.type} · ${asset.name}`,
        url: single ? asset.station_ref_url : asset.image_url, asset_id: asset.id,
        type: asset.type, manual: !!manual, single,
      });
    };
    // 优先用站位的结构化字段（ref_scene_name / ref_characters / ref_props）精确匹配。
    // 这些字段由「按剧本场景确定性识别站位」写入，只含该场景出场的人物/场景/道具；
    // 旧实现只按名字是否出现在整段描述里匹配，一条笼统描述会把全集资产都带上。
    const refScene = String(a.ref_scene_name || '').trim();
    const refSceneNames = Array.isArray(a.ref_scene_names) ? a.ref_scene_names : [];
    const refCharacters = Array.isArray(a.ref_characters) ? a.ref_characters : [];
    const refProps = Array.isArray(a.ref_props) ? a.ref_props : [];
    const hasStructuredRefs = !!(refScene || refSceneNames.length || refCharacters.length || refProps.length);
    const structuredNames = new Set([...refCharacters, ...refProps].map(normName).filter(Boolean));
    // 场景以本站位自己的剧本场景标题为准（旧数据 ref_scene_names 可能整批都指向同一个场景）。
    const sceneProbe = refScene || refSceneNames[0] || '';
    const sceneCandidates = [];
    for (const asset of projectAssets) {
      if (['人物', '场景', '道具'].indexOf(asset.type) < 0 || !asset.image_url) continue;
      const n = normName(asset.name);
      if (!n || excluded.has(n)) continue;
      if (hasStructuredRefs) {
        let hit = false;
        if (asset.type === '场景') {
          // 场景不在这里直接命中，统一在下方只取与本站位标题最相近的一张。
          const score = Math.max(
            ...(sceneProbe ? [sceneNameScore(sceneProbe, asset.name)] : []),
            ...asArray(asset.aliases).map(x => sceneNameScore(x, asset.name)),
            0,
          );
          if (score > 0) sceneCandidates.push({ asset, score });
        } else {
          hit = structuredNames.has(n) || asArray(asset.aliases).some(x => structuredNames.has(normName(x)));
        }
        if (hit) pushRef(asset, false);
      } else {
        // 老站位（LLM 生成的、没有结构化字段）仍走文本兜底 + 场景相似度兜底。
        const textHit = n.length >= 2 && (haystacks.some(h => h.includes(n)) || asArray(asset.aliases).some(x => haystacks.some(h => h.includes(normName(x)))));
        if (textHit) pushRef(asset, false);
        if (asset.type === '场景') {
          const score = Math.max(...haystacks.map(h => sceneNameScore(h, asset.name)), 0);
          if (score > 0) sceneCandidates.push({ asset, score });
        }
      }
    }
    // 场景参考图兜底：只带与本站位最相近的一张，避免所有站位共用同一张场景图。
    if (!refs.length && hasStructuredRefs) {
      // 结构化名字没命中（角色带（变体）后缀、资产改过名）时退化成文本匹配，
      // 避免「图都有但参考图一张都没带进去」。
      for (const asset of projectAssets) {
        if (['人物', '场景', '道具'].indexOf(asset.type) < 0 || !asset.image_url) continue;
        const n = normName(asset.name);
        if (!n || excluded.has(n)) continue;
        if (n.length >= 2 && (haystacks.some(h => h.includes(n)) || asArray(asset.aliases).some(x => haystacks.some(h => h.includes(normName(x)))))) pushRef(asset, false);
      }
    }
    if (!refs.some(r => r.type === '场景')) {
      sceneCandidates.sort((x, y) => y.score - x.score);
      const bestScene = sceneCandidates[0];
      if (bestScene && (bestScene.score >= 0.5 || sceneCandidates.length === 1)) pushRef(bestScene.asset, false);
    }
    // 自动匹配的参考图里，短名若只是另一个长名的子串，视为重复，避免带入无关素材。
    for (let i = refs.length - 1; i >= 0; i -= 1) {
      if (refs[i].manual) continue;
      const n = normName(refs[i].name);
      if (!n) continue;
      if (refs.some((other, j) => j !== i && !other.manual
        && refs[i].type === other.type
        && normName(other.name).length > n.length && normName(other.name).includes(n))) refs.splice(i, 1);
    }
    // 手动添加的参考图（用户从资产库选择）
    for (const id of manualIds) {
      pushRef(projectAssets.find(x => String(x.id) === id), true);
    }
    // 只把画面正文发给模型：场景标题、出场人物列表、「画面：」标签一律不进提示词。
    const baseBody = stationStillFrame(stripStationHeading(a.description || a.image_prompt || a.prompt), refCharacters);
    // 用户在「生图设置」里编辑的画面描述（api_prompt）优先于原始描述
    const savedPrompt = stationStillFrame(stripStationHeading(a.api_prompt), refCharacters);
    // 站位由转分镜规划：机位/轴线/人物走位必须原样带进生图提示词，只取「画面：」会丢掉走位，
    // 生成结果就会和分镜的机位、人物位置对不上。
    const planText = String(a.station_plan || '').trim();
    // 站位图必须以同项目的人物 / 场景资产为参考。以前 blocked 写死 false，
    // 缺资产时也会静默提交一张纯文本生图，用户看不到任何"需要补充"的提示。
    // 场景参考图排第一：场景决定环境与光线，人物/道具随后；弹窗「实际参考图顺序」与
    // 前端「文件N」前缀都按这个顺序，避免人物先、场景后导致模型拿错主参考。
    // 站位图只还原「第一个画面」的造型：若站位正文点名了某个变体（吊带裙/西装…），
// 且该变体的原版也被引用，就用变体的图替换原版，避免站位图穿错衣服。
    {
      const textAll = [a.name, a.description, a.image_prompt, a.api_prompt].filter(Boolean).join(' ');
      for (let i = 0; i < refs.length; i += 1) {
        const r = refs[i];
        if (r.type !== '人物' || r.manual) continue;
        const v = projectAssets.find(x => x && x.type === '人物' && x.image_url
          && String(x.variant_of || '') === String(r.asset_id)
          && String(x.variant_label || '').trim() && textAll.includes(String(x.variant_label).trim()));
        if (v) {
          const vSingle = !!v.station_ref_url && v.station_ref_status === 'single';
          refs[i] = {
            name: v.name, label: `${v.type} · ${v.name}`,
            url: vSingle ? v.station_ref_url : v.image_url, asset_id: v.id, type: v.type,
            manual: false, single: vSingle,
          };
        }
      }
    }
    // 延续上一张：已确认生效的站位图引用排在「人物之后、道具之前」，
    // 列表顺序即实际提交顺序，提示词里的「文件N」编号随之对齐。
    const continuity = buildStationContinuity(a, projectAssets);
    const continuityGate = stationContinuityGate(a, projectAssets);
    const continuityRefs = stationContinuityRefUrl(a, continuityGate.refs)
      .sort((x, y) => (x.role === 'anchor' ? -1 : y.role === 'anchor' ? 1 : 0));
    for (const c of continuityRefs) {
      if (refs.some((r) => String(r.asset_id) === String(c.station_id))) continue;
      refs.push({
        name: c.name, label: `延续 · ${c.name}`, url: c.url, asset_id: c.station_id,
        type: '站位', role: c.role, continuity: true, manual: true,
      });
    }
    refs.sort((x, y) => {
      const w = r => (r.type === '场景' ? 0 : (r.type === '人物' ? 1 : (r.type === '站位' ? 2 : (r.type === '道具' ? 3 : 4))));
      return w(x) - w(y);
    });
    const refsByType = { 人物: [], 场景: [], 道具: [] };
    refs.forEach(r => { if (refsByType[r.type]) refsByType[r.type].push(r); });
    const missingTypes = [];
    const noImageTypes = [];
    const noImageNames = [];
    for (const type of ['人物', '场景']) {
      const defined = projectAssets.filter(x => x.type === type && !x.obsolete && !x.sheet_index);
      if (!defined.length) { missingTypes.push(type); continue; }
      if (refsByType[type].length) continue;
      if (hasStructuredRefs) {
        // 只检查本站位实际点名需要的资产，不再因为项目里别的角色没图就拦住。
        const needed = type === '人物' ? refCharacters : (refScene ? [refScene] : []);
        if (needed.length) {
          noImageTypes.push(type);
          needed.slice(0, 5).forEach(x => noImageNames.push(`${type}：${x}`));
        }
      } else {
        noImageTypes.push(type);
        defined.slice(0, 5).forEach(x => noImageNames.push(`${type}：${x.name}`));
      }
    }
    const missing = [
      ...missingTypes.map(t => `${t}资产（项目里还没有此类资产）`),
      ...noImageNames.map(n => `${n}（尚未生成图片）`),
    ];
    // 只要一张可用参考图都凑不出来就必须拦截：以前还要求「缺类型或缺图」才拦截，
// 于是「人物/场景都有图但本站位一个都没匹配上」会静默退化成纯文本生图，
// 出图人物和场景跟资产完全对不上。缺失项本身仍降级成 warning，不再单独阻断。
    // 站位图必须「人物 + 场景资产都有图」才允许生成：只要求 refs 非空时会漏掉
    // 「场景资产没图、但人物有图」的情况，出图场景与资产对不上。
    const blockedByAssets = refs.length === 0 || missingTypes.length > 0 || noImageTypes.length > 0;
    const warningText = missing.length
      ? `以下素材缺图，本次未作为参考：${missing.join('、')}`
      : '';
    const blockingReason = blockedByAssets
      ? `站位图需要根据人物和场景资产生成。${missingTypes.length ? '缺少资产定义：' + missingTypes.join('、') + '。' : ''}${noImageTypes.length ? '这些资产尚未生成图片：' + noImageTypes.join('、') + '。' : ''}${!missingTypes.length && !noImageTypes.length ? '当前站位没有匹配到可用的人物 / 场景参考图。' : ''}请先到资产页补充，或在「参考图」里手动勾选。`
      : '';
    // 参考图数量超限：按「人物主版 > 场景锚点 > 上一张站位图 > 道具」保留，
    // 被舍弃的素材写进 dropped_refs，由界面提示，不再静默截断。
    let droppedRefs = [];
    if (refs.length > STATION_MAX_REFERENCE_IMAGES) {
      const rank = (r) => (r.type === '人物' ? 0 : (r.type === '场景' ? 1 : (r.continuity ? 2 : (r.type === '道具' ? 3 : 4))));
      const keep = refs.slice().sort((x, y) => rank(x) - rank(y)).slice(0, STATION_MAX_REFERENCE_IMAGES);
      const keepIds = new Set(keep.map((r) => String(r.asset_id || r.name)));
      droppedRefs = refs.filter((r) => !keepIds.has(String(r.asset_id || r.name))).map((r) => r.label || r.name);
      for (let i = refs.length - 1; i >= 0; i -= 1) {
        if (!keepIds.has(String(refs[i].asset_id || refs[i].name))) refs.splice(i, 1);
      }
    }
    // 站位图提示词由服务端统一拼装：正文（只留本镜画面/走位）+ 「文件N」声明 +
    // 【本张站位图的人物与画面约束】（人数、逐人对应、区分特征、每人只出现一次、
    // 延续只借空间不借脸）。用户手写的 api_prompt / edited_image_prompt 只能追加。
    const bodyText = planText && !/机位|轴线|走位/.test(savedPrompt || baseBody)
      ? [planText, savedPrompt || baseBody].filter(Boolean).join('\n')
      : (savedPrompt || baseBody);
    const entries = refs.map((r, i) => ({
      index: i + 1, name: r.name, type: r.type === '站位' ? '人物站位' : r.type,
      asset: assetByIdSafe(r.asset_id), single: !!r.single,
    }));
    const framed = stationRefConstraintBlock(entries, { ...a, project_id: projectId });
    const promptParts = [];
    if (framed.fileLine) promptParts.push(framed.fileLine);
    promptParts.push(stationPrompt.sanitizeStationBody(bodyText));
    if (framed.block) promptParts.push(framed.block);
    const prompt = stationPromptWithTemplate(promptParts.filter(Boolean).join('\n'), a.station_prompt_override === true);
    const editedPrompt = String(a.edited_image_prompt || '').trim();
    const promptWithContinuity = editedPrompt ? prompt + '\n' + assetPrompt.stripStyleText(editedPrompt).text : prompt;
    return {
      prompt: promptWithContinuity,
      // 生图设置弹窗用 body 回填可编辑文本，use_base/base_off 控制是否使用基准站位图
      body: savedPrompt || baseBody,
      use_base: a.use_base !== false,
      base_off: a.use_base === false,
      ref_urls: refs.map(r => r.url),
      refs,
      available_refs: refs,
      reference_count: refs.length,
      excluded_refs: Array.from(excluded),
      manual_ref_asset_ids: Array.from(manualIds),
      // blocked 保留给"参考任务待补齐"的旧逻辑；资产缺失单独用 blocked_by_assets，
      // 避免前端走 prepare-station-references（本站该接口不生成任何任务）。
      blocked: false,
      blocked_by_assets: blockedByAssets,
      warning: warningText,
      blocking_reason: blockingReason,
      missing_types: missingTypes,
      no_image_types: noImageTypes,
      missing,
      unknown: [],
      excluded_required_characters: [],
      // 延续上一张：等待依赖 / 失败降级 / 锚点与上一张的候选与共享要素，
      // 面板据此渲染候选卡片、共享标签与「一键全集应用」。
      waiting: !!continuityGate.waiting,
      continuity: {
        ...continuity,
        waiting: continuityGate.waiting || null,
        failed: continuityGate.failed || null,
        applied: continuityRefs,
        predecessor_name: (continuityGate.waiting && continuityGate.waiting.name)
          || (continuity.previous && continuity.previous.name) || '',
        degraded: !!continuityGate.failed || !!continuity.degraded,
      },
      dropped_refs: droppedRefs,
      reference_limit: STATION_MAX_REFERENCE_IMAGES,
    };
  }
  // 站位生图前置校验：返回 null 表示可以生成，否则给出可直接展示的结构化错误。
  function stationBlockError(assetType, assetId, projectId) {
    if (String(assetType || '') !== '人物站位' && !assetId) return null;
    const asset = assetId ? S.getExtractedAsset(assetId) : null;
    if (!asset || asset.type !== '人物站位') return null;
    const m = buildStationManifest(asset);
    if (!m.blocked_by_assets) return null;
    return {
      error: m.blocking_reason,
      code: 'station_missing_reference_assets',
      missing_types: m.missing_types,
      no_image_types: m.no_image_types,
      reference_count: m.reference_count,
      action: { label: '去补充人物 / 场景资产', href: '/asset-gen?projectId=' + encodeURIComponent(projectId || '') },
    };
  }
  // 显式提交的参考图必须至少有一张：站位图不能退化成纯文本生图。
  // 服务端兜底注入只是防「前端漏传」，用户主动清空参考图后不应再自动补齐。
  function stationMissingRefsError(item, projectId) {
    const type = String(item?.asset_type || '');
    const asset = item?.id ? S.getExtractedAsset(item.id) : null;
    if (type !== '人物站位' && (!asset || asset.type !== '人物站位')) return null;
    const refs = Array.isArray(item?.ref_urls) ? item.ref_urls.filter(Boolean) : [];
    if (refs.length) return null;
    return {
      error: '站位图必须至少传入 1 张参考图（人物或场景）才能生成',
      code: 'station_missing_reference_images',
      reference_count: 0,
      action: { label: '去补充人物 / 场景资产', href: '/asset-gen?projectId=' + encodeURIComponent(projectId || '') },
    };
  }
  // 变体生图前置校验（2026-12-08 第二轮）：变体必须在主版有图之后才能建/生。
  // 返回 null 表示允许；否则给出可直接展示的结构化错误。
  // 同时拦截「基于变体再派生变体」——身份只有主版一个真相源。
  function variantBaseBlockError(assetId, projectId) {
    if (!assetId) return null;
    const asset = S.getExtractedAsset(assetId);
    if (!asset || asset.variant_type !== 'derivative') return null;
    // 基于变体再建变体：主版本身就是 derivative，一律拒绝。
    const base = asset.variant_of ? S.getExtractedAsset(asset.variant_of) : null;
    if (base && base.variant_type === 'derivative') {
      return {
        error: '不能再基于变体创建变体，请改用主版人物',
        code: 'variant_of_variant_forbidden',
        action: { label: '查看主版人物', href: '/asset-gen?projectId=' + encodeURIComponent(projectId || '') },
      };
    }
    if (!base) {
      return {
        error: '找不到该变体的主版人物，无法生成',
        code: 'variant_base_missing',
        action: { label: '返回资产列表', href: '/asset-gen?projectId=' + encodeURIComponent(projectId || '') },
      };
    }
    if (!base.image_url && !base.remote_image_url) {
      // 主版正在生成/排队中：不拒绝，改为"等待主版"，主版成功后自动继续（2026-12-08 第二轮 r1-4）。
      if (baseGeneratingOrQueued(base.id)) {
        return {
          error: '主版「' + (base.name || '') + '」正在生成中，该变体将等待主版完成后自动继续',
          code: 'variant_waiting_base', base_id: base.id,
        };
      }
      // 主版失败：变体不可生成。
      if (base.status === 'failed') {
        return {
          error: '主版「' + (base.name || '') + '」生成失败，变体无法生成，请先重试主版',
          code: 'variant_base_failed', base_id: base.id,
        };
      }
      return {
        error: '主版人物「' + (base.name || '') + '」尚未生成图片，请先生成主版图片，再生成变体',
        code: 'variant_base_no_image',
        base_id: base.id,
        action: { label: '去生成主版图片', href: '/asset-gen?projectId=' + encodeURIComponent(projectId || '') },
      };
    }
    return null;
  }
  router.get('/extracted-assets/:id', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    const base = a.variant_of ? assetByIdSafe(a.variant_of) : null;
    const decorated = decorateAssetForClient(a, base);
    if (String(req.query.station_manifest || '') === '1' || String(req.query.station_manifest || '').toLowerCase() === 'true') {
      return res.json({ ...decorated, station_manifest: buildStationManifest(a), station_excluded_refs: a.station_excluded_refs || [], manual_ref_asset_ids: a.manual_ref_asset_ids || [] });
    }
    res.json(decorated);
  });
  // 补齐站位参考图：本站已能用同名人物/场景资产图作参考，无需额外生成；
  // 这里刷新清单并回写资产，让前端跳过 prepare 阶段直接进入提交。
  router.post('/extracted-assets/:id/prepare-station-references', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    const manifest = buildStationManifest(a);
    const refreshed = S.patchExtractedAsset(a.id, { station_manifest_ready: true });
    ok(res, { ok: true, tasks: [], station_manifest: manifest, asset: refreshed });
  });
  // 编辑站位参考图：切换某张参考图的启用/排除，或添加资产库图片。
  router.post('/extracted-assets/:id/edit-station-references', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    const b = req.body || {};
    const excluded = Array.isArray(b.station_excluded_refs) ? b.station_excluded_refs : (a.station_excluded_refs || []);
    const manual = Array.isArray(b.add_manual_ref_asset_ids)
      ? Array.from(new Set([...(a.manual_ref_asset_ids || []), ...b.add_manual_ref_asset_ids].map(String)))
      : (a.manual_ref_asset_ids || []);
    const refreshed = S.patchExtractedAsset(a.id, { station_excluded_refs: excluded, manual_ref_asset_ids: manual });
    ok(res, { asset: refreshed, station_manifest: buildStationManifest(refreshed) });
  });
  // ---------- 站位图「重复面孔」检测与处置 ----------
  // 读取：检测结论（含原因、人数、检测时间与模型），界面据此打标签。
  router.get('/extracted-assets/:id/station-face-check', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return ok(res, { face_check: null });
    ok(res, { face_check: stationFace.faceSummary(a), queue: stationFace.queueStats() });
  });
  // 手动检测这一张（用户点击；不扣积分，产生一次视觉模型调用）
  router.post('/extracted-assets/:id/station-face-check/run', async (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return fail(res, '只有站位图支持重复面孔检测', 400);
    if (!a.image_url && !a.remote_image_url) return fail(res, '这张站位图还没有图片，先出图再检测', 400);
    const r = await stationFace.checkStation(db, log, a.id, { reason: 'manual' });
    const after = S.getExtractedAsset(a.id);
    ok(res, {
      ok: !!r.ok, error: r.error || '',
      face_check: stationFace.faceSummary(after),
      cost: { credits: 0, note: '检测由站内视觉模型完成，不扣用户积分；单张约 20~40 秒' },
    });
  });
  // 用户人工核对通过：保留原图，只把状态改为「已核对通过」（不再阻断下游引用）
  router.post('/extracted-assets/:id/station-face-check/manual-ok', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return fail(res, '只有站位图支持该操作', 400);
    const prev = (a.face_check && typeof a.face_check === 'object') ? a.face_check : {};
    const next = {
      ...prev,
      status: 'ok',
      internal_status: prev.internal_status || prev.status || 'not_checked',
      manual_ok: true,
      manual_ok_at: new Date().toISOString(),
      checked_for_image: String(a.image_url || a.remote_image_url || ''),
      manual_note: String((req.body || {}).note || '用户人工核对通过').slice(0, 200),
    };
    const saved = S.patchExtractedAsset(a.id, { face_check: next });
    ok(res, { asset: decorateAssetForClient(saved), face_check: stationFace.faceSummary(saved) });
  });
  // ---------- 人物变体「与主版是不是同一个人」检测与处置 ----------
  // 结论只是 AI 粗略比对，仅供参考；用户可手动标记「已核对通过」。
  router.get('/extracted-assets/:id/variant-face-check', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.variant_type !== 'derivative') return ok(res, { face_check: null });
    ok(res, { face_check: variantFace.faceSummary(a), queue: variantFace.queueStats() });
  });
  router.post('/extracted-assets/:id/variant-face-check/run', asyncRoute(async (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.variant_type !== 'derivative' || a.type !== '人物') return fail(res, '只有人物变体支持一致性比对', 400);
    if (!a.image_url && !a.remote_image_url) return fail(res, '这个变体还没有图片，先出图再检测', 400);
    const r = await variantFace.compareOnce(db, log, a.id);
    const after = S.getExtractedAsset(a.id);
    if (!r.ok) return fail(res, r.error || '比对失败', 500, { face_check: variantFace.faceSummary(after) });
    ok(res, {
      ok: true,
      face_check: variantFace.faceSummary(after),
      cost: { credits: 0, note: '检测由站内视觉模型完成，不扣用户积分；单张约 15~40 秒' },
    });
  }));
  router.post('/extracted-assets/:id/variant-face-check/manual-ok', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.variant_type !== 'derivative' || a.type !== '人物') return fail(res, '只有人物变体支持该操作', 400);
    const prev = (a.variant_face_check && typeof a.variant_face_check === 'object') ? a.variant_face_check : {};
    const next = {
      ...prev,
      status: 'ok',
      label: '已核对通过',
      internal_status: prev.internal_status || prev.status || 'not_checked',
      manual_ok: true,
      manual_ok_at: new Date().toISOString(),
      checked_for_image: String(a.image_url || a.remote_image_url || ''),
      manual_note: String((req.body || {}).note || '用户人工核对通过').slice(0, 200),
    };
    const saved = S.patchExtractedAsset(a.id, { variant_face_check: next });
    ok(res, { asset: decorateAssetForClient(saved), face_check: variantFace.faceSummary(saved) });
  });
  // 「该镜头允许特例（双胞胎/分身/镜像）」开关，默认关闭
  router.post('/extracted-assets/:id/station-twin-exception', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return fail(res, '只有站位图支持该设置', 400);
    const enabled = !!(req.body || {}).enabled;
    const saved = S.patchExtractedAsset(a.id, {
      allow_station_twins: enabled,
      allow_station_twins_at: enabled ? new Date().toISOString() : '',
    });
    ok(res, {
      asset: decorateAssetForClient(saved),
      notice: enabled
        ? '已允许本镜头出现双胞胎/分身特例：生成时会要求两处在发型、服饰或神态上明确区分，并在界面标注「特例」。'
        : '已关闭特例：站内会按「不同人物不同脸、同一人物只出现一次」处理。',
    });
  });
  // 区分度不足时，用户确认后「本镜强化区分」（只影响本镜提示词，不改任何人物描述）
  router.post('/extracted-assets/:id/station-enhance-distinction', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return fail(res, '只有站位图支持该设置', 400);
    const enabled = !!(req.body || {}).enabled;
    const saved = S.patchExtractedAsset(a.id, { station_enhance_distinction: enabled });
    ok(res, { asset: decorateAssetForClient(saved) });
  });
  // 本镜出场人物的两两区分度检查（文字层，不耗图像额度）
  router.get('/extracted-assets/:id/station-distinction', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return ok(res, { distinction: null });
    let projectId = a.project_id || '';
    if (!projectId) {
      try { projectId = (db.prepare('SELECT project_id FROM na_extracted_assets_v2 WHERE id=?').get(a.id) || {}).project_id || ''; } catch (_) {}
    }
    const names = Array.isArray(a.ref_characters) ? a.ref_characters.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const list = (S.listExtractedAssets(projectId) || []).filter((x) => x && x.type === '人物'
      && !x.sheet_index && !x.obsolete
      && (names.length ? names.some((n) => normName(n) === normName(x.name)) : false));
    const d = stationPrompt.checkDistinction(list);
    ok(res, { distinction: { ...d, enhance_enabled: a.station_enhance_distinction === true } });
  });
  // 批量补齐「站位用单人参考图」（从人物设定图裁单人正视图 + 视觉校验），返回每张的处理结果
  router.post('/projects/:id/station-single-refs', async (req, res) => {
    const projectId = String(req.params.id || '');
    const list = (S.listExtractedAssets(projectId) || []).filter((x) => x && (x.type === '人物' || x.type === '场景')
      && x.image_url && !x.obsolete && !x.sheet_index);
    const out = [];
    for (const asset of list) {
      try {
        const r = asset.type === '人物'
          ? await stationRefImage.ensureSingleSubjectRef(db, log, asset)
          : await stationRefImage.ensureSceneStationRef(db, log, asset);
        out.push({ id: asset.id, name: asset.name, type: asset.type, ...r });
      } catch (e) {
        out.push({ id: asset.id, name: asset.name, type: asset.type, status: 'failed', error: String(e.message || e) });
      }
    }
    const single = out.filter((x) => x.status === 'single' || x.status === 'single_scene').length;
    ok(res, { total: out.length, single, items: out });
  });
  // ---------- 站位延续（延续上一张同场景站位图）----------
  // 读取：本集内已完成站位的候选（含共享要素、锚点、上一张），以及当前已保存的引用。
  router.get('/extracted-assets/:id/station-continuity', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return res.json({ ok: true, continuity: null });
    // 资产的 project_id 存在表列上、不在 data JSON 里，必须回表查询，否则候选永远为空。
    let projectId = a.project_id || '';
    if (!projectId) {
      try { projectId = (db.prepare('SELECT project_id FROM na_extracted_assets_v2 WHERE id=?').get(a.id) || {}).project_id || ''; } catch (_) {}
    }
    let projectAssets = [];
    try { projectAssets = S.listExtractedAssets(projectId) || []; } catch (_) {}
    res.json({ ok: true, continuity: buildStationContinuity(a, projectAssets) });
  });
  // 保存：勾选/取消「延续上一张」。只能引用本项目、当前账号自己的站位图，越权一律 404。
  router.post('/extracted-assets/:id/station-continuity', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物站位') return fail(res, '只有站位图支持延续上一张', 400);
    const b = req.body || {};
    if (Array.isArray(b.refs)) {
      const seen = new Set();
      for (const raw of b.refs) {
        const sid = String((raw && (raw.station_id || raw.id)) || '').trim();
        if (!sid || seen.has(sid)) continue;
        seen.add(sid);
        const target = S.getExtractedAsset(sid);
        if (!target || target.type !== '人物站位' || String(target.project_id || '') !== String(a.project_id || '')) {
          return fail(res, '引用的站位图不存在或不属于当前项目', 404);
        }
      }
    }
    const enabled = b.enabled === undefined ? a.continuity_enabled !== false : !!b.enabled;
    const refs = Array.isArray(b.refs)
      ? b.refs.map((r, i) => ({
        station_id: String((r && (r.station_id || r.id)) || '').trim(),
        role: String((r && r.role) || 'previous'),
        order: Number((r && r.order)) || i + 1,
      })).filter((r) => r.station_id).slice(0, 3)
      : (Array.isArray(a.continuity_refs) ? a.continuity_refs : []);
    const refreshed = S.patchExtractedAsset(a.id, {
      continuity_enabled: enabled,
      continuity_confirmed: b.confirmed === undefined ? true : !!b.confirmed,
      continuity_refs: refs,
      continuity_anchor_id: refs.find((r) => r.role === 'anchor')?.station_id || '',
      continuity_prev_id: refs.find((r) => r.role === 'previous')?.station_id || '',
      continuity_chain_warning: refs.length > STATION_CONTINUITY_MAX_REFS ? '引用链过长可能偏离' : '',
      continuity_upstream_updated: false,
      continuity_degraded: false,
      task_message: refs.length ? '已应用延续参考：' + refs.length + ' 张站位图' : '已关闭延续，只使用资产图',
    });
    ok(res, { asset: refreshed, station_manifest: buildStationManifest(refreshed) });
  });
  // 一键全集应用：为本集所有站位写入「锚点 + 上一张」默认引用（已有手改的保留不动）。
  router.post('/extracted-assets/station-continuity/apply-episode', (req, res) => {
    const b = req.body || {};
    // projectId 允许从 query 或 body 传入（前端 request() 默认带 query，脚本/后台可能放 body）。
    const projectId = pid(req) || String(b.project_id || b.projectId || '');
    if (!projectId) return fail(res, '缺少 projectId', 400);
    const episodeNo = Number(b.episode);
    const onlyUnconfirmed = b.only_unconfirmed !== false;
    let list = [];
    try { list = S.listExtractedAssets(projectId) || []; } catch (_) { list = []; }
    const stations = list.filter((x) => x && x.type === '人物站位' && !x.obsolete && !x.sheet_index
      && (Number.isFinite(episodeNo) ? stationEpisodeKeyOf(x) === episodeNo : true))
      .sort((x, y) => stationIndexOf(x) - stationIndexOf(y));
    let applied = 0; let skipped = 0; let waiting = 0;
    const results = [];
    for (const st of stations) {
      if (onlyUnconfirmed && st.continuity_confirmed === true) { skipped += 1; continue; }
      const c = buildStationContinuity(st, list);
      if (!c.recommended || !c.default_refs.length) { skipped += 1; continue; }
      const refs = c.default_refs.slice(0, STATION_CONTINUITY_MAX_REFS);
      S.patchExtractedAsset(st.id, {
        continuity_enabled: true,
        continuity_confirmed: true,
        continuity_refs: refs.map((r, i) => ({ station_id: r.station_id, role: r.role, order: i + 1 })),
        continuity_anchor_id: refs.find((r) => r.role === 'anchor')?.station_id || '',
        continuity_prev_id: refs.find((r) => r.role === 'previous')?.station_id || '',
        continuity_chain_warning: '',
        continuity_upstream_updated: false,
        continuity_degraded: false,
      });
      applied += 1;
      results.push({ id: st.id, name: st.name, refs: refs.map((r) => r.station_id) });
    }
    ok(res, { applied, skipped, waiting, total: stations.length, results });
  });

  router.patch('/extracted-assets/:id', (req, res) => {
    const b = { ...(req.body || {}) };
    const resetPrompt = !!b.reset_prompt;
    delete b.reset_prompt;
    // 恢复原始描述：清空用户编辑过的画面描述，并恢复使用基准站位图
    if (resetPrompt) { b.api_prompt = ''; b.use_base = true; }
    // 前端编辑面板把集数写成 E04；这里统一成「第4集」，否则同一资产会出现两种集数写法。
    if (Array.isArray(b.episodes)) {
      b.episodes = [...new Set(b.episodes.map((e) => {
        const m = String(e).trim().match(/^E(\d+)$/i);
        return m ? `第${Number(m[1])}集` : String(e).trim();
      }).filter(Boolean))];
    }
    const current = S.getExtractedAsset(req.params.id);
    if (current && current.variant_type === 'derivative' && current.variant_of && typeof b.description === 'string') {
      const base = S.getExtractedAsset(current.variant_of);
      if (base) b.description = withVariantBasePrefix(base.name, b.description);
    }
    if (current && current.type === '人物' && typeof b.age === 'string') {
      b.age = normalizeAge(b.age) || inferApproxAge({ ...current, age: '' });
    }
    // 编辑弹窗按「外貌 / 服饰 / 特征」三块改字段时，由服务端重拼 description，
    // 保证描述与字段同源（出图提示词随后从描述生成）；用户直接改描述时不覆盖。
    if (current && current.type === '人物' && typeof b.description === 'undefined') {
      const hasFields = b.appearance || b.outfit || Array.isArray(b.marks);
      if (hasFields) {
        const gender = normalizeGenderValue(b.gender || current.gender);
        const age = normalizeAge(b.age || current.age) || '';
        const built = assetDesc.buildDescription({
          gender,
          age_group: age,
          appearance: b.appearance || current.appearance,
          outfit: b.outfit || current.outfit,
          marks: Array.isArray(b.marks) ? b.marks : current.marks,
        });
        if (built) {
          const v = assetDesc.validateDescription(built, { name: b.name || current.name, gender, age });
          b.description = built;
          b.desc_audit = { version: assetDesc.DESC_SPEC_VERSION, ok: v.ok, reasons: v.reasons, manual: true, fields_edit: true };
        }
      }
    }
    const a = S.patchExtractedAsset(req.params.id, b);
    if (!a) return fail(res, '资产不存在', 404);
    ok(res, { asset: a, station_manifest: buildStationManifest(a) });
  });
  // ── 「重新整理描述」（只改文字，不重新生图；旧描述保留可回退）────────────
  function proposeCleanDescription(a) {
    const dtext = `${a.description || ''} ${a.evidence || ''}`;
    const name = String(a.name || '');
    const useStruct = (obj) => obj && typeof obj === 'object' && Object.values(obj).some((v) => String(v || '').trim());
    // 变体：只写「基于主版，+ 变化」，身份字段一律读主版（与提取链路一致）
    if (a.variant_type === 'derivative' && a.variant_of) {
      const base = S.getExtractedAsset(a.variant_of);
      const baseName = base?.name || '';
      const parsedV = assetDesc.parseFieldsFromText(a.description || '', '', '');
      const outfit = useStruct(a.outfit) ? a.outfit : parsedV.outfit;
      const marks = Array.isArray(a.marks) ? a.marks : parsedV.marks;
      const changes = assetDesc.buildDescription({ outfit, marks }).replace(/。$/, '');
      if (!baseName || !changes) {
        return { text: '', ok: false, reasons: ['与主版无可见差异，不能自动生成变体描述'], fallback: false, pending_confirm: false };
      }
      const text = `基于${baseName}，${changes}`;
      const vv = assetDesc.validateVariantDescription(text, baseName, base.wardrobe || base.wardrobe_text || base.description || '');
      return { text, ok: vv.ok, reasons: vv.reasons, fallback: false, pending_confirm: false, variant: true };
    }
    // 角色自带标注最可靠：陈默（男声·青年，…）——优先于「他/她」和其他人的标注
    const own = name ? (dtext.match(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[（(]([^）)]{1,30})[）)]', 'g')) || []) : [];
    const ownText = own.join(' ');
    const ownGender = /女声/.test(ownText) ? '女' : (/男声/.test(ownText) ? '男' : '');
    const ownAge = (ownText.match(/儿童|少年|青年|中年|老年/) || [])[0] || '';
    // 没有自带标注时，退回字段值，再退回全文中出现次数最多的声线/年龄段
    const genderFromField = a.gender === '男' || a.gender === '女' ? a.gender : '';
    const genderCount = (w) => (dtext.match(new RegExp(w, 'g')) || []).length;
    const gender = ownGender || genderFromField || (genderCount('女声') > genderCount('男声') ? '女' : (genderCount('男声') > genderCount('女声') ? '男' : ''));
    const ageCount = (w) => (dtext.match(new RegExp(w, 'g')) || []).length;
    const ageWords = ['儿童', '少年', '青年', '中年', '老年'];
    let ageGroup = ownAge;
    if (!ageGroup) {
      const best = ageWords.map((w) => [w, ageCount(w)]).sort((x, y) => y[1] - x[1])[0];
      if (best && best[1] > 0) ageGroup = best[0];
    }
    if (!ageGroup && /儿童|少年|青年|中年|老年/.test(String(a.age || ''))) ageGroup = a.age;
    // 存量描述里混着剧本原文，直接解析会抽出「口袋」这类伪服饰；只信已有结构化字段
    const parsed = assetDesc.parseFieldsFromText(a.description || '', gender, ageGroup);
    const fields = {
      gender,
      age_group: ageGroup,
      appearance: useStruct(a.appearance) ? a.appearance : {},
      outfit: useStruct(a.outfit) ? a.outfit : parsed.outfit,
      marks: Array.isArray(a.marks) && a.marks.length ? a.marks : [],
    };
    let text = assetDesc.buildDescription(fields);
    let v = assetDesc.validateDescription(text, { name, gender, age: ageGroup });
    let fallback = false;
    if (!v.ok) {
      text = assetDesc.minimalDescription(fields);
      v = assetDesc.validateDescription(text, { name, gender, age: ageGroup });
      fallback = true;
    }
    return { text, ok: v.ok, reasons: v.reasons, fallback, pending_confirm: !gender, gender, age_group: ageGroup };
  }
  router.post('/extracted-assets/:id/redescribe', (req, res) => {
    const a = S.getExtractedAsset(req.params.id);
    if (!a) return fail(res, '资产不存在', 404);
    if (a.type !== '人物') return fail(res, '只有人物资产支持重新整理描述', 400);
    const p = proposeCleanDescription(a);
    if (!req.body || !req.body.apply) {
      return ok(res, { preview: true, before: a.description || '', after: p.text, issues: p.reasons, fallback: p.fallback, pending_confirm: p.pending_confirm });
    }
    if (!p.ok) return fail(res, '自动整理未通过校验，请手动补充：' + p.reasons.join('；'), 409);
    const updated = S.patchExtractedAsset(a.id, {
      description: p.text,
      description_prev: a.description || '',
      gender: p.gender || a.gender,
      age: p.age_group || a.age,
      desc_audit: { version: assetDesc.DESC_SPEC_VERSION, ok: p.ok, reasons: p.reasons, manual: true, fallback: p.fallback, pending_confirm: p.pending_confirm },
    });
    ok(res, { applied: true, asset: updated, before: a.description || '', after: p.text });
  });
  router.post('/extracted-assets/redescribe-batch', (req, res) => {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    const projectId = b.projectId ? String(b.projectId) : '';
    let targets = ids.length
      ? ids.map((id) => S.getExtractedAsset(id)).filter(Boolean)
      : (projectId ? S.listExtractedAssets(projectId) : []);
    targets = targets.filter((x) => x && x.type === '人物' && x.variant_type !== 'derivative');
    if (!b.includeClean) {
      targets = targets.filter((x) => {
        const v = assetDesc.validateDescription(x.description || '', { name: x.name, gender: x.gender, age: x.age });
        return !v.ok;
      });
    }
    const items = targets.map((x) => {
      const p = proposeCleanDescription(x);
      return { id: x.id, name: x.name, before: x.description || '', after: p.text, fallback: p.fallback, pending_confirm: p.pending_confirm };
    });
    if (!b.apply) {
      return ok(res, { preview: true, count: items.length, items });
    }
    for (const it of items) {
      S.patchExtractedAsset(it.id, {
        description: it.after,
        description_prev: it.before,
        desc_audit: { version: assetDesc.DESC_SPEC_VERSION, ok: !it.fallback, manual: true, batch: true, fallback: it.fallback },
      });
    }
    ok(res, { applied: true, count: items.length, items });
  });
  router.delete('/extracted-assets/:id', (req, res) => {
    const r = S.deleteExtractedAsset(req.params.id);
    // 只删当前账号自己的资产：不存在/非本人一律 404，避免前端显示"删除成功"但数据还在。
    if (!r || r.deleted === false) return fail(res, '资产不存在', 404);
    res.json(r);
  });
  router.post('/extracted-assets/:id/create-variant', (req, res) => {
    const base = S.getExtractedAsset(req.params.id);
    if (!base) return fail(res, '资产不存在', 404);
    // 服务端强制「主版有图才能建变体」（2026-12-08 第二轮）：
    // 不能再基于变体建变体；主版无图时拒绝创建，避免产生孤儿变体。
    if (base.variant_type === 'derivative') {
      return fail(res, '不能再基于变体创建变体，请改用主版人物', 409, { code: 'variant_of_variant_forbidden' });
    }
    if (base.type === '人物' && !base.image_url && !base.remote_image_url) {
      return fail(res, '主版人物「' + (base.name || '') + '」尚未生成图片，请先生成主版图片，再建变体', 409, {
        code: 'variant_base_no_image', base_id: base.id,
        action: { label: '去生成主版图片', href: '/asset-gen?projectId=' + encodeURIComponent(base.project_id || pid(req) || '') },
      });
    }
    // 手动变体不能继承原版已经生成的图片/任务状态，否则新变体卡片会直接显示原版图，
    // 服装自然"没有变化"（2026-12-06 修复）。
    const clean = { ...base };
    for (const k of ['id', 'image_url', 'remote_image_url', 'task_id', 'task_phase',
      'task_message', 'task_error', 'status', 'edited_image_prompt', 'error',
      // 变体只保存可变部分：身份字段（性别/年龄/五官/脸型/发型/肤色/体型/标志特征）
      // 一律读主版，不再在变体上单独存储（2026-12-11）。
      'identity', 'identity_text', 'identity_fields', 'age', 'gender',
      'prompt_cleanup', 'base_updated', 'base_updated_at', 'base_updated_ref_image',
      // 单人参考图/比对结论/模型固定只属于各自资产，变体不能继承主版的这几项。
      'gen_model', 'gen_model_at', 'variant_face_check',
      'variant_ref_status', 'variant_ref_face_url', 'variant_ref_front_url',
      'variant_ref_note', 'variant_ref_verified_at', 'variant_ref_version', 'variant_ref_source_image']) delete clean[k];
    // 变体只描述「可变部分」（服饰/配饰/状态/妆容）。前端历史上把这段放在 image_prompt 里，
    // 部分调用方传 state_description / change，这里一并接受，避免落库成占位模板句。
    const custom = String(req.body?.image_prompt || req.body?.state_description || req.body?.change || '').trim();
    // 状态词校验：变体不得改五官、肤色基调、发型款式与颜色（改这些等于换人，必须走「新建身份版本」）。
    const forbid = custom.match(/换脸|改成另一张脸|换个人|换一个人|改脸型|换脸型|换发型|改发型|剪短|剃|染成|染发|烫成|整容/);
    if (forbid) {
      return fail(res, `变体不能修改「${forbid[0]}」：脸型、五官、肤色与发型属于主版身份，只能换服饰与状态。如需换发型/换脸，请新建一个身份版本（新的主版人物）。`, 409, {
        code: 'variant_identity_conflict', conflict: forbid[0],
      });
    }
    if (base.type === '人物' && !custom) {
      return fail(res, '请写明这个变体换什么服饰或处于什么状态（例如：换穿丝质睡袍 / 白衬衫被雨水打湿）', 400, {
        code: 'variant_state_required',
      });
    }
    // 主版描述里若含「遮住脸的临时状态」（面膜/口罩/面罩/绷带缠脸），
    // 变体只有两条路：继承→脸上还贴着面膜；不继承→脸必然走形。
    // 这种情况要求先整理主版描述并重生成主版，再建变体（不改主版数据，只提示）。
    if (base.type === '人物' && req.body?.allow_base_state !== true) {
      const faceCover = String(base.description || base.image_prompt || '').match(/面膜|面罩|口罩|面具|绷带缠(?:着)?脸|纱布覆(?:盖)?面/);
      if (faceCover) {
        return fail(res, '主版描述里有「' + faceCover[0] + '」这类遮住脸的临时状态，变体要么继续贴着它、要么脸必然变样（这是「变体不像主版」的主要原因）。请先在主版把这类临时状态从描述里去掉并重新生成主版图，再创建变体。', 409, {
          code: 'variant_base_state_conflict', conflict: faceCover[0], base_id: base.id,
          action: { label: '去编辑主版描述', href: '/asset-gen?projectId=' + encodeURIComponent(base.project_id || pid(req) || '') },
        });
      }
    }
    const wardrobe = String(base.wardrobe || base.wardrobe_text || '').trim()
      || extractWardrobeText(base.image_prompt || base.description);
    const stateText = custom;
    // 名称默认用「人物（具体服饰）」：林菲（吊带裙），而不是沿用主版名或笼统的「换装」
    const autoLabel = base.type === '人物' ? variantOutfitLabel(custom) : '';
    const typedName = String(req.body?.name || '').trim();
    const autoName = autoLabel && autoLabel !== '换装' ? `${base.name}（${autoLabel}）` : base.name;
    const finalName = (!typedName || typedName === String(base.name).trim()) ? autoName : typedName;
    const draft = {
      id: S.uid('asset_'),
      type: base.type,
      name: finalName,
      description: withVariantBasePrefix(base.name, custom || ''),
      wardrobe,
      variant_type: 'derivative',
      variant_of: base.id,
      identity_source: base.id,
      variant_schema: 2,
      variant_label: (autoLabel && autoLabel !== '换装') ? autoLabel
        : (custom ? (custom.slice(0, 12) + (custom.length > 12 ? '…' : '')) : '变体'),
      state_description: stateText,
    };
    // 变体提示词由服务端拼装：风格前缀 + 主版身份逐字复制 + 可变服饰/状态
    draft.image_prompt = base.type === '人物'
      ? assetPrompt.composeVariantPrompt(base, draft, {
        template: projectPromptTemplate(base.project_id || pid(req), '人物'),
      }).prompt
      : buildVariantPrompt(base.name, wardrobe, stateText, '');
    const variantProjectId = String(base.project_id || pid(req) || '').trim();
    if (!variantProjectId) {
      return fail(res, '缺少项目归属，无法创建变体', 400, { code: 'variant_project_missing' });
    }
    const v = S.upsertExtractedAsset(variantProjectId, {
      ...clean,
      ...draft,
      episodes: req.body?.episodes || base.episodes,
    });
    ok(res, { asset: v });
  });

  // ---------- 资产库 ----------
  router.get('/asset-library', (req, res) => res.json(S.listAssetLibrary(req.query.group)));
  router.get('/asset-library/categories', (req, res) => res.json(S.libraryCategories(req.query.group)));
  router.post('/asset-library/upload', upload.single('file'), (req, res) => {
    if (!req.file) return fail(res, '缺少文件');
    const url = saveUpload(req.file, uploadDir);
    const item = S.addToLibrary({
      name: req.body?.name || decodeUploadName(req.file.originalname), url,
      group: req.body?.group || '人物', category: req.body?.category || '未分类',
    });
    ok(res, { item });
  });
  router.post('/asset-library/add-from-project', (req, res) => {
    const a = S.getExtractedAsset(req.body?.extracted_asset_id);
    const item = S.addToLibrary({
      name: a?.name || '未命名', url: a?.image_url || '',
      group: a?.type || '人物', category: req.body?.category || '未分类',
      source_asset_id: req.body?.extracted_asset_id,
    });
    ok(res, { item });
  });
  router.post('/asset-library/use', (req, res) => {
    const lib = S.listAssetLibrary().find((x) => x.id === req.body?.lib_id);
    const a = S.patchExtractedAsset(req.body?.extracted_asset_id, { image_url: lib?.url || '' });
    ok(res, { image_url: lib?.url || '', asset_id: req.body?.extracted_asset_id, asset: a });
  });
  router.delete('/asset-library/:id', (req, res) => res.json(S.removeFromLibrary(req.params.id)));

  // ---------- 资源 ----------
  router.get('/assets', (req, res) => res.json(S.listAssets(pid(req), Number(req.query.limit) || 200)));
  router.post('/assets/upload', upload.single('file'), (req, res) => {
    if (!req.file) return fail(res, '缺少文件');
    // 同 upload-asset-image：multipart 处理完可能丢 AsyncLocalStorage 上下文，显式带回账号再落库
    const user = requestContext.currentUser() || S.session() || null;
    const accId = req.accountId || (user && user.account_id);
    const doUpload = () => {
      try {
        const a = S.addAsset({ project_id: pid(req), name: decodeUploadName(req.file.originalname), url: saveUpload(req.file, uploadDir), mime_type: req.file.mimetype });
        ok(res, { asset: a });
      } catch (e) {
        fail(res, '上传保存失败：' + (e.message || e), 500);
      }
    };
    if (accId) return requestContext.runWithUser({ account_id: accId }, doUpload);
    return doUpload();
  });
  // 原始二进制上传（预签名流程使用）：避免前端把裸文件发给只接受 multipart 的 /assets/upload。
  router.post('/assets/upload-raw', (req, res) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 300 * 1024 * 1024) { req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const buffer = Buffer.concat(chunks);
        if (!buffer.length) return fail(res, '缺少文件');
        const contentType = String(req.query.content_type || 'application/octet-stream');
        const name = decodeUploadName(req.query.filename || 'upload.bin');
        const ext = path.extname(name) || (contentType.startsWith('video/') ? '.mp4' : contentType.startsWith('audio/') ? '.mp3' : '.bin');
        const stored = crypto.randomBytes(12).toString('hex') + ext;
        fs.mkdirSync(uploadDir, { recursive: true });
        fs.writeFileSync(path.join(uploadDir, stored), buffer);
        const url = `/static/${stored}`;
        const a = S.addAsset({ project_id: pid(req), name, url, mime_type: contentType });
        ok(res, { asset: a, file_url: url, url });
      } catch (error) {
        fail(res, '上传失败：' + (error.message || error), 500);
      }
    });
    req.on('error', () => fail(res, '上传失败'));
  });
  router.post('/assets/from-url', (req, res) => {
    const a = S.addAsset({ project_id: pid(req), name: req.body?.name || '远程素材', url: req.body?.url || req.body?.bfs_url || '', mime_type: req.body?.mime_type });
    ok(res, { asset: a, media_probe: a.media_probe });
  });
  router.post('/upload-asset-image/:id', upload.single('file'), (req, res) => {
    if (!req.file) return fail(res, '缺少文件');
    // multer 异步处理完文件后，请求上下文（AsyncLocalStorage）可能已丢失，
    // 导致 patchExtractedAsset 里的 currentAccountId() 取不到当前账号、UPDATE 命中 0 行，
    // 表现就是「上传后图片当场显示，一刷新就没了」。这里显式取一次账号再回到该上下文执行。
    const user = requestContext.currentUser() || S.session() || null;
    const accId = req.accountId || (user && user.account_id);
    const doUpload = () => {
      try {
        const url = saveUpload(req.file, uploadDir);
        const saved = S.patchExtractedAsset(req.params.id, {
          image_url: url,
          status: 'done',
          image_updated_at: new Date().toISOString(),
        });
        if (!saved) {
          // 不再静默成功：资产不存在或不属于当前账号时必须让用户看到失败
          return fail(res, '资产不存在或无权访问，上传未保存', 404, { asset_id: req.params.id });
        }
        ok(res, { image_url: url, asset_id: req.params.id });
      } catch (e) {
        fail(res, '上传保存失败：' + (e.message || e), 500);
      }
    };
    if (accId) return requestContext.runWithUser({ account_id: accId }, doUpload);
    return doUpload();
  });
  router.post('/upload/file-presign', (req, res) => {
    const name = req.query.filename || 'upload.bin';
    const contentType = String(req.query.content_type || 'application/octet-stream');
    const q = new URLSearchParams({ filename: String(name), content_type: contentType });
    ok(res, { upload_url: `/api/assets/upload-raw?${q.toString()}`, headers: { 'Content-Type': contentType } });
  });
  router.get('/image/download', (req, res) => {
    const url = req.query.url || '';
    if (!url) return fail(res, '缺少 url');
    if (/^https?:\/\//.test(url)) return res.redirect(url);
    const f = path.join(uploadDir, path.basename(decodeURIComponent(url)));
    if (fs.existsSync(f)) return res.sendFile(f);
    fail(res, '文件不存在', 404);
  });

  // ---------- 生成接口（核心：走自有 API）----------
  function pickModel(body, fallbackKind) {
    return body?.model || body?.image_model || body?.imageModel || body?.model_id || null;
  }

  // 站位图统一追加后台可配置的「站位图模板」（asset_image_station），
  // 与人物/场景/道具资产图保持一致：后台改模板即可生效，无需改前端。
  // 站位参考图硬上限：即使模型标称支持更多，也按 9 张提交，避免超限整张失败。
  const STATION_MAX_REFERENCE_IMAGES = 9;
  // 站位参考图：资产原图是「三视图 / 四宫格」拼图时，模型会把多格、多人复制进画面。
  // 这里把人物换成「站位用单人参考图」、场景换成左上格，并缓存到 station_ref_url；
  // 单人图必须由视觉模型定位 + 校验（裁出来只有一个人），校验不过就回退整张设定图。
  async function swapStationRefCrops(urls, projectId, options = {}) {
    const list = S.listExtractedAssets(projectId) || [];
    const out = [];
    for (const raw of urls) {
      const u = String(raw || '');
      const asset = list.find((a) => a && (String(a.image_url || '') === u || String(a.station_ref_url || '') === u));
      if (!asset || (asset.type !== '人物' && asset.type !== '场景')) { out.push(u); continue; }
      let refUrl = '';
      if (asset.station_ref_status === 'single' || asset.station_ref_status === 'single_scene') {
        refUrl = String(asset.station_ref_url || '');
      }
      if (!refUrl) {
        const r = asset.type === '人物'
          ? await stationRefImage.ensureSingleSubjectRef(db, log, asset)
          : await stationRefImage.ensureSceneStationRef(db, log, asset);
        refUrl = String((r && r.url) || '');
      }
      out.push(refUrl || u);
    }
    return out;
  }

  // 被判「疑似不一致/不一致」的变体，不作为下游（站位/分镜/视频）默认参考：
  // 自动改用主版图（只换参考图，不改任何资产数据；用户手动核对通过后恢复）。
  function preferBaseImageForFlaggedVariant(asset) {
    try {
      if (!asset || asset.type !== '人物' || asset.variant_type !== 'derivative') return null;
      if (!variantFace.blockedForDownstream(asset)) return null;
      const base = asset.variant_of ? S.getExtractedAsset(asset.variant_of) : null;
      const url = base && (base.image_url || base.remote_image_url);
      return url ? String(url) : null;
    } catch (_) { return null; }
  }

  // 前端对 data:image 参考图只回传 asset://<id>，避免几 MB×N 的 base64 撑爆请求体。
  // 这里按 id 回查项目资产 / 资产库，还原真实图片地址（data URL 也原样返回）。
  async function resolveImageRefUrls(refs) {
    const out = [];
    for (const ref of (Array.isArray(refs) ? refs : []).filter(Boolean)) {
      const raw = String(ref).trim();
      if (!raw) continue;
      const m = raw.match(/^asset:\/\/(.+)$/);
      if (!m) {
        out.push(await providerSafeRefUrl(raw));
        continue;
      }
      const id = decodeURIComponent(m[1]);
      let url = '';
      try {
        const asset = S.getExtractedAsset(id);
        if (asset?.image_url) url = preferBaseImageForFlaggedVariant(asset) || asset.image_url;
        if (!url) {
          const lib = S.listAssetLibrary().find((x) => String(x.id) === id);
          if (lib?.url) url = lib.url;
        }
        if (!url) {
          const own = S.getAsset(id);
          if (own?.url) url = own.url;
        }
      } catch (_) {}
      if (url) out.push(await providerSafeRefUrl(url));
    }
    return out.filter(Boolean);
  }
  // 变体必须在原版图上做图生图：服务端兜底注入原版图，
  // 防止前端漏传 ref_urls 时退化成纯文生图（人物长相就会变）。
  async function ensureVariantBaseRef(assetId, refs) {
    const out = Array.isArray(refs) ? refs.filter(Boolean).slice() : [];
    const a = assetId ? S.getExtractedAsset(assetId) : null;
    if (!a || a.variant_type !== 'derivative') return out;
    let base = a.variant_of ? S.getExtractedAsset(a.variant_of) : null;
    // 历史/异常数据缺 variant_of：按 variant_of_name 找回原版，
    // 保证变体生图仍然以原版图为参考图（否则会退化成纯文生图、脸不像）。
    if (!base) {
      const nm = String(a.variant_of_name || a.base_name || '').trim() || baseNameFromVariantName(a.name);
      if (nm) {
        try {
          base = (S.listExtractedAssets(a.project_id) || []).find((x) => x && x.type === a.type
            && x.variant_type !== 'derivative' && String(x.name || '').trim() === nm) || null;
        } catch (_) { base = null; }
      }
    }
    const url = base && base.image_url;
    if (!url) return out;
    const safe = await providerSafeRefUrl(url);
    if (safe && !out.includes(safe)) out.unshift(safe);
    return out;
  }

  function stationPromptWithTemplate(prompt, override) {
    const base = String(prompt || '').trim();
    // 单画面约定改为正向写法：不再提「多视角拼图」，避免给模型「同一人出现多次」的暗示。
    const SINGLE_FRAME = stationPrompt.SINGLE_FRAME_DIRECTIVE;
    if (override) return base + '\n' + SINGLE_FRAME;
    // 后台可在提示词模板板块修改 code=station_generation_logic（生成逻辑框架），
    // 与 asset_image_station（画质/风格约束）叠加：逻辑框架在前，风格约束在后。
    // 两者都有硬编码兜底；模板删了或没下发，功能照常运行。
    const logicTpl = remoteConfig.getPrompt('station_generation_logic', '');
    const styleTpl = remoteConfig.getTemplate('station', promptContracts.ASSET_IMAGE_TEMPLATES.station || '');
    const parts = [base, SINGLE_FRAME];
    if (logicTpl && !base.includes(String(logicTpl).slice(0, 12))) parts.push(String(logicTpl).trim());
    if (styleTpl && !base.includes(String(styleTpl).slice(0, 12))) parts.push(String(styleTpl).trim());
    return parts.filter(Boolean).join('\n');
  }

  // 站位参考图在提示词里的「文件N是谁」声明依赖真实上传顺序：
  // 前端可能带 ref_urls（asset://id 或 /static 地址），后台自动继续时可能不带，
  // 这里统一还原成「第几张 = 哪个资产」，编号与实际提交顺序严格一一对应。
  function stationRefAssetOf(raw, projectAssets) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const m = s.match(/^asset:\/\/(.+)$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const hit = projectAssets.find((a) => String(a && a.id) === id);
      if (hit) return hit;
      try { return S.getExtractedAsset(id); } catch (_) { return null; }
    }
    return projectAssets.find((a) => a && (String(a.image_url || '') === s
      || String(a.station_ref_url || '') === s)) || null;
  }
  function stationSubmittedRefs(rawRefs, projectId, dbAsset) {
    let projectAssets = [];
    try { projectAssets = S.listExtractedAssets(projectId) || []; } catch (_) { projectAssets = []; }
    const list = Array.isArray(rawRefs) ? rawRefs : [];
    if (list.length) {
      return list.map((raw, i) => {
        const asset = stationRefAssetOf(raw, projectAssets);
        return {
          index: i + 1, asset,
          name: String((asset && asset.name) || '').trim(),
          type: String((asset && asset.type) || '').trim(),
          url: String(raw || '').trim(),
        };
      });
    }
    // 没带 ref_urls：退回 manifest 的结构化参考图（顺序同为 场景→人物→道具）
    try {
      const refs = (dbAsset ? buildStationManifest(dbAsset) : null)?.refs || [];
      return refs.map((r, i) => ({
        index: i + 1, asset: assetByIdSafe(r.asset_id),
        name: String(r.name || '').trim(), type: String(r.type || '').trim(),
        url: String(r.url || '').trim(),
      }));
    } catch (_) { return []; }
  }
  // 【本张站位图的人物与画面约束】块：文案由 stationPromptService 统一拼装
  // （人数 + 逐人对应 + 每人区分特征 + 每人只出现一次 + 延续只借空间不借脸）。
  // 文案全部由实际参考图推导，不绑定某一部剧的场景/角色。
  function stationRefConstraintBlock(entries, dbAsset, options = {}) {
    const refs = Array.isArray(entries) ? entries.filter(Boolean) : [];
    if (!refs.length) return { fileLine: '', block: '' };
    const fileLine = '文件' + refs.map((e, i) => `${i + 1}是${e.name || '参考图'}`).join('，文件') + '。';
    const chars = refs.filter((e) => e.type === '人物' && e.name);
    const props = refs.filter((e) => e.type === '道具' && e.name);
    const sceneRef = refs.find((e) => e.type === '场景' && e.name);
    const continuityRefs = refs.filter((e) => e.type === '人物站位' && e.name);
    // 场景参考图缺失时用剧本标题兜底，保证「场景以谁为准」始终有指向
    const sceneName = sceneRef ? sceneRef.name : String((dbAsset && dbAsset.ref_scene_name) || '').trim();
    const castEntries = chars.length
      ? chars.map((e) => ({ name: e.name, asset: e.asset || null, refIndex: e.index, single: !!e.single }))
      : (Array.isArray(dbAsset && dbAsset.ref_characters)
        ? dbAsset.ref_characters.map((n) => String(n || '').trim()).filter(Boolean)
          .map((name) => ({ name, asset: assetByNameSafe(dbAsset && dbAsset.project_id, name), refIndex: 0, single: false }))
        : []);
    const block = stationPrompt.buildStationDirective({
      cast: castEntries,
      scene: sceneName ? { name: sceneName, refIndex: sceneRef ? sceneRef.index : 0 } : null,
      props: props.map((e) => ({ name: e.name, refIndex: e.index })),
      continuity: continuityRefs.map((e) => ({ name: e.name, refIndex: e.index })),
      allowTwins: !!(dbAsset && dbAsset.allow_station_twins === true),
      enhance: options.enhance === true || !!(dbAsset && dbAsset.station_enhance_distinction === true),
    });
    // 否定句是否保留由 A/B 对照结果决定（na_config 逻辑项 station.face_wording）；
    // 默认只保留正向写法，因为该模型对否定句不敏感、写了也不起作用。
    let mode = 'positive';
    try { mode = String(remoteConfig.getLogic('station.face_wording', 'positive') || 'positive'); } catch (_) {}
    const extra = stationPrompt.wordingSuffix(mode);
    // 服装改写（描述原本是内衣/蕾丝等）仍逐人补充，避免照抄参考图被上游审核拒绝。
    const wardrobeLines = [];
    for (const e of chars) {
      const rawDesc = String((e.asset && e.asset.description) || '');
      const wardrobeRewritten = !!rawDesc && assetPrompt.desexualizeWardrobe(rawDesc) !== rawDesc;
      if (wardrobeRewritten) {
        wardrobeLines.push(`${e.name}在本张画面中必须着装完整：上装、下装、外套齐全，禁止内衣、内裤、蕾丝罩杯外露，禁止露脐与裸露肩背；服装以本段文字描述为准，参考图里的内衣/蕾丝/裸露造型替换为完整衣着。`);
      }
    }
    return { fileLine, block: [block, wardrobeLines.join('\n'), extra].filter(Boolean).join('\n') };
  }
  // 按名字在项目资产里找回人物（用于「没有人物参考图、但有出场名单」的降级情况）
  function assetByNameSafe(projectId, name) {
    const nm = normName(name);
    if (!nm) return null;
    try {
      return (S.listExtractedAssets(projectId) || []).find((a) => a && a.type === '人物' && normName(a.name) === nm) || null;
    } catch (_) { return null; }
  }

  // 真正提交一次资产生图（2026-12-08 第二轮 r1-4）：
  // 拼提示词 → 风格注入 → 调底层生图 → 写 job.response → patch 资产。
  // job 由调用方先建好；「首次提交」与「变体等待主版完成后自动继续」共用此函数，
  // 保证两条路径的提示词约束/时代注入/参考图处理完全一致。
  // 项目级模板（后台「生图提示词配置」按项目存储）：只取 default_prompt 作为版面模板，
  // style_prompt 一律不用——风格只认项目 style_snapshot，避免前端写死的风格段落混入。
  function projectPromptTemplate(projectId, type) {
    const fallback = type === '场景' ? assetPrompt.DEFAULT_SCENE_TEMPLATE
      : type === '道具' ? assetPrompt.DEFAULT_PROP_TEMPLATE : assetPrompt.DEFAULT_CHAR_TEMPLATE;
    try {
      const cfg = S.getPromptConfig(projectId) || {};
      const t = String((cfg[type] && cfg[type].default_prompt) || '').trim();
      if (t) return assetPrompt.stripStyleText(t).text || fallback;
    } catch (_) {}
    return fallback;
  }
  function assetByIdSafe(id) {
    if (!id) return null;
    try { return S.getExtractedAsset(id); } catch (_) { return null; }
  }
  // 读取时补「变体从主版继承身份」与「存量描述含场景/动作」标记。
  // 只影响接口响应，不改数据库里任何已有资产内容（2026-12-11）。
  function decorateAssetForClient(a, base) {
    if (!a) return a;
    const out = { ...a };
    // 站位图检测结论随资产一起下发（本人数据）；界面据此标「疑似重复面孔 / 人数不符 / 未检测」。
    if (a.type === '人物站位') {
      try {
        out.face_check = stationFace.faceSummary(a);
        out.face_blocked = stationFace.faceBlocked(a);
      } catch (_) {}
      out.allow_station_twins = a.allow_station_twins === true;
    }
    if (a.variant_type === 'derivative' && (a.variant_of || base)) {
      const b = base || null;
      if (b) {
        out.age = a.age || b.age || '';
        out.gender = a.gender || b.gender || '';
        out.base_name = b.name || '';
        out.identity_from_base = true;
        out.identity_text = a.identity_text || b.identity_text || '';
        // 历史/异常数据缺 variant_of：按名字找回原版后，把 id 一并下发给前端，
        // 让「变体在原版旁边」「自动引用原版图」照常工作（只改响应，不改库）。
        if (!out.variant_of) out.variant_of = b.id;
      }
    }
    if (a.type === '人物' && a.variant_type !== 'derivative') {
      const cleaned = assetPrompt.cleanCharacterText(`${a.image_prompt || ''}\n${a.description || ''}`);
      // 以实时校验结果为准，不再依赖旧 prompt_cleanup 标记（否则清理过的旧资产永远带红标）
      const vchk = assetDesc.validateDescription(String(a.description || ''), {
        name: a.name, gender: a.gender, age: a.age,
      });
      out.desc_flagged = !vchk.ok;
      out.desc_issues = vchk.reasons;
      if (out.desc_flagged) out.desc_flag_text = '描述含剧本原文/场景动作，建议重新整理';
      if (a.prompt_cleanup && a.prompt_cleanup.cleaned) {
        out.prompt_cleaned = true;
        out.prompt_cleaned_removed = a.prompt_cleanup.removed || [];
        out.prompt_cleaned_text = '已清理场景/动作描述';
      }
      // 存量扫描：用统一校验器判断 description 是否含剧本原文/场景/动作，只标记不改数据。
      try {
        const v = assetDesc.validateDescription(a.description || '', {
          name: a.name, gender: a.gender, age: a.age,
        });
        if (!v.ok) {
          out.desc_dirty = true;
          out.desc_issues = v.reasons.slice(0, 4);
          out.desc_flag_text = '描述含剧本原文/场景动作，建议重新整理';
        }
      } catch (_) {}
    }
    if (a.base_updated) out.base_updated_hint = '主版已更新，建议重新生成';
    return out;
  }
  function decorateAssetsForClient(rows) {
    const list = rows || [];
    const byId = new Map(list.map((a) => [String(a && a.id), a]));
    // 名字索引：variant_of 缺失时用 variant_of_name 找回原版（同类型、非变体）
    const byName = new Map();
    for (const a of list) {
      if (!a || !a.name || a.variant_type === 'derivative') continue;
      const key = String(a.type || '') + '|' + String(a.name).trim();
      if (!byName.has(key)) byName.set(key, a);
    }
    return list.map((a) => {
      if (!a) return a;
      let base = a.variant_of ? byId.get(String(a.variant_of)) : null;
      if (!base && a.variant_type === 'derivative') {
        const nm = String(a.variant_of_name || a.base_name || '').trim() || baseNameFromVariantName(a.name);
        if (nm) base = byName.get(String(a.type || '') + '|' + nm) || null;
      }
      return decorateAssetForClient(a, base);
    });
  }

  // 前端没选模型时 pickModel 返回空串，真正生效的是配置里的默认模型。
  // 变体要「与主版同一模型」，所以必须把实际生效的模型名解析出来，不能记成空。
  function effectiveImageModel(preferred) {
    const want = String(preferred || '').trim();
    try {
      const cfg = imageClient.getDefaultImageConfig(db, want, undefined, 'image');
      if (!cfg) return want;
      const models = Array.isArray(cfg.model) ? cfg.model : (cfg.model != null ? [cfg.model] : []);
      if (want && models.includes(want)) return want;
      return String(models[0] || want || '').trim();
    } catch (_) { return want; }
  }

  async function submitImageGeneration(b, projectId, job) {
    const storagePaths = imageStoragePaths();
    // 文本内容以数据库资产为唯一真相；前端只允许传 id/模型/尺寸等选择项，
    // 不再采信前端拼好的整段提示词（历史上前端会写死「3D国风动漫风格」）。
    const dbAsset = assetByIdSafe(b.id);
    const assetType = String((dbAsset && dbAsset.type) || b.asset_type || '');
    let refUrls = await ensureVariantBaseRef(b.id, await resolveImageRefUrls(b.ref_urls));
    // 前端漏传 / 后台自动继续时，站位图不能退化成纯文生图：按结构化参考图兜底注入，
    // 否则提示词里声明了「文件1是…」却没有图，模型只能凭空编人。
    if (assetType === '人物站位' && !refUrls.length && dbAsset) {
      try {
        const fallbackRefs = ((buildStationManifest(dbAsset) || {}).refs || [])
          .map((r) => String(r.url || '')).filter(Boolean).slice(0, STATION_MAX_REFERENCE_IMAGES);
        if (fallbackRefs.length) refUrls = await resolveImageRefUrls(fallbackRefs);
      } catch (e) {
        log.warnw?.('站位参考图兜底失败', { asset_id: b.id || null, error: e.message });
      }
    }
    // 站位参考图：人物用「站位用单人参考图」（从三视图设定图裁出的单人正视图，需视觉模型校验），
    // 场景用四宫格的左上格。整张多视图设定图会把「多视角」带成「多个人」，是重复面孔的主因。
    // 单人图裁不出来时自动回退整张设定图，并在提示词里声明「只用于参考外貌、只出现一次」。
    if (assetType === '人物站位' && refUrls.length) {
      try {
        refUrls = await swapStationRefCrops(refUrls, projectId, { assetType });
      } catch (e) {
        log.warnw?.('站位单人参考图替换失败，回退原图', { asset_id: b.id || null, error: e.message });
      }
    }
    if (assetType === '人物站位' && refUrls.length > STATION_MAX_REFERENCE_IMAGES) {
      log.errorw('站位参考图超过上限，已截断', {
        asset_id: b.id || null, count: refUrls.length, kept: STATION_MAX_REFERENCE_IMAGES,
      });
      refUrls = refUrls.slice(0, STATION_MAX_REFERENCE_IMAGES);
    }
    // 变体参考图（2026-12-17「变体与主版不是同一个人」修复）：
    // 只给整张多视图设定图时，模型分不清该抄哪一部分，常把脸重画成另一个人。
    // 这里在原图上另裁「面部特写」「正面全身」两张单人图（原图不动、不覆盖），
    // 逐张校验只有一个人；校验失败就不使用，回退整张设定图。
    const isVariantCharacter = assetType === '人物'
      && String((dbAsset && dbAsset.variant_type) || b.variant_type || '').trim() === 'derivative';
    let variantBaseAsset = null;
    let variantRefInfo = null;
    if (isVariantCharacter) {
      try {
        variantBaseAsset = assetByIdSafe(String((dbAsset && dbAsset.variant_of) || b.variant_of || '')) || null;
      } catch (_) { variantBaseAsset = null; }
      const refMode = String(b.variant_ref_mode || '').trim()
        || String(remoteConfig.getLogic('variant.ref_mode', '') || '').trim() || 'face_front';
      variantRefInfo = { mode: refMode, status: 'sheet', face_url: '', front_url: '' };
      if (refMode !== 'sheet' && variantBaseAsset && variantBaseAsset.image_url) {
        try {
          const crop = await stationRefImage.ensureVariantRefs(db, log, variantBaseAsset);
          variantRefInfo = {
            mode: refMode, status: crop.status,
            face_url: crop.faceUrl || '', front_url: refMode === 'face_front' ? (crop.frontUrl || '') : '',
          };
          if (crop.status !== 'ok') {
            log.warnw?.('变体单人参考图不可用，回退整张设定图', { asset_id: b.id || null, reason: crop.note });
          }
          for (const u of [variantRefInfo.face_url, variantRefInfo.front_url]) {
            if (u && !refUrls.includes(u)) refUrls.push(u);
          }
        } catch (e) {
          log.warnw?.('变体参考图裁剪失败，回退整张设定图', { asset_id: b.id || null, error: e.message });
        }
      }
    }
    // 风格由服务端统一拼装：用户手写提示词只追加，不覆盖风格前缀
    let rawPrompt = '';
    let cleanupInfo = { cleaned: false, removed: [] };
    if (assetType === '人物站位') {
      const src = String((dbAsset && (dbAsset.image_prompt || dbAsset.description))
        || b.image_prompt || b.prompt || b.asset_name || '');
      const override = (dbAsset && dbAsset.station_prompt_override) || b.station_prompt_override;
      // 剔除「第N集 / 出场人物：/ 画面：」这类内部标签；站位与机位信息保留（站位图必需）。
      const planText = String((dbAsset && dbAsset.station_plan) || '').trim();
      let body = stationPrompt.sanitizeStationBody(assetPrompt.stripStyleText(src).text);
      if (planText && !/机位|轴线|走位/.test(body)) body = [planText, body].filter(Boolean).join('\n');
      // 参考图张数以真正提交的为准（可能被上限截断），编号始终跟 ref_urls 顺序对齐。
      // 一张图都没带上时不写「文件N」声明，避免提示词指向不存在的参考图。
      let entries = refUrls.length ? stationSubmittedRefs(b.ref_urls, projectId, dbAsset) : [];
      if (refUrls.length && entries.length > refUrls.length) entries = entries.slice(0, refUrls.length);
      // 真正提交的顺序（可能被单人图替换过），用它判断每一张参考图是不是「单人图」。
      const singleUrls = new Set(refUrls.map((u) => String(u || '')));
      entries = entries.map((e, i) => {
        const submitted = String(refUrls[i] || '');
        const asset = e.asset;
        return {
          ...e,
          single: !!(asset && asset.station_ref_url && String(asset.station_ref_url) === submitted),
          url: submitted || e.url,
        };
      });
      const framed = stationRefConstraintBlock(entries, dbAsset, {
        enhance: b.enhance_distinction === true || (dbAsset && dbAsset.station_enhance_distinction === true),
      });
      const parts = [];
      if (framed.fileLine && !/文件\s*1\s*是/.test(body)) parts.push(framed.fileLine);
      parts.push(body);
      if (framed.block && body.indexOf('【本张站位图的人物与画面约束】') < 0) parts.push(framed.block);
      rawPrompt = stationPromptWithTemplate(parts.filter(Boolean).join('\n'), override);
      const edited = String((dbAsset && dbAsset.edited_image_prompt) || '').trim();
      if (edited) rawPrompt += '\n' + assetPrompt.stripStyleText(edited).text;
    } else if (assetType === '人物') {
      const template = projectPromptTemplate(projectId, '人物');
      const editedPrompt = String((dbAsset && dbAsset.edited_image_prompt) || '').trim();
        if (editedPrompt) {
          // 人物也支持自定义出图提示词（对齐梦漫：提示词单独一栏，可改、自动保存、出图直接用它）
          rawPrompt = [assetPrompt.stripStyleText(editedPrompt).text, template].filter(Boolean).join('\n');
        } else if (dbAsset && dbAsset.variant_type === 'derivative') {
        // 变体：身份逐字复制主版，只允许改服饰/状态；身份字段不读变体自身。
        const baseAsset = variantBaseAsset || assetByIdSafe(dbAsset.variant_of);
        // 单人参考图在真实提交顺序里的编号（编辑底图=参考图1，其后按 refUrls 顺序）
        const refNoOf = (u) => (u ? refUrls.indexOf(u) + 1 : 0);
        const composed = assetPrompt.composeVariantPrompt(baseAsset, dbAsset, {
          template,
          faceRefNo: variantRefInfo ? refNoOf(variantRefInfo.face_url) : 0,
          frontRefNo: variantRefInfo ? refNoOf(variantRefInfo.front_url) : 0,
          // 评测用开关：variant_identity=false 可复现修复前的「只给整张设定图 + 不逐字沿用身份」
          includeIdentity: b.variant_identity !== false,
        });
        rawPrompt = composed.prompt;
        cleanupInfo = { cleaned: composed.cleaned, removed: composed.removed };
      } else {
        const composed = assetPrompt.composeCharacterPrompt(dbAsset || b, { template });
        rawPrompt = composed.prompt;
        cleanupInfo = { cleaned: composed.cleaned, removed: composed.removed };
      }
    } else {
      // 场景 / 道具 / 其它：描述保留，但剔除历史风格段与前端模板，由服务端补模板。
      const src = String((dbAsset && (dbAsset.image_prompt || dbAsset.description))
        || b.image_prompt || b.prompt || b.asset_name || '');
      const edited = String((dbAsset && dbAsset.edited_image_prompt) || '').trim();
      const template = projectPromptTemplate(projectId, assetType);
      rawPrompt = [
        assetPrompt.stripStyleText(src).text,
        template,
        edited ? assetPrompt.stripStyleText(edited).text : '',
      ].filter(Boolean).join('\n');
    }
    // 场景资产必须纯空镜；道具只画本体（单张/批量/自动继续三处统一）。
    if (assetType === '场景' && !/无人物|空镜|无需人物/.test(rawPrompt)) {
      rawPrompt = rawPrompt.replace(/[。.]?$/, '') + '，纯空镜环境画面，画面内不出现任何人物、人影、人物剪影或手部特写，只表现空间结构与陈设';
    }
    // 场景同样吃地域口径：欧美剧本不要画成中式厅堂/亚洲街景，反之亦然（2026-12-22）。
    const assetRegion = assetType === '场景' ? detectStoryRegion(projectId, rawPrompt) : 'unknown';
    if (assetType === '场景' && assetRegion === 'west') {
      rawPrompt = rawPrompt.replace(/[。.]?$/, '') + '，欧美（西式）建筑与室内风格：石材立面、拱窗、壁炉、深色木作与西式家具，符合欧美生活场景，避免中式院落、格窗与亚洲街景';
    } else if (assetType === '场景' && assetRegion === 'east') {
      rawPrompt = rawPrompt.replace(/[。.]?$/, '') + '，东亚（中式/亚洲）建筑与室内风格，符合中国或东亚生活场景';
    }
    if (assetType === '道具' && !/无人物|不出现任何人物/.test(rawPrompt)) {
      rawPrompt = rawPrompt.replace(/[。.]?$/, '') + '，画面内不出现任何人物、人影、人物剪影、手部特写或人物身体部位，只表现道具本体的结构与细节';
    }
    let eraInfo = { era: 'unknown', negative: '' };
    if (assetType === '人物') {
      const eraOut = eraSafeCharacterPrompt(projectId, rawPrompt);
      rawPrompt = eraOut.prompt;
      eraInfo = eraOut;
    }
    let styledOut;
    if (assetType === '道具' || assetType === '场景') {
      // 道具/场景走类型专用风格：不使用人物定妆照、皮肤毛孔、发丝、体态这类前缀。
      const p = projectId ? S.getProject(projectId) : null;
      const proj = p ? { ...p, ...(p.creative || {}) } : {};
      const composed = styleService.composeAssetPrompt(proj, assetType, rawPrompt);
      styledOut = {
        prompt: composed.prompt,
        negative_prompt: composed.negative_prompt,
        warnings: composed.warnings,
        meta: { style_key: composed.style.key, style_name: composed.style.name, purpose: 'asset_' + assetType },
      };
      // 兜底：后台风格档案若仍带人物定妆词，再做一次整句改写（配置热更新时也能兜住）。
      if (assetType === '道具') styledOut.prompt = propSafeStylePrompt(styledOut.prompt);
      else styledOut.prompt = sceneSafeStylePrompt(styledOut.prompt);
      if (assetType === '场景' && assetRegion === 'west') {
        styledOut.negative_prompt = [styledOut.negative_prompt, '中式建筑, 中国风室内, 中式院落, 亚洲街景, chinese architecture, asian interior, chinese courtyard'].filter(Boolean).join(', ');
      } else if (assetType === '场景' && assetRegion === 'east') {
        styledOut.negative_prompt = [styledOut.negative_prompt, '欧式建筑, 西式室内, 欧美街景, european architecture, western interior'].filter(Boolean).join(', ');
      }
    } else {
      styledOut = styled('asset', projectId, rawPrompt);
    }
    if (eraInfo.negative) {
      styledOut.negative_prompt = [styledOut.negative_prompt, eraInfo.negative].filter(Boolean).join(', ');
    }
    try {
      log.info('资产生图地域口径', {
        asset_id: b.id || null,
        asset_type: assetType,
        region: assetType === '人物' ? (eraInfo.region || 'unknown') : assetRegion,
      });
    } catch (_) {}
    let finalModel = effectiveImageModel(pickModel(b, 'image'));
    // 变体固定与主版同一模型：主版出图成功时会把实际模型记进资产的 gen_model，
    // 变体一律沿用，避免多通道调度把同一人物系列分到不同模型上（脸必然不一样）。
    let modelPin = null;
    if (isVariantCharacter) {
      const pinnedModel = String((variantBaseAsset && variantBaseAsset.gen_model) || '').trim();
      if (pinnedModel && pinnedModel !== finalModel) {
        modelPin = { requested: finalModel || '', used: pinnedModel };
        finalModel = pinnedModel;
      }
    }
    // 站位图常引用人物资产图，而上游对内衣/裸露极敏感（站位7 曾被 400 拒）。
    // 文字侧已把内衣改写为家居服，这里再补负向词，避免模型照抄参考图里的暴露造型。
    const stationSafeNegative = assetType === '人物站位'
      ? 'underwear, lingerie, bra, panties, revealing clothes, cleavage, nudity, nude, sexual pose' : '';
    // 人物变体：把原版定妆图作为「编辑底图」，走 /images/edits 只改服饰，避免脸被重画。
    let editBase = '';
    if (isVariantCharacter) {
      editBase = String((variantBaseAsset && variantBaseAsset.image_url) || refUrls[0] || '').trim();
    }
    // 参考图预检（变体）：主版图必须真实可读，否则直接失败并退款，
    // 绝不静默退化成「纯文字生成」——那必然画出另一张脸。
    if (isVariantCharacter) {
      // 变体只支持「参考图编辑」能力（gpt-image 系列）。换到不支持的模型就等于纯文生图，
      // 同一人物必然走形：这里直接拦住并说明原因，不扣费也不静默降级。
      if (!/gpt-image/i.test(String(finalModel || ''))) {
        const err = new Error('变体只能用支持参考图编辑的模型（当前模型「' + (finalModel || '默认') + '」不支持），已停止生成，避免生成出与主版不一致的人物');
        err.code = 'VARIANT_MODEL_UNSUPPORTED';
        err.status = 409;
        throw err;
      }
      const baseUrl = String((variantBaseAsset && (variantBaseAsset.image_url || variantBaseAsset.remote_image_url)) || '');
      const absBase = baseUrl ? stationRefImage.localPathOf(baseUrl) : '';
      const readable = !!(baseUrl && ((absBase && fs.existsSync(absBase)) || /^https?:/i.test(baseUrl)));
      if (!readable) {
        const err = new Error('参考图读取失败（主版「' + String((variantBaseAsset && variantBaseAsset.name) || '') + '」的图片不可读），已停止生成，避免生成出与主版不一致的人物');
        err.code = 'VARIANT_REF_UNREADABLE';
        err.status = 409;
        throw err;
      }
    }
    // 一图一扣：先扣费再提交，余额不足直接拦住（避免"出图了却没扣费"的历史漏洞）。
    // 扣费凭据用 job.id，重试/轮询复用同一条记录；失败/取消/超时在 reconcile 与 catch 里退款。
    const pay = S.chargeImageCredits(job.id, ASSET_IMAGE_CREDITS, `资产生图扣费（${finalModel || 'default'}）`, projectId);
    if (!pay.ok) {
      const err = new Error(pay.insufficient
        ? `积分不足：本次需要 ${pay.needed} 积分，当前余额 ${pay.balance}`
        : (pay.error || '扣费失败'));
      err.code = pay.insufficient ? 'INSUFFICIENT_CREDITS' : 'CHARGE_FAILED';
      err.status = pay.insufficient ? 402 : 500;
      throw err;
    }
    let result;
    try {
      result = await imageClient.createAndGenerateImage(db, log, {
        drama_id: 0,
        prompt: styledOut.prompt,
        model: finalModel,
        size: b.size || '1024x1024',
        user_negative_prompt: [styledOut.negative_prompt, stationSafeNegative, b.negative_prompt || b.user_negative_prompt ||
          remoteConfig.getPrompt('image_negative_prompt', remoteConfig.getLogic('image.negative_prompt', ''))]
          .filter(Boolean).join(', ') || undefined,
        reference_image_urls: refUrls,
        files_base_url: storagePaths.filesBaseUrl,
        storage_local_path: storagePaths.storageLocalPath,
        edit_input_image: editBase || undefined,
        // 变体必须走参考图编辑：编辑失败时直接失败并退款，不允许退回纯文生图。
        require_edit: isVariantCharacter,
      });
    } catch (e) {
      // 已扣费但没提交成功：立即退款，任何调用方（单张/批量/站位自动补图）都适用。
      try { S.refundImageCredits(job.id, '生图提交失败退款'); } catch (_) {}
      throw e;
    }
    const genId = result?.id || null;
    // 证据链：记录这次真正发给模型的内容（仅管理员可查）
    promptAudit.record(db, log, {
      account_id: requestContext.currentAccountId(), project_id: projectId,
      asset_id: b.id || '', asset_type: assetType,
      asset_name: String((dbAsset && dbAsset.name) || b.asset_name || ''),
      job_id: job && job.id, purpose: 'asset',
      style_key: styledOut.meta && styledOut.meta.style_key,
      style_name: styledOut.meta && styledOut.meta.style_name,
      style_source: styledOut.meta && (styledOut.meta.from_snapshot ? 'snapshot' : 'project_or_config'),
      ratio: styledOut.meta && styledOut.meta.ratio,
      model: finalModel || '', provider: '', size: b.size || '1024x1024',
      prompt: styledOut.prompt, negative_prompt: styledOut.negative_prompt,
      ref_count: refUrls.length,
      // 参考图解析后是几 MB 的 data URL，直接落库会让审计表单行 7~13MB、把库撑到数 GB；
      // 审计只记可读的来源（路径），内联图片统一记成占位符。
      ref_ids: refUrls.map((u) => (/^data:/i.test(String(u)) ? '[inline-image]' : String(u))), cleaned: cleanupInfo.cleaned, removed: cleanupInfo.removed,
      config_version: `skill_asset=${remoteConfig.getPrompt('asset_extract_system', '') ? 'db' : 'default'}`,
    });
    S.updateJob(job.id, {
      status: 'processing',
      response: {
        gen_id: genId, asset_id: b.id || null, raw: { id: genId, task_id: result?.task_id },
        style_injection: styledOut.meta, injected_prompt: styledOut.prompt, negative: styledOut.negative_prompt,
        model: finalModel || '', model_pin: modelPin, variant_ref: variantRefInfo,
        require_edit: isVariantCharacter,
      },
    });
    if (b.id) {
      try {
        S.patchExtractedAsset(b.id, {
          status: 'generating', task_id: job.id, task_phase: '排队提交',
          task_message: '任务已提交，正在生成图片', task_error: '',
          // 记下这次实际使用的模型，后续变体固定沿用同一模型（通道多模型混跑会让脸不一致）
          gen_model: finalModel || '',
          gen_model_at: new Date().toISOString(),
        });
      } catch (_) {}
    }
  }

  // 主版是否仍在生成/排队中（用于变体"等待主版"判定）。
  // 双重判定：资产 status=generating 且 job 未终态；或近 30 分钟内有活跃的 asset_image job。
  // 加时间窗避免历史僵尸 processing job 让变体永久等待。
  function baseGeneratingOrQueued(baseId) {
    const a = S.getExtractedAsset(baseId);
    if (a && a.status === 'generating' && a.task_id) {
      const aj = S.getJob(a.task_id);
      if (!aj || !['done', 'failed', 'cancelled'].includes(String(aj.status))) return true;
    }
    try {
      const cut = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const rows = db.prepare("SELECT 1 FROM na_jobs WHERE kind='asset_image' AND status IN ('processing','waiting_base') AND created_at>=? AND json_extract(request,'$.id')=? LIMIT 1")
        .all(cut, baseId);
      if (rows.length) return true;
    } catch (_) {}
    return false;
  }
  // 变体依赖主版的状态：waiting（主版生成中，变体等待）/ base_failed（主版失败）/ ready（主版有图或无需等待）。
  function variantWaitState(assetId) {
    if (!assetId) return { waiting: false };
    const a = S.getExtractedAsset(assetId);
    if (!a || a.variant_type !== 'derivative') return { waiting: false };
    const base = a.variant_of ? S.getExtractedAsset(a.variant_of) : null;
    if (!base) return { waiting: false };
    if (base.image_url || base.remote_image_url) return { waiting: false };
    if (base.status === 'failed') return { waiting: false, base_failed: true, baseId: base.id, name: base.name };
    if (baseGeneratingOrQueued(base.id)) return { waiting: true, baseId: base.id, name: base.name };
    return { waiting: false };
  }
  // 依据主版资产 id 找到所有等待它的变体 job（status=waiting_base）。
  function waitingVariantsOf(baseId) {
    let rows = [];
    try {
      rows = db.prepare("SELECT id, project_id, request FROM na_jobs WHERE kind='asset_image' AND status='waiting_base'").all();
    } catch (_) { return []; }
    const out = [];
    for (const row of rows) {
      let b;
      try { b = JSON.parse(row.request || '{}'); } catch (_) { continue; }
      const a = b.id ? S.getExtractedAsset(b.id) : null;
      if (a && a.variant_of === baseId) out.push({ ...row, b });
    }
    return out;
  }
  // 主版生成成功 → 释放等待的变体，重新走真实提交（此时 ensureVariantBaseRef 能注入主版图）。
  async function releaseWaitingVariants(baseId) {
    for (const w of waitingVariantsOf(baseId)) {
      S.updateJob(w.id, { status: 'processing', response: {} });
      try {
        await submitImageGeneration(w.b, w.project_id, { id: w.id });
      } catch (e) {
        S.updateJob(w.id, { status: 'failed', error: e.message });
        if (w.b.id) { try { S.patchExtractedAsset(w.b.id, { status: 'failed', task_phase: '自动继续失败', task_error: e.message }); } catch (_) {} }
      }
    }
  }
  // 主版生成失败 → 等待的变体标记"主版失败，无法生成"。
  function failWaitingVariants(baseId, reason) {
    for (const w of waitingVariantsOf(baseId)) {
      S.updateJob(w.id, { status: 'failed', error: '主版失败，无法生成' });
      if (w.b.id) {
        try {
          S.patchExtractedAsset(w.b.id, {
            status: 'failed', task_phase: '主版失败，无法生成',
            task_message: '主版失败，无法生成', task_error: reason || '主版失败，无法生成',
          });
        } catch (_) {}
      }
    }
  }

  router.post('/generate-asset-image', asyncRoute(async (req, res) => {
    const b = req.body || {};
    const projectId = pid(req);
    // 没有资产 id / 资产不存在时不能提交生成：历史上会带着空 id 继续跑，
    // 白扣 2 积分并生成一张没有归属的图。
    if (!b.id) return fail(res, '缺少资产 id，未提交生成', 400, { code: 'asset_id_required' });
    const assetForGen = S.getExtractedAsset(String(b.id));
    if (!assetForGen) return fail(res, '资产不存在或不属于当前账号', 404, { code: 'asset_not_found' });
    if (projectId && assetForGen.project_id && String(assetForGen.project_id) !== String(projectId)) {
      return fail(res, '资产与项目不匹配', 400, { code: 'asset_project_mismatch' });
    }
    // 站位图必须有人物 / 场景参考资产；缺了就直接返回结构化错误，
    // 不再静默提交一张纯文本生图（用户看到"点了没反应"或凭空生成的图）。
    const blocked = stationBlockError(b.asset_type, b.id, projectId);
    if (blocked) return fail(res, blocked.error, 409, {
      code: blocked.code, missing_types: blocked.missing_types,
      no_image_types: blocked.no_image_types, reference_count: blocked.reference_count,
      action: blocked.action,
    });
    // 一张参考图都没传的站位图直接拒绝，避免静默退化成纯文本生图。
    const missingRefs = stationMissingRefsError(b, projectId);
    if (missingRefs) return fail(res, missingRefs.error, 409, {
      code: missingRefs.code, reference_count: 0, action: missingRefs.action,
    });
    // 变体生图强制主版有图（2026-12-08 第二轮），绕过前端直接调接口也拦住。
    const variantBlocked = variantBaseBlockError(b.id, projectId);
    if (variantBlocked) {
      // 主版正在生成中：变体进入"等待主版"状态，不立即调用生图，主版成功后自动继续。
      if (variantBlocked.code === 'variant_waiting_base') {
        const waitJob = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'waiting_base', request: b,
          response: { waiting_for: variantBlocked.base_id } });
        if (b.id) {
          try { S.patchExtractedAsset(b.id, { status: 'waiting_base', task_id: waitJob.id,
            task_phase: '等待主版', task_message: '主版生成完成后自动继续', task_error: '' }); } catch (_) {}
        }
        return ok(res, { ok: true, pending: true, task_id: waitJob.id, id: waitJob.id,
          image_url: null, asset_id: b.id || null, phase: 'waiting_base',
          message: variantBlocked.error, progress_percent: 0, waiting_for: variantBlocked.base_id });
      }
      return fail(res, variantBlocked.error, 409, {
        code: variantBlocked.code, base_id: variantBlocked.base_id, action: variantBlocked.action,
      });
    }
    // 延续上一张：引用的站位图还没出图 → 本张进入「等待前张站位」，上级完成后自动放行。
    const continuityGate = stationContinuityGateFor(b.id, projectId);
    if (continuityGate.waiting) {
      // 已经挂起过就直接复用那个任务，避免页面重试时重复建等待任务。
      let existingWait = null;
      try {
        existingWait = db.prepare("SELECT id FROM na_jobs WHERE kind='asset_image' AND status='waiting_station' AND json_extract(request,'$.id')=? ORDER BY created_at DESC LIMIT 1").get(b.id);
      } catch (_) {}
      if (existingWait) {
        return ok(res, {
          ok: true, pending: true, task_id: existingWait.id, id: existingWait.id, image_url: null,
          asset_id: b.id || null, phase: 'waiting_previous', progress_percent: 5,
          message: '等待上一张站位图「' + continuityGate.waiting.name + '」完成后自动继续',
          waiting_for: continuityGate.waiting.id, idempotent: true,
        });
      }
      const waitJob = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'waiting_station', request: b,
        response: { waiting_for: continuityGate.waiting.id } });
      try {
        S.patchExtractedAsset(b.id, { status: 'waiting_previous', task_id: waitJob.id,
          task_phase: '等待前张站位',
          task_message: '等待「' + continuityGate.waiting.name + '」完成后自动继续',
          task_error: '' });
      } catch (_) {}
      return ok(res, {
        ok: true, pending: true, task_id: waitJob.id, id: waitJob.id, image_url: null,
        asset_id: b.id || null, phase: 'waiting_previous', progress_percent: 5,
        message: '等待上一张站位图「' + continuityGate.waiting.name + '」完成后自动继续',
        waiting_for: continuityGate.waiting.id,
      });
    }
    // 幂等兜底：上一次响应丢在网关上时，前端重试不应再建第二个任务（重复扣费）。
    // 只看底层 image_generations 的真实状态；job.status 不会随生图完成更新，
    // 不能拿它判断，否则会把已完成/卡住的任务永远当成"排队中"。
    const existingAsset = b.id ? S.getExtractedAsset(b.id) : null;
    if (existingAsset && existingAsset.status === 'generating' && existingAsset.task_id) {
      const existingJob = S.getJob(existingAsset.task_id);
      const existingResult = existingJob ? resolveGenResult(existingJob) : null;
      const existingStatus = String(existingResult?.status || '');
      const existingActive = existingResult && !['done', 'completed', 'failed', 'cancelled'].includes(existingStatus);
      if (existingActive) {
        return ok(res, {
          ok: true, pending: true, task_id: existingAsset.task_id, id: existingAsset.task_id,
          image_url: null, asset_id: b.id,
          phase: existingStatus || 'processing',
          message: '已有生成任务正在排队，请勿重复提交',
          progress_percent: 5, idempotent: true,
        });
      }
    }
    // createAndGenerateImage 只创建 image_generations 记录并立即返回（status=pending），
    // 真正的 API 调用在后台 setImmediate 中执行。因此这里必须返回 pending，让前端轮询
    // /api/tasks/:id。旧实现把异步任务当同步成功、直接标 done 且 image_url=null，
    // 前端看到 asset_id 有值就显示"完成"但无图——这正是"闪一下没图片"的根因。
    const job = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'processing', request: b });
    try {
      await submitImageGeneration(b, projectId, job);
      ok(res, {
        ok: true, pending: true, task_id: job.id, id: job.id,
        image_url: null, asset_id: b.id || null,
        phase: 'processing', message: '任务已提交，正在生成图片',
        progress_percent: 5,
      });
    } catch (e) {
      S.updateJob(job.id, { status: 'failed', error: e.message });
      if (b.id) { try { S.patchExtractedAsset(b.id, { status: 'failed', task_error: e.message }); } catch (_) {} }
      // 提交阶段就失败：把刚扣的积分退回（余额不足时未扣费，不产生退款记录）。
      if (e.code !== 'INSUFFICIENT_CREDITS') {
        try { S.refundImageCredits(job.id, '生图提交失败退款'); } catch (_) {}
      }
      fail(res, e.message || '生图失败', e.status || 500);
    }
  }));

  router.post('/generate-asset-image/batch', asyncRoute(async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const projectId = pid(req);
    const tasks = new Array(items.length);
    // 参考图还原可能是网络 IO（远程图转 base64），串行提交会让整批等待很久。
    // 这里按前端传入的 concurrency 做有界并发，加快整批任务的创建与返回。
    // 2026-12-15 通道池：同模型多密钥并发后，服务端上限从 4 提到 9（与前端批次上限一致）；
    // 关闭通道池（单通道模式）时仍按原 4 路上限，避免把单个 key 压出 429。
    const batchLimit = channelPool.isEnabled(db) ? 9 : 4;
    const concurrency = Math.max(1, Math.min(batchLimit, Number(req.body?.concurrency) || 3));
    async function submitOne(index) {
      const item = items[index];
      const blocked = stationBlockError(item.asset_type, item.id, projectId);
      if (blocked) {
        tasks[index] = {
          id: item.id, task_id: null, status: 'failed', error: blocked.error,
          code: blocked.code, action: blocked.action,
        };
        return;
      }
      const missingRefs = stationMissingRefsError(item, projectId);
      if (missingRefs) {
        tasks[index] = {
          id: item.id, task_id: null, status: 'failed', error: missingRefs.error,
          code: missingRefs.code, action: missingRefs.action,
        };
        return;
      }
      // 变体生图强制主版有图（2026-12-08 第二轮），批量入口同样校验。
      const variantBlocked = variantBaseBlockError(item.id, projectId);
      if (variantBlocked) {
        // 主版正在生成/同批处理中：变体进入"等待主版"，主版成功后自动继续。
        if (variantBlocked.code === 'variant_waiting_base') {
          const waitJob = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'waiting_base', request: item,
            response: { waiting_for: variantBlocked.base_id } });
          if (item.id) {
            try { S.patchExtractedAsset(item.id, { status: 'waiting_base', task_id: waitJob.id,
              task_phase: '等待主版', task_message: '主版生成完成后自动继续', task_error: '' }); } catch (_) {}
          }
          tasks[index] = { id: item.id, task_id: waitJob.id, status: 'waiting_base',
            waiting_for: variantBlocked.base_id, message: variantBlocked.error };
          return;
        }
        tasks[index] = {
          id: item.id, task_id: null, status: 'failed', error: variantBlocked.error,
          code: variantBlocked.code, action: variantBlocked.action,
        };
        return;
      }
      // id 必须是资产 id（前端按它匹配卡片），task_id 是可轮询的任务号。
      // 延续上一张：上级站位图还没出图时先挂起，成功后自动放行（同链串行、跨链并发）。
      const continuityGate = stationContinuityGateFor(item.id, projectId);
      if (continuityGate.waiting) {
        let existingWait = null;
        try {
          existingWait = db.prepare("SELECT id FROM na_jobs WHERE kind='asset_image' AND status='waiting_station' AND json_extract(request,'$.id')=? ORDER BY created_at DESC LIMIT 1").get(item.id);
        } catch (_) {}
        if (existingWait) {
          tasks[index] = { id: item.id, task_id: existingWait.id, status: 'waiting_previous',
            waiting_for: continuityGate.waiting.id, idempotent: true,
            message: '等待上一张站位图「' + continuityGate.waiting.name + '」完成后自动继续' };
          return;
        }
        const waitJob = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'waiting_station', request: item,
          response: { waiting_for: continuityGate.waiting.id } });
        if (item.id) {
          try {
            S.patchExtractedAsset(item.id, { status: 'waiting_previous', task_id: waitJob.id,
              task_phase: '等待前张站位',
              task_message: '等待「' + continuityGate.waiting.name + '」完成后自动继续',
              task_error: '' });
          } catch (_) {}
        }
        tasks[index] = { id: item.id, task_id: waitJob.id, status: 'waiting_previous',
          waiting_for: continuityGate.waiting.id,
          message: '等待上一张站位图「' + continuityGate.waiting.name + '」完成后自动继续' };
        return;
      }
      const job = S.createJob({ project_id: projectId, kind: 'asset_image', status: 'processing', request: item });
      try {
        await submitImageGeneration(item, projectId, job);
        tasks[index] = { id: item.id, task_id: job.id, status: 'processing' };
      } catch (e) {
        S.updateJob(job.id, { status: 'failed', error: e.message });
        if (e.code !== 'INSUFFICIENT_CREDITS') {
          try { S.refundImageCredits(job.id, '生图提交失败退款'); } catch (_) {}
        }
        tasks[index] = { id: item.id, task_id: job.id, status: 'failed', error: e.message, code: e.code || '' };
      }
    }
    const workerCount = Math.min(concurrency, items.length);
    let cursor = 0;
    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        try {
          await submitOne(index);
        } catch (e) {
          tasks[index] = { id: items[index]?.id, task_id: null, status: 'failed', error: e.message || '提交失败' };
        }
      }
    }));
    ok(res, { tasks: tasks.filter(Boolean), skipped: [] });
  }));

  // 从 image_generations / video_generations 读取真实生成结果（桥接自有生成服务）
  function resolveGenResult(job) {
    let imageUrl = job.response?.image_url || null;
    let assetId = job.response?.asset_id || null;
    let status = job.status;
    let error = job.error || null;
    let genStatus = null;
    const genId = job.response?.gen_id || job.response?.raw?.id || assetId;
    if (imageUrl && !job.response?.remote_image_url) return { imageUrl, assetId, status, error, genStatus };
    try {
      const ig = db.prepare('SELECT id, status, image_url, local_path, error_msg FROM image_generations WHERE id=?').get(Number(genId));
      if (ig) {
        genStatus = ig.status || null;
        // 优先返回本地静态路径，避免把几 MB 的 base64 塞进轮询响应导致页面卡顿。
        if (ig.local_path) imageUrl = '/static/' + ig.local_path;
        else if (ig.image_url) imageUrl = ig.image_url;
        if (ig.status === 'completed') status = 'done';
        else if (ig.status === 'failed') { status = 'failed'; error = ig.error_msg || error; }
        assetId = assetId || ig.id;
      }
    } catch (_) {}
    // 兜底：仍拿到 data: 大图时改用资产记录里的普通 URL（若有）。
    if (imageUrl && String(imageUrl).startsWith('data:') && assetId) {
      try {
        const a = S.getExtractedAsset(assetId);
        if (a?.image_url && !String(a.image_url).startsWith('data:')) imageUrl = a.image_url;
      } catch (_) {}
    }
    return { imageUrl, assetId, status, error, genStatus };
  }

  // ── 生图任务统一结算 + 服务端对账（不依赖前端在场）──────────────────
  // 历史问题：回写只发生在 GET /api/tasks/:id（前端轮询顺带落库）与一个只扫
  // 「近 6 小时 + status=processing + 前 40 条」的定时器里，于是出现三类永久卡住：
  //   1) 资产没有 task_id（批量提交 / 重新提取后）→ 任何回写路径都匹配不到这条资产；
  //   2) 超过 6 小时的存量任务 → 永远不再被扫描（底层图其实早就 completed）；
  //   3) 底层 image_generations 长期 pending/processing → 资产永远停在「排队提交/生成中」，
  //      15 分钟超时只写在 /api/tasks/:id 里，站位图页面不走那个接口，所以从不触发。
  // 现在统一收敛到一个幂等的结算函数：任务完成/失败/超时/中断都由服务端自己落库。
  const ASSET_IMAGE_TIMEOUT_MS = 20 * 60 * 1000; // 底层 10 分钟超时 + 重试后仍无结果即判失败
  const ASSET_IMAGE_ORPHAN_MS = 10 * 60 * 1000;  // 连 image_generations 都没建出来
  function parseJsonLoose(text, fallback) {
    try { const v = JSON.parse(text || ''); return v == null ? fallback : v; } catch (_) { return fallback; }
  }
  function assetOwnerAccountId(assetId) {
    try {
      const row = db.prepare('SELECT account_id FROM na_extracted_assets_v2 WHERE id=?').get(String(assetId || ''));
      return String((row && row.account_id) || '');
    } catch (_) { return ''; }
  }
  function runAsAccount(accountId, fn) {
    return accountId ? requestContext.runWithUser({ account_id: accountId }, fn) : fn();
  }
  // 任务结算的公共出口：任务侧按 job.account_id 落库，资产侧按资产真实归属账号落库。
  function settleJobRow(rawJob, patch) {
    const acc = String((rawJob && rawJob.account_id) || '');
    try { return runAsAccount(acc, () => S.updateJob(rawJob.id, patch)); } catch (_) { return null; }
  }
  // 站位图任务结算成功后的下游动作：释放依赖它的任务、给引用它的下游打「上游已更新」。
  function afterAssetImageSettled(assetId, imageUrl) {
    try {
      const waiting = waitingVariantsOf(assetId);
      if (waiting.length) {
        setImmediate(() => { void releaseWaitingVariants(assetId).catch((e) => log.errorw?.('释放等待变体失败', { error: e.message, assetId })); });
      }
    } catch (_) {}
    try {
      const asset = S.getExtractedAsset(assetId);
      if (asset && asset.type === '人物站位') {
        // 生成后自动检测：人数是否与预期一致、是否有重复面孔。走进程内队列，不阻塞生图响应；
        // 结果由服务端回写资产（face_check），前端不需要轮询也能看到。
        try { stationFace.enqueue(db, log, assetId, { imageUrl }); } catch (_) {}
        // 站位图被重新生成/替换后，引用它的下游只打标，不自动重生成、不覆盖任何已有图。
        const projectId = String(asset.project_id || '');
        const rows = projectId
          ? db.prepare("SELECT id, account_id, data FROM na_extracted_assets_v2 WHERE type='人物站位' AND project_id=?").all(projectId)
          : [];
        for (const row of rows) {
          const d = parseJsonLoose(row.data, null);
          if (!d || row.id === assetId) continue;
          const refs = Array.isArray(d.continuity_refs) ? d.continuity_refs : [];
          if (!refs.some((r) => String(r && (r.station_id || r.id) || '') === String(assetId))) continue;
          if (d.image_url && d.task_phase === '生成完成' && !d.continuity_upstream_updated) {
            runAsAccount(row.account_id, () => S.patchExtractedAsset(row.id, {
              continuity_upstream_updated: true,
              continuity_upstream_updated_at: new Date().toISOString(),
              task_message: '上游站位图已更新，建议重新生成本张',
            }));
          }
        }
        if (typeof releaseWaitingStations === 'function') releaseWaitingStations(assetId);
      }
    } catch (e) { log.warnw?.('站位下游标记失败', { assetId, error: e.message }); }
    // 人物：主版重新出图 → 变体只打「主版已更新，建议重新生成」标签（不删、不覆盖、不自动重生成）；
    // 变体出图 → 入队做一次「与主版是不是同一个人」的粗略比对（只打标签，仅供参考）。
    try {
      const asset = S.getExtractedAsset(assetId);
      if (asset && asset.type === '人物') {
        if (asset.variant_type !== 'derivative') {
          const rows = db.prepare("SELECT id, account_id, data FROM na_extracted_assets_v2 WHERE project_id=? AND type='人物'").all(String(asset.project_id || ''));
          for (const row of rows) {
            if (row.id === assetId) continue;
            const d = parseJsonLoose(row.data, null);
            if (!d || String(d.variant_of || '') !== String(assetId)) continue;
            if (!d.image_url) continue;
            runAsAccount(row.account_id, () => S.patchExtractedAsset(row.id, {
              base_updated: true,
              base_updated_at: new Date().toISOString(),
              base_updated_ref_image: String(asset.image_url || ''),
              task_message: '主版已更新，建议重新生成',
            }));
          }
        } else if (asset.image_url && asset.variant_of) {
          try { variantFace.enqueue(db, log, assetId, { imageUrl }); } catch (e) {
            log.warnw?.('变体一致性比对入队失败', { assetId, error: e.message });
          }
        }
      }
    } catch (e) { log.warnw?.('人物下游标记失败', { assetId, error: e.message }); }
  }
  // 等待「上一张站位图」的任务：引用的站位图成功后自动放行；失败则标记 blocked_previous，
  // 由用户选择「改用资产图参考」或「重试前一张」。只打标，不删除、不覆盖任何已有图片。
  function waitingStationsOf(stationId) {
    let rows = [];
    try {
      rows = db.prepare("SELECT id, project_id, request FROM na_jobs WHERE kind='asset_image' AND status='waiting_station'").all();
    } catch (_) { return []; }
    const out = [];
    for (const row of rows) {
      const b = parseJsonLoose(row.request, {});
      const a = b.id ? S.getExtractedAsset(b.id) : null;
      if (!a) continue;
      if (effectiveContinuityRefs(a).some((r) => String(r.station_id) === String(stationId))) out.push({ ...row, b });
    }
    return out;
  }
  async function releaseWaitingStations(stationId) {
    for (const w of waitingStationsOf(stationId)) {
      try {
        S.updateJob(w.id, { status: 'processing', response: {} });
        await submitImageGeneration(w.b, w.project_id, { id: w.id });
      } catch (e) {
        S.updateJob(w.id, { status: 'failed', error: e.message });
        if (w.b.id) {
          try { S.patchExtractedAsset(w.b.id, { status: 'failed', task_phase: '自动继续失败', task_error: e.message }); } catch (_) {}
        }
      }
    }
  }
  function afterAssetImageFailed(stationId) {
    try {
      const waiters = waitingStationsOf(stationId);
      log.info?.('上游站位失败，处理等待中的下游', { stationId, waiters: waiters.length });
      for (const w of waiters) {
        S.updateJob(w.id, { status: 'failed', error: '上一张站位图失败，无法延续' });
        if (!w.b.id) continue;
        try {
          const target = S.getExtractedAsset(w.b.id);
          if (target && target.image_url) {
            // 已有图片的站位不降级为失败，只提示“无法延续”，保留原图与状态
            S.patchExtractedAsset(w.b.id, {
              task_phase: 'blocked_previous',
              task_message: '上一张站位图失败，无法延续；当前图片保留，可改用资产图重新生成',
              continuity_degraded: true,
              continuity_degraded_reason: '上一张站位图失败，无法延续',
            });
          } else {
            S.patchExtractedAsset(w.b.id, {
              status: 'failed', task_phase: 'blocked_previous',
              task_message: '上一张站位图失败，无法延续；可改用资产图作为参考，或先重试前一张',
              task_error: '上一张站位图失败，无法延续', continuity_degraded: true,
              continuity_degraded_reason: '上一张站位图失败，无法延续',
            });
          }
        } catch (_) {}
      }
    } catch (_) {}
  }
  // 生图前置的延续依赖门：返回 waiting 表示要排队等待上级站位图。
  function stationContinuityGateFor(assetId, projectId) {
    const a = assetId ? S.getExtractedAsset(assetId) : null;
    if (!a || a.type !== '人物站位') return { waiting: null, failed: null, refs: [] };
    let list = [];
    try { list = S.listExtractedAssets(projectId || a.project_id || '') || []; } catch (_) { list = []; }
    const gate = stationContinuityGate(a, list);
    if (gate.failed) {
      try {
        S.patchExtractedAsset(a.id, {
          continuity_degraded: true,
          continuity_degraded_reason: '上一张站位图「' + gate.failed.name + '」失败，无法延续',
          task_message: '上一张站位图「' + gate.failed.name + '」失败，本次改用资产图作为参考',
        });
      } catch (_) {}
      return { waiting: null, failed: gate.failed, refs: [] };
    }
    return gate;
  }
  // 结算单个 asset_image 任务。返回 done/failed/timeout/orphan/already/pending/skipped。
  // 幂等：重复调用只会重复写同样的值，不会重复提交、不会重复扣费、不会删除任何记录或图片。
  function settleAssetImageJob(rawJob) {    if (!rawJob || !rawJob.id) return 'skipped';
    const req = parseJsonLoose(rawJob.request, {});
    const resp = parseJsonLoose(rawJob.response, {});
    const assetId = String(req.id || '').trim();
    if (!assetId) return 'skipped';
    const jobStatus = String(rawJob.status || '');
    // 等待主版 / 等待上一张站位的任务由各自的状态机释放，这里不判超时、不改资产。
    if (jobStatus === 'waiting_base' || jobStatus === 'waiting_station') return 'pending';
    const terminal = ['done', 'completed', 'failed', 'cancelled'].includes(jobStatus);
    const genId = Number(resp.gen_id || (resp.raw && resp.raw.id) || 0);
    const createdMs = Date.parse(rawJob.created_at || '') || 0;
    const ageMs = createdMs ? Math.max(0, Date.now() - createdMs) : 0;
    const owner = assetOwnerAccountId(assetId);
    const accountId = owner || String(rawJob.account_id || '');
    const result = runAsAccount(accountId, () => {
      const asset = S.getExtractedAsset(assetId);
      if (!asset) {
        // 资产已被删除（用户主动删了资产但任务还在）：任务也要收口，避免永远留在 processing 里反复扫描。
        if (!['done', 'completed', 'failed', 'cancelled'].includes(String(rawJob.status || ''))) {
          settleJobRow(rawJob, { status: 'done', error: null, finished_at: S.now() });
        }
        return 'no_asset';
      }
      const hasImage = !!(asset.image_url || asset.remote_image_url);
      // 只有「该资产最新的一次生成任务」才允许覆盖已有图片，避免历史任务回放覆盖新图。
      let latestJobId = '';
      try {
        latestJobId = String((db.prepare("SELECT id FROM na_jobs WHERE kind='asset_image' AND json_extract(request,'$.id')=? ORDER BY created_at DESC LIMIT 1").get(assetId) || {}).id || '');
      } catch (_) {}
      const isLatestJob = !latestJobId || latestJobId === String(rawJob.id);
      const keepExisting = () => {
        if (asset.status !== 'done') {
          S.patchExtractedAsset(assetId, { status: 'done', task_phase: '生成完成', task_error: '', task_progress: 100 });
        }
        // 历史任务回放：图片不覆盖新图，但任务本身要收口，否则会一直留在 processing 里被反复扫描。
        settleJobRow(rawJob, { status: 'done', error: null, finished_at: S.now() });
        return 'done';
      };
      const finishDone = (url) => {
        const saved = S.patchExtractedAsset(assetId, {
          image_url: url, status: 'done', task_phase: '生成完成',
          task_message: '图片已生成并保存', task_error: '', task_progress: 100,
        });
        if (saved) { try { S.ensureAssetLibraryLink(saved); } catch (_) {} }
        settleJobRow(rawJob, { status: 'done', response: { ...resp, image_url: url }, error: null, finished_at: S.now() });
        afterAssetImageSettled(assetId, url);
        return 'done';
      };
      // 0) 变体/引用型失败：任务侧已失败时，资产不能继续停在等待
      if (jobStatus === 'failed' || jobStatus === 'cancelled') {
        const message = String(rawJob.error || (jobStatus === 'cancelled' ? '任务已取消' : '图片服务返回失败'));
        try { S.refundImageCredits(rawJob.id, jobStatus === 'cancelled' ? '生图取消退款' : '生图失败退款'); } catch (_) {}
        if (hasImage) {
          S.patchExtractedAsset(assetId, { status: 'done', task_phase: '生成完成', task_message: '已有图片，本次未覆盖', task_error: message, task_progress: 100 });
          return 'already';
        }
        S.patchExtractedAsset(assetId, { status: 'failed', task_phase: jobStatus === 'cancelled' ? '已取消' : '生成失败', task_message: message, task_error: message, task_progress: 0 });
        return 'failed';
      }
      // 1) 任务响应里已经带了图片地址：直接补齐资产（「job done 但资产仍等待」的历史形态）
      const jobImage = String(resp.image_url || '').trim();
      if (jobImage && !/^data:/i.test(jobImage)) {
        if (asset.status === 'done' && String(asset.image_url || '') === jobImage) {
          if (jobStatus !== 'done') settleJobRow(rawJob, { status: 'done', error: null, finished_at: S.now() });
          return 'already';
        }
        if (hasImage && !isLatestJob) return keepExisting();
        return finishDone(jobImage);
      }
      // 2) 有底层生成记录：以 image_generations 为真相
      if (genId) {
        let ig = null;
        try { ig = db.prepare('SELECT id, status, image_url, local_path, error_msg FROM image_generations WHERE id=?').get(genId); } catch (_) {}
        if (ig && ig.status === 'completed') {
          const url = ig.local_path ? '/static/' + String(ig.local_path).replace(/^[/\\]+/, '') : String(ig.image_url || '');
          if (!url || /^data:/i.test(url)) return 'pending';
          if (hasImage && String(asset.image_url || '') === url && asset.status === 'done') {
            // 图片已经是这张：只把任务收口（幂等），不再重复写资产。
            if (jobStatus !== 'done') settleJobRow(rawJob, { status: 'done', error: null, finished_at: S.now() });
            return 'already';
          }
          if (hasImage && !isLatestJob) return keepExisting();
          const saved = S.patchExtractedAsset(assetId, {
            image_url: url, status: 'done', task_phase: '生成完成',
            task_message: '图片已生成并保存', task_error: '', task_progress: 100,
            asset_id: ig.id, reference_id: ig.id,
          });
          if (saved) { try { S.ensureAssetLibraryLink(saved); } catch (_) {} }
          settleJobRow(rawJob, { status: 'done', response: { ...resp, image_url: url }, error: null, finished_at: S.now() });
          afterAssetImageSettled(assetId, url);
          return 'done';
        }
        if (ig && ig.status === 'failed') {
          const message = String(ig.error_msg || '图片服务返回失败');
          try { S.refundImageCredits(rawJob.id, '生图失败退款'); } catch (_) {}
          if (hasImage) {
            S.patchExtractedAsset(assetId, { status: 'done', task_phase: '生成完成', task_message: '已有图片，本次未覆盖', task_error: message, task_progress: 100 });
            settleJobRow(rawJob, { status: 'failed', error: message, finished_at: S.now() });
            return 'already';
          }
          S.patchExtractedAsset(assetId, { status: 'failed', task_phase: '生成失败', task_message: message, task_error: message, task_progress: 0 });
          settleJobRow(rawJob, { status: 'failed', error: message, finished_at: S.now() });
          return 'failed';
        }
        if (!ig) return ageMs > ASSET_IMAGE_ORPHAN_MS ? 'orphan_pending' : 'pending';
        // 底层仍 pending/processing：超过时限判定为僵尸任务，标失败并释放，不删除任何记录与图片
        if (ageMs > ASSET_IMAGE_TIMEOUT_MS) {
          const message = `生成超时（已等待 ${Math.round(ageMs / 60000)} 分钟），请重试或检查图片通道`;
          try { S.refundImageCredits(rawJob.id, '生图超时退款'); } catch (_) {}
          if (hasImage) {
            S.patchExtractedAsset(assetId, { status: 'done', task_phase: '生成完成', task_message: '已有图片，本次未覆盖', task_error: message, task_progress: 100 });
          } else {
            S.patchExtractedAsset(assetId, { status: 'failed', task_phase: '生成超时', task_message: message, task_error: message, task_progress: 0 });
          }
          settleJobRow(rawJob, { status: 'failed', error: message, finished_at: S.now() });
          try {
            db.prepare("UPDATE image_generations SET status='failed', error_msg=COALESCE(NULLIF(error_msg,''), ?), updated_at=? WHERE id=? AND status IN ('pending','processing')")
              .run(message, S.now(), genId);
          } catch (_) {}
          return 'timeout';
        }
        return 'pending';
      }
      // 3) 没有底层生成记录：提交阶段中断（进程重启 / 网关丢包）
      if (!terminal && ageMs > ASSET_IMAGE_ORPHAN_MS) {
        const message = '任务未创建成功，请重新生成';
        S.patchExtractedAsset(assetId, {
          status: hasImage ? 'done' : 'idle', task_id: '', task_phase: '',
          task_message: hasImage ? '已有图片，本次未覆盖' : '', task_progress: hasImage ? 100 : 0,
          task_error: hasImage ? '' : message,
        });
        settleJobRow(rawJob, { status: 'failed', error: message, finished_at: S.now() });
        return 'orphan';
      }
      if (terminal && !hasImage) {
        // 任务已结束却没有任何图片：放回可重试，不再无限等待
        S.patchExtractedAsset(assetId, {
          status: 'failed', task_phase: jobStatus === 'cancelled' ? '已取消' : '生成失败',
          task_message: '任务已结束但没有返回图片，请重新生成',
          task_error: '任务已结束但没有返回图片，请重新生成', task_progress: 0,
        });
        return 'failed';
      }
      if (terminal && hasImage && asset.status !== 'done') {
        S.patchExtractedAsset(assetId, { status: 'done', task_phase: '生成完成', task_error: '', task_progress: 100 });
        return 'done';
      }
      return 'pending';
    });
    // 上游站位图失败/超时 → 依赖它的下游标记「无法延续」，等待用户选择降级或重试。
    // 必须在账号上下文里执行：waitingStationsOf 依赖 currentAccountId() 读取下游资产。
    if (result === 'failed' || result === 'timeout' || result === 'orphan') {
      try { runAsAccount(accountId, () => afterAssetImageFailed(assetId)); } catch (_) {}
    }
    return result;
  }
  // 资产层兜底：资产显示等待/生成中，但对接的任务已结束或根本不存在。
  // 只纠正状态与关联，不重新生图、不删除、不覆盖已有图片。
  function repairStaleStationAssets() {
    let fixed = 0;
    let ids = [];
    try {
      // 先只取 id：better-sqlite3 在 iterate() 期间不允许对同一连接写库，
      // 而这里要 patch 资产，所以必须先把 id 收集完再逐条处理（也避免一次性载入大 JSON）。
      ids = db.prepare(
        "SELECT id FROM na_extracted_assets_v2 WHERE type='人物站位' "
        + "AND json_extract(data,'$.status') IN ('generating','queued','pending','processing','waiting_base','waiting_previous') "
        + "AND length(data) < 2000000 LIMIT 400"
      ).pluck().all();
    } catch (_) { return 0; }
    for (const id of ids) {
      let row = null;
      try { row = db.prepare('SELECT id, account_id, data FROM na_extracted_assets_v2 WHERE id=?').get(id); } catch (_) {}
      if (!row) continue;
      const a = parseJsonLoose(row.data, null);
      if (!a) continue;
      const taskId = String(a.task_id || '').trim();
      let handled = false;
      if (taskId) {
        let jobRow = null;
        try { jobRow = db.prepare('SELECT id, account_id, status, request, response, error, created_at FROM na_jobs WHERE id=?').get(taskId); } catch (_) {}
        if (jobRow) {
          const r = settleAssetImageJob(jobRow);
          if (r !== 'pending' && r !== 'skipped') { fixed++; handled = true; }
          else if (r === 'pending') handled = true;
        }
      }
      if (handled) continue;
      // 没有可用的 task_id：按「最近一次针对该资产的 asset_image 任务」再核对一次
      let byAsset = null;
      try {
        byAsset = db.prepare("SELECT id, account_id, status, request, response, error, created_at FROM na_jobs WHERE kind='asset_image' AND json_extract(request,'$.id')=? ORDER BY created_at DESC LIMIT 1").get(row.id);
      } catch (_) {}
      if (byAsset) {
        const r = settleAssetImageJob(byAsset);
        if (r !== 'pending' && r !== 'skipped') { fixed++; continue; }
        if (r === 'pending') continue;
      }
      if (a.image_url) {
        runAsAccount(row.account_id, () => S.patchExtractedAsset(row.id, {
          status: 'done', task_phase: '生成完成', task_error: '', task_progress: 100,
        }));
        fixed++;
        continue;
      }
      // 上下游都没留下可核对的任务：放回可重试（保留 waiting_previous 语义，交给依赖链处理）
      if (String(a.status) === 'waiting_previous') continue;
      runAsAccount(row.account_id, () => S.patchExtractedAsset(row.id, {
        status: 'idle', task_id: '', task_phase: '', task_message: '', task_progress: 0,
        task_error: '任务已结束但没有返回图片，请重新生成',
      }));
      fixed++;
    }
    return fixed;
  }
  // 一次性积压修复：历史 status=done 的任务如果把资产落下了（资产停在 idle/等待），
  // 启动后扫一遍补齐。幂等，只补状态与图片地址。
  function repairSettledJobBacklog() {
    let fixed = 0;
    let ids = [];
    try {
      ids = db.prepare(
        "SELECT id FROM na_jobs WHERE kind='asset_image' AND status='done' AND created_at >= ? AND length(request) < 2000000 "
        + "ORDER BY created_at DESC LIMIT 3000"
      ).pluck().all(new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString());
    } catch (_) { return 0; }
    for (const id of ids) {
      let job = null;
      try { job = db.prepare('SELECT id, account_id, status, request, response, error, created_at FROM na_jobs WHERE id=?').get(id); } catch (_) {}
      if (!job) continue;
      try {
        const r = settleAssetImageJob(job);
        if (r === 'done' || r === 'failed' || r === 'already') fixed++;
      } catch (_) {}
    }
    return fixed;
  }
  function reconcileAssetImageJobs(reason) {
    let settled = 0; let checked = 0;
    let ids = [];
    try {
      ids = db.prepare(
        "SELECT id FROM na_jobs WHERE kind='asset_image' AND status IN ('processing','waiting_base','queued') "
        + "ORDER BY updated_at ASC LIMIT 400"
      ).pluck().all();
    } catch (_) { ids = []; }
    for (const id of ids) {
      checked++;
      let job = null;
      try { job = db.prepare('SELECT id, account_id, status, request, response, error, created_at FROM na_jobs WHERE id=?').get(id); } catch (_) {}
      if (!job) continue;
      try {
        const r = settleAssetImageJob(job);
        if (['done', 'failed', 'timeout', 'orphan', 'already'].includes(r)) settled++;
      } catch (error) {
        log.warnw?.('生图对账失败，跳过该任务', { job: job.id, error: error.message });
      }
    }
    try { settled += repairStaleStationAssets(); } catch (_) {}
    if (settled > 0) log.info?.('生图对账完成', { reason: reason || 'timer', checked, settled });
    return settled;
  }
  if (!global.__naAssetImageReconcileTimer) {
    // 每 60 秒一次：任务完成/失败/超时都由服务端自己落库，页面关掉也照常结算。
    global.__naAssetImageReconcileTimer = setInterval(() => {
      try { reconcileAssetImageJobs('timer'); } catch (e) { log.warnw?.('生图对账异常', { error: e.message }); }
    }, 60 * 1000);
    if (global.__naAssetImageReconcileTimer.unref) global.__naAssetImageReconcileTimer.unref();
    // 启动后先跑一次积压修复，把历史「任务已完成但资产仍等待」的记录纠正过来。
    setTimeout(() => {
      try {
        const backlog = repairSettledJobBacklog();
        const repaired = reconcileAssetImageJobs('startup');
        if (backlog || repaired) log.info?.('生图积压修复完成', { backlog, repaired });
      } catch (e) { log.warnw?.('生图积压修复异常', { error: e.message }); }
    }, 8000).unref?.();
  }

  router.get('/tasks/:id', (req, res) => {
    let j = S.getJob(req.params.id);
    if (!j) return fail(res, '任务不存在', 404);
    // 与后台对账共用同一套结算逻辑：接口轮询和定时器口径一致，谁先到谁生效（幂等）。
    if (String(j.kind || '') === 'asset_image') {
      try {
        settleAssetImageJob({
          id: j.id, account_id: requestContext.currentAccountId(), status: j.status,
          request: JSON.stringify(j.request || {}), response: JSON.stringify(j.response || {}),
          error: j.error, created_at: j.created_at,
        });
        j = S.getJob(req.params.id) || j;
      } catch (_) {}
    }
    const r = resolveGenResult(j);
    let done = r.status === 'done' || r.status === 'completed';
    let failed = r.status === 'failed';
    // 超时兜底：底层单次生图 HTTP 超时 10 分钟且最多重试 3 次，若 20 分钟仍未完成就明确失败，
    // 避免前端无限停在“等待中”。与服务端对账使用同一时限。
    const startedMs = Date.parse(j.created_at || '') || 0;
    let elapsedMs = startedMs ? Math.max(0, Date.now() - startedMs) : 0;
    const elapsedSec = Math.round(elapsedMs / 1000);
    const STALE_TASK_MS = ASSET_IMAGE_TIMEOUT_MS;
    // 等待主版的变体不套用单次生图的 15 分钟超时（它在等主版，不是自己在生成）。
    if (j.status === 'waiting_base' && !done && !failed) elapsedMs = 0;
    if (!done && !failed && elapsedMs > STALE_TASK_MS) {
      failed = true;
      r.status = 'failed';
      r.error = `生成超时（已等待 ${Math.round(elapsedMs / 60000)} 分钟），请重试或检查图片通道`;
      try { S.updateJob(j.id, { status: 'failed', error: r.error }); } catch (_) {}
    }
    // 后台生图完成后，把真实图片 URL / 失败原因回写到资产记录。
    // 旧实现从未回写，导致 image_generations 已有图片、资产页却始终无图。
    const assetId = j.request?.id;
    if (assetId) {
      try {
        if (done && r.imageUrl) {
          S.patchExtractedAsset(assetId, {
            image_url: r.imageUrl, status: 'done',
            task_phase: '生成完成', task_message: '图片已生成并保存',
            task_error: '', asset_id: r.assetId,
          });
          // 上游任务可能只给了图片没给有效资产库 id，这里兜底补建关联，
          // 否则站位图参考图列表会把这张已生成的素材当作「未生成」跳过。
          const linkedAsset = S.getExtractedAsset(assetId);
          if (linkedAsset) {
            S.ensureAssetLibraryLink(linkedAsset);
            // 严格对齐梦漫：站位参考图用原图，不再后台生成裁剪版。
            // 主版重新出图 → 已有变体标记「主版已更新，建议重新生成」，只打标不删不改图。
            try {
              if (linkedAsset.type === '人物' && linkedAsset.variant_type !== 'derivative') {
                for (const v of S.listExtractedAssets(linkedAsset.project_id)) {
                  if (v && v.variant_type === 'derivative' && String(v.variant_of) === String(assetId)) {
                    S.patchExtractedAsset(v.id, { base_updated: true, base_updated_at: new Date().toISOString() });
                  }
                }
              } else if (linkedAsset.variant_type === 'derivative' && linkedAsset.base_updated) {
                // 变体自己重新生成成功，清除提示
                S.patchExtractedAsset(assetId, { base_updated: false });
              }
            } catch (_) {}
          }
          // 主版生成成功 → 异步释放等待它的变体（2026-12-08 第二轮 r1-4）。
          // waitingVariantsOf 只查 status=waiting_base，释放后即转 processing，天然幂等。
          const waiting = waitingVariantsOf(assetId);
          if (waiting.length) {
            setImmediate(() => { void releaseWaitingVariants(assetId).catch((e) => log.errorw?.('释放等待变体失败', { error: e.message, assetId })); });
          }
        } else if (failed) {
          // 若资产已有可用图片（例如历史重试中已成功生成），不要标记失败覆盖掉图片
          const existing = S.getExtractedAsset(assetId);
          if (existing?.image_url) {
            S.patchExtractedAsset(assetId, { task_phase: '生成完成', task_error: '' });
          } else {
            S.patchExtractedAsset(assetId, {
              status: 'failed', task_phase: '生成失败',
              task_message: r.error || '图片服务返回失败',
              task_error: r.error || '图片服务返回失败',
            });
            // 主版失败 → 等待它的变体标记"主版失败，无法生成"。
            failWaitingVariants(assetId, r.error || '主版生成失败');
          }
        }
      } catch (_) {}
    }
    // 给出真实阶段与进度，前端不再长期停在固定 30%。
    let phase; let progress; let message;
    if (j.status === 'waiting_base' && !done && !failed) {
      const baseName = (() => { const b = S.getExtractedAsset(j.response?.waiting_for); return b?.name || ''; })();
      phase = 'waiting_base'; progress = 5;
      message = '等待主版「' + baseName + '」生成完成后自动继续';
    }
    else if (done) { phase = 'done'; progress = 100; message = '生成完成'; }
    else if (failed) { phase = 'failed'; progress = 0; message = r.error || '生成失败'; }
    else if (r.genStatus === 'pending') { phase = 'queued'; progress = 10; message = '任务已进入队列，等待模型调度'; }
    else { phase = 'processing'; progress = 45; message = '模型正在生成图片（站位图参考图较多，通常 30–120 秒）'; }
    if (!done && !failed && elapsedSec > 0) message += ` · 已等待 ${elapsedSec}s`;
    res.json({
      id: j.id, status: r.status, state: r.status,
      phase, progress_percent: progress, message,
      error: failed ? (r.error || '生成失败') : null,
      elapsed_seconds: elapsedSec,
      meta: {
        phase, status: r.status, progress_percent: progress,
        image_url: r.imageUrl,
        remote_image_url: r.imageUrl,
        asset_id: r.assetId,
        message, elapsed_seconds: elapsedSec,
      },
    });
  });
  router.post('/tasks/:id/cancel', (req, res) => {
    S.updateJob(req.params.id, { status: 'cancelled' });
    ok(res, { cancelled: true });
  });

  // 资产表生成 / 站位提取：基于剧本用 LLM 提取资产，落库
  router.post('/generate-asset-table', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const genId = S.uid('gen_');
    const body = req.body || {};
    S.createJob({ id: genId, project_id: projectId, kind: 'creation:asset_table', status: 'processing', request: body });
    // 显式捕获提交账号：setImmediate 异步执行时若丢失请求上下文，currentAccountId()
    // 会回退到本地测试账号，把资产写错账号名下（见启动恢复路径的同款修复）。
    const submitAccountId = requestContext.currentAccountId()
      || (db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId) || {}).account_id || '';
    setImmediate(() => {
      void acquireAssetTableSlot().then(async () => {
        // 运行期间持续刷新时间戳，避免被超时扫描误回收。
        const keepAlive = setInterval(() => {
          try { db.prepare('UPDATE na_jobs SET updated_at=? WHERE id=?').run(new Date().toISOString(), genId); } catch (_) {}
        }, 30000);
        const run = async () => {
          try {
            await generateAssetTable(db, log, S, projectId, genId, body);
          } catch (e) {
            S.updateJob(genId, { status: 'failed', error: e?.message || '资产提取失败' });
          } finally {
            clearInterval(keepAlive);
            releaseAssetTableSlot();
          }
        };
        if (submitAccountId) await requestContext.runWithUser({ account_id: submitAccountId }, run);
        else await run();
      });
    });
    res.json({ gen_id: genId, ok: true });
  }));
  const streamPoll = (kind) => asyncRoute(async (req, res) => {
    const j = S.getJob(req.params.id || req.query.gen_id);
    const done = j && (j.status === 'done' || j.status === 'completed');
    const failed = j && j.status === 'failed';
    const payload = {
      gen_id: req.params.id || req.query.gen_id,
      state: done ? 'done' : (failed ? 'failed' : 'processing'),
      status: done ? 'done' : (failed ? 'failed' : 'processing'),
      done: done || failed,
      assets: j?.response?.assets || [],
      generated_assets: j?.response?.generated_assets || j?.response?.assets || [],
      reference_image_tasks: [],
    };
    // 资产提取结果必须带上剧本版本/覆盖核对信息：前端据此判断旧结果是否
    // 仍对应当前剧本。此前字段缺失导致点击「生成资产」被前端静默拦截，
    // 页面无任何可见反馈，看起来像按钮没反应。
    for (const key of ['source_script_version', 'coverage_review', 'extraction_stats', 'prop_status', 'dry_run', 'asset_episode_numbers', 'station_count', 'scene_count', 'new_count', 'asset_progress', 'perf', 'prop_judgments', 'prop_folded', 'prop_summary', 'prop_judge_version']) {
      if (j?.response?.[key] !== undefined) payload[key] = j.response[key];
    }
    // 逐集进度补一份到顶层，兼容只读 phase/progress_percent 的旧前端分支。
    if (j?.response?.asset_progress) {
      payload.phase = j.response.asset_progress.phase;
      payload.progress_percent = j.response.asset_progress.percent;
      payload.message = j.response.asset_progress.message;
    }
    if (j?.response?.source_script_version) {
      try {
        const current = String(S.getScript(j.project_id || pid(req))?.content || '').trim();
        const currentVersion = crypto.createHash('sha1').update(current).digest('hex').slice(0, 16);
        payload.source_script_matches_current = currentVersion === j.response.source_script_version;
      } catch (_) {}
    } else if (j?.response?.source_script_matches_current !== undefined) {
      payload.source_script_matches_current = j.response.source_script_matches_current;
    }
    // 只在真的失败时下发 error。以前固定返回 error:null，被前端
    // `d.error !== undefined` 误判为失败，显示「生成失败：处理失败」。
    if (j?.error) payload.error = j.error;
    if (req.path.includes('/stream/')) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (done || failed) res.end(); else { const t = setInterval(() => { clearInterval(t); res.end(); }, 1500); }
    } else res.json(payload);
  });
  router.get('/generate-asset-table/status', streamPoll('asset_table'));
  router.get('/generate-asset-table/stream/:id', streamPoll('asset_table'));
  router.post('/extract-positioning', asyncRoute(async (req, res) => {
    const genId = S.uid('gen_');
    const projectId = pid(req);
    const acc = requestContext.currentAccountId()
      || (db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId) || {}).account_id || '';
    S.createJob({ id: genId, project_id: projectId, kind: 'creation:positioning', status: 'processing', request: req.body || {} });
    setImmediate(() => {
      const run = () => generateAssetTable(db, log, S, projectId, genId, req.body || {}, true);
      if (acc) void requestContext.runWithUser({ account_id: acc }, run); else void run();
    });
    res.json({ gen_id: genId, ok: true });
  }));
  router.get('/extract-positioning/status', streamPoll('positioning'));
  router.get('/extract-positioning/stream/:id', streamPoll('positioning'));
  router.post('/extract-assets-resume', asyncRoute(async (req, res) => {
    const genId = S.uid('gen_');
    const projectId = pid(req);
    const acc = requestContext.currentAccountId()
      || (db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId) || {}).account_id || '';
    S.createJob({ id: genId, project_id: projectId, kind: 'creation:assets_resume', status: 'processing', request: req.body || {} });
    setImmediate(() => {
      const run = () => generateAssetTable(db, log, S, projectId, genId, req.body || {});
      if (acc) void requestContext.runWithUser({ account_id: acc }, run); else void run();
    });
    res.json({ gen_id: genId, ok: true });
  }));
  router.get('/extract-assets-resume/status', streamPoll('assets_resume'));
  router.get('/extract-assets-resume/stream/:id', streamPoll('assets_resume'));

  // ---------- 生成资产表（LLM 提取）----------
  async function generateAssetTable(db, log, S, projectId, genId, body, stationOnly = false) {
    try {
      const script = S.getScript(projectId);
      const source = String(script.content || '').trim();
      // 出场证据只看正文：场景头的「人物：A、B、C」只是名单，正文里没有动作/台词的人
      // 不是出场角色。名单行参与计数会把只在名单里出现的人建成资产（2026-12-13）。
      const castLineRe = /^\s*(?:\*\*)?\s*(?:人物|角色|出场人物|主要人物|人物表|本场人物)\s*[:：]/;
      const evidenceSource = source.split('\n').filter((line) => !castLineRe.test(line)).join('\n');
      // 场景同理：对白里提到的地名不算出场场景，只有画面/动作描述才算。
      const dialogueLineRe = /^\s*[\u4e00-\u9fa5A-Za-z0-9·]{1,8}(?:[（(][^）)]{0,20}[）)])?\s*[:：]/;
      const sceneEvidenceSource = evidenceSource.split('\n').filter((line) => !dialogueLineRe.test(line)).join('\n');
      // 剧本指纹：剧本没变时锁定已定稿的人物外观（避免重提取换脸）；剧本改了才允许重设。
      const sourceHash = crypto.createHash('sha1').update(source).digest('hex').slice(0, 12);
    // 全剧对白说话人名单：道具专项有时会把人物当道具吐回来，用这份名单兜底剔除。
    const speakerKeys = new Set();
    {
      const re = /^\**\s*([^：:▲【】（）()*\s]{1,12})(?:[（(][^）)]*[）)])?\s*[：:]\s*(?:\*\*)?\s*["“「『]/gm;
      let m;
      while ((m = re.exec(source)) !== null) speakerKeys.add(assetNameKey(m[1]));
    }
      if (!source) throw new Error('当前项目还没有剧本，请先在剧本页保存剧本');
      // 提取阶段的项目时代硬约束（2026-12-08 第二轮）：提取时模型此前看不到项目时代，
      // 会按中文语料脑补古装/现代。这里从 story_background + 剧本统一推断一次时代，
      // 保存结论并注入逐集提示词；"遵循原文"项目据剧本推断，同样落库结论。
      const extractEra = detectStoryEra(projectId, source);
      if (extractEra !== 'unknown') saveStoryEra(projectId, extractEra);
      const extractRegion = detectStoryRegion(projectId, source);
      if (extractRegion !== 'unknown') saveStoryRegion(projectId, extractRegion);
      const regionConstraint = REGION_CONSTRAINT[extractRegion] || '';
      const eraConstraint = extractEra === 'modern'
        ? '【时代硬约束·现代】本项目为现代题材。人物的服饰、发型、随身物件必须是现代日常样式；严禁古装、汉服、唐装、戏服、古风服饰与历史装束。场景也是现代环境（现代都市/室内/现代设施），不要写成古代衙门、宫殿、客栈。'
        : extractEra === 'ancient'
          ? '【时代硬约束·古装】本项目为古装题材。人物的服饰、发型、随身物件必须是所写时代的古装造型；严禁短袖T恤、牛仔裤、西装、手机等现代物件。场景也是对应时代环境。'
          : '';
      // 整部剧本的叙述段（已剥离对白）：作为「出现不少于三次」的唯一统计口径。
      // 台词里提到的角色/场景/道具不算次数，也不作为资产来源。
      const narrationText = stripDialogueForAssets(source);
      const scriptVersion = crypto.createHash('sha1').update(source).digest('hex').slice(0, 16);
      // 剧本场景结构只解析一次（2026-12-10）：旧实现每个资产条目都跑一遍
      // parseScriptStations(source)，50 万字剧本下等于上千次全文扫描，是大剧本卡顿的 CPU 主因。
      const scriptStations = parseScriptStations(source);
      const sceneHeadingsAll = scriptStations.map((s) => s.heading);
      const scenePlaceKeysAll = scriptStations
        .map((sc) => assetNameKey(normalizeSceneHeading(sc.heading || sc.sectionPlace || '', false)))
        .filter(Boolean);
      // 站位改走确定性解析：按「集 + 场景」切分，每个场景一条、只带该场景出场人物。
      // 旧实现用 LLM 从全文自由提取，每次条数随机且随机 id 累积，数量永远对不上。
      if (stationOnly) {
        const result = await buildStationAssets(S, projectId, source);
        // 站位提取只产出站位资产：回包必须带项目完整资产表，
        // 否则前端用它覆盖本地列表后，人物/场景/道具计数会变成 0，
        // 只有刷新页面重新拉 /api/extracted-assets 才恢复。
        const allAssets = S.listExtractedAssets(projectId);
        S.updateJob(genId, { status: 'done', response: {
          assets: allAssets, generated_assets: result.assets,
          source_script_version: scriptVersion,
          source_script_matches_current: true,
          coverage_review: { status: 'complete', unresolved: [] },
          asset_episode_numbers: (Array.isArray(body?.episodes) ? body.episodes : [])
            .map(episodeNumberAny).filter(n => Number.isSafeInteger(n) && n > 0),
          station_count: result.assets.length,
          new_count: result.assets.length,
          scene_count: result.scene_count,
        } });
        // 识别站位后马上出图：只补缺图，人物/场景资产图作为参考，参考不齐的写明原因。
        void autoGenerateStationImages(projectId)
          .then((r) => log.info?.('站位图自动生成', { project_id: projectId, ...r }))
          .catch((e) => log.warnw?.('站位图自动生成失败', { project_id: projectId, error: e.message }));
        return;
      }
      // 按集分别提取再合并：旧实现把整剧 slice(0,12000) 丢给模型，多集时后面的集
      // 全被截掉，max_tokens 2048 又装不下完整 JSON，于是"只有第1集、资产不全"。
      const episodeMap = {};
      // 以剧本正文的集标题切分为主，script_episodes 仅用于在单集正文更长时覆盖。
      // 旧实现只信任 script_episodes，缺集时后续集文本为空，导致"只提取第1集"。
      Object.entries(splitNovelSections(source)).forEach(([key, text]) => {
        const n = episodeNumberAny(key) || 1;
        episodeMap[n] = String(text || '');
      });
      Object.entries(script.script_episodes || {}).forEach(([key, text]) => {
        const n = episodeNumberAny(key);
        if (!n) return;
        const t = String(text || '');
        if (t.trim().length > String(episodeMap[n] || '').trim().length) episodeMap[n] = t;
      });
      // 分场分镜剧本用「4-1 日 内 餐厅」这种场次编号代替「第4集」标题：
      // 旧逻辑认不出集号，整部剧本兜底成第1集，人物/道具的 episodes 全被写成「第1集」。
      // 这里按场次头的集号重新切集，且只在剧本没有「第N集」标题时覆盖，避免误伤正常剧本。
      function splitSceneSeqSections(text) {
        const out = {};
        let curEp = 0;
        let buf = [];
        const push = () => {
          if (!curEp) return;
          const t = buf.join('\n').trim();
          if (t) out[curEp] = out[curEp] ? out[curEp] + '\n' + t : t;
        };
        for (const line of String(text || '').split(/\r?\n/)) {
          const s = line.replace(/^\s*#{1,6}\s*/, '').replace(/^#+\s*/, '')
            .replace(/^\s*\*+\s*/, '').replace(/\s*\*+\s*$/, '').replace(/\s*#+\s*$/, '').trim();
          const m = s.match(/^(\d+)\s*[-－—]\s*\d+[\s\u3000]*([^\s].*)$/);
          if (m && /(内|外)/.test(m[2])) {
            const ep = Number(m[1]) || 0;
            if (ep !== curEp) { push(); curEp = ep; buf = []; }
            buf.push(line);
            continue;
          }
          if (curEp) buf.push(line);
        }
        push();
        return out;
      }
      if (!/^\s*第\s*[0-9一二两三四五六七八九十百零〇]+\s*集/m.test(source)) {
        const seqEps = splitSceneSeqSections(source);
        if (Object.keys(seqEps).length) {
          for (const k of Object.keys(episodeMap)) delete episodeMap[k];
          Object.entries(seqEps).forEach(([k, t]) => { episodeMap[Number(k)] = t; });
        }
      }
      const allEpisodes = Object.keys(episodeMap).map(Number).sort((a, b) => a - b);
      const requested = (Array.isArray(body?.episodes) ? body.episodes : [])
        .map(episodeNumberAny).filter(n => Number.isSafeInteger(n) && n > 0);
      const targets = requested.length
        ? [...new Set(requested)].sort((a, b) => a - b)
        : (allEpisodes.length ? allEpisodes : [1]);
      const targetsSet = new Set(targets);

      // gpt-6.1-sol 在长提示词下会持续返回 ": PING" 保活而不产出内容；
      // claude-opus-4-8 在同一配置通道下稳定返回可解析 JSON。
      const assetFilterRule = remoteConfig.getPrompt('asset_dialogue_filter', promptContracts.ASSET_DIALOGUE_FILTER_RULE);
      // 后台模板 asset_extract_system 为资产提取的唯一系统提示词来源（含性别/年龄字段要求）。
      // 未配置时回退内置常量，保证后台改模板立即影响抽取结果。
      const assetSystemPrompt = remoteConfig.getPrompt('asset_extract_system', '');
      // 专业方法包（资产提取环节）：只提升人·物·场判定与描述质量，不新增资产；后台可单独启停。
      const baseAssetSystem = assetSystemPrompt || ('你是专业的影视资产提取助手，只输出 JSON。\n' + promptContracts.ASSET_EXTRACT_SYSTEM);
      const systemPrompt = skillPack.apply(db, 'asset', baseAssetSystem)
        // 服务端字段契约（2026-12-11）：人物描述只写外观，不写场景/动作/对白。
        // 即使模型没照做，生图前也会被白名单剔除，这里只是减少污染源头。
        + '\n\n【人物描述字段要求（服务端强制）】\n'
        + '- description/image_prompt 只写人物外观：性别、年龄感、五官、脸型、发型（款式/颜色/长度）、肤色、体型、服饰、配饰、标志性特征。\n'
        + '- 禁止在人物描述里写：场景与地点、环境与陈设、剧情动作与事件、其他人物、道具互动、情绪事件、镜头语言（景别/运镜/机位）。\n'
        + '- 同一人物的状态变化（受伤/湿透/换装）写到独立的 state 字段，不要混进 description。\n'
        + '\n【以正文为准：名单不算出场】\n'
        + '- 角色/场景是否要建资产只看剧本正文：▲ 动作行、画面描述、有明确说话人的台词才算「出场」。\n'
        + '- 场景头「人物：A、B、C」只是名单，正文里没有动作和台词的不要输出；对白里提到的人名、地名同样不算出场。\n'
        + '- 只在台词里被提到、从未出场的角色，不要输出。'
        + (regionConstraint ? '\n\n' + regionConstraint : '');
      // 后台「场景提取」(code=code) /「道具提取」(code=co) 模板作为品类细则注入。
      // 这两条模板本身是「只提取单品类」的完整 system 提示词，直接当 system 会与三品类提取
      // 冲突，因此只取其细则部分（跳过「本次任务：只提取XX」首句），作为 user prompt 的
      // 补充规则，让后台改这两条模板能真正影响场景/道具提取。
      function categoryRules(code, fallback) {
        const t = remoteConfig.getPrompt(code, '');
        if (!t) return fallback || '';
        // 后台场景/道具模板自带整套 JSON 结构（道具要求 {"props":[]}），
        // 与主 prompt 的顶层数组输出互斥，会让模型只吐一个品类或解析失败。
        // 这里只保留筛选细则，输出格式统一由主 prompt 决定。
        return t.replace(/^.*本次任务[：:][^\n]*\n?/, '')
          .replace(/【JSON 结构】[\s\S]*?(?=【提取规则】)/, '')
          .trim();
      }
      const sceneRules = categoryRules('code', '');
      // 后台 co 模板写死「叙述段有效出镜 ≥3 次才提取」，会把折扇/棋子/桃核这类
      // 低频道具整条砍掉（对标平台会提）。注入时统一降为 ≥1，其余细则保留。
      const propRules = categoryRules('co', '')
        .replace(/有效出镜次数\s*≥\s*3/g, '有效出镜次数 ≥ 1')
        .replace(/出现\s*3\s*次及以上/g, '出现 1 次及以上')
        .replace(/不足\s*3\s*次直接过滤/g, '不足 1 次直接过滤');
      const categoryRuleText = [sceneRules && '【场景提取细则（后台模板 code=code）】\n' + sceneRules,
        propRules && '【道具提取细则（后台模板 code=co）】\n' + propRules].filter(Boolean).join('\n\n');
      // 人物外观文本白名单清洗：模型偶尔把剧本段落/台词/动作写进 description 与 image_prompt。
      // 这里统一清洗，只保留外观/服饰/配饰类短句，原文保留在 description_raw 供用户展开查看。
      const sanitizeLook = (text) => {
        const raw = String(text || '').trim();
        if (!raw) return { text: '', changed: false, removed: [], raw };
        const out = assetPrompt.cleanCharacterText(raw);
        let clean = String(out.text || '').trim();
        if (clean.length > 140) clean = clean.slice(0, 140);
        const changed = !!out.changed || clean !== raw;
        return { text: clean, changed, removed: out.dropped || [], raw };
      };
      const merged = new Map();
      const failures = [];
      // ===== 资产提取实时进度反馈（2026-12-08；2026-12-10 增加 5s 心跳）=====
      // 大剧本（10 万~50 万字）单次提取要几十分钟，此前只有整集完成才更新进度，
      // 第一集模型返回前前端一直停在 0%，看起来像"卡死"。这里：
      // 1) 5s 心跳，持续刷新已用时；2) 按块完成推进百分比；3) 每次模型阶段切换写 message。
      const totalEpisodes = targets.length;
      let doneEpisodes = 0;
      let totalTasks = 0;   // 段级任务数：一集可能拆成多段
      let doneTasks = 0;
      const progressStartedAt = Date.now();
      let progressMessage = '';
      function reportAssetProgress(message) {
        if (message) progressMessage = message;
        const denom = totalTasks || totalEpisodes;
        const percent = denom ? Math.min(99, Math.round(doneTasks * 100 / denom)) : 0;
        const elapsedSec = Math.max(0, Math.round((Date.now() - progressStartedAt) / 1000));
        try {
          const prev = S.getJob(genId) || {};
          const prevResponse = (prev && typeof prev.response === 'object' && prev.response) ? prev.response : {};
          S.updateJob(genId, { response: {
            ...prevResponse,
            asset_progress: {
              phase: 'extracting', percent,
              done: Math.min(doneTasks, denom), total: denom,
              elapsed_seconds: elapsedSec,
              message: (progressMessage || `已完成 ${doneTasks}/${denom} 段`) + `（已用时 ${elapsedSec}s）`,
            },
          } });
        } catch (_) {}
      }
      const progressHeartbeat = setInterval(() => reportAssetProgress(''), 5000);
      if (progressHeartbeat.unref) progressHeartbeat.unref();
      reportAssetProgress(`正在准备提取（共 ${totalEpisodes} 集）`);

      // ===== 大剧本提速（2026-12-10）：逐集三路并发 + 6 路 worker =====
      // 旧实现每集串行调用 3 次模型（主提取 → 道具补提 → 人物补提），10 万字≈40 集=120 次调用、
      // 30~60 分钟。现在每集把三路调用同时发起，并用 6 路 worker 并行处理 6 集，
      // 耗时约为原来的 1/4~1/6。仍按集处理（不合并多集），prompt 与旧口径完全一致，召回不受影响。
      let modelCallCount = 0;
      let episodeTaskCount = 0;
      let assetCacheHits = 0;
      const episodeTextOf = (n) => {
        const t = String(episodeMap[n] || '').trim();
        return t || (targets.length === 1 ? source : '');
      };
      // 长剧本切块（2026-12-10）：单集十几万字时，旧实现把整集丢给模型但提示词只取
      // 前 18000 字，后面的内容完全没被读，"只有一集/人物不全"就是这么来的。
      // 这里按「第N场 / 场景N / S01 / 内景外景」切场景，再贪心打包成不超过 CHUNK 字的块；
      // 没有场景头就按段落边界切，并保留 200 字重叠，避免边界人物被截断。
      const ASSET_CHUNK_CHARS = 10000;
      function splitAssetChunks(text, maxChars) {
        const t = String(text || '');
        if (t.length <= maxChars) return [t];
        const SCENE_HEAD = /^\s*(?:\d+[.、)．]\s*)?(?:第\s*[0-9零〇一二两三四五六七八九十百]+\s*场|场景\s*[0-9]+|S\d+\b|内景|外景|INT\.|EXT\.|\d+\s*[-－—]\s*\d+)/i;
        const lines = t.split('\n');
        const starts = [];
        lines.forEach((line, i) => { if (SCENE_HEAD.test(line)) starts.push(i); });
        const parts = [];
        if (starts.length) {
          if (starts[0] > 0) parts.push(lines.slice(0, starts[0]).join('\n'));
          for (let i = 0; i < starts.length; i += 1) {
            const end = i + 1 < starts.length ? starts[i + 1] : lines.length;
            parts.push(lines.slice(starts[i], end).join('\n'));
          }
        } else {
          parts.push(t);
        }
        const chunks = [];
        let buf = '';
        for (const p of parts) {
          if (!p.trim()) continue;
          if (p.length > maxChars) {
            if (buf.trim()) { chunks.push(buf); buf = ''; }
            let rest = p;
            while (rest.length > maxChars) {
              let cut = rest.lastIndexOf('\n', maxChars);
              if (cut < maxChars * 0.5) cut = maxChars;
              chunks.push(rest.slice(0, cut));
              rest = rest.slice(Math.max(0, cut - 200));
            }
            if (rest.trim()) buf = rest;
            continue;
          }
          if (buf && buf.length + p.length + 1 > maxChars) { chunks.push(buf); buf = ''; }
          buf = buf ? buf + '\n' + p : p;
        }
        if (buf.trim()) chunks.push(buf);
        return chunks.length ? chunks : [t];
      }
      // 逐集一个任务（不合并多集）：多集合并实测会让模型漏掉低频道具、并把跨集日常服装
      // 误判成人物变体（剑鞘/锁灵钉这类低频道具召回下降）。提速改由「三路并发 + 6 路 worker」承担。
      const epJobs = [];
      for (const tEp of targets) {
        const text = episodeTextOf(tEp);
        if (!text) { failures.push(`第${tEp}集：剧本文本为空`); continue; }
        // 一集拆成多段并行提取：保证 100% 正文都进入模型，不再只读前 18000 字。
        const chunks = splitAssetChunks(text, ASSET_CHUNK_CHARS);
        chunks.forEach((ct, ci) => {
          epJobs.push({ episodes: [tEp], text: ct, chunk: ci + 1, chunkTotal: chunks.length });
        });
      }
      // 每个资产条目回填集号：只认本块包含的集；模型没写或写错时默认整块。
      function itemEpisodeTags(item, allowed) {
        if (Array.isArray(item?.__eps) && item.__eps.length) return [...item.__eps];
        const raw = item?.episodes;
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        const nums = [...new Set(list.map(episodeNumberAny)
          .filter((n) => Number.isSafeInteger(n) && n > 0 && allowed.includes(n)))].sort((a, b) => a - b);
        return (nums.length ? nums : allowed.slice()).map(episodeTag);
      }
      const addItemEps = (list, tags) => {
        for (const t of tags) if (!list.includes(t)) list.push(t);
      };
      // 统一模型调用：两次重试 + 解析 + 缓存。main/props/chars 三类共用。
      // 资产 JSON 解析容错：模型偶尔会在 JSON 前后写说明，或因 max_tokens 截断。
// 先做括号平衡提取，再对截断的输出裁到最后一个完整对象并补 ]，尽量救回资产，
// 避免整段内容被判为「无法解析」而丢掉人物。
      // 模型常把资产返回成「分类包裹」结构，例如：
//   [{"人物":[...],"场景":[...],"道具":[...]}] 或 {"人物":[...],"地点":[...]}
// 旧解析把它当普通数组收下，包裹里的资产随后全部被过滤掉（表现就是"人物不全/场景为0"）。
// 这里统一递归展开分类键，只保留真正的资产对象。
      function normalizeParsedAssets(arr) {
        if (!Array.isArray(arr)) return null;
        const CAT = ['人物', '角色', '人物列表', '场景', '地点', '场景列表', '道具', '物件', '物品', '道具列表',
          'assets', 'generated_assets', 'data', 'characters', 'persons', 'scenes', 'props', 'items', 'locations', 'roles'];
        // 分类键 → 资产类型。模型把场景塞进「道具」或漏写 type 时，以它所在的分类为准。
        const TYPE_OF_KEY = {
          人物: '人物', 角色: '人物', 人物列表: '人物', characters: '人物', persons: '人物', roles: '人物',
          场景: '场景', 地点: '场景', 场景列表: '场景', scenes: '场景', locations: '场景',
          道具: '道具', 物件: '道具', 物品: '道具', 道具列表: '道具', props: '道具', items: '道具',
        };
        const out = [];
        const push = (v, forceType) => {
          if (Array.isArray(v)) { v.forEach((x) => push(x, forceType)); return; }
          if (!v || typeof v !== 'object') return;
          const lists = CAT.map((k) => [k, v[k]]).filter((pair) => Array.isArray(pair[1]));
          if (lists.length) { lists.forEach(([k, list]) => list.forEach((x) => push(x, TYPE_OF_KEY[k] || forceType))); return; }
          const item = { ...v };
          if (forceType) item.type = forceType;
          out.push(item);
        };
        arr.forEach((v) => push(v));
        const kept = out.filter((v) => v && typeof v === 'object' && !Array.isArray(v) && (v.type || v.name || v.asset_type || v.title));
        if (!kept.length && out.length > 0) return null; // 全是无法识别的结构 → 触发重试
        return kept;
      }
      function parseAssetArray(raw) {
        const cleaned = String(raw || '').replace(/```json/gi, '').replace(/```/g, '').trim();
        if (!cleaned) return null;
        try { const a = JSON.parse(cleaned); if (Array.isArray(a)) return a; } catch (_) {}
        const start = cleaned.indexOf('[');
        if (start < 0) return null;
        let depth = 0, inStr = false, esc = false, endIdx = -1;
        for (let i = start; i < cleaned.length; i += 1) {
          const ch = cleaned[i];
          if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
          }
          if (ch === '"') { inStr = true; continue; }
          if (ch === '[') depth += 1;
          else if (ch === ']') { depth -= 1; if (depth === 0) { endIdx = i; break; } }
        }
        if (endIdx > start) {
          const body = cleaned.slice(start, endIdx + 1);
          try { const a = JSON.parse(body); if (Array.isArray(a)) return a; } catch (_) {}
        }
        // 截断修复：保留到最后一个完整的 }，补上 ] 再解析
        const body = endIdx > start ? cleaned.slice(start, endIdx + 1) : cleaned.slice(start);
        const lastObj = body.lastIndexOf('}');
        if (lastObj > 0) {
          const repaired = (body.slice(0, lastObj + 1) + ']').replace(/,\s*]/g, ']');
          try { const a = JSON.parse(repaired); if (Array.isArray(a)) return a; } catch (_) {}
        }
        return null;
      }
      // 模型拒答识别（2026-12-22）：模型偶发回「抱歉，我无法提供该提取结果。」这类短文本。
      // 旧实现把它当普通「无法解析」，连试两次同一个模型，整批人物/道具/场景随之丢失，
      // 用户看到的就是「资产提取不全」。识别为拒答后换一个文本模型再试一次。
      function looksLikeModelRefusal(text) {
        const t = String(text || '').replace(/```/g, '').trim();
        if (!t || t.length > 400) return false;
        if (/^(?:抱歉|很抱歉|对不起|我无法|我不能|Sorry|I'm sorry|I am sorry|I can't|I cannot)/i.test(t)) return true;
        return /(无法|不能|不便)(提供|协助|完成|满足|给出)/.test(t) || /作为(?:一个)?\s*(?:AI|人工智能)/.test(t);
      }
      // 换模型兜底的候选：取后台已启用文本通道里的其它模型 ID（不同供应商，避开同一审核口径）。
      function pickAlternateTextModel(excludeModel) {
        try {
          const rows = db.prepare("SELECT model FROM ai_service_configs WHERE service_type='text' AND is_active=1 AND (deleted_at IS NULL OR deleted_at='')").all();
          const ids = [];
          for (const r of rows) {
            try {
              const arr = JSON.parse(r.model);
              if (Array.isArray(arr)) ids.push(...arr.map((x) => String(x || '').trim()));
            } catch (_) {}
          }
          const exclude = String(excludeModel || '').toLowerCase();
          const uniq = [...new Set(ids)].filter((m) => m && m.toLowerCase() !== exclude && !/^m\d$/i.test(m));
          return uniq.find((m) => /deepseek|claude|gemini|glm|kimi/i.test(m)) || uniq[0] || '';
        } catch (_) {
          return '';
        }
      }
      async function callAssetModel(kind, promptText, systemText, maxTokens, timeoutMs) {
        const hash = crypto.createHash('sha1')
          .update(kind).update('\u0000').update(String(maxTokens))
          .update('\u0000').update(String(systemText || ''))
          .update('\u0000').update(promptText).digest('hex');
        const cached = assetCacheGet(hash);
        if (cached) {
          const norm = normalizeParsedAssets(cached);
          if (Array.isArray(norm)) { assetCacheHits += 1; return { arr: norm, cached: true }; }
        }
        let lastErr = '';
        let forcedModel = '';
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            modelCallCount += 1;
            const out = await aiClient.generateText(db, log, 'text', promptText, systemText, {
              model: forcedModel || 'claude-opus-4-8', max_tokens: maxTokens, temperature: 0, silence_timeout_ms: timeoutMs,
            });
            const cleaned = String(out || '').replace(/```json/gi, '').replace(/```/g, '').trim();
            // 拒答不是「解析失败」：换模型重试一次，仍拒答才把「模型拒答」作为失败原因上报。
            if (!cleaned.startsWith('[') && looksLikeModelRefusal(cleaned)) {
              const alt = forcedModel ? '' : pickAlternateTextModel('claude-opus-4-8');
              if (alt) {
                forcedModel = alt;
                lastErr = '模型拒答，已换模型重试';
                log.warnw?.('[资产提取] 模型拒答，换模型重试', { kind, alt, head: cleaned.slice(0, 80) });
                continue;
              }
              lastErr = '模型拒答（内容审核），该批未提取';
              log.warnw?.('[资产提取] 模型拒答', { kind, head: cleaned.slice(0, 120) });
              continue;
            }
            let parsed = normalizeParsedAssets(parseAssetArray(cleaned));
            if (!Array.isArray(parsed)) {
              const wrapped = cleaned.match(/\{[\s\S]*\}/);
              if (wrapped) {
                try {
                  const obj = JSON.parse(wrapped[0]);
                  const keys = ['assets', 'generated_assets', 'data', 'characters', 'persons', 'scenes', 'props', 'items',
                    '人物', '角色', '人物列表', '场景', '地点', '道具', '物件', '物品'];
                  const lists = keys.map((k) => obj?.[k]).filter(Array.isArray);
                  if (lists.length) parsed = normalizeParsedAssets(lists.flat());
                } catch (_) {}
              }
            }
            if (Array.isArray(parsed)) { assetCacheSet(hash, parsed); return { arr: parsed, cached: false }; }
            log.warn('[资产提取] 模型输出无法解析', { kind, len: cleaned.length, head: cleaned.slice(0, 160), tail: cleaned.slice(-160) });
            lastErr = '模型未返回可解析的资产';
          } catch (e) {
            lastErr = e.message || '模型调用失败';
          }
        }
        return { arr: null, error: lastErr };
      }
      // 逐集并行：默认 8 路 worker（每路 3 个并发模型调用），单集拆段后同样按段调度。
      let nextJobIndex = 0;
      totalTasks = epJobs.length;
      reportAssetProgress(`正在准备提取（共 ${totalEpisodes} 集 / ${totalTasks} 段）`);
      const EP_WORKERS = Math.max(1, Math.min(8, epJobs.length));
      async function extractEpisodeWorker() {
        while (nextJobIndex < epJobs.length) {
        const chunk = epJobs[nextJobIndex++];
        const ep = chunk.episodes[0];
        const chunkEpNums = chunk.episodes;
        const chunkLabel = chunk.chunkTotal > 1 ? `第${ep}集（第${chunk.chunk}/${chunk.chunkTotal}段）` : `第${ep}集`;
        try {
        episodeTaskCount += 1;
        reportAssetProgress(`正在提取${chunkLabel}（${doneTasks}/${totalTasks} 段已完成）`);
        // 关键：用当前段文本，不能再用 episodeTextOf(ep) 取整集，否则后面段落还是被丢掉。
        const chunkText = chunk.text;
        const aliasText = extractDialogueForAliases(chunkText);
        if (!chunkText.trim()) { failures.push(`${chunkLabel}：剧本文本为空`); continue; }
        const prompt = `从下面的剧本第 ${ep} 集中提取人物、场景、道具资产。\n`
          + '严格只输出 JSON 数组，每个元素字段：type（人物|场景|道具）、name、description、image_prompt、episodes；人物额外输出 gender（男|女；实在无线索时留空，不要写"信息未知"）、age（只写儿童|少年|青年|中年|老年之一）、role、aliases、appearance{build,hair,face,skin}、outfit{top,bottom,outerwear,shoes,accessories}、marks[]、inferred_fields[]、evidence。\n'
          + '【aliases 硬规则】只从叙述段（非台词行）提取该人物自己的正式别称：小名、曾用名、化名、绰号、封号、官职全称、姓名简称（沈云蘅→云蘅）。别名必须是"名字本身"的另一种叫法；以下一律不算别名，禁止输出：台词呼语与代称（你、您、我、他、她、客官、公子、姑娘、小姐、大人、夫人、老爷、太太、少爷、掌柜、老板、先生、师父/师傅、师兄/师姐/师弟/师妹、兄台、殿下、陛下、王爷、娘娘、军爷、诸位、众人、来人）、亲属称谓（爹、娘、哥、姐、妹、弟、叔、伯、姨、舅、婶、嫂、爷、奶、丈夫、妻子、儿子、女儿）、身份职业（侍卫、丫鬟、仆妇、管家、小二、车夫、大夫、长老、掌门）、以及「XX公子」「XX姑娘」「XX大人」「XX师父」这类"名字+称呼"的组合。台词里别人怎么叫他，一律不算别名。没有就写空数组 []，禁止为填满而编造。\n'
          + '【主版只写首次出镜造型·强制】原版条目（不带状态括号的那条）的 description 与 image_prompt 只能写该人物第一次出镜时的服装、发型、五官、体态、随身配饰。禁止写入后续集数才出现的伤口、流血、血迹、病斑、衣衫破损、湿透、伤残、换装，也不要写「后续状态为…」这种跨集叙述。这些只能出现在对应变体条目里。\n'
          + '【信息来源】外貌与服饰优先用剧本明确写到的内容；剧本没写到的，按人物身份、职业、年龄、时代与项目故事背景，补全"普通、不出挑"的外貌（如常见的短发、素色布衣），并把推断出来的项写进 inferred_fields 数组。禁止凭空添加伤疤、纹身、残疾、奇特配饰等标志性特征（剧本没写就不写）。\n'
          + '人物如因受伤、染血、衣物破损、换装、素服、便装、睡袍/衬衫等服装变化、被绑、孕肚等出现与原版不同的外观状态，必须额外输出一条人物变体：name 写成「原版名（状态）」，并填 variant_of=原版人物名、variant_label=状态简称、state_description=具体外观差异。原版条目 variant_of 留空。变体不是新角色，不要重复算作独立人物。\n'
          + '【按集状态】只根据本集剧本写这一集的状态；同一人物在不同集有不同状态（受伤、服饰不同等）时，每集各出一条独立变体，不要跨集合并成一条。\n'
          + '【服装差异必填】state_description 必须按「原版穿X → 本状态改为Y」写清服装变化；受伤/湿透/沾污也要写明原版服装哪些保留、哪一处破损或浸湿。禁止只写「受伤」「湿透」这类笼统词。\n'
          + '【只写人物外观】description 与 state_description 只写这个人物本身长什么样、穿什么、有什么状态变化；禁止写「该外观在XX画面中出现」「出现在卧室」「多次出镜」这类场景/镜头/出场元叙述。\n'
          + '变体的 image_prompt 必须逐项写清：五官脸型肤色身形与原版一致；原版服装是什么；本状态改成什么服装；哪一处破损/染血/湿透/新增配饰。不要写成另一个人，也不要只写「与原版相同」。变体的排版格式必须与原版参考图完全一致：原版是三视图加面部特写，变体就也是三视图加面部特写，位置、视角、格数、背景、留白全部照搬，只换服饰。\n'
          + '【头部规则】脸型、五官、肤色、身形永不变。发型、头饰默认与原版一致，只有剧本明确写出本集该角色有发型或头饰变化（如发髻散乱、摘下发簪）时，才在 state_description 与 image_prompt 里写明这一处变化；剧本没写就绝不写发型头饰变化。只是头发被雨淋湿/汗湿（湿发）不单独生成变体。\n'
          + '【小变化不建变体·强制】仅头发湿/汗湿、衣物湿透、衣衫凌乱、脸上沾灰/沾水、轻微褶皱、局部小污渍等幅度不大的临时变化，一律不新建变体资产。剧本明确写出持续状态变化（如受伤伤病、病斑褪去、道具折断碎裂、场景崩塌或香火熄灭）时，必须建变体，不受整套换装与出镜次数限制。\n'
          + `episodes 字段必须固定写 ["第${ep}集"]，不要用 E01 或其它写法。\n`
          + 'gender 必须结合本集剧本里的称谓、代词（他/她）、身份描写（青年男性/女子/妇人等）、称呼（夫人/小姐/姑娘→女；公子/少爷/老爷/师兄→男）和姓名习惯推断为 男 或 女；严禁因为"没有直接写男/女"就填"信息未知"，只有完全没有任何性别线索时才写"信息未知"。男扮女装等剧情以剧本明示为准。age 按人物身份与称谓推断一个大概年龄段，只能输出儿童/少年/青年/中年/老年之一（如县令中年、姨娘中年、丫鬟青年、老夫人老年、孩童儿童、学生少年），剧本写了具体岁数要先换算成对应年龄段（如8岁→儿童、16岁→少年、28岁→青年、45岁→中年、70岁→老年）；无论如何 age 禁止输出阿拉伯数字、禁止输出"信息未知"，也不要写"大概"两字。\n'
          + '不要输出人物站位，站位按剧本场景另行识别。\n'
          + '以剧本全文为依据：叙述段和对白都要读。对白中的说话人必须提取（有台词即视为出场）；只在台词里被提到、没有出场的角色标 role="提及未出场"；对白中明确提到的地点、道具也要提取。对白只能用来判断谁出场与推断性别年龄，禁止把对白原文写进 description 或 image_prompt。\n'
          + '【人物 description 写法·唯一规范】description 是给画师的定妆说明，一段话 60–180 字，固定顺序：年龄段与性别 → 体型身高 → 发型发色发长 → 脸型与五官（眉、眼、鼻、下颌）→ 肤色与气质质感 → 服饰（上装/下装/外套/鞋，含颜色、材质、新旧）→ 标志性特征（仅限剧本明确写到的伤疤、胎记等）。\n'
          + '【服饰只写身上穿的·强制】outfit 只写该人物在主版首次出镜时实际穿在身上的衣物；被脱下、拿在手里、丢在/放在一旁、递给别人的衣物（例如刚脱下的内衣、外套、毛巾）一律不得写入描述；同一场景先裹浴巾后换裙子的，主版只写首次出镜造型，后续换装/换状态交给变体条目表达。禁止把其他角色的衣物或道具（手机、钥匙、包等）写进该角色 outfit。\n'
          + '【整件式衣物·强制】浴巾、浴袍、浴衣、披风、斗篷等整件式穿着写成「身上只裹着一条X」或「身披X」，不得拆成上装+下装；剧本说「裹着浴巾」就是一条，不要补下装。\n'
          + '【不堆砌套话·强制】只写剧本能确认或按身份合理补的必要信息，禁止用「体态匀称、身高中等、脸型端正、五官平和、肤色自然」这类无信息量套话凑字数；剧本没写的五官/体型宁可省略，不要编造。\n'
          + '【description 禁止项·强制】绝不写入：场景、地点、环境、陈设、天气光线；动作与事件（跪、擦、走、说话）；对白和引号内容；其他人物及人物关系；情节与情绪事件；剧本格式符号（▲、【】、"第X集"、场景头"内/外 日/夜"）；"未知、不详、信息未知、待补充"；任何给模型的指令或"【一致性】【剧情动作】"这类模板块。\n'
          + '【结构化字段·强制】人物条目除 description 外，必须同时输出以下字段，便于服务端校验与重拼：\n'
          + '  appearance: { build（体型身高）, hair（发型发色发长）, face（脸型与眉/眼/鼻/下颌）, skin（肤色与质感） }；\n'
          + '  outfit: { top, bottom, outerwear, shoes, accessories }（每个字段写颜色/材质/新旧，没有就空字符串）；\n'
          + '  marks: []（仅剧本明确写到的伤疤、胎记、划伤、病斑，没有就空数组）；\n'
          + '  inferred_fields: []（上面哪些项是按身份推断补全的，写字段名如 "hair"、"outfit.top"）；\n'
          + '  evidence: 原文出处片段，仅供人工核对，禁止拼进 description。\n'
          + '【变体 description 写法】格式固定为「基于{主版名}，」+ 只写相对主版的变化：服饰（整套或局部）、可见状态（新增伤痕、妆容、脏污、湿身、年龄阶段）。不重复主版的五官发型体型，不写场景、动作、对白。变体必须与主版有可见差异；与主版服饰和状态相同就不要建变体（宁可不建）。\n'
          + (eraConstraint ? eraConstraint + '\n' : '')
          + '【外貌与服饰必须附原文依据·evidence】人物每条额外输出 evidence 字段：从本集剧本里逐字摘录能支撑该人物外貌/服饰描述的那句原文（含服饰、长相的描写句）。剧本明确写了服饰就照抄原句；剧本没写外貌或服饰就不要编造、evidence 填空字符串、描述里也不得写具体颜色款式。禁止把脑补的内容当作剧本原文。\n'
          + '把这一集里所有真实出场的人物、空间、道具物件都列出来，包括手持小物、陈设器具，不要遗漏。\n'
          + '【道具描述禁令】道具的 description 与 image_prompt 只写物件本身（品类、尺寸、材质、颜色、磨损、刻字等外观）；严禁出现任何人物姓名、人物动作或人物交互（例如「XX抱着」「XX拿起」「XX佩戴」），人物动作只用于判断道具是否出镜，禁止写进道具描述。\n'
          + '【名单必须完整且稳定】同一份剧本每次提取必须得到相同数量的人物：本集所有说话人、所有在画面中出场并执行动作的人物，一个不漏全部列出；只在叙述段有可见动作或镜头指向的人物全部列出；仅台词提及、叙述段无出镜的不列；禁止凭印象增删人物、禁止合并或拆分同一人物。\n'
          + '【同一人物只一条·强制】同一人物只能输出一条人物资产。手机/视频/照片/监控画面里出现、且随后在同一场景里有名字或台词的人，必须归并到有名字的角色条目（例如手机画面里的男子随后被叫「富二代」，只输出「富二代」一条），禁止再单独输出「青年男子/年轻女子/男子/女子」这类泛称条目；泛称只能用于全剧始终没有姓名也没有台词的路人。\n'
          + '【场景名取剧本原名·强制】场景头有多种写法：【场景X：名称】、1-1 墓园 日 外、1-1墓园 日 外、4-2 日 内 客厅、INT. CEMETERY - DAY、EXT. GRAY RESIDENCE - NIGHT、## S01｜标题。name 只取其中的「地点名」，去掉集-场编号、日/夜/晨/昏与 内/外 后缀；本集出现的每一个不同地点都要各输出一条，禁止只输出一个、禁止把不同地点合并；同一地点多次出现只输出一条。\n'
          + '不要输出任何解释文字。\n\n'
          + assetFilterRule
          + (categoryRuleText ? '\n\n' + categoryRuleText : '')
          + `\n\n第${ep}集剧本：\n` + chunkText.slice(0, 18000)
          + (aliasText ? `\n\n【本集台词（只用于提取 aliases，禁止据此新增人物/场景/道具，禁止写进 description/image_prompt，禁止计出镜）】\n${aliasText.slice(0, 8000)}` : '');
        // 三路调用（主提取 + 道具专项 + 人物专项）互不依赖，全部并发发起（2026-12-10）：
        // 单集耗时从「主 → 道具 → 人物」三次串行降为一次模型往返；配合 6 路 worker，
        // 大剧本整体提速 4~6 倍。三份 prompt 与逐集旧口径完全一致，召回不受影响。
        const propPassPrompt = '只从下面的剧本全文（含对白）提取道具/物件候选，人物与场景一律不要输出。\n'
          + '严格只输出 JSON 数组，每个元素字段：type 固定为"道具"、name、description、image_prompt、episodes、evidence（原文出处片段）。\n'
          + '逐场景扫描人物操作过、被镜头强调过、被剧情用到过的物件；出现一次也列出候选，宁可多列，最终由系统统一判定分级。\n'
          + '藏在夹层、抽屉、袋内、盒中、衣袋里的物件也要单独列出（它们常是剧情关键证据）。\n'
          + '【先分类再输出】每个候选在心里先归入下面一类，并在 description 开头用一个词标注分类：\n'
          + '  服饰穿戴（穿在身上或随身佩戴的衣物鞋帽首饰）、场景陈设（构成空间的家具/固定装置/普通餐具器皿/灯具植物）、\n'
          + '  剧情道具（被角色操作、藏匿、递出、破坏，或作为信物/证据/凶器/钥匙/关键文件等推动情节的物件）、\n'
          + '  泛指日用品（无特征的日常消耗品与背景杂物）。\n'
          + '服饰穿戴与场景陈设照样输出候选（后续会并入人物服饰/场景），但 description 要写清它是穿在谁身上或摆在哪。\n'
          + '只提完整物件，不拆部件：扶手、靠背、椅腿、桌腿、把手、抽屉、灯罩、瓶盖这类零件属于所属整体，一律并入整体名，不要单独建卡。\n'
          + 'description 与 image_prompt 只写物件本身的材质、尺寸、颜色、磨损与标志性特征，禁止写人物姓名与动作。\n'
          + 'name 只写物件本体名称，不要写（折断）（碎裂）等状态后缀，也不要写「断裂的XX」「破碎的XX」这类状态前缀，状态变体由系统另行生成。\n'
          + '香火、烟气、灰烬、横梁、石柱、地面、山雾、墙面、门窗属于环境现象或建筑结构，不算道具；人体部位、抽象概念、声光天气也不算。\n'
          + '每项必须能在原文找到依据（evidence 逐字摘录）；确实没有才输出 []。\n'
          + (propRules ? propRules + '\n' : '')
          + `\n第${ep}集剧本：\n` + chunkText.slice(0, 18000);
        const charPassPrompt = '只从下面的剧本全文（含对白）提取人物资产，场景与道具一律不要输出。\n'
          + '严格只输出 JSON 数组，每个元素字段：type 固定为"人物"、name、description、image_prompt、gender、age、role、aliases、evidence、episodes、appearance{build,hair,face,skin}、outfit{top,bottom,outerwear,shoes,accessories}、marks[]、inferred_fields[]。\n'
          + '只列出真正出场的人物：有 ▲ 动作、有画面描述、或有台词的说话人本人；只在台词里被提到、或只出现在场景头「人物：」名单里的人一律不要输出。\n'
          + 'description 是定妆说明：一段话 60–180 字，顺序为年龄段与性别→体型→发型→脸型五官→肤色→服饰→标志特征；只写外貌与服饰，禁止场景、动作、对白、其他人物、剧本符号与"未知"。剧本没写的按身份补全普通外貌并记入 inferred_fields。\n'
          + 'image_prompt 与 description 同源，只能是上面这些外观字段的拼装，单条不超过 120 字；禁止出现场景标题、▲动作行、引号台词、人物动作、地点环境或其他人物姓名。\n'
          + 'gender 必须根据称谓、代词、身份描写、姓名习惯推断为 男/女，只有完全无线索才写"信息未知"。\n'
          + 'aliases 只收小名/曾用名/化名/绰号/封号/官职全称/姓名简称；严禁把呼语、亲属称谓、身份职业和「XX公子」「XX姑娘」这类称呼当别名。\n'
          + `\n第${ep}集剧本：\n` + chunkText.slice(0, 18000);
        reportAssetProgress(`正在提取第 ${ep} 集（主提取 + 道具/人物补提并行）`);
        const [mainRes, propRes, charRes] = await Promise.all([
          callAssetModel('assets-main', prompt, systemPrompt, 16384, 120000),
          callAssetModel('assets-props', propPassPrompt, systemPrompt, 8192, 180000),
          callAssetModel('assets-chars', charPassPrompt, systemPrompt, 8192, 180000),
        ]);
        // 主提取是基底：失败则本集记入 failures（旧口径一致，不做静默降级）。
        // 主提取是基底；失败时先用「道具/人物专项」返回兜底，三路全失败才记失败。
        // 旧实现主提取一失败就 continue，模型偶尔吐一段不可解析的 JSON 就整集没有资产，
        // 页面表现就是「提取不出资产、生成不了图」。
        let arr = Array.isArray(mainRes.arr) ? mainRes.arr : [];
        const salvaged = !arr.length;
        if (salvaged) {
          arr = [
            ...(Array.isArray(propRes.arr) ? propRes.arr.map((x) => ({ ...x, type: '道具' })) : []),
            ...(Array.isArray(charRes.arr) ? charRes.arr : []),
          ];
          if (!arr.length) {
            failures.push(`${chunkLabel}：${mainRes.error || '模型未返回可解析的资产'}`);
            continue;
          }
          log.warnw?.('主提取失败，已用道具/人物专项结果兜底', {
            label: chunkLabel, count: arr.length, error: mainRes.error || '',
          });
        }
        if (!salvaged && !Array.isArray(propRes.arr)) failures.push(`${chunkLabel}：${propRes.error || '道具补提未返回可解析数组'}`);
        else if (!salvaged) for (const x of propRes.arr) arr.push({ ...x, type: '道具' });
        // 确定性道具候选：动作句里的强信号补齐模型漏掉的低频道具（逐集扫描并保留集号）。
        for (const cEp of chunkEpNums) {
          for (const c of inferPropCandidates(episodeTextOf(cEp))) {
            if (arr.some((x) => x && x.type === '道具' && assetNameKey(x.name) === assetNameKey(c.name))) continue;
            arr.push({
              type: '道具', name: c.name,
              description: c.snippet,
              image_prompt: `${c.name}，单件道具，材质与磨损按原文，纯色背景，产品图`,
              __eps: [episodeTag(cEp)],
            });
          }
        }
        // 人物专项补提：主 prompt 一次带三类，偶发只回主角、漏掉妇人和幼童这类配角。
        // 失败必须记录并重试，不允许静默吞掉（旧实现 catch 后什么都不做）。
        if (!salvaged && !Array.isArray(charRes.arr)) failures.push(`${chunkLabel}：${charRes.error || '人物补提未返回可解析数组'}`);
        else if (!salvaged) for (const x of charRes.arr) {
          // 人物专项偶尔会把器物/地点也列进来；尊重模型显式给的 type，别一律强转成人物，
          // 否则「环首刀」「山神庙」会被挂成人物卡。
          const t = String(x?.type || '').trim();
          arr.push({ ...x, type: ['人物', '场景', '道具'].includes(t) ? t : '人物' });
        }
        // 全剧场景名（确定性解析，已在上方统一解析），用于把误塞进「人物」的地点名剔掉。
        const scenePlaceKeys = scenePlaceKeysAll;
        const personNameKeys = arr.filter((x) => x && x.type === '人物')
          .map((x) => assetNameKey(x.name)).filter(Boolean);
        // 本集明确列出的原版人物名，用于兜底识别模型没写 variant_of 的状态变体。
        const baseCandidates = arr
          .filter(x => String(x?.type || '').trim() === '人物' && !variantNameParts(x.name))
          .map(x => String(x.name || '').trim())
          .filter(Boolean);
        // 模型已经显式给出某个原版的变体时，不再对该原版跑描述兜底，避免重复变体。
        const explicitVariantBases = new Set();
        for (const x of arr) {
          const base = String(x?.variant_of || '').trim() || variantNameParts(x.name)?.base;
          if (base) explicitVariantBases.add(assetNameKey(base));
        }
        for (const a of arr) {
          const itemEps = itemEpisodeTags(a, chunkEpNums);
          let type = String(a.type || '').trim();
          if (!['人物', '场景', '道具'].includes(type)) {
            type = a.characters ? '人物' : a.scenes ? '场景' : a.props ? '道具' : '人物';
          }
          let name = String(a.name || '').trim();
          if (!name) continue;
          // 字幕/转场提示不是人物：片名浮现、黑场、淡入淡出等。
          if (/^(片名浮现|片名|黑场|淡入|淡出|字幕|剧名|标题|片头|片尾|END|THE END|完)$/i.test(name)) continue;
          // 画面字幕/系统提示不是人物（2026-12-08）：系统流剧本里有大量
          // （画面文字，白色字幕，简洁无边框）"任务判定：已撤销" 这类画面字幕行，
          // stripDialogueForAssets 清不干净，模型会把引号里的文字当成人物名，
          // 产出 "任务判定 / "异常 / "00 / "01 / 系统音 / 系统 这类垃圾人物。
          // 真实人物名不会以引号开头，也不会是纯数字代号或"系统音"这类提示词。
          if (type === '人物') {
            // 模型历史上被要求把「提及未出场」也列出来；这类不是出场角色，直接拒收。
            if (/提及未出场|未出场|只在台词|仅被提及/.test(String(a.role || '') + String(a.appearance_status || ''))) continue;
            const junkName = /^["'「“『]/.test(name)                       // 引号开头的字幕文字
              || /^(系统音|系统|旁白|画外音|环境音|音效|BGM|字幕|画面文字)$/i.test(name)
              || /^\d{1,3}$/.test(name);                                   // 纯数字代号 "00/"01
            if (junkName) continue;
          }
          // 模型常把对白括号里的配音/表演提示当成独立人物，如「萧倦（成年男声，温柔地）」。
          // 这些不是视觉状态变体，归一回主版名，避免一个角色裂成两张卡。
          if (type === '人物') {
            const perf = /^(.+?)[（(]([^（）()]{1,24})[）)]$/.exec(name);
            if (perf && !VARIANT_STATE_RE.test(perf[2]) && !VARIANT_CLOTHES_RE.test(perf[2])
              && /声|语气|口吻|语调|情绪|温柔|冷冽|清亮|沙哑|急促|低沉|压低|笑|喊|说|道$/.test(perf[2])) {
              name = perf[1].trim();
            }
            // 括号里不是状态/换装（年龄、外貌、动作）时是描述，不是名字的一部分；
            // 否则同一个人会被拆成「林舟」「林舟（二十出头，粗布短打）」两张卡。
            const anyParen = /^(.+?)[（(]([^（）()]{1,40})[）)]$/.exec(name);
            if (anyParen) {
              const inner = String(anyParen[2]);
              const stateish = VARIANT_STATE_LABELS.some((l) => inner.includes(l)) || VARIANT_STATE_RE.test(inner);
              if (!stateish && !VARIANT_CLOTHES_RE.test(inner)) name = anyParen[1].trim();
            }
            // 人物专项/主提取常把地点、器物、纯群演也塞进人物：直接拒收。
            if (scenePlaceKeys.some((p) => p && (p === assetNameKey(name) || (p.length >= 3 && (p.includes(assetNameKey(name)) || assetNameKey(name).includes(p)) && Math.abs(p.length - assetNameKey(name).length) <= 2)))) continue;
            if (/^(杂役|众人|人群|路人|村民|宾客|侍从|侍卫|士兵|弟子|小贩|伙计|掌柜|老板|客人|顾客|乘客)$/.test(name)) continue;
            if (/(杂役|路人|群演|群众|众人)/.test(name)) continue;
            // 「神像（应愿君·泥胎破损）」是应愿君的显化载体：取括号里的真实姓名归主版；
            // 纯「神像/雕像」「神像（膝伤）」没有真实姓名，直接剔除，避免重复建卡。
            const deity = /^(?:神像|雕像|石像|泥塑神像|山神像)(?:[（(]([^（）()]+)[）)])?$/.exec(name);
            if (deity) {
              const real = String(deity[1] || '').split(/[·・]/)[0].replace(/^(?:泥胎|泥身|金身|石身)/, '').trim();
              if (real && real.length >= 2 && real.length <= 6 && !/膝伤|擦破|伤口|鲜血|病斑|破损|断裂|残躯/.test(real)
                && !/^(神像|雕像|石像)$/.test(real)) {
                name = real;
              } else continue;
            }
            if (/(刀|剑|鞘|牌|盏|炉|碗|杯|瓶|罐|盒|匣|符|绳|链|骨|烛|灯|镜|珠|簪|帕|囊|袋|杖|枪|弓|箭|盔|面具|碑|桶|盆|棍|枝|饼|盖|桌)$/.test(name)) continue;
          }
          if (type === '道具') {
            // 模型/兜底常把「段褪色红绳」「低头将祈愿牌」这类量词或动作短语当道具名：
            // 去掉开头量词，含动作/介词或过长的一律丢弃；建筑结构与环境现象不算道具。
            name = name.replace(/^(?:[一二两三四五六七八九十百千\d]+\s*)?(?:段|根|条|块|张|把|只|个|道|片|枚|颗|支|束)/, '').trim();
            // 模型常把状态写进道具名（「断裂的锁灵钉」「破碎的玉佩」）：先剥掉状态前缀。
            // 否则名字里的「的」会被下面规则整条丢掉，结果只留下变体、主版丢失（2026-12-10）。
            name = name.replace(/^(?:折断|断裂|破损|碎裂|破碎|烧毁|残破|残缺|损坏)(?:了|的)?/, '').trim();
            // 「祈愿牌（断牌）」这类非标准状态后缀直接去括号，归一为主版；
            // 标准状态（折断/碎裂…）保留给后面的变体识别。
            const pp = /^(.+?)[（(]([^（）()]+)[）)]$/.exec(name);
            if (pp && !/^(折断|破损|碎裂|断裂|烧毁|残刀|残破|断牌|断)$/.test(pp[2])) name = pp[1].trim();
            if (!name || name.length > 8) continue;
            // 部件不是独立道具：「沙发扶手 / 椅背 / 桌腿 / 门把手」属于整体物件的一部分，
            // 直接并回整体道具（沙发扶手 → 沙发）；剥不出整体名的整条丢弃。
            const partHit = /(扶手|靠背|椅背|椅座|椅面|坐板|背板|侧板|桌腿|桌脚|桌角|桌沿|椅腿|椅脚|底座|脚垫|垫脚|把手|拉手|轮子|抽屉|灯罩|灯座|瓶盖|瓶塞|壶盖|杯盖|杯垫|软包|骨架)$/.exec(name);
            if (partHit) {
              const parentName = name.slice(0, name.length - partHit[1].length).trim();
              if (parentName.length < 2) continue;
              name = parentName;
            }
            if (/[将把被给在向从着了的地得住与和及、]/.test(name)) continue;
            // 人体部位、抽象概念、声光天气、建筑结构、环境现象：统一由判定服务的类别规则拒绝，
            // 不在提取阶段写死具体物品名（2026-12-17 R7）。
            if (propJudge.classifyCategory(name, a.description) === 'nonprop') continue;
            const pnk = assetNameKey(name);
            // 道具专项有时把人物、地点也吐出来，一律按已有实体名单剔掉。
            if (personNameKeys.some((p) => p && (p === pnk
              || (Math.min(p.length, pnk.length) >= 2 && Math.abs(p.length - pnk.length) <= 2 && (p.includes(pnk) || pnk.includes(p)))
              || (Math.min(p.length, pnk.length) <= 4 && commonSubstrLen(p, pnk) >= 2)))) continue;
            if (speakerKeys.has(pnk)) continue;
            if (scenePlaceKeys.some((p) => p && (p === pnk
              || (p.length >= 3 && (p.includes(pnk) || pnk.includes(p)) && Math.abs(p.length - pnk.length) <= 2)))) continue;
            // 地点后缀不是道具（空间归场景资产）。
            if (/(店|院|园|厅|室|场|楼|道|路|街|巷|梯|房|屋|门|口|棚|廊|站|馆|校|厂|所|区|层|角|间|顶|寓|舍|盖)$/.test(name)) continue;
          }

          // 人物状态变体：优先用模型给的 variant_of；没给时从「原名（状态）」反推。
          let variantInfo = null;
          if (type === '人物') {
            const explicitBase = String(a.variant_of || '').trim();
            const parsed = variantNameParts(name);
            let base = explicitBase;
            let label = String(a.variant_label || '').trim();
            // 变体扁平化：base 若还是「某某（状态）」，继续向上找根原版。
            // 模型偶尔输出「陆沉（病斑褪去）（血迹）」，不能挂到另一个变体上形成套娃。
            const toRootBase = (n) => {
              let cur = String(n || '').trim();
              for (let i = 0; i < 5; i++) {
                const p = variantNameParts(cur);
                if (!p) break;
                cur = p.base;
              }
              return cur;
            };
            if (!base && parsed) {
              const root = toRootBase(parsed.base);
              const hit = baseCandidates.find(n => assetNameKey(n) === assetNameKey(root));
              if (hit) { base = hit; label = label || parsed.label; }
            }
            if (base) {
              base = toRootBase(base);
              const hit = baseCandidates.find(n => assetNameKey(n) === assetNameKey(base));
              if (hit) base = hit;
            }
            if (base && (label || parsed)) {
              const rawLabel = label || parsed?.label || '变体';
              variantInfo = {
                base,
                // 同义状态词合并成一个标准标签，否则「病斑褪去/褪成浅痕/病斑褪去状态」各建一张卡
                label: canonicalVariantLabel(rawLabel, String(a.state_description || a.description || '')),
                state: String(a.state_description || '').trim(),
              };
            }
          }

          // 准入门槛：叙述段只要有一次可见出镜就保留（对标平台会提铜烛台等低频道具）。
          // 3 次硬门槛会把低频但真实出镜的人物/道具整条砍掉；台词提及仍不算。
          const MIN_NARRATION_OCCURRENCES = 1;
          const sceneHeadings = sceneHeadingsAll;
          if (type === '场景') {
            if (sceneHeadings.length
              ? !sceneHeadings.some((h) => sceneNameScore(h, name) >= 0.5)
              : narrationOccurrences(name, a.aliases, sceneEvidenceSource) < MIN_NARRATION_OCCURRENCES) continue;
          } else if (type === '道具') {
            // 道具来自「只提道具」的专项补提，已从叙述段取材；其名字与剧本字面常不完全一致
            // （「玄铁残片」vs「黑色玄铁片」），不再按字面出现次数砍，否则低频道具整类丢失。
          } else if (variantInfo
            ? narrationOccurrences(variantInfo.base, a.aliases, evidenceSource) < MIN_NARRATION_OCCURRENCES
            : narrationOccurrences(name, a.aliases, evidenceSource) < MIN_NARRATION_OCCURRENCES) continue;

          // 同物异名合并：主提取与道具专项常给出「瓷瓶 / 金纹瓷瓶」「树枝 / 枯树枝」两种写法，
          // 互为子串且长度接近时并入已有条目，避免同一物件出现多张卡。
          if (type === '道具' && !variantInfo) {
            const nk = assetNameKey(name);
            let dupKey = '';
            for (const [k, v] of merged) {
              if (v.type !== '道具' || v.variant_type === 'derivative') continue;
              const vk = assetNameKey(v.name);
              if (vk === nk) { dupKey = k; break; }
              const near = (vk.includes(nk) || nk.includes(vk)) && Math.abs(vk.length - nk.length) <= 3;
              const alias = Math.min(vk.length, nk.length) <= 6 && commonSubstrLen(vk, nk) >= 2;
              // 「长剑/飞剑」「钢刀/柴刀」这类两字同尾名的同物异名。
              const shortAlias = Math.min(vk.length, nk.length) <= 2 && vk.slice(-1) === nk.slice(-1);
              if (near || alias || shortAlias) { dupKey = k; break; }
            }
            if (dupKey) {
              const prev = merged.get(dupKey);
              addItemEps(prev.episodes, itemEps);
              continue;
            }
          }
          // 同一人物的不同叫法（黑衣人/黑衣男子、阿禾/禾儿）合并为一张卡，保留另一写法为别名。
          if (type === '人物' && !variantInfo) {
            const nk = assetNameKey(name);
            let dupKey = '';
            for (const [k, v] of merged) {
              if (v.type !== '人物' || v.variant_type === 'derivative') continue;
              const vk = assetNameKey(v.name);
              if (vk === nk) { dupKey = k; break; }
              const near = (vk.includes(nk) || nk.includes(vk)) && Math.abs(vk.length - nk.length) <= 2;
              const bothIdx = /[甲乙丙丁]$/.test(vk) && /[甲乙丙丁]$/.test(nk) && vk.slice(-1) !== nk.slice(-1);
              const alias = !bothIdx && Math.min(vk.length, nk.length) <= 4 && commonSubstrLen(vk, nk) >= 2;
              if (near || alias) { dupKey = k; break; }
            }
            if (dupKey) {
              const prev = merged.get(dupKey);
              addItemEps(prev.episodes, itemEps);
              prev.aliases = normalizeAliases([...(prev.aliases || []), name], prev.name);
              continue;
            }
          }
          const key = variantInfo
            ? `人物|变体|${assetNameKey(variantInfo.base)}|${assetNameKey(variantInfo.label)}`
            : type + '|' + assetNameKey(name);
          const prev = merged.get(key);
          if (prev) {
            addItemEps(prev.episodes, itemEps);
            const rawNew = String(a.image_prompt || a.description || '');
            const newPrompt = type === '人物' && !variantInfo ? sanitizeLook(rawNew).text : rawNew;
            if (newPrompt.length > String(prev.image_prompt || '').length) prev.image_prompt = newPrompt;
            const rawDesc = String(a.description || '');
            const newDesc = type === '人物' && !variantInfo ? sanitizeLook(rawDesc).text : rawDesc;
            if (newDesc.length > String(prev.description || '').length) prev.description = newDesc;
            if (type === '人物') {
              for (const k of ['age', 'role']) {
                if (!prev[k] && a[k]) prev[k] = a[k];
              }
              // 性别：模型多路返回时，用已判定的一方覆盖"信息未知"，避免永远是未知。
              const g = normalizeGenderValue(a.gender)
                || genderFromVoiceTag(name, `${rawDesc} ${rawNew}`)
                || inferGender(name, `${rawDesc} ${rawNew}`);
              if (g && !normalizeGenderValue(prev.gender)) prev.gender = g;
              if (!prev.appearance && a.appearance && typeof a.appearance === 'object') prev.appearance = a.appearance;
              if (!prev.outfit && a.outfit && typeof a.outfit === 'object') prev.outfit = a.outfit;
              if (!Array.isArray(prev.marks) || !prev.marks.length) {
                if (Array.isArray(a.marks) && a.marks.length) prev.marks = a.marks;
              }
              if (!Array.isArray(prev.inferred_fields) || !prev.inferred_fields.length) {
                if (Array.isArray(a.inferred_fields) && a.inferred_fields.length) prev.inferred_fields = a.inferred_fields;
              }
              prev.aliases = normalizeAliases([...(prev.aliases || []), ...normalizeAliases(a.aliases, prev.name)], prev.name);
            }
          } else {
            const lookClean = type === '人物' && !variantInfo
              ? sanitizeLook(String(a.image_prompt || a.description || ''))
              : null;
            const entry = {
              type,
              name: variantInfo ? `${variantInfo.base}（${variantInfo.label}）` : name,
              description: lookClean ? lookClean.text : String(a.description || (variantInfo ? variantInfo.state || variantInfo.label : '')),
              image_prompt: lookClean ? lookClean.text : String(a.image_prompt || a.description || ''),
              ...(lookClean && lookClean.changed ? { prompt_cleanup: { cleaned: true, removed: lookClean.removed.slice(0, 20), original: lookClean.raw } } : {}),
              ...(type === '场景' ? { aliases: normalizeAliases(a.aliases) } : {}),
              ...(type === '人物' ? {
                gender: normalizeGenderValue(a.gender)
                  || genderFromVoiceTag(name, `${a.description || ''} ${a.image_prompt || ''} ${a.evidence || ''}`)
                  || inferGender(name, `${a.description || ''} ${a.image_prompt || ''} ${a.evidence || ''}`)
                  || '',
                age: normalizeAge(a.age) || inferApproxAge(a),
                role: String(a.role || ''),
                aliases: normalizeAliases(a.aliases, name),
                evidence: String(a.evidence || '').trim(),
                appearance: a.appearance && typeof a.appearance === 'object' ? a.appearance : null,
                outfit: a.outfit && typeof a.outfit === 'object' ? a.outfit : null,
                marks: Array.isArray(a.marks) ? a.marks : [],
                inferred_fields: Array.isArray(a.inferred_fields) ? a.inferred_fields : [],
              } : {}),
              episodes: [...itemEps],
            };
            if (variantInfo) {
              const stateText = variantInfo.state || variantInfo.label;
              const baseRaw = arr.find(x => String(x?.type || '').trim() === '人物'
                && !variantNameParts(x.name)
                && assetNameKey(x.name) === assetNameKey(variantInfo.base));
              const wardrobe = extractWardrobeText(baseRaw?.image_prompt || baseRaw?.description || '');
              const detail = String(a.image_prompt || '').trim().replace(/^以原版人物[^。]*。\s*/, '');
              entry.variant_type = 'derivative';
              entry.variant_of_name = variantInfo.base;
              entry.variant_label = variantInfo.label;
              entry.state_description = variantInfo.state;
              entry.image_prompt = buildVariantPrompt(variantInfo.base, wardrobe, stateText, detail);
            } else {
              entry.variant_type = 'primary';
              // 主版只留首次出镜外观：模型爱写「；后续状态为额角血液干涸…」「受击后出现裂口」
              // 这类跨集/后续状态，会污染定妆照与道具基准（2026-12-08 第八轮起对三类全生效）。
              entry.image_prompt = stripLaterStates(entry.image_prompt);
              entry.description = stripLaterStates(entry.description);
            }
            merged.set(key, entry);
          }

          // 道具/场景变体：剧本明确写出折断、碎裂、崩塌、香火熄灭等持续状态时，
          // 基于原版确定性建变体，不依赖模型主动输出 variant_of。
          if (!variantInfo && (type === '道具' || type === '场景')) {
            const stateLabels = type === '道具'
              ? ['折断', '断裂', '碎裂', '破损', '损坏']
              : (/庙|寺|祠|神龛|香炉|殿|堂|观/.test(name)
                ? ['破损崩塌', '崩塌', '香火熄灭', '熄灭']
                : ['破损崩塌', '崩塌']);
            const positions = [];
            let from = 0;
            while (true) {
              const idx = source.indexOf(name, from);
              if (idx < 0) break;
              positions.push(idx);
              from = idx + name.length;
            }
            const hits = [];
            for (const label of stateLabels) {
              let count = 0;
              let snippet = '';
              for (const pos of positions) {
                // 只有状态词紧邻物件名（后 32 字或前 18 字）才算该物件真的折断/损坏，
                // 避免同一场景里出现"折断"就给所有道具都建变体。
                const after = source.slice(pos + name.length, pos + name.length + 32);
                const before = source.slice(Math.max(0, pos - 18), pos);
                if (!after.includes(label) && !before.includes(label)) continue;
                count++;
                if (!snippet) {
                  const start = Math.max(0, pos - 40);
                  snippet = source.slice(start, pos + name.length + 80).replace(/\s+/g, ' ').trim();
                }
              }
              if (count) hits.push({ label, count, snippet });
            }
            hits.sort((a, b) => b.count - a.count);
            const maxVariants = type === '场景' ? 2 : 1;
            for (const hit of hits.slice(0, maxVariants)) {
              // 道具状态词归一：折断/断裂/碎裂 → 折断，跨集不再分裂成两条变体
              const label = type === '道具' ? canonicalPropStateLabel(hit.label) : hit.label;
              const vKey = type + '|变体|' + assetNameKey(name) + '|' + assetNameKey(label);
              if (merged.has(vKey)) continue;
              merged.set(vKey, {
                type,
                name: name + '（' + label + '）',
                description: '基于' + name + '，' + hit.snippet,
                image_prompt: buildObjectVariantPrompt(name, hit.label, type),
                episodes: [...itemEps],
                variant_type: 'derivative',
                variant_of_name: name,
                variant_label: label,
                state_description: hit.label,
              });
            }
          }

          // 兜底：模型经常不输出 variant_of，只把「受伤/衣衫破损」写进人物描述。
          // 从原版人物的描述里确定性识别状态，自动生成变体条目。
          if (!variantInfo && type === '人物' && !/(弟子|侍卫|众人|路人|群众|追兵|杀手|刺客|护卫|杂役)/.test(name)
            && !explicitVariantBases.has(assetNameKey(name))
            && !variantNameParts(name)) {
            // 优先只从剧本向的描述里取状态，别把「性别信息未知…」这类生图模板话术写进变体。
            let nearText = '';
            let fromName = 0;
            while (true) {
              const i = source.indexOf(name, fromName);
              if (i < 0) break;
              const win = source.slice(Math.max(0, i - 60), i + 180);
              const own = win.split(/[。！？；\n]/).find((s) => s.includes(name) && VARIANT_STATE_LABELS.some((l) => s.includes(l)));
              if (own) { nearText = own; break; }
              fromName = i + name.length;
            }
            const stateSource = [String(a.description || '').trim(), nearText].filter(Boolean).join(' ');
            const rawLabels = VARIANT_STATE_LABELS.filter(label => stateSource.includes(label)).slice(0, 1)
              .map(label => canonicalVariantLabel(label, stateSource)
                .replace(/[、，,；;：:\s]+$/g, '')
                .replace(/^[（(]+|[）)]+$/g, '')
                .trim());
            const labels = [...new Set(rawLabels)];
            for (const label of labels) {
              const vKey = `人物|变体|${assetNameKey(name)}|${assetNameKey(label)}`;
              if (merged.has(vKey)) continue;
              const idx = stateSource.indexOf(label);
              const snippet = stateSource.slice(Math.max(0, idx - 24), idx + label.length + 48)
                .replace(/\s+/g, ' ').trim();
              merged.set(vKey, {
                type: '人物',
                name: `${name}（${label}）`,
                description: snippet,
                image_prompt: buildVariantPrompt(name, extractWardrobeText(a.image_prompt || a.description), snippet, ''),
                // 变体不单独推断性别（变体描述片段可能混入其他角色），统一在收尾时继承主版。
                gender: normalizeGenderValue(a.gender) || '',
                age: inferApproxAge(a),
                role: String(a.role || ''),
                aliases: normalizeAliases(a.aliases, name),
                episodes: [...itemEps],
                variant_type: 'derivative',
                variant_of_name: name,
                variant_label: label,
                state_description: snippet,
              });
            }
          }
        }
        } finally {
          doneEpisodes += chunkEpNums.length;
          doneTasks += 1;
          reportAssetProgress(`已完成${chunkLabel}（${Math.min(doneTasks, totalTasks)}/${totalTasks} 段）`);
        }
        }
      }
      try {
        await Promise.all(Array.from({ length: EP_WORKERS }, () => extractEpisodeWorker()));
      } finally {
        clearInterval(progressHeartbeat);
      }
      // 人物兜底：V3.3 剧本的「人物：」行与对白说话人是稳定信号，模型漏掉配角时据此补齐。
      // 必须放在逐集提取之后，且只处理本次请求的集，否则单集提取会把全剧说话人都加进来。
      for (const sc of scriptStations) {
        if (!targetsSet.has(Number(sc.episode))) continue;
        for (const raw of (sc.speakers || [])) {
          const nm = String(raw || '').trim();
          if (!nm || nm.length > 12) continue;
          if (/^(无|略|同上|全员|众人|群众|群演|路人|路人甲|所有人|旁白|画外音)$/.test(nm)) continue;
          const k = '人物|' + assetNameKey(nm);
          if (merged.has(k)) continue;
          // 「林薇（睡袍）」这类变体已覆盖本名时不再重复建一条原版。
          const nk0 = assetNameKey(nm);
          const covered = [...merged.values()].some((v) => v.type === '人物' && v.variant_type !== 'derivative'
            && ((v.aliases || []).some((al) => assetNameKey(al) === nk0)
              || (Math.min(assetNameKey(v.name).length, nk0.length) <= 4 && commonSubstrLen(assetNameKey(v.name), nk0) >= 2)));
          if (covered) continue;
          const idx = source.indexOf(nm);
          const snippet = idx >= 0
            ? source.slice(Math.max(0, idx - 60), idx + 220).replace(/\s+/g, ' ').trim()
            : '';
          // 不再把剧本原文当描述/提示词（原文会被生图模型当画面内容，且校验后只剩「身着常见日常服装」）。
          // 这里只留原文依据，外貌由后面的「外观设定」统一设计。
          merged.set(k, {
            type: '人物', name: nm, description: '', image_prompt: '',
            gender: inferGenderSmart(nm, snippet || source), age: '', role: '配角', aliases: [],
            evidence: snippet,
            episodes: [`第${sc.episode}集`],
          });
        }
      }
      // 独立双保险：直接按对白行正则扫目标集正文，不依赖 parseScriptStations 的分段结果。
      // 这是「苏清瑶/妇人/幼童只在对白里出现就漏提」的最终兜底，保证人物名单稳定。
      {
        for (const tn of targetsSet) {
          const targetText = episodeMap[tn] || episodeMap[String(tn)] || '';
          const re = /^\**\s*([^：:▲【】（）()*\s]{1,12})(?:[（(][^）)]*[）)])?\s*[：:]\s*(?:\*\*)?\s*["“「『]/gm;
          let m;
          while ((m = re.exec(targetText)) !== null) {
            const nm = String(m[1] || '').trim();
            if (!nm || nm.length > 12) continue;
            if (/^(场景|画面|镜头|字幕|旁白|画外音|音效|地点|时间|人物|片名|标题|黑场|淡入|淡出|转场)$/.test(nm)) continue;
            if (/^第[0-9一二两三四五六七八九十百零〇]+集$/.test(nm)) continue;
            const k = '人物|' + assetNameKey(nm);
            if (merged.has(k)) continue;
            const nk = assetNameKey(nm);
            const samePerson = [...merged.values()].some((v) => v.type === '人物' && v.variant_type !== 'derivative'
              && ((v.aliases || []).some((al) => assetNameKey(al) === nk)
                || (Math.min(assetNameKey(v.name).length, nk.length) <= 4 && commonSubstrLen(assetNameKey(v.name), nk) >= 2)));
            if (samePerson) continue;
            const idx = source.indexOf(nm);
            const snippet = idx >= 0
              ? source.slice(Math.max(0, idx - 60), idx + 220).replace(/\s+/g, ' ').trim()
              : '';
            merged.set(k, {
              type: '人物', name: nm, description: '', image_prompt: '',
              gender: inferGenderSmart(nm, snippet || source), age: '', role: '配角', aliases: [],
              evidence: snippet,
              episodes: [`第${tn}集`],
            });
          }
        }
      }
      if (!merged.size) {
        throw new Error(failures.length ? failures.join('；') : 'AI 未返回可解析的资产列表');
      }
      // 同名资产复用旧 id，保留已生成的图片与任务状态；集数由服务器确定性写回，
      // 不再相信模型自己填的 episodes（这正是"按集查看永远只有第1集"的根因）。
      const existingAssets = S.listExtractedAssets(projectId)
        .filter(a => !a.obsolete && !a.sheet_index && a.type !== '人物站位');
      const existingByKey = new Map(existingAssets.map(a => [a.type + '|' + assetNameKey(a.name), a]));
      const existingVariantByKey = new Map();
      for (const a of existingAssets) {
        if (a.variant_type !== 'derivative' || !a.variant_of) continue;
        const base = existingAssets.find(x => x.id === a.variant_of);
        if (!base) continue;
        const label = a.variant_label || variantNameParts(a.name)?.label || '变体';
        existingVariantByKey.set(a.type + '|变体|' + assetNameKey(base.name) + '|' + assetNameKey(label), a);
      }
      const cleanName = (n) => String(n || '').replace(/[、，,；;：:\s]+）/g, '）').replace(/（\s*）/g, '');
      const entries = [...merged.entries()].map(([key, value]) => {
        const e = { ...value };
        if (e.type === '道具') {
          const m = String(e.name || '').match(/^(.+?)（(折断|破损|碎裂|断裂|烧毁|残刀|残破)）$/);
          if (m) {
            e.variant_type = 'derivative';
            e.variant_of_name = m[1];
            e.variant_label = e.variant_label || (m[2] === '残刀' || m[2] === '残破' ? '折断' : m[2]);
          }
        }
        return { ...e, name: cleanName(e.name), __key: key };
      });
      // 场景名去掉「内 日/外 夜」后缀并按空间去重（模型常同时输出「豪宅客厅」与「豪宅客厅 内 日」）
      const SCENE_SUFFIX = /[\s　]*[（(]?\s*(?:内|外)\s*[，,]?\s*(?:日|夜|晨|昏)\s*[）)]?$/;
      for (const e of entries) {
        if (e.type !== '场景') continue;
        const baseName = String(e.name || '').replace(SCENE_SUFFIX, '').trim();
        if (baseName && baseName !== e.name) { e.name = baseName; e.__key = '场景|' + assetNameKey(baseName); }
      }
      {
        const seenScene = new Map();
        for (let i = entries.length - 1; i >= 0; i--) {
          const e = entries[i];
          if (e.type !== '场景') continue;
          const k = assetNameKey(e.name);
          if (seenScene.has(k)) { entries.splice(i, 1); continue; }
          seenScene.set(k, e);
        }
      }
      // 手机/视频/照片/监控画面里出现的泛称人物不再单独成资产（应归并到随后出现的有名角色）
      {
        const GENERIC_NAME = /^(青年男子|年轻男子|男子|青年女子|年轻女子|女子|男人|女人|中年人|年轻人|路人|路人甲|服务员)$/;
        const MEDIA_CTX = /手机|视频|画面|照片|监控|屏幕/;
        const namedCount = entries.filter((e) => e.type === '人物' && e.variant_type !== 'derivative' && !GENERIC_NAME.test(String(e.name || '').trim())).length;
        for (let i = entries.length - 1; i >= 0; i--) {
          const e = entries[i];
          if (e.type !== '人物' || e.variant_type === 'derivative') continue;
          const nm = String(e.name || '').trim();
          if (!GENERIC_NAME.test(nm)) continue;
          const hay = `${e.evidence || ''} ${e.description || ''}`;
          const src = String(source || '');
          const idx = src.indexOf(nm);
          const near = idx >= 0 ? src.slice(Math.max(0, idx - 220), idx + 220) : '';
          const hasDialogue = new RegExp(nm + '\\s*[（(]\\s*(?:男声|女声)').test(src);
          if (!hasDialogue && (MEDIA_CTX.test(hay) || MEDIA_CTX.test(near)) && namedCount > 0) entries.splice(i, 1);
        }
      }
      // ── 人物 description 唯一规范（版本 2026-12-11.1）────────────────────
      // 旧实现把 image_prompt 与原始 description 拼成「【外貌设定】…【一致性】…【剧情动作】…」，
      // 导致剧本原文、▲动作行、对白被写进描述。现在改为：结构化字段 → 服务端拼装 → 校验器，
      // 不通过就带原因让模型补一次结构化字段，仍不通过则用最小干净描述兜底，绝不回退剧本切片。
      try {
        const mains = entries.filter((e) => e.type === '人物' && e.variant_type !== 'derivative');
        const otherNames = mains.map((e) => e.name).filter(Boolean);
        const needRepair = [];
        for (const e of entries) {
          if (e.type !== '人物') continue;
          const parsed = assetDesc.parseFieldsFromText(
            [e.image_prompt, e.description].filter(Boolean).join('，'), e.gender, e.age,
          );
          // 声线标注优先：剧本里「林菲（女声·青年…）」「林薇（青年女音 骂）」比模型推断更可靠。
          // 旧正则只认「女声」且顺序写死，写成「青年女音」就判不出来（女性角色被当成男性出图）。
          const tagSrc = `${e.evidence || ''} ${e.description || ''} ${String(source || '').slice(0, 8000)}`;
          try {
            const nmEsc = String(e.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const tagM = nmEsc ? tagSrc.match(new RegExp(nmEsc + '\\s*[（(]([^）)]{0,16})')) : null;
            if (tagM) {
              const tag = tagM[1];
              const g = tag.match(/(男|女)(?:声|音)/);
              if (g) e.gender = g[1];
              const a = tag.match(/儿童|少年|青年|中年|老年/);
              if (a) e.age = a[0];
            }
            if (!e.gender || e.gender === '信息未知') {
              const smart = inferGenderSmart(e.name, `${tagSrc}`);
              if (smart) e.gender = smart;
            }
          } catch (_) {}
          const fields = {
            gender: e.gender,
            age_group: e.age,
            appearance: e.appearance && Object.keys(e.appearance).length ? e.appearance : parsed.appearance,
            outfit: e.outfit && Object.keys(e.outfit).length ? e.outfit : parsed.outfit,
            marks: Array.isArray(e.marks) && e.marks.length ? e.marks : parsed.marks,
            inferred_fields: Array.isArray(e.inferred_fields) ? e.inferred_fields : [],
          };
          e.__descFields = fields;
          // 主版服饰只保留一套：同一字段里出现第二套衣物（另有/此前/换穿/再穿…）时只取第一套
          {
            const CLOTH_SEG = /衣|衫|袍|裙|裤|鞋|靴|浴巾|毛巾|外套|斗篷|披风|夹克|卫衣|制服/;
            const cut = (v) => {
              const parts = String(v || '').split(/[，,；;]/).map((x) => x.trim()).filter(Boolean);
              if (parts.length <= 1) return String(v || '');
              const tailHasCloth = parts.slice(1).some((p) => CLOTH_SEG.test(p) || /另有|此前|随后|换穿|换上|再穿|后来/.test(p));
              return tailHasCloth ? parts[0] : String(v || '');
            };
            fields.outfit = {
              top: cut(fields.outfit.top),
              bottom: cut(fields.outfit.bottom),
              outerwear: cut(fields.outfit.outerwear),
              shoes: cut(fields.outfit.shoes),
              accessories: cut(fields.outfit.accessories),
            };
            e.__descFields = fields;
          }
          // 首次出镜服饰以 evidence 开头为准（模型常把后面换上的裙子写成主版）
          {
            const evHead = String(e.evidence || '').replace(/\s+/g, ' ').slice(0, 140);
            const mm = evHead.match(/([^，。；▲【】]{0,10})(浴巾|浴袍|衬衫|家居服|吊带裙|短裙|长裙|连衣裙|长裤|短裤|牛仔裤|外套|风衣|西装|制服|睡衣|皮靴|皮鞋|布鞋|赤脚)/);
            const topNow = String(fields.outfit && fields.outfit.top || '');
            if (mm && !(topNow && topNow.includes(mm[2]))) {
              const pre = String(mm[1] || '').replace(/.*(?:穿着|身穿|裹着|套着|披着|披|穿|裹)/, '').trim();
              const phrase = `${pre}${mm[2]}`.trim();
              if (phrase && !/陈默|林菲|林薇|富二代/.test(pre)) {
                fields.outfit = { ...fields.outfit, top: phrase };
                if (mm[2] === '赤脚') fields.outfit = { ...fields.outfit, shoes: '赤脚', bottom: '' };
                e.__descFields = fields;
              }
            }
          }
          // 首个造型是浴巾/浴袍时，下装与鞋通常是后续换装，主版不写，转成「换装」变体
          if (/(浴巾|毛巾|浴袍)/.test(String(fields.outfit && fields.outfit.top || ''))) {
            const extra = [fields.outfit.bottom, fields.outfit.shoes].filter((x) => String(x || '').trim());
            if (extra.length) {
              e.__extraOutfit = `换穿${extra.join('，')}`;
              fields.outfit = { ...fields.outfit, bottom: '', shoes: '' };
              e.__descFields = fields;
            }
          }
          if (e.variant_type === 'derivative') continue;
          let built = assetDesc.buildDescription(fields);
          // 描述与字段对齐：描述里写明的性别/年龄段回写到 gender/age，避免"描述写青年、字段是中年"。
          const gTxt = /男性|女人|女性|男/.test(built) ? (/女/.test(built) ? '女' : '男') : '';
          const aTxt = (built.match(/儿童|少年|青年|中年|老年/) || [])[0] || '';
          if (gTxt) e.gender = gTxt;
          if (aTxt) e.age = aTxt;
          let v = assetDesc.validateDescription(built, { name: e.name, gender: e.gender, age: e.age, otherNames });
          if (!v.ok) { e.__descBuilt = built; needRepair.push({ entry: e, reasons: v.reasons }); }
          else { e.description = built; e.desc_audit = { version: assetDesc.DESC_SPEC_VERSION, ok: true, reasons: [], coverage: v.coverage }; }
        }
        // 只为「脏内容」再调一次模型；仅长度/覆盖不足这类直接本地兜底，避免整体变慢
        const HARD_REASON = /场景|动作|对白|其他人物|格式|未知|截断|第二套|重复/;
        const hardPending = needRepair.filter((x) => HARD_REASON.test(x.reasons.join('|')));
        if (hardPending.length) {
          const list = hardPending.map((x) => `- ${x.entry.name}（当前问题：${x.reasons.slice(0, 3).join('；')}）`).join('\n');
          const repairPrompt = '下面人物的外貌描述不合格，请只补结构化外观字段，不要写场景/动作/对白。\n'
            + '严格只输出 JSON 数组，元素字段：name、gender（男|女）、age（儿童|少年|青年|中年|老年）、'
            + 'appearance{build,hair,face,skin}、outfit{top,bottom,outerwear,shoes,accessories}、marks[]、inferred_fields[]。\n'
            + '每项都要写具体：发型要含长度与颜色，脸型五官要含眉/眼/鼻/下颌，服饰要含颜色材质新旧；没有的项写空字符串。\n'
            + '不合格项：\n' + list + '\n\n剧本片段：\n' + String(source || '').slice(0, 6000);
          let arr2 = null;
          try {
            const r = await callAssetModel('assets-desc-repair', repairPrompt,
              '你是人物定妆描述整理器，只输出 JSON 数组。', 4096, 60000);
            arr2 = r && r.arr;
          } catch (_) { arr2 = null; }
          const byName = new Map();
          for (const x of (Array.isArray(arr2) ? arr2 : [])) {
            const nm = String(x && x.name || '').trim();
            if (nm) byName.set(assetNameKey(nm), x);
          }
          for (const { entry, reasons } of needRepair) {
            const fix = byName.get(assetNameKey(entry.name));
            if (fix) {
              const merged = {
                gender: fix.gender || entry.gender,
                age_group: fix.age || entry.age,
                appearance: fix.appearance || entry.__descFields.appearance,
                outfit: fix.outfit || entry.__descFields.outfit,
                marks: Array.isArray(fix.marks) ? fix.marks : entry.__descFields.marks,
                inferred_fields: Array.isArray(fix.inferred_fields) ? fix.inferred_fields : [],
              };
              const built = assetDesc.buildDescription(merged);
              const v2 = assetDesc.validateDescription(built, { name: entry.name, gender: merged.gender, age: merged.age_group, otherNames });
              if (v2.ok) {
                entry.description = built;
                entry.desc_audit = { version: assetDesc.DESC_SPEC_VERSION, ok: true, reasons: [], repaired: true, coverage: v2.coverage };
                continue;
              }
              reasons.push(...v2.reasons);
            }
            // 模型没给服饰时，从剧本里该人物首次出镜的句子补一套（只取紧邻出现的衣物词）
            if (!String(entry.__descFields.outfit && entry.__descFields.outfit.top || '').trim()) {
              const srcText = String(source || '');
              const idx = srcText.indexOf(String(entry.name || ''));
              if (idx >= 0) {
                const win = srcText.slice(idx, idx + 80);
                const mm = win.match(/(赤脚|超短白浴巾|浴巾|浴袍|毛巾|衬衫|T恤|家居服|睡袍|睡衣|吊带裙|连衣裙|短裙|长裙|裙子|长裤|短裤|牛仔裤|外套|风衣|西装|制服|夹克|卫衣|布鞋|皮鞋|拖鞋|靴)/);
                if (mm) {
                  if (mm[1] === '赤脚') entry.__descFields.outfit = { ...entry.__descFields.outfit, shoes: '赤脚' };
                  else {
                    const pre = win.slice(Math.max(0, mm.index - 6), mm.index).replace(/.*(?:穿着|身穿|裹着|套着|披着|披|穿|裹|着|的)/, '');
                    entry.__descFields.outfit = { ...entry.__descFields.outfit, top: `${pre}${mm[1]}`.trim() };
                  }
                }
              }
            }
            let minimal = assetDesc.minimalDescription(entry.__descFields);
            let mv = assetDesc.validateDescription(minimal, { name: entry.name, gender: entry.__descFields.gender, age: entry.__descFields.age_group, otherNames });
            if (!mv.ok) {
              // 兜底描述仍不合格（多半是服饰里带了动作/场景词）：保留性别年龄，丢掉服饰与特征再来一次
              minimal = assetDesc.minimalDescription({ ...entry.__descFields, outfit: {}, marks: [] });
              mv = assetDesc.validateDescription(minimal, { name: entry.name, gender: entry.__descFields.gender, age: entry.__descFields.age_group, otherNames });
            }
            entry.description = minimal;
            entry.desc_audit = {
              version: assetDesc.DESC_SPEC_VERSION, ok: mv.ok, pending_confirm: !mv.ok || !entry.__descFields.gender,
              reasons: [...new Set([...reasons, ...mv.reasons])], coverage: mv.coverage || [],
            };
          }
        }
        // 主版只保留首次出镜造型：裹浴巾/浴袍时，模型常把后续换上的裙子也塞进下装，拆成换装变体
        for (const e of entries) {
          if (e.type !== '人物' || e.variant_type === 'derivative' || !e.__extraOutfit) continue;
          const change = String(e.__extraOutfit || '').trim();
          const vLabel = variantOutfitLabel(change);
          const vkey = `人物|变体|${assetNameKey(e.name)}|${vLabel}`;
          if (change && !entries.some((x) => x.__key === vkey)) {
            entries.push({
              type: '人物', name: `${e.name}（${vLabel}）`, description: '',
              variant_type: 'derivative', variant_of_name: e.name, variant_label: vLabel,
              state_description: change, episodes: e.episodes || [],
              __key: vkey,
            });
          }
        }
        // 确定性换装检测：剧本写明「X 换上/换穿/改穿…」时必须至少有一条换装变体，
// 不再依赖模型是否记得输出变体条目。
        {
          const srcText = String(source || '');
          for (const e of entries.filter((x) => x.type === '人物' && x.variant_type !== 'derivative')) {
            const nm = String(e.name || '').trim();
            if (!nm) continue;
            const re = new RegExp(`${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^。；\\n]{0,30}?(?:换上|换穿|换成|改穿|穿上|披上|换好)(?:了)?(?:一[条件套双])?([^，。；\\n]{2,16})`, 'g');
            let m; let hit = '';
            while ((m = re.exec(srcText))) { if (m[1]) { hit = m[1].trim(); break; } }
            if (!hit || /主版|原版/.test(hit)) continue;
            const vLabel = variantOutfitLabel(hit);
            const vkey = `人物|变体|${assetNameKey(nm)}|${vLabel}`;
            if (entries.some((x) => x.__key === vkey)) continue;
            entries.push({
              type: '人物', name: `${nm}（${vLabel}）`, description: '',
              variant_type: 'derivative', variant_of_name: nm, variant_label: vLabel,
              state_description: `换穿${hit}`, episodes: e.episodes || [], __key: vkey,
            });
          }
        }
        // 变体：基于主版名 + 仅变化；与主版服饰/状态相同则丢弃
        for (let i = entries.length - 1; i >= 0; i--) {
          const e = entries[i];
          if (e.type !== '人物' || e.variant_type !== 'derivative') continue;
          const base = mains.find((m) => assetNameKey(m.name) === assetNameKey(e.variant_of_name));
          const baseWardrobe = base ? String(base.description || base.wardrobe || base.__descFields?.outfit?.top || '') : '';
          const baseNameForVariant = e.variant_of_name || (base && base.name) || '';
          // 变体标签（如「睡袍」）就是变化本身：只用它拼描述，避免把主版外貌重复一遍导致校验失败。
          const label = (String(e.name || '').match(/[（(]([^）)]+)[）)]/) || [])[1] || '';
          // 剧本没写这个角色换这身衣服 → 丢弃，避免「苏媚（睡袍）」这种张冠李戴的变体。
          const grounded = !label || !baseNameForVariant
            || new RegExp(`${baseNameForVariant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^。；\\n]{0,30}?${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(String(source || ''));
          if (!grounded) {
            entries.splice(i, 1);
            log.warnw?.('变体在剧本中找不到换装依据，已丢弃', { name: e.name });
            continue;
          }
          const change = (label ? `换穿${label}` : '')
            || String(e.state_description || e.variant_label || '').trim()
            || String(e.description || '').replace(/^基于[^，,]{1,20}[，,：:]/, '').trim();
          const vd = assetDesc.validateVariantDescription(
            assetDesc.buildVariantDescription(baseNameForVariant, change),
            baseNameForVariant, baseWardrobe,
          );
          if (!vd.ok) {
            // 与主版无差异或全是脏内容：不建这个变体（宁可不建）
            entries.splice(i, 1);
            log.warnw?.('变体描述不合规已丢弃', { name: e.name, reasons: vd.reasons.slice(0, 3) });
            continue;
          }
          e.description = assetDesc.buildVariantDescription(e.variant_of_name || (base && base.name) || '', change);
          e.desc_audit = { version: assetDesc.DESC_SPEC_VERSION, ok: true, variant: true, reasons: [] };
        }
      } catch (e) {
        log.warnw?.('人物 description 规范化失败，保留原值', { error: e.message });
      }
      // ── 人物外观设定（2026-12-12）────────────────────────────────────────
      // 剧本绝大多数只写「谁说了什么」，不写长相。旧链路拿不到外貌字段就退化成
      // 「中年，身着常见日常服装。」，面板没信息、生图还会按默认形象乱出（女角色出成男性）。
      // 这里对字段不足的人物统一设计一套固定外观，写入 description / appearance / outfit / marks。
      try {
        const mains = entries.filter((e) => e.type === '人物' && e.variant_type !== 'derivative');
        const mainNames = mains.map((e) => e.name).filter(Boolean);
        const thinOf = (e) => {
          const f = e.__descFields || {};
          const ap = f.appearance || {};
          const of = f.outfit || {};
          const filled = [ap.build, ap.hair, ap.face, ap.skin, of.top, of.bottom, of.shoes]
            .filter((x) => String(x || '').trim()).length;
          const desc = String(e.description || '');
          const ipText = String(e.image_prompt || '');
          // 「【外貌设定】…原文未写明…」这类半成品描述也算不合格：面板上全是免责话，出图也用不了。
          const meta = /【外貌设定】|【一致性】|原文未写明|信息未知|未明确|未描述|无法确定|不添加|不得|禁止|无具体|不补充/.test(desc)
            || /无明确|未明确|信息未知|均无|未描述|原文未写明/.test(ipText);
          return meta || filled < 4 || !desc || /常见日常服装|待补充/.test(desc) || desc.length < 24;
        };
        const thin = mains.filter(thinOf);
        if (thin.length) {
          const era = detectStoryEra(projectId, String(source || '').slice(0, 4000));
          const lines = thin.map((e) => {
            const ev = String(e.evidence || '').replace(/\s+/g, ' ').slice(0, 70);
            return '- ' + e.name + '｜性别：' + (e.gender || '未定') + '｜年龄：' + (e.age || '未定') + (ev ? '｜剧本依据：' + ev : '');
          });
          // 剧本里点名的服饰是硬事实（如「薄纱底裤」「真丝短睡裙」「尖头高跟鞋」「换好睡袍」），
          // 造型必须沿用，不能改材质、换款式，也不能凭想象另加一套（2026-12-13 用户反馈）。
          const outfitHints = String(source || '').split(/\n+/).map((s) => s.trim())
            .filter((s) => s && /穿|换好|换上|只穿|裹着|敷|高跟鞋|睡裙|睡袍|内衣|底裤|衬衫|西装|裙|拖鞋|领带/.test(s))
            .slice(0, 14).join('\n').slice(0, 1000);
          const designPrompt = [
            '为下面每个角色设计一套固定外观（用于角色定妆照与全剧一致性）。剧本没写外貌时，按性别、年龄、身份与该剧题材合理设定，不要留空。',
            '严格只输出 JSON 数组，元素字段：name、gender（男|女）、age（儿童|少年|青年|中年|老年）、'
              + 'appearance{build（体型身高）,hair（发型发色发长）,face（脸型与眉眼鼻唇下颌）,skin（肤色与质感）}、'
              + 'outfit{top,bottom,outerwear,shoes,accessories}、marks[]、inferred_fields[]。',
            '每一项都要写具体：发型写发色+长度+样式；五官写脸型+眉+眼+鼻；肤色写深浅与质感；服饰写颜色+材质+款式（例：浅灰色棉布窄袖衬衫、深灰细布长裤、黑色布鞋）。',
            '禁止空字符串，禁止「未知/日常服装/普通/常规」这类笼统写法；禁止写动作、场景、对白、剧情；同一部剧所有角色的风格、年代感必须统一。',
            era === 'ancient' ? '本剧为古装/年代题材：服饰用中式古装或年代装，不要现代服装。'
              : (era === 'modern' ? '本剧为现代题材：服饰用当代日常装，不要古装。' : ''),
            '角色清单（已给出的性别/年龄必须沿用，不得改动）：',
            lines.join('\n'),
            outfitHints ? '剧本原文里的服饰线索（人物服装必须与之完全一致，禁止改材质/换款式/另加一套；冲突时以剧本为准）：\n' + outfitHints : '',
            '剧本只给出名字、没有外貌描写的角色，也要按性别/年龄/身份给出一套具体、正向、可用于出图的外观（发型+脸型五官+肤色+服装），可以美化，但不得与剧本已写的任何信息矛盾。',
            '禁止输出否定式或占位式描述：不得出现「不添加…」「不得…」「禁止…」「未明确」「原文未写明」「信息未知」这类句子，描述里必须全是具体的视觉信息。',
            '',
            '剧本片段（仅供判断身份与气质）：',
            String(source || '').slice(0, 5000),
          ].filter(Boolean).join('\n');
          let arr = null;
          try {
            const r = await callAssetModel('assets-look-design', designPrompt,
              '你是影视剧人物造型指导，只输出 JSON 数组；描述必须是可直接执行的视觉设定。', 4096, 90000);
            arr = r && r.arr;
          } catch (_) { arr = null; }
          const lookByName = new Map();
          for (const x of (Array.isArray(arr) ? arr : [])) {
            const nm = String(x && x.name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
            if (nm) lookByName.set(assetNameKey(nm), x);
          }
          for (const e of thin) {
            const x = lookByName.get(assetNameKey(e.name));
            if (!x) continue;
            // 剧本音色/关系判出的性别优先，模型只补空值，避免把女性角色改回男性。
            const gender = normalizeGenderValue(e.gender) || normalizeGenderValue(x.gender) || '';
            const age = normalizeAge(e.age) || normalizeAge(x.age) || '';
            const fields = {
              gender, age_group: age,
              appearance: (x.appearance && typeof x.appearance === 'object') ? x.appearance : {},
              outfit: (x.outfit && typeof x.outfit === 'object') ? x.outfit : {},
              marks: Array.isArray(x.marks) ? x.marks : [],
              inferred_fields: Array.isArray(x.inferred_fields) ? x.inferred_fields : [],
            };
            // 剧本点名的内衣材质是硬事实：模型常把「薄纱/蕾丝底裤」写成棉质、莫代尔，这里强制覆盖。
            if (/(薄纱|蕾丝)底裤/.test(String(source || '')) && fields.outfit) {
              const fix = (s) => (typeof s === 'string' && /底裤|内裤/.test(s) ? '薄纱蕾丝底裤' : s);
              fields.outfit = {
                ...fields.outfit,
                bottom: fix(fields.outfit.bottom),
                accessories: fix(fields.outfit.accessories),
              };
            }
            const built = assetDesc.buildDescription(fields);
            if (!built || built.length < 20) continue;
            const v = assetDesc.validateDescription(built, { name: e.name, gender, age, otherNames: mainNames });
            e.__descFields = fields;
            e.appearance = fields.appearance;
            e.outfit = fields.outfit;
            e.marks = fields.marks;
            if (gender) e.gender = gender;
            if (age) e.age = age;
            e.description = built;
            e.desc_audit = {
              version: assetDesc.DESC_SPEC_VERSION, ok: v.ok, designed: true,
              reasons: v.reasons, coverage: v.coverage,
            };
            // 生图提示词必须与描述同源：旧链路保留了模型写的「外貌均无明确画面描述」这类空话，
            // 出图就会画成路人脸。设计完成后统一用拼好的描述当提示词。
            e.image_prompt = built;
          }
          log.info?.('人物外观设定完成', { projectId, designed: thin.length, got: lookByName.size });
        }
      } catch (err) {
        log.warnw?.('人物外观设定失败，保留原描述', { error: err.message });
      }
      // ── 场景/道具描述净化（2026-12-13）────────────────────────────────
      // 确定性兜底会把剧本叙述（含人物动作、镜号、台词）写进场景/道具描述，于是
      // 「餐厅」的描述变成「林薇泼水」，「冰水」的描述变成一整段剧本。这里统一重写。
      try {
        const SCENE_TAIL = /[，,]?\s*(现代都市场景|中式古装场景)?[，,]?\s*写实电影感[，,]?\s*纯空镜环境画面[^。]*$/;
        const stripTail = (s) => String(s || '').replace(SCENE_TAIL, '').replace(/[，,]\s*$/, '').trim();
        const looksLikeScript = (s) => {
          const t = String(s || '');
          return /\*\*|▲|△|镜\s*\d|人物：|音效：|男音|女音|》：/.test(t) || t.length > 110;
        };
        for (const e of entries) {
          if (e.type === '场景') e.description = stripTail(e.description);
        }
        const charNames = entries.filter((e) => e.type === '人物').map((e) => String(e.name || '')).filter(Boolean);
        const hasCharName = (s) => charNames.some((n) => n && String(s || '').includes(n));
        // 「材质/颜色未明确」这类空描述对出图没用，必须一起重写。
        const weakText = (s) => /未明确|未描述|无法确定|信息不明|未知|动作|镜头|剧情|台词/.test(String(s || ''));
        const rewrite = async (list, kind) => {
          const isScene = kind === '场景';
          const todo = list.filter((e) => looksLikeScript(e.description)
            || String(e.description || '').trim().length < 12
            || weakText(e.description)
            || (isScene && hasCharName(e.description)));
          if (!todo.length) return;
          const prompt = [
            isScene
              ? '为下面每个「场景」写一段纯环境视觉描述：空间类型、建筑结构与布局、主要陈设与材质、光线来源与色调、年代感。'
              : '为下面每个「道具」写一段纯外观描述：材质、颜色、形状、尺寸、磨损或当前状态。',
            isScene ? '禁止写人物、动作、剧情、台词、镜号；画面是空镜，30-80 字。'
              : '禁止写人物、动作、剧情；只写物体本身，20-60 字。',
            '禁止出现「未明确/未描述/无法确定/信息不明」这类说明句：剧本没写就按题材、年代与使用场景补出最合理的一套具体外观（材质+颜色+形状+尺寸），保持克制、不堆装饰。',
            '风格统一、句式一致，只输出 JSON 数组，元素字段：name、description。',
            '条目（name｜剧本上下文，仅供判断用途，不要照抄进描述）：',
            ...todo.map((e) => `- ${e.name}｜${String(e.evidence || e.description || '').replace(/\s+/g, ' ').slice(0, 60)}`),
          ].join('\n');
          let arr = null;
          try {
            const r = await callAssetModel(isScene ? 'assets-scene-desc' : 'assets-prop-desc', prompt,
              '你是影视美术指导，只输出 JSON 数组，描述必须是可直接执行的视觉设定。', 2048, 60000);
            arr = r && r.arr;
          } catch (_) { arr = null; }
          const byName = new Map();
          for (const x of (Array.isArray(arr) ? arr : [])) {
            const nm = String((x && x.name) || '').replace(/[（(][^）)]*[）)]/g, '').trim();
            const d = stripTail(x && x.description);
            const weak = (s) => /未明确|未描述|无法确定|信息不明|未知|动作|镜头|剧情|台词/.test(String(s || ''));
            if (nm && d && !looksLikeScript(d) && !weak(d)) byName.set(assetNameKey(nm), d);
          }
          for (const e of todo) {
            const d = byName.get(assetNameKey(e.name));
            if (d) {
              e.description = d;
            } else if (isScene) {
              e.description = `${e.name}，无人物空镜，陈设与年代基调统一，光线自然`;
            } else {
              e.description = `${e.name}，单件道具，材质与工艺符合年代，纯色背景，产品级特写`;
            }
            e.image_prompt = e.description;
          }
          log.info?.('场景/道具描述重写完成', { kind, total: todo.length, got: byName.size });
        };
        await rewrite(entries.filter((e) => e.type === '场景'), '场景');
        await rewrite(entries.filter((e) => e.type === '道具'), '道具');
      } catch (err) {
        log.warnw?.('场景/道具描述重写失败', { error: err.message });
      }
      // 每个主版最多留的状态变体：人物 1 个、场景 2 个、道具 1 个。
      {
        const seen = new Map();
        const dropped = [];
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          if (e.variant_type !== 'derivative' || !e.variant_of_name) continue;
          if (e.type === '人物') {
            const label = String(e.variant_label || '');
            // 「基准日常/原版」不是状态变体。
            if (/^(基准|日常|默认|原版|初始|常态)/.test(label)) { entries.splice(i, 1); i--; continue; }
            // 群演/弟子只是"看见血迹"，不是自己受伤：这类状态变体不建。
            if (/(弟子|侍卫|众人|路人|群众|追兵|杀手|刺客|护卫|杂役|执事)/.test(String(e.variant_of_name))
              && /血迹|染血|受伤|伤口/.test(label)) { entries.splice(i, 1); i--; continue; }
            // 执事/弟子这类角色的「某色制服」是默认装束，不是状态变体。
            if (/(弟子|侍卫|杂役|护卫|追兵|执事)/.test(String(e.variant_of_name)) && /衣|服|袍/.test(label)) { entries.splice(i, 1); i--; continue; }
            const words = VARIANT_STATE_LABELS.filter((l) => label.includes(l));
            const use = words.length ? words : [label];
            const okSentence = source.split(/[。！？；\n]/).some((s) => s.includes(String(e.variant_of_name)) && use.some((w) => w && s.includes(w)) && !/受伤的(眼神|表情|心)|受伤地/.test(s));
            const desc = String(e.description || '') + ' ' + String(e.image_prompt || '');
            const ok = okSentence || use.some((w) => w && desc.includes(w));
            if (!ok) { entries.splice(i, 1); i--; continue; }
          }
          const k = assetNameKey(e.variant_of_name);
          const n = (seen.get(k) || 0) + 1;
          seen.set(k, n);
          const cap = e.type === '人物' ? 3 : e.type === '场景' ? 2 : 1;
          if (n > cap) { dropped.push(e.name); entries.splice(i, 1); i--; }
        }
        if (dropped.length) log.warnw?.('变体超出上限已丢弃', { count: dropped.length, names: dropped.slice(0, 10) });
      }
      // 道具状态变体必须与物件名紧邻；同句里的“砸碎/折断”不能算到别的道具头上。
      {
        const synonyms = {
          折断: ['折断', '砸断', '断裂', '碎裂', '砸碎'],
          断裂: ['断裂', '折断', '砸断', '碎裂'],
          碎裂: ['碎裂', '砸碎', '破碎'],
          破损: ['破损', '损坏', '破裂'],
          损坏: ['损坏', '破损', '破裂'],
          烧毁: ['烧毁', '烧焦', '焚毁'],
          贯穿: ['贯穿', '刺穿'],
        };
        const grounded = (e) => {
          if (e.type !== '道具' || e.variant_type !== 'derivative') return true;
          const base = String(e.variant_of_name || '');
          const label = String(e.variant_label || '');
          if (!base || !label) return true;
          const words = synonyms[label] || [label];
          let from = 0;
          while (true) {
            const i = source.indexOf(base, from);
            if (i < 0) break;
            const after = source.slice(i + base.length, i + base.length + 4);
            const before = source.slice(Math.max(0, i - 4), i);
            if (words.some((w) => after.includes(w) || before.includes(w))) return true;
            from = i + base.length;
          }
          return false;
        };
        const charGrounded = (e) => {
          if (e.type !== '人物' || e.variant_type !== 'derivative') return true;
          const base = String(e.variant_of_name || '');
          const label = String(e.variant_label || '');
          if (!base || !label) return true;
          const words = VARIANT_STATE_LABELS.filter((l) => label.includes(l));
          const use = words.length ? words : [label];
          const desc = String(e.description || '') + ' ' + String(e.image_prompt || '');
          const genericLabel = /^(受伤|伤口|流血|染血|血迹)$/.test(label);
          return source.split(/[。！？；\n]/).some((s) => s.includes(base) && use.some((w) => w && s.includes(w)) && !/受伤的(眼神|表情|心)|受伤地/.test(s))
            || (!genericLabel && use.some((w) => w && desc.includes(w)));
        };
        for (let i = entries.length - 1; i >= 0; i--) if (!grounded(entries[i]) || !charGrounded(entries[i])) entries.splice(i, 1);
      }
      // 确定性状态变体兜底（放在所有门槛之后）：模型没返回、或返回的变体被上面误杀时，
      // 只要原文「姓名 + 近距状态词」成立就补一条，保证同一剧本反复提取结果稳定。
      {
        const bases = entries.filter((e) => e.type === '人物' && e.variant_type !== 'derivative');
        for (const b of bases) {
          const base = String(b.name || '').trim();
          if (!base) continue;
          if (/(弟子|侍卫|众人|路人|群众|追兵|杀手|刺客|护卫|杂役)/.test(base)) continue;
          if (entries.some((e) => e.type === '人物' && e.variant_type === 'derivative' && assetNameKey(e.variant_of_name) === assetNameKey(base))) continue;
          const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(esc + '[^。！？；\\n]{0,16}?(擦破|划破|鲜血|伤口|流血|血迹|染血|沾血|病斑褪成浅痕|病斑|膝伤|断臂|瘸腿|包扎|绷带)');
          const m = source.match(re);
          let snippet = '';
          let label = '';
          if (m) {
            const idx = m.index + base.length;
            snippet = source.slice(Math.max(0, idx - 24), idx + 70).replace(/\s+/g, ' ').trim();
            if (/受伤的(眼神|表情|心)/.test(snippet)) continue;
            label = canonicalVariantLabel(m[1], snippet);
          } else {
            // 换装：原文明确写「姓名…换了一件…卫衣」时，按换装状态建变体。
            const clothes = ['卫衣', '西装', '礼服', '素服', '便装', '长袍', '劲装', '盔甲', '囚服', '丧服', '校服', '工装', '风衣', '衬衫'];
            const clothRe = new RegExp(esc + '[^。！？；\\n]{0,18}?(换上|换下|换了一件|改穿|穿着一件|穿着)');
            const mc = source.match(clothRe);
            if (mc) {
              const tail = source.slice(mc.index, mc.index + mc[0].length + 16);
              const found = clothes.find((c) => tail.includes(c));
              if (found) {
                label = found;
                snippet = source.slice(Math.max(0, mc.index - 24), mc.index + mc[0].length + 20).replace(/\s+/g, ' ').trim();
              }
            }
          }
          if (!label) continue;
          const key = `人物|变体|${assetNameKey(base)}|${assetNameKey(label)}`;
          if (entries.some((e) => e.__key === key)) continue;
          entries.push({
            type: '人物', name: `${base}（${label}）`, description: snippet,
            image_prompt: buildVariantPrompt(base, extractWardrobeText(b.image_prompt || b.description || ''), snippet, ''),
            gender: normalizeGenderValue(b.gender) || inferGender(base, `${b.description || ''} ${b.image_prompt || ''}`) || '信息未知', age: inferApproxAge(b), role: String(b.role || ''),
            aliases: [], episodes: [...(b.episodes || [])],
            variant_type: 'derivative', variant_of_name: base, variant_label: label, __key: key,
          });
        }
      }
      // 确定性道具状态变体：模型常只给主版，折断/裂开/断成两截都写在原文里。
      {
        const propBases = entries.filter((e) => e.type === '道具' && e.variant_type !== 'derivative');
        for (const b of propBases) {
          const base = String(b.name || '').trim();
          if (!base) continue;
          if (entries.some((e) => e.type === '道具' && e.variant_type === 'derivative' && assetNameKey(e.variant_of_name) === assetNameKey(base))) continue;
          const escOf = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const BREAK = '折断|砸断|断裂|碎裂|裂开|断成两截|碎成两截|碎成两段|断成两段|破碎|砸碎|击碎|劈碎|斩断|摔碎|打碎|撞碎';
          const suffixRe = (nm) => new RegExp(escOf(nm) + `([^。！？；\\n]{0,12}?)(${BREAK})`);
          const prefixRe = (nm) => new RegExp(`(${BREAK})([^。！？；\\n]{0,8}?)${escOf(nm)}`);
          let hit = null;
          const badGap = (g) => /(刀|剑|鞘|牌|盏|炉|碗|瓶|罐|符|钉|石|丹|袋|碑|片|骨|烛|灯|镜|珠)/.test(g)
            || /[，,、；;：:]/.test(g)
            || /连续|接着|然后|再次|猛地|立刻|直接|用力|又/.test(g);
          const tryHit = (h) => {
            if (!h || badGap(h.gap)) return null;
            const l = canonicalPropStateLabel(h.state + h.gap);
            if (!l || /[，,、；;：:]/.test(l)) return null;
            return { ...h, label: l };
          };
          const sm = source.match(suffixRe(base));
          hit = tryHit(sm ? { gap: sm[1], state: sm[2], index: sm.index, nameLen: base.length } : null);
          if (!hit) {
            // 「暗红香骨…香骨断裂」：主版名带颜色/材质修饰时，用去修饰的核心名再找一次状态句。
            const bare = base.replace(/^(?:漆黑|雪亮|暗红|暗黑|黑色|白色|红色|青色|赤红|乌黑|银白|金黄|半透明|旧的|旧|残|断|破|小|大|半|一|两|几|那|这|褪色|粗布|青铜|铁|木|石|陶|瓷)/, '').trim();
            if (bare && bare !== base && bare.length >= 2) {
              const sm2 = source.match(suffixRe(bare));
              hit = tryHit(sm2 ? { gap: sm2[1], state: sm2[2], index: sm2.index, nameLen: bare.length } : null);
            }
          }
          if (!hit) {
            // 动词在前的写法：「砸碎接香盏」「砸断下方脆裂的引香石槽」。
            const pm = source.match(prefixRe(base));
            hit = tryHit(pm ? { gap: pm[2], state: pm[1], index: pm.index, nameLen: 0 } : null);
          }
          if (!hit) continue;
          const label = hit.label;
          const key = `道具|变体|${assetNameKey(base)}|${assetNameKey(label)}`;
          if (entries.some((e) => e.__key === key)) continue;
          const idx = hit.index + hit.nameLen;
          const snippet = source.slice(Math.max(0, idx - 24), idx + 60).replace(/\s+/g, ' ').trim();
          entries.push({
            type: '道具', name: `${base}（${label}）`, description: snippet,
            image_prompt: `${base}，${label}状态的单件道具，材质与磨损按原文，纯色背景，产品图`,
            episodes: [...(b.episodes || [])],
            variant_type: 'derivative', variant_of_name: base, variant_label: label, __key: key,
          });
        }
      }
      // 性别兜底（2026-12-10）：对全部人物再跑一遍确定性推断（称谓/代词/身份/描写），
      // 变体继承主版性别；只有完全无线索时才保留"信息未知"，避免整张人物卡性别全是未知。
      {
        const genderBaseByKey = new Map();
        for (const e of entries) {
          if (e.type === '人物' && e.variant_type !== 'derivative') genderBaseByKey.set(assetNameKey(e.name), e);
        }
        // 第一遍：主版按「文本证据 > 模型值 > 未知」判定
        for (const e of entries) {
          if (e.type !== '人物' || e.variant_type === 'derivative') continue;
          const modelG = normalizeGenderValue(e.gender);
          const evDesc = genderEvidence(e.name, `${e.description || ''} ${e.image_prompt || ''}`);
          let ev = evDesc;
          if (!ev) {
            const srcIdx = source.indexOf(e.name);
            if (srcIdx >= 0) ev = genderEvidence(e.name, source.slice(srcIdx, srcIdx + 220));
          }
          // 文本里明确写出的称谓/身份/紧邻代词优先于模型判断（模型常把男性角色判成女）。
          if (ev && ev.level === 'strong') e.gender = ev.gender;
          else e.gender = modelG || (ev ? ev.gender : '') || '信息未知';
          e.aliases = normalizeAliases(e.aliases, e.name);
        }
        // 第二遍：变体统一继承主版性别（变体描述片段常混入其他角色，模型值不可靠）
        for (const e of entries) {
          if (e.type !== '人物' || e.variant_type !== 'derivative') continue;
          const baseG = normalizeGenderValue(genderBaseByKey.get(assetNameKey(e.variant_of_name))?.gender);
          e.gender = baseG || normalizeGenderValue(e.gender) || '信息未知';
        }
      }
      // ── 道具判定（2026-12-17 R7）────────────────────────────────────────
      // 提取阶段只产出「候选」：服饰、场景陈设、泛指日用品必须先过分类与打分，
      // 由服务端按配置阈值决定 入库 / 折叠 / 并入人物服饰 / 并入场景 / 丢弃。
      // 判定模型失败或漏判时明确报错或标「待核对」，绝不退化为「全部入库」。
      let propJudgment = null;
      {
        const propBases = entries.filter((e) => e.type === '道具' && e.variant_type !== 'derivative');
        if (propBases.length) {
          const charNames = entries.filter((e) => e.type === '人物' && e.variant_type !== 'derivative').map((e) => e.name);
          const sceneNames = entries.filter((e) => e.type === '场景').map((e) => e.name);
          let projectBackground = '';
          try { projectBackground = String((S.getProject(projectId) || {}).story_background || ''); } catch (_) {}
          reportAssetProgress('正在判定道具分级（分类与打分）');
          try {
            // 候选多时分批判定（每批 60 条），避免单次输出被截断导致整批判定作废。
            const allCandidates = propBases.map((e) => ({
              name: e.name, description: e.description, aliases: e.aliases || [], episodes: e.episodes || [],
              snippet: propJudge.deterministicSignals(narrationText, e.name, e.aliases || []).firstSnippet,
            }));
            const chunks = [];
            for (let i = 0; i < allCandidates.length; i += 60) chunks.push(allCandidates.slice(i, i + 60));
            const mergedJudgments = [];
            let judgeVersion = null;
            let judgeGenre = '';
            for (const chunk of chunks) {
              const r = await propJudge.judgeProps({
                db, log, source, narration: narrationText,
                characters: charNames, scenes: sceneNames, background: projectBackground,
                candidates: chunk,
                callModel: async (promptText, systemText) => {
                  const out = await callAssetModel('props-judge', promptText, systemText, 8192, 120000);
                  if (!Array.isArray(out && out.arr)) throw new Error((out && out.error) || '道具判定模型调用失败');
                  return out.arr;
                },
              });
              mergedJudgments.push(...r.judgments);
              judgeVersion = r.version;
              judgeGenre = r.genre;
            }
            const summary = { total: mergedJudgments.length, core: 0, minor: 0, optional: 0, merged_wardrobe: 0, merged_scene: 0, dropped: 0, pending: 0 };
            for (const j of mergedJudgments) {
              if (j.decision === 'keep' && j.importance === 'core') summary.core += 1;
              else if (j.decision === 'keep') summary.minor += 1;
              else if (j.decision === 'fold') summary.optional += 1;
              else if (j.decision === 'merge_wardrobe') summary.merged_wardrobe += 1;
              else if (j.decision === 'merge_scene') summary.merged_scene += 1;
              else if (j.decision === 'pending') summary.pending += 1;
              else summary.dropped += 1;
            }
            propJudgment = { version: judgeVersion, genre: judgeGenre, judgments: mergedJudgments, summary };
          } catch (e) {
            // 不许静默放行：判定失败直接让本次提取失败，用户可重试，避免把服饰/陈设当道具入库。
            throw new Error('道具判定失败：' + (e.message || '模型未返回可解析结果') + '（本次未入库任何道具，可重试）');
          }
          const decisionOf = new Map(propJudgment.judgments.map((j) => [assetNameKey(j.name), j]));
          const folded = [];
          for (let i = entries.length - 1; i >= 0; i--) {
            const e = entries[i];
            if (e.type !== '道具') continue;
            const key = e.variant_type === 'derivative' ? assetNameKey(e.variant_of_name) : assetNameKey(e.name);
            const j = decisionOf.get(key);
            if (!j) continue;
            if (e.variant_type === 'derivative') {
              if (j.decision !== 'keep') entries.splice(i, 1);
              else e.prop_judge = { ...j, name: e.name };
              continue;
            }
            e.prop_judge = j;
            if (j.decision === 'keep') continue;
            folded.push({ ...j, name: e.name, description: e.description, image_prompt: e.image_prompt, episodes: e.episodes });
            entries.splice(i, 1);
          }
          // 服饰类候选并入对应人物的服饰字段（只影响本次新提取的人物；历史人物描述不改）。
          for (const f of folded) {
            if (f.decision !== 'merge_wardrobe' || !f.linked_character) continue;
            const char = entries.find((e) => e.type === '人物' && e.variant_type !== 'derivative'
              && assetNameKey(e.name) === assetNameKey(f.linked_character));
            if (!char) continue;
            const note = String(f.description || '').replace(/\s+/g, ' ').trim().slice(0, 80);
            if (!note) continue;
            char.wardrobe_notes = Array.isArray(char.wardrobe_notes) ? char.wardrobe_notes : [];
            if (!char.wardrobe_notes.includes(note)) char.wardrobe_notes.push(note);
            char.outfit = char.outfit && typeof char.outfit === 'object' ? char.outfit : {};
            const acc = String(char.outfit.accessories || '');
            if (!acc.includes(f.name) && acc.length < 80) {
              char.outfit.accessories = [acc, `${f.name}（剧情服饰参考）`].filter(Boolean).join('；');
            }
          }
          propJudgment.folded = folded;
          log.info?.('道具判定结果', { project_id: projectId, ...propJudgment.summary, folded_count: folded.length });
        }
      }
      if (body?.dry_run) {
        // 评测专用：只返回提取结果，不写库、不覆盖任何已有资产。
        const dryScenes = buildDeterministicScenes(S, projectId, source, [])
          .filter((s) => (s.episodes || []).some((e) => targetsSet.has(episodeNumberAny(e))));
        const preview = [
          ...entries.filter((e) => e.type !== '场景').map((e) => ({ type: e.type, name: e.name, description: e.description, image_prompt: e.image_prompt, episodes: e.episodes, variant_type: e.variant_type || 'primary', variant_of_name: e.variant_of_name || '', gender: e.gender || '', age: e.age || '', aliases: e.aliases || [], prop_judge: e.prop_judge || null })),
          ...dryScenes.map((s) => ({ type: '场景', name: s.name, description: s.description, image_prompt: s.image_prompt, episodes: (s.episodes || []).filter((e) => targetsSet.has(episodeNumberAny(e))) })),
        ];
        S.updateJob(genId, { status: 'done', response: {
          assets: preview, generated_assets: preview, dry_run: true,
          prop_judgments: propJudgment ? propJudgment.judgments : [],
          prop_folded: propJudgment ? propJudgment.folded : [],
          prop_summary: propJudgment ? propJudgment.summary : null,
          prop_judge_version: propJudgment ? propJudgment.version : null,
          perf: {
            episodes: episodeTaskCount, model_calls: modelCallCount, cache_hits: assetCacheHits,
            elapsed_seconds: Math.max(0, Math.round((Date.now() - progressStartedAt) / 1000)),
          },
          coverage_review: { status: failures.length ? 'partial' : 'complete', unresolved: failures },
          extraction_stats: {
            人物: preview.filter((x) => x.type === '人物' && x.variant_type !== 'derivative').length,
            场景: preview.filter((x) => x.type === '场景').length,
            道具: preview.filter((x) => x.type === '道具').length,
          },
          prop_status: preview.some((x) => x.type === '道具') ? 'found'
            : (failures.some((f) => /道具/.test(String(f))) ? 'extract_failed' : 'none'),
        } });
        return;
      }
      // 人物主体：补可区分面容并按组合去重，保证不同角色不撞脸（2026-12-08）。
      const usedFaceCombos = new Set();
      for (const a of entries) {
        if (a.type !== '人物' || a.variant_type === 'derivative') continue;
        let result = '';
        for (let attempt = 0; attempt < 40; attempt++) {
          result = stripWardrobePlaceholders(ensureDistinctFace(a.name, a.image_prompt || a.description || '', a.gender, attempt));
          const combo = faceComboOf(result);
          if (combo.includes('|')) {
            if (usedFaceCombos.has(combo)) continue;
            usedFaceCombos.add(combo);
          }
          break;
        }
        a.image_prompt = result;
      }
      // 2026-12-11.1：删除「【外貌设定】+【一致性】+【剧情动作】」的旧描述模板。
      // description 现在由 assetDescService 用结构化字段拼装并经校验，这里不再回写、不再拼接原文。
      const nameToId = new Map();
      for (const a of existingAssets) {
        if (!a.variant_type || a.variant_type === 'primary') nameToId.set(a.type + '|' + assetNameKey(a.name), a.id);
      }

      const upsertOne = (a, isVariant, baseAsset) => {
        const old = isVariant ? existingVariantByKey.get(a.__key) : existingByKey.get(a.__key);
        // 同一资产可能跨多集出现：按单集重新生成时要在旧绑定基础上追加。
        // 场景/道具的集数完全由剧本决定，不能继承旧数据——旧数据里写错的「第1集」会一直粘着。
        const episodes = (a.type === '人物'
          ? [...new Set([...(Array.isArray(old?.episodes) ? old.episodes : []), ...(Array.isArray(a.episodes) ? a.episodes : [])])]
          : [...new Set(Array.isArray(a.episodes) && a.episodes.length ? a.episodes : (Array.isArray(old?.episodes) ? old.episodes : []))])
          .sort((x, y) => episodeNumberAny(x) - episodeNumberAny(y));
        // 集数只允许出现剧本里真实存在的集：旧数据里的「第1集」会一直粘着，
        // 导致资产页筛选出现根本不存在的集（2026-12-13 反馈）。
        const validEps = new Set(parseScriptStations(String(source || '')).map((sc) => episodeTag(sc.episode)));
        if (validEps.size && episodes.length) {
          const kept = episodes.filter((x) => validEps.has(String(x)));
          if (kept.length !== episodes.length) { episodes.length = 0; episodes.push(...kept); }
          if (!episodes.length) episodes.push(...validEps);
        }
        const descText0 = String(isVariant ? withVariantBasePrefix(baseAsset?.name, a.description) : a.description || '');
        // 最后一道闸：人物描述不合格绝不入库，直接用最小干净描述兜底（宁可简短，也不放剧本原文）
        let descText = descText0;
        // 外观设计步骤产出的描述是「按字段拼好的」，不再走校验兜底，否则会被削成只剩下装下装。
        const designed = !!(a.desc_audit && a.desc_audit.designed) || !!a.appearance;
        if (!isVariant && !designed && a.type === '人物' && descText0) {
          const chk0 = assetDesc.validateDescription(descText0, { name: a.name, gender: a.gender, age: a.age });
          if (!chk0.ok) {
            const f0 = a.__descFields || assetDesc.parseFieldsFromText(descText0, a.gender, a.age);
            descText = assetDesc.minimalDescription(f0) || descText0;
            log.warnw?.('描述未通过校验，已替换为最小干净描述', { name: a.name, reasons: chk0.reasons.slice(0, 3) });
          }
        }
        const next = {
          id: old?.id || S.uid('asset_'), type: a.type, name: a.name,
          description: descText,
          image_prompt: a.image_prompt,
          ...(a.type === '人物' ? {
            gender: normalizeGenderValue(a.gender) || normalizeGenderValue(old?.gender) || normalizeGenderValue(baseAsset?.gender)
              || (/女性|女人/.test(descText) ? '女' : (/男性|男人/.test(descText) ? '男' : '')),
            age: (descText.match(/儿童|少年|青年|中年|老年/) || [])[0]
              || normalizeAge(a.age) || normalizeAge(old?.age) || normalizeAge(baseAsset?.age) || inferApproxAge(a),
            pending_confirm: !(normalizeGenderValue(a.gender) || normalizeGenderValue(old?.gender) || normalizeGenderValue(baseAsset?.gender)),
            desc_audit: a.desc_audit || null,
            role: a.role || old?.role || baseAsset?.role || '',
            // 结构化外观/服饰/特征：编辑弹窗直接读这三项，缺了面板就是空的。
            ...(isVariant ? {} : {
              appearance: (a.appearance && Object.keys(a.appearance).length)
                ? a.appearance : ((a.__descFields && a.__descFields.appearance) || old?.appearance || null),
              outfit: (a.outfit && Object.keys(a.outfit).length)
                ? a.outfit : ((a.__descFields && a.__descFields.outfit) || old?.outfit || null),
              marks: (Array.isArray(a.marks) && a.marks.length)
                ? a.marks : (((a.__descFields && a.__descFields.marks) || old?.marks) || []),
            }),
            aliases: normalizeAliases([...(a.aliases || []), ...(old?.aliases || [])], a.name),
            // 原文依据 + 推断标记（2026-12-08 第二轮）：evidence 为空但描述含服饰词，
            // 视为"推断·待确认"，需用户在卡片上确认后才可用于生图（交互在第二轮）。
            evidence: String(a.evidence || old?.evidence || '').trim(),
            wardrobe_status: (() => {
              const ev = String(a.evidence || old?.evidence || '').trim();
              if (ev) return 'sourced';
              // 用户已手动确认过的推断项，重新提取时不回退为待确认。
              if (old?.wardrobe_status === 'confirmed') return 'confirmed';
              const look = String(a.image_prompt || a.description || '');
              return /衣|袍|服|裙|裤|衫|褙子|襦裙|西装|T恤|夹克|外套|毛衣|长裙|短袖/.test(look)
                ? 'inferred_unconfirmed' : 'no_wardrobe';
            })(),
            // 结构化身份（2026-12-11）：变体的唯一身份来源；人物生图走白名单拼装。
            ...(isVariant ? {} : (() => {
              const parsed = assetPrompt.parseIdentity(`${a.image_prompt || ''}\n${a.description || ''}`);
              const cleanedRaw = assetPrompt.cleanCharacterText(`${a.image_prompt || ''}\n${a.description || ''}`);
              return {
                identity: {
                  gender_age: parsed.gender_age, face: parsed.face, features: parsed.features,
                  hair: parsed.hair, skin: parsed.skin, body: parsed.body, signature: parsed.signature,
                },
                identity_text: parsed.appearance,
                wardrobe: parsed.wardrobe,
                prompt_cleanup: {
                  cleaned: !!cleanedRaw.changed,
                  removed: cleanedRaw.dropped.slice(0, 40),
                  at: new Date().toISOString(),
                },
              };
            })()),
          } : {}),
          episodes,
          source_hash: sourceHash,
          status: old?.status || 'idle',
          // 道具判定结果随资产落库（分类/打分/重要程度/理由/原文出处），供预览与后续流程使用。
          // 旧资产没有该字段时保持 null，不覆盖已有数据。
          ...(a.type === '道具' ? { prop_judge: a.prop_judge || old?.prop_judge || null } : {}),
          ...(a.type === '人物' && Array.isArray(a.wardrobe_notes) && a.wardrobe_notes.length
            ? { wardrobe_notes: [...new Set([...(Array.isArray(old?.wardrobe_notes) ? old.wardrobe_notes : []), ...a.wardrobe_notes])] }
            : {}),
        };
        if (isVariant) {
          next.variant_type = 'derivative';
          // 原版关联必须落库：variant_of（原版 id）+ variant_of_name（原版名字）。
          // 旧实现只写 variant_of，且「兜底补变体」那条链路连 variant_of 都没传，
          // 结果是变体成孤儿：页面显示「未生成 / 未知」、不会排在原版旁边、
          // 生图也拿不到原版参考图（2026-12-12 修复）。
          next.variant_of = String(a.variant_of || baseAsset?.id || '').trim();
          next.variant_of_name = String(a.variant_of_name || baseAsset?.name || old?.variant_of_name || '').trim();
          next.variant_label = a.variant_label;
          next.state_description = a.state_description;
          // 变体只保存可变部分：身份字段一律读主版（2026-12-11 新字段，仅影响今后新生成）
          next.identity_source = baseAsset?.id || a.variant_of;
          next.variant_schema = 2;
          next.wardrobe = String(a.wardrobe || '').trim() || assetPrompt.wardrobeOf(a.state_description || '');
          delete next.identity;
          delete next.identity_text;
          delete next.age;
          delete next.gender;
          delete next.prompt_cleanup;
          if (baseAsset?.is_lead) next.is_lead = true;
        } else if (a.type === '人物') {
          next.variant_type = 'primary';
        }
        // 描述/生图提示词中的「信息未知年龄」必须跟随上面标注的年龄段（2026-12-08）。
        // 年龄段由 inferApproxAge 从剧本推断，模型写 prompt 时看不到它，才会留下这句话。
        const resolvedAge = /^(儿童|少年|青年|中年|老年)$/.test(String(next.age || '')) ? String(next.age) : '';
        if (resolvedAge) {
          const fixAge = (s) => String(s || '').replace(/信息未知年龄(?=[，,。；;]|$)/g, resolvedAge);
          next.description = fixAge(next.description);
          next.image_prompt = fixAge(next.image_prompt);
        }
        // gender 可能来自声线标注/主版继承，而模型生成的描述里没写性别；
        // 不补齐会出现「字段=女、描述无性别」的不一致（2026-12-11 评测发现）。
        if (!isVariant && a.type === '人物' && (next.gender === '男' || next.gender === '女')
          && !new RegExp(next.gender).test(String(next.description || ''))) {
          const t = String(next.description || '');
          const m = t.match(/^(儿童|少年|青年|中年|老年)[，,]\s*/);
          next.description = m ? `${m[1]}，${next.gender}性，${t.slice(m[0].length)}` : `${next.gender}性，${t}`;
        }
        // 重新提取必须「非破坏性」：人物外观/服装/描述一旦确定就固定，不能每提取一次换一张脸，
        // 否则已经出好的定妆照会和资产对不上（2026-12-13 用户反馈）。
        // 剧本没变时锁定已定稿的人物外观；但旧描述如果是「原文未写明/信息未知」这类半成品，必须允许修复。
        const oldDescBad = /【外貌设定】|【一致性】|原文未写明|信息未知|未明确|未描述|无法确定|不添加|不得|禁止|\*\*|▲|音效：/.test(String(old?.description || ''));
        // 旧提示词是「信息未知/无明确画面描述」的，属于要修复的坏数据：描述与提示词一起重做，不能只换一个。
        const oldPromptBad = /无明确|未明确|信息未知|均无|未描述|原文未写明/.test(String(old?.image_prompt || ''));
        if (old && a.type === '人物' && !isVariant && !oldDescBad && !oldPromptBad && (!old.source_hash || old.source_hash === sourceHash)) {
          for (const key of ['description', 'appearance', 'outfit', 'marks', 'api_prompt']) {
            const cur = old[key];
            const empty = cur == null
              || (typeof cur === 'string' && !cur.trim())
              || (typeof cur === 'object' && !Array.isArray(cur) && !Object.keys(cur).length);
            if (!empty) next[key] = cur;
          }
        }
        // 造型锁定只锁外貌，不锁「穿错的那套」：主版服饰必须回到首次出镜造型，
        // 否则旧项目重新提取后仍是后续换装服，变体永远和主版重叠。
        if (!isVariant && a.type === '人物' && a.__firstOutfit) {
          const fixedDesc = rewriteOutfitClause(next.description, a.__firstOutfit);
          if (fixedDesc) next.description = fixedDesc;
          next.image_prompt = next.description;
          next.outfit = a.outfit || next.outfit;
          next.wardrobe = `身穿${a.__firstOutfit}`;
        }
        // 不变量：原版人物的出图提示词 = 面板上的描述，避免「描述一套、出图另一套」。
        if (next.type === '人物' && !isVariant && String(next.description || '').length > 40) {
          next.image_prompt = next.description;
        }
        // 地域口径落进人物描述（2026-12-22）：欧美剧本必须写明白人面孔，亚洲剧本写明东亚面孔，
        // 这样面板提示词、生图提示词、后续分镜/视频引用看到的是同一套口径。
        if (next.type === '人物' && !isVariant) {
          const region = detectStoryRegion(projectId, source);
          const desc = String(next.description || '');
          if (region === 'west' && !/白人|欧美面孔|高加索/.test(desc)) {
            next.description = desc.replace(/[。.]?$/, '') + '。欧美白人（高加索人种）面孔：深眼窝、高鼻梁、薄唇、浅色瞳孔、偏白肤色、立体骨相，严禁亚洲人或中国人五官。';
            next.image_prompt = next.description;
          } else if (region === 'east' && desc && !/亚洲面孔|东亚面孔/.test(desc)) {
            next.description = desc.replace(/[。.]?$/, '') + '。东亚（亚洲）面孔：黑发黑瞳、黄种人肤色、五官柔和。';
            next.image_prompt = next.description;
          }
        }
        for (const key of ['image_url', 'remote_image_url', 'task_id', 'task_phase', 'task_message']) {
          if (old && old[key] !== undefined) next[key] = old[key];
        }
        if (isVariant) {
          const baseName = String(baseAsset?.name || '').trim();
          const vd = assetDesc.validateVariantDescription(String(next.description || ''), baseName, '');
          if (!vd.ok) {
            log.warnw?.('变体描述不合规，跳过创建', { name: a.name, reasons: vd.reasons.slice(0, 3) });
            return null;
          }
        }
        return S.upsertExtractedAsset(projectId, next);
      };

      // ── 主版造型锁定为首次出镜那一套（2026-12-14）────────────────────────
      // 模型/合成常把后续换装（睡袍、家居服）写进主版，导致主版与变体重叠、定妆照漂移。
      try {
        const srcText = String(source || '');
        for (const e of entries) {
          if (e.type !== '人物' || e.variant_type === 'derivative') continue;
          const first = firstOutfitFromSource(srcText, e.name);
          if (!first) continue;
          const desc = rewriteOutfitClause(e.description, first);
          if (desc) { e.description = desc; e.image_prompt = desc; }
          e.outfit = outfitObjectFromText(first, e.outfit);
          e.wardrobe = `身穿${first}`;
          e.__firstOutfit = first;
        }
      } catch (err) {
        log.warnw?.('首次出镜造型锁定失败，保留原值', { error: err.message });
      }
      // ── 变体归一化：同义标签合并、与主版同款丢弃、只留剧本真实变化 ──────
      try {
        const normalized = normalizeCharacterVariants(entries, source);
        entries.length = 0;
        entries.push(...normalized);
        // 变体统一标注：名字（变体--受伤）/（变体--睡袍），服饰与状态都算变体。
        annotateCharacterVariantNames(entries);
      } catch (err) {
        log.warnw?.('变体归一化失败，保留原值', { error: err.message });
      }
      // ── 道具变体：完好→折断/破碎/破损/染血（场景变体由确定性场景链路生成）──
      try {
        const all = normalizePropVariants(entries, source);
        entries.length = 0;
        entries.push(...all);
      } catch (err) {
        log.warnw?.('道具变体归一化失败，保留原值', { error: err.message });
      }

      const assets = [];
      const baseAssets = [];
      // 先落原版，再落变体：变体必须能找到原版 id，绝不产生孤儿变体。
      for (const a of entries) {
        if (a.variant_type === 'derivative') continue;
        const out = upsertOne(a, false, null);
        assets.push(out);
        nameToId.set(out.type + '|' + assetNameKey(out.name), out.id);
        // 所有类型的主版都要进索引：道具变体的描述校验要用「基于主版名」把主版名剥掉，
        // 否则「接香盏」这种名字自带动作字的道具会被误判「含动作/事件」而丢弃变体。
        baseAssets.push(out);
      }
      for (const a of entries) {
        if (a.variant_type !== 'derivative') continue;
        const baseId = nameToId.get(a.type + '|' + assetNameKey(a.variant_of_name));
        if (!baseId) {
          log.warnw?.('人物变体未找到原版，已跳过', { name: a.name, base: a.variant_of_name, projectId });
          continue;
        }
        const baseAsset = baseAssets.find(x => x.id === baseId) || existingAssets.find(x => x.id === baseId);
        const saved = upsertOne({ ...a, variant_of: baseId }, true, baseAsset);
        if (saved) assets.push(saved);
      }
      // 换装兜底已并入 normalizeCharacterVariants（全剧本扫描 + 同义标签归一），这里不再重复补建。
      // 清理本轮未再生成的旧变体（例：主版修正为首次造型后，「西装」不再算变化）。
      try {
        const freshIds = new Set(assets.filter((x) => x && x.type === '人物' && x.variant_type === 'derivative').map((x) => x.id));
        const mainKeys = new Set(assets.filter((x) => x && x.type === '人物' && x.variant_type !== 'derivative').map((x) => assetNameKey(x.name)));
        for (const old of S.listExtractedAssets(projectId)) {
          if (!old || old.type !== '人物' || old.variant_type !== 'derivative' || old.obsolete) continue;
          if (freshIds.has(old.id)) continue;
          if (mainKeys.size && !mainKeys.has(assetNameKey(old.variant_of_name || ''))) continue;
          S.upsertExtractedAsset(projectId, { ...old, obsolete: true, obsolete_reason: '变体重算：本轮未再出现该变化（保留可回滚）' });
        }
      } catch (err) {
        log.warnw?.('旧变体清理失败', { error: err.message });
      }
      // 地域口径兜底（2026-12-22）：本轮没有重建的人物（外观锁定 / 未再出现 / 旧数据）
      // 也要补齐同一个口径，否则同一部欧美剧本里会出现「有的白人、有的亚洲脸」。
      try {
        const region = detectStoryRegion(projectId, source);
        if (region === 'west' || region === 'east') {
          const clause = region === 'west'
            ? '欧美白人（高加索人种）面孔：深眼窝、高鼻梁、薄唇、浅色瞳孔、偏白肤色、立体骨相，严禁亚洲人或中国人五官。'
            : '东亚（亚洲）面孔：黑发黑瞳、黄种人肤色、五官柔和。';
          const marker = region === 'west' ? /白人|欧美面孔|高加索/ : /亚洲面孔|东亚面孔/;
          for (const old of S.listExtractedAssets(projectId)) {
            if (!old || old.type !== '人物' || old.obsolete || old.variant_type === 'derivative') continue;
            const desc = String(old.description || '');
            if (!desc || marker.test(desc)) continue;
            const nextDesc = desc.replace(/[。.]?$/, '') + '。' + clause;
            try { S.patchExtractedAsset(old.id, { description: nextDesc, image_prompt: nextDesc }); } catch (_) {}
          }
        }
      } catch (err) {
        log.warnw?.('地域口径兜底失败', { error: err.message });
      }

      // 「生成资产」一并产出站位与场景：这两类都是剧本里写死的结构化信息，
      // 按剧本【场景N：】确定性生成，不交给 LLM（LLM 时提时不提会导致数量随机波动）。
      // 人物/道具仍走 LLM。
      // 站位图不进资产提取：站位是「剧本转分镜」之后的产物，由分镜页的
      // /extract-positioning 调 buildStationAssets 生成，避免提取阶段先吐出一批站位。
      let sceneCount = 0;
      let deterministicScenes = [];
      try {
        const llmScenes = assets.filter((a) => a.type === '场景');
        deterministicScenes = buildDeterministicScenes(S, projectId, source, llmScenes).map((a) => S.upsertExtractedAsset(projectId, a));
        // ── 末端统一修复（跨项目通用）──────────────────────────────────
        // 无论描述是哪条链路写进来的（LLM/确定性兜底/历史脏数据），只要还残留
        // 剧本原文、镜号、免责话（原文未写明/未明确），都在这里改写成可用的视觉描述。
        try {
          const badRe = /\*\*|▲|△|镜\s*\d|人物：|音效：|男音|女音|纯空镜环境画面|【外貌设定】|【一致性】|原文未写明|未明确|未描述|无法确定|信息不明|信息未知/;
          const all = S.listExtractedAssets(projectId)
            .filter((x) => x && !x.obsolete && ['场景', '道具'].includes(x.type) && badRe.test(String(x.description || '')));
          for (const kind of ['场景', '道具']) {
            const list = all.filter((x) => x.type === kind);
            if (!list.length) continue;
            const isScene = kind === '场景';
            const prompt = [
              isScene
                ? '为下面每个「场景」写一段纯环境视觉描述：空间类型、建筑结构与布局、主要陈设与材质、光线来源与色调、年代感。30-80 字。'
                : '为下面每个「道具」写一段纯外观描述：材质、颜色、形状、尺寸、磨损或当前状态。20-60 字。',
              '禁止写人物、动作、剧情、台词、镜号；禁止写「未明确/未描述/无法确定/信息不明」这类免责话，剧本没写就按题材年代补一套最合理的外观。',
              '只输出 JSON 数组，元素字段：name、description。',
              '条目：',
              ...list.map((x) => `- ${x.name}｜${String(x.description || '').replace(/\s+/g, ' ').slice(0, 60)}`),
            ].join('\n');
            let arr = null;
            try {
              const r = await callAssetModel(isScene ? 'assets-scene-fix' : 'assets-prop-fix', prompt,
                '你是影视美术指导，只输出 JSON 数组。', 2048, 60000);
              arr = r && r.arr;
            } catch (_) { arr = null; }
            const map = new Map();
            for (const x of (Array.isArray(arr) ? arr : [])) {
              const nm = String((x && x.name) || '').replace(/[（(][^）)]*[）)]/g, '').trim();
              const d = String((x && x.description) || '').trim();
              if (nm && d && d.length >= 10 && !badRe.test(d)) map.set(assetNameKey(nm), d);
            }
            for (const x of list) {
              const d = map.get(assetNameKey(x.name))
                || (isScene ? `${x.name}，无人物空镜，陈设与年代基调统一，光线自然`
                  : `${x.name}，单件道具，材质与工艺符合年代，纯色背景，产品级特写`);
              try { S.patchExtractedAsset(x.id, { description: d, image_prompt: d }); } catch (_) {}
            }
            log.info?.('末端描述修复完成', { kind, total: list.length, got: map.size });
          }
        } catch (err) {
          log.warnw?.('末端描述修复失败', { error: err.message });
        }
        sceneCount = parseScriptStations(source).length;
        // 场景的时段/破坏状态衍生图已并入 buildDeterministicScenes（每个地点都能出），
        // 这里不再给「出现次数最多的那个场景」单独补建，避免与主链路重名重复。
      } catch (e) {
        log.warnw?.('station/scene sync skipped', { error: e.message, projectId });
      }
      // 场景以确定性结果为准：丢弃 LLM 提取的场景（名称不稳定），清掉旧的场景残留。
      // 保留已有图但本轮 LLM 未提及的人物/道具，避免"重新提取后图不见了"（2026-12-08）。
      const presentKeys = new Set(assets.map((a) => a.type + '|' + assetNameKey(a.name)));
      for (const old of existingAssets) {
        if (!old.image_url && !old.remote_image_url) continue;
        if (presentKeys.has(old.type + '|' + assetNameKey(old.name))) continue;
        if (old.type === '人物' && old.variant_type === 'derivative') continue;
        assets.push(old);
      }
      const kept = assets.filter((a) => a.type !== '场景');
      const sceneIds = new Set(deterministicScenes.map((a) => a.id));
      for (const old of S.listExtractedAssets(projectId)) {
        if (old.type === '场景' && !sceneIds.has(old.id)) {
          // 不删除已有场景，改为可回滚的失效标记，避免图片与版本记录丢失。
          S.upsertExtractedAsset(projectId, { ...old, obsolete: true, obsolete_reason: '场景重新提取未覆盖（保留可回滚）' });
        }
      }
      const allAssets = deriveSceneRelations([...kept, ...deterministicScenes]);
      // 关系字段落库：新提取的场景带出镜角色/关联场景/关联道具，供前端弹窗与分镜复用。
      for (const sc of allAssets) {
        if (!sc || sc.type !== '场景' || !sc.id) continue;
        S.upsertExtractedAsset(projectId, {
          id: sc.id, type: '场景', name: sc.name, description: sc.description,
          image_prompt: sc.image_prompt, episodes: sc.episodes, status: sc.status,
          ...(sc.image_url ? { image_url: sc.image_url } : {}),
          ...(sc.remote_image_url ? { remote_image_url: sc.remote_image_url } : {}),
          ...(sc.task_id !== undefined ? { task_id: sc.task_id, task_phase: sc.task_phase, task_message: sc.task_message } : {}),
          ...(sc.variant_type ? { variant_type: sc.variant_type, variant_of: sc.variant_of, variant_label: sc.variant_label, variant_of_name: sc.variant_of_name, state_description: sc.state_description } : {}),
          ref_characters: sc.ref_characters, ref_assets: sc.ref_assets,
          source_station_ids: sc.source_station_ids, source_shot_ids: sc.source_shot_ids,
          linked_scenes: sc.linked_scenes, linked_scene_role: sc.linked_scene_role,
        });
      }
      S.updateJob(genId, { status: 'done', response: {
        assets: allAssets, generated_assets: allAssets,
        station_count: 0, scene_count: sceneCount,
        source_script_version: scriptVersion,
        source_script_matches_current: true,
        coverage_review: { status: failures.length ? 'partial' : 'complete', unresolved: failures },
        perf: {
          episodes: episodeTaskCount, model_calls: modelCallCount, cache_hits: assetCacheHits,
          elapsed_seconds: Math.max(0, Math.round((Date.now() - progressStartedAt) / 1000)),
        },
        extraction_stats: {
          人物: allAssets.filter((a) => a.type === '人物' && a.variant_type !== 'derivative').length,
          人物变体: allAssets.filter((a) => a.type === '人物' && a.variant_type === 'derivative').length,
          场景: allAssets.filter((a) => a.type === '场景').length,
          道具: allAssets.filter((a) => a.type === '道具').length,
        },
        // 道具判定明细（含未入库候选：折叠/并入服饰/并入场景/待核对），供预览页分组与人工确认。
        prop_judgments: propJudgment ? propJudgment.judgments : [],
        prop_folded: propJudgment ? propJudgment.folded : [],
        prop_summary: propJudgment ? propJudgment.summary : null,
        prop_judge_version: propJudgment ? propJudgment.version : null,
        prop_status: allAssets.some((a) => a.type === '道具') ? 'found'
          : (failures.some((f) => /道具/.test(String(f))) ? 'extract_failed' : 'none'),
        asset_episode_numbers: targets,
        asset_progress: { phase: 'done', percent: 100, done: totalEpisodes, total: totalEpisodes,
          elapsed_seconds: Math.max(0, Math.round((Date.now() - progressStartedAt) / 1000)),
          message: `提取完成，共 ${allAssets.length} 项资产` },
      } });
    } catch (e) {
      S.updateJob(genId, { status: 'failed', error: e.message || '资产提取失败' });
    }
  }

  // 不同生图模型可接受的参考图上限不同：gpt-image-2 支持 9 张，Seedream 5.0 Pro 10 张，Gemini 系 4 张。
  // 后台通道 settings.max_reference_images 可覆盖，便于换供应商时无需改代码。
  function imageReferenceLimit(modelId, settings) {
    let override = 0;
    try {
      const parsed = typeof settings === 'string' ? JSON.parse(settings) : settings;
      override = Number(parsed?.max_reference_images) || 0;
    } catch (_) {}
    if (override > 0) return override;
    const m = String(modelId || '').toLowerCase();
    if (m.includes('gpt-image')) return 9;
    if (m.includes('seedream-5.0-pro')) return 10;
    if (m.includes('seedream')) return 10;
    if (m.includes('gemini')) return 4;
    return 4;
  }

  // 管理端口令：优先读环境变量 NA_ADMIN_TOKEN，其次读 na_config 的 admin.token。
  // north-admin 的管理员会话 token 也可以直接放行（同一张 admin_sessions 表）。
  function requireAdminToken(req, res) {
    const provided = String(req.headers['x-admin-token'] || req.query.admin_token || '').trim();
    let expected = String(process.env.NA_ADMIN_TOKEN || '').trim();
    if (!expected) {
      try {
        const row = db.prepare("SELECT value FROM na_config WHERE key = 'admin.token'").get();
        expected = String(row?.value || '').trim();
      } catch (_) {}
    }
    if (expected && provided && provided === expected) return true;
    if (provided) {
      try {
        const session = db.prepare('SELECT * FROM admin_sessions WHERE token = ?').get(provided);
        if (session && new Date(session.expires_at).getTime() > Date.now()) return true;
      } catch (_) {}
    }
    fail(res, '需要管理员权限', 403);
    return false;
  }

  // ---------- 模型能力 ----------
  router.get('/asset-image-models', asyncRoute(async (req, res) => {
    let models = [];
    try {
      const cfg = imageClient.getDefaultImageConfig(db);
      const rawModels = Array.isArray(cfg?.model) ? cfg.model : (cfg?.model != null ? [cfg.model] : []);
      const ids = rawModels.length ? rawModels : ['gpt-image-2'];
      models = ids.map((id) => ({
        id: String(id), label: String(id), name: String(id),
        credits_per_image: 2, max_reference_images: imageReferenceLimit(id, cfg?.settings),
        enabled: true, connected: !!cfg, available: !!cfg,
      }));
    } catch (_) {
      models = [{ id: 'gpt-image-2', label: 'gpt-image-2', name: 'gpt-image-2', credits_per_image: 2, max_reference_images: 9, enabled: true, connected: false, available: false }];
    }
    res.json({
      ok: true, protocol: 'configured-channel', connected: true,
      default_model: models[0]?.id || 'gpt-image-2',
      station_model: models[0] || { id: 'gpt-image-2' },
      station_models: models, models,
    });
  }));
  // ===== 统一模型能力表（唯一数据源，版本化，管理后台可编辑）=====
  // 背景：新接入通道只填了 base_url/model，ai_service_configs.settings 是空的，
  // 能力接口退回空数组/0，前端表现为「比例空白 / 时长分辨率不支持 / 最多 0 个参考图」。
  // 这里改读 services/videoCapabilityService.js 的登记表，未登记就明确标记，绝不退化成 0。
  router.get('/models/capabilities', (req, res) => {
    try {
      const catalog = videoCapabilityService.list(db, { includeCost: true });
      const models = catalog.models.map((entry) => {
        const isH3 = /minimax[-_ ]?h3/i.test(String(entry.model || ''));
        return {
          ...entry,
          ...(isH3 ? {} : { cost: entry.cost || { currency: 'CREDITS', unit: 'second', rates: videoCreditRatesForModel(entry.model) } }),
        };
      });
      res.json({ models, capability_version: catalog.version, capability_warnings: catalog.warnings });
    } catch (e) {
      try { log.errorw && log.errorw('模型能力表读取失败', { error: e.message }); } catch (_) {}
      res.json({ models: [], capability_version: '', capability_warnings: [{ model: '*', status: 'error', notes: e.message }] });
    }
  });
  // 管理后台：能力表读写（需管理端 token；只读列表走上面的公开接口）
  router.get('/admin/video-capabilities', (req, res) => {
    if (!requireAdminToken(req, res)) return;
    const catalog = videoCapabilityService.list(db);
    ok(res, { models: catalog.models, version: catalog.version, warnings: catalog.warnings });
  });
  router.put('/admin/video-capabilities', (req, res) => {
    if (!requireAdminToken(req, res)) return;
    const body = req.body || {};
    const rows = Array.isArray(body.models) ? body.models : [];
    if (!rows.length) return fail(res, '缺少 models');
    const now = new Date().toISOString();
    const stmt = db.prepare(`UPDATE na_video_model_capabilities SET
      display_name=COALESCE(?, display_name), modes=COALESCE(?, modes), ratios=COALESCE(?, ratios),
      durations=COALESCE(?, durations), resolutions=COALESCE(?, resolutions),
      default_ratio=COALESCE(?, default_ratio), default_duration=COALESCE(?, default_duration),
      default_resolution=COALESCE(?, default_resolution), limits=COALESCE(?, limits),
      max_prompt_chars=COALESCE(?, max_prompt_chars), supports_audio=COALESCE(?, supports_audio),
      status=COALESCE(?, status), source='manual', notes=COALESCE(?, notes), updated_at=?
      WHERE capability_key=?`);
    let changed = 0;
    for (const row of rows) {
      const key = String(row.capability_key || row.key || '').trim();
      const model = String(row.model || '').trim();
      if (!key && !model) continue;
      const target = db.prepare('SELECT capability_key FROM na_video_model_capabilities WHERE capability_key = ? OR model = ? LIMIT 1').get(key || model, model || key);
      if (!target) continue;
      const limits = row.limits && typeof row.limits === 'object' ? JSON.stringify(row.limits) : null;
      const toJson = (v) => (v == null ? null : JSON.stringify(Array.isArray(v) ? v : [v]));
      const result = stmt.run(
        row.display_name == null ? null : String(row.display_name),
        toJson(row.modes), toJson(row.ratios), toJson(row.durations),
        Array.isArray(row.resolutions) ? JSON.stringify(row.resolutions.map((x) => String(x).toUpperCase())) : (row.resolutions == null ? null : JSON.stringify([String(row.resolutions).toUpperCase()])),
        row.default_ratio == null ? null : String(row.default_ratio),
        row.default_duration == null ? null : Number(row.default_duration),
        row.default_resolution == null ? null : String(row.default_resolution).toUpperCase(),
        limits,
        row.max_prompt_chars == null ? null : Number(row.max_prompt_chars),
        row.supports_audio == null ? null : (row.supports_audio ? 1 : 0),
        row.status == null ? null : String(row.status),
        row.notes == null ? null : String(row.notes),
        now,
        target.capability_key,
      );
      if (result.changes) changed += result.changes;
    }
    const version = videoCapabilityService.bumpVersion(db);
    const catalog = videoCapabilityService.list(db);
    ok(res, { changed, version, warnings: catalog.warnings, models: catalog.models });
  });
  // 画布参考素材上传：保存到本机并通过 /static 暴露为公网地址，供 MiniMax 等云端模型拉取
  router.post('/video/upload', upload.single('file'), (req, res) => {
    if (!req.file) return fail(res, '缺少文件');
    const saved = saveUpload(req.file, uploadDir);
    const fileUrl = publicBaseUrl(req) + saved;
    ok(res, {
      file: { id: fileUrl, file_id: fileUrl, url: fileUrl, name: decodeUploadName(req.file.originalname), mime_type: req.file.mimetype },
      file_id: fileUrl,
      url: fileUrl,
      media_probe: null,
    });
  });

  // ---------- 视频生成 ----------
  // 预览最终提交内容（2026-12-18 R8）：不提交、不扣费，只返回真正发给模型的全文与字数，
  // 以及自动附加的视频风格片段，供画布「预览最终提交内容」与用户核对。
  router.post('/video/preview-prompt', (req, res) => {
    const b = req.body || {};
    const projectId = pid(req);
    const p = projectId ? S.getProject(projectId) : null;
    const proj = p ? { ...p, ...(p.creative || {}) } : {};
    const cs = (p && p.creative_state) || {};
    const autoStyle = !(cs.video_auto_style === false || cs.video_auto_style === 0
      || cs.video_auto_style === '0' || cs.video_auto_style === 'off');
    const entry = videoCapabilityService.resolve(db, String(b.model_id || b.model || '').replace(/^[A-Za-z0-9_-]+:/, ''));
    const cap = (entry && entry.constraints) || {};
    const fragmentCap = Number(cap.style_fragment_max_chars) || 300;
    let fragment = autoStyle ? videoPromptService.videoStylePrompt(proj) : '';
    if (fragment && fragment.length > fragmentCap) {
      fragment = videoPromptService.cutAtSentence(fragment, fragmentCap).text;
    }
    const composed = videoPromptService.composeVideoPrompt({
      project: proj,
      userPrompt: b.prompt || '',
      autoStyle,
      fragment,
      maxChars: Number(cap.max_prompt_chars) || 0,
    });
    ok(res, {
      prompt_final: composed.prompt,
      prompt_chars: composed.chars,
      user_prompt: composed.user_prompt,
      auto_style: {
        enabled: autoStyle,
        style_key: proj.style_key || '',
        style_name: (() => { try { return styleService.resolveStyle(proj).style.name || ''; } catch (_) { return ''; } })(),
        fragment: composed.auto_style_fragment,
        applied: composed.auto_style_applied,
      },
      clipped: composed.clipped,
      removed_image_style: composed.removed,
      max_chars: Number(cap.max_prompt_chars) || 0,
    });
  });

  router.post('/video/routed-generate', asyncRoute(async (req, res) => {
    const b = req.body || {};
    const projectId = pid(req);
    const modelName = String(b.model_id || b.model || '').replace(/^[A-Za-z0-9_-]+:/, '');
    const billedDuration = Number(b.duration) || Number(remoteConfig.getLogic('video.clip_seconds', 5)) || 5;
    const costCredits = videoCostCredits(modelName, billedDuration, b.resolution);
    const balanceBefore = S.creditBalance();
    if (costCredits > 0 && balanceBefore < costCredits) {
      return fail(res, `积分不足：本次需要 ${costCredits} 积分，当前剩余 ${balanceBefore} 积分`, 402);
    }
    const job = S.createJob({ project_id: projectId, kind: 'video', status: 'pending', request: b });
    try {
      // 画布提交的参考图常是 asset://<画布资产 id>，该 id 不一定存在于资产库（节点/变体 id）；
      // 前端同时在 mention_bindings 里带了图床公网地址，这里优先用它补齐，
      // 避免整单被判「参考素材解析失败」而一直卡在提交阶段。
      const mentionUrls = new Map();
      for (const m of (Array.isArray(b.mention_bindings) ? b.mention_bindings : [])) {
        const u = String((m && (m.url || m.provider_file_id)) || '').trim();
        if (!u) continue;
        for (const key of [m && m.asset_id, m && m.reference_id]) {
          if (key) mentionUrls.set(String(key), u);
        }
      }
      const resolveMediaRef = (raw) => {
        const s = String(raw || '').trim();
        if (!s) return '';
        if (s.startsWith('asset://')) {
          const hit = mentionUrls.get(s.slice('asset://'.length).trim());
          if (hit) return /^(https?:|data:)/i.test(hit) ? hit : absoluteMediaUrl(req, hit);
        }
        return absoluteMediaUrl(req, s);
      };
      const startFrame = resolveMediaRef(b.start_frame_file_id || b.start_frame || b.first_frame_url || b.image_url);
      const endFrame = resolveMediaRef(b.end_frame_file_id || b.end_frame || b.last_frame_url);
      const requestedImageRefs = Array.isArray(b.reference_images || b.reference_image_urls)
        ? (b.reference_images || b.reference_image_urls) : [];
      // 参考图别名 → 素材名，用于把问题定位到具体 @文件N。
      const refAliasNames = (() => {
        const map = new Map();
        const text = String(b.prompt || '');
        for (const re of [/@?文件\s*(\d+)\s*是[^（(]{0,12}[（(]([^）)]{1,40})[）)]/g,
          /\[参考图\s*(\d+)\]\s*是[^（(]{0,12}[（(]([^）)]{1,40})[）)]/g]) {
          let m;
          while ((m = re.exec(text))) {
            const n = Number(m[1]);
            if (!map.has(n)) map.set(n, m[2]);
          }
        }
        return map;
      })();
      const capabilityEntry = videoCapabilityService.resolve(db, modelName);
      const capConstraints = (capabilityEntry && capabilityEntry.constraints) || {};
      // 参考图真实解码预检 + 「模型读取版」转码（原图不动）；不合格直接拦截并指明 @文件N。
      const preparedRefs = await referenceMediaService.prepareImages(
        requestedImageRefs.map((raw, i) => ({
          raw: resolveMediaRef(raw), alias: `文件${i + 1}`, name: refAliasNames.get(i + 1) || '',
        })),
        {
          limits: capConstraints.image_limits || {},
          uploadDir,
          staticRoots: [imageStoragePaths().storageLocalPath, uploadDir].filter(Boolean),
        },
      );
      if (!preparedRefs.ok) {
        const first = preparedRefs.issues[0];
        const label = first.name ? `${first.alias}（${first.name}）` : first.alias;
        const message = `参考素材 ${label} 不可用：${first.reason}。请${first.fix || '重新生成或替换该素材'}。`;
        try {
          S.updateJob(job.id, {
            status: 'failed', error: message,
            response: { code: 'reference_media_invalid', ref_check: preparedRefs.records },
          });
        } catch (_) {}
        return fail(res, message, 400, {
          code: 'reference_media_invalid',
          ref_issues: preparedRefs.issues,
          errors: preparedRefs.issues.map((it) => ({
            code: 'reference_media_invalid', field: 'image',
            message: `参考素材 ${it.name ? `${it.alias}（${it.name}）` : it.alias} 不可用：${it.reason}`,
            fix: it.fix,
          })),
        });
      }
      const referenceImages = preparedRefs.refs.map((r) => absoluteMediaUrl(req, r.url)).filter(Boolean);
      // 请求里带了参考图但一张都没解析出来，说明引用的资产图不可用。
      // 直接明确报错，避免静默生成“无参考”的视频或任务一直无响应。
      if (requestedImageRefs.length && !referenceImages.length) {
        throw new Error('参考素材解析失败：镜头引用的资产图未能读取，请刷新画布后重新导入分镜再生成');
      }
      const referenceVideos = mediaList(req, b.ref_videos || b.reference_video_urls);
      const referenceAudios = mediaList(req, b.audio_urls || b.reference_audio_urls);
      const projectRatio = (S.getProjectSettings(projectId) || {}).aspect_ratio || '';
      // 视频提示词：独立拼装（2026-12-18 R8）。
      // 用户原文 → 剔除历史注入的图片风格 → 追加一次视频风格片段（video_style_fragment）；
      // 超长按「用户原文 > 参考素材说明 > 风格片段」优先级裁剪，不截半句。
      const projectRow = (() => { try { return S.getProject(projectId); } catch (_) { return null; } })();
      const proj = projectRow ? { ...projectRow, ...(projectRow.creative || {}) } : {};
      const creativeState = (projectRow && projectRow.creative_state) || {};
      const autoStyle = !(creativeState.video_auto_style === false || creativeState.video_auto_style === 0
        || creativeState.video_auto_style === '0' || creativeState.video_auto_style === 'off');
      let styleFragment = autoStyle ? videoPromptService.videoStylePrompt(proj) : '';
      const fragmentCap = Number(capConstraints.style_fragment_max_chars) || 300;
      if (styleFragment && styleFragment.length > fragmentCap) {
        styleFragment = videoPromptService.cutAtSentence(styleFragment, fragmentCap).text;
      }
      const composedPrompt = videoPromptService.composeVideoPrompt({
        project: proj,
        userPrompt: b.prompt || '',
        autoStyle,
        fragment: styleFragment,
        maxChars: Number(capConstraints.max_prompt_chars) || 0,
      });
      const cleanPrompt = composedPrompt.prompt;
      const promptInspection = {
        issues: (composedPrompt.clipped || []).map((c) => (c.part === 'style_fragment'
          ? `提示词超出模型上限，已省略自动附加的 ${c.chars} 字视频风格片段`
          : `提示词超出模型上限，已按句裁掉 ${c.chars} 字（用户原文优先保留）`)),
        cleaned: cleanPrompt,
        changed: false,
      };
      const promptMeta = {
        chars: composedPrompt.chars,
        auto_style: autoStyle,
        style_key: proj.style_key || '',
        style_name: (() => { try { return styleService.resolveStyle(proj).style.name || ''; } catch (_) { return ''; } })(),
        auto_style_fragment: composedPrompt.auto_style_fragment,
        auto_style_applied: composedPrompt.auto_style_applied,
        clipped: composedPrompt.clipped,
        removed_image_style: composedPrompt.removed,
      };
      // 分辨率必须落在该模型实际支持的档位，否则上游直接 400：
      // 飞拓「满血 480-720p」只收 480p/720p，pipi happywan 只收 1080p。
      // 这里按通道 settings.resolutions 归一化，就近取档，避免用户选了 1080p 就整单失败。
      const pickResolutionForModel = (model, want) => {
        try {
          const w = String(want || '').toLowerCase();
          if (!w) return undefined;
          const configs = require('../services/aiConfigService').listConfigs(db, 'video').filter((c) => c.is_active);
          const hit = configs.find((c) => Array.isArray(c.model) && c.model.includes(model)) || configs.find((c) => c.default_model === model);
          if (!hit) return want;
          const rawSettings = hit.settings;
          const settings = typeof rawSettings === 'string' ? JSON.parse(rawSettings || '{}') : (rawSettings || {});
          const allowed = Array.isArray(settings.resolutions) ? settings.resolutions.map((x) => String(x).toLowerCase()) : [];
          if (!allowed.length || allowed.includes(w)) return want;
          const order = ['480p', '608p', '720p', '768p', '1080p', '1088p'];
          const wi = order.indexOf(w);
          return allowed.slice().sort((a, b2) => Math.abs(order.indexOf(a) - wi) - Math.abs(order.indexOf(b2) - wi))[0] || allowed[0];
        } catch (_) { return want; }
      };
      // 提交前本地预检：能力未登记 / 参考素材超限 / 参数不在档位 / 提示词超长一律不提交，
      // 避免白占额度和排队（失败不扣费的既有规则不变）。
      const requestedRefs = [
        ...referenceImages.map(() => ({ kind: 'image' })),
        ...referenceVideos.map(() => ({ kind: 'video' })),
        ...referenceAudios.map(() => ({ kind: 'audio' })),
      ];
      // 只对有登记记录的模型做门禁：未登记的历史模型（如 metaso 内置型号）保持原有提交路径，
      // 避免把存量生成能力误伤成「能力未登记不可提交」。
      const gate = capabilityEntry
        ? videoCapabilityService.preflight(db, {
          model: modelName,
          prompt: cleanPrompt,
          ratio: b.ratio || projectRatio,
          duration: billedDuration,
          resolution: b.resolution,
          refs: requestedRefs,
          mode: String(b.mode || b.generate_type || 'multi_reference'),
        })
        : { ok: true, errors: [], notices: [], corrected: { ratio: b.ratio || projectRatio, duration: billedDuration, resolution: b.resolution } };
      // dry_run：只做能力预检与提示词清洗，不提交、不扣费（供前端「提交前预检」与自动化校验使用）。
      if (b.dry_run === true || b.dry_run === 1 || b.dry_run === '1') {
        try { S.updateJob(job.id, { status: 'done', response: { dry_run: true, applied: gate.corrected, notices: gate.notices, prompt_notices: promptInspection.issues } }); } catch (_) {}
        return ok(res, {
          dry_run: true, ok: gate.ok,
          errors: gate.errors, notices: gate.notices,
          applied: gate.corrected,
          prompt_notices: promptInspection.issues,
          prompt_preview: cleanPrompt.slice(0, 1200),
          prompt_final: cleanPrompt,
          prompt_chars: composedPrompt.chars,
          prompt_meta: promptMeta,
          ref_check: preparedRefs.records,
          capability: { model: gate.capability?.model, status: gate.capability?.capability_status },
        });
      }
      if (!gate.ok) {
        const message = gate.errors.map((item) => item.message).join('；');
        try { S.updateJob(job.id, { status: 'failed', error: message }); } catch (_) {}
        return fail(res, message, 400, { code: gate.errors[0] && gate.errors[0].code, errors: gate.errors });
      }
      const g = videoService.createGeneration(db, log, {
        prompt: cleanPrompt,
        model: modelName || undefined,
        duration: gate.corrected.duration || billedDuration,
        aspect_ratio: gate.corrected.ratio || projectRatio || remoteConfig.getLogic('image.aspect_ratio', '16:9'),
        resolution: pickResolutionForModel(modelName, gate.corrected.resolution),
        image_url: startFrame || undefined,
        first_frame_url: startFrame || undefined,
        last_frame_url: endFrame || undefined,
        reference_image_urls: referenceImages,
        reference_video_urls: referenceVideos,
        reference_audio_urls: referenceAudios,
      });
      S.updateJob(job.id, { status: 'done', response: { local_job_id: g?.id || job.id, task: g, prompt_meta: promptMeta, ref_check: preparedRefs.records } });
      let remainingCredits = S.creditBalance();
      if (costCredits > 0) {
        const localId = g?.id || job.id;
        remainingCredits = S.chargeCredits(costCredits, {
          type: 'video_generation',
          reference: localId,
          note: `视频生成 ${Math.round(billedDuration)}s · ${modelName || 'MiniMax-H3'}`,
        });
        S.setGenerationBilling(localId, costCredits, S.session().account_id);
      }
      ok(res, { prompt_id: job.id, task_id: job.id, local_job_id: g?.id || job.id,
        status: 'submitted', reserved_credits: costCredits, charged_credits: costCredits,
        remaining_credits: remainingCredits, progress: 0,
        applied: gate.corrected, notices: gate.notices, prompt_notices: promptInspection.issues });
    } catch (e) {
      // 提交阶段失败必须把任务落成 failed，否则前端批量状态只能读到 pending，卡片会一直停在 30%
      try { S.updateJob(job.id, { status: 'failed', error: e.message || '视频提交失败' }); } catch (_) {}
      fail(res, e.message || '视频提交失败', 500);
    }
  }));
  router.post('/video/batch-status', (req, res) => {
    const ids = Array.isArray(req.body?.job_ids) ? req.body.job_ids : [];
    const tasks = {};
    ids.forEach((id) => {
      const j = S.getJob(id);
      // 前端批量查询时可能直接传本地视频任务 id（localJobId），不一定是 na_jobs 的 id。
      let localId = j?.response?.local_job_id;
      if (!j && /^\d+$/.test(String(id))) localId = id;
      let live = null;
      if (localId != null) { try { live = videoService.getById(db, localId); } catch (_) {} }
      if (live) {
        const status = String(live.status || 'processing');
        if (status === 'failed') { try { S.settleVideoBilling(localId, { refund: true }); } catch (_) {} }
        const url = live.video_url || (live.local_path ? '/static/' + String(live.local_path).replace(/^[/\\]+/, '') : '');
        const failure = live.error_msg ? videoCapabilityService.classifyFailure(live.error_msg) : null;
        tasks[id] = {
          status,
          local_job_id: localId,
          url: url || null,
          video_url: url || undefined,
          progress: status === 'completed' || status === 'failed' ? 100 : 60,
          error_message: live.error_msg || undefined,
          error: live.error_msg ? { message: live.error_msg } : undefined,
          error_code: failure ? failure.error_code : undefined,
          request_id: failure ? failure.request_id : undefined,
          failure_kind: failure ? failure.kind : undefined,
          retryable: failure ? failure.retryable : undefined,
          user_message: failure ? failure.user_message : undefined,
          suggestions: failure ? failure.suggestions : undefined,
        };
        return;
      }
      if (j) {
        const st = String(j.status || 'pending');
        const createdAt = Date.parse(j.created_at);
        // 没有上游任务号且超过 10 分钟仍是 pending：视为提交失败，避免前端永久停在 30%
        const stalePending = st === 'pending' && !j.response?.local_job_id && Number.isFinite(createdAt) && Date.now() - createdAt > 10 * 60 * 1000;
        const bad = ['failed', 'error', 'cancelled'].includes(st) || stalePending;
        const msg = j.error || (stalePending ? '视频提交超时，未取得上游任务号，请重新生成' : '视频提交失败，请重试');
        tasks[id] = {
          status: bad ? 'failed' : st,
          url: j.response?.url || null,
          progress: st === 'done' ? 100 : (bad ? 0 : 30),
          ...(bad ? { error_message: msg, error: { message: msg } } : {}),
        };
      }
    });
    ok(res, { tasks, remaining_credits: S.creditBalance() });
  });
  router.get('/video/tasks/:id', (req, res) => {
    const j = S.getJob(req.params.id);
    if (!j) return res.json({ task: null, billing: {} });
    const localId = j.response?.local_job_id;
    let live = null;
    if (localId != null) {
      try { live = videoService.getById(db, localId); } catch (_) {}
    }
    if (!live) {
      return res.json({ task: { status: j.status, url: j.response?.url || null, progress: j.status === 'done' ? 100 : 30 }, billing: {} });
    }
    let status = String(live.status || 'processing');
    // 提交时 na_jobs 里存的是快照，真实状态在 video_generations 表。
    // 无服务器环境下后台轮询可能被冻结，这里用前端轮询来续跑，避免任务永远停在 processing。
    if (status === 'processing') {
      let raw = null;
      try {
        raw = db.prepare('SELECT provider_task_id, created_at FROM video_generations WHERE id = ?').get(Number(localId));
      } catch (_) {}
      if (raw && raw.provider_task_id && String(raw.provider_task_id).trim()) {
        try { videoService.resumePollForVideoGeneration(db, log, localId); } catch (_) {}
      } else {
        const createdAt = new Date(raw?.created_at || live.created_at || 0).getTime();
        const ageMs = Number.isFinite(createdAt) ? Date.now() - createdAt : 0;
        // 提交后迟迟拿不到厂商任务号，说明提交环节卡死，明确标记失败而不是无限等待。
        if (ageMs > 5 * 60 * 1000) {
          const msg = '视频生成服务无响应（提交后未拿到任务号），请重试';
          const nowIso = new Date().toISOString();
          try {
            db.prepare('UPDATE video_generations SET status = ?, error_msg = ?, updated_at = ? WHERE id = ?')
              .run('failed', msg, nowIso, Number(localId));
            live = { ...live, status: 'failed', error_msg: msg };
            status = 'failed';
          } catch (_) {}
        }
      }
    }
    const url = live.video_url || (live.local_path ? '/static/' + String(live.local_path).replace(/^[/\\]+/, '') : '');
    const progress = status === 'completed' || status === 'failed' ? 100 : 60;
    let billing = {};
    if (status === 'completed' || status === 'failed') {
      let settled = { refunded: 0, charged: 0 };
      try { settled = S.settleVideoBilling(localId, { refund: status === 'failed' }); } catch (_) {}
      billing = {
        charged_credits: settled.charged,
        reserved_credits: settled.charged,
        refunded_credits: settled.refunded,
        remaining_credits: S.creditBalance(),
      };
    }
    // 失败分类：审核未通过 / 积分不足 / 其它。只做识别与解释，不做任何绕过审核的改写。
    const failure = live.error_msg ? videoCapabilityService.classifyFailure(live.error_msg) : null;
    const promptText = String(live.prompt || '');
    const promptDigest = promptText
      ? require('crypto').createHash('sha256').update(promptText).digest('hex').slice(0, 12) : '';
    const refIds = (() => {
      try {
        const list = JSON.parse(live.reference_image_urls || '[]');
        return Array.isArray(list) ? list.map((u) => String(u).split('/').pop()).filter(Boolean) : [];
      } catch (_) { return []; }
    })();
    res.json({
      local_job_id: localId,
      task: {
        status,
        url: url || null,
        video_url: url || undefined,
        progress,
        error_message: live.error_msg || undefined,
        error: live.error_msg ? { message: live.error_msg } : undefined,
        error_code: failure ? failure.error_code : undefined,
        request_id: failure ? failure.request_id : undefined,
        failure_kind: failure ? failure.kind : undefined,
        retryable: failure ? failure.retryable : undefined,
        user_message: failure ? failure.user_message : undefined,
        suggestions: failure ? failure.suggestions : undefined,
        prompt_digest: promptDigest || undefined,
        reference_ids: refIds,
        model: live.model || undefined,
        provider: live.provider || undefined,
      },
      billing,
    });
  });
  router.post('/video/regenerate', (req, res) => ok(res, { task_id: S.uid('job_'), status: 'submitted', reserved_credits: 0 }));
  router.post('/video/postprocess', (req, res) => ok(res, { url: req.body?.url || '', label: '截帧', reference: { id: S.uid('ref_') } }));
  router.get('/video/play/:id', (req, res) => {
    const j = S.getJob(req.params.id);
    if (j?.response?.url) return res.redirect(j.response.url);
    fail(res, '视频尚未生成', 404);
  });
  router.get('/video/download/:id', (req, res) => {
    const key = String(req.params.id || '');
    const j = S.getJob(key);
    let url = j?.response?.url || '';
    let localId = j?.response?.local_job_id;
    if (!localId && /^\d+$/.test(key)) localId = key;
    if (!url && localId != null) {
      try { const live = videoService.getById(db, localId); url = live?.video_url || ''; } catch (_) {}
    }
    if (!url) return fail(res, '视频尚未生成', 404);
    const rawName = String(req.query.filename || `video-${localId || key}.mp4`).replace(/[\\/:*?"<>|\r\n]+/g, '_');
    const asciiName = (rawName.replace(/[^\w.\-]+/g, '_') || `video-${localId || key}.mp4`);
    // 远程成片走服务端代理并强制附件下载，避免浏览器直接播放、无法另存。
    let lib;
    try { lib = new URL(url).protocol === 'http:' ? require('http') : require('https'); } catch (_) { return res.redirect(url); }
    const upstreamReq = lib.get(url, (upstream) => {
      if (upstream.statusCode && upstream.statusCode >= 400) {
        upstream.resume();
        return fail(res, '视频下载失败', 502);
      }
      res.setHeader('Content-Type', upstream.headers['content-type'] || 'video/mp4');
      if (upstream.headers['content-length']) res.setHeader('Content-Length', upstream.headers['content-length']);
      res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(rawName)}`);
      upstream.pipe(res);
    });
    upstreamReq.setTimeout(120000, () => { upstreamReq.destroy(); if (!res.headersSent) fail(res, '视频下载超时', 504); });
    upstreamReq.on('error', () => { if (!res.headersSent) fail(res, '视频下载失败', 502); });
  });
  router.get('/queue/status', (req, res) => res.json({ policy: { paused: false, submit_concurrency: 3, retry_after_seconds: 0, global_active_limit: 6 }, active: { total: 0 } }));

  // ---------- Jobs ----------
  router.get('/jobs', (req, res) => {
    // 前端传的是完整 kind（creation:asset_table / novel:chapter），
    // 不能再截断成最后一段，否则历史任务永远查不到。
    const kind = req.query.kind ? String(req.query.kind) : null;
    const result = S.listJobs(pid(req), kind, Number(req.query.limit) || 200, Number(req.query.offset) || 0);
    // 视频任务的提交快照永远停在 processing；这里按 local_job_id 回填真实状态/成片地址，
    // 否则刷新画布后已生成的视频会全部消失。
    if (kind === 'video' && result && Array.isArray(result.jobs)) {
      result.jobs = result.jobs.map((job) => {
        // 画布上删掉的节点/卡片只会软删任务快照；这条记录不能再被下面按视频表
        // 回填成“已完成”，否则刷新画布时删除过的视频又会被恢复出来。
        if (String(job.status || '') === 'deleted') return job;
        const localId = job?.response?.local_job_id;
        if (localId == null) return job;
        let live = null;
        try { live = videoService.getById(db, localId); } catch (_) {}
        if (!live) return job;
        const status = String(live.status || job.status || '');
        const url = live.video_url || '';
        const task = (job.response && typeof job.response.task === 'object' && job.response.task) || {};
        return {
          ...job,
          status: status || job.status,
          result_url: url || job.result_url,
          error: live.error_msg || job.error,
          response: {
            ...(job.response || {}),
            local_job_id: localId,
            url: url || job.response?.url,
            task: {
              ...task,
              status: status || task.status,
              video_url: url || task.video_url,
              url: url || task.url,
              error_message: live.error_msg || task.error_message,
            },
          },
        };
      });
    }
    res.json(result);
  });
  // 画布元数据同步时前端可能传 na_jobs 的 id，也可能传本地 video_generations 的 id（localJobId）。
  // 后者需要按 response.local_job_id 反查所属的 na_job，否则会误报 404、刷新后元数据丢失。
  function resolveCanvasJob(id) {
    const key = String(id || '').trim();
    if (!key) return null;
    const direct = S.getJob(key);
    if (direct) return direct;
    const pick = (rows) => {
      for (const row of rows) {
        let parsed = {};
        try { parsed = JSON.parse(row.response || '{}'); } catch (_) { parsed = {}; }
        if (parsed && String(parsed.local_job_id ?? '') === key) return S.getJob(row.id);
      }
      return null;
    };
    try {
      const found = pick(db.prepare("SELECT id, response FROM na_jobs WHERE response LIKE ? ORDER BY created_at DESC").all(`%"local_job_id":${key}%`))
        || pick(db.prepare("SELECT id, response FROM na_jobs WHERE response LIKE ? ORDER BY created_at DESC").all(`%"local_job_id":"${key}"%`));
      if (found) return found;
    } catch (_) {}
    return null;
  }
  router.get('/jobs/:id', (req, res) => res.json(S.getJob(req.params.id) || {}));
  router.patch('/jobs/:id/canvas-metadata', (req, res) => {
    const j = resolveCanvasJob(req.params.id);
    if (!j) return fail(res, '任务不存在', 404);
    let meta = req.body;
    if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { meta = {}; } }
    const updated = S.updateJob(j.id, { request: { ...j.request, ...meta } });
    ok(res, { job: updated });
  });
  router.get('/jobs/:id/canvas-metadata', (req, res) => {
    const job = resolveCanvasJob(req.params.id);
    if (!job) return ok(res, { job: {} });
    ok(res, { job });
  });
  // 画布删除任务必须真正落库：只删前端内存里的任务，刷新后 /api/jobs 会把它重新拉回画布。
  router.delete('/jobs/:id', (req, res) => {
    const job = resolveCanvasJob(req.params.id);
    let localId = job?.response?.local_job_id ?? null;
    if (localId == null && /^\d+$/.test(String(req.params.id || ''))) localId = Number(req.params.id);
    // 从画布上删除节点/卡片时只需要让历史任务不再回到画布，视频本体与素材库保留，
    // keep_video=1 走“只软删任务快照”，避免误删已经生成好的成片。
    const keepVideo = ['1', 'true', 'yes'].includes(String(req.query.keep_video || '').toLowerCase());
    let videoDeleted = false;
    if (localId != null && !keepVideo) {
      try { videoDeleted = videoService.deleteById(db, log, localId); } catch (_) {}
    }
    // na_jobs 快照行软删：status=deleted 不在画布恢复白名单里，任务历史仍可追溯。
    if (job?.id) try {
      db.prepare("UPDATE na_jobs SET status='deleted', updated_at=? WHERE id=?").run(new Date().toISOString(), job.id);
    } catch (_) {}
    ok(res, { deleted: Boolean(job), video_deleted: videoDeleted });
  });

  // ---------- 本集资产关联（分镜页固定人物/场景/道具） ----------
  const episodeBindingsKey = (projectId) => `episode_asset_bindings_${projectId}`;
  const episodeAssetKey = (name, type) => `${type}|${String(name || '').normalize('NFKC').trim().toLowerCase()}`;
  router.get('/storyboard/episode-asset-bindings', (req, res) => {
    const bindings = S.getConfig(episodeBindingsKey(pid(req)), {}) || {};
    ok(res, { bindings });
  });
  router.patch('/storyboard/episode-asset-bindings', (req, res) => {
    const projectId = pid(req);
    const body = req.body || {};
    const episode = String(body.episode ?? '');
    const name = String(body.name || '');
    const type = String(body.type || '');
    if (!episode || !name || !type) return fail(res, '缺少集数、名称或类型', 400);
    const all = S.getConfig(episodeBindingsKey(projectId), {}) || {};
    const current = { ...(all[episode] || {}) };
    const key = episodeAssetKey(name, type);
    const assetId = String(body.asset_id || '');
    if (assetId) current[key] = { asset_id: assetId, name, type };
    else delete current[key];
    const next = { ...all, [episode]: current };
    S.setConfig(episodeBindingsKey(projectId), next);
    ok(res, { bindings: next });
  });

  // ---------- 参考素材 ----------
  /**
   * 站位声明了要用的角色/场景/道具，但历史上「转分镜」只写站位字段、没把这些资产登记成参考素材，
   * 于是站位图弹窗里参考素材恒为「无」。这里按站位声明补齐登记（只补已经有图的资产）。
   */
  function ensureStationAssetReferences(projectId) {
    if (!projectId) return 0;
    try {
      const proj = db.prepare('SELECT account_id FROM na_projects WHERE id=?').get(projectId);
      const accId = proj && proj.account_id;
      if (!accId) return 0;
      const rows = db.prepare('SELECT id, type, data FROM na_extracted_assets_v2 WHERE project_id=?').all(projectId);
      const byName = new Map();
      const byClean = new Map();
      const clean = s => String(s || '').replace(/(?:内|外|日|夜|晨|昏|上午|下午|傍晚|清晨|白天|凌晨|雨|晴|雪|\s)/g, '');
      for (const r of rows) {
        if (r.type === '人物站位') continue;
        let d = {};
        try { d = JSON.parse(r.data || '{}'); } catch (_) {}
        if (!d.image_url || !String(d.name || '').trim()) continue;
        const item = { id: r.id, name: d.name, url: d.image_url };
        byName.set(String(d.name).trim(), item);
        if (!byClean.has(clean(d.name))) byClean.set(clean(d.name), item);
      }
      const need = new Set();
      for (const r of rows) {
        if (r.type !== '人物站位') continue;
        let d = {};
        try { d = JSON.parse(r.data || '{}'); } catch (_) {}
        for (const n of (Array.isArray(d.ref_characters) ? d.ref_characters : [])) need.add(String(n || '').trim());
        for (const n of (Array.isArray(d.ref_props) ? d.ref_props : [])) need.add(String(n || '').trim());
        if (d.ref_scene_name) need.add(String(d.ref_scene_name).trim());
        for (const n of (Array.isArray(d.ref_scene_names) ? d.ref_scene_names : [])) need.add(String(n || '').trim());
      }
      const findRef = db.prepare('SELECT id FROM na_references WHERE project_id=? AND asset_id=?');
      const insertRef = db.prepare('INSERT INTO na_references(id,project_id,account_id,name,media_type,asset_id,url,description,data,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
      let added = 0;
      for (const n of need) {
        if (!n) continue;
        const a = byName.get(n) || byClean.get(clean(n));
        if (!a) continue;
        if (findRef.get(projectId, a.id)) continue;
        const refId = 'ref_' + require('crypto').randomBytes(10).toString('hex');
        const data = { id: refId, name: a.name, media_type: 'image', asset_id: a.id, url: a.url, image_url: a.url, project_id: projectId };
        insertRef.run(refId, projectId, accId, a.name, 'image', a.id, a.url, '', JSON.stringify(data), new Date().toISOString());
        added += 1;
      }
      return added;
    } catch (e) {
      try { log.warn('ensureStationAssetReferences failed', e.message); } catch (_) {}
      return 0;
    }
  }

  /**
   * 资产换图（重新生成 / 手动上传 / 换素材）后，把画布与分镜里引用它的参考图同步成最新图。
   * na_references.url 是建参考时的快照，不刷新就会出现「资产页是新图、画布里还是旧图」。
   */
  function syncAssetReferenceImages(projectId) {
    if (!projectId) return 0;
    try { ensureStationAssetReferences(projectId); } catch (_) {}
    try {
      const rows = db.prepare("SELECT id, asset_id, url, data FROM na_references WHERE project_id=? AND asset_id IS NOT NULL AND asset_id<>''").all(projectId);
      if (!rows.length) return 0;
      const getAsset = db.prepare('SELECT data FROM na_extracted_assets_v2 WHERE id=?');
      const updateRef = db.prepare('UPDATE na_references SET url=?, data=? WHERE id=?');
      for (const r of rows) {
        const hit = getAsset.get(r.asset_id);
        if (!hit) continue;
        let img = '';
        try { img = String(JSON.parse(hit.data || '{}').image_url || '').trim(); } catch (_) {}
        if (!img || img === String(r.url || '').trim()) continue;
        let d = {};
        try { d = JSON.parse(r.data || '{}'); } catch (_) {}
        d.url = img;
        d.image_url = img;
        updateRef.run(img, JSON.stringify(d), r.id);
        n++;
      }
    } catch (e) {
      try { log.warn('syncAssetReferenceImages failed', e.message); } catch (_) {}
    }
    return n;
  }
  router.get('/references', (req, res) => {
    try { syncAssetReferenceImages(pid(req)); } catch (_) {}
    res.json(S.listReferences(pid(req)));
  });
  router.post('/references', (req, res) => ok(res, { reference: S.addReference(pid(req), req.body || {}) }));
  router.get('/references/:id', (req, res) => res.json(S.getReference(req.params.id) || {}));
  router.get('/references/:id/usage', (req, res) => res.json({ usages: [], usage_count: 0 }));
  router.delete('/references/:id', (req, res) => res.json(S.removeReference(req.params.id)));
  router.get('/account-library/assets', (req, res) => res.json(S.listAssets(null, 500)));
  router.post('/account-library/add-from-project', (req, res) => ok(res));
  router.get('/public-library/assets', (req, res) => res.json({ categories: [], assets: [] }));
  router.get('/reference-packs', (req, res) => res.json({ packs: [] }));
  router.get('/voice-library', (req, res) => res.json([]));
  router.get('/voices', (req, res) => res.json([]));

  // ---------- 提示词配置 / LLM ----------
  router.get('/project-prompt-config', (req, res) => res.json(S.getPromptConfig(pid(req))));
  router.post('/project-prompt-config', (req, res) => { S.setPromptConfig(pid(req), req.body || {}); ok(res); });
  router.get('/asset-prompt-config', (req, res) => res.json(S.getConfig('asset_prompt_config', {})));
  router.post('/asset-prompt-config', (req, res) => { S.setConfig('asset_prompt_config', req.body || {}); ok(res); });
  router.post('/llm/generate', asyncRoute(async (req, res) => {
    const b = req.body || {};
    const out = await aiClient.generateText(db, log, 'canvas_llm', b.prompt || '', b.system || '', {
      max_tokens: b.max_tokens || 2048, temperature: b.temperature || 0.3,
    });
    res.json({ output: String(out || '') });
  }));
  router.post('/skills/run', asyncRoute(async (req, res) => {
    const b = req.body || {};
    const out = await aiClient.generateText(db, log, 'skill_run', b.input || '', b.system || '', { max_tokens: b.max_tokens || 2048, temperature: b.temperature || 0.3 });
    res.json({ output: String(out || '') });
  }));
  router.get('/skills/community', (req, res) => {
    try {
      const rows = db.prepare('SELECT dir, name, uploader_name, activation_count FROM community_skills ORDER BY activation_count DESC LIMIT ?').all(Number(req.query.page_size) || 500);
      res.json({ skills: rows.map((r) => ({ plugin_id: r.dir, name: r.name, uploader_name: r.uploader_name })) });
    } catch { res.json({ skills: [] }); }
  });

  // ---------- 分镜（自有 SQLite 持久化）----------
  // LLM 生成的是扁平镜头数组（description/dialogue/duration），而分镜页编辑器
  // 消费的是「场景块 + shots」结构。这里统一归一化，避免页面读取到空文本。
  function inferShotType(text) {
    const m = String(text || '').match(/^\s*(大特写|极近特写|特写|中近景|低角度近景|主观近景|快速中景|中远景|中景|广角俯拍|俯拍|仰拍|全景|远景|黑场|硬切|切至)/);
    return m ? m[1] : '';
  }
  const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
  const roundHalf = (n) => Math.round((Number(n) || 0) * 2) / 2;
  // 时长口径（2026-12-22 修订）：不再一刀切「单镜 1~3 秒」。
  // - 没有台词/旁白/声音行的镜头：仍按动作与景别 1~3 秒；
  // - 有声音的镜头：镜长必须 ≥ 朗读时长（语速按语言 + 情绪系数 + 标点停顿算），上限 15 秒；
  //   超过单镜承载上限（默认 7 秒）的连续旁白/长台词，交给 shotTiming.retimeShot 按语义拆镜。
  // 这样「37 个英文单词的旁白塞进 3 秒」这类时长不可能再出现。
  // 内容字数/引号内台词（质检与自检仍在用）
  function countContentChars(s) {
    return String(s || '').replace(/[\s，。！？、；：""''（）【】《》〈〉…—·,.!?;:"'()\[\]{}<>~`@#$%^&*+=|\\/_-]/g, '').length;
  }
  function quotedDialogueText(value) {
    const s = String(value || '').trim();
    const quoted = [...s.matchAll(/["“”「」『』]([^"“”「」『』]+)["“”「」『』]/g)].map((m) => m[1]);
    if (quoted.length) return quoted.join('');
    const idx = Math.max(s.lastIndexOf('：'), s.lastIndexOf(':'));
    return idx >= 0 ? s.slice(idx + 1) : s;
  }
  function estimateShotSecondsByContent(action, dialogue, shot) {
    const probe = { ...(shot || {}), action: action || (shot && shot.action) || '', dialogue: dialogue != null ? dialogue : (shot && shot.dialogue) };
    return shotTiming.requiredShotSeconds(probe).seconds;
  }
  // 有声音按朗读时长、无声音按动作下限；越界值按内容重算，不做固定上限。
  function resolveShotDuration(stored, action, dialogue, shot) {
    const probe = { ...(shot || {}), action: action || (shot && shot.action) || '', dialogue: dialogue != null ? dialogue : (shot && shot.dialogue) };
    const need = shotTiming.requiredShotSeconds(probe).seconds;
    const n = Number(stored);
    if (need > 0 && need > (Number.isFinite(n) ? n : 0) + 0.51) return need;
    if (Number.isFinite(n) && n > 0) return Math.round(n * 2) / 2;
    return need;
  }
  // 模型常把多句台词塞进同一个镜头。这里强制一句台词一个镜头，保证逐条覆盖。
  function expandMergedDialogueShots(rows) {
    const expandShot = (shot) => {
      const lines = String(shot?.dialogue || '').split('\n').map((line) => line.trim()).filter(Boolean);
      if (lines.length <= 1) return [shot];
      const base = Number(shot?.duration) || 2;
      const seconds = Math.min(3, Math.max(1, roundHalf(base / lines.length)));
      return lines.map((line, idx) => ({ ...(shot || {}), dialogue: line, duration: seconds, _dialoguePart: idx + 1 }));
    };
    const output = [];
    (Array.isArray(rows) ? rows : []).forEach((row) => {
      if (Array.isArray(row?.shots)) output.push({ ...row, shots: row.shots.flatMap(expandShot) });
      else expandShot(row).forEach((shot) => output.push(shot));
    });
    let num = 1;
    output.forEach((row) => {
      if (Array.isArray(row?.shots)) row.shots.forEach((shot) => { shot.shot_number = num++; });
      else { row.shot_number = num++; }
    });
    return output;
  }
  function storyboardDurationSelfCheck(scenes, scriptText) {
    const shots = [];
    (Array.isArray(scenes) ? scenes : []).forEach((block) => {
      (Array.isArray(block?.shots) ? block.shots : []).forEach((shot) => shots.push(shot));
    });
    const invalid = shots.filter((s) => {
      const d = Number(s?.duration);
      return !Number.isFinite(d) || d < 1 || d > 3 || Math.abs(d * 2 - Math.round(d * 2)) > 0.001;
    }).length;
    const shotTotal = roundHalf(shots.reduce((sum, s) => sum + (Number(s?.duration) || 0), 0));
    const blockTotal = roundHalf((Array.isArray(scenes) ? scenes : []).reduce((sum, b) => sum + (Number(b?.duration) || 0), 0));
    const overlongBlocks = (Array.isArray(scenes) ? scenes : []).filter((b) => Number(b?.duration) > 15).length;
    const script = String(scriptText || '');
    const actionLines = (script.match(/▲/g) || []).length;
    const dialogueLines = script.split('\n').filter((line) => /[：:]\s*["“”「」]/.test(line)).length;
    const coveredDialogueLines = shots.reduce((sum, s) => sum + String(s?.dialogue || '').split('\n').filter((line) => line.trim()).length, 0);
    const fixedCount = shots.filter((s) => /固定|static/i.test(String(s?.camera_movement || ''))).length;
    const soundMissing = shots.filter((s) => !String(s?.sound || '').trim() && !String(s?.sound_info || '').trim()).length;
    const repeatedShotType = shots.filter((s, i) => i > 0 && s.shot_type && s.shot_type === shots[i - 1].shot_type).length;
    const longDialogue = shots.filter((s) => countContentChars(quotedDialogueText(s?.dialogue)) > 12).length;
    return {
      shotCount: shots.length,
      allDurationsValid: invalid === 0,
      invalidDurationCount: invalid,
      shotTotal,
      blockTotal,
      totalMatchesShots: Math.abs(shotTotal - blockTotal) < 0.05,
      blocksWithinLimit: overlongBlocks === 0,
      fixedRatio: shots.length ? Math.round(fixedCount / shots.length * 100) : 0,
      soundMissingCount: soundMissing,
      repeatedShotTypeCount: repeatedShotType,
      longDialogueCount: longDialogue,
      coverage: {
        actionLines,
        dialogueLines,
        coveredDialogueLines,
        dialogueFullyCovered: coveredDialogueLines >= dialogueLines,
        actionFullyCovered: shots.length >= actionLines,
      },
    };
  }
  // 梦漫契约（applyCoefficients 第四步）：分镜块（视频生成单元）总时长最低 4s，
  // 且块内至少 2 个镜号。生成/编辑后强制整改，不达标块优先并入下一块（保留下一块
  // 元信息）；末块不足时从上一块尾部借镜头（借后上一块仍须 ≥4s）；借不动则两块合并。
  // 整改过程不丢任何镜头；极端情况下宁可块略超 15s 也不留违规块。
  function enforceStoryboardBlockFloor(scenes) {
    if (!Array.isArray(scenes) || scenes.length < 2) return scenes;
    const dur = (b) => round1((Array.isArray(b?.shots) ? b.shots.reduce((s, x) => s + (Number(x?.duration) || 0), 0) : 0)) || 1;
    const isDeficient = (b) => !Array.isArray(b?.shots) || b.shots.length < 2 || dur(b) < 4;
    const renumberAll = (list) => { let n = 0; list.forEach((b) => (b.shots || []).forEach((s) => { s.shot_number = ++n; })); };
    let changed = true;
    let guard = 0;
    while (changed && guard++ < scenes.length * 2) {
      changed = false;
      for (let i = 0; i < scenes.length; i++) {
        const cur = scenes[i];
        if (!isDeficient(cur)) continue;
        changed = true;
        if (i < scenes.length - 1) {
          const next = scenes[i + 1];
          if (dur(next) + dur(cur) <= 15) {
            // 整块并入下一块，镜号续编，下一块元信息（场景/站位）为主。
            next.shots = (next.shots || []).concat(cur.shots || []);
            next.duration = dur(next);
            scenes.splice(i, 1);
          } else {
            // 并入会超 15s：从下一块头部借镜头，直到本块 ≥4s（下一块留不住单镜时后续轮次再处理）。
            const need = 4 - dur(cur);
            let borrowed = 0;
            while (borrowed < need && (next.shots || []).length > 1) {
              const shot = next.shots.shift();
              cur.shots.unshift(shot);
              borrowed += Number(shot.duration) || 0;
            }
            cur.duration = dur(cur);
            next.duration = dur(next);
            if (dur(cur) < 4) { // 借不动：整块并入下一块（宁可略超 15s 也不留违规块）
              next.shots = (next.shots || []).concat(cur.shots || []);
              next.duration = dur(next);
              scenes.splice(i, 1);
            }
          }
        } else if (i > 0) {
          const prev = scenes[i - 1];
          if (dur(prev) + dur(cur) <= 15) {
            prev.shots = (prev.shots || []).concat(cur.shots || []);
            prev.duration = dur(prev);
            scenes.splice(i, 1);
          } else {
            // 末块不足：从上一块尾部借镜头，保证借后上一块仍 ≥4s。
            while (dur(cur) < 4 && (prev.shots || []).length > 1
              && dur(prev) - (Number(prev.shots[prev.shots.length - 1].duration) || 0) >= 4) {
              cur.shots.unshift(prev.shots.pop());
            }
            cur.duration = dur(cur);
            prev.duration = dur(prev);
            if (dur(cur) < 4) { // 借不动：两块合并
              prev.shots = (prev.shots || []).concat(cur.shots || []);
              prev.duration = dur(prev);
              scenes.splice(i, 1);
            }
          }
        }
        break; // 数组已变动，重新从头扫描
      }
    }
    renumberAll(scenes);
    return scenes;
  }
  // 声音行归一化：清洗模型输出的 voice_lines；旧数据没有该字段时，从 dialogue 的括号标记补齐。
  // 只在读取/落库归一化时生成，不回写历史数据、不改变已有 dialogue 原文。
  function normalizeShotVoiceLines(row) {
    const raw = row && (row.voice_lines || row.voiceLines || row.voice_line || row.voiceLine);
    // 内容校验：空内容、内容等于标签、只由标记/括号组成的条目一律不当作声音行（避免「标签即内容」）。
    const list = voiceLine.normalizeVoiceLines(raw)
      .filter((vl) => voiceLine.isValidVoiceContent(vl.text, { speaker: vl.speaker }).ok);
    if (list.length) return list;
    const out = [];
    const dialogue = String((row && row.dialogue) || '');
    for (const line of dialogue.split('\n')) {
      const cls = voiceLine.classifyScriptLine(line);
      if (cls && cls.kind === 'line' && cls.type && cls.type !== 'dialogue') {
        if (!voiceLine.isValidVoiceContent(cls.text || '', { speaker: cls.speaker }).ok) continue;
        out.push({
          type: cls.type,
          sub_type: cls.sub_type || '',
          speaker: cls.speaker || '',
          text: cls.text || '',
          source_marker: cls.marker || '',
          shot_number: row && row.shot_number != null ? row.shot_number : null,
          seconds: voiceLine.estimateSeconds(cls.text || ''),
        });
      }
    }
    return out;
  }
  // 覆盖度自检后的补分配：把漏掉的声音行按语义分配到已有镜头；仍无法归属的存为「未分配」，
  // 由前端提示用户处理，绝不静默丢弃（原文一字不改）。
  async function repairVoiceLines(scenes, missing, ep) {
    const unassigned = [];
    if (!Array.isArray(missing) || !missing.length) return { repaired: 0, unassigned };
    const brief = missing.slice(0, 40)
      .map((m, i) => `${i + 1}. [${m.type}${m.speaker ? '·' + m.speaker : ''}] ${m.text}`).join('\n');
    const shotList = [];
    (scenes || []).forEach((s) => (s.shots || []).forEach((sh) => {
      shotList.push(`镜号${sh.source_shot_number || sh.shot_number || ''}：${String(sh.action || '').slice(0, 50)}`);
    }));
    const prompt = `下面这些声音行（内心独白/旁白/画外音）在分镜结果里没有找到。请把每条分配给最合适的一个镜头，只输出 JSON 数组，元素形如 {"shot_number":镜号数字,"type":"inner_monologue|voice_over|off_screen|narration|unclear","speaker":"","text":"原文逐字","source_marker":"补分配"}。text 必须逐字照抄原文，禁止改写或翻译；确实无法归属时 shot_number 写 0。

【声音行】
${brief}

【镜头列表】
${shotList.join('\n')}`;
    try {
      const out = await aiClient.generateText(db, log, 'text', prompt, '只输出 JSON 数组，不要解释。', { max_tokens: 2000, temperature: 0.2 });
      const parseMeta = {};
      const parsed = safeJson.safeParseAIJSON(String(out || ''), [], log, parseMeta);
      const arr = Array.isArray(parsed) ? parsed : safeJson.extractFirstArray(parsed);
      let repaired = 0;
      for (const row of (Array.isArray(arr) ? arr : [])) {
        const num = Number(row?.shot_number);
        const text = String(row?.text || '').trim();
        if (!text) continue;
        let target = null;
        if (num) {
          for (const s of scenes) {
            for (const sh of (s.shots || [])) {
              if (Number(sh.source_shot_number || sh.shot_number) === num) { target = sh; break; }
            }
            if (target) break;
          }
        }
        if (!target) {
          if (!voiceLine.isValidVoiceContent(text, { speaker: String(row?.speaker || '') }).ok) continue;
          unassigned.push({ type: String(row?.type || 'unclear'), speaker: String(row?.speaker || ''), text, source_marker: '未分配' });
          continue;
        }
        target.voice_lines = (target.voice_lines || []).concat(voiceLine.normalizeVoiceLines([{
          type: row?.type, speaker: row?.speaker, text, source_marker: row?.source_marker || '补分配',
        }]));
        repaired += 1;
      }
      if (!repaired && !unassigned.length) {
        for (const m of missing) unassigned.push({ type: m.type, speaker: m.speaker, text: m.text, source_marker: m.source_marker || '未分配' });
      }
      return { repaired, unassigned };
    } catch (e) {
      log.warnw?.('声音行补分配失败，转未分配', { episode: ep, error: e.message });
      for (const m of missing) unassigned.push({ type: m.type, speaker: m.speaker, text: m.text, source_marker: m.source_marker || '未分配' });
      return { repaired: 0, unassigned };
    }
  }
  function normalizeStoryboardScenes(rows) {
    if (!Array.isArray(rows)) return [];
    const stamp = Date.now();
    const output = [];
    let pending = [];
    let pendingMeta = null;

    const directorFields = (row) => ({
      scene_location: String(row?.scene_location || row?.location || row?.scene_name || ''),
      time_of_day: String(row?.time_of_day || row?.time || ''),
      camera_angle: String(row?.camera_angle || row?.angle || ''),
      camera_movement: String(row?.camera_movement || row?.movement || ''),
      composition: String(row?.composition || ''),
      performance: String(row?.performance || row?.character_expression || ''),
      sound: String(row?.sound || row?.sound_info || ''),
      narration: String(row?.narration || ''),
      rhythm: String(row?.rhythm || row?.pacing || ''),
      // 导演规范字段（storyboard-director-1.0.0）：本镜作用、动作链、末态接续、光影、场次规划。
      // 缺字段时存空字符串，由自检提示补齐，不做静默丢弃。
      shot_purpose: String(row?.shot_purpose || row?.shotPurpose || ''),
      action_chain: String(row?.action_chain || row?.actionChain || ''),
      state_link: String(row?.state_link || row?.stateLink || ''),
      lighting: String(row?.lighting || row?.lighting_desc || ''),
      scene_brief: String(row?.scene_brief || row?.sceneBrief || ''),
    });
    const shotFromRow = (row, i) => {
      const action = String(row.description || row.action || row.prompt || '');
      const duration = resolveShotDuration(row.duration, action, row.dialogue, row);
      return {
        id: String(row.shot_id || `shot_${stamp}_${i}_0`),
        source_shot_number: row.shot_number || i + 1,
        shot_type: String(row.shot_type || inferShotType(action)),
        action,
        ...directorFields(row),
        // 声音行：内心独白/画外音/画外说话等与对白分列保存，任何类型都不得丢弃。
        // 旧数据没有该字段时从 dialogue 的括号标记里补齐（只在读取时生成，不写库）。
        voice_lines: normalizeShotVoiceLines(row),
        // 剧本对白的说话人/声线/情感，随台词一起透传到前端展示。
        speaker: String(row.speaker || ''),
        voice: String(row.voice || ''),
        emotion: String(row.emotion || ''),
        dialogue: String(row.dialogue || ''),
        duration,
        // 站位规划：每镜都带，分镜块按 station_num 聚合，站位图直接用这份走位
        station_num: (row.station_num != null && String(row.station_num).trim() !== '' && Number.isFinite(Number(row.station_num)))
          ? Number(row.station_num) : null,
        camera_position: String(row.camera_position || ''),
        axis: String(row.axis || ''),
        blocking: String(row.blocking || ''),
      };
    };
    const stationPlanOf = (meta, shots) => {
      const pick = (key) => {
        const own = String(meta?.[key] || '').trim();
        if (own) return own;
        const hit = (Array.isArray(shots) ? shots : []).find((s) => String(s?.[key] || '').trim());
        return String(hit?.[key] || '').trim();
      };
      return {
        camera_position: pick('camera_position'),
        axis: pick('axis'),
        blocking: pick('blocking'),
      };
    };
    const blockFromShots = (shots, meta, index) => ({
      id: String(meta?.id || `sb_${stamp}_${index}`),
      scene_name: String(meta?.scene_name || ''),
      // 场次整体规划：模型只在每场第一个镜头输出一次，这里上提到分镜块，供剧本对照与后续整改使用。
      scene_brief: String(meta?.scene_brief || (Array.isArray(shots)
        ? ((shots.find((s) => s && String(s.scene_brief || '').trim()) || {}).scene_brief || '') : '') || ''),
      characters: Array.isArray(meta?.characters) ? meta.characters : [],
      props: Array.isArray(meta?.props) ? meta.props : [],
      station_num: meta?.station_num ?? null,
      station_plan: stationPlanOf(meta, shots),
      duration: round1(shots.reduce((sum, shot) => sum + (Number(shot?.duration) || 0), 0)) || 1,
      prompt: String(meta?.prompt || ''),
      shots,
      source_heading: String(meta?.source_heading || ''),
      source_prompt: String(meta?.source_prompt || ''),
    });
    const metaFromRow = (row) => ({
      id: row.id,
      scene_name: row.scene_name,
      scene_brief: row.scene_brief,
      characters: row.characters,
      props: row.props,
      station_num: row.station_num,
      camera_position: row.camera_position,
      axis: row.axis,
      blocking: row.blocking,
      prompt: row.prompt,
      source_heading: row.source_heading,
      source_prompt: row.source_prompt,
    });
    const flush = () => {
      if (!pending.length) return;
      output.push(blockFromShots(pending, pendingMeta, output.length));
      pending = [];
      pendingMeta = null;
    };

    rows.forEach((row, i) => {
      if (!row || typeof row !== 'object') return;
      if (Array.isArray(row.shots)) {
        flush();
        const normalizedShots = row.shots.map((shot, j) => {
          const action = String(shot?.action || shot?.description || shot?.prompt || '');
          const duration = resolveShotDuration(shot?.duration, action, shot?.dialogue, shot);
          return {
            ...(shot || {}),
            id: String(shot?.id || `shot_${stamp}_${i}_${j}`),
            shot_type: String(shot?.shot_type || inferShotType(action)),
            action,
            ...directorFields(shot),
            speaker: String(shot?.speaker || ''),
            voice: String(shot?.voice || ''),
            emotion: String(shot?.emotion || ''),
            dialogue: String(shot?.dialogue || ''),
            duration,
          };
        });
        // 旧分镜块是按「每镜默认 2 秒」分好的，重算内容时长后整块可能远超 15 秒。
        // 这里按新的单镜时长重新分块，保证每个分镜块（视频生成单元）也在 4~15 秒内。
        const groups = [];
        let curShots = [];
        let curSeconds = 0;
        normalizedShots.forEach((shot) => {
          const d = Number(shot.duration) || 0;
          if (curShots.length && curSeconds + d > 15) {
            groups.push({ shots: curShots, seconds: curSeconds });
            curShots = [];
            curSeconds = 0;
          }
          curShots.push(shot);
          curSeconds += d;
        });
        if (curShots.length) groups.push({ shots: curShots, seconds: curSeconds });
        groups.forEach((group, gi) => {
          output.push({
            ...row,
            id: String(groups.length > 1 ? `${row.id || `sb_${stamp}_${i}`}_${gi}` : (row.id || `sb_${stamp}_${i}`)),
            station_num: row.station_num ?? null,
            station_plan: stationPlanOf(row, group.shots),
            duration: round1(group.seconds) || 1,
            shots: group.shots,
          });
        });
        return;
      }
      const shot = shotFromRow(row, i);
      const sceneKey = String(row.scene_name || '');
      const stationKey = row.station_num ?? null;
      const pendingDuration = pending.reduce((sum, s) => sum + (Number(s.duration) || 0), 0);
      const shouldFlush = pending.length && (
        (sceneKey && sceneKey !== String(pendingMeta?.scene_name || '')) ||
        (stationKey !== null && stationKey !== (pendingMeta?.station_num ?? null)) ||
        (pendingDuration + shot.duration > 15) ||
        pending.length >= 7
      );
      if (shouldFlush) flush();
      if (!pending.length) pendingMeta = metaFromRow(row);
      pending.push(shot);
    });
    flush();

    // 时长口径：先按「朗读时长」重排每镜，并把超长旁白/长台词按语义拆成多镜
    //（原来单镜 1~3s 的一刀切会让 37 个英文单词的旁白只能塞进 3 秒），再走块级整改。
    const retimed = shotTiming.retimeScenes(output).scenes;
    // 梦漫契约：块时长 4~15s、块内至少 2 个镜号。统一走 enforceStoryboardBlockFloor
    // 整改（不足 4s 或单镜的块并入相邻块/借镜头），整改不丢镜头。
    const result = enforceStoryboardBlockFloor(retimed);
    // 同一场被站位拆成多个分镜块时，场次规划只落在第一块；按场景向后补一份，
    // 保证每个块头都能看到本场规划，前端编辑回灌也不会丢。
    let prevScene = '';
    let prevBrief = '';
    result.forEach((block) => {
      const name = String(block?.scene_name || '').trim();
      if (name !== prevScene) { prevScene = name; prevBrief = ''; }
      const brief = String(block?.scene_brief || '').trim();
      if (brief) prevBrief = brief;
      else if (prevBrief) block.scene_brief = prevBrief;
    });
    return result;
  }
  // 梦漫契约：分镜块需带 scene_name/characters/props/station_num，供提示词模板
  // 渲染与视频画布素材绑定。LLM 常只输出扁平镜头，这里用资产表按名字反向回填。
  function normalizeAssetName(value) {
    return String(value || '').replace(/[\s，,。；;：:、|｜/\\【】()[\]{}<>《》“”"'·—_-]+/gu, '').toLowerCase();
  }
  function assetsByCategory(projectId) {
    const all = S.listExtractedAssets(projectId || '');
    const groups = { scene: [], character: [], prop: [] };
    all.forEach((a) => {
      const name = String(a?.name || a?.base_name || '').trim();
      if (!name || a?.obsolete) return;
      const type = String(a?.type || '');
      if (/场景|地点|环境|scene/i.test(type)) groups.scene.push(name);
      else if (/人物|角色|character/i.test(type)) groups.character.push(name);
      else if (/道具|物件|prop/i.test(type)) groups.prop.push(name);
    });
    return groups;
  }
  function enrichScenesWithAssets(scenes, groups) {
    if (!Array.isArray(scenes) || !groups) return scenes;
    const list = scenes.map((block) => {
      if (!block || typeof block !== 'object') return block;
      const text = [
        block.scene_name || '',
        ...(Array.isArray(block.shots) ? block.shots.map(s => `${s?.action || ''} ${s?.dialogue || ''}`) : []),
        block.prompt || '',
      ].join('\n');
      const hasNames = (list) => list.filter(name => text.includes(name));
      const sceneNames = hasNames(groups.scene);
      const charNames = hasNames(groups.character);
      const propNames = hasNames(groups.prop);
      const characters = Array.isArray(block.characters) && block.characters.length ? block.characters : charNames;
      const props = Array.isArray(block.props) && block.props.length ? block.props : propNames;
      const sceneName = String(block.scene_name || '').trim() || sceneNames[0] || '';
      let stationNum = block.station_num;
      if (stationNum == null && sceneName) {
        const m = String(block.source_heading || block.title || '').match(/站位\s*(\d+)/);
        stationNum = m ? Number(m[1]) : null;
      }
      return { ...block, scene_name: sceneName, characters, props, station_num: stationNum };
    });
    // 站位号兜底：模型没给或给了重复号时，按分镜块顺序补成每集 1..N。
    // 站位资产也按同样的块顺序编号（第X集-站位N），两边才能一一对应；
    // 旧项目读取时同样会走到这里，重新打开分镜页即可拿到稳定站位号。
    const usedStation = new Set();
    let stationCursor = 1;
    for (const block of list) {
      if (!block || typeof block !== 'object') continue;
      let n = Number(block.station_num);
      if (!Number.isFinite(n) || n <= 0 || usedStation.has(n)) {
        while (usedStation.has(stationCursor)) stationCursor += 1;
        n = stationCursor;
      }
      usedStation.add(n);
      block.station_num = n;
      const p = block.station_plan && typeof block.station_plan === 'object' ? block.station_plan : {};
      if (!String(p.camera_position || '').trim() && !String(p.axis || '').trim() && !String(p.blocking || '').trim()) {
        const shots = Array.isArray(block.shots) ? block.shots : [];
        const hit = shots.find(s => s && (s.camera_position || s.axis || s.blocking)) || {};
        const first = shots[0] || {};
        block.station_plan = {
          camera_position: String(hit.camera_position || '').trim()
            || [first.camera_angle, first.camera_movement, first.shot_type].filter(Boolean).join('，'),
          axis: String(hit.axis || '').trim(),
          blocking: String(hit.blocking || '').trim()
            || (Array.isArray(block.characters) && block.characters.length
              ? `出场人物：${block.characters.join('、')}；位置与遮挡按各镜画面执行` : ''),
        };
      }
    }
    return list;
  }
  function normalizeStoryboardEpisodes(episodes, groups) {
    if (!episodes || typeof episodes !== 'object') return {};
    const out = {};
    Object.keys(episodes).forEach((ep) => { out[ep] = enrichScenesWithAssets(normalizeStoryboardScenes(episodes[ep]), groups); });
    return out;
  }
  // 分镜导演规范：返回当前项目实际生效的配置与字段清单（只读、零生成费用，供后台核对与排查）。
  router.get('/storyboard-director/config', (req, res) => {
    const projectId = pid(req);
    const config = storyboardDirector.resolveConfig({
      globalText: remoteConfig.getPrompt('storyboard_director_config', ''),
      creativeState: (S.getProject(projectId) || {}).creative_state || {},
    });
    ok(res, {
      version: storyboardDirector.VERSION,
      config,
      fields: storyboardDirector.enabledDirectorFields(config),
      platform: storyboardDirector.PLATFORM,
    });
  });
  router.get('/storyboard', (req, res) => {
    const projectId = pid(req);
    const doc = S.getStoryboard(projectId);
    // 历史数据里 inherited_prompt 存的是资产图风格段（定妆照/纯白无景背景），
    // 读出来先清洗，保证分镜 → 视频画布的前置提示词不再带资产图话术。
    doc.inherited_prompt = videoPromptService.sanitizeVideoPrompt(doc.inherited_prompt || '');
    // 声音行覆盖度：按集取最近一次分镜生成写入的记录（na_jobs，只读，不改已有分镜数据）。
    const coverage = {};
    try {
      const rows = db.prepare("SELECT response FROM na_jobs WHERE project_id=? AND kind='voice_line_coverage' AND account_id=? ORDER BY created_at DESC LIMIT 50")
        .all(projectId, requestContext.currentAccountId());
      for (const r of rows) {
        let resp = {};
        try { resp = typeof r.response === 'string' ? JSON.parse(r.response) : (r.response || {}); } catch (_) {}
        const epKey = String(resp.episode || '');
        if (epKey && !coverage[epKey] && resp.coverage) coverage[epKey] = resp.coverage;
      }
    } catch (_) {}
    res.json({ ok: true, ...doc, voice_line_coverage: coverage, episodes: normalizeStoryboardEpisodes(doc.episodes, assetsByCategory(projectId)) });
  });
  // 轻量更新前置提示词（不改分镜正文、不递增版本）
  router.post('/storyboard/inherited-prompt', (req, res) => {
    const doc = S.getStoryboard(pid(req));
    doc.inherited_prompt = videoPromptService.sanitizeVideoPrompt(String(req.body?.inherited_prompt || ''));
    S.saveStoryboard(pid(req), doc);
    ok(res, { inherited_prompt: doc.inherited_prompt });
  });
  router.post('/storyboard', (req, res) => {
    const projectId = pid(req);
    const ep = String(req.body?.episode ?? '');
    if (!ep) return fail(res, '缺少集数');
    const doc = S.getStoryboard(projectId);
    const currentRev = Number(doc.episode_rev[ep] || 0);
    const expected = req.body?.expected_rev;
    if (expected != null && Number(expected) !== currentRev) {
      return res.status(409).json({ conflict: true, rev: currentRev, scenes: enrichScenesWithAssets(normalizeStoryboardScenes(doc.episodes[ep] || []), assetsByCategory(projectId)) });
    }
    const scenes = enrichScenesWithAssets(normalizeStoryboardScenes(req.body?.scenes), assetsByCategory(projectId));
    doc.episodes[ep] = scenes;
    doc.episode_rev[ep] = currentRev + 1;
    if (req.body?.inherited_prompt != null) doc.inherited_prompt = videoPromptService.sanitizeVideoPrompt(String(req.body.inherited_prompt));
    S.saveStoryboard(projectId, doc);
    // 转分镜保存后立刻按分镜块规划站位并自动出图（只补缺图，参考人物/场景资产图）。
    scheduleStationAutoImages(projectId, requestContext.currentAccountId() || '');
    res.json({ ok: true, rev: doc.episode_rev[ep], scenes });
  });
  // 分镜时长体检：返回每镜「语音需要多久 / 现在给了多久 / 差多少」，以及块级违规。
  // 只读，不改数据；页面用它做「时长检测」展示。
  router.get('/storyboard/timing-qc', (req, res) => {
    const projectId = pid(req);
    const ep = String(req.query.episode ?? '');
    const doc = S.getStoryboard(projectId);
    const episodes = normalizeStoryboardEpisodes(doc.episodes, assetsByCategory(projectId));
    const scenes = ep && episodes[ep] ? episodes[ep] : Object.values(episodes).flat();
    const qc = shotTiming.qcScenes(scenes);
    const shots = [];
    (Array.isArray(scenes) ? scenes : []).forEach((block) => {
      (Array.isArray(block && block.shots) ? block.shots : []).forEach((shot) => {
        const need = shotTiming.requiredShotSeconds(shot);
        const voice = shotTiming.shotSpeechSeconds(shot);
        shots.push({
          shot_number: shot.shot_number,
          block_duration: block && block.duration,
          duration: Number(shot.duration) || 0,
          speech_seconds: voice.seconds,
          required_seconds: need.seconds,
          lang: voice.lang,
          text: voice.items.map((i) => i.text).join(' ').slice(0, 120),
          status: need.silent ? 'silent' : (voice.seconds > (Number(shot.duration) || 0) + 0.51 ? 'short' : 'ok'),
        });
      });
    });
    res.json({ ok: true, episode: ep || null, qc, shots });
  });
  // 一键修正时长 / 智能拆分长旁白。dry_run=1 只返回对比，不落库。
  router.post('/storyboard/timing-fix', (req, res) => {
    const projectId = pid(req);
    const ep = String(req.body?.episode ?? req.query?.episode ?? '');
    if (!ep) return fail(res, '缺少集数');
    const dryRun = String(req.body?.dry_run ?? req.query?.dry_run ?? '') === '1';
    const doc = S.getStoryboard(projectId);
    const before = normalizeStoryboardScenes(doc.episodes[ep] || []);
    const { scenes: retimed, stats } = shotTiming.retimeScenes(before);
    const after = enrichScenesWithAssets(normalizeStoryboardScenes(retimed), assetsByCategory(projectId));
    // 已生成过视频/已有人工调整的镜头：时长原样保留，只在报告里列出，绝不静默覆盖。
    const beforeById = new Map();
    before.forEach((b) => (b.shots || []).forEach((s) => beforeById.set(String(s.id), s)));
    const lockedIds = [];
    after.forEach((block) => {
      (block.shots || []).forEach((shot) => {
        const originId = String(shot.id || '').replace(/_v\d+$/, '');
        const src = beforeById.get(originId);
        if (!src) return;
        const hasVideo = !!(src.video_url || src.videoUrl);
        const manual = src.timing_manual === true;
        if (!hasVideo && !manual) return;
        shot.duration = Number(src.duration) || shot.duration;
        shot.timing_locked = true;
        if (!lockedIds.includes(originId)) lockedIds.push(originId);
      });
      block.duration = shotTiming.roundHalf((block.shots || []).reduce((s, x) => s + (Number(x.duration) || 0), 0));
    });
    const report = {
      episode: ep,
      dry_run: dryRun,
      stats,
      qc_before: shotTiming.qcScenes(before),
      qc_after: shotTiming.qcScenes(after),
      before_total_seconds: shotTiming.roundHalf(before.reduce((s, b) => s + (Number(b.duration) || 0), 0)),
      after_total_seconds: shotTiming.roundHalf(after.reduce((s, b) => s + (Number(b.duration) || 0), 0)),
      before_shot_count: before.reduce((s, b) => s + ((b.shots || []).length), 0),
      after_shot_count: after.reduce((s, b) => s + ((b.shots || []).length), 0),
    };
    if (dryRun) return res.json({ ok: true, ...report, scenes: after, locked_shots: lockedIds });
    doc.episodes[ep] = after;
    doc.episode_rev[ep] = Number(doc.episode_rev[ep] || 0) + 1;
    S.saveStoryboard(projectId, doc);
    log.infow?.('分镜时长一键修正', { project_id: projectId, episode: ep, ...report, kept_generated: lockedIds.length });
    res.json({ ok: true, ...report, rev: doc.episode_rev[ep], scenes: after, locked_shots: lockedIds });
  });
  router.delete('/storyboard', (req, res) => {
    const projectId = pid(req);
    const ep = String(req.query.episode ?? '');
    const doc = S.getStoryboard(projectId);
    const currentRev = Number(doc.episode_rev[ep] || 0);
    const expected = req.query.expected_rev;
    if (expected != null && expected !== '' && Number(expected) !== currentRev) {
      return res.status(409).json({ conflict: true, rev: currentRev, scenes: enrichScenesWithAssets(normalizeStoryboardScenes(doc.episodes[ep] || []), assetsByCategory(projectId)) });
    }
    delete doc.episodes[ep];
    doc.episode_rev[ep] = currentRev + 1;
    doc.deleted_episodes[ep] = true;
    S.saveStoryboard(projectId, doc);
    res.json({ ok: true, rev: doc.episode_rev[ep] });
  });
  const REVISION_JOB_KIND = 'storyboard_revision';
  async function runStoryboardRevision(job) {
    const r = job.request || {};
    const projectId = job.project_id || r.project_id || '';
    try {
      const fullText = String(r.full_text || '');
      if (!fullText.trim()) throw new Error('没有可整改的分镜内容');
      const out = await aiClient.generateText(db, log, 'text',
        `请逐镜整改下面的分镜，保持原有镜号和剧本顺序。\n要求：\n1. 按导演分镜标准补全字段：shot_number、scene_name、characters、props、scene_location、time_of_day、shot_type、camera_angle、camera_movement、composition、description、performance、sound、narration、dialogue、voice_lines、duration、rhythm、station_num、camera_position、axis、blocking；原镜已有内容优先保留，缺的补写。画面描述与表演合计 3~5 句可见细节，画面描述要含机位运镜、光影与动作起止末态，不额外单列这些字段。\n2. 台词整行逐字保留，注明说话人、语气和情绪；一句一镜；不得省略或合并任何 ▲ 动作行和对白。\n3. 单镜 duration 只能是 1~3 秒的 0.5 倍数（插入特写/反应 1~1.5s，常规 2~3s），不得超过 3s；视频块 4~15s 且每块至少 2 镜；总时长等于各镜之和。\n4. 景别有变化；近景/特写/大特写一律固定机位（camera_movement 写「固定」），不得推拉摇移；旁白/台词为空时写空字符串 "" 而不是「无」；每镜有声音设计、动作戏拆到一招一式；上镜末态必须等于下镜初态。\n严格每行输出一个 JSON 对象，不要输出解释、不要 Markdown 代码块。\n\n${fullText.slice(0, 30000)}`,
        '你是专业短剧分镜整改师，只输出 JSON Lines。', { max_tokens: 8000, temperature: 0.3 });
      const text = String(out || '').trim();
      const rows = [];
      text.split('\n').forEach((line) => {
        const t = line.trim();
        if (!t) return;
        try { rows.push(JSON.parse(t.replace(/^,\s*/, ''))); } catch (_) {}
      });
      const normalizedRows = rows.map((row) => {
        const action = String(row?.description || row?.action || row?.prompt || '');
        return { ...(row || {}), duration: resolveShotDuration(row?.duration, action, row?.dialogue, row) };
      });
      let episodes = {};
      let episodeRev = {};
      if (normalizedRows.length && projectId) {
        const doc = S.getStoryboard(projectId);
        (Array.isArray(r.episode_nums) && r.episode_nums.length ? r.episode_nums : [1]).forEach((ep) => {
          const key = String(ep);
          doc.episodes[key] = enrichScenesWithAssets(normalizeStoryboardScenes([{ id: `rev_${Date.now()}_${key}`, description: 'AI 整改分镜', shots: normalizedRows }]), assetsByCategory(projectId));
          doc.episode_rev[key] = Number(doc.episode_rev[key] || 0) + 1;
        });
        S.saveStoryboard(projectId, doc);
        episodes = doc.episodes;
        episodeRev = doc.episode_rev;
      }
      S.updateJob(job.id, { status: 'done', response: {
        c: text, done: true, storyboard: { episodes }, episode_rev: episodeRev,
        changelog: `已完成整改，共 ${normalizedRows.length} 条分镜。`,
        selfCheck: storyboardDurationSelfCheck([{ shots: normalizedRows }], ''),
      } });
    } catch (e) {
      log.errorw('分镜整改失败', { error: e.message });
      S.updateJob(job.id, { status: 'failed', error: e.message || '整改失败' });
    }
  }
  router.post('/storyboard-revision', asyncRoute(async (req, res) => {
    const job = S.createJob({ project_id: pid(req), kind: REVISION_JOB_KIND, status: 'processing', request: { ...(req.body || {}), project_id: pid(req) } });
    setImmediate(() => runStoryboardRevision(job));
    res.json({ ok: true, gen_id: job.id });
  }));
  router.get('/storyboard-revision/stream/:id', (req, res) => {
    const j = S.getJob(req.params.id);
    if (!j || j.kind !== REVISION_JOB_KIND) return res.status(404).end();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    let payload;
    if (j.status === 'done' || j.status === 'completed') {
      payload = { c: j.response?.c || '', done: true, storyboard: j.response?.storyboard || { episodes: {} },
        episode_rev: j.response?.episode_rev || {}, changelog: j.response?.changelog || '整改完成' };
    } else if (j.status === 'failed') {
      payload = { error: j.error || '整改失败' };
    } else {
      payload = { c: '', done: false };
    }
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    res.end();
  });
  router.get('/storyboard-revision/status', (req, res) => {
    const projectId = pid(req);
    const ids = db.prepare('SELECT id FROM na_jobs WHERE kind=? ORDER BY created_at DESC LIMIT 1').all(REVISION_JOB_KIND).map((r) => r.id);
    const j = ids.length ? S.getJob(ids[0]) : null;
    if (!j || (projectId && j.project_id && j.project_id !== projectId)) return res.json({ ok: true, state: 'idle', gen_id: '' });
    res.json({ ok: true, gen_id: j.id, state: j.status === 'done' || j.status === 'completed' ? 'done' : (j.status === 'failed' ? 'done' : 'running') });
  });
  router.get('/storyboard-draft/:ep', (req, res) => res.json({ draft: { raw: '', error: null } }));
  router.post('/storyboard/import-text', (req, res) => {
    const projectId = pid(req);
    const ep = String(req.body?.episode ?? '1');
    let rows = [];
    try {
      const parsed = JSON.parse(String(req.body?.raw || '[]'));
      if (Array.isArray(parsed)) rows = parsed;
    } catch (_) {}
    const doc = S.getStoryboard(projectId);
    doc.episodes[ep] = enrichScenesWithAssets(normalizeStoryboardScenes(rows), assetsByCategory(projectId));
    doc.episode_rev[ep] = Number(doc.episode_rev[ep] || 0) + 1;
    S.saveStoryboard(projectId, doc);
    ok(res, { count: rows.length, rev: doc.episode_rev[ep] });
  });
  const STORYBOARD_JOB_KIND = 'storyboard_batch';
  async function runStoryboardGeneration(job) {
    // 账号上下文：自动补站位是异步任务，脱手后 ALS 会丢，必须先取出来
    const jobAccountId = requestContext.currentAccountId() || '';
    const r = job.request || {};
    const epRaw = String(r.episode ?? '1');
    // 集号统一用同一套归一化规则（"1"/"01"/"第1集"/"一"/"E01" → "1"）。
    // 取剧本、提示词、入库都用归一化后的值，避免把分镜写进错集。
    const epNum = episodeNumberAny(epRaw);
    const ep = epNum ? String(epNum) : epRaw;
    const projectId = job.project_id || r.project_id || '';
    try {
      const script = S.getScript(projectId);
      const episodeMap = script.script_episodes || {};
      // 存储侧 key 也可能是异形，逐个归一化后匹配。
      let text = '';
      for (const [k, v] of Object.entries(episodeMap)) {
        const kn = episodeNumberAny(k) ?? (/^\d+$/.test(k) ? Number(k) : null);
        if (kn !== null && String(kn) === ep && String(v || '').trim()) { text = v; break; }
      }
      if (!text) text = episodeMap[ep] || episodeMap[epRaw] || '';
      // 只有请求第 1 集且库里仅有一集时，才把那一份当作第 1 集。
      // 绝不再用整份剧本冒充本集——这是分镜与剧本对不上的主要来源。
      if (!text && ep === '1' && Object.keys(episodeMap).length === 1) {
        text = episodeMap[Object.keys(episodeMap)[0]];
      }
      if (!String(text || '').trim()) throw new Error(`未找到第 ${ep} 集剧本，请先在剧本页确认分集并保存`);
      // 导演规范配置：代码默认 ← 全站配置中心（storyboard_director_config）← 项目 creative_state.storyboard_director。
      // 项目只调开关与语速，规范正文不写死任何项目内容。
      const directorCfg = storyboardDirector.resolveConfig({
        globalText: remoteConfig.getPrompt('storyboard_director_config', ''),
        creativeState: (S.getProject(projectId) || {}).creative_state || {},
      });
      // 输出字段随配置变化：关闭某项导演字段时不再要求模型输出，避免「要求了却没人用」。
      const directorFieldNames = ['shot_number', 'scene_name', 'characters', 'props', 'scene_location', 'time_of_day',
        'shot_type', 'camera_angle', 'camera_movement', 'composition', 'description', 'performance', 'sound',
        'narration', 'dialogue', 'voice_lines', 'duration', 'rhythm', 'station_num', 'camera_position', 'axis', 'blocking',
        ...storyboardDirector.enabledDirectorFields(directorCfg),
        ...(directorCfg.sceneBrief ? [storyboardDirector.SCENE_BRIEF_FIELD] : [])];
      // 默认关闭单列导演字段：改为要求模型把作用/运镜/光影/动作末态都写进画面描述，文本更短。
      const directorFieldNote = storyboardDirector.enabledDirectorFields(directorCfg).length
        ? '导演字段一句话口径：shot_purpose（本镜主要作用与为什么在这里切，≤30 字）、action_chain（初态→触发→动作→接触或受力→结果→反应）、state_link（本镜末态+与下镜接入状态+切点）、lighting（光源位置/方向/色温/受光面与阴影落点）、scene_brief（本场整体规划，只在每场第一个镜头输出）。'
        : '画面描述（description）一段话写全：画面内容 + 机位与运镜 + 光影 + 动作起止与末态；不要再单列镜头作用/光影/动作接续/末态等字段。';
      const defaultPrompt = `你是影视分镜导演，不是剧本摘要员。把下面剧本第 ${ep} 集翻译成可拍摄、可剪辑、有节奏、有情绪的镜头序列。严格只输出 JSON 数组，不要 Markdown、不要解释。

【先设计，再拆镜】
每个场景先内部确定：核心情绪（压迫/悬疑/爆发/转折/释然）、情绪曲线（铺垫→升级→爆点→收尾）、视觉焦点及其转移时刻，再用镜头服务这条曲线，不要平均分配镜头。

【覆盖铁律】
- 按剧本顺序逐条覆盖：每一条 ▲ 动作行、每一句对白都要落到某个镜头，不能省略、合并丢失或跳过。
- 一句台词一个镜头，多句台词不得塞进同一个 dialogue；两条 ▲ 不得合并到同一镜头。一条长台词按「说话者→听者反应→说话者」拆镜，每段仍逐字取自原文。
- 镜头数量由内容量决定，不设上限；10~15 条动作台词的场景通常 15~30 镜。

【每个镜头五大模块，字段必须齐全】
1 基础信息：scene_location（场景/地点，如「青云宗·祭天台 / 室外」）、time_of_day（日/夜+时段，如「白日·清晨」）。
2 画面内容：description（可见的人物、动作、道具、环境，写 3~5 句）、performance（表情与肢体：眼神、面部肌肉、手部、站姿、重心变化）、composition（构图：主体左/中/右或三分线、前景中景背景、留白、虚化）。
3 镜头语言：shot_type（大远景/远景/全景/中景/中近景/近景/特写/大特写）、camera_angle（平视/俯视/仰视/斜角/过肩/POV）、camera_movement（固定/推/拉/摇/移/跟/升/降/环绕/手持/甩镜/急推），相邻镜头景别不重复。【近景固定拍摄】近景/特写/大特写一律固定机位，camera_movement 写「固定」，不得推拉摇移；运镜只在中景以上的建立/跟随镜头里按动机使用。
4 声音：sound（环境音+动作音）、narration（旁白，无则写空字符串 ""）、dialogue（台词原文整行，含说话人、语气、情绪；无则写空字符串 ""）、voice_lines（声音行数组：内心独白/画外音/旁白/画外说话，每项 {"type","speaker","text","source_marker"}，没有写 []）。【空台词不写】旁白/台词为空时输出 ""，禁止写「无」「无台词」「无旁白」占位。【独白不丢】剧本里的内心独白/画外音必须原样进 voice_lines，text 逐字保留原文语言，不得翻译或概括，也不得塞进 dialogue。
5 时间：duration（见下）、rhythm（快切/常速/长镜头/静默留白/加速累积/骤停/余波留白，仅作内部元数据，不写进展示文本）。
6 站位规划（每镜必填，供站位图直接使用）：station_num（集内站位号，从1开始；同一场景、同一机位、人物站位不变的连续镜头用同一个号，换场地/换机位/主要人物进出场/大幅位移就加1）、camera_position（机位方位与高度，如「场景南侧，平视1.5米，距主表演区约4米」）、axis（轴线：谁在画面左、谁在右，机位在轴线的哪一侧，禁止镜像）、blocking（人物在画面左/中/右、前/中/后景、朝向、相互距离约几步，以及关键道具的位置）。同一站位的 camera_position、axis、blocking 必须前后完全一致，不得随镜头变化；每个站位至少 2 个镜头。

【导演思维】
- 开场用大远景/远景建立空间，再全景/中景交代关系，逐步推向近景、特写；情绪越强景别越近、镜头越短。
- 必须出现建立镜头、反应镜头、插入特写、过肩/对切、主观镜头（按需）。
- 不写「气氛凝重」这类抽象词，改写为可见细节：攥紧的指节、不敢抬头的弟子、微抖的衣角。
- 保持 180 度轴线、动作接戏、视线指向；重要信息前用静默/停顿/特写蓄力；场景最后一镜要有收束感。

【动作戏专项】
- 一招一式拆开：起势→蓄力→出手→冲击接触点→受力反应→余波；每个关键动作至少 3 镜，冲击瞬间 1~1.5s。
- 写清动作方向、速度、力量、接触部位、物体轨迹与落点，以及尘土/碎片/衣袍/人群后退等环境联动。
- 动作速度、力量与骤停靠画面描述和时长体现，不再单独写节奏提示文字。

【时长规则，覆盖之前所有要求（按声音算时长，禁止一刀切 3 秒）】
- 先算这一镜要读多久：中文约 4 字/秒、英文约 2.5 词/秒、日文约 7 拍/秒；标点要留停顿（句号/问号约 0.45s，逗号顿号约 0.2s，省略号约 0.7s）。
- 情绪会改变语速：悲伤/哽咽/回忆/内心独白 ×1.2~1.35（放慢），愤怒/争吵 ×0.92，紧张/急促 ×0.88。同样的字，情绪越重给的时间越长。
- duration 必须 ≥ 该镜朗读时长（含停顿），再与动作、运镜所需时间取较大值，0.5s 精度。只有没有台词/旁白/声音行的镜头才按 1~3s（插入特写/反应/冲击 1~1.5s，常规 2~3s）。
- 有声音的镜头上限 15s；一句读不完就按语义拆成多镜：同一句旁白可以跨多个不同画面的镜头，按完整分句切，不得截断单词或半句，不得删改原文。
- 视频块是连续镜号的合并，总时长 4~15s，按剧情节拍切块，不从中间切断动作、台词或一句旁白。
- 【视频块下限·强制】视频块（连续镜号的合并单元，即一个视频生成单元）总时长最低 4s：切块时把相邻镜头合并成 4~15s 的块，禁止输出总时长不足 4s 的块（系统会强制并入相邻块重新编号，不如生成时就切对）。
- 【每块镜数·强制】每个视频块内至少 2 个镜号：禁止一个块只放一个镜头；内容太少时与相邻镜头合并成块，不要单独成块。
- 场景总时长 = 各镜头时长之和，输出前核对一致。

【输出字段】${directorFieldNames.join('、')}。
导演字段一句话口径：${directorFieldNote}
对白行形如「角色名（声线，情感）："台词"」时，dialogue 必须逐字照抄整行原文，一字不改；没有台词、旁白写空字符串 ""，禁止写「无」。

【生成后自检，不通过就重写】
▲ 与台词无遗漏；每镜字段齐全；单镜 1~3s、块 4~15s 且每块至少 2 镜；相邻景别不重复；近景固定机位；旁白台词为空写 ""；每镜都有声音；动作戏拆到一招一式；有反应镜头和插入特写；总时长一致。

剧本：
${String(text).slice(0, 30000)}`;
      // 后台可新增 code=storyboard_generate 的模板，用 {{episode}} / {{script}} 占位符改写分镜逻辑。
      // 模板非空时会整体覆盖 defaultPrompt，因此剧本正文与硬约束必须在这里强制注入，
      // 防止后台模板漏写 {{script}} 导致模型看不到剧本、凭空编造分镜。
      const sbTemplate = remoteConfig.getPrompt('storyboard_generate', '');
      const scriptText = String(text).slice(0, 30000);
      // 线上 storyboard_generate 模板要求「读取资产表，否则停止生成、不输出 JSON」，
      // 此前只注入剧本不注入资产表，模型按指令全部拒答 → 报「模型未返回有效分镜」。
      // 这里把本集已确认的三类资产（名称+图片提示词）按占位符/追加段注入，满足前置校验。
      const assetRows = S.listExtractedAssets(projectId || '');
      const assetBuckets = { 人物: [], 场景: [], 道具: [] };
      for (const a of assetRows) {
        if (!a || a.obsolete) continue;
        const name = String(a.name || a.base_name || '').trim();
        if (!name) continue;
        const type = String(a.type || '');
        let bucket = '';
        if (/人物|角色|character/i.test(type)) bucket = '人物';
        else if (/场景|地点|环境|scene/i.test(type)) bucket = '场景';
        else if (/道具|物件|prop/i.test(type)) bucket = '道具';
        if (!bucket) continue;
        const eps = Array.isArray(a.episodes) ? a.episodes : [];
        // 只带本集资产；无集数标记的旧数据保留，避免漏带。
        if (eps.length && !eps.some(x => String(episodeNumberAny(x) ?? x) === ep || String(x).includes(ep))) continue;
        const detail = String(a.image_prompt || a.description || '').trim().replace(/\s+/g, ' ').slice(0, 120);
        assetBuckets[bucket].push(`- ${name}${detail ? '（' + detail + '）' : ''}`);
      }
      const assetTableText = Object.entries(assetBuckets)
        .map(([label, lines]) => `【${label}资产表】\n${lines.length ? lines.join('\n') : '（本集无登记资产）'}`)
        .join('\n\n');
      const HARD_RULES = `【不可省略的硬约束】
- 只能根据下方剧本拆分，禁止编造剧本没有的人物、场景、道具、动作或台词。
- 剧本对白行（形如「角色名（声线，情感）："台词"」）必须逐字照抄到 dialogue 字段，含角色名、括号里的声线与情感、冒号、引号与标点，一字不改；一句台词一个镜头，多句不得合并。
- scene_name / characters / props 只能使用资产表登记的原文名称；剧本有但资产表没有的实体不要写进这三个字段，但台词仍必须逐字照抄。资产表已提供，禁止以任何理由停止生成。
- 【scene_name 只写场景名】scene_name 只能填一个资产表登记的场景名称（如「山神庙」「山神庙檐下」「山神庙（崩塌）」），禁止在 scene_name 里写括号内的画面描述、氛围词、机位、光线或任何额外说明；这些细节一律写进 description。
- 按剧本顺序逐条覆盖每条 ▲ 动作行和每句台词，不得省略、合并丢失或跳过；镜头数量由内容量决定，不设上限。
- 每镜必须写全 ${directorFieldNames.length} 个字段：${directorFieldNames.join('、')}。description 与 performance 合计 3~5 句可见细节，不写抽象氛围词。
- 景别有节奏变化，相邻镜头不重复；必须有建立镜头、反应镜头、插入特写，对话/对峙用过肩或 POV。
- 【近景固定拍摄】景别为近景、特写、大特写时一律固定机位，camera_movement 写「固定」，不得推拉摇移；运镜只在中景以上的建立/跟随镜头里按动机使用。
- 【空台词不写】narration（旁白）、dialogue（台词）为空时一律输出空字符串 ""，禁止写「无」「无台词」「无旁白」等占位文字；有台词时整行照抄。
- 【声音行·强制】剧本里带画外音（V.O./VO，声音不属于画面空间、场景里的角色听不到）或画外说话（O.S./O.C.，人在场景内但不在镜头里、角色能听到）标记的行，必须落到 voice_lines 数组：{"type":"dialogue|voice_over|off_screen","sub_type":"inner_monologue|narration|remote_voice|flashback_voice|unclear","speaker":"归属角色","text":"原文逐字","source_marker":"识别依据"}；没有声音行输出 []。text 保持原文语言逐字照抄，禁止翻译、改写、概括；判不准类型写 "unclear"（按画外音保留），不得丢弃。
- 【V.O. 与 O.S. 不能混】V.O.=画外音（内心独白/旁白/电话广播等远端声音/回忆声），场景里的角色听不到，不进 dialogue；O.S.=画外说话，人在场景里但不在画面内，剧中人能听到。中文剧本里的 OS 含义不固定，判不准写 voice_over + unclear 并保留。
- 【独白不是台词】画外音、旁白不得写进 dialogue；dialogue 只放角色对别人说出口、且人在画面内的台词。独白很长时按语义分句分散到相邻镜头，每条独白都必须留在某个镜头的 voice_lines 里。
- 【为独白配画】只有独白、没有台词的镜头，画面要给人物反应、特写或环境空镜，并在 description 写明「为独白配画」。
- 【独白时长】独白/旁白按中文约 4 字/秒、英文约 2.5 词/秒、日文约 7 拍/秒估算朗读时长，悲伤/回忆语速再放慢；一句独白可以连续跨多个镜头（画面换、声音不断），按完整分句拆镜，不得截断、不得改写、不得重复。
- 【结构标记不是声音】【闪回】【闪出】【切至】【淡入】【淡出】【蒙太奇】以及 FLASHBACK / CUT TO / FADE IN / FADE OUT 等是结构/转场标记，禁止写进 voice_lines 或 dialogue；闪回段内的声音行按 sub_type "flashback_voice" 标注，并在 description 或 rhythm 写明「回忆段」。
- 【画面文字不是台词】「画面文字 / 字幕 / 标题卡 / SUPER / TITLE / CAPTION」是插入画面，禁止写进 voice_lines 或 dialogue；文字内容必须逐字完整写进该镜 description（标注「画面文字：…」，不得省略、不得改写），sound 写「无对白，画外无口型」。剧本里出现几条就要落到几个镜头，漏掉即视为不合格。
- 动作戏按起势→蓄力→出手→冲击→反应→余波一招一式拆开，关键动作至少 3 镜，冲击接触点 1~1.5s。
- 单镜 duration 按声音算：有台词/旁白/声音行的镜头，duration ≥ 朗读时长（中文 4 字/秒、英文 2.5 词/秒、日文 7 拍/秒，含标点停顿与情绪系数），上限 15s；没有声音的镜头才按 1~3s。禁止把所有镜头统一写成 3 秒。长台词/长旁白按完整分句拆成多镜，原文一字不改、不重复。视频块 4~15s，不切断完整动作、台词或一句旁白。
- 【视频块下限·强制】视频块（连续镜号的合并单元，即一个视频生成单元）总时长最低 4s，禁止输出不足 4s 的块；每块至少 2 个镜号，禁止一块只放一个镜头。
- 【站位规划·强制】每镜必须写 station_num、camera_position、axis、blocking：同一站位号内机位、轴线、人物走位完全一致；换场地/换机位/主要人物进出场/大幅位移才换站位号；站位号在每集内从 1 连续编号，不得跳号、不得重复；每个站位至少 2 个镜头。站位描述只写位置与朝向，不写情绪和剧情评价。
- 生成后自检：▲ 与台词无遗漏、声音行（内心独白/画外音/旁白）无遗漏且未进 dialogue、字段齐全、有声音的镜头时长≥朗读时长（无声音镜头 1~3s）、块 4~15s 且每块≥2 镜、相邻景别不重复、近景固定机位、每镜有声音、站位号连续且同站位机位/轴线/走位一致、动作戏已拆细、有反应镜头和插入特写、场景总时长等于各镜之和。不合格就改到合格再输出。
- 严格只输出 JSON 数组，不要 Markdown、不要解释。`;
      let prompt;
      if (sbTemplate) {
        let t = sbTemplate.replace(/\{\{episode\}\}/g, ep).replace(/\{\{script\}\}/g, scriptText);
        if (!sbTemplate.includes('{{script}}')) t += `\n\n【剧本 · 第 ${ep} 集】\n${scriptText}`;
        if (t.includes('{{assets}}')) t = t.replace(/\{\{assets\}\}/g, assetTableText);
        else t += `\n\n${assetTableText}\n`;
        prompt = t + '\n\n' + HARD_RULES;
      } else {
        prompt = defaultPrompt + `\n\n${assetTableText}\n\n` + HARD_RULES;
      }
      // 创作设定注入：画面风格 + 故事背景 + 站位方式（服务端统一，不信任前端）。
      // 明确对白不受风格影响，确保整行逐字保留。
      const sbStyle = styled('storyboard', projectId, '');
      const layoutHint = sbStyle.shots && sbStyle.shots.length
        ? '本项目的分镜站位方式为「' + ((S.getProjectSettings(projectId) || {}).storyboard_layout_mode === 'text' ? '纯文字站位' : '站位图')
        + '」，可用景别限定为：' + sbStyle.shots.join('、') + '。' : '';
      const bgVal = (S.getProjectSettings(projectId) || {}).story_background || '遵循原文';
      prompt += `\n\n【创作设定 · 必须遵守】\n- 画面风格：${sbStyle.style.name}。${sbStyle.hint || ''}\n- 风格画面前缀（供后续生图使用，写入分镜的 image_prompt 倾向）：${sbStyle.prefix}\n- 故事背景：${bgVal}（原文明确写出的时代/地域优先于此设置）。\n${layoutHint}\n- 特别注意：以上风格只影响画面描写（description/performance/composition），dialogue 字段的对白必须逐字照抄原文，一字不改，不受风格影响。`;
      // 导演规范（九节）：整体视听规划→镜头叙事→摄影运镜→动作跨镜接续→表演对白声音→光影风格→
      // 时长与制作适配→输出前自检。规范由 storyboardDirectorService 生成（带版本号、可配置、
      // 跟项目设定走），代码里只留接入，避免下一次改提示词时再改这个大文件。
      if (directorCfg.enabled) {
        prompt += '\n\n' + storyboardDirector.buildSpec({
          config: directorCfg,
          aspectRatio: (S.getProjectSettings(projectId) || {}).aspect_ratio || '',
          styleName: sbStyle.style?.name || '',
          styleHint: sbStyle.hint || '',
          background: bgVal,
          scriptText: text,
        });
        log.infow?.('分镜导演规范已注入', { episode: ep, version: storyboardDirector.VERSION, source: directorCfg.source, fields: directorFieldNames.length });
      }
      // 专业方法包（分镜环节）：镜头衔接/表演/防怪检查清单；项目设定与既有硬规则优先，后台可单独启停。
      prompt = skillPack.apply(db, 'storyboard', prompt);
      // 分镜 prompt 长达 3 万字 + 资产表，gpt-6.1-sol 首 token 常 30~70s，
      // 全局 60s 静默窗口会误杀；这里放宽到 180s，并对超时/网络抖动自动重试一次。
      const SB_SILENCE_MS = 600000;
      let out = await aiClient.generateText(db, log, 'storyboard_generate', prompt, '你是专业分镜师，只输出 JSON。', { max_tokens: 16384, min_max_tokens: 16384, temperature: 0.3, silence_timeout_ms: SB_SILENCE_MS }).catch(async (e) => {
        if (!/timeout|超时|fetch failed|ECONN|socket|hang up/i.test(e.message || '')) throw e;
        log.warnw?.('分镜模型调用超时，自动重试一次', { episode: ep, error: e.message });
        return aiClient.generateText(db, log, 'storyboard_generate', prompt, '你是专业分镜师，只输出 JSON。', { max_tokens: 16384, min_max_tokens: 16384, temperature: 0.3, silence_timeout_ms: SB_SILENCE_MS });
      });
      // 旧实现用 lastIndexOf(']') 截 JSON：模型被 max_tokens 截断时，最后一个 ] 往往是
      // "characters":[] 里的内层数组，切出来是半截 JSON，JSON.parse 直接失败 → 误报
      // 「模型未返回有效分镜」。这里改用项目已有的容错解析器（支持截断抢救/裸换行/
      // 包装对象/引号缺陷 + jsonrepair），与新版分镜服务保持一致。
      const parseMeta = { truncated: false };
      const parseStoryboardOutput = (raw) => {
        try {
          const parsed = safeJson.safeParseAIJSON(String(raw || ''), [], log, parseMeta);
          const items = Array.isArray(parsed) ? parsed : safeJson.extractFirstArray(parsed);
          return Array.isArray(items) ? items : [];
        } catch (e) {
          log.warnw?.('分镜 JSON 解析失败', { episode: ep, error: e.message });
          return [];
        }
      };
      let arr = parseStoryboardOutput(out);
      if (parseMeta.truncated) log.warnw?.('分镜输出疑似被截断，已从已完成镜头抢救', { episode: ep, rescued: arr.length });
      // 极端情况下（截断发生在第一个镜头内部、或引号全乱）仍解析不出时，重试一次：
      // 明确要求紧凑 JSON 并提示转义引号，显著降低再次失败的概率。
      if (!arr.length && String(out || '').trim()) {
        log.warnw?.('分镜首次输出无法解析，重试一次', { episode: ep, preview: String(out).slice(0, 160) });
        const retryPrompt = prompt + '\n\n【重试要求】上一次输出无法解析为合法 JSON。这次只输出紧凑 JSON 数组：不要缩进和换行、不要 Markdown、不要任何解释；字符串内部的双引号必须转义为 \\"；必须覆盖全部镜头，不得省略。';
        const out2 = await aiClient.generateText(db, log, 'storyboard_generate', retryPrompt, '只输出合法 JSON 数组，不要任何文字。', { max_tokens: 16384, min_max_tokens: 16384, temperature: 0.1, silence_timeout_ms: SB_SILENCE_MS });
        arr = parseStoryboardOutput(out2);
      }
      if (!Array.isArray(arr) || !arr.length) throw new Error('模型未返回有效分镜');
      const expanded = expandMergedDialogueShots(arr);
      // 模型给出的 4–15 秒时长直接采用；越界值（含旧式 2/3 秒）按内容重算并钳到 4–15。
      const withDurations = expanded.map((row, i) => {
        const fixShot = (shot, j) => {
          const action = String(shot?.description || shot?.action || shot?.prompt || '');
          return { ...(shot || {}), shot_number: shot?.shot_number || j + 1, duration: resolveShotDuration(shot?.duration, action, shot?.dialogue, shot) };
        };
        if (Array.isArray(row?.shots)) return { ...row, shots: row.shots.map(fixShot) };
        return fixShot(row, i);
      });
      const scenes = enrichScenesWithAssets(normalizeStoryboardScenes(withDurations), assetsByCategory(projectId));
      // 声音行覆盖度自检：原文里识别到的独白/旁白，必须都能在结果里找到；漏掉的自动补一轮分配，
      // 仍无法归属的记为「未分配声音行」展示给用户，绝不静默丢失。
      let voiceCoverage = null;
      try {
        const preserved = [];
        scenes.forEach((s) => (s.shots || []).forEach((sh) => {
          if (sh.dialogue) preserved.push(sh.dialogue);
          if (sh.narration) preserved.push(sh.narration);
          for (const vl of (sh.voice_lines || [])) preserved.push(vl.text);
        }));
        const cov = voiceLine.coverageReport(text, preserved);
        voiceCoverage = { version: cov.version, expected: cov.expected, kept: cov.kept, recall: cov.recall, unassigned: [] };
        if (cov.missing.length) {
          const repaired = await repairVoiceLines(scenes, cov.missing, ep);
          voiceCoverage.repaired = repaired.repaired;
          voiceCoverage.unassigned = repaired.unassigned;
          const still = (repaired.unassigned || []).length;
          log.warnw?.('分镜声音行覆盖不足，已补分配', { episode: ep, missing: cov.missing.length, repaired: repaired.repaired, unassigned: still });
        }
      } catch (e) {
        log.warnw?.('声音行覆盖自检失败', { episode: ep, error: e.message });
      }
      // 防止把“只有镜号、没有画面/台词”的空分镜存进去，否则页面会显示为空白且难以察觉。
      const hasContent = scenes.some((s) => (Array.isArray(s.shots) ? s.shots : [])
        .some((sh) => String(sh?.action || '').trim() || String(sh?.dialogue || '').trim()
          || String(sh?.narration || '').trim() || (Array.isArray(sh?.voice_lines) && sh.voice_lines.length > 0)));
      if (!hasContent) throw new Error('模型返回的分镜内容为空，请重试（可检查后台 storyboard_generate 提示词模板）');
      if (projectId) {
        const doc = S.getStoryboard(projectId);
        doc.episodes[ep] = scenes;
        doc.episode_rev[ep] = Number(doc.episode_rev[ep] || 0) + 1;
        S.saveStoryboard(projectId, doc);
        // 覆盖度结果单独存一条 job（na_storyboards 没有这个列，且不改历史表结构）。
        if (voiceCoverage) {
          try {
            S.createJob({
              project_id: projectId, kind: 'voice_line_coverage', status: 'done',
              request: { episode: ep }, response: { episode: ep, coverage: voiceCoverage },
            });
          } catch (_) { /* 覆盖度记录失败不影响分镜本体 */ }
        }
      }
      const selfCheck = storyboardDurationSelfCheck(scenes, text);
      // 时长质检（程序层独立重算，不信模型给的 duration）：语音读不完/块超限/时长非法。
      selfCheck.timing = shotTiming.qcScenes(scenes);
      // 导演口径自检（零模型调用）：新增字段是否齐全、每场是否有整体规划、
      // 台词按语速是否读得进镜长、站位号是否缺。结果随任务返回，页面对照即可。
      selfCheck.director = storyboardDirector.validate({ scenes, scriptText: text, config: directorCfg });
      S.updateJob(job.id, { status: 'done', response: { count: scenes.length, result: scenes, c: JSON.stringify(scenes), selfCheck, voiceCoverage } });

      // 转分镜只产出分镜 JSON；站位图必须基于人物/场景「资产图片」做参考，不是文生图。
      // scheduleStationAutoImages 内部：4 秒防抖 → buildStationAssets → autoGenerateStationImages，
      // 后者按 station_manifest.ref_urls 提交参考图；参考图不齐只标「等待参考图」，绝不退化成纯文生图。
      if (projectId && String((S.getProjectSettings(projectId) || {}).storyboard_layout_mode || '') !== 'text') {
        try {
          scheduleStationAutoImages(projectId, jobAccountId);
          log.info?.('转分镜后已排队补站位图（基于资产参考图）', { project_id: projectId, episode: ep });
        } catch (e) {
          log.warnw?.('转分镜后自动补站位失败', { project_id: projectId, episode: ep, error: e.message });
        }
      }
    } catch (e) {
      log.errorw('分镜生成失败', { episode: ep, error: e.message });
      S.updateJob(job.id, { status: 'failed', error: e.message || '生成失败' });
    }
  }
  async function runStoryboardJobs(jobs, concurrency) {
    const limit = Math.max(1, Math.min(5, Number(concurrency) || 3));
    let cursor = 0;
    const worker = async () => {
      while (cursor < jobs.length) await runStoryboardGeneration(jobs[cursor++]);
    };
    await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  }
  function storyboardTaskFromJob(j) {
    const state = j.status === 'done' || j.status === 'completed' ? 'done' : (j.status === 'failed' ? 'error' : 'processing');
    return {
      episode: Number(j.request?.episode) || 1,
      gen_id: j.id, task_id: j.id, state, status: state, done: state !== 'processing',
      error: j.error || null, count: j.response?.count || 0,
      c: j.response?.c || '', warnings: [],
      selfCheck: j.response?.selfCheck || null,
    };
  }

  router.post('/process-storyboard', asyncRoute(async (req, res) => {
    const job = S.createJob({ project_id: pid(req), kind: STORYBOARD_JOB_KIND, status: 'processing', request: { ...(req.body || {}), project_id: pid(req) } });
    setImmediate(() => runStoryboardGeneration(job));
    res.json({ gen_id: job.id, ok: true });
  }));
  router.post('/process-storyboard/batch', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const batchId = String(req.body?.batch_id || S.uid('sb_batch_'));
    const episodes = (Array.isArray(req.body?.episodes) ? req.body.episodes : []).map(Number).filter((n) => n > 0);
    if (!episodes.length) return fail(res, '请选择要转换的集数');
    const jobs = episodes.map((ep) => S.createJob({
      project_id: projectId, kind: STORYBOARD_JOB_KIND, status: 'processing',
      request: { project_id: projectId, batch_id: batchId, episode: ep }, response: {},
    }));
    void runStoryboardJobs(jobs, req.body?.concurrency);
    res.json({ ok: true, batch_id: batchId, tasks: jobs.map(storyboardTaskFromJob), errors: [] });
  }));
  router.get('/process-storyboard/batch/status', (req, res) => {
    const batchId = String(req.query.batch_id || '');
    const ids = db.prepare('SELECT id FROM na_jobs WHERE kind=?').all(STORYBOARD_JOB_KIND).map((r) => r.id);
    const jobs = ids.map((id) => S.getJob(id)).filter((j) => j?.request?.batch_id === batchId);
    res.json({ ok: true, batch_id: batchId, tasks: jobs.map(storyboardTaskFromJob) });
  });
  // 兼容旧版「原生批量」重试入口：状态直接映射自建 storyboard_batch 任务
  router.post('/creation/workflows/storyboard-batch', (req, res) => {
    const projectId = String(req.body?.project_id || pid(req) || '');
    const hasBatchId = !!req.body?.batch_id;
    const batchId = String(req.body?.batch_id || S.uid('sb_batch_'));
    const wanted = Array.isArray(req.body?.episodes) ? req.body.episodes.map(Number).filter((n) => n > 0) : [];
    const ids = db.prepare('SELECT id FROM na_jobs WHERE kind=?').all(STORYBOARD_JOB_KIND).map((r) => r.id);
    const jobs = ids
      .map((id) => S.getJob(id))
      .filter((j) => j && (!projectId || !j.project_id || j.project_id === projectId) && (!hasBatchId || j.request?.batch_id === batchId));
    // 旧浏览器可能残留一个批次回执。若服务器已经没有对应任务，必须明确失败，
    // 否则前端会把它当成 queued 永远轮询，表现为“排队中”卡死。
    if (hasBatchId && jobs.length === 0 && String(req.body?.action || '') !== 'start') {
      return res.status(404).json({ ok: false, error: '批量任务不存在或归属不符', batch_id: batchId, episodes: {} });
    }
    const episodes = {};
    (wanted.length ? wanted : jobs.map((j) => Number(j.request?.episode))).forEach((ep) => {
      const job = jobs.find((j) => Number(j.request?.episode) === ep);
      const status = !job ? 'failed' : (job.status === 'done' || job.status === 'completed') ? 'done'
        : (job.status === 'failed' ? 'failed' : 'running');
      episodes[String(ep)] = {
        status,
        error: job?.error || (!job ? '任务记录不存在，请重新提交' : null),
        detail: job?.error || null,
      };
    });
    res.json({ ok: true, project_id: projectId, batch_id: batchId, options: {}, episodes });
  });
  const sbPoll = asyncRoute(async (req, res) => {
    const j = S.getJob(req.params.id || req.query.gen_id);
    const done = j && (j.status === 'done' || j.status === 'completed');
    const failed = j && j.status === 'failed';
    const payload = { gen_id: j?.id, state: done ? 'done' : (failed ? 'error' : 'processing'),
      status: done ? '已完成' : (failed ? (j.error || '处理失败') : '后台生成中…（长剧本约 4–6 分钟，若输出需修复会再跑一轮，进度条暂不更新）'),
      done: !!done || !!failed, error: j?.error || null, count: j?.response?.count || 0,
      c: done ? (j?.response?.c || JSON.stringify(j?.response?.result || [])) : '', warnings: [],
      selfCheck: done ? (j?.response?.selfCheck || null) : null };
    if (req.path.includes('/stream/')) {
      res.setHeader('Content-Type', 'text/event-stream'); res.setHeader('Cache-Control', 'no-cache');
      res.write(`data: ${JSON.stringify(payload)}\n\n`); res.end();
    } else res.json(payload);
  });
  router.get('/process-storyboard/status', sbPoll);
  router.get('/process-storyboard/stream/:id', sbPoll);
  router.get('/storyboard/episode-scene-occurrences/:ep', (req, res) => res.json({ occurrences: [] }));

  // ---------- 小说原文持久化 ----------
  router.get('/novel', (req, res) => {
    const projectId = pid(req);
    if (isUnreadyProject(projectId)) return res.json({ ok: true, title: '', text: '', project_ready: false });
    res.json(S.getNovel(projectId));
  });
  router.post('/novel', (req, res) => {
    const projectId = pid(req);
    // 同剧本接口：占位项目不收写入，避免"提示保存成功、刷新却恢复原样"。
    // 拿不到真实 projectId 时静默跳过，不建项目也不打扰用户。
    if (isUnreadyProject(projectId)) {
      try { log.warnw && log.warnw('自动保存跳过：缺少 projectId', { route: 'POST /api/novel' }); } catch (_) {}
      return res.json({ ok: true, skipped: true, project_ready: false });
    }
    // 字段写错（例如把 text 写成 content）时不能返回 ok，否则用户会以为保存成功、刷新后内容消失。
    const body = req.body || {};
    if (!Object.prototype.hasOwnProperty.call(body, 'text') && !Object.prototype.hasOwnProperty.call(body, 'title')) {
      return fail(res, '保存失败：缺少 text 字段', 400);
    }
    if (typeof body.text !== 'undefined' && body.text !== null && typeof body.text !== 'string') {
      return fail(res, '保存失败：text 必须是字符串', 400);
    }
    res.json(S.saveNovel(projectId, body.title, body.text));
  });

  // ---------- 小说分段预览（与前端 splitNovelChapters 使用同一套章节识别规则）----------
  router.post('/text/preview-split', (req, res) => {
    const text = String(req.body?.text || '');
    const parts = splitNovelSections(text);
    const sections = Object.keys(parts).map(Number).sort((a, b) => a - b)
      .map((index) => ({ index, chars: countChars(parts[index]) }));
    res.json({ ok: true, count: sections.length, total_chars: countChars(text), sections });
  });

  // ---------- 小说转剧本：服务端批量队列 / 状态 / 历史 ----------
  function createNovelChapterJob(projectId, batchId, chapter, text, title, concurrency) {
    return S.createJob({
      id: S.uid('novel_'),
      project_id: projectId,
      kind: NOVEL_JOB_KIND,
      status: 'processing',
      request: { project_id: projectId, batch_id: batchId, chapter: Number(chapter), text: String(text || ''), title: title || '', concurrency: concurrency || 3 },
      response: {},
    });
  }

  // 批量提交：选择数量不设上限，超出并发数的自动排队。前端并发值只作偏好，服务端强制 ≤5。
  router.post('/process-novel-chapter/batch', asyncRoute(async (req, res) => {
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    const batchId = String(req.body?.batch_id || S.uid('novel_batch_'));
    const chapters = [...new Set((Array.isArray(req.body?.chapters) ? req.body.chapters : [])
      .map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b);
    if (!chapters.length) return fail(res, '请选择要转换的段落');
    const concurrency = Math.max(1, Math.min(QUEUE_PER_USER_LIMIT, Number(req.body?.concurrency) || QUEUE_PER_USER_LIMIT));
    const novel = S.getNovel(projectId);
    if (!String(novel.text || '').trim()) return fail(res, '未找到已保存的小说原文，请重新导入');
    const parts = splitNovelSections(novel.text);
    // 幂等：同一项目+段落已有排队中/处理中任务则跳过，避免连点重复扣费
    const existing = S.listQueueJobs(accountId, projectId).filter((j) =>
      [S.QUEUE_STATE.QUEUED, S.QUEUE_STATE.RUNNING].includes(j.queue_state));
    const busyChapters = new Set(existing.map((j) => Number(j.request?.chapter)));
    const fresh = chapters.filter((c) => !busyChapters.has(c));
    const texts = {};
    fresh.forEach((c) => { texts[c] = parts[c] || ''; });
    const ids = fresh.length ? S.createQueueJobs(accountId, projectId, batchId, fresh, texts, novel.title, concurrency) : [];
    queueTick();
    const all = S.listQueueJobs(accountId, projectId).filter((j) => chapters.includes(Number(j.request?.chapter)));
    res.json({
      ok: true, batch_id: batchId, tasks: all.map(novelTaskFromJob), errors: [],
      queued: fresh.length, skipped: chapters.length - fresh.length,
      credits_per_chapter: NOVEL_CHAPTER_CREDITS,
      estimated_credits: fresh.length * NOVEL_CHAPTER_CREDITS,
    });
  }));

  router.get('/process-novel-chapter/batch/status', asyncRoute(async (req, res) => {
    const batchId = String(req.query.batch_id || '');
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    const jobs = S.listQueueJobs(accountId, projectId).filter((j) => j.request?.batch_id === batchId);
    res.json({ ok: true, batch_id: batchId, found: jobs.length > 0, tasks: jobs.map(novelTaskFromJob) });
  }));

  router.get('/process-novel-chapter/status', (req, res) => {
    const id = String(req.query.gen_id || req.query.task_id || '');
    const accountId = requestContext.currentAccountId();
    const j = id ? (S.getQueueJob(id, accountId) || S.getJob(id)) : null;
    if (!j || j.kind !== NOVEL_JOB_KIND) return res.status(404).json({ error: '任务不存在' });
    res.json(novelTaskFromJob(j));
  });

  router.get('/process-novel-chapter/history', (req, res) => {
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    // 页面刚打开、projectId 还没就绪时只返回空历史，绝不因为"没有项目"就建一个空项目。
    if (isUnreadyProject(projectId)) return res.json({ ok: true, tasks: [], script_episodes: {}, project_ready: false });
    const queueJobs = S.listQueueJobs(accountId, projectId);
    const legacy = listNovelChapterJobs().filter((j) => j.project_id === projectId || !j.project_id);
    const script = S.getScript(projectId);
    res.json({
      ok: true,
      tasks: [...queueJobs.map(novelTaskFromJob), ...legacy.map(novelTaskFromJob)],
      script_episodes: script.script_episodes || {},
    });
  });

  // ── 队列管理接口：状态 / 暂停 / 继续 / 取消 / 重试（全部按账户隔离）──
  router.get('/novel-queue/status', (req, res) => {
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    const { summary, jobs } = S.queueSummary(accountId, projectId);
    // 队列位置：排队中任务按顺序给出「第 N 位」
    let pos = 0;
    const tasks = jobs.map((j) => {
      const t = novelTaskFromJob(j);
      if (t.state === 'queued') { pos += 1; t.queue_position = pos; }
      return t;
    });
    res.json({
      ok: true, summary, tasks,
      balance: S.creditBalance(),
      credits_per_chapter: NOVEL_CHAPTER_CREDITS,
      global_limit: QUEUE_GLOBAL_LIMIT, per_user_limit: QUEUE_PER_USER_LIMIT,
    });
  });

  router.post('/novel-queue/pause', (req, res) => {
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    const n = S.pauseQueue(accountId, projectId, 1);
    ok(res, { ok: true, paused: n, message: '队列已暂停，正在处理的段落会跑完' });
  });

  router.post('/novel-queue/resume', (req, res) => {
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    const n = S.pauseQueue(accountId, projectId, 0);
    queueTick();
    ok(res, { ok: true, resumed: n, message: '队列已继续' });
  });

  // 取消单个：排队中直接取消不扣费；处理中需 confirm=1（已扣积分按现有规则不退，除非失败）
  router.post('/novel-queue/cancel', (req, res) => {
    const accountId = requestContext.currentAccountId();
    const id = String(req.body?.task_id || '');
    const job = S.getQueueJob(id, accountId);
    if (!job) return fail(res, '任务不存在', 404);
    if (![S.QUEUE_STATE.QUEUED, S.QUEUE_STATE.RUNNING].includes(job.queue_state)) {
      return fail(res, '该任务已结束，无法取消');
    }
    if (job.queue_state === S.QUEUE_STATE.RUNNING && !req.body?.confirm) {
      return fail(res, '该段落正在处理中，已消耗的积分不退，确认取消请重试', 409);
    }
    if (job.queue_state === S.QUEUE_STATE.RUNNING) {
      S.updateQueueJob(id, accountId, { queue_state: S.QUEUE_STATE.CANCELLED, status: 'cancelled',
        cancel_reason: '用户取消（处理中）', finished_at: S.now() });
      // 运行中的生成无法强制中断，结果迟到时 setScriptEpisode 会写入；这里标记取消后不退款。
    } else {
      S.updateQueueJob(id, accountId, { queue_state: S.QUEUE_STATE.CANCELLED, status: 'cancelled',
        cancel_reason: '用户取消（排队中，未扣费）', finished_at: S.now() });
    }
    queueTick();
    ok(res, { ok: true, task_id: id, message: '已取消' });
  });

  router.post('/novel-queue/cancel-all', (req, res) => {
    const projectId = pid(req);
    const accountId = requestContext.currentAccountId();
    if (!req.body?.confirm) return fail(res, '取消全部将终止所有排队与处理中的段落，确认请重试', 409);
    const jobs = S.listQueueJobs(accountId, projectId)
      .filter((j) => [S.QUEUE_STATE.QUEUED, S.QUEUE_STATE.RUNNING].includes(j.queue_state));
    let n = 0;
    jobs.forEach((j) => {
      S.updateQueueJob(j.id, accountId, { queue_state: S.QUEUE_STATE.CANCELLED, status: 'cancelled',
        cancel_reason: '用户全部取消', finished_at: S.now() });
      n += 1;
    });
    ok(res, { ok: true, cancelled: n, message: `已取消 ${n} 个段落` });
  });

  // 重试：失败项放回队尾；已在队列/处理中的不允许重复加入
  router.post('/novel-queue/retry', (req, res) => {
    const accountId = requestContext.currentAccountId();
    const ids = (Array.isArray(req.body?.task_ids) ? req.body.task_ids : [req.body?.task_id]).filter(Boolean);
    let retried = 0;
    ids.forEach((id) => {
      const job = S.getQueueJob(String(id), accountId);
      if (!job || job.queue_state !== S.QUEUE_STATE.FAILED) return;
      S.updateQueueJob(String(id), accountId, {
        queue_state: S.QUEUE_STATE.QUEUED, status: 'pending', error: null,
        attempts: 0, order_no: Number(S.nextQueueOrder() || 0) + retried + 1,
      });
      retried += 1;
    });
    queueTick();
    ok(res, { ok: true, retried, message: `已重新开始 ${retried} 个段落` });
  });

  // ---------- 视频画布标准故事板（/api/storyboards）----------
  // 原来的 /api/storyboards 落到兜底路由，GET 返回 []、POST 返回 {ok:true}，
  // 分镜页「导入视频画布」因此拿不到 storyboard.id 并提示“保存后没有返回编号”。
  const parseStored = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
  function canvasBoardFromRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      project_id: row.project_id,
      name: row.name,
      settings: parseStored(row.settings, {}),
      shots: parseStored(row.shots, []),
      revision: Number(row.revision) || 1,
      shot_count: Number(row.shot_count) || 0,
      total_duration: Number(row.total_duration) || 0,
      source: row.source || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }
  function canvasBoardFields(body, projectId) {
    const shots = Array.isArray(body?.shots) ? body.shots : [];
    const settings = body?.settings && typeof body.settings === 'object' ? body.settings : {};
    return {
      project_id: String(projectId || pid(body || {}) || ''),
      name: String(body?.name || '未命名分镜'),
      settings: JSON.stringify(settings),
      shots: JSON.stringify(shots),
      shot_count: shots.length,
      total_duration: round1(shots.reduce((sum, shot) => sum + (Number(shot?.duration) || 0), 0)),
      source: String(settings.source || body?.source || ''),
    };
  }
  router.get('/storyboards', (req, res) => {
    const projectId = String(req.query.project_id || req.query.projectId || pid(req) || '');
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
    const rows = projectId
      ? db.prepare('SELECT * FROM na_canvas_storyboards WHERE project_id=? ORDER BY updated_at DESC LIMIT ?').all(projectId, limit)
      : db.prepare('SELECT * FROM na_canvas_storyboards ORDER BY updated_at DESC LIMIT ?').all(limit);
    res.json({ ok: true, storyboards: rows.map(canvasBoardFromRow) });
  });
  router.post('/storyboards', (req, res) => {
    const fields = canvasBoardFields(req.body || {}, String(req.body?.project_id || req.body?.projectId || pid(req) || ''));
    const id = String(req.body?.id || S.uid('story_'));
    const now = new Date().toISOString();
    db.prepare('INSERT INTO na_canvas_storyboards(id,project_id,name,settings,shots,revision,shot_count,total_duration,source,created_at,updated_at) '
      + 'VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, fields.project_id, fields.name, fields.settings, fields.shots, 1, fields.shot_count, fields.total_duration, fields.source, now, now);
    const board = canvasBoardFromRow(db.prepare('SELECT * FROM na_canvas_storyboards WHERE id=?').get(id));
    res.status(201).json({ ok: true, success: true, storyboard: board, data: board });
  });
  router.get('/storyboards/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM na_canvas_storyboards WHERE id=?').get(String(req.params.id));
    if (!row) return fail(res, '标准故事板不存在', 404);
    const board = canvasBoardFromRow(row);
    res.json({ ok: true, storyboard: board, data: board });
  });
  router.put('/storyboards/:id', (req, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM na_canvas_storyboards WHERE id=?').get(id);
    if (!existing) return fail(res, '标准故事板不存在', 404);
    const expected = req.body?.revision;
    if (expected != null && Number(expected) !== Number(existing.revision)) {
      return res.status(409).json({ ok: false, error: '标准故事板版本已变化，请刷新后重试', revision: Number(existing.revision) });
    }
    const fields = canvasBoardFields(req.body || {}, existing.project_id);
    const revision = Number(existing.revision) + 1;
    const now = new Date().toISOString();
    db.prepare('UPDATE na_canvas_storyboards SET project_id=?,name=?,settings=?,shots=?,revision=?,shot_count=?,total_duration=?,source=?,updated_at=? WHERE id=?')
      .run(fields.project_id, fields.name, fields.settings, fields.shots, revision, fields.shot_count, fields.total_duration, fields.source, now, id);
    const board = canvasBoardFromRow(db.prepare('SELECT * FROM na_canvas_storyboards WHERE id=?').get(id));
    res.json({ ok: true, storyboard: board, data: board });
  });
  router.delete('/storyboards/:id', (req, res) => {
    const id = String(req.params.id);
    db.prepare('DELETE FROM na_canvas_storyboards WHERE id=?').run(id);
    ok(res, { id });
  });

  // ---------- 兜底：未实现的接口返回空而非报错，避免前端卡死 ----------
  router.all('/*', (req, res) => {
    if (req.method === 'GET') return res.json([]);
    ok(res);
  });

  return router;
}

function saveUpload(file, uploadDir) {
  fs.mkdirSync(uploadDir, { recursive: true });
  const ext = path.extname(file.originalname || '') || '.bin';
  const name = crypto.randomBytes(12).toString('hex') + ext;
  fs.writeFileSync(path.join(uploadDir, name), file.buffer);
  return `/static/${name}`;
}

// MiniMax-H3（768P）积分价目表，与前端 videoCreditEstimate 保持同一套规则。
const H3_CREDIT_PRICES = { 4: 46.5, 5: 56.7, 6: 66.9, 7: 77.1, 8: 87.3, 9: 97.5, 10: 107.7, 11: 117.9, 30: 617.7 };
// 站内视频积分单价（每秒）：与画布 Seedance 价目一致；MiniMax-H3 仍走上面的按秒阶梯表。
const VIDEO_CREDIT_RATES_STD = { '480P': 6.2, '576P': 10, '608P': 10, '720P': 10, '768P': 10, '1080P': 20, '1088P': 20, '2K': 20 };
const VIDEO_CREDIT_RATES_MINI = { '480P': 3.2, '576P': 6.4, '608P': 6.4, '720P': 6.4, '768P': 6.4, '1080P': 6.4 };

function videoCreditRatesForModel(modelName) {
  const name = String(modelName || '');
  return /seedance/i.test(name) && /mini/i.test(name) ? VIDEO_CREDIT_RATES_MINI : VIDEO_CREDIT_RATES_STD;
}

function videoCostCredits(modelName, duration, resolution) {
  const name = String(modelName || '');
  const sec = Math.max(4, Math.round(Number(duration) || 5));
  if (/minimax[-_ ]?h3/i.test(name)) {
    const fixed = H3_CREDIT_PRICES[sec];
    const value = fixed != null ? fixed : 46.5 + (sec - 4) * 10.2;
    return Math.round(value * 10) / 10;
  }
  const rates = videoCreditRatesForModel(name);
  const tier = String(resolution || '').toUpperCase().trim();
  const rate = Number(rates[tier] ?? rates['720P']) || 0;
  return Math.ceil(rate * sec - 1e-9);
}

module.exports = { createNaApiRouter };
