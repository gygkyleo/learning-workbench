import { S, STATUS, masteryOf, referenceDate, esc, fmtDate, setData } from './state.js';
import { api } from './api.js';

const $ = (id) => document.getElementById(id);

function normAnswer(s) {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]/g, '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[×＊x]/g, '*')
    .replace(/[÷／]/g, '/')
    .replace(/[，,]/g, '');
}

function tag(code) {
  const st = masteryOf(code).status;
  return `<span class="tag ${STATUS[st].cls}">${STATUS[st].label}</span>`;
}

/* ---------- 知识点 ---------- */
export function renderBookCards() {
  const books = S.data.books || [];
  const all = `<button class="book-card ${S.ui.kpBook === '' ? 'active' : ''}" data-book="">
      <div class="bc-top"><span class="bc-code">ALL</span></div>
      <div class="bc-name">全部 12 册</div>
      <div class="bc-meta">${S.data.knowledgePoints.length} 个知识点</div>
    </button>`;
  const cards = books
    .map((b) => {
      const list = S.data.knowledgePoints.filter((k) => k.bookCode === b.code);
      const tested = list.filter((k) => masteryOf(k.code).status !== 'gray').length;
      return `<button class="book-card ${S.ui.kpBook === b.code ? 'active' : ''}" data-book="${b.code}">
        <div class="bc-top"><span class="bc-code">${b.code}</span></div>
        <div class="bc-name">${esc(b.name)}</div>
        <div class="bc-meta">${list.length} 点 · 已测 ${tested}</div>
      </button>`;
    })
    .join('');
  $('bookCards').innerHTML = all + cards;
  $('bookCards').querySelectorAll('[data-book]').forEach((el) => {
    el.addEventListener('click', () => {
      S.ui.kpBook = el.dataset.book;
      renderBookCards();
      renderKps();
    });
  });
}

export function renderKps() {
  const q = S.ui.kpSearch.trim().toLowerCase();
  const rows = S.data.knowledgePoints.filter((k) => {
    if (S.ui.kpBook && k.bookCode !== S.ui.kpBook) return false;
    if (S.ui.kpMastery && masteryOf(k.code).status !== S.ui.kpMastery) return false;
    if (!q) return true;
    return (k.name + k.code + k.unitName + k.gradeVolume).toLowerCase().includes(q);
  });
  $('kpCount').textContent = `显示 ${rows.length} / ${S.data.knowledgePoints.length} 个知识点`;
  $('kpBody').innerHTML = rows.length
    ? rows
        .map((k) => {
          const stds = String(k.standardCodes || '').split(';').filter(Boolean);
          const pre = String(k.prereqCodes || '').split(';').filter(Boolean);
          return `<tr>
            <td class="mono nowrap">${esc(k.code)}</td>
            <td><b style="font-weight:600">${esc(k.name)}</b></td>
            <td class="nowrap">${esc(k.gradeVolume)}</td>
            <td>${esc(k.unitName)}</td>
            <td class="nowrap">${stds.map((s) => `<span class="tag blue">${esc(s)}</span>`).join(' ')}</td>
            <td class="mono">${pre.length ? pre.map(esc).join('<br>') : '—'}</td>
            <td class="nowrap">${tag(k.code)}</td>
          </tr>`;
        })
        .join('')
    : '<tr><td colspan="7" class="empty-row">没有符合条件的知识点</td></tr>';
}

export function initKps() {
  $('kpSearch').addEventListener('input', (e) => {
    S.ui.kpSearch = e.target.value;
    renderKps();
  });
  $('kpMastery').addEventListener('change', (e) => {
    S.ui.kpMastery = e.target.value;
    renderKps();
  });
  $('kpClear').addEventListener('click', () => {
    S.ui.kpSearch = '';
    S.ui.kpMastery = '';
    S.ui.kpBook = '';
    $('kpSearch').value = '';
    $('kpMastery').value = '';
    renderBookCards();
    renderKps();
  });
}

/* ---------- 题库 ---------- */
export function renderBank() {
  const q = ($('bankSearch').value || '').trim().toLowerCase();
  const rows = S.data.questions.filter((item) => {
    if (!q) return true;
    const kp = S.kpByCode.get(item.kpCode);
    return (item.stem + item.qno + item.answer + (kp ? kp.name : '')).toLowerCase().includes(q);
  });
  $('bankCount').textContent = `共 ${rows.length} 道题 · 答案已写死，判题只做字符串比对`;
  $('bankBody').innerHTML = rows.length
    ? rows
        .map((item) => {
          const kp = S.kpByCode.get(item.kpCode);
          return `<tr>
            <td class="mono nowrap">${esc(item.qno)}</td>
            <td class="nowrap">${esc(kp ? kp.name : item.kpCode)}</td>
            <td class="nowrap">${esc(item.type)}</td>
            <td class="nowrap">${esc(item.difficulty)}</td>
            <td style="min-width:260px">${esc(item.stem)}</td>
            <td class="mono nowrap"><b>${esc(item.answer)}</b></td>
            <td style="color:var(--ink-2);font-size:12px">${esc(item.explanation)}</td>
          </tr>`;
        })
        .join('')
    : '<tr><td colspan="7" class="empty-row">没有找到题目</td></tr>';
}

export function initBank() {
  $('bankSearch').addEventListener('input', renderBank);
}

/* ---------- 作答记录 ---------- */
export function renderRecordForm() {
  const sel = $('recQ');
  sel.innerHTML =
    '<option value="">请选择题目</option>' +
    S.data.questions
      .map((q) => {
        const kp = S.kpByCode.get(q.kpCode);
        const stem = q.stem.length > 26 ? q.stem.slice(0, 26) + '…' : q.stem;
        return `<option value="${q.qno}">${q.qno} · ${esc(kp ? kp.name : '')} · ${esc(stem)}</option>`;
      })
      .join('');
  $('recDate').value = referenceDate();
}

function currentQuestion() {
  return S.data.questions.find((q) => q.qno === $('recQ').value);
}

function evaluate() {
  const q = currentQuestion();
  const ans = $('recAnswer').value;
  const box = $('verdictBox');
  const text = $('verdictText');
  box.classList.remove('bad', 'ok');
  if (!q) {
    text.textContent = '选一道题并填写答案，这里会自动给出建议判定。';
    return;
  }
  if (!ans.trim()) {
    text.textContent = `这道题的写死答案是「${q.answer}」。填完孩子答案，这里自动比对。`;
    return;
  }
  const ok = normAnswer(ans) === normAnswer(q.answer);
  box.classList.add(ok ? 'ok' : 'bad');
  text.innerHTML = `建议判定：<b>${ok ? '对' : '错'}</b> · 题库答案 <span class="mono" style="color:inherit">${esc(q.answer)}</span> · 孩子答案 <span class="mono" style="color:inherit">${esc(ans)}</span>`;
  $('recVerdict').value = ok ? '对' : '错';
  if (ok) $('recError').value = '';
  if (!ok && !$('recError').value) $('recError').value = '粗心';
}

export function renderRecords() {
  const list = [...S.data.attempts].sort((a, b) => {
    if (a.testDate !== b.testDate) return a.testDate < b.testDate ? 1 : -1;
    return a.recordNo < b.recordNo ? 1 : -1;
  });
  $('recordsSub').textContent = `共 ${list.length} 条 · ${S.user ? '云端账号数据' : '演示副本（不会保存）'}`;
  $('recordsBody').innerHTML = list.length
    ? list
        .map((r) => {
          const kp = S.kpByCode.get(r.kpCode);
          return `<tr>
            <td class="mono nowrap">${esc(r.recordNo)}</td>
            <td class="nowrap">${esc(r.testDate)}</td>
            <td>${esc(r.testName)}</td>
            <td class="mono nowrap">${esc(r.qno)}</td>
            <td>${esc(r.answer)}</td>
            <td class="nowrap"><span class="tag ${r.verdict === '对' ? 'green' : 'red'}">${esc(r.verdict)}</span></td>
            <td class="nowrap">${esc(r.errorType || '—')}</td>
            <td class="nowrap">${esc(kp ? kp.name : r.kpCode)}</td>
          </tr>`;
        })
        .join('')
    : '<tr><td colspan="8" class="empty-row">还没有作答记录</td></tr>';

  const s = S.data.settings;
  $('recordsNote').textContent = `${s.textbookVersion}；数据存在云端，按账号隔离。导出 CSV 只包含作答记录，完整快照包含六张表。`;
}

export function initRecords() {
  $('recQ').addEventListener('change', () => { $('recAnswer').value = ''; $('recVerdict').value = ''; $('recError').value = ''; evaluate(); });
  $('recAnswer').addEventListener('input', evaluate);
  $('recVerdict').addEventListener('change', () => {
    if ($('recVerdict').value === '错' && !$('recError').value) $('recError').value = '粗心';
    $('recErr').textContent = '';
  });
  $('recReset').addEventListener('click', () => {
    $('recordForm').reset();
    $('recDate').value = referenceDate();
    $('verdictText').textContent = '选一道题并填写答案，这里会自动给出建议判定。';
    $('verdictBox').classList.remove('bad', 'ok');
    $('recErr').textContent = '';
  });

  $('recordForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('recErr');
    err.textContent = '';
    const q = currentQuestion();
    if (!q) { err.textContent = '请先选一道题'; return; }
    if (!$('recAnswer').value.trim()) { err.textContent = '请填写孩子答案'; return; }
    const verdict = $('recVerdict').value;
    if (!verdict) { err.textContent = '请选择最终判定'; return; }
    const errorType = $('recError').value;
    if (verdict === '错' && !errorType) { err.textContent = '判错时必须选一个错因'; return; }
    if (!S.user) {
      document.dispatchEvent(new CustomEvent('lw:need-login'));
      return;
    }
    const btn = $('recSubmit');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const payload = {
        testDate: $('recDate').value || referenceDate(),
        testName: $('recTest').value.trim() || '临时记录',
        qno: q.qno,
        answer: $('recAnswer').value.trim(),
        verdict,
        errorType: verdict === '错' ? errorType : '',
      };
      const res = await api.addAttempt(payload);
      S.data.attempts.push(res.attempt);
      setData(S.data);
      $('recAnswer').value = '';
      $('recVerdict').value = '';
      $('recError').value = '';
      $('recTest').value = '';
      $('verdictText').textContent = '已保存。再记一笔，或到记录表里核对。';
      $('verdictBox').classList.remove('bad', 'ok');
      document.dispatchEvent(new CustomEvent('lw:data-changed', { detail: 'saved' }));
      document.dispatchEvent(new CustomEvent('lw:toast', { detail: { msg: '这一笔已写进云端作答记录', type: 'ok' } }));
    } catch (e) {
      err.textContent = e.message || '保存失败';
    } finally {
      btn.disabled = false;
      btn.textContent = '保存这一笔';
    }
  });

  $('exportCsv').addEventListener('click', () => {
    if (!S.user) return document.dispatchEvent(new CustomEvent('lw:need-login'));
    window.location.href = '/api/export/attempts.csv';
  });
  $('exportSnap').addEventListener('click', () => {
    if (!S.user) return document.dispatchEvent(new CustomEvent('lw:need-login'));
    window.location.href = '/api/export/snapshot.json';
  });
  $('reloadBtn').addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('lw:refresh'));
  });
}
