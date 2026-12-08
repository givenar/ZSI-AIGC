'use strict';
const fs = require('fs');
const path = require('path');

const APP = '/opt/northaigc/app';
const NAAPI = path.join(APP, 'src/routes/naApi.js');
const CANVAS = path.join(APP, 'src/public/video-canvas.js');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupDir = `/opt/northaigc/backups/canvas-preupload-${stamp}`;
fs.mkdirSync(backupDir, { recursive: true });
fs.copyFileSync(NAAPI, path.join(backupDir, 'naApi.js'));
fs.copyFileSync(CANVAS, path.join(backupDir, 'video-canvas.js'));

let api = fs.readFileSync(NAAPI, 'utf8');
let js = fs.readFileSync(CANVAS, 'utf8');

if (api.includes("router.post('/media/cloudify'")) {
  console.log('ALREADY_PATCHED_API');
  process.exit(0);
}

const importNeedle = "  const imageClient = require('../services/imageClient');\n";
if (api.split(importNeedle).length - 1 !== 1) throw new Error('api import marker count bad');
api = api.replace(importNeedle, importNeedle + "  const { uploadToImageProxy } = require('../services/uploadService');\n");

const apiMarker = '  // ---------- 小说转剧本：本地队列 + 自有 LLM ----------';
if (api.split(apiMarker).length - 1 !== 1) throw new Error('api marker count bad');
const apiBlock = `  // ---------- 画布素材预上传：导入时先把参考图转成公网图床地址 ----------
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
    const dataMatch = /^data:([^;,]+);base64,([\\s\\S]+)$/i.exec(u);
    if (dataMatch) {
      try { return { buffer: Buffer.from(dataMatch[2], 'base64'), mime: dataMatch[1], key: '' }; }
      catch (_) { return null; }
    }
    let rel = '';
    try {
      const pathname = decodeURIComponent(new URL(u).pathname);
      const idx = pathname.indexOf('/static/');
      if (idx >= 0) rel = pathname.slice(idx + '/static/'.length).replace(/^\\/+/, '');
    } catch (_) {
      const idx = String(u).indexOf('/static/');
      if (idx >= 0) rel = String(u).slice(idx + '/static/'.length).split(/[?#]/)[0].replace(/^\\/+/, '');
    }
    if (rel) {
      for (const root of [imageStoragePaths().storageLocalPath, uploadDir]) {
        const fp = path.join(root, rel.split(/[?#]/)[0]);
        try {
          if (fs.existsSync(fp)) return { buffer: fs.readFileSync(fp), mime: cloudMimeFromPath(fp), key: rel };
        } catch (_) {}
      }
    }
    if (/^https?:\\/\\//i.test(u) && !isCloudProxyUrl(u)) {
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
  router.post('/media/cloudify', asyncRoute(async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];
    const results = [];
    for (const [pos, item] of rawItems.entries()) {
      const resultIndex = Number.isFinite(Number(item?.index)) ? Number(item.index) : pos;
      const raw = String(item?.url || (item?.assetId ? 'asset://' + item.assetId : '') || '').trim();
      if (!raw) { results.push({ index: resultIndex, url: '', error: '缺少素材地址' }); continue; }
      if (isCloudProxyUrl(raw)) { results.push({ index: resultIndex, url: raw, cached: true, skipped: true }); continue; }
      try {
        const resolved = absoluteMediaUrl(req, raw);
        const cacheKey = cloudCacheKey(raw, resolved);
        const cached = await imageClient.getProxyCacheValidated(db, cacheKey, log, 'canvas_preupload');
        if (cached) { results.push({ index: resultIndex, url: cached, cached: true }); continue; }
        const source = await resolveCloudifySource(req, raw);
        if (!source?.buffer?.length) throw new Error('素材文件不可读取');
        const proxyUrl = await uploadToImageProxy(source.buffer, source.mime, log,
          'canvas_preupload_' + Date.now() + '_' + resultIndex);
        if (!proxyUrl) throw new Error('图床上传失败');
        imageClient.setProxyCache(db, source.key || cacheKey, proxyUrl);
        results.push({ index: resultIndex, url: proxyUrl, cached: false });
      } catch (e) {
        results.push({ index: resultIndex, url: '', error: String(e?.message || e) });
      }
    }
    ok(res, { results });
  }));

`;
api = api.replace(apiMarker, apiBlock + apiMarker);
fs.writeFileSync(NAAPI, api);
console.log('NAAPI_PATCHED');

const jsAnchor = '  function referenceSyncFingerprint(refs) {';
if (js.split(jsAnchor).length - 1 !== 1) throw new Error('canvas helper marker count bad');
const jsHelper = `  const CANVAS_CLOUD_PROXY_RE = /^https?:\\/\\/imageproxy\\.zhongzhuan\\.chat\\/api\\/proxy\\/image\\//i;
  async function cloudifyCanvasImageRefs(refs, label = '参考图') {
    const pairs = [];
    (Array.isArray(refs) ? refs : []).forEach((ref) => {
      if (!ref || ref.kind !== 'image') return;
      const url = String(ref.url || '').trim();
      if (!url && !ref.assetId) return;
      if (CANVAS_CLOUD_PROXY_RE.test(url)) return;
      pairs.push({ ref, index: pairs.length });
    });
    if (!pairs.length) return 0;
    try {
      const data = await getJSON('/api/media/cloudify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: pairs.map(({ ref, index }) => ({
          index, url: ref.url || '', assetId: ref.assetId || '',
          referenceId: ref.referenceId || '', name: ref.name || '',
        })) }),
      });
      let changed = 0;
      (Array.isArray(data?.results) ? data.results : []).forEach((entry) => {
        const pair = pairs.find((p) => p.index === Number(entry?.index));
        if (!pair || !entry?.url) return;
        pair.ref.url = entry.url;
        pair.ref.thumbnailUrl = entry.url;
        pair.ref.cloudified = true;
        changed += 1;
      });
      if (changed) showToast(\`已将 \${changed} 个\${label}预上传到云端\`);
      return changed;
    } catch (error) {
      console.warn('[canvas] 素材预上传失败，保留原地址：', error);
      return 0;
    }
  }
  async function cloudifyCanvasNodes(nodes) {
    for (const node of (Array.isArray(nodes) ? nodes : [])) {
      const refs = Array.isArray(node?.mediaRefs) ? node.mediaRefs : [];
      if (!refs.length) continue;
      const changed = await cloudifyCanvasImageRefs(refs);
      if (changed && typeof node.importedRefsBaseline === 'string') {
        node.importedRefsBaseline = referenceSyncFingerprint(refs);
      }
    }
  }

`;
js = js.replace(jsAnchor, jsHelper + jsAnchor);

const stationAnchor = '        const refs = [station,...(node.mediaRefs || [])].map((ref,index) => ({...ref,order:index,primary:index===0,fileAlias:`文件${index+1}`}));';
if (js.split(stationAnchor).length - 1 !== 1) throw new Error('station anchor count bad');
js = js.replace(stationAnchor, stationAnchor + '\n        await cloudifyCanvasImageRefs(refs, \'站位图\');');

const importAnchor = '    if (replacement) return {preservedNodes, importedNodes, next};';
if (js.split(importAnchor).length - 1 !== 1) throw new Error('import anchor count bad');
js = js.replace(importAnchor, '    await cloudifyCanvasNodes(importedNodes);\n\n' + importAnchor);

fs.writeFileSync(CANVAS, js);
console.log('CANVAS_PATCHED');
console.log('BACKUP', backupDir);
