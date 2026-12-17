require('./utils/preferIpv4Dns');
// 后台配置中心：异步拉取提示词/风格/主题/生成逻辑，失败时自动回退内置默认
require('./services/remoteConfig').init();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const http = require('http');

// 平台版本号（页面左下角小字）：主版本取 package.json，另附构建短哈希。
// 启动时算一次，避免每次请求读文件；git 不可用时降级为纯版本号。
const APP_VERSION_LABEL = (() => {
  let ver = '';
  try { ver = String(require('../package.json').version || '').trim(); } catch (_) {}
  let sha = '';
  try {
    sha = require('child_process').execSync('git rev-parse --short HEAD', {
      cwd: path.join(__dirname, '..'), timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'],
    }).toString().trim();
  } catch (_) {}
  return ['v' + (ver || '0.0.0'), sha].filter(Boolean).join(' · ');
})();

// ---- 原站前端 1:1 自建模式 ----
// NA_SELF_HOSTED=1（默认）：五页前端已落地本地，/api/* 由自有 SQLite + 用户 API 提供，完全不依赖原站。
// NA_SELF_HOSTED=0：回退到 8788 镜像代理（应急回滚）。
const NA_SELF_HOSTED = process.env.NA_SELF_HOSTED !== '0';

// ---- 原站前端 1:1 反向代理（仅回滚时使用）----
const CANVAS_MIRROR_HOST = '127.0.0.1';
const CANVAS_MIRROR_PORT = 8788;
const CANVAS_PROXY_PREFIXES = [
  '/video-local.html', '/video-canvas.js', '/video-canvas.css', '/studio-ui.css',
  '/auth-shell.js', '/creation-storyboard-handoff.js', '/workflow/', '/assets/brand/',
  '/login.html', '/projects-local.html', '/billing-local.html', '/skills-local.html',
  '/admin-local.html', '/projects.html', '/brand-icon.css',
  // 原站资产生成板块（人物/场景/道具资产图、站位图、生图提示词、资产库）——真正 1:1
  '/asset-gen', '/account-tasks.html', '/previs-batch.html', '/auto-edit-projects.html',
  // 原站完整创作链路：小说导入 → 剧本 → 资产生成 → 分镜 → 视频画布，全部真正 1:1。
  // 之前 /script /novel /storyboard 未代理，落到 Vue SPA（无对应路由）导致空白页。
  '/novel', '/script', '/storyboard',
  '/novel-agent/', '/storyboard-export-stream.js',
];
function shouldProxyCanvas(rawPath) {
  if (NA_SELF_HOSTED) return false; // 自建模式：一律不走原站代理
  const p = String(rawPath || '').split('?')[0];
  if (p.startsWith('/api/')) return !p.startsWith('/api/v1/');
  return CANVAS_PROXY_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix));
}
const { getDb } = require('./db/index.js');
const { loadConfig } = require('./config/index.js');
const logger = require('./logger.js');
const { setupRouter } = require('./routes/index.js');

function createApp() {
  const config = loadConfig();
  const db = getDb(config.database);
  const { runMigrationsAndEnsure } = require('./db/migrate.js');
  runMigrationsAndEnsure(db);

  // 厂商锁定模式：在迁移完成后同步 vendor_lock 配置
  const { applyVendorLock } = require('./services/aiConfigService');
  applyVendorLock(db, logger, config);
  const log = logger;

  const taskService = require('./services/taskService');
  taskService.failOrphanedAsyncTasksOnStartup(db, log);

  const { resumeProcessingVideoGenerations } = require('./services/videoService');
  resumeProcessingVideoGenerations(db, log);

  const app = express();

  // 观测（BUG-002 取证）：OOM 崩溃前没有可捕获的异常，这里每 60 秒记录一次堆占用，
  // 偏高时把最近一次慢请求一并打进日志，便于定位是哪个接口在吃内存。
  let lastSlowRequest = '';
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      const ms = Date.now() - startedAt;
      if (ms >= 15000) lastSlowRequest = `${req.method} ${req.originalUrl} ${ms}ms`;
    });
    next();
  });
  const memTimer = setInterval(() => {
    const m = process.memoryUsage();
    const ratio = m.heapTotal ? m.heapUsed / m.heapTotal : 0;
    if (ratio >= 0.85 || m.rss >= 900 * 1024 * 1024) {
      console.log('[mem] ' + JSON.stringify({
        heap_mb: Math.round(m.heapUsed / 1048576),
        heap_total_mb: Math.round(m.heapTotal / 1048576),
        rss_mb: Math.round(m.rss / 1048576),
        ratio: Number(ratio.toFixed(2)),
        last_slow: lastSlowRequest,
      }));
    }
  }, 60000);
  if (memTimer.unref) memTimer.unref();

  // 品牌统一：原站页面（小说/剧本/资产/分镜/画布）走代理时，把品牌文字与 logo
  // 替换为 宙斯AIGC，保持原站 1:1 布局与真实功能不变。JS/CSS 无品牌文字，仅需处理 HTML。
  const NORTH_LOGO_PATH = path.join(__dirname, 'public', 'assets', 'northaigc-app-icon-1024.png');
  function rebrandHtml(text) {
    return String(text)
      .replace(/梦漫\s*AI/gi, '宙斯AIGC')   // 梦漫 AI / 梦漫AI / 梦漫ai
      .replace(/梦漫/g, '宙斯AIGC')          // 兜底：单独的"梦漫"字样
      .replace(/v2\.1\.0/g, 'v1.0.0');        // 统一版本号
  }

  // 画布代理必须先于 body 解析：multipart 上传需要原样透传 request stream
  app.use((req, res, next) => {
    if (!shouldProxyCanvas(req.originalUrl)) return next();

    // 原站品牌图标 → 本地 宙斯AIGC 图标（保留原 src 路径，CSS 选择器才生效）
    const purePath = String(req.originalUrl || '').split('?')[0];
    if (purePath.includes('mengman-ai-app-icon')) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.sendFile(NORTH_LOGO_PATH);
    }

    const fwdHeaders = { ...req.headers, host: `${CANVAS_MIRROR_HOST}:${CANVAS_MIRROR_PORT}` };
    delete fwdHeaders['accept-encoding']; // 禁止上游压缩，便于对 HTML 做文本替换
    const upstream = http.request({
      host: CANVAS_MIRROR_HOST,
      port: CANVAS_MIRROR_PORT,
      method: req.method,
      path: req.originalUrl,
      headers: fwdHeaders,
    }, (upRes) => {
      const headers = { ...upRes.headers };
      delete headers.connection;
      delete headers['transfer-encoding'];
      const ctype = String(headers['content-type'] || '');

      // 仅对 HTML GET 响应做品牌替换（SSE / 二进制 / JSON 原样透传）
      if (ctype.includes('text/html') && req.method === 'GET') {
        const chunks = [];
        upRes.on('data', (c) => chunks.push(c));
        upRes.on('end', () => {
          const raw = Buffer.concat(chunks);
          let out = raw;
          try { out = Buffer.from(rebrandHtml(raw.toString('utf8')), 'utf8'); } catch (e) { /* 保留原文 */ }
          delete headers['content-length'];
          headers['content-length'] = String(out.length);
          res.writeHead(upRes.statusCode || 502, headers);
          res.end(out);
        });
        upRes.on('error', (e) => { if (!res.headersSent) { res.writeHead(502); res.end(String(e.message)); } });
        return;
      }

      res.writeHead(upRes.statusCode || 502, headers);
      upRes.pipe(res);
    });
    upstream.on('error', (err) => {
      logger.errorw('画布代理失败', { error: err.message, path: req.originalUrl });
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: '画布上游暂不可用', detail: err.message }));
      } else {
        res.end();
      }
    });
    req.pipe(upstream);
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use(
    cors({
      origin: config.server.cors_origins && config.server.cors_origins.length
        ? config.server.cors_origins
        : '*',
    })
  );

  app.use((req, res, next) => {
    log.info(req.method, req.path);
    next();
  });

  // 静态资源目录：统一转为绝对路径（打包 exe 下相对路径可能解析异常）
  const storageRoot = config.storage?.local_path
    ? (path.isAbsolute(config.storage.local_path)
        ? config.storage.local_path
        : path.join(process.cwd(), config.storage.local_path))
    : path.join(process.cwd(), 'data', 'storage');
  try {
    if (!fs.existsSync(storageRoot)) fs.mkdirSync(storageRoot, { recursive: true });
    app.use('/static', express.static(storageRoot));
  } catch (e) {
    console.warn('Static storage mount skipped:', e.message);
  }

  // 接口与模型调用日志（供管理后台「接口日志」查看）
  const apiLog = require('./services/apiLog.js');
  apiLog.installFetchLogger();
  app.use(apiLog.inboundMiddleware());

  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      app: config.app.name,
      version: config.app.version,
    });
  });

  // 前端用户体系：注册 / 登录 / 积分余额 / 充值下单（与 NorthAdmin 共用同一批表）
  const siteAuth = require('./routes/siteAuth.js');
  const requestContext = require('./services/requestContext.js');
  siteAuth.initSiteAuth(db, log);
  // 请求级用户上下文：解析 Cookie → 在 AsyncLocalStorage 作用域内执行后续中间件与路由，
  // 保证 naApiStore 等数据层拿到的是「本请求」用户，并发请求之间不会串号。
  app.use((req, _res, next) => {
    siteAuth.accountFromRequest(req, db);
    requestContext.runWithUser(req.siteUser || null, () => next());
  });

  // 登录门禁：首页作为公开落地页放行（供搜索引擎收录、访客了解产品），
  // 其余页面未登录统一跳转 /login；接口、静态资源、管理后台、SEO 文件放行。
  const PUBLIC_PAGES = new Set(['/', '/robots.txt', '/sitemap.xml', '/favicon.ico', '/favicon.svg']);
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = String(req.path || '/');
    if (PUBLIC_PAGES.has(p)) return next();
    if (p === '/login' || p === '/login.html' || p === '/health') return next();
    if (p.startsWith('/api') || p.startsWith('/admin') || p.startsWith('/assets')
      || p.startsWith('/static') || p.startsWith('/workflow') || p.startsWith('/novel-agent')) return next();
    if (/\.[a-z0-9]+$/i.test(p) && !/\.html$/i.test(p)) return next();
    if (siteAuth.userFromRequest(req, db)) return next();
    return res.redirect(302, '/login?next=' + encodeURIComponent(req.originalUrl || '/'));
  });

  // ---- SEO 基建：robots.txt / sitemap.xml（供搜索引擎抓取公开落地页）----
  const SITE_ORIGIN = process.env.NA_SITE_ORIGIN || 'https://northaigc.cn';
  app.get('/robots.txt', (req, res) => {
    const body = [
      'User-agent: *',
      'Allow: /',
      'Allow: /robots.txt',
      'Allow: /sitemap.xml',
      'Disallow: /login',
      'Disallow: /api/',
      'Disallow: /admin/',
      'Disallow: /static/',
      'Disallow: /home',
      'Disallow: /dreamman',
      'Disallow: /novel',
      'Disallow: /script',
      'Disallow: /asset-gen',
      'Disallow: /storyboard',
      'Disallow: /canvas',
      'Disallow: /video-local.html',
      'Disallow: /projects',
      'Disallow: /recharge',
      '',
      'Sitemap: ' + SITE_ORIGIN + '/sitemap.xml',
      '',
    ].join('\n');
    res.type('text/plain; charset=utf-8').send(body);
  });
  app.get('/sitemap.xml', (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
      + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + '  <url>\n'
      + '    <loc>' + SITE_ORIGIN + '/</loc>\n'
      + '    <lastmod>' + today + '</lastmod>\n'
      + '    <changefreq>weekly</changefreq>\n'
      + '    <priority>1.0</priority>\n'
      + '  </url>\n'
      + '</urlset>\n';
    res.type('application/xml; charset=utf-8').send(xml);
  });

  app.use('/api', siteAuth.createSiteAuthRouter({ db, log }));

  app.use('/api/v1', setupRouter(config, db, log));

  // 自建模式：原站前端依赖的 /api/* 全部由自有 SQLite + 用户 API 提供，不碰原站
  if (NA_SELF_HOSTED) {
    const { createNaApiRouter } = require('./routes/naApi.js');
    const uploadDir = path.join(process.cwd(), 'data', 'uploads');
    // saveUpload 返回的是 /static/<file>，但文件实际写在 uploadDir；
    // 这里把 uploadDir 也挂到 /static，避免素材地址 404 落到兜底页导致图片空白。
    app.use('/static', express.static(uploadDir));
    app.use('/api', createNaApiRouter({ config, db, log, uploadDir }));
  }

  // 管理后台：并入主站进程并挂在 /admin，保证数据库只有一个写入进程，
  // 避免 SQLite 在 CFS 上被多个容器并发写而损坏。
  try {
    app.use('/admin', require('../admin-app/server.js'));
    console.log('[admin] 管理后台已挂载：/admin');
  } catch (e) {
    console.warn('Admin backend mount skipped:', e.message);
  }

  // 独立自建版页面资源（首页宣传图、logo）
  app.use('/assets', express.static(path.join(__dirname, 'public', 'assets')));

  // 登录页（进入站内页面前必须先登录）
  const sendLoginPage = (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
  };
  app.get('/login', sendLoginPage);
  app.get('/login.html', sendLoginPage);

  // 积分充值页：套餐 + 兑换码 + 充值记录
  const sendBillingPage = (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.sendFile(path.join(__dirname, 'public', 'billing-local.html'));
  };
  app.get('/billing-local.html', sendBillingPage);
  app.get('/recharge', sendBillingPage);

  // 死链兜底：原站残留页面在自建版没有实体文件，直接访问会落到 Vue SPA 白屏。
  // 统一重定向到真实存在的模块，保证所有导航按钮点击后都有可用落地页，并保留 projectId。
  const DEAD_LINK_REDIRECTS = {
    '/account-tasks.html': '/projects',       // 任务列表 → 项目中心
    '/previs-batch.html': '/storyboard',      // 白模运镜 → 分镜
    '/auto-edit-projects.html': '/canvas',    // 自动剪辑 → 视频画布
    '/admin-local.html': '/projects',         // 管理台 → 项目中心
    '/skills-local.html': '/skills',          // Skill 库 → 真实 Skill 页
  };
  app.use((req, res, next) => {
    const pure = String(req.path || '').split('?')[0];
    const target = DEAD_LINK_REDIRECTS[pure];
    if (!target) return next();
    const raw = String(req.originalUrl || '');
    const qi = raw.indexOf('?');
    const qs = qi >= 0 ? raw.slice(qi) : '';
    res.redirect(302, target + qs);
  });

  // 两层结构：未登录访问 / 看到公开落地页（供收录），已登录 302 进入 /home 工作台。
  // 站内 logo  href="/" 保持不变，登录用户点它会自动回到工作台。
  app.get('/', (req, res) => {
    if (siteAuth.userFromRequest(req, db)) return res.redirect(302, '/home');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(path.join(__dirname, 'public', 'landing.html'));
  });

  // 登录后的首页工作台（原 index.html），门禁已保护该路径。
  app.get('/home', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    try {
      let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
      html = html.replace(/<\/body>/i, `<div id="app-version-badge" style="position:fixed;left:10px;bottom:6px;z-index:3;font:10px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;color:rgba(255,255,255,.30);letter-spacing:.02em;pointer-events:none;user-select:none">${APP_VERSION_LABEL}</div></body>`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(html);
    } catch (_) {}
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  // 创作工作台已移到下面的本地页面路由中，与小说/剧本/资产/分镜/画布共用 projectId。

  // 视频画布：1:1 复刻梦漫原站画布（原站完整前端 + 真实接口代理）
  // 访问 /canvas 直接进入原站同款画布；本地 VueFlow 画布保留在 /studio 作为备选
  app.get('/canvas', (req, res) => {
    res.redirect(302, '/video-local.html');
  });
  // 本地 VueFlow 画布（自建节点系统）
  app.get('/studio-legacy', (req, res) => {
    res.redirect(302, '/studio');
  });
  // 简化生图面板保留在 /canvas-lite（五模式快速生成）
  app.get('/canvas-lite', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'canvas.html'));
  });

  // Skill 库（154 个真实 Skill 数据，本地 SQLite）
  app.get('/skills', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'skills.html'));
  });

  // 项目中心（真实本地项目）。原 /projects-local.html 在自建模式下落到 Vue SPA
  // 但 router 无此路径导致白屏；这里改为本地真实项目页，必须在 Vue catch-all 之前注册。
  const sendProjectsPage = (req, res) => {
    try {
      const file = path.join(__dirname, 'public', 'page_projects.html');
      let html = fs.readFileSync(file, 'utf8');
      let projectId = req.query.projectId || req.query.project_id || '';
      html = html.replace(/__PROJECT_ID__/g, projectId && projectId !== '__AUTO__' ? projectId : '');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html);
    } catch (e) {
      res.status(500).send('项目中心加载失败：' + e.message);
    }
  };
  app.get('/projects', sendProjectsPage);
  app.get('/projects.html', sendProjectsPage);
  app.get('/projects-local.html', sendProjectsPage);

  // ---- 自建模式：原站五页前端（本地 HTML + 本地 JS/CSS + 自有 API）----
  if (NA_SELF_HOSTED) {
    const publicDir = path.join(__dirname, 'public');
    // 原站前端的顶层 JS/CSS 与 /workflow/ /novel-agent/ 目录（已落地本地）
    const localAssetFiles = [
      '/auth-shell.js', '/credit-detail.js', '/creation-storyboard-handoff.js', '/storyboard-export-stream.js',
      '/studio-ui.css', '/video-canvas.css', '/video-canvas.js', '/brand-icon.css',
      '/site-user.js', '/site-feedback.js', '/site-config.js', '/creative-settings.js', '/style-badge.js',
    ];
    localAssetFiles.forEach((f) => {
      app.get(f, (req, res) => {
        // 这些脚本经常热更新，禁止任何中间层/浏览器缓存旧版本
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.sendFile(path.join(publicDir, f.replace(/^\//, '')));
      });
    });
    ['/workflow', '/novel-agent'].forEach((dir) => {
      app.use(dir, express.static(path.join(publicDir, dir.replace(/^\//, ''))));
    });
    app.use('/assets/brand', express.static(path.join(publicDir, 'assets', 'brand')));

    // 所有本地页面的 /api/* 请求自动带上当前 projectId，避免各页面漏传导致读到空项目。
    const apiProjectBootstrap = `<script>(function(){
      var nativeFetch = window.fetch.bind(window);
      var params = new URLSearchParams(location.search);
      var meta = document.querySelector('meta[name="workflow-project-id"]');
      var pid = params.get('projectId') || params.get('project_id') || (meta && meta.content) || '';
      if (!pid || pid === '__PROJECT_ID__' || pid === '__AUTO__') return;
      function patchInit(init) {
        if (!init || typeof init.body !== 'string') return init;
        try {
          var body = JSON.parse(init.body);
          if (body && typeof body === 'object' && !body.projectId && !body.project_id) {
            body.projectId = pid;
            return Object.assign({}, init, { body: JSON.stringify(body) });
          }
        } catch (e) {}
        return init;
      }
      window.fetch = function(input, init) {
        var url = typeof input === 'string' ? input : ((input && input.url) || '');
        if (url.indexOf('/api/') !== 0) return nativeFetch(input, init);
        var u = new URL(url, location.origin);
        if (!u.searchParams.has('projectId') && !u.searchParams.has('project_id')) u.searchParams.set('projectId', pid);
        var nextInit = patchInit(init);
        if (nextInit && typeof FormData !== 'undefined' && nextInit.body instanceof FormData && !nextInit.body.has('projectId')) {
          nextInit.body.append('projectId', pid);
        }
        return nativeFetch(u.pathname + u.search, nextInit).then(function(res){
          // 项目不属于当前账号时，接口统一 404；给一条明确提示和回项目中心的出口，
          // 不要只让各页面各自弹「读取失败」。
          if (res && res.status === 404) {
            res.clone().json().then(function(d){
              var msg = String((d && (d.error || d.detail)) || '');
              if (msg.indexOf('项目不存在或无权访问') >= 0) showProjectDenied();
            }).catch(function(){});
          }
          return res;
        });
      };
      function showProjectDenied(){
        if (document.getElementById('naProjectDenied')) return;
        var bar = document.createElement('div');
        bar.id = 'naProjectDenied';
        bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#2b1d12;color:#ffd7a8;padding:12px 16px;font:14px/1.5 system-ui,-apple-system,sans-serif;display:flex;gap:12px;align-items:center;justify-content:center;box-shadow:0 -6px 18px rgba(0,0,0,.25)';
        bar.innerHTML = '<span>当前项目不存在或不属于你的账号，页面数据无法加载。</span><a href="/projects" style="color:#fff;background:#7c4dff;padding:6px 12px;border-radius:8px;text-decoration:none;white-space:nowrap">返回项目中心</a>';
        document.body.appendChild(bar);
      }
      try{localStorage.setItem('northaigc_last_project_id', pid)}catch(e){}
      // 站内页面互跳都带同一个 projectId，保证项目上下文连续。
      // 旧版创作工作台入口已隐藏，仅在直接访问 /dreamman 时可用。
      function patchPageLinks(){
        var q = new URLSearchParams(location.search);
        var id = q.get('projectId') || q.get('project_id') || (meta && meta.content) || pid;
        if (!id || id === '__PROJECT_ID__' || id === '__AUTO__') return;
        var pages = ['/', '/novel', '/script', '/asset-gen', '/storyboard', '/canvas', '/video-local.html', '/skills'];
        document.querySelectorAll('a[href]').forEach(function(a){
          var href = a.getAttribute('href') || '';
          if (href.charAt(0) !== '/') return;
          var clean = href.split('#')[0].split('?')[0];
          if (pages.indexOf(clean) < 0) return;
          var u = new URL(href, location.origin);
          if (!u.searchParams.has('projectId') && !u.searchParams.has('project_id')) u.searchParams.set('projectId', id);
          a.setAttribute('href', u.pathname + u.search + (href.indexOf('#') >= 0 ? '#' + href.split('#')[1] : ''));
        });
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', patchPageLinks);
      else patchPageLinks();
    })();</script>`;

    // 读取本地 HTML，把占位符替换为当前请求的 projectId（无则自动建一个并写 meta）
    function sendLocalPage(file) {
      return (req, res) => {
        try {
          let html = fs.readFileSync(path.join(publicDir, file), 'utf8');
          let projectId = req.query.projectId || req.query.project_id || '';
          // 页面加载绝不创建项目：不带 projectId 时保持空状态（懒创建，等用户明确操作）。
          if (projectId === '__AUTO__' || projectId === '__PROJECT_ID__') projectId = '';
          // 没有 projectId 时：占位符先替换为 __AUTO__
          // 视频画布例外：从首页直接点进来时必须保持空状态，不能自动建项目。
          // 只有显式带 projectId 打开某个项目（或从分镜导入）才加载对应项目内容。
          if (!projectId) {
            html = html.replace(/__PROJECT_ID__/g, '__AUTO__');
            if (file === 'page_canvas.html') {
              const canvasBootstrap = `<script>(function(){var u=new URL(location.href);var p=u.searchParams.get('project_id')||u.searchParams.get('projectId')||'';if(p){var m=document.querySelector('meta[name="workflow-project-id"]');if(m)m.content=p;}})();</script>`;
              html = html.replace('</head>', canvasBootstrap + '</head>');
            } else {
              const bootstrap = `<script>(function(){var u=new URL(location.href);var p=u.searchParams.get('projectId');var acc='';try{acc=window.__NA_HOME_ACCOUNT__||localStorage.getItem('na_active_account_id')||''}catch(e){}try{p=p||(acc&&localStorage.getItem('na_last_project:'+acc))||localStorage.getItem('northaigc_last_project_id')||''}catch(e){}function apply(id){if(!id||id==='__AUTO__'||id==='__PROJECT_ID__')return;try{u.searchParams.set('projectId',id);history.replaceState(null,'',u.pathname+u.search);}catch(e){}var m=document.querySelector('meta[name="workflow-project-id"]');if(m)m.content=id;document.querySelectorAll('a[href]').forEach(function(a){if(a.getAttribute('href').indexOf('__AUTO__')>=0)a.setAttribute('href',a.getAttribute('href').split('__AUTO__').join(id));});try{localStorage.setItem('northaigc_last_project_id',id);if(acc)localStorage.setItem('na_last_project:'+acc,id);}catch(e){}window.dispatchEvent(new CustomEvent('na:project-id-ready',{detail:{projectId:id}}));}if(p){apply(p);return;}window.dispatchEvent(new CustomEvent('na:project-id-ready',{detail:{projectId:''}}));})();</script>`;
              html = html.replace('</head>', bootstrap + '</head>');
            }
          } else {
            html = html.replace(/__PROJECT_ID__/g, projectId);
          }
          html = html.replace('</head>', apiProjectBootstrap + '</head>');
          // 小说页：本项目没有小说原文、但已有剧本时，直接在 HTML 里给出说明。
          // 不依赖前端 JS 与会话（会话异常/接口 502 时页面会空白，用户会误以为内容被清空）。
          if (file === 'page_novel.html' && projectId && projectId !== '__AUTO__' && projectId !== '__PROJECT_ID__') {
            try {
              const nov = db.prepare("SELECT length(coalesce(text,'')) l FROM na_novels WHERE project_id=?").get(projectId);
              const scr = db.prepare("SELECT length(coalesce(content,'')) l, script_episodes ep FROM na_scripts WHERE project_id=?").get(projectId);
              if ((!nov || !nov.l) && scr && scr.l) {
                let eps = 0;
                try { eps = Object.keys(JSON.parse(scr.ep || '{}')).filter((k) => /^\d+$/.test(k)).length; } catch (_) {}
                const banner = `<div id="novel-script-static-notice" style="margin:10px 12px;padding:10px 12px;border:1px solid #8a6d3b;border-radius:8px;background:#2e2718;color:#ffe1a8;font:600 13px/1.6 system-ui,sans-serif">本项目没有小说原文，但已有剧本${eps ? '（' + eps + ' 集）' : ''}，共 ${scr.l} 字。<b>小说页为空不代表内容丢失</b>。<a href="/script?projectId=${encodeURIComponent(projectId)}" style="color:#ffd479;text-decoration:underline;margin-left:6px">前往剧本页查看</a></div>`;
                html = html.replace(/<body([^>]*)>/i, (m0) => m0 + banner);
              }
            } catch (_) {}
          }
          // 版本号：左下角小字、不抢视线（不挡点击、不可选中）。
          try {
            const badge = `<div id="app-version-badge" style="position:fixed;left:10px;bottom:6px;z-index:3;font:10px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;color:rgba(255,255,255,.30);letter-spacing:.02em;pointer-events:none;user-select:none">${APP_VERSION_LABEL}</div>`;
            if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, badge + '</body>');
          } catch (_) {}
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          // 工作流页面经常热修复 JS/HTML，禁用强缓存：每次导航都回源校验，
          // 避免用户普通刷新仍拿到旧的 findAssetByName 等逻辑（必须 Ctrl+F5 才生效）。
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          res.end(html);
        } catch (e) {
          log.errorw('本地页面读取失败', { file, error: e.message });
          res.status(500).send('页面加载失败：' + e.message);
        }
      };
    }
    app.get('/dreamman', sendLocalPage('dreamman.html'));
    app.get('/novel', sendLocalPage('page_novel.html'));
    app.get('/script', sendLocalPage('page_script.html'));
    app.get('/asset-gen', sendLocalPage('page_asset-gen.html'));
    app.get('/storyboard', sendLocalPage('page_storyboard.html'));
    app.get('/video-local.html', sendLocalPage('page_canvas.html'));
  }

  // 前端静态资源（sxy：web/dist）；Electron 打包时可设 WEB_DIST_PATH
  const webDist = process.env.WEB_DIST_PATH || path.join(process.cwd(), '..', 'frontweb', 'dist');
  console.log('webDist', webDist);
  if (fs.existsSync(webDist)) {
    app.use('/assets', express.static(path.join(webDist, 'assets')));
    // 服务 dist 根目录的静态文件（如 wx.jpg、favicon.ico 等）
    app.use(express.static(webDist, { index: false }));
    app.get('/favicon.ico', (req, res) => {
      const fav = path.join(webDist, 'favicon.ico');
      if (fs.existsSync(fav)) res.sendFile(fav);
      else res.status(404).end();
    });
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      const indexHtml = path.join(webDist, 'index.html');
      if (fs.existsSync(indexHtml)) res.sendFile(indexHtml);
      else next();
    });
  } else {
    app.get('/', (req, res) => {
      res.send(
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>宙斯AIGC</title></head><body>' +
          '<h1>宙斯AIGC API</h1><p>后端已启动。请先构建前端：</p>' +
          '<pre>cd web &amp;&amp; pnpm install &amp;&amp; pnpm build</pre>' +
          '<p>然后将 <code>web/dist</code> 放到与 backend-node 同级的 <code>web/dist</code>，或访问 <a href="/health">/health</a> 检查接口。</p></body></html>'
      );
    });
  }

  app.use((req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API endpoint not found' });
    }
    res.status(404).send('Not Found');
  });

  app.use((err, req, res, next) => {
    log.errorw('Unhandled error', { error: err.message, path: req.path });
    if (!res.headersSent) {
      const isFileTooLarge = err.code === 'LIMIT_FILE_SIZE' || (err.message && err.message.includes('File too large'));
      const status = isFileTooLarge ? 413 : 500;
      const message = isFileTooLarge ? '图片大小不能超过 16MB，请压缩后重试' : (err.message || '服务器错误');
      res.status(status).json({ success: false, error: { code: isFileTooLarge ? 'FILE_TOO_LARGE' : 'INTERNAL_ERROR', message }, timestamp: new Date().toISOString() });
    }
  });

  return { app, config, db };
}

module.exports = { createApp };
