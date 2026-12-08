/* NorthAIGC 只读风格标签：各生成页顶部显示「当前风格：XXX · 16:9」
 * 风格在项目创建时定好，任何生成页面都不再让用户重复选风格。
 * 需要改风格请到项目中心 → 创作设定。
 */
(function () {
  'use strict';
  function css() {
    if (document.getElementById('sbadge-style')) return;
    var st = document.createElement('style');
    st.id = 'sbadge-style';
    st.textContent = [
      '.sbadge{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:4px 9px;border-radius:999px;',
      'background:var(--hb-glow,rgba(109,94,245,.10));border:1px solid var(--hb-border,rgba(27,27,47,.08));',
      'color:var(--hb-text-secondary,#666)!important;white-space:nowrap;cursor:default;line-height:1.3}',
      '.sbadge .dot{width:7px;height:7px;border-radius:50%;background:var(--hb-gradient-brand,linear-gradient(135deg,#6d5ef5,#5ad1e6));flex:none}',
      '.sbadge b{color:var(--hb-text,#1b1b2f)!important;font-weight:700}',
      '.sbadge:hover{border-color:var(--hb-primary,#6d5ef5)}',
    ].join('');
    document.head.appendChild(st);
  }
  function mount() {
    var pid = (document.querySelector('meta[name="workflow-project-id"]') || {}).content || '';
    if (!pid) {
      var q = new URLSearchParams(location.search);
      pid = q.get('projectId') || q.get('project_id') || '';
    }
    var anchor = document.getElementById('workflowNewProjectLink') || document.getElementById('newVideoProject');
    if (!pid || !anchor || document.getElementById('sbadge')) return;
    css();
    var el = document.createElement('span');
    el.id = 'sbadge';
    el.className = 'sbadge';
    el.title = '项目创作设定：风格与画幅在生成时自动应用，无需重复选择。修改请到项目中心 → 创作设定。';
    el.innerHTML = '<span class="dot"></span>当前风格：<b>…</b>';
    anchor.parentNode.insertBefore(el, anchor);
    fetch('/api/projects/' + encodeURIComponent(pid) + '/settings', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var c = d && d.creative;
        if (!c) return;
        var name = (c.style_snapshot && c.style_snapshot.name) || c.style_key || '默认';
        el.innerHTML = '<span class="dot"></span>当前风格：<b>' + String(name).replace(/[&<>"]/g, '') + '</b> · ' + String(c.aspect_ratio || '16:9');
      })
      .catch(function () { el.innerHTML = '<span class="dot"></span>当前风格：<b>默认</b>'; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
