-- =============================================================================
-- Walewale Constituency MP Scholarship Fund Portal
-- Production PostgreSQL Schema (for high-concurrency / multi-instance scaling)
-- Compatible with PostgreSQL 15+, Supabase, Neon, AWS RDS, and Railway Postgres
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email CITEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'reviewer' CHECK (role IN ('super_admin', 'reviewer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  ip_address INET,
  user_agent TEXT,
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS applicants (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email CITEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone TEXT NOT NULL,
  alt_phone TEXT,
  date_of_birth DATE,
  gender TEXT CHECK (gender IN ('Female', 'Male', 'Prefer not to say')),
  national_id TEXT,
  electoral_area TEXT,
  community TEXT,
  residential_address TEXT,
  institution TEXT,
  program_of_study TEXT,
  student_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_applicants_electoral ON applicants(electoral_area);

CREATE TABLE IF NOT EXISTS applicant_sessions (
  token_hash TEXT PRIMARY KEY,
  applicant_id BIGINT NOT NULL REFERENCES applicants(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  ip_address INET,
  user_agent TEXT,
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_applicant_sessions_expires ON applicant_sessions(expires_at);

CREATE TABLE IF NOT EXISTS cycles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  phase_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'archived')),
  deadline DATE NOT NULL,
  budget_ghs NUMERIC(12,2) NOT NULL DEFAULT 450000.00,
  target_slots INTEGER NOT NULL DEFAULT 300,
  min_slots_per_area INTEGER NOT NULL DEFAULT 7,
  disbursement_venue TEXT NOT NULL DEFAULT 'Walewale Municipal Social Centre',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applications (
  id BIGSERIAL PRIMARY KEY,
  reference_id CITEXT NOT NULL UNIQUE,
  cycle_id BIGINT NOT NULL REFERENCES cycles(id) ON DELETE RESTRICT,
  applicant_id BIGINT REFERENCES applicants(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('Female', 'Male', 'Prefer not to say')),
  email CITEXT NOT NULL,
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
  cgpa NUMERIC(5,2) NOT NULL,
  cgpa_scale NUMERIC(5,2) NOT NULL DEFAULT 4.00,
  enrollment_year INTEGER,
  expected_graduation INTEGER,
  fees_total_ghs NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  fees_paid_ghs NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  amount_requested_ghs NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  is_continuing BOOLEAN NOT NULL DEFAULT TRUE,
  statement_of_need TEXT NOT NULL,
  nominator_name TEXT NOT NULL,
  nominator_role TEXT NOT NULL,
  nominator_phone TEXT NOT NULL,
  nominator_email TEXT,
  nominator_community TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'changes_requested', 'waitlisted', 'approved', 'rejected')),
  score_academic SMALLINT CHECK (score_academic BETWEEN 0 AND 30),
  score_need SMALLINT CHECK (score_need BETWEEN 0 AND 35),
  score_community SMALLINT CHECK (score_community BETWEEN 0 AND 20),
  score_equity SMALLINT CHECK (score_equity BETWEEN 0 AND 15),
  total_score NUMERIC(5,2),
  awarded_amount_ghs NUMERIC(12,2),
  reviewer_notes TEXT,
  applicant_feedback TEXT,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- High-scale composite indexes for thousands of concurrent applications
CREATE INDEX IF NOT EXISTS idx_apps_applicant ON applications(applicant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_apps_cycle_status ON applications(cycle_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_apps_cycle_area ON applications(cycle_id, electoral_area, status);
CREATE INDEX IF NOT EXISTS idx_apps_cycle_inst ON applications(cycle_id, institution_short);
CREATE INDEX IF NOT EXISTS idx_apps_email_cycle ON applications(email, cycle_id);

CREATE TABLE IF NOT EXISTS documents (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('admission_letter', 'fee_evidence', 'nomination_letter', 'academic_transcript')),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  sha256_hash CHAR(64) NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'needs_reupload')),
  verification_note TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_docs_app ON documents(application_id);

CREATE TABLE IF NOT EXISTS email_logs (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT REFERENCES applications(id) ON DELETE SET NULL,
  recipient_email CITEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  template_type TEXT NOT NULL,
  html_body TEXT NOT NULL,
  text_body TEXT NOT NULL,
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('smtp_sent', 'queued_outbox', 'smtp_failed')),
  message_id TEXT,
  error_message TEXT,
  sent_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_emails_recipient ON email_logs(recipient_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_app ON email_logs(application_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json JSONB,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS testimonials (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  institution TEXT NOT NULL,
  program TEXT NOT NULL,
  electoral_area TEXT NOT NULL,
  phase_label TEXT NOT NULL DEFAULT 'Phase 2 (2026)',
  award_label TEXT,
  quote TEXT NOT NULL,
  photo_filename TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_testimonials_pub ON testimonials(is_published, display_order ASC);
