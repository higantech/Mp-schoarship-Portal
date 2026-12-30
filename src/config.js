const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

// Detect serverless read-only environments (Vercel, AWS Lambda, Netlify)
const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
  process.env.AWS_LAMBDA_FUNCTION_NAME ||
  process.env.NETLIFY
);

// On serverless platforms (/var/task is read-only), use os.tmpdir() (/tmp) so
// SQLite, uploads, and runtime media work without EROFS / "unable to open database file".
const WRITABLE_ROOT = IS_SERVERLESS ? path.join(os.tmpdir(), 'wsf-portal') : ROOT_DIR;
const DATA_DIR = path.join(WRITABLE_ROOT, 'data');
const UPLOAD_DIR = path.join(WRITABLE_ROOT, 'private_uploads');
const PORTRAIT_DIR = IS_SERVERLESS
  ? path.join(WRITABLE_ROOT, 'media')
  : path.join(PUBLIC_DIR, 'images');

for (const dir of [DATA_DIR, UPLOAD_DIR, PORTRAIT_DIR]) {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (err) {
    console.warn(`[CONFIG_MKDIR_WARN] Could not create ${dir}:`, err.message);
  }
}

const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const defaultBaseUrl = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : `http://localhost:${process.env.PORT || '3000'}`;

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
  IS_SERVERLESS,
  MEDIA_URL_PREFIX: IS_SERVERLESS ? '/media' : '/images',
  DB_PATH: path.join(DATA_DIR, 'scholarship.sqlite'),
  PORT: parseInt(process.env.PORT || '3000', 10) || 3000,
  NODE_ENV: process.env.NODE_ENV || (IS_SERVERLESS ? 'production' : 'development'),
  IS_PRODUCTION: isProduction,
  APP_BASE_URL: (process.env.APP_BASE_URL || defaultBaseUrl).replace(/\/+$/, ''),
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
