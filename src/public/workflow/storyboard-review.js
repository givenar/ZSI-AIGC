(() => {
  // 「重新提取站位图」弹窗。
  // 旧版是从梦漫 v3.4.1 整套搬来的脚本，只认 zhongmeng_v341_episodes（梦漫字段），
  // 且提交到我方并不存在的 storyboard-positioning 接口 —— 在我方环境里必然报
  // 「当前项目尚无新版逐镜数据」且按钮点了 404。
  // 现改为读取我方真实数据源（na_storyboards 的分镜集数），并接我方已接好的
  // /api/extract-positioning 通道（与资产页「识别站位图」同一条链路），全局生效。
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const toolbar = document.querySelector('.storyboard-action-strip');
  if (!project || !toolbar) return;

  const reextract = document.createElement('button');
  reextract.type = 'button'; reextract.className = 'ghost-btn';
  reextract.textContent = '重新提取站位图'; reextract.id = 'reextractStationPlan';
  toolbar.append(reextract);

  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'width:min(560px,90vw);max-height:85vh;background:var(--panel,#f5f0e7);color:var(--text,#222);border:1px solid var(--line,#aaa);border-radius:12px;padding:24px';
  const heading = document.createElement('h2'); heading.textContent = '重新提取站位图';
  const close = document.createElement('button'); close.textContent = '关闭'; close.className = 'ghost-btn';
  const explanation = document.createElement('p');
  explanation.textContent = '按当前剧本重新规划站位图。规划完成后，请到资产页点击「生成图片」生成站位图。';
  const episodeRow = document.createElement('div');
  episodeRow.style.cssText = 'display:flex;align-items:center;gap:10px;margin:16px 0';
  const label = document.createElement('label'); label.textContent = '集数：';
  const episodes = document.createElement('select'); episodes.setAttribute('aria-label', '选择集数');
  const allEp = document.createElement('option'); allEp.value = 'all'; allEp.textContent = '全部分镜集数';
  episodes.append(allEp);
  episodeRow.append(label, episodes);
  const actions = document.createElement('div'); actions.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;margin:16px 0';
  const startBtn = document.createElement('button'); startBtn.type = 'button'; startBtn.className = 'primary-btn';
  startBtn.textContent = '重新提取站位图规划';
  const notice = document.createElement('p'); notice.setAttribute('role', 'status');
  const progress = document.createElement('div'); progress.style.cssText = 'margin-top:12px;font-size:13px;color:var(--muted,#888)';
  close.onclick = () => dialog.close();
  dialog.append(heading, close, explanation, episodeRow, actions, notice, progress);
  document.body.append(dialog);
  actions.append(startBtn);

  let busy = false, timer = null, stateLoaded = false;

  const request = async (url, body) => {
    const response = await fetch(url, {
      credentials: 'same-origin', cache: 'no-store',
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { throw new Error(`服务暂时不可用（HTTP ${response.status}）`); }
    if (!response.ok || (data && data.ok === false)) throw new Error(data?.error || `HTTP ${response.status}`);
    return data;
  };
  const controls = () => { startBtn.disabled = busy || !stateLoaded; episodes.disabled = busy || !stateLoaded; };

  // 从我方真实分镜（na_storyboards.episodes）读取有分镜内容的集数。
  // GET /api/storyboard 返回 {ok, episodes:{ "1":[block,...], ... }, ...}。
  const loadEpisodes = async () => {
    stateLoaded = false; controls();
    notice.textContent = '正在读取分镜数据…';
    try {
      const data = await request('/api/storyboard');
      const doc = data.episodes || {};
      const nums = Object.keys(doc).filter(k => /^\d+$/.test(k) && Array.isArray(doc[k]) && doc[k].length)
        .map(Number).sort((a, b) => a - b);
      episodes.replaceChildren(allEp);
      nums.forEach(n => { const o = document.createElement('option'); o.value = String(n); o.textContent = `第 ${n} 集`; episodes.append(o); });
      if (!nums.length) {
        notice.textContent = '当前项目尚无分镜内容，请先到分镜页生成分镜。';
        controls(); return;
      }
      stateLoaded = true;
      notice.textContent = '';
      progress.textContent = `检测到 ${nums.length} 集分镜，可重新规划站位。`;
    } catch (e) {
      notice.textContent = `读取分镜失败：${e.message}`;
    } finally { controls(); }
  };

  // 我方 /api/extract-positioning 是全剧重提（buildStationAssets 全剧重建），
  // 选集只作为聚焦说明写进请求，不改变全剧重提的本质。
  const poll = async genId => {
    try {
      const data = await request(`/api/extract-positioning/status?gen_id=${encodeURIComponent(genId)}`);
      const state = data.state || data.status;
      if (data.error) { busy = false; controls(); notice.textContent = `规划失败：${data.error}`; return; }
      if (state === 'done') {
        busy = false; controls(); clearTimeout(timer);
        notice.textContent = '站位规划已更新；请到资产页点击「生成图片」生成站位图。';
        progress.textContent = `已生成 ${data.station_count || (data.assets || []).length || 0} 个站位。`;
        try { window.dispatchEvent(new CustomEvent('north:station-planned')); } catch (_) {}
        return;
      }
      if (state === 'failed') { busy = false; controls(); clearTimeout(timer); notice.textContent = '规划失败，请重试或查看服务日志。'; return; }
      progress.textContent = data.message ? `${data.phase || ''} ${data.message}` : '后台规划中…';
      notice.textContent = '规划在后台运行，可关闭窗口；重新打开会继续显示进度。';
    } catch (e) {
      progress.textContent = `进度查询异常：${e.message}，正在重试…`;
    }
    timer = setTimeout(() => poll(genId), 2000);
  };

  const submit = async () => {
    if (busy || !stateLoaded) return;
    busy = true; controls(); notice.textContent = '正在提交站位规划任务…'; progress.textContent = '';
    try {
      const ep = episodes.value;
      const body = ep === 'all' ? {} : { episodes: [Number(ep)] };
      const data = await request('/api/extract-positioning', body);
      if (!data.gen_id) throw new Error('未返回任务编号');
      notice.textContent = '任务已提交，正在规划…';
      clearTimeout(timer);
      poll(data.gen_id);
    } catch (e) {
      busy = false; controls(); notice.textContent = `提交失败：${e.message}`;
    }
  };
  startBtn.onclick = submit;

  reextract.onclick = () => {
    dialog.showModal();
    notice.textContent = ''; progress.textContent = '';
    loadEpisodes();
  };
})();
