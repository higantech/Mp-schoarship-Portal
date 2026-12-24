const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Hash a password using scrypt with a 16-byte random salt.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verify a password against a stored scrypt hash using timing-safe comparison.
 */
function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

/**
 * Generate a cryptographically secure random token (hex).
 */
function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * Hash a session token before storing in SQLite so a DB leak cannot hijack active sessions.
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Constant-time string equality check (case-insensitive optional).
 */
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Escape HTML special characters for safe server-side email rendering.
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validate uploaded file content via magic bytes (ignores untrusted client MIME headers/extensions).
 * Allows strictly PDF, JPEG, and PNG files.
 */
function detectAllowedFileType(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, 12, 0);
    if (bytesRead < 4) return null;

    // PDF: %PDF- (25 50 44 46 2D)
    if (
      bytesRead >= 5 &&
      header[0] === 0x25 &&
      header[1] === 0x50 &&
      header[2] === 0x44 &&
      header[3] === 0x46 &&
      header[4] === 0x2d
    ) {
      return { mime: 'application/pdf', ext: '.pdf', label: 'PDF Document' };
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    ) {
      return { mime: 'image/png', ext: '.png', label: 'PNG Image' };
    }

    // JPEG: FF D8 FF
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return { mime: 'image/jpeg', ext: '.jpg', label: 'JPEG Image' };
    }

    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

/**
 * Validate strictly image types (JPEG/PNG) for official MP portrait uploads.
 */
function detectImageOnly(filePath) {
  const detected = detectAllowedFileType(filePath);
  if (!detected || (detected.mime !== 'image/jpeg' && detected.mime !== 'image/png')) {
    return null;
  }
  return detected;
}

/**
 * Resolve a stored filename strictly inside a target directory (prevents path traversal).
 */
function safeResolveInside(baseDir, storedFilename) {
  const cleanName = path.basename(String(storedFilename || ''));
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

/**
 * Sanitize filename for HTTP Content-Disposition header.
 */
function sanitizeDownloadName(name) {
  return String(name || 'document')
    .replace(/[^\w.\- ()]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 120);
}

/**
 * Neutralize spreadsheet formula injection when exporting CSV files.
 */
function csvCell(value) {
  let str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Generate a human-friendly unique application reference ID, e.g., WSF-2026-4K92X.
 */
function generateReferenceId(year = new Date().getFullYear()) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // unambiguous chars
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `WSF-${year}-${code}`;
}

/**
 * Safely delete a file without throwing if already missing.
 */
function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}

/**
 * Clean Ghana phone number into standard readable format while preserving digits.
 */
function normalizeGhanaPhone(phone) {
  return String(phone || '').trim().replace(/[\s\-()]/g, '');
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  hashToken,
  safeEqual,
  escapeHtml,
  detectAllowedFileType,
  detectImageOnly,
  safeResolveInside,
  sanitizeDownloadName,
  csvCell,
  generateReferenceId,
  safeUnlink,
  normalizeGhanaPhone,
};
