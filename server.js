const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'educore-cbt-secret-key-2026-production';
const isVercel = process.env.VERCEL === '1' || Boolean(process.env.NOW_REGION);

if (!process.env.JWT_SECRET) {
  console.warn('[PERINGATAN] JWT_SECRET belum diatur lewat environment variable. Set JWT_SECRET di Vercel agar token tidak bisa dipalsukan.');
}
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Ensure data directory exists (/tmp/data on Vercel, ./data locally)
const dataDir = isVercel ? path.join('/tmp', 'data') : path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Initialize SQLite Database
const dbPath = path.join(dataDir, 'educore_cbt.db');
const db = new sqlite3.Database(dbPath);

// Promisified SQLite helpers
const dbRun = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function (err) {
    if (err) reject(err);
    else resolve(this);
  });
});

const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => {
    if (err) reject(err);
    else resolve(row);
  });
});

const dbAll = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => {
    if (err) reject(err);
    else resolve(rows);
  });
});

// Setup Tables & Initial Seed Data
async function initDatabase() {
  await dbRun(`PRAGMA foreign_keys = ON;`);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'guru', 'siswa')),
      class_name TEXT DEFAULT '',
      is_blocked INTEGER DEFAULT 0,
      block_reason TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      token TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 60,
      kkm INTEGER NOT NULL DEFAULT 75,
      class_from TEXT NOT NULL DEFAULT 'X.1',
      class_to TEXT NOT NULL DEFAULT 'XII.12',
      is_active_today INTEGER DEFAULT 1,
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      option_c TEXT NOT NULL,
      option_d TEXT NOT NULL,
      option_e TEXT DEFAULT '',
      correct_option TEXT NOT NULL CHECK(correct_option IN ('A', 'B', 'C', 'D', 'E')),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS exam_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      answers_json TEXT DEFAULT '{}',
      violations INTEGER DEFAULT 0,
      score REAL DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress', 'submitted', 'blocked')),
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      submitted_at DATETIME DEFAULT NULL,
      UNIQUE(user_id, exam_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS security_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      exam_id INTEGER,
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Seed default settings
  const defaultSettings = [
    ['maintenance_mode', 'false'],
    ['max_violations', '3'],
    ['show_score_to_student', 'true'],
    ['school_name', 'SMA Negeri 1 Unggulan'],
    ['announcement', 'Selamat menempuh Ujian Akhir Semester. Jaga kejujuran dan fokus selama ujian berlangsung.']
  ];
  for (const [k, v] of defaultSettings) {
    await dbRun(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`, [k, v]);
  }

  // Seed default users if empty
  const userCount = await dbGet(`SELECT COUNT(*) AS count FROM users`);
  if (userCount.count === 0) {
    const adminHash = bcrypt.hashSync('admin123', 10);
    const guruHash = bcrypt.hashSync('guru123', 10);
    const siswaHash = bcrypt.hashSync('siswa123', 10);

    await dbRun(
      `INSERT INTO users (username, password_hash, full_name, role, class_name) VALUES (?, ?, ?, ?, ?)`,
      ['admin', adminHash, 'Operator Sekolah', 'admin', 'STAFF']
    );
    const guruRes = await dbRun(
      `INSERT INTO users (username, password_hash, full_name, role, class_name) VALUES (?, ?, ?, ?, ?)`,
      ['guru', guruHash, 'Budi Santoso, S.Pd.', 'guru', 'GURU']
    );
    await dbRun(
      `INSERT INTO users (username, password_hash, full_name, role, class_name) VALUES (?, ?, ?, ?, ?)`,
      ['siswa', siswaHash, 'Zaki Maulana Raziq', 'siswa', 'XI.F4']
    );

    // Seed sample exam
    const examRes = await dbRun(
      `INSERT INTO exams (title, subject, token, duration_minutes, kkm, class_from, class_to, is_active_today, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Penilaian Akhir Semester (PAS)', 'Informatika & Pemrograman', 'CBT2026', 45, 75, 'XI.F1', 'XI.F8', 1, guruRes.lastID]
    );

    const sampleQuestions = [
      [
        examRes.lastID,
        'Struktur data yang bekerja dengan prinsip LIFO (Last In, First Out) adalah...',
        'Queue (Antrean)',
        'Stack (Tumpukan)',
        'Linked List',
        'Binary Tree',
        'Hash Table',
        'B'
      ],
      [
        examRes.lastID,
        'Manakah protokol yang mengenkripsi lalu lintas data antara browser dan server web?',
        'HTTP',
        'FTP',
        'HTTPS',
        'Telnet',
        'SMTP',
        'C'
      ],
      [
        examRes.lastID,
        'Dalam basis data relasional (SQL), perintah untuk mengambil data dari tabel adalah...',
        'INSERT INTO',
        'UPDATE',
        'DELETE',
        'SELECT',
        'ALTER TABLE',
        'D'
      ],
      [
        examRes.lastID,
        'Kompleksitas waktu rata-rata algoritma Binary Search pada array terurut berukuran n adalah...',
        'O(1)',
        'O(log n)',
        'O(n)',
        'O(n log n)',
        'O(n^2)',
        'B'
      ]
    ];

    for (const q of sampleQuestions) {
      await dbRun(
        `INSERT INTO questions (exam_id, question_text, option_a, option_b, option_c, option_d, option_e, correct_option)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        q
      );
    }
  }
}

// Ensure database is initialized before handling any request (crucial for Serverless/Vercel)
let dbReadyPromise = null;
function ensureDbReady() {
  if (!dbReadyPromise) {
    dbReadyPromise = initDatabase().catch(err => {
      dbReadyPromise = null;
      throw err;
    });
  }
  return dbReadyPromise;
}

app.use(async (req, res, next) => {
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({ error: 'Gagal inisialisasi database server.' });
  }
});

// Middleware: Authenticate JWT
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Sesi tidak valid. Silakan login kembali.' });

  jwt.verify(token, JWT_SECRET, async (err, decoded) => {
    if (err) return res.status(403).json({ error: 'Token kedaluwarsa atau tidak sah.' });
    const freshUser = await dbGet(`SELECT id, username, full_name, role, class_name, is_blocked, block_reason FROM users WHERE id = ?`, [decoded.id]);
    if (!freshUser) return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    req.user = freshUser;
    next();
  });
}

// Middleware: Require Specific Role(s)
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Akses ditolak untuk peran Anda.' });
    }
    next();
  };
}

// Middleware: Maintenance Gate (Admin bypasses)
async function checkMaintenance(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  const setting = await dbGet(`SELECT value FROM settings WHERE key = 'maintenance_mode'`);
  if (setting && setting.value === 'true') {
    return res.status(503).json({ error: 'Sistem sedang dalam mode pemeliharaan (Maintenance) oleh Admin.' });
  }
  next();
}

// Helper: Check class range (e.g. XI.F1 to XI.F8)
function isClassInRange(studentClass, classFrom, classTo) {
  if (!studentClass) return false;
  const s = studentClass.trim().toUpperCase();
  const f = (classFrom || '').trim().toUpperCase();
  const t = (classTo || '').trim().toUpperCase();
  if (!f || !t) return true;
  return s.localeCompare(f, undefined, { numeric: true }) >= 0 &&
         s.localeCompare(t, undefined, { numeric: true }) <= 0;
}

// ==================== HELPERS: WAKTU, SKOR, ACAK SOAL, RATE LIMIT ====================
const SUBMIT_GRACE_SEC = 15; // toleransi jaringan saat submit mendekati batas waktu

function sessionStartMs(session) {
  return new Date(String(session.started_at).replace(' ', 'T') + 'Z').getTime();
}
function sessionDeadlineMs(session, exam) {
  return sessionStartMs(session) + exam.duration_minutes * 60 * 1000;
}
function isSessionExpired(session, exam, graceSec = 0) {
  return Date.now() > sessionDeadlineMs(session, exam) + graceSec * 1000;
}

// Hitung nilai di server & tutup sesi. Hanya jawaban valid (soal milik ujian, opsi A-E) yang dihitung.
async function finalizeSession(session, answers) {
  const questions = await dbAll(`SELECT id, correct_option FROM questions WHERE exam_id = ?`, [session.exam_id]);
  const clean = {};
  let correctCount = 0;
  questions.forEach(q => {
    const a = answers[String(q.id)];
    if (typeof a === 'string' && ['A', 'B', 'C', 'D', 'E'].includes(a.toUpperCase())) {
      clean[String(q.id)] = a.toUpperCase();
      if (a.toUpperCase() === q.correct_option.toUpperCase()) correctCount++;
    }
  });
  const score = questions.length > 0 ? Math.round((correctCount / questions.length) * 1000) / 10 : 0;
  // WHERE status='in_progress' mencegah submit ganda / balapan
  const r = await dbRun(
    `UPDATE exam_sessions SET answers_json = ?, score = ?, status = 'submitted', submitted_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'in_progress'`,
    [JSON.stringify(clean), score, session.id]
  );
  return { changed: r.changes > 0, score, correctCount, total: questions.length };
}

// Acak urutan soal yang konsisten per siswa (seed = id sesi) agar tetangga tidak dapat urutan sama
function seededShuffle(arr, seed) {
  const a = arr.slice();
  let t = (seed * 2654435761) >>> 0;
  const rnd = () => {
    t += 0x6D2B79F5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Rate limit login sederhana (per IP + username) - 8 percobaan / 10 menit
const loginAttempts = new Map();
function loginRateLimited(key) {
  const now = Date.now();
  const rec = loginAttempts.get(key) || { count: 0, resetAt: now + 10 * 60 * 1000 };
  if (now > rec.resetAt) { rec.count = 0; rec.resetAt = now + 10 * 60 * 1000; }
  loginAttempts.set(key, rec);
  return rec.count >= 8;
}
function loginFailed(key) {
  const rec = loginAttempts.get(key);
  if (rec) rec.count++;
}
function loginSucceeded(key) { loginAttempts.delete(key); }

// ==================== AUTH ROUTES ====================
app.get('/api/public/status', async (req, res) => {
  const rows = await dbAll(`SELECT key, value FROM settings`);
  const settings = {};
  rows.forEach(r => settings[r.key] = r.value);
  res.json({
    school_name: settings.school_name || 'EduCore CBT',
    maintenance_mode: settings.maintenance_mode === 'true',
    announcement: settings.announcement || ''
  });
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username dan password wajib diisi.' });

    const rlKey = `${req.ip}|${String(username).trim().toLowerCase()}`;
    if (loginRateLimited(rlKey)) {
      return res.status(429).json({ error: 'Terlalu banyak percobaan login. Coba lagi dalam 10 menit.' });
    }

    const user = await dbGet(`SELECT * FROM users WHERE username = ?`, [username.trim()]);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      loginFailed(rlKey);
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    loginSucceeded(rlKey);

    const maint = await dbGet(`SELECT value FROM settings WHERE key = 'maintenance_mode'`);
    if (maint && maint.value === 'true' && user.role !== 'admin') {
      return res.status(503).json({ error: 'Server sedang dalam mode Maintenance. Hanya Admin yang dapat masuk.' });
    }

    if (user.is_blocked) {
      return res.status(403).json({
        blocked: true,
        error: 'AKUN DIBLOKIR: Anda tidak dapat mengikuti ujian karena pelanggaran keamanan. Silakan hubungi pengawas ruang atau datangi operator sekolah untuk verifikasi dan pemulihan akun.'
      });
    }

    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        class_name: user.class_name,
        is_blocked: user.is_blocked
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Terjadi kesalahan server saat login.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, full_name, class_name } = req.body;
    if (!username || !password || !full_name || !class_name) {
      return res.status(400).json({ error: 'Semua kolom wajib diisi.' });
    }
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(String(username).trim())) {
      return res.status(400).json({ error: 'Username 3-30 karakter (huruf, angka, titik, strip, garis bawah).' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter.' });
    }
    if (String(full_name).length > 80 || String(class_name).length > 15) {
      return res.status(400).json({ error: 'Nama atau kelas terlalu panjang.' });
    }
    const maint = await dbGet(`SELECT value FROM settings WHERE key = 'maintenance_mode'`);
    if (maint && maint.value === 'true') {
      return res.status(503).json({ error: 'Pendaftaran ditutup sementara selama mode Maintenance.' });
    }

    const existing = await dbGet(`SELECT id FROM users WHERE username = ?`, [username.trim()]);
    if (existing) return res.status(409).json({ error: 'Username sudah terdaftar.' });

    const hash = bcrypt.hashSync(password, 10);
    await dbRun(
      `INSERT INTO users (username, password_hash, full_name, role, class_name) VALUES (?, ?, ?, 'siswa', ?)`,
      [username.trim(), hash, full_name.trim(), class_name.trim().toUpperCase()]
    );
    res.json({ message: 'Akun siswa berhasil didaftarkan. Silakan login.' });
  } catch (err) {
    res.status(500).json({ error: 'Gagal mendaftarkan akun.' });
  }
});

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  const rows = await dbAll(`SELECT key, value FROM settings`);
  const settings = {};
  rows.forEach(r => settings[r.key] = r.value);
  res.json({ user: req.user, settings });
});

// ==================== ADMIN ROUTES ====================
app.get('/api/admin/overview', authenticateToken, requireRole('admin'), async (req, res) => {
  const users = await dbAll(`SELECT id, username, full_name, role, class_name, is_blocked, block_reason, created_at FROM users ORDER BY role, full_name`);
  const exams = await dbAll(`SELECT e.*, u.full_name AS creator_name, (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count FROM exams e LEFT JOIN users u ON e.created_by = u.id ORDER BY e.id DESC`);
  const logs = await dbAll(`
    SELECT l.*, u.full_name, u.username, u.class_name, e.title AS exam_title
    FROM security_logs l
    LEFT JOIN users u ON l.user_id = u.id
    LEFT JOIN exams e ON l.exam_id = e.id
    ORDER BY l.id DESC LIMIT 100
  `);
  const settingsRows = await dbAll(`SELECT key, value FROM settings`);
  const settings = {};
  settingsRows.forEach(r => settings[r.key] = r.value);

  res.json({ users, exams, logs, settings });
});

app.post('/api/admin/settings', authenticateToken, requireRole('admin'), async (req, res) => {
  const updates = req.body;
  for (const [k, v] of Object.entries(updates)) {
    await dbRun(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [k, String(v)]);
  }
  res.json({ message: 'Pengaturan sistem berhasil diperbarui.' });
});

app.post('/api/admin/users', authenticateToken, requireRole('admin'), async (req, res) => {
  const { username, password, full_name, role, class_name } = req.body;
  if (!username || !password || !full_name || !role) {
    return res.status(400).json({ error: 'Data pengguna tidak lengkap.' });
  }
  const existing = await dbGet(`SELECT id FROM users WHERE username = ?`, [username.trim()]);
  if (existing) return res.status(409).json({ error: 'Username sudah digunakan.' });

  const hash = bcrypt.hashSync(password, 10);
  await dbRun(
    `INSERT INTO users (username, password_hash, full_name, role, class_name) VALUES (?, ?, ?, ?, ?)`,
    [username.trim(), hash, full_name.trim(), role, (class_name || '').trim().toUpperCase()]
  );
  res.json({ message: 'Pengguna baru berhasil ditambahkan.' });
});

app.patch('/api/admin/users/:id/role', authenticateToken, requireRole('admin'), async (req, res) => {
  const { role, class_name } = req.body;
  if (!['admin', 'guru', 'siswa'].includes(role)) {
    return res.status(400).json({ error: 'Role tidak valid.' });
  }
  await dbRun(`UPDATE users SET role = ?, class_name = COALESCE(?, class_name) WHERE id = ?`, [role, class_name, req.params.id]);
  res.json({ message: 'Role pengguna berhasil diubah.' });
});

// Admin: Unblock student AND wipe all their exam answers/sessions so they restart clean
app.post('/api/admin/users/:id/unblock-reset', authenticateToken, requireRole('admin'), async (req, res) => {
  const userId = req.params.id;
  await dbRun(`UPDATE users SET is_blocked = 0, block_reason = '' WHERE id = ?`, [userId]);
  await dbRun(`DELETE FROM exam_sessions WHERE user_id = ?`, [userId]);
  await dbRun(
    `INSERT INTO security_logs (user_id, event_type, detail) VALUES (?, 'UNBLOCK_RESET', 'Admin membuka blokir akun dan mereset seluruh jawaban ujian siswa.')`,
    [userId]
  );
  res.json({ message: 'Blokir akun dilepas dan seluruh jawaban ujian siswa telah direset ke awal.' });
});

app.delete('/api/admin/users/:id', authenticateToken, requireRole('admin'), async (req, res) => {
  if (Number(req.params.id) === req.user.id) {
    return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri.' });
  }
  await dbRun(`DELETE FROM users WHERE id = ?`, [req.params.id]);
  res.json({ message: 'Pengguna dihapus.' });
});

app.patch('/api/admin/exams/:id/schedule', authenticateToken, requireRole('admin'), async (req, res) => {
  const { is_active_today, token, duration_minutes } = req.body;
  await dbRun(
    `UPDATE exams SET
      is_active_today = COALESCE(?, is_active_today),
      token = COALESCE(?, token),
      duration_minutes = COALESCE(?, duration_minutes)
     WHERE id = ?`,
    [is_active_today !== undefined ? (is_active_today ? 1 : 0) : null, token || null, duration_minutes || null, req.params.id]
  );
  res.json({ message: 'Jadwal ujian hari ini diperbarui.' });
});

app.get('/api/admin/backup', authenticateToken, requireRole('admin'), async (req, res) => {
  const users = await dbAll(`SELECT * FROM users`);
  const exams = await dbAll(`SELECT * FROM exams`);
  const questions = await dbAll(`SELECT * FROM questions`);
  const exam_sessions = await dbAll(`SELECT * FROM exam_sessions`);
  const settings = await dbAll(`SELECT * FROM settings`);
  res.json({ exported_at: new Date().toISOString(), users, exams, questions, exam_sessions, settings });
});

// ==================== GURU ROUTES ====================
app.get('/api/guru/exams', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  const exams = await dbAll(`
    SELECT e.*,
      (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
      (SELECT COUNT(*) FROM exam_sessions s WHERE s.exam_id = e.id AND s.status = 'submitted') AS submission_count
    FROM exams e
    ORDER BY e.id DESC
  `);
  res.json({ exams });
});

app.post('/api/guru/exams', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  const { title, subject, token, duration_minutes, kkm, class_from, class_to } = req.body;
  if (!title || !subject || !token || !class_from || !class_to) {
    return res.status(400).json({ error: 'Judul, mata pelajaran, token, dan rentang kelas wajib diisi.' });
  }
  const result = await dbRun(
    `INSERT INTO exams (title, subject, token, duration_minutes, kkm, class_from, class_to, is_active_today, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [
      title.trim(),
      subject.trim(),
      token.trim().toUpperCase(),
      Number(duration_minutes) || 60,
      Number(kkm) || 75,
      class_from.trim().toUpperCase(),
      class_to.trim().toUpperCase(),
      req.user.id
    ]
  );
  res.json({ id: result.lastID, message: 'Paket ujian berhasil dibuat.' });
});

app.put('/api/guru/exams/:id', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  const { title, subject, token, duration_minutes, kkm, class_from, class_to } = req.body;
  await dbRun(
    `UPDATE exams SET title = ?, subject = ?, token = ?, duration_minutes = ?, kkm = ?, class_from = ?, class_to = ? WHERE id = ?`,
    [
      title.trim(),
      subject.trim(),
      token.trim().toUpperCase(),
      Number(duration_minutes) || 60,
      Number(kkm) || 75,
      class_from.trim().toUpperCase(),
      class_to.trim().toUpperCase(),
      req.params.id
    ]
  );
  res.json({ message: 'Detail ujian diperbarui.' });
});

app.delete('/api/guru/exams/:id', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  await dbRun(`DELETE FROM exams WHERE id = ?`, [req.params.id]);
  res.json({ message: 'Paket ujian dihapus.' });
});

app.get('/api/guru/exams/:id/questions', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  const questions = await dbAll(`SELECT * FROM questions WHERE exam_id = ? ORDER BY id ASC`, [req.params.id]);
  res.json({ questions });
});

app.post('/api/guru/exams/:id/questions', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  const examId = req.params.id;
  const items = Array.isArray(req.body.questions) ? req.body.questions : [req.body];

  let inserted = 0;
  for (const item of items) {
    if (!item.question_text || !item.option_a || !item.option_b || !item.correct_option) continue;
    const ans = String(item.correct_option).trim().toUpperCase();
    if (!['A', 'B', 'C', 'D', 'E'].includes(ans)) continue;

    await dbRun(
      `INSERT INTO questions (exam_id, question_text, option_a, option_b, option_c, option_d, option_e, correct_option)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        examId,
        String(item.question_text).trim(),
        String(item.option_a).trim(),
        String(item.option_b).trim(),
        String(item.option_c || '').trim(),
        String(item.option_d || '').trim(),
        String(item.option_e || '').trim(),
        ans
      ]
    );
    inserted++;
  }
  res.json({ inserted, message: `${inserted} butir soal berhasil disimpan.` });
});

app.delete('/api/guru/questions/:id', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  await dbRun(`DELETE FROM questions WHERE id = ?`, [req.params.id]);
  res.json({ message: 'Soal dihapus.' });
});

app.get('/api/guru/exams/:id/results', authenticateToken, checkMaintenance, requireRole('guru', 'admin'), async (req, res) => {
  const exam = await dbGet(`SELECT * FROM exams WHERE id = ?`, [req.params.id]);
  const results = await dbAll(`
    SELECT s.*, u.full_name, u.username, u.class_name, u.is_blocked
    FROM exam_sessions s
    JOIN users u ON s.user_id = u.id
    WHERE s.exam_id = ?
    ORDER BY s.score DESC, u.full_name ASC
  `, [req.params.id]);
  res.json({ exam, results });
});

// ==================== SISWA ROUTES ====================
app.get('/api/siswa/exams', authenticateToken, checkMaintenance, requireRole('siswa'), async (req, res) => {
  if (req.user.is_blocked) {
    return res.status(403).json({
      blocked: true,
      error: 'AKUN DIBLOKIR: Anda tidak dapat mengikuti ujian. Silakan hubungi pengawas atau datangi operator sekolah.'
    });
  }

  const showScoreSetting = await dbGet(`SELECT value FROM settings WHERE key = 'show_score_to_student'`);
  const showScore = showScoreSetting ? showScoreSetting.value === 'true' : true;

  const activeExams = await dbAll(`
    SELECT e.id, e.title, e.subject, e.duration_minutes, e.kkm, e.class_from, e.class_to,
      (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
    FROM exams e
    WHERE e.is_active_today = 1
    ORDER BY e.id DESC
  `);

  const sessions = await dbAll(`SELECT * FROM exam_sessions WHERE user_id = ?`, [req.user.id]);
  const sessionMap = {};
  for (const s of sessions) {
    // Sesi yang waktunya habis (mis. siswa menutup browser) dikumpulkan otomatis dari jawaban tersimpan
    const ex = activeExams.find(e => e.id === s.exam_id);
    if (ex && s.status === 'in_progress' && isSessionExpired(s, ex, SUBMIT_GRACE_SEC)) {
      const r = await finalizeSession(s, JSON.parse(s.answers_json || '{}'));
      s.status = 'submitted';
      s.score = r.score;
    }
    sessionMap[s.exam_id] = s;
  }

  const eligibleExams = activeExams
    .filter(e => isClassInRange(req.user.class_name, e.class_from, e.class_to))
    .map(e => {
      const sess = sessionMap[e.id];
      return {
        ...e,
        session_status: sess ? sess.status : 'not_started',
        score: (sess && sess.status === 'submitted' && showScore) ? sess.score : null,
        violations: sess ? sess.violations : 0
      };
    });

  res.json({ exams: eligibleExams, show_score: showScore });
});

app.post('/api/siswa/exams/:id/start', authenticateToken, checkMaintenance, requireRole('siswa'), async (req, res) => {
  if (req.user.is_blocked) {
    return res.status(403).json({
      blocked: true,
      error: 'AKUN DIBLOKIR: Anda tidak dapat mengikuti ujian. Silakan hubungi pengawas atau datangi operator sekolah.'
    });
  }

  const exam = await dbGet(`SELECT * FROM exams WHERE id = ? AND is_active_today = 1`, [req.params.id]);
  if (!exam) return res.status(404).json({ error: 'Ujian tidak ditemukan atau tidak dijadwalkan hari ini.' });

  if (!isClassInRange(req.user.class_name, exam.class_from, exam.class_to)) {
    return res.status(403).json({ error: `Ujian ini hanya untuk kelas ${exam.class_from} sampai ${exam.class_to}.` });
  }

  let session = await dbGet(`SELECT * FROM exam_sessions WHERE user_id = ? AND exam_id = ?`, [req.user.id, exam.id]);
  if (session && session.status === 'submitted') {
    return res.status(400).json({ error: 'Anda sudah menyelesaikan ujian ini.' });
  }
  if (session && session.status === 'blocked') {
    return res.status(403).json({ blocked: true, error: 'Sesi ujian Anda diblokir.' });
  }

  if (session && session.status === 'in_progress' && isSessionExpired(session, exam, SUBMIT_GRACE_SEC)) {
    await finalizeSession(session, JSON.parse(session.answers_json || '{}'));
    return res.status(400).json({ error: 'Waktu ujian Anda sudah habis. Jawaban tersimpan telah dikumpulkan otomatis.' });
  }

  if (!session) {
    const tokenInput = (req.body.token || '').trim().toUpperCase();
    if (tokenInput !== exam.token.toUpperCase()) {
      return res.status(401).json({ error: 'Token ujian tidak valid.' });
    }
    await dbRun(`INSERT INTO exam_sessions (user_id, exam_id, answers_json, violations, status) VALUES (?, ?, '{}', 0, 'in_progress')`, [req.user.id, exam.id]);
    session = await dbGet(`SELECT * FROM exam_sessions WHERE user_id = ? AND exam_id = ?`, [req.user.id, exam.id]);
  }

  // Fetch questions WITHOUT correct_option so student cannot inspect answers via DevTools Network!
  const questionsRaw = await dbAll(
    `SELECT id, question_text, option_a, option_b, option_c, option_d, option_e FROM questions WHERE exam_id = ? ORDER BY id ASC`,
    [exam.id]
  );
  const questions = seededShuffle(questionsRaw, session.id);

  const maxViolSetting = await dbGet(`SELECT value FROM settings WHERE key = 'max_violations'`);
  const maxViolations = maxViolSetting ? Number(maxViolSetting.value) : 3;

  // Calculate remaining time in seconds
  const remainingSeconds = Math.max(0, Math.floor((sessionDeadlineMs(session, exam) - Date.now()) / 1000));

  res.json({
    exam: {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      duration_minutes: exam.duration_minutes,
      class_from: exam.class_from,
      class_to: exam.class_to
    },
    questions,
    session: {
      answers: JSON.parse(session.answers_json || '{}'),
      violations: session.violations,
      remaining_seconds: remainingSeconds
    },
    max_violations: maxViolations
  });
});

// Auto-save answer per click (atomik, divalidasi, dan menghormati batas waktu)
app.post('/api/siswa/exams/:id/answer', authenticateToken, checkMaintenance, requireRole('siswa'), async (req, res) => {
  if (req.user.is_blocked) return res.status(403).json({ blocked: true });

  const session = await dbGet(`SELECT * FROM exam_sessions WHERE user_id = ? AND exam_id = ?`, [req.user.id, req.params.id]);
  if (!session || session.status !== 'in_progress') {
    return res.status(400).json({ error: 'Sesi ujian tidak aktif.' });
  }
  const exam = await dbGet(`SELECT * FROM exams WHERE id = ?`, [req.params.id]);
  if (exam && isSessionExpired(session, exam, SUBMIT_GRACE_SEC)) {
    return res.status(409).json({ expired: true, error: 'Waktu ujian sudah habis.' });
  }

  const qid = Number(req.body.question_id);
  const opt = String(req.body.selected_option || '').toUpperCase();
  if (!Number.isInteger(qid) || !['A', 'B', 'C', 'D', 'E'].includes(opt)) {
    return res.status(400).json({ error: 'Data jawaban tidak valid.' });
  }
  const q = await dbGet(`SELECT id FROM questions WHERE id = ? AND exam_id = ?`, [qid, req.params.id]);
  if (!q) return res.status(400).json({ error: 'Soal tidak ditemukan pada ujian ini.' });

  await dbRun(
    `UPDATE exam_sessions SET answers_json = json_set(COALESCE(NULLIF(answers_json, ''), '{}'), ?, ?) WHERE id = ?`,
    [`$."${qid}"`, opt, session.id]
  );
  res.json({ saved: true });
});

// Report security violation & block account if threshold exceeded
app.post('/api/siswa/exams/:id/violation', authenticateToken, requireRole('siswa'), async (req, res) => {
  const examId = req.params.id;
  const reason = req.body.reason || 'Pelanggaran keamanan terdeteksi';

  const session = await dbGet(`SELECT * FROM exam_sessions WHERE user_id = ? AND exam_id = ?`, [req.user.id, examId]);
  if (!session || session.status !== 'in_progress') {
    return res.json({ ignored: true });
  }
  const examForViol = await dbGet(`SELECT * FROM exams WHERE id = ?`, [examId]);
  if (examForViol && isSessionExpired(session, examForViol)) {
    return res.json({ ignored: true });
  }

  const maxViolSetting = await dbGet(`SELECT value FROM settings WHERE key = 'max_violations'`);
  const maxViolations = maxViolSetting ? Number(maxViolSetting.value) : 3;
  const newCount = session.violations + 1;

  await dbRun(
    `INSERT INTO security_logs (user_id, exam_id, event_type, detail) VALUES (?, ?, 'VIOLATION', ?)`,
    [req.user.id, examId, `Pelanggaran #${newCount}: ${reason}`]
  );

  if (newCount >= maxViolations) {
    const blockMsg = `Melebihi batas pelanggaran (${newCount}/${maxViolations}): ${reason}`;
    await dbRun(`UPDATE exam_sessions SET violations = ?, status = 'blocked' WHERE id = ?`, [newCount, session.id]);
    await dbRun(`UPDATE users SET is_blocked = 1, block_reason = ? WHERE id = ?`, [blockMsg, req.user.id]);
    await dbRun(
      `INSERT INTO security_logs (user_id, exam_id, event_type, detail) VALUES (?, ?, 'ACCOUNT_BLOCKED', ?)`,
      [req.user.id, examId, blockMsg]
    );

    return res.json({
      violations: newCount,
      max_violations: maxViolations,
      blocked: true,
      message: 'AKUN DIBLOKIR! Anda tidak dapat melanjutkan atau mengikuti ujian karena batas pelanggaran keamanan telah habis. Silakan segera hubungi pengawas ruang atau datangi operator sekolah untuk pemeriksaan lebih lanjut.'
    });
  } else {
    await dbRun(`UPDATE exam_sessions SET violations = ? WHERE id = ?`, [newCount, session.id]);
    return res.json({
      violations: newCount,
      max_violations: maxViolations,
      blocked: false,
      message: `Peringatan Pelanggaran (${newCount}/${maxViolations}): ${reason}`
    });
  }
});

// Submit exam & calculate server-side score
app.post('/api/siswa/exams/:id/submit', authenticateToken, requireRole('siswa'), async (req, res) => {
  const examId = req.params.id;
  const session = await dbGet(`SELECT * FROM exam_sessions WHERE user_id = ? AND exam_id = ?`, [req.user.id, examId]);
  if (!session || session.status !== 'in_progress') {
    return res.status(400).json({ error: 'Sesi ujian tidak dapat dikumpulkan.' });
  }
  const exam = await dbGet(`SELECT * FROM exams WHERE id = ?`, [examId]);

  // Jawaban server adalah sumber utama. Jawaban dari klien hanya melengkapi (jika autosave sempat gagal)
  // dan hanya diterima selama masih dalam batas waktu + toleransi.
  const serverAnswers = JSON.parse(session.answers_json || '{}');
  const withinTime = !exam || !isSessionExpired(session, exam, SUBMIT_GRACE_SEC);
  const clientAnswers = (withinTime && req.body.answers && typeof req.body.answers === 'object') ? req.body.answers : {};
  const merged = { ...serverAnswers, ...clientAnswers };

  const result = await finalizeSession(session, merged);
  if (!result.changed) {
    return res.status(400).json({ error: 'Ujian sudah dikumpulkan sebelumnya.' });
  }

  const showScoreSetting = await dbGet(`SELECT value FROM settings WHERE key = 'show_score_to_student'`);
  const showScore = showScoreSetting ? showScoreSetting.value === 'true' : true;

  res.json({
    submitted: true,
    score: showScore ? result.score : null,
    correct_count: showScore ? result.correctCount : null,
    total_questions: result.total
  });
});

// Start Server (local/VPS) & Export app (Vercel)
if (!isVercel) {
  ensureDbReady().then(() => {
    app.listen(PORT, () => {
      console.log(`EduCore CBT Server berjalan di http://localhost:${PORT}`);
      console.log(`Database SQLite tersimpan di: ${dbPath}`);
    });
  }).catch(err => {
    console.error('Gagal inisialisasi database:', err);
  });
}

module.exports = app;
