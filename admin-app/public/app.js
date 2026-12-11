'use strict';

const state = { me: null, module: 'dashboard', needNewPassword: false };
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });

const MODULES = [
  { group: '总览', items: [{ id: 'dashboard', label: '概览', desc: '平台整体运行情况' }] },
  { group: 'AI 资源', items: [
    { id: 'models', label: '模型通道', desc: '管理接入的 AI 模型 API 与密钥' },
    { id: 'mappings', label: '模型映射', desc: '业务场景到具体模型的映射关系' },
    { id: 'apikeys', label: 'API 接入', desc: '生成对外调用密钥并查看调用日志' },
  ] },
  { group: '积分与充值', items: [
    { id: 'users', label: '用户管理', desc: '平台用户与积分余额' },
    { id: 'ledger', label: '积分流水', desc: '所有积分增减记录' },
    { id: 'pricing', label: '积分定价', desc: '模型调用的积分消耗规则' },
    { id: 'packages', label: '充值套餐', desc: '充值金额与积分换算配置' },
    { id: 'rechargeConfig', label: '充值配置', desc: '收款码、客服微信与到账说明' },
    { id: 'redeem', label: '兑换码', desc: 'SDK / 激活码生成与兑换记录' },
    { id: 'orders', label: '充值订单', desc: '在线支付与管理员确认到账' },
    { id: 'payment', label: '支付配置', desc: '微信支付与支付宝商户参数' },
  ] },
  { group: '反馈', items: [{ id: 'feedback', label: '用户反馈', desc: '记录不合理、不协调、Bug 与建议' }] },
  { group: '内容与配置', items: [
    { id: 'prompts', label: '提示词模板', desc: '生图、资产图、剧本、分镜与视频提示词' },
    { id: 'skillpacks', label: '方法包', desc: '第三方专业方法包（Skill）的环节开关与体量' },
    { id: 'styles', label: '画面风格', desc: '前端风格下拉与提示词展开预设' },
    { id: 'theme', label: '界面主题', desc: '字体、背景、色调与画布工作区' },
    { id: 'homepage', label: '首页区域', desc: '首页导航、主视觉、按钮与文字板块配色' },
    { id: 'logic', label: '生成逻辑', desc: '生图/生视频底层框架与参数' },
  ] },
  { group: '系统', items: [
    { id: 'admins', label: '管理员账号', desc: '后台登录账号与权限' },
    { id: 'logs', label: '接口日志', desc: '前端请求与外部模型调用记录' },
  ] },
];

async function api(path, method = 'GET', body) {
  let url = '/admin/api' + path;
  if (method === 'GET') url += (url.includes('?') ? '&' : '?') + '_t=' + Date.now();
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || data.ok === false) {
    if (res.status === 401 && state.me) { showLogin(); }
    throw new Error(data.error || `请求失败（${res.status}）`);
  }
  return data;
}

// 后台自身也应用「选中文字底色 / 颜色」，与前端保持一致。
function applySelectionStyle(t) {
  const hex = (v) => /^#[0-9a-fA-F]{3,8}$/.test(String(v || '')) ? String(v) : '';
  const bg = hex(t?.selectionBg) || hex(t?.mainColor) || '#7c3aed';
  const fg = hex(t?.selectionText) || '#ffffff';
  let el = document.getElementById('naAdminSelection');
  if (!el) { el = document.createElement('style'); el.id = 'naAdminSelection'; document.head.appendChild(el); }
  el.textContent = `::selection{background:${bg}!important;color:${fg}!important}`;
}
// 主色调同时作用于后台自身，保证两个后台实例的界面色调一致。
function tintWithWhite(hex, ratio) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '';
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  const f = (v) => Math.round(v + (255 - v) * ratio).toString(16).padStart(2, '0');
  return '#' + f(parseInt(h.slice(0, 2), 16)) + f(parseInt(h.slice(2, 4), 16)) + f(parseInt(h.slice(4, 6), 16));
}
function applyAdminTheme(t) {
  applySelectionStyle(t);
  const main = /^#[0-9a-fA-F]{3,8}$/.test(String(t?.mainColor || '')) ? t.mainColor : '';
  if (!main) return;
  const root = document.documentElement;
  root.style.setProperty('--primary', main);
  const soft = tintWithWhite(main, 0.9);
  if (soft) root.style.setProperty('--primary-soft', soft);
}
async function loadAdminSelection() {
  try {
    const d = await api('/config/kv');
    const row = (d.items || []).find(i => i.key === 'theme');
    let t = row?.value || {};
    if (typeof t === 'string') t = JSON.parse(t);
    applyAdminTheme(t);
  } catch (_) { applyAdminTheme({}); }
}

function toast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.className = 'toast'; }, 3200);
}

function statusBadge(s) {
  const map = { active: ['green', '启用'], enabled: ['green', '启用'], paid: ['green', '已到账'],
    pending: ['blue', '待处理'], disabled: ['red', '停用'], cancelled: ['red', '已取消'],
    refunded: ['red', '已退款'], failed: ['red', '失败'] };
  const [cls, label] = map[s] || ['', s || '-'];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function table(columns, rows, renderRow, emptyText = '暂无数据') {
  if (!rows || !rows.length) {
    return `<div class="empty"><b>${esc(emptyText)}</b>添加第一条记录后，这里会显示实际数据</div>`;
  }
  return `<div class="table-wrap"><table><thead><tr>${columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(renderRow).join('')}</tbody></table></div>`;
}

function openModal(title, bodyHtml, footHtml = '') {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = bodyHtml;
  $('modalFoot').innerHTML = footHtml || '<button class="btn" data-close>关闭</button>';
  $('modal').style.display = 'grid';
}
function closeModal() { $('modal').style.display = 'none'; }

function openForm(title, fields, values, onSubmit) {
  const body = `<form id="modalForm"><div class="form-grid">${fields.map(f => {
    const v = values?.[f.key] ?? f.default ?? '';
    let control;
    if (f.type === 'select') {
      control = `<select name="${f.key}" ${f.disabled ? 'disabled' : ''}>${f.options.map(o =>
        `<option value="${esc(o[0])}" ${String(v) === String(o[0]) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
    } else if (f.type === 'textarea') {
      control = `<textarea name="${f.key}" rows="${f.rows || 3}" placeholder="${esc(f.placeholder || '')}" ${f.disabled ? 'disabled' : ''}>${esc(v)}</textarea>`;
    } else {
      control = `<input name="${f.key}" type="${f.type || 'text'}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${f.disabled ? 'disabled' : ''}>`;
    }
    return `<div class="field ${f.full ? 'full' : ''}"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>${control}</div>`;
  }).join('')}</div><div id="formError" class="form-error"></div></form>`;
  openModal(title, body, '<button class="btn" data-close>取消</button><button class="btn primary" id="formSave">保存</button>');
  $('formSave').onclick = async () => {
    const out = {};
    for (const f of fields) {
      if (f.disabled) continue;
      const input = $('modalForm').elements[f.key];
      if (!input) continue;
      out[f.key] = input.value;
      if (f.required && !String(out[f.key]).trim()) {
        $('formError').textContent = '请填写：' + f.label;
        return;
      }
    }
    try {
      const result = await onSubmit(out);
      if (result !== false) { closeModal(); await render(); }
    }
    catch (e) { $('formError').textContent = e.message; }
  };
}

function confirmAction(message, fn) {
  openModal('确认操作', `<p style="margin:0 0 8px">${esc(message)}</p><div id="formError" class="form-error"></div>`,
    '<button class="btn" data-close>取消</button><button class="btn danger" id="confirmBtn">确认</button>');
  $('confirmBtn').onclick = async () => {
    try { await fn(); closeModal(); await render(); toast('操作成功'); }
    catch (e) { $('formError').textContent = e.message; }
  };
}

// ---------- 登录 ----------
function showLogin(needNew = false) {
  state.me = null;
  $('appShell').style.display = 'none';
  $('loginScreen').style.display = 'grid';
  $('newPassWrap').style.display = needNew ? 'block' : 'none';
  $('loginError').textContent = '';
  setTimeout(() => $('loginUser').focus(), 50);
}

$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('loginError').textContent = '';
  try {
    const body = { username: $('loginUser').value, password: $('loginPass').value };
    if ($('newPassWrap').style.display !== 'none') body.newPassword = $('newPass').value;
    const d = await api('/login', 'POST', body);
    state.me = d.admin;
    $('loginScreen').style.display = 'none';
    $('appShell').style.display = 'flex';
    $('adminLabel').textContent = `${d.admin.display_name || d.admin.username} · ${d.admin.role === 'superadmin' ? '超级管理员' : '管理员'}`;
    buildNav();
    loadAdminSelection();
    await render();
  } catch (err) {
    if (err.message.includes('首次登录')) {
      $('newPassWrap').style.display = 'block';
      $('newPass').focus();
    }
    $('loginError').textContent = err.message;
  }
};

$('logoutBtn').onclick = async () => {
  await api('/logout', 'POST', {}).catch(() => {});
  showLogin();
};

$('changePwdBtn').onclick = () => openForm('修改密码', [
  { key: 'oldPassword', label: '原密码', type: 'password', required: true },
  { key: 'newPassword', label: '新密码（至少 8 位）', type: 'password', required: true, full: true },
], {}, async (v) => { await api('/change-password', 'POST', v); toast('密码已修改'); });

$('modalClose').onclick = closeModal;
$('modal').onclick = (e) => { if (e.target === $('modal') || e.target.hasAttribute('data-close')) closeModal(); };

function buildNav() {
  $('nav').innerHTML = MODULES.map(g => `<div class="nav-group">${esc(g.group)}</div>` +
    g.items.map(i => `<button class="nav-item ${i.id === state.module ? 'active' : ''}" data-module="${i.id}"><span class="dot"></span><span>${esc(i.label)}</span></button>`).join('')).join('');
  document.querySelectorAll('[data-module]').forEach(b => b.onclick = () => {
    state.module = b.dataset.module;
    buildNav(); render();
  });
}

// ---------- 页面渲染 ----------
async function render() {
  const mod = MODULES.flatMap(g => g.items).find(i => i.id === state.module);
  $('pageTitle').textContent = mod.label;
  $('pageDesc').textContent = mod.desc;
  const c = $('content');
  c.innerHTML = '<div class="empty">加载中…</div>';
  try {
    await ({
      dashboard: renderDashboard, models: renderModels, mappings: renderMappings,
      apikeys: renderApiKeys, users: renderUsers, ledger: renderLedger,
      pricing: renderPricing, packages: renderPackages, rechargeConfig: renderRechargeConfig, redeem: renderRedeemCodes, orders: renderOrders,
      payment: renderPayment, feedback: renderFeedback, admins: renderAdmins,
      prompts: renderPrompts, styles: renderStyles, theme: renderTheme,
      skillpacks: renderSkillPacks,
      homepage: renderHomepage, logic: renderLogic,
      logs: renderLogs,
    })[state.module](c);
  } catch (e) { c.innerHTML = `<div class="card"><div class="empty"><b>加载失败</b>${esc(e.message)}</div></div>`; }
}

async function renderDashboard(c) {
  const d = await api('/dashboard');
  const s = d.stats;
  const stats = [
    ['用户数', s.userCount, '平台用户总数'],
    ['积分总量', fmt(s.totalCredits), '所有钱包余额合计'],
    ['在线模型通道', s.modelCount, 'AI 模型 API 配置'],
    ['有效 API Key', s.keyCount, '对外接入密钥'],
    ['待处理充值', s.pendingOrders, '需要确认到账'],
    ['今日 API 调用', s.todayCalls, '调用日志条数'],
    ['待处理反馈', s.feedbackNew, '用户提交的问题与建议'],
  ];
  const orderRows = table(['订单号', '用户', '积分', '金额', '状态', '创建时间'], d.recentOrders, o =>
    `<tr><td class="mono">${esc(o.order_no)}</td><td>${esc(o.user_id ? o.user_id.slice(0, 12) : '-')}</td><td>${fmt(o.credits)}</td><td>¥${fmt(o.amount_cny)}</td><td>${statusBadge(o.status)}</td><td>${esc(o.created_at)}</td></tr>`,
    '暂无充值订单');
  const ledgerRows = table(['账户', '变动', '余额', '类型', '说明', '时间'], d.recentLedger, l =>
    `<tr><td class="mono">${esc(l.account_id)}</td><td style="color:${l.delta >= 0 ? 'var(--success)' : 'var(--danger)'}">${l.delta >= 0 ? '+' : ''}${fmt(l.delta)}</td><td>${fmt(l.balance_after)}</td><td>${esc(l.type)}</td><td>${esc(l.note)}</td><td>${esc(l.created_at)}</td></tr>`,
    '暂无积分流水');
  c.innerHTML = `<div class="stats">${stats.map(([label, value, sub]) =>
    `<div class="stat"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`).join('')}</div>
    <div class="card"><div class="card-head"><h3>最近充值订单</h3><button class="btn sm" id="goOrders">查看全部</button></div>${orderRows}</div>
    <div class="card"><div class="card-head"><h3>最近积分流水</h3><button class="btn sm" id="goLedger">查看全部</button></div>${ledgerRows}</div>`;
  $('goOrders').onclick = () => { state.module = 'orders'; buildNav(); render(); };
  $('goLedger').onclick = () => { state.module = 'ledger'; buildNav(); render(); };
}

const MODEL_TYPE_OPTIONS = [['text', '文本'], ['image', '图片'], ['storyboard_image', '分镜图'], ['video', '视频']];
const BOOL_OPTIONS = [['1', '是'], ['0', '否']];

function modelFields() {
  return [
    { key: 'name', label: '通道名称', required: true },
    { key: 'service_type', label: '服务类型', type: 'select', options: MODEL_TYPE_OPTIONS },
    { key: 'provider', label: '供应商标识', placeholder: 'openai' },
    { key: 'base_url', label: 'API 地址', placeholder: 'https://api.example.com/v1', required: true },
    { key: 'api_key', label: 'API Key', type: 'password', full: true },
    { key: 'model', label: '可用模型（逗号分隔）', full: true, placeholder: 'model-a, model-b' },
    { key: 'default_model', label: '默认模型' },
    { key: 'api_protocol', label: '接口协议', placeholder: 'openai / sora' },
    { key: 'endpoint', label: '生成接口路径', placeholder: '/chat/completions' },
    { key: 'query_endpoint', label: '查询接口路径', placeholder: '/v1/videos/{taskId}' },
    { key: 'priority', label: '优先级（大者优先）', type: 'number' },
    { key: 'is_default', label: '设为默认', type: 'select', options: BOOL_OPTIONS },
    { key: 'is_active', label: '启用', type: 'select', options: BOOL_OPTIONS },
    { key: 'settings', label: '扩展配置（JSON）', type: 'textarea', full: true },
  ];
}

async function renderModels(c) {
  const d = await api('/models');
  const rows = table(['名称', '类型', 'API 地址', '模型', '状态', '操作'], d.items, m =>
    `<tr><td><b>${esc(m.name)}</b><span class="sub">${esc(m.provider)} · 优先级 ${m.priority}</span></td>
     <td>${esc(MODEL_TYPE_OPTIONS.find(o => o[0] === m.service_type)?.[1] || m.service_type)}</td>
     <td class="mono">${esc(m.base_url)}</td><td>${esc((m.models || []).join(', ')).slice(0, 80)}<span class="sub">默认：${esc(m.default_model)}</span></td>
     <td>${statusBadge(m.is_active ? 'active' : 'disabled')}${m.is_default ? ' <span class="badge blue">默认</span>' : ''}</td>
     <td><div class="actions"><button class="btn sm" data-edit="${m.id}">编辑</button><button class="btn sm" data-test="${m.id}">测试</button><button class="btn sm danger" data-del="${m.id}">删除</button></div></td></tr>`,
    '还没有模型通道');
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>模型通道</h3><span class="hint">直接管理 宙斯AIGC 使用的模型配置</span></div>
    <button class="btn primary" id="addModel">+ 新增通道</button></div>${rows}</div>`;
  $('addModel').onclick = () => openForm('新增模型通道', modelFields(), { is_active: '1', is_default: '0', priority: 0, settings: '{}' },
    async v => { await api('/models', 'POST', { ...v, model: v.model.split(',').map(s => s.trim()).filter(Boolean) }); toast('通道已添加'); });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const m = d.items.find(x => x.id === Number(b.dataset.edit));
    openForm('编辑模型通道', modelFields(), { ...m, model: (m.models || []).join(', '), settings: JSON.stringify(m.settings || {}) },
      async v => { await api('/models/' + m.id, 'PUT', { ...v, model: v.model.split(',').map(s => s.trim()).filter(Boolean) }); toast('已保存'); });
  });
  document.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
    openModal('测试模型连通性', '<div class="empty">正在请求模型列表…</div>');
    try {
      const r = await api('/models/' + b.dataset.test + '/test', 'POST', {});
      openModal('测试结果', `<div class="kv"><span class="k">可达</span><span>${r.reachable ? '是' : '否'}</span>
        <span class="k">HTTP 状态</span><span>${r.status || '-'}</span><span class="k">耗时</span><span>${r.latency_ms} ms</span></div>
        <p style="color:var(--muted);font-size:12px">响应预览（不会修改任何配置）</p><div class="code-block">${esc(r.preview)}</div>`);
    } catch (e) { openModal('测试结果', `<div class="empty"><b>测试失败</b>${esc(e.message)}</div>`); }
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('确定删除该模型通道吗？', () => api('/models/' + b.dataset.del, 'DELETE')));
}

async function renderMappings(c) {
  const d = await api('/model-mappings');
  const models = (await api('/models')).items;
  const rows = table(['Key', '服务类型', '绑定通道', '模型覆盖', '说明', '操作'], d.items, m =>
    `<tr><td class="mono">${esc(m.key)}</td><td>${esc(m.service_type)}</td><td>${esc(models.find(x => x.id === m.config_id)?.name || '-')}</td>
     <td>${esc(m.model_override || '-')}</td><td>${esc(m.description || '-')}</td>
     <td><div class="actions"><button class="btn sm" data-edit="${esc(m.key)}">编辑</button><button class="btn sm danger" data-del="${esc(m.key)}">删除</button></div></td></tr>`,
    '还没有模型映射');
  const fields = [
    { key: 'key', label: '映射 Key', required: true },
    { key: 'service_type', label: '服务类型', type: 'select', options: MODEL_TYPE_OPTIONS },
    { key: 'config_id', label: '绑定通道', type: 'select', options: [['0', '不绑定']].concat(models.map(m => [String(m.id), m.name])) },
    { key: 'model_override', label: '模型覆盖' },
    { key: 'description', label: '说明', full: true },
  ];
  c.innerHTML = `<div class="card"><div class="card-head"><h3>模型映射</h3><button class="btn primary" id="addMap">+ 新增映射</button></div>${rows}</div>`;
  $('addMap').onclick = () => openForm('新增映射', fields, {}, v => api('/model-mappings', 'POST', v));
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const m = d.items.find(x => x.key === b.dataset.edit);
    openForm('编辑映射', fields, { ...m, config_id: String(m.config_id || 0) },
      v => api('/model-mappings/' + encodeURIComponent(m.key), 'PUT', v));
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除该映射？', () => api('/model-mappings/' + encodeURIComponent(b.dataset.del), 'DELETE')));
}

async function renderApiKeys(c) {
  const d = await api('/api-keys');
  const logs = (await api('/api-logs')).items;
  const users = (await api('/users')).items;
  const rows = table(['名称', 'Key 前缀', '绑定用户', '额度 / 已用', '状态', '最近使用', '操作'], d.items, k =>
    `<tr><td><b>${esc(k.name)}</b></td><td class="mono">${esc(k.key_prefix)}…</td><td>${esc(users.find(u => u.id === k.user_id)?.display_name || '-')}</td>
     <td>${k.quota_credits ? `${fmt(k.quota_credits)} / ${fmt(k.used_credits)}` : '不限额'} <span class="sub">已用 ${fmt(k.used_credits)}</span></td>
     <td>${statusBadge(k.status)}</td><td>${esc(k.last_used_at || '-')}</td>
     <td><div class="actions"><button class="btn sm" data-edit="${k.id}">编辑</button><button class="btn sm danger" data-del="${k.id}">删除</button></div></td></tr>`,
    '还没有 API Key');
  const logRows = table(['时间', 'Key', '接口', '状态', '积分', 'IP'], logs, l =>
    `<tr><td>${esc(l.created_at)}</td><td class="mono">${esc(l.api_key_id.slice(0, 12))}</td><td class="mono">${esc(l.method)} ${esc(l.endpoint)}</td><td>${l.status}</td><td>${fmt(l.credits)}</td><td>${esc(l.ip)}</td></tr>`,
    '暂无调用记录');
  const fields = [
    { key: 'name', label: 'Key 名称', required: true },
    { key: 'user_id', label: '绑定用户', type: 'select', options: [['', '不绑定']].concat(users.map(u => [u.id, u.display_name || u.username])) },
    { key: 'quota_credits', label: '积分额度（0 为不限）', type: 'number' },
    { key: 'status', label: '状态', type: 'select', options: [['active', '启用'], ['disabled', '停用']] },
  ];
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>API 接入密钥</h3><span class="hint">明文 Key 只在创建时显示一次</span></div>
    <button class="btn primary" id="addKey">+ 创建 Key</button></div>${rows}</div>
    <div class="card"><div class="card-head"><h3>调用日志</h3><span class="hint">最近 300 条</span></div>${logRows}</div>`;
  $('addKey').onclick = () => openForm('创建 API Key', fields, { quota_credits: 0 }, async v => {
    const r = await api('/api-keys', 'POST', v);
    openModal('API Key 已创建', `<p style="color:var(--danger)">请立即复制保存，关闭后不再显示明文：</p>
      <div class="code-block" id="newKey">${esc(r.key)}</div>`,
      '<button class="btn primary" id="copyKey">复制</button><button class="btn" data-close>关闭</button>');
    $('copyKey').onclick = async () => { await navigator.clipboard.writeText(r.key); toast('已复制'); };
    await render();
    return false;
  });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const k = d.items.find(x => x.id === b.dataset.edit);
    openForm('编辑 API Key', fields, k, v => api('/api-keys/' + k.id, 'PUT', v));
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除该 Key 及其调用日志？', () => api('/api-keys/' + b.dataset.del, 'DELETE')));
}

async function renderUsers(c) {
  const d = await api('/users');
  const rows = table(['用户', '登录名', '账户 ID', '积分余额', '状态', '操作'], d.items, u =>
    `<tr><td><b>${esc(u.display_name || '-')}</b><span class="sub">${esc(u.email || '')}</span></td><td>${esc(u.username)}</td>
     <td class="mono">${esc(u.account_id)}</td><td><b>${fmt(u.balance)}</b></td><td>${statusBadge(u.status)}</td>
     <td><div class="actions"><button class="btn sm" data-points="${u.id}">调整积分</button><button class="btn sm" data-pwd="${u.id}">重置密码</button><button class="btn sm" data-edit="${u.id}">编辑</button>${u.account_id === 'acc_northaigc_local' ? '' : `<button class="btn sm danger" data-del="${u.id}">删除</button>`}</div></td></tr>`,
    '还没有平台用户');
  const fields = [
    { key: 'username', label: '登录用户名', required: true },
    { key: 'display_name', label: '显示名称' },
    { key: 'email', label: '邮箱' },
    { key: 'phone', label: '手机号' },
    { key: 'initial_credits', label: '初始积分', type: 'number', default: 0 },
    { key: 'note', label: '备注', full: true },
  ];
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>平台用户</h3><span class="hint">与 宙斯AIGC 钱包实时同步 · 前台新注册账号会实时出现在这里</span></div>
    <div style="display:flex;gap:8px"><button class="btn sm" id="refreshUsers">↻ 刷新</button><button class="btn primary" id="addUser">+ 新增用户</button></div></div>${rows}</div>`;
  $('refreshUsers').onclick = () => renderUsers(c);
  $('addUser').onclick = () => openForm('新增用户', fields, {}, async v => {
    await api('/users', 'POST', v); toast('用户已创建');
  });
  document.querySelectorAll('[data-points]').forEach(b => b.onclick = () => {
    const u = d.items.find(x => x.id === b.dataset.points);
    openForm('调整积分 · ' + (u.display_name || u.username), [
      { key: 'delta', label: '积分变动（负数表示扣减）', type: 'number', required: true, full: true },
      { key: 'type', label: '类型', type: 'select', options: [['adjust', '管理员调整'], ['refund', '退款返还'], ['consume', '消费扣减']] },
      { key: 'note', label: '说明', full: true },
    ], { note: '' }, async v => {
      await api('/users/' + u.id + '/points', 'POST', v); toast('积分已更新');
    });
  });
  document.querySelectorAll('[data-pwd]').forEach(b => b.onclick = () => {
    const u = d.items.find(x => x.id === b.dataset.pwd);
    openForm('重置密码 · ' + (u.display_name || u.username), [
      { key: 'password', label: '新密码（至少 8 位）', type: 'password', required: true, full: true },
    ], {}, async v => {
      await api('/users/' + u.id + '/password', 'POST', v);
      toast('密码已重置，该用户需重新登录');
    });
  });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const u = d.items.find(x => x.id === b.dataset.edit);
    openForm('编辑用户', [
      { key: 'display_name', label: '显示名称', required: true },
      { key: 'email', label: '邮箱' },
      { key: 'phone', label: '手机号' },
      { key: 'status', label: '状态', type: 'select', options: [['active', '启用'], ['disabled', '停用']] },
      { key: 'note', label: '备注', full: true },
    ], u, v => api('/users/' + u.id, 'PUT', v));
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除用户？钱包余额会保留但不再关联用户。', () => api('/users/' + b.dataset.del, 'DELETE')));
}

async function renderLedger(c) {
  const d = await api('/ledger');
  const rows = table(['时间', '账户', '变动', '变动后余额', '类型', '关联单号', '说明', '操作人'], d.items, l =>
    `<tr><td>${esc(l.created_at)}</td><td class="mono">${esc(l.account_id)}</td>
     <td style="color:${l.delta >= 0 ? 'var(--success)' : 'var(--danger)'}">${l.delta >= 0 ? '+' : ''}${fmt(l.delta)}</td>
     <td>${fmt(l.balance_after)}</td><td>${esc(l.type)}</td><td class="mono">${esc(l.reference || '-')}</td>
     <td>${esc(l.note || '-')}</td><td>${esc(l.operator || '-')}</td></tr>`,
    '暂无积分流水');
  c.innerHTML = `<div class="card"><div class="card-head"><h3>积分流水</h3><span class="hint">最近 500 条，与 宙斯AIGC 钱包同步</span></div>${rows}</div>`;
}

async function renderLogs(c) {
  const kind = state.logKind || '';
  const q = state.logQuery || '';
  const d = await api(`/request-logs?limit=300&kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(q)}`);
  const rows = table(['时间', '类型', '请求', '状态', '耗时', '说明'], d.items, (r) => {
    const t = String(r.ts || '').replace('T', ' ').slice(0, 19);
    const isModel = r.kind === 'model';
    const bad = (r.status && r.status >= 400) || (!r.status && isModel);
    return `<tr><td class="mono">${esc(t)}</td>
      <td>${isModel ? '模型调用' : '前端请求'}</td>
      <td class="mono" style="max-width:520px;word-break:break-all">${esc(r.method)} ${esc(r.target)}</td>
      <td style="color:${bad ? 'var(--danger)' : 'var(--success)'}">${r.status || '-'}</td>
      <td>${fmt(r.ms)} ms</td>
      <td>${esc(r.note || '-')}</td></tr>`;
  }, '暂无日志，在前端操作几下后点「刷新」');
  c.innerHTML = `<div class="card">
    <div class="card-head"><div><h3>接口日志</h3>
      <span class="hint">内存保留最近 500 条（重启清空）；「前端请求」看请求是否真的发出，「模型调用」看外部 AI 接口是否被调用</span></div></div>
    <div style="display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap;align-items:center">
      <label style="font-size:13px;color:var(--muted)">类型
        <select id="logKindFilter" style="margin-left:6px">
          <option value="">全部</option>
          <option value="inbound" ${kind === 'inbound' ? 'selected' : ''}>前端请求</option>
          <option value="model" ${kind === 'model' ? 'selected' : ''}>模型调用</option>
        </select></label>
      <input id="logQuery" placeholder="按路径 / 说明搜索" value="${esc(q)}" style="padding:6px 10px;border:1px solid var(--line);border-radius:8px;font-size:13px;min-width:220px">
      <button class="btn sm" id="logSearch">查询</button>
      <button class="btn sm" id="logRefresh">刷新</button>
      <span class="hint">共 ${d.items.length} 条</span>
    </div>${rows}</div>`;
  $('logKindFilter').onchange = (e) => { state.logKind = e.target.value; renderLogs(c); };
  $('logSearch').onclick = () => { state.logQuery = $('logQuery').value.trim(); renderLogs(c); };
  $('logQuery').onkeydown = (e) => { if (e.key === 'Enter') { state.logQuery = e.target.value.trim(); renderLogs(c); } };
  $('logRefresh').onclick = () => renderLogs(c);
}

async function renderPricing(c) {
  const d = await api('/pricing');
  const rows = table(['服务类型', '模型', '消耗积分', '计量单位', '状态', '操作'], d.items, p =>
    `<tr><td>${esc(p.service_type)}</td><td class="mono">${esc(p.model)}</td><td>${fmt(p.credits_per_unit)}</td><td>${esc(p.unit)}</td>
     <td>${statusBadge(p.enabled ? 'active' : 'disabled')}</td>
     <td><div class="actions"><button class="btn sm" data-edit="${p.id}">编辑</button><button class="btn sm danger" data-del="${p.id}">删除</button></div></td></tr>`,
    '还没有定价规则');
  const fields = [
    { key: 'service_type', label: '服务类型', type: 'select', options: MODEL_TYPE_OPTIONS },
    { key: 'model', label: '模型名称', required: true },
    { key: 'credits_per_unit', label: '每单位消耗积分', type: 'number' },
    { key: 'unit', label: '计量单位', type: 'select', options: [['call', '每次调用'], ['1k_tokens', '每千 Token'], ['image', '每张图'], ['second', '每秒视频']] },
    { key: 'enabled', label: '启用', type: 'select', options: BOOL_OPTIONS },
  ];
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>积分定价</h3><span class="hint">配置模型调用的积分换算规则</span></div>
    <button class="btn primary" id="addPrice">+ 新增规则</button></div>${rows}</div>`;
  $('addPrice').onclick = () => openForm('新增定价规则', fields, { credits_per_unit: 1, enabled: '1' }, v => api('/pricing', 'POST', v));
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const p = d.items.find(x => x.id === b.dataset.edit);
    openForm('编辑定价规则', fields, p, v => api('/pricing/' + p.id, 'PUT', v));
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除该定价规则？', () => api('/pricing/' + b.dataset.del, 'DELETE')));
}

async function renderPackages(c) {
  const d = await api('/packages');
  const rows = table(['套餐名称', '价格', '基础积分', '赠送积分', '实际获得', '状态', '操作'], d.items, p =>
    `<tr><td><b>${esc(p.name)}</b></td><td>¥${fmt(p.price_cny)}</td><td>${fmt(p.credits)}</td><td>${fmt(p.bonus_credits)}</td>
     <td><b>${fmt(Number(p.credits) + Number(p.bonus_credits))}</b></td><td>${statusBadge(p.status)}</td>
     <td><div class="actions"><button class="btn sm" data-edit="${p.id}">编辑</button><button class="btn sm danger" data-del="${p.id}">删除</button></div></td></tr>`,
    '还没有充值套餐');
  const fields = [
    { key: 'name', label: '套餐名称', required: true },
    { key: 'price_cny', label: '价格（元）', type: 'number', required: true },
    { key: 'credits', label: '基础积分', type: 'number', required: true },
    { key: 'bonus_credits', label: '赠送积分', type: 'number' },
    { key: 'sort_order', label: '排序', type: 'number' },
    { key: 'status', label: '状态', type: 'select', options: [['active', '启用'], ['disabled', '停用']] },
  ];
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>充值套餐</h3><span class="hint">金额与积分的换算关系</span></div>
    <button class="btn primary" id="addPkg">+ 新增套餐</button></div>${rows}</div>`;
  $('addPkg').onclick = () => openForm('新增充值套餐', fields, { sort_order: 0, bonus_credits: 0 }, v => api('/packages', 'POST', v));
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const p = d.items.find(x => x.id === b.dataset.edit);
    openForm('编辑套餐', fields, p, v => api('/packages/' + p.id, 'PUT', v));
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除该套餐？已生成订单不受影响。', () => api('/packages/' + b.dataset.del, 'DELETE')));
}

async function renderRechargeConfig(c) {
  const d = await api('/recharge-config');
  const cfg = d.config || {};
  const box = (id, key, src, label) => `<div><label style="font-size:12.5px;font-weight:700">${label}</label>
    <div id="${id}" style="width:180px;height:180px;border:1px dashed #d7dbe7;border-radius:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fafbff;margin:8px 0">${src ? `<img src="${esc(src)}" style="max-width:100%;max-height:100%">` : '<span style="color:#9aa3b8;font-size:12px">未配置</span>'}</div>
    <input type="file" accept="image/*" data-qr="${key}" style="font-size:12px">
    <button class="btn sm" data-clear="${key}" style="margin-left:6px">清除</button></div>`;
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>充值配置</h3><span class="hint">用户在充值页点击套餐后展示对应收款码；付款后由管理员核实并发放 CDK</span></div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-bottom:16px">${box('qrWechat', 'qr_wechat', cfg.qr_wechat, '微信收款码')}${box('qrAlipay', 'qr_alipay', cfg.qr_alipay, '支付宝收款码')}</div>
    <div style="margin-bottom:12px"><label style="font-size:12.5px;font-weight:700">客服微信</label><input id="cfgCustomer" value="${esc(cfg.customer_wechat || '')}" placeholder="例如：north_service" style="width:100%;max-width:420px;display:block;margin-top:6px;padding:9px 11px;border:1px solid #d7dbe7;border-radius:8px"></div>
    <div style="margin-bottom:14px"><label style="font-size:12.5px;font-weight:700">到账说明</label><input id="cfgNote" value="${esc(cfg.payee_note || '')}" placeholder="例如：付款后联系客服领取 CDK" style="width:100%;max-width:420px;display:block;margin-top:6px;padding:9px 11px;border:1px solid #d7dbe7;border-radius:8px"></div>
    <button class="btn primary" id="saveCfg">保存配置</button></div>`;
  const pending = {};
  const boxOf = (k) => c.querySelector(k === 'qr_wechat' ? '#qrWechat' : '#qrAlipay');
  c.querySelectorAll('[data-qr]').forEach((inp) => {
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      if (f.size > 1024 * 1024) return toast('图片不能超过 1MB');
      const reader = new FileReader();
      reader.onload = () => {
        pending[inp.dataset.qr] = reader.result;
        const el = boxOf(inp.dataset.qr);
        if (el) el.innerHTML = `<img src="${reader.result}" style="max-width:100%;max-height:100%">`;
      };
      reader.readAsDataURL(f);
    };
  });
  c.querySelectorAll('[data-clear]').forEach((b) => {
    b.onclick = () => {
      pending[b.dataset.clear] = '';
      const el = boxOf(b.dataset.clear);
      if (el) el.innerHTML = '<span style="color:#9aa3b8;font-size:12px">未配置</span>';
    };
  });
  $('saveCfg').onclick = async () => {
    const body = Object.assign({}, pending, {
      customer_wechat: $('cfgCustomer').value.trim(),
      payee_note: $('cfgNote').value.trim(),
    });
    try { await api('/recharge-config', 'PATCH', body); toast('充值配置已保存'); }
    catch (e) { toast(e.message); }
  };
}

async function renderRedeemCodes(c) {
  const [codeRes, pkgRes] = await Promise.all([api('/redeem-codes'), api('/packages')]);
  const codes = codeRes.items || [];
  const pkgs = pkgRes.items || [];
  const groups = new Map();
  const ensure = (credits, name) => {
    const k = Number(credits);
    if (!groups.has(k)) groups.set(k, { credits: k, name: name || '', list: [] });
    return groups.get(k);
  };
  pkgs.forEach((p) => { if (p.status === 'active') ensure(Number(p.credits) + Number(p.bonus_credits || 0), p.name); });
  // 面额 → 金额映射，便于区分不同档位（无套餐时按 1 元 = 10 积分兜底）
  const priceByCredits = new Map();
  pkgs.forEach((p) => {
    if (p.status === 'active') {
      priceByCredits.set(Number(p.credits) + Number(p.bonus_credits || 0), Number(p.price_cny));
    }
  });
  const priceOf = (credits) => (priceByCredits.has(Number(credits)) ? priceByCredits.get(Number(credits)) : Number(credits) / 10);
  codes.forEach((r) => { ensure(r.credits).list.push(r); });
  const keys = Array.from(groups.keys()).sort((a, b) => b - a);
  const chip = (r) => {
    const used = r.status === 'used';
    const disabled = r.status === 'disabled';
    const cls = used ? 'rc-chip used' : disabled ? 'rc-chip disabled' : 'rc-chip';
    const price = priceOf(r.credits);
    const meta = used ? `已使用${r.used_at ? ' · ' + String(r.used_at).replace('T', ' ').slice(0, 16) : ''} · ¥${fmt(price)}`
      : disabled ? `已停用 · ¥${fmt(price)}` : `可用 · ¥${fmt(price)}`;
    const actions = used
      ? `<button class="btn sm" data-regen="${r.id}">重新生成</button>`
      : disabled
        ? ''
        : `<button class="btn sm" data-copy="${esc(r.code)}">复制</button><button class="btn sm" data-disable="${r.id}">停用</button>`;
    return `<div class="${cls}">
      <code>${esc(r.code)}</code>
      <div class="rc-meta">${meta}</div>
      <div class="rc-actions">${actions}${used ? '' : `<button class="btn sm danger" data-del="${r.id}">删除</button>`}</div>
    </div>`;
  };
  const groupHtml = keys.map((k) => {
    const g = groups.get(k);
    const activeN = g.list.filter((r) => r.status === 'active').length;
    const usedN = g.list.filter((r) => r.status === 'used').length;
    return `<details class="rc-group" data-group>
      <summary><span class="rc-title">${fmt(k)} 积分</span>
        <span class="rc-price">¥${fmt(priceOf(k))}</span>
        <span class="badge green">可用 ${activeN}</span>
        <span class="badge blue">已使用 ${usedN}</span>
        <span class="rc-sub">${esc(g.name || '')}</span>
        <span class="rc-count">共 ${g.list.length} 张</span></summary>
      <div class="rc-grid">${g.list.length ? g.list.map(chip).join('') : '<div style="grid-column:1/-1;color:#9aa3b8;font-size:12.5px;padding:6px 0">该面额还没有兑换码，点击右上角批量生成</div>'}</div>
    </details>`;
  }).join('');
  c.innerHTML = `<style>
    .rc-group{border:1px solid #e3e7f0;border-radius:12px;margin-bottom:12px;background:#fff;overflow:hidden}
    .rc-group summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:13px 16px;background:#fafbff;flex-wrap:wrap}
    .rc-group summary::-webkit-details-marker{display:none}
    .rc-group summary::before{content:'▸';font-size:12px;color:#8a93a8;transition:.15s}
    .rc-group[open] summary::before{transform:rotate(90deg)}
    .rc-title{font-weight:800;font-size:13.5px}
    .rc-price{font-weight:800;font-size:12.5px;color:#5b5bd6;background:#f1f0ff;border-radius:999px;padding:2px 9px}
    .rc-sub{color:#8a93a8;font-size:12px}
    .rc-count{margin-left:auto;color:#9aa3b8;font-size:12px}
    .rc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;padding:14px}
    .rc-chip{border:1px solid #e3e7f0;border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;background:#fff}
    .rc-chip code{font-size:12.5px;letter-spacing:.5px;word-break:break-all;font-family:ui-monospace,Consolas,monospace;color:#2b3550}
    .rc-meta{font-size:11px;color:#8a93a8}
    .rc-actions{display:flex;gap:6px;flex-wrap:wrap}
    .rc-chip.used{opacity:.55;filter:grayscale(1);background:#f5f6fa}
    .rc-chip.used code{text-decoration:line-through}
    .rc-chip.disabled{opacity:.6;background:#fff7f7}
  </style>
  <div class="card"><div class="card-head"><div><h3>兑换码</h3><span class="hint">按面额分组收纳；已使用的码置灰标注，可一键重新生成</span></div>
    <div class="actions"><button class="btn" id="expandAll">展开全部</button><button class="btn" id="collapseAll">收起全部</button>
    <button class="btn primary" id="seedAll">按套餐批量生成 10 组</button><button class="btn" id="addCode">自定义生成</button></div></div>
    ${groupHtml || '<div style="color:#9aa3b8;padding:20px">还没有兑换码</div>'}</div>`;
  $('seedAll').onclick = () => confirmAction('将为每个套餐面额各生成 10 组兑换码，确认继续？',
    () => api('/redeem-codes/batch-by-packages', 'POST', { count: 10 })
      .then((res) => toast(`已生成 ${res.count} 张（${res.groups} 个面额）`)));
  $('expandAll').onclick = () => document.querySelectorAll('[data-group]').forEach((d) => { d.open = true; });
  $('collapseAll').onclick = () => document.querySelectorAll('[data-group]').forEach((d) => { d.open = false; });
  const fields = [
    { key: 'credits', label: '每张积分面额', type: 'number', required: true },
    { key: 'count', label: '生成数量（最多 200）', type: 'number', required: true },
    { key: 'prefix', label: '前缀', placeholder: 'NA' },
    { key: 'batch', label: '批次备注', placeholder: '留空自动生成' },
    { key: 'expires_at', label: '过期时间（可选，ISO）', placeholder: '2026-12-31T23:59:59Z' },
    { key: 'note', label: '备注', full: true },
  ];
  $('addCode').onclick = () => openForm('自定义生成兑换码', fields, { credits: 1000, count: 10, prefix: 'NA' },
    (v) => api('/redeem-codes', 'POST', v).then((res) => toast(`已生成 ${res.count} 张兑换码`)));
  document.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => {
    const text = b.dataset.copy;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast('已复制')).catch(() => toast(text));
    } else { toast(text); }
  });
  document.querySelectorAll('[data-regen]').forEach((b) => b.onclick = () =>
    confirmAction('重新生成一张同面额的可用兑换码？旧码会保留为“已使用”。',
      () => api('/redeem-codes/' + b.dataset.regen + '/regenerate', 'POST', {}).then((res) => toast('新兑换码：' + res.code))));
  document.querySelectorAll('[data-disable]').forEach((b) => b.onclick = () =>
    confirmAction('停用该兑换码？停用后不可再被兑换。', () => api('/redeem-codes/' + b.dataset.disable, 'PATCH', { status: 'disabled' })));
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = () =>
    confirmAction('删除该兑换码？删除后不可恢复。', () => api('/redeem-codes/' + b.dataset.del, 'DELETE')));
}

async function renderOrders(c) {
  const d = await api('/orders');
  const users = (await api('/users')).items;
  const pkgs = (await api('/packages')).items;
  const payLabel = { manual: '手动记账', wechat: '微信支付', alipay: '支付宝' };
  const rows = table(['订单号', '用户', '套餐', '积分', '金额', '支付方式', '状态', '操作'], d.items, o =>
    `<tr><td class="mono">${esc(o.order_no)}</td><td>${esc(users.find(u => u.id === o.user_id)?.display_name || o.user_id || '-')}</td>
     <td>${esc(pkgs.find(p => p.id === o.package_id)?.name || '-')}</td><td>${fmt(o.credits)}</td><td>¥${fmt(o.amount_cny)}</td>
     <td>${esc(payLabel[o.pay_method] || o.pay_method)}</td><td>${statusBadge(o.status)}</td>
     <td><div class="actions">${o.status === 'pending' ? `<button class="btn sm" data-pay="${o.id}">确认到账</button><button class="btn sm" data-cancel="${o.id}">取消</button>` : '-'}</div></td></tr>`,
    '还没有充值订单');
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>充值订单</h3><span class="hint">在线支付需先配置商户资料；未配置时可用手动记账</span></div>
    <button class="btn primary" id="addOrder">+ 创建订单</button></div>${rows}</div>`;
  $('addOrder').onclick = () => openForm('创建充值订单', [
    { key: 'user_id', label: '用户', type: 'select', required: true, options: users.map(u => [u.id, u.display_name || u.username]), full: true },
    { key: 'package_id', label: '套餐', type: 'select', required: true, options: pkgs.map(p => [p.id, `${p.name} · ¥${p.price_cny}`]), full: true },
    { key: 'pay_method', label: '支付方式', type: 'select', options: [['manual', '手动记账'], ['wechat', '微信支付'], ['alipay', '支付宝']] },
    { key: 'note', label: '备注' },
  ], {}, v => api('/orders', 'POST', v));
  document.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => openForm('确认到账', [
    { key: 'transaction_id', label: '交易流水号', full: true },
    { key: 'note', label: '备注', full: true },
  ], {}, async v => { await api('/orders/' + b.dataset.pay + '/confirm', 'POST', v); toast('积分已到账'); }));
  document.querySelectorAll('[data-cancel]').forEach(b => b.onclick = () => confirmAction('确定取消该订单？', () => api('/orders/' + b.dataset.cancel + '/cancel', 'POST', {})));
}

async function renderPayment(c) {
  const d = await api('/pay-configs');
  const blocks = d.items.map(p => {
    const cfg = p.config || {};
    const fields = p.provider === 'wechat' ? [
      { key: 'appid', label: 'AppID' }, { key: 'mch_id', label: '商户号 MCH ID' },
      { key: 'api_v3_key', label: 'API v3 密钥' }, { key: 'serial_no', label: '证书序列号' },
      { key: 'app_private_key', label: '商户私钥（PEM）', type: 'textarea', full: true, rows: 4 },
      { key: 'notify_url', label: '支付回调地址', full: true, placeholder: 'https://你的域名/api/pay/wechat/notify' },
    ] : [
      { key: 'app_id', label: 'AppID' }, { key: 'private_key', label: '应用私钥', type: 'textarea', full: true, rows: 4 },
      { key: 'alipay_public_key', label: '支付宝公钥', type: 'textarea', full: true, rows: 4 },
      { key: 'notify_url', label: '支付回调地址', full: true, placeholder: 'https://你的域名/api/pay/alipay/notify' },
    ];
    const providerName = p.provider === 'wechat' ? '微信支付' : '支付宝';
    const cardId = 'pay-' + p.provider;
    return `<div class="card"><div class="card-head"><div><h3>${providerName}</h3>
      <span class="hint">${p.enabled ? '已启用' : '未启用'} · 最近更新 ${esc(p.updated_at || '-')}</span></div>
      <button class="btn primary" id="save-${p.provider}">保存配置</button></div>
      <div id="${cardId}">${fields.map(f => `<div class="field" style="margin-bottom:12px"><label>${esc(f.label)}</label>
        ${f.type === 'textarea' ? `<textarea data-key="${f.key}" rows="${f.rows || 3}" placeholder="${esc(cfg[f.key] ? '已配置（留空则不修改）' : f.placeholder || '')}"></textarea>` : `<input data-key="${f.key}" value="" placeholder="${esc(cfg[f.key] ? '已配置（留空则不修改）' : f.placeholder || '')}">`}
        </div>`).join('')}</div>
      <label style="display:flex;align-items:center;gap:8px;font-size:13px"><input type="checkbox" id="enable-${p.provider}" ${p.enabled ? 'checked' : ''}> 启用该支付渠道</label>
      </div>`;
  });
  c.innerHTML = `<div class="card" style="border-left:3px solid var(--primary)">
    <b>关于真实在线支付</b><p style="color:var(--muted);margin:6px 0 0;font-size:13px">
    回调接口已预留：<span class="mono">/api/pay/wechat/notify</span>、<span class="mono">/api/pay/alipay/notify</span>。
    由于尚未接入商户证书，系统不会接受未验签的回调，避免伪造充值。请填写商户资料并完成验签后再启用；在此之前请使用「手动记账」创建订单。</p></div>${blocks.join('')}`;
  for (const p of d.items) {
    $('save-' + p.provider).onclick = async () => {
      const cfg = {};
      document.querySelectorAll(`#pay-${p.provider} [data-key]`).forEach(el => { if (el.value.trim()) cfg[el.dataset.key] = el.value.trim(); });
      try {
        await api('/pay-configs/' + p.provider, 'PUT', { config: cfg, enabled: $('enable-' + p.provider).checked ? 1 : 0 });
        toast('支付配置已保存'); await render();
      } catch (e) { toast(e.message, true); }
    };
  }
}

const FEEDBACK_CAT_LABEL = {
  unreasonable: '不合理', inconsistent: '不协调', bug: 'Bug', suggestion: '建议', other: '其他',
};
const FEEDBACK_STATUS_LABEL = {
  new: '待处理', processing: '处理中', fixed: '已修复', ignored: '已忽略',
};
function feedbackBadge(s) {
  const cls = { new: 'blue', processing: 'blue', fixed: 'green', ignored: 'red' }[s] || '';
  return `<span class="badge ${cls}">${esc(FEEDBACK_STATUS_LABEL[s] || s || '-')}</span>`;
}

async function renderFeedback(c) {
  const status = state.fbStatus || '';
  const category = state.fbCategory || '';
  const d = await api('/feedback?status=' + encodeURIComponent(status) + '&category=' + encodeURIComponent(category));
  const rows = table(['时间', '来源用户', '分类', '反馈内容', '页面', '状态', '操作'], d.items, f =>
    `<tr><td>${esc(String(f.created_at || '').slice(5, 16).replace('T', ' '))}</td>
     <td>${esc(f.username || f.user_id || f.visitor_id || '匿名')}</td>
     <td>${esc(FEEDBACK_CAT_LABEL[f.category] || f.category)}</td>
     <td>${esc(String(f.content || '').slice(0, 90))}${String(f.content || '').length > 90 ? '…' : ''}</td>
     <td class="mono" title="${esc(f.page_url || '')}">${esc(String(f.page_url || '-').replace(/^https?:\/\//, '').slice(0, 52))}</td>
     <td>${feedbackBadge(f.status)}</td>
     <td><div class="actions"><button class="btn sm" data-fb="${f.id}">处理</button></div></td></tr>`,
    '还没有用户反馈');
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>用户反馈</h3>
    <span class="hint">前端聊天窗口提交的内容会先入库，再按状态跟踪修复</span></div></div>
    <div style="display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap">
      <label style="font-size:13px;color:var(--muted)">状态
        <select id="fbStatusFilter" style="margin-left:6px">
          <option value="">全部</option>${Object.keys(FEEDBACK_STATUS_LABEL).map(k =>
            `<option value="${k}" ${status === k ? 'selected' : ''}>${FEEDBACK_STATUS_LABEL[k]}</option>`).join('')}
        </select></label>
      <label style="font-size:13px;color:var(--muted)">分类
        <select id="fbCatFilter" style="margin-left:6px">
          <option value="">全部</option>${Object.keys(FEEDBACK_CAT_LABEL).map(k =>
            `<option value="${k}" ${category === k ? 'selected' : ''}>${FEEDBACK_CAT_LABEL[k]}</option>`).join('')}
        </select></label>
      <span class="hint">共 ${d.items.length} 条</span>
    </div>${rows}</div>`;
  $('fbStatusFilter').onchange = (e) => { state.fbStatus = e.target.value; renderFeedback(c); };
  $('fbCatFilter').onchange = (e) => { state.fbCategory = e.target.value; renderFeedback(c); };
  document.querySelectorAll('[data-fb]').forEach(b => b.onclick = () => {
    const f = d.items.find(x => x.id === b.dataset.fb);
    if (!f) return;
    openModal('处理用户反馈', `<div style="font-size:13px;line-height:1.8">
      <p style="margin:0"><b>分类：</b>${esc(FEEDBACK_CAT_LABEL[f.category] || f.category)}　<b>用户：</b>${esc(f.username || f.visitor_id || '匿名')}</p>
      <p style="margin:0"><b>时间：</b>${esc(f.created_at)}</p>
      <p style="margin:0"><b>页面：</b>${esc(f.page_url || '-')}</p>
      <p style="margin:0"><b>项目：</b>${esc(f.project_id || '-')}</p>
      <p style="margin:6px 0"><b>反馈内容：</b></p>
      <div style="background:var(--soft,#f7f8fc);border:1px solid var(--line);border-radius:8px;padding:10px;white-space:pre-wrap">${esc(f.content)}</div>
      </div>
      <div class="field full" style="margin-top:12px"><label>处理状态</label>
        <select id="fbStatusSel">${Object.keys(FEEDBACK_STATUS_LABEL).map(k =>
          `<option value="${k}" ${f.status === k ? 'selected' : ''}>${FEEDBACK_STATUS_LABEL[k]}</option>`).join('')}</select></div>
      <div class="field full"><label>处理说明 / 修复结果（前端用户可见）</label>
        <textarea id="fbReply" rows="4" placeholder="例如：已修复，刷新页面即可生效">${esc(f.reply || '')}</textarea></div>`,
      '<button class="btn" data-close>关闭</button><button class="btn primary" id="fbSave">保存处理</button>');
    $('fbSave').onclick = async () => {
      try {
        await api('/feedback/' + f.id, 'POST', { status: $('fbStatusSel').value, reply: $('fbReply').value });
        closeModal(); await render(); toast('反馈处理状态已更新');
      } catch (e) { toast(e.message, true); }
    };
  });
}

async function renderAdmins(c) {
  const d = await api('/admins');
  const rows = table(['账号', '显示名', '角色', '状态', '最后登录', '操作'], d.items, a =>
    `<tr><td class="mono">${esc(a.username)}</td><td>${esc(a.display_name)}</td><td>${a.role === 'superadmin' ? '超级管理员' : '管理员'}</td>
     <td>${statusBadge(a.status)}</td><td>${esc(a.last_login_at || '-')}</td>
     <td><div class="actions"><button class="btn sm" data-edit="${a.id}">编辑</button>${a.username !== 'admin' ? `<button class="btn sm danger" data-del="${a.id}">删除</button>` : ''}</div></td></tr>`,
    '还没有管理员');
  const fields = [
    { key: 'username', label: '登录账号', required: true, disabled: false },
    { key: 'display_name', label: '显示名称' },
    { key: 'password', label: '密码（新增必填，编辑留空不改）', type: 'password' },
    { key: 'role', label: '角色', type: 'select', options: [['admin', '管理员'], ['superadmin', '超级管理员']] },
    { key: 'status', label: '状态', type: 'select', options: [['active', '启用'], ['disabled', '停用']] },
  ];
  c.innerHTML = `<div class="card"><div class="card-head"><h3>管理员账号</h3><button class="btn primary" id="addAdmin">+ 新增管理员</button></div>${rows}</div>`;
  $('addAdmin').onclick = () => openForm('新增管理员', fields, { role: 'admin' }, v => api('/admins', 'POST', v));
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const a = d.items.find(x => x.id === b.dataset.edit);
    openForm('编辑管理员', fields.map(f => f.key === 'username' ? { ...f, disabled: true } : f), a,
      v => api('/admins/' + a.id, 'PUT', v));
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除该管理员？', () => api('/admins/' + b.dataset.del, 'DELETE')));
}

// ---------- 提示词与界面配置 ----------
const PROMPT_CATEGORY_LABEL = {
  novel: '小说创作', script: '剧本生成', asset: '资产提取', asset_image: '资产图', storyboard: '分镜',
  video: '视频', viral: '爆款图', other: '其他',
};
const PROMPT_CATEGORY_OPTIONS = Object.entries(PROMPT_CATEGORY_LABEL);

function configSourceHint(d) {
  return d?.source === 'local'
    ? `<span class="badge red">云端不可用 · 本地镜像</span> ${esc(d.warning || '')}`
    : '<span class="badge green">云端已同步</span>';
}

async function renderSkillPacks(c) {
  const d = await api('/skill-packs');
  const rows = table(['环节', '版本', '体量（估算）', '状态', '操作'], d.modules || [], (m) => `<tr>
    <td>${esc(m.title)}</td>
    <td class="mono">${esc(m.version)}</td>
    <td>${fmt(m.est_tokens)} tokens <span class="hint">/ 预算 ${fmt(m.token_budget)}</span></td>
    <td>${m.enabled ? '<span class="badge green">已启用</span>' : '<span class="badge red">已停用</span>'}</td>
    <td><button class="btn sm ${m.enabled ? 'ghost' : 'primary'}" data-skill="${esc(m.key)}" data-enable="${m.enabled ? '0' : '1'}">${m.enabled ? '停用' : '启用'}</button></td>
  </tr>`, '暂无方法包模块');
  c.innerHTML = `<div class="card"><div class="card-head"><h3>${esc(d.pack.vendor)} · ${esc(d.pack.version)}</h3>
    <span class="hint">许可 ${esc(d.pack.license)}　接入于 ${esc(d.pack.integrated_at)}</span></div>
    <p class="hint">方法包按环节注入提示词：剧本（小说转剧本）、分镜、资产提取。停用后下一次调用即回到接入前提示词，无需重启；方法包原文仅在服务端使用，不会返回给前端。</p>
    ${rows}</div>`;
  c.querySelectorAll('[data-skill]').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api('/skill-packs/toggle', 'POST', { key: btn.dataset.skill, enabled: btn.dataset.enable === '1' });
        toast('已更新');
        render();
      } catch (e) { toast(e.message, true); btn.disabled = false; }
    };
  });
}

async function renderPrompts(c) {
  const d = await api('/config/prompts');
  const items = d.items || [];
  const cats = [...new Set(items.map(p => p.category))];
  if (!state.promptCat || !cats.includes(state.promptCat)) state.promptCat = cats[0] || '';
  const visible = state.promptCat ? items.filter(p => p.category === state.promptCat) : items;
  const rows = table(['模板名称', '标识 code', '变量', '状态', '更新时间', '操作'], visible, p => {
    const vars = Array.isArray(p.variables) ? p.variables : (() => { try { return JSON.parse(p.variables || '[]'); } catch (_) { return []; } })();
    return `<tr><td><b>${esc(p.name)}</b><span class="sub">${esc(PROMPT_CATEGORY_LABEL[p.category] || p.category)}</span></td>
      <td class="mono">${esc(p.code)}</td><td>${vars.length ? vars.map(v => `<span class="badge">${esc(v)}</span>`).join(' ') : '-'}</td>
      <td>${p.enabled ? '<span class="badge green">启用</span>' : '<span class="badge red">停用</span>'}</td>
      <td>${esc((p.updated_at || '').slice(0, 16).replace('T', ' '))}</td>
      <td><div class="actions"><button class="btn sm" data-edit="${esc(p.id)}">编辑</button><button class="btn sm danger" data-del="${esc(p.id)}">删除</button></div></td></tr>`;
  }, '还没有提示词模板');
  const tabs = cats.map(k => `<button class="btn sm ${k === state.promptCat ? 'primary' : ''}" data-cat="${esc(k)}">${esc(PROMPT_CATEGORY_LABEL[k] || k)} (${items.filter(p => p.category === k).length})</button>`).join('');
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>提示词模板</h3>
    <span class="hint">模板以 code 作为全局变量键写入 /public.prompts，生成流程读取该 code 才会生效；要改现有行为请编辑同 code 模板。新增后约 30 秒内生效 · ${configSourceHint(d)}</span></div>
    <button class="btn primary" id="addPrompt">+ 新增模板</button></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">${tabs}</div>${rows}</div>`;
  $('addPrompt').onclick = () => promptForm(null, cats);
  document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { state.promptCat = b.dataset.cat; render(); });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    promptForm(items.find(x => x.id === b.dataset.edit), cats);
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmAction('删除该提示词模板？前端将回退到内置默认。',
    () => api('/config/prompts/delete', 'POST', { id: b.dataset.del })));
}

function promptForm(p, cats) {
  const fields = [
    { key: 'name', label: '模板名称', required: true },
    { key: 'code', label: '标识 code（英文数字下划线，生成逻辑按它读取）', required: true, disabled: !!p, placeholder: '例如 asset_image_station' },
    { key: 'category', label: '分类', type: 'select',
      options: [...new Set([...PROMPT_CATEGORY_OPTIONS, ...cats.map(k => [k, PROMPT_CATEGORY_LABEL[k] || k])])] },
    { key: 'variables', label: '变量占位符（逗号分隔，仅作说明）', full: true, placeholder: 'style, name, episode' },
    { key: 'content', label: '提示词内容（支持多行）', type: 'textarea', rows: 14, full: true },
    { key: 'enabled', label: '启用', type: 'select', options: BOOL_OPTIONS },
    { key: 'sort_order', label: '排序', type: 'number' },
  ];
  const vars = Array.isArray(p?.variables) ? p.variables : (() => { try { return JSON.parse(p?.variables || '[]'); } catch (_) { return []; } })();
  openForm(p ? '编辑提示词模板' : '新增提示词模板', fields,
    p ? { ...p, variables: vars.join(', ') } : { category: state.promptCat || 'asset_image', enabled: 1, sort_order: 99 },
    async v => {
      await api('/config/prompts', 'POST', {
        ...(p || {}), ...v,
        variables: v.variables.split(/[,，]/).map(s => s.trim()).filter(Boolean),
      });
      // 保存后切到该模板所在分类，避免新增项因停留在别的分类标签而看起来“消失”。
      if (v.category) state.promptCat = v.category;
      toast('已保存并同步云端');
    });
}

async function readKv(key, fallback) {
  const d = await api('/config/kv');
  const row = (d.items || []).find(i => i.key === key);
  let hint = configSourceHint(d);
  if (d?.source !== 'local' && row?.updated_at) {
    hint += ` · 更新于 ${esc(String(row.updated_at).slice(0, 19).replace('T', ' '))}`;
  }
  return { value: row?.value ?? fallback, sourceHint: hint };
}

const STYLE_PRESET_FIELDS = [
  { key: 'key', label: '标识 key（英文，如 photoreal / 3d_anime）', required: true },
  { key: 'name', label: '风格名称', required: true },
  { key: 'desc', label: '风格说明', full: true },
  { key: 'asset_style_zh', label: '资产图风格词（中文，直接拼在资产生图提示词最前）', type: 'textarea', rows: 3, full: true },
  { key: 'image_prompt_prefix', label: '通用英文风格前缀（分镜/视频/生图）', type: 'textarea', rows: 3, full: true },
  { key: 'image_prompt_suffix', label: '通用英文风格后缀', type: 'textarea', rows: 2, full: true },
  { key: 'negative_prompt', label: '负面提示词', type: 'textarea', rows: 2, full: true },
  { key: 'storyboard_style_hint', label: '分镜风格提示', type: 'textarea', rows: 2, full: true },
  { key: 'script_visual_hint', label: '剧本画面提示', type: 'textarea', rows: 2, full: true },
  { key: 'character_consistency_rule', label: '角色一致性规则', type: 'textarea', rows: 2, full: true },
  { key: 'preview', label: '封面图地址（选填）', full: true },
  { key: 'examples', label: '示例图地址（选填，逗号分隔）', full: true },
  { key: 'tags', label: '适合题材标签（选填，逗号分隔）', full: true },
];

function splitList(v) {
  return String(v || '').split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
}

async function renderStyles(c) {
  const { value, sourceHint } = await readKv('style_presets', null);
  const cfg = value && typeof value === 'object' && Array.isArray(value.styles) ? value
    : { default_key: '3d_anime', styles: [] };
  const styles = cfg.styles || [];
  const rows = table(['标识', '名称', '资产图风格词', '默认', '操作'], styles, (s, i) =>
    `<tr><td class="mono">${esc(s.key)}</td><td>${esc(s.name || s.key)}</td>
     <td style="max-width:360px">${esc(s.asset_style_zh || '').slice(0, 90)}</td>
     <td>${cfg.default_key === s.key ? '<span class="badge green">默认</span>' : '<button class="btn sm" data-stdef="' + i + '">设为默认</button>'}</td>
     <td><div class="actions"><button class="btn sm" data-stedit="${i}">编辑</button><button class="btn sm danger" data-stdel="${i}">删除</button></div></td></tr>`,
    '还没有风格预设 · 点右上角「新增风格」创建第一个');
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>画面风格</h3>
    <span class="hint">新建项目与资产图共用此风格库 · 保存后主站约 1 分钟内生效 · ${sourceHint}</span></div>
    <button class="btn primary" id="addStyle">+ 新增风格</button></div>${rows}</div>`;
  const save = async (next) => {
    await api('/config/kv', 'POST', {
      key: 'style_presets', value: next,
      description: '项目画面风格库（新建项目挑选 + 资产图风格词）',
    });
    toast('风格已保存，主站约 1 分钟内刷新生效');
  };
  const normalize = (v, i) => ({
    key: String(v.key || '').trim(), name: String(v.name || '').trim(), desc: v.desc || '',
    asset_style_zh: v.asset_style_zh || '', image_prompt_prefix: v.image_prompt_prefix || '',
    image_prompt_suffix: v.image_prompt_suffix || '', negative_prompt: v.negative_prompt || '',
    storyboard_style_hint: v.storyboard_style_hint || '', script_visual_hint: v.script_visual_hint || '',
    character_consistency_rule: v.character_consistency_rule || '', preview: v.preview || '',
    examples: splitList(v.examples), tags: splitList(v.tags), sort_order: i + 1,
  });
  $('addStyle').onclick = () => openForm('新增画面风格', STYLE_PRESET_FIELDS,
    { asset_style_zh: '', image_prompt_prefix: '', image_prompt_suffix: '' }, async v => {
      const item = normalize(v, styles.length);
      if (!item.key || !item.name) throw new Error('请填写标识 key 与风格名称');
      const next = { default_key: cfg.default_key || item.key, styles: [...styles, item] };
      await save(next);
    });
  document.querySelectorAll('[data-stedit]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.stedit), s = styles[i];
    openForm('编辑画面风格', STYLE_PRESET_FIELDS.map(f => f.key === 'key' ? { ...f, disabled: true } : f), {
      ...s,
      examples: (s.examples || []).join(', '), tags: (s.tags || []).join(', '),
    }, async v => {
      const item = normalize({ ...s, ...v }, i);
      const next = { ...cfg, styles: styles.map((x, idx) => idx === i ? item : x) };
      await save(next);
    });
  });
  document.querySelectorAll('[data-stdef]').forEach(b => b.onclick = () => {
    const s = styles[Number(b.dataset.stdef)];
    return save({ ...cfg, default_key: s.key });
  });
  document.querySelectorAll('[data-stdel]').forEach(b => b.onclick = () => confirmAction('删除这个风格预设？已有项目不受影响。', () => {
    const next = styles.filter((_, idx) => idx !== Number(b.dataset.stdel));
    return save({
      default_key: next.some(s => s.key === cfg.default_key) ? cfg.default_key : (next[0]?.key || ''),
      styles: next,
    });
  }));
}

const THEME_COLORS = [
  ['bg', '页面背景'], ['panel', '面板背景'], ['panel2', '次级面板'], ['line', '边框线'],
  ['text', '主文字'], ['muted', '次要文字'], ['mainColor', '主色调（全局）'],
  ['accent', '副主色'], ['accent2', '强调色'],
  ['canvasWorkspace', '画布工作区背景'],
  ['canvasCardBg', '分镜框背景'],
  ['canvasCardText', '分镜框文字'],
  ['selectionBg', '选中文字底色'],
  ['selectionText', '选中文字颜色'],
];

async function renderTheme(c) {
  const { value, sourceHint } = await readKv('theme', {});
  const t = value && typeof value === 'object' ? value : {};
  const { home: savedHome, ...themeBase } = t;
  const themeForm = {
    mainColor: '#5b5bd6', accent: '#5b5bd6', accent2: '#8b5cf6',
    canvasCardBg: '#f1f4fb', canvasCardText: '#1b2240',
    selectionBg: '#7c3aed', selectionText: '#ffffff',
    ...themeBase,
  };
  const swatches = THEME_COLORS.map(([k, label]) =>
    `<div style="display:flex;align-items:center;gap:6px"><span style="width:18px;height:18px;border-radius:5px;background:${esc(themeForm[k] || '#fff')};border:1px solid var(--line)"></span><span style="font-size:12px;color:var(--muted)">${esc(label)}</span></div>`).join('');
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>界面主题</h3>
    <span class="hint">保存后前端刷新即生效 · ${sourceHint}</span></div>
    <button class="btn primary" id="editTheme">编辑主题</button></div>
    <div style="display:flex;gap:14px;flex-wrap:wrap">${swatches}</div>
    <p class="hint" style="margin-top:14px">字体：${esc(t.font || '系统默认')}　圆角：${esc(t.radius || '10px')}</p>
    <p class="hint">「主色调（全局）」会同步覆盖前端的按钮、标题、强调色，并在浅色 / 深色两种模式下生效，是本页最主要的改色入口。云端统一配置，任何一台电脑上的后台改动都会同步到所有后台和前端。</p>
    <p class="hint">「选中文字底色 / 颜色」用于前端划选文本时的高亮，建议与页面背景明显区分；保存后前端刷新生效。</p></div>`;
  $('editTheme').onclick = () => openForm('编辑界面主题', [
    ...THEME_COLORS.map(([k, label]) => ({ key: k, label, type: 'color' })),
    { key: 'font', label: '字体栈（CSS font-family）', full: true, placeholder: '"Microsoft YaHei UI", system-ui, sans-serif' },
    { key: 'radius', label: '控件圆角', placeholder: '10px' },
  ], themeForm, async v => {
    await api('/config/kv', 'POST', { key: 'theme', value: { ...v, home: savedHome || {} }, description: '界面主题：字体、背景、色调、主色调、选中文字' });
    applyAdminTheme(v);
    toast('主题已保存，前端刷新后生效');
  });
}

// ---------- 首页区域：电影感工作台，深/浅双主题分组编辑 ----------
// 字段与前端 --hb-* 变量一一对应；border/borderHover/glow/shadow 为 CSS 值（非纯色）。
const HOME_GROUPS = [
  { id: 'surface', title: '底色与表面', desc: '背景、卡片、输入框三层底色与卡片阴影', fields: [
    ['bg', '页面背景', 'color'], ['bgElevated', '卡片/导航底', 'color'], ['bgInput', '输入框底', 'color'],
    ['glow', '右上光晕', 'text'], ['shadow', '卡片阴影', 'text'],
  ] },
  { id: 'text', title: '文字层级', desc: '主文字、次级与弱化文字', fields: [
    ['text', '主文字', 'color'], ['textSecondary', '次级文字', 'color'], ['textMuted', '弱化文字', 'color'],
    ['onPrimary', '主按钮文字', 'color'],
  ] },
  { id: 'accent', title: '强调与渐变', desc: '主色、悬停色、点缀色与品牌渐变', fields: [
    ['primary', '主色', 'color'], ['primaryHover', '主色悬停', 'color'], ['accent', '点缀色', 'color'],
    ['gradientFrom', '渐变起', 'color'], ['gradientTo', '渐变止', 'color'],
  ] },
  { id: 'lines', title: '描边与氛围图', desc: '边框、悬停边框与主视觉占位图', fields: [
    ['border', '默认边框', 'text'], ['borderHover', '悬停边框', 'text'], ['heroArt', '氛围图地址', 'text'],
  ] },
];
const HOME_DARK_DEFAULTS = {
  bg: '#0B0B10', bgElevated: '#14141C', bgInput: '#101018',
  border: 'rgba(255,255,255,0.08)', borderHover: 'rgba(139,124,255,0.5)',
  text: '#F4F4F8', textSecondary: '#A8A8B8', textMuted: '#6E6E80',
  primary: '#8B7CFF', primaryHover: '#7A6AF5', accent: '#5AD1E6',
  gradientFrom: '#8B7CFF', gradientTo: '#5AD1E6',
  shadow: '0 8px 30px rgba(0,0,0,0.35)', glow: 'rgba(139,124,255,0.12)',
  onPrimary: '#FFFFFF', heroArt: '/assets/home-hero-dark.png',
};
const HOME_LIGHT_DEFAULTS = {
  bg: '#F7F6FB', bgElevated: '#FFFFFF', bgInput: '#FFFFFF',
  border: 'rgba(27,27,47,0.08)', borderHover: 'rgba(109,94,245,0.5)',
  text: '#1B1B2F', textSecondary: '#55556B', textMuted: '#8A8AA0',
  primary: '#6D5EF5', primaryHover: '#5A4BE0', accent: '#7FD6D0',
  gradientFrom: '#6D5EF5', gradientTo: '#7FD6D0',
  shadow: '0 8px 30px rgba(109,94,245,0.10)', glow: 'rgba(109,94,245,0.10)',
  onPrimary: '#FFFFFF', heroArt: '/assets/home-hero.png',
};
let homeMode = 'dark';
async function renderHomepage(c) {
  const { value, sourceHint } = await readKv('theme', {});
  const t = value && typeof value === 'object' ? value : {};
  const home = t.home && typeof t.home === 'object' ? t.home : {};
  const cur = { ...(homeMode === 'light' ? HOME_LIGHT_DEFAULTS : HOME_DARK_DEFAULTS), ...(home[homeMode] || {}) };
  const swatch = (v, type) => type === 'color'
    ? `<span style="width:18px;height:18px;border-radius:5px;background:${esc(v || '#fff')};border:1px solid var(--line);flex:none"></span>`
    : '';
  const saveMode = async (next) => {
    await api('/config/kv', 'POST', { key: 'theme', value: { ...t, home: { ...home, [homeMode]: next } },
      description: '界面主题：字体、背景、色调、主色调、选中文字、首页区域' });
    toast('首页' + (homeMode === 'light' ? '浅色' : '深色') + '配色已保存，刷新首页生效');
  };
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>首页区域</h3>
    <span class="hint">电影感工作台 · 深/浅双主题 · ${sourceHint}</span></div>
    <button class="btn" id="homeReset">恢复本主题默认</button></div>
    <p class="hint">首页使用独立变量，跟随前端「浅色/深色」切换。请选择主题后分组编辑，保存后刷新首页（Ctrl+F5）生效。</p>
    <div style="display:flex;gap:8px;margin-top:6px">
      <button class="btn ${homeMode === 'dark' ? 'primary' : ''}" data-home-mode="dark">深色主题</button>
      <button class="btn ${homeMode === 'light' ? 'primary' : ''}" data-home-mode="light">浅色主题</button>
    </div></div>
    ${HOME_GROUPS.map(g => `<div class="card"><div class="card-head"><div><h3>${esc(g.title)}</h3>
      <span class="hint">${esc(g.desc)}</span></div>
      <button class="btn primary" data-home-edit="${g.id}">编辑${esc(g.title)}</button></div>
      <div style="display:flex;gap:12px 18px;flex-wrap:wrap">${g.fields.map(([k, label, type]) =>
        `<div style="display:flex;align-items:center;gap:6px;max-width:240px">${swatch(cur[k], type)}<span style="font-size:12px;color:var(--muted)">${esc(label)}：${esc(String(cur[k] ?? '').slice(0, 26))}</span></div>`).join('')}</div></div>`).join('')}`;
  document.querySelectorAll('[data-home-mode]').forEach(btn => btn.onclick = () => {
    homeMode = btn.dataset.homeMode; renderHomepage(c);
  });
  document.querySelectorAll('[data-home-edit]').forEach(btn => btn.onclick = () => {
    const g = HOME_GROUPS.find(x => x.id === btn.dataset.homeEdit);
    if (!g) return;
    openForm('编辑' + (homeMode === 'light' ? '浅色' : '深色') + ' · ' + g.title,
      g.fields.map(([k, label, type]) => ({ key: k, label, type: type === 'color' ? 'color' : 'text' })),
      Object.fromEntries(g.fields.map(([k]) => [k, cur[k] ?? ''])),
      async v => { await saveMode({ ...cur, ...v }); });
  });
  $('homeReset').onclick = () => confirmAction('恢复' + (homeMode === 'light' ? '浅色' : '深色') + '主题默认配色？',
    () => saveMode(homeMode === 'light' ? { ...HOME_LIGHT_DEFAULTS } : { ...HOME_DARK_DEFAULTS }));
}

async function renderLogic(c) {
  const { value, sourceHint } = await readKv('logic', {});
  const l = value && typeof value === 'object' ? value : {};
  const block = (title, obj) => `<div class="card"><div class="card-head"><h3>${esc(title)}</h3></div>
    ${table(['配置项', '当前值'], Object.entries(obj || {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(' → ') : String(v)]),
      ([k, v]) => `<tr><td class="mono">${esc(k)}</td><td>${esc(v)}</td></tr>`, '暂无配置')}</div>`;
  c.innerHTML = `<div class="card"><div class="card-head"><div><h3>生成逻辑框架</h3>
    <span class="hint">生图与生视频的底层结构，改这里影响生成行为 · ${sourceHint}</span></div>
    <button class="btn primary" id="editLogic">编辑 JSON</button></div>
    <p class="hint">提示词模板在「提示词模板」页维护；这里控制参数、默认模式、拼装顺序与参考图策略。</p></div>
    ${block('生图逻辑 image', l.image)}${block('生视频逻辑 video', l.video)}`;
  $('editLogic').onclick = () => openForm('编辑生成逻辑（JSON）', [
    { key: 'raw', label: 'JSON 配置（含 image / video 两个对象）', type: 'textarea', rows: 18, full: true },
  ], { raw: JSON.stringify(l, null, 2) }, async v => {
    let parsed;
    try { parsed = JSON.parse(v.raw); } catch (e) { throw new Error('JSON 格式错误：' + e.message); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('顶层必须是对象');
    await api('/config/kv', 'POST', { key: 'logic', value: parsed, description: '生图/生视频底层逻辑框架' });
    toast('生成逻辑已保存');
  });
}

// ---------- 启动 ----------
(async function boot() {
  try {
    const d = await api('/me');
    state.me = d.admin;
    $('adminLabel').textContent = `${d.admin.display_name || d.admin.username} · ${d.admin.role === 'superadmin' ? '超级管理员' : '管理员'}`;
    $('appShell').style.display = 'flex';
    buildNav();
    loadAdminSelection();
    await render();
  } catch (_) { showLogin(); }
})();

// 前台注册新账号后，用户切回后台标签页时自动刷新当前视图，
// 避免停留在旧数据上误以为"新用户没显示"。仅对数据型页面刷新，且不在编辑弹窗打开时打断。
const LIVE_MODULES = ['dashboard', 'users', 'orders', 'ledger', 'feedback'];
function safeLiveRefresh() {
  if (!state.me || !state.module) return;
  if (document.visibilityState !== 'visible') return;
  const modal = $('modal');
  if (modal && modal.style.display === 'grid') return; // 正在编辑，不打断
  if (!LIVE_MODULES.includes(state.module)) return;
  try { render(); } catch (_) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  safeLiveRefresh();
});
// 定时轮询兜底：即使标签页一直可见（如双屏/不切标签），数据型视图每 10 秒也静默刷新一次，
// 避免"前台刚注册、后台看不到"的困惑。编辑弹窗打开时自动跳过，不影响操作。
setInterval(safeLiveRefresh, 10000);
