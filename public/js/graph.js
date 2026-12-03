import { S, masteryOf, STATUS, esc, ancestorsOf } from './state.js';

const $ = (id) => document.getElementById(id);
let GW = 1280;
let GH = 620;
const COLORS = { green: '#12996a', amber: '#cf8a14', red: '#d64545', gray: '#b3bfcf' };

const g = {
  layout: new Map(),
  offsets: new Map(),
  pan: { x: 0, y: 0 },
  scale: 1,
  edges: [],
  visible: null,
  searchSet: null,
};

function isAll() {
  return S.ui.book === 'all';
}

function measure() {
  const box = document.querySelector('.canvas-box');
  if (box) {
    GW = Math.max(560, Math.round(box.clientWidth));
    GH = Math.max(360, Math.round(box.clientHeight));
  }
}

function layoutGraph() {
  g.layout = new Map();
  const nodes = isAll()
    ? S.data.knowledgePoints
    : S.data.knowledgePoints.filter((k) => k.bookCode === S.ui.book);

  if (isAll()) {
    const books = S.data.books || [];
    const perBook = new Map();
    for (const k of nodes) {
      if (!perBook.has(k.bookCode)) perBook.set(k.bookCode, []);
      perBook.get(k.bookCode).push(k);
    }
    const colW = (GW - 90) / books.length;
    books.forEach((b, i) => {
      const list = (perBook.get(b.code) || []).sort((a, c) => (a.code < c.code ? -1 : 1));
      const gap = Math.min(26, (GH - 90) / Math.max(list.length, 1));
      list.forEach((k, j) => {
        g.layout.set(k.code, { x: 62 + i * colW + colW / 2, y: 74 + j * gap, r: 5, label: false, book: b.name });
      });
    });
  } else {
    const units = S.data.curriculum.filter((u) => u.bookCode === S.ui.book).sort((a, b) => a.unitNo - b.unitNo);
    const kps = nodes;
    const narrow = GW < 620;
    const colW = narrow ? Math.max(30, (GW - 16) / Math.max(units.length, 1)) : Math.max(110, (GW - 130) / Math.max(units.length, 1));
    units.forEach((u, i) => {
      const list = kps.filter((k) => k.unitCode === u.code).sort((a, b) => (a.code < b.code ? -1 : 1));
      const gap = Math.min(56, (GH - 160) / Math.max(list.length, 1));
      const startY = 104;
      list.forEach((k, j) => {
        g.layout.set(k.code, {
          x: (narrow ? 8 : 40) + i * colW + colW / 2, y: startY + j * gap, r: narrow ? 7 : 9,
          label: !narrow, col: i, n: units.length,
        });
      });
    });
  }
  // 应用拖动偏移
  for (const [code, off] of g.offsets) {
    const p = g.layout.get(code);
    if (p) { p.x += off.dx; p.y += off.dy; }
  }

  // 组装可见边（全学段只画跨册边）
  g.edges = [];
  for (const k of nodes) {
    for (const p of String(k.prereqCodes || '').split(';').filter(Boolean)) {
      const from = g.layout.get(p);
      const to = g.layout.get(k.code);
      if (!from || !to) continue;
      if (isAll() && S.kpByCode.get(p)?.bookCode === k.bookCode) continue;
      g.edges.push({ from: p, to: k.code });
    }
  }
}

function edgePath(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const r1 = (a.r || 6) + 1.5, r2 = (b.r || 6) + 1.5;
  return `M${(a.x + ux * r1).toFixed(1)} ${(a.y + uy * r1).toFixed(1)} L${(b.x - ux * r2).toFixed(1)} ${(b.y - uy * r2).toFixed(1)}`;
}

function arrowPoints(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const px = -uy, py = ux;
  const tx = b.x - ux * ((b.r || 6) + 1.5);
  const ty = b.y - uy * ((b.r || 6) + 1.5);
  const bx = tx - ux * 8.5, by = ty - uy * 8.5;
  return `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx + px * 4.2).toFixed(1)},${(by + py * 4.2).toFixed(1)} ${(bx - px * 4.2).toFixed(1)},${(by - py * 4.2).toFixed(1)}`;
}

function nodeFill(code) {
  return COLORS[masteryOf(code).status];
}

function paint() {
  const svg = $('graphSvg');
  const defs = `
    <defs>
      <marker id="arrow" viewBox="0 0 7 7" refX="6.4" refY="3.5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
        <path d="M0 0 L7 3.5 L0 7 z" fill="#b8c9e0"></path>
      </marker>
      <marker id="arrowHl" viewBox="0 0 7 7" refX="6.4" refY="3.5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
        <path d="M0 0 L7 3.5 L0 7 z" fill="#2f6fed"></path>
      </marker>
    </defs>`;

  let edgeHtml = '';
  for (const e of g.edges) {
    const a = g.layout.get(e.from), b = g.layout.get(e.to);
    edgeHtml += `<path class="edge" data-from="${e.from}" data-to="${e.to}" d="${edgePath(a, b)}"></path>
      <polygon class="arrow" data-from="${e.from}" data-to="${e.to}" points="${arrowPoints(a, b)}"></polygon>`;
  }

  let nodeHtml = '';
  for (const [code, p] of g.layout) {
    const kp = S.kpByCode.get(code);
    if (!kp) continue;
    const color = nodeFill(code);
    const label = p.label ? `<text x="${p.r + 5}" y="3.5">${esc(labelOf(kp))}</text>` : '';
    nodeHtml += `<g class="node" data-code="${code}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
      <title>${esc(kp.name)} · ${STATUS[masteryOf(code).status].label}</title>
      <circle r="${p.r}" fill="${color}" stroke="#ffffff" stroke-width="1.6"></circle>${label}
    </g>`;
  }

  let headerHtml = '';
  if (!isAll()) {
    const units = S.data.curriculum.filter((u) => u.bookCode === S.ui.book).sort((a, b) => a.unitNo - b.unitNo);
    const narrow = GW < 620;
    const colW = narrow ? Math.max(30, (GW - 16) / Math.max(units.length, 1)) : Math.max(110, (GW - 130) / Math.max(units.length, 1));
    units.forEach((u, i) => {
      const cx = (narrow ? 8 : 40) + i * colW + colW / 2;
      const lines = [];
      const name = narrow ? `单元${u.unitNo}` : u.unitName;
      if (name.length <= 9) lines.push(name);
      else {
        lines.push(name.slice(0, 9));
        lines.push(name.slice(9, 18) + (name.length > 18 ? '…' : ''));
      }
      const fs = narrow ? 9.5 : 12;
      headerHtml += `<text x="${cx}" y="30" text-anchor="middle" font-size="${fs}" fill="#56657c" font-weight="600">${esc(lines[0])}</text>`;
      if (lines[1]) headerHtml += `<text x="${cx}" y="45" text-anchor="middle" font-size="${fs}" fill="#56657c" font-weight="600">${esc(lines[1])}</text>`;
    });
  } else {
    (S.data.books || []).forEach((b) => {
      const pts = [...g.layout.entries()].filter(([code]) => S.kpByCode.get(code)?.bookCode === b.code);
      if (!pts.length) return;
      const cx = pts[0][1].x;
      headerHtml += `<text x="${cx}" y="46" text-anchor="middle" font-size="12" fill="#56657c" font-weight="600">${esc(b.name)}</text>`;
    });
  }

  svg.innerHTML = `${defs}<g id="viewport"><g id="edges">${edgeHtml}</g><g id="nodes">${nodeHtml}</g><g id="headers">${headerHtml}</g></g>`;
  applyTransform();
  bindEvents(svg);
  applySearch();
  applyWeak();
}

function applyTransform() {
  const vp = $('viewport');
  if (vp) vp.setAttribute('transform', `translate(${g.pan.x.toFixed(2)},${g.pan.y.toFixed(2)}) scale(${g.scale.toFixed(3)})`);
}

function drawEdges() {
  const box = $('edges');
  if (!box) return;
  for (const p of box.querySelectorAll('path.edge')) {
    const a = g.layout.get(p.dataset.from), b = g.layout.get(p.dataset.to);
    if (a && b) p.setAttribute('d', edgePath(a, b));
  }
  for (const p of box.querySelectorAll('polygon.arrow')) {
    const a = g.layout.get(p.dataset.from), b = g.layout.get(p.dataset.to);
    if (a && b) p.setAttribute('points', arrowPoints(a, b));
  }
}

function applySearch() {
  const q = S.ui.graphSearch.trim().toLowerCase();
  const nodes = $('nodes');
  if (!nodes) return;
  if (!q) {
    g.searchSet = null;
    for (const n of nodes.querySelectorAll('.node')) n.classList.remove('hl');
    for (const e of $('edges').querySelectorAll('path, polygon')) e.classList.remove('hl');
    return;
  }
  const hits = new Set();
  for (const [code, kp] of S.kpByCode) {
    if (!g.layout.has(code)) continue;
    if (kp.name.toLowerCase().includes(q) || code.toLowerCase().includes(q) || kp.shortName.toLowerCase().includes(q)) {
      hits.add(code);
      for (const a of ancestorsOf(code)) if (g.layout.has(a)) hits.add(a);
    }
  }
  g.searchSet = hits;
  for (const n of nodes.querySelectorAll('.node')) {
    n.classList.toggle('hl', hits.has(n.dataset.code));
    n.classList.toggle('dim', !hits.has(n.dataset.code));
  }
  for (const p of $('edges').querySelectorAll('path.edge, polygon.arrow')) {
    const on = hits.has(p.dataset.from) && hits.has(p.dataset.to);
    p.classList.toggle('hl', on);
    p.classList.toggle('dim', !on);
  }
}

function applyWeak() {
  if (!S.ui.weakOnly) {
    if (g.searchSet) return; // 搜索高亮优先
    const nodes = $('nodes');
    if (nodes) for (const n of nodes.querySelectorAll('.node')) n.classList.remove('dim', 'hl');
    const edges = $('edges');
    if (edges) for (const p of edges.querySelectorAll('path, polygon')) p.classList.remove('dim', 'hl');
    return;
  }
  const keep = new Set();
  for (const [code] of g.layout) {
    const st = masteryOf(code).status;
    if (st === 'amber' || st === 'red') {
      keep.add(code);
      for (const a of ancestorsOf(code)) if (g.layout.has(a)) keep.add(a);
    }
  }
  g.visible = keep;
  for (const n of $('nodes').querySelectorAll('.node')) {
    n.classList.toggle('dim', !keep.has(n.dataset.code));
    n.classList.remove('hl');
  }
  for (const p of $('edges').querySelectorAll('path.edge, polygon.arrow')) {
    const on = keep.has(p.dataset.from) && keep.has(p.dataset.to);
    p.classList.toggle('dim', !on);
    p.classList.toggle('hl', on);
  }
}

let drag = null;

function bindEvents(svg) {
  for (const n of svg.querySelectorAll('.node')) {
    n.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (drag?.moved) { drag = null; return; }
      selectNode(n.dataset.code);
    });
    n.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      const p = g.layout.get(n.dataset.code);
      const off = g.offsets.get(n.dataset.code) || { dx: 0, dy: 0 };
      drag = {
        mode: 'node', code: n.dataset.code, startX: ev.clientX, startY: ev.clientY,
        baseX: p.x - off.dx, baseY: p.y - off.dy, moved: false, el: n,
      };
      svg.setPointerCapture(ev.pointerId);
    });
  }

  svg.onpointerdown = (ev) => {
    if (ev.target.closest('.node')) return;
    drag = { mode: 'pan', startX: ev.clientX, startY: ev.clientY, ox: g.pan.x, oy: g.pan.y, moved: false };
    svg.classList.add('dragging');
    svg.setPointerCapture(ev.pointerId);
  };
  svg.onpointermove = (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.startX;
    const dy = ev.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.mode === 'pan') {
      g.pan.x = drag.ox + dx;
      g.pan.y = drag.oy + dy;
      applyTransform();
    } else {
      const p = g.layout.get(drag.code);
      if (!p) return;
      p.x = drag.baseX + dx / g.scale;
      p.y = drag.baseY + dy / g.scale;
      drag.el.setAttribute('transform', `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
      drawEdges();
    }
  };
  svg.onpointerup = (ev) => {
    if (!drag) return;
    if (drag.mode === 'node' && drag.moved) {
      const p = g.layout.get(drag.code);
      g.offsets.set(drag.code, { dx: p.x - drag.baseX, dy: p.y - drag.baseY });
    }
    drag = null;
    svg.classList.remove('dragging');
  };
  svg.onpointercancel = () => { drag = null; svg.classList.remove('dragging'); };

  svg.onwheel = (ev) => {
    ev.preventDefault();
    const rect = svg.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const k = Math.min(2.6, Math.max(0.55, g.scale * Math.pow(1.0016, -ev.deltaY)));
    if (k === g.scale) return;
    g.pan.x = mx - (mx - g.pan.x) * (k / g.scale);
    g.pan.y = my - (my - g.pan.y) * (k / g.scale);
    g.scale = k;
    applyTransform();
  };
}

export function selectNode(code, keepDetail) {
  S.ui.selectedKp = code;
  renderDetail(code);
  for (const n of $('nodes').querySelectorAll('.node')) n.classList.toggle('hl', n.dataset.code === code);
  const related = new Set([code]);
  const kp = S.kpByCode.get(code);
  for (const p of String(kp.prereqCodes || '').split(';').filter(Boolean)) related.add(p);
  for (const d of S.dependents.get(code) || []) related.add(d);
  for (const p of $('edges').querySelectorAll('path.edge, polygon.arrow')) {
    const on = (p.dataset.to === code || p.dataset.from === code) && related.has(p.dataset.to) && related.has(p.dataset.from);
    p.classList.toggle('hl', on);
  }
}

function labelOf(kp) {
  const t = kp.shortName || kp.name;
  return t.length > 7 ? t.slice(0, 7) + '…' : t;
}

function statusTag(code) {
  const st = masteryOf(code).status;
  return `<span class="tag ${STATUS[st].cls}">${STATUS[st].label}</span>`;
}

function kpLink(code) {
  const kp = S.kpByCode.get(code);
  if (!kp) return '';
  return `<button class="pill-link" data-kp="${code}">${esc(kp.shortName || kp.name)}</button>`;
}

function renderDetail(code) {
  const kp = S.kpByCode.get(code);
  const box = $('graphDetail');
  if (!kp) { box.innerHTML = '<p class="empty">没有这个知识点。</p>'; return; }
  const st = masteryOf(code);
  const stdCodes = String(kp.standardCodes || '').split(';').filter(Boolean);
  const stds = stdCodes.map((c) => S.data.standards.find((s) => s.code === c)).filter(Boolean);
  const prereqs = String(kp.prereqCodes || '').split(';').filter(Boolean);
  const dependents = S.dependents.get(code) || [];
  const qs = S.data.questions.filter((q) => q.kpCode === code);
  const rows = (S.attemptsByKp.get(code) || []).sort((a, b) => (a.testDate < b.testDate ? 1 : -1));
  const errCount = {};
  for (const r of rows) if (r.verdict === '错') errCount[r.errorType] = (errCount[r.errorType] || 0) + 1;

  box.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <h3>${esc(kp.name)}</h3>${statusTag(code)}
    </div>
    <div class="code">${esc(code)} · ${esc(kp.gradeVolume)} · ${esc(kp.unitName)}</div>

    <div class="kv">
      <div class="row"><span class="l">最近测试</span><span>${st.latest ? esc(st.latest) : '还没测过'}</span></div>
      <div class="row"><span class="l">前置</span><span>${prereqs.length ? prereqs.map(kpLink).join('') : '<span style="color:var(--muted)">无（起点）</span>'}</span></div>
      <div class="row"><span class="l">依赖它</span><span>${dependents.length ? dependents.map(kpLink).join('') : '<span style="color:var(--muted)">暂无</span>'}</span></div>
    </div>

    <div style="margin-top:14px">
      <div style="font-size:12px;color:var(--muted);margin-bottom:6px">课程标准（教学化摘录）</div>
      ${stds.length ? stds.map((s) => `<div style="font-size:12.5px;padding:7px 0;border-top:1px dashed var(--line)">
        <span class="tag blue">${esc(s.code)}</span> <span style="color:var(--muted);font-size:11.5px">${esc(s.domain)} · ${esc(s.topic)}</span>
        <div style="margin-top:4px">${esc(s.requirement)}</div></div>`).join('') : '<div style="color:var(--muted);font-size:12.5px">未挂课标</div>'}
    </div>

    <div style="margin-top:14px">
      <div style="font-size:12px;color:var(--muted);margin-bottom:6px">关联题目</div>
      ${qs.length ? qs.map((q) => `<div style="font-size:12.5px;padding:7px 0;border-top:1px dashed var(--line)">
        <div><span class="mono">${esc(q.qno)}</span> ${esc(q.stem)}</div>
        <div style="color:var(--muted);font-size:11.5px;margin-top:2px">答案 ${esc(q.answer)} · ${esc(q.explanation || '')}</div></div>`).join('') : '<div style="color:var(--muted);font-size:12.5px">题库里还没有这道题</div>'}
    </div>

    <div style="margin-top:14px">
      <div style="font-size:12px;color:var(--muted);margin-bottom:6px">作答记录</div>
      ${rows.length ? `<div style="font-size:12.5px">${rows.slice(0, 8).map((r) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0">
        <span>${esc(r.testDate)} · ${esc(r.testName)}</span>
        <span class="tag ${r.verdict === '对' ? 'green' : 'red'}">${r.verdict}${r.verdict === '错' && r.errorType ? ' · ' + esc(r.errorType) : ''}</span>
      </div>`).join('')}</div>` : '<div style="color:var(--muted);font-size:12.5px">还没有记录</div>'}
      ${Object.keys(errCount).length ? `<div style="margin-top:8px;font-size:12px;color:var(--muted)">错因：${Object.entries(errCount).map(([k, v]) => `${esc(k)} ${v} 次`).join(' · ')}</div>` : ''}
    </div>
  `;

  box.querySelectorAll('[data-kp]').forEach((el) => el.addEventListener('click', () => selectNode(el.dataset.kp)));
}

export function renderGraph() {
  if (!S.data) return;
  measure();
  layoutGraph();
  paint();
  if (S.ui.selectedKp && g.layout.has(S.ui.selectedKp)) {
    renderDetail(S.ui.selectedKp);
  } else if (!S.ui.selectedKp && !isAll()) {
    const list = [...g.layout.keys()];
    const pick = list.find((c) => masteryOf(c).status === 'red') || list.find((c) => masteryOf(c).status === 'amber');
    if (pick) {
      S.ui.selectedKp = pick;
      renderDetail(pick);
    }
  }
}

export function populateGraphSelect() {
  if (!S.data) return;
  const sel = $('graphBook');
  const books = S.data.books || [];
  sel.innerHTML = `<option value="all">全学段总览</option>` + books.map((b) => `<option value="${b.code}">${esc(b.name)}</option>`).join('');
  sel.value = S.ui.book;
}

export function initGraph() {
  populateGraphSelect();
  $('graphBook').addEventListener('change', (e) => {
    S.ui.book = e.target.value;
    g.offsets.clear();
    g.pan = { x: 0, y: 0 };
    g.scale = 1;
    S.ui.selectedKp = null;
    $('graphDetail').innerHTML = '<h3>点一个圆点</h3><p class="empty">这里会显示知识点的全名、课程标准、前置与后续、关联题目和错因。</p>';
    renderGraph();
  });
  $('graphSearch').addEventListener('input', (e) => {
    S.ui.graphSearch = e.target.value;
    applySearch();
  });
  $('weakOnly').addEventListener('change', (e) => {
    S.ui.weakOnly = e.target.checked;
    applyWeak();
  });
  if (window.ResizeObserver) {
    let t = null;
    const box = document.querySelector('.canvas-box');
    if (box) new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => { if (document.getElementById('panel-graph').classList.contains('active')) renderGraph(); }, 180);
    }).observe(box);
  }
  $('graphReset').addEventListener('click', () => {
    g.offsets.clear();
    g.pan = { x: 0, y: 0 };
    g.scale = 1;
    S.ui.graphSearch = '';
    S.ui.weakOnly = false;
    $('graphSearch').value = '';
    $('weakOnly').checked = false;
    renderGraph();
  });
}
