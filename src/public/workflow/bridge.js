(() => {
  "use strict";

  const accountId = document.querySelector('meta[name="workflow-account-id"]')?.content || "";
  // 该脚本在 head 中先于服务端注入的项目引导脚本执行，meta 此刻可能还是占位符。
  // 用可变值 + 事件刷新，确保后续 fetch / 链接改写使用的是真实项目 id。
  let projectId = document.querySelector('meta[name="workflow-project-id"]')?.content || "";
  // 无 projectId 直接打开页面时，服务端用 __AUTO__ 占位，真正的 id 由引导脚本异步创建。
  // 若在这里把占位符当成真实 id，会给所有 /api 请求（含会话接口）加上
  // ?projectId=__AUTO__，后端归属校验返回 404，连带会话接口一起失败。
  if (!projectId || projectId === '__AUTO__' || projectId === '__PROJECT_ID__') projectId = "";
  function refreshProjectId(detail) {
    const meta = document.querySelector('meta[name="workflow-project-id"]')?.content || "";
    const query = new URLSearchParams(location.search);
    const next = detail?.projectId || query.get('projectId') || query.get('project_id') || meta || "";
    if (!next || next === '__AUTO__' || next === '__PROJECT_ID__') return;
    projectId = next;
    window.workflowProjectId = next;
  }
  window.addEventListener('na:project-id-ready', (event) => refreshProjectId(event.detail), true);
  document.addEventListener('DOMContentLoaded', () => refreshProjectId(), true);
  const sourceMode = document.querySelector('meta[name="workflow-source-mode"]')?.content === "true";
  const workflowPaths = new Set(["/novel", "/script", "/asset-gen", "/storyboard"]);
  const projectPaths = new Set(["/", ...workflowPaths]);

  function withProject(input) {
    if (!projectId || typeof input !== "string") return input;
    const url = new URL(input, location.origin);
    if (url.origin !== location.origin) return input;
    if (url.pathname.startsWith("/api/") || projectPaths.has(url.pathname)) {
      if (!url.searchParams.has("projectId")) url.searchParams.set("projectId", projectId);
      if (sourceMode && workflowPaths.has(url.pathname) && !url.searchParams.has("source")) {
        url.searchParams.set("source", "1");
      }
      return `${url.pathname}${url.search}${url.hash}`;
    }
    return input;
  }

  // Inline workflow scripts sometimes navigate with location.href instead of an
  // anchor. Expose the same project-scoping rule so those transitions never
  // silently fall back to another project's workspace.
  window.workflowWithProject = withProject;
  window.workflowAccountId = accountId;
  window.workflowProjectId = projectId;
  window.workflowStorageKey = (key) => [
    "dreamman-workflow-v1",
    encodeURIComponent(accountId || "missing-account"),
    encodeURIComponent(projectId || "missing-project"),
    encodeURIComponent(String(key || "workflow")),
  ].join(":");

  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const requestUrl = typeof input === "string" ? withProject(input) : input;
    const next = { ...init };
    const contentType = new Headers(next.headers || {}).get("content-type") || "";
    if (projectId && typeof next.body === "string" && contentType.includes("application/json")) {
      try {
        const parsed = JSON.parse(next.body);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && !Object.hasOwn(parsed, "projectId")) {
          parsed.projectId = projectId;
          next.body = JSON.stringify(parsed);
        }
      } catch {
        // Leave non-JSON bodies untouched even if a caller set the wrong header.
      }
    }
    return nativeFetch(requestUrl, next);
  };

  if (window.EventSource) {
    const NativeEventSource = window.EventSource;
    window.EventSource = new Proxy(NativeEventSource, {
      construct(Target, args) {
        const [url, options] = args;
        return new Target(withProject(String(url)), options);
      },
    });
  }

  document.addEventListener("click", (event) => {
    const anchor = event.target.closest("a[href]");
    if (!anchor) return;
    const url = new URL(anchor.href, location.origin);
    if (url.origin !== location.origin) return;
    if (projectPaths.has(url.pathname) && projectId) {
      anchor.href = withProject(`${url.pathname}${url.search}${url.hash}`);
      return;
    }
    if (!sourceMode && url.pathname === "/config") {
      event.preventDefault();
      location.href = `/${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}#config`;
    }
  }, true);

  document.addEventListener("DOMContentLoaded", () => {
    const button = document.getElementById("workflowNewProjectButton");
    if (!button) return;
    button.addEventListener("click", () => {
      location.href = "/projects-local.html?view=novel&new=1&from=workflow";
    });
  });

  // 顶栏项目名：把硬编码的「未命名视频项目」换成当前打开项目的真实名称。
  // 所有工作流页（novel/script/asset-gen/storyboard）共用这一份 bridge，统一在此处理。
  document.addEventListener("DOMContentLoaded", () => {
    if (!projectId) return;
    const nav = document.querySelector('a.nav-project[title="项目管理"]');
    if (!nav) return;
    fetch(`/api/projects/${encodeURIComponent(projectId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((project) => {
        const name = String(project?.name || "").trim();
        if (!name || name === "未命名视频项目") return;
        // 锁定当前宽度，项目名替换后不改变占位，避免顶栏流程菜单被挤动
        nav.style.boxSizing = "border-box";
        if (nav.offsetWidth) nav.style.width = nav.offsetWidth + "px";
        nav.textContent = "📁 " + name;
        nav.title = "项目管理：" + name;
        window.workflowProjectName = name;
      })
      .catch(() => {});
  });
})();
