const config = require('./config');
const { getDb } = require('./db');
const { generateToken, hashToken, safeEqual } = require('./security');

function createSession(userId, req) {
  const db = getDb();
  const rawToken = generateToken(32);
  const csrfToken = generateToken(24);
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + config.SESSION_TTL_MS;

  // Prune expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, csrf_token, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    tokenHash,
    userId,
    csrfToken,
    req.ip || null,
    String(req.get('user-agent') || '').slice(0, 240),
    expiresAt
  );

  return { rawToken, csrfToken, expiresAt };
}

function setSessionCookie(res, rawToken) {
  res.cookie(config.SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.IS_PRODUCTION,
    maxAge: config.SESSION_TTL_MS,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(config.SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.IS_PRODUCTION,
    path: '/',
  });
}

function getAuthenticatedSession(req) {
  const rawToken = req.cookies?.[config.SESSION_COOKIE_NAME];
  if (!rawToken || typeof rawToken !== 'string') return null;

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db.prepare(`
    SELECT s.token_hash, s.csrf_token, s.expires_at,
           u.id AS user_id, u.name, u.email, u.role, u.is_active
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);

  if (!row || !row.is_active || row.expires_at < Date.now()) {
    if (row) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    return null;
  }

  return row;
}

function destroySession(req) {
  const rawToken = req.cookies?.[config.SESSION_COOKIE_NAME];
  if (!rawToken) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

function requireAuth(req, res, next) {
  const session = getAuthenticatedSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.auth = session;
  return next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action.' });
    }
    return next();
  };
}

function requireCsrf(req, res, next) {
  const headerToken = req.get('x-csrf-token') || '';
  if (!req.auth || !headerToken || !safeEqual(headerToken, req.auth.csrf_token)) {
    return res.status(403).json({ error: 'Invalid or missing CSRF security token. Please refresh the page.' });
  }
  return next();
}

// ============================================================
// ISOLATED APPLICANT ACCOUNT SESSIONS (separate cookie & table)
// ============================================================
const APPLICANT_COOKIE = 'wsf_applicant_session';
const APPLICANT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function createApplicantSession(applicantId, req) {
  const db = getDb();
  const rawToken = generateToken(32);
  const csrfToken = generateToken(24);
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + APPLICANT_TTL_MS;

  db.prepare('DELETE FROM applicant_sessions WHERE expires_at < ?').run(Date.now());
  db.prepare(`
    INSERT INTO applicant_sessions (token_hash, applicant_id, csrf_token, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    tokenHash,
    applicantId,
    csrfToken,
    req.ip || null,
    String(req.get('user-agent') || '').slice(0, 240),
    expiresAt
  );

  return { rawToken, csrfToken, expiresAt };
}

function setApplicantCookie(res, rawToken) {
  res.cookie(APPLICANT_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.IS_PRODUCTION,
    maxAge: APPLICANT_TTL_MS,
    path: '/',
  });
}

function clearApplicantCookie(res) {
  res.clearCookie(APPLICANT_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.IS_PRODUCTION,
    path: '/',
  });
}

function getApplicantSession(req) {
  const rawToken = req.cookies?.[APPLICANT_COOKIE];
  if (!rawToken || typeof rawToken !== 'string') return null;

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db.prepare(`
    SELECT s.token_hash, s.csrf_token, s.expires_at,
           a.id AS applicant_id, a.full_name, a.email, a.phone, a.alt_phone,
           a.date_of_birth, a.gender, a.national_id, a.electoral_area,
           a.community, a.residential_address, a.institution, a.program_of_study,
           a.student_id, a.is_active
    FROM applicant_sessions s
    JOIN applicants a ON a.id = s.applicant_id
    WHERE s.token_hash = ?
  `).get(tokenHash);

  if (!row || !row.is_active || row.expires_at < Date.now()) {
    if (row) db.prepare('DELETE FROM applicant_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return row;
}

function destroyApplicantSession(req) {
  const rawToken = req.cookies?.[APPLICANT_COOKIE];
  if (!rawToken) return;
  const db = getDb();
  db.prepare('DELETE FROM applicant_sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

function requireApplicant(req, res, next) {
  const session = getApplicantSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Please sign in to your student account.' });
  }
  req.applicant = session;
  return next();
}

function optionalApplicant(req, _res, next) {
  req.applicant = getApplicantSession(req);
  return next();
}

function requireApplicantCsrf(req, res, next) {
  const headerToken = req.get('x-csrf-token') || '';
  if (!req.applicant || !headerToken || !safeEqual(headerToken, req.applicant.csrf_token)) {
    return res.status(403).json({ error: 'Invalid security token. Please refresh the page and try again.' });
  }
  return next();
}

module.exports = {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  getAuthenticatedSession,
  destroySession,
  requireAuth,
  requireRole,
  requireCsrf,
  createApplicantSession,
  setApplicantCookie,
  clearApplicantCookie,
  getApplicantSession,
  destroyApplicantSession,
  requireApplicant,
  optionalApplicant,
  requireApplicantCsrf,
};
