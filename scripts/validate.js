import { buildCurriculum, STANDARDS, QUESTIONS, ATTEMPTS } from '../seed/data.js';

const { units, kps } = buildCurriculum();
const codes = new Set(kps.map(k => k.code));
const stdCodes = new Set(STANDARDS.map(s => s.code));
let problems = [];
const edges = [];

for (const k of kps) {
  for (const p of k.prereqCodes.split(';').filter(Boolean)) {
    if (!codes.has(p)) problems.push(`前置不存在: ${k.code} -> ${p}`);
    if (p >= k.code) problems.push(`前置顺序异常: ${k.code} -> ${p}`);
    edges.push([p, k.code]);
  }
  for (const s of k.standardCodes.split(';').filter(Boolean)) {
    if (!stdCodes.has(s)) problems.push(`课标编号不存在: ${k.code} -> ${s}`);
  }
}
// 环检测
const adj = new Map(kps.map(k => [k.code, []]));
for (const [a, b] of edges) adj.get(a).push(b);
const state = new Map();
const dfs = (n) => {
  state.set(n, 1);
  for (const m of adj.get(n) || []) {
    if (state.get(m) === 1) { problems.push(`发现环: ${n} -> ${m}`); continue; }
    if (!state.get(m)) dfs(m);
  }
  state.set(n, 2);
};
for (const k of kps) if (!state.get(k.code)) dfs(k.code);

const inbound = new Map(kps.map(k => [k.code, 0]));
for (const [a] of edges) inbound.set(a, (inbound.get(a) || 0) + 1);
const isolated = kps.filter(k => inbound.get(k.code) === 0 && k.code !== '1A01-01');
const qKp = QUESTIONS.map(q => q.kp);
for (const kp of qKp) if (!codes.has(kp)) problems.push(`题目知识点不存在: ${kp}`);
const qnos = new Set(QUESTIONS.map(q => q.qno));
for (const a of ATTEMPTS) {
  if (!qnos.has(a.qno)) problems.push(`记录题号不存在: ${a.no} -> ${a.qno}`);
  if (a.verdict === '错' && !a.error) problems.push(`错题缺错因: ${a.no}`);
}

console.log(JSON.stringify({
  books: 12,
  units: units.length,
  kps: kps.length,
  edges: edges.length,
  standards: STANDARDS.length,
  questions: QUESTIONS.length,
  attempts: ATTEMPTS.length,
  isolated: isolated.map(k => k.code),
  problems,
}, null, 2));
if (problems.length) process.exit(1);
