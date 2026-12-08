// 请求级用户上下文：用 AsyncLocalStorage 替代原来的 globalThis.__NA_SITE_USER__。
// 每个 HTTP 请求在中间件里 run({user}, () => next())，后续所有同步/异步调用
// （包括数据层 naApiStore）都能拿到本请求自己的用户，并发请求之间互不串号。
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

function runWithUser(user, fn) {
  return als.run({ user: user || null }, fn);
}

function currentUser() {
  const store = als.getStore();
  return store ? store.user : null;
}

function currentAccountId(fallback = '') {
  const u = currentUser();
  return (u && u.account_id) || fallback;
}

module.exports = { runWithUser, currentUser, currentAccountId };
