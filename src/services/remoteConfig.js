'use strict';
/**
 * NorthAIGC 配置中心客户端。
 * 后台（NorthAdmin）把提示词/风格/主题/生成逻辑写到 CloudBase，主站在这里读取并缓存。
 * 读取失败时全部回退到代码内置默认值，绝不影响生成链路。
 */
const API = process.env.NA_CONFIG_API ||
  'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com/config/public';
const TTL_MS = 60000;

let cache = null;
let lastTry = 0;
let timer = null;

async function refresh(force) {
  if (!force && cache && Date.now() - lastTry < TTL_MS) return cache;
  lastTry = Date.now();
  try {
    const r = await fetch(API, { signal: AbortSignal.timeout(10000) });
    const d = await r.json();
    if (r.ok && d && d.ok !== false) cache = d;
  } catch (_) { /* 云端不可达：保留上一次缓存或空配置 */ }
  return cache;
}

function init() {
  refresh(true);
  if (!timer) {
    timer = setInterval(() => refresh(true), TTL_MS);
    if (timer.unref) timer.unref();
  }
}

function getPrompt(code, fallback) {
  const v = cache?.prompts?.[code];
  return v === undefined || v === null || v === '' ? fallback : String(v);
}
function getTemplate(type, fallback) {
  return getPrompt('asset_image_' + type, fallback);
}
function getStylePreset(value) {
  const s = (cache?.styles || []).find(x => x.value === value && x.enabled !== false);
  return s ? { zh: s.zh || s.name || value, en: s.en || '' } : null;
}
function getLogic(path, fallback) {
  let v = cache?.logic;
  for (const k of String(path || '').split('.')) {
    if (v == null || typeof v !== 'object') return fallback;
    v = v[k];
  }
  return v === undefined || v === null || v === '' ? fallback : v;
}

module.exports = { init, refresh, getPrompt, getTemplate, getStylePreset, getLogic,
  get cache() { return cache; } };
