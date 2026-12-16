(() => {
  "use strict";

  const button = document.getElementById("workflowNewProjectButton");
  if (!button || button.dataset.workflowNewProjectBound === "true") return;

  const pageTargets = Object.freeze({
    novel: "/novel",
    script: "/script",
    assets: "/asset-gen",
    "asset-gen": "/asset-gen",
    storyboard: "/storyboard",
  });
  const targetPath = pageTargets[String(button.dataset.workflowPage || "").trim()];
  if (!targetPath) return;

  button.dataset.workflowNewProjectBound = "true";

  function createIndependentProject(name) {
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", "/api/projects", true);
      request.withCredentials = true;
      request.timeout = 30000;
      request.setRequestHeader("Content-Type", "application/json");
      request.onload = () => {
        let data = {};
        try { data = JSON.parse(request.responseText || "{}"); } catch {}
        if (request.status < 200 || request.status >= 300) {
          reject(new Error(data.detail || data.error || "项目创建失败"));
          return;
        }
        const projectId = String(data.project_id || data.id || "").trim();
        if (!projectId) {
          reject(new Error("服务未返回新项目编号"));
          return;
        }
        resolve(projectId);
      };
      request.onerror = () => reject(new Error("项目创建失败，请检查网络后重试"));
      request.ontimeout = () => reject(new Error("项目创建超时，请稍后重试"));
      request.send(JSON.stringify({ name, request_id: 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10) }));
    });
  }

  button.addEventListener("click", async event => {
    // This capture listener owns workflow project creation. Stop the legacy
    // pathname-derived handler so a delayed click can never fall through to
    // the home route while the new project is being opened.
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (button.disabled) return;

    const proposed = window.prompt("请输入新项目名称", "未命名项目");
    if (proposed === null) return;
    const name = String(proposed || "").trim().slice(0, 48) || "未命名项目";
    const originalText = button.textContent;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "正在新建…";

    try {
      const projectId = await createIndependentProject(name);
      const next = new URL(targetPath, location.origin);
      next.searchParams.set("projectId", projectId);
      location.assign(`${next.pathname}${next.search}`);
    } catch (error) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.textContent = originalText;
      const message = error instanceof Error ? error.message : "项目创建失败";
      if (typeof window.showToast === "function") window.showToast(message, 3000);
      else window.alert(message);
    }
  }, true);
})();

// Compatibility entry for servers still holding the previous asset template.
(() => {
  function installStationBatchEntry() {
    const all = document.getElementById('genAllBtn');
    if (!all || document.getElementById('genStationImagesBtn')) return;
    const button = document.createElement('button');
    button.id = 'genStationImagesBtn'; button.className = all.className;
    button.textContent = '批量生成站位图';
    button.onclick = async () => {
      if (all.disabled) return;
      button.disabled = true;
      try {
        await all.onclick();
        const type = document.getElementById('batchGenType');
        if (type && document.getElementById('batchGenModal').style.display === 'flex') {
          type.value = '人物站位';
          type.dispatchEvent(new Event('change', {bubbles:true}));
        }
      } finally {button.disabled = false;}
    };
    all.after(button);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installStationBatchEntry);
  else installStationBatchEntry();
})();

// Live compatibility for cached asset templates; new templates already include this fix.
document.addEventListener('DOMContentLoaded', () => {
  if (typeof buildPositioningCardHtml !== 'function' || typeof window.unlinkedStationCharacters === 'function') return;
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


  const originalCard = buildPositioningCardHtml;
  buildPositioningCardHtml = function(item, tc, st) {
    const linkHtml = unlinkedStationCharacters(item).map(name => `
      <label style="display:block;color:#fbbf24;margin:6px 0">${escHtml(name)} 尚未关联人物图
        <select class="ag-link-character" data-name="${escHtml(name)}" style="display:block;width:100%;margin-top:4px">
          <option value="">选择对应的已生成人物（保存为别名）</option>
          ${assets.filter(row => row.type === '人物' && row.asset_id && row.image_url).map(row => `<option value="${escHtml(row.id)}">${escHtml(row.name)}</option>`).join('')}
        </select>
      </label>`).join('');

    return originalCard(item, tc, st) + '<div style="padding:12px">' + linkHtml + '</div>';
  };
  const originalRender = renderGrid;
  renderGrid = function() {syncGeneratedReferenceLibrary(); return originalRender.apply(this, arguments);};
  renderGrid();
});
