(function () {
  'use strict';
  if (window.__NA_SITE_FEEDBACK__) return;
  window.__NA_SITE_FEEDBACK__ = true;

  var CSS = [
    '.sf-launch{position:fixed;right:18px;bottom:18px;z-index:115;width:52px;height:52px;border-radius:50%;',
    'border:1px solid #dcd9ff;background:linear-gradient(135deg,#5b5bd6,#8b5cf6);color:#fff;cursor:pointer;',
    'box-shadow:0 8px 24px rgba(91,91,214,.32);display:grid;place-items:center}',
    '.sf-launch:hover{filter:brightness(1.06)}',
    '.sf-launch svg{width:24px;height:24px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.sf-panel{position:fixed;right:18px;bottom:82px;z-index:116;width:min(380px,calc(100vw - 36px));height:min(520px,calc(100vh - 110px));',
    'background:#fff;border:1px solid #dfe4f0;border-radius:16px;box-shadow:0 18px 60px rgba(30,36,80,.22);',
    'display:none;flex-direction:column;overflow:hidden;font:13px/1.5 "Microsoft YaHei UI",system-ui,sans-serif;color:#1b2240}',
    '.sf-panel.show{display:flex}',
    '.sf-head{padding:12px 14px;border-bottom:1px solid #edf0f7;display:flex;align-items:center;gap:9px;background:#fafaff}',
    '.sf-avatar{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#5b5bd6,#8b5cf6);color:#fff;',
    'display:grid;place-items:center;font-size:12px;font-weight:700}',
    '.sf-head b{display:block;font-size:14px}.sf-head small{display:block;color:#8790b0;font-size:11px}',
    '.sf-close{margin-left:auto;border:0;background:transparent;color:#8790b0;font-size:18px;cursor:pointer;line-height:1}',
    '.sf-body{flex:1;overflow-y:auto;padding:14px;background:#fbfcff}',
    '.sf-msg{margin-bottom:10px;display:flex;flex-direction:column;align-items:flex-start}',
    '.sf-msg.mine{align-items:flex-end}',
    '.sf-bubble{max-width:88%;padding:9px 12px;border-radius:12px;background:#fff;border:1px solid #e7eaf3;',
    'white-space:pre-wrap;word-break:break-word;box-shadow:0 2px 8px rgba(40,50,100,.04)}',
    '.sf-msg.mine .sf-bubble{background:#efedff;border-color:#ddd9ff}',
    '.sf-meta{font-size:11px;color:#9aa2bd;margin-top:4px}',
    '.sf-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px}',
    '.sf-chip{border:1px solid #dfe4f0;background:#fff;color:#5b5bd6;border-radius:999px;padding:5px 11px;cursor:pointer;font-size:12px}',
    '.sf-chip:hover,.sf-chip.on{border-color:#5b5bd6;background:#f1f0ff;font-weight:700}',
    '.sf-foot{border-top:1px solid #edf0f7;padding:10px 12px;background:#fff}',
    '.sf-foot textarea{width:100%;box-sizing:border-box;resize:none;height:62px;border:1px solid #dfe4f0;border-radius:10px;',
    'padding:9px 10px;outline:none;font:inherit;background:#fbfcff;color:#1b2240}',
    '.sf-foot textarea:focus{border-color:#5b5bd6;box-shadow:0 0 0 3px rgba(91,91,214,.1)}',
    '.sf-actions{display:flex;align-items:center;gap:8px;margin-top:8px}',
    '.sf-link{border:0;background:transparent;color:#5b5bd6;cursor:pointer;font-size:12px;padding:0}',
    '.sf-send{margin-left:auto;border:0;border-radius:9px;background:#5b5bd6;color:#fff;padding:7px 16px;cursor:pointer;font-size:12px;font-weight:700}',
    '.sf-send:disabled{background:#c7c9dd;cursor:default}',
    '.sf-item{border:1px solid #e7eaf3;border-radius:10px;padding:9px 11px;margin-bottom:8px;background:#fff;cursor:pointer}',
    '.sf-item:hover{border-color:#c9c4ff}',
    '.sf-item .t{display:flex;align-items:center;gap:8px;font-size:12px;color:#8790b0}',
    '.sf-item .c{margin-top:5px;white-space:pre-wrap;word-break:break-word}',
    '.sf-status{border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700}',
    '.sf-status.new{background:#fff4d6;color:#a86b00}.sf-status.processing{background:#e8efff;color:#3157c6}',
    '.sf-status.fixed{background:#e6f7ed;color:#177a45}.sf-status.ignored{background:#f0f1f5;color:#7b8196}',
    '.sf-empty{text-align:center;color:#9aa2bd;padding:20px 8px;font-size:12px}'
  ].join('');

  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  var CATS = [
    ['unreasonable', '不合理'],
    ['inconsistent', '不协调'],
    ['bug', 'Bug'],
    ['suggestion', '建议'],
    ['other', '其他'],
  ];
  var CAT_LABEL = {};
  CATS.forEach(function (x) { CAT_LABEL[x[0]] = x[1]; });
  var STATUS = {
    new: ['待处理', 'new'],
    processing: ['处理中', 'processing'],
    fixed: ['已修复', 'fixed'],
    ignored: ['已忽略', 'ignored'],
  };

  

  var state = { open: false, category: '', history: false, items: [], sending: false };
  var bodyEl = null;
  var footEl = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function visitorId() {
    var id = null;
    try { id = localStorage.getItem('na_feedback_visitor_id'); } catch (_) {}
    if (!id) {
      id = 'v_' + (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
      try { localStorage.setItem('na_feedback_visitor_id', id); } catch (_) {}
    }
    return id;
  }
  function projectId() {
    try {
      var q = new URLSearchParams(location.search);
      return q.get('projectId') || q.get('project_id') || window.__PROJECT_ID__ || '';
    } catch (_) { return ''; }
  }
  function request(url, method, data, withCred) {
    return fetch(url, {
      method: method || 'GET',
      credentials: withCred ? 'same-origin' : 'omit',
      headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().catch(function () { return {}; });
    }).then(function (d) {
      if (d.ok === false) throw new Error(d.error || '请求失败');
      return d;
    });
  }
  // 反馈统一走本站接口（与站点同域）；云端函数未部署时不再依赖外网，避免提交失败
  function api(path, method, data) {
    return request('/api' + path, method, data, true);
  }
  
  function msg(role, text, meta) {
    var wrap = document.createElement('div');
    wrap.className = 'sf-msg' + (role === 'me' ? ' mine' : '');
    var bubble = document.createElement('div');
    bubble.className = 'sf-bubble';
    bubble.textContent = text;
    wrap.appendChild(bubble);
    if (meta) {
      var m = document.createElement('div');
      m.className = 'sf-meta';
      m.textContent = meta;
      wrap.appendChild(m);
    }
    bodyEl.appendChild(wrap);
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }
  function chips() {
    var box = document.createElement('div');
    box.className = 'sf-chips';
    CATS.forEach(function (x) {
      var b = document.createElement('button');
      b.className = 'sf-chip' + (state.category === x[0] ? ' on' : '');
      b.textContent = x[1];
      b.onclick = function () {
        state.category = x[0];
        state.history = false;
        renderBody();
      };
      box.appendChild(b);
    });
    bodyEl.appendChild(box);
  }
  function renderBody() {
    if (!bodyEl) return;
    bodyEl.innerHTML = '';
    if (state.history) {
      var title = document.createElement('div');
      title.className = 'sf-meta';
      title.textContent = '我的反馈（最近 30 条）';
      bodyEl.appendChild(title);
      if (!state.items.length) {
        var e = document.createElement('div');
        e.className = 'sf-empty';
        e.textContent = '还没有提交过反馈';
        bodyEl.appendChild(e);
      }
      state.items.forEach(function (item) {
        var st = STATUS[item.status] || STATUS.new;
        var card = document.createElement('div');
        card.className = 'sf-item';
        var head = document.createElement('div');
        head.className = 't';
        head.innerHTML = '<span>' + esc(CAT_LABEL[item.category] || item.category) + '</span>' +
          '<span class="sf-status ' + st[1] + '">' + st[0] + '</span>' +
          '<span style="margin-left:auto">' + esc(String(item.created_at || '').slice(5, 16).replace('T', ' ')) + '</span>';
        var c = document.createElement('div');
        c.className = 'c';
        c.textContent = item.content;
        card.appendChild(head);
        card.appendChild(c);
        if (item.reply) {
          var r = document.createElement('div');
          r.className = 'sf-meta';
          r.textContent = '处理说明：' + item.reply;
          card.appendChild(r);
        }
        card.onclick = function () {
          state.history = false;
          state.category = item.category;
          renderBody();
          var input = document.getElementById('sfInput');
          if (input) { input.value = item.content; input.focus(); }
        };
        bodyEl.appendChild(card);
      });
      return;
    }
    msg('assistant', '你好，我是反馈助手。遇到问题先告诉我，我会把内容记录下来，再由开发者分析和修改。');
    chips();
    if (state.category) {
      var hint = {
        unreasonable: '请说明哪一步设计不合理，以及你期望的流程。',
        inconsistent: '请说明哪里风格、数据或操作不协调（例如配色、文案、跳转）。',
        bug: '请说明复现步骤、出错页面和现象，便于定位修复。',
        suggestion: '请描述你希望增加或改进的功能。',
        other: '请写下你的反馈内容。',
      }[state.category];
      msg('assistant', '已选择「' + CAT_LABEL[state.category] + '」。' + hint);
    }
  }
  function renderFoot() {
    if (!footEl) return;
    if (state.history) {
      footEl.innerHTML = '<div class="sf-actions"><button class="sf-link" id="sfBack">返回留言</button></div>';
      document.getElementById('sfBack').onclick = function () { state.history = false; renderBody(); renderFoot(); };
      return;
    }
    footEl.innerHTML =
      '<textarea id="sfInput" placeholder="写下你的反馈，Ctrl+Enter 发送"></textarea>' +
      '<div class="sf-actions"><button class="sf-link" id="sfHistory">我的反馈</button>' +
      '<button class="sf-send" id="sfSend"' + (state.sending ? ' disabled' : '') + '>发送</button></div>';
    var input = document.getElementById('sfInput');
    var send = document.getElementById('sfSend');
    input.onkeydown = function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
    };
    send.onclick = submit;
    document.getElementById('sfHistory').onclick = function () {
      state.history = true;
      api('/feedback/mine?visitor_id=' + encodeURIComponent(visitorId())).then(function (d) {
        state.items = d.items || [];
        renderBody();
        renderFoot();
      }).catch(function (e) { msg('assistant', '读取反馈失败：' + e.message); });
    };
  }
  function submit() {
    if (state.sending) return;
    var input = document.getElementById('sfInput');
    var text = input ? input.value.trim() : '';
    if (!text) { msg('assistant', '请先写下反馈内容。'); return; }
    // 未选分类时默认按「其他」提交，避免按钮一直置灰导致无法发送
    var category = state.category || 'other';
    state.sending = true;
    renderFoot();
    msg('me', text, CAT_LABEL[category]);
    api('/feedback', 'POST', {
      category: category,
      content: text,
      visitor_id: visitorId(),
      page_url: location.href,
      project_id: projectId(),
    }).then(function (d) {
      state.sending = false;
      if (input) input.value = '';
      msg('assistant', d.message || '已记录你的反馈。', '编号 ' + String(d.id || '').slice(0, 14));
      renderFoot();
    }).catch(function (e) {
      state.sending = false;
      msg('assistant', '提交失败：' + e.message + ' 请重试。');
      renderFoot();
    });
  }
  function init() {
    if (document.getElementById('sfLaunch')) return;
    var launch = document.createElement('button');
    launch.id = 'sfLaunch';
    launch.className = 'sf-launch';
    launch.title = '反馈助手';
    launch.innerHTML = '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.5 9.5 0 0 1-3.3-.6L3 21l1.7-4.2A8.3 8.3 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"/></svg>';
    var panel = document.createElement('div');
    panel.id = 'sfPanel';
    panel.className = 'sf-panel';
    panel.innerHTML =
      '<div class="sf-head"><span class="sf-avatar">AI</span><div><b>反馈助手</b><small>记录问题 · 跟踪修复</small></div>' +
      '<button class="sf-close" id="sfClose" title="关闭">×</button></div>' +
      '<div class="sf-body" id="sfBody"></div><div class="sf-foot" id="sfFoot"></div>';
    document.body.appendChild(launch);
    document.body.appendChild(panel);
    bodyEl = document.getElementById('sfBody');
    footEl = document.getElementById('sfFoot');
    renderBody();
    renderFoot();
    launch.onclick = function () {
      state.open = !state.open;
      panel.classList.toggle('show', state.open);
      if (state.open) { renderBody(); renderFoot(); }
    };
    document.getElementById('sfClose').onclick = function () {
      state.open = false;
      panel.classList.remove('show');
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
