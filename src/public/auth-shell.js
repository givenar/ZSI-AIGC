(() => {
  const brandFavicon = '/assets/brand/mengman-ai-app-icon-v2-1024.png?v=20261210-icon1';
  const faviconLinks = [...document.head.querySelectorAll('link[rel~="icon"]')];
  const favicon = faviconLinks.shift() || document.createElement('link');
  favicon.rel = 'icon';
  favicon.type = 'image/png';
  favicon.href = brandFavicon;
  if (!favicon.parentNode) document.head.append(favicon);
  faviconLinks.forEach(link => link.remove());
  // Temporary production kill switch: the current large-text observer can
  // repeatedly enlarge text on some pages. Keep the preference untouched,
  // force this document back to standard text, and hide every toggle entry
  // until the idempotent local implementation is ready.
  document.documentElement.removeAttribute('data-dreamman-text-size');
  if (!document.head.querySelector('style[data-dreamman-large-text-disabled]')) {
    const largeTextDisabledStyle = document.createElement('style');
    largeTextDisabledStyle.dataset.dreammanLargeTextDisabled = 'true';
    largeTextDisabledStyle.textContent = `
      [data-dreamman-large-text-toggle],
      #dreamman-large-text-toggle {
        display: none !important;
      }
    `;
    document.head.append(largeTextDisabledStyle);
  }
  const originalFetch = window.fetch.bind(window);
  function sameOriginRequest(input) {
    const raw = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : String(input?.url || '');
    try {
      const target = new URL(raw, location.href);
      if (target.protocol === 'blob:' || target.protocol === 'data:') return true;
      if (target.protocol === 'ws:' || target.protocol === 'wss:') {
        const expectedProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        return target.protocol === expectedProtocol && target.host === location.host;
      }
      return target.origin === location.origin;
    } catch {
      return false;
    }
  }
  const blockedRequestError = () => new TypeError('已阻止跨站请求：前端只能调用本平台同源 API');
  const requireSameOriginRequest = input => {
    if (!sameOriginRequest(input)) throw blockedRequestError();
  };

  // CSP is the primary boundary and is present before any document script can
  // run. These guards add fail-closed behavior for legacy bundles and browser
  // APIs so a regression is blocked before it reaches the network stack.
  window.fetch = (...args) => {
    requireSameOriginRequest(args[0]);
    return originalFetch(...args);
  };
  if (typeof window.XMLHttpRequest === 'function') {
    const originalXhrOpen = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function(method, url, ...rest) {
      requireSameOriginRequest(url);
      return originalXhrOpen.call(this, method, url, ...rest);
    };
  }
  for (const constructorName of ['WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'WebTransport']) {
    const OriginalConstructor = window[constructorName];
    if (typeof OriginalConstructor !== 'function') continue;
    try {
      window[constructorName] = new Proxy(OriginalConstructor, {
        construct(target, args, newTarget) {
          requireSameOriginRequest(args[0]);
          return Reflect.construct(target, args, newTarget);
        },
      });
    } catch {}
  }
  if (typeof navigator.sendBeacon === 'function') {
    const originalSendBeacon = navigator.sendBeacon.bind(navigator);
    try {
      navigator.sendBeacon = (url, data) => {
        if (!sameOriginRequest(url)) return false;
        return originalSendBeacon(url, data);
      };
    } catch {}
  }
  const originalWindowOpen = window.open.bind(window);
  window.open = (url = '', ...rest) => {
    if (url && !sameOriginRequest(url)) return null;
    return originalWindowOpen(url, ...rest);
  };
  document.addEventListener('click', event => {
    const anchor = event.target.closest?.('a[href]');
    if (!anchor || sameOriginRequest(anchor.href)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  if (window.navigation?.addEventListener) {
    window.navigation.addEventListener('navigate', event => {
      if (!sameOriginRequest(event.destination?.url)) event.preventDefault();
    });
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations()
      .then(registrations => Promise.all(registrations.map(registration => registration.unregister())))
      .catch(() => {});
  }
  if (location.pathname === '/login.html' || location.pathname === '/login') return;
  // Password rotation remains available to administrators through the backend:
  // /api/accounts/password. It is intentionally not exposed in the user menu.
  const loginUrl = ({ preserveNext = true, expectedAccountId = '' } = {}) => {
    const params = new URLSearchParams();
    if (preserveNext) params.set('next', location.pathname + location.search + location.hash);
    const expected = String(expectedAccountId || '').trim();
    if (preserveNext && expected) params.set('expected_account', expected);
    return `/login.html${params.size ? `?${params}` : ''}`;
  };
  const accountStoragePrefix = 'dreamman-account-v1';
  const creditStorageName = 'current-credit-balance';
  const sessionEpochKey = 'dreamman-account-session-epoch-v1';
  const sessionChannelName = 'dreamman-account-session-v1';
  const SESSION_REQUEST_TIMEOUT_MS = 10000;
  const INITIAL_SESSION_RECOVERY_DELAYS_MS = [2000, 4000, 8000, 15000, 30000];
  const sessionTabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let activeAccountId = '';
  let activeAccount = null;
  let accountReadySettled = false;
  let sessionInvalidating = false;
  let sessionCheckPromise = null;
  let lastSessionCheckAt = 0;
  let sessionRecoveryTimer = null;
  let sessionRecoveryAttempts = 0;
  let initialSessionRecoveryTimer = null;
  let initialSessionRecoveryAttempts = 0;
  let initialSessionLoading = false;
  let initialSessionTerminal = false;
  let creditResponseEpoch = 0;
  let creditRefreshRequestId = 0;
  let creditRefreshTimer = null;
  let resolveAccountReady;
  let rejectAccountReady;
  const accountReady = new Promise((resolve, reject) => { resolveAccountReady = resolve; rejectAccountReady = reject; });
  accountReady.catch(() => {});
  const sessionChannel = (() => {
    try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel(sessionChannelName) : null; }
    catch { return null; }
  })();
  const accountError = value => value instanceof Error ? value : new Error(String(value || '账号会话不可用'));
  async function fetchAccountSession() {
    // Retry only this read-only session check, never the user's generation request.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), SESSION_REQUEST_TIMEOUT_MS);
      try {
        return await originalFetch('/api/accounts/session', {credentials:'same-origin', cache:'no-store', signal:controller.signal});
      } catch (error) {
        if (attempt === 0 && (controller.signal.aborted || error instanceof TypeError)) continue;
        if (controller.signal.aborted) {
          const timeoutError = new Error('账号连接暂时不稳定，正在自动恢复；已提交的视频任务不受影响。');
          timeoutError.code = 'SESSION_REQUEST_TIMEOUT';
          throw timeoutError;
        }
        throw error;
      } finally {
        window.clearTimeout(timeout);
      }
    }
  }
  function showAccountFailure(value) {
    const error = accountError(value);
    // Session timeouts recover in the background without interrupting the workspace.
    if (error.code === 'SESSION_REQUEST_TIMEOUT') return error;
    const message = error.message || '账号会话连接失败，请检查网络后重新加载。';
    if (typeof window.__DREAMMAN_BOOT_FAILURE__ === 'function') {
      window.__DREAMMAN_BOOT_FAILURE__(message);
      return error;
    }
    const show = () => {
      let notice = document.querySelector('#dreamman-account-failure');
      if (!notice) {
        notice = document.createElement('div');
        notice.id = 'dreamman-account-failure';
        notice.setAttribute('role', 'alert');
        notice.style.cssText = 'position:fixed;left:50%;top:18px;z-index:100000;transform:translateX(-50%);max-width:min(680px,calc(100vw - 32px));padding:10px 14px;border:1px solid #8a4d45;border-radius:9px;background:#2c1714;color:#ffd5cf;font:600 13px/1.5 system-ui,sans-serif';
        (document.body || document.documentElement).append(notice);
      }
      notice.textContent = message;
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show, {once:true});
    return error;
  }
  function clearAccountFailure() {
    document.querySelector('#dreamman-account-failure')?.remove();
    const boot = document.querySelector('#dreamman-boot[data-state="error"]');
    if (boot?.isConnected) {
      delete boot.dataset.state;
      const copy = boot.querySelector('[data-boot-copy]');
      if (copy) copy.textContent = '账号连接已恢复，正在继续加载…';
    }
  }
  function scheduleSessionRecovery() {
    if (sessionRecoveryTimer || sessionRecoveryAttempts >= 2 || sessionInvalidating) return;
    sessionRecoveryAttempts += 1;
    sessionRecoveryTimer = window.setTimeout(() => {
      sessionRecoveryTimer = null;
      verifyCurrentSession('timeout-retry', true).catch(error => showAccountFailure(error));
    }, 1500 * sessionRecoveryAttempts);
  }
  function isTransientInitialSessionFailure(error) {
    if (error?.code === 'SESSION_REQUEST_TIMEOUT') return true;
    const name = String(error?.name || '');
    const message = String(error?.message || error || '');
    return name === 'TypeError' && /(?:Failed to fetch|fetch failed|NetworkError|Network request failed|Load failed)/i.test(message);
  }
  function resetInitialSessionRecovery() {
    if (initialSessionRecoveryTimer) window.clearTimeout(initialSessionRecoveryTimer);
    initialSessionRecoveryTimer = null;
    initialSessionRecoveryAttempts = 0;
  }
  function scheduleInitialSessionRecovery() {
    if (initialSessionRecoveryTimer || accountReadySettled || initialSessionTerminal || sessionInvalidating) return;
    if (initialSessionRecoveryAttempts >= INITIAL_SESSION_RECOVERY_DELAYS_MS.length) return;
    const delay = INITIAL_SESSION_RECOVERY_DELAYS_MS[initialSessionRecoveryAttempts];
    initialSessionRecoveryAttempts += 1;
    initialSessionRecoveryTimer = window.setTimeout(() => {
      initialSessionRecoveryTimer = null;
      return loadSession(2);
    }, delay);
  }
  function resumeInitialSessionRecovery() {
    if (activeAccountId || accountReadySettled || initialSessionTerminal || sessionInvalidating) return;
    if (initialSessionRecoveryTimer) window.clearTimeout(initialSessionRecoveryTimer);
    initialSessionRecoveryTimer = null;
    if (initialSessionRecoveryAttempts >= INITIAL_SESSION_RECOVERY_DELAYS_MS.length) initialSessionRecoveryAttempts = 0;
    return loadSession(2);
  }
  function failAccountReady(value) {
    const error = showAccountFailure(value);
    initialSessionTerminal = true;
    resetInitialSessionRecovery();
    if (!accountReadySettled) {
      accountReadySettled = true;
      rejectAccountReady(error);
    }
    return error;
  }
  const requireStorageName = name => {
    const normalized = String(name || '').trim();
    if (!normalized || /[:\r\n]/.test(normalized)) throw new Error('账号缓存名称无效');
    return normalized;
  };
  const accountStorage = Object.freeze({
    whenReady: () => accountReady,
    account: () => activeAccount,
    reportFailure: value => showAccountFailure(value),
    key(name) {
      if (!activeAccountId) throw new Error('账号尚未就绪，不能读取本地缓存');
      return `${accountStoragePrefix}:${encodeURIComponent(activeAccountId)}:${requireStorageName(name)}`;
    },
    get(name) {
      if (!activeAccountId) return null;
      return localStorage.getItem(this.key(name));
    },
    set(name, value) {
      localStorage.setItem(this.key(name), String(value));
    },
    remove(name) {
      if (!activeAccountId) return;
      localStorage.removeItem(this.key(name));
    },
    getJSON(name, fallback = null) {
      try {
        const value = this.get(name);
        return value === null ? fallback : JSON.parse(value);
      } catch { return fallback; }
    },
    setJSON(name, value) {
      this.set(name, JSON.stringify(value));
    },
  });
  window.DreammanAccountScope = accountStorage;
  const formatCredits = value => {
    const number = Number(value);
    if (!Number.isFinite(number)) return '积分读取中';
    return `${number.toFixed(3).replace(/\.?0+$/, '')} 积分`;
  };
  const applyCredits = value => {
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    document.querySelectorAll('[data-credit-balance]').forEach(element => {
      element.textContent = formatCredits(number);
    });
    window.dispatchEvent(new CustomEvent('dreamman:credits', {detail:{value:number}}));
  };
  const resetCreditDisplay = () => {
    document.querySelectorAll('[data-credit-balance]').forEach(element => {
      element.textContent = '积分读取中';
    });
  };
  const invalidateCreditResponses = () => {
    creditResponseEpoch += 1;
    creditRefreshRequestId += 1;
    if (creditRefreshTimer) window.clearTimeout(creditRefreshTimer);
    creditRefreshTimer = null;
    resetCreditDisplay();
  };
  const publishCredits = (value, expectedAccountId = activeAccountId, expectedEpoch = creditResponseEpoch) => {
    const number = Number(value);
    const accountId = String(expectedAccountId || '');
    if (!Number.isFinite(number) || !accountId || accountId !== activeAccountId || expectedEpoch !== creditResponseEpoch) return false;
    applyCredits(number);
    return true;
  };
  const creditsFromPayload = payload => {
    if (!payload || typeof payload !== 'object') return undefined;
    const wallet = payload.wallet || payload.data?.wallet;
    if (wallet?.available_credits !== undefined) {
      return {value:wallet.available_credits, accountId:String(wallet.id || payload.account_id || payload.data?.account_id || '')};
    }
    return undefined;
  };
  const scheduleCreditRefresh = (expectedAccountId, expectedEpoch) => {
    if (!expectedAccountId || expectedAccountId !== activeAccountId || expectedEpoch !== creditResponseEpoch) return;
    if (creditRefreshTimer) window.clearTimeout(creditRefreshTimer);
    creditRefreshTimer = window.setTimeout(() => {
      creditRefreshTimer = null;
      if (expectedAccountId !== activeAccountId || expectedEpoch !== creditResponseEpoch) return;
      window.DreammanCredits.refresh().catch(() => {});
    }, 0);
  };
  window.DreammanCredits = {
    publish: publishCredits,
    read() { return undefined; },
    async refresh() {
      const expectedAccountId = activeAccountId;
      const expectedEpoch = creditResponseEpoch;
      const requestId = ++creditRefreshRequestId;
      if (!expectedAccountId) return {};
      const response = await originalFetch('/api/billing/summary', {credentials:'same-origin', cache:'no-store'});
      const data = await response.json().catch(() => ({}));
      const walletAccountId = String(data.wallet?.id || data.account_id || '');
      if (response.ok && requestId === creditRefreshRequestId && walletAccountId === expectedAccountId) {
        publishCredits(data.wallet?.available_credits, expectedAccountId, expectedEpoch);
      }
      return data;
    },
  };
  const mobileVideoTarget = raw => {
    try {
      const target = new URL(String(raw || ''), location.href);
      return target.origin === location.origin && target.pathname === '/video-local.html' ? target : null;
    } catch { return null; }
  };
  const mobileVideoGateApplies = () => {
    const narrow = window.matchMedia?.('(max-width: 820px)')?.matches;
    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
    const mobileAgent = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent || '');
    return Boolean(mobileAgent || (narrow && coarse));
  };
  let mobileVideoGatePromise = null;
  function closeMobileVideoGate() {
    const dialog = document.querySelector('#dreamman-mobile-video-gate');
    if (dialog?.open && typeof dialog.close === 'function') dialog.close();
    dialog?.remove();
  }
  function showMobileVideoGate() {
    closeMobileVideoGate();
    const dialog = document.createElement('dialog');
    dialog.id = 'dreamman-mobile-video-gate';
    dialog.setAttribute('aria-labelledby', 'dreamman-mobile-video-gate-title');
    dialog.innerHTML = `
      <form method="dialog" class="dm-mobile-video-gate-card">
        <span class="dm-mobile-video-gate-kicker">MOBILE VIDEO CANVAS</span>
        <h2 id="dreamman-mobile-video-gate-title">手机端进入视频画布需要积分</h2>
        <p>账号已经登录，但当前可用积分为 0。充值或兑换积分后即可进入当前项目的视频画布，已有项目和素材不会丢失。</p>
        <div class="dm-mobile-video-gate-actions">
          <button value="cancel" type="submit">稍后再说</button>
          <a href="/billing-local.html?reason=mobile-video-credit">充值或兑换积分</a>
        </div>
      </form>`;
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    (document.body || document.documentElement).append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    dialog.querySelector('a')?.focus();
  }
  async function checkMobileVideoAccess({show = true} = {}) {
    if (!mobileVideoGateApplies()) return true;
    if (mobileVideoGatePromise) return mobileVideoGatePromise;
    mobileVideoGatePromise = (async () => {
      await accountReady;
      const data = await window.DreammanCredits.refresh();
      const credits = Number(data?.wallet?.available_credits);
      if (Number.isFinite(credits) && credits > 0) return true;
      if (show) showMobileVideoGate();
      return false;
    })().catch(error => {
      showAccountFailure(new Error(`暂时无法核对积分，请稍后重试。${error?.message ? ` ${error.message}` : ''}`));
      return false;
    }).finally(() => { mobileVideoGatePromise = null; });
    return mobileVideoGatePromise;
  }
  async function navigateToMobileVideo(raw) {
    const target = mobileVideoTarget(raw);
    if (!target) return false;
    if (await checkMobileVideoAccess()) {
      location.assign(target.pathname + target.search + target.hash);
      return true;
    }
    return false;
  }
  window.DreammanMobileVideoGate = Object.freeze({
    applies: mobileVideoGateApplies,
    check: checkMobileVideoAccess,
    navigate: navigateToMobileVideo,
  });
  document.addEventListener('click', event => {
    if (!mobileVideoGateApplies() || event.defaultPrevented) return;
    const anchor = event.target.closest?.('a[href]');
    const target = mobileVideoTarget(anchor?.href);
    if (!anchor || !target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void navigateToMobileVideo(target.href);
  }, true);
  function publishSessionEvent(type, accountId = activeAccountId) {
    const payload = {type:String(type || 'changed'), account_id:String(accountId || ''), epoch:Date.now(), tab_id:sessionTabId, nonce:Math.random().toString(36).slice(2)};
    try { sessionChannel?.postMessage(payload); } catch {}
    try { localStorage.setItem(sessionEpochKey, JSON.stringify(payload)); } catch {}
    return payload;
  }
  function showSessionShield(message) {
    const shield = document.createElement('main');
    shield.id = 'dreamman-session-shield';
    shield.setAttribute('role', 'alert');
    shield.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:#090a09;color:#f5f5f1;font:700 15px/1.6 system-ui,sans-serif;text-align:center';
    shield.textContent = message;
    const mount = () => {
      const body = document.body;
      if (!body) return;
      body.replaceChildren(shield);
      body.inert = true;
    };
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount, {once:true});
  }
  function invalidateSession(message, {
    destination = 'login', preserveNext = true, expectedAccountId = activeAccountId,
  } = {}) {
    if (sessionInvalidating) return;
    // 15 秒内已经因为会话问题跳转过一次：不再跳，避免"刷新→跳首页→再刷新"的死循环
    // （页面数据不加载，用户会误以为剧本/资产被清空了）。改为在页面内提示，手动处理。
    let redirectGuardHit = false;
    try {
      const key = 'dreamman-session-redirect-guard';
      const last = Number(sessionStorage.getItem(key) || 0);
      if (Date.now() - last < 15000) redirectGuardHit = true;
      else sessionStorage.setItem(key, String(Date.now()));
    } catch {}
    if (redirectGuardHit) {
      activeAccountId = '';
      activeAccount = null;
      window.__DREAMMAN_ACCOUNT__ = null;
      document.documentElement.dataset.sessionInvalidated = 'true';
      if (!accountReadySettled) failAccountReady(new Error(message));
      showAccountFailure(new Error(message + '（已停止自动跳转，请手动切换/重新登录账号后重试，页面数据不会丢失）'));
      return;
    }
    sessionInvalidating = true;
    if (destination === 'login') {
      try { sessionStorage.setItem('dreamman-login-notice', '登录已失效或账号已在其他设备登录，请重新登录。同一账号只允许一处登录。'); } catch {}
    }
    invalidateCreditResponses();
    const redirectTarget = destination === 'home'
      ? '/'
      : loginUrl({ preserveNext, expectedAccountId });
    if (!accountReadySettled) failAccountReady(new Error(message));
    activeAccountId = '';
    activeAccount = null;
    window.__DREAMMAN_ACCOUNT__ = null;
    document.documentElement.dataset.sessionInvalidated = 'true';
    showSessionShield(message);
    window.setTimeout(() => {
      location.replace(redirectTarget);
    }, 0);
  }
  async function verifyCurrentSession(reason = 'lifecycle', force = false) {
    if (!activeAccountId || sessionInvalidating) return;
    const now = Date.now();
    if (!force && now - lastSessionCheckAt < 1000) return;
    if (sessionCheckPromise) return sessionCheckPromise;
    const expectedAccountId = activeAccountId;
    lastSessionCheckAt = now;
    sessionCheckPromise = (async () => {
      try {
        const response = await fetchAccountSession();
        const data = await response.json().catch(() => ({}));
        if (response.status === 401 || (response.ok && !data.authenticated)) {
          invalidateSession('登录状态已失效，正在返回登录页。');
          return;
        }
        if (!response.ok) throw new Error(`账号复核失败（${response.status}）`);
        const currentAccountId = String(data?.account?.id || '');
        if (!currentAccountId) {
          invalidateSession('登录状态已失效，正在返回登录页。');
          return;
        }
        if (currentAccountId !== expectedAccountId) {
          invalidateSession('检测到账号已切换，正在打开新账号的安全工作区。', {destination:'home'});
          return;
        }
        sessionRecoveryAttempts = 0;
        if (sessionRecoveryTimer) window.clearTimeout(sessionRecoveryTimer);
        sessionRecoveryTimer = null;
        clearAccountFailure();
      } catch (error) {
        if (error?.code === 'SESSION_REQUEST_TIMEOUT') {
          showAccountFailure(error);
          scheduleSessionRecovery();
        } else if (reason === 'cross-tab') {
          showAccountFailure(new Error('账号状态暂时无法复核，请检查网络后重试。'));
        }
      } finally {
        sessionCheckPromise = null;
      }
    })();
    return sessionCheckPromise;
  }
  function handleSessionEvent(payload) {
    if (!payload || payload.tab_id === sessionTabId) return;
    if (payload.type === 'logout') {
      invalidateSession('账号已在其他标签页退出，正在返回登录页。', {preserveNext:false});
      return;
    }
    if (payload.type === 'login' || payload.type === 'session-changed') {
      invalidateSession('账号会话已在其他标签页更新，正在打开新账号的安全工作区。', {destination:'home'});
      return;
    }
    verifyCurrentSession('cross-tab', true).catch(error => showAccountFailure(error));
  }
  if (sessionChannel) sessionChannel.addEventListener('message', event => handleSessionEvent(event.data));
  window.addEventListener('storage', event => {
    if (event.key !== sessionEpochKey || !event.newValue) return;
    try { handleSessionEvent(JSON.parse(event.newValue)); } catch {}
  });
  function showSessionVerificationShield() {
    if (document.querySelector('#dreamman-session-verification-shield')) return;
    const shield = document.createElement('div');
    shield.id = 'dreamman-session-verification-shield';
    shield.setAttribute('role', 'status');
    shield.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;padding:24px;background:#090a09;color:#f5f5f1;font:700 15px/1.6 system-ui,sans-serif;text-align:center';
    shield.textContent = '正在核对账号，请稍候…';
    (document.body || document.documentElement).append(shield);
  }
  function clearSessionVerificationShield() {
    document.querySelector('#dreamman-session-verification-shield')?.remove();
  }
  window.addEventListener('pageshow', event => {
    if (!activeAccountId && !accountReadySettled) return resumeInitialSessionRecovery();
    if (event.persisted) showSessionVerificationShield();
    Promise.resolve(verifyCurrentSession('pageshow', true))
      .catch(error => showAccountFailure(error))
      .finally(() => { if (!sessionInvalidating) clearSessionVerificationShield(); });
  });
  window.addEventListener('focus', () => {
    if (!activeAccountId && !accountReadySettled) return resumeInitialSessionRecovery();
    verifyCurrentSession('focus').catch(error => showAccountFailure(error));
  });
  window.addEventListener('online', resumeInitialSessionRecovery);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!activeAccountId && !accountReadySettled) return resumeInitialSessionRecovery();
    verifyCurrentSession('visibility').catch(error => showAccountFailure(error));
  });
  // Server revocation is immediate; visible idle pages also notice without a user action.
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      verifyCurrentSession('single-session').catch(error => showAccountFailure(error));
    }
  }, 15000);
  window.DreammanSessionEpoch = Object.freeze({publish:publishSessionEvent, verify:verifyCurrentSession});
  window.fetch = async (...args) => {
    requireSameOriginRequest(args[0]);
    const responseAccountId = activeAccountId;
    const responseEpoch = creditResponseEpoch;
    const response = await originalFetch(...args);
    const target = typeof args[0] === 'string' ? args[0] : String(args[0]?.url || '');
    if (response.status === 401 && !target.includes('/api/accounts/')) {
      publishSessionEvent('logout');
      invalidateSession('登录状态已失效，正在返回登录页。');
    }
    if (response.ok && String(response.headers.get('content-type') || '').includes('application/json')) {
      response.clone().json().then(data => {
        const credits = creditsFromPayload(data);
        if (credits?.accountId === responseAccountId) {
          publishCredits(credits.value, responseAccountId, responseEpoch);
        } else if (data?.remaining_credits !== undefined || data?.data?.remaining_credits !== undefined) {
          scheduleCreditRefresh(responseAccountId, responseEpoch);
        }
      }).catch(() => {});
    }
    return response;
  };

  const style = document.createElement('style');
  style.textContent = `
    [data-super-admin-only][hidden]{display:none!important}
    .dm-account{position:fixed;right:24px;top:18px;z-index:1000;display:flex;align-items:center;gap:8px;font:600 12px/1.4 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif}
    .dm-account[hidden]{display:none!important}
    .dm-account-credit,.dm-account-identity{display:inline-flex;align-items:center;height:34px;border:1px solid #3b4039;border-radius:8px;background:rgba(18,20,18,.9);box-sizing:border-box;white-space:nowrap}
    .dm-account-credit{padding:0 12px;color:#efb35c;text-decoration:none;transition:border-color .16s ease,background .16s ease,color .16s ease}
    .dm-account-credit:hover{border-color:#8b6738;background:#282117;color:#ffd18b}
    .dm-account-identity{gap:8px;padding:0 10px 0 6px;color:#e6e9e2}
    .dm-account-avatar{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#e8a34a;color:#241a0d;font-weight:800}
    .dm-account-name{max-width:112px;overflow:hidden;text-overflow:ellipsis}
    .dm-account-direct{display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 12px;border:1px solid #3b4039;border-radius:8px;background:rgba(18,20,18,.9);color:#dfe4db;box-shadow:none;white-space:nowrap;cursor:pointer;transition:border-color .16s ease,background .16s ease,color .16s ease}
    .dm-account-direct:hover{border-color:#646d5f;background:#252923;color:#fff}
    .dm-account-direct[data-dark-mode]::before{content:"";width:12px;height:12px;margin-right:7px;border-radius:50%;background:#dce9ff;box-shadow:-4px 1px 0 0 #181a17}
    .dm-account-direct.danger{color:#ffaaa2}.dm-account-direct.danger:hover{border-color:#764840;background:#2b1d1a;color:#ffc4be}
    [data-theme="light"] .dm-account-direct{border-color:#d5d9d1;background:rgba(255,255,255,.92);color:#31362f}
    [data-theme="light"] .dm-account-direct:hover{border-color:#aab1a5;background:#f3f5f1;color:#151714}
    [data-theme="light"] .dm-account-direct.danger{color:#b63d35}
    [data-theme="light"] .dm-account-credit,[data-theme="light"] .dm-account-identity{border-color:#d5d9d1;background:rgba(255,255,255,.92)}
    [data-theme="light"] .dm-account-credit{color:#8b5a16}
    [data-theme="light"] .dm-account-identity{color:#31362f}
    @media(max-width:900px){.dm-account{right:12px}.dm-account-name{max-width:72px}}
    @media(max-width:720px){.dm-account{right:10px;top:12px;max-width:calc(100vw - 20px);gap:5px;flex-wrap:wrap;justify-content:flex-end}.dm-account-credit,.dm-account-identity,.dm-account-direct{height:32px}.dm-account-credit,.dm-account-direct{padding:0 9px}.dm-account-name{display:none}.dm-account-identity{padding-right:6px}}`;
  document.head.append(style);

  const mobileGateStyle = document.createElement('style');
  mobileGateStyle.textContent = `
    #dreamman-mobile-video-gate{width:min(430px,calc(100vw - 24px));max-width:none;padding:0;border:1px solid rgba(232,163,74,.42);border-radius:18px;background:#171714;color:#f5f5f1;box-shadow:0 28px 90px rgba(0,0,0,.62)}
    #dreamman-mobile-video-gate::backdrop{background:rgba(4,5,4,.76);backdrop-filter:blur(7px)}
    .dm-mobile-video-gate-card{padding:24px;font:500 14px/1.7 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif}
    .dm-mobile-video-gate-kicker{color:#e8a34a;font-size:10px;font-weight:800;letter-spacing:.14em}
    .dm-mobile-video-gate-card h2{margin:8px 0 8px;font-size:21px;line-height:1.35}
    .dm-mobile-video-gate-card p{margin:0;color:#aeb2aa}
    .dm-mobile-video-gate-actions{display:grid;grid-template-columns:1fr 1.35fr;gap:9px;margin-top:20px}
    .dm-mobile-video-gate-actions button,.dm-mobile-video-gate-actions a{display:inline-flex;min-height:44px;align-items:center;justify-content:center;padding:0 13px;border:1px solid #41433d;border-radius:11px;background:#20211e;color:#e8e9e5;text-decoration:none;font:750 13px/1.2 inherit;cursor:pointer}
    .dm-mobile-video-gate-actions a{border-color:#e8a34a;background:#e8a34a;color:#24190d}
    @media(max-width:420px){.dm-mobile-video-gate-card{padding:20px}.dm-mobile-video-gate-actions{grid-template-columns:1fr}}`;
  document.head.append(mobileGateStyle);

  async function loadSession(attempt = 0) {
    if (initialSessionLoading || accountReadySettled || initialSessionTerminal || sessionInvalidating) return;
    initialSessionLoading = true;
    try {
      const response = await fetchAccountSession();
      const data = await response.json().catch(() => ({}));
      if (response.status === 401 || (response.ok && !data.authenticated)) {
        failAccountReady(new Error('登录状态已失效，正在返回登录页。'));
        location.replace(loginUrl());
        return;
      }
      if (!response.ok) throw new Error(`账号会话连接失败（${response.status}）`);
      if (render(data.account) === false) return;
      window.__DREAMMAN_AUTH_READY__ = true;
    } catch (error) {
      if (attempt < 2) {
        window.setTimeout(() => loadSession(attempt + 1), 500 * (attempt + 1));
        return;
      }
      if (isTransientInitialSessionFailure(error)) {
        scheduleInitialSessionRecovery();
        return;
      }
      failAccountReady(new Error(`账号会话连接失败，请检查网络后重新加载。${error?.message ? ` ${error.message}` : ''}`));
    } finally {
      initialSessionLoading = false;
    }
  }
  function render(account) {
    const nextAccountId = String(account?.id || '');
    if (!nextAccountId) {
      failAccountReady(new Error('账号会话缺少有效账号标识。'));
      return false;
    }
    if (activeAccountId && activeAccountId !== nextAccountId) {
      // 以服务器当前会话为准：更新本地记录后继续渲染，不再整页跳转。
      // 旧逻辑在这里跳首页，配合多标签页广播会形成反复刷新的死循环，页面永远读不到数据。
      try { localStorage.setItem('na_active_account_id', nextAccountId); } catch {}
      activeAccountId = nextAccountId;
    }
    activeAccountId = nextAccountId;
    activeAccount = account;
    invalidateCreditResponses();
    accountStorage.remove(creditStorageName);
    initialSessionTerminal = false;
    resetInitialSessionRecovery();
    sessionRecoveryAttempts = 0;
    clearAccountFailure();
    const isSuperAdmin = account.role === 'super_admin';
    const canAccessAdmin = isSuperAdmin || account.role === 'tester';
    document.documentElement.dataset.accountRole = account.role || 'user';
    document.querySelectorAll('[data-super-admin-only]').forEach(element => {
      if (element.matches('a[href^="/admin-local.html"]')) element.hidden = !canAccessAdmin;
      else element.hidden = !isSuperAdmin;
    });
    document.querySelectorAll('a[href^="/admin-local.html"]:not([data-super-admin-only])').forEach(element => {
      element.hidden = !canAccessAdmin;
    });
    document.addEventListener('click', event => {
      const adminLink = event.target.closest?.('a[href^="/admin-local.html"]');
      if (!adminLink || canAccessAdmin) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      location.assign('/');
    }, true);
    window.__DREAMMAN_CAN_ACCESS_ADMIN__ = canAccessAdmin;
    window.__DREAMMAN_ACCOUNT__ = account;
    if (!accountReadySettled) {
      accountReadySettled = true;
      resolveAccountReady(account);
    }
    window.dispatchEvent(new CustomEvent('dreamman:session', {detail:{account}}));
    document.querySelector('.dm-account')?.remove();
    const root = document.createElement('div');
    root.className = 'dm-account';
    root.setAttribute('aria-label', '账号快捷操作');
    const creditLink = document.createElement('a');
    creditLink.className = 'dm-account-credit';
    creditLink.href = '/billing-local.html';
    creditLink.setAttribute('aria-label', '打开积分账户');
    creditLink.setAttribute('title', '打开积分账户');
    const creditBalance = document.createElement('span');
    creditBalance.setAttribute('data-credit-balance', '');
    creditBalance.textContent = '积分读取中';
    creditLink.append(creditBalance);

    const accountIdentity = document.createElement('span');
    accountIdentity.className = 'dm-account-identity';
    accountIdentity.setAttribute('aria-label', `当前账号 ${account.display_name || account.username}`);
    accountIdentity.setAttribute('title', `@${account.username}`);
    const accountAvatar = document.createElement('span');
    accountAvatar.className = 'dm-account-avatar';
    accountAvatar.setAttribute('aria-hidden', 'true');
    accountAvatar.textContent = String(account.display_name || account.username || '账').trim().slice(0, 1).toUpperCase();
    const accountName = document.createElement('span');
    accountName.className = 'dm-account-name';
    accountName.textContent = account.display_name || account.username;
    accountIdentity.append(accountAvatar, accountName);

    root.append(creditLink, accountIdentity);
    root.insertAdjacentHTML('beforeend', `<button class="dm-account-direct danger" type="button" data-logout>退出登录</button>`);
    root.querySelector('[data-logout]').addEventListener('click', async () => {
      const logoutAccountId = activeAccountId;
      try {
        const response = await originalFetch('/api/accounts/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin'});
        if (!response.ok) throw new Error(`退出登录失败（${response.status}）`);
        accountStorage.remove(creditStorageName);
        publishSessionEvent('logout', logoutAccountId);
        invalidateSession('账号已退出，正在返回登录页。', {preserveNext:false});
      } catch (error) {
        showAccountFailure(error);
      }
    });
    document.body.append(root);
    const syncToolbarVisibility = () => {
      root.hidden = location.pathname !== '/';
    };
    window.DreammanAccountToolbar = {sync: syncToolbarVisibility};
    syncToolbarVisibility();
    window.DreammanCredits.refresh().catch(() => {});
    return true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadSession, {once:true}); else loadSession();
})();
