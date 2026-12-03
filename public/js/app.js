import { api } from './api.js';
import { S, setData, esc } from './state.js';
import { renderDashboard } from './dashboard.js';
import { renderGraph, initGraph, populateGraphSelect } from './graph.js';
import { renderQueue, initQueue } from './queue.js';
import { renderBookCards, renderKps, initKps, renderBank, initBank, renderRecordForm, renderRecords, initRecords } from './tables.js';

const $ = (id) => document.getElementById(id);
let authMode = 'login';

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2400);
  setTimeout(() => el.remove(), 2800);
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + name));
  if (name === 'graph') renderGraph();
  if (name === 'kps') { renderBookCards(); renderKps(); }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAll() {
  renderDashboard();
  renderQueue();
  renderBookCards();
  renderKps();
  renderBank();
  renderRecordForm();
  renderRecords();
  populateGraphSelect();
  renderGraph();
}

function setAuthUi() {
  if (S.user) {
    $('authBtnText').textContent = '退出登录';
    $('authBtn').classList.remove('primary');
    $('statusPill').className = 'status-pill live';
    $('statusText').textContent = '云端账号 · ' + S.user.email;
    $('banner').textContent = `已登录 ${S.user.email}：记的内容写进你自己的云端账号，按账号隔离；别人打开链接只能看到演示数据。`;
    $('graphBook').value = S.ui.book;
  } else {
    $('authBtnText').textContent = '登录';
    $('authBtn').classList.add('primary');
    $('statusPill').className = 'status-pill demo';
    $('statusText').textContent = '演示数据';
    $('banner').textContent = '未登录：当前展示的是内置演示副本，记的内容不会保存。登录后数据写入你自己的云端账号。';
  }
}

async function loadDemo() {
  const data = await api.demo();
  setData(data);
}

async function loadUserData() {
  let data = await api.data();
  if (!data.knowledgePoints.length) {
    await api.seed();
    data = await api.data();
  }
  setData(data);
}

async function refresh(showToast = true) {
  try {
    if (S.user) await loadUserData(); else await loadDemo();
    renderAll();
    setAuthUi();
    if (showToast) toast(S.user ? '已从云端重新载入' : '已刷新演示数据', 'ok');
  } catch (e) {
    toast(e.message || '刷新失败', 'err');
  }
}

function openAuth(mode = 'login') {
  authMode = mode;
  $('authModal').hidden = false;
  $('authErr').textContent = '';
  $('authNameField').hidden = mode !== 'register';
  $('authTitle').textContent = mode === 'login' ? '登录学习工作台' : '注册一个账号';
  $('authSub').textContent = mode === 'login'
    ? '登录后，记的内容写进你自己的云端账号，按账号隔离。'
    : '注册后自动灌入一套演示数据，之后记的内容都归到你的账号下。';
  $('authSubmit').textContent = mode === 'login' ? '登录' : '注册并进入';
  $('authSwitchTip').textContent = mode === 'login' ? '还没有账号？' : '已经有账号了？';
  $('authSwitch').textContent = mode === 'login' ? '注册一个' : '去登录';
  setTimeout(() => $('authEmail').focus(), 60);
}

function closeAuth() {
  $('authModal').hidden = true;
  $('authForm').reset();
  $('authErr').textContent = '';
}

async function submitAuth(ev) {
  ev.preventDefault();
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;
  const name = $('authName').value.trim();
  $('authErr').textContent = '';
  const btn = $('authSubmit');
  btn.disabled = true;
  btn.textContent = '请稍候…';
  try {
    const res = authMode === 'login' ? await api.login(email, password) : await api.register(email, password, name);
    S.user = res.user;
    closeAuth();
    await loadUserData();
    renderAll();
    setAuthUi();
    toast(authMode === 'login' ? '登录成功，数据已从云端载入' : '注册成功，演示数据已写进你的账号', 'ok');
  } catch (e) {
    $('authErr').textContent = e.message || '操作失败';
  } finally {
    btn.disabled = false;
    btn.textContent = authMode === 'login' ? '登录' : '注册并进入';
  }
}

async function logout() {
  if (!confirm('退出登录？演示数据仍可查看，但新记的内容不会保存。')) return;
  try {
    await api.logout();
    S.user = null;
    await loadDemo();
    renderAll();
    setAuthUi();
    toast('已退出登录');
  } catch (e) {
    toast('退出失败', 'err');
  }
}

function bind() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

  $('authBtn').addEventListener('click', () => { S.user ? logout() : openAuth('login'); });
  $('authForm').addEventListener('submit', submitAuth);
  $('authSwitch').addEventListener('click', () => openAuth(authMode === 'login' ? 'register' : 'login'));
  document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeAuth));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('authModal').hidden) closeAuth(); });

  $('refreshBtn').addEventListener('click', () => refresh(true));

  document.addEventListener('lw:goto-graph', (e) => {
    S.ui.book = e.detail;
    $('graphBook').value = e.detail;
    switchTab('graph');
  });
  document.addEventListener('lw:goto-tab', (e) => switchTab(e.detail));
  document.addEventListener('lw:need-login', () => {
    toast('先登录，才能把内容存进你的账号', 'err');
    openAuth('login');
  });
  document.addEventListener('lw:toast', (e) => toast(e.detail.msg, e.detail.type));
  document.addEventListener('lw:refresh', () => refresh(true));
  document.addEventListener('lw:data-changed', () => {
    renderDashboard();
    renderQueue();
    renderKps();
    renderRecords();
    renderGraph();
  });

  initGraph();
  initQueue();
  initKps();
  initBank();
  initRecords();
}

async function boot() {
  bind();
  try {
    const me = await api.me();
    S.user = me.user;
  } catch { S.user = null; }

  try {
    if (S.user) await loadUserData(); else await loadDemo();
  } catch (e) {
    toast('读取数据失败：' + (e.message || ''), 'err');
    try { await loadDemo(); } catch { /* ignore */ }
  }
  renderAll();
  setAuthUi();
}

boot();
