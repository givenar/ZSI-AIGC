(() => {
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const toolbar = document.querySelector('.storyboard-action-strip');
  if (!project || !toolbar) return;
  const entry = document.createElement('button');
  entry.className = 'ghost-btn'; entry.type = 'button'; entry.textContent = '站位规划与质检';
  const reextract = document.createElement('button');
  reextract.type='button';reextract.className='ghost-btn';reextract.textContent='重新提取站位图';reextract.id='reextractStationPlan';
  toolbar.append(reextract,entry);
  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'width:min(720px,90vw);max-height:85vh;background:var(--panel,#f5f0e7);color:var(--text,#222);border:1px solid var(--line,#aaa);border-radius:12px;padding:24px';
  const heading = document.createElement('h2'); heading.textContent = '站位规划与分镜质检';
  const close = document.createElement('button'); close.textContent = '关闭'; close.className = 'ghost-btn'; close.onclick = () => dialog.close();
  const episodes = document.createElement('select'); episodes.setAttribute('aria-label', '选择集数');
  const actions = document.createElement('div'); actions.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;margin:16px 0';
  const notice = document.createElement('p'); notice.setAttribute('role', 'status');
  const report = document.createElement('div');
  const reconcile = document.createElement('button'); reconcile.className = 'ghost-btn'; reconcile.textContent = '核对上次提交'; reconcile.hidden = true;
  const explanation=document.createElement('p');explanation.textContent='使用已保存的分镜和对白重新规划站位。规划完成后，请点击「生成站位图」生成图片。';
  const batchReport = document.createElement('section'); batchReport.hidden = true;
  const batchSummary = document.createElement('p'); batchSummary.setAttribute('role', 'status');
  const batchIssues = document.createElement('ul');
  batchReport.append(batchSummary, batchIssues);
  dialog.append(heading, close, explanation, episodes, actions, notice, reconcile, batchReport, report); document.body.append(dialog);
  const retry = document.createElement('button'); retry.type='button'; retry.className='primary-btn'; retry.textContent='重新生成'; retry.hidden=true; notice.after(retry);
  const resolveCast = document.createElement('button'); resolveCast.type='button'; resolveCast.className='primary-btn'; resolveCast.textContent='核对人物后继续站位'; resolveCast.hidden=true; retry.after(resolveCast);
  let state, busy = false, loading = false, timer, batchPolling = false, reconcileBatch = false;
  const storageKey = `dreamman-native-review:${project}`;
  const batchStorageKey = `dreamman-native-station-batch:${project}`;
  const batchUrl = '/api/creation/workflows/storyboard-batch';
  const readReceipt = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const readTask = () => readReceipt(storageKey);
  const readBatch = () => readReceipt(batchStorageKey);
  const setTask = task => { try { task ? localStorage.setItem(storageKey, JSON.stringify(task)) : localStorage.removeItem(storageKey); } catch {} };
  const setBatch = task => task ? localStorage.setItem(batchStorageKey, JSON.stringify(task)) : localStorage.removeItem(batchStorageKey);
  const showReconcile = kind => { reconcileBatch = kind === 'batch'; reconcile.hidden = false; };
  const request = async (url, body) => {
    const response = await fetch(url, {credentials:'same-origin', cache:'no-store', ...(body ? {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})});
    const text = await response.text(); let data;
    try { data = JSON.parse(text); } catch { throw new Error(`服务暂时不可用（HTTP ${response.status}），请稍后核对任务`); }
    if (!response.ok) {
      const error = new Error(data.error || data.detail || data.message || `HTTP ${response.status}`);
      error.status = response.status;
      error.rejected = response.status >= 400 && response.status < 500 && response.status !== 408;
      error.castRequired = data.code === 'cast_check_required' || Boolean(data.cast_check);
      throw error;
    }
    return data;
  };
  const controls = () => {
    actions.querySelectorAll('button').forEach(button => button.disabled = busy || loading || !episodes.value);
    episodes.disabled = loading || busy;
    resolveCast.disabled = loading || busy;
  };
  const load = async () => {
    const data = await request(`/api/projects/${encodeURIComponent(project)}/creative-state`);
    state = data.creative_state; const selected = episodes.value; episodes.replaceChildren();
    const flow=state.settings?.zhongmeng_v341_flow||{};
    actions.querySelectorAll('[data-flow-kind]').forEach(button=>{
      const kind=button.dataset.flowKind;
      button.hidden=kind==='package'?flow.station_mode!=='package':kind==='positioning'||kind==='positioning_batch'?flow.station_mode==='none':!flow[kind==='qc'?'sb_show_qc':'sb_show_state_lock'];
    });
    Object.keys(state.settings?.zhongmeng_v341_episodes || {}).sort((a,b) => +a - +b).forEach(ep => {
      const record=state.settings.zhongmeng_v341_episodes[ep];
      if(!record?.shots?.length&&!record?.scenes?.length)return;
      const option = document.createElement('option'); option.value = ep; option.textContent = `第 ${ep} 集`; episodes.append(option);
    });
    if ([...episodes.options].some(o => o.value === selected)) episodes.value = selected;
    render();
    controls();
  };
  const render = () => {
    report.replaceChildren();
    if (!episodes.value) { notice.textContent = '当前项目尚无新版逐镜数据，请先生成或迁移分镜。'; return; }
    if (!busy) notice.textContent = '';
    const native = state.settings?.zhongmeng_v341_episodes?.[episodes.value];
    const castSkipped = state.settings?.zhongmeng_v341_cast?.[episodes.value]?.skipped;
    const castPending = Boolean(native?.cast_check) && !castSkipped;
    resolveCast.hidden = !castPending;
    const stage = document.createElement('p'); stage.textContent = castPending ? '拆镜已完成，台词人物待核对。核对通过后仅继续站位，已有镜头保留。' : native?.stations ? '本集已有站位规划；重新规划会使用当前保存的镜头。站位图片请到下方生成或查看。' : '拆镜已完成，站位尚未生成。标注站位保留已有镜头，只生成站位规划。'; report.append(stage);
    const reviews = state.settings?.zhongmeng_v341_reviews?.[episodes.value] || {};
    Object.entries(reviews).forEach(([kind, data]) => {
      const section = document.createElement('section'); section.style.marginTop = '24px';
      const title = document.createElement('h3'); title.textContent = kind === 'qc' ? '质检报告' : '状态锁定报告'; section.append(title);
      const choices = [];
      if (kind === 'qc') {
        const summary = document.createElement('p'); summary.textContent = typeof data.summary === 'string' ? data.summary : JSON.stringify(data.summary || ''); section.append(summary);
        (data.patches || []).forEach((patch, index) => {
          const label = document.createElement('label'); label.style.cssText = 'display:block;padding:10px 0';
          const check = document.createElement('input'); check.type = 'checkbox'; check.checked = true;
          label.append(check, document.createTextNode(` 镜号 ${patch.shot ?? '新增资产'}：${patch.issue || patch.op} · ${patch.field || ''} ${typeof patch.value === 'string' ? patch.value : JSON.stringify(patch.value ?? patch.new_shot ?? '')}`));
          choices.push([check,index]); section.append(label);
        });
        if (data.invalid?.length) { const warning = document.createElement('p'); warning.textContent = `${data.invalid.length} 项无法解析，未纳入修复：${JSON.stringify(data.invalid)}`; section.append(warning); }
      } else {
        const preview = document.createElement('pre'); preview.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
        preview.textContent = data.reason || (typeof data.preview === 'string' ? data.preview : JSON.stringify(data.preview,null,2)); section.append(preview);
      }
      if (data.status === 'pending' && !data.skipped) {
        const apply = document.createElement('button'); apply.className = 'primary-btn'; apply.textContent = kind === 'qc' ? '应用选中的修复' : '应用状态锁定';
        apply.onclick = async () => {
          if (busy) return; busy = true; controls(); apply.disabled = true;
          try {
            await request('/api/creation/workflows/storyboard-review/apply', {project_id:project, episode:+episodes.value,
              kind, expected_revision:state.revision, selected:choices.filter(([c]) => c.checked).map(([,i]) => i)});
            notice.textContent = '已保存到项目，刷新分镜页面后查看最新内容。'; await load();
          } catch (error) { notice.textContent = error.message; }
          finally { busy = false; controls(); apply.disabled = false; }
        }; section.append(apply);
      } else if (data.status === 'applied') { const done = document.createElement('p'); done.textContent = '已应用'; section.append(done); }
      report.append(section);
    });
  };
  const poll = async task => {
    busy = true; controls();
    try {
      const result = await request(`/api/creation/workflows/tasks/${encodeURIComponent(task.id)}`);
      if (['done','failed','cancelled'].includes(result.status)) {
        setTask(result.status === 'failed' ? {...task, failed:true} : null); busy = false; controls();
        await load();
        retry.hidden = result.status !== 'failed'; retry.disabled = false;
        reconcile.hidden = true;
        const waitingCast = result.result?.workflow_status === 'awaiting_cast_review' || Boolean(result.result?.cast_check || result.result?.v341?.cast_check);
        if (waitingCast) { retry.hidden=true; resolveCast.hidden=false; notice.textContent='拆镜已完成，人物核对通过后可继续站位；本次尚未生成站位图片。'; }
        else notice.textContent = result.status === 'done' ? (task.kind === 'positioning' ? '站位规划已保存；站位图片请到下方生成或查看。' : '报告已生成，请查看后应用。') : (result.error || result.progress || '任务未完成');
        return;
      }
      notice.textContent = result.progress || '任务正在后台运行，可关闭窗口，重新打开后继续核对。';
    } catch (error) { notice.textContent = `${error.message}，任务记录已保留，正在重新核对。`; }
    timer = setTimeout(() => poll(task), 2500);
  };
  const showBatch = result => {
    const rows = Object.entries(result.episodes || {}).sort(([a], [b]) => +a - +b);
    if (!rows.length) throw new Error('未收到批次集数');
    const counts = {queued:0, running:0, done:0, failed:0, cancelled:0};
    const issues = [];
    for (const [episode, row] of rows) {
      const status = Object.hasOwn(counts, row.status) ? row.status : 'running';
      counts[status] += 1;
      if (status === 'failed' || status === 'cancelled') {
        const item = document.createElement('li');
        const detail = row.detail || row.error || (status === 'failed' ? '规划失败，原规划已保留' : '已取消');
        item.textContent = `第 ${episode} 集：${detail}${row.cast_check && !detail.includes('人物核对') ? '。请在本集处理人物核对。' : ''}`;
        issues.push(item);
      }
    }
    const finished = counts.queued + counts.running === 0;
    const summary = `全集站位${finished ? '规划已结束' : '规划中'}（${rows.length} 集）：成功 ${counts.done}，失败 ${counts.failed}，已取消 ${counts.cancelled}，规划中 ${counts.running}，待规划 ${counts.queued}。`;
    const message = finished && counts.done ? `${summary}点「生成站位图」可用新规划生图。` : summary;
    if (batchSummary.textContent !== message) batchSummary.textContent = message;
    batchIssues.replaceChildren(...issues);
    batchIssues.hidden = !issues.length;
    batchReport.hidden = false;
    return finished;
  };
  const pollBatch = async task => {
    if (batchPolling) return;
    batchPolling = true;
    clearTimeout(timer);
    busy = true;
    controls();
    try {
      const result = await request(batchUrl, {action:'status', project_id:project, batch_id:task.id});
      if (result.batch_id !== task.id) throw new Error('返回的批次编号不匹配');
      notice.textContent = '';
      reconcile.hidden = true;
      if (showBatch(result)) {
        if (!task.finished) {
          try { setBatch({...task, finished:true}); } catch {} // The accepted batch ID is enough to recover status.
          try { await load(); }
          catch { notice.textContent = '请刷新分镜页面查看最新的站位规划。'; }
        }
        busy = false;
        controls();
        return;
      }
    } catch (error) {
      if (task.finished) {
        busy = false;
        controls();
        showReconcile('batch');
        notice.textContent = `${error.message}。请重新核对批次。`;
        return;
      }
      notice.textContent = `${error.message}。正在重新核对批次。`;
    } finally { batchPolling = false; }
    timer = setTimeout(() => pollBatch(task), 2500);
  };
  const submitBatch = async pending => {
    const result = await request(batchUrl, {action:'start', project_id:project, batch_id:pending.key, positioning_only:true});
    if (result.batch_id !== pending.key) throw new Error('未收到对应的批次编号');
    pending.id = result.batch_id;
    setBatch(pending);
    reconcile.hidden = true;
    pollBatch(pending);
  };
  const batchSubmitError = (error, pending) => {
    if (error.rejected && error.status !== 409) {
      try { if (readBatch()?.key === pending.key) setBatch(null); } catch {}
      busy = false;
      controls();
      reconcile.hidden = true;
      notice.textContent = error.message;
    } else {
      showReconcile('batch');
      notice.textContent = `${error.message}。提交结果未确认，请用原批次编号核对。`;
    }
  };
  const submitPending = async pending => {
    retry.hidden = true;
    const route = {qc:'qc', state_lock:'state-lock', positioning:'positioning'}[pending.kind];
    if (!route) throw new Error('未知任务类型，请核对任务记录');
    const result = await request(`/api/creation/workflows/storyboard-${route}`, {
      project_id:project, episode:pending.episode, idempotency_key:pending.key});
    if (!result.task_id) throw new Error('未返回任务编号');
    pending.id = result.task_id; setTask(pending); reconcile.hidden = true; clearTimeout(timer); poll(pending);
  };
  retry.onclick = async () => {
    const failed = readTask();
    if (busy || retry.disabled || !failed?.failed) return;
    busy = true; controls(); retry.disabled = true;
    const pending = {kind:failed.kind, episode:failed.episode, key:crypto.randomUUID()}; setTask(pending);
    try { await submitPending(pending); }
    catch (error) {
      if (error.rejected) { setTask(error.castRequired ? null : {...pending,failed:true}); busy=false; controls(); retry.hidden=error.castRequired; retry.disabled=false; reconcile.hidden=true; resolveCast.hidden=!error.castRequired; }
      else { showReconcile('single'); }
      notice.textContent=error.message;
    }
  };
  reconcile.onclick = async () => {
    const pending = reconcileBatch ? readBatch() : readTask(); if (!pending || loading) return;
    reconcile.disabled = true;
    try {
      if (pending.kind === 'positioning_batch') {
        if (pending.id) await pollBatch(pending);
        else await submitBatch(pending);
      } else if (pending.id) poll(pending);
      else await submitPending(pending);
    } catch (error) {
      if (pending.kind === 'positioning_batch') batchSubmitError(error, pending);
      else notice.textContent = `${error.message}；保留原请求编号，可稍后再次核对。`;
    }
    finally { reconcile.disabled = false; }
  };
  ['positioning','qc','state_lock'].forEach(kind => {
    const button = document.createElement('button'); button.className = 'primary-btn'; button.textContent = {positioning:'重新提取本集站位图规划', qc:'生成质检报告', state_lock:'生成状态锁定'}[kind];
    button.dataset.flowKind=kind;
    button.onclick = async () => {
      if (busy || loading || !episodes.value) return;
      if(kind==='positioning' && state.settings?.zhongmeng_v341_episodes?.[episodes.value]?.stations && !confirm('重新提取第 '+episodes.value+' 集站位规划？保留分镜和对白，成功后更新站位规划；不会自动生成图片。此操作按文本任务规则计费。'))return;
      busy = true; controls();
      const pending = {kind, episode:+episodes.value, key:crypto.randomUUID()}; setTask(pending);
      try {
        await submitPending(pending);
      } catch (error) {
        if (error.rejected) {
          setTask(null); busy = false; controls(); reconcile.hidden = true;
          resolveCast.hidden = !error.castRequired;
          notice.textContent = error.message; return;
        }
        showReconcile('single');
        notice.textContent = `${error.message}。提交结果未确认，已保留请求编号，请核对后恢复。`;
        // Do not unlock and mint another request key after an uncertain submit.
      }
    }; actions.append(button);
  });
  const batch = document.createElement('button');
  batch.type = 'button'; batch.className = 'ghost-btn'; batch.textContent = '全集站位重新规划';
  batch.dataset.flowKind = 'positioning_batch'; batch.hidden = true;
  batch.onclick = async () => {
    if (busy || loading || !episodes.value) return;
    const previous = readBatch();
    if (previous && !previous.finished) {
      if (previous.id) pollBatch(previous);
      else {
        busy = true;
        controls();
        showReconcile('batch');
        notice.textContent = '上次全集规划提交结果未确认，请核对原批次。';
      }
      return;
    }
    const eligible = Object.entries(state.settings?.zhongmeng_v341_episodes || {})
      .filter(([episode, record]) => /^[0-9]+$/.test(episode) && +episode > 0 && record?.shots?.length).length;
    if (!eligible) { notice.textContent = '当前项目尚无已保存的逐镜分镜可用于规划。'; return; }
    if (!confirm(`重新规划项目中已保存逐镜分镜的 ${eligible} 集？规划按文本任务规则计费，完成后请手动点击「生成站位图」。`)) return;
    const pending = {kind:'positioning_batch', key:crypto.randomUUID()};
    try { setBatch(pending); }
    catch { notice.textContent = '浏览器未能保存批次编号。请允许本站使用浏览器存储后再提交。'; return; }
    busy = true;
    controls();
    batchReport.hidden = true;
    retry.hidden = true;
    reconcile.hidden = true;
    notice.textContent = '正在提交全集站位规划…';
    try { await submitBatch(pending); }
    catch (error) { batchSubmitError(error, pending); }
  };
  actions.querySelector('[data-flow-kind="positioning"]').after(batch);
  resolveCast.onclick = async () => {
    if (busy || !episodes.value) return;
    if (!window.workflowResolveCast) { notice.textContent='请先使用分镜页的“人物核对”，完成后再标注站位。'; return; }
    const ep = +episodes.value;
    let handedOff = false;
    busy=true; controls();
    try {
      const resolved = await window.workflowResolveCast(ep, {returnDetails:true});
      if(resolved?.resumed_batch_id){await load();notice.textContent='人物核对已处理，原批次已继续；请查看批次进度，无需重复提交站位。';return;}
      if (!resolved) { notice.textContent='已有镜头保留，请处理人物核对后继续站位。'; return; }
      await load(); episodes.value=String(ep); render();
      busy=false; controls();
      const positioningButton=actions.querySelector('[data-flow-kind="positioning"]');
      if(positioningButton&&!positioningButton.hidden){handedOff=true;positioningButton.click();}
    } catch (error) { notice.textContent=error.message; }
    finally { if(!handedOff){busy=false; controls();} }
  };
  const exportPackage = document.createElement('button');
  exportPackage.className='ghost-btn';exportPackage.textContent='导出本集站位生图包';exportPackage.dataset.flowKind='package';
  exportPackage.onclick=async()=>{
    if(busy||!episodes.value)return;
    busy=true;controls();notice.textContent='正在整理本集参考图和提示词…';
    try{
      const response=await fetch('/api/creation/workflows/station-package',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({project_id:project,episode:+episodes.value})});
      if(!response.ok){let data;try{data=await response.json();}catch{throw new Error('导出响应异常，请稍后重试');}throw new Error(data.error||data.detail||'导出失败');}
      if(!(response.headers.get('content-type')||'').includes('application/zip'))throw new Error('未收到工程包，请重新登录后核对');
      const blob=await response.blob();if(!blob.size)throw new Error('工程包为空');
      const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`第${episodes.value}集-站位图包.zip`;
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      notice.textContent='站位生图包已下载，按包内编号图片和提示词使用。';
    }catch(error){notice.textContent=error.message;}
    finally{busy=false;controls();}
  };actions.append(exportPackage);
  episodes.onchange = render;
  entry.onclick = async () => {
    heading.textContent='站位规划与分镜质检';
    dialog.showModal(); notice.textContent = '正在读取项目…';
    loading = true;
    controls();
    try { await load(); const task = readTask(); const savedBatch = readBatch();
      if (savedBatch && !savedBatch.finished) {
        if (savedBatch.id) pollBatch(savedBatch);
        else { busy = true; showReconcile('batch'); notice.textContent = '上次全集规划提交结果未确认，请核对原批次。'; }
      }
      else if (task?.failed) { busy=false; controls(); retry.hidden=!resolveCast.hidden; retry.disabled=false; reconcile.hidden=true; notice.textContent=resolveCast.hidden?'上次生成未完成，现有镜头已保留。可重试该步骤。':'拆镜已完成，请核对人物后继续站位；已有镜头保留。'; } else if (task?.id) { clearTimeout(timer); poll(task); }
      else if (task) { busy = true; showReconcile('single'); notice.textContent = '上次提交结果未确认，请核对后台任务，避免重复扣费。'; }
      else if (savedBatch?.id) pollBatch(savedBatch);
    } catch (error) { notice.textContent = error.message; }
    finally { loading = false; controls(); }
  };
  reextract.onclick=async()=>{
    await entry.onclick();heading.textContent='重新提取站位图';
    const action=actions.querySelector('[data-flow-kind="positioning"]');
    if(action&&!action.hidden&&!action.disabled)action.focus();
  };
})();
