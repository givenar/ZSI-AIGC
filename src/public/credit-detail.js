/* 积分明细弹窗：点击右上角积分即可查看扣费/退款记录 */
(function () {
  'use strict';
  if (window.__creditDetailReady) return;
  window.__creditDetailReady = true;

  var escapeHtml = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };
  var formatAmount = function (value) {
    var n = Number(value) || 0;
    return String(Math.round(n * 10) / 10);
  };
  var formatTime = function (value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return '';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  };

  function injectStyles() {
    if (document.getElementById('dm-credit-detail-style')) return;
    var style = document.createElement('style');
    style.id = 'dm-credit-detail-style';
    style.textContent = [
      '#dm-credit-detail{border:0;padding:0;background:transparent;max-width:min(420px,92vw);width:100%;color:#111827}',
      '#dm-credit-detail::backdrop{background:rgba(10,12,18,.45)}',
      '.dm-credit-detail-card{background:#fff;border-radius:16px;box-shadow:0 24px 60px rgba(15,23,42,.24);overflow:hidden}',
      '.dm-credit-detail-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 10px;font-size:15px}',
      '.dm-credit-detail-head button{border:0;background:transparent;font-size:20px;line-height:1;color:#6b7280;cursor:pointer}',
      '.dm-credit-head-actions{display:flex;align-items:center;gap:12px}',
      '.dm-credit-recharge{font-size:12px;font-weight:700;color:#5b5bd6;text-decoration:none;border:1px solid #d9d8ff;background:#f4f3ff;border-radius:999px;padding:4px 11px}',
      '.dm-credit-recharge:hover{background:#e9e7ff}',
      '.dm-credit-detail-balance{padding:0 18px 12px;color:#6b7280;font-size:12px;border-bottom:1px solid rgba(27,34,64,.08)}',
      '.dm-credit-detail-balance b{color:#111827;font-size:16px;margin:0 4px}',
      '.dm-credit-detail-list{max-height:52vh;overflow:auto;padding:6px 0}',
      '.dm-credit-row{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:10px 18px;border-bottom:1px solid rgba(27,34,64,.06)}',
      '.dm-credit-row:last-child{border-bottom:0}',
      '.dm-credit-note{font-size:13px;color:#111827}',
      '.dm-credit-time{font-size:11px;color:#9ca3af;margin-top:2px}',
      '.dm-credit-amount{font-size:14px;font-weight:600;text-align:right;align-self:center}',
      '.dm-credit-minus{color:#dc2626}',
      '.dm-credit-plus{color:#059669}',
      '.dm-credit-after{grid-column:2;font-size:11px;color:#9ca3af;text-align:right}',
      '.dm-credit-detail-empty{padding:26px 18px;text-align:center;color:#9ca3af;font-size:13px}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function openCreditDetail() {
    if (document.getElementById('dm-credit-detail')) return;
    injectStyles();
    var dialog = document.createElement('dialog');
    dialog.id = 'dm-credit-detail';
    dialog.innerHTML = '<div class="dm-credit-detail-card">' +
      '<div class="dm-credit-detail-head"><strong>积分明细</strong><span class="dm-credit-head-actions"><a class="dm-credit-recharge" href="/billing-local.html">充值/兑换</a><button type="button" data-credit-close aria-label="关闭">×</button></span></div>' +
      '<div class="dm-credit-detail-balance">当前余额 <b>—</b> 积分</div>' +
      '<div class="dm-credit-detail-list"><div class="dm-credit-detail-empty">加载中…</div></div>' +
      '</div>';
    (document.body || document.documentElement).appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    var close = function () { if (typeof dialog.close === 'function') dialog.close(); else dialog.remove(); };
    dialog.addEventListener('click', function (event) { if (event.target === dialog) close(); });
    dialog.querySelector('[data-credit-close]').addEventListener('click', close);
    dialog.addEventListener('close', function () { dialog.remove(); });

    var list = dialog.querySelector('.dm-credit-detail-list');
    fetch('/api/credits/ledger?limit=60', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (response) {
        return response.json().then(function (data) { return { ok: response.ok, data: data }; });
      })
      .then(function (result) {
        if (!result.ok) throw new Error(result.data && result.data.message ? result.data.message : '加载失败');
        var data = result.data || {};
        dialog.querySelector('.dm-credit-detail-balance b').textContent = formatAmount(data.balance);
        var entries = Array.isArray(data.entries) ? data.entries : [];
        if (!entries.length) {
          list.innerHTML = '<div class="dm-credit-detail-empty">暂无积分明细</div>';
          return;
        }
        list.innerHTML = entries.map(function (entry) {
          var delta = Number(entry.delta) || 0;
          var cls = delta < 0 ? 'dm-credit-minus' : 'dm-credit-plus';
          var sign = delta > 0 ? '+' : '';
          return '<div class="dm-credit-row">' +
            '<div><div class="dm-credit-note">' + escapeHtml(entry.note || '积分变动') + '</div>' +
            '<div class="dm-credit-time">' + escapeHtml(formatTime(entry.created_at)) + '</div></div>' +
            '<div class="dm-credit-amount ' + cls + '">' + sign + formatAmount(delta) + '</div>' +
            '<div class="dm-credit-after">余额 ' + formatAmount(entry.balance_after) + '</div>' +
            '</div>';
        }).join('');
      })
      .catch(function (error) {
        list.innerHTML = '<div class="dm-credit-detail-empty">积分明细加载失败：' + escapeHtml(error && error.message ? error.message : '请稍后重试') + '</div>';
      });
  }

  window.DreammanCreditDetail = { open: openCreditDetail };

  // 直接绑定在积分元素上（捕获阶段），即使页面自身有跳转逻辑也不会导航走
  function bindCredits() {
    var nodes = document.querySelectorAll('[data-credit-balance], .dm-account-credit');
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (node.__dmCreditBound) continue;
      node.__dmCreditBound = true;
      node.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openCreditDetail();
      }, true);
    }
  }
  function boot() {
    bindCredits();
    if (window.MutationObserver) {
      new MutationObserver(bindCredits).observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();