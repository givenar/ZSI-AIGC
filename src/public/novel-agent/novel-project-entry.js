(() => {
  'use strict';
  if (window.__DREAMMAN_NOVEL_PROJECT_ENTRY__) return;
  window.__DREAMMAN_NOVEL_PROJECT_ENTRY__ = true;
  const path = location.pathname.replace(/\/$/, '') || '/';
  const projects = ['/projects', '/projects-local.html'].includes(path)
    && new URLSearchParams(location.search).get('view') === 'novel';
  const novel = path === '/novel';
  if (!projects && !novel) return;
  const currentAccount = () => String(window.DreammanAccountScope?.account?.()?.id || '');
  let bookIds = new Set(), accountId = currentAccount(), revision = 0, controller, scheduled = false;

  function removeContinueLinks() {
    document.querySelectorAll('[data-novel-agent-continue]').forEach(link => link.remove());
  }
  function updateCards() {
    if (currentAccount() !== accountId) {
      bookIds.clear();
      removeContinueLinks();
      return;
    }
    document.querySelectorAll('.novel-project-card').forEach(card => {
      const original = card.querySelector('a.project-open');
      if (!original) return;
      let id;
      try {
        const url = new URL(original.getAttribute('href'), location.origin);
        if (url.origin !== location.origin || url.pathname !== '/novel') return;
        id = url.searchParams.get('projectId');
      } catch (_) { return; }
      const existing = card.querySelector('[data-novel-agent-continue]');
      if (!id || !bookIds.has(id)) { existing?.remove(); return; }
      if (existing) return;
      const actions = card.querySelector('.project-actions');
      if (!actions) return;
      const link = document.createElement('a');
      link.className = 'project-open project-video-open';
      link.dataset.novelAgentContinue = id;
      link.href = '/novel-studio?projectId=' + encodeURIComponent(id);
      link.textContent = '继续创作';
      link.setAttribute('aria-label', '继续小说创作对话');
      link.addEventListener('click', event => {
        event.stopPropagation();
        if (currentAccount() !== accountId || !bookIds.has(id)) event.preventDefault();
      });
      actions.insertBefore(link, actions.querySelector('.project-delete'));
    });
  }
  function scheduleCards() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; updateCards(); });
  }
  async function loadBooks() {
    const ticket = ++revision;
    controller?.abort();
    const request = new AbortController();
    controller = request;
    bookIds.clear();
    removeContinueLinks();
    try {
      if (window.DreammanAccountScope?.whenReady) await window.DreammanAccountScope.whenReady();
      if (ticket !== revision) return;
      const owner = currentAccount();
      accountId = owner;
      const response = await fetch('/api/novel-agent/books', {credentials:'same-origin', cache:'no-store', signal:request.signal});
      const result = await response.json();
      if (ticket !== revision || owner !== currentAccount() || !response.ok || result?.ok === false) return;
      bookIds = new Set((Array.isArray(result?.books) ? result.books : [])
        .map(book => typeof book?.project_id === 'string' ? book.project_id : '')
        .filter(id => id && id.length <= 160));
      updateCards();
    } catch (_) { /* The original project and import controls remain usable. */ }
  }
  function mount() {
    if (!document.getElementById('novelWritingEntry')) {
      const container = projects ? document.querySelector('.toolbar') : document.querySelector('.novel-page .workspace-intro');
      if (container) {
        const link = document.createElement('a');
        link.id = 'novelWritingEntry';
        link.href = '/novel-studio';
        link.className = projects ? 'new-project-button' : 'ghost-btn';
        link.textContent = '创作小说 ↗';
        link.setAttribute('aria-label', '进入小说创作对话');
        container.appendChild(link);
      }
    }
    if (!projects) return;
    const grid = document.getElementById('projectGrid') || document.body;
    new MutationObserver(scheduleCards).observe(grid, {childList:true, subtree:true});
    window.addEventListener('dreamman:session', () => { void loadBooks(); });
    void loadBooks();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
  else mount();
})();
