'use strict';
/**
 * 参考图预检与「模型读取版」转码（2026-12-18 R8）。
 *
 * 背景：MiniMax-H3 提交 `content[N].image_url: media metadata is invalid`，
 * 实际是参考图地址不可读（如 `reference://ref_x` 被拼成 https 链接）或格式/尺寸不被上游接受。
 * 这里统一做：真实下载 → 魔数/尺寸/体积/可解码校验 → 不合格时转码出一份「模型读取版」
 * （JPEG、sRGB、去 alpha/EXIF、必要时缩小或补边，不裁切），原图不动。
 *
 * 所有传参考图的入口（视频、站位图、变体、图片生成）共用本模块，不各写一份。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let sharp = null;
try { sharp = require('sharp'); } catch (_) { sharp = null; }

const DEFAULT_IMAGE_LIMITS = {
  formats: ['JPEG', 'PNG', 'WEBP'],
  min_edge: 64,
  max_edge: 4096,
  ratio_min: 0.2,
  ratio_max: 5,
  max_bytes: 10 * 1024 * 1024,
};

// 解码像素上限：服务器只有 2GB 内存，过大的图直接判「过大不可用」，避免 OOM。
const MAX_INPUT_PIXELS = 60 * 1000 * 1000;
const MAX_READ_BYTES = 25 * 1024 * 1024;

/** 真实魔数识别（不信扩展名与 Content-Type） */
function magicFormat(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'JPEG';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'PNG';
  const head = buf.slice(0, 12).toString('ascii');
  if (head.startsWith('GIF8')) return 'GIF';
  if (head.startsWith('RIFF') && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'WEBP';
  if (head.length >= 8 && head.slice(4, 8) === 'ftyp') {
    const brand = buf.slice(8, 12).toString('ascii').toLowerCase();
    if (brand.startsWith('avif')) return 'AVIF';
    if (/^(heic|heix|hevc|hevx|mif1|msf1)/.test(brand)) return 'HEIC';
  }
  if (head.slice(0, 2) === 'BM') return 'BMP';
  const text = buf.slice(0, 200).toString('utf8').replace(/^\uFEFF/, '');
  if (/^\s*<(!doctype|html|head|body|script)/i.test(text) || /<html[\s>]/i.test(text)) return 'HTML';
  return '';
}

function extOf(format) {
  return { JPEG: '.jpg', PNG: '.png', WEBP: '.webp', GIF: '.gif', BMP: '.bmp', AVIF: '.avif', HEIC: '.heic' }[format] || '';
}

/** 站内 /static 直接读盘，外部 URL 走 HTTP（限时 + 限体积） */
async function readBytes(url, opts = {}) {
  const u = String(url || '').trim();
  if (!u) throw new Error('素材地址为空');
  const staticRoots = Array.isArray(opts.staticRoots) ? opts.staticRoots.filter(Boolean) : [];
  const maxBytes = Number(opts.maxBytes) || 40 * 1024 * 1024;
  const timeoutMs = Number(opts.timeoutMs) || 20000;
  const marker = '/static/';
  const idx = u.indexOf(marker);
  if (idx >= 0) {
    const rel = decodeURIComponent(u.slice(idx + marker.length).split('?')[0].split('#')[0]);
    for (const root of staticRoots) {
      const base = path.resolve(root);
      const candidate = path.resolve(base, rel);
      if (!candidate.startsWith(base + path.sep)) continue;
      if (!fs.existsSync(candidate)) continue;
      const stat = fs.statSync(candidate);
      if (stat.size > maxBytes) throw new Error(`文件过大（${Math.round(stat.size / 1024 / 1024)}MB）`);
      return fs.readFileSync(candidate);
    }
    throw new Error('站内静态文件不存在（可能已过期或被清理）');
  }
  if (!/^https?:\/\//i.test(u)) throw new Error('不是可读取的素材地址');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(u, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`文件过大（${Math.round(buf.length / 1024 / 1024)}MB）`);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

/** 真实解码校验（格式/宽高/体积/可解码/是否 HTML） */
async function probeImage(buffer) {
  const out = { format: magicFormat(buffer), bytes: buffer ? buffer.length : 0, width: 0, height: 0, decodable: false };
  if (!buffer || !buffer.length) return out;
  if (sharp) {
    try {
      const meta = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
      out.width = Number(meta.width) || 0;
      out.height = Number(meta.height) || 0;
      out.hasAlpha = !!meta.hasAlpha;
      out.space = String(meta.space || '');
      out.orientation = Number(meta.orientation) || 1;
      out.decodable = !!(out.width && out.height);
      if (!out.format && meta.format) out.format = String(meta.format).toUpperCase();
    } catch (e) {
      out.error = e.message;
    }
  }
  return out;
}

function ratioOf(p) {
  return p && p.width && p.height ? p.width / p.height : 0;
}

/** 返回需要转码的原因；空串表示无需转码 */
function issueOf(probe, limits = {}) {
  const L = { ...DEFAULT_IMAGE_LIMITS, ...limits };
  const formats = (L.formats || []).map((x) => String(x).toUpperCase());
  if (!probe.bytes) return '文件为 0 字节';
  if (probe.format === 'HTML') return '链接返回的是网页而不是图片';
  if (!probe.format) return '无法识别的图片格式';
  if (!probe.decodable) return `图片无法解码${probe.error ? '（' + probe.error + '）' : ''}`;
  if (formats.length && !formats.includes(probe.format)) return `格式 ${probe.format} 不在该模型允许范围（${formats.join('/')}）`;
  // 统一转成「模型读取版」的三种情况：非 JPEG/PNG、带透明通道、非 sRGB。
  // 这三类上游最容易报 media metadata is invalid，宁可转码也不赌。
  if (!['JPEG', 'PNG'].includes(probe.format)) return `格式 ${probe.format} 需要转成 JPEG 再提交`;
  if (probe.hasAlpha) return '带透明通道，需要转成不带 alpha 的 JPEG';
  if (probe.space && !/srgb|grey|gray/i.test(String(probe.space))) return `色彩空间 ${probe.space} 需要转成 sRGB`;
  const ratio = ratioOf(probe);
  if (Math.min(probe.width, probe.height) < Number(L.min_edge || 1)) return `尺寸过小（${probe.width}×${probe.height}）`;
  if (Math.max(probe.width, probe.height) > Number(L.max_edge || 100000)) return `尺寸过大（${probe.width}×${probe.height}）`;
  if (ratio && (ratio < Number(L.ratio_min || 0) || ratio > Number(L.ratio_max || 1000))) return `长宽比 ${ratio.toFixed(2)} 超出范围`;
  if (probe.bytes > Number(L.max_bytes || Infinity)) return `体积 ${(probe.bytes / 1024 / 1024).toFixed(1)}MB 超过上限`;
  return '';
}

function clampRatio(w, h, L) {
  const r = w / h;
  if (r < L.ratio_min) return { w: Math.round(h * L.ratio_min), h, pad: true };
  if (r > L.ratio_max) return { w, h: Math.round(w / L.ratio_max), pad: true };
  return { w, h, pad: false };
}

/**
 * 生成「模型读取版」：JPEG / sRGB / 去 alpha 与 EXIF / 必要时缩小或补边（不裁切）。
 * 保存为站内 /static 文件，返回可读 URL；原图完全不动。
 */
async function toModelReadable(buffer, probe, limits, opts = {}) {
  const L = { ...DEFAULT_IMAGE_LIMITS, ...limits };
  if (!sharp) throw new Error('服务器缺少图片转码能力');
  const uploadDir = opts.uploadDir;
  if (!uploadDir) throw new Error('缺少转码输出目录');
  const maxEdge = Math.max(256, Number(L.max_edge) || 4096);
  let w = probe.width || 0;
  let h = probe.height || 0;
  if (!w || !h) { const meta = await sharp(buffer).metadata(); w = meta.width; h = meta.height; }
  if (Math.max(w, h) > maxEdge) {
    const scale = maxEdge / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }
  if (Math.min(w, h) < Number(L.min_edge || 64)) {
    const scale = Number(L.min_edge || 64) / Math.min(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  const target = clampRatio(w, h, L);
  let img = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .flatten({ background: '#ffffff' })
    .toColorspace('srgb')
    .resize(target.w, target.h, {
      fit: target.pad ? 'contain' : 'inside',
      background: '#ffffff',
      withoutEnlargement: !target.pad,
    });
  const outBuf = await img.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
  fs.mkdirSync(uploadDir, { recursive: true });
  const name = 'refx_' + crypto.createHash('sha1').update(outBuf).digest('hex').slice(0, 16) + '.jpg';
  const file = path.join(uploadDir, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, outBuf);
  return {
    url: '/static/' + name, format: 'JPEG', bytes: outBuf.length,
    width: target.w, height: target.h, padded: target.pad,
  };
}

/**
 * 入口：批量预检 + 必要时转码。
 * items: [{ raw, alias, name }]，raw 必须是已解析好的可读地址（reference://、asset:// 由调用方解析）。
 * @returns {{ok:boolean, refs:Array, issues:Array, limits:object, records:Array}}
 */
async function prepareImages(items, opts = {}) {
  const L = { ...DEFAULT_IMAGE_LIMITS, ...(opts.limits || {}) };
  const list = Array.isArray(items) ? items : [];
  const refs = [];
  const records = [];
  const issues = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i] || {};
    const alias = String(item.alias || `文件${i + 1}`);
    const name = String(item.name || '');
    const raw = String(item.raw || '').trim();
    const base = { index: i, alias, name, original_url: raw };
    if (!raw) {
      issues.push({ ...base, reason: '素材地址为空（参考图未生成或未就绪）', fix: '重新生成该参考图，或移除这条参考后继续' });
      records.push({ ...base, ok: false, reason: 'empty' });
      continue;
    }
    let buf = null;
    try {
      const readCap = Math.min(MAX_READ_BYTES, Math.max(Number(L.max_bytes) * 3 || 0, 20 * 1024 * 1024));
      buf = await readBytes(raw, { staticRoots: opts.staticRoots, maxBytes: readCap, timeoutMs: opts.timeoutMs });
    } catch (e) {
      issues.push({ ...base, reason: '参考图无法读取：' + (e.message || e), fix: '检查素材是否已生成成功，或替换素材' });
      records.push({ ...base, ok: false, reason: 'unreadable', error: e.message });
      continue;
    }
    const probe = await probeImage(buf);
    const issue = issueOf(probe, L);
    if (!issue) {
      refs.push({ url: raw, original_url: raw, alias, name, index: i, transcoded: false, probe });
      records.push({ ...base, ok: true, probe });
      continue;
    }
    // 能转码的就转码；转码失败才拦截
    try {
      const fixed = await toModelReadable(buf, probe, L, { uploadDir: opts.uploadDir });
      refs.push({
        url: fixed.url, original_url: raw, alias, name, index: i, transcoded: true,
        transcode_reason: issue, probe, fixed,
      });
      records.push({ ...base, ok: true, transcoded: true, reason: issue, probe, fixed });
    } catch (e) {
      issues.push({ ...base, reason: `${issue}，且自动转码失败：${e.message || e}`, fix: '换一张素材，或先在图片编辑里另存为 JPG/PNG 后重试' });
      records.push({ ...base, ok: false, reason: issue, error: e.message, probe });
    }
  }
  return { ok: issues.length === 0, refs, issues, limits: L, records };
}

/** 按上游错误定位出错参考图：`content[N].image_url` → refs[N-1]（content[0] 是文本） */
function refIndexFromError(message) {
  const m = /content\[(\d+)\]/i.exec(String(message || ''));
  if (!m) return -1;
  const idx = Number(m[1]) - 1;
  return Number.isFinite(idx) && idx >= 0 ? idx : -1;
}

module.exports = {
  DEFAULT_IMAGE_LIMITS, magicFormat, extOf, readBytes, probeImage, issueOf,
  toModelReadable, prepareImages, refIndexFromError, clampRatio,
};
