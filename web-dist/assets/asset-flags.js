/**
 * 资产卡片提示标签（服务端已在 /api/extracted-assets 返回标记字段，前端打包产物无法重建，
 * 这里用运行时脚本把标记渲染成卡片上的小标签；不改动任何资产数据，只做展示）。
 * - desc_flagged / prompt_cleaned_text：描述含场景/动作，已清理（可展开看被剔除的内容）
 * - base_updated_hint：主版已更新，建议重新生成
 */
(function () {
  'use strict';
  if (window.__assetFlagsLoaded) return;
  window.__assetFlagsLoaded = true;

  var byName = Object.create(null);
  var pending = false;

  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, '').trim(); }

  function remember(list) {
    byName = Object.create(null);
    (list || []).forEach(function (a) { if (a && a.name) byName[norm(a.name)] = a; });
  }

  // 复用页面自己的请求，避免再猜 projectId / 再打一次接口
  var rawFetch = window.fetch;
  if (rawFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var p = rawFetch.apply(this, arguments);
      try {
        if (url.indexOf('/api/extracted-assets') >= 0) {
          p.then(function (r) {
            try {
              r.clone().json().then(function (j) {
                if (Array.isArray(j)) { remember(j); schedule(); }
              }).catch(function () {});
            } catch (e) {}
          }).catch(function () {});
        }
      } catch (e) {}
      return p;
    };
  }

  // 页面用的是 axios，拦不到 fetch；直接从路由 /drama/:id/assets 取项目 id 再查一次资产表
  var lastPid = '';
  function loadByRoute() {
    var m = String(location.pathname || '').match(/\/drama\/([^/]+)\/assets/);
    if (!m) return;
    var pid = decodeURIComponent(m[1]);
    if (!pid || pid === lastPid) return;
    lastPid = pid;
    rawFetch('/api/extracted-assets?projectId=' + encodeURIComponent(pid), { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (Array.isArray(j)) { remember(j); schedule(); } })
      .catch(function () {});
  }
  ['pushState', 'replaceState'].forEach(function (k) {
    var orig = history[k];
    if (typeof orig !== 'function') return;
    history[k] = function () {
      var r = orig.apply(this, arguments);
      setTimeout(loadByRoute, 300);
      return r;
    };
  });
  window.addEventListener('popstate', function () { setTimeout(loadByRoute, 300); });

  function chip(text, tone, onClick, title) {
    var s = document.createElement('span');
    s.className = 'asset-flag';
    s.textContent = text;
    s.title = title || text;
    s.style.cssText = [
      'display:inline-block', 'margin-left:6px', 'padding:1px 6px', 'border-radius:9px',
      'font-size:11px', 'line-height:16px', 'cursor:' + (onClick ? 'pointer' : 'default'),
      'white-space:nowrap', 'vertical-align:middle',
      tone === 'warn'
        ? 'background:rgba(245,158,11,.16);color:#d97706;border:1px solid rgba(245,158,11,.35)'
        : 'background:rgba(59,130,246,.14);color:#2563eb;border:1px solid rgba(59,130,246,.32)'
    ].join(';');
    if (onClick) s.addEventListener('click', function (ev) { ev.stopPropagation(); onClick(s); });
    return s;
  }

  function detailBox(asset) {
    var box = document.createElement('div');
    box.className = 'asset-flag-detail';
    box.style.cssText = 'display:none;margin-top:6px;padding:6px 8px;border-radius:6px;' +
      'background:rgba(0,0,0,.04);font-size:11px;line-height:16px;color:#666;white-space:pre-wrap;word-break:break-all';
    var removed = asset.prompt_cleaned_removed || (asset.prompt_cleanup && asset.prompt_cleanup.removed) || [];
    var original = (asset.prompt_cleanup && (asset.prompt_cleanup.original || asset.prompt_cleanup.raw)) || '';
    var lines = [];
    var kept = asset.image_prompt || asset.desc || '';
    if (kept) lines.push('清理后：' + kept);
    if (removed && removed.length) lines.push('已剔除：' + removed.join('；'));
    else if (original) lines.push('原文：' + original);
    box.textContent = lines.join('\n') || '无更多明细';
    return box;
  }

  function decorate(card) {
    if (!card || card.__assetFlagDone) return;
    var nameEl = card.querySelector('.asset-name');
    if (!nameEl) return;
    var asset = byName[norm(nameEl.textContent)];
    if (!asset) return;
    var needClean = !!(asset.desc_flagged || asset.prompt_cleaned_text);
    var needBase = !!asset.base_updated_hint;
    if (!needClean && !needBase) return;

    card.__assetFlagDone = true;
    var body = card.querySelector('.asset-body') || nameEl.parentNode;

    if (needClean) {
      var box = detailBox(asset);
      var b1 = chip('已清理场景/动作描述', 'warn', function () {
        box.style.display = box.style.display === 'none' ? 'block' : 'none';
      }, '描述里曾包含场景/动作/台词，生图时已剔除，点开查看');
      nameEl.appendChild(b1);
      body.appendChild(box);
    }
    if (needBase) {
      nameEl.appendChild(chip('主版已更新，建议重新生成', 'info', null, asset.base_updated_hint));
    }
  }

  function scan() {
    var cards = document.querySelectorAll('.asset-card');
    for (var i = 0; i < cards.length; i++) decorate(cards[i]);
  }

  function schedule() {
    if (pending) return;
    pending = true;
    (window.requestAnimationFrame || window.setTimeout)(function () {
      pending = false;
      try { scan(); } catch (e) {}
    }, 60);
  }

  function start() {
    loadByRoute();
    schedule();
    setTimeout(loadByRoute, 1500);
    setTimeout(function () { schedule(); }, 2500);
    try {
      var mo = new MutationObserver(function () { schedule(); });
      mo.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();