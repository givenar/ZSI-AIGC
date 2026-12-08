(() => {
  const pending = new Map();
  const cache = new Map();
  const webJob = value => /^job_[a-f0-9]{32}$/i.test(String(value || ''));
  const keyFor = (jobId, projectId) => String(projectId) + '/' + jobId;
  function url(jobId, projectId, action) {
    if (!webJob(jobId) || !String(projectId || '').trim()) throw new Error('原任务或项目编号缺失');
    return '/api/media/tasks/' + encodeURIComponent(jobId) + '/' + action + '?projectId=' + encodeURIComponent(projectId);
  }
  async function json(path, options) {
    const response = await fetch(path, {cache:'no-store', credentials:'same-origin',
      signal:AbortSignal.timeout(8000), ...options});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(String(data.detail || data.error || '暂时无法确认原任务状态'));
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function read(jobId, projectId, {force=false} = {}) {
    const path = url(jobId, projectId, 'generation-control');
    const key = keyFor(jobId, projectId);
    const ongoing = cache.get(key);
    if (ongoing?.promise && !force) return ongoing.promise;
    if (!force && ongoing?.until > Date.now()) return Promise.resolve(ongoing.data);
    const entry = {};
    entry.promise = json(path).then(data => {
      if (String(data.local_job_id || data.task_id || '') !== jobId) throw new Error('返回的原任务编号不一致');
      if (cache.get(key) === entry) cache.set(key, {data, until:Date.now()+12000});
      return data;
    }).catch(error => {
      if (cache.get(key) === entry) cache.set(key, {data:null, until:Date.now()+8000});
      throw error;
    });
    if (cache.size >= 300) cache.delete(cache.keys().next().value);
    cache.set(key, entry);
    return entry.promise;
  }
  function cancel(jobId, projectId, {assetId='', legacy=false} = {}) {
    const key = keyFor(jobId, projectId);
    if (pending.has(key)) return pending.get(key);
    const scopedPath = url(jobId, projectId, 'cancel-generation');
    const path = legacy
      ? '/api/tasks/' + encodeURIComponent(jobId) + '/cancel?projectId=' + encodeURIComponent(projectId)
      : scopedPath;
    const request = (async () => {
      try {
        const body = assetId ? {project_id:projectId, asset_id:assetId} : {project_id:projectId};
        const data = await json(path, {method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify(body)});
        if (legacy ? data.ok === true : data.cancelled === true && data.status === 'cancelled' &&
            String(data.local_job_id || data.task_id || '') === jobId) return data;
        throw new Error('取消结果暂未确认');
      } catch (error) {
        const state = await read(jobId, projectId, {force:true}).catch(() => null);
        if (state?.status === 'cancelled') return state;
        throw error;
      } finally {
        cache.delete(key);
      }
    })().finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }
  window.DreammanGenerationControl = Object.freeze({webJob, read, cancel});
})();
