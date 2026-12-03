const pad = (n) => String(n).padStart(2, '0');

export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${Number(m)}月${Number(d)}日`;
}

export const STATUS = {
  green: { label: '掌握', cls: 'green' },
  amber: { label: '半会', cls: 'amber' },
  red: { label: '未过关', cls: 'red' },
  gray: { label: '未测', cls: 'gray' },
};

export const S = {
  user: null,
  data: null,
  mastery: new Map(),
  kpByCode: new Map(),
  qByNo: new Map(),
  attemptsByKp: new Map(),
  dependents: new Map(),
  ui: {
    book: '1A',
    dueBase: 'demo',
    kpBook: '',
    kpSearch: '',
    kpMastery: '',
    graphSearch: '',
    weakOnly: false,
    selectedKp: null,
  },
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function setData(data) {
  S.data = data;
  S.kpByCode = new Map(data.knowledgePoints.map((k) => [k.code, k]));
  S.qByNo = new Map(data.questions.map((q) => [q.qno, q]));
  S.attemptsByKp = new Map();
  for (const a of data.attempts) {
    if (!S.attemptsByKp.has(a.kpCode)) S.attemptsByKp.set(a.kpCode, []);
    S.attemptsByKp.get(a.kpCode).push(a);
  }
  S.dependents = new Map();
  for (const k of data.knowledgePoints) {
    for (const p of String(k.prereqCodes || '').split(';').filter(Boolean)) {
      if (!S.dependents.has(p)) S.dependents.set(p, []);
      S.dependents.get(p).push(k.code);
    }
  }
  computeMastery();
  return S;
}

export function computeMastery() {
  S.mastery = new Map();
  for (const kp of S.data.knowledgePoints) {
    const rows = S.attemptsByKp.get(kp.code) || [];
    if (!rows.length) {
      S.mastery.set(kp.code, { status: 'gray', latest: '', rows: 0 });
      continue;
    }
    const sorted = [...rows].sort((a, b) => (a.testDate < b.testDate ? -1 : a.testDate > b.testDate ? 1 : 0));
    const latest = sorted[sorted.length - 1].testDate;
    const lastRows = sorted.filter((r) => r.testDate === latest);
    const right = lastRows.filter((r) => r.verdict === '对').length;
    const wrong = lastRows.length - right;
    const status = wrong === 0 ? 'green' : right === 0 ? 'red' : 'amber';
    S.mastery.set(kp.code, { status, latest, rows: rows.length, lastCount: lastRows.length });
  }
}

export function masteryOf(code) {
  return S.mastery.get(code) || { status: 'gray', latest: '', rows: 0 };
}

export function counts() {
  const c = { green: 0, amber: 0, red: 0, gray: 0 };
  for (const kp of S.data.knowledgePoints) c[masteryOf(kp.code).status] += 1;
  return c;
}

export function referenceDate() {
  if (S.ui.dueBase === 'today') return todayLocal();
  return S.data?.settings?.baseDate || todayLocal();
}

/**
 * 错题排队：每道题取最近一次「错」的记录；若之后同题有「对」，这一轮完成。
 * 未完成的按错题日期 +1/+3/+7/+14 生成四个到期日。
 */
export function queueRows() {
  const today = referenceDate();
  const byQ = new Map();
  for (const a of S.data.attempts) {
    if (!byQ.has(a.qno)) byQ.set(a.qno, []);
    byQ.get(a.qno).push(a);
  }
  const rows = [];
  for (const [qno, list] of byQ) {
    const wrongs = list.filter((a) => a.verdict === '错').sort((a, b) => (a.testDate < b.testDate ? 1 : -1));
    if (!wrongs.length) continue;
    const lastWrong = wrongs[0];
    const completed = list.some((a) => a.verdict === '对' && a.testDate > lastWrong.testDate);
    if (completed) continue;
    const dues = [1, 3, 7, 14].map((n) => addDays(lastWrong.testDate, n));
    rows.push({
      qno,
      kpCode: lastWrong.kpCode,
      kpName: S.kpByCode.get(lastWrong.kpCode)?.name || lastWrong.kpCode,
      stem: S.qByNo.get(qno)?.stem || '',
      errorType: lastWrong.errorType,
      wrongDate: lastWrong.testDate,
      dues,
      todayHit: dues.includes(today),
      overdue: dues.every((d) => d < today),
    });
  }
  rows.sort((a, b) => {
    if (a.todayHit !== b.todayHit) return a.todayHit ? -1 : 1;
    return a.dues[0] < b.dues[0] ? 1 : -1;
  });
  return rows;
}

export function queueDueCount() {
  return queueRows().filter((r) => r.todayHit).length;
}

export function ancestorsOf(code) {
  const out = new Set();
  const walk = (c) => {
    const kp = S.kpByCode.get(c);
    if (!kp) return;
    for (const p of String(kp.prereqCodes || '').split(';').filter(Boolean)) {
      if (!out.has(p)) { out.add(p); walk(p); }
    }
  };
  walk(code);
  return out;
}

export function descendantsOf(code) {
  const out = new Set();
  const walk = (c) => {
    for (const d of S.dependents.get(c) || []) {
      if (!out.has(d)) { out.add(d); walk(d); }
    }
  };
  walk(code);
  return out;
}
