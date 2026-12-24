const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOAD_DIR = path.join(ROOT_DIR, 'private_uploads');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PORTRAIT_DIR = path.join(PUBLIC_DIR, 'images');

for (const dir of [DATA_DIR, UPLOAD_DIR, PORTRAIT_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const isProduction = process.env.NODE_ENV === 'production';

// Persist a local dev secret in data/.local_secret when SESSION_SECRET is unset
// so sessions and HMAC Award Letter verification codes remain stable across restarts.
function resolveRuntimeSecret() {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret && envSecret !== 'change-this-to-a-long-random-secret-in-production') {
    return envSecret;
  }
  const secretFile = path.join(DATA_DIR, '.local_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const saved = fs.readFileSync(secretFile, 'utf8').trim();
      if (saved.length >= 32) return saved;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const runtimeSecret = resolveRuntimeSecret();

const maxFileSizeMb = Math.min(Math.max(parseInt(process.env.MAX_FILE_SIZE_MB || '5', 10) || 5, 1), 15);

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  UPLOAD_DIR,
  PUBLIC_DIR,
  PORTRAIT_DIR,
  DB_PATH: path.join(DATA_DIR, 'scholarship.sqlite'),
  PORT: parseInt(process.env.PORT || '3000', 10) || 3000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_PRODUCTION: isProduction,
  APP_BASE_URL: (process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || '3000'}`).replace(/\/+$/, ''),
  SESSION_SECRET: runtimeSecret,
  SESSION_COOKIE_NAME: 'wsf_session',
  SESSION_TTL_MS: 8 * 60 * 60 * 1000, // 8 hours
  MAX_FILE_SIZE_BYTES: maxFileSizeMb * 1024 * 1024,
  MAX_FILE_SIZE_MB: maxFileSizeMb,
  ADMIN_DEFAULT_EMAIL: process.env.ADMIN_DEFAULT_EMAIL || 'admin@walewalescholarship.gh',
  ADMIN_DEFAULT_PASSWORD: process.env.ADMIN_DEFAULT_PASSWORD || 'Walewale@2026!ChangeMe',
  ADMIN_DEFAULT_NAME: process.env.ADMIN_DEFAULT_NAME || 'Scholarship Secretariat Admin',
  REVIEWER_DEFAULT_EMAIL: process.env.REVIEWER_DEFAULT_EMAIL || 'reviewer@walewalescholarship.gh',
  REVIEWER_DEFAULT_PASSWORD: process.env.REVIEWER_DEFAULT_PASSWORD || 'Reviewer@2026!ChangeMe',
  REVIEWER_DEFAULT_NAME: process.env.REVIEWER_DEFAULT_NAME || 'Education Committee Reviewer',
  SMTP: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: parseInt(process.env.SMTP_PORT || '587', 10) || 587,
    secure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: process.env.SMTP_PASS || '',
    from: (process.env.EMAIL_FROM || 'Walewale MP Scholarship Fund <noreply@walewalescholarship.gh>').trim(),
  },
};
