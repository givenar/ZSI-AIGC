/* 主题首帧引导：必须在 <head> 顶部【同步】加载，不能加 defer/async。
 * 主题属性和配色变量过去由 theme-toggle.js（defer）在解析完成后注入，
 * 浏览器会先用默认深色绘制一帧，浅色用户切页时看到深色闪烁。
 * 这里在首次绘制前同步落好 data-app-theme 与基础配色变量，消除闪烁。
 * 云端配置加载后 site-config.js 会设置 data-na-config 并用后台配色覆盖，
 * 故这里的规则沿用 :not([data-na-config]) 条件，不与之冲突。
 */
(function () {
  'use strict';
  var root = document.documentElement;
  var mode = 'dark';
  try {
    var q = new URLSearchParams(location.search).get('appearance');
    var v = q || localStorage.getItem('na-theme-mode') || localStorage.getItem('dreamman-ink-theme') || 'dark';
    mode = v === 'light' ? 'light' : 'dark';
  } catch (e) {}
  root.dataset.appTheme = mode;
  root.dataset.inkTheme = mode;
  root.dataset.theme = mode;
  root.style.colorScheme = mode;

  var LIGHT = [
    '--na-bg:#f5f7fc;--na-panel:#ffffff;--na-panel2:#eef1f8;--na-line:#dfe4f0;',
    '--na-text:#1b2240;--na-muted:#68729a;--na-accent:#5b5bd6;--na-accent2:#8b5cf6;',
    '--bg:#f5f7fc;--panel:#ffffff;--panel2:#eef1f8;--line:#dfe4f0;',
    '--text:#1b2240;--muted:#68729a;--accent:#5b5bd6;--accent2:#8b5cf6;',
    '--purple:#5b5bd6;--purple2:#8b5cf6;--gold:#5b5bd6;--green:#0f9d58;--red:#e11d48;',
    '--canvas-workspace-bg:#f5f7fc;--canvas-workspace-dot:rgba(91,91,214,.14);',
    '--canvas-node-bg:#ffffff;--canvas-node-text:#1b2240;',
    '--studio-bg:#f5f7fc;--studio-panel:#ffffff;--studio-panel-raised:#eef1f8;',
    '--studio-line:#dfe4f0;--studio-text:#1b2240;--studio-muted:#68729a;',
    '--studio-accent:#5b5bd6;--studio-accent-strong:#8b5cf6;--studio-radius:10px;color-scheme:light'
  ].join('');
  var DARK = [
    '--na-bg:#0f1117;--na-panel:#181b24;--na-panel2:#222634;--na-line:#31384c;',
    '--na-text:#e8eaf2;--na-muted:#9da5bf;--na-accent:#8b7cf6;--na-accent2:#a78bfa;',
    '--bg:#0f1117;--panel:#181b24;--panel2:#222634;--line:#31384c;',
    '--text:#e8eaf2;--muted:#9da5bf;--accent:#8b7cf6;--accent2:#a78bfa;',
    '--purple:#8b7cf6;--purple2:#a78bfa;--gold:#8b7cf6;',
    '--canvas-workspace-bg:#0b0d12;--canvas-node-bg:#181b24;--canvas-node-text:#e8eaf2;',
    '--studio-bg:#0f1117;--studio-panel:#181b24;--studio-panel-raised:#222634;',
    '--studio-line:#31384c;--studio-text:#e8eaf2;--studio-muted:#9da5bf;',
    '--studio-accent:#8b7cf6;--studio-accent-strong:#a78bfa;color-scheme:dark'
  ].join('');
  var style = document.createElement('style');
  style.id = 'naThemeBootStyle';
  style.textContent = 'html[data-app-theme="light"]:not([data-na-config]){' + LIGHT + '}' +
    'html[data-app-theme="dark"]:not([data-na-config]){' + DARK + '}';
  (document.head || root).insertBefore(style, (document.head || root).firstChild);
})();
