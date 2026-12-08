(() => {
  const trigger = document.getElementById('storyboardRecutBtn');
  const projectId = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const accountId = document.querySelector('meta[name="workflow-account-id"]')?.content || '';
  if (!trigger || !projectId) return;

  const minimumSeconds = 4;
  const maximumSeconds = 30;
  const maximumSegments = 100;
  const endpoint = '/api/creation/workflows/storyboard-recut';
  const dialog = document.createElement('dialog');
  dialog.className = 'storyboard-recut';
  dialog.setAttribute('aria-labelledby', 'storyboardRecutTitle');
  dialog.innerHTML = `
    <header class="recut-head">
      <div><h2 id="storyboardRecutTitle">按要求重拆本集</h2><p class="hint" data-recut="original"></p></div>
      <button type="button" class="ghost-btn" data-recut="close">关闭</button>
    </header>
    <div class="recut-body">
      <form data-recut="form">
        <div class="recut-fields">
          <label>总时长（秒）<input data-recut="total" type="number" step="1" min="${minimumSeconds}" max="${maximumSegments * maximumSeconds}" required></label>
          <label>分镜条数<input data-recut="count" type="number" step="1" min="1" max="${maximumSegments}" required></label>
        </div>
        <label class="recut-manual-option"><input type="checkbox" data-recut="manual">手动指定每条时长</label>
        <fieldset data-recut="manualDurations" hidden disabled>
          <legend>每条分镜时长（秒）</legend>
          <p class="hint">填写左侧分镜卡片每条的时长，单条 ${minimumSeconds}–${maximumSeconds} 秒。</p>
          <div class="recut-fields recut-durations" data-recut="durations"></div>
        </fieldset>
        <p class="recut-total" data-recut="validation" aria-live="polite" aria-atomic="true"></p>
        <button type="submit" class="primary-btn" data-recut="submit">生成预览</button>
        <p class="hint" data-recut="cost">预览按现有转分镜规则计费。</p>
      </form>
      <p data-recut="status" role="status" hidden></p>
      <p data-recut="error" role="alert" hidden></p>
      <button type="button" class="ghost-btn" data-recut="retry" hidden>重新查询预览</button>
      <section data-recut="preview" hidden aria-labelledby="storyboardRecutPreviewTitle">
        <h3 id="storyboardRecutPreviewTitle" tabindex="-1"></h3>
        <p class="hint" data-recut="previewSummary"></p>
        <ul class="recut-warnings" data-recut="warnings" aria-label="预览提醒" hidden></ul>
        <div class="recut-segments" data-recut="segments"></div>
        <div class="recut-actions">
          <button type="button" class="ghost-btn" data-recut="edit">修改约束</button>
          <button type="button" class="primary-btn" data-recut="apply">确认替换本集</button>
        </div>
      </section>
      <details class="recut-history" data-recut="history">
        <summary>历史版本</summary>
        <div data-recut="versions"></div>
      </details>
    </div>`;
  const css = document.createElement('style');
  css.textContent = `
    .storyboard-recut { color-scheme:dark; width:min(760px,calc(100% - 24px)); max-height:88dvh;
      box-sizing:border-box; background:var(--card,#22241d); color:var(--text,#f5f4ed);
      border:1px solid var(--line,#42463a); border-radius:14px; padding:0; overflow:auto; }
    .storyboard-recut::backdrop { background:#000a; }
    .storyboard-recut .recut-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px;
      border-bottom:1px solid var(--line,#42463a); padding:16px 20px; }
    .storyboard-recut .recut-body { padding:16px 20px 20px; }
    .storyboard-recut h2,.storyboard-recut h3,.storyboard-recut h4 { margin:0 0 6px; }
    .storyboard-recut p { margin:8px 0; overflow-wrap:anywhere; white-space:pre-wrap; }
    .storyboard-recut .recut-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px 14px; }
    .storyboard-recut .recut-durations { grid-template-columns:repeat(auto-fill,minmax(84px,1fr)); }
    .storyboard-recut label { display:grid; gap:4px; font-size:13px; }
    .storyboard-recut input { width:100%; min-height:38px; min-width:0; box-sizing:border-box; padding:7px 9px;
      border:1px solid var(--line,#42463a); border-radius:7px; background:var(--bg,#141511); color:inherit; font:inherit; }
    .storyboard-recut [aria-invalid="true"] { border-color:#e78a7d; }
    .storyboard-recut .recut-manual-option { display:flex; align-items:center; margin-top:12px; gap:6px; }
    .storyboard-recut .recut-manual-option input { width:auto; min-height:auto; }
    .storyboard-recut fieldset { min-width:0; border:1px solid var(--line,#42463a); margin:15px 0 8px;
      border-radius:9px; padding:9px 12px 12px; }
    .storyboard-recut legend { padding:0 4px; font-size:13px; font-weight:700; }
    .storyboard-recut .recut-total { min-height:1.5em; }
    .storyboard-recut .recut-warnings { color:#ffd28a; padding-left:22px; }
    .storyboard-recut [data-invalid="true"],.storyboard-recut [role="alert"] { color:#ffa89b; }
    .storyboard-recut .recut-segments article { border:1px solid var(--line,#42463a); border-radius:9px;
      padding:11px 13px; margin:10px 0; }
    .storyboard-recut .recut-segments ol { margin:8px 0 0; padding-left:22px; }
    .storyboard-recut .recut-segments li + li { border-top:1px solid var(--line,#42463a); padding-top:7px; }
    .storyboard-recut .recut-actions,.storyboard-recut .recut-version { display:flex; align-items:center;
      justify-content:space-between; gap:8px; flex-wrap:wrap; }
    .storyboard-recut .recut-history { border-top:1px solid var(--line,#42463a); margin-top:16px; padding-top:10px; }
    .storyboard-recut .recut-history summary { cursor:pointer; }
    .storyboard-recut .recut-version { margin-top:10px; }
    .storyboard-recut [hidden] { display:none!important; }
  `;
  document.head.append(css);
  document.body.append(dialog);

  const controls = Object.fromEntries([...dialog.querySelectorAll('[data-recut]')].map(el => [el.dataset.recut, el]));
  let episode;
  let originalTotal = 0;
  let durations = null;
  let originalDurations = [];
  let durationInputs = [];
  let task;
  let valid = false;
  let busy = false;
  let polling = false;
  let timer = null;
  let epoch = 0;

  function notice(el, text) {
    el.textContent = text;
    el.hidden = !text;
  }

  function addText(parent, tag, text, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  }

  function storageKey() {
    return `dreamman-storyboard-recut:${accountId}:${projectId}:${episode}`;
  }

  function remember() {
    try {
      if (task) sessionStorage.setItem(storageKey(), JSON.stringify(task));
      else sessionStorage.removeItem(storageKey());
    } catch (_) { /* The open dialog still works without storage. */ }
  }

  function previousTask() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey()) || 'null');
      if (!saved?.requestId) return null;
      if (saved.mode === 'auto') {
        return Number.isInteger(saved.count) && saved.count >= 1 && saved.count <= maximumSegments ? saved : null;
      }
      return Array.isArray(saved.durations) && saved.durations.length >= 1 && saved.durations.length <= maximumSegments
        ? {...saved, mode: 'manual', count: saved.durations.length} : null;
    } catch (_) {
      return null;
    }
  }

  async function request(action, fields = {}) {
    const response = await fetch(endpoint, {
      method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action, project_id: projectId, episode, ...fields}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true) {
      const detail = result?.error || result?.detail;
      const error = new Error(typeof detail === 'string' ? detail : '暂时无法操作，请稍后再试。');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function setBusy(next) {
    busy = next;
    controls.close.disabled = next;
    controls.edit.disabled = next;
    controls.apply.disabled = next;
    controls.retry.disabled = next;
    controls.total.disabled = next;
    controls.count.disabled = next;
    controls.manual.disabled = next;
    for (const input of durationInputs) input.disabled = next;
    for (const button of controls.versions.querySelectorAll('button')) button.disabled = next;
    controls.submit.disabled = next || !valid;
  }

  function validate() {
    const manual = controls.manual.checked;
    const count = controls.count.valueAsNumber;
    const total = controls.total.valueAsNumber;
    const countOK = Number.isInteger(count) && count >= 1 && count <= maximumSegments;
    const totalOK = Number.isInteger(total) && total >= minimumSeconds && total <= maximumSegments * maximumSeconds;
    const values = manual ? durationInputs.map(input => input.valueAsNumber) : [];
    const invalid = value => !Number.isInteger(value) || value < minimumSeconds || value > maximumSeconds;
    durationInputs.forEach((input, index) => input.setAttribute('aria-invalid', String(invalid(values[index]))));
    controls.total.setAttribute('aria-invalid', String(!totalOK));
    controls.count.setAttribute('aria-invalid', String(!countOK));
    const sum = values.reduce((seconds, value) => seconds + (Number.isFinite(value) ? value : 0), 0);
    const minimumTotal = count * minimumSeconds;
    const maximumTotal = count * maximumSeconds;
    valid = countOK && totalOK && total >= minimumTotal && total <= maximumTotal &&
      (!manual || values.length === count && !values.some(invalid) && sum === total);
    let message;
    if (!countOK) message = `分镜条数须填写 1–${maximumSegments} 的整数。`;
    else if (!totalOK) message = '请填写有效的总时长（整数秒）。';
    else if (total < minimumTotal || total > maximumTotal) {
      const difference = total < minimumTotal ? `还差 ${minimumTotal - total} 秒` : `多出 ${total - maximumTotal} 秒`;
      message = `${count} 条分镜的总时长须在 ${minimumTotal}–${maximumTotal} 秒之间，当前${difference}。`;
    } else if (manual) {
      message = `合计 ${sum} 秒`;
      if (values.some(invalid)) message += `，每条须填写 ${minimumSeconds}–${maximumSeconds} 的整数秒。`;
      else if (sum !== total) message += sum < total ? `，还差 ${total - sum} 秒。` : `，多出 ${sum - total} 秒。`;
      else message += '，与目标总时长一致。';
    } else {
      const difference = originalTotal && total !== originalTotal
        ? ` 较当前${total > originalTotal ? '增加' : '缩短'} ${Math.abs(total - originalTotal)} 秒。` : '';
      message = `平均每条 ${average(total, count)} 秒，AI 根据剧情分配时长。${difference}`;
    }
    controls.validation.textContent = message;
    controls.validation.dataset.invalid = String(!valid);
    controls.submit.disabled = busy || !valid;
    return valid;
  }

  function average(total, count) {
    return (total / count).toLocaleString('zh-CN', {maximumFractionDigits: 1});
  }

  function suggestedDurations(total, count) {
    if (!Number.isInteger(total) || total < count * minimumSeconds || total > count * maximumSeconds) return [];
    if (originalDurations.length === count && originalTotal === total) return originalDurations;
    const seconds = Math.floor(total / count);
    const remainder = total % count;
    return Array.from({length: count}, (_, index) => seconds + Number(index < remainder));
  }

  function renderDurations() {
    const manual = controls.manual.checked;
    controls.manualDurations.hidden = !manual;
    controls.manualDurations.disabled = !manual;
    if (!manual) return validate();
    const count = controls.count.valueAsNumber;
    if (!Number.isInteger(count) || count < 1 || count > maximumSegments) return validate();
    const values = durations ?? suggestedDurations(controls.total.valueAsNumber, count);
    const fragment = document.createDocumentFragment();
    durationInputs = [];
    for (let index = 0; index < count; index++) {
      const label = addText(fragment, 'label', `第 ${index + 1} 条`);
      const input = document.createElement('input');
      input.type = 'number';
      input.min = String(minimumSeconds);
      input.max = String(maximumSeconds);
      input.step = '1';
      input.required = true;
      input.value = values[index] ?? '';
      input.addEventListener('input', () => {
        if (!durations) durations = durationInputs.map(field => field.value);
        durations[index] = input.value;
        validate();
      });
      label.append(input);
      durationInputs.push(input);
    }
    controls.durations.replaceChildren(fragment);
    return validate();
  }

  function renderPreview(preview) {
    const segmentDurations = Array.isArray(preview?.segments) ? preview.segments.map(segment => Number(segment?.duration)) : [];
    if (!preview || Number(preview.episode) !== episode || !Array.isArray(preview.segments) ||
        segmentDurations.length !== task.count || Number(preview.total_duration) !== task.total ||
        segmentDurations.some((duration, index) => !Number.isInteger(duration) || duration < minimumSeconds ||
          duration > maximumSeconds || (task.mode === 'manual' && duration !== task.durations[index])) ||
        segmentDurations.reduce((sum, duration) => sum + duration, 0) !== task.total) {
      throw new Error('预览与本集的目标时长或条数不一致，请重新查询。');
    }
    const fragment = document.createDocumentFragment();
    preview.segments.forEach((segment, index) => {
      const article = addText(fragment, 'article', '');
      addText(article, 'h4', `分镜 ${index + 1} · ${segment.duration} 秒`);
      if (segment.scene) addText(article, 'p', segment.scene, 'hint');
      for (const [label, values] of [['人物', segment.characters], ['道具', segment.props]]) {
        if (Array.isArray(values) && values.length) addText(article, 'p', `${label} ${values.join('、')}`, 'hint');
      }
      const list = addText(article, 'ol', '');
      for (const shot of segment.shots || []) {
        const item = addText(list, 'li', '');
        addText(item, 'strong', [shot.shot_type, `${shot.duration} 秒`].filter(Boolean).join(' · '));
        if (shot.action) addText(item, 'p', shot.action);
        if (shot.dialogue) addText(item, 'p', `台词／音效 ${shot.dialogue}`, 'hint');
      }
    });
    controls.segments.replaceChildren(fragment);
    const warnings = Array.isArray(preview.warnings) ? preview.warnings.filter(value => typeof value === 'string' && value.trim()) : [];
    controls.warnings.replaceChildren();
    for (const warning of warnings) addText(controls.warnings, 'li', warning);
    controls.warnings.hidden = !warnings.length;
    const title = document.getElementById('storyboardRecutPreviewTitle');
    title.textContent = `第 ${episode} 集预览 · ${preview.segments.length} 条 · ${preview.total_duration} 秒`;
    controls.previewSummary.textContent = `平均每条 ${average(task.total, task.count)} 秒，合计与目标一致。`;
    controls.form.hidden = true;
    controls.preview.hidden = false;
    notice(controls.status, '确认后会替换本集，原分镜会保存在历史版本中。');
    title.focus();
  }

  function showForm() {
    controls.preview.hidden = true;
    controls.form.hidden = false;
    controls.retry.hidden = true;
    validate();
  }

  function queueStatus(delay = 1500) {
    clearTimeout(timer);
    timer = setTimeout(checkStatus, delay);
  }

  async function checkStatus() {
    if (!dialog.open || !task?.id || polling) return;
    const current = epoch;
    polling = true;
    controls.retry.hidden = true;
    notice(controls.error, '');
    notice(controls.status, '正在生成分镜预览，可以关闭窗口，稍后回来查看。');
    try {
      const result = await request('status', {task_id: task.id});
      if (current !== epoch) return;
      if (result.status === 'succeeded') renderPreview(result.preview);
      else if (['failed', 'cancelled', 'canceled'].includes(result.status)) {
        task = null;
        remember();
        showForm();
        notice(controls.status, '');
        notice(controls.error, typeof result.error === 'string' ? result.error : '预览生成失败，可以调整约束后重试。');
      } else if (['queued', 'pending', 'running', 'processing'].includes(result.status)) queueStatus();
      else throw new Error('暂时无法确认预览状态，请重新查询。');
    } catch (error) {
      if (current !== epoch) return;
      if (error.status === 404) {
        task = null;
        remember();
        showForm();
      } else controls.retry.hidden = false;
      notice(controls.status, '');
      notice(controls.error, error.message || '暂时无法查询预览状态。');
    } finally {
      if (current === epoch) polling = false;
    }
  }

  controls.form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !validate()) return;
    const total = controls.total.valueAsNumber;
    const count = controls.count.valueAsNumber;
    const mode = controls.manual.checked ? 'manual' : 'auto';
    const numbers = mode === 'manual' ? durationInputs.map(input => input.valueAsNumber) : [];
    const sameRequest = task && !task.id && task.mode === mode && task.total === total && task.count === count &&
      (mode === 'auto' || task.durations.join(',') === numbers.join(','));
    if (!sameRequest) task = {total, count, mode, durations: numbers, requestId: globalThis.crypto.randomUUID()};
    remember();
    setBusy(true);
    notice(controls.error, '');
    notice(controls.status, '正在提交预览…');
    try {
      await window.prepareStoryboardRecut?.(episode);
      const result = await request('preview', {
        total_duration: total, segment_count: count, duration_mode: mode, client_request_id: task.requestId,
        ...(mode === 'manual' ? {segment_durations: numbers} : {}),
      });
      if (!result.task_id) throw new Error('预览任务暂未确认。请保持约束不变后重试。');
      task.id = result.task_id;
      remember();
      controls.form.hidden = true;
      queueStatus(0);
    } catch (error) {
      notice(controls.status, '');
      notice(controls.error, error.message || '提交失败，请重试。');
    } finally {
      setBusy(false);
    }
  });

  async function applyVersion(action, fields) {
    if (busy) return;
    setBusy(true);
    notice(controls.error, '');
    notice(controls.status, action === 'restore' ? '正在恢复历史版本…' : '正在替换本集…');
    try {
      await window.prepareStoryboardRecut?.(episode);
      await request(action, fields);
      task = null;
      remember();
      if (window.applyStoryboardRecutReload) await window.applyStoryboardRecutReload(episode);
      else window.location.reload();
      dialog.close();
    } catch (error) {
      notice(controls.status, '');
      notice(controls.error, error.message || '操作失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory() {
    const current = epoch;
    controls.versions.replaceChildren(addText(document.createDocumentFragment(), 'p', '正在加载历史版本…', 'hint'));
    try {
      const result = await request('history');
      if (current !== epoch) return;
      if (Number.isFinite(result.preview_credits) && result.preview_credits >= 0) {
        controls.cost.textContent = `本次预览预计消耗 ${result.preview_credits.toLocaleString('zh-CN')} 积分。`;
      }
      const versionList = Array.isArray(result.versions) ? result.versions : [];
      const fragment = document.createDocumentFragment();
      if (!versionList.length) addText(fragment, 'p', '暂无历史版本。', 'hint');
      for (const version of versionList) {
        const date = new Date(version.at);
        const dateLabel = Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', {timeZone: 'Asia/Hong_Kong'}) : '历史分镜';
        const row = addText(fragment, 'div', '', 'recut-version');
        addText(row, 'span', `${dateLabel} · ${version.segment_count} 条 · ${version.total_duration} 秒`);
        const button = addText(row, 'button', '恢复该版', 'ghost-btn');
        button.type = 'button';
        button.disabled = busy;
        button.addEventListener('click', () => {
          if (window.confirm(`恢复第 ${episode} 集的这个版本？当前分镜也会保存在历史版本中。`)) {
            void applyVersion('restore', {version_id: version.id});
          }
        });
      }
      controls.versions.replaceChildren(fragment);
    } catch (error) {
      if (current === epoch) controls.versions.textContent = error.message || '无法加载历史版本。';
    }
  }

  controls.total.addEventListener('input', () => {
    if (durations) validate();
    else renderDurations();
  });
  controls.count.addEventListener('input', renderDurations);
  controls.manual.addEventListener('change', renderDurations);
  controls.close.addEventListener('click', () => dialog.close());
  controls.retry.addEventListener('click', checkStatus);
  controls.edit.addEventListener('click', () => {
    task = null;
    remember();
    notice(controls.status, '');
    notice(controls.error, '');
    showForm();
    controls.total.focus();
  });
  controls.apply.addEventListener('click', () => {
    if (task?.id && !controls.preview.hidden) void applyVersion('apply', {task_id: task.id});
  });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    epoch++;
    polling = false;
    trigger.focus();
  });

  trigger.addEventListener('click', () => {
    if (dialog.open) return;
    const context = window.getStoryboardRecutContext?.();
    episode = Number(context?.episode);
    if (!Number.isInteger(episode) || episode < 1) return;
    epoch++;
    originalDurations = Array.isArray(context.segments) ? context.segments
      .map(Number).filter(Number.isFinite).map(Math.round) : [];
    originalTotal = originalDurations.reduce((sum, seconds) => sum + seconds, 0);
    task = previousTask();
    durations = task?.mode === 'manual' ? task.durations.slice() : null;
    controls.total.value = task?.total ?? (originalTotal || '');
    controls.count.value = task?.count || originalDurations.length || '';
    controls.manual.checked = task?.mode === 'manual';
    controls.original.textContent = originalDurations.length
      ? `第 ${episode} 集当前分镜 · ${originalDurations.length} 条 · ${originalTotal} 秒` : `第 ${episode} 集`;
    controls.durations.replaceChildren();
    controls.history.open = false;
    controls.cost.textContent = '预览按现有转分镜规则计费。';
    durationInputs = [];
    notice(controls.status, '');
    notice(controls.error, '');
    showForm();
    renderDurations();
    setBusy(false);
    dialog.showModal();
    void loadHistory();
    if (task?.id) {
      controls.form.hidden = true;
      void checkStatus();
    }
  });
})();
