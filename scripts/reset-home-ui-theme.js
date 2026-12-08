'use strict';
/**
 * 首页 UI 重构配套：把云端 theme KV 重置为「电影感深色工作台」默认配色。
 * - 新增 theme.home = { dark:{...}, light:{...} }，字段对应前端 --hb-* 变量。
 * - 修正全局 theme 里明显错误的值（bg 纯黑 / muted 红色），保留 font/radius。
 * 用法：node scripts/reset-home-ui-theme.js
 */
const API = process.env.NA_CONFIG_API ||
  'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com/config';
const KEY = process.env.NA_CONFIG_KEY || '169c0f307014235522c98ea24a8bc09e3c276d4d83101c99';

const HOME_DARK = {
  bg: '#0B0B10', bgElevated: '#14141C', bgInput: '#101018',
  border: 'rgba(255,255,255,0.08)', borderHover: 'rgba(139,124,255,0.5)',
  text: '#F4F4F8', textSecondary: '#A8A8B8', textMuted: '#6E6E80',
  primary: '#8B7CFF', primaryHover: '#7A6AF5', accent: '#5AD1E6',
  gradientFrom: '#8B7CFF', gradientTo: '#5AD1E6',
  shadow: '0 8px 30px rgba(0,0,0,0.35)', glow: 'rgba(139,124,255,0.12)',
  onPrimary: '#FFFFFF', heroArt: '',
};
const HOME_LIGHT = {
  bg: '#F7F6FB', bgElevated: '#FFFFFF', bgInput: '#FFFFFF',
  border: 'rgba(27,27,47,0.08)', borderHover: 'rgba(109,94,245,0.5)',
  text: '#1B1B2F', textSecondary: '#55556B', textMuted: '#8A8AA0',
  primary: '#6D5EF5', primaryHover: '#5A4BE0', accent: '#7FD6D0',
  gradientFrom: '#6D5EF5', gradientTo: '#7FD6D0',
  shadow: '0 8px 30px rgba(109,94,245,0.10)', glow: 'rgba(109,94,245,0.10)',
  onPrimary: '#FFFFFF', heroArt: '',
};

async function getKv(key) {
  const r = await fetch(API + '/admin/kv', { headers: { 'x-config-key': KEY } });
  const d = await r.json();
  const items = d.items || d.data?.items || [];
  return items.find((x) => x.key === key) || null;
}
async function post(path, body) {
  const r = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-config-key': KEY },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

(async () => {
  const row = await getKv('theme');
  const t = (row && row.value && typeof row.value === 'object') ? { ...row.value } : {};
  // 修正明显错误的全局值：默认深色工作台的全局盘（其它页面仍可用其 --na-* 变量）。
  const fixes = {
    bg: '#0B0B10', panel: '#14141C', panel2: '#1B1B26',
    line: 'rgba(255,255,255,0.08)', text: '#F4F4F8', muted: '#A8A8B8',
    accent: '#8B7CFF', accent2: '#5AD1E6',
  };
  Object.assign(t, fixes);
  // 不覆盖用户已有的字体/圆角；缺省时给合理值。
  if (!t.font) t.font = 'Inter, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
  if (!t.radius) t.radius = '10px';
  t.home = { dark: HOME_DARK, light: HOME_LIGHT };
  await post('/admin/kv', {
    key: 'theme', value: t,
    description: '界面主题：字体、背景、色调、主色调、选中文字、首页区域',
    updated_by: 'ui-refactor',
  });
  console.log('HOME_THEME_RESET_OK');
  console.log(JSON.stringify({ bg: t.bg, muted: t.muted, accent: t.accent, homeKeys: Object.keys(t.home) }, null, 2));
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
