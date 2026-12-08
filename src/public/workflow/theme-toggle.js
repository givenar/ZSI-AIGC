(() => {
  'use strict';
  // 前端浅色 / 深色主题切换。深色沿用管理后台「界面主题」下发的云端配色，
  // 浅色使用内置纸白配色；用户选择保存在本机，所有页面共享。
  var KEY = 'na-theme-mode';
  var LEGACY_KEY = 'dreamman-ink-theme';
  var root = document.documentElement;

  function normalize(v) { return v === 'light' ? 'light' : 'dark'; }
  function read(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function current() {
    var q = null;
    try { q = new URLSearchParams(location.search).get('appearance'); } catch (_) {}
    return normalize(q || read(KEY) || read(LEGACY_KEY) || 'dark');
  }
  function persist(mode) {
    try {
      localStorage.setItem(KEY, mode);
      localStorage.setItem(LEGACY_KEY, mode);
    } catch (_) {}
  }

  // 样式先落地，避免主题切换按钮出现时闪烁。
  var style = document.createElement('style');
  style.id = 'naThemeToggleStyle';
  style.textContent = [
    // 云端配置加载后，浅色盘也交给 site-config.js 统一生成，避免两套颜色互相覆盖。
    'html[data-app-theme="light"]:not([data-na-config]){',
    '--na-bg:#f5f7fc;--na-panel:#ffffff;--na-panel2:#eef1f8;--na-line:#dfe4f0;',
    '--na-text:#1b2240;--na-muted:#68729a;--na-accent:#5b5bd6;--na-accent2:#8b5cf6;',
    '--bg:#f5f7fc;--panel:#ffffff;--panel2:#eef1f8;--line:#dfe4f0;',
    '--text:#1b2240;--muted:#68729a;--accent:#5b5bd6;--accent2:#8b5cf6;',
    '--purple:#5b5bd6;--purple2:#8b5cf6;--gold:#5b5bd6;--green:#0f9d58;--red:#e11d48;',
    '--canvas-workspace-bg:#f5f7fc;--canvas-workspace-dot:rgba(91,91,214,.14);',
    '--canvas-node-bg:#ffffff;--canvas-node-text:#1b2240;',
    '--studio-bg:#f5f7fc;--studio-panel:#ffffff;--studio-panel-raised:#eef1f8;',
    '--studio-line:#dfe4f0;--studio-text:#1b2240;--studio-muted:#68729a;',
    '--studio-accent:#5b5bd6;--studio-accent-strong:#8b5cf6;--studio-radius:10px;',
    'color-scheme:light}',
    // 云端配置未加载时才使用内置深色盘；加载后由后台配置决定具体颜色。
    'html[data-app-theme="dark"]:not([data-na-config]){',
    '--na-bg:#0f1117;--na-panel:#181b24;--na-panel2:#222634;--na-line:#31384c;',
    '--na-text:#e8eaf2;--na-muted:#9da5bf;--na-accent:#8b7cf6;--na-accent2:#a78bfa;',
    '--bg:#0f1117;--panel:#181b24;--panel2:#222634;--line:#31384c;',
    '--text:#e8eaf2;--muted:#9da5bf;--accent:#8b7cf6;--accent2:#a78bfa;',
    '--purple:#8b7cf6;--purple2:#a78bfa;--gold:#8b7cf6;',
    '--canvas-workspace-bg:#0b0d12;--canvas-node-bg:#181b24;--canvas-node-text:#e8eaf2;',
    '--studio-bg:#0f1117;--studio-panel:#181b24;--studio-panel-raised:#222634;',
    '--studio-line:#31384c;--studio-text:#e8eaf2;--studio-muted:#9da5bf;',
    '--studio-accent:#8b7cf6;--studio-accent-strong:#a78bfa;color-scheme:dark}',
    // 默认选中色保证与深/浅背景都有区分；后台配置的值由 site-config.js 后置覆盖。
    '::selection{background:#7c3aed!important;color:#ffffff!important}',
    '#naThemeToggle{display:inline-flex;align-items:center;justify-content:center;gap:6px;',
    'margin-left:8px;padding:5px 11px;border:1px solid rgba(127,127,160,.45)!important;',
    'border-radius:999px;background:rgba(127,127,160,.16)!important;color:inherit!important;',
    'font:600 12px/1.2 inherit;white-space:nowrap;cursor:pointer;position:relative;z-index:10001;',
    'transition:background-color .16s ease,border-color .16s ease}',
    '#naThemeToggle:hover{background:rgba(127,127,160,.3)!important;border-color:rgba(127,127,160,.8)!important}',
    '#naThemeToggle .na-theme-icon{font-size:14px;line-height:1}',
    '#naThemeToggle.floating{position:fixed;top:12px;right:16px;margin:0;',
    'background:rgba(24,27,36,.9)!important;color:#fff!important;backdrop-filter:blur(8px);',
    'box-shadow:0 6px 20px rgba(0,0,0,.22)}',
    '@media(max-width:760px){#naThemeToggle .na-theme-label{display:none}}'
  ].join('');
  (document.head || root).appendChild(style);

  function updateButton() {
    var btn = document.getElementById('naThemeToggle');
    if (!btn) return;
    var mode = root.dataset.appTheme === 'light' ? 'light' : 'dark';
    btn.querySelector('.na-theme-icon').textContent = mode === 'dark' ? '\u263e' : '\u2600';
    btn.querySelector('.na-theme-label').textContent = mode === 'dark' ? '深色' : '浅色';
    var title = mode === 'dark' ? '切换到浅色主题' : '切换到深色主题';
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }

  function setMode(mode, save) {
    mode = normalize(mode);
    root.dataset.appTheme = mode;
    root.dataset.inkTheme = mode;
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    if (save) persist(mode);
    updateButton();
    try {
      window.dispatchEvent(new CustomEvent('na-theme-change', { detail: { theme: mode } }));
    } catch (_) {}
  }

  function ensureButton() {
    if (document.getElementById('naThemeToggle') || !document.body) return;
    var btn = document.createElement('button');
    btn.id = 'naThemeToggle';
    btn.type = 'button';
    btn.innerHTML = '<span class="na-theme-icon"></span><span class="na-theme-label"></span>';
    btn.addEventListener('click', function () {
      setMode(root.dataset.appTheme === 'light' ? 'dark' : 'light', true);
    });
    var host = document.querySelector('.top-nav') || document.querySelector('.na-top') ||
      document.querySelector('.top') || document.querySelector('header');
    if (host) {
      var brand = host.querySelector('.nav-brand,.brand,.logo');
      if (brand && brand.nextSibling) host.insertBefore(btn, brand.nextSibling);
      else host.appendChild(btn);
    } else {
      btn.classList.add('floating');
      document.body.appendChild(btn);
    }
    updateButton();
  }

  setMode(current(), false);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureButton);
  } else {
    ensureButton();
  }
  window.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === LEGACY_KEY) setMode(e.newValue, false);
  });
})();
