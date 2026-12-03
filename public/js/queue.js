import { S, queueRows, referenceDate, fmtDate, esc, todayLocal } from './state.js';

const $ = (id) => document.getElementById(id);

export function renderQueue() {
  const rows = queueRows();
  const today = referenceDate();
  const dueToday = rows.filter((r) => r.todayHit).length;
  $('queueHeadline').textContent = `今天有 ${dueToday} 道题到期`;
  $('queueSub').textContent = `${S.ui.dueBase === 'demo' ? '演示基准日' : '电脑今天'}：${today} · 未完成 ${rows.length} 道`;

  const body = $('queueBody');
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="9" class="empty-row">暂时没有排队中的错题。做错的题会按 +1 / +3 / +7 / +14 天自动排进来。</td></tr>`;
    return;
  }

  body.innerHTML = rows
    .map((r) => {
      const cells = r.dues
        .map((d, i) => {
          const cls = d === today ? 'today' : d < today ? 'overdue' : '';
          return `<td class="due"><span class="d ${cls}" title="+${[1, 3, 7, 14][i]} 天">${fmtDate(d)}</span></td>`;
        })
        .join('');
      return `<tr class="${r.todayHit ? 'queue-row-today' : ''}">
        <td class="nowrap"><span class="mono">${esc(r.qno)}</span></td>
        <td class="nowrap">${esc(r.kpName)}</td>
        <td style="max-width:330px">${esc(r.stem)}</td>
        <td class="nowrap"><span class="tag red">${esc(r.errorType || '错')}</span></td>
        <td class="num nowrap">${fmtDate(r.wrongDate)}</td>
        ${cells}
      </tr>`;
    })
    .join('');
}

export function initQueue() {
  $('dueBase').addEventListener('change', (e) => {
    S.ui.dueBase = e.target.value;
    renderQueue();
    document.dispatchEvent(new CustomEvent('lw:data-changed', { detail: 'queue' }));
  });
  $('queueGoRecords').addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('lw:goto-tab', { detail: 'records' }));
  });
  $('dueBase').value = S.ui.dueBase;
  if (S.ui.dueBase === 'today') $('dueBase').value = 'today';
}
