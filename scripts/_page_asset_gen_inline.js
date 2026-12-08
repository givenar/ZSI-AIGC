(function(){var t;try{t=new URLSearchParams(location.search).get('appearance')||localStorage.getItem('na-theme-mode')||localStorage.getItem('dreamman-ink-theme')||'dark';}catch(e){}t=t==='light'?'light':'dark';document.documentElement.dataset.appTheme=t;document.documentElement.dataset.inkTheme=t;document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;})();
;


    function escHtml(s) {

      return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;')

                            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');

    }



    function sceneBase(name) {

      const clean = String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim();

      const parts = clean.split(/[\s　]+/).filter(Boolean);

      if (!parts.length) return '';

      if (parts.length > 1) return parts[0].trim();

      const stopWords = new Set([

        '内', '外', '内景', '外景',

        '日', '夜', '晨', '昏', '白天', '夜晚', '黑夜',

        '清晨', '凌晨', '早晨', '上午', '中午', '午后', '下午', '傍晚', '黄昏', '深夜',

        '第二天', '次日', '当天', '同日'

      ]);

      const isStopPart = (part) => {

        if (stopWords.has(part) || /^(第[一二三四五六七八九十\d]+天|次日|当天|同日)/.test(part)) return true;

        const slashParts = part.split(/[\/／]+/).filter(Boolean);

        return slashParts.length > 1 && slashParts.every(p => stopWords.has(p));

      };

      const kept = [];

      for (const part of parts) {

        if (isStopPart(part)) break;

        kept.push(part);

      }

      return (kept.length ? kept : [parts[0]]).join(' ').trim();

    }



    function showToast(text, ms) {

      const el = document.getElementById('toast');

      el.textContent = text;

      el.classList.add('show');

      setTimeout(() => el.classList.remove('show'), ms || 1400);

    }



    // SSE 流式请求辅助：POST 接口返回 text/event-stream，

    // 每帧格式：data: {"c":"chunk"} / {"status":"..."} / {"done":true,...} / {"error":"..."}

    async function streamFetch(url, { body, onChunk, onStatus, onProgress, onDone, onError } = {}) {

      let r;

      try {

        r = await fetch(url, { method: 'POST',

          headers: { 'Content-Type': 'application/json' },

          body: body !== undefined ? JSON.stringify(body) : undefined });

      } catch (err) {

        if (onError) onError(err.message);

        return;

      }

      if (!r.ok) {

        const d = await r.json().catch(() => ({}));

        if (onError) onError(d.error || r.statusText);

        return;

      }

      const ct = (r.headers.get('content-type') || '').toLowerCase();

      if (!ct.includes('text/event-stream')) {

        const text = await r.text().catch(() => '');

        if (onError) onError(text ? `服务端返回了非流式响应：${text.slice(0, 300)}` : '服务端返回了非流式响应');

        return;

      }

      if (!r.body || !r.body.getReader) {

        if (onError) onError('当前环境不支持读取流式响应');

        return;

      }

      const reader = r.body.getReader();

      const dec    = new TextDecoder();

      let buf = '';

      let sawEvent = false;

      const handleLine = line => {

        if (!line.startsWith('data: ')) return;

        sawEvent = true;

        try {

          const d = JSON.parse(line.slice(6));

          if (d.c      !== undefined && onChunk)  onChunk(d.c);

          if (d.status !== undefined && onStatus) onStatus(d.status);

          if (d.progress !== undefined && onProgress) onProgress(d);

          if (d.done   !== undefined && onDone)   onDone(d);

          if (d.error  !== undefined && onError)  onError(d.error);

        } catch {}

      };

      try {

        while (true) {

          const { done, value } = await reader.read();

          if (done) break;

          buf += dec.decode(value, { stream: true });

          const lines = buf.split('\n');

          buf = lines.pop() ?? '';

          for (const line of lines) handleLine(line);

        }

        if (buf.trim()) handleLine(buf.trim());

        if (!sawEvent && onError) onError('流式响应已结束，但没有收到有效数据');

      } catch (err) {

        if (onError) onError('流式连接中断：' + err.message);

      }

    }

  // ── 参考图悬停放大预览 ─────────────────────────────────────────

  (function () {

    const popup    = document.getElementById('img-hover-preview');

    const popupImg = document.getElementById('img-hover-preview-img');

    const MARGIN   = 18;

    const MAX_SIZE = 360;

    let   current  = null;

    let   hideTimer = null;



    function isPreviewTarget(el) {

      if (!el || el.tagName !== 'IMG') return false;

      return el.matches(

        'img.asset-req-thumb, img.scene-ref-thumb, img.ref-img'

      ) || !!el.closest('.img-card');

    }



    function positionPopup(e) {

      const vw = window.innerWidth, vh = window.innerHeight;

      let x = e.clientX + MARGIN, y = e.clientY + MARGIN;

      if (x + MAX_SIZE > vw - 8) x = e.clientX - MAX_SIZE - MARGIN;

      if (y + MAX_SIZE > vh - 8) y = e.clientY - MAX_SIZE - MARGIN;

      if (x < 8) x = 8;

      if (y < 8) y = 8;

      popup.style.left = x + 'px';

      popup.style.top  = y + 'px';

    }



    document.addEventListener('mouseover', e => {

      const el = e.target;

      if (!isPreviewTarget(el)) return;

      clearTimeout(hideTimer);

      current = el;

      const src = el.src;

      // 用原始 URL（去掉缩略图参数）

      const fullSrc = src.replace(/\/thumb(\/pictures\/|\/uploads\/)/, '$1').replace(/\?s=\d+/, '');

      if (popupImg.dataset.src !== fullSrc) {

        popupImg.dataset.src = fullSrc;

        popupImg.src = fullSrc;

      }

      popup.style.opacity = '1';

      popup.style.display = 'block';

      positionPopup(e);

    });



    document.addEventListener('mouseout', e => {

      if (e.target !== current) return;

      hideTimer = setTimeout(() => {

        popup.style.display = 'none';

        current = null;

      }, 80);

    });



    document.addEventListener('mousemove', e => {

      if (!current) return;

      positionPopup(e);

    });

  })();



  // ── 客户资料补填提醒 ──────────────────────────────────────────────

  const PROFILE_FIELD_LABELS = { contact_name: '您的称呼', wechat: '微信号', douyin: '抖音号' };

  const PROFILE_DISMISS_KEY  = 'profile_reminder_dismissed';



  async function checkProfileReminder() {

    if (sessionStorage.getItem(PROFILE_DISMISS_KEY)) return;

    try {

      const r = await fetch('/api/license/status');

      const d = await r.json();

      const missing = d.missing_profile_fields || [];

      if (!missing.length) return;

      document.getElementById('profileReminderFields').innerHTML = missing.map(f =>

        `<div>

          <label style="display:block;font-size:12px;color:var(--muted);margin-bottom:4px">${PROFILE_FIELD_LABELS[f] || f}</label>

          <input type="text" data-field="${f}" placeholder="请输入${PROFILE_FIELD_LABELS[f] || f}" style="width:100%">

        </div>`

      ).join('');

      document.getElementById('profileReminderOverlay').style.display = 'grid';

    } catch (e) { /* 静默失败，不打扰客户 */ }

  }



  function dismissProfileReminder() {

    sessionStorage.setItem(PROFILE_DISMISS_KEY, '1');

    document.getElementById('profileReminderOverlay').style.display = 'none';

  }



  async function submitProfileReminder() {

    const errEl = document.getElementById('profileReminderError');

    errEl.style.display = 'none';

    const inputs = document.querySelectorAll('#profileReminderFields input[data-field]');

    const body = {};

    for (const inp of inputs) {

      const v = inp.value.trim();

      if (!v) {

        errEl.textContent = `${PROFILE_FIELD_LABELS[inp.dataset.field] || inp.dataset.field}不能为空`;

        errEl.style.display = 'block';

        inp.focus();

        return;

      }

      body[inp.dataset.field] = v;

    }

    try {

      const r = await fetch('/api/license/profile', {

        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),

      });

      const d = await r.json();

      if (!d.ok) { errEl.textContent = d.error || '提交失败'; errEl.style.display = 'block'; return; }

      sessionStorage.removeItem(PROFILE_DISMISS_KEY);

      document.getElementById('profileReminderOverlay').style.display = 'none';

      showToast('感谢您的填写');

    } catch (e) {

      errEl.textContent = '网络错误，请稍后重试';

      errEl.style.display = 'block';

    }

  }



  checkProfileReminder();

  
;

  // Browser storage is a recovery hint; its quota/permissions must not stop server work.
  const assetStorageMemory = new Map();
  function assetStorageGet(key) {
    if (assetStorageMemory.has(key)) return assetStorageMemory.get(key);
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function assetStorageSet(key, value) {
    try { localStorage.setItem(key, value); assetStorageMemory.delete(key); }
    catch { assetStorageMemory.set(key, value); }
  }
  function assetStorageRemove(key) {
    try { localStorage.removeItem(key); assetStorageMemory.delete(key); }
    catch { assetStorageMemory.set(key, null); }
  }
  function assetStoredJson(key) {
    try { return JSON.parse(assetStorageGet(key) || 'null'); } catch { return null; }
  }

  let episodeNums = [];
  let episodeNumsLoaded = false;
  const QINGMAN_IMAGE_PROTOCOL = 'qingman-images';
  const ASSET_IMAGE_MODEL_FALLBACKS = Object.freeze([
    { id: 'gpt-image-2.5', label: 'GPT Image 2.5', description: '图片生成 2.5' },
    { id: 'gpt-image-2', label: 'GPT Image 2', description: '清漫标准资产生图模型' },
    { id: 'gpt-image-2-4k', label: 'GPT Image 2（gpt-image-2-4k）', description: '清漫 gpt-image-2-4k 资产生图模型' },
    { id: 'gemini-3.1-flash-image-preview', label: 'Gemini 3.1 Flash Image · Nano Banana 2', description: 'Google 快速生图模型', preview: true },
    { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image · Nano Banana Pro', description: 'Google 高质量生图模型', preview: true },
    { id: 'seedream-5.0-pro', label: 'Seedream 5.0 Pro', description: '2K 生图，最多 10 张参考图' },
  ]);
  const ASSET_IMAGE_MODEL_TYPES = Object.freeze(['人物', '场景', '道具', '人物站位']);
  const ASSET_IMAGE_MODEL_DEFAULTS_BY_TYPE = Object.freeze({
    '人物': 'gpt-image-2',
    '场景': 'gemini-3.1-flash-image-preview',
    '道具': 'gpt-image-2',
    '人物站位': 'gpt-image-2',
  });
  const ASSET_IMAGE_MODEL_IDS = new Set(ASSET_IMAGE_MODEL_FALLBACKS.map(item => item.id));
  const assetImageModelSelects = new Map(
    [...document.querySelectorAll('[data-asset-model-type]')]
      .map(select => [String(select.dataset.assetModelType || ''), select])
  );
  const assetImageModelHint = document.getElementById('assetImageModelHint');
  const ASSET_IMAGE_MODEL_STORAGE_PREFIX = 'assetImageModel';
  let assetImageModels = [];
  let stationImageModel = null;
  let stationImageModels = [];
  let assetImageDefaultModelsByType = {...ASSET_IMAGE_MODEL_DEFAULTS_BY_TYPE};
  let assetImageModelProtocol = '';
  let assetImageModelAllowsSelection = false;
  let assetImageModelsLoaded = false;
  const assetImageModelReady = model => model && model.enabled !== false && model.connected !== false && model.available !== false;

  function assetImageModelStorageKey(assetType) {
    return window.workflowStorageKey(`${ASSET_IMAGE_MODEL_STORAGE_PREFIX}:${assetType}`);
  }

  function normalizedAssetImageModelType(assetType) {
    const value = String(assetType || '').trim();
    return ASSET_IMAGE_MODEL_TYPES.includes(value) ? value : '人物';
  }

  function readStoredAssetImageModel(assetType) {
    try { return String(assetStorageGet(assetImageModelStorageKey(assetType)) || ''); }
    catch { return ''; }
  }

  function storeAssetImageModel(assetType, modelId) {
    try { assetStorageSet(assetImageModelStorageKey(assetType), modelId); }
    catch {}
  }

  function normalizedAssetImageModels(rawModels, configured = false) {
    if (!Array.isArray(rawModels)) return [];
    return rawModels.filter(assetImageModelReady).map(raw => ({
      id: String(raw?.id || '').trim(),
      label: String(raw?.label || raw?.id || '').trim(),
      description: String(raw?.description || '').trim(),
      preview: Boolean(raw?.preview),
      credits_per_image: raw.credits_per_image,
      max_reference_images: raw.max_reference_images,
      enabled: raw.enabled, connected: raw.connected, available: raw.available,
    })).filter(model => model.id && (configured || ASSET_IMAGE_MODEL_IDS.has(model.id)));
  }

  const assetImageModelsForType = assetType => assetType === '人物站位' && stationImageModels.length
    ? stationImageModels : assetImageModels;

  function updateAssetImageModelSelectTitle(assetType) {
    const select = assetImageModelSelects.get(assetType);
    if (!select) return;
    const model = assetImageModelsForType(assetType).find(item => item.id === select.value);
    const details = model ? [model.description, model.preview ? '预览模型' : ''].filter(Boolean) : [];
    select.title = details.join(' · ') || model?.label || '请选择图片生成模型';
  }

  function setAssetImageModelSelectsDisabled(disabled) {
    assetImageModelSelects.forEach((select, assetType) => {
      select.disabled = disabled || (assetType === '人物站位' && !!stationImageModel);
    });
  }

  function renderAssetImageModelOptions(models, preferredModelsByType = {}, { selectable = false, persist = false } = {}) {
    assetImageModels = Array.isArray(models) ? models.filter(model => model?.id) : [];
    ASSET_IMAGE_MODEL_TYPES.forEach(assetType => {
      const select = assetImageModelSelects.get(assetType);
      if (!select) return;
      if (assetType === '人物站位' && stationImageModel) {
        const option = document.createElement('option');
        option.value = stationImageModel.id;
        option.textContent = stationImageModel.label;
        select.replaceChildren(option);
        select.disabled = true;
        select.title = stationImageModel.connected === false ? '站位图生成通道暂不可用' : stationImageModel.label;
        return;
      }
      const typeModels = assetImageModelsForType(assetType);
      const stationChoices = assetType === '人物站位' && stationImageModels.length > 0;
      const typeSelectable = stationChoices || selectable;
      if (!typeModels.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = '平台未返回可用图片模型';
        select.replaceChildren(option);
        select.disabled = true;
        select.title = '图片模型目录不可用';
        return;
      }
      select.replaceChildren(...typeModels.map(model => {
        const option = document.createElement('option');
        option.value = model.id;
        const price = stationChoices && Number.isFinite(model.credits_per_image)
          ? ' · ' + model.credits_per_image + ' 积分/张' : '';
        option.textContent = model.label + price;
        return option;
      }));
      const preferredModel = String(preferredModelsByType[assetType] || '');
      const defaultModel = String(assetImageDefaultModelsByType[assetType] || '');
      const expected = preferredModel || defaultModel;
      const selected = typeModels.some(model => model.id === expected)
        ? expected : stationChoices && expected !== 'seedream-5.5' ? typeModels[0].id
          : typeSelectable ? '' : typeModels[0].id;
      if (typeSelectable && !selected) {
        const option = document.createElement('option');
        option.value = ''; option.disabled = true;
        option.textContent = expected ? '原选择暂不可用，请重新选择' : '请选择图片生成模型';
        select.prepend(option);
      }
      select.value = selected;
      select.disabled = !typeSelectable;
      if (persist && selected) storeAssetImageModel(assetType, selected);
      updateAssetImageModelSelectTitle(assetType);
    });
  }

  function currentServerAssetImageModel(data) {
    const defaultModel = String(data?.default_model || '').trim();
    if (!defaultModel) return [];
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const current = rawModels.find(raw => String(raw?.id || '').trim() === defaultModel) || {};
    return [{
      id: defaultModel,
      label: String(current.label || current.name || defaultModel).trim(),
      description: '平台当前统一配置的图片模型',
      preview: Boolean(current.preview),
    }];
  }

  async function loadAssetImageModels() {
    try {
      const response = await fetch('/api/asset-image-models', { headers: { 'Accept': 'application/json' } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok === false) throw new Error(data.error || '模型目录不可用');
      stationImageModel = data.station_model?.id ? data.station_model : null;
      stationImageModels = normalizedAssetImageModels(data.station_models, true);
      assetImageModelProtocol = String(data.protocol || '').trim();
      const configured = assetImageModelProtocol === 'configured-channel';
      if (assetImageModelProtocol === QINGMAN_IMAGE_PROTOCOL || configured) {
        const returnedModels = normalizedAssetImageModels(data.models, configured);
        const returnedById = new Map(returnedModels.map(model => [model.id, model]));
        const rawById = new Map((Array.isArray(data.models) ? data.models : [])
          .filter(model => model?.id).map(model => [String(model.id).trim(), model]));
        const models = configured ? returnedModels : ASSET_IMAGE_MODEL_FALLBACKS
          .filter(fallback => (rawById.has(fallback.id) ? assetImageModelReady(rawById.get(fallback.id)) : assetImageModelReady(data))
            && (fallback.id !== 'seedream-5.0-pro' || returnedById.has(fallback.id)))
          .map(fallback => {
          const returned = returnedById.get(fallback.id);
          return {
            ...fallback,
            label: returned?.label || fallback.label,
            preview: returned ? Boolean(returned.preview) : Boolean(fallback.preview),
          };
        });
        assetImageModelAllowsSelection = models.length > 0;
        assetImageDefaultModelsByType = configured
          ? Object.fromEntries(ASSET_IMAGE_MODEL_TYPES.map(assetType => [assetType, String(data.default_model || '').trim()]))
          : {...ASSET_IMAGE_MODEL_DEFAULTS_BY_TYPE};
        const preferredModels = Object.fromEntries(ASSET_IMAGE_MODEL_TYPES.map(assetType => [
          assetType,
          readStoredAssetImageModel(assetType) || assetImageDefaultModelsByType[assetType],
        ]));
        renderAssetImageModelOptions(models, preferredModels, {
          selectable: assetImageModelAllowsSelection,
          persist: true,
        });
        assetImageModelHint.textContent = data.connected === false
          ? '平台图片服务暂未连接'
          : stationImageModel ? '人物、场景、道具可独立选择模型' : '各类资产可独立选择模型';
      } else {
        assetImageModelAllowsSelection = false;
        const models = currentServerAssetImageModel(data);
        const currentModel = models[0]?.id || '';
        assetImageDefaultModelsByType = Object.fromEntries(
          ASSET_IMAGE_MODEL_TYPES.map(assetType => [assetType, currentModel])
        );
        renderAssetImageModelOptions(models, assetImageDefaultModelsByType);
        assetImageModelHint.textContent = data.connected === false
          ? '平台图片服务暂未连接'
          : '由平台统一配置，当前页面不可切换';
      }
      assetImageModelsLoaded = true;
    } catch {
      stationImageModel = null;
      stationImageModels = [];
      assetImageModelsLoaded = false;
      assetImageModelProtocol = '';
      assetImageModelAllowsSelection = false;
      assetImageDefaultModelsByType = Object.fromEntries(
        ASSET_IMAGE_MODEL_TYPES.map(assetType => [assetType, ''])
      );
      renderAssetImageModelOptions([], {});
      assetImageModelHint.textContent = '图片模型目录读取失败，请稍后重试';
    }
  }

  function getSelectedAssetImageModel(assetType) {
    const normalizedType = normalizedAssetImageModelType(assetType);
    const select = assetImageModelSelects.get(normalizedType);
    const selected = String(select?.value || '').trim();
    return assetImageModelsForType(normalizedType).some(model => model.id === selected && assetImageModelReady(model)) ? selected : '';
  }

  function getRequestedAssetImageModel(assetType) {
    if (!assetImageModelsLoaded) throw new Error('图片模型目录尚未就绪，请重新读取后再生成。');
    const normalizedType = normalizedAssetImageModelType(assetType);
    if (normalizedType === '人物站位' && stationImageModel) return stationImageModel.id;
    const stationChoices = normalizedType === '人物站位' && stationImageModels.length > 0;
    if (!stationChoices && assetImageModelProtocol !== QINGMAN_IMAGE_PROTOCOL && assetImageModelProtocol !== 'configured-channel') return '';
    const selected = getSelectedAssetImageModel(normalizedType);
    if (!(stationChoices || assetImageModelAllowsSelection) || !selected) throw new Error('已选图片模型暂不可用，请重新选择图片生成模型。');
    return selected;
  }

  function getStationAssetImageModel() {
    return stationImageModel;
  }

  function getRequestedAssetImageModelsByType() {
    return Object.fromEntries(ASSET_IMAGE_MODEL_TYPES.map(assetType => [
      assetType,
      getRequestedAssetImageModel(assetType),
    ]));
  }

  assetImageModelSelects.forEach((select, assetType) => {
    select.onchange = () => {
      if (assetType === '人物站位' ? stationImageModel || !(stationImageModels.length || assetImageModelAllowsSelection)
        : !assetImageModelAllowsSelection) return;
      const selected = getSelectedAssetImageModel(assetType);
      if (!selected) return;
      select.value = selected;
      storeAssetImageModel(assetType, selected);
      updateAssetImageModelSelectTitle(assetType);
    };
  });

  // ── 提示词模板配置（按项目独立存储）──────────────────────────────
  // 四种资产类型（人物/场景/人物站位/道具）统一用同一套公式：
  //   生成提示词 = 风格提示词 + 描述/提取内容 + 默认提示词
  // 各自的 style_prompt/default_prompt 分开存、分开配置。
  // 2026-07-19 起改成跟 novel/script/storyboard 一样走后端按项目落盘（之前误存成
  // 浏览器 localStorage 一个 key、所有项目共享，被判定为设计错误——现在每个项目
  // 各自独立，没配置过的类型用下面几个 DEFAULT_* 兜底。旧的全局版本
  // （/api/asset-prompt-config，GLOBAL_DATA 里的 asset_prompt_config 文件）代码
  // 还留着但前端已经不再调用，新旧不会互相覆盖。
  const PREVIOUS_DEFAULT_CHAR_PROMPT  = `角色肖像图，使用纯白色（#FFFFFF）不透明背景，禁止黑色、灰色、透明背景，中国人，生成全身三视图以及一张面部特写(最左边占满三分之一的位置是超大面部特写)，右边三分之二放正视图、 侧视图、后视图，左边脸部特写不要太窄，严禁在画面中生成任何文字`;
  const DEFAULT_CHAR_PROMPT  = `角色肖像图，使用空白背景，中国人，生成全身三视图以及一张面部特写(最左边占满三分之一的位置是超大面部特写)，右边三分之二放正视图、 侧视图、后视图，左边脸部特写不要太窄，严禁在画面中生成任何文字`;
  const DEFAULT_NON_HUMAN_CHAR_PROMPT = `非人类角色设定图，使用纯白色（#FFFFFF）不透明背景，禁止黑色、灰色、透明背景，必须严格保持描述和参考图中的物种、体型、毛色或机械结构，不得生成人类或类人形。生成同一角色的完整正视图、侧视图、后视图以及头部特写，所有视图身份与外形一致，严禁在画面中生成任何文字。`;
  const PREVIOUS_DEFAULT_SCENE_PROMPT = `场景背景图，不要出现人物，每次生图必须严格按照以下 3x3 布局（九格）执行，先判断这条场景资产是否有独立可见外观（有完整建筑/院落等可从外部观察的形态）。【外观区，3格：若该场景是纯室内空间/子场景、没有独立可见外观，则跳过外观区，把这3格同样用于内部展示，补充内部环境的更多角度或陈设特写，不要空画外观】图1（左上，主视图）：呈现完整的 [环境背景]，[核心主体] 位于其中，光影和透视角度尽可能还原用户提供的参考图。图2（中上，俯视透视图）：高角度的透视图，从上方斜看 [核心主体] 和周围的地面/环境，展现三维空间关系和各功能区相对位置。图3（右上，正交平面顶视图/总平面图）：完美的垂直正上方的正交平面图，展示 [核心主体] 的建筑轮廓和各功能区相对位置关系，完全消除透视变形。【内部区，6格：严格依据 [固定陈设描述] 作图，不允许自行发挥或增减陈设；已经在独立子场景资产里单独出现过的陈设，这里不重复画】图4（左中，入口视角）：从入口向内看的第一视角，展示进门后的空间布局和最显眼的固定陈设。图5（中中，对侧视角）：背对入口方向看向入口，与图4互补，覆盖房间另一侧墙面和陈设。图6（右中，内部俯视平面示意图）：垂直俯视房间内部，按 [固定陈设描述] 标注的位置画出陈设的相对位置和间距，不允许调整或省略任何一件。图7（左下，陈设特写1）：[固定陈设描述] 中最重要的一件陈设的中近景特写，展现材质和摆放朝向。图8（中下，陈设特写2）：[固定陈设描述] 中第二重要的陈设的中近景特写；若只有一件重要陈设，改为内部环境的第三个补充视角。图9（右下，弹性格）：如果 [固定陈设描述] 里还提到其他未单独建子场景的功能区域，用这格补齐前面格子没画到的区域；否则作为整体氛围的补充镜头。一致性与限制要求（绝对强制）：九个视角必须在同一张图片中生成。必须保持绝对统一的 [艺术风格]、[光影类型]、材质纹理和物体特征。严禁在画面中生成任何字母、数字（如1-9）、指示线或多余的 UI 标记。`;
  const DEFAULT_SCENE_PROMPT = `场景背景图，不要出现人物，每次生图必须严格按照以下 2x2 布局（四格）执行：图 1 (左上，主视图)：呈现完整的 [环境背景]，[核心主体] 位于其中，光影和透视角度尽可能还原用户提供的参考图。图 2 (右上，正面聚焦视图)：调整为更正面的透视角度，拉近并聚焦于 [核心主体]，展现空间深度。图 3 (左下，高处俯视透视图)：高角度的透视图，从上方斜看 [核心主体] 和周围的地面/环境。图 4 (右下，正交平面顶视图)：完美的垂直正上方的正交平面图，展示 [核心主体] 在地面上的精确形状和位置，完全消除透视变形。一致性与限制要求（绝对强制）：四个视角必须在同一张图片中生成。必须保持绝对统一的 [艺术风格]、[光影类型]、材质纹理和物体特征。严禁在画面中生成任何字母、数字（如1,2,3,4）、指示线或多余的 UI 标记。`;
  const DEFAULT_POS_PROMPT   = ``;
  const PREVIOUS_DEFAULT_PROP_PROMPT  = `道具/物品参考图，纯色空白背景，写实质感，突出材质与细节纹理，生成三视图：左侧为正面图（完整展示道具全貌），中间为45度侧视图（展现立体轮廓与厚度），右侧为局部细节特写（放大展示关键纹理、文字、磨损痕迹等标志性特征）。三视图必须保持完全一致的材质、颜色、尺寸比例和光影风格，严禁在画面中生成任何多余的文字、编号或标注。`;
  const DEFAULT_PROP_PROMPT  = `道具/物品参考图，纯色空白背景，写实质感，突出材质与细节纹理，生成三视图：左侧为正面图（完整展示道具全貌），中间为45度侧视图（展现立体轮廓与厚度），右侧为局部细节特写（放大展示关键纹理、文字、磨损痕迹等标志性特征）。三视图必须保持完全一致的材质、颜色、尺寸比例和光影风格，严禁在画面中生成任何多余的文字、编号或标注。`;

  // 默认统一画风：3D 国风动漫。四种资产类型共用同一风格前缀，避免逐张随机出图导致
  // 人物/场景/道具风格互不相同。用户可在「生图提示词配置」里改成自己的风格。
  const DEFAULT_STYLE_PROMPT = '3D国风动漫风格';
  let promptConfig = {};
  function applyPromptConfigDefaults(cfg) {
    cfg['人物'] = { style_prompt: DEFAULT_STYLE_PROMPT, default_prompt: DEFAULT_CHAR_PROMPT, ...(cfg['人物'] || {}) };
    cfg['场景'] = { style_prompt: DEFAULT_STYLE_PROMPT, default_prompt: DEFAULT_SCENE_PROMPT, ...(cfg['场景'] || {}) };
    cfg['人物站位'] = { style_prompt: DEFAULT_STYLE_PROMPT, default_prompt: DEFAULT_POS_PROMPT, ...(cfg['人物站位'] || {}) };
    cfg['道具'] = { style_prompt: DEFAULT_STYLE_PROMPT, default_prompt: DEFAULT_PROP_PROMPT, ...(cfg['道具'] || {}) };
    if (cfg['人物'].default_prompt === PREVIOUS_DEFAULT_CHAR_PROMPT) cfg['人物'].default_prompt = DEFAULT_CHAR_PROMPT;
    if ([PREVIOUS_DEFAULT_SCENE_PROMPT, PREVIOUS_DEFAULT_SCENE_PROMPT.replace('3x3 布局（九格）', '2×2布局（4宫格）')].includes(cfg['场景'].default_prompt)) cfg['场景'].default_prompt = DEFAULT_SCENE_PROMPT;
    if (cfg['道具'].default_prompt === PREVIOUS_DEFAULT_PROP_PROMPT) cfg['道具'].default_prompt = DEFAULT_PROP_PROMPT;
    return cfg;
  }
  // renderGrid() 会用 composePrompt() 算只读展示文本，必须等这份配置真正从后端取到
  // 之后再渲染，不然会闪一下默认提示词又被换掉——所以启动时用 Promise.all 等它。
  async function loadPromptConfig() {
    try {
      const r = await fetch('/api/project-prompt-config');
      promptConfig = applyPromptConfigDefaults(r.ok ? (await r.json() || {}) : {});
    } catch {
      promptConfig = applyPromptConfigDefaults({});
    }
  }
  function savePromptConfigToServer() {
    fetch('/api/project-prompt-config', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(promptConfig),
    }).catch(() => {});
  }

  function assetRenderStyle(style, item, semantic) {
    const value = String(style || '').trim();
    // Expand only the short Guoman preset; preserve deliberately customized styles.
    const shortName = value.replace(/[\s，,。.!！；;、·-]/g, '').toLowerCase();
    if (item.type !== '人物' || semantic?.nonHuman || item.variant_type === 'derivative' || !['3d国风', '3d国漫', '3d国风动漫风格', '3d国漫动漫风格'].includes(shortName)) return value;
    return value + '\n中国3D动画电影角色设定：风格化CG建模，清晰简练的五官轮廓，动画材质与柔和棚光，皱纹以简洁雕刻形体表现，保持描述中的年龄、脸型和正常身体比例。纯白无景背景。';
  }

  function composeNativeAssetPrompt(item) {
    // 站位环节产出的提示词（新流程整集一份挂在每条站位资产上；旧流程每张宫格大图
    // 一份）自带渲染/一致性开头，再往外套一层站位风格词+默认词只会互相打架，所以
    // 原样使用（开头的「文件N是…」参考图对照行仍由 updatePositioningPrompt 按实际
    // 选中的参考图现拼）。
    if (item.prompt_selfcontained) return (item.image_prompt || item.description || '').trim();
    if (item.type === '人物' || item.type === '场景' || item.type === '道具') {
      const cfg   = promptConfig[item.type] || {};
      const desc  = item.description || item.image_prompt || '';
      // 统一画风：内置的 3d国风 预设展开成稳定、可复现的中文风格描述，
      // 保证人物/场景/道具用同一套风格，不会被模型逐张随机发挥。
      const style = assetRenderStyle(cfg.style_prompt, item);
      const parts = [style, desc, cfg.default_prompt];
      // 子场景延续性：只对子场景自身生效（不含子场景的变体，那种参考的是子场景自己的图，
      // 走 isDerivative 那套），保证材质/年代/风格跟大场景统一——见 ADR-0007。
      // 拼进这里而不是只在生成时临时加，是为了让这句话在只读提示词文本框里也能看到。
      if (item.type === '场景' && item.scene_parent_of && item.variant_type !== 'derivative') {
        const parentScene = assets.find(a => a.id === item.scene_parent_of);
        const parentName  = parentScene ? (parentScene.name || parentScene.base_name) : '';
        if (parentName) {
          parts.push(`【子场景延续性】这是"${parentName}"内部的一个具体角落，材质、建造年代、整体风格和光照基调必须与参考图中的大场景保持统一，不要求构图或具体建筑外观相同。`);
        }
      }
      return parts.map(s => (s || '').trim()).filter(Boolean).join('\n');
    }
    if (item.type === '人物站位') {
      const cfg   = promptConfig[item.type] || {};
      const style = assetRenderStyle(cfg.style_prompt, item);
      const parts = [style, item.description || item.image_prompt, cfg.default_prompt]
                      .map(s => (s || '').trim()).filter(Boolean);
      return parts.join('\n');
    }
    return item.description || item.image_prompt || '';
  }

  function composePrompt(item) {
    if (['人物', '场景', '道具'].includes(item.type)) {
      if (item.edited_image_prompt != null) return item.edited_image_prompt;
      return composeNativeAssetPrompt(item);
    }
    if (item.edited_image_prompt != null) return item.edited_image_prompt;
    if (item.type === '人物站位') {
      const cfg   = promptConfig[item.type] || {};
      // description is only the asset-list summary. The extracted image_prompt
      // carries the actual blocking, poses and spatial relationships.
      const parts = [cleanStationBody(item.image_prompt || item.description, item.ref_characters || [])]
                      .map(s => (s || '').trim()).filter(Boolean);
      return parts.join('\n');
    }
    return item.description || item.image_prompt || '';
  }

  // ── 提示词自动保存（防抖 800ms）────────────────────────────────────
  const _promptSaveTimers = {};
  function schedulePromptSave(id, value) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    item.edited_image_prompt = value;
    clearTimeout(_promptSaveTimers[id]);
    _promptSaveTimers[id] = setTimeout(async () => {
      try {
        const r = await fetch(`/api/extracted-assets/${encodeURIComponent(id)}`, {
          method: 'PATCH', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({edited_image_prompt: value}),
        });
        const d = await r.json();
        if (!r.ok || !d.ok) throw new Error(d.error || '保存失败');
      } catch (e) { showToast('提示词未保存：' + e.message, 4000); }
    }, 400);
  }
  document.addEventListener('input', e => {
    if (e.target.matches('.ag-prompt:not([readonly])')) schedulePromptSave(e.target.dataset.id, e.target.value);
  });

  let assets        = [];
  let assetsLibrary = [];
  let importedScriptContent = '';
  let hasImportedScript = false;
  let voiceList     = [];  // [{name, url}]
  let filter        = '全部';
  let charSubFilter = '原版';   // 人物子 tab: 原版 | 即梦版
  let posSubFilter  = '原版';   // 站位子 tab: 原版 | 打码版
  let posReviewFilter = '全部'; // 站位图审核筛选: 全部 | 待审核 | 已通过
  const refSelections = {}; // { extractedAssetId: Set<libraryAssetId> }
  const manualRefSelections = {}; // { extractedAssetId: Set<libraryAssetId> }
  const basePrompts   = {}; // { extractedAssetId: string } — 站位提示词去掉参考图前缀后的原始内容

  // 音色试听用的全局 audio 元素
  const _voiceAudio = new Audio();
  let _voicePlayingId = null; // 正在试听的资产 id

  _voiceAudio.addEventListener('ended', () => {
    _voicePlayingId = null;
    document.querySelectorAll('.ag-voice-play').forEach(b => { b.textContent = '▶'; b.title = '试听'; });
  });

  async function loadVoices() {
    try { voiceList = await fetch('/api/voices').then(r => r.json()); } catch { voiceList = []; }
  }

  function toggleVoicePreview(id, url, btn) {
    if (_voicePlayingId === id) {
      _voiceAudio.pause(); _voiceAudio.currentTime = 0;
      _voicePlayingId = null;
      btn.textContent = '▶'; btn.title = '试听';
    } else {
      _voiceAudio.src = url;
      _voiceAudio.play();
      _voicePlayingId = id;
      document.querySelectorAll('.ag-voice-play').forEach(b => { b.textContent = '▶'; b.title = '试听'; });
      btn.textContent = '⏹'; btn.title = '停止';
    }
  }

  async function saveVoice(id, voiceName) {
    const item = assets.find(a => a.id === id);
    if (item) item.voice = voiceName || null;
    await fetch(`/api/extracted-assets/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ voice: voiceName || null }),
    });
  }

  // 将 /pictures/<pid>/<fname> 或 /uploads/... 转换为缩略图 URL
  function thumbUrl(url, size) {
    if (url && url.startsWith('/data/') && /\.(png|jpe?g|webp)(?:\?|$)/i.test(url))
      return url + (url.includes('?') ? '&' : '?') + 'preview=512';
    if (url && (url.startsWith('/pictures/') || url.startsWith('/uploads/')))
      return '/thumb' + url + '?s=' + size;
    return url;
  }

  // 站位图的参考图优先直接引用分镜块自带的「当前场景」「出现人物」「道具」结构化字段——
  // 这是提取站位图时就存好的（main.py 的 ref_scene_name / ref_characters / ref_props），
  // 不用再去猜大模型生成的站位描述文本里到底有没有提到名字。
  // 找不到就按 base_name 兜底（分镜里的场景名通常是原版名，实际用的是某个变体；道具名字
  // 本来就是精确的最终名字，没有 base_name 可退，找不到就是真的没有）。
  // 返回 null 表示这条站位资产是改动前提取的、没有这几个字段，调用方应回退到旧的文本匹配。
  const rescannedReferenceIds = {};
  function referenceReady(a) {
    return !!(a.asset_id && assetsLibrary.some(lib => lib.id === a.asset_id && lib.url));
  }
  function positionReferenceCandidates(item, text) {
    const ids = item && rescannedReferenceIds[item.id];
    if (ids) return ids.map(id => assets.find(a => a.id === id)).filter(Boolean);
    const meta = item ? getRefFromSceneMeta(item) : null;
    if (meta) return meta;
    // 带站位签名却没有结构化字段的旧数据，不再按全文乱猜，避免把无关素材带进参考图。
    if (item && item.station_signature) return [];
    return getRefFromPrompt(text);
  }
  function sceneNameCoverage(name, heading) {
    const clean = value => String(value || '').normalize('NFKC')
      .replace(/[\s·、，,。；;：:（）()【】\[\]内外日夜晨昏上下左右前后]/g, '');
    const a = clean(name);
    const b = clean(heading);
    if (!a) return 0;
    let best = 0;
    for (let i = 0; i < a.length; i += 1) {
      for (let j = 0; j < b.length; j += 1) {
        let k = 0;
        while (a[i + k] && b[j + k] && a[i + k] === b[j + k]) k += 1;
        if (k > best) best = k;
      }
    }
    return best / a.length;
  }
  // 用本站位自己的剧本标题挑场景资产；旧数据的 ref_scene_names 可能整批都指向同一张场景。
  function pickStationSceneName(item) {
    const scenes = assets.filter(x => x.type === '场景' && x.name);
    const heading = String(item?.ref_scene_name || '').trim();
    if (heading && scenes.length) {
      let best = null;
      for (const scene of scenes) {
        const score = sceneNameCoverage(scene.name, heading);
        if (!best || score > best.score) best = { name: scene.name, score };
      }
      if (best && best.score >= 0.6) return best.name;
    }
    if (Array.isArray(item?.ref_scene_names) && item.ref_scene_names.length) return item.ref_scene_names[0];
    if (heading) {
      return heading.replace(/(?:内|外|日|夜|晨|昏|上午|下午|傍晚|清晨|白天|凌晨|雨|晴|雪)/g, '').trim();
    }
    return '';
  }
  function getRefFromSceneMeta(item) {
    // station_signature 存在时只允许当前站位的精确场景、精确出场主体和贯穿道具。
    // ref_scene_names 仅保留给旧数据兼容；新数据绝不能把同集其他场景并进来。
    const hasSceneNames = (Array.isArray(item.ref_scene_names) && item.ref_scene_names.length) || item.ref_scene_name;
    if (!hasSceneNames && !(item.ref_characters && item.ref_characters.length)
        && !(item.ref_props && item.ref_props.length)) return null;
    const names = [];
    // 场景以本场标题匹配最相近的一张；人物/道具仍用声明的结构化名称。
    const sceneName = pickStationSceneName(item);
    if (sceneName) names.push(sceneName);
    if (Array.isArray(item.ref_characters)) names.push(...item.ref_characters);
    if (Array.isArray(item.ref_props)) names.push(...item.ref_props);

    const matched = [];
    const seen = new Set();
    for (const raw of names) {
      const target = (raw || '').trim().toLowerCase();
      if (!target) continue;
      // Resolve explicit names first; aliases must identify one asset, never all matches.
      const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase();
      const key = normalize(target);
      const candidates = assets.filter(x => x.type !== '人物站位');
      const exact = candidates.filter(x => normalize(x.name) === key);
      let a = exact.find(referenceReady) || exact[0];
      if (!a) {
        const aliases = candidates.filter(x => {
          const values = Array.isArray(x.aliases) ? x.aliases : String(x.aliases || '').split(/[,，、;；]/);
          return values.some(value => normalize(value) === key);
        });
        if (aliases.length === 1) a = aliases[0];
      }
      if (!a) {
        const bases = candidates.filter(x => normalize(x.base_name) === key);
        // Ambiguous variants require an explicit name; do not silently pick another costume.
        if (bases.length === 1) a = bases[0];
      }
      if (a && !seen.has(a.id)) { matched.push(a); seen.add(a.id); }
    }
    return matched;
  }

  // 从提示词文本中匹配已定义的关联资产（按名称或别名）—— 站位图的旧版兜底方案，
  // 仅用于改动前（没有 ref_scene_name/ref_characters 字段）提取出来的条目。
  function getRefFromPrompt(promptText) {
    const text = String(promptText || '').normalize('NFKC');
    if (!text) return [];

    // 收集所有候选：(资产, 匹配名, 名字长度)
    const hits = [];
    for (const a of assets) {
      if (a.type === '人物站位') continue;
      const names = [a.name].filter(Boolean).map(n => String(n).normalize('NFKC'));
      const aliases = Array.isArray(a.aliases)
        ? a.aliases
        : String(a.aliases || '').split(',');
      aliases.forEach(alias => {
        const name = String(alias || '').normalize('NFKC').trim();
        if (name) names.push(name);
      });
      // 取该资产能匹配到的最长名字
      let bestName = null;
      for (const n of names) {
        if (text.includes(n) && (!bestName || n.length > bestName.length)) bestName = n;
      }
      if (bestName) hits.push({ asset: a, name: bestName, len: bestName.length });
    }

    // 按匹配名长度降序排——长名字优先占位
    hits.sort((a, b) => b.len - a.len || Number(referenceReady(b.asset)) - Number(referenceReady(a.asset)));

    // 长名字先占位，短名字如果已被覆盖则跳过
    let masked = text;
    const matched = [];
    for (const h of hits) {
      if (masked.includes(h.name)) {
        matched.push(h.asset);
        while (masked.includes(h.name)) {
          masked = masked.replace(h.name, '\x00'.repeat(h.name.length));
        }
      }
    }
    // A qualified character name and its bare name are one reference, not
    // two people. Keep distinct explicitly named variants (young/old).
    const norm = n => String(n || '').normalize('NFKC').trim();
    return matched.filter(a => !(a.type === '人物' && matched.some(b =>
      b !== a && b.type === '人物' && /\([^()]+\)$/.test(norm(b.name)) &&
      norm(b.name).replace(/\([^()]+\)$/, '').trim() === norm(a.name)
    )));
  }

  function getManualRefSet(eid) {
    if (!manualRefSelections[eid]) {
      const item = assets.find(a => a.id === eid);
      manualRefSelections[eid] = new Set(item?.manual_ref_asset_ids || []);
    }
    return manualRefSelections[eid];
  }

  function compactReferenceDescription(asset) {
    return String(asset?.description || '').replace(/\s+/g, ' ').trim().slice(0, 96);
  }

  function inferReferenceIdentity(asset) {
    if (!asset || asset.type !== '人物') return null;
    // Keep in sync with _positioning_entity_semantics: costume/name words are
    // not species evidence. Prefer the user's description over generated text.
    let subject = String(asset.description || asset.image_prompt || '');
    if (asset.name && subject.startsWith(asset.name)) subject = subject.slice(asset.name.length);
    subject = subject.replace(/(?:不是|并非)[^，,。；;\n]*/g, '');
    const text = subject.split(/身穿|穿着|头戴|佩戴|身披|手持|抱着|牵着|旁边|身旁|如同|犹如|宛如|像|绣有|绣着|纹有|印有|饰有|龙袍|龙纹|龙椅|龙冠|龙凤|虎纹|虎皮|狮纹|兽纹|图案|纹样|纹身/)[0];
    const rules = [
      { pattern: /土狗|犬类|犬种|巨型犬|大型犬|中型犬|小型犬|宠物犬|小狗|大狗|狗狗|狗崽|\bdog\b|\bcanine\b/i,
        label: '犬类/狗，非人类', requirement: '必须保持四足犬形和犬类头身结构，严禁生成人或类人形' },
      { pattern: /猫咪|小猫|大猫|家猫|宠物猫|猫科|\bcat\b|\bfeline\b/i,
        label: '猫科宠物/猫，非人类', requirement: '必须保持四足猫形和猫科头身结构，严禁生成人或类人形' },
      { pattern: /鸟类|小鸟|飞鸟|雄鹰|老鹰|鹦鹉|乌鸦|喜鹊|仙鹤|孔雀|\bbird\b|\beagle\b/i,
        label: '鸟类，非人类', requirement: '必须保持喙、羽毛、翅膀和鸟类身体结构，严禁生成人或类人形' },
      { pattern: /动物|野兽|兽类|狼|狐狸|狐妖|老虎|虎妖|狮子|豹子|熊猫|黑熊|白熊|兔子|马匹|骏马|牛犊|山羊|绵羊|小猪|野猪|梅花鹿|长颈鹿|大象|猴子|猿|蛇|龙|鱼|鲸|鲨|\banimal\b|\bwolf\b|\bfox\b|\btiger\b|\blion\b/i,
        label: '非人类动物', requirement: '必须保持资产描述中的动物物种和自然身体结构，严禁生成人或类人形' },
      { pattern: /机器人|机械人|机械体|机甲|仿生机械|\brobot\b|\bandroid\b/i,
        label: '机器人/机械角色，非人类', requirement: '必须保持机械结构，严禁生成人类皮肤与人类身体' },
    ];
    const human = text.match(/(?<!非)人类|男性|女性|男人|女人|男孩|女孩|少年|少女|青年|中年|老年|老者|\bhuman\b/i);
    const candidates = rules.map(rule => ({...rule, match: text.match(rule.pattern)}))
      .filter(rule => rule.match).sort((a, b) => a.match.index - b.match.index);
    const matched = candidates[0];
    if (human && (!matched || human.index < matched.match.index)) {
      return { label: '人类', requirement: '保持人类面部、皮肤和身体结构；服饰纹样不代表物种，禁止兽头或动物化', nonHuman: false, human: true };
    }
    return matched ? { ...matched, nonHuman: true } : { label: '已确认角色', requirement: '', nonHuman: false };
  }

  function semanticReferenceAsset(extracted, library) {
    if (extracted) return extracted;
    return assets.find(asset =>
      asset.id === library?.source_asset_id ||
      (library?.asset_id && asset.asset_id === library.asset_id)
    ) || null;
  }

  function referencePromptName(extracted, library) {
    return extracted?.name || library?.name || '未命名参考';
  }

  function positioningIdentityGuard(selected) {
    const constraints = selected
      .filter(ref => ref.semantic?.nonHuman || ref.semantic?.human)
      .map(ref => `${ref.name}是${ref.semantic.label}，${ref.semantic.requirement}`);
    return constraints.length ? `主体身份硬约束：${constraints.join('；')}。\n` : '';
  }

  function positioningWhitelistGuard(item) {
    if (!item?.station_signature) return '';
    const scene = String(item.ref_scene_name || '未指定').trim();
    const characters = Array.isArray(item.ref_characters) ? item.ref_characters.filter(Boolean) : [];
    const props = Array.isArray(item.ref_props) ? item.ref_props.filter(Boolean) : [];
    const expected = Number.isFinite(Number(item.expected_subject_count))
      ? Number(item.expected_subject_count) : characters.length;
    return [
      `场景白名单：仅允许${scene}。`,
      `画面主体白名单：必须且只能出现${expected}个主体：${characters.join('、') || '无'}。`,
      `固定道具白名单：${props.join('、') || '无'}。`,
      '禁止项：禁止加入其他站位、其他场景、其他人物或动物；禁止合并、替换、复制或重复主体。',
    ].join('\n') + '\n';
  }

  function cleanStationBody(text, names=[]) {
    const appearance=new RegExp("\\d+\\s*岁|男性|女性|体态|肩宽|身材|体型|脸型|面容|五官|肤色|皮肤|发型|头发|长发|短发|黑发|白发|胡子|胡须|身穿|穿着|身着|身披|头戴|束冠|佩戴|腰佩|穿[^，,。；;\\n]{0,12}(?:衣|袍|服|裙|靴|鞋)|黑色革靴|玉带|面部[^，,。；;\\n]{0,8}(?:棱|削|轮廓)"),spatial=new RegExp("位于|站在|坐在|躺在|跪在|蹲在|面向|朝向|背对|面对|靠在|依偎|抱着|扶着|握着|手持|独自站立|站立|坐着|躺着|骑在|骑乘"),guards=new RegExp("^(?:文件\\d+是|图\\d+是|主体身份硬约束：|资产身份硬约束：|场景白名单：|画面主体白名单：|固定道具白名单：|禁止项：)");
    const result=[];
    for(const line of String(text||'').split('\n')) {
      if(guards.test(line.trim())||line.trim().startsWith('按对应参考图片保持人物和场景一致'))continue;
      const kept=[];
      for(let clause of line.split(/[，,。；;]/)) {
        clause=clause.trim();if(!clause)continue;
        const feature=clause.match(appearance);
        if(feature) {
          const named=[...names].sort((a,b)=>b.length-a.length).find(n=>clause.includes(n))||'';
          const before=clause.slice(0,feature.index).trim(),tail=clause.slice(feature.index+feature[0].length),suffix=tail.match(spatial);
          const after=suffix?tail.slice(suffix.index):'';
          if(spatial.test(before))clause=before;
          else if(after)clause=(named&&!after.includes(named)?named:'')+after;
          else continue;
        }
        if(!kept.includes(clause))kept.push(clause);
      }
      if(kept.length)result.push(kept.join('，')+'。');
    }
    const body=result.join('\n').trim();
    return body.replace(/(?:身体正面)?(?:朝向|面向)([^，,。；;\n]{1,16})/g,(whole,destination)=>{
      const exact=destination.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      return new RegExp(exact+'(?:位于|在)(?:画面)?背景').test(body)?'背对镜头，面朝背景中的'+destination.trim():whole;
    });
  }
  function composePositioningPromptText(item, selected, baseText) {
    // 站位图 = 分镜剧照：必须用上场景/人物参考图，而不是画俯视调度示意图。
    // 前缀明确标出每张参考图的类型与名字，模型才知道「文件N」该对应谁。
    const refType = ref => (ref.type === '场景' ? '场景' : (ref.type === '道具' ? '道具' : '人物'));
    const prefix = selected.length
      ? selected.map((ref, i) => `文件${i + 1}是${refType(ref)}「${ref.name}」`).join('，') + '。\n'
      : '';
    const rule = '按参考图生成一张电影分镜画面：场景环境、建筑结构、材质与光线严格来自场景参考图；每个人物的脸型五官、发型、年龄感、服装与体型严格来自各自的人物参考图，画面中必须能认出是同一批角色；按文字描述安排人物的位置（左右、前后、远近）、朝向、距离、姿态与动作关系。这是正式分镜剧照，不是平面示意图：禁止正交俯视/顶视平面图、俯视小人、火柴人、剪影图标、角色名标注、机位图标、箭头与任何文字。\n';
    return prefix + rule + cleanStationBody(baseText, item.ref_characters || []);
  }

  const refSelectionSeen = {};
  function syncPositionRefs(eid, refList) {
    const selected = refSelections[eid] || (refSelections[eid] = new Set());
    const seen = refSelectionSeen[eid] || (refSelectionSeen[eid] = new Set());
    for (const asset of refList) {
      const id = asset.asset_id;
      if (!id || !assetsLibrary.some(row => row.id === id && row.url)) continue;
      if (!seen.has(id)) { selected.add(id); seen.add(id); }
    }
    return selected;
  }

  function selectedPositionRefs(eid, baseText) {
    // 必须跟卡片上缩略图用的是同一份候选列表（getRefFromSceneMeta 优先，找不到
    // 结构化字段才回退文本匹配），不能这边自己另用 getRefFromPrompt 单独算一遍——
    // 两份列表条目、顺序都可能对不上，会导致"文件几是谁"和显示/提交的图片顺序
    // 不一致，也会出现缩略图那边全取消了、这边残留字段却还判定选中的情况。
    const item = assets.find(a => a.id === eid);
    const refList = positionReferenceCandidates(item, baseText);
    const autoSel = syncPositionRefs(eid, refList);
    const manualSel = getManualRefSet(eid);
    const out = [];
    const seen = new Set();
    refList.forEach(ea => {
      if (!ea.asset_id || !autoSel.has(ea.asset_id)) return;
      const lib = assetsLibrary.find(la => la.id === ea.asset_id);
      if (!lib || seen.has(lib.id)) return;
      seen.add(lib.id);
      const semantic = inferReferenceIdentity(ea);
      out.push({
        id: lib.id, name: ea.name || lib.name, promptName: referencePromptName(ea, lib),
        semantic, url: lib.url, manual: false, type: ea.type || '人物',
      });
    });
    manualSel.forEach(aid => {
      const lib = assetsLibrary.find(la => la.id === aid);
      if (!lib || seen.has(lib.id)) return;
      seen.add(lib.id);
      const source = semanticReferenceAsset(null, lib);
      out.push({
        id: lib.id, name: lib.name, promptName: referencePromptName(source, lib),
        semantic: inferReferenceIdentity(source), url: lib.url, manual: true,
        type: lib.group || lib.type || source?.type || '人物',
      });
    });
    // 保留全部选图及其顺序；超出供应商上限由后端明确报错，不静默删除参考图。
    return out;
  }

  // 去掉站位提示词最前面的参考文件前缀行（"文件1是A，文件2是B，\n" 或旧格式 "图1是A，图2是B，\n"）
  function stripRefPrefix(prompt) {
    const lines = (prompt || '').split('\n');
    if (lines[0] && (/^文件\d+是/.test(lines[0]) || /^图\d+是/.test(lines[0]))) lines.shift();
    while (lines[0] && /^(?:按参考图生成一张电影分镜画面|按对应参考图片保持人物和场景一致|(?:主体|资产)身份硬约束：|场景白名单：|画面主体白名单：|固定道具白名单：|禁止项：)/.test(lines[0])) lines.shift();
    return lines.join('\n').trimStart();
  }

  // 根据当前选中参考图重新生成前缀并更新 textarea
  function updatePositioningPrompt(eid) {
    const ta = document.querySelector(`.ag-prompt[data-id="${CSS.escape(eid)}"]`);
    if (!ta) return;
    const item = assets.find(a => a.id === eid);
    const baseText = basePrompts[eid] || (item ? stripRefPrefix(composePrompt(item)) : '');
    const selected = selectedPositionRefs(eid, baseText);
    ta.value = composePositioningPromptText(item, selected, baseText);
  }

  // 重新扫描当前提示词，识别参考图并刷新卡片
  async function rescanRefs(eid) {
    try {
      const responses = await Promise.all([
        fetch('/api/extracted-assets', {cache:'no-store'}),
        fetch('/api/assets', {cache:'no-store'})
      ]);
      if (responses.some(r => !r.ok)) throw new Error('无法刷新参考素材，请稍后重试');
      const [latest, library] = await Promise.all(responses.map(r => r.json()));
      if (!Array.isArray(latest) || !Array.isArray(library)) throw new Error('参考素材列表格式无效');
      assets = latest;
      assetsLibrary = [...new Map([...assetsLibrary, ...library].map(a => [a.id,a])).values()];
      const item = assets.find(a => a.id === eid);
      if (!item) throw new Error('当前站位已不存在，请刷新页面');
      basePrompts[eid] = stripRefPrefix(composePrompt(item));
      const fromText = getRefFromPrompt(basePrompts[eid]);
      const refList = fromText.length ? fromText : (getRefFromSceneMeta(item) || []);
      rescannedReferenceIds[eid] = refList.map(a => a.id);
      const autoSel = new Set(refList.filter(referenceReady).map(a => a.asset_id));
      refSelections[eid] = autoSel;
      refSelectionSeen[eid] = new Set(autoSel);
      updateCardStatus(eid);
      const pending = refList.filter(a => !referenceReady(a)).length;
      showToast(`已识别 ${autoSel.size} 张可用参考图` + (pending ? `，另有 ${pending} 项尚未生成，可手动补图` : '') + '；手动选图已保留', 4000);
    } catch (error) { showToast(error.message || '识别参考图失败，请重试',4000); }
  }

  const TYPE_COLOR = {
    '人物':    {bg:'rgba(139,92,246,.15)', color:'#c4b5fd'},
    '场景':    {bg:'rgba(34,197,94,.12)',  color:'#86efac'},
    '道具':    {bg:'rgba(245,158,11,.12)', color:'#fbbf24'},
    '人物站位':{bg:'rgba(14,165,233,.15)', color:'#38bdf8'},
  };

  const STATUS_MAP = {
    pending:    {label:'待生成',  cls:''},
    generating: {label:'生成中…', cls:'amber'},
    done:       {label:'已完成',  cls:'green'},
    failed:     {label:'失败',    cls:'red'},
    cancelled:  {label:'已取消',  cls:''},
  };

  function taskProgressValue(item) {
    const value = Number(item.task_progress);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
  }

  const TASK_PHASE_LABELS = {
    queued: '排队等待', pending: '排队等待', queueing: '排队中', submitting: '提交中',
    processing: '模型生成中', generating: '模型生成中', uploading: '上传结果',
    saving: '保存图片', finalizing: '收尾处理',
  };
  const _assetTaskStartedAt = new Map();

  function buildTaskProgressHtml(item) {
    if (!['generating', 'failed', 'cancelled'].includes(item.status)) return '';
    const progress = taskProgressValue(item);
    const rawPhase = String(item.task_phase || '');
    const phase = TASK_PHASE_LABELS[rawPhase] || rawPhase || (item.status === 'failed' ? '生成失败' : '正在处理');
    const message = item.task_error || item.task_message || '';
    const tone = item.status === 'failed' ? '#f87171' : item.status === 'cancelled' ? '#94a3b8' : '#fbbf24';
    // 长任务补充已用时间与预计剩余，避免只有百分比看不出是否卡住
    const taskKey = item.id == null ? '' : String(item.id);
    if (taskKey && item.status === 'generating' && !_assetTaskStartedAt.has(taskKey)) _assetTaskStartedAt.set(taskKey, Date.now());
    if (taskKey && item.status !== 'generating') _assetTaskStartedAt.delete(taskKey);
    let elapsedText = '';
    if (taskKey && item.status === 'generating') {
      const elapsed = Math.max(0, Math.round((Date.now() - _assetTaskStartedAt.get(taskKey)) / 1000));
      let etaText = ' · 正在排队或初始化';
      if (progress !== null && progress > 0 && progress < 100) etaText = ` · 预计还需约 ${Math.max(1, Math.round(elapsed * (100 - progress) / progress))}s`;
      elapsedText = ` · 已用 ${elapsed}s${etaText}`;
    }
    const progressText = (progress === null ? '等待服务返回阶段进度' : `阶段进度 ${Math.round(progress)}%`) + elapsedText;
    return `
      <div style="margin:8px 10px 0;padding:8px 10px;border:1px solid ${tone}55;background:${tone}0f;border-radius:8px">
        <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;font-size:11px;color:${tone}">
          <strong>${escHtml(phase)}</strong>
          <span>${progressText}</span>
        </div>
        ${progress === null ? '' : `
        <div style="height:5px;background:rgba(255,255,255,.08);border-radius:999px;overflow:hidden;margin-top:6px">
          <div style="height:100%;width:${progress}%;background:${tone};transition:width .2s ease"></div>
        </div>`}
        ${message ? `<div style="font-size:11px;color:${item.status === 'failed' ? tone : 'var(--muted)'};margin-top:6px;line-height:1.5;word-break:break-word">${escHtml(message)}</div>` : ''}
      </div>`;
  }

  let _activeBatch = null;

  function makeBatchId() {
    if (window.crypto?.randomUUID) return `asset-batch-${window.crypto.randomUUID()}`;
    return `asset-batch-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  const renderedAssetUiHtml = new WeakMap();
  function setAssetUiValue(target, property, value) {
    if (property === 'innerHTML') {
      const previous = renderedAssetUiHtml.get(target);
      if (previous?.value === value && previous.html === target.innerHTML) return;
      if (target.innerHTML !== value) target.innerHTML = value;
      renderedAssetUiHtml.set(target, {value, html: target.innerHTML});
    } else if (target[property] !== value) target[property] = value;
  }

  function renderBatchProgress() {
    const panel = document.getElementById('batchProgressPanel');
    if (!panel || !_activeBatch) {
      if (panel) setAssetUiValue(panel.style, 'display', 'none');
      return;
    }
    const batchItems = _activeBatch.itemIds
      .map(id => assets.find(item => item.id === id))
      .filter(Boolean);
    const done = batchItems.filter(item => item.status === 'done').length;
    const failed = batchItems.filter(item => item.status === 'failed').length;
    const generating = batchItems.filter(item => item.status === 'generating').length;
    const processed = done + failed;
    const total = _activeBatch.total;
    const queued = Math.max(0, total - processed - generating);
    const completed = _activeBatch.finished;

    setAssetUiValue(panel.style, 'display', '');
    setAssetUiValue(document.getElementById('batchProgressTitle'), 'textContent', completed
      ? (_activeBatch.stopped ? '批量已中止，请查看各图片任务状态' : '图片资产批量任务已结束')
      : (_activeBatch.stopped ? '正在取消本批次生成任务' : '图片资产正在批量生成'));
    setAssetUiValue(document.getElementById('batchProgressSummary'), 'textContent',
      `已处理 ${processed}/${total} · 成功 ${done} · 失败 ${failed} · 生成中 ${generating} · 等待 ${queued}`);
    setAssetUiValue(document.getElementById('batchProgressBar').style, 'width', `${total ? (processed / total) * 100 : 0}%`);

    const activeDetails = batchItems
      .filter(item => item.status === 'generating')
      .slice(0, 4)
      .map(item => {
        const progress = taskProgressValue(item);
        const phase = item.task_phase || '正在处理';
        const suffix = progress === null ? '' : ` · ${Math.round(progress)}%`;
        const message = item.task_message ? ` · ${item.task_message}` : '';
        return `<div style="color:#fbbf24">${escHtml(item.name)}：${escHtml(phase)}${suffix}${message ? escHtml(message) : ''}</div>`;
      });
    const failureDetails = batchItems
      .filter(item => item.status === 'failed')
      .slice(-4)
      .map(item => `<div style="color:#f87171">${escHtml(item.name)}：${escHtml(item.task_error || item.task_message || '生成失败')}</div>`);
    setAssetUiValue(document.getElementById('batchProgressDetails'), 'innerHTML', [...activeDetails, ...failureDetails].join(''));
    setAssetUiValue(document.getElementById('batchProgressCloseBtn').style, 'display', completed ? '' : 'none');
  }

  function visibleAssets() {
    return assets.filter(a => !a.obsolete && !a.sheet_index && a.type !== "人物站位");
  }

  // 站位资产与 storyboard-stations.js 的过滤口径保持一致：
  // 折叠面板统计「已有分镜站位图」用的是同一张表，只是这里以前把站位排除了，
  // 导致 tab 恒为 0。不改 visibleAssets() 是为了避免站位被重复计入「全部」和手办入口。
  function visibleStationAssets() {
    return assets.filter(a => a.type === "人物站位" && !a.obsolete && !a.sheet_index);
  }

  // 站位图必须以同项目的人物 / 场景资产为参考；缺资产时明确告诉用户缺什么。
  function stationAssetHint() {
    const live = assets.filter(a => !a.obsolete && !a.sheet_index);
    const has = t => live.some(a => a.type === t);
    const hasImage = t => live.some(a => a.type === t && (a.image_url || a.remote_image_url));
    const missing = [], noImage = [];
    for (const t of ['人物', '场景']) {
      if (!has(t)) missing.push(t);
      else if (!hasImage(t)) noImage.push(t);
    }
    if (!missing.length && !noImage.length) return '';
    const parts = [];
    if (missing.length) parts.push('缺少' + missing.join('、') + '资产定义');
    if (noImage.length) parts.push(noImage.join('、') + '资产尚未生成图片');
    return '站位图需要根据人物和场景资产生成：' + parts.join('；') + '。请先在本页生成资产与资产图，再回来生成站位图。';
  }

  function updateCounts() {
    const visible = filteredAssets(visibleAssets());
    const total = visible.length;
    setAssetUiValue(document.getElementById('count-all'), 'textContent', String(total));
    for (const type of ['人物', '场景', '道具', '人物站位']) {
      const count = type === '人物站位'
        ? filteredAssets(visibleStationAssets()).length
        : visible.filter(a => a.type === type).length;
      setAssetUiValue(document.getElementById('count-' + type), 'textContent', String(count));
    }
    const done = visible.filter(a=>a.status==='done').length;
    setAssetUiValue(document.getElementById('doneCount'), 'textContent', total ? `已生成 ${done} / ${total}` : '');
    const handoffBtn = document.getElementById('sendAssetsToStoryboardBtn');
    const usable = visibleAssets().length;
    setAssetUiValue(handoffBtn, 'disabled', usable === 0 || !hasImportedScript);
    setAssetUiValue(handoffBtn, 'textContent', usable ? `进入分镜生成（${usable}）` : '进入分镜生成');
  }

  document.getElementById('sendAssetsToStoryboardBtn').onclick = () => {
    const projectId = document.querySelector('meta[name="workflow-project-id"]')?.content || '';
    const usable = visibleAssets().length;
    if (!hasImportedScript) { showToast('请先导入或保存剧本'); return; }
    if (!usable) { showToast('请先生成或导入至少一项资产'); return; }
    const url = new URL('/script', location.origin);
    if (projectId) url.searchParams.set('projectId', projectId);
    url.searchParams.set('from', 'assets');
    url.searchParams.set('handoff', 'storyboard');
    url.searchParams.set('assetCount', String(usable));
    url.hash = 'storyboard-generation';
    location.href = url.pathname + url.search + url.hash;
  };

  // ── 人物音色选择器 HTML ──────────────────────────────────────────
  function buildVoiceSelector(item) {
    const cur = item.voice || '';
    const opts = voiceList.map(v =>
      `<option value="${escHtml(v.name)}" style="background:#1a1a2e;color:#e0e0e0" ${v.name === cur ? 'selected' : ''}>${escHtml(v.name)}</option>`
    ).join('');
    const hasVoice = cur && voiceList.some(v => v.name === cur);
    return `
      <div style="margin-top:8px">
        <div class="hint" style="margin-bottom:4px;font-size:12px;font-weight:700">🎙 音色</div>
        <div style="display:flex;gap:6px;align-items:center">
          <select class="ag-voice-select" data-id="${escHtml(item.id)}"
            style="flex:1;min-width:0;background:#1a1a2e;border:1px solid rgba(255,255,255,.15);
                   border-radius:8px;color:#e0e0e0;padding:6px 10px;font-size:12px;cursor:pointer">
            <option value="" style="background:#1a1a2e;color:#e0e0e0">未选择</option>
            ${opts}
          </select>
          <button class="ghost-btn ag-voice-play" data-id="${escHtml(item.id)}"
            style="padding:4px 10px;font-size:14px;flex-shrink:0;${hasVoice ? '' : 'opacity:.3;pointer-events:none'}"
            title="试听">▶</button>
        </div>
        ${hasVoice ? `<div style="margin-top:4px;font-size:11px;color:#a78bfa;word-break:break-all;line-height:1.5">${escHtml(cur)}</div>` : ''}
      </div>`;
  }

  // ── 普通卡片 HTML ───────────────────────────────────────────────
  function buildNormalCardHtml(item, tc, st) {
    let variantBadge = '';
    let variantBlock = '';
    let genDisabled  = item.status === 'generating';

    // 变体 badge + 依赖块：场景和人物共用同一套逻辑
    const isDerivative = item.variant_type === 'derivative';
    const isPrimary    = item.variant_type === 'primary';
    if (isPrimary) {
      const label = item.type === '人物' ? '原版' : '主图';
      variantBadge = `<span class="tag green" style="font-size:10px;padding:2px 7px;flex-shrink:0">${label}</span>`;
    } else if (isDerivative) {
      const label = item.type === '人物' ? '变体' : '衍生图';
      variantBadge = `<span class="tag amber" style="font-size:10px;padding:2px 7px;flex-shrink:0">${label}</span>`;
      const primary      = assets.find(a => a.id === item.variant_of);
      const primaryReady = primary && primary.image_url;
      if (!primaryReady) genDisabled = true;
      const thumbHtml = primaryReady
        ? `<img src="${escHtml(thumbUrl(primary.image_url, 80))}" style="width:48px;height:48px;object-fit:cover;border-radius:4px;flex-shrink:0">`
        : `<div style="width:48px;height:48px;border-radius:4px;flex-shrink:0;background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.4);display:flex;align-items:center;justify-content:center;font-size:10px;color:#f87171">未生成</div>`;
      const depLabel = item.type === '人物' ? '基于原版' : '依赖主图';
      variantBlock = `
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;padding:8px 10px;background:rgba(251,191,36,.06);border:1px solid rgba(251,191,36,.2);border-radius:8px">
          ${thumbHtml}
          <div style="min-width:0">
            <div style="font-size:11px;color:#fbbf24;font-weight:700;margin-bottom:2px">${label} · ${depLabel}</div>
            <div style="font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(primary ? primary.name : '未知')}</div>
            ${!primaryReady ? `<div style="font-size:11px;color:#f87171;margin-top:2px">⚠ 请先上传或生成原版图</div>` : ''}
          </div>
        </div>`;
    }

    // 子场景自身（不含子场景的变体，那种已经走上面 isDerivative 分支、依赖的是子场景自己的
    // 图）：黄色标记 + 依赖大场景图的提示块，跟变体的琥珀色依赖块是同一套做法，颜色区分开
    // 方便一眼分清"这是变体"还是"这是子场景"（见 ADR-0007）。
    const isSubScene = item.type === '场景' && !!(item.scene_parent_of || item.parent_scene_code) && !isDerivative;
    let parentScene = null;
    if (isSubScene) {
      variantBadge += `<span class="tag" style="font-size:10px;padding:2px 7px;flex-shrink:0;background:rgba(234,179,8,.15);color:#facc15">子场景</span>`;
      parentScene = assets.find(a => a.id === item.scene_parent_of);
      const parentReady = parentScene && parentScene.image_url;
      if (!parentReady) genDisabled = true;
      const thumbHtml = parentReady
        ? `<img src="${escHtml(thumbUrl(parentScene.image_url, 80))}" style="width:48px;height:48px;object-fit:cover;border-radius:4px;flex-shrink:0">`
        : `<div style="width:48px;height:48px;border-radius:4px;flex-shrink:0;background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.4);display:flex;align-items:center;justify-content:center;font-size:10px;color:#f87171">未生成</div>`;
      variantBlock += `
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;padding:8px 10px;background:rgba(234,179,8,.06);border:1px solid rgba(234,179,8,.2);border-radius:8px">
          ${thumbHtml}
          <div style="min-width:0">
            <div style="font-size:11px;color:#facc15;font-weight:700;margin-bottom:2px">子场景 · 依赖大场景图</div>
            <div style="font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(parentScene ? parentScene.name : '未知')}</div>
            ${!parentReady ? `<div style="font-size:11px;color:#f87171;margin-top:2px">⚠ 请先生成大场景图</div>` : ''}
          </div>
        </div>`;
    }

    // "创建变体"按钮只在人物原版或无变体标记的人物上显示
    const showCreateVariant = item.type === '人物' && !isDerivative;
    const displayImageUrl = item.image_url || item.remote_image_url || '';
    const imageNote = item.image_url ? '已保存至当前项目 ✓' : '远程已生成，本地保存失败';

    return `
      <div class="ag-card-head">
        <span class="ag-type-badge" style="background:${tc.bg};color:${tc.color}">${escHtml(item.type)}</span>
        ${variantBadge}
        <span class="ag-name" title="${escHtml(item.name)}">${escHtml(item.name)}</span>
        <button class="ghost-btn ag-edit-btn" data-id="${escHtml(item.id)}" style="padding:2px 8px;font-size:11px">编辑</button>${item.type === '人物站位' ? `<button class="ghost-btn ag-station-settings" data-id="${escHtml(item.id)}">生图设置</button>` : ''}
        ${item.type === '人物' && isDerivative ? `
        <span class="tag" style="font-size:11px;padding:2px 8px;margin-left:auto;
              ${(assets.find(a => a.id === item.variant_of)?.is_lead) ? 'border-color:#fbbf24;color:#fbbf24;background:rgba(251,191,36,.12)' : 'border-color:#6b7280;color:#9ca3af'}"
          title="变体跟原版共用主角/配角标记，原版标了这里自动跟着，不用单独标">
          ${(assets.find(a => a.id === item.variant_of)?.is_lead) ? '★ 主角（继承原版）' : '配角（继承原版）'}
        </span>` : item.type === '人物' ? `
        <button class="ghost-btn ag-lead-btn" data-id="${escHtml(item.id)}"
          style="padding:2px 8px;font-size:11px;margin-left:auto;
                 ${item.is_lead ? 'border-color:#fbbf24;color:#fbbf24;background:rgba(251,191,36,.12)' : 'border-color:#6b7280;color:#9ca3af'}"
          title="${item.is_lead ? '已标为主角，视频提交参考图超限时会优先保留（所有变体自动跟着），点击取消' : '标为主角——视频提交参考图超过平台上限时，主角优先保留，配角优先被砍（靠站位图撑形象）；标了这里，所有变体自动跟着算主角'}">
          ${item.is_lead ? '★ 主角' : '标为主角'}
        </button>` : ''}
        <span class="tag ${st.cls}" style="font-size:11px;padding:4px 8px;${item.type === '人物' ? '' : 'margin-left:auto'}">${st.label}</span>
      </div>
      ${buildTaskProgressHtml(item)}
      ${item.aliases ? `<div class="ag-aliases hint">别名：${escHtml(Array.isArray(item.aliases) ? item.aliases.join('、') : item.aliases)}</div>` : ''}
      ${item.type === '人物' ? `<div class="ag-aliases hint">性别：${escHtml(item.gender || '信息未知')}　年龄：${escHtml(item.age || '信息未知')}${item.role ? '　定位：' + escHtml(item.role) : ''}</div>` : ''}
      <!-- 集数不再展示在卡片上，仅在「编辑资产」弹窗的「出现位置」中维护 -->
      ${displayImageUrl ? `
      <div class="ag-image-wrap">
        <img src="${escHtml(thumbUrl(displayImageUrl, 480))}" alt="${escHtml(item.name)}" class="ag-image ag-previewable" data-full="${escHtml(displayImageUrl)}" data-name="${escHtml(item.name)}" loading="lazy" decoding="async" style="cursor:zoom-in">
        <span class="ag-image-link hint">${imageNote}</span>
      </div>` : `<div class="ag-image-placeholder">暂无图片</div>`}
      <div class="ag-body">
        ${variantBlock}
        <div class="ag-prompt-label">
          <span class="hint">图片生成提示词（可直接修改，自动保存）</span>
        </div>
        <textarea class="ag-prompt" data-id="${escHtml(item.id)}" rows="4">${escHtml(composePrompt(item))}</textarea>
        ${item.type === '人物' ? buildVoiceSelector(item) : ''}
      </div>
      <div class="ag-foot" style="display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;gap:6px">
          <button class="primary-btn ag-gen-btn" data-id="${escHtml(item.id)}"
            style="padding:8px 0;font-size:13px;flex:1"
            ${genDisabled ? `disabled${isDerivative && !(assets.find(a=>a.id===item.variant_of)?.image_url) ? ' title="请先上传或生成原版图"' : ''}` : ''}>
            ${item.status === 'done' ? '重新生成' : '生成图片'}
          </button>
          <button class="ghost-btn ag-upload-btn" data-id="${escHtml(item.id)}"
            style="padding:8px 0;font-size:13px;flex:1" title="直接上传本地图片">上传</button>
          <button class="ghost-btn ag-lib-use-btn" data-id="${escHtml(item.id)}"
            style="padding:8px 0;font-size:13px;flex:1;border-color:#f472b6;color:#f472b6" title="从资产库挑一张图直接作为最终图，不用重新生成">资产库使用</button>
        </div>
        <div style="display:flex;gap:6px">
          ${item.image_url && item.asset_id ? `<button class="ghost-btn ag-save-to-charlib-btn" data-id="${escHtml(item.id)}" style="padding:6px 0;font-size:12px;flex:1">存入账号库</button>` : ''}
          ${showCreateVariant ? `<button class="ghost-btn ag-create-variant-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1;border-color:#c4b5fd;color:#c4b5fd" title="基于此角色创建变体（如西装版、老年版）">+ 变体</button>` : ''}
          ${item.status === 'generating' && item.task_id ? `<button class="ghost-btn ag-cancel-gen-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1;border-color:#f87171;color:#f87171" title="只取消当前资产的生成任务，其他任务不受影响">取消生成</button>` : ''}
          <button class="ghost-btn ag-delete-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1;border-color:#f87171;color:#f87171" title="删除此资产">删除</button>
        </div>
      </div>
`;
  }

  function unlinkedStationCharacters(item) {
    const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase();
    return (item.ref_characters || []).filter(name => !assets.some(row => {
      if (row.type !== '人物') return false;
      const aliases = Array.isArray(row.aliases) ? row.aliases : String(row.aliases || '').split(/[,，、;；]/);
      return [row.name, row.base_name, ...aliases].some(value => value && normalize(value) === normalize(name));
    }));
  }

  document.addEventListener('change', async event => {
    const select = event.target.closest('.ag-link-character');
    if (!select || !select.value) return;
    const asset = assets.find(row => row.id === select.value && row.type === '人物');
    if (!asset) return;
    select.disabled = true;
    try {
      const response = await fetch(`/api/extracted-assets/${encodeURIComponent(asset.id)}`);
      if (!response.ok) throw new Error('读取人物失败');
      const current = await response.json();
      const aliases = Array.isArray(current.aliases) ? current.aliases : String(current.aliases || '').split(/[,，、;；]/).filter(Boolean);
      if (!aliases.includes(select.dataset.name)) aliases.push(select.dataset.name);
      const saved = await fetch(`/api/extracted-assets/${encodeURIComponent(asset.id)}`, {
        method: 'PATCH', headers: {'Content-Type':'application/json'}, body: JSON.stringify({aliases})
      });
      if (!saved.ok) throw new Error('保存关联失败');
      await syncAssetsBeforeBatchSelection();
      showToast('人物参考图已关联，可以继续生成', 2500);
    } catch (error) { showToast(error.message || '关联失败，请重试', 3000); select.disabled = false; }
  });

  // ── 人物站位卡片 HTML ────────────────────────────────────────────
  function buildPositioningCardHtml(item, tc, st) {
    // 站位图提示词也由「描述 + 站位生图配置」生成；修复内容请点编辑改描述。
    basePrompts[item.id] = stripRefPrefix(composePrompt(item));

    // 参考图优先用分镜块自带的场景/人物结构化字段识别；没有该字段的旧数据才回退到文本匹配。
    const refExtracted = positionReferenceCandidates(item, basePrompts[item.id]);

    // Newly completed references become available without restoring explicit deselections.
    const sel = syncPositionRefs(item.id, refExtracted);
    const manualSel = getManualRefSet(item.id);

    // 根据当前选中参考图计算提示词前缀
    const selArray     = selectedPositionRefs(item.id, basePrompts[item.id]);
    const displayPrompt = composePositioningPromptText(item, selArray, basePrompts[item.id]);

    // 是否有关联资产尚未生成
    const hasUngenerated = refExtracted.some(ea => ea.asset_id && sel.has(ea.asset_id) && !assetsLibrary.find(la => la.id === ea.asset_id));
    const canGenerate    = item.status !== 'generating' && selArray.length > 0;
    const genBtnTitle    = selArray.length === 0
      ? (stationAssetHint() || '请至少选择一张已生成的参考图')
      : '任务生成中，请稍候';

    const thumbsHtml = refExtracted.map(ea => {
      const lib = ea.asset_id ? assetsLibrary.find(la => la.id === ea.asset_id) : null;
      if (lib) {
        const selected = sel.has(lib.id);
        return `
          <button class="ag-ref-thumb" data-eid="${escHtml(item.id)}" data-aid="${escHtml(lib.id)}"
            title="${escHtml(ea.name)} — 点击${selected ? '取消选择' : '选为参考'}"
            style="border:2px solid ${selected ? '#86efac' : 'rgba(255,255,255,.12)'};
                   border-radius:6px;padding:2px;background:rgba(255,255,255,.05);cursor:pointer;flex-shrink:0">
            <img src="${escHtml(thumbUrl(lib.url, 160))}" loading="lazy" decoding="async" width="52" height="52" style="width:52px;height:52px;object-fit:cover;border-radius:4px;display:block">
            <div style="font-size:10px;color:var(--muted);text-align:center;width:52px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(ea.name)}</div>
          </button>`;
      } else {
        return `
          <div title="${escHtml(ea.name)}（尚未生成）"
            style="border:2px solid rgba(248,113,113,.4);border-radius:6px;padding:2px;
                   background:rgba(248,113,113,.06);flex-shrink:0">
            <div style="width:52px;height:52px;border-radius:4px;display:flex;align-items:center;
                        justify-content:center;font-size:10px;color:#f87171;background:rgba(248,113,113,.08)">未生成</div>
            <div style="font-size:10px;color:#f87171;text-align:center;width:52px;overflow:hidden;
                        text-overflow:ellipsis;white-space:nowrap">${escHtml(ea.name)}</div>
          </div>`;
      }
    }).join('');
    const manualThumbsHtml = Array.from(manualSel).map(aid => {
      const lib = assetsLibrary.find(la => la.id === aid);
      if (!lib) return '';
      return `
        <button class="ag-ref-thumb" data-eid="${escHtml(item.id)}" data-aid="${escHtml(lib.id)}" data-manual="1"
          title="${escHtml(lib.name)} — 手动参考图，点击取消"
          style="border:2px solid #38bdf8;border-radius:6px;padding:2px;background:rgba(14,165,233,.12);cursor:pointer;flex-shrink:0">
          <img src="${escHtml(thumbUrl(lib.url, 160))}" loading="lazy" decoding="async" width="52" height="52" style="width:52px;height:52px;object-fit:cover;border-radius:4px;display:block">
          <div style="font-size:10px;color:#38bdf8;text-align:center;width:52px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(lib.name)}</div>
        </button>`;
    }).join('');
    const addRefButton = `
      <button class="ag-manual-ref-btn" data-id="${escHtml(item.id)}"
        title="手动添加参考图"
        style="width:62px;height:76px;border:2px dashed rgba(56,189,248,.55);border-radius:6px;background:rgba(14,165,233,.06);color:#38bdf8;font-size:26px;cursor:pointer;flex-shrink:0">+</button>`;
    const linkHtml = unlinkedStationCharacters(item).map(name => `
      <label style="display:block;color:#fbbf24;margin:6px 0">${escHtml(name)} 尚未关联人物图
        <select class="ag-link-character" data-name="${escHtml(name)}" style="display:block;width:100%;margin-top:4px">
          <option value="">选择对应的已生成人物（保存为别名）</option>
          ${assets.filter(row => row.type === '人物' && row.asset_id && row.image_url).map(row => `<option value="${escHtml(row.id)}">${escHtml(row.name)}</option>`).join('')}
        </select>
      </label>`).join('');
    const refPanelHtml = (thumbsHtml || manualThumbsHtml || addRefButton)
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;padding:6px;background:rgba(255,255,255,.03);
                    border-radius:8px;margin-bottom:4px">${thumbsHtml}${manualThumbsHtml}${addRefButton}</div>${linkHtml}`
      : '';
    const displayImageUrl = item.image_url || item.remote_image_url || '';
    const imageNote = item.image_url ? '已保存至资产库 ✓' : '远程已生成，本地保存失败';

    return `
      <div class="ag-card-head">
        <span class="ag-type-badge" style="background:${tc.bg};color:${tc.color}">${escHtml(item.type)}</span>
        <span class="ag-name" title="${escHtml(item.name)}">${escHtml(item.name)}</span>
        <button class="ghost-btn ag-edit-btn" data-id="${escHtml(item.id)}" style="padding:2px 8px;font-size:11px">编辑</button>${item.type === '人物站位' ? `<button class="ghost-btn ag-station-settings" data-id="${escHtml(item.id)}">生图设置</button>` : ''}
        <span class="tag ${st.cls}" style="font-size:11px;padding:4px 8px;${item.status === 'done' ? '' : 'margin-left:auto'}">${st.label}</span>
        ${item.status === 'done' ? `
        <button class="ghost-btn ag-review-btn" data-id="${escHtml(item.id)}"
          style="padding:2px 8px;font-size:11px;margin-left:auto;
                 ${item.reviewed ? 'border-color:#34d399;color:#34d399;background:rgba(52,211,153,.12)' : 'border-color:#f59e0b;color:#f59e0b'}"
          title="${item.reviewed ? '已标记为人工审核通过，点击取消标记' : '标记为人工审核通过'}">
          ${item.reviewed ? '✓ 已通过' : '标记通过'}
        </button>` : ''}
      </div>
      ${buildTaskProgressHtml(item)}
      ${displayImageUrl ? `
      <div class="ag-image-wrap" style="${item.reviewed ? 'outline:2px solid #34d399;outline-offset:-2px;border-radius:8px' : ''}">
        <img src="${escHtml(thumbUrl(displayImageUrl, 480))}" alt="${escHtml(item.name)}" class="ag-image ag-previewable" data-full="${escHtml(displayImageUrl)}" data-name="${escHtml(item.name)}" loading="lazy" decoding="async" style="cursor:zoom-in">
        <span class="ag-image-link hint">${imageNote}</span>
      </div>` : `<div class="ag-image-placeholder">暂无图片</div>`}
      <div class="ag-body">
        <div class="ag-prompt-label" style="margin-bottom:4px">
          <span class="hint">站位图片提示词（可直接修改，自动保存；参考图仍按下方选择）</span>
        </div>
        <textarea class="ag-prompt" data-id="${escHtml(item.id)}" rows="4">${escHtml(displayPrompt)}</textarea>

        ${(refExtracted.length || manualSel.size) ? `
        <div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0 4px">
          <span class="hint">参考图（点击选 / 取消）</span>
          <span class="hint ag-refcount" data-eid="${escHtml(item.id)}">已选 ${selArray.length} 张</span>
        </div>
        ${hasUngenerated ? `
        <div style="font-size:12px;color:#f87171;margin-bottom:6px">⚠ 标红资产尚未生成，本次会使用下方已选的可用参考图继续生成</div>` : ''}
        ${refPanelHtml}` : `
        <div class="hint" style="margin:6px 0 4px;font-size:12px">提示词中未识别到已定义的资产名称，可编辑后点「识别参考图」重试，也可以点 + 手动添加</div>
        ${refPanelHtml}`}
      </div>
      <div class="ag-foot" style="display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;gap:6px">
          <button class="primary-btn ag-gen-btn" data-id="${escHtml(item.id)}"
            style="padding:8px 0;font-size:13px;flex:1"
            ${!canGenerate ? 'disabled' : ''}
            ${!canGenerate ? `title="${escHtml(genBtnTitle)}"` : ''}>
            ${item.status === 'done' ? '重新生成' : '生成图片'}
          </button>
          <button class="ghost-btn ag-upload-btn" data-id="${escHtml(item.id)}"
            style="padding:8px 0;font-size:13px;flex:1" title="直接上传本地图片">上传</button>
        </div>
        <div style="display:flex;gap:6px">
          ${item.image_url && item.asset_id ? `<button class="ghost-btn ag-save-to-charlib-btn" data-id="${escHtml(item.id)}" style="padding:6px 0;font-size:12px;flex:1">存入账号库</button>` : ''}
          ${item.status === 'generating' && item.task_id ? `<button type="button" class="ghost-btn ag-cancel-gen-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1;border-color:#f87171;color:#f87171">取消生成</button>` : ''}
          <button class="ghost-btn ag-rescan-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1;border-color:#38bdf8;color:#38bdf8"
            title="根据编辑里的描述重新识别参考图">🔍 识别参考图</button>
          <button class="ghost-btn ag-lib-use-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1">账号库使用</button>
          <button class="ghost-btn ag-delete-btn" data-id="${escHtml(item.id)}"
            style="padding:6px 0;font-size:12px;flex:1;border-color:#f87171;color:#f87171" title="删除此资产">删除</button>
        </div>
      </div>
`;
  }

  // ── 切换参考图选择 ───────────────────────────────────────────────
  function toggleRef(eid, aid, btn) {
    if (btn && btn.dataset.manual === '1') {
      const manualSel = getManualRefSet(eid);
      manualSel.delete(aid);
      const item = assets.find(a => a.id === eid);
      if (item) item.manual_ref_asset_ids = Array.from(manualSel);
      saveManualRefs(eid);
      updateCardStatus(eid);
      return;
    }
    if (!refSelections[eid]) refSelections[eid] = new Set();
    const sel = refSelections[eid];
    (refSelectionSeen[eid] || (refSelectionSeen[eid] = new Set())).add(aid);
    sel.has(aid) ? sel.delete(aid) : sel.add(aid);
    btn.style.borderColor = sel.has(aid) ? '#86efac' : 'rgba(255,255,255,.12)';
    const countEl = document.querySelector(`.ag-refcount[data-eid="${CSS.escape(eid)}"]`);
    const item = assets.find(a => a.id === eid);
    const baseText = basePrompts[eid] || (item ? stripRefPrefix(composePrompt(item)) : '');
    if (countEl) countEl.textContent = `已选 ${selectedPositionRefs(eid, baseText).length} 张`;
    updatePositioningPrompt(eid);
  }

  async function saveManualRefs(eid) {
    const item = assets.find(a => a.id === eid);
    const ids = Array.from(getManualRefSet(eid));
    if (item) item.manual_ref_asset_ids = ids;
    await fetch(`/api/extracted-assets/${encodeURIComponent(eid)}`, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ manual_ref_asset_ids: ids }),
    }).catch(() => showToast('手动参考图保存失败', 2200));
  }

  let positionRefTargetId = null;
  let positionRefDraft = new Set();

  function openPositionRefPicker(eid) {
    positionRefTargetId = eid;
    positionRefDraft = new Set(getManualRefSet(eid));
    document.getElementById('positionRefSearch').value = '';
    document.getElementById('positionRefModal').style.display = 'flex';
    renderPositionRefGrid();
  }

  function renderPositionRefGrid() {
    const q = (document.getElementById('positionRefSearch').value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('positionRefStatusFilter').value || 'all';
    const grid = document.getElementById('positionRefGrid');
    const byId = new Map();
    assetsLibrary
      .filter(a => !a.variant || a.variant === '原版')
      .forEach(a => byId.set(a.id, {
      id: a.id,
      name: a.name,
      group: a.group || a.type || '资产',
      variant: a.variant || '',
      url: a.url,
      generated: true,
    }));
    assets.forEach(a => {
      const lib = a.asset_id ? assetsLibrary.find(la => la.id === a.asset_id) : null;
      const id = lib?.id || `extracted:${a.id}`;
      if (byId.has(id)) return;
      byId.set(id, {
        id,
        extracted_id: a.id,
        name: a.name,
        group: a.type || '资产',
        variant: a.variant || '',
        url: lib?.url || a.image_url || '',
        generated: Boolean(lib?.url || a.image_url),
      });
    });
    const list = Array.from(byId.values()).filter(a => {
      if (statusFilter === 'generated' && !a.generated) return false;
      if (statusFilter === 'missing' && a.generated) return false;
      const text = [a.name, a.group, a.variant].filter(Boolean).join(' ').toLowerCase();
      return !q || text.includes(q);
    });
    if (!list.length) {
      grid.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:26px">没有匹配的资产</div>';
    } else {
      grid.innerHTML = list.map(a => {
        const selected = positionRefDraft.has(a.id);
        const border = !a.generated ? 'rgba(248,113,113,.45)' : (selected ? '#38bdf8' : 'var(--line)');
        const bg = !a.generated ? 'rgba(248,113,113,.06)' : (selected ? 'rgba(14,165,233,.14)' : 'rgba(255,255,255,.025)');
        const disabledStyle = a.generated ? '' : 'opacity:.72;cursor:not-allowed;';
        return `
          <button class="pos-ref-card" data-aid="${escHtml(a.id)}"
            data-generated="${a.generated ? '1' : '0'}"
            style="text-align:left;border:1px solid ${border};border-radius:10px;padding:7px;background:${bg};color:var(--text);cursor:pointer;min-width:0;${disabledStyle}">
            ${a.generated
              ? `<img src="${escHtml(thumbUrl(a.url, 180))}" loading="lazy" decoding="async" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:7px;border:1px solid rgba(255,255,255,.08);display:block">`
              : `<div style="width:100%;aspect-ratio:1/1;border-radius:7px;border:1px solid rgba(248,113,113,.35);display:flex;align-items:center;justify-content:center;color:#f87171;background:rgba(248,113,113,.08);font-size:12px;font-weight:700">未生成</div>`}
            <div title="${escHtml(a.name)}" style="font-size:11px;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(a.name)}</div>
            <div style="font-size:10px;color:${a.generated ? 'var(--muted)' : '#f87171'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml([a.group, a.variant, a.generated ? '' : '未生成'].filter(Boolean).join(' · ') || '资产')}</div>
          </button>`;
      }).join('');
      grid.querySelectorAll('.pos-ref-card').forEach(btn => {
        btn.onclick = () => {
          if (btn.dataset.generated !== '1') {
            showToast('未生成的资产不能作为参考图提交');
            return;
          }
          const aid = btn.dataset.aid;
          positionRefDraft.has(aid) ? positionRefDraft.delete(aid) : positionRefDraft.add(aid);
          renderPositionRefGrid();
        };
      });
    }
    document.getElementById('positionRefCount').textContent = `已选 ${positionRefDraft.size} 张`;
  }

  document.getElementById('positionRefCloseBtn').onclick = () => document.getElementById('positionRefModal').style.display = 'none';
  document.getElementById('positionRefSearch').addEventListener('input', renderPositionRefGrid);
  document.getElementById('positionRefStatusFilter').addEventListener('change', renderPositionRefGrid);
  document.getElementById('positionRefClearBtn').onclick = () => { positionRefDraft.clear(); renderPositionRefGrid(); };
  document.getElementById('positionRefSaveBtn').onclick = async () => {
    if (!positionRefTargetId) return;
    manualRefSelections[positionRefTargetId] = new Set(positionRefDraft);
    await saveManualRefs(positionRefTargetId);
    document.getElementById('positionRefModal').style.display = 'none';
    updateCardStatus(positionRefTargetId);
    showToast('站位图参考图已保存');
  };

  // ── 上传本地图片 ─────────────────────────────────────────────
  let _uploadTargetId = null;
  const uploadFileInput = document.getElementById('uploadAssetFileInput');

  function uploadImage(id) {
    _uploadTargetId = id;
    uploadFileInput.click();
  }

  uploadFileInput.onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !_uploadTargetId) return;
    const id   = _uploadTargetId;
    _uploadTargetId = null;
    const item = assets.find(a => a.id === id);
    if (!item) return;

    item.status = 'generating';
    updateCardStatus(id);

    const fd = new FormData();
    fd.append('file', f);
    try {
      const r = await fetch(`/api/upload-asset-image/${id}`, { method: 'POST', body: fd });
      const d = await r.json();
      if (d.ok) {
        item.status    = 'done';
        item.image_url = d.image_url;
        item.asset_id  = d.asset_id;
        if (!assetsLibrary.find(a => a.id === d.asset_id)) {
          assetsLibrary.push({ id: d.asset_id, name: item.name, group: item.type, url: d.image_url });
        }
        showToast(item.name + ' 图片已上传并存入账号素材库');
      } else {
        item.status = 'failed';
        showToast('上传失败：' + (d.error || ''), 2500);
      }
    } catch (err) {
      item.status = 'failed';
      showToast('请求失败：' + err.message, 2500);
    }
    updateCardStatus(id);
  };

  // ── 单卡局部刷新（避免全量重渲染）────────────────────────────────
  const renderedCardHtml = new WeakMap();
  const normalReferenceStates = new Map();
  function normalReferenceState(item) {
    const lib = assetsLibrary.find(a => a.id === item.asset_id);
    return JSON.stringify([item.type, item.status, item.asset_id, item.image_url, item.name,
      item.aliases, item.base_name, item.description, item.image_prompt, item.edited_image_prompt,
      lib?.url, lib?.name]);
  }

  function updateCardStatus(id) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    if (item.type !== '人物站位') {
      if (item.asset_id && item.image_url) {
        const lib = assetsLibrary.find(a => a.id === item.asset_id);
        const row = {id: item.asset_id, name: item.name, group: item.type, url: item.image_url};
        if (lib) Object.assign(lib, row); else assetsLibrary.push(row);
      }
      const referenceState = normalReferenceState(item);
      if (normalReferenceStates.get(id) !== referenceState) {
        normalReferenceStates.set(id, referenceState);
        assets.filter(a => a.type === '人物站位' || a.variant_of === id || a.scene_parent_of === id)
          .forEach(a => updateCardStatus(a.id));
      }
    }
    const card = document.querySelector(`.ag-card[data-id="${CSS.escape(id)}"]`);
    if (!card) {
      // 当前 tab 未显示此卡片时不重建卡片，但批量总进度仍必须继续刷新。
      updateCounts();
      renderBatchProgress();
      return;
    }
    const tc = TYPE_COLOR[item.type] || {bg:'rgba(148,163,184,.1)',color:'#94a3b8'};
    const st = STATUS_MAP[item.status] || STATUS_MAP.pending;
    const html = item.type === '人物站位'
      ? buildPositioningCardHtml(item, tc, st) : buildNormalCardHtml(item, tc, st);
    if (renderedCardHtml.get(card) === html) {
      updateCounts();
      renderBatchProgress();
      return;
    }
    card.innerHTML = html;
    renderedCardHtml.set(card, html);
    if (item.type === '人物站位') {
      card.querySelectorAll('.ag-manual-ref-btn').forEach(btn => btn.onclick = () => openPositionRefPicker(btn.dataset.id));
    }
    card.querySelectorAll('.ag-ref-thumb').forEach(btn => {
      btn.onclick = () => toggleRef(btn.dataset.eid, btn.dataset.aid, btn);
    });
    card.querySelectorAll('.ag-gen-btn').forEach(btn => btn.onclick = () => generateImage(btn.dataset.id));
    card.querySelectorAll('.ag-upload-btn').forEach(btn => btn.onclick = () => uploadImage(btn.dataset.id));
    card.querySelectorAll('.ag-lib-use-btn').forEach(btn => btn.onclick = () => openLibUsePicker(btn.dataset.id));
    card.querySelectorAll('.ag-facegrid-btn').forEach(btn => btn.onclick = () => faceGrid(btn.dataset.id));
    card.querySelectorAll('.ag-rescan-btn').forEach(btn => btn.onclick = () => rescanRefs(btn.dataset.id));
    card.querySelectorAll('.ag-create-variant-btn').forEach(btn => btn.onclick = () => openCreateVariant(btn.dataset.id));
    card.querySelectorAll('.ag-cancel-gen-btn').forEach(btn => btn.onclick = () => cancelSingleAssetGeneration(btn.dataset.id));
    card.querySelectorAll('.ag-save-to-charlib-btn').forEach(btn => btn.onclick = () => saveAssetToCharacterLibrary(btn.dataset.id));
    card.querySelectorAll('.ag-edit-btn').forEach(btn => btn.onclick = () => openAssetEdit(btn.dataset.id));
    card.querySelectorAll('.ag-delete-btn').forEach(btn => btn.onclick = () => deleteExtractedAsset(btn.dataset.id));
    card.querySelectorAll('.ag-previewable').forEach(img => img.onclick = () => openImagePreview(img.dataset.full, img.dataset.name));
    bindVoiceEvents(card);
    updateCounts();
    renderBatchProgress();
  }

  function bindVoiceEvents(container) {
    container.querySelectorAll('.ag-voice-select').forEach(sel => {
      sel.onchange = () => {
        const id = sel.dataset.id;
        saveVoice(id, sel.value);
        const playBtn = container.querySelector(`.ag-voice-play[data-id="${CSS.escape(id)}"]`);
        if (playBtn) {
          const hasVoice = sel.value && voiceList.some(v => v.name === sel.value);
          playBtn.style.opacity = hasVoice ? '1' : '.3';
          playBtn.style.pointerEvents = hasVoice ? '' : 'none';
        }
      };
    });
    container.querySelectorAll('.ag-voice-play').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.id;
        const item = assets.find(a => a.id === id);
        if (!item || !item.voice) return;
        const v = voiceList.find(v => v.name === item.voice);
        if (v) toggleVoicePreview(id, v.url, btn);
      };
    });
  }

  // ── 变体只读卡片（即梦版/Lib版/打码版 子 tab）────────────────────
  // 获取变体有效图片：有自定义变体则用变体图，否则同步原版图
  function getVariantUrl(item, variant) {
    if (!item.asset_id) return item.image_url || null;
    const ex = assetsLibrary.find(a => a.source_asset_id === item.asset_id && a.variant === variant);
    return ex?.url || item.image_url || null;
  }

  function buildVariantReadCardHtml(item, variant, tc) {
    const imgUrl = getVariantUrl(item, variant);
    const isCustom = item.asset_id &&
        !!assetsLibrary.find(a => a.source_asset_id === item.asset_id && a.variant === variant);
    const badge = isCustom
        ? `<span class="tag green" style="font-size:10px;padding:2px 6px;flex-shrink:0">已自定义</span>`
        : `<span class="tag" style="font-size:10px;padding:2px 6px;flex-shrink:0;background:rgba(148,163,184,.15);color:#94a3b8">同步原版</span>`;
    // 只有已经生成过原版图（有 asset_id）的资产才能传变体图——变体挂在原版的
    // asset_id 底下（source_asset_id），没有原版就没有挂载点。
    const uploadHtml = item.asset_id ? `
      <label class="ghost-btn variant-upload-btn" data-asset-id="${escHtml(item.asset_id)}" data-variant="${escHtml(variant)}"
        style="display:block;text-align:center;padding:4px 0;font-size:11px;cursor:pointer;margin-bottom:6px">
        📤 手动上传${escHtml(variant)}
        <input type="file" class="variant-upload-input" accept="image/*" style="display:none">
      </label>` : '';
    return `
      <div class="ag-card-head">
        <span class="ag-type-badge" style="background:${tc.bg};color:${tc.color}">${escHtml(item.type)}</span>
        ${badge}
        <span class="ag-name" title="${escHtml(item.name)}">${escHtml(item.name)}</span>
      </div>
      ${imgUrl
        ? `<div class="ag-image-wrap"><img src="${escHtml(thumbUrl(imgUrl, 480))}" alt="${escHtml(item.name)}" class="ag-image ag-previewable" data-full="${escHtml(imgUrl)}" data-name="${escHtml(item.name)}" loading="lazy" decoding="async" style="cursor:zoom-in"></div>`
        : `<div class="ag-image-placeholder">暂无图片</div>`}
      <div class="ag-body">
        ${uploadHtml}
        <div class="hint" style="margin-bottom:4px">外貌 / 场景描述</div>
        <div class="ag-desc">${escHtml(item.description)}</div>
      </div>`;
  }

  // 变体手动上传：事件委托在 #agGrid 上，renderGrid() 重绘 innerHTML 也不会丢监听器。
  document.getElementById('agGrid').addEventListener('change', async (e) => {
    const input = e.target.closest('.variant-upload-input');
    if (!input) return;
    const label    = input.closest('.variant-upload-btn');
    const assetId  = label.dataset.assetId;
    const variant  = label.dataset.variant;
    const file     = input.files[0];
    input.value = '';
    if (!file) return;
    const fd = new FormData();
    fd.append('variant', variant);
    fd.append('file', file);
    try {
      const r = await fetch(`/api/assets/${assetId}/upload-variant`, { method: 'POST', body: fd });
      const d = await r.json();
      if (!r.ok || !d.ok) { showToast('上传失败：' + (d.error || ''), 2500); return; }
      const idx = assetsLibrary.findIndex(a => a.id === d.asset.id);
      if (idx >= 0) assetsLibrary[idx] = d.asset; else assetsLibrary.push(d.asset);
      renderGrid();
      showToast(`${variant}已更新`);
    } catch (err) {
      showToast('上传失败：' + err.message, 2500);
    }
  });

  // ── 渲染网格 ────────────────────────────────────────────────────
  function syncGeneratedReferenceLibrary() {
    // Persisted project assets are authoritative; keep manual deselections intact.
    for (const item of assets) {
      if (item.type === '人物站位' || !item.asset_id || !item.image_url) continue;
      const row = {id: item.asset_id, name: item.name, group: item.type, url: item.image_url};
      const index = assetsLibrary.findIndex(value => value.id === row.id);
      if (index < 0) assetsLibrary.push(row);
      else assetsLibrary[index] = {...assetsLibrary[index], ...row};
    }
  }

  function renderGrid() {
    refreshEpisodeFilterOptions();
    syncGeneratedReferenceLibrary();
    normalReferenceStates.clear();
    assets.filter(a => a.type !== '人物站位').forEach(a => normalReferenceStates.set(a.id, normalReferenceState(a)));
    const grid = document.getElementById('agGrid');

    // 子 tab 显示逻辑
    const charSubEl    = document.getElementById('charSubTabs');
    const posSubEl     = document.getElementById('posSubTabs');
    const posReviewEl  = document.getElementById('posReviewTabs');
    charSubEl.style.display = 'none'; // 人物直接展示原版，不再提供即梦版入口。
    posSubEl.style.display    = filter === '人物站位'  ? 'flex' : 'none';
    posReviewEl.style.display = filter === '人物站位'  ? 'flex' : 'none';

    // 当前有效子过滤器
    const activeSub = filter === '人物' ? charSubFilter
                    : filter === '人物站位' ? posSubFilter
                    : '原版';
    const isVariantTab = activeSub !== '原版';

    // 基础列表过滤（主 tab）
    let list = filter === '人物站位'
      ? visibleStationAssets()
      : visibleAssets().filter(a => filter === '全部' || a.type === filter);
    list = filteredAssets(list);
    // 站位图审核筛选：只在站位 tab 下生效
    if (filter === '人物站位' && posReviewFilter !== '全部') {
      list = list.filter(a => posReviewFilter === '已通过' ? !!a.reviewed : !a.reviewed);
    }
    // 仅原版 tab 显示原版资产（没有 variant 字段 or variant=原版 的 extracted_assets 始终是原版）
    // extracted_assets 本身就是原版，子 tab 切换只影响显示图片/内容

    if (!list.length) {
      grid.innerHTML = filter === '人物站位'
        ? '<div class="empty" style="grid-column:1/-1">暂无站位图。点击「识别站位图」按剧本里的每个场景自动生成，每条站位只带该场景出场的人物与场景。</div>'
        : '<div class="empty" style="grid-column:1/-1">暂无资产，点击「生成资产」开始</div>';
      updateCounts();
      return;
    }

    grid.innerHTML = '';

    // 分组：主体 + 变体，变体跟在主体后面可折叠
    const derivMap = {};  // variant_of → [item, ...]
    const primaries = [];
    list.forEach(item => {
      if (item.variant_type === 'derivative' && item.variant_of) {
        (derivMap[item.variant_of] = derivMap[item.variant_of] || []).push(item);
      } else {
        primaries.push(item);
      }
    });

    function bindCardEvents(card) {
      card.querySelectorAll('.ag-gen-btn').forEach(btn => btn.onclick = () => generateImage(btn.dataset.id));
      card.querySelectorAll('.ag-upload-btn').forEach(btn => btn.onclick = () => uploadImage(btn.dataset.id));
    card.querySelectorAll('.ag-lib-use-btn').forEach(btn => btn.onclick = () => openLibUsePicker(btn.dataset.id));
      card.querySelectorAll('.ag-facegrid-btn').forEach(btn => btn.onclick = () => faceGrid(btn.dataset.id));
      card.querySelectorAll('.ag-rescan-btn').forEach(btn => btn.onclick = () => rescanRefs(btn.dataset.id));
      card.querySelectorAll('.ag-manual-ref-btn').forEach(btn => btn.onclick = () => openPositionRefPicker(btn.dataset.id));
      card.querySelectorAll('.ag-create-variant-btn').forEach(btn => btn.onclick = () => openCreateVariant(btn.dataset.id));
      card.querySelectorAll('.ag-cancel-gen-btn').forEach(btn => btn.onclick = () => cancelSingleAssetGeneration(btn.dataset.id));
      card.querySelectorAll('.ag-save-to-charlib-btn').forEach(btn => btn.onclick = () => saveAssetToCharacterLibrary(btn.dataset.id));
      card.querySelectorAll('.ag-edit-btn').forEach(btn => btn.onclick = () => openAssetEdit(btn.dataset.id));
      card.querySelectorAll('.ag-delete-btn').forEach(btn => btn.onclick = () => deleteExtractedAsset(btn.dataset.id));
      card.querySelectorAll('.ag-review-btn').forEach(btn => btn.onclick = () => toggleReviewed(btn.dataset.id));
      card.querySelectorAll('.ag-lead-btn').forEach(btn => btn.onclick = () => toggleLead(btn.dataset.id));
      card.querySelectorAll('.ag-previewable').forEach(img => img.onclick = () => openImagePreview(img.dataset.full, img.dataset.name));
      bindVoiceEvents(card);
    }

    function makeCard(item) {
      const tc   = TYPE_COLOR[item.type] || {bg:'rgba(148,163,184,.1)',color:'#94a3b8'};
      const st   = STATUS_MAP[item.status] || STATUS_MAP.pending;
      const card = document.createElement('div');
      card.className = 'ag-card';
      card.dataset.id = item.id;
      let html;
      if (isVariantTab) {
        html = buildVariantReadCardHtml(item, activeSub, tc);
      } else if (item.type === '人物站位') {
        html = buildPositioningCardHtml(item, tc, st);
      } else {
        html = buildNormalCardHtml(item, tc, st);
      }
      card.innerHTML = html;
      renderedCardHtml.set(card, html);
      if (!isVariantTab) {
        card.querySelectorAll('.ag-ref-thumb').forEach(btn => {
          btn.onclick = () => toggleRef(btn.dataset.eid, btn.dataset.aid, btn);
        });
      }
      if (!isVariantTab) bindCardEvents(card);
      card.querySelectorAll('.ag-previewable').forEach(img => img.onclick = () => openImagePreview(img.dataset.full, img.dataset.name));
      return card;
    }

    const TYPE_ORDER = {'人物': 0, '场景': 1, '道具': 2, '人物站位': 3};
    primaries.sort((a, b) => {
      // 全部 tab 下按类型排：人物 → 场景 → 道具 → 站位
      if (filter === '全部') {
        const ta = TYPE_ORDER[a.type] ?? 9;
        const tb = TYPE_ORDER[b.type] ?? 9;
        if (ta !== tb) return ta - tb;
      }
      // 同类型内：有变体的排前面
      const ha = derivMap[a.id] ? 1 : 0;
      const hb = derivMap[b.id] ? 1 : 0;
      return hb - ha;
    });

    primaries.forEach(item => {
      grid.appendChild(makeCard(item));
      const derivs = derivMap[item.id];
      if (derivs && derivs.length && !isVariantTab) {
        derivs.forEach(d => {
          const card = makeCard(d);
          card.style.borderLeft = '3px solid #8b5cf6';
          grid.appendChild(card);
        });
      }
    });

    updateCounts();
  }

  // ── 资产提取通用工具：后台线程执行，切换页面不会中止，刷新页面可自动重连 ──────────
  const GEN_TASK_KEYS = {
    extractPositioning:window.workflowStorageKey('assetGen_extractPositioning'),
    extractResume:     window.workflowStorageKey('assetGen_extractResume'),
    generateAssetTable:window.workflowStorageKey('assetGen_generateAssetTable'),
  };

  const supplementMonitors = new Set();
  async function monitorSupplementImages(payload) {
    for (const task of payload.reference_image_tasks || []) {
      if (!task.task_id || supplementMonitors.has(task.task_id)) continue;
      const item = assets.find(row => row.id === task.id);
      if (!item) continue;
      supplementMonitors.add(task.task_id);
      void monitorAssetImageTask(item, task.task_id).then(() => syncAssetsBeforeBatchSelection()).catch(() => {
        showToast('新增参考图生成失败，可在待生成资产中重试', 4000);
      }).finally(() => supplementMonitors.delete(task.task_id));
    }
  }

  // 服务端全局错误中间件返回 {code,message} 对象，直接拼接会显示成 [object Object]。
  function readableError(v) {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object') return String(v.message || v.error || v.code || '') || '未知错误';
    return v ? String(v) : '';
  }

  async function startGenTask(postUrl, body, storageKey) {
    let res, data;
    try {
      if (postUrl === '/api/extract-positioning' || postUrl === '/api/extract-assets-resume')
        body = {...(body || {}), image_models: getRequestedAssetImageModelsByType()};
      res = await fetch(postUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      data = await res.json();
    } catch (e) {
      return { ok: false, error: readableError(e.message || e) };
    }
    if (!res.ok || !data.gen_id) return { ok: false, error: readableError(data.error) || res.statusText };
    assetStorageSet(storageKey, JSON.stringify({ gen_id: data.gen_id }));
    return { ok: true, gen_id: data.gen_id };
  }

  function connectGenStream(gen_id, streamBase, { onStatus, onDone, onError } = {}) {
    return new Promise(resolve => {
      const es = new EventSource(`${streamBase}/stream/${gen_id}`);
      let settled = false;
      let polling = false;
      const finish = result => {
        if (settled) return;
        settled = true;
        es.close();
        resolve(result);
      };
      const handlePayload = d => {
        if (d.status !== undefined && onStatus) onStatus(d.status);
        // 后端在任务正常处理时也可能带 error:null；只有真的有错误内容或
        // 明确失败状态才算失败，否则会把“正在处理”误显示成“生成失败：处理失败”。
        if ((d.error && d.state !== 'done') || d.state === 'error' || d.state === 'failed') {
          const error = readableError(d.error) || '处理失败（未返回原因）';
          if (onError) onError(error);
          finish({ ok: false, error });
          return true;
        }
        if (d.done || d.state === 'done') {
          if (onDone) onDone(d);
          void monitorSupplementImages(d);
          finish({ ok: true, data: d });
          return true;
        }
        return false;
      };
      const pollUntilSettled = async () => {
        if (polling || settled) return;
        polling = true;
        es.close();
        if (onStatus) onStatus('后台任务仍在运行，正在恢复进度…');
        while (!settled) {
          try {
            const response = await fetch(`${streamBase}/status?gen_id=${encodeURIComponent(gen_id)}`, { cache: 'no-store' });
            const data = await response.json();
            if (response.ok && handlePayload(data)) return;
            if (!response.ok && response.status === 404) {
              handlePayload({ state: 'error', error: data.error || '任务不存在' });
              return;
            }
          } catch {}
          await new Promise(done => setTimeout(done, 1800));
        }
      };
      es.onmessage = ev => {
        let d; try { d = JSON.parse(ev.data); } catch { return; }
        handlePayload(d);
      };
      es.onerror = () => { void pollUntilSettled(); };
    });
  }

  function generatedAssetsFromPayload(payload) {
    if (Array.isArray(payload?.generated_assets)) return payload.generated_assets;
    return Array.isArray(payload?.assets) ? payload.assets : [];
  }

  function assetCoverageMessage(report) {
    const unresolved = Array.isArray(report?.unresolved) ? report.unresolved : [];
    if (!unresolved.length) return report?.status === 'complete' ? '当前剧本覆盖核对已通过。' : '';
    const people = unresolved.filter(row => row.type === '人物');
    const lines = people.map(row => `${row.name}（${(row.episodes || []).map(ep => `第${ep}集`).join('、') || '集数待核对'}）`);
    return `资产提取尚未完整：仍有 ${unresolved.length} 项待核对，其中人物 ${people.length} 项。` +
      (lines.length ? '\n缺失人物：\n' + lines.join('\n') : '') +
      '\n现有预览和图片已保留；不会自动重新生成或扣费。';
  }

  let assetTablePreviewCoverage = null;
  function showAssetTableCoverage(report, stale = false) {
    assetTablePreviewCoverage = report;
    const message = assetCoverageMessage(report);
    const el = document.getElementById('importPreviewCoverage');
    el.textContent = (stale ? '剧本已变更：这是旧版本提取结果，导入时将重新核对当前剧本。\n' : '') + message;
    el.hidden = !el.textContent;
    document.getElementById('importPreviewPartialWrap').hidden = !report?.review_token || !report?.unresolved?.length;
    document.getElementById('importPreviewPartial').checked = false;
  }

  async function savedAssetTablePayload(taskId) {
    const response = await fetch(`/api/generate-asset-table/status?gen_id=${encodeURIComponent(taskId)}`, { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok || payload.gen_id !== taskId || payload.state !== 'done')
      throw new Error(payload.error || '该结果暂不可读取，请刷新任务记录');
    return payload;
  }

  let assetTableHistory = [];
  let assetTableHistoryRequest = null;
  let activeAssetTableTask = '';
  let assetTableSubmissionInFlight = false;
  let assetTablePreviewTaskId = '';
  let assetTablePreviewEpisodes = [];
  const assetTableProjectId = document.querySelector('meta[name="workflow-project-id"]')?.content || '';
  const assetTableActiveStatuses = new Set(['queued', 'running', 'pending', 'submitting', 'processing']);
  const assetTableSuccessfulStatuses = new Set(['succeeded', 'done', 'completed', 'success']);

  function chineseNumberToInt(text) {
    const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const s = String(text || '').trim();
    if (!s) return 0;
    if (/^\d+$/.test(s)) return Number(s);
    let total = 0, section = 0, current = 0;
    for (const ch of s) {
      if (digits[ch] !== undefined) current = digits[ch];
      else if (ch === '十') { section += (current || 1) * 10; current = 0; }
      else if (ch === '百') { section += (current || 1) * 100; current = 0; }
      else if (ch === '千') { section += (current || 1) * 1000; current = 0; }
      else if (ch === '万') { total += (section + current || 1) * 10000; section = 0; current = 0; }
      else return 0;
    }
    return total + section + current;
  }

  function assetEpisodeNumbers(value) {
    return Array.isArray(value)
      ? [...new Set(value.map(v => {
          const n = Number(v);
          if (Number.isSafeInteger(n) && n > 0) return n;
          return /^[零〇一二两三四五六七八九十百千万]+$/.test(String(v || '').trim())
            ? chineseNumberToInt(String(v).trim()) : 0;
        }).filter(n => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b)
      : [];
  }

  function episodeNumberAny(value) {
    const s = String(value || '').trim();
    if (!s) return null;
    let m = /^E(\d+)(?:_S\d+)?$/i.exec(s);
    if (m) return Number(m[1]);
    m = /第\s*([0-9一二两三四五六七八九十百千万零〇]+)\s*集/.exec(s);
    if (m) return /^\d+$/.test(m[1]) ? Number(m[1]) : chineseNumberToInt(m[1]) || null;
    if (/^[0-9一二两三四五六七八九十百千万零〇]+$/.test(s)) return chineseNumberToInt(s) || null;
    return null;
  }

  function assetEpisodeScopeLabel(numbers) {
    return numbers.length ? `第 ${numbers.join('、')} 集` : '全剧';
  }

  // 把 "E02_S01" / "第2集" / "2" / "二" 统一成集数数字，供卡片展示与弹窗绑定使用。
  function boundEpisodeNumbers(codes) {
    return [...new Set((Array.isArray(codes) ? codes : [])
      .map(code => episodeNumberAny(code))
      .filter(n => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b);
  }

  // 集数来源：剧本里保存的集 + 现有资产已绑定的集。请求失败时至少保留资产里的集。
  async function loadProjectEpisodes(force) {
    if (episodeNumsLoaded && !force) return episodeNums;
    const fromAssets = boundEpisodeNumbers((assets || []).flatMap(a => Array.isArray(a.episodes) ? a.episodes : []));
    let fromScript = [];
    let fromStoryboard = [];
    try {
      const [scriptData, storyboardData] = await Promise.all([
        fetch('/api/script', { cache: 'no-store' }).then(r => r.json()),
        fetch('/api/storyboard', { cache: 'no-store' }).then(r => r.json()),
      ]);
      fromScript = boundEpisodeNumbers(Object.keys(scriptData?.script_episodes || {}));
      fromStoryboard = boundEpisodeNumbers(Object.keys(storyboardData?.episodes || {}));
    } catch (_) { /* 剧本/分镜还没保存时退回资产集数 */ }
    episodeNums = [...new Set([...fromScript, ...fromStoryboard, ...fromAssets])].sort((a, b) => a - b);
    episodeNumsLoaded = true;
    refreshEpisodeFilterOptions();
    return episodeNums;
  }

  // 资产卡片按集筛选：只改展示口径，不影响批量生成和站位参考图。
  let episodeFilter = 0;
  function assetMatchesEpisode(a, ep) {
    if (!ep) return true;
    const codes = Array.isArray(a.episodes) ? a.episodes : [];
    if (codes.some(code => episodeNumberAny(code) === ep)) return true;
    const text = [a.name, a.description, a.image_prompt].filter(Boolean).join(' ');
    return new RegExp(`第\\s*0*${ep}\\s*集`).test(text);
  }
  function filteredAssets(list) {
    return episodeFilter ? list.filter(a => assetMatchesEpisode(a, episodeFilter)) : list;
  }
  function refreshEpisodeFilterOptions() {
    const select = document.getElementById('assetEpisodeFilter');
    if (!select) return;
    const eps = [...new Set([
      ...episodeNums,
      ...boundEpisodeNumbers(assets.flatMap(a => Array.isArray(a.episodes) ? a.episodes : [])),
    ])].sort((a, b) => a - b);
    const previous = String(select.value || '0');
    select.innerHTML = '<option value="0">全部集数</option>'
      + eps.map(ep => `<option value="${ep}">第 ${ep} 集</option>`).join('');
    select.value = eps.some(ep => String(ep) === previous) ? previous : '0';
    episodeFilter = Number(select.value || 0) || 0;
  }
  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('assetEpisodeFilter');
    if (select) select.onchange = () => { episodeFilter = Number(select.value || 0) || 0; renderGrid(); };
    void loadProjectEpisodes(true);
  });

  function scopedAssetTableJobs(payload, projectId) {
    const rows = Array.isArray(payload) ? payload : payload?.jobs;
    if (!Array.isArray(rows)) throw new Error('资产任务列表格式无效');
    return rows.filter(job => {
      if (job?.kind !== 'creation:asset_table') return false;
      if (String(job.project_id || job.request?.project_id || '') !== projectId) return false;
      // 旧版本失败时曾把空结果写成 done；这种记录不能当成可复用的提取结果，
      // 否则点“生成资产”会一直复用 0 条资产，看起来像生成失败。
      const done = assetTableSuccessfulStatuses.has(job.status);
      const count = job.response?.assets?.length || job.response?.generated_assets?.length || 0;
      return !(done && !count);
    });
  }

  function renderAssetTableHistory() {
    const select = document.getElementById('assetTableHistorySelect');
    const previous = select.value;
    const completed = assetTableHistory.filter(job => assetTableSuccessfulStatuses.has(job.status));
    const running = assetTableHistory.filter(job => assetTableActiveStatuses.has(job.status));
    select.innerHTML = completed.length ? completed.map(job => {
      const scope = assetEpisodeNumbers(job.request?._prepared_input?.asset_episode_numbers ?? job.request?.episodes);
      const started = escHtml(String(job.created_at || '').replace('T', ' ').slice(0, 19));
      return `<option value="${escHtml(job.id)}">${started} · ${assetEpisodeScopeLabel(scope)} · ${escHtml(job.id.slice(-6))}</option>`;
    }).join('') : '<option value="">暂无已完成的提取结果</option>';
    if (completed.some(job => job.id === previous)) select.value = previous;
    document.getElementById('assetTableHistoryOpenBtn').disabled = !completed.length;
    document.getElementById('assetTableRegenerateBtn').disabled = running.length > 0 || !!activeAssetTableTask || assetTableSubmissionInFlight;
    document.getElementById('generateAssetTableBtn').disabled = running.length > 0 || !!activeAssetTableTask || assetTableSubmissionInFlight;
    document.getElementById('generateEpisodeAssetsBtn').disabled = running.length > 0 || !!activeAssetTableTask || assetTableSubmissionInFlight;
    document.getElementById('generateAssetTableBtn').textContent = completed.length ? '查看提取结果' : '生成资产';
    document.getElementById('assetTableHistoryStatus').textContent = running.length
      ? `有 ${running.length} 个资产提取任务正在处理，请等待；已有结果仍可查看。`
      : completed.length ? `找到 ${completed.length} 份已生成结果。可重新打开审查并合并导入，已有资产及图片会保留。`
        : '当前项目暂无已完成的资产提取结果。';
  }

  async function refreshAssetTableHistory() {
    if (assetTableHistoryRequest) return assetTableHistoryRequest;
    assetTableHistoryRequest = (async () => {
      if (!assetTableProjectId) throw new Error('无法确认当前项目，请刷新页面');
      const url = `/api/jobs?project_id=${encodeURIComponent(assetTableProjectId)}&kind=creation%3Aasset_table&limit=20`;
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error('读取资产提取记录失败，请稍后刷新记录');
      assetTableHistory = scopedAssetTableJobs(await response.json(), assetTableProjectId);
      renderAssetTableHistory();
      return assetTableHistory;
    })();
    try { return await assetTableHistoryRequest; }
    finally { assetTableHistoryRequest = null; }
  }

  async function showAssetTableHistory() {
    document.getElementById('assetTableHistoryPanel').hidden = false;
    try { await refreshAssetTableHistory(); }
    catch (error) { document.getElementById('assetTableHistoryStatus').textContent = error.message; }
  }

  async function openSavedAssetTable(taskId) {
    const job = assetTableHistory.find(row => row.id === taskId && assetTableSuccessfulStatuses.has(row.status));
    if (!job) throw new Error('请选择当前项目已完成的资产提取结果');
    const payload = await savedAssetTablePayload(taskId);
    if (!generatedAssetsFromPayload(payload).length) throw new Error(payload.excluded_count
      ? '此结果中的资产已删除或排除，没有新的可导入资产' : '此任务未返回可导入资产');
    await handleGeneratedAssetTableResult(payload, { reconnected: true, taskId });
  }

  async function monitorAssetTableTask(taskId) {
    if (activeAssetTableTask) return;
    activeAssetTableTask = taskId;
    assetStorageSet(GEN_TASK_KEYS.generateAssetTable, JSON.stringify({ gen_id: taskId }));
    renderAssetTableHistory();
    const statusEl = document.getElementById('generateAssetTableStatus');
    statusEl.textContent = '资产正在后台提取，完成后请确认导入';
    let result;
    try {
      result = await connectGenStream(taskId, '/api/generate-asset-table', {
        onStatus: message => { statusEl.textContent = message; },
        onError: error => { statusEl.textContent = '生成失败：' + readableError(error); },
      });
      if (result.ok) await handleGeneratedAssetTableResult(result.data, { taskId, preserveOpenPreview: true });
    } catch (error) {
      statusEl.textContent = '资产结果读取中断，可从“查看提取结果”恢复：' + (error.message || '网络异常');
    } finally {
      activeAssetTableTask = '';
      try { await refreshAssetTableHistory(); } catch { renderAssetTableHistory(); }
      const next = assetTableHistory.find(job => job.id !== taskId && assetTableActiveStatuses.has(job.status));
      if (next) void monitorAssetTableTask(next.id);
    }
  }

  async function handleGeneratedAssetTableResult(payload, { reconnected = false, taskId = '', preserveOpenPreview = false } = {}) {
    const generatedAssets = generatedAssetsFromPayload(payload);
    try {
      const refreshed = await fetch('/api/extracted-assets');
      if (!refreshed.ok) throw new Error(`HTTP ${refreshed.status}`);
      const persistedAssets = await refreshed.json();
      if (!Array.isArray(persistedAssets)) throw new Error('资产列表格式无效');
      assets = persistedAssets;
      renderGrid();
    } catch (error) {
      console.warn('读取当前资产列表失败：', error);
      showToast('当前资产列表刷新失败；生成结果仍可在预览中审查', 4000);
    }

    // 生成结果仅为预览，用户确认导入后才合并到项目。
    const sourceTaskId = taskId || payload.gen_id || '';
    if (preserveOpenPreview && importPreviewModal.style.display === 'flex') {
      if (sourceTaskId) assetStorageSet(GEN_TASK_KEYS.generateAssetTable, JSON.stringify({ gen_id: sourceTaskId }));
      document.getElementById('assetTableHistoryPanel').hidden = false;
      document.getElementById('generateAssetTableStatus').textContent = '新提取结果已返回，可从资产提取结果查看；当前预览编辑已保留';
      showToast('新提取结果已返回，当前预览保持不变，可稍后查看新结果', 4000);
      return;
    }
    const report = payload.coverage_review?.status ? payload.coverage_review : {
      status: payload.requires_review ? 'review_required' : 'complete',
      unresolved: payload.missing_speakers || [],
    };
    openImportPreview(generatedAssets, sourceTaskId, report, payload.source_script_matches_current === false, payload.asset_episode_numbers);
    if (assetTablePreviewTaskId) assetStorageSet(GEN_TASK_KEYS.generateAssetTable, JSON.stringify({ gen_id: assetTablePreviewTaskId }));
    const suffix = reconnected ? '（离开页面期间已完成）' : '';
    const partial = payload.requires_review || report.status !== 'complete';
    document.getElementById('generateAssetTableStatus').textContent = `已返回 ${generatedAssets.length} 条资产${partial ? '，覆盖核对尚未完成，请查看缺失清单' : '，请确认导入'}`;
    showToast(`提取结果已返回${suffix}：${generatedAssets.length} 条${partial ? '，尚未完整' : '，请审查后确认导入'}`, 4000);
  }

  // 页面加载时：若有未完成的提取任务则自动重连（避免切页/刷新导致提取被中止后无法感知）
  (function () {
    const statusEl = document.getElementById('extractStatus');
    const tasks = [
      { key: GEN_TASK_KEYS.extractPositioning, statusUrl: '/api/extract-positioning/status',    streamBase: '/api/extract-positioning',
        label: '站位图提取', statusElementId: 'extractStatus', onDone: d => { assets = d.assets; renderGrid(); void monitorSupplementImages(d); showToast(`提取完成：${assets.length} 个资产`); } },
      { key: GEN_TASK_KEYS.extractResume,      statusUrl: '/api/extract-assets-resume/status',  streamBase: '/api/extract-assets-resume',
        label: '批量提取站位图', statusElementId: 'extractStatus', onDone: d => { assets = d.assets; renderGrid(); void monitorSupplementImages(d); showToast(`批量提取完成，新增 ${d.new_count} 个站位图`); } },
    ];
    tasks.forEach(async task => {
      const saved = assetStoredJson(task.key);
      if (!saved) return;
      const taskStatusEl = document.getElementById(task.statusElementId) || statusEl;
      try {
        // Always ask for the persisted task that this project page submitted.
        // Looking up only "latest" could attach to another click after the user
        // switched away and then returned.
        const separator = task.statusUrl.includes('?') ? '&' : '?';
        const statusResponse = await fetch(`${task.statusUrl}${separator}gen_id=${encodeURIComponent(saved.gen_id)}`, { cache: 'no-store' });
        const d = await statusResponse.json();
        if (d.gen_id !== saved.gen_id) { /* 过期记录，直接丢弃 */ }
        else if (d.state === 'running') {
          taskStatusEl.textContent = `正在恢复${task.label}进度…`;
          task.onStart?.();
          await connectGenStream(saved.gen_id, task.streamBase, {
            onStatus: s => { taskStatusEl.textContent = s; },
            onDone:   task.onDone,
            onError:  e => { taskStatusEl.textContent = `${task.label}失败：` + readableError(e); },
          });
          task.onEnd?.();
          if (!taskStatusEl.textContent.includes('失败')) taskStatusEl.textContent = '';
        } else if (d.state === 'done') {
          task.onReconnectDone?.(d);
          taskStatusEl.textContent = '';
        } else if (d.state === 'error' || d.error) {
          task.onEnd?.();
          taskStatusEl.textContent = `${task.label}失败：${readableError(d.error) || '服务器任务执行失败'}`;
          showToast(`${task.label}失败，失败原因已保留在当前项目页面`, 4200);
        }
      } catch (error) {
        taskStatusEl.textContent = `${task.label}状态恢复失败：${error.message || '网络异常'}`;
      }
      assetStorageRemove(task.key);
    });
  })();

  // ── 生成资产（资产表提示词 + 完整剧本 → LLM → 导入预览审查）────────────
  async function generateAssetTable({ regenerate = false, episodes = [], scriptVersion = '' } = {}) {
    const statusEl = document.getElementById('generateAssetTableStatus');
    if (activeAssetTableTask || assetTableSubmissionInFlight) return;
    assetTableSubmissionInFlight = true;
    renderAssetTableHistory();
    try {
      try {
        const jobs = await refreshAssetTableHistory();
        const running = jobs.find(job => assetTableActiveStatuses.has(job.status));
        if (running) {
          document.getElementById('assetTableHistoryPanel').hidden = false;
          void monitorAssetTableTask(running.id);
          return;
        }
        if (!regenerate && !episodes.length && jobs.some(job => assetTableSuccessfulStatuses.has(job.status))) {
          const latest = jobs.filter(job => assetTableSuccessfulStatuses.has(job.status))
            .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
          const payload = await savedAssetTablePayload(latest.id);
          // 只有明确不匹配才拦截。旧任务没有版本字段时仍应打开结果供审查，
          // 否则点击「生成资产」只会写一行小字然后静默返回，看起来像没反应。
          if (payload.source_script_matches_current === false) {
            document.getElementById('assetTableHistoryPanel').hidden = false;
            statusEl.textContent = '剧本已变更，旧提取结果仅作参考；可展开提取记录使用“全剧重新生成”。';
            showToast('剧本已变更，已展开提取记录，可选择「全剧重新生成」', 4200);
            return;
          }
          await handleGeneratedAssetTableResult(payload, { reconnected: true, taskId: latest.id });
          return;
        }
      } catch (error) {
        statusEl.textContent = `${error.message}；尚未提交新生成`;
        return;
      }
      statusEl.textContent = `正在提取${assetEpisodeScopeLabel(episodes)}资产…`;
      // Every deliberate click owns a fresh idempotency key. This prevents an
      // earlier successful/failed generation receipt from being reused while
      // still deduplicating a browser/network retry of this exact submission.
      const requestId = `asset-regenerate:${Date.now()}:${
        globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)
      }`;
      const sub = await startGenTask(
        '/api/generate-asset-table',
        { client_request_id: requestId, ...(episodes.length ? {
          episodes, expected_script_version: scriptVersion,
        } : {}) },
        GEN_TASK_KEYS.generateAssetTable,
      );
      if (!sub.ok) {
        statusEl.textContent = '生成失败：' + readableError(sub.error);
        return;
      }
      await monitorAssetTableTask(sub.gen_id);
    } catch (error) {
      statusEl.textContent = '资产生成进度读取中断，可从任务记录恢复：' + (error.message || '网络异常');
    } finally {
      assetTableSubmissionInFlight = false;
      renderAssetTableHistory();
    }
  }

  document.getElementById('generateAssetTableBtn').onclick = () => generateAssetTable();
  document.getElementById('assetTableRegenerateBtn').onclick = () => generateAssetTable({ regenerate: true });

  const assetEpisodeDialog = document.getElementById('assetEpisodeDialog');
  const assetEpisodeOptions = document.getElementById('assetEpisodeOptions');
  const assetEpisodeSelectAll = document.getElementById('assetEpisodeSelectAll');
  const assetEpisodeClear = document.getElementById('assetEpisodeClear');
  const assetEpisodeSubmit = document.getElementById('assetEpisodeConfirm');
  const assetEpisodeStatus = document.getElementById('assetEpisodeSelectionStatus');
  let assetEpisodeScriptVersion = '';
  let assetEpisodeLoad = 0;

  function selectedAssetEpisodes() {
    return assetEpisodeNumbers([...assetEpisodeOptions.querySelectorAll('input:checked')].map(input => input.value));
  }

  function updateAssetEpisodeSelection() {
    const selected = selectedAssetEpisodes().length;
    const total = assetEpisodeOptions.querySelectorAll('input').length;
    assetEpisodeSelectAll.disabled = selected === total;
    assetEpisodeClear.disabled = !selected;
    assetEpisodeSubmit.disabled = !selected || !assetEpisodeScriptVersion;
    assetEpisodeStatus.textContent = `已选 ${selected} / ${total} 集`;
  }

  async function openAssetEpisodeDialog() {
    if (assetEpisodeDialog.open) return;
    const load = ++assetEpisodeLoad;
    assetEpisodeScriptVersion = '';
    assetEpisodeOptions.replaceChildren();
    updateAssetEpisodeSelection();
    assetEpisodeStatus.textContent = '正在读取已保存的剧本…';
    assetEpisodeDialog.showModal();
    try {
      if (!assetTableProjectId) throw new Error('无法确认当前项目，请刷新页面');
      const response = await fetch('/api/script?project_id=' + encodeURIComponent(assetTableProjectId), { cache: 'no-store' });
      const data = await response.json();
      if (load !== assetEpisodeLoad || !assetEpisodeDialog.open) return;
      if (!response.ok) throw new Error(data.error || '读取剧本失败');
      const episodes = assetEpisodeNumbers(Object.keys(data.script_episodes || {}));
      if (!episodes.length || !data.script_version) throw new Error('请先在剧本页导入并保存剧本');
      const existingEpisodes = new Set(assets.filter(asset => asset.type !== '人物站位' && Array.isArray(asset.episodes))
        .flatMap(asset => Object.keys(groupEpisodesField(asset.episodes)).map(Number)));
      assetEpisodeScriptVersion = data.script_version;
      assetEpisodeOptions.innerHTML = episodes.map(ep =>
        `<label style="display:flex;align-items:center;gap:6px;padding:8px;border:1px solid var(--line);border-radius:8px;cursor:pointer">
          <input type="checkbox" value="${ep}"> 第${ep}集${existingEpisodes.has(ep) ? '<span class="hint">已有资产</span>' : ''}
        </label>`
      ).join('');
      updateAssetEpisodeSelection();
    } catch (error) {
      if (load === assetEpisodeLoad && assetEpisodeDialog.open) assetEpisodeStatus.textContent = error.message;
    }
  }

  document.getElementById('generateEpisodeAssetsBtn').onclick = openAssetEpisodeDialog;
  document.getElementById('assetEpisodeCancel').onclick = () => assetEpisodeDialog.close();
  assetEpisodeOptions.onchange = updateAssetEpisodeSelection;
  assetEpisodeSelectAll.onclick = assetEpisodeClear.onclick = event => {
    assetEpisodeOptions.querySelectorAll('input').forEach(input => {
      input.checked = event.currentTarget === assetEpisodeSelectAll;
    });
    updateAssetEpisodeSelection();
  };
  assetEpisodeSubmit.onclick = () => {
    const episodes = selectedAssetEpisodes();
    if (!episodes.length || !assetEpisodeScriptVersion) return;
    if (activeAssetTableTask || assetTableSubmissionInFlight) {
      assetEpisodeStatus.textContent = '已有资产提取任务正在处理，请等待完成后再提交';
      return;
    }
    assetEpisodeDialog.close();
    void generateAssetTable({ episodes, scriptVersion: assetEpisodeScriptVersion });
  };

  document.getElementById('assetTableHistoryBtn').onclick = showAssetTableHistory;
  document.getElementById('assetTableHistoryRefreshBtn').onclick = async () => {
    await showAssetTableHistory();
    const running = assetTableHistory.find(job => assetTableActiveStatuses.has(job.status));
    if (running) void monitorAssetTableTask(running.id);
  };
  document.getElementById('assetTableHistoryOpenBtn').onclick = async () => {
    const button = document.getElementById('assetTableHistoryOpenBtn');
    button.disabled = true;
    try { await openSavedAssetTable(document.getElementById('assetTableHistorySelect').value); }
    catch (error) { showToast(error.message, 4000); }
    finally { renderAssetTableHistory(); }
  };

  let existingAssetImages = [], existingImagesRequest = 0, existingImagesLoading = false;
  const existingImagesModal = document.getElementById('existingAssetImagesModal');
  function closeExistingAssetImages() {
    existingImagesRequest += 1;
    existingImagesLoading = false;
    existingImagesModal.style.display = 'none';
    document.getElementById('existingAssetImagesBtn').disabled = false;
  }
  async function loadExistingAssetImages() {
    if (!assetTableProjectId) throw new Error('无法确认当前项目，请刷新页面后重试');
    const response = await fetch('/api/extracted-assets?project_id=' + encodeURIComponent(assetTableProjectId), { cache: 'no-store' });
    if (!response.ok) throw new Error('读取已有图片失败，请重试');
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('图片列表格式无效，请重试');
    return rows.filter(row => row && (row.image_url || row.remote_image_url));
  }
  async function showExistingAssetImages() {
    if (existingImagesLoading) return;
    const request = ++existingImagesRequest;
    const status = document.getElementById('existingAssetImagesStatus');
    const grid = document.getElementById('existingAssetImagesGrid');
    const retry = document.getElementById('existingAssetImagesRetry');
    existingImagesLoading = true;
    document.getElementById('existingAssetImagesBtn').disabled = true;
    existingImagesModal.style.display = 'flex';
    status.textContent = '正在读取当前项目已有图片…';
    grid.innerHTML = ''; retry.hidden = true;
    document.getElementById('existingAssetImagesClose').focus();
    try {
      const images = await loadExistingAssetImages();
      if (request !== existingImagesRequest || existingImagesModal.style.display !== 'flex') return;
      existingAssetImages = images;
      status.textContent = existingAssetImages.length ? `已有 ${existingAssetImages.length} 项图片，点击查看完整图片。此处只查看，不会生成或扣费。` : '当前项目暂无已保存的图片。提取结果是文字资产，确认导入并生成图片后可在这里查看。';
      grid.innerHTML = existingAssetImages.map((row, index) => `<button type="button" class="ghost-btn" data-existing-image="${index}" style="padding:8px;text-align:left;min-width:0"><img src="${escHtml(thumbUrl(row.image_url || row.remote_image_url, 200))}" alt="${escHtml(row.name || '资产图片')}" loading="lazy" style="display:block;width:100%;aspect-ratio:1;object-fit:contain;border-radius:6px"><span style="display:block;margin-top:6px;overflow-wrap:anywhere">${escHtml(row.name || '未命名资产')}</span><span class="hint" style="font-size:12px">${escHtml(row.type || '')}</span></button>`).join('');
    } catch (error) {
      if (request !== existingImagesRequest || existingImagesModal.style.display !== 'flex') return;
      status.textContent = error.message || '读取失败，请重新读取'; retry.hidden = false;
    } finally {
      if (request === existingImagesRequest) {
        existingImagesLoading = false;
        document.getElementById('existingAssetImagesBtn').disabled = false;
      }
    }
  }
  document.getElementById('existingAssetImagesBtn').onclick = showExistingAssetImages;
  document.getElementById('existingAssetImagesRetry').onclick = showExistingAssetImages;
  document.getElementById('existingAssetImagesClose').onclick = closeExistingAssetImages;
  existingImagesModal.onclick = event => { if (event.target === existingImagesModal) closeExistingAssetImages(); };
  document.getElementById('existingAssetImagesGrid').onclick = event => {
    const button = event.target.closest('[data-existing-image]');
    const row = button && existingAssetImages[Number(button.dataset.existingImage)];
    if (!row) return;
    closeExistingAssetImages();
    openImagePreview(row.image_url || row.remote_image_url, row.name);
  };
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && existingImagesModal.style.display === 'flex') {
      event.preventDefault(); closeExistingAssetImages();
    }
  });

  // Server history also recovers results generated before this browser kept a pointer.
  void refreshAssetTableHistory().then(jobs => {
    if (jobs.some(job => assetTableSuccessfulStatuses.has(job.status) || assetTableActiveStatuses.has(job.status)))
      document.getElementById('assetTableHistoryPanel').hidden = false;
    const running = jobs.find(job => assetTableActiveStatuses.has(job.status));
    if (running) void monitorAssetTableTask(running.id);
  }).catch(error => {
    document.getElementById('assetTableHistoryPanel').hidden = false;
    document.getElementById('assetTableHistoryStatus').textContent = error.message;
  });

  // ── 提取站位图（人物/场景已改由「生成资产」统一生成，这里只做站位图）──────
  document.getElementById('extractBtn').onclick = async () => {
    const statusEl = document.getElementById('extractStatus');
    const btn = document.getElementById('extractBtn');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '识别中…';
    statusEl.textContent = '正在按剧本场景识别站位…';
    try {
      const sub = await startGenTask('/api/extract-positioning', {}, GEN_TASK_KEYS.extractPositioning);
      if (!sub.ok) {
        statusEl.textContent = '站位图提取失败：' + sub.error;
        showToast('站位图提取失败：' + sub.error, 4200);
        return;
      }
      await connectGenStream(sub.gen_id, '/api/extract-positioning', {
        onStatus: s => { statusEl.textContent = s; },
        onDone:  d => {
          assets = Array.isArray(d.assets) ? d.assets : assets;
          renderGrid();
          const generatedCount = Array.isArray(d.generated_assets) ? d.generated_assets.length : 0;
          showToast(`站位识别完成：本次生成 ${generatedCount} 张站位资产`);
          statusEl.textContent = '';
        },
        onError: e => { statusEl.textContent = '站位图提取失败：' + readableError(e); },
      });
    } catch (error) {
      statusEl.textContent = '站位图提取失败：' + (error.message || '网络异常');
      showToast(statusEl.textContent, 4200);
    } finally {
      assetStorageRemove(GEN_TASK_KEYS.extractPositioning);
      btn.disabled = false;
      btn.textContent = '识别站位图';
    }
  };

  function buildAssetImageRequest(item, batchContext = null) {
    if (!item) return null;
    // 批量任务在确认时分别锁定四种资产的模型；混合批次仍按每张资产自己的类型分流。
    // 非清漫供应商由平台统一配置模型，不向生成接口主动发送 image_model。
    const assetModelType = normalizedAssetImageModelType(item.type);
    const imageModel = String(
      (assetModelType === '人物站位' && stationImageModel?.id)
      || batchContext?.image_models?.[assetModelType] || getRequestedAssetImageModel(assetModelType)
    ).trim();

    const textarea = document.querySelector(`.ag-prompt[data-id="${item.id}"]`);
    let prompt;
    let ref_urls = [];
    if (item.type === '人物站位') {
      // 参考文件命名前缀（"文件1是A，文件2是B，"）在这里按当前实际选中的参考图
      // 重新算一遍再拼到正文前面，不直接信任 textarea 里现成的文字——万一提示词
      // 模板配置、批量替换等操作覆盖过 textarea 又没带上这行，这里补一遍，保证
      // 提交的文字描述永远跟真正上传的参考图顺序对得上，AI 才知道"文件1"是谁。
      const rawBase      = textarea ? textarea.value : composePrompt(item);
      const baseNoPrefix  = cleanStationBody(stripRefPrefix(rawBase), item.ref_characters || []);
      const model        = assetImageModelsForType(assetModelType).find(option => option.id === imageModel);
      const modelLimit   = Number(model?.max_reference_images);
      // 站位图无论模型能力多大，一律收敛到 9 张：超过后整张提交更容易被上游/网关拒绝。
      const referenceLimit = Math.min(Number.isFinite(modelLimit) && modelLimit > 0 ? modelLimit : 9, 9);
      let selected        = selectedPositionRefs(item.id, basePrompts[item.id] || baseNoPrefix);
      // 超过上限时优先保留场景，再保留人物/道具；只剔除不重排，保证「文件N」与 ref_urls 顺序一致
      if (selected.length > referenceLimit) {
        const isSceneRef = (ref) => /场景|环境|全景/.test(String(ref.semantic || ref.name || ''));
        const keep = new Set(
          [...selected].sort((a, b) => (isSceneRef(b) ? 1 : 0) - (isSceneRef(a) ? 1 : 0))
            .slice(0, referenceLimit)
            .map(ref => ref.id)
        );
        const dropped = selected.filter(ref => !keep.has(ref.id));
        selected = selected.filter(ref => keep.has(ref.id));
        if (dropped.length) showToast(`站位图参考图上限 ${referenceLimit} 张，已优先保留场景/人物参考，省略 ${dropped.length} 张`, 4200);
      }
      prompt   = composePositioningPromptText(item, selected, baseNoPrefix);
      // 资产图常以 data:image 形式存在（单张可达数 MB）。直接把 base64 塞进请求体
      // 会让 9 张参考图超过 20MB，被网关以 HTML 413/502 拒绝（表现为“网络请求失败”）。
      // 这里只回传资产引用，由服务端按 id 取图，请求体保持在几 KB。
      ref_urls = selected.map(r => {
        const url = String(r.url || '');
        if (!url) return '';
        return url.startsWith('data:') ? `asset://${r.id}` : url;
      }).filter(Boolean);
    } else {
      prompt = composePrompt(item);
      // 从资产库挂载的引用图，跟站位图共用同一个 manual_ref_asset_ids 字段
      const manualIds = item.manual_ref_asset_ids || [];
      if (manualIds.length) {
        ref_urls = manualIds
          .map(aid => assetsLibrary.find(la => la.id === aid))
          .filter(Boolean)
          .map(la => la.url)
          .filter(Boolean);
      }
    }

    // 状态变体依赖原版；子场景依赖大场景，两种关系分别保存。
    const dependencyId = item.variant_type === 'derivative' ? item.variant_of
      : (item.type === '场景' ? item.scene_parent_of : null);
    if (dependencyId) {
      const primary = assets.find(a => a.id === dependencyId);
      if (!ref_urls.length && primary && primary.image_url) ref_urls = [primary.image_url];
    }

    const requestBody = {
      id: item.id,
      image_prompt: prompt,
      ref_urls,
      asset_name: item.name || '',
      asset_type: item.type || '',
    };
    if (item.type === '人物站位' && item.edited_image_prompt != null) {
      requestBody.station_prompt_override = true;
    }
    if (imageModel) requestBody.image_model = imageModel;
    if (batchContext?.batch_id) {
      requestBody.batch_id = batchContext.batch_id;
      requestBody.batch_total = batchContext.batch_total;
      requestBody.batch_index = batchContext.batch_index;
      // 批量任务必须由服务器再次核对项目内的完成状态。即使另一个标签页
      // 仍拿着旧列表，也不能覆盖已经成功生成的资产。
      requestBody.skip_if_completed = true;
    }
    // The server resolves this dependency after the primary image completes;
    // no derivative waits in the browser anymore.
    if (dependencyId) {
      requestBody.depends_on_extracted_id = dependencyId;
    }
    return requestBody;
  }

  const assetImagePollWaiters = new Set();
  function waitForAssetImagePoll(delay) {
    return new Promise(resolve => {
      let timer;
      const wake = () => {
        if (document.hidden) return;
        clearTimeout(timer);
        assetImagePollWaiters.delete(wake);
        resolve();
      };
      assetImagePollWaiters.add(wake);
      if (!document.hidden) timer = setTimeout(wake, delay);
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) for (const wake of [...assetImagePollWaiters]) wake();
  });

  const assetImageMonitors = new Map();
  function monitorAssetImageTask(item, taskId, options = {}) {
    if (assetImageMonitors.has(taskId)) return assetImageMonitors.get(taskId);
    const promise = pollAssetImageTask(item, taskId, options).finally(() => assetImageMonitors.delete(taskId));
    assetImageMonitors.set(taskId, promise);
    return promise;
  }

  async function pollAssetImageTask(item, taskId, { allowDetach = false } = {}) {
    const assetId = item.id;
    item.task_id = taskId;
    let pollDelay = 2500;
    let failures = 0;
    while (true) {
      if (allowDetach && _batchAbort) return null;
      await waitForAssetImagePoll(pollDelay);
      item = assets.find(asset => asset.id === assetId);
      if (!item || item.task_id !== taskId || item.status !== 'generating') return false;
      if (allowDetach && _batchAbort) return null;
      let task;
      try {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, { cache: 'no-store' });
        task = await response.json();
        if (!response.ok) throw new Error(task.error || `HTTP ${response.status}`);
      } catch {
        failures += 1;
        pollDelay = Math.min(30000, 5000 * 2 ** Math.min(failures, 3));
        const current = assets.find(asset => asset.id === assetId);
        if (!current || current.task_id !== taskId) return false;
        current.task_message = '任务状态暂时无法读取，正在重新连接后台…';
        updateCardStatus(current.id);
        continue;
      }
      // Lists are replaced by refresh/import/rescan. Always update the current card.
      item = assets.find(asset => asset.id === assetId);
      if (!item || item.task_id !== taskId) return false;
      failures = 0;
      const phase = String(task.phase || task.meta?.phase || '');
      const waiting = ['waiting_previous', 'blocked_previous', 'confirmation', 'submission_unknown', 'retry_wait'].includes(phase)
        || (task.scheduler_status || task.meta?.scheduler_status) === 'submission_unknown'
        || (task.submission_state || task.meta?.submission_state) === 'unknown'
        || /待确认|未确认|后台核对/.test(String(task.message || task.meta?.message || ''));
      pollDelay = waiting ? 15000 : 5000;
      const progress = Number(task.progress_percent ?? task.meta?.progress_percent);
      item.task_progress = Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : null;
      item.task_phase = task.phase || task.meta?.phase || item.task_phase || '正在生成';
      item.task_message = task.message || task.meta?.message || item.task_message || '';
      if (task.status === 'done') {
        item.status = 'done';
        item.image_url = task.meta?.image_url || item.image_url;
        item.asset_id = task.meta?.asset_id || item.asset_id;
        item.task_progress = 100;
        item.task_phase = task.phase || task.meta?.phase || '生成完成';
        item.task_message = task.message || task.meta?.message || '图片已保存至当前项目';
        if (item.type !== '人物站位' && item.asset_id && !assetsLibrary.find(asset => asset.id === item.asset_id)) {
          assetsLibrary.push({ id: item.asset_id, name: item.name, group: item.type, url: item.image_url });
        }
        showToast(item.name + ' 图片已生成并加入素材库');
        updateCardStatus(item.id);
        return true;
      }
      if (task.status === 'failed') {
        item.status = 'failed';
        if (task.meta?.remote_image_url) item.remote_image_url = task.meta.remote_image_url;
        item.task_phase = task.phase || task.meta?.phase || '生成失败';
        item.task_error = task.error || task.message || task.meta?.message || '图片服务返回失败';
        item.task_message = item.task_error;
        showToast('生成失败：' + item.task_error, 2500);
        updateCardStatus(item.id);
        return false;
      }
      if (task.status === 'cancelled') {
        item.status = 'cancelled';
        item.task_phase = '已取消';
        item.task_message = task.message || task.meta?.message || '已取消，可重新提交生成';
        item.task_error = '';
        item.task_id = '';
        updateCardStatus(item.id);
        return false;
      }
      updateCardStatus(item.id);
      renderBatchProgress();
    }
  }

  let assetTaskSyncBusy = false;
  async function restoreAssetImageStates() {
    if (assetTaskSyncBusy || document.hidden) return;
    assetTaskSyncBusy = true;
    const before = new Map(assets.map(item => [item.id, [item.task_id, item.status, item.task_phase].join('|')]));
    try {
      const response = await fetch('/api/extracted-assets', {cache: 'no-store'});
      if (!response.ok) return;
      const persisted = await response.json();
      if (!Array.isArray(persisted)) return;
      for (const saved of persisted) {
        if (!saved.task_id) continue;
        const item = assets.find(asset => asset.id === saved.id);
        if (!item) continue;
        if (before.get(item.id) !== [item.task_id, item.status, item.task_phase].join('|')) continue;
        // A fresh submission awaiting its response must not be replaced by old history.
        if (item._submitting || (item.status === 'generating' && !item.task_id)) continue;
        for (const field of ['status', 'task_id', 'task_progress', 'task_phase', 'task_message', 'task_error']) {
          item[field] = saved[field] ?? (field === 'task_progress' ? null : '');
        }
        if (saved.image_url) item.image_url = saved.image_url;
        if (saved.asset_id) item.asset_id = saved.asset_id;
        updateCardStatus(item.id);
        if (item.status === 'generating' && item.task_id) {
          void monitorAssetImageTask(item, item.task_id).catch(() => {});
        }
      }
      renderBatchProgress();
    } finally { assetTaskSyncBusy = false; }
  }
  setTimeout(() => { void restoreAssetImageStates().catch(() => {}); }, 0);
  setInterval(() => {
    if (assets.some(item => item.status === 'generating')) void restoreAssetImageStates().catch(() => {});
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void restoreAssetImageStates().catch(() => {});
  });

  const assetCancelsInFlight = new Set();
  async function cancelSingleAssetGeneration(id, { confirm = true } = {}) {
    const item = assets.find(asset => asset.id === id);
    if (!item || !item.task_id || item.status !== 'generating') return false;
    const taskId = item.task_id;
    if (assetCancelsInFlight.has(taskId)) return false;
    if (confirm && !window.confirm(`确定取消「${item.name || '当前资产'}」的生成吗？其他资产不受影响。`)) return false;
    const projectId = document.querySelector('meta[name="workflow-project-id"]')?.content || '';
    const control = window.DreammanGenerationControl;
    assetCancelsInFlight.add(taskId);
    try {
      let result;
      if (control?.webJob(taskId) && projectId) {
        const state = await control.read(taskId, projectId, {force:true}).catch(() => null);
        result = state?.status === 'cancelled' ? state : await control.cancel(taskId, projectId, {
          assetId:id, legacy:state?.can_cancel_generation !== true,
        });
      } else {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel?projectId=${encodeURIComponent(projectId)}`, {
          method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({asset_id:id}),
        });
        result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || result.detail || '取消失败');
      }
      const current = assets.find(asset => asset.id === id);
      if (!current || current.task_id !== taskId) return true;
      current.status = 'cancelled';
      current.task_phase = '已取消';
      current.task_progress = null;
      current.task_message = result.scheduler_warning || '已取消，可重新提交生成';
      current.task_error = '';
      current.task_id = '';
      updateCardStatus(id);
      renderBatchProgress();
      showToast(result.scheduler_warning || `${current.name || '当前资产'} 已取消，可重新提交`);
      return true;
    } catch(error) {
      showToast('取消未确认：' + (error.message || '请稍后核对原任务'), 2500);
      return false;
    } finally {
      assetCancelsInFlight.delete(taskId);
    }
  }

  // POST JSON 时把网关错误页（HTML）与瞬时断网当作可重试异常，避免一次抖动就把卡片判失败。
  async function postJSONWithRetry(url, body, { attempts = 3, timeoutMs = 120000 } = {}) {
    const retryStatus = new Set([408, 425, 429]);
    let lastCode = 'NETWORK';
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const text = await response.text();
        let data = null;
        try { data = JSON.parse(text); } catch (_) { data = null; }
        if (data === null) {
          lastCode = 'GATEWAY_HTML';
        } else if (retryStatus.has(response.status)) {
          lastCode = 'NETWORK';
        } else {
          // 后端返回了 JSON 就是业务结论（含 4xx/5xx 错误），不再盲目重试。
          return { res: response, data };
        }
      } catch (error) {
        lastCode = error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK';
      } finally {
        clearTimeout(timer);
      }
      if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 1200 * attempt));
    }
    const message = lastCode === 'GATEWAY_HTML'
      ? '服务网关暂时无响应（返回了网页而不是数据）'
      : (lastCode === 'TIMEOUT' ? '图片服务响应超时' : '网络连接中断');
    const err = new Error(message);
    err.code = lastCode;
    throw err;
  }

  // 提交响应丢失时服务器可能已经建好任务：回读资产状态并接管轮询，避免重复扣费。
  async function recoverSubmittedAssetTask(id, previousTaskId) {
    let persisted;
    try {
      const response = await fetch('/api/extracted-assets', { cache: 'no-store' });
      if (!response.ok) return false;
      persisted = await response.json();
    } catch (_) { return false; }
    if (!Array.isArray(persisted)) return false;
    const saved = persisted.find(asset => String(asset.id) === String(id));
    if (!saved || !saved.task_id || saved.task_id === previousTaskId || saved.status !== 'generating') return false;
    const current = assets.find(asset => asset.id === id);
    if (!current) return false;
    current.status = 'generating';
    current.task_id = saved.task_id;
    current.task_phase = saved.task_phase || '任务已提交';
    current.task_message = saved.task_message || '已接管服务器上的生成任务';
    current.task_progress = saved.task_progress ?? null;
    current.task_error = '';
    updateCardStatus(current.id);
    await monitorAssetImageTask(current, saved.task_id).catch(() => {});
    return true;
  }

  // ── 生成单张图片 ─────────────────────────────────────────────────
  async function generateImage(id, batchContext = null) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    if (item.status === 'generating') {
      showToast(item.task_message || '任务已提交，正在核对后台状态，请勿重复提交', 4500);
      void restoreAssetImageStates().catch(() => {});
      return;
    }
    if (item.variant_type === 'derivative') {
      const primary = assets.find(asset => asset.id === item.variant_of);
      if (!primary || (!primary.image_url && primary.status !== 'generating')) {
        showToast(`请先上传或生成原版「${primary?.name || '未关联'}」的图片`, 3500);
        return;
      }
    }
    if (item.type === '场景' && (item.scene_parent_of || item.parent_scene_code) && item.variant_type !== 'derivative') {
      const parent = assets.find(asset => asset.id === item.scene_parent_of);
      if (!parent || (!parent.image_url && parent.status !== 'generating')) {
        showToast(`请先生成大场景「${parent?.name || '未关联'}」，再生成子场景`, 3500);
        return;
      }
    }
    let requestBody;
    try { requestBody = buildAssetImageRequest(item, batchContext); }
    catch (error) { showToast('未提交：' + (error.message || '请检查提示词和参考图'), 4500); return; }
    if (item.status === 'failed' && item.task_id) {
      requestBody.retry_failed_task_id = item.task_id;
    }
    // 提交前的任务号快照：响应丢失时用它判断服务器是否已经建了新任务。
    const previousTaskId = item.task_id || '';

    item.status = 'generating';
    item.task_progress = null;
    item.task_phase = '排队提交';
    item.task_message = '正在创建图片生成任务';
    item.task_error = '';
    if (batchContext?.batch_id) {
      item.batch_id = batchContext.batch_id;
      item.batch_total = batchContext.batch_total;
      item.batch_index = batchContext.batch_index;
    }
    updateCardStatus(id);

    try {
      // 网关抖动可能返回 HTML 502/504 或直接断连；自动重试并解析文本，避免把抖动判成业务失败。
      const { res: r, data: d } = await postJSONWithRetry('/api/generate-asset-image', requestBody, {
        attempts: 3,
        timeoutMs: 120000,
      });
      if (!d || !d.ok) {
        item.status = 'failed';
        item.task_phase = '提交失败';
        // error 可能是 {code,message} 对象，直接显示会变成 [object Object]。
        const errText = v => typeof v === 'string' ? v
          : (v && typeof v === 'object' && String(v.message || '').trim()) ? String(v.message) : '';
        item.task_error = errText(d?.error) || errText(d?.detail)
          || `服务未能创建生成任务（HTTP ${r.status}）`;
        showToast('生成失败：' + item.task_error, 2500);
        updateCardStatus(id);
        return;
      }
      // 后台异步生成：轮询任务直到完成
      if (d.pending && d.task_id) {
        const tid = d.task_id;
        item.task_id = tid;
        item.task_phase = d.phase || '任务已提交';
        item.task_message = d.message || '任务已提交，尚未开始生成';
        item.task_progress = d.progress_percent ?? 5;
        showToast(d.idempotent ? '当前图片已有任务：' + item.task_message : '已提交：' + item.task_message, 4500);
        updateCardStatus(id);
        await monitorAssetImageTask(item, tid, { allowDetach: Boolean(batchContext) });
      } else if (d.image_url || d.asset_id) {
        // 兼容旧版同步返回，避免前后端升级期间卡片一直停在“生成中”。
        item.status = 'done';
        item.image_url = d.image_url || item.image_url;
        item.asset_id = d.asset_id || item.asset_id;
        item.task_progress = 100;
        item.task_phase = '生成完成';
        item.task_message = '图片已保存至当前项目';
      } else {
        item.status = 'failed';
        item.task_phase = '任务状态异常';
        item.task_error = '服务未返回可跟踪的任务编号';
      }
    } catch (err) {
      // 请求可能已到达服务器并建好任务，只是响应丢在网关上：先回读并接管，避免重复扣费。
      const recovered = await recoverSubmittedAssetTask(id, previousTaskId);
      if (recovered) return;
      item.status = 'failed';
      item.task_phase = '提交失败';
      item.task_error = err.code === 'GATEWAY_HTML'
        ? '图片服务网关暂时无响应，已自动重试 3 次，请稍后重试'
        : '网络连接中断，已自动重试 3 次，请稍后重试';
      showToast('请求失败：' + item.task_error, 4000);
    }
    updateCardStatus(id);
  }

  // ── 批量生成（并发控制 + 中止） ──────────────────────────────────
  let _batchAbort = false;
  const ASSET_IMAGE_BATCH_KEY = window.workflowStorageKey('assetGen_imageBatch');
  // Keep each HTTP request comfortably below the server's 200-item guard.
  // Large batches are persisted and submitted chunk by chunk, so navigating
  // away during submission can resume only the missing chunks without making
  // duplicate provider jobs.
  const ASSET_IMAGE_SUBMIT_CHUNK_SIZE = 50;
  const ASSET_IMAGE_SUBMIT_ATTEMPTS = 3;

  function batchEligibleAssets(type) {
    // 站位资产以前被 visibleAssets() 排除，导致「批量生成站位图」永远拿到 0 项。
    const source = type === '人物站位' ? visibleStationAssets() : visibleAssets();
    return source.filter(a => {
      if (type !== '全部' && a.type !== type) return false;
      // 站位图：参考图没选齐的跳过
      if (a.type === '人物站位') {
        const baseText = basePrompts[a.id] || stripRefPrefix(a.image_prompt || '');
        const ready    = selectedPositionRefs(a.id, baseText).length;
        if (ready === 0) return false;
      }
      return true;
    });
  }

  function getPendingAssets(type) {
    return batchEligibleAssets(type).filter(a => {
      const status = String(a.status || '').trim().toLowerCase();
      return !['done', 'completed', 'success', 'succeeded', 'generating'].includes(status);
    }).sort((a, b) => Number(a.variant_type === 'derivative') - Number(b.variant_type === 'derivative'));
  }

  async function syncAssetsBeforeBatchSelection() {
    const response = await fetch('/api/extracted-assets', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const persistedAssets = await response.json();
    if (!Array.isArray(persistedAssets)) throw new Error('资产列表格式无效');

    // The server is the source of truth for completed/running state. Keep only
    // transient browser-only fields that do not overwrite persisted progress.
    const localById = new Map(assets.map(item => [String(item.id || ''), item]));
    assets = persistedAssets.map(item => {
      const local = localById.get(String(item.id || '')) || {};
      return {
        ...local,
        ...item,
        task_progress: item.task_progress ?? local.task_progress,
        task_phase: item.task_phase || local.task_phase,
        task_message: item.task_message || local.task_message,
        task_error: item.task_error || local.task_error,
      };
    });
    renderGrid();
  }

  function refreshBatchPendingCount() {
    const type = document.getElementById('batchGenType').value;
    const total = getPendingAssets(type).length;
    const limitInput = document.getElementById('batchGenLimit');
    const current = parseInt(limitInput.value, 10);
    limitInput.max = String(Math.max(1, total));
    limitInput.disabled = total === 0;
    if (!Number.isFinite(current) || current < 1 || current > total) {
      limitInput.value = String(total > 0 ? total : 1);
    }
    document.getElementById('batchPendingCount').textContent = total;
    refreshBatchSelectionHint();
  }

  function selectedBatchGenerationCount(total) {
    if (total <= 0) return 0;
    const raw = parseInt(document.getElementById('batchGenLimit').value, 10);
    return Math.max(1, Math.min(total, Number.isFinite(raw) ? raw : total));
  }

  function refreshBatchSelectionHint() {
    const type = document.getElementById('batchGenType').value;
    const eligible = batchEligibleAssets(type);
    const pending = getPendingAssets(type);
    const total = pending.length;
    const selected = selectedBatchGenerationCount(total);
    const hint = document.getElementById('batchGenSelectionHint');
    if (!total) {
      hint.textContent = '当前范围没有待生成资产。';
      return;
    }
    const selectedItems = pending.slice(0, selected);
    const ordinals = selectedItems
      .map(item => eligible.findIndex(candidate => candidate.id === item.id) + 1)
      .filter(index => index > 0);
    const first = ordinals[0] || 1;
    const last = ordinals[ordinals.length - 1] || first;
    const completed = eligible.filter(item =>
      ['done', 'completed', 'success', 'succeeded'].includes(String(item.status || '').trim().toLowerCase())
    ).length;
    const generating = eligible.filter(item =>
      String(item.status || '').trim().toLowerCase() === 'generating'
    ).length;
    const range = first === last ? `第 ${first} 张` : `第 ${first}–${last} 张`;
    hint.textContent = `已完成 ${completed}/${eligible.length}${generating ? `，生成中 ${generating}` : ''}；本次生成 ${selected} 张，原版优先、变体等待原版完成。按账号和供应商可用容量排队处理。${total > selected ? `其余 ${total-selected} 张未选中；若要全部处理，请点击“选择全部待生成”。` : '已选择全部待生成资产。'}`;
  }

  async function openImageBatchDialog(stationOnly = false) {
    if (_activeBatch && !_activeBatch.finished) { showToast('当前图片批次仍在处理，请完成或中止后再开始'); return; }
    if (!assets.length) { showToast('暂无资产'); return; }
    const button = document.getElementById(stationOnly ? 'genStationImagesBtn' : 'genAllBtn');
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = '核对生成进度…';
    try {
      await syncAssetsBeforeBatchSelection();
      // 默认定位到当前所在的分类 tab，仍需用户在弹窗里确认/切换范围再开始生成
      const selectedType = stationOnly ? '人物站位' : filter;
      document.getElementById('batchGenType').value = selectedType;
      document.getElementById('batchGenType').disabled = stationOnly;
      const defaultTotal = getPendingAssets(selectedType).length;
      document.getElementById('batchGenLimit').value = String(defaultTotal > 0 ? defaultTotal : 1);
      refreshBatchPendingCount();
      document.getElementById('batchGenModal').style.display = 'flex';
    } catch (error) {
      showToast(`读取最新资产进度失败：${error.message || error}`, 3200);
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  };

  document.getElementById('genAllBtn').onclick = () => openImageBatchDialog(false);
  document.getElementById('genStationImagesBtn').onclick = () => openImageBatchDialog(true);
  // 「管理站位图」入口：复用分镜页同一套站位管理面板（生成/上传/改参考图/删除）。
  const assetStationManageBtn = document.getElementById('assetStationManageBtn');
  if (assetStationManageBtn) {
    assetStationManageBtn.onclick = () => {
      const entry = document.getElementById('nativeStationManager');
      if (entry) entry.click();
      else showToast('站位图管理面板未加载，请刷新页面后重试', 3200);
    };
  }

  document.getElementById('batchGenType').onchange = () => {
    const total = getPendingAssets(document.getElementById('batchGenType').value).length;
    document.getElementById('batchGenLimit').value = String(total || 1);
    refreshBatchPendingCount();
  };
  document.getElementById('batchSelectAllPending').onclick = () => {
    const total = getPendingAssets(document.getElementById('batchGenType').value).length;
    document.getElementById('batchGenLimit').value = String(total || 1);
    refreshBatchSelectionHint();
  };

  document.getElementById('batchGenLimit').oninput = () => {
    const type = document.getElementById('batchGenType').value;
    const total = getPendingAssets(type).length;
    const input = document.getElementById('batchGenLimit');
    if (total > 0 && Number(input.value) > total) input.value = String(total);
    refreshBatchSelectionHint();
  };

  document.getElementById('batchGenCancelBtn').onclick = () => {
    document.getElementById('batchGenModal').style.display = 'none';
  };

  document.getElementById('batchProgressCloseBtn').onclick = () => {
    if (!_activeBatch?.finished) return;
    _activeBatch = null;
    renderBatchProgress();
  };

  function persistAssetImageBatch(batchId, items, imageModelsByType, tasks = [], concurrency = 5) {
    assetStorageSet(ASSET_IMAGE_BATCH_KEY, JSON.stringify({
      batch_id: batchId,
      item_ids: items.map(item => item.id),
      image_models: imageModelsByType,
      concurrency,
      stopped: _batchAbort,
      tasks: tasks.map(task => ({
        id: task.id,
        task_id: task.task_id,
        phase: task.phase,
        message: task.message,
        progress_percent: task.progress_percent,
      })),
    }));
  }

  async function runAssetImageBatch(pending, {
    batchId = makeBatchId(), imageModelsByType = {}, submittedTasks = [], concurrency = 5,
  } = {}) {
    const genBtn = document.getElementById('genAllBtn');
    const stopBtn = document.getElementById('batchStopBtn');
    const total = pending.length;
    _batchAbort = false;
    genBtn.disabled = true;
    setAssetImageModelSelectsDisabled(true);
    stopBtn.style.display = '';
    stopBtn.disabled = false;
    stopBtn.textContent = '中止';

    pending.forEach((item, index) => {
      item.status = item.status === 'done' ? 'done' : 'generating';
      item.task_progress = item.status === 'done' ? 100 : null;
      item.task_phase = item.status === 'done' ? '生成完成' : '等待后台调度';
      item.task_message = item.status === 'done' ? '图片已保存至当前项目' : '任务正在进入服务器队列';
      item.task_error = '';
      item.batch_id = batchId;
      item.batch_total = total;
      item.batch_index = index + 1;
    });
    _activeBatch = {
      id: batchId, total, itemIds: pending.map(item => item.id),
      finished: false, stopped: false,
    };
    pending.forEach(item => updateCardStatus(item.id));
    renderBatchProgress();
    persistAssetImageBatch(batchId, pending, imageModelsByType, submittedTasks, concurrency);

    let tasks = Array.isArray(submittedTasks) ? submittedTasks.filter(task => task?.id && task?.task_id) : [];
    const submissionErrors = [];
    const skippedById = new Map();
    const taskById = new Map(tasks.map(task => [String(task.id || ''), task]));
    const batchIndex = new Map(pending.map((item, index) => [item.id, index + 1]));
    const missingItems = pending.filter(item => !taskById.has(String(item.id)));
    let submissionInterrupted = false;
    for (let offset = 0; offset < missingItems.length; offset += ASSET_IMAGE_SUBMIT_CHUNK_SIZE) {
      if (_batchAbort) break;
      const chunk = missingItems.slice(offset, offset + ASSET_IMAGE_SUBMIT_CHUNK_SIZE);
      const items = chunk.map(item => {
        const batchContext = {
          batch_id: batchId,
          batch_total: total,
          batch_index: batchIndex.get(item.id),
        };
        batchContext.image_models = imageModelsByType;
        return buildAssetImageRequest(item, batchContext);
      });
      let chunkData = null;
      let chunkError = null;
      for (let attempt = 1; attempt <= ASSET_IMAGE_SUBMIT_ATTEMPTS; attempt += 1) {
        try {
          const response = await fetch('/api/generate-asset-image/batch', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ batch_id: batchId, concurrency, items }),
          });
          const data = await response.json();
          if (!response.ok || !Array.isArray(data.tasks)) {
            throw new Error(data.error || '图片批量任务提交失败');
          }
          chunkData = data;
          chunkError = null;
          break;
        } catch (error) {
          chunkError = error;
          if (attempt < ASSET_IMAGE_SUBMIT_ATTEMPTS) {
            await new Promise(resolve => setTimeout(resolve, attempt * 1200));
          }
        }
      }
      if (!chunkData) {
        submissionInterrupted = true;
        missingItems.slice(offset).forEach(item => {
          item.task_phase = '等待恢复提交';
          item.task_message = `已保存批次，刷新或重新进入本项目后继续提交：${chunkError?.message || '网络异常'}`;
          updateCardStatus(item.id);
        });
        persistAssetImageBatch(batchId, pending, imageModelsByType, tasks, concurrency);
        renderBatchProgress();
        showToast(`已提交 ${tasks.length}/${total} 项；其余任务已保存，重新进入本项目会继续提交`, 5200);
        break;
      }
      chunkData.tasks.forEach(task => {
        const key = String(task.id || '');
        if (!key || taskById.has(key)) return;
        taskById.set(key, task);
        tasks.push(task);
      });
      if (Array.isArray(chunkData.skipped)) {
        chunkData.skipped.forEach(skipped => {
          const key = String(skipped?.id || '');
          if (!key) return;
          skippedById.set(key, skipped);
          const item = assets.find(asset => String(asset.id) === key);
          if (!item) return;
          item.status = 'done';
          item.asset_id = skipped.asset_id || item.asset_id;
          item.image_url = skipped.image_url || item.image_url;
          item.task_progress = 100;
          item.task_phase = '已跳过';
          item.task_message = '该资产已经生成，本批次未重复提交';
          item.task_error = '';
          updateCardStatus(item.id);
        });
      }
      if (Array.isArray(chunkData.errors)) submissionErrors.push(...chunkData.errors);
      persistAssetImageBatch(batchId, pending, imageModelsByType, tasks, concurrency);
      chunk.forEach(item => {
        const task = taskById.get(String(item.id));
        if (!task) return;
        item.task_id = task.task_id;
        item.task_phase = task.phase || '任务已提交';
        item.task_message = task.message || '等待图片服务处理';
        updateCardStatus(item.id);
      });
      renderBatchProgress();
    }

    submissionErrors.forEach(error => {
      const item = assets.find(asset => asset.id === error.id);
      if (!item) return;
      item.status = 'failed';
      item.task_phase = '提交失败';
      item.task_error = error.error || '服务未能创建生成任务';
      updateCardStatus(item.id);
    });
    pending.forEach(item => {
      const task = taskById.get(String(item.id));
      if (item.status === 'cancelled') return;
      if (!task) {
        if (skippedById.has(String(item.id)) || item.status === 'done') {
          item.status = 'done';
          item.task_progress = 100;
          item.task_phase = '生成完成';
          item.task_message = skippedById.has(String(item.id))
            ? '服务器确认该资产已经生成，未重复提交'
            : '图片已保存至当前项目';
          item.task_error = '';
          updateCardStatus(item.id);
          return;
        }
        if (!_batchAbort && !submissionInterrupted && item.status !== 'done' && !submissionErrors.some(error => error.id === item.id)) {
          item.status = 'failed';
          item.task_phase = '提交失败';
          item.task_error = '服务未返回该资产的任务编号';
        }
        updateCardStatus(item.id);
        return;
      }
      item.status = 'generating';
      item.task_id = task.task_id;
      item.task_phase = task.phase || '任务已提交';
      item.task_message = task.message || '等待图片服务处理';
      const progress = Number(task.progress_percent);
      item.task_progress = Number.isFinite(progress) ? progress : null;
      updateCardStatus(item.id);
    });
    persistAssetImageBatch(batchId, pending, imageModelsByType, tasks, concurrency);
    renderBatchProgress();
    if (!submissionInterrupted && !_batchAbort) showToast(
      `${tasks.length} 个图片任务已加入后台${skippedById.size ? `，跳过 ${skippedById.size} 个已完成资产` : ''}；后台按账号和供应商可用容量排队生成，现在可关闭页面`,
      3600,
    );

    const results = await Promise.all(pending.map(async item => {
      if (item.status === 'done') return true;
      if (item.status === 'cancelled') return false;
      const task = taskById.get(String(item.id));
      if (!task?.task_id) return null;
      return monitorAssetImageTask(item, task.task_id, { allowDetach: true });
    }));

    genBtn.disabled = _batchAbort;
    setAssetImageModelSelectsDisabled(!assetImageModelAllowsSelection);
    genBtn.textContent = '批量生成图片';
    stopBtn.style.display = 'none';
    _activeBatch.finished = !_batchAbort;
    _activeBatch.stopped = _batchAbort;
    renderBatchProgress();
    if (_batchAbort) {
      // Submission may have been in flight when Stop was clicked. Cancel only
      // after its response supplies all durable task ids; never lose that list.
      const cancelled = await Promise.all(pending.map(async item => {
        if (item.status !== 'generating') return true;
        if (item.task_id) return cancelSingleAssetGeneration(item.id, { confirm: false });
        item.status = 'cancelled';
        item.task_phase = '已取消';
        item.task_message = '尚未提交的任务已停止';
        updateCardStatus(item.id);
        return true;
      }));
      if (cancelled.every(Boolean)) assetStorageRemove(ASSET_IMAGE_BATCH_KEY);
      genBtn.disabled = false;
      _activeBatch.finished = true;
      renderBatchProgress();
      showToast(cancelled.every(Boolean) ? '本批次已取消，未提交的图片不会继续生成' : '部分任务取消失败，请在对应卡片重试取消', 4000);
      return results;
    }
    if (submissionInterrupted) {
      _activeBatch.finished = false;
      renderBatchProgress();
      showToast('已提交的图片继续在后台生成；重新进入本项目会自动提交剩余图片', 4600);
      return results;
    }
    assetStorageRemove(ASSET_IMAGE_BATCH_KEY);
    const doneCount = results.filter(result => result === true).length;
    const failCount = results.filter(result => result === false).length;
    showToast(`批量生成完成：成功 ${doneCount}${failCount ? `，失败 ${failCount}` : ''}`, 3000);
    return results;
  }

  async function restoreAssetImageBatch() {
    let saved;
    try { saved = assetStoredJson(ASSET_IMAGE_BATCH_KEY); } catch { saved = null; }
    if (!saved?.batch_id || !Array.isArray(saved.item_ids)) return;
    if (saved.stopped) return; // A cancelled batch must never resume submissions.
    const items = saved.item_ids.map(id => assets.find(item => item.id === id)).filter(Boolean);
    if (!items.length) {
      assetStorageRemove(ASSET_IMAGE_BATCH_KEY);
      return;
    }
    if (items.every(item => item.status === 'done')) {
      assetStorageRemove(ASSET_IMAGE_BATCH_KEY);
      return;
    }
    showToast('正在恢复当前项目的图片生成进度…', 2400);
    void runAssetImageBatch(items, {
      batchId: saved.batch_id,
      imageModelsByType: saved.image_models || {},
      submittedTasks: Array.isArray(saved.tasks) ? saved.tasks : [],
      concurrency: Math.max(1, Math.min(20, parseInt(saved.concurrency, 10) || 5)),
    });
  }

  document.getElementById('batchGenConfirmBtn').onclick = async () => {
    const threadCount = Math.max(1, Math.min(20, parseInt(document.getElementById('batchThreadCount').value) || 5));
    const genType     = document.getElementById('batchGenType').value;
    const confirmButton = document.getElementById('batchGenConfirmBtn');
    const originalText = confirmButton.textContent;
    confirmButton.disabled = true;
    confirmButton.textContent = '核对进度…';
    try {
      const imageModelsByType = getRequestedAssetImageModelsByType();
      // Recheck immediately before slicing. This closes the race where another
      // tab finishes the first five assets while this confirmation dialog is open.
      await syncAssetsBeforeBatchSelection();
      const allPending = getPendingAssets(genType);
      if (!allPending.length) {
        refreshBatchPendingCount();
        const gate = genType === '人物站位' ? stationAssetHint() : '';
        showToast(gate ? '未生成 0 张。' + gate : '该范围内没有待生成的资产（站位图参考图未齐的已跳过）', 4500);
        return;
      }
      const requestedCount = selectedBatchGenerationCount(allPending.length);
      const pending = allPending.slice(0, requestedCount);
      document.getElementById('batchGenModal').style.display = 'none';

      const batchId = makeBatchId();
      void runAssetImageBatch(pending, {
        batchId, imageModelsByType, concurrency: threadCount,
      });
    } catch (error) {
      showToast(`开始批量生成失败：${error.message || error}`, 3200);
    } finally {
      confirmButton.disabled = false;
      confirmButton.textContent = originalText;
    }
  };

  document.getElementById('batchStopBtn').onclick = () => {
    _batchAbort = true;
    try {
      const saved = assetStoredJson(ASSET_IMAGE_BATCH_KEY);
      if (saved) assetStorageSet(ASSET_IMAGE_BATCH_KEY, JSON.stringify({ ...saved, stopped: true }));
    } catch {}
    if (_activeBatch) {
      _activeBatch.stopped = true;
      _activeBatch.finished = false;
    }
    renderBatchProgress();
    document.getElementById('batchStopBtn').textContent = '正在取消…';
    document.getElementById('batchStopBtn').disabled = true;
    setTimeout(() => {
      document.getElementById('batchStopBtn').disabled = false;
      document.getElementById('batchStopBtn').textContent = '中止';
    }, 3000);
  };

  // ── 新建 / 编辑资产 ─────────────────────────────────────────────
  const assetEditModal       = document.getElementById('assetEditModal');
  const assetEditEpisodesSec = document.getElementById('assetEditEpisodesSection');
  const assetEditEpisodeRows = document.getElementById('assetEditEpisodeRows');
  const _EP_CODE_RE = /^E(\d+)(?:_S(\d+))?$/i;
  const _episodeOccurrencesCache = {}; // episode(number) -> [{num, scene_name}, ...]
  let assetEditShowAllEpisodes = false; // 资产编辑弹窗：是否展开未涉及的集数

  // 把 episodes 字段按集数分组，方便按集还原成一行行的勾选状态。
  // 兼容 "E02_S01" / "E05" / "第3集" / "3" / 中文数字等旧数据与分镜导入数据。
  function groupEpisodesField(episodesArr) {
    const grouped = {}; // ep(number) -> Set(num)
    (episodesArr || []).forEach(code => {
      const raw = String(code || '').trim();
      if (!raw) return;
      const m = _EP_CODE_RE.exec(raw);
      const ep = m ? parseInt(m[1], 10) : episodeNumberAny(raw);
      const num = m && m[2] ? parseInt(m[2], 10) : 0;
      if (!Number.isSafeInteger(ep) || ep <= 0) return;
      (grouped[ep] = grouped[ep] || new Set()).add(num);
    });
    return grouped;
  }

  async function fetchEpisodeOccurrences(ep) {
    if (_episodeOccurrencesCache[ep]) return _episodeOccurrencesCache[ep];
    try {
      const r = await fetch(`/api/storyboard/episode-scene-occurrences/${ep}`);
      const d = await r.json();
      _episodeOccurrencesCache[ep] = d.occurrences || [];
    } catch {
      _episodeOccurrencesCache[ep] = [];
    }
    return _episodeOccurrencesCache[ep];
  }

  function usedEpisodesInRows(container) {
    return [...container.querySelectorAll('.ep-occ-select')].map(sel => parseInt(sel.value, 10));
  }

  async function renderEpOccRowScenes(row, ep, checkedNums) {
    const box = row.querySelector('.ep-occ-scenes');
    if (row.dataset.mode === 'episode') {
      // 新增的集数行默认勾选（点集数就是为了绑定）；还原旧数据时按原勾选状态显示。
      const checked = checkedNums == null ? true : checkedNums.size > 0;
      box.innerHTML = `<label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer"><input type="checkbox" class="ep-occ-num" value="0" ${checked ? 'checked' : ''}>本集使用这个形态</label>`;
      return;
    }
    box.innerHTML = '<span class="hint" style="font-size:12px">加载中…</span>';
    const occurrences = await fetchEpisodeOccurrences(ep);
    if (!occurrences.length) {
      box.innerHTML = checkedNums?.size
        ? [...checkedNums].map(num => `<label style="display:flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" class="ep-occ-num" value="${num}" checked>${num ? `第${num}场` : '本集'}（原记录，分镜未加载）</label>`).join('')
        : '<span class="hint" style="font-size:12px">这一集还没有分镜数据</span>';
      if (row.parentElement === assetEditEpisodeRows) syncAssetEditEpisodeChips();
      return;
    }
    const knownNums = new Set(occurrences.map(o => Number(o.num)));
    const preserved = [...(checkedNums || [])].filter(num => !knownNums.has(num));
    box.innerHTML = preserved.map(num => `<label style="display:flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" class="ep-occ-num" value="${num}" checked>${num ? `第${num}场` : '本集'}（原记录）</label>`).join('') + occurrences.map(o => `
      <label style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:12px;cursor:pointer">
        <input type="checkbox" class="ep-occ-num" value="${o.num}" ${checkedNums && checkedNums.has(o.num) ? 'checked' : ''}>
        第${o.num}场 · ${escHtml(o.scene_name || '（无场景名）')}
      </label>
    `).join('');
    if (row.parentElement === assetEditEpisodeRows) syncAssetEditEpisodeChips();
  }

  function addEpisodeRow(container, prefillEp, checkedNums) {
    const editingImport = container === importEpisodeRows;
    const scope = editingImport && assetTablePreviewEpisodes.length ? assetTablePreviewEpisodes : null;
    const availableEpisodes = scope || episodeNums;
    if (scope && prefillEp != null && !scope.includes(prefillEp)) return;
    const row = document.createElement('div');
    row.className = 'ep-occ-row';
    const itemType = editingImport
      ? importWorkingList.find(x => x._localId === importEpisodePickerModal.dataset.localid)?.type
      : document.getElementById('assetEditType').value;
    row.dataset.mode = itemType === '场景' ? 'scene' : 'episode';
    row.style.cssText = 'border:1px solid var(--line);border-radius:8px;padding:8px 10px;background:rgba(255,255,255,.03)';
    const usedEps = usedEpisodesInRows(container);
    const ep = prefillEp != null ? prefillEp : (availableEpisodes.find(e => !usedEps.includes(e)) ?? availableEpisodes[0]);
    const choices = [...new Set([...availableEpisodes, ...(prefillEp != null ? [prefillEp] : [])])].sort((a, b) => a - b);
    row.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <select class="ep-occ-select" style="flex:1;padding:5px 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:12px">
          ${choices.map(e => `<option value="${e}" ${e === ep ? 'selected' : ''}>第${e}集</option>`).join('')}
        </select>
        <button class="ep-occ-remove-btn ghost-btn" style="padding:3px 10px;font-size:12px">移除</button>
      </div>
      <div class="ep-occ-scenes" style="display:flex;flex-direction:column;max-height:140px;overflow-y:auto"></div>
    `;
    row.querySelector('.ep-occ-remove-btn').onclick = () => {
      row.remove();
      if (container === assetEditEpisodeRows) syncAssetEditEpisodeChips();
    };
    row.querySelector('.ep-occ-select').addEventListener('change', e => {
      renderEpOccRowScenes(row, parseInt(e.target.value, 10), null);
      if (container === assetEditEpisodeRows) syncAssetEditEpisodeChips();
    });
    container.appendChild(row);
    if (ep != null) renderEpOccRowScenes(row, ep, checkedNums);
    if (container === assetEditEpisodeRows) syncAssetEditEpisodeChips();
    return row;
  }

  // 编辑弹窗顶部的集数快捷勾选：点一下＝绑定/解绑该集，避免集数多时反复下拉。
  function syncAssetEditEpisodeChips() {
    const box = document.getElementById('assetEditEpisodeChips');
    if (!box) return;
    const rows = [...assetEditEpisodeRows.querySelectorAll('.ep-occ-row')];
    // 只有真正勾选了某一集（含场景级勾选）才算已绑定，避免显示与实际保存不一致。
    const used = new Set(rows
      .filter(row => row.querySelector('.ep-occ-num:checked'))
      .map(row => String(row.querySelector('.ep-occ-select')?.value)));
    // 默认只展示“已涉及”的集数，未涉及的集数收起隐藏，避免一次铺满 40 集。
    const involved = [...used].map(Number).filter(n => Number.isFinite(n)).sort((a, b) => a - b);
    const chipsToShow = assetEditShowAllEpisodes ? episodeNums : involved;
    box.innerHTML = chipsToShow.length
      ? chipsToShow.map(ep => {
          const on = used.has(String(ep));
          return `<button type="button" class="ep-chip" data-ep="${ep}" style="padding:4px 11px;border-radius:99px;font-size:12px;cursor:pointer;border:1px solid ${on ? '#60a5fa' : 'var(--line)'};background:${on ? 'rgba(96,165,250,.15)' : 'transparent'};color:${on ? '#60a5fa' : 'var(--muted)'}">第${ep}集</button>`;
        }).join('')
      : '<span class="hint" style="font-size:12px">还没有绑定任何集数；可点下方“+ 添加集数”或“显示全部集数”</span>';
    const toggle = document.getElementById('assetEditToggleEpisodesBtn');
    if (toggle) {
      const hasHidden = episodeNums.length > involved.length;
      toggle.style.display = hasHidden ? '' : 'none';
      toggle.textContent = assetEditShowAllEpisodes ? '收起未涉及集数' : `显示全部集数（${episodeNums.length}）`;
      toggle.onclick = () => { assetEditShowAllEpisodes = !assetEditShowAllEpisodes; syncAssetEditEpisodeChips(); };
    }
    box.querySelectorAll('.ep-chip').forEach(btn => {
      btn.onclick = () => {
        const ep = Number(btn.dataset.ep);
        const row = rows.find(r => Number(r.querySelector('.ep-occ-select')?.value) === ep);
        if (!row) {
          addEpisodeRow(assetEditEpisodeRows, ep);
        } else if (row.querySelector('.ep-occ-num:checked')) {
          row.remove();
        } else {
          row.querySelectorAll('.ep-occ-num').forEach(cb => { cb.checked = true; });
        }
        syncAssetEditEpisodeChips();
      };
    });
  }

  document.getElementById('assetEditAddEpisodeBtn').onclick = async () => {
    await loadProjectEpisodes(true);
    if (!episodeNums.length) { showToast('请先在剧本页保存剧本或导入分镜（需包含“第N集”）'); return; }
    addEpisodeRow(assetEditEpisodeRows);
    syncAssetEditEpisodeChips();
  };

  // 勾选/取消场景级复选框时同步顶部集数按钮的已绑定状态。
  assetEditEpisodeRows.addEventListener('change', e => {
    if (e.target.classList.contains('ep-occ-num')) syncAssetEditEpisodeChips();
  });

  // 保存时把所有行的勾选汇总成 ["E02_S01","E05_S03",...] 格式
  function collectEpisodesFromRows(container) {
    const codes = [];
    container.querySelectorAll('.ep-occ-row').forEach(row => {
      const ep = parseInt(row.querySelector('.ep-occ-select').value, 10);
      row.querySelectorAll('.ep-occ-num:checked').forEach(cb => {
        codes.push(row.dataset.mode === 'episode' || cb.value === '0'
          ? `E${String(ep).padStart(2, '0')}`
          : `E${String(ep).padStart(2, '0')}_S${String(cb.value).padStart(2, '0')}`);
      });
    });
    return [...new Set(codes)];
  }

  async function openAssetEdit(id) {
    await loadProjectEpisodes(true);
    assetEditShowAllEpisodes = false;
    const item = id ? assets.find(a => a.id === id) : null;
    assetEditModal.dataset.id = id || '';
    document.getElementById('assetEditTitle').textContent = item ? `编辑资产：${item.name}` : '新建资产';
    document.getElementById('assetEditType').value = item?.type || '人物';
    document.getElementById('assetEditName').value = item?.name || '';
    document.getElementById('assetEditAliases').value = item?.aliases || '';
    document.getElementById('assetEditGender').value = item?.gender || '';
    document.getElementById('assetEditAge').value = item?.age || '';
    document.getElementById('assetEditPersonFields').style.display = (item?.type || '人物') === '人物' ? 'grid' : 'none';
    document.getElementById('assetEditDescription').value = item?.type === '人物站位'
      ? cleanStationBody(stripRefPrefix(item.description || item.image_prompt || ''), item.ref_characters || [])
      : item?.description || '';

    assetEditEpisodeRows.innerHTML = '';
    assetEditEpisodesSec.style.display = (item?.type || '人物') === '人物站位' ? 'none' : '';
    const grouped = groupEpisodesField(item?.episodes);
    Object.keys(grouped).map(Number).sort((a, b) => a - b).forEach(ep => addEpisodeRow(assetEditEpisodeRows, ep, grouped[ep]));
    syncAssetEditEpisodeChips();

    assetEditModal.style.display = 'flex';
    setTimeout(() => document.getElementById('assetEditName').focus(), 50);
  }

  document.getElementById('assetEditType').addEventListener('change', e => {
    assetEditEpisodesSec.style.display = e.target.value === '人物站位' ? 'none' : '';
    document.getElementById('assetEditPersonFields').style.display = e.target.value === '人物' ? 'grid' : 'none';
    const current = collectEpisodesFromRows(assetEditEpisodeRows);
    assetEditEpisodeRows.innerHTML = '';
    const grouped = groupEpisodesField(current);
    Object.keys(grouped).map(Number).sort((a, b) => a - b).forEach(ep => addEpisodeRow(assetEditEpisodeRows, ep, grouped[ep]));
    syncAssetEditEpisodeChips();
  });

  function closeAssetEdit() {
    assetEditModal.style.display = 'none';
  }

  // ── 资产库（跨项目共享，按类型(人物/场景/道具)+分类组织，不记名）─────────
  const assetLibraryModal = document.getElementById('assetLibraryModal');
  const alGrid = document.getElementById('alGrid');
  let assetLibraryItems = [];  // 已加载分组的库条目缓存（按分组累积，不是全量）
  let alActiveGroup = '人物';
  let alActiveCategory = '';   // '' = 全部分类

  function alCategoryList(group) {
    const set = new Set();
    assetLibraryItems.forEach(it => { if (it.group === group) set.add(it.category || '未分类'); });
    return Array.from(set).sort();
  }

  function renderAlCategoryChips() {
    const chipsEl = document.getElementById('alCategoryChips');
    const cats = alCategoryList(alActiveGroup);
    const chips = ['', ...cats];
    chipsEl.innerHTML = chips.map(cat => {
      const label = cat || '全部';
      const active = cat === alActiveCategory;
      return `<button class="ghost-btn al-cat-chip" data-cat="${escHtml(cat)}"
        style="padding:4px 12px;font-size:12px;${active ? 'border-color:#f472b6;color:#f472b6;background:rgba(244,114,182,.12)' : ''}">${escHtml(label)}</button>`;
    }).join('');
    chipsEl.querySelectorAll('.al-cat-chip').forEach(btn => {
      btn.onclick = () => { alActiveCategory = btn.dataset.cat; renderAlCategoryChips(); renderAssetLibrary(); };
    });
    document.getElementById('alCategoryList').innerHTML = cats.map(c => `<option value="${escHtml(c)}">`).join('');
  }

  function renderAssetLibrary() {
    const list = assetLibraryItems.filter(it =>
      it.group === alActiveGroup && (!alActiveCategory || (it.category || '未分类') === alActiveCategory));
    if (!list.length) {
      alGrid.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:20px 0">这个分类还是空的，上传图片或者从已有资产存进来</div>';
      return;
    }
    alGrid.innerHTML = list.map(c => `
      <div style="display:flex;flex-direction:column;gap:6px;border:1px solid var(--line);border-radius:10px;padding:8px;background:rgba(255,255,255,.03)">
        <img src="${escHtml(thumbUrl(c.url, 200))}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px" loading="lazy" decoding="async">
        <div style="font-size:12px;font-weight:700;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(c.name)}">${escHtml(c.name)}</div>
        <div class="hint" style="font-size:10px;text-align:center">${escHtml(c.category || '未分类')}</div>
        <button class="ghost-btn al-del-btn" data-id="${escHtml(c.id)}" style="padding:4px 0;font-size:11px;border-color:#f87171;color:#f87171">删除</button>
      </div>
    `).join('');
    alGrid.querySelectorAll('.al-del-btn').forEach(btn => btn.onclick = () => deleteFromAssetLibrary(btn.dataset.id));
  }

  async function loadAssetLibrary() {
    alGrid.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:20px 0">加载中…</div>';
    try {
      const r = await fetch(`/api/asset-library?group=${encodeURIComponent(alActiveGroup)}`);
      const list = await r.json();
      assetLibraryItems = assetLibraryItems.filter(it => it.group !== alActiveGroup).concat(list);
      renderAlCategoryChips();
      renderAssetLibrary();
    } catch {
      alGrid.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:20px 0">加载失败</div>';
    }
  }

  document.getElementById('assetLibraryBtn').onclick = () => {
    assetLibraryModal.style.display = 'flex';
    loadAssetLibrary();
  };
  document.getElementById('assetLibraryClose').onclick = () => {
    assetLibraryModal.style.display = 'none';
  };
  document.querySelectorAll('.al-group-tab').forEach(btn => {
    if (btn.dataset.group === alActiveGroup) { btn.style.borderColor = '#f472b6'; btn.style.color = '#f472b6'; }
    btn.onclick = () => {
      alActiveGroup = btn.dataset.group;
      alActiveCategory = '';
      document.querySelectorAll('.al-group-tab').forEach(b => {
        b.style.borderColor = b === btn ? '#f472b6' : '';
        b.style.color = b === btn ? '#f472b6' : '';
      });
      loadAssetLibrary();
    };
  });

  document.getElementById('alUploadBtn').onclick = async () => {
    const category = document.getElementById('alUploadCategory').value.trim();
    const fileInput = document.getElementById('alUploadFile');
    const file = fileInput.files[0];
    if (!file) { showToast('请选择图片'); return; }
    const fd = new FormData();
    fd.append('group', alActiveGroup);
    fd.append('category', category);
    fd.append('file', file);
    const btn = document.getElementById('alUploadBtn');
    btn.disabled = true; btn.textContent = '上传中…';
    try {
      const r = await fetch('/api/asset-library/upload', { method: 'POST', body: fd });
      const d = await r.json();
      if (!d.ok) { showToast('上传失败：' + (d.error || '')); return; }
      assetLibraryItems.push(d.item);
      renderAlCategoryChips();
      renderAssetLibrary();
      fileInput.value = '';
      showToast(`已加入资产库：${d.item.name}`);
    } catch (e) {
      showToast('上传失败：' + e.message);
    } finally {
      btn.disabled = false; btn.textContent = '上传图片建库';
    }
  };

  async function deleteFromAssetLibrary(libId) {
    if (!confirm('确认从资产库删除这张图？已经挂载到项目里的引用不受影响，只是库里没有了。')) return;
    const r = await fetch(`/api/asset-library/${encodeURIComponent(libId)}`, { method: 'DELETE' });
    const d = await r.json();
    if (!d.ok) { showToast('删除失败：' + (d.error || '')); return; }
    assetLibraryItems = assetLibraryItems.filter(c => c.id !== libId);
    renderAlCategoryChips();
    renderAssetLibrary();
    showToast('已从资产库删除');
  }

  // ── 存入资产库：把项目里已有资产的图复制一份存进库，需先选分类 ─────────
  let libCategoryPendingEid = null;

  async function openLibCategoryModal(eid) {
    const item = assets.find(a => a.id === eid);
    if (!item) return;
    libCategoryPendingEid = eid;
    document.getElementById('libCategoryInput').value = '';
    document.getElementById('libCategoryDatalist').innerHTML = '';
    document.getElementById('libCategoryModal').style.display = 'flex';
    try {
      const r = await fetch(`/api/asset-library/categories?group=${encodeURIComponent(item.type)}`);
      const cats = await r.json();
      document.getElementById('libCategoryDatalist').innerHTML = cats.map(c => `<option value="${escHtml(c.category)}">`).join('');
    } catch { /* 分类列表加载失败不影响手动输入新分类 */ }
  }
  document.getElementById('libCategoryCancelBtn').onclick = () => {
    document.getElementById('libCategoryModal').style.display = 'none';
  };
  document.getElementById('libCategoryConfirmBtn').onclick = async () => {
    const eid = libCategoryPendingEid;
    if (!eid) return;
    const category = document.getElementById('libCategoryInput').value.trim();
    const button = document.getElementById('libCategoryConfirmBtn');
    if (button.disabled) return;
    button.disabled = true;
    try {
    const r = await fetch('/api/asset-library/add-from-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extracted_asset_id: eid, category }),
    });
    const d = await r.json();
    if (!r.ok || !d.ok || !d.item?.id) throw new Error(d.error || d.detail || '服务器未确认保存成功');
    document.getElementById('libCategoryModal').style.display = 'none';
    assetLibraryItems = assetLibraryItems.filter(item => item.id !== d.item.id).concat(d.item);
    showToast(`已把「${d.item.name}」存入账号素材库`);
    } catch (error) {
      showToast('存入账号素材库失败：' + error.message, 3500);
    } finally {
      button.disabled = false;
    }
  };

  function saveAssetToCharacterLibrary(eid) {
    openLibCategoryModal(eid);
  }

  // ── 从资产库使用：直接把选中的一张图设为资产的最终图（不是参考图，不会再生成）──
  let libUseTargetId = null;
  let libUseItems = [];
  let libUseCategory = '';

  async function openLibUsePicker(eid) {
    const item = assets.find(a => a.id === eid);
    if (!item) return;
    libUseTargetId = eid;
    libUseCategory = '';
    document.getElementById('libUseModal').style.display = 'flex';
    document.getElementById('libUseGrid').innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:20px 0">加载中…</div>';
    try {
      const r = await fetch(`/api/asset-library?group=${encodeURIComponent(item.type)}`);
      libUseItems = await r.json();
    } catch {
      libUseItems = [];
    }
    renderLibUseCategoryChips();
    renderLibUseGrid();
  }

  function renderLibUseCategoryChips() {
    const chipsEl = document.getElementById('libUseCategoryChips');
    const cats = Array.from(new Set(libUseItems.map(it => it.category || '未分类'))).sort();
    const chips = ['', ...cats];
    chipsEl.innerHTML = chips.map(cat => {
      const label = cat || '全部';
      const active = cat === libUseCategory;
      return `<button class="ghost-btn lu-cat-chip" data-cat="${escHtml(cat)}"
        style="padding:4px 12px;font-size:12px;${active ? 'border-color:#f472b6;color:#f472b6;background:rgba(244,114,182,.12)' : ''}">${escHtml(label)}</button>`;
    }).join('');
    chipsEl.querySelectorAll('.lu-cat-chip').forEach(btn => {
      btn.onclick = () => { libUseCategory = btn.dataset.cat; renderLibUseCategoryChips(); renderLibUseGrid(); };
    });
  }

  function renderLibUseGrid() {
    const grid = document.getElementById('libUseGrid');
    const list = libUseItems.filter(it => !libUseCategory || (it.category || '未分类') === libUseCategory);
    if (!list.length) {
      grid.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:26px">这个分类下资产库还没有图片</div>';
      return;
    }
    grid.innerHTML = list.map(a => `
      <button class="lu-card" data-id="${escHtml(a.id)}"
        style="text-align:left;border:1px solid var(--line);border-radius:10px;padding:7px;background:rgba(255,255,255,.025);color:var(--text);cursor:pointer;min-width:0">
        <img src="${escHtml(thumbUrl(a.url, 180))}" loading="lazy" decoding="async" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:7px;border:1px solid rgba(255,255,255,.08);display:block">
        <div title="${escHtml(a.name)}" style="font-size:11px;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(a.name)}</div>
        <div style="font-size:10px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(a.category || '未分类')}</div>
      </button>`).join('');
    grid.querySelectorAll('.lu-card').forEach(btn => {
      btn.onclick = () => useLibraryImage(btn.dataset.id);
    });
  }

  async function useLibraryImage(libId) {
    if (!libUseTargetId) return;
    const eid = libUseTargetId;
    const item = assets.find(a => a.id === eid);
    if (item) { item.status = 'generating'; updateCardStatus(eid); }
    document.getElementById('libUseModal').style.display = 'none';
    try {
      const r = await fetch('/api/asset-library/use', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ extracted_asset_id: eid, lib_id: libId }),
      });
      const d = await r.json();
      if (!d.ok) {
        if (item) { item.status = 'failed'; updateCardStatus(eid); }
        showToast('使用失败：' + (d.error || ''), 2500);
        return;
      }
      if (item) {
        item.status    = 'done';
        item.image_url = d.image_url;
        item.asset_id  = d.asset_id;
        item.reviewed  = false;
        updateCardStatus(eid);
      }
      showToast('已从资产库套用图片');
    } catch (e) {
      if (item) { item.status = 'failed'; updateCardStatus(eid); }
      showToast('请求失败：' + e.message, 2500);
    }
  }

  document.getElementById('libUseCloseBtn').onclick = () => document.getElementById('libUseModal').style.display = 'none';

  // ── 导入资产表 JSON（可编辑预览：改字段/删条目/加条目/拉回，确认才写入资产库）──
  let importWorkingList = [];   // 当前批次，本地状态，未确认前不落库
  let importSourceAssetIds = []; // Remember removals from this task without deleting existing project assets.
  let _importLocalIdSeq = 0;
  let importPullbackSources = [];
  let importSkippedRows = [];
  const importIgnoredExistingIds = new Set();
  const importPreviewModal = document.getElementById('importPreviewModal');

  // This comparison is only a preview hint. The server owns identity and media matching.
  function _importFindLive(type, name) {
    const n = (name || '').trim();
    const matches = assets.filter(a => a.type === type && (a.name || '').trim() === n);
    return matches.length === 1 ? matches[0] : null;
  }

  // 只在条目刚进入预览时算一次、缓存进 _diffHtml，之后用户在弹窗里怎么改都不会
  // 重新计算——这里要展示的是"AI 这次生成的和库里现有的比，改了哪里"，不是用户
  // 正在输入的中间态。
  function _importDiffHtml(item) {
    const live = _importFindLive(item.type, item.name);
    if (!live) return '';
    const lines = [];
    const liveDesc = (live.description || '').trim();
    const curDesc  = (item.description || '').trim();
    if (liveDesc && liveDesc !== curDesc) {
      const shown = liveDesc.length > 90 ? liveDesc.slice(0, 90) + '…' : liveDesc;
      lines.push(`<div style="font-size:11px"><span style="color:#fbbf24">描述有改动</span> · <span style="color:#94a3b8">库里原为：${escHtml(shown)}</span></div>`);
    }
    const liveEp = Array.isArray(live.episodes) ? live.episodes.join('、') : '';
    const curEp  = Array.isArray(item.episodes) ? item.episodes.join('、') : '';
    if (liveEp && liveEp !== curEp) {
      lines.push(`<div style="font-size:11px"><span style="color:#fbbf24">集数有改动</span> · <span style="color:#94a3b8">库里原为：${escHtml(liveEp)}</span></div>`);
    }
    return lines.join('');
  }

  function renderImportRow(item) {
    const isVariant = item.variant_type === '变体' || !!item.parent_code;
    const tag = isVariant ? '变体' : '原版';
    const tagColor = isVariant ? '#fb923c' : '#34d399';
    const epStr = Array.isArray(item.episodes) ? item.episodes.join('、') : '';
    const typeOptions = ['人物', '场景', '道具', '人物站位'].map(t =>
      `<option value="${t}" ${item.type === t ? 'selected' : ''}>${t}</option>`).join('');
    const liveImage = importRowImage(item);
    return `
      <div data-import-row="${item._localId}" style="display:flex;gap:8px;align-items:flex-start;padding:8px 4px;border-bottom:1px solid var(--line)">
        <span style="flex:0 0 34px;font-size:11px;color:${tagColor};padding-top:7px">${tag}</span>
        <select class="import-field-input" data-field="type" data-localid="${item._localId}"
          style="flex:0 0 76px;padding:4px 4px;font-size:11px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--text)">${typeOptions}</select>
        ${liveImage ? `<button type="button" class="ghost-btn" data-import-preview-image="${item._localId}" style="padding:3px;flex:0 0 58px" aria-label="查看${escHtml(item.name || '资产')}的已有图片"><img src="${escHtml(thumbUrl(liveImage.url, 120))}" alt="" loading="lazy" style="width:50px;height:50px;object-fit:contain;display:block"><span style="font-size:11px">查看图片</span></button>` : ''}
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px">
          <input class="import-field-input" data-field="name" data-localid="${item._localId}" value="${escHtml(item.name || '')}"
            placeholder="资产名称"
            style="font-weight:600;font-size:13px;padding:4px 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--text)">
          <textarea class="import-field-input" data-field="description" data-localid="${item._localId}" rows="2"
            placeholder="描述"
            style="font-size:12px;padding:4px 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--text);resize:vertical">${escHtml(item.description || '')}</textarea>
          ${item._diffHtml || ''}
          ${item._reviewReason ? `<div role="status" style="font-size:12px;color:#fbbf24">待核对：${escHtml(item._reviewReason)}</div>` : ''}
          <div style="display:flex;align-items:center;gap:8px">
            <span class="hint" style="font-size:11px">出现集数：${epStr ? escHtml(epStr) : '未选择'}</span>
            <button class="ghost-btn import-row-editep" data-localid="${item._localId}"
              style="padding:2px 8px;font-size:11px;flex:0 0 auto">编辑集数</button>
          </div>
        </div>
        <button class="ghost-btn import-row-delete" data-localid="${item._localId}"
          style="padding:3px 8px;font-size:11px;flex:0 0 auto">本次不用</button>
      </div>`;
  }

  function renderImportPreview() {
    const byType = {};
    importWorkingList.forEach(a => { if (a && a.type) (byType[a.type] = byType[a.type] || []).push(a); });
    const order = ['人物', '场景'].filter(t => byType[t]);
    Object.keys(byType).forEach(t => { if (!order.includes(t)) order.push(t); });

    let html = '';
    order.forEach(type => {
      const items = byType[type];
      const byCode  = {};
      items.forEach(a => { if (a.code) byCode[a.code] = a; });
      const children = {};   // parent_code → [item, ...]
      const roots     = [];
      items.forEach(a => {
        if (a.parent_code && byCode[a.parent_code]) {
          (children[a.parent_code] = children[a.parent_code] || []).push(a);
        } else {
          roots.push(a);
        }
      });
      html += `<div style="margin-bottom:10px"><div style="font-weight:700;font-size:13px;margin:10px 0 4px;color:var(--muted)">${escHtml(type)}（${items.length}）</div>`;
      roots.forEach(root => {
        html += renderImportRow(root);
        (children[root.code] || []).forEach(child => { html += renderImportRow(child); });
      });
      html += `</div>`;
    });
    document.getElementById('importPreviewBody').innerHTML = html || '<div class="hint" style="padding:20px 0;text-align:center">未解析到有效资产，点右上角"+ 新增条目"手动添加</div>';
    document.getElementById('importPreviewCount').textContent = `共 ${importWorkingList.length} 条`;
    renderImportDeleted();
  }

  // Existing assets absent from this batch remain unchanged after merging.
  function importRowImage(item) {
    const live = assets.find(row => row.id === item.id) || _importFindLive(item.type, item.name);
    const url = item.image_url || item.remote_image_url || live?.image_url || live?.remote_image_url;
    return url ? { url, name: item.name || live?.name || '资产图片' } : null;
  }

  function selectedPreviewAppearances(value) {
    const episodes = Array.isArray(value) ? value : [];
    if (!assetTablePreviewEpisodes.length) return episodes;
    return episodes.filter(code => {
      const match = /^(?:E(?:P(?:ISODE)?)?\.?\s*|第\s*)?([0-9]{1,3})(?:_S[0-9]+|\s*[集章话回])?$/i
        .exec(String(code || '').trim());
      return match && assetTablePreviewEpisodes.includes(Number(match[1]));
    });
  }

  function renderImportDeleted() {
    const batchIds = new Set(importWorkingList.map(a => String(a.id || '')));
    const deleted = assets.filter(a => a.type !== '人物站位' && !batchIds.has(String(a.id || ''))
      && (!assetTablePreviewEpisodes.length || selectedPreviewAppearances(a.episodes).length));
    importPullbackSources = deleted;
    const wrap = document.getElementById('importPreviewDeletedWrap');
    const body = document.getElementById('importPreviewDeletedBody');
    if (!deleted.length && !importSkippedRows.length) { wrap.style.display = 'none'; body.innerHTML = ''; return; }
    wrap.style.display = 'block';
    body.innerHTML = importPullbackSources.map((a, index) => {
      const image = importRowImage(a), ignored = importIgnoredExistingIds.has(String(a.id));
      return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid var(--line)">
        ${image ? `<button type="button" class="ghost-btn" data-existing-preview-image="${index}" style="padding:3px" aria-label="查看${escHtml(a.name)}的已有图片"><img src="${escHtml(thumbUrl(image.url, 120))}" alt="" loading="lazy" style="width:50px;height:50px;object-fit:contain;display:block"></button>` : '<span class="hint" style="width:56px;font-size:11px">暂无图片</span>'}
        <div style="flex:1;min-width:140px;overflow-wrap:anywhere"><div>${escHtml(a.name || '')}</div><span class="hint" style="font-size:11px">${escHtml(a.type)} · ${ignored ? '本次不用，原资产保留' : '原资产及图片保留'}</span></div>
        ${image ? `<button type="button" class="ghost-btn" data-existing-preview-image="${index}">查看图片</button>` : ''}
        <button type="button" class="ghost-btn" data-import-pullback="${index}">拉回本次</button>
        <button type="button" class="ghost-btn" data-import-ignore-existing="${index}">${ignored ? '恢复本次选择' : '本次不用'}</button>
      </div>`;
    }).join('') + importSkippedRows.map(item => `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)"><span style="flex:1;overflow-wrap:anywhere">${escHtml(item.name || '未命名条目')} <span class="hint">· 本次未选</span></span><button type="button" class="ghost-btn" data-import-restore="${item._localId}">恢复本次选择</button></div>`).join('');
  }

  document.getElementById('importPreviewDeletedBody').onclick = event => {
    const restore = event.target.closest('[data-import-restore]');
    if (restore) {
      const item = importSkippedRows.find(row => row._localId === restore.dataset.importRestore);
      if (item) {
        if (item.id && importWorkingList.some(row => row.id === item.id)) { showToast('本次已列入该资产，请先移除已有条目再恢复'); return; }
        importWorkingList.push(item); importSkippedRows = importSkippedRows.filter(row => row !== item); renderImportPreview();
      }
      return;
    }
    const preview = event.target.closest('[data-existing-preview-image]');
    if (preview) {
      const item = importPullbackSources[Number(preview.dataset.existingPreviewImage)], image = item && importRowImage(item);
      if (image) openImagePreview(image.url, item.name);
      return;
    }
    const pullback = event.target.closest('[data-import-pullback]');
    const ignore = event.target.closest('[data-import-ignore-existing]');
    const source = importPullbackSources[Number(pullback?.dataset.importPullback ?? ignore?.dataset.importIgnoreExisting)];
    if (!source) return;
    if (ignore) {
      const id = String(source.id);
      if (importIgnoredExistingIds.has(id)) importIgnoredExistingIds.delete(id); else importIgnoredExistingIds.add(id);
    } else if (pullback) {
      if (importWorkingList.some(row => row.id === source.id)) return;
      const copy = JSON.parse(JSON.stringify(source));
      delete copy._importSourceId; delete copy.source_asset_id; delete copy._import_source_asset_id;
      if (assetTablePreviewEpisodes.length) copy.episodes = selectedPreviewAppearances(copy.episodes);
      importWorkingList.push({ ...copy, _localId: 'imp' + (_importLocalIdSeq++), _pulledExisting: true, _diffHtml: '' });
      importIgnoredExistingIds.delete(String(source.id));
    }
    renderImportPreview();
  };


  const manageDialog=document.getElementById('bulkManageDialog');
  const manageSelected=new Set();let manageBusy=false;
  function renderManageAssets(){
    document.getElementById('manageRows').innerHTML=assets.filter(a=>['人物','场景','道具'].includes(a.type)).map(a=>`<label style="border:1px solid var(--line);padding:10px;border-radius:8px"><input type="checkbox" data-manage-id="${escHtml(a.id)}" ${manageSelected.has(a.id)?'checked':''} ${manageBusy?'disabled':''}> ${escHtml(a.type)}${a.image_url?`<img src="${escHtml(thumbUrl(a.image_url, 200))}" alt="" style="width:100%;height:110px;object-fit:contain" loading="lazy" decoding="async">`:''}<div>${escHtml(a.name)}</div></label>`).join('');
  }
  document.getElementById('bulkManageAssets').onclick=()=>{manageSelected.clear();document.getElementById('manageStatus').textContent='勾选要修改或删除的资产';renderManageAssets();manageDialog.showModal();};
  document.getElementById('manageRows').onchange=e=>{const id=e.target.dataset.manageId;if(id){if(e.target.checked)manageSelected.add(id);else manageSelected.delete(id);document.getElementById('manageStatus').textContent='已选择 '+manageSelected.size+' 项';}};
  document.getElementById('manageAll').onclick=()=>{if(manageBusy)return;assets.filter(a=>['人物','场景','道具'].includes(a.type)).forEach(a=>manageSelected.add(a.id));renderManageAssets();document.getElementById('manageStatus').textContent='已选择 '+manageSelected.size+' 项';};
  document.getElementById('manageNone').onclick=()=>{if(manageBusy)return;manageSelected.clear();renderManageAssets();document.getElementById('manageStatus').textContent='已选择 0 项';};
  document.getElementById('manageClose').onclick=()=>{if(!manageBusy)manageDialog.close();};
  manageDialog.addEventListener('cancel',e=>{if(manageBusy)e.preventDefault();});
  async function applyManageAssets(remove){
    if(manageBusy)return;
    const ids=[...manageSelected];const status=document.getElementById('manageStatus');
    if(!ids.length){status.textContent='请先选择资产';return;}
    const type=document.getElementById('manageType').value;
    if(!confirm(remove?`确认删除所选 ${ids.length} 项？关联图片和原版下的变体也可能一并删除，无法撤销。`:`将所选 ${ids.length} 项改为“${type}”？图片会保留。`))return;
    manageBusy=true;renderManageAssets();let done=0;const errors=[];
    try{
      for(const id of ids){
        try{
          const r=await fetch('/api/extracted-assets/'+encodeURIComponent(id),remove?{method:'DELETE'}:{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,edited_image_prompt:null})});
          const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||d.detail||'处理失败');
          done++;manageSelected.delete(id);
          const item=assets.find(a=>a.id===id);if(item&&!remove){item.type=type;item.edited_image_prompt=null;}
        }catch(e){errors.push((assets.find(a=>a.id===id)?.name||id)+'：'+e.message);}
        status.textContent=`已处理 ${done+errors.length}/${ids.length}`;
      }
      const r=await fetch('/api/extracted-assets',{cache:'no-store'});if(!r.ok)throw new Error('刷新资产失败，请刷新页面核对');
      const latest=await r.json();if(!Array.isArray(latest))throw new Error('刷新资产格式异常');assets=latest;
      renderGrid();status.textContent=`成功 ${done} 项，失败 ${errors.length} 项。`+errors.join('；');
    }catch(e){status.textContent=e.message;}finally{manageBusy=false;renderManageAssets();}
  }
  document.getElementById('manageApply').onclick=()=>applyManageAssets(false);
  document.getElementById('manageDelete').onclick=()=>applyManageAssets(true);

  const assetImportDialog = document.getElementById('assetImportDialog');
  document.getElementById('assetImportCancel').onclick = () => assetImportDialog.close();
  document.getElementById('assetImportFile').onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('文件不能超过10MB');
      document.getElementById('assetImportRaw').value = await file.text();
      document.getElementById('assetImportError').textContent = '';
    } catch (error) { document.getElementById('assetImportError').textContent = error.message; }
    event.target.value = '';
  };

  document.getElementById('manualAssetImportBtn').onclick = () => assetImportDialog.showModal();
  document.getElementById('assetImportSubmit').onclick = () => {
    try {
      const raw = document.getElementById('assetImportRaw').value.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed?.asset_table?.assets || parsed?.assets;
      if (!Array.isArray(list) || !list.length) throw new Error('请提供非空的资产列表');
      const normalized = list.map((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`第${index + 1}项必须是资产对象`);
        const type = item.type || item.asset_type;
        if (!['人物','场景','道具'].includes(type)) throw new Error(`第${index + 1}项 type 请填写人物、场景或道具`);
        const name = String(item.name || item.base_name || '').trim();
        if (!name) throw new Error(`第${index + 1}项缺少 name`);
        return {...item, type, name};
      });
      openImportPreview(normalized);
      assetImportDialog.close();
      document.getElementById('assetImportError').textContent = '';
    } catch (error) { document.getElementById('assetImportError').textContent = '无法导入：' + error.message; }
  };

  // File objects remain local; only the confirmed rows are uploaded.
  const assetImagesDialog = document.getElementById('assetImagesDialog');
  let imageImportRows = [], imageImportBusy = false;
  const imageImportStatus = document.getElementById('assetImagesStatus');
  function imageImportRender() {
    document.getElementById('assetImagesRows').innerHTML = imageImportRows.map((row,i) => `
      <div data-image-row="${i}" style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px;border:1px solid var(--line);border-radius:8px">
        <label><input type="checkbox" data-image-select="${i}" ${row.selected?'checked':''} ${imageImportBusy?'disabled':''}> 选择</label><img src="${escHtml(row.preview)}" alt="图片预览" style="width:80px;height:80px;object-fit:contain">
        <div style="flex:1;min-width:180px"><div style="overflow-wrap:anywhere">${escHtml(row.file.name)}</div>
        <label>对应资产 <select data-image-field="target" ${row.done || row.createdId || imageImportBusy ? 'disabled' : ''}>
          <option value="">新建资产</option>${assets.filter(a=>['人物','场景','道具'].includes(a.type)).map(a=>`<option value="${escHtml(a.id)}" ${row.target===a.id?'selected':''}>${escHtml(a.type+' · '+a.name+' · '+a.id.slice(-6))}</option>`).join('')}
        </select></label>
        ${!row.target ? `<label>名称 <input data-image-field="name" value="${escHtml(row.name)}" ${row.createdId || row.done || imageImportBusy ? 'disabled':''}></label><label>类型 <select data-image-field="type" ${row.createdId || row.done || imageImportBusy ? 'disabled':''}><option value="">请选择类型</option>${['人物','场景','道具'].map(t=>`<option ${row.type===t?'selected':''}>${t}</option>`).join('')}</select></label>` : ''}
        <div role="status">${escHtml(row.status || '待导入')}</div></div>
        <button type="button" class="ghost-btn" data-image-remove="${i}" ${imageImportBusy?'disabled':''}>移除</button>
      </div>`).join('');
  }
  document.getElementById('openAssetImagesImport').onclick = async () => {
    try {
      const r = await fetch('/api/extracted-assets', {cache:'no-store'});
      if (!r.ok) throw new Error('资产列表读取失败，请重试');
      const latest = await r.json(); if (!Array.isArray(latest)) throw new Error('资产列表格式无效');
      assets=latest; assetImportDialog.close(); imageImportRender(); assetImagesDialog.showModal();
    } catch(e) { document.getElementById('assetImportError').textContent=e.message; }
  };
  document.getElementById('assetImagesClose').onclick=()=>{if(!imageImportBusy)assetImagesDialog.close();};
  assetImagesDialog.addEventListener('cancel',e=>{if(imageImportBusy)e.preventDefault();});
  document.getElementById('assetImagesFiles').onchange=async e=>{
    const files=Array.from(e.target.files); e.target.value='';
    for(const file of files){
      if(!['image/png','image/jpeg','image/webp'].includes(file.type) || !file.size || file.size>30*1024*1024){imageImportStatus.textContent='已忽略 '+file.name+'：仅支持30MB以内的PNG、JPG、WEBP图片';continue;}
      const name=file.name.replace(/\.[^.]+$/,'');
      const matches=assets.filter(a=>['人物','场景','道具'].includes(a.type)&&a.name===name);
      const preview=URL.createObjectURL(file);
      try { await new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=()=>reject(new Error('文件不是有效图片'));img.src=preview;}); }
      catch(error){URL.revokeObjectURL(preview);imageImportStatus.textContent=file.name+'：'+error.message;continue;}
      imageImportRows.push({file,preview,name,type:matches[0]?.type||(['人物','场景','道具'].includes(filter)?filter:''),target:matches.length===1?matches[0].id:'',status:matches.length>1?'有多个同名资产，请手动选择对应资产':'待导入',ambiguous:matches.length>1});
    }
    imageImportRender();
  };
  document.getElementById('assetImagesRows').onchange=e=>{
    if(e.target.dataset.imageSelect!==undefined){imageImportRows[Number(e.target.dataset.imageSelect)].selected=e.target.checked;return;}
    const field=e.target.dataset.imageField;if(!field)return;
    const row=imageImportRows[Number(e.target.closest('[data-image-row]').dataset.imageRow)];
    row[field]=e.target.value;if(field==='target'){row.ambiguous=false;if(row.target)row.createUncertain=false;imageImportRender();}
  };
  document.getElementById('assetImagesRows').onclick=e=>{
    const b=e.target.closest('[data-image-remove]');if(!b||imageImportBusy)return;
    const [row]=imageImportRows.splice(Number(b.dataset.imageRemove),1);URL.revokeObjectURL(row.preview);imageImportRender();
  };
  document.getElementById('imageSelectAll').onclick=()=>{if(imageImportBusy)return;imageImportRows.forEach(r=>r.selected=true);imageImportRender();};
  document.getElementById('imageSelectNone').onclick=()=>{if(imageImportBusy)return;imageImportRows.forEach(r=>r.selected=false);imageImportRender();};
  document.getElementById('imageApplyType').onclick=()=>{
    if(imageImportBusy)return;let count=0;
    imageImportRows.forEach(r=>{if(r.selected&&!r.done&&!r.createdId&&!r.target){r.type=document.getElementById('imageBulkType').value;count++;}});
    imageImportRender();imageImportStatus.textContent='已修改 '+count+' 张新资产图片的类型；已关联或已导入资产请在资产页批量管理中修改。';
  };
  function removeImportRows(predicate){
    if(imageImportBusy)return;
    imageImportRows=imageImportRows.filter(r=>{if(!predicate(r))return true;URL.revokeObjectURL(r.preview);return false;});imageImportRender();
  }
  document.getElementById('imageRemoveSelected').onclick=()=>removeImportRows(r=>r.selected);
  document.getElementById('imageRemoveDone').onclick=()=>removeImportRows(r=>r.done);
  document.getElementById('assetImagesConfirm').onclick=async()=>{
    if(imageImportBusy)return;
    const pending=imageImportRows.filter(r=>!r.done);
    if(!pending.length){imageImportStatus.textContent='请选择需要导入的图片';return;}
    if(pending.some(r=>r.ambiguous || (!r.target&&(!r.name.trim()||!r.type)))){imageImportStatus.textContent='请填写资产名称、选择类型，并为重名图片选择对应资产';return;}
    if(pending.some(r=>r.createUncertain)){imageImportStatus.textContent='新建资产结果尚未确认，请关闭后重新打开导入窗口，选择已创建的资产再上传';return;}
    const targets=pending.map(r=>r.target||r.type+'\0'+r.name.trim());
    if(new Set(targets).size!==targets.length){imageImportStatus.textContent='多张图片指向同一资产，请每个资产保留一张图片';return;}
    if(pending.some(r=>assets.find(a=>a.id===r.target)?.image_url) && !confirm('部分资产已有图片，导入将替换这些资产当前使用的图片。是否继续？'))return;
    imageImportBusy=true;
    document.getElementById('assetImagesFiles').disabled=true;
    document.getElementById('assetImagesConfirm').disabled=true;
    document.getElementById('assetImagesClose').disabled=true;
    try {
      for(const row of pending){
        row.status='正在导入…';imageImportRender();
        try{
          let id=row.createdId||row.target;
          if(!id){
            row.createUncertain=true;
            const r=await fetch('/api/extracted-assets/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:row.type,name:row.name.trim(),description:'',episodes:[]})});
            const d=await r.json();
            if(!r.ok||!d.ok||!d.asset?.id)throw new Error(d.error||d.detail||'新建资产失败，请刷新核对');
            row.createdId=id=d.asset.id;row.createUncertain=false;assets.push(d.asset);
          }
          const fd=new FormData();fd.append('file',row.file);
          const r=await fetch('/api/upload-asset-image/'+encodeURIComponent(id),{method:'POST',body:fd});
          const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||d.detail||'图片上传失败');
          const item=assets.find(a=>a.id===id);
          if(item){Object.assign(item,{status:'done',image_url:d.image_url,asset_id:d.asset_id});
            assetsLibrary.push({id:d.asset_id,name:item.name,group:item.type,url:d.image_url});}
          row.done=true;row.status='已导入并关联资产';
        }catch(error){row.status='失败：'+error.message+(row.createdId?'；重试将上传到同一资产':'');}
        imageImportRender();
      }
      renderGrid();
      imageImportStatus.textContent=`已导入 ${imageImportRows.filter(r=>r.done).length} 张，失败 ${imageImportRows.filter(r=>!r.done).length} 张。成功图片不会重复上传，失败项可点击确认重试。`;
    }finally{
      imageImportBusy=false;['assetImagesFiles','assetImagesConfirm','assetImagesClose'].forEach(id=>document.getElementById(id).disabled=false);imageImportRender();
    }
  };


  function openImportPreview(list, sourceTaskId = '', coverageReview = null, stale = false, episodeScope = []) {
    importSkippedRows = [];
    importIgnoredExistingIds.clear();
    assetTablePreviewTaskId = sourceTaskId;
    assetTablePreviewEpisodes = assetEpisodeNumbers(episodeScope);
    const scope = document.getElementById('importPreviewEpisodeScope');
    scope.hidden = !assetTablePreviewEpisodes.length;
    scope.textContent = assetTablePreviewEpisodes.length
      ? `本次提取范围 · ${assetEpisodeScopeLabel(assetTablePreviewEpisodes)}`
      : '';
    showAssetTableCoverage(coverageReview, stale);
    importSourceAssetIds = sourceTaskId
      ? (Array.isArray(list) ? list : []).map(a => String(a._importSourceId || a.id || '')).filter(Boolean) : [];
    importWorkingList = (Array.isArray(list) ? list : []).map(a => {
      const item = { ...a, _localId: 'imp' + (_importLocalIdSeq++) };
      item.episodes = Array.isArray(item.episodes) ? item.episodes : [];
      item._diffHtml = _importDiffHtml(item);
      return item;
    });
    renderImportPreview();
    importPreviewModal.style.display = 'flex';
  }

  function closeImportPreview() {
    importPreviewModal.style.display = 'none';
  }

  // 事件委托：挂在容器上而不是每行单独绑定，renderImportPreview() 整体重绘 innerHTML
  // 也不会丢监听器；打字（input）只更新本地数组、不重绘，避免重绘导致光标/焦点丢失，
  // 只有增删行、改类型、拉回这些结构性变化才触发重绘。
  document.getElementById('importPreviewBody').addEventListener('input', e => {
    const el = e.target;
    if (!el.classList.contains('import-field-input') || el.dataset.field === 'type') return;
    const item = importWorkingList.find(x => x._localId === el.dataset.localid);
    if (!item) return;
    item[el.dataset.field] = el.value;
  });

  document.getElementById('importPreviewBody').addEventListener('change', e => {
    const el = e.target;
    if (!el.classList.contains('import-field-input') || el.dataset.field !== 'type') return;
    const item = importWorkingList.find(x => x._localId === el.dataset.localid);
    if (!item) return;
    item.type = el.value;
    renderImportPreview();
  });

  document.getElementById('importPreviewBody').addEventListener('click', e => {
    const preview = e.target.closest('[data-import-preview-image]');
    if (preview) {
      const item = importWorkingList.find(row => row._localId === preview.dataset.importPreviewImage), image = item && importRowImage(item);
      if (image) openImagePreview(image.url, item.name);
      return;
    }
    const delBtn = e.target.closest('.import-row-delete');
    if (delBtn) {
      const item = importWorkingList.find(x => x._localId === delBtn.dataset.localid);
      if (item?._pulledExisting) importIgnoredExistingIds.add(String(item.id));
      else if (item) importSkippedRows.push(item);
      importWorkingList = importWorkingList.filter(x => x._localId !== delBtn.dataset.localid);
      renderImportPreview();
      return;
    }
    const epBtn = e.target.closest('.import-row-editep');
    if (epBtn) {
      openImportEpisodePicker(epBtn.dataset.localid);
    }
  });

  // ── 导入预览单条资产的"出现集数"编辑：跟"新建资产"共用 addEpisodeRow /
  // collectEpisodesFromRows / groupEpisodesField，只是挂在自己的容器上，基于剧本实际
  // 场次结构选，不再是手写文本。──────────────────────────────────────────
  const importEpisodePickerModal = document.getElementById('importEpisodePickerModal');
  const importEpisodeRows        = document.getElementById('importEpisodeRows');

  function openImportEpisodePicker(localId) {
    const item = importWorkingList.find(x => x._localId === localId);
    if (!item) return;
    if (!assetTablePreviewEpisodes.length && !episodeNums.length) { showToast('暂无集数信息，请先生成分镜'); return; }
    importEpisodePickerModal.dataset.localid = localId;
    document.getElementById('importEpisodePickerName').textContent = item.name || '（未命名）';
    importEpisodeRows.innerHTML = '';
    const grouped = groupEpisodesField(item.episodes);
    Object.keys(grouped).map(Number).sort((a, b) => a - b).forEach(ep => addEpisodeRow(importEpisodeRows, ep, grouped[ep]));
    importEpisodePickerModal.style.display = 'flex';
  }

  function closeImportEpisodePicker() {
    importEpisodePickerModal.style.display = 'none';
    importEpisodePickerModal.dataset.localid = '';
  }

  document.getElementById('importEpisodeAddBtn').onclick = () => {
    if (!assetTablePreviewEpisodes.length && !episodeNums.length) { showToast('暂无集数信息，请先生成分镜'); return; }
    addEpisodeRow(importEpisodeRows);
  };
  document.getElementById('importEpisodePickerClose').onclick  = closeImportEpisodePicker;
  document.getElementById('importEpisodePickerCancel').onclick = closeImportEpisodePicker;
  document.getElementById('importEpisodePickerSave').onclick   = () => {
    const localId = importEpisodePickerModal.dataset.localid;
    const item = importWorkingList.find(x => x._localId === localId);
    if (item) item.episodes = collectEpisodesFromRows(importEpisodeRows);
    closeImportEpisodePicker();
    renderImportPreview();
  };

  document.getElementById('importPreviewAddBtn').onclick = () => {
    importWorkingList.push({
      _localId: 'imp' + (_importLocalIdSeq++),
      type: '人物', name: '', base_name: '', description: '', episodes: [],
      code: null, parent_code: null, variant_type: null, _diffHtml: '',
    });
    renderImportPreview();
  };

  document.getElementById('importPreviewClose').onclick     = closeImportPreview;
  document.getElementById('importPreviewCancelBtn').onclick = closeImportPreview;

  document.getElementById('importPreviewConfirmBtn').onclick = async () => {
    if (!importWorkingList.length && !assetTablePreviewTaskId) { showToast('没有可导入的资产'); return; }
    const emptyIdx = importWorkingList.findIndex(a => !(a.name || '').trim());
    if (emptyIdx !== -1) { showToast('有资产名称为空，请填写或删除该条目后再确认导入'); return; }
    const payloadAssets = importWorkingList.map(({ _localId, _diffHtml, _reviewReason, _importSourceId, _pulledExisting, ...rest }) => ({
      ...rest, ...(_importSourceId ? { source_asset_id: _importSourceId } : {}),
    }));
    const sourceTaskId = assetTablePreviewTaskId;
    const keptIds = new Set(importWorkingList.filter(a => !a._pulledExisting).map(a => String(a._importSourceId || a.id || '')));
    const excludedAssetIds = importSourceAssetIds.filter(id => !keptIds.has(id));
    const mode = 'merge';
    const confirmButton = document.getElementById('importPreviewConfirmBtn');
    if (confirmButton.disabled) return;
    confirmButton.disabled = true;
    try {
      const r = await fetch('/api/extracted-assets/import-table', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
          assets: payloadAssets, mode,
          ...(document.getElementById('importPreviewPartial').checked && assetTablePreviewCoverage?.review_token
            ? { allow_partial_coverage: true, coverage_review_token: assetTablePreviewCoverage.review_token } : {}),
          ...(sourceTaskId ? { source_task_id: sourceTaskId, excluded_asset_ids: excludedAssetIds } : {}),
          ...(!payloadAssets.length && sourceTaskId ? { review_only: true } : {}),
        }),
      });
      const d = await r.json();
      if (d.code === 'asset_coverage_required' && d.coverage_review) {
        showAssetTableCoverage(d.coverage_review);
        showToast('当前剧本仍有缺失资产，请查看清单。补齐预览，或勾选仅导入现有资产后再次确认。', 6000);
        return;
      }
      if (!d.ok) { showToast('导入失败：' + readableError(d.error), 3000); return; }
      const refreshed = await fetch('/api/extracted-assets');
      assets = await refreshed.json();
      const pendingReview = Array.isArray(d.import_review) ? d.import_review : [];
      if (pendingReview.length) {
        openImportPreview(pendingReview.map(row => ({
          ...row.asset, _reviewReason: row.reason, _importSourceId: row.source_asset_id || '',
        })), sourceTaskId, d.coverage_review, false, d.asset_episode_numbers ?? assetTablePreviewEpisodes);
      } else {
        closeImportPreview();
        if (sourceTaskId) {
          const saved = assetStoredJson(GEN_TASK_KEYS.generateAssetTable);
          if (saved?.gen_id === sourceTaskId) assetStorageRemove(GEN_TASK_KEYS.generateAssetTable);
          document.getElementById('generateAssetTableStatus').textContent = `${d.partial ? '已确认部分导入，当前剧本仍有缺失资产' : '已确认导入'}，当前共 ${d.total_count} 条资产`;
          assetTablePreviewTaskId = '';
        }
      }
      renderGrid();
      showToast(`已导入 ${d.count} 条资产（文字信息），当前共 ${d.total_count} 条。图片需再点各资产卡片的「生成」或用「批量生成待生成资产」生成。` +
        (d.partial ? '；仅完成部分导入，人物和集数缺口仍需补齐' : '') +
        (pendingReview.length ? `；${pendingReview.length} 项变化未覆盖，已有资产保留，请核对预览或在原卡编辑` : ''), 7000);
      if (Array.isArray(d.overlap_conflicts) && d.overlap_conflicts.length) {
        const lines = d.overlap_conflicts.map(c => `场次 ${c.code}：${c.names.join(' / ')}`);
        console.warn('资产表场次冲突，需要手动检查：\n' + lines.join('\n'));
        setTimeout(() => showToast(
          `⚠ 发现 ${d.overlap_conflicts.length} 处兄弟变体场次冲突，无法自动判断该保留哪个，已打印到控制台（F12 查看），建议回资产表核对`,
          6000), 800);
      }
    } catch (err) {
      showToast('导入失败：' + err.message, 3000);
    } finally {
      confirmButton.disabled = false;
    }
  };

  // ── 按集查看（程序按 episodes 字段反查，纯调试用）──────────────
  const episodeTableModal = document.getElementById('episodeTableModal');
  let episodeTableData = null;

  function renderEpisodeTableRow(a) {
    const isVariant = a.variant_type === 'derivative';
    const tag      = isVariant ? '变体' : (a.variant_type === 'primary' ? '原版' : '');
    const tagColor = isVariant ? '#fb923c' : '#34d399';
    const url = a.image_url || '';
    const thumb = url
      ? `<img src="${escHtml(thumbUrl(url, 120))}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--line);flex:0 0 auto" loading="lazy" onerror="this.style.display='none'">`
      : `<span style="flex:0 0 44px;height:44px;display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--muted);border:1px dashed var(--line);border-radius:6px">无图</span>`;
    return `
      <div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)">
        ${thumb}
        <span style="flex:0 0 34px;font-size:11px;color:${tagColor}">${tag}</span>
        <div style="flex:1;font-size:13px">${escHtml(a.name || '')}</div>
        <div class="hint" style="flex:0 0 auto;font-size:11px">${escHtml(a.code || '')}</div>
      </div>`;
  }

  function renderEpisodeTable(ep) {
    const t = (episodeTableData.tables || {})[String(ep)] || { characters: [], scenes: [], props: [] };
    let html = `<div style="font-weight:700;font-size:13px;margin:8px 0 4px;color:var(--muted)">人物（${t.characters.length}）</div>`;
    html += t.characters.map(renderEpisodeTableRow).join('') || '<div class="hint" style="padding:6px 0">无</div>';
    html += `<div style="font-weight:700;font-size:13px;margin:14px 0 4px;color:var(--muted)">场景（${t.scenes.length}）</div>`;
    html += t.scenes.map(renderEpisodeTableRow).join('') || '<div class="hint" style="padding:6px 0">无</div>';
    html += `<div style="font-weight:700;font-size:13px;margin:14px 0 4px;color:var(--muted)">道具（${(t.props || []).length}）</div>`;
    html += (t.props || []).map(renderEpisodeTableRow).join('') || '<div class="hint" style="padding:6px 0">无</div>';
    document.getElementById('episodeTableBody').innerHTML = html;
  }

  document.getElementById('episodeTableBtn').onclick = async () => {
    episodeTableModal.style.display = 'flex';
    switchEpTab('episode');
    document.getElementById('epAssetSearchInput').value = '';
    renderAssetSearchResults('');
    document.getElementById('episodeTableBody').innerHTML = '<div class="hint" style="padding:20px 0;text-align:center">加载中…</div>';
    try {
      const r = await fetch('/api/extracted-assets/episode-table');
      episodeTableData = await r.json();
    } catch (err) {
      document.getElementById('episodeTableBody').innerHTML = `<div class="hint" style="padding:20px 0;text-align:center">加载失败：${escHtml(err.message)}</div>`;
      return;
    }
    const eps = episodeTableData.episodes || [];
    const select = document.getElementById('episodeTableSelect');
    if (!eps.length) {
      select.innerHTML = '<option value="">（当前资产没有 episodes 信息，需先用「导入资产表」导入带 episodes 字段的资产）</option>';
      document.getElementById('episodeTableBody').innerHTML = '';
      return;
    }
    select.innerHTML = eps.map(ep => `<option value="${ep}">第 ${ep} 集</option>`).join('');
    select.value = eps[0];
    renderEpisodeTable(eps[0]);
  };
  document.getElementById('episodeTableSelect').onchange = (e) => renderEpisodeTable(e.target.value);
  document.getElementById('episodeTableClose').onclick   = () => episodeTableModal.style.display = 'none';

  // ── 按资产反查集数（给一个人物/场景/道具名字，反查它出现在哪几集哪几场）──
  // 直接读已经加载好的 extracted_assets（assets 数组）里每条资产自己的 episodes
  // 字段（"E01_S02" = 第1集第1场，按场景切换次数编号），纯前端计算，不用再请求。
  function decodeEpCode(code) {
    const m = /^E(\d+)_S(\d+)$/i.exec(String(code || '').trim());
    if (!m) return String(code || '');
    return `第${parseInt(m[1], 10)}集 · 第${parseInt(m[2], 10)}场`;
  }

  function epCodeSortKey(code) {
    const m = /^E(\d+)_S(\d+)$/i.exec(String(code || '').trim());
    return m ? parseInt(m[1], 10) * 10000 + parseInt(m[2], 10) : Infinity;
  }

  function renderAssetSearchResults(query) {
    const box = document.getElementById('epAssetSearchResults');
    const q = query.trim().toLowerCase();
    if (!q) {
      box.innerHTML = '<div class="hint" style="padding:20px 0;text-align:center">输入名称开始搜索</div>';
      return;
    }
    const matches = assets.filter(a => {
      if (!['人物', '场景', '道具'].includes(a.type)) return false;
      const text = [a.name, a.aliases].filter(Boolean).join(' ').toLowerCase();
      return text.includes(q);
    });
    if (!matches.length) {
      box.innerHTML = '<div class="hint" style="padding:20px 0;text-align:center">没有匹配的人物/场景/道具</div>';
      return;
    }
    const typeColor = { '人物': '#60a5fa', '场景': '#34d399', '道具': '#fbbf24' };
    box.innerHTML = matches.map(a => {
      const codes = [...(a.episodes || [])].sort((x, y) => epCodeSortKey(x) - epCodeSortKey(y));
      const chips = codes.length
        ? codes.map(c => `<span class="tag" style="font-size:11px;padding:2px 8px;margin:2px 4px 2px 0;display:inline-block">${escHtml(decodeEpCode(c))}</span>`).join('')
        : '<span class="hint" style="font-size:12px">没有 episodes 信息（未从资产表导入，或该资产是后来手动新建的）</span>';
      return `
        <div style="padding:8px 0;border-bottom:1px solid var(--line)">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
            <span style="font-size:11px;color:${typeColor[a.type] || 'var(--muted)'};flex:0 0 auto">${escHtml(a.type)}</span>
            <span style="font-weight:600;font-size:13px">${escHtml(a.name || '')}</span>
            <span class="hint" style="font-size:11px">共 ${codes.length} 场</span>
          </div>
          <div>${chips}</div>
        </div>`;
    }).join('');
  }

  document.getElementById('epAssetSearchInput').oninput = (e) => renderAssetSearchResults(e.target.value);

  function switchEpTab(tab) {
    const byEp    = document.getElementById('epTabByEpisode');
    const byAsset = document.getElementById('epTabByAsset');
    document.getElementById('epPanelByEpisode').style.display = tab === 'episode' ? 'flex' : 'none';
    document.getElementById('epPanelByAsset').style.display   = tab === 'asset'   ? 'flex' : 'none';
    byEp.style.borderColor    = tab === 'episode' ? '#60a5fa' : 'var(--line)';
    byEp.style.color          = tab === 'episode' ? '#60a5fa' : 'var(--text)';
    byAsset.style.borderColor = tab === 'asset'   ? '#60a5fa' : 'var(--line)';
    byAsset.style.color       = tab === 'asset'   ? '#60a5fa' : 'var(--text)';
  }
  document.getElementById('epTabByEpisode').onclick = () => switchEpTab('episode');
  document.getElementById('epTabByAsset').onclick   = () => {
    switchEpTab('asset');
    document.getElementById('epAssetSearchInput').focus();
  };

  document.getElementById('createAssetBtn').onclick = () => openAssetEdit('');
  document.getElementById('assetEditClose').onclick = closeAssetEdit;
  document.getElementById('assetEditCancel').onclick = closeAssetEdit;

  document.getElementById('assetEditSave').onclick = async () => {
    const saveButton = document.getElementById('assetEditSave');
    if (saveButton.disabled) return;
    const id = assetEditModal.dataset.id || '';
    const payload = {
      type: document.getElementById('assetEditType').value,
      name: document.getElementById('assetEditName').value.trim(),
      aliases: document.getElementById('assetEditAliases').value.trim(),
      description: document.getElementById('assetEditDescription').value,
    };
    if (payload.type === '人物') {
      payload.gender = document.getElementById('assetEditGender').value.trim() || '信息未知';
      payload.age = document.getElementById('assetEditAge').value.trim() || '信息未知';
    }
    if (payload.type === '人物站位') {
      payload.image_prompt = payload.description;
      payload.prompt_customized = true;
    } else { payload.episodes = collectEpisodesFromRows(assetEditEpisodeRows); payload.edited_image_prompt = null; }
    if (!payload.name) { showToast('请输入资产名称'); return; }
    const url = id ? `/api/extracted-assets/${encodeURIComponent(id)}` : '/api/extracted-assets/create';
    const method = id ? 'PATCH' : 'POST';
    saveButton.disabled = true;
    saveButton.textContent = '保存中…';
    try {
    const r = await fetch(url, {
      method,
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    });
    const d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.error || '保存失败');
    if (id) {
      const idx = assets.findIndex(a => a.id === id);
      if (idx >= 0) assets[idx] = {...assets[idx], ...payload};
    } else {
      assets.push(d.asset);
    }
    closeAssetEdit();
    renderGrid();
    showToast(id ? '资产已更新' : '资产已创建');
    } catch (error) {
      showToast('保存未确认，请保留编辑内容：' + error.message, 5000);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = '保存';
    }
  };

  // ── 图片大图预览 ───────────────────────────────────────────────
  function pngImageDownloadUrl(source, name) {
    let image;
    try { image = new URL(source, location.href); } catch { return ''; }
    const local = image.origin === location.origin ||
      (['mengman.online', 'www.mengman.online'].includes(location.hostname) &&
       ['mengman.online', 'www.mengman.online'].includes(image.hostname));
    if (!local || !['http:', 'https:'].includes(image.protocol) || !image.pathname.startsWith('/data/')) return '';
    image.searchParams.delete('preview');
    const basename = String(name || '图片').replace(/\.(?:png|jpe?g|webp|gif|avif|bmp|tiff?)$/i, '').trim() || '图片';
    return '/api/image/download?url=' + encodeURIComponent(image.pathname + image.search) +
      '&filename=' + encodeURIComponent(basename + '.png');
  }
  function assetDownloadBasename(row) {
    const type = row.type === '人物站位' ? '站位图' : (row.type || '资产');
    const name = String(row.name || '未命名').normalize('NFKC').trim().replace(/\.(png|jpe?g|webp|avif|gif|bmp|tiff?)$/i, '');
    const clean = (type + '_' + name).normalize('NFKC').replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').trim();
    const base = Array.from(clean).slice(0, 55).join('').replace(/[. ]+$/g, '') || '资产';
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base) ? '_' + base : base;
  }

  const assetDownloadButton = document.getElementById('downloadProjectAssetsBtn');
  const assetDownloadStatus = document.getElementById('downloadProjectAssetsStatus');
  async function downloadProjectAssets() {
    if (assetDownloadButton.disabled) return;
    if (typeof window.showDirectoryPicker !== 'function') {
      assetDownloadStatus.textContent = '请使用桌面版 Chrome 或 Edge 选择保存文件夹';
      return;
    }
    assetDownloadButton.disabled = true;
    assetDownloadStatus.textContent = '请选择保存位置';
    assetDownloadStatus.removeAttribute('title');
    let parent;
    try {
      parent = await window.showDirectoryPicker({ id: 'mengman-project-assets', mode: 'readwrite' });
      assetDownloadStatus.textContent = '正在读取当前项目已保存的资产图片…';
      const rows = await loadExistingAssetImages();
      if (!rows.length) {
        assetDownloadStatus.textContent = '当前项目还没有已保存的资产图片';
        return;
      }
      const date = new Date().toLocaleDateString('zh-CN').replaceAll('/', '-');
      const folderName = `项目资产_${date}_${crypto.randomUUID().slice(0, 8)}`;
      const folder = await parent.getDirectoryHandle(folderName, { create: true });
      const names = new Set();
      const failed = [];
      let saved = 0;
      for (const [index, row] of rows.entries()) {
        const base = assetDownloadBasename(row);
        let filename = base + '.png';
        for (let suffix = 2; names.has(filename.toLowerCase()); suffix += 1) {
          filename = `${base} (${suffix}).png`;
        }
        assetDownloadStatus.textContent = `正在下载资产 ${index + 1}/${rows.length}…`;
        let created = false;
        try {
          const url = pngImageDownloadUrl(row.image_url || '', filename)
            || pngImageDownloadUrl(row.remote_image_url || '', filename);
          if (!url) throw new Error('图片尚未保存到平台');
          const response = await fetch(url, { cache: 'no-store' });
          if (!response.ok || !response.body || response.headers.get('Content-Type')?.split(';')[0] !== 'image/png') {
            throw new Error('图片下载失败');
          }
          const file = await folder.getFileHandle(filename, { create: true });
          created = true;
          await response.body.pipeTo(await file.createWritable());
          names.add(filename.toLowerCase());
          saved += 1;
        } catch (error) {
          if (created) {
            try { await folder.removeEntry(filename); }
            catch (_) { names.add(filename.toLowerCase()); }
          }
          failed.push(base + '（' + (error.message || '保存失败') + '）');
        }
      }
      assetDownloadStatus.textContent = `已保存 ${saved}/${rows.length} 张到 ${folderName}`
        + (failed.length ? `，${failed.length} 张未保存，包括 ${failed.slice(0, 3).join('、')}` : '');
      if (failed.length) assetDownloadStatus.title = failed.join('\n');
    } catch (error) {
      assetDownloadStatus.textContent = !parent && error.name === 'AbortError'
        ? '已取消下载' : (error.message || '资产下载失败，请重试');
    } finally {
      assetDownloadButton.disabled = false;
    }
  }
  assetDownloadButton.onclick = downloadProjectAssets;

  function openImagePreview(url, name) {
    if (!url) return;
    const preview = document.getElementById('imagePreviewModal');
    const image = document.getElementById('imagePreviewImg');
    image.src = url;
    image.alt = name || '';
    document.getElementById('imagePreviewName').textContent = name || '';
    const download = document.getElementById('imagePreviewDownload');
    const downloadUrl = pngImageDownloadUrl(url, name);
    download.hidden = !downloadUrl;
    if (downloadUrl) {
      download.href = downloadUrl;
      download.setAttribute('download', '');
    } else {
      download.removeAttribute('href');
      download.removeAttribute('download');
    }
    preview.hidden = false;
    preview.style.display = 'flex';
  }
  function closeImagePreview() {
    const preview = document.getElementById('imagePreviewModal');
    preview.hidden = true;
    preview.style.display = 'none';
    const image = document.getElementById('imagePreviewImg');
    image.removeAttribute('src');
    image.removeAttribute('alt');
    document.getElementById('imagePreviewName').textContent = '';
    const download = document.getElementById('imagePreviewDownload');
    download.hidden = true;
    download.removeAttribute('href');
    download.removeAttribute('download');
  }
  document.getElementById('imagePreviewClose').onclick = closeImagePreview;
  document.getElementById('imagePreviewModal').onclick = closeImagePreview;
  document.addEventListener('keydown', event => {
    const preview = document.getElementById('imagePreviewModal');
    if (event.key !== 'Escape' || event.defaultPrevented || preview.hidden ||
        preview.style.display === 'none' || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    closeImagePreview();
  });

  // ── 筛选 tab ────────────────────────────────────────────────────
  document.querySelectorAll('.tab[data-filter]').forEach(btn => {
    btn.onclick = () => {
      filter = btn.dataset.filter;
      // 切回主 tab 时重置子 tab 到原版
      charSubFilter   = '原版';
      posSubFilter    = '原版';
      posReviewFilter = '全部';
      document.querySelectorAll('.tab[data-filter]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('#charSubTabs .tab, #posSubTabs .tab, #posReviewTabs .tab').forEach(b => b.classList.remove('active'));
      document.getElementById('subtab-char-原版')?.classList.add('active');
      document.getElementById('subtab-pos-原版')?.classList.add('active');
      document.querySelector('#posReviewTabs .tab[data-review="全部"]')?.classList.add('active');
      renderGrid();
    };
  });

  // ── 站位图审核筛选 tab ─────────────────────────────────────────────
  document.querySelectorAll('#posReviewTabs .tab[data-review]').forEach(btn => {
    btn.onclick = () => {
      posReviewFilter = btn.dataset.review;
      document.querySelectorAll('#posReviewTabs .tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderGrid();
    };
  });

  // ── 人物子 tab ───────────────────────────────────────────────────
  document.querySelectorAll('#charSubTabs .tab[data-sub]').forEach(btn => {
    btn.onclick = () => {
      charSubFilter = btn.dataset.sub;
      document.querySelectorAll('#charSubTabs .tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderGrid();
    };
  });

  // ── 站位子 tab ───────────────────────────────────────────────────
  document.querySelectorAll('#posSubTabs .tab[data-sub]').forEach(btn => {
    btn.onclick = () => {
      posSubFilter = btn.dataset.sub;
      document.querySelectorAll('#posSubTabs .tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderGrid();
    };
  });

  // ── 即梦人脸处理弹窗 ────────────────────────────────────────────
  const _jfModal   = document.getElementById('jimengFaceModal');
  const _jfCharLw  = document.getElementById('jfCharLw');
  const _jfCharGrid = document.getElementById('jfCharGrid');
  const _jfCharCanvas = document.getElementById('jfCharCanvas');
  const _jfCharImg = document.getElementById('jfCharImg');

  function _drawCharPreview() {
    if (!_jfCharImg.complete || !_jfCharImg.naturalWidth) return;
    const w = _jfCharImg.naturalWidth, h = _jfCharImg.naturalHeight;
    _jfCharCanvas.width = w; _jfCharCanvas.height = h;
    const ctx  = _jfCharCanvas.getContext('2d');
    ctx.drawImage(_jfCharImg, 0, 0);
    const zone = w / 3;
    const lw   = parseInt(_jfCharLw.value);
    const n    = parseInt(_jfCharGrid.value);
    ctx.strokeStyle = 'white'; ctx.lineWidth = lw;
    for (let i = 1; i < n; i++) {
      const y = h * i / n;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(zone, y); ctx.stroke();
    }
    for (let i = 1; i < n; i++) {
      const x = zone * i / n;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
  }

  _jfCharLw.oninput = () => { document.getElementById('jfCharLwLabel').textContent = _jfCharLw.value; _drawCharPreview(); };
  _jfCharGrid.onchange = () => _drawCharPreview();
  _jfCharImg.onload = () => _drawCharPreview();

  document.getElementById('jfPosLw').oninput = function() { document.getElementById('jfPosLwLabel').textContent = this.value; };

  function _closeJfModal() { _jfModal.classList.add('hidden'); }
  document.getElementById('jimengFaceCloseBtn').onclick  = _closeJfModal;
  document.getElementById('jimengFaceCancelBtn').onclick = _closeJfModal;

  // ── 变体批处理通用函数 ────────────────────────────────────────────
  async function processVariantBatch(items, variant, apiPath, lineWidth, gridN, btnEl) {
    const ts = '?t=' + Date.now();
    let ok = 0, fail = 0, noFace = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (btnEl) btnEl.textContent = `处理中 ${i + 1}/${items.length}…`;

      // 确保变体存在（不存在则先复制原版）
      let libId = null;
      if (item.asset_id) {
        const ex = assetsLibrary.find(a => a.source_asset_id === item.asset_id && a.variant === variant);
        if (ex) {
          libId = ex.id;
        } else {
          try {
            const r = await fetch(`/api/assets/${item.asset_id}/copy-variant`, {
              method: 'POST', headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({variant}),
            });
            const d = await r.json();
            if (d.ok) {
              libId = d.asset.id;
              if (!assetsLibrary.find(a => a.id === d.asset.id)) assetsLibrary.push(d.asset);
            }
          } catch {}
        }
      }
      if (!libId) { fail++; continue; }

      // 调用处理端点
      try {
        const r = await fetch(`/api/assets/${libId}/${apiPath}`, {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({line_width: lineWidth, grid_n: gridN}),
        });
        const d = await r.json();
        if (d.ok) {
          ok++;
          const idx = assetsLibrary.findIndex(a => a.id === libId);
          if (idx >= 0) assetsLibrary[idx] = {...assetsLibrary[idx], url: assetsLibrary[idx].url.split('?')[0] + ts};
        } else if (d.error?.includes('未检测到')) {
          noFace++;
        } else {
          fail++;
        }
      } catch { fail++; }
    }
    renderGrid();
    return {ok, fail, noFace};
  }

  // ── 即梦人脸处理 ─────────────────────────────────────────────────
  const _jimengFaceBtn = document.getElementById('jimengFaceBtn');
  if (_jimengFaceBtn) _jimengFaceBtn.onclick = () => {
    const persons   = assets.filter(a => a.type === '人物' && a.image_url && a.asset_id);
    const positions = assets.filter(a => a.type === '人物站位' && a.image_url && a.asset_id);
    if (!persons.length && !positions.length) { showToast('暂无已生成的人物或站位图'); return; }

    document.getElementById('jfCharSection').style.display = persons.length ? '' : 'none';
    document.getElementById('jfPosSection').style.display  = positions.length ? '' : 'none';
    document.getElementById('jfCharCount').textContent = persons.length ? `${persons.length} 张` : '';
    document.getElementById('jfPosCount').textContent  = positions.length ? `${positions.length} 张` : '';
    _jfModal.classList.remove('hidden');
    if (persons.length) setTimeout(_drawCharPreview, 80);
  };

  document.getElementById('jimengFaceConfirmBtn').onclick = async () => {
    _jfModal.classList.add('hidden');
    const persons   = assets.filter(a => a.type === '人物' && a.image_url && a.asset_id);
    const positions = assets.filter(a => a.type === '人物站位' && a.image_url && a.asset_id);
    const btn = _jimengFaceBtn;
    if (!btn) return;
    btn.disabled = true;
    let totalOk = 0, totalFail = 0, totalNoFace = 0;

    if (persons.length) {
      const lw = parseInt(document.getElementById('jfCharLw').value);
      const gn = parseInt(document.getElementById('jfCharGrid').value);
      btn.textContent = '处理人物中…';
      const r = await processVariantBatch(persons, '即梦版', 'realify-single', lw, gn, btn);
      totalOk += r.ok; totalFail += r.fail;
    }
    if (positions.length) {
      const lw = parseInt(document.getElementById('jfPosLw').value);
      const gn = parseInt(document.getElementById('jfPosGrid').value);
      btn.textContent = '处理站位图中…';
      const r = await processVariantBatch(positions, '打码版', 'face-grid-single', lw, gn, btn);
      totalOk += r.ok; totalFail += r.fail; totalNoFace += r.noFace;
    }

    btn.disabled = false; btn.textContent = '即梦人脸处理';
    const parts = [];
    if (totalOk)     parts.push(`成功 ${totalOk} 张`);
    if (totalNoFace) parts.push(`无人脸 ${totalNoFace} 张`);
    if (totalFail)   parts.push(`失败 ${totalFail} 张`);
    showToast(parts.join('，') || '无可处理的图片', 3000);
  };

  // ── 单张站位图人脸网格（卡片按钮，处理原版提取资产）─────────────────
  async function faceGrid(id) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    if (!confirm(`即将对「${item.name}」检测人脸并叠加网格（覆盖原图），确认继续？`)) return;
    const btn = document.querySelector(`.ag-facegrid-btn[data-id="${CSS.escape(id)}"]`);
    if (btn) { btn.disabled = true; btn.textContent = '处理中…'; }
    try {
      const r = await fetch(`/api/assets/face-grid/${id}`, { method: 'POST',
        headers: {'Content-Type':'application/json'}, body: JSON.stringify({line_width:2, grid_n:3}) });
      const d = await r.json();
      if (d.ok) {
        showToast(`✓ 检测到 ${d.faces} 张人脸，网格已叠加`);
        const card = document.querySelector(`.ag-card[data-id="${CSS.escape(id)}"]`);
        if (card) {
          const img = card.querySelector('.ag-image');
          if (img && item.image_url) {
            const ts      = Date.now();
            const thumbed = thumbUrl(item.image_url, 480);
            img.src = thumbed + (thumbed.includes('?') ? '&' : '?') + 't=' + ts;
            img.dataset.full = item.image_url + '?t=' + ts;
          }
        }
      } else {
        showToast('处理失败：' + (d.error || '未知'), 3500);
      }
    } catch (e) { showToast('请求失败：' + e.message, 3000); }
    if (btn) { btn.disabled = false; btn.textContent = '人脸网格'; }
  }

  // ── 删除提取资产 ─────────────────────────────────────────────────
  async function deleteExtractedAsset(id) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    const isPrimary  = item.variant_type === 'primary';
    const derivatives = isPrimary ? assets.filter(a => a.variant_of === id) : [];
    let msg = `确认删除「${item.name}」？`;
    if (isPrimary && derivatives.length) {
      msg += `\n\n同时会删除 ${derivatives.length} 个变体：${derivatives.map(a => a.name).join('、')}`;
    }
    if (item.asset_id) msg += '\n\n关联的库资产及图片文件也会一并删除。';
    if (!confirm(msg)) return;

    try {
      const r = await fetch(`/api/extracted-assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const d = await r.json();
      if (!d.ok) { showToast('删除失败：' + (d.error || ''), 2500); return; }
    } catch (e) { showToast('请求失败：' + e.message, 2500); return; }

    // 同步本地状态
    const toRemove = new Set([id, ...derivatives.map(a => a.id)]);
    assets        = assets.filter(a => !toRemove.has(a.id));
    assetsLibrary = assetsLibrary.filter(a => !toRemove.has(a.id) && !toRemove.has(a.source_asset_id || ''));
    renderGrid();
    showToast(`已删除「${item.name}」` + (derivatives.length ? ` 及 ${derivatives.length} 个变体` : ''));
  }

  // ── 站位图人工审核标记 ───────────────────────────────────────────
  async function toggleReviewed(id) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    const next = !item.reviewed;
    item.reviewed = next;   // 先本地更新，切换手感跟得上；失败了再改回来
    renderGrid();
    try {
      const r = await fetch(`/api/extracted-assets/${encodeURIComponent(id)}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ reviewed: next }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || '保存失败');
    } catch (e) {
      item.reviewed = !next;
      renderGrid();
      showToast('标记失败：' + e.message, 2500);
    }
  }

  // ── 人物主角/配角标记（视频提交参考图超过平台上限时用来筛选保留谁）────────
  async function toggleLead(id) {
    const item = assets.find(a => a.id === id);
    if (!item) return;
    const next = !item.is_lead;
    item.is_lead = next;
    renderGrid();
    try {
      const r = await fetch(`/api/extracted-assets/${encodeURIComponent(id)}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ is_lead: next }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || '保存失败');
    } catch (e) {
      item.is_lead = !next;
      renderGrid();
      showToast('标记失败：' + e.message, 2500);
    }
  }

  // ── 提示词配置弹窗 ────────────────────────────────────────────────
  const promptConfigModal  = document.getElementById('promptConfigModal');
  const configStyleEl      = document.getElementById('configStylePrompt');
  const configDefaultEl    = document.getElementById('configDefaultPrompt');
  let   currentConfigType  = '人物';

  function switchPromptTab(type) {
    currentConfigType = type;
    const cfg = promptConfig[type] || {};
    configStyleEl.value   = cfg.style_prompt   || '';
    configDefaultEl.value = cfg.default_prompt || '';
    // 四种类型统一走同一套公式（风格提示词 + 描述/提取内容 + 默认提示词），
    // 不再对人物站位单独隐藏风格提示词输入框。
    document.getElementById('stylePromptGroup').style.display = '';
    document.getElementById('promptFormulaHint').innerHTML =
      '生成提示词 = <span style="color:#c4b5fd">风格提示词</span> + ' +
      (type === '人物站位' ? '提取内容' : '描述') +
      ' + <span style="color:#86efac">默认提示词</span>';
    document.querySelectorAll('.pcTab').forEach(t => {
      t.classList.toggle('active', t.dataset.type === type);
      t.style.background = t.dataset.type === type ? 'rgba(139,92,246,.2)' : '';
    });
  }

  function openPromptConfig(type) {
    switchPromptTab(type || '人物');
    promptConfigModal.classList.remove('hidden');
  }

  document.querySelectorAll('.pcTab').forEach(t => t.onclick = () => switchPromptTab(t.dataset.type));

  function applyConfigToCards(type) {
    assets.filter(a => a.type === type).forEach(item => {
      // 清除手动覆盖标记，让新的全局配置生效
      delete item.prompt_customized;
      delete item.edited_image_prompt;
      const newBase = composePrompt(item);
      let newPrompt = newBase;
      if (type === '人物站位') {
        // 站位图的提示词最前面还有一行"文件1是XX，文件2是XX，"——是按当前选中的
        // 参考图单独拼上去的，composePrompt() 本身不包含这行。这里如果直接拿
        // composePrompt() 的结果整个覆盖 textarea，会把这行参考文件命名冲掉，
        // 之后生成图片时 AI 就不知道"文件1"到底对应谁，参考图形同虚设。
        basePrompts[item.id] = newBase;
        const selected = selectedPositionRefs(item.id, newBase);
        newPrompt = composePositioningPromptText(item, selected, newBase);
      }
      item.image_prompt = newPrompt;
      const ta = document.querySelector(`.ag-prompt[data-id="${CSS.escape(item.id)}"]`);
      if (ta) ta.value = newPrompt;
      // 同步到服务端
      fetch(`/api/extracted-assets/${encodeURIComponent(item.id)}`, {
        method:  'PATCH',
        headers: {'Content-Type': 'application/json'},
        body:    JSON.stringify({ image_prompt: newPrompt, reset_prompt: true }),
      });
    });
  }

  document.getElementById('assetPromptBtn').onclick = () => openPromptConfig('人物');

  document.getElementById('closePromptConfigBtn').onclick  = () => promptConfigModal.classList.add('hidden');
  document.getElementById('cancelPromptConfigBtn').onclick = () => promptConfigModal.classList.add('hidden');

  document.getElementById('resetPromptConfigBtn').onclick = () => {
    const defaults = { '人物': DEFAULT_CHAR_PROMPT, '场景': DEFAULT_SCENE_PROMPT, '人物站位': DEFAULT_POS_PROMPT, '道具': DEFAULT_PROP_PROMPT };
    configDefaultEl.value = defaults[currentConfigType] || '';
    configStyleEl.value = '';
  };

  // 套用后台「爆款风格」模板（viral_asset_image）：site-config.js 把 /config/public 的
  // prompts 挂到 window.NA_PROMPTS，这里读取并填入当前类型的风格提示词。
  document.getElementById('applyViralStyleBtn').onclick = () => {
    const viral = String((window.NA_PROMPTS || {}).viral_asset_image || '').trim();
    if (!viral) { showToast('后台未配置 viral_asset_image 模板或配置未加载，请稍后重试'); return; }
    configStyleEl.value = viral;
    showToast('已套用后台爆款风格，点保存后生效');
  };

  document.getElementById('savePromptConfigBtn').onclick = () => {
    promptConfig[currentConfigType] = {
      style_prompt:   configStyleEl.value,
      default_prompt: configDefaultEl.value,
    };
    savePromptConfigToServer();
    applyConfigToCards(currentConfigType);
    promptConfigModal.classList.add('hidden');
    showToast(`${currentConfigType === '人物站位' ? '站位' : currentConfigType}提示词已保存并应用`);
  };

  Promise.all([
    loadVoices(), loadPromptConfig(), loadAssetImageModels(),
    fetch('/api/extracted-assets', { cache: 'no-store' }).then(r => r.json()).then(d => { if (Array.isArray(d)) assets = d; }).catch(() => {}),
    fetch('/api/asset-library').then(r => r.json()).then(d => { if (Array.isArray(d)) assetsLibrary = d; }).catch(() => {}),
    fetch('/api/script', { cache: 'no-store' }).then(r => r.json()).then(d => {
      importedScriptContent = String(d.content || '');
      hasImportedScript = Boolean(importedScriptContent.trim());
      // 字数必须来自当前项目真实剧本，不能写死。与后端 countChars 一致：不计空白字符。
      const charCount = importedScriptContent.replace(/\s/g, '').length;
      const episodeCount = assetEpisodeNumbers(Object.keys(d.script_episodes || {}).map(k => {
        const n = Number(k);
        if (Number.isSafeInteger(n) && n > 0) return n;
        const cn = /^[零〇一二两三四五六七八九十百千万]+$/.test(String(k)) ? chineseNumberToInt(String(k)) : 0;
        return cn;
      })).length;
      const label = document.getElementById('scriptImportStateText');
      if (!label) return;
      if (!hasImportedScript) {
        label.textContent = '当前项目尚无剧本';
        return;
      }
      label.textContent = `已导入当前项目剧本 · ${charCount} 字`
        + (episodeCount ? ` · 共 ${episodeCount} 集` : '');
    }).catch(() => {
      const label = document.getElementById('scriptImportStateText');
      if (label) label.textContent = '剧本状态读取失败，请刷新页面';
    }),
  ]).then(() => {
    renderGrid();
    void restoreAssetImageBatch();
  });

  // ── 提示词自动保存（事件代理）────────────────────────────────────
  document.getElementById('agGrid').addEventListener('input', e => {
    const ta = e.target.closest('.ag-prompt');
    if (!ta) return;
    if (ta.readOnly) return;
    schedulePromptSave(ta.dataset.id, ta.value);
  });

  // ── 批量提取站位图 ────────────────────────────────────────────────
  const resumeModal    = document.getElementById('resumeModal');
  const resumeEpList   = document.getElementById('resumeEpList');
  const resumeBtn      = document.getElementById('resumeExtractBtn');
  const statusEl       = document.getElementById('extractStatus');

  function openResumeModal() {
    resumeEpList.innerHTML = '';
    if (!episodeNums.length) { showToast('暂无集数信息，请先生成分镜'); return; }
    episodeNums.forEach(ep => {
      const label = document.createElement('label');
      label.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 12px;background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:8px;cursor:pointer;font-size:14px';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.value = ep; cb.checked = true;
      cb.style.cssText = 'width:15px;height:15px;cursor:pointer;accent-color:#ea580c';
      label.append(cb, `第 ${ep} 集`);
      resumeEpList.appendChild(label);
    });
    resumeModal.style.display = 'flex';
  }

  resumeBtn.onclick = openResumeModal;
  document.getElementById('resumeModalClose').onclick = () => { resumeModal.style.display = 'none'; };
  document.getElementById('resumeSelectAll').onclick  = () =>
    resumeEpList.querySelectorAll('input[type=checkbox]').forEach(cb => cb.checked = true);
  document.getElementById('resumeSelectNone').onclick = () =>
    resumeEpList.querySelectorAll('input[type=checkbox]').forEach(cb => cb.checked = false);

  document.getElementById('resumeConfirmBtn').onclick = async () => {
    const selected = [...resumeEpList.querySelectorAll('input[type=checkbox]:checked')].map(cb => Number(cb.value));
    if (!selected.length) { showToast('请至少选择一集'); return; }
    resumeModal.style.display = 'none';
    resumeBtn.disabled = true;
    statusEl.textContent = '批量提取站位图中…';
    const sub = await startGenTask('/api/extract-assets-resume', { episodes: selected }, GEN_TASK_KEYS.extractResume);
    if (!sub.ok) {
      statusEl.textContent = '批量提取失败：' + sub.error;
      showToast('批量提取失败', 2500);
    } else {
      await connectGenStream(sub.gen_id, '/api/extract-assets-resume', {
        onStatus: s => { statusEl.textContent = s; },
        onDone:  d => {
          assets = d.assets;
          renderGrid();
          showToast(`批量提取完成，新增 ${d.new_count} 个站位图`);
          statusEl.textContent = '';
        },
        onError: e => {
          statusEl.textContent = '批量提取失败：' + readableError(e);
          showToast('批量提取失败', 2500);
        },
      });
      assetStorageRemove(GEN_TASK_KEYS.extractResume);
    }
    resumeBtn.disabled = false;
  };

  // ── 创建人物变体弹窗 ─────────────────────────────────────────────
  function openCreateVariant(primaryId) {
    const primary = assets.find(a => a.id === primaryId);
    if (!primary) return;
    const modal = document.getElementById('createVariantModal');
    document.getElementById('cvPrimaryName').textContent = primary.name;
    document.getElementById('cvNameInput').value         = primary.name;
    document.getElementById('cvPromptInput').value       = '';
    document.getElementById('cvEpisodeChoices').innerHTML = episodeNums.map(ep =>
      `<label style="font-size:12px;white-space:nowrap"><input type="checkbox" value="${ep}"> 第${ep}集</label>`).join('');
    modal.dataset.primaryId = primaryId;
    modal.style.display = 'flex';
    document.getElementById('cvNameInput').focus();
  }

  document.getElementById('cvCancelBtn').onclick = () => {
    document.getElementById('createVariantModal').style.display = 'none';
  };
  document.getElementById('cvConfirmBtn').onclick = async () => {
    const modal      = document.getElementById('createVariantModal');
    const primaryId  = modal.dataset.primaryId;
    const name       = document.getElementById('cvNameInput').value.trim();
    const prompt     = document.getElementById('cvPromptInput').value.trim();
    const episodes   = [...modal.querySelectorAll('#cvEpisodeChoices input:checked')]
      .map(input => `E${String(input.value).padStart(2, '0')}`);
    if (!name) { showToast('请输入变体名称'); return; }
    if (!episodes.length) { showToast('请选择变体实际出现的集数'); return; }
    const r = await fetch(`/api/extracted-assets/${primaryId}/create-variant`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ name, image_prompt: prompt, episodes }),
    });
    const d = await r.json();
    if (!d.ok) { showToast('创建失败：' + (d.error || ''), 2500); return; }
    modal.style.display = 'none';
    // 若原版还未标为 primary，更新本地状态
    const primary = assets.find(a => a.id === primaryId);
    if (primary && !primary.variant_type) { primary.variant_type = 'primary'; updateCardStatus(primaryId); }
    assets.push(d.asset);
    renderGrid();
    showToast(`已创建变体「${name}」`);
  };

  const assetEpisodePageUrl = new URL(location.href);
  if (assetEpisodePageUrl.searchParams.get('assetEpisodes') === '1') {
    assetEpisodePageUrl.searchParams.delete('assetEpisodes');
    history.replaceState(history.state, '', assetEpisodePageUrl);
    void openAssetEpisodeDialog();
  }
