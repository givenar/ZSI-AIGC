(function () {
  'use strict';
  if (window.__NA_SITE_USER_BAR__) return;
  window.__NA_SITE_USER_BAR__ = true;

  var CSS = [
    '.su-bar{position:fixed;top:10px;right:16px;z-index:120;font:13px/1.5 "Microsoft YaHei UI",system-ui,sans-serif;color:#1b2240}',
    '.su-bar.inline{position:static;top:auto;right:auto;margin-left:auto;flex:0 0 auto}',
    '.su-avatar-ph{width:36px;height:36px;border-radius:50%;background:#e3e3f2;display:inline-block}',
    '.su-compact{display:flex;align-items:center}',
    '.su-avatar-btn{width:36px;height:36px;border-radius:50%;border:0;cursor:pointer;display:grid;place-items:center;',
    'background:linear-gradient(135deg,#5b5bd6,#8b5cf6);color:#fff;font-weight:800;font-size:14px;',
    'box-shadow:0 2px 8px rgba(91,91,214,.28);transition:.16s;padding:0}',
    '.su-avatar-btn:hover{transform:translateY(-1px);box-shadow:0 6px 16px rgba(91,91,214,.36)}',
    '.su-avatar-btn:focus-visible{outline:2px solid rgba(91,91,214,.45);outline-offset:2px}',
    '.su-pop{position:fixed;z-index:8000;width:272px;background:#fff;border:1px solid #dfe4f0;border-radius:14px;',
    'box-shadow:0 18px 44px rgba(30,36,80,.2);padding:14px;color:#1b2240}',
    '.su-pop-head{display:flex;align-items:flex-start;gap:10px;padding-bottom:12px;border-bottom:1px solid #eef0f7}',
    '.su-pop-avatar{width:38px;height:38px;flex:0 0 38px;border-radius:50%;display:grid;place-items:center;',
    'background:linear-gradient(135deg,#5b5bd6,#8b5cf6);color:#fff;font-weight:800;font-size:15px}',
    '.su-pop-id{min-width:0;flex:1}',
    '.su-pop-name{font-size:14px;font-weight:800;line-height:1.4;word-break:break-word;white-space:normal}',
    '.su-pop-user{font-size:12px;color:#5a6488;margin-top:2px;word-break:break-all}',
    '.su-pop-credits{width:100%;margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;',
    'border:1px solid #e2e0ff;background:#f6f5ff;border-radius:10px;padding:10px 12px;cursor:pointer;font:inherit;color:#3a3a8f}',
    '.su-pop-credits:hover{background:#eeecff;border-color:#c9c5ff}',
    '.su-pop-credits .lbl{font-size:12px;color:#5a6488}',
    '.su-pop-credits b{font-size:16px;color:#5b5bd6;margin-left:auto}',
    '.su-pop-credits .go{font-size:11.5px;color:#5b5bd6;white-space:nowrap}',
    '.su-pop-actions{display:flex;gap:8px;margin-top:12px}',
    '.su-pop-btn{flex:1;text-align:center;border:1px solid #dfe4f0;background:#fff;border-radius:9px;padding:8px 10px;',
    'font:inherit;font-size:13px;font-weight:700;color:#3a4366;cursor:pointer;text-decoration:none}',
    '.su-pop-btn:hover{border-color:#b9b7ff;color:#5b5bd6}',
    '.su-pop-btn.primary{background:#5b5bd6;border-color:#5b5bd6;color:#fff}',
    '.su-pop-btn.primary:hover{background:#4c4cc4;color:#fff}',
    '@media(max-width:520px){.su-pop{width:min(272px,calc(100vw - 24px))}}',
    '.su-mask{position:fixed;inset:0;background:rgba(27,34,64,.42);display:none;align-items:center;justify-content:center;z-index:300;padding:16px}',
    '.su-mask.show{display:flex}',
    '.su-modal{background:#fff;border-radius:16px;width:min(460px,96vw);max-height:88vh;overflow:auto;box-shadow:0 24px 70px rgba(30,36,80,.25);padding:22px}',
    '.su-modal h3{margin:0 0 14px;font-size:18px}',
    '.su-tabs{display:flex;gap:6px;margin-bottom:14px}',
    '.su-tabs button{flex:1;border:1px solid #dfe4f0;background:#fafbff;border-radius:8px;padding:8px;cursor:pointer;color:#68729a}',
    '.su-tabs button.on{border-color:#5b5bd6;background:#f1f0ff;color:#5b5bd6;font-weight:700}',
    '.su-field{margin-bottom:12px}',
    '.su-field label{display:block;font-size:12px;color:#68729a;margin-bottom:5px}',
    '.su-field input{width:100%;box-sizing:border-box;border:1px solid #dfe4f0;border-radius:9px;padding:10px 12px;outline:none;font:inherit;background:#fbfcff;color:#1b2240}',
    '.su-field input:focus{border-color:#5b5bd6;box-shadow:0 0 0 3px rgba(91,91,214,.12)}',
    '.su-error{color:#d13b52;font-size:12px;min-height:18px}',
    '.su-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}',
    '.su-actions button{border:1px solid #dfe4f0;background:#fff;border-radius:8px;padding:8px 15px;cursor:pointer;color:#1b2240}',
    '.su-actions button.primary{background:#5b5bd6;border-color:#5b5bd6;color:#fff;font-weight:700}',
    '.su-pkg{border:1px solid #dfe4f0;border-radius:11px;padding:12px 14px;margin-bottom:9px;display:flex;align-items:center;justify-content:space-between;gap:10px}',
    '.su-pkg b{font-size:15px}.su-pkg small{display:block;color:#68729a;font-size:11px}',
    '.su-order{font-size:12px;color:#68729a;padding:7px 0;border-bottom:1px dashed #e6e8f2}',
    '.su-empty{color:#68729a;text-align:center;padding:16px;font-size:13px}',
    '.su-toast{position:fixed;right:22px;bottom:22px;background:#22263c;color:#fff;border-radius:9px;padding:10px 16px;',
    'z-index:400;opacity:0;transition:opacity .2s;pointer-events:none;font-size:13px;max-width:360px}',
    '.su-toast.show{opacity:1}',
    '.su-guest-login{border:1px solid var(--hb-border-hover,#b9b7ff);border-radius:999px;padding:8px 18px;',
    'font:inherit;font-size:13px;font-weight:700;color:var(--hb-primary,#5b5bd6);background:transparent;cursor:pointer;white-space:nowrap}',
    '.su-guest-login:hover{background:var(--hb-primary,#5b5bd6);color:#fff}',
    // 强制弹窗文字对比度：某些页面的全局主题（如 body.mm-forest）用 !important
    // 把 button 文字改成随主题变量（深色主题下是浅色），在白色弹窗上会看不清。
    // 这里用同等 !important + 更具体的选择器把用户菜单文字钉死为深色，保证可读。
    '.su-pop,.su-pop *{color-scheme:light}',
    '.su-pop .su-pop-name{color:#1b2240!important}',
    '.su-pop .su-pop-user,.su-pop .su-pop-credits .lbl{color:#5a6488!important}',
    '.su-pop .su-pop-credits{color:#3a3a8f!important;background:#f6f5ff!important}',
    '.su-pop .su-pop-credits b{color:#5b5bd6!important}',
    '.su-pop .su-pop-credits .go{color:#5b5bd6!important}',
    '.su-pop .su-pop-btn{color:#3a4366!important;background:#fff!important;border-color:#dfe4f0!important}',
    '.su-pop .su-pop-btn:hover{color:#5b5bd6!important;border-color:#b9b7ff!important}',
    '.su-pop .su-pop-btn.primary,.su-pop .su-pop-btn.primary:hover{color:#fff!important;background:#5b5bd6!important;border-color:#5b5bd6!important}'
  ].join('');

  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  var state = { user: null, pkgs: [], orders: [], mode: 'login' };

  function api(path, method, body) {
    return fetch('/api' + path, {
      method: method || 'GET',
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) { if (d.ok === false) throw new Error(d.error || '请求失败'); return d; });
  }
  function toast(msg) {
    var t = document.getElementById('suToast');
    t.textContent = msg; t.className = 'su-toast show';
    clearTimeout(t._t); t._t = setTimeout(function () { t.className = 'su-toast'; }, 3000);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }); }

  function mountBar(bar) {
    var header = document.querySelector('.na-top') || document.querySelector('.top-nav') || document.querySelector('header.top');
    if (!header) { document.body.appendChild(bar); return; }
    bar.classList.add('inline');
    // 优先替换页面里预置的占位槽，保证头像出现前后布局完全一致
    var slot = header.querySelector('.su-slot');
    if (slot && slot.parentNode) slot.parentNode.replaceChild(bar, slot);
    else header.appendChild(bar);
    // 首页原本的积分胶囊并入头像菜单，避免同一角落出现两套信息
    var nativeRecharge = header.querySelector('.na-recharge');
    if (nativeRecharge) nativeRecharge.style.display = 'none';
    bar.style.marginLeft = 'auto';
  }

  function openCreditDetail() {
    function go() {
      if (window.DreammanCreditDetail && window.DreammanCreditDetail.open) window.DreammanCreditDetail.open();
      else location.href = '/billing-local.html';
    }
    if (window.DreammanCreditDetail) return go();
    var s = document.createElement('script');
    s.src = '/credit-detail.js?v=20261206';
    s.onload = go;
    s.onerror = function () { location.href = '/billing-local.html'; };
    document.head.appendChild(s);
  }

  function renderBar() {
    var bar = document.getElementById('suBar');
    if (!state.user) {
      // 未登录：首页是公开落地页，展示「登录 / 注册」入口（其余页面由服务端门禁拦截）。
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'suBar';
        bar.className = 'su-bar su-compact';
        mountBar(bar);
      }
      bar.style.display = '';
      bar.innerHTML =
        '<button class="su-guest-login" id="suGuestLogin" type="button">登录 / 注册</button>';
      var guest = document.getElementById('suGuestLogin');
      if (guest) guest.onclick = function () { openAuth('login'); };
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'suBar';
      bar.className = 'su-bar su-compact';
      mountBar(bar);
    }
    bar.style.display = '';
    var displayName = state.user.display_name || state.user.username || 'U';
    var initial = displayName.slice(0, 1).toUpperCase();
    bar.innerHTML =
      '<button class="su-avatar-btn" id="suAvatarBtn" type="button" aria-haspopup="true" aria-expanded="false" title="账户菜单">' + esc(initial) + '</button>' +
      '<div class="su-pop" id="suPop" hidden>' +
        '<div class="su-pop-head">' +
          '<div class="su-pop-avatar">' + esc(initial) + '</div>' +
          '<div class="su-pop-id">' +
            '<div class="su-pop-name">' + esc(displayName) + '</div>' +
            '<div class="su-pop-user">@' + esc(state.user.username || '') + '</div>' +
          '</div>' +
        '</div>' +
        '<button class="su-pop-credits" id="suPopCredits" type="button">' +
          '<span class="lbl">可用积分</span><b>' + num(state.user.balance) + '</b><span class="go">查看明细 →</span>' +
        '</button>' +
        '<div class="su-pop-actions">' +
          '<a class="su-pop-btn primary" href="/billing-local.html">充值</a>' +
          '<button class="su-pop-btn" id="suPopPwd" type="button">修改密码</button>' +
          '<button class="su-pop-btn" id="suPopLogout" type="button">退出登录</button>' +
        '</div>' +
      '</div>';

    var btn = document.getElementById('suAvatarBtn');
    var pop = document.getElementById('suPop');
    function closePop() {
      if (!pop) return;
      pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    function placePop() {
      if (!pop || !btn) return;
      var r = btn.getBoundingClientRect();
      pop.style.top = (r.bottom + 8) + 'px';
      pop.style.right = Math.max(12, window.innerWidth - r.right) + 'px';
    }
    if (btn) btn.onclick = function (e) {
      e.stopPropagation();
      if (pop.hidden) {
        pop.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        placePop();
      } else closePop();
    };
    document.getElementById('suPopCredits').onclick = function (e) {
      e.stopPropagation(); closePop(); openCreditDetail();
    };
    var pwdBtn = document.getElementById('suPopPwd');
    if (pwdBtn) pwdBtn.onclick = function (e) {
      e.stopPropagation(); closePop(); openChangePassword();
    };
    document.getElementById('suPopLogout').onclick = function (e) {
      e.stopPropagation(); closePop(); doLogout();
    };
    if (pop) pop.addEventListener('click', function (e) { e.stopPropagation(); });

    if (!window.__suPopBound) {
      window.__suPopBound = true;
      document.addEventListener('click', function () {
        var p = document.getElementById('suPop');
        var b = document.getElementById('suAvatarBtn');
        if (p && !p.hidden) { p.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        var p = document.getElementById('suPop');
        var b = document.getElementById('suAvatarBtn');
        if (p && !p.hidden) { p.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
      });
      window.addEventListener('resize', function () {
        var p = document.getElementById('suPop');
        var b = document.getElementById('suAvatarBtn');
        if (p && !p.hidden && b) {
          var r = b.getBoundingClientRect();
          p.style.top = (r.bottom + 8) + 'px';
          p.style.right = Math.max(12, window.innerWidth - r.right) + 'px';
        }
      });
      window.addEventListener('scroll', function () {
        var p = document.getElementById('suPop');
        if (p && !p.hidden) p.hidden = true;
      }, true);
    }
  }

  function modal(html) {
    var mask = document.getElementById('suMask');
    if (!mask) {
      mask = document.createElement('div');
      mask.id = 'suMask';
      mask.className = 'su-mask';
      mask.innerHTML = '<div class="su-modal" id="suModal"></div>';
      document.body.appendChild(mask);
      mask.addEventListener('click', function (e) { if (e.target === mask) mask.classList.remove('show'); });
      var toastEl = document.createElement('div');
      toastEl.id = 'suToast'; toastEl.className = 'su-toast';
      document.body.appendChild(toastEl);
    }
    document.getElementById('suModal').innerHTML = html;
    mask.classList.add('show');
    return document.getElementById('suModal');
  }
  function closeModal() { var m = document.getElementById('suMask'); if (m) m.classList.remove('show'); }

  function openAuth(mode) {
    state.mode = mode;
    var html = '<h3>' + (mode === 'login' ? '登录 NorthAIGC' : '注册 NorthAIGC 账号') + '</h3>' +
      '<div class="su-tabs"><button data-tab="login" class="' + (mode === 'login' ? 'on' : '') + '">登录</button>' +
      '<button data-tab="register" class="' + (mode === 'register' ? 'on' : '') + '">注册</button></div>' +
      '<form id="suAuthForm">' +
      '<div class="su-field"><label>用户名</label><input name="username" autocomplete="username" required placeholder="字母、数字、下划线，4-20 位"></div>' +
      '<div class="su-field"><label>密码</label><input name="password" type="password" autocomplete="' +
      (mode === 'login' ? 'current-password' : 'new-password') + '" required placeholder="' +
      (mode === 'register' ? '至少 8 位，含字母和数字' : '请输入密码') + '"></div>' +
      (mode === 'register' ? '<div class="su-field"><label>邮箱（选填）</label><input name="email" type="email"></div>' : '') +
      '<div class="su-error" id="suAuthErr"></div>' +
      '<div class="su-actions"><button type="button" data-close>取消</button><button type="submit" class="primary">' +
      (mode === 'login' ? '登录' : '注册并登录') + '</button></div></form>';
    var el = modal(html);
    el.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { openAuth(b.dataset.tab); }; });
    el.querySelector('[data-close]').onclick = closeModal;
    el.querySelector('#suAuthForm').onsubmit = function (e) {
      e.preventDefault();
      var f = e.target;
      var body = { username: f.username.value.trim(), password: f.password.value };
      if (mode === 'register' && f.email.value) body.email = f.email.value;
      var err = document.getElementById('suAuthErr');
      err.textContent = '';
      api('/auth/' + (mode === 'login' ? 'login' : 'register'), 'POST', body).then(function (d) {
        state.user = d.user;
        closeModal();
        renderBar();
        toast(mode === 'login' ? '登录成功' : '注册成功，已赠送 1000 积分');
      }).catch(function (ex) { err.textContent = ex.message; });
    };
  }

  function openChangePassword() {
    var html = '<h3>修改密码</h3>' +
      '<form id="suPwdForm">' +
      '<div class="su-field"><label>当前密码</label><input name="old_password" type="password" autocomplete="current-password" required placeholder="请输入当前密码"></div>' +
      '<div class="su-field"><label>新密码</label><input name="new_password" type="password" autocomplete="new-password" required placeholder="至少 8 位，含字母和数字"></div>' +
      '<div class="su-field"><label>确认新密码</label><input name="confirm_password" type="password" autocomplete="new-password" required placeholder="再次输入新密码"></div>' +
      '<div class="su-error" id="suPwdErr"></div>' +
      '<div class="su-actions"><button type="button" data-close>取消</button><button type="submit" class="primary">确认修改</button></div></form>';
    var el = modal(html);
    el.querySelector('[data-close]').onclick = closeModal;
    el.querySelector('#suPwdForm').onsubmit = function (e) {
      e.preventDefault();
      var f = e.target;
      var err = document.getElementById('suPwdErr');
      err.textContent = '';
      var np = f.new_password.value, cp = f.confirm_password.value;
      if (np.length < 8 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) {
        err.textContent = '新密码需至少 8 位，并同时包含字母和数字'; return;
      }
      if (np !== cp) { err.textContent = '两次输入的新密码不一致'; return; }
      var btn = f.querySelector('[type=submit]'); btn.disabled = true;
      api('/auth/change-password', 'POST', { old_password: f.old_password.value, new_password: np })
        .then(function () { closeModal(); toast('密码已修改，其他设备需重新登录'); })
        .catch(function (ex) { err.textContent = ex.message; btn.disabled = false; });
    };
  }

  function doLogout() {
    api('/auth/logout', 'POST', {}).catch(function () {}).then(function () {
      state.user = null; renderBar();
      location.href = '/login';
    });
  }

  // 首屏先占位，等 /auth/me 返回后只替换内容，避免头像迟到导致顶栏回流跳动
  function ensureBarSlot() {
    if (document.getElementById('suBar')) return;
    var bar = document.createElement('div');
    bar.id = 'suBar';
    bar.className = 'su-bar su-compact';
    bar.innerHTML = '<span class="su-avatar-ph" aria-hidden="true"></span>';
    mountBar(bar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureBarSlot);
  else ensureBarSlot();

  api('/auth/me').then(function (d) { state.user = d.user; renderBar(); })
    .catch(function () { renderBar(); });
})();
