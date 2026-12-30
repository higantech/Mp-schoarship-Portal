const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const { getDb, logAudit, setSetting } = require('./db');
const { hashPassword } = require('./security');
const { buildSubmissionEmail, buildApprovalEmail, buildStatusUpdateEmail } = require('./email');

/**
 * Generates a valid, minimal, self-contained single-page PDF file for demo seeded documents.
 * Passes strict %PDF- magic byte checks and renders cleanly in browser PDF viewers.
 */
function buildSamplePdfBuffer(title, lines) {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const textOps = [
    'BT',
    '/F1 18 Tf',
    '50 760 Td',
    `(${esc(title)}) Tj`,
    '/F1 10 Tf',
    '0 -22 Td',
    '(DEMO VERIFICATION DOCUMENT - WALEWALE CONSTITUENCY MP SCHOLARSHIP PORTAL) Tj',
    '0 -26 Td',
    '/F1 11 Tf',
  ];
  for (const line of lines) {
    textOps.push(`(${esc(line)}) Tj`);
    textOps.push('0 -18 Td');
  }
  textOps.push('ET');
  const stream = textOps.join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 820] /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += o;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function saveDemoDoc(appId, docType, originalName, title, lines, verificationStatus = 'pending') {
  const buf = buildSamplePdfBuffer(title, lines);
  const storedName = `seed-${crypto.randomUUID()}.pdf`;
  const fullPath = path.join(config.UPLOAD_DIR, storedName);
  fs.writeFileSync(fullPath, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return {
    application_id: appId,
    doc_type: docType,
    original_name: originalName,
    stored_name: storedName,
    mime_type: 'application/pdf',
    file_size: buf.length,
    sha256_hash: sha256,
    verification_status: verificationStatus,
  };
}

function seedDatabase({ forceSampleData = false } = {}) {
  const db = getDb();

  // 1. Seed default Admin & Reviewer accounts if no users exist
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount === 0) {
    db.prepare(`
      INSERT INTO users (name, email, password_hash, role, is_active)
      VALUES (?, ?, ?, 'super_admin', 1)
    `).run(config.ADMIN_DEFAULT_NAME, config.ADMIN_DEFAULT_EMAIL, hashPassword(config.ADMIN_DEFAULT_PASSWORD));

    db.prepare(`
      INSERT INTO users (name, email, password_hash, role, is_active)
      VALUES (?, ?, ?, 'reviewer', 1)
    `).run(config.REVIEWER_DEFAULT_NAME, config.REVIEWER_DEFAULT_EMAIL, hashPassword(config.REVIEWER_DEFAULT_PASSWORD));

    logAudit(db, {
      actorEmail: 'system',
      action: 'SEED_USERS',
      entityType: 'users',
      details: { count: 2 },
    });
  }

  // 2. Seed active cycle if none exists
  let activeCycle = db.prepare('SELECT * FROM cycles WHERE is_active = 1 LIMIT 1').get();
  if (!activeCycle) {
    const res = db.prepare(`
      INSERT INTO cycles (name, academic_year, phase_label, status, deadline, budget_ghs, target_slots, min_slots_per_area, disbursement_venue, description, is_active)
      VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, 1)
    `).run(
      'MP Scholarship Fund — Phase 3 Digital Cycle',
      '2026/2027',
      'Phase 3',
      '2027-02-28',
      450000,
      300,
      7,
      'Walewale Municipal Social Centre',
      'First fully digital application cycle enabling students from UG, KNUST, UCC, UDS, and tertiary institutions nationwide to apply online without traveling to Walewale.'
    );
    activeCycle = db.prepare('SELECT * FROM cycles WHERE id = ?').get(res.lastInsertRowid);
    setSetting(db, 'portal_announcement', 'Phase 3 Digital Applications are now OPEN! Students at UG, KNUST, UCC, UDS, and all accredited institutions can apply remotely before February 28, 2027.');
    setSetting(db, 'mp_portrait_path', '');
  }

  // 3. Seed realistic demo applications only when table is empty (or forceSampleData)
  const appCount = db.prepare('SELECT COUNT(*) AS c FROM applications').get().c;
  if (appCount > 0 && !forceSampleData) {
    return { seeded: false, message: 'Database already populated.' };
  }

  const adminUser = db.prepare("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1").get();

  const samples = [
    {
      ref: 'WSF-2026-A7K2M9',
      full_name: 'Amina Seidu Braimah',
      dob: '2003-04-12',
      gender: 'Female',
      email: 'amina.braimah@example.edu.gh',
      phone: '0245112233',
      electoral_area: 'Walewale Central',
      community: 'Walewale Town',
      institution: 'University of Ghana (UG), Legon',
      institution_short: 'UG Legon',
      program: 'BSc Computer Science',
      level: '300',
      student_id: '10948271',
      cgpa: 3.74,
      cgpa_scale: 4.0,
      fees_total: 4250,
      fees_paid: 1200,
      requested: 3050,
      status: 'approved',
      scores: [28, 30, 19, 13],
      awarded: 2800,
      notes: 'Outstanding academic record in STEM; verified fee balance and endorsed by Assembly Member.',
      feedback: 'Your strong academic performance at UG Legon and verified financial need qualified you for an award of GH¢2,800.00.',
      need: 'I am a third-year Computer Science student raised by a single mother who trades in grains at the Walewale market. Last academic year I had to travel 11 hours from Accra to submit documents physically. Securing tuition support will allow me to complete my degree and build civic technology solutions for North East Region.',
      nom_name: 'Hon. Sulemana Issah',
      nom_role: 'Assembly Member (Assemblyman/Woman)',
      nom_phone: '0243001122',
    },
    {
      ref: 'WSF-2026-B4N8P2',
      full_name: 'Abdul-Rahman Alhassan',
      dob: '2002-09-19',
      gender: 'Male',
      email: 'abdul.alhassan@example.edu.gh',
      phone: '0548223344',
      electoral_area: 'Janga',
      community: 'Janga',
      institution: 'Kwame Nkrumah University of Science & Technology (KNUST)',
      institution_short: 'KNUST',
      program: 'BSc Civil Engineering',
      level: '400',
      student_id: '20834129',
      cgpa: 76.4,
      cgpa_scale: 100.0,
      fees_total: 5400,
      fees_paid: 1500,
      requested: 3900,
      status: 'approved',
      scores: [27, 33, 20, 14],
      awarded: 3500,
      notes: 'Final-year engineering student from Janga; First Class CWA (76.4%). Chief attestation verified.',
      feedback: 'Congratulations! You have been awarded GH¢3,500.00 toward your final-year engineering tuition at KNUST.',
      need: 'Both parents are smallholder maize farmers in Janga. As a final-year Civil Engineering student, settling my remaining academic facility user fees is critical to graduating on schedule and returning to help develop rural feeder roads and irrigation infrastructure in West Mamprusi.',
      nom_name: 'Naba Mahamadu Tampuri',
      nom_role: 'Traditional Chief / Sub-Chief / Tindana',
      nom_phone: '0209112244',
    },
    {
      ref: 'WSF-2026-C9R3W5',
      full_name: 'Mariam Fuseini Yakubu',
      dob: '2004-02-08',
      gender: 'Female',
      email: 'mariam.yakubu@example.edu.gh',
      phone: '0247334455',
      electoral_area: 'Wungu',
      community: 'Wungu',
      institution: 'University of Cape Coast (UCC)',
      institution_short: 'UCC',
      program: 'Bachelor of Education (Science)',
      level: '200',
      student_id: 'ED/BSC/24/0182',
      cgpa: 3.58,
      cgpa_scale: 4.0,
      fees_total: 3600,
      fees_paid: 900,
      requested: 2700,
      status: 'approved',
      scores: [26, 31, 18, 14],
      awarded: 2400,
      notes: 'UCC distance makes physical submission costly; strong GPA and verified nomination.',
      feedback: 'Award approved for GH¢2,400.00. We commend your commitment to becoming a Science educator for the North East Region.',
      need: 'Traveling from Cape Coast to Walewale costs over GH¢600 round-trip—money my family desperately needs for school fees. This online scholarship portal saved that expense. I aspire to teach Biology and Chemistry at Walewale Senior High School upon graduation.',
      nom_name: 'Mallam Ibrahim Salifu',
      nom_role: 'Religious / Faith Leader (Imam / Pastor)',
      nom_phone: '0248332211',
    },
    {
      ref: 'WSF-2026-D2T6V8',
      full_name: 'Ibrahim Musah Tia',
      dob: '2001-11-27',
      gender: 'Male',
      email: 'ibrahim.tia@example.edu.gh',
      phone: '0552445566',
      electoral_area: 'Nasia',
      community: 'Nasia',
      institution: 'University for Development Studies (UDS)',
      institution_short: 'UDS',
      program: 'MBChB Medicine & Surgery',
      level: '300',
      student_id: 'UDS/MD/23/0094',
      cgpa: 3.82,
      cgpa_scale: 4.0,
      fees_total: 6800,
      fees_paid: 2000,
      requested: 4800,
      status: 'under_review',
      scores: [29, 34, 19, 14],
      awarded: null,
      notes: 'High-priority medical training applicant; fee invoice confirmed. Pending final committee sign-off.',
      feedback: '',
      need: 'Clinical training fees in Medicine are steep for my family in Nasia. I have worked hard to maintain a 3.82 CGPA and plan to serve in the Walewale Municipal Hospital after housemanship.',
      nom_name: 'Hon. Abubakar Karim',
      nom_role: 'Assembly Member (Assemblyman/Woman)',
      nom_phone: '0246778899',
    },
    {
      ref: 'WSF-2026-E5X9Y3',
      full_name: 'Fatima Adams Issahaku',
      dob: '2005-06-15',
      gender: 'Female',
      email: 'fatima.issahaku@example.edu.gh',
      phone: '0204556677',
      electoral_area: 'Gbimsi',
      community: 'Gbimsi',
      institution: 'University of Health and Allied Sciences (UHAS)',
      institution_short: 'UHAS',
      program: 'BSc Midwifery',
      level: '100',
      student_id: 'UHAS/MID/26/0411',
      cgpa: 3.45,
      cgpa_scale: 4.0,
      fees_total: 4100,
      fees_paid: 800,
      requested: 3300,
      status: 'submitted',
      scores: [null, null, null, null],
      awarded: null,
      notes: '',
      feedback: '',
      need: 'I just gained admission into BSc Midwifery at UHAS in Ho. My family sells groundnuts and shea butter in Gbimsi and raised GH¢800 as initial deposit, leaving GH¢3,300 outstanding.',
      nom_name: 'Hajia Rahama Mohammed',
      nom_role: 'Community Youth / Women Leader',
      nom_phone: '0541998877',
    },
    {
      ref: 'WSF-2026-F8Z4C6',
      full_name: 'Yusif Haruna Mumuni',
      dob: '2003-01-30',
      gender: 'Male',
      email: 'yusif.mumuni@example.edu.gh',
      phone: '0249667788',
      electoral_area: 'Kparigu',
      community: 'Kparigu',
      institution: 'University of Education, Winneba (UEW)',
      institution_short: 'UEW',
      program: 'BA Social Studies Education',
      level: '300',
      student_id: '202344198',
      cgpa: 3.12,
      cgpa_scale: 4.0,
      fees_total: 3100,
      fees_paid: 1000,
      requested: 2100,
      status: 'changes_requested',
      scores: [22, 26, 15, 13],
      awarded: null,
      notes: 'Fee payment receipt scan is blurred; asked applicant to re-upload clear PDF statement.',
      feedback: 'Your nomination and admission letters are verified. Please re-upload a clearer copy of your current semester fee statement showing the outstanding balance.',
      need: 'I support my two younger siblings while studying education at Winneba. Assistance with my balance will help me avoid deferring my third-year second semester.',
      nom_name: 'Mr. Alhassan Dawuni',
      nom_role: 'Headteacher / Senior Educator',
      nom_phone: '0242113399',
    },
    {
      ref: 'WSF-2026-G3H7J9',
      full_name: 'Zainab Sulemana Napari',
      dob: '2003-08-22',
      gender: 'Female',
      email: 'zainab.napari@example.edu.gh',
      phone: '0507778899',
      electoral_area: 'Wulugu',
      community: 'Wulugu',
      institution: 'University of Professional Studies, Accra (UPSA)',
      institution_short: 'UPSA',
      program: 'BSc Accounting & Finance',
      level: '200',
      student_id: '10309124',
      cgpa: 3.51,
      cgpa_scale: 4.0,
      fees_total: 3850,
      fees_paid: 1350,
      requested: 2500,
      status: 'under_review',
      scores: [26, 28, 17, 13],
      awarded: null,
      notes: 'Nomination letter verified via phone call with Wulugu Assembly Member.',
      feedback: '',
      need: 'Accounting fees at UPSA plus hostel obligations have stretched my family budget since my father passed away two years ago. I maintain strong academic standing and volunteer tutoring JHS students during vacation.',
      nom_name: 'Hon. Mohammed Zakari',
      nom_role: 'Assembly Member (Assemblyman/Woman)',
      nom_phone: '0244887766',
    },
    {
      ref: 'WSF-2026-H6L2N4',
      full_name: 'Hamza Issifu Dawuda',
      dob: '2002-05-03',
      gender: 'Male',
      email: 'hamza.dawuda@example.edu.gh',
      phone: '0243889900',
      electoral_area: 'Kpasenkpe',
      community: 'Kpasenkpe',
      institution: 'C.K. Tedam University of Technology & Applied Sciences (CKT-UTAS)',
      institution_short: 'CKT-UTAS',
      program: 'BSc Agricultural Economics',
      level: '400',
      student_id: 'UTAS/AE/22/0312',
      cgpa: 3.63,
      cgpa_scale: 4.0,
      fees_total: 2900,
      fees_paid: 900,
      requested: 2000,
      status: 'approved',
      scores: [27, 29, 19, 15],
      awarded: 2000,
      notes: 'Under-represented rural electoral area priority slot. All documents verified.',
      feedback: 'Approved under the Kpasenkpe Electoral Area guaranteed equity allocation (GH¢2,000.00).',
      need: 'Coming from Kpasenkpe, farming is our livelihood. Studying Agricultural Economics equips me to help farmers in our municipality improve post-harvest storage and market access.',
      nom_name: 'Naba Yakubu Seidu',
      nom_role: 'Traditional Chief / Sub-Chief / Tindana',
      nom_phone: '0208776655',
    },
    {
      ref: 'WSF-2026-J9P5Q7',
      full_name: 'Safia Mahamadu Salifu',
      dob: '2004-10-14',
      gender: 'Female',
      email: 'safia.salifu@example.edu.gh',
      phone: '0591990011',
      electoral_area: 'Duu',
      community: 'Duu',
      institution: 'Tamale Technical University (TaTU)',
      institution_short: 'TaTU',
      program: 'HND Renewable Energy Engineering',
      level: '200',
      student_id: 'TaTU/RE/24/0155',
      cgpa: 3.88,
      cgpa_scale: 4.0,
      fees_total: 2450,
      fees_paid: 650,
      requested: 1800,
      status: 'waitlisted',
      scores: [29, 27, 17, 14],
      awarded: null,
      notes: 'Excellent GPA; currently on priority waitlist pending Phase 3 supplemental pool.',
      feedback: 'Your strong academic standing placed you on our priority waitlist. We will notify you immediately if additional slots open.',
      need: 'I want to bring affordable solar installation and maintenance skills back to rural communities around Duu and Tinguri.',
      nom_name: 'Mr. Seidu Mumuni',
      nom_role: 'Prominent Community Opinion Leader',
      nom_phone: '0245443322',
    },
    {
      ref: 'WSF-2026-K2R8S1',
      full_name: 'Nasiru Abubakar Adam',
      dob: '2003-03-11',
      gender: 'Male',
      email: 'nasiru.adam@example.edu.gh',
      phone: '0241224466',
      electoral_area: 'Tinguri',
      community: 'Tinguri',
      institution: 'Bolgatanga Technical University (BTU)',
      institution_short: 'BTU',
      program: 'BTech Hospitality & Tourism Management',
      level: '100',
      student_id: 'BTU/HT/26/0089',
      cgpa: 3.05,
      cgpa_scale: 4.0,
      fees_total: 2300,
      fees_paid: 500,
      requested: 1800,
      status: 'submitted',
      scores: [null, null, null, null],
      awarded: null,
      notes: '',
      feedback: '',
      need: 'First in my household to enroll in tertiary education. Seeking bursary assistance to settle remaining tuition and practical fees for my first year.',
      nom_name: 'Hon. Issahaku Fuseini',
      nom_role: 'Assembly Member (Assemblyman/Woman)',
      nom_phone: '0543554433',
    },
    {
      ref: 'WSF-2026-L5V3W9',
      full_name: 'Hawa Abdulai Karim',
      dob: '2002-12-09',
      gender: 'Female',
      email: 'hawa.karim@example.edu.gh',
      phone: '0556335577',
      electoral_area: 'Naabo Fong',
      community: 'Naabo Fong',
      institution: 'Nursing Training College (NTC)',
      institution_short: 'NTC',
      program: 'Registered General Nursing (RGN)',
      level: '300',
      student_id: 'NTC/RGN/23/204',
      cgpa: 3.41,
      cgpa_scale: 4.0,
      fees_total: 3200,
      fees_paid: 1100,
      requested: 2100,
      status: 'under_review',
      scores: [25, 30, 18, 13],
      awarded: null,
      notes: 'Clinical fees statement looks valid; awaiting final reviewer sign-off.',
      feedback: '',
      need: 'Completing my final nursing exams requires settling clinical attachment and tuition fees. I am eager to serve rural clinics in West Mamprusi.',
      nom_name: 'Hajia Memuna Alhassan',
      nom_role: 'Community Youth / Women Leader',
      nom_phone: '0247665544',
    },
    {
      ref: 'WSF-2026-M8Y1Z4',
      full_name: 'Bashiru Mumuni Seidu',
      dob: '2001-07-17',
      gender: 'Male',
      email: 'bashiru.seidu@example.edu.gh',
      phone: '0208446688',
      electoral_area: 'Soo',
      community: 'Soo',
      institution: 'Kwame Nkrumah University of Science & Technology (KNUST)',
      institution_short: 'KNUST',
      program: 'BSc Pharmacy',
      level: '400',
      student_id: '20791843',
      cgpa: 72.8,
      cgpa_scale: 100.0,
      fees_total: 5900,
      fees_paid: 1800,
      requested: 4100,
      status: 'submitted',
      scores: [null, null, null, null],
      awarded: null,
      notes: '',
      feedback: '',
      need: 'Pharmacy tuition is significantly higher than standard programs. I rely on partial seasonal work and family farm income in Soo to get by.',
      nom_name: 'Elder Yakubu Adams',
      nom_role: 'Unit Committee Member',
      nom_phone: '0549776655',
    },
  ];

  const insertApp = db.prepare(`
    INSERT INTO applications (
      reference_id, cycle_id, full_name, date_of_birth, gender, email, phone,
      electoral_area, community, institution, institution_short, program_of_study,
      academic_level, student_id, cgpa, cgpa_scale, fees_total_ghs, fees_paid_ghs,
      amount_requested_ghs, is_continuing, statement_of_need,
      nominator_name, nominator_role, nominator_phone, nominator_community,
      status, score_academic, score_need, score_community, score_equity, total_score,
      awarded_amount_ghs, reviewer_notes, applicant_feedback, reviewed_by, reviewed_at, approved_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDoc = db.prepare(`
    INSERT INTO documents (application_id, doc_type, original_name, stored_name, mime_type, file_size, sha256_hash, verification_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  samples.forEach((s, idx) => {
    const [sa, sn, sc, se] = s.scores;
    const totalScore = sa !== null ? sa + sn + sc + se : null;
    const daysAgo = (samples.length - idx) * 2;
    const createdAt = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const reviewedAt = s.status !== 'submitted' ? new Date(Date.now() - Math.max(daysAgo - 1, 1) * 86400000).toISOString().slice(0, 19).replace('T', ' ') : null;
    const approvedAt = s.status === 'approved' ? reviewedAt : null;

    const r = insertApp.run(
      s.ref,
      activeCycle.id,
      s.full_name,
      s.dob,
      s.gender,
      s.email,
      s.phone,
      s.electoral_area,
      s.community,
      s.institution,
      s.institution_short,
      s.program,
      s.level,
      s.student_id,
      s.cgpa,
      s.cgpa_scale,
      s.fees_total,
      s.fees_paid,
      s.requested,
      s.need,
      s.nom_name,
      s.nom_role,
      s.nom_phone,
      s.community,
      s.status,
      sa,
      sn,
      sc,
      se,
      totalScore,
      s.awarded,
      s.notes,
      s.feedback,
      s.status !== 'submitted' ? adminUser?.id || null : null,
      reviewedAt,
      approvedAt,
      createdAt
    );

    const appId = Number(r.lastInsertRowid);
    const docStatus = s.status === 'approved' ? 'verified' : s.status === 'changes_requested' ? 'needs_reupload' : 'pending';

    const docs = [
      saveDemoDoc(
        appId,
        'admission_letter',
        `${s.institution_short}_Admission_${s.student_id.replace(/\W+/g, '_')}.pdf`,
        'OFFICIAL ADMISSION & ENROLLMENT LETTER',
        [
          `Student Name: ${s.full_name}`,
          `Student ID: ${s.student_id}`,
          `Institution: ${s.institution}`,
          `Program: ${s.program}`,
          `Current Academic Level: ${s.level}`,
          `Status: Confirmed Enrolled Student`,
          `Reference ID: ${s.ref}`,
        ],
        s.status === 'approved' ? 'verified' : 'pending'
      ),
      saveDemoDoc(
        appId,
        'fee_evidence',
        `Fee_Statement_${s.ref}.pdf`,
        'FEE BILL & PAYMENT RECEIPT EVIDENCE',
        [
          `Student Name: ${s.full_name}`,
          `Institution: ${s.institution}`,
          `Total Academic Year Fees: GHS ${s.fees_total.toFixed(2)}`,
          `Amount Paid to Date: GHS ${s.fees_paid.toFixed(2)}`,
          `Outstanding Balance: GHS ${(s.fees_total - s.fees_paid).toFixed(2)}`,
          `Scholarship Amount Requested: GHS ${s.requested.toFixed(2)}`,
        ],
        docStatus
      ),
      saveDemoDoc(
        appId,
        'nomination_letter',
        `Community_Nomination_${s.electoral_area.replace(/\W+/g, '_')}.pdf`,
        'COMMUNITY ORIGIN ATTESTATION & NOMINATION LETTER',
        [
          `I, ${s.nom_name} (${s.nom_role}), hereby confirm that`,
          `${s.full_name} is a native and recognized resident of`,
          `${s.community} within the ${s.electoral_area} Electoral Area,`,
          `Walewale Constituency (West Mamprusi Municipality).`,
          `Nominator Phone: ${s.nom_phone}`,
          `Purpose: MP Scholarship Fund Verification`,
        ],
        s.status === 'approved' ? 'verified' : 'pending'
      ),
    ];

    for (const d of docs) {
      insertDoc.run(
        d.application_id,
        d.doc_type,
        d.original_name,
        d.stored_name,
        d.mime_type,
        d.file_size,
        d.sha256_hash,
        d.verification_status
      );
    }

    // Seed confirmation & decision email logs so Outbox is immediately rich
    const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
    const subEmail = buildSubmissionEmail(appRow, activeCycle);
    db.prepare(`
      INSERT INTO email_logs (application_id, recipient_email, recipient_name, subject, template_type, html_body, text_body, delivery_mode, message_id, sent_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'queued_outbox', ?, 'system', ?)
    `).run(appId, appRow.email, appRow.full_name, subEmail.subject, subEmail.templateType, subEmail.html, subEmail.text, `seed-sub-${appId}`, createdAt);

    if (s.status === 'approved') {
      const appEmail = buildApprovalEmail(appRow, activeCycle, s.feedback);
      db.prepare(`
        INSERT INTO email_logs (application_id, recipient_email, recipient_name, subject, template_type, html_body, text_body, delivery_mode, message_id, sent_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'queued_outbox', ?, ?, ?)
      `).run(appId, appRow.email, appRow.full_name, appEmail.subject, appEmail.templateType, appEmail.html, appEmail.text, `seed-apr-${appId}`, config.ADMIN_DEFAULT_EMAIL, approvedAt);
    } else if (s.status === 'changes_requested' || s.status === 'waitlisted') {
      const stEmail = buildStatusUpdateEmail(appRow, activeCycle, s.status, s.feedback);
      db.prepare(`
        INSERT INTO email_logs (application_id, recipient_email, recipient_name, subject, template_type, html_body, text_body, delivery_mode, message_id, sent_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'queued_outbox', ?, ?, ?)
      `).run(appId, appRow.email, appRow.full_name, stEmail.subject, stEmail.templateType, stEmail.html, stEmail.text, `seed-upd-${appId}`, config.ADMIN_DEFAULT_EMAIL, reviewedAt);
    }
  });

  logAudit(db, {
    actorEmail: 'system',
    action: 'SEED_DEMO_APPLICATIONS',
    entityType: 'applications',
    details: { count: samples.length, cycleId: activeCycle.id },
  });

  seedTestimonials(db);
  return { seeded: true, count: samples.length };
}

function seedTestimonials(db) {
  const existingCount = db.prepare('SELECT COUNT(*) AS c FROM testimonials').get().c;
  if (existingCount > 0) return;

  const items = [
    {
      full_name: 'Amina Seidu Braimah',
      institution: 'University of Ghana (UG), Legon',
      program: 'BSc Computer Science · Level 300',
      electoral_area: 'Walewale Central',
      phase_label: 'Phase 2 (2026)',
      award_label: 'GH¢2,800 Award',
      quote: 'Traveling 11 hours from Accra just to drop off paper documents used to cost what I needed for handouts. Being able to apply online and receive my approval by email gave my family real peace of mind.',
      photo_filename: 'static:amina-seidu.jpg',
      order: 1,
    },
    {
      full_name: 'Abdul-Rahman Alhassan',
      institution: 'KNUST, Kumasi',
      program: 'BSc Civil Engineering · Level 400',
      electoral_area: 'Janga',
      phase_label: 'Phase 2 (2026)',
      award_label: 'GH¢3,500 Award',
      quote: 'As a final-year engineering student from Janga, this scholarship cleared my remaining facility user fees so I could register for exams on time and stay focused on graduating for our community.',
      photo_filename: 'static:abdul-rahman-alhassan.jpg',
      order: 2,
    },
    {
      full_name: 'Mariam Fuseini Yakubu',
      institution: 'University of Cape Coast (UCC)',
      program: 'BEd Science · Level 200',
      electoral_area: 'Wungu',
      phase_label: 'Phase 1 (2025)',
      award_label: 'GH¢2,400 Award',
      quote: 'Cape Coast is over 700 km from Walewale. Saving that transport fare meant everything to my parents. My dream is to return and teach Biology and Chemistry right here in West Mamprusi.',
      photo_filename: 'static:mariam-fuseini.jpg',
      order: 3,
    },
    {
      full_name: 'Hawa Abdulai Karim',
      institution: 'Nursing & Midwifery Training College',
      program: 'Registered General Nursing · Level 300',
      electoral_area: 'Naabo Fong',
      phase_label: 'Phase 2 (2026)',
      award_label: 'GH¢2,100 Award',
      quote: 'I was relieved to see Nursing and Teacher Training students included alongside university scholars. The support helped settle my clinical fees so I can qualify and serve our local health centers.',
      photo_filename: 'static:hawa-abdulai.jpg',
      order: 4,
    },
    {
      full_name: 'Hamza Issifu Dawuda',
      institution: 'CKT-UTAS, Navrongo',
      program: 'BSc Agricultural Economics · Level 400',
      electoral_area: 'Kpasenkpe',
      phase_label: 'Phase 2 (2026)',
      award_label: 'GH¢2,000 Award',
      quote: 'The guaranteed slots for every electoral area show real fairness. Students from smaller rural communities like Kpasenkpe are finally seen, supported, and given an equal chance to succeed.',
      photo_filename: 'static:hamza-issifu.jpg',
      order: 5,
    },
  ];

  const stmt = db.prepare(`
    INSERT INTO testimonials (full_name, institution, program, electoral_area, phase_label, award_label, quote, photo_filename, is_sample, is_published, display_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
  `);
  for (const it of items) {
    stmt.run(it.full_name, it.institution, it.program, it.electoral_area, it.phase_label, it.award_label, it.quote, it.photo_filename || null, it.order);
  }
}

if (require.main === module) {
  const result = seedDatabase();
  console.log('[SEED]', result);
}

module.exports = { seedDatabase, seedTestimonials };
