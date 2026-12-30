const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;

  dbInstance = new DatabaseSync(config.DB_PATH);
  try {
    dbInstance.exec('PRAGMA journal_mode = WAL;');
  } catch {
    // Fallback for restricted serverless filesystems
    dbInstance.exec('PRAGMA journal_mode = DELETE;');
  }
  dbInstance.exec('PRAGMA foreign_keys = ON;');
  dbInstance.exec('PRAGMA busy_timeout = 8000;');
  dbInstance.exec('PRAGMA synchronous = NORMAL;');
  if (!config.IS_SERVERLESS) {
    dbInstance.exec('PRAGMA cache_size = -64000;');
  }
  dbInstance.exec('PRAGMA temp_store = MEMORY;');

  initSchema(dbInstance);
  return dbInstance;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'reviewer' CHECK (role IN ('super_admin', 'reviewer')),
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      csrf_token TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      phase_label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'archived')),
      deadline TEXT NOT NULL,
      budget_ghs REAL NOT NULL DEFAULT 450000,
      target_slots INTEGER NOT NULL DEFAULT 300,
      min_slots_per_area INTEGER NOT NULL DEFAULT 7,
      disbursement_venue TEXT NOT NULL DEFAULT 'Walewale Municipal Social Centre',
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_id TEXT NOT NULL UNIQUE COLLATE NOCASE,
      cycle_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      date_of_birth TEXT NOT NULL,
      gender TEXT NOT NULL CHECK (gender IN ('Female', 'Male', 'Prefer not to say')),
      email TEXT NOT NULL COLLATE NOCASE,
      phone TEXT NOT NULL,
      alt_phone TEXT,
      national_id TEXT,
      electoral_area TEXT NOT NULL,
      community TEXT NOT NULL,
      residential_address TEXT,
      institution TEXT NOT NULL,
      institution_short TEXT NOT NULL,
      program_of_study TEXT NOT NULL,
      academic_level TEXT NOT NULL,
      student_id TEXT NOT NULL,
      cgpa REAL NOT NULL,
      cgpa_scale REAL NOT NULL DEFAULT 4.0,
      enrollment_year INTEGER,
      expected_graduation INTEGER,
      fees_total_ghs REAL NOT NULL DEFAULT 0,
      fees_paid_ghs REAL NOT NULL DEFAULT 0,
      amount_requested_ghs REAL NOT NULL DEFAULT 0,
      is_continuing INTEGER NOT NULL DEFAULT 1,
      statement_of_need TEXT NOT NULL,
      nominator_name TEXT NOT NULL,
      nominator_role TEXT NOT NULL,
      nominator_phone TEXT NOT NULL,
      nominator_email TEXT,
      nominator_community TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'changes_requested', 'waitlisted', 'approved', 'rejected')),
      score_academic INTEGER,
      score_need INTEGER,
      score_community INTEGER,
      score_equity INTEGER,
      total_score REAL,
      awarded_amount_ghs REAL,
      reviewer_notes TEXT,
      applicant_feedback TEXT,
      reviewed_by INTEGER,
      reviewed_at TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (cycle_id) REFERENCES cycles(id),
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
    CREATE INDEX IF NOT EXISTS idx_applications_electoral ON applications(electoral_area);
    CREATE INDEX IF NOT EXISTS idx_applications_institution ON applications(institution_short);
    CREATE INDEX IF NOT EXISTS idx_applications_cycle ON applications(cycle_id);
    CREATE INDEX IF NOT EXISTS idx_applications_email ON applications(email);

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('admission_letter', 'fee_evidence', 'nomination_letter', 'academic_transcript')),
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'needs_reupload')),
      verification_note TEXT,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_documents_app ON documents(application_id);

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER,
      recipient_email TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      subject TEXT NOT NULL,
      template_type TEXT NOT NULL,
      html_body TEXT NOT NULL,
      text_body TEXT NOT NULL,
      delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('smtp_sent', 'queued_outbox', 'smtp_failed')),
      message_id TEXT,
      error_message TEXT,
      sent_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_email_logs_app ON email_logs(application_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS applicants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL,
      alt_phone TEXT,
      date_of_birth TEXT,
      gender TEXT CHECK (gender IS NULL OR gender IN ('Female', 'Male', 'Prefer not to say')),
      national_id TEXT,
      electoral_area TEXT,
      community TEXT,
      residential_address TEXT,
      institution TEXT,
      program_of_study TEXT,
      student_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_applicants_electoral ON applicants(electoral_area);

    CREATE TABLE IF NOT EXISTS applicant_sessions (
      token_hash TEXT PRIMARY KEY,
      applicant_id INTEGER NOT NULL,
      csrf_token TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (applicant_id) REFERENCES applicants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_applicant_sessions_exp ON applicant_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS testimonials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      institution TEXT NOT NULL,
      program TEXT NOT NULL,
      electoral_area TEXT NOT NULL,
      phase_label TEXT NOT NULL DEFAULT 'Phase 2 (2026)',
      award_label TEXT,
      quote TEXT NOT NULL,
      photo_filename TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      is_published INTEGER NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe idempotent migration: add applicant_id column & scalable composite indexes
  const appCols = db.prepare('PRAGMA table_info(applications)').all().map((c) => c.name);
  if (!appCols.includes('applicant_id')) {
    db.exec('ALTER TABLE applications ADD COLUMN applicant_id INTEGER REFERENCES applicants(id) ON DELETE SET NULL;');
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_applications_applicant ON applications(applicant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_applications_cycle_status ON applications(cycle_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_applications_cycle_area ON applications(cycle_id, electoral_area, status);
    CREATE INDEX IF NOT EXISTS idx_applications_cycle_inst ON applications(cycle_id, institution_short);
    CREATE INDEX IF NOT EXISTS idx_email_logs_recipient ON email_logs(recipient_email, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  `);
}

function logAudit(db, { actorId = null, actorEmail = 'system', action, entityType, entityId = null, details = null, ipAddress = null }) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, details_json, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      actorId,
      String(actorEmail),
      String(action),
      String(entityType),
      entityId !== null && entityId !== undefined ? String(entityId) : null,
      details ? JSON.stringify(details) : null,
      ipAddress ? String(ipAddress) : null
    );
  } catch (err) {
    console.error('[AUDIT_LOG_ERROR]', err.message);
  }
}

function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(db, key, value) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `).run(key, String(value));
}

module.exports = {
  getDb,
  logAudit,
  getSetting,
  setSetting,
};
