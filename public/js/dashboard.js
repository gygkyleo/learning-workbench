import { S, counts, masteryOf, queueDueCount, esc } from './state.js';

const $ = (id) => document.getElementById(id);

export function renderDashboard() {
  const d = S.data;
  const c = counts();
  const total = d.knowledgePoints.length || 1;
  const due = queueDueCount();

  $('statKp').innerHTML = `${d.knowledgePoints.length}<small>个</small>`;
  $('statKpSub').textContent = `覆盖 ${new Set(d.knowledgePoints.map((k) => k.bookCode)).size} 册 · ${new Set(d.curriculum.map((u) => u.unitCode)).size} 个单元`;
  $('statUnit').innerHTML = `${d.curriculum.length}<small>个</small>`;
  $('statUnitSub').textContent = d.settings.textbookVersion?.split('（')[0] || '人教版';
  $('statQuiz').innerHTML = `${d.questions.length}<small>题</small> <span style="color:var(--muted);font-weight:500">/</span> ${d.attempts.length}<small>条</small>`;
  $('statQuizSub').textContent = '答案已写死，判题只做比对';
  $('statDue').innerHTML = `${due}<small>道</small>`;
  $('statDueSub').textContent = S.ui.dueBase === 'demo' ? `按演示基准日 ${d.settings.baseDate}` : '按电脑今天';

  const segs = [
    ['green', '掌握', c.green],
    ['amber', '半会', c.amber],
    ['red', '未过关', c.red],
    ['gray', '未测', c.gray],
  ];
  $('masteryBar').innerHTML = segs
    .filter(([, , n]) => n > 0)
    .map(([k, , n]) => `<i class="${k}" style="width:${(n / total) * 100}%;background:var(--${k === 'gray' ? 'gray' : k})"></i>`)
    .join('');
  $('masteryLegend').innerHTML = segs
    .map(([k, label, n]) => `<span><i class="sw ${k}"></i>${label} <b>${n}</b> <span style="color:var(--muted)">${Math.round((n / total) * 100)}%</span></span>`)
    .join('');
  $('masterySub').textContent = `共 ${total} 个知识点 · 按最近一次测试计算`;

  const perBook = new Map();
  for (const kp of d.knowledgePoints) {
    if (!perBook.has(kp.bookCode)) perBook.set(kp.bookCode, { total: 0, green: 0, amber: 0, red: 0, gray: 0 });
    const b = perBook.get(kp.bookCode);
    b.total += 1;
    b[masteryOf(kp.code).status] += 1;
  }
  $('bookGrid').innerHTML = (d.books || [])
    .map((book) => {
      const b = perBook.get(book.code) || { total: 0, green: 0, amber: 0, red: 0, gray: 0 };
      const tested = b.total - b.gray;
      const bar = ['green', 'amber', 'red', 'gray']
        .filter((k) => b[k] > 0)
        .map((k) => `<i class="${k}" style="width:${(b[k] / (b.total || 1)) * 100}%;background:var(--${k === 'gray' ? 'gray' : k})"></i>`)
        .join('');
      return `<button class="book-chip" data-book="${book.code}">
        <div class="bn">${esc(book.name)}</div>
        <div class="bs">${b.total} 个知识点 · 已测 ${tested}</div>
        <div class="bar">${bar}</div>
      </button>`;
    })
    .join('');

  $('bookGrid').querySelectorAll('[data-book]').forEach((el) => {
    el.addEventListener('click', () => {
      document.dispatchEvent(new CustomEvent('lw:goto-graph', { detail: el.dataset.book }));
    });
  });

  $('dashNote').textContent = `${d.settings.textbookVersion}；课程标准依据《${d.settings.standardVersion}》，条目为教学化摘录。${d.settings.notes || ''}`;
}
