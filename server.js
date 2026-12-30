const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const { z } = require('zod');

const config = require('./src/config');
const { getDb, logAudit, getSetting, setSetting } = require('./src/db');
const {
  ELECTORAL_AREAS,
  INSTITUTIONS,
  NOMINATOR_ROLES,
  APPLICATION_STATUSES,
  DOC_TYPES,
  HISTORICAL_PHASES,
  MP_PROFILE,
  CONSTITUENCY_INFO,
} = require('./src/constants');
const {
  hashPassword,
  verifyPassword,
  safeEqual,
  detectAllowedFileType,
  detectImageOnly,
  safeResolveInside,
  sanitizeDownloadName,
  csvCell,
  generateReferenceId,
  safeUnlink,
  normalizeGhanaPhone,
} = require('./src/security');
const {
  isSmtpConfigured,
  buildSubmissionEmail,
  buildApprovalEmail,
  buildStatusUpdateEmail,
  sendEmail,
} = require('./src/email');
const {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  destroySession,
  requireAuth,
  requireRole,
  requireCsrf,
  createApplicantSession,
  setApplicantCookie,
  clearApplicantCookie,
  destroyApplicantSession,
  requireApplicant,
  optionalApplicant,
  requireApplicantCsrf,
} = require('./src/auth');
const { seedDatabase, seedTestimonials } = require('./src/seed');

// Initialize database & ensure initial accounts / active cycle / sample data exist
const db = getDb();
seedDatabase();
seedTestimonials(db);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security HTTP headers (CSP allows Google Fonts + inline styles for email iframe srcdoc)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        frameSrc: ["'self'", 'blob:'],
        objectSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

// Static public assets (ONLY public/ is exposed; private_uploads/ is strictly private)
app.use(express.static(config.PUBLIC_DIR, { maxAge: config.IS_PRODUCTION ? '1d' : 0, index: false }));

// Rate limiters
const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many submissions from this network. Please try again later.' },
});

const statusLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many status lookup attempts. Please wait a few minutes.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes before trying again.' },
});

// Multer temporary upload handler (writes into private_uploads with randomized temp names)
const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.UPLOAD_DIR),
  filename: (_req, _file, cb) => cb(null, `tmp-${crypto.randomUUID()}.upload`),
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: config.MAX_FILE_SIZE_BYTES,
    files: 4,
    fields: 40,
  },
});

const portraitUpload = multer({
  storage: uploadStorage,
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
});

// Helper: clean up all temp files from a multer request
function cleanupMulterFiles(req) {
  const all = [];
  if (req.file) all.push(req.file);
  if (Array.isArray(req.files)) all.push(...req.files);
  else if (req.files && typeof req.files === 'object') {
    for (const list of Object.values(req.files)) {
      if (Array.isArray(list)) all.push(...list);
    }
  }
  for (const f of all) safeUnlink(f.path);
}

// Helper: compute SHA-256 of a file
function sha256File(filePath) {
  const data = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

// Validation schemas
const phoneRegex = /^(?:\+?233|0)[2-5]\d{8}$/;

const applicationSchema = z.object({
  full_name: z.string().trim().min(3, 'Full name is required').max(120),
  date_of_birth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date of birth is required (YYYY-MM-DD)'),
  gender: z.enum(['Female', 'Male', 'Prefer not to say']),
  email: z.string().trim().email('Valid email address is required').max(140).transform((v) => v.toLowerCase()),
  phone: z.string().trim().transform(normalizeGhanaPhone).refine((v) => phoneRegex.test(v), 'Enter a valid Ghana phone number (e.g., 0241234567 or +233241234567)'),
  alt_phone: z.string().trim().optional().default('').transform((v) => (v ? normalizeGhanaPhone(v) : '')).refine((v) => !v || phoneRegex.test(v), 'Alternative phone must be a valid Ghana number'),
  national_id: z.string().trim().max(40).optional().default(''),
  electoral_area: z.string().trim().refine((v) => ELECTORAL_AREAS.includes(v), 'Select a valid Walewale electoral area'),
  community: z.string().trim().min(2, 'Community/town is required').max(100),
  residential_address: z.string().trim().max(220).optional().default(''),
  institution: z.string().trim().min(3, 'Institution is required').max(160),
  institution_custom: z.string().trim().max(160).optional().default(''),
  program_of_study: z.string().trim().min(2, 'Program of study is required').max(140),
  academic_level: z.enum(['100', '200', '300', '400', '500', '600', 'Postgrad', 'HND/Diploma']),
  student_id: z.string().trim().min(2, 'Student ID is required').max(60),
  cgpa_scale: z.coerce.number().refine((v) => v === 4.0 || v === 5.0 || v === 100, 'Select a valid grading scale'),
  cgpa: z.coerce.number().finite().min(0, 'CGPA/CWA cannot be negative').max(100, 'Invalid score'),
  enrollment_year: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce.number().int().min(2015, 'Enter a valid enrollment year').max(2028, 'Enter a valid enrollment year').optional()
  ),
  expected_graduation: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce.number().int().min(2025, 'Enter a valid graduation year').max(2035, 'Enter a valid graduation year').optional()
  ),
  fees_total_ghs: z.coerce.number().finite().min(0).max(100000),
  fees_paid_ghs: z.coerce.number().finite().min(0).max(100000),
  amount_requested_ghs: z.coerce.number().finite().min(100, 'Requested amount must be at least GH¢100').max(25000, 'Requested amount cannot exceed GH¢25,000'),
  is_continuing: z.union([z.literal('1'), z.literal('0'), z.boolean()]).transform((v) => (v === true || v === '1' ? 1 : 0)),
  statement_of_need: z.string().trim().min(40, 'Please provide a brief statement of need (at least 40 characters)').max(2500),
  nominator_name: z.string().trim().min(3, 'Community nominator full name is required').max(120),
  nominator_role: z.string().trim().refine((v) => NOMINATOR_ROLES.includes(v), 'Select a valid community nominator role'),
  nominator_phone: z.string().trim().transform(normalizeGhanaPhone).refine((v) => phoneRegex.test(v), 'Enter a valid nominator phone number'),
  nominator_email: z.string().trim().optional().default('').refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Invalid nominator email'),
  nominator_community: z.string().trim().min(2, 'Nominator community is required').max(100),
  declaration: z.union([z.literal('true'), z.literal('on'), z.literal('1'), z.literal(true)]),
}).refine((data) => data.cgpa <= data.cgpa_scale, {
  message: 'CGPA/CWA cannot exceed the selected grading scale',
  path: ['cgpa'],
});

// Helper: pick active cycle
function getActiveCycle() {
  return db.prepare('SELECT * FROM cycles WHERE is_active = 1 ORDER BY id DESC LIMIT 1').get();
}

// Helper: sanitize institution short name
function resolveInstitution(rawInst, customInst) {
  if (rawInst === 'Other Accredited Tertiary Institution' && customInst) {
    const clean = customInst.trim();
    return { name: clean, short: clean.split(/\s+/).slice(0, 2).join(' ').slice(0, 18) };
  }
  const found = INSTITUTIONS.find((i) => i.name === rawInst);
  if (found) return { name: found.name, short: found.short };
  return { name: rawInst, short: rawInst.slice(0, 18) };
}

// Helper: sanitize public application view
function formatPublicApplication(appRow, docs, cycle) {
  const verificationHash = crypto
    .createHmac('sha256', config.SESSION_SECRET)
    .update(`${appRow.reference_id}:${appRow.email}:${appRow.awarded_amount_ghs || 0}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();

  return {
    reference_id: appRow.reference_id,
    full_name: appRow.full_name,
    electoral_area: appRow.electoral_area,
    community: appRow.community,
    institution: appRow.institution,
    institution_short: appRow.institution_short,
    program_of_study: appRow.program_of_study,
    academic_level: appRow.academic_level,
    student_id: appRow.student_id,
    cgpa: appRow.cgpa,
    cgpa_scale: appRow.cgpa_scale,
    amount_requested_ghs: appRow.amount_requested_ghs,
    awarded_amount_ghs: appRow.awarded_amount_ghs,
    status: appRow.status,
    applicant_feedback: appRow.applicant_feedback || '',
    nominator_name: appRow.nominator_name,
    nominator_role: appRow.nominator_role,
    created_at: appRow.created_at,
    updated_at: appRow.updated_at,
    reviewed_at: appRow.reviewed_at,
    approved_at: appRow.approved_at,
    cycle: cycle
      ? {
          name: cycle.name,
          academic_year: cycle.academic_year,
          phase_label: cycle.phase_label,
          disbursement_venue: cycle.disbursement_venue,
        }
      : null,
    documents: docs.map((d) => ({
      id: d.id,
      doc_type: d.doc_type,
      original_name: d.original_name,
      mime_type: d.mime_type,
      file_size: d.file_size,
      verification_status: d.verification_status,
      verification_note: d.verification_note || '',
      uploaded_at: d.uploaded_at,
    })),
    verification_code: appRow.status === 'approved' ? `WM-${verificationHash}` : null,
  };
}

function resolveTestimonialPhotoUrl(photoFilename) {
  if (!photoFilename) return null;
  if (photoFilename.startsWith('static:')) {
    const clean = path.basename(photoFilename.slice('static:'.length));
    if (/^[a-z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(clean) && fs.existsSync(path.join(config.PUBLIC_DIR, 'images', 'scholars', clean))) {
      return `/images/scholars/${clean}`;
    }
    return null;
  }
  const clean = path.basename(photoFilename);
  return fs.existsSync(path.join(config.PORTRAIT_DIR, clean))
    ? `${config.MEDIA_URL_PREFIX}/${clean}`
    : null;
}

// ============================================================
// PUBLIC APIs
// ============================================================

app.get('/api/public/config', (_req, res) => {
  const activeCycle = getActiveCycle();
  const liveCount = activeCycle
    ? db.prepare('SELECT COUNT(*) AS c FROM applications WHERE cycle_id = ?').get(activeCycle.id).c
    : 0;
  const liveApproved = activeCycle
    ? db.prepare("SELECT COUNT(*) AS c FROM applications WHERE cycle_id = ? AND status = 'approved'").get(activeCycle.id).c
    : 0;
  const liveAwarded = activeCycle
    ? db.prepare("SELECT COALESCE(SUM(awarded_amount_ghs), 0) AS s FROM applications WHERE cycle_id = ? AND status = 'approved'").get(activeCycle.id).s
    : 0;

  const customPortrait = getSetting(db, 'mp_portrait_path', '');
  const portraitExists = customPortrait && fs.existsSync(path.join(config.PORTRAIT_DIR, path.basename(customPortrait)));

  const testimonialRows = db
    .prepare('SELECT id, full_name, institution, program, electoral_area, phase_label, award_label, quote, photo_filename, is_sample FROM testimonials WHERE is_published = 1 ORDER BY display_order ASC, id DESC LIMIT 20')
    .all()
    .map((t) => ({
      id: t.id,
      full_name: t.full_name,
      institution: t.institution,
      program: t.program,
      electoral_area: t.electoral_area,
      phase_label: t.phase_label,
      award_label: t.award_label || '',
      quote: t.quote,
      photo_url: resolveTestimonialPhotoUrl(t.photo_filename),
      is_sample: Boolean(t.is_sample),
    }));

  res.json({
    activeCycle: activeCycle
      ? {
          id: activeCycle.id,
          name: activeCycle.name,
          academic_year: activeCycle.academic_year,
          phase_label: activeCycle.phase_label,
          status: activeCycle.status,
          deadline: activeCycle.deadline,
          budget_ghs: activeCycle.budget_ghs,
          target_slots: activeCycle.target_slots,
          min_slots_per_area: activeCycle.min_slots_per_area,
          disbursement_venue: activeCycle.disbursement_venue,
          description: activeCycle.description,
        }
      : null,
    stats: {
      historicalBeneficiaries: 426, // 148 (Phase 1) + 278 (Phase 2)
      historicalDisbursedGhs: 585150, // ~200,000 + 385,150
      phase1Beneficiaries: 148,
      phase2Beneficiaries: 278,
      phase2DisbursedGhs: 385150,
      electoralAreas: ELECTORAL_AREAS.length,
      minSlotsPerArea: activeCycle?.min_slots_per_area || 7,
      currentCycleApplications: liveCount,
      currentCycleApproved: liveApproved,
      currentCycleAwardedGhs: liveAwarded,
    },
    announcement: getSetting(db, 'portal_announcement', ''),
    mpPortraitUrl: portraitExists ? `${config.MEDIA_URL_PREFIX}/${path.basename(customPortrait)}` : '/images/dr-kabiru-mp.jpg?v=2',
    maxFileSizeMb: config.MAX_FILE_SIZE_MB,
    electoralAreas: ELECTORAL_AREAS,
    institutions: INSTITUTIONS,
    nominatorRoles: NOMINATOR_ROLES,
    statuses: APPLICATION_STATUSES,
    docTypes: DOC_TYPES,
    historicalPhases: HISTORICAL_PHASES,
    mpProfile: MP_PROFILE,
    constituencyInfo: CONSTITUENCY_INFO,
    testimonials: testimonialRows,
    gallerySlides: [
      {
        src: '/images/hero-scholars.jpg',
        title: 'University of Ghana Campus, Legon',
        caption: 'Supporting scholars at UG Legon and all public & private universities nationwide.',
      },
      {
        src: '/images/award-ceremony.jpg',
        title: 'Nursing & Tertiary Graduates, Northern Ghana',
        caption: 'Celebrating proud graduates across Nursing Training Colleges, Colleges of Education, and universities.',
      },
      {
        src: '/images/remote-application.jpg',
        title: 'Digital-First Campus Access',
        caption: 'Students submit documents online from campus lecture halls and libraries—saving costly travel fare.',
      },
      {
        src: '/images/walewale-landscape.jpg',
        title: 'Northern Ghana Corridor to Walewale',
        caption: 'Connecting students hundreds of kilometers away directly back to the Walewale Constituency portal.',
      },
      {
        src: '/images/graduation-celebration.jpg',
        title: 'Families Celebrating Academic Success',
        caption: 'Every scholarship eases financial pressure on parents, guardians, and resilient communities.',
      },
      {
        src: '/images/campus-learning.jpg',
        title: 'Empowering Digital Learning Across Ghana',
        caption: 'Investing in the next generation of doctors, nurses, teachers, engineers, and community leaders.',
      },
      {
        src: '/images/savannah-community.jpg',
        title: 'Communities Across West Mamprusi',
        caption: 'Equitable representation guaranteed across all 31 electoral areas—urban and rural alike.',
      },
      {
        src: '/images/dr-kabiru-office.jpg?v=2',
        title: 'Patron at Work — Hon. Dr. Abdul Kabiru Tiah Mahama',
        caption: 'Championing digital access and transparent tuition support for Walewale Constituency scholars.',
      },
      {
        src: '/images/dr-kabiru-parliament.jpg?v=2',
        title: 'Committee Leadership — 9th Parliament of Ghana',
        caption: 'Representing West Mamprusi communities in Parliament on Finance, Information & Communications.',
      },
      {
        src: '/images/walewale-agriculture.jpg',
        title: 'Rooted in Walewale’s Agricultural Heritage',
        caption: 'Supporting children of hardworking farmers, traders, and artisans across our municipality.',
      },
    ],
  });
});

// Submit a new scholarship application with verified document uploads (auto-linked if signed in)
app.post(
  '/api/applications',
  applyLimiter,
  optionalApplicant,
  (req, res, next) => {
    uploadMiddleware.fields([
      { name: 'admission_letter', maxCount: 1 },
      { name: 'fee_evidence', maxCount: 1 },
      { name: 'nomination_letter', maxCount: 1 },
      { name: 'academic_transcript', maxCount: 1 },
    ])(req, res, (err) => {
      if (err) {
        cleanupMulterFiles(req);
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: `Each uploaded file must be ${config.MAX_FILE_SIZE_MB} MB or smaller.` });
        }
        return res.status(400).json({ error: err.message || 'File upload failed.' });
      }
      return next();
    });
  },
  async (req, res) => {
    const movedFiles = [];
    try {
      const activeCycle = getActiveCycle();
      if (!activeCycle || activeCycle.status !== 'open') {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: 'The application portal is currently closed for this cycle.' });
      }

      // Check deadline (allow end of day in GMT/Accra)
      const deadlineEnd = new Date(`${activeCycle.deadline}T23:59:59Z`).getTime();
      if (Number.isFinite(deadlineEnd) && Date.now() > deadlineEnd) {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: `The deadline for ${activeCycle.name} (${activeCycle.deadline}) has passed.` });
      }

      // Validate body fields strictly via Zod
      const parsed = applicationSchema.safeParse(req.body);
      if (!parsed.success) {
        cleanupMulterFiles(req);
        const fieldErrors = {};
        for (const issue of parsed.error.issues) {
          const key = issue.path[0] || 'form';
          if (!fieldErrors[key]) fieldErrors[key] = issue.message;
        }
        return res.status(400).json({
          error: 'Please correct the highlighted application fields.',
          fieldErrors,
        });
      }

      const data = parsed.data;
      const files = req.files || {};

      // Ensure 3 mandatory documents are uploaded
      const requiredDocs = ['admission_letter', 'fee_evidence', 'nomination_letter'];
      for (const docKey of requiredDocs) {
        if (!files[docKey] || !files[docKey][0]) {
          cleanupMulterFiles(req);
          const label = DOC_TYPES.find((d) => d.key === docKey)?.label || docKey;
          return res.status(400).json({ error: `Missing required document: ${label}.` });
        }
      }

      // Prevent duplicate submission for same student email in the same cycle (unless previous was rejected)
      const existingDup = db
        .prepare("SELECT reference_id FROM applications WHERE cycle_id = ? AND email = ? AND status != 'rejected' LIMIT 1")
        .get(activeCycle.id, data.email);
      if (existingDup) {
        cleanupMulterFiles(req);
        return res.status(409).json({
          error: `An application with this email already exists in the current cycle (Reference: ${existingDup.reference_id}). Use the Status Tracker to view it.`,
        });
      }

      // Verify magic bytes for every uploaded file & assign secure UUID filenames
      const verifiedDocs = [];
      const docKeys = ['admission_letter', 'fee_evidence', 'nomination_letter', 'academic_transcript'];
      for (const docKey of docKeys) {
        const f = files[docKey]?.[0];
        if (!f) continue;

        const detected = detectAllowedFileType(f.path);
        if (!detected) {
          cleanupMulterFiles(req);
          movedFiles.forEach(safeUnlink);
          return res.status(400).json({
            error: `Invalid file format for "${f.originalname}". Only genuine PDF, JPG, or PNG files are accepted.`,
          });
        }

        const storedName = `${crypto.randomUUID()}${detected.ext}`;
        const finalPath = path.join(config.UPLOAD_DIR, storedName);
        fs.renameSync(f.path, finalPath);
        movedFiles.push(finalPath);

        verifiedDocs.push({
          doc_type: docKey,
          original_name: sanitizeDownloadName(f.originalname),
          stored_name: storedName,
          mime_type: detected.mime,
          file_size: f.size,
          sha256_hash: sha256File(finalPath),
        });
      }

      // Generate unique reference ID
      let refId = generateReferenceId(new Date().getFullYear());
      while (db.prepare('SELECT 1 FROM applications WHERE reference_id = ?').get(refId)) {
        refId = generateReferenceId(new Date().getFullYear());
      }

      const inst = resolveInstitution(data.institution, data.institution_custom);

      // Save inside a transaction
      let appId;
      db.exec('BEGIN');
      try {
        const insertRes = db.prepare(`
          INSERT INTO applications (
            reference_id, cycle_id, applicant_id, full_name, date_of_birth, gender, email, phone, alt_phone, national_id,
            electoral_area, community, residential_address,
            institution, institution_short, program_of_study, academic_level, student_id,
            cgpa, cgpa_scale, enrollment_year, expected_graduation,
            fees_total_ghs, fees_paid_ghs, amount_requested_ghs, is_continuing, statement_of_need,
            nominator_name, nominator_role, nominator_phone, nominator_email, nominator_community,
            status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')
        `).run(
          refId,
          activeCycle.id,
          req.applicant ? req.applicant.applicant_id : null,
          data.full_name,
          data.date_of_birth,
          data.gender,
          data.email,
          data.phone,
          data.alt_phone || null,
          data.national_id || null,
          data.electoral_area,
          data.community,
          data.residential_address || null,
          inst.name,
          inst.short,
          data.program_of_study,
          data.academic_level,
          data.student_id,
          data.cgpa,
          data.cgpa_scale,
          data.enrollment_year || null,
          data.expected_graduation || null,
          data.fees_total_ghs,
          data.fees_paid_ghs,
          data.amount_requested_ghs,
          data.is_continuing,
          data.statement_of_need,
          data.nominator_name,
          data.nominator_role,
          data.nominator_phone,
          data.nominator_email || null,
          data.nominator_community
        );
        appId = Number(insertRes.lastInsertRowid);

        const docStmt = db.prepare(`
          INSERT INTO documents (application_id, doc_type, original_name, stored_name, mime_type, file_size, sha256_hash)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const d of verifiedDocs) {
          docStmt.run(appId, d.doc_type, d.original_name, d.stored_name, d.mime_type, d.file_size, d.sha256_hash);
        }

        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const savedApp = db.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
      const emailPayload = buildSubmissionEmail(savedApp, activeCycle);
      const emailResult = await sendEmail(db, {
        applicationId: appId,
        toEmail: savedApp.email,
        toName: savedApp.full_name,
        subject: emailPayload.subject,
        templateType: emailPayload.templateType,
        html: emailPayload.html,
        text: emailPayload.text,
        sentBy: 'system',
      });

      logAudit(db, {
        actorEmail: savedApp.email,
        action: 'APPLICATION_SUBMITTED',
        entityType: 'application',
        entityId: refId,
        details: { institution: inst.short, electoral_area: data.electoral_area, docCount: verifiedDocs.length },
        ipAddress: req.ip,
      });

      return res.status(201).json({
        success: true,
        referenceId: refId,
        submittedAt: savedApp.created_at,
        cycleName: activeCycle.name,
        emailMode: emailResult.deliveryMode,
        documentsCount: verifiedDocs.length,
        applicantName: savedApp.full_name,
        email: savedApp.email,
      });
    } catch (err) {
      cleanupMulterFiles(req);
      movedFiles.forEach(safeUnlink);
      console.error('[APPLY_ERROR]', err);
      return res.status(500).json({ error: 'Unable to process application right now. Please try again.' });
    }
  }
);

// Applicant status lookup (requires BOTH referenceId and email to avoid enumeration)
app.post('/api/status', statusLimiter, (req, res) => {
  const ref = String(req.body?.referenceId || '').trim().toUpperCase();
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (!ref || !email) {
    return res.status(400).json({ error: 'Please enter both your Reference ID and registered email address.' });
  }

  const appRow = db.prepare('SELECT * FROM applications WHERE reference_id = ?').get(ref);
  if (!appRow || !safeEqual(appRow.email.toLowerCase(), email)) {
    return res.status(404).json({ error: 'No matching application found. Verify both your Reference ID and email address.' });
  }

  const docs = db.prepare('SELECT * FROM documents WHERE application_id = ? ORDER BY id ASC').all(appRow.id);
  const cycle = db.prepare('SELECT * FROM cycles WHERE id = ?').get(appRow.cycle_id);

  return res.json({
    application: formatPublicApplication(appRow, docs, cycle),
  });
});

// Secure applicant document re-upload when requested by committee
app.post(
  '/api/status/reupload',
  statusLimiter,
  (req, res, next) => {
    uploadMiddleware.single('document')(req, res, (err) => {
      if (err) {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File exceeds ${config.MAX_FILE_SIZE_MB} MB limit.` : err.message });
      }
      return next();
    });
  },
  (req, res) => {
    try {
      const ref = String(req.body?.referenceId || '').trim().toUpperCase();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const docType = String(req.body?.docType || '').trim();

      if (!req.file) return res.status(400).json({ error: 'Please select a file to upload.' });
      const appRow = db.prepare('SELECT * FROM applications WHERE reference_id = ?').get(ref);
      if (!appRow || !safeEqual(appRow.email.toLowerCase(), email)) {
        cleanupMulterFiles(req);
        return res.status(404).json({ error: 'Application verification failed.' });
      }

      if (appRow.status !== 'changes_requested') {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: 'Document re-uploads are only enabled when changes are requested.' });
      }

      const validTypes = DOC_TYPES.map((d) => d.key);
      if (!validTypes.includes(docType)) {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: 'Invalid document type.' });
      }

      const detected = detectAllowedFileType(req.file.path);
      if (!detected) {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: 'Only genuine PDF, JPG, or PNG files are accepted.' });
      }

      const storedName = `${crypto.randomUUID()}${detected.ext}`;
      const finalPath = path.join(config.UPLOAD_DIR, storedName);
      fs.renameSync(req.file.path, finalPath);
      const hash = sha256File(finalPath);
      const cleanName = sanitizeDownloadName(req.file.originalname);

      const existingDoc = db
        .prepare('SELECT * FROM documents WHERE application_id = ? AND doc_type = ? LIMIT 1')
        .get(appRow.id, docType);

      if (existingDoc) {
        const oldPath = safeResolveInside(config.UPLOAD_DIR, existingDoc.stored_name);
        db.prepare(`
          UPDATE documents
          SET original_name = ?, stored_name = ?, mime_type = ?, file_size = ?, sha256_hash = ?,
              verification_status = 'pending', verification_note = NULL, uploaded_at = datetime('now')
          WHERE id = ?
        `).run(cleanName, storedName, detected.mime, req.file.size, hash, existingDoc.id);
        safeUnlink(oldPath);
      } else {
        db.prepare(`
          INSERT INTO documents (application_id, doc_type, original_name, stored_name, mime_type, file_size, sha256_hash, verification_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        `).run(appRow.id, docType, cleanName, storedName, detected.mime, req.file.size, hash);
      }

      // Move back to under_review once applicant provides replacement
      db.prepare(`UPDATE applications SET status = 'under_review', updated_at = datetime('now') WHERE id = ?`).run(appRow.id);

      logAudit(db, {
        actorEmail: appRow.email,
        action: 'APPLICANT_REUPLOAD_DOCUMENT',
        entityType: 'application',
        entityId: appRow.reference_id,
        details: { docType, filename: cleanName },
        ipAddress: req.ip,
      });

      return res.json({ success: true, message: 'Document uploaded successfully. Your application is back under review.' });
    } catch (err) {
      cleanupMulterFiles(req);
      console.error('[REUPLOAD_ERROR]', err);
      return res.status(500).json({ error: 'Unable to save document. Please try again.' });
    }
  }
);

// ============================================================
// STUDENT / APPLICANT ACCOUNT APIs (Register, Login, Profile, History)
// ============================================================

const applicantRegisterSchema = z.object({
  full_name: z.string().trim().min(3, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email address is required').max(140).transform((v) => v.toLowerCase()),
  password: z.string().min(8, 'Password must be at least 8 characters long').max(128),
  phone: z.string().trim().transform(normalizeGhanaPhone).refine((v) => phoneRegex.test(v), 'Enter a valid Ghana phone number'),
  electoral_area: z.string().trim().optional().default('').refine((v) => !v || ELECTORAL_AREAS.includes(v), 'Select a valid electoral area'),
  community: z.string().trim().max(100).optional().default(''),
});

app.post('/api/applicant/register', loginLimiter, (req, res) => {
  const parsed = applicantRegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please check your registration details.' });
  }
  const d = parsed.data;
  const existing = db.prepare('SELECT id FROM applicants WHERE email = ?').get(d.email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' });
  }

  const r = db.prepare(`
    INSERT INTO applicants (full_name, email, password_hash, phone, electoral_area, community, is_active, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))
  `).run(d.full_name, d.email, hashPassword(d.password), d.phone, d.electoral_area || null, d.community || null);
  const applicantId = Number(r.lastInsertRowid);

  // Link any existing applications using this exact email if they are not yet owned by another account
  db.prepare('UPDATE applications SET applicant_id = ? WHERE email = ? AND applicant_id IS NULL').run(applicantId, d.email);

  const { rawToken, csrfToken } = createApplicantSession(applicantId, req);
  setApplicantCookie(res, rawToken);

  logAudit(db, {
    actorId: applicantId,
    actorEmail: d.email,
    action: 'APPLICANT_REGISTERED',
    entityType: 'applicant',
    entityId: applicantId,
    ipAddress: req.ip,
  });

  const profile = db.prepare(`
    SELECT id, full_name, email, phone, alt_phone, date_of_birth, gender, national_id,
           electoral_area, community, residential_address, institution, program_of_study, student_id, created_at
    FROM applicants WHERE id = ?
  `).get(applicantId);

  return res.status(201).json({ success: true, applicant: profile, csrfToken });
});

app.post('/api/applicant/login', loginLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const user = db.prepare('SELECT * FROM applicants WHERE email = ?').get(email);
  if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  db.prepare("UPDATE applicants SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
  const { rawToken, csrfToken } = createApplicantSession(user.id, req);
  setApplicantCookie(res, rawToken);

  logAudit(db, {
    actorId: user.id,
    actorEmail: user.email,
    action: 'APPLICANT_LOGIN',
    entityType: 'applicant',
    entityId: user.id,
    ipAddress: req.ip,
  });

  const profile = {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    alt_phone: user.alt_phone,
    date_of_birth: user.date_of_birth,
    gender: user.gender,
    national_id: user.national_id,
    electoral_area: user.electoral_area,
    community: user.community,
    residential_address: user.residential_address,
    institution: user.institution,
    program_of_study: user.program_of_study,
    student_id: user.student_id,
    created_at: user.created_at,
  };
  return res.json({ applicant: profile, csrfToken });
});

app.post('/api/applicant/logout', (req, res) => {
  destroyApplicantSession(req);
  clearApplicantCookie(res);
  res.json({ success: true });
});

app.get('/api/applicant/me', requireApplicant, (req, res) => {
  const a = req.applicant;
  res.json({
    applicant: {
      id: a.applicant_id,
      full_name: a.full_name,
      email: a.email,
      phone: a.phone,
      alt_phone: a.alt_phone,
      date_of_birth: a.date_of_birth,
      gender: a.gender,
      national_id: a.national_id,
      electoral_area: a.electoral_area,
      community: a.community,
      residential_address: a.residential_address,
      institution: a.institution,
      program_of_study: a.program_of_study,
      student_id: a.student_id,
    },
    csrfToken: a.csrf_token,
  });
});

app.patch('/api/applicant/profile', requireApplicant, requireApplicantCsrf, (req, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(3).max(120).optional(),
    phone: z.string().trim().transform(normalizeGhanaPhone).refine((v) => phoneRegex.test(v), 'Enter a valid Ghana phone number').optional(),
    alt_phone: z.string().trim().max(25).optional(),
    date_of_birth: z.string().trim().regex(/^$|^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
    gender: z.enum(['', 'Female', 'Male', 'Prefer not to say']).optional(),
    national_id: z.string().trim().max(40).optional(),
    electoral_area: z.string().trim().refine((v) => !v || ELECTORAL_AREAS.includes(v), 'Invalid electoral area').optional(),
    community: z.string().trim().max(100).optional(),
    residential_address: z.string().trim().max(220).optional(),
    institution: z.string().trim().max(160).optional(),
    program_of_study: z.string().trim().max(140).optional(),
    student_id: z.string().trim().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
  }
  const d = parsed.data;
  const cur = db.prepare('SELECT * FROM applicants WHERE id = ?').get(req.applicant.applicant_id);
  db.prepare(`
    UPDATE applicants
    SET full_name = ?, phone = ?, alt_phone = ?, date_of_birth = ?, gender = ?, national_id = ?,
        electoral_area = ?, community = ?, residential_address = ?, institution = ?, program_of_study = ?,
        student_id = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    d.full_name ?? cur.full_name,
    d.phone ?? cur.phone,
    d.alt_phone !== undefined ? (d.alt_phone || null) : cur.alt_phone,
    d.date_of_birth !== undefined ? (d.date_of_birth || null) : cur.date_of_birth,
    d.gender !== undefined ? (d.gender || null) : cur.gender,
    d.national_id !== undefined ? (d.national_id || null) : cur.national_id,
    d.electoral_area !== undefined ? (d.electoral_area || null) : cur.electoral_area,
    d.community !== undefined ? (d.community || null) : cur.community,
    d.residential_address !== undefined ? (d.residential_address || null) : cur.residential_address,
    d.institution !== undefined ? (d.institution || null) : cur.institution,
    d.program_of_study !== undefined ? (d.program_of_study || null) : cur.program_of_study,
    d.student_id !== undefined ? (d.student_id || null) : cur.student_id,
    req.applicant.applicant_id
  );
  const updated = db.prepare(`
    SELECT id, full_name, email, phone, alt_phone, date_of_birth, gender, national_id,
           electoral_area, community, residential_address, institution, program_of_study, student_id
    FROM applicants WHERE id = ?
  `).get(req.applicant.applicant_id);
  res.json({ success: true, applicant: updated });
});

app.post('/api/applicant/change-password', requireApplicant, requireApplicantCsrf, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }
  const user = db.prepare('SELECT * FROM applicants WHERE id = ?').get(req.applicant.applicant_id);
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.prepare("UPDATE applicants SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hashPassword(newPassword), user.id);
  res.json({ success: true, message: 'Password updated successfully.' });
});

app.get('/api/applicant/applications', requireApplicant, (req, res) => {
  const rows = db.prepare(`
    SELECT * FROM applications
    WHERE applicant_id = ? OR email = ?
    ORDER BY created_at DESC, id DESC
  `).all(req.applicant.applicant_id, req.applicant.email);

  const enriched = rows.map((row) => {
    const docs = db.prepare('SELECT * FROM documents WHERE application_id = ? ORDER BY id ASC').all(row.id);
    const cycle = db.prepare('SELECT * FROM cycles WHERE id = ?').get(row.cycle_id);
    return formatPublicApplication(row, docs, cycle);
  });

  const notifications = db.prepare(`
    SELECT id, subject, template_type, delivery_mode, created_at, text_body
    FROM email_logs
    WHERE recipient_email = ?
    ORDER BY id DESC LIMIT 30
  `).all(req.applicant.email);

  res.json({ applications: enriched, notifications });
});

// ============================================================
// ADMIN AUTH APIs
// ============================================================

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
    logAudit(db, {
      actorEmail: email || 'unknown',
      action: 'ADMIN_LOGIN_FAILED',
      entityType: 'auth',
      ipAddress: req.ip,
    });
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const { rawToken, csrfToken } = createSession(user.id, req);
  setSessionCookie(res, rawToken);
  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);

  logAudit(db, {
    actorId: user.id,
    actorEmail: user.email,
    action: 'ADMIN_LOGIN_SUCCESS',
    entityType: 'auth',
    ipAddress: req.ip,
  });

  return res.json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    csrfToken,
    smtpConfigured: isSmtpConfigured(),
  });
});

app.post('/api/admin/logout', (req, res) => {
  destroySession(req);
  clearSessionCookie(res);
  res.json({ success: true });
});

app.get('/api/admin/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.auth.user_id,
      name: req.auth.name,
      email: req.auth.email,
      role: req.auth.role,
    },
    csrfToken: req.auth.csrf_token,
    smtpConfigured: isSmtpConfigured(),
  });
});

// ============================================================
// ADMIN PROTECTED DASHBOARD APIs
// ============================================================

app.get('/api/admin/overview', requireAuth, (req, res) => {
  const cycleIdParam = req.query.cycleId ? parseInt(req.query.cycleId, 10) : null;
  const activeCycle = cycleIdParam
    ? db.prepare('SELECT * FROM cycles WHERE id = ?').get(cycleIdParam)
    : getActiveCycle();
  const cycleId = activeCycle?.id || 0;

  const statusRows = db
    .prepare('SELECT status, COUNT(*) AS count FROM applications WHERE cycle_id = ? GROUP BY status')
    .all(cycleId);
  const statusMap = {};
  for (const s of APPLICATION_STATUSES) statusMap[s.key] = 0;
  let totalApps = 0;
  for (const r of statusRows) {
    statusMap[r.status] = r.count;
    totalApps += r.count;
  }

  const finance = db
    .prepare(`
      SELECT
        COALESCE(SUM(amount_requested_ghs), 0) AS total_requested,
        COALESCE(SUM(CASE WHEN status = 'approved' THEN COALESCE(awarded_amount_ghs, 0) ELSE 0 END), 0) AS total_awarded,
        COALESCE(AVG(CASE WHEN status = 'approved' THEN awarded_amount_ghs END), 0) AS avg_award,
        COALESCE(AVG(CASE WHEN cgpa_scale = 4.0 THEN cgpa END), 0) AS avg_cgpa_4
      FROM applications
      WHERE cycle_id = ?
    `)
    .get(cycleId);

  const byInstitution = db
    .prepare(`
      SELECT institution_short AS label, COUNT(*) AS count,
             SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved
      FROM applications WHERE cycle_id = ?
      GROUP BY institution_short ORDER BY count DESC LIMIT 12
    `)
    .all(cycleId);

  const byAreaRows = db
    .prepare(`
      SELECT electoral_area, COUNT(*) AS applications,
             SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
             COALESCE(SUM(CASE WHEN status = 'approved' THEN COALESCE(awarded_amount_ghs, 0) ELSE 0 END), 0) AS awarded_ghs
      FROM applications WHERE cycle_id = ?
      GROUP BY electoral_area
    `)
    .all(cycleId);
  const areaMap = new Map(byAreaRows.map((r) => [r.electoral_area, r]));
  const minSlots = activeCycle?.min_slots_per_area || 7;
  const electoralCoverage = ELECTORAL_AREAS.map((area) => {
    const rec = areaMap.get(area) || { applications: 0, approved: 0, awarded_ghs: 0 };
    return {
      electoral_area: area,
      applications: rec.applications,
      approved: rec.approved,
      awarded_ghs: rec.awarded_ghs,
      guaranteed_slots: minSlots,
      remaining_slots: Math.max(minSlots - rec.approved, 0),
    };
  });

  const emailStats = db
    .prepare(`
      SELECT delivery_mode, COUNT(*) AS count
      FROM email_logs
      GROUP BY delivery_mode
    `)
    .all();

  const recentApps = db
    .prepare(`
      SELECT id, reference_id, full_name, institution_short, electoral_area, status, amount_requested_ghs, awarded_amount_ghs, created_at
      FROM applications WHERE cycle_id = ?
      ORDER BY id DESC LIMIT 6
    `)
    .all(cycleId);

  const genderBreakdown = db
    .prepare('SELECT gender, COUNT(*) AS count FROM applications WHERE cycle_id = ? GROUP BY gender')
    .all(cycleId);

  const cycles = db.prepare('SELECT id, name, academic_year, phase_label, status, is_active FROM cycles ORDER BY id DESC').all();

  res.json({
    cycle: activeCycle,
    cycles,
    kpis: {
      totalApplications: totalApps,
      submitted: statusMap.submitted,
      underReview: statusMap.under_review,
      changesRequested: statusMap.changes_requested,
      waitlisted: statusMap.waitlisted,
      approved: statusMap.approved,
      rejected: statusMap.rejected,
      totalRequestedGhs: finance.total_requested,
      totalAwardedGhs: finance.total_awarded,
      avgAwardGhs: finance.avg_award,
      avgCgpa4: finance.avg_cgpa_4,
      budgetRemainingGhs: Math.max((activeCycle?.budget_ghs || 0) - finance.total_awarded, 0),
      areasWithApps: byAreaRows.length,
      totalAreas: ELECTORAL_AREAS.length,
    },
    statusBreakdown: statusMap,
    byInstitution,
    electoralCoverage,
    genderBreakdown,
    emailStats,
    recentApps,
    smtpConfigured: isSmtpConfigured(),
    historicalPhases: HISTORICAL_PHASES,
  });
});

app.get('/api/admin/applications', requireAuth, (req, res) => {
  const { search = '', status = '', institution = '', electoral_area = '', cycleId = '', sort = 'newest' } = req.query;
  const page = Math.max(parseInt(String(req.query.page || '1'), 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(String(req.query.limit || '100'), 10) || 100, 10), 300);
  const offset = (page - 1) * limit;
  const conditions = [];
  const params = [];

  if (cycleId && /^\d+$/.test(String(cycleId))) {
    conditions.push('a.cycle_id = ?');
    params.push(parseInt(String(cycleId), 10));
  }
  if (status && APPLICATION_STATUSES.some((s) => s.key === status)) {
    conditions.push('a.status = ?');
    params.push(status);
  }
  if (institution) {
    conditions.push('a.institution_short = ?');
    params.push(String(institution));
  }
  if (electoral_area) {
    conditions.push('a.electoral_area = ?');
    params.push(String(electoral_area));
  }
  if (search.trim()) {
    const like = `%${search.trim()}%`;
    conditions.push('(a.reference_id LIKE ? OR a.full_name LIKE ? OR a.email LIKE ? OR a.program_of_study LIKE ? OR a.community LIKE ?)');
    params.push(like, like, like, like, like);
  }

  const orderMap = {
    newest: 'a.created_at DESC, a.id DESC',
    oldest: 'a.created_at ASC, a.id ASC',
    score_desc: 'COALESCE(a.total_score, -1) DESC, a.id DESC',
    need_desc: 'a.amount_requested_ghs DESC',
    name_asc: 'a.full_name ASC',
  };
  const orderBy = orderMap[sort] || orderMap.newest;
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const total = db.prepare(`SELECT COUNT(*) AS c FROM applications a ${whereClause}`).get(...params).c;

  const rows = db
    .prepare(`
      SELECT a.id, a.reference_id, a.cycle_id, a.applicant_id, a.full_name, a.gender, a.email, a.phone,
             a.electoral_area, a.community, a.institution, a.institution_short, a.program_of_study,
             a.academic_level, a.cgpa, a.cgpa_scale, a.amount_requested_ghs, a.awarded_amount_ghs,
             a.status, a.total_score, a.created_at, a.updated_at,
             (SELECT COUNT(*) FROM documents d WHERE d.application_id = a.id) AS doc_count,
             (SELECT COUNT(*) FROM documents d WHERE d.application_id = a.id AND d.verification_status = 'verified') AS verified_doc_count
      FROM applications a
      ${whereClause}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `)
    .all(...params, limit, offset);

  res.json({
    applications: rows,
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  });
});

app.get('/api/admin/applications/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid application ID.' });

  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
  if (!appRow) return res.status(404).json({ error: 'Application not found.' });

  const docs = db.prepare('SELECT * FROM documents WHERE application_id = ? ORDER BY id ASC').all(id);
  const emails = db
    .prepare('SELECT id, recipient_email, subject, template_type, delivery_mode, message_id, error_message, sent_by, created_at FROM email_logs WHERE application_id = ? ORDER BY id DESC')
    .all(id);
  const cycle = db.prepare('SELECT * FROM cycles WHERE id = ?').get(appRow.cycle_id);
  const reviewer = appRow.reviewed_by
    ? db.prepare('SELECT name, email FROM users WHERE id = ?').get(appRow.reviewed_by)
    : null;

  res.json({ application: appRow, documents: docs, emails, cycle, reviewer });
});

// Secure authenticated document viewer/download
app.get('/api/admin/documents/:docId', requireAuth, (req, res) => {
  const docId = parseInt(req.params.docId, 10);
  if (!Number.isFinite(docId)) return res.status(400).json({ error: 'Invalid document ID.' });

  const doc = db.prepare(`
    SELECT d.*, a.reference_id
    FROM documents d
    JOIN applications a ON a.id = d.application_id
    WHERE d.id = ?
  `).get(docId);

  if (!doc) return res.status(404).json({ error: 'Document not found.' });

  const filePath = safeResolveInside(config.UPLOAD_DIR, doc.stored_name);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Document file is unavailable on storage.' });
  }

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'DOCUMENT_VIEWED',
    entityType: 'document',
    entityId: `${doc.reference_id}:${doc.doc_type}`,
    ipAddress: req.ip,
  });

  const downloadMode = req.query.download === '1' ? 'attachment' : 'inline';
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `${downloadMode}; filename="${sanitizeDownloadName(doc.original_name)}"`);
  return res.sendFile(filePath);
});

// Verify or flag an individual document
app.patch('/api/admin/documents/:docId', requireAuth, requireCsrf, (req, res) => {
  const docId = parseInt(req.params.docId, 10);
  const schema = z.object({
    verification_status: z.enum(['pending', 'verified', 'needs_reupload']),
    verification_note: z.string().trim().max(400).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isFinite(docId)) {
    return res.status(400).json({ error: 'Invalid document verification input.' });
  }

  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });

  db.prepare(`
    UPDATE documents SET verification_status = ?, verification_note = ? WHERE id = ?
  `).run(parsed.data.verification_status, parsed.data.verification_note || null, docId);

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'DOCUMENT_STATUS_UPDATED',
    entityType: 'document',
    entityId: docId,
    details: { application_id: doc.application_id, doc_type: doc.doc_type, status: parsed.data.verification_status },
    ipAddress: req.ip,
  });

  res.json({ success: true });
});

// Update rubric scores and internal reviewer notes
app.patch('/api/admin/applications/:id/score', requireAuth, requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const schema = z.object({
    score_academic: z.coerce.number().int().min(0).max(30),
    score_need: z.coerce.number().int().min(0).max(35),
    score_community: z.coerce.number().int().min(0).max(20),
    score_equity: z.coerce.number().int().min(0).max(15),
    reviewer_notes: z.string().trim().max(2000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isFinite(id)) {
    return res.status(400).json({ error: 'Scores must respect the rubric weights (30 / 35 / 20 / 15).' });
  }

  const appRow = db.prepare('SELECT id, reference_id FROM applications WHERE id = ?').get(id);
  if (!appRow) return res.status(404).json({ error: 'Application not found.' });

  const d = parsed.data;
  const total = d.score_academic + d.score_need + d.score_community + d.score_equity;

  db.prepare(`
    UPDATE applications
    SET score_academic = ?, score_need = ?, score_community = ?, score_equity = ?,
        total_score = ?, reviewer_notes = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(d.score_academic, d.score_need, d.score_community, d.score_equity, total, d.reviewer_notes, req.auth.user_id, id);

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'APPLICATION_SCORED',
    entityType: 'application',
    entityId: appRow.reference_id,
    details: { total },
    ipAddress: req.ip,
  });

  res.json({ success: true, total_score: total });
});

// Live email preview before committing a decision
app.post('/api/admin/applications/:id/email-preview', requireAuth, requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
  if (!appRow) return res.status(404).json({ error: 'Application not found.' });

  const cycle = db.prepare('SELECT * FROM cycles WHERE id = ?').get(appRow.cycle_id);
  const status = String(req.body?.status || appRow.status);
  const awardedAmount = req.body?.awarded_amount_ghs ? Number(req.body.awarded_amount_ghs) : appRow.awarded_amount_ghs || appRow.amount_requested_ghs;
  const feedback = String(req.body?.applicant_feedback || '').trim();

  const previewApp = { ...appRow, awarded_amount_ghs: awardedAmount };
  const payload = status === 'approved'
    ? buildApprovalEmail(previewApp, cycle, feedback)
    : buildStatusUpdateEmail(previewApp, cycle, status, feedback);

  res.json({ subject: payload.subject, html: payload.html });
});

// Make decision (Approve / Under Review / Request Changes / Waitlist / Reject) + Automated Email
app.post('/api/admin/applications/:id/decision', requireAuth, requireCsrf, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const schema = z.object({
    status: z.enum(['under_review', 'changes_requested', 'waitlisted', 'approved', 'rejected']),
    awarded_amount_ghs: z.coerce.number().finite().min(0).max(25000).optional(),
    applicant_feedback: z.string().trim().max(1500).optional().default(''),
    reviewer_notes: z.string().trim().max(2000).optional(),
    send_email: z.boolean().optional().default(true),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isFinite(id)) {
    return res.status(400).json({ error: 'Invalid decision payload.' });
  }

  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
  if (!appRow) return res.status(404).json({ error: 'Application not found.' });

  const d = parsed.data;
  if (d.status === 'approved' && (!d.awarded_amount_ghs || d.awarded_amount_ghs < 100)) {
    return res.status(400).json({ error: 'Please specify an approved award amount (minimum GH¢100).' });
  }

  const awardedValue = d.status === 'approved' ? d.awarded_amount_ghs : null;
  const approvedAtClause = d.status === 'approved' ? "datetime('now')" : 'approved_at';
  const nextNotes = d.reviewer_notes !== undefined ? d.reviewer_notes : appRow.reviewer_notes;

  db.prepare(`
    UPDATE applications
    SET status = ?, awarded_amount_ghs = ?, applicant_feedback = ?, reviewer_notes = ?,
        reviewed_by = ?, reviewed_at = datetime('now'), approved_at = ${approvedAtClause}, updated_at = datetime('now')
    WHERE id = ?
  `).run(d.status, awardedValue, d.applicant_feedback || null, nextNotes || null, req.auth.user_id, id);

  // When approved, mark verified docs if still pending? Leave explicit unless admin checked them, or only report status cleanly.
  const updatedApp = db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
  const cycle = db.prepare('SELECT * FROM cycles WHERE id = ?').get(updatedApp.cycle_id);

  let emailResult = null;
  if (d.send_email) {
    const emailPayload = d.status === 'approved'
      ? buildApprovalEmail(updatedApp, cycle, d.applicant_feedback)
      : buildStatusUpdateEmail(updatedApp, cycle, d.status, d.applicant_feedback);

    emailResult = await sendEmail(db, {
      applicationId: id,
      toEmail: updatedApp.email,
      toName: updatedApp.full_name,
      subject: emailPayload.subject,
      templateType: emailPayload.templateType,
      html: emailPayload.html,
      text: emailPayload.text,
      sentBy: req.auth.email,
    });
  }

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: `APPLICATION_DECISION_${d.status.toUpperCase()}`,
    entityType: 'application',
    entityId: updatedApp.reference_id,
    details: { awarded_amount_ghs: awardedValue, emailSent: d.send_email, deliveryMode: emailResult?.deliveryMode || null },
    ipAddress: req.ip,
  });

  res.json({
    success: true,
    application: updatedApp,
    emailResult,
  });
});

// Formula-safe CSV export (honors active queue filters)
app.get('/api/admin/export/csv', requireAuth, (req, res) => {
  const { status = '', cycleId = '', electoral_area = '', institution = '', search = '' } = req.query;
  const conditions = [];
  const params = [];
  if (cycleId && /^\d+$/.test(String(cycleId))) {
    conditions.push('cycle_id = ?');
    params.push(parseInt(String(cycleId), 10));
  }
  if (status && APPLICATION_STATUSES.some((s) => s.key === status)) {
    conditions.push('status = ?');
    params.push(status);
  }
  if (electoral_area) {
    conditions.push('electoral_area = ?');
    params.push(String(electoral_area));
  }
  if (institution) {
    conditions.push('institution_short = ?');
    params.push(String(institution));
  }
  if (String(search).trim()) {
    const like = `%${String(search).trim()}%`;
    conditions.push('(reference_id LIKE ? OR full_name LIKE ? OR email LIKE ? OR program_of_study LIKE ? OR community LIKE ?)');
    params.push(like, like, like, like, like);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM applications ${where} ORDER BY id DESC`).all(...params);

  const headers = [
    'Reference ID', 'Full Name', 'Gender', 'Email', 'Phone',
    'Electoral Area', 'Community', 'Institution', 'Program', 'Level',
    'Student ID', 'CGPA', 'Scale', 'Total Fees (GHS)', 'Fees Paid (GHS)',
    'Requested (GHS)', 'Awarded (GHS)', 'Status', 'Total Score',
    'Nominator Name', 'Nominator Role', 'Nominator Phone', 'Submitted At',
  ];

  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([
      r.reference_id, r.full_name, r.gender, r.email, r.phone,
      r.electoral_area, r.community, r.institution, r.program_of_study, r.academic_level,
      r.student_id, r.cgpa, r.cgpa_scale, r.fees_total_ghs, r.fees_paid_ghs,
      r.amount_requested_ghs, r.awarded_amount_ghs ?? '', r.status, r.total_score ?? '',
      r.nominator_name, r.nominator_role, r.nominator_phone, r.created_at,
    ].map(csvCell).join(','));
  }

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'EXPORT_CSV',
    entityType: 'applications',
    details: { rows: rows.length, status: status || 'all' },
    ipAddress: req.ip,
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="walewale-scholarship-applications-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

// Email Outbox logs
app.get('/api/admin/emails', requireAuth, (req, res) => {
  const search = String(req.query.search || '').trim();
  const mode = String(req.query.mode || '').trim();
  const conds = [];
  const params = [];

  if (mode && ['smtp_sent', 'queued_outbox', 'smtp_failed'].includes(mode)) {
    conds.push('e.delivery_mode = ?');
    params.push(mode);
  }
  if (search) {
    const like = `%${search}%`;
    conds.push('(e.recipient_email LIKE ? OR e.recipient_name LIKE ? OR e.subject LIKE ?)');
    params.push(like, like, like);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const logs = db
    .prepare(`
      SELECT e.*, a.reference_id
      FROM email_logs e
      LEFT JOIN applications a ON a.id = e.application_id
      ${where}
      ORDER BY e.id DESC LIMIT 150
    `)
    .all(...params);

  res.json({ emails: logs, smtpConfigured: isSmtpConfigured() });
});

app.post('/api/admin/emails/:id/resend', requireAuth, requireCsrf, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM email_logs WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Email log entry not found.' });

  const result = await sendEmail(db, {
    applicationId: existing.application_id,
    toEmail: existing.recipient_email,
    toName: existing.recipient_name,
    subject: existing.subject,
    templateType: existing.template_type,
    html: existing.html_body,
    text: existing.text_body,
    sentBy: req.auth.email,
  });

  res.json({ success: true, result });
});

// Scholarship cycles management (Super Admin for mutations)
app.get('/api/admin/cycles', requireAuth, (_req, res) => {
  const cycles = db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM applications a WHERE a.cycle_id = c.id) AS app_count,
      (SELECT COUNT(*) FROM applications a WHERE a.cycle_id = c.id AND a.status = 'approved') AS approved_count,
      (SELECT COALESCE(SUM(a.awarded_amount_ghs), 0) FROM applications a WHERE a.cycle_id = c.id AND a.status = 'approved') AS disbursed_ghs
    FROM cycles c ORDER BY c.id DESC
  `).all();
  res.json({ cycles });
});

app.patch('/api/admin/cycles/:id', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const schema = z.object({
    name: z.string().trim().min(3).max(140).optional(),
    academic_year: z.string().trim().min(4).max(20).optional(),
    status: z.enum(['open', 'closed', 'archived']).optional(),
    deadline: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    budget_ghs: z.coerce.number().finite().min(1000).max(50000000).optional(),
    target_slots: z.coerce.number().int().min(10).max(10000).optional(),
    min_slots_per_area: z.coerce.number().int().min(1).max(100).optional(),
    disbursement_venue: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(800).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isFinite(id)) return res.status(400).json({ error: 'Invalid cycle settings.' });

  const existing = db.prepare('SELECT * FROM cycles WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Cycle not found.' });

  const d = parsed.data;
  db.prepare(`
    UPDATE cycles
    SET name = ?, academic_year = ?, status = ?, deadline = ?, budget_ghs = ?,
        target_slots = ?, min_slots_per_area = ?, disbursement_venue = ?, description = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    d.name ?? existing.name,
    d.academic_year ?? existing.academic_year,
    d.status ?? existing.status,
    d.deadline ?? existing.deadline,
    d.budget_ghs ?? existing.budget_ghs,
    d.target_slots ?? existing.target_slots,
    d.min_slots_per_area ?? existing.min_slots_per_area,
    d.disbursement_venue ?? existing.disbursement_venue,
    d.description ?? existing.description,
    id
  );

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'CYCLE_UPDATED',
    entityType: 'cycle',
    entityId: id,
    details: d,
    ipAddress: req.ip,
  });

  res.json({ success: true, cycle: db.prepare('SELECT * FROM cycles WHERE id = ?').get(id) });
});

// Create a new scholarship cycle (optionally make it the active cycle)
app.post('/api/admin/cycles', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(3).max(140),
    academic_year: z.string().trim().min(4).max(20),
    phase_label: z.string().trim().min(2).max(40),
    deadline: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
    budget_ghs: z.coerce.number().finite().min(1000).max(50000000),
    target_slots: z.coerce.number().int().min(10).max(10000),
    min_slots_per_area: z.coerce.number().int().min(1).max(100),
    disbursement_venue: z.string().trim().min(3).max(160).optional().default('Walewale Municipal Social Centre'),
    description: z.string().trim().max(800).optional().default(''),
    set_active: z.boolean().optional().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid cycle fields.' });
  }
  const d = parsed.data;
  let newId;
  db.exec('BEGIN');
  try {
    if (d.set_active) {
      db.prepare("UPDATE cycles SET is_active = 0, status = CASE WHEN status = 'open' THEN 'closed' ELSE status END").run();
    }
    const r = db.prepare(`
      INSERT INTO cycles (name, academic_year, phase_label, status, deadline, budget_ghs, target_slots, min_slots_per_area, disbursement_venue, description, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      d.name,
      d.academic_year,
      d.phase_label,
      d.set_active ? 'open' : 'closed',
      d.deadline,
      d.budget_ghs,
      d.target_slots,
      d.min_slots_per_area,
      d.disbursement_venue,
      d.description,
      d.set_active ? 1 : 0
    );
    newId = Number(r.lastInsertRowid);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'CYCLE_CREATED',
    entityType: 'cycle',
    entityId: newId,
    details: { name: d.name, set_active: d.set_active },
    ipAddress: req.ip,
  });

  res.status(201).json({ success: true, cycle: db.prepare('SELECT * FROM cycles WHERE id = ?').get(newId) });
});

// Activate a specific existing cycle
app.post('/api/admin/cycles/:id/activate', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = Number.isFinite(id) ? db.prepare('SELECT * FROM cycles WHERE id = ?').get(id) : null;
  if (!existing) return res.status(404).json({ error: 'Cycle not found.' });

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE cycles SET is_active = 0').run();
    db.prepare("UPDATE cycles SET is_active = 1, updated_at = datetime('now') WHERE id = ?").run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'CYCLE_ACTIVATED',
    entityType: 'cycle',
    entityId: id,
    details: { name: existing.name },
    ipAddress: req.ip,
  });

  res.json({ success: true, cycle: db.prepare('SELECT * FROM cycles WHERE id = ?').get(id) });
});

// Committee Staff / Reviewer Management (Super Admin only)
app.get('/api/admin/users', requireAuth, requireRole('super_admin'), (_req, res) => {
  const users = db
    .prepare('SELECT id, name, email, role, is_active, last_login_at, created_at FROM users ORDER BY role ASC, id ASC')
    .all();
  res.json({ users });
});

app.post('/api/admin/users', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(140).transform((v) => v.toLowerCase()),
    password: z.string().min(10, 'Password must be at least 10 characters long').max(128),
    role: z.enum(['super_admin', 'reviewer']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user details.' });
  }
  const d = parsed.data;
  const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(d.email);
  if (dup) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const r = db
    .prepare('INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)')
    .run(d.name, d.email, hashPassword(d.password), d.role);
  const userId = Number(r.lastInsertRowid);

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'STAFF_USER_CREATED',
    entityType: 'user',
    entityId: userId,
    details: { email: d.email, role: d.role },
    ipAddress: req.ip,
  });

  res.status(201).json({
    success: true,
    user: db.prepare('SELECT id, name, email, role, is_active, created_at FROM users WHERE id = ?').get(userId),
  });
});

app.patch('/api/admin/users/:id', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid user ID.' });
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const schema = z.object({
    role: z.enum(['super_admin', 'reviewer']).optional(),
    is_active: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid update payload.' });

  const nextActive = parsed.data.is_active !== undefined ? (parsed.data.is_active ? 1 : 0) : target.is_active;
  const nextRole = parsed.data.role || target.role;

  // Prevent locking out oneself
  if (id === req.auth.user_id && (nextActive === 0 || nextRole !== 'super_admin')) {
    return res.status(400).json({ error: 'You cannot deactivate or demote your own Super Admin account.' });
  }

  db.prepare('UPDATE users SET role = ?, is_active = ? WHERE id = ?').run(nextRole, nextActive, id);
  if (nextActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }

  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'STAFF_USER_UPDATED',
    entityType: 'user',
    entityId: id,
    details: { email: target.email, role: nextRole, is_active: nextActive },
    ipAddress: req.ip,
  });

  res.json({
    success: true,
    user: db.prepare('SELECT id, name, email, role, is_active, last_login_at, created_at FROM users WHERE id = ?').get(id),
  });
});

app.get('/api/admin/settings', requireAuth, (_req, res) => {
  res.json({
    portal_announcement: getSetting(db, 'portal_announcement', ''),
    mp_portrait_path: getSetting(db, 'mp_portrait_path', ''),
    smtpConfigured: isSmtpConfigured(),
    smtpHost: config.SMTP.host ? config.SMTP.host : null,
  });
});

app.patch('/api/admin/settings', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const announcement = String(req.body?.portal_announcement ?? '').trim().slice(0, 400);
  setSetting(db, 'portal_announcement', announcement);
  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'SETTINGS_UPDATED',
    entityType: 'settings',
    details: { portal_announcement: announcement },
    ipAddress: req.ip,
  });
  res.json({ success: true });
});

// Upload official MP portrait image (JPEG/PNG magic-byte verified)
app.post(
  '/api/admin/settings/portrait',
  requireAuth,
  requireRole('super_admin'),
  requireCsrf,
  (req, res, next) => portraitUpload.single('portrait')(req, res, (err) => {
    if (err) {
      cleanupMulterFiles(req);
      return res.status(400).json({ error: err.message || 'Portrait upload failed.' });
    }
    return next();
  }),
  (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Please select a PNG or JPEG portrait.' });
      const detected = detectImageOnly(req.file.path);
      if (!detected) {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: 'Only genuine JPEG or PNG images are allowed for the portrait.' });
      }
      const filename = `mp-official-${Date.now()}${detected.ext}`;
      const destPath = path.join(config.PORTRAIT_DIR, filename);
      fs.renameSync(req.file.path, destPath);

      const old = getSetting(db, 'mp_portrait_path', '');
      if (old && old.startsWith('mp-official-')) {
        safeUnlink(safeResolveInside(config.PORTRAIT_DIR, old));
      }
      setSetting(db, 'mp_portrait_path', filename);

      logAudit(db, {
        actorId: req.auth.user_id,
        actorEmail: req.auth.email,
        action: 'MP_PORTRAIT_UPDATED',
        entityType: 'settings',
        details: { filename },
        ipAddress: req.ip,
      });

      res.json({ success: true, portraitUrl: `${config.MEDIA_URL_PREFIX}/${filename}` });
    } catch (err) {
      cleanupMulterFiles(req);
      console.error('[PORTRAIT_ERROR]', err);
      res.status(500).json({ error: 'Failed to save portrait image.' });
    }
  }
);

app.get('/api/admin/audit', requireAuth, requireRole('super_admin'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 150').all();
  res.json({ logs });
});

// Beneficiary Reviews / Testimonials Management (Super Admin)
app.get('/api/admin/testimonials', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM testimonials ORDER BY display_order ASC, id DESC').all().map((t) => ({
    ...t,
    photo_url: resolveTestimonialPhotoUrl(t.photo_filename),
  }));
  res.json({ testimonials: rows });
});

app.post(
  '/api/admin/testimonials',
  requireAuth,
  requireRole('super_admin'),
  requireCsrf,
  (req, res, next) => portraitUpload.single('photo')(req, res, (err) => {
    if (err) {
      cleanupMulterFiles(req);
      return res.status(400).json({ error: err.message || 'Photo upload failed.' });
    }
    return next();
  }),
  (req, res) => {
    try {
      const schema = z.object({
        full_name: z.string().trim().min(2).max(120),
        institution: z.string().trim().min(2).max(160),
        program: z.string().trim().min(2).max(140),
        electoral_area: z.string().trim().min(2).max(100),
        phase_label: z.string().trim().min(2).max(40).optional().default('Phase 2 (2026)'),
        award_label: z.string().trim().max(40).optional().default(''),
        quote: z.string().trim().min(15).max(800),
        is_sample: z.union([z.literal('1'), z.literal('0'), z.literal('true'), z.literal('false'), z.boolean()]).optional().default(false),
        is_published: z.union([z.literal('1'), z.literal('0'), z.literal('true'), z.literal('false'), z.boolean()]).optional().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        cleanupMulterFiles(req);
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid testimonial details.' });
      }
      let photoFilename = null;
      if (req.file) {
        const detected = detectImageOnly(req.file.path);
        if (!detected) {
          cleanupMulterFiles(req);
          return res.status(400).json({ error: 'Only genuine JPEG or PNG photos are allowed.' });
        }
        photoFilename = `beneficiary-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${detected.ext}`;
        fs.renameSync(req.file.path, path.join(config.PORTRAIT_DIR, photoFilename));
      }

      const d = parsed.data;
      const isSample = d.is_sample === true || d.is_sample === '1' || d.is_sample === 'true' ? 1 : 0;
      const isPub = d.is_published === false || d.is_published === '0' || d.is_published === 'false' ? 0 : 1;
      const maxOrd = db.prepare('SELECT COALESCE(MAX(display_order), 0) AS m FROM testimonials').get().m;

      const r = db.prepare(`
        INSERT INTO testimonials (full_name, institution, program, electoral_area, phase_label, award_label, quote, photo_filename, is_sample, is_published, display_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(d.full_name, d.institution, d.program, d.electoral_area, d.phase_label, d.award_label || null, d.quote, photoFilename, isSample, isPub, maxOrd + 1);

      logAudit(db, {
        actorId: req.auth.user_id,
        actorEmail: req.auth.email,
        action: 'TESTIMONIAL_CREATED',
        entityType: 'testimonial',
        entityId: Number(r.lastInsertRowid),
        details: { full_name: d.full_name },
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, id: Number(r.lastInsertRowid) });
    } catch (err) {
      cleanupMulterFiles(req);
      console.error('[TESTIMONIAL_CREATE_ERROR]', err);
      res.status(500).json({ error: 'Could not save beneficiary story.' });
    }
  }
);

app.patch('/api/admin/testimonials/:id', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = Number.isFinite(id) ? db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id) : null;
  if (!existing) return res.status(404).json({ error: 'Beneficiary story not found.' });

  const nextPub = req.body?.is_published !== undefined ? (req.body.is_published ? 1 : 0) : existing.is_published;
  const nextSample = req.body?.is_sample !== undefined ? (req.body.is_sample ? 1 : 0) : existing.is_sample;
  db.prepare("UPDATE testimonials SET is_published = ?, is_sample = ?, updated_at = datetime('now') WHERE id = ?").run(nextPub, nextSample, id);
  res.json({ success: true });
});

app.delete('/api/admin/testimonials/:id', requireAuth, requireRole('super_admin'), requireCsrf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = Number.isFinite(id) ? db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id) : null;
  if (!existing) return res.status(404).json({ error: 'Beneficiary story not found.' });

  if (existing.photo_filename && existing.photo_filename.startsWith('beneficiary-')) {
    safeUnlink(safeResolveInside(config.PORTRAIT_DIR, existing.photo_filename));
  }
  db.prepare('DELETE FROM testimonials WHERE id = ?').run(id);
  logAudit(db, {
    actorId: req.auth.user_id,
    actorEmail: req.auth.email,
    action: 'TESTIMONIAL_DELETED',
    entityType: 'testimonial',
    entityId: id,
    details: { full_name: existing.full_name },
    ipAddress: req.ip,
  });
  res.json({ success: true });
});

app.post('/api/admin/change-password', requireAuth, requireCsrf, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 10) {
    return res.status(400).json({ error: 'New password must be at least 10 characters long.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.auth.user_id);
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
  logAudit(db, {
    actorId: user.id,
    actorEmail: user.email,
    action: 'PASSWORD_CHANGED',
    entityType: 'auth',
    ipAddress: req.ip,
  });
  res.json({ success: true, message: 'Password updated successfully.' });
});

// Runtime-uploaded media (MP portrait / beneficiary photos on serverless /tmp)
app.get('/media/:filename', (req, res) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!/^(mp-official|beneficiary)-[a-zA-Z0-9\-]+\.(jpg|jpeg|png)$/.test(filename)) {
    return res.status(404).end();
  }
  const filePath = safeResolveInside(config.PORTRAIT_DIR, filename);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).end();
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.sendFile(filePath);
});

// Quietly serve favicon requests without triggering errors in serverless logs
app.get(['/favicon.ico', '/favicon.png'], (_req, res) => {
  const fallback = path.join(config.PUBLIC_DIR, 'images', 'dr-kabiru-mp.jpg');
  if (fs.existsSync(fallback)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(fallback);
  }
  return res.status(204).end();
});

// ============================================================
// HTML PAGE ROUTES
// ============================================================

app.get('/', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'index.html')));
app.get('/about-mp', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'about-mp.html')));
app.get('/walewale', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'walewale.html')));
app.get('/impact', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'impact.html')));
app.get('/stories', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'stories.html')));
app.get('/requirements', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'requirements.html')));
app.get('/apply', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'apply.html')));
app.get('/status', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'status.html')));
app.get('/portal', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'portal.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(config.PUBLIC_DIR, 'admin.html')));

// API 404 fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Unknown page fallback
app.use((_req, res) => {
  res.status(404).sendFile(path.join(config.PUBLIC_DIR, 'index.html'));
});

// Central error handler (never leaks stack traces to clients)
app.use((err, _req, res, _next) => {
  console.error('[SERVER_ERROR]', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

if (require.main === module) {
  app.listen(config.PORT, () => {
    console.log(`\n============================================================`);
    console.log(`  Walewale Constituency MP Scholarship Fund Portal`);
    console.log(`  Running at: ${config.APP_BASE_URL}`);
    console.log(`  Mode: ${config.IS_SERVERLESS ? 'SERVERLESS (/tmp)' : 'LOCAL / NODE SERVER'}`);
    console.log(`  Email Mode: ${isSmtpConfigured() ? 'LIVE SMTP (' + config.SMTP.host + ')' : 'Safe Demo Outbox (inspect in /admin)'}`);
    console.log(`  Private Uploads Dir: ${config.UPLOAD_DIR}`);
    console.log(`============================================================\n`);
  });
}

module.exports = app;
