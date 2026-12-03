import express from 'express';
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCurriculum, STANDARDS, QUESTIONS, ATTEMPTS, SETTINGS, BOOKS } from './seed/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 阿里云 FC Web 函数（custom runtime/容器）要求监听 9000；本地开发若无 PORT 则用 3000
const PORT = Number(process.env.PORT) || (process.env.FC_FUNCTION_NAME ? 9000 : 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const DATABASE_URL = process.env.DATABASE_URL || '';

if (!DATABASE_URL) {
  console.error('缺少 DATABASE_URL 环境变量');
  process.exit(1);
}

// 让 DATE 类型原样返回字符串，避免时区把 2026-12-03 变成 12-02
pg.types.setTypeParser(1082, (v) => v);

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  max: 5,
  statement_timeout: 15000,
  connectionTimeoutMillis: 10000,
  idle_in_transaction_session_timeout: 20000,
  ssl: DATABASE_URL.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined,
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    if (/\.(js|css|html)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

/* ---------- 基础工具 ---------- */
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');

function makeSession(uid) {
  const body = b64u(JSON.stringify({ uid, exp: Date.now() + 30 * 864e5 }));
  return `${body}.${sign(body)}`;
}

function readSession(req) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('lw_session='));
  if (!raw) return null;
  const [body, mac] = raw.slice('lw_session='.length).split('.');
  if (!body || !mac) return null;
  const expect = sign(body);
  const a = Buffer.from(mac), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.uid || data.exp < Date.now()) return null;
    return data;
  } catch { return null; }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(calc, 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireAuth(req, res, next) {
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: '请先登录' });
  req.uid = session.uid;
  next();
}

/* ---------- 建表 ---------- */
async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lw_users (
      id serial PRIMARY KEY,
      email text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      display_name text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS lw_settings (
      owner_id int PRIMARY KEY REFERENCES lw_users(id) ON DELETE CASCADE,
      student_name text,
      textbook_version text,
      standard_version text,
      base_date date,
      notes text
    );
    CREATE TABLE IF NOT EXISTS lw_curriculum (
      owner_id int NOT NULL REFERENCES lw_users(id) ON DELETE CASCADE,
      code text NOT NULL,
      grade int,
      volume text,
      book_code text,
      book_name text,
      unit_no int,
      unit_name text,
      unit_type text,
      standard_codes text,
      kp_count int,
      PRIMARY KEY (owner_id, code)
    );
    CREATE TABLE IF NOT EXISTS lw_standards (
      owner_id int NOT NULL REFERENCES lw_users(id) ON DELETE CASCADE,
      code text NOT NULL,
      stage text,
      domain text,
      topic text,
      requirement text,
      basis text,
      PRIMARY KEY (owner_id, code)
    );
    CREATE TABLE IF NOT EXISTS lw_knowledge_points (
      owner_id int NOT NULL REFERENCES lw_users(id) ON DELETE CASCADE,
      code text NOT NULL,
      name text,
      short_name text,
      grade_volume text,
      book_code text,
      unit_code text,
      unit_name text,
      standard_codes text,
      prereq_codes text,
      PRIMARY KEY (owner_id, code)
    );
    CREATE TABLE IF NOT EXISTS lw_questions (
      owner_id int NOT NULL REFERENCES lw_users(id) ON DELETE CASCADE,
      qno text NOT NULL,
      kp_code text,
      type text,
      difficulty text,
      stem text,
      answer text,
      explanation text,
      created_date date,
      source text,
      PRIMARY KEY (owner_id, qno)
    );
    CREATE TABLE IF NOT EXISTS lw_attempts (
      owner_id int NOT NULL REFERENCES lw_users(id) ON DELETE CASCADE,
      record_no text NOT NULL,
      test_date date,
      test_name text,
      qno text,
      answer text,
      verdict text,
      error_type text,
      kp_code text,
      PRIMARY KEY (owner_id, record_no)
    );
    CREATE INDEX IF NOT EXISTS lw_attempts_owner_date ON lw_attempts(owner_id, test_date);
  `);
}

/* ---------- 演示数据 ---------- */
function buildDemoBundle() {
  const { units, kps } = buildCurriculum();
  return { units, kps };
}

function seedRows(ownerId) {
  const { units, kps } = buildDemoBundle();
  return { units, kps, ownerId };
}

/* 通用 multi-row INSERT 生成器：把 N 行拼成一条 VALUES 语句,
 * FC 场景下避免几百次往返 Neon 造成的超时 */
function buildBulkValues(rows, startAt = 1) {
  // rows: Array<Array<value>>，startAt: 起始参数下标 $N
  return rows.map((r, ri) => {
    const base = startAt - 1 + ri * r.length;
    return '(' + r.map((_, i) => '$' + (base + 1 + i)).join(',') + ')';
  }).join(',');
}

async function seedUser(ownerId) {
  const { units, kps } = buildDemoBundle();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO lw_settings (owner_id, student_name, textbook_version, standard_version, base_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (owner_id) DO NOTHING`,
      [ownerId, SETTINGS.student, SETTINGS.textbook, SETTINGS.standard, SETTINGS.baseDate, SETTINGS.notes]
    );

    // 各表映射成「行数组」，由 buildBulkValues 拼成单条 multi-row INSERT
    // （FC 连美国区 Neon 往返延迟高，逐条 insert 会撞超时；255 点 × 10 列 = 2550 参数，远低于 65535 上限）
    const curriculumRows = units.map((u) => [ownerId, u.code, u.grade, u.volume, u.bookCode, u.bookName, u.unitNo, u.unitName, u.unitType, u.standardCodes, u.kpCount]);
    const kpRows = kps.map((k) => [ownerId, k.code, k.name, k.shortName, k.gradeVolume, k.bookCode, k.unitCode, k.unitName, k.standardCodes, k.prereqCodes]);
    const stdRows = STANDARDS.map((s) => [ownerId, s.code, s.stage, s.domain, s.topic, s.requirement, s.basis]);
    const qRows = QUESTIONS.map((q) => [ownerId, q.qno, q.kp, q.type, q.difficulty, q.stem, q.answer, q.explanation, '2026-11-18', q.source]);
    const attRows = ATTEMPTS.map((a) => [ownerId, a.no, a.date, a.test, a.qno, a.answer, a.verdict, a.error || '', a.kp]);

    await client.query(
      `INSERT INTO lw_curriculum (owner_id,code,grade,volume,book_code,book_name,unit_no,unit_name,unit_type,standard_codes,kp_count)
       VALUES ${buildBulkValues(curriculumRows)} ON CONFLICT DO NOTHING`,
      curriculumRows.flat()
    );

    await client.query(
      `INSERT INTO lw_knowledge_points (owner_id,code,name,short_name,grade_volume,book_code,unit_code,unit_name,standard_codes,prereq_codes)
       VALUES ${buildBulkValues(kpRows)} ON CONFLICT DO NOTHING`,
      kpRows.flat()
    );

    await client.query(
      `INSERT INTO lw_standards (owner_id,code,stage,domain,topic,requirement,basis)
       VALUES ${buildBulkValues(stdRows)} ON CONFLICT DO NOTHING`,
      stdRows.flat()
    );

    await client.query(
      `INSERT INTO lw_questions (owner_id,qno,kp_code,type,difficulty,stem,answer,explanation,created_date,source)
       VALUES ${buildBulkValues(qRows)} ON CONFLICT DO NOTHING`,
      qRows.flat()
    );

    await client.query(
      `INSERT INTO lw_attempts (owner_id,record_no,test_date,test_name,qno,answer,verdict,error_type,kp_code)
       VALUES ${buildBulkValues(attRows)} ON CONFLICT DO NOTHING`,
      attRows.flat()
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const demoBundle = (() => {
  const { units, kps } = buildDemoBundle();
  return {
    settings: {
      studentName: SETTINGS.student,
      textbookVersion: SETTINGS.textbook,
      standardVersion: SETTINGS.standard,
      baseDate: SETTINGS.baseDate,
      notes: SETTINGS.notes,
    },
    books: BOOKS.map(b => ({ code: b.code, grade: b.grade, volume: b.volume, name: b.name })),
    curriculum: units,
    standards: STANDARDS,
    knowledgePoints: kps,
    questions: QUESTIONS.map(q => ({ qno: q.qno, kpCode: q.kp, type: q.type, difficulty: q.difficulty, stem: q.stem, answer: q.answer, explanation: q.explanation, source: q.source })),
    attempts: ATTEMPTS.map(a => ({ recordNo: a.no, testDate: a.date, testName: a.test, qno: a.qno, answer: a.answer, verdict: a.verdict, errorType: a.error || '', kpCode: a.kp })),
    demo: true,
  };
})();

/* ---------- 路由 ---------- */
app.get('/healthz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'db' });
  }
});

app.get('/api/demo', (req, res) => res.json(demoBundle));

app.get('/api/me', async (req, res) => {
  const session = readSession(req);
  if (!session) return res.json({ user: null });
  try {
    const r = await pool.query('SELECT id, email, display_name FROM lw_users WHERE id = $1', [session.uid]);
    if (!r.rows.length) return res.json({ user: null });
    const u = r.rows[0];
    res.json({ user: { email: u.email, displayName: u.display_name || u.email.split('@')[0] } });
  } catch {
    res.json({ user: null });
  }
});

app.post('/api/auth/register', async (req, res) => {
  const { email, password, displayName } = req.body || {};
  if (!EMAIL_RE.test(String(email || ''))) return res.status(400).json({ error: '请填写有效的邮箱' });
  if (String(password || '').length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  try {
    const hash = hashPassword(String(password));
    const r = await pool.query(
      'INSERT INTO lw_users (email, password_hash, display_name) VALUES ($1,$2,$3) RETURNING id, email, display_name',
      [String(email).trim().toLowerCase(), hash, String(displayName || '').trim() || null]
    );
    const u = r.rows[0];
    await seedUser(u.id);
    res.setHeader('Set-Cookie', `lw_session=${makeSession(u.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    res.json({ user: { email: u.email, displayName: u.display_name || u.email.split('@')[0] } });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: '这个邮箱已经注册过了' });
    console.error(e);
    res.status(500).json({ error: '注册失败' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  try {
    const r = await pool.query('SELECT id, email, password_hash, display_name FROM lw_users WHERE email = $1', [String(email || '').trim().toLowerCase()]);
    if (!r.rows.length || !verifyPassword(String(password || ''), r.rows[0].password_hash)) {
      return res.status(401).json({ error: '邮箱或密码不对' });
    }
    const u = r.rows[0];
    res.setHeader('Set-Cookie', `lw_session=${makeSession(u.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    res.json({ user: { email: u.email, displayName: u.display_name || u.email.split('@')[0] } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '登录失败' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'lw_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

app.post('/api/seed', requireAuth, async (req, res) => {
  try {
    const c = await pool.query('SELECT count(*)::int AS n FROM lw_knowledge_points WHERE owner_id = $1', [req.uid]);
    if (c.rows[0].n > 0) return res.json({ ok: true, seeded: false });
    await seedUser(req.uid);
    res.json({ ok: true, seeded: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '初始化失败' });
  }
});

app.get('/api/data', requireAuth, async (req, res) => {
  try {
    const uid = req.uid;
    const [settings, curriculum, standards, kps, questions, attempts] = await Promise.all([
      pool.query('SELECT * FROM lw_settings WHERE owner_id = $1', [uid]),
      pool.query('SELECT * FROM lw_curriculum WHERE owner_id = $1 ORDER BY grade, volume DESC, unit_no', [uid]),
      pool.query('SELECT * FROM lw_standards WHERE owner_id = $1 ORDER BY code', [uid]),
      pool.query('SELECT * FROM lw_knowledge_points WHERE owner_id = $1 ORDER BY code', [uid]),
      pool.query('SELECT * FROM lw_questions WHERE owner_id = $1 ORDER BY qno', [uid]),
      pool.query('SELECT * FROM lw_attempts WHERE owner_id = $1 ORDER BY test_date, record_no', [uid]),
    ]);
    const s = settings.rows[0] || {};
    const toDate = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
    res.json({
      settings: {
        studentName: s.student_name || '',
        textbookVersion: s.textbook_version || '',
        standardVersion: s.standard_version || '',
        baseDate: toDate(s.base_date),
        notes: s.notes || '',
      },
      books: BOOKS.map(b => ({ code: b.code, grade: b.grade, volume: b.volume, name: b.name })),
      curriculum: curriculum.rows.map(r => ({
        code: r.code, grade: r.grade, volume: r.volume, bookCode: r.book_code, bookName: r.book_name,
        unitNo: r.unit_no, unitName: r.unit_name, unitType: r.unit_type, standardCodes: r.standard_codes, kpCount: r.kp_count,
      })),
      standards: standards.rows.map(r => ({ code: r.code, stage: r.stage, domain: r.domain, topic: r.topic, requirement: r.requirement, basis: r.basis })),
      knowledgePoints: kps.rows.map(r => ({
        code: r.code, name: r.name, shortName: r.short_name, gradeVolume: r.grade_volume, bookCode: r.book_code,
        unitCode: r.unit_code, unitName: r.unit_name, standardCodes: r.standard_codes, prereqCodes: r.prereq_codes,
      })),
      questions: questions.rows.map(r => ({
        qno: r.qno, kpCode: r.kp_code, type: r.type, difficulty: r.difficulty, stem: r.stem, answer: r.answer, explanation: r.explanation, source: r.source,
      })),
      attempts: attempts.rows.map(r => ({
        recordNo: r.record_no, testDate: toDate(r.test_date), testName: r.test_name, qno: r.qno, answer: r.answer,
        verdict: r.verdict, errorType: r.error_type || '', kpCode: r.kp_code,
      })),
      demo: false,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '读取数据失败' });
  }
});

app.post('/api/attempts', requireAuth, async (req, res) => {
  const { testDate, testName, qno, answer, verdict, errorType } = req.body || {};
  if (!qno) return res.status(400).json({ error: '请选择题目' });
  if (!['对', '错'].includes(verdict)) return res.status(400).json({ error: '判定只能是对或错' });
  if (verdict === '错' && !['不会做', '粗心', '没读懂题'].includes(errorType)) {
    return res.status(400).json({ error: '判错时必须选择错因' });
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(testDate || '')) ? testDate : new Date().toISOString().slice(0, 10);
  try {
    const q = await pool.query('SELECT kp_code FROM lw_questions WHERE owner_id = $1 AND qno = $2', [req.uid, qno]);
    if (!q.rows.length) return res.status(400).json({ error: '题目不存在' });
    const kp = q.rows[0].kp_code;
    const max = await pool.query(
      "SELECT COALESCE(MAX(NULLIF(regexp_replace(record_no, '\\D', '', 'g'), '')::int), 0) AS n FROM lw_attempts WHERE owner_id = $1",
      [req.uid]
    );
    const recordNo = 'R' + String((max.rows[0].n || 0) + 1).padStart(2, '0');
    const r = await pool.query(
      `INSERT INTO lw_attempts (owner_id,record_no,test_date,test_name,qno,answer,verdict,error_type,kp_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.uid, recordNo, date, String(testName || '临时记录').slice(0, 60), qno, String(answer ?? ''), verdict, verdict === '错' ? errorType : '', kp]
    );
    const row = r.rows[0];
    res.json({
      attempt: {
        recordNo: row.record_no, testDate: String(row.test_date).slice(0, 10), testName: row.test_name, qno: row.qno,
        answer: row.answer, verdict: row.verdict, errorType: row.error_type || '', kpCode: row.kp_code,
      },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '保存失败' });
  }
});

app.patch('/api/settings', requireAuth, async (req, res) => {
  const { studentName, baseDate } = req.body || {};
  try {
    await pool.query(
      `UPDATE lw_settings SET student_name = COALESCE($2, student_name), base_date = COALESCE($3, base_date) WHERE owner_id = $1`,
      [req.uid, studentName ? String(studentName).slice(0, 40) : null, /^\d{4}-\d{2}-\d{2}$/.test(String(baseDate || '')) ? baseDate : null]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '保存失败' });
  }
});

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

app.get('/api/export/attempts.csv', requireAuth, async (req, res) => {
  try {
    const r = await pool.query('SELECT * FROM lw_attempts WHERE owner_id = $1 ORDER BY test_date, record_no', [req.uid]);
    const header = ['记录号', '测试日期', '测试名', '题号', '孩子答案', '判定', '错因', '知识点编号'];
    const lines = [header.join(',')];
    for (const row of r.rows) {
      lines.push([row.record_no, String(row.test_date).slice(0, 10), row.test_name, row.qno, row.answer, row.verdict, row.error_type, row.kp_code].map(csvEscape).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="attempts-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('\ufeff' + lines.join('\n'));
  } catch (e) {
    console.error(e);
    res.status(500).send('导出失败');
  }
});

app.get('/api/export/snapshot.json', requireAuth, async (req, res) => {
  try {
    const uid = req.uid;
    const out = {};
    for (const t of ['settings', 'curriculum', 'standards', 'knowledge_points', 'questions', 'attempts']) {
      const r = await pool.query(`SELECT * FROM lw_${t} WHERE owner_id = $1`, [uid]);
      out[t] = r.rows;
    }
    out.exportedAt = new Date().toISOString();
    res.setHeader('Content-Disposition', `attachment; filename="snapshot-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '导出失败' });
  }
});

app.get('/api/meta', (req, res) => {
  res.json({
    name: '学习工作台',
    books: BOOKS.map(b => ({ code: b.code, grade: b.grade, volume: b.volume, name: b.name })),
    baseDate: SETTINGS.baseDate,
  });
});

/* ---------- 启动 ----------
 * 本地：PORT 默认 3000；
 * 阿里云 FC Web 函数：平台要求监听 9000，且实例地址不是 0.0.0.0 时（FC 沙箱偶发）需跟随环境变量。
 */
const LISTEN_HOST = process.env.FC_LISTEN_HOST || '0.0.0.0';

initSchema()
  .then(() => {
    const server = app.listen(PORT, LISTEN_HOST, () => console.log(`学习工作台已启动: http://${LISTEN_HOST}:${PORT}`));
    // FC 沙箱下偶发 SIGTERM 未退出，这里同步关连接池，避免下一次冷启动撞上旧句柄
    process.on('SIGTERM', () => {
      server.close(() => pool.end().then(() => process.exit(0)));
      setTimeout(() => { pool.end().finally(() => process.exit(0)); }, 3000).unref();
    });
  })
  .catch((err) => {
    console.error('数据库初始化失败:', err.message);
    process.exit(1);
  });
