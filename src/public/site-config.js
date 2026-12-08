(function () {
  'use strict';
  // NorthAIGC 云端配置：后台「提示词 / 主题 / 风格 / 生成逻辑」在此落地到页面。
  var CLOUD_API = "/config/public";
  var CACHE_KEY = 'na_site_config_v3';
  var cssVarMap = {
    bg: ['--na-bg', '--studio-bg', '--canvas-bg', '--bg'],
    panel: ['--na-panel', '--studio-panel', '--panel', '--card'],
    panel2: ['--na-panel2', '--studio-panel-raised', '--canvas-panel', '--canvas-panel-strong', '--panel2', '--control-paper'],
    line: ['--na-line', '--studio-line', '--canvas-line', '--canvas-line-soft', '--line', '--control-edge'],
    text: ['--na-text', '--studio-text', '--canvas-text', '--text', '--control-ink'],
    muted: ['--na-muted', '--studio-muted', '--canvas-muted', '--muted'],
    accent: ['--na-accent', '--studio-accent', '--canvas-accent', '--accent', '--purple', '--gold'],
    accent2: ['--na-accent2', '--studio-accent-strong', '--accent2', '--purple2'],
    // 全局主色调：覆盖主强调色；accent2 仍可单独设置副强调色。
    mainColor: ['--na-accent', '--studio-accent', '--canvas-accent', '--accent', '--purple', '--gold'],
    selectionBg: ['--na-selection-bg'],
    selectionText: ['--na-selection-text'],
    canvasWorkspace: ['--canvas-workspace-bg'],
    canvasCardBg: ['--canvas-node-bg'],
    canvasCardText: ['--canvas-node-text'],
    radius: ['--studio-radius'],
  };
  // 浅色模式的纸白盘：背景/文字保持可读，强调色由后台主色调决定。
  var LIGHT_VARS = {
    '--na-bg': '#f5f7fc', '--studio-bg': '#f5f7fc', '--canvas-bg': '#f5f7fc', '--bg': '#f5f7fc',
    '--na-panel': '#ffffff', '--studio-panel': '#ffffff', '--panel': '#ffffff', '--card': '#ffffff',
    '--na-panel2': '#eef1f8', '--studio-panel-raised': '#eef1f8', '--canvas-panel': '#eef1f8',
    '--canvas-panel-strong': '#eef1f8', '--panel2': '#eef1f8', '--control-paper': '#eef1f8',
    '--na-line': '#dfe4f0', '--studio-line': '#dfe4f0', '--canvas-line': '#dfe4f0',
    '--canvas-line-soft': '#dfe4f0', '--line': '#dfe4f0', '--control-edge': '#dfe4f0',
    '--na-text': '#1b2240', '--studio-text': '#1b2240', '--canvas-text': '#1b2240',
    '--text': '#1b2240', '--control-ink': '#1b2240',
    '--na-muted': '#68729a', '--studio-muted': '#68729a', '--canvas-muted': '#68729a', '--muted': '#68729a',
    '--canvas-workspace-bg': '#f5f7fc', '--canvas-node-bg': '#ffffff', '--canvas-node-text': '#1b2240',
  };

  function safeColor(v) {
    return /^#[0-9a-fA-F]{3,8}$/.test(String(v || '')) ? String(v) : '';
  }
  // 计算颜色亮度（0 黑 - 1 白），用于自动保证卡片文字与背景的对比度。
  function colorLum(v) {
    var hex = safeColor(v);
    if (!hex) return NaN;
    hex = hex.slice(1);
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    var r = parseInt(hex.slice(0, 2), 16) / 255;
    var g = parseInt(hex.slice(2, 4), 16) / 255;
    var b = parseInt(hex.slice(4, 6), 16) / 255;
    if ([r, g, b].some(function (n) { return !Number.isFinite(n); })) return NaN;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  // 首页氛围图：按当前主题把后台配置的图片挂到占位容器；无图则显示占位文案。
  function applyHomeHeroArt() {
    var art = document.getElementById('heroArt');
    if (!art || !window.__HB_HERO_ART__) return;
    var mode = document.documentElement.getAttribute('data-app-theme') === 'light' ? 'light' : 'dark';
    var url = window.__HB_HERO_ART__[mode];
    var img = art.querySelector('img');
    if (url) {
      if (!img) { img = document.createElement('img'); img.alt = ''; art.insertBefore(img, art.firstChild); }
      if (img.getAttribute('src') !== url) img.src = url;
      art.classList.add('has-image');
    } else {
      if (img) img.remove();
      art.classList.remove('has-image');
    }
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('na-theme-change', function () { applyHomeHeroArt(); });
  }

  function apply(d) {
    if (!d || !d.ok) return;
    window.NA_CONFIG = d;
    // 标记云端配色已就绪：主题切换脚本据此避免用内置深色盘覆盖后台配色。
    document.documentElement.dataset.naConfig = '1';
    window.NA_PROMPTS = d.prompts || {};
    window.NA_LOGIC = d.logic || {};
    window.NA_STYLES = (d.styles || []).filter(function (s) { return s.enabled !== false; });
    var t = d.theme || {};
    var mainColor = safeColor(t.mainColor) || safeColor(t.accent) || '';
    var vars = {};
    Object.keys(cssVarMap).forEach(function (k) {
      // 未单独设置主色调时，沿用旧的主色（accent）保持一致。
      var value = k === 'mainColor' ? mainColor : (t[k] || (k === 'accent2' ? mainColor : ''));
      if (!value) return;
      cssVarMap[k].forEach(function (name) { vars[name] = value; });
    });
    if (safeColor(t.canvasWorkspace)) {
      vars['--canvas-workspace-dot'] = 'rgba(255,255,255,.14)';
    }
    // 卡片背景偏暗但文字颜色也偏暗时，自动改为白字，避免“深色底深色字”看不清。
    var cardBgLum = colorLum(t.canvasCardBg);
    var cardTextLum = colorLum(t.canvasCardText || t.text);
    if (Number.isFinite(cardBgLum)) {
      var enoughContrast = Number.isFinite(cardTextLum) && Math.abs(cardBgLum - cardTextLum) >= 0.35;
      if (!enoughContrast) {
        vars['--canvas-node-text'] = cardBgLum < 0.45 ? '#f2f4f8' : '#1b2240';
      }
    }
    function decl(map, important) {
      var out = [];
      Object.keys(map).forEach(function (k) { out.push(k + ':' + map[k] + (important ? '!important' : '')); });
      return out.join(';');
    }
    var lines = [];
    // 全局 + 深色：后台配色优先。显式 !important 防止页面自身主题的更高优先级选择器覆盖。
    lines.push(':root{' + decl(vars, true) + '}');
    lines.push('html[data-app-theme="dark"]{' + decl(vars, true) + '}');
    // 浅色：纸白底 + 后台主色调，保证后台改主色在浅色模式同样可见。
    var lightVars = {};
    Object.keys(LIGHT_VARS).forEach(function (k) { lightVars[k] = LIGHT_VARS[k]; });
    cssVarMap.mainColor.forEach(function (k) {
      if (mainColor) lightVars[k] = mainColor;
    });
    if (safeColor(t.accent2)) {
      cssVarMap.accent2.forEach(function (k) { lightVars[k] = t.accent2; });
    }
    if (safeColor(t.selectionBg)) lightVars['--na-selection-bg'] = t.selectionBg;
    if (safeColor(t.selectionText)) lightVars['--na-selection-text'] = t.selectionText;
    if (t.radius) lightVars['--studio-radius'] = t.radius;
    lines.push('html[data-app-theme="light"]{' + decl(lightVars, true) + '}');
    // 选中文字颜色：后台可配置，必须与背景明显区分；此规则后置覆盖各页面旧 ::selection 样式。
    lines.push('::selection,body ::selection,body.mm-forest ::selection{background:' +
      (safeColor(t.selectionBg) || mainColor || '#7c3aed') + '!important;color:' +
      (safeColor(t.selectionText) || '#ffffff') + '!important}');
    if (t.font && String(t.font).trim()) {
      lines.push('body,button,input,select,textarea{font-family:' + String(t.font).replace(/[{};]/g, '') + '!important}');
    }
    // 首页独立设计变量（--hb-*）：深色工作台默认 + 浅色主题，均可由后台 theme.home 覆盖。
    // 新结构：theme.home = { dark:{...}, light:{...} }；字段与 index.html 的 --hb-* 一一对应。
    // 登录后的工作台首页走 /home（公开落地页才是 /），两处都要注入首页氛围图。
    var path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/' || path === '/index.html' || path === '/home' || path === '/home/index.html') {
      var HB_DARK = {
        bg: '#0B0B10', bgElevated: '#14141C', bgInput: '#101018',
        border: 'rgba(255,255,255,.08)', borderHover: 'rgba(139,124,255,.5)',
        text: '#F4F4F8', textSecondary: '#A8A8B8', textMuted: '#6E6E80',
        primary: '#8B7CFF', primaryHover: '#7A6AF5', accent: '#5AD1E6',
        gradientFrom: '#8B7CFF', gradientTo: '#5AD1E6',
        shadow: '0 8px 30px rgba(0,0,0,.35)', glow: 'rgba(139,124,255,.12)',
        onPrimary: '#FFFFFF', heroArt: '/assets/home-hero-dark.png'
      };
      var HB_LIGHT = {
        bg: '#F7F6FB', bgElevated: '#FFFFFF', bgInput: '#FFFFFF',
        border: 'rgba(27,27,47,.08)', borderHover: 'rgba(109,94,245,.5)',
        text: '#1B1B2F', textSecondary: '#55556B', textMuted: '#8A8AA0',
        primary: '#6D5EF5', primaryHover: '#5A4BE0', accent: '#7FD6D0',
        gradientFrom: '#6D5EF5', gradientTo: '#7FD6D0',
        shadow: '0 8px 30px rgba(109,94,245,.10)', glow: 'rgba(109,94,245,.10)',
        onPrimary: '#FFFFFF', heroArt: '/assets/home-hero.png'
      };
      function safeCss(v) {
        var s = String(v || '');
        if (!s || /[;{}<>]/.test(s)) return '';
        return s;
      }
      function safeImage(v) {
        var s = String(v || '').trim();
        return /^(https?:\/\/|\/|\.\/|data:image\/)/i.test(s) && !/[;{}<>\s]/.test(s) ? s : '';
      }
      var homeCfg = (t.home && typeof t.home === 'object') ? t.home : {};
      ['dark', 'light'].forEach(function (mode) {
        var base = mode === 'dark' ? HB_DARK : HB_LIGHT;
        var group = (homeCfg[mode] && typeof homeCfg[mode] === 'object') ? homeCfg[mode] : {};
        Object.keys(base).forEach(function (k) {
          var v = group[k];
          if (v == null || v === '') return;
          if (k === 'heroArt') { var u = safeImage(v); if (u) base.heroArt = u; return; }
          if (k === 'shadow' || k === 'border' || k === 'borderHover' || k === 'glow') {
            var sv = safeCss(v); if (sv) base[k] = sv;
          } else if (safeColor(v)) base[k] = v;
        });
      });
      // 无新结构时，用旧的扁平字段回填（向后兼容旧后台配置），但保留合理默认。
      if (!homeCfg.dark && !homeCfg.light) {
        var old = homeCfg;
        if (safeColor(old.cardBg)) { HB_DARK.bgElevated = HB_LIGHT.bgElevated = old.cardBg; }
        if (safeColor(old.glow)) { HB_DARK.glow = old.glow; }
        if (safeColor(old.btnFrom)) { HB_DARK.gradientFrom = old.btnFrom; HB_LIGHT.gradientFrom = old.btnFrom; }
        if (safeColor(old.btnTo)) { HB_DARK.gradientTo = old.btnTo; HB_LIGHT.gradientTo = old.btnTo; }
        if (safeColor(old.eyebrow)) { HB_DARK.primary = old.eyebrow; HB_LIGHT.primary = old.eyebrow; }
      }
      function hbDecl(map) {
        var m = {
          '--hb-bg': map.bg, '--hb-bg-elevated': map.bgElevated, '--hb-bg-input': map.bgInput,
          '--hb-border': map.border, '--hb-border-hover': map.borderHover,
          '--hb-text': map.text, '--hb-text-secondary': map.textSecondary, '--hb-text-muted': map.textMuted,
          '--hb-primary': map.primary, '--hb-primary-hover': map.primaryHover, '--hb-accent': map.accent,
          '--hb-gradient-brand': 'linear-gradient(135deg,' + map.gradientFrom + ',' + map.gradientTo + ')',
          '--hb-shadow-card': map.shadow, '--hb-glow': map.glow,
          '--hb-on-primary': map.onPrimary
        };
        return decl(m, true);
      }
      lines.push('html[data-app-theme="dark"]{' + hbDecl(HB_DARK) + '}');
      lines.push('html[data-app-theme="light"]{' + hbDecl(HB_LIGHT) + '}');
      // 氛围图按当前主题挂载：后台配置驱动，随主题切换即时更新。
      window.__HB_HERO_ART__ = { dark: HB_DARK.heroArt, light: HB_LIGHT.heroArt };
      applyHomeHeroArt();
    }
    var old = document.getElementById('naThemeOverride');
    if (old) old.remove();
    var style = document.createElement('style');
    style.id = 'naThemeOverride';
    style.textContent = lines.join('');
    document.head.appendChild(style);

    // 风格下拉显示名跟随后台配置（value 不变，不影响已有数据）
    var byValue = {};
    (window.NA_STYLES || []).forEach(function (s) { byValue[s.value] = s; });
    document.querySelectorAll('option').forEach(function (o) {
      var s = byValue[o.value];
      if (s && (s.name || s.zh)) o.textContent = s.name || s.zh;
    });
  }

  function applyCached() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (raw) apply(JSON.parse(raw));
    } catch (_) {}
  }
  function store(d) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyCached);
  } else { applyCached(); }

  fetch(CLOUD_API, { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) { if (d && d.ok) { store(d); apply(d); } })
    .catch(function () { /* 云端不可达时保留内置样式，不影响页面使用 */ });
})();
