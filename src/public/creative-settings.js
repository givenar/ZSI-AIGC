/* NorthAIGC 创作设定弹窗（新建项目）· 共享组件
 * 用法：CreativeSettings.open({ onCreate: async (creative, name) => projectId })
 * - 视觉沿用 --hb-* 紫青品牌变量，深浅主题自适应；不写死橙金色。
 * - 风格档案从 /api/style-presets 读取（可配置，不写死）。
 * - 记住上次选择：按账号隔离存储 na_creative_defaults:{accountId}。
 */
(function () {
  'use strict';
  var API_PRESETS = '/api/style-presets';
  var API_ME = '/api/auth/me';
  var DEFAULTS = {
    name: '未命名项目', aspect_ratio: '16:9', style_key: '3d_anime',
    story_background: '遵循原文', storyboard_layout_mode: 'station',
  };
  var RATIOS = [
    { value: '16:9', label: '16:9', hint: '横屏 · 适合影视剧/横版短视频' },
    { value: '9:16', label: '9:16', hint: '竖屏 · 适合短视频平台' },
  ];
  var BACKGROUNDS = [
    { value: '遵循原文', label: '遵循原文', hint: '按原文确定时代与地域，适合穿越、多时代或未确定背景的故事' },
    { value: '中国古装', label: '中国古装', hint: '中国古代背景，服饰、场景按中式古风生成' },
    { value: '中国现代', label: '中国现代', hint: '当代中国背景，现代服饰与都市/乡村场景' },
    { value: '外国古装', label: '外国古装', hint: '海外古代背景，如欧洲中世纪、宫廷等' },
    { value: '外国现代', label: '外国现代', hint: '海外当代背景，现代服饰与异国场景' },
  ];
  var LAYOUTS = [
    { value: 'station', label: '站位图', hint: '用人物站位图辅助分镜，可用远景、全景、中景、近景、特写' },
    { value: 'text', label: '纯文字站位', hint: '用文字描述人物位置与关系，分镜只用中景、近景、特写' },
  ];
  var STYLE_HINT = {
    '3d_anime': '类似国产3D动画质感，圆润立体、光影柔和、色彩饱满',
    'photoreal': '写实真人摄影质感，真实皮肤、布料与光影，影视剧画面',
    '2d_anime': '赛璐璐 / 日系动画风，平涂色块与清晰线稿',
  };

  var accountId = '';
  var presets = null;
  var mask = null, card = null;
  var state = null;
  var currentCb = null;
  var mode = 'create';
  var editorCtx = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function defaultsKey() {
    try { return 'na_creative_defaults:' + (accountId || 'anon'); } catch (_) { return 'na_creative_defaults:anon'; }
  }
  function loadSaved() {
    try {
      var raw = localStorage.getItem(defaultsKey());
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' ? o : {};
    } catch (_) { return {}; }
  }
  function saveDefaults(creative) {
    try {
      localStorage.setItem(defaultsKey(), JSON.stringify({
        aspect_ratio: creative.aspect_ratio, style_key: creative.style_key,
        story_background: creative.story_background, storyboard_layout_mode: creative.storyboard_layout_mode,
      }));
    } catch (_) {}
  }

  function initAccount() {
    return fetch(API_ME, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { accountId = (d && d.user && d.user.account_id) || ''; })
      .catch(function () { accountId = ''; });
  }
  function initPresets() {
    if (presets) return Promise.resolve(presets);
    return fetch(API_PRESETS, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        presets = (d && d.styles) ? d : { styles: [], default_key: DEFAULTS.style_key };
        return presets;
      })
      .catch(function () { presets = { styles: [], default_key: DEFAULTS.style_key }; return presets; });
  }

  function css() {
    if (document.getElementById('cs-style')) return;
    var st = document.createElement('style');
    st.id = 'cs-style';
    st.textContent = [
      '.cs-mask{position:fixed;inset:0;background:rgba(4,4,10,.74);display:none;align-items:center;justify-content:center;z-index:900;padding:16px;backdrop-filter:blur(6px)}',
      '.cs-mask.show{display:flex}',
      '.cs-card{background:var(--hb-bg-elevated,#fff);color:var(--hb-text,#1b1b2f);border:1px solid var(--hb-border,rgba(27,27,47,.08));border-radius:var(--hb-radius-card,16px);width:min(560px,96vw);max-height:92vh;display:flex;flex-direction:column;box-shadow:var(--hb-shadow-card,0 8px 30px rgba(0,0,0,.35));overflow:hidden}',
      '.cs-head{padding:20px 22px 12px;border-bottom:1px solid var(--hb-border,rgba(27,27,47,.08));display:flex;align-items:flex-start;justify-content:space-between;gap:12px}',
      '.cs-head h2{margin:0;font-size:18px;font-weight:800;color:var(--hb-text,#1b1b2f)!important;letter-spacing:.2px}',
      '.cs-head p{margin:6px 0 0;font-size:12px;line-height:1.55;color:var(--hb-text-secondary,#666)!important}',
      '.cs-x{border:1px solid var(--hb-border,rgba(27,27,47,.08));background:transparent;color:var(--hb-text-secondary,#666)!important;border-radius:9px;width:32px;height:32px;font-size:18px;cursor:pointer;flex:none}',
      '.cs-x:hover{border-color:var(--hb-primary,#6d5ef5);color:var(--hb-text,#1b1b2f)!important}',
      '.cs-body{padding:16px 22px;overflow-y:auto;flex:1;scrollbar-width:thin}',
      '.cs-sec{margin-bottom:18px}',
      '.cs-label{display:block;font-size:13px;font-weight:700;color:var(--hb-text,#1b1b2f)!important;margin-bottom:8px}',
      '.cs-label .req{color:#e0586b;font-size:11px;margin-left:4px}',
      '.cs-input{width:100%;box-sizing:border-box;background:var(--hb-bg-input,#fff);color:var(--hb-text,#1b1b2f)!important;border:1px solid var(--hb-border,rgba(27,27,47,.08));border-radius:var(--hb-radius-control,10px);padding:11px 12px;font-size:14px;outline:none}',
      '.cs-input:focus{border-color:var(--hb-primary,#6d5ef5);box-shadow:0 0 0 3px var(--hb-glow,rgba(109,94,245,.12))}',
      '.cs-seg{display:grid;gap:8px}',
      '.cs-seg.r2{grid-template-columns:repeat(2,1fr)}',
      '.cs-seg.r3{grid-template-columns:repeat(3,1fr)}',
      '.cs-opt{border:1px solid var(--hb-border,rgba(27,27,47,.08));background:var(--hb-bg-input,transparent);border-radius:10px;padding:10px 12px;cursor:pointer;text-align:center;color:var(--hb-text-secondary,#666)!important;transition:.15s;outline:none;font-size:13px}',
      '.cs-opt:hover{border-color:var(--hb-primary,#6d5ef5)}',
      '.cs-opt:focus-visible{box-shadow:0 0 0 3px var(--hb-glow,rgba(109,94,245,.2));border-color:var(--hb-primary,#6d5ef5)}',
      '.cs-opt.on{border-color:transparent;background:var(--hb-gradient-brand,linear-gradient(135deg,#6d5ef5,#7fd6d0));color:var(--hb-on-primary,#fff)!important;font-weight:700;box-shadow:0 4px 14px var(--hb-glow,rgba(109,94,245,.16))}',
      '.cs-ratio-icon{display:block;margin:0 auto 6px;border:2px solid currentColor;border-radius:3px;opacity:.9}',
      '.cs-hint{font-size:11px;line-height:1.55;color:var(--hb-text-muted,#888)!important;margin-top:8px;min-height:16px}',
      '.cs-styles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}',
      '.cs-style{border:1px solid var(--hb-border,rgba(27,27,47,.08));border-radius:12px;overflow:hidden;cursor:pointer;background:var(--hb-bg-input,transparent);text-align:left;padding:0;transition:.15s;outline:none;color:var(--hb-text,#1b1b2f)!important}',
      '.cs-style:hover{border-color:var(--hb-primary,#6d5ef5);transform:translateY(-1px)}',
      '.cs-style:focus-visible{box-shadow:0 0 0 3px var(--hb-glow,rgba(109,94,245,.2))}',
      '.cs-style.on{border:2px solid transparent;background:var(--hb-gradient-brand,linear-gradient(135deg,#6d5ef5,#7fd6d0));box-shadow:0 4px 16px var(--hb-glow,rgba(109,94,245,.18))}',
      '.cs-thumb{height:74px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff!important;position:relative;overflow:hidden}',
      '.cs-thumb img{width:100%;height:100%;object-fit:cover;display:block}',
      '.cs-thumb .cs-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}',
      '.cs-style-meta{padding:8px 9px;background:var(--hb-bg-elevated,#fff)}',
      '.cs-style-name{font-size:13px;font-weight:700;color:var(--hb-text,#1b1b2f)!important}',
      '.cs-style-desc{font-size:10px;line-height:1.4;color:var(--hb-text-muted,#888)!important;margin-top:3px;min-height:28px}',
      '.cs-detail{margin-top:10px;padding:12px;border:1px dashed var(--hb-border,rgba(27,27,47,.08));border-radius:10px;font-size:12px;color:var(--hb-text-secondary,#666)!important;line-height:1.6}',
      '.cs-detail b{color:var(--hb-text,#1b1b2f)!important}',
      '.cs-examples{display:flex;gap:8px;margin-top:8px}',
      '.cs-ex{border-radius:6px;border:1px solid var(--hb-border,rgba(27,27,47,.08));height:46px;flex:1;display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--hb-text-muted,#888)!important;background:var(--hb-bg-input,transparent);overflow:hidden}',
      '.cs-ex img{width:100%;height:100%;object-fit:cover}',
      '.cs-foot{padding:14px 22px;border-top:1px solid var(--hb-border,rgba(27,27,47,.08));display:flex;justify-content:flex-end;gap:10px;background:var(--hb-bg-elevated,#fff);flex:none}',
      '.cs-btn{border:1px solid var(--hb-border,rgba(27,27,47,.08));border-radius:var(--hb-radius-control,10px);padding:9px 18px;font-size:13px;cursor:pointer;background:transparent;color:var(--hb-text-secondary,#666)!important}',
      '.cs-btn:hover{border-color:var(--hb-primary,#6d5ef5);color:var(--hb-text,#1b1b2f)!important}',
      '.cs-btn.primary{background:var(--hb-gradient-brand,linear-gradient(135deg,#6d5ef5,#7fd6d0));color:var(--hb-on-primary,#fff)!important;border-color:transparent;font-weight:700}',
      '.cs-btn[disabled]{opacity:.6;cursor:not-allowed}',
      '.cs-notice{padding:10px 12px;border-radius:9px;font-size:12px;line-height:1.6;margin-bottom:14px;background:var(--hb-bg-input,rgba(109,94,245,.06));border:1px solid var(--hb-border,rgba(27,27,47,.08));color:var(--hb-text-secondary,#666)!important}',
      '.cs-notice.warn{background:rgba(224,88,107,.10);border-color:rgba(224,88,107,.35);color:#c94b5e!important}',
      '.cs-notice b{color:var(--hb-text,#1b1b2f)!important}',
      '.cs-spin{display:inline-block;width:13px;height:13px;border:2px solid rgba(255,255,255,.5);border-top-color:#fff;border-radius:50%;animation:csrot .7s linear infinite;vertical-align:-2px;margin-right:6px}',
      '@keyframes csrot{to{transform:rotate(360deg)}}',
      '@media(max-width:600px){',
      '.cs-mask{align-items:flex-end;padding:0}',
      '.cs-card{width:100%;max-height:94vh;border-radius:18px 18px 0 0}',
      '.cs-styles{grid-template-columns:repeat(2,1fr)}',
      '.cs-seg.r3{grid-template-columns:repeat(2,1fr)}',
      '.cs-foot{position:sticky;bottom:0}',
      '}',
    ].join('');
    document.head.appendChild(st);
  }

  function buildDom() {
    if (mask) return;
    css();
    mask = document.createElement('div');
    mask.className = 'cs-mask';
    mask.innerHTML = [
      '<div class="cs-card" role="dialog" aria-modal="true" aria-label="新建项目创作设定">',
      '<div class="cs-head"><div>',
      '<h2>新建创作项目</h2>',
      '<p>为项目设定画幅、画面风格、故事背景与分镜站位方式。除名称外，其余设定可在项目内「创作设定」修改。</p>',
      '</div><button class="cs-x" type="button" aria-label="关闭">×</button></div>',
      '<div class="cs-body">',
      '<div class="cs-sec"><label class="cs-label" for="csName">项目名称（选填）</label>',
      '<input class="cs-input" id="csName" type="text" maxlength="60" autocomplete="off"></div>',
      '<div class="cs-sec"><span class="cs-label">画幅比例<span class="req">必选</span></span>',
      '<div class="cs-seg r2" id="csRatio"></div>',
      '<div class="cs-hint" id="csRatioHint"></div></div>',
      '<div class="cs-sec"><span class="cs-label">画面风格<span class="req">必选</span></span>',
      '<div class="cs-styles" id="csStyles"></div>',
      '<div class="cs-detail" id="csStyleDetail"></div></div>',
      '<div class="cs-sec"><span class="cs-label">故事背景<span class="req">必选</span></span>',
      '<div class="cs-seg r3" id="csBg"></div>',
      '<div class="cs-hint" id="csBgHint"></div></div>',
      '<div class="cs-sec"><span class="cs-label">分镜站位方式<span class="req">必选</span></span>',
      '<div class="cs-seg r2" id="csLayout"></div>',
      '<div class="cs-hint" id="csLayoutHint"></div></div>',
      '</div>',
      '<div class="cs-foot"><button class="cs-btn" type="button" data-act="cancel">取消</button>',
      '<button class="cs-btn primary" type="button" data-act="ok">创建并进入小说创作</button></div>',
      '</div></div>',
    ].join('');
    document.body.appendChild(mask);

    mask.querySelector('.cs-x').addEventListener('click', close);
    mask.querySelector('[data-act="cancel"]').addEventListener('click', close);
    mask.querySelector('[data-act="ok"]').addEventListener('click', onOk);
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
    document.addEventListener('keydown', function (e) {
      if (!mask.classList.contains('show')) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && !(e.target.tagName === 'BUTTON')) { e.preventDefault(); onOk(); }
    });
  }

  function renderSeg(container, items, value, hintEl, onPick) {
    container.innerHTML = '';
    items.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cs-opt' + (it.value === value ? ' on' : '');
      b.setAttribute('data-v', it.value);
      b.setAttribute('aria-pressed', it.value === value ? 'true' : 'false');
      if (it.value === '16:9' || it.value === '9:16') {
        var icon = document.createElement('span');
        icon.className = 'cs-ratio-icon';
        icon.style.width = (it.value === '16:9' ? 34 : 16) + 'px';
        icon.style.height = (it.value === '16:9' ? 19 : 28) + 'px';
        b.appendChild(icon);
      }
      b.appendChild(document.createTextNode(it.label || it.value));
      b.addEventListener('click', function () {
        onPick(it.value);
        Array.prototype.forEach.call(container.querySelectorAll('.cs-opt'), function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (hintEl) hintEl.textContent = it.hint || '';
      });
      container.appendChild(b);
    });
    var first = items.find(function (x) { return x.value === value; }) || items[0];
    if (hintEl && first) hintEl.textContent = first.hint || '';
  }

  function thumbHtml(style) {
    var preview = style.preview || '';
    var fallback = '<span class="cs-fallback" style="background:linear-gradient(135deg,#6d5ef5,#5ad1e6)">' + esc(style.name) + '</span>';
    return '<div class="cs-thumb">' + (preview
      ? '<img src="' + esc(preview) + '" alt="" onerror="this.style.display=\'none\'">' + fallback
      : fallback) + '</div>';
  }

  function renderStyles(value) {
    var box = document.getElementById('csStyles');
    box.innerHTML = '';
    var styles = (presets && presets.styles) || [];
    if (!styles.length) {
      box.innerHTML = '<div class="cs-hint">风格配置加载失败，已使用默认风格「3D动漫」，不影响创建项目。</div>';
    }
    styles.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cs-style' + (s.key === value ? ' on' : '');
      b.setAttribute('data-v', s.key);
      b.setAttribute('aria-pressed', s.key === value ? 'true' : 'false');
      b.innerHTML = thumbHtml(s) +
        '<div class="cs-style-meta"><div class="cs-style-name">' + esc(s.name) + '</div>' +
        '<div class="cs-style-desc">' + esc(s.desc || STYLE_HINT[s.key] || '') + '</div></div>';
      b.addEventListener('click', function () {
        state.style_key = s.key;
        Array.prototype.forEach.call(box.querySelectorAll('.cs-style'), function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderStyleDetail(s);
      });
      box.appendChild(b);
    });
    var cur = styles.find(function (s) { return s.key === value; });
    renderStyleDetail(cur || null);
  }

  function renderStyleDetail(style) {
    var el = document.getElementById('csStyleDetail');
    if (!el) return;
    if (!style) { el.style.display = 'none'; return; }
    el.style.display = '';
    var tags = (style.tags || []).map(function (t) { return esc(t); }).join(' · ');
    var exs = (style.examples || []);
    var exHtml = exs.length
      ? '<div class="cs-examples">' + exs.map(function (u) {
          return '<div class="cs-ex"><img src="' + esc(u) + '" alt="示例" onerror="this.style.display=\'none\'">示例</div>';
        }).join('') + '</div>'
      : '<div class="cs-examples"><div class="cs-ex">示例图占位（稍后替换）</div><div class="cs-ex">示例图占位（稍后替换）</div></div>';
    el.innerHTML = '<b>' + esc(style.name) + '</b> · ' + esc(style.desc || STYLE_HINT[style.key] || '') +
      (tags ? '<br>适合题材：' + tags : '') +
      '<br>风格提示：' + esc(STYLE_HINT[style.key] || style.desc || '') + exHtml;
  }

  function fill(creative) {
    state = {
      name: creative.name || DEFAULTS.name,
      aspect_ratio: creative.aspect_ratio || DEFAULTS.aspect_ratio,
      style_key: creative.style_key || DEFAULTS.style_key,
      story_background: creative.story_background || DEFAULTS.story_background,
      storyboard_layout_mode: creative.storyboard_layout_mode || DEFAULTS.storyboard_layout_mode,
    };
    var nameEl = document.getElementById('csName');
    nameEl.value = state.name;
    nameEl.setAttribute('placeholder', DEFAULTS.name);
    setTimeout(function () { try { nameEl.focus(); nameEl.select(); } catch (_) {} }, 50);
    renderSeg(document.getElementById('csRatio'), RATIOS, state.aspect_ratio, document.getElementById('csRatioHint'), function (v) { state.aspect_ratio = v; });
    renderSeg(document.getElementById('csBg'), BACKGROUNDS, state.story_background, document.getElementById('csBgHint'), function (v) { state.story_background = v; });
    renderSeg(document.getElementById('csLayout'), LAYOUTS, state.storyboard_layout_mode, document.getElementById('csLayoutHint'), function (v) { state.storyboard_layout_mode = v; });
    renderStyles(state.style_key);
  }

  function setHead(title, desc) {
    if (!mask) return;
    var h = mask.querySelector('.cs-head h2');
    var p = mask.querySelector('.cs-head p');
    if (h) h.textContent = title;
    if (p) p.textContent = desc;
  }
  function setFoot(text) {
    var btn = mask && mask.querySelector('[data-act="ok"]');
    if (btn) btn.textContent = text;
  }
  function close() {
    if (!mask) return;
    mask.classList.remove('show');
    currentCb = null;
  }

  function setBtn(btn, busy, text) {
    btn.disabled = !!busy;
    btn.innerHTML = busy ? '<span class="cs-spin"></span>' + text : text;
  }
  function showError(msg) {
    try {
      var tip = document.getElementById('csStyleDetail');
      if (tip) {
        tip.style.display = '';
        tip.innerHTML = '<b style="color:#e0586b">' + esc(msg) + '</b><br>已保留你填写的内容，请重试。';
      }
    } catch (_) {}
  }

  function onOk() {
    if (!currentCb) return;
    var btn = mask.querySelector('[data-act="ok"]');
    if (btn.disabled) return;
    var creative = {
      aspect_ratio: state.aspect_ratio, style_key: state.style_key,
      story_background: state.story_background, storyboard_layout_mode: state.storyboard_layout_mode,
    };

    if (mode === 'edit') {
      // 编辑模式：保存设定；遇到 409（已有内容需二次确认）时展示确认文案再提交
      var doSave = function (confirm) {
        setBtn(btn, true, '保存中…');
        var body = { creative: creative };
        if (confirm) body.confirm = 1;
        fetch('/api/projects/' + encodeURIComponent(editorCtx.projectId) + '/settings', {
          method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }).then(function (r) {
          return r.json().then(function (d) { return { status: r.status, body: d }; });
        }).then(function (res) {
          if (res.status === 409 && !confirm) {
            var d = res.body;
            var detail = (d && (d.detail || d.error)) || {};
            var counts = detail.counts || {};
            var text = detail.confirm_text || ('已生成 ' + (counts.assets || 0) + ' 张资产和 ' + (counts.storyboards || 0) + ' 个分镜，修改后将标记为「风格已过期」。');
            showConfirmBar(text, function () { doSave(true); });
            setBtn(btn, false, '保存创作设定');
            return;
          }
          if (res.body && res.body.error && res.status !== 200) {
            setBtn(btn, false, '保存创作设定');
            showError((res.body.error.message || res.body.error) || '保存失败');
            return;
          }
          setBtn(btn, false, '保存创作设定');
          saveDefaults(creative);
          close();
          if (editorCtx.onSaved) editorCtx.onSaved(res.body);
        }).catch(function () {
          setBtn(btn, false, '保存创作设定');
          showError('保存失败，请检查后端服务');
        });
      };
      doSave(false);
      return;
    }

    // 创建模式
    var name = String(document.getElementById('csName').value || '').trim() || DEFAULTS.name;
    setBtn(btn, true, '创建中…');
    var cb = currentCb;
    Promise.resolve(cb(creative, name)).then(function () {
      saveDefaults(creative);
      setBtn(btn, false, '创建并进入小说创作');
      close();
    }).catch(function (err) {
      setBtn(btn, false, '创建并进入小说创作');
      showError((err && err.message) || '创建失败，请重试');
    });
  }

  // 二次确认条：插到详情区上方，提供"确认修改 / 取消"
  function showConfirmBar(text, onConfirm) {
    var host = document.getElementById('csStyleDetail');
    if (!host) return;
    var old = document.getElementById('csConfirm');
    if (old) old.remove();
    var bar = document.createElement('div');
    bar.id = 'csConfirm';
    bar.className = 'cs-notice warn';
    bar.innerHTML = '<b>需要确认</b><br>' + esc(text) +
      '<br><span style="display:inline-flex;gap:8px;margin-top:8px">' +
      '<button type="button" class="cs-btn" data-a="cancel" style="padding:5px 12px">取消</button>' +
      '<button type="button" class="cs-btn primary" data-a="yes" style="padding:5px 12px">确认修改</button></span>';
    host.parentNode.insertBefore(bar, host);
    host.style.display = 'none';
    bar.querySelector('[data-a="cancel"]').addEventListener('click', function () { bar.remove(); host.style.display = ''; });
    bar.querySelector('[data-a="yes"]').addEventListener('click', function () { bar.remove(); host.style.display = ''; onConfirm(); });
  }

  window.CreativeSettings = {
    // 读取当前默认设定（供首页快速入口直接创建用，按账号隔离）
    getDefaults: function () {
      var saved = loadSaved();
      return {
        name: DEFAULTS.name,
        aspect_ratio: saved.aspect_ratio || DEFAULTS.aspect_ratio,
        style_key: saved.style_key || DEFAULTS.style_key,
        story_background: saved.story_background || DEFAULTS.story_background,
        storyboard_layout_mode: saved.storyboard_layout_mode || DEFAULTS.storyboard_layout_mode,
      };
    },
    open: function (options) {
      var opt = options || {};
      mode = 'create';
      editorCtx = null;
      currentCb = opt.onCreate || function () {};
      Promise.all([initAccount(), initPresets()]).then(function () {
        buildDom();
        setHead('新建创作项目', '为项目设定画幅、画面风格、故事背景与分镜站位方式。除名称外，其余设定可在项目内「创作设定」修改。');
        setFoot('创建并进入小说创作');
        var merged = Object.assign({}, DEFAULTS, loadSaved(), opt.defaults || {});
        fill(merged);
        mask.classList.add('show');
      });
    },
    // 项目内「创作设定」面板：读取当前设定，修改后保存（有内容时走二次确认）
    openEditor: function (options) {
      var opt = options || {};
      if (!opt.projectId) return;
      mode = 'edit';
      editorCtx = opt;
      currentCb = function () {};
      Promise.all([
        initAccount(), initPresets(),
        fetch('/api/projects/' + encodeURIComponent(opt.projectId) + '/settings', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }),
        fetch('/api/projects/' + encodeURIComponent(opt.projectId) + '/content-count', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }),
      ]).then(function (res) {
        var settings = res[2] || {};
        var counts = (res[3] && res[3].counts) || {};
        buildDom();
        setHead('创作设定', (opt.title ? '项目「' + esc(opt.title) + '」' : '当前项目') + ' 的画幅、风格、背景与站位方式。名称可随时修改；已有内容不会删除。');
        setFoot('保存创作设定');
        var cre = settings.creative || {};
        fill(Object.assign({}, DEFAULTS, {
          name: opt.title || '',
          aspect_ratio: cre.aspect_ratio, style_key: cre.style_key,
          story_background: cre.story_background, storyboard_layout_mode: cre.storyboard_layout_mode,
        }));
        // 编辑模式：名称只读（改名请用项目卡片的「重命名」）
        var nameEl = document.getElementById('csName');
        if (nameEl) { nameEl.readOnly = true; nameEl.title = '改名请使用项目卡片的「重命名」'; }
        // 已有内容提示 + 免费重生成入口
        if ((counts.assets || 0) > 0 || (counts.storyboards || 0) > 0) {
          var host = document.getElementById('csStyleDetail');
          if (host) {
            var bar = document.createElement('div');
            bar.className = 'cs-notice';
            bar.innerHTML = '该项目已生成 <b>' + (counts.assets || 0) + '</b> 张资产、<b>' + (counts.storyboards || 0) + '</b> 个分镜。修改风格/画幅后，这些内容会标记为「风格已过期」，不会删除。' +
              '<br><button type="button" class="cs-btn" id="csRegen" style="margin-top:8px;padding:5px 12px">一键按新风格重新生成（免费，0 积分）</button>';
            host.parentNode.insertBefore(bar, host);
            bar.querySelector('#csRegen').addEventListener('click', function () {
              fetch('/api/projects/' + encodeURIComponent(opt.projectId) + '/regenerate-style', {
                method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
              }).then(function (r) { return r.json();               }).then(function (d) {
                if (window.showToast) window.showToast((d && d.message) || '已清除旧风格标记，请逐个重新生成');
              }).catch(function () { if (window.showToast) window.showToast('操作失败，请重试'); });
            });
          }
        }
        mask.classList.add('show');
      }).catch(function () { if (window.showToast) window.showToast('创作设定加载失败，请重试'); });
    },
  };
})();
