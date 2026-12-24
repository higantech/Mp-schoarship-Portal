const nodemailer = require('nodemailer');
const config = require('./config');
const { escapeHtml } = require('./security');

let cachedTransporter = null;

function isSmtpConfigured() {
  return Boolean(config.SMTP.host && config.SMTP.user && config.SMTP.pass);
}

function getTransporter() {
  if (!isSmtpConfigured()) return null;
  if (cachedTransporter) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host: config.SMTP.host,
    port: config.SMTP.port,
    secure: config.SMTP.secure,
    auth: {
      user: config.SMTP.user,
      pass: config.SMTP.pass,
    },
  });
  return cachedTransporter;
}

function formatCurrency(val) {
  const n = Number(val || 0);
  return `GH¢${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function baseEmailLayout({ eyebrow, title, bodyHtml, ctaLabel, ctaUrl, accentColor = '#0B3D2E' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#F4F1EA;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18201D;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F4F1EA;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E2DDD2;">
          <tr>
            <td style="background:${accentColor};padding:26px 32px;border-bottom:4px solid #C4922A;">
              <p style="margin:0 0 6px;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#E8C97A;font-weight:700;">${escapeHtml(eyebrow)}</p>
              <h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;color:#FFFFFF;font-weight:700;">${escapeHtml(title)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 32px;font-size:15px;line-height:1.65;color:#27312D;">
              ${bodyHtml}
              ${
                ctaLabel && ctaUrl
                  ? `<div style="margin:26px 0 8px;">
                      <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#0B3D2E;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;border:1px solid #0B3D2E;">${escapeHtml(ctaLabel)}</a>
                    </div>`
                  : ''
              }
            </td>
          </tr>
          <tr>
            <td style="background:#FAF8F4;padding:20px 32px;border-top:1px solid #E7E2D8;font-size:12px;line-height:1.55;color:#5D6864;">
              <strong style="color:#0B3D2E;">Walewale Constituency MP Scholarship Fund</strong><br />
              Office of Hon. Dr. Abdul Kabiru Tiah Mahama · West Mamprusi Municipal, North East Region, Ghana<br />
              This is an official automated message. Please keep your Reference ID confidential.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildSubmissionEmail(app, cycle) {
  const trackUrl = `${config.APP_BASE_URL}/status?ref=${encodeURIComponent(app.reference_id)}&email=${encodeURIComponent(app.email)}`;
  const bodyHtml = `
    <p style="margin:0 0 16px;">Dear <strong>${escapeHtml(app.full_name)}</strong>,</p>
    <p style="margin:0 0 16px;">Thank you for submitting your application online to the <strong>${escapeHtml(cycle?.name || 'Walewale Constituency MP Scholarship Fund')}</strong>. You do <strong>not</strong> need to travel to Walewale to submit physical copies—your application and supporting documents have been received securely.</p>
    <div style="background:#EEF4F0;border:1px solid #C8DDD0;border-left:4px solid #0B3D2E;border-radius:8px;padding:16px 18px;margin:20px 0;">
      <div style="font-size:12px;color:#476056;text-transform:uppercase;letter-spacing:1px;font-weight:700;">Application Reference Number</div>
      <div style="font-family:'Courier New',monospace;font-size:22px;font-weight:700;color:#0B3D2E;margin-top:4px;">${escapeHtml(app.reference_id)}</div>
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;border-collapse:collapse;margin:18px 0;">
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;width:42%;">Institution</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${escapeHtml(app.institution)}</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;">Program &amp; Level</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${escapeHtml(app.program_of_study)} (Level ${escapeHtml(app.academic_level)})</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;">Electoral Area</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${escapeHtml(app.electoral_area)} · ${escapeHtml(app.community)}</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;">Amount Requested</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${formatCurrency(app.amount_requested_ghs)}</td></tr>
      <tr><td style="padding:8px 0;color:#626E69;">Community Nominator</td><td style="padding:8px 0;font-weight:600;">${escapeHtml(app.nominator_name)} (${escapeHtml(app.nominator_role)})</td></tr>
    </table>
    <p style="margin:14px 0 0;">Our Education Committee will verify your admission letter, fee evidence, and community nomination letter, and notify you by email as soon as a decision is made.</p>
  `;
  return {
    subject: `Application Received — ${app.reference_id} | Walewale MP Scholarship Fund`,
    templateType: 'submission_confirmation',
    html: baseEmailLayout({
      eyebrow: 'Official Confirmation',
      title: 'Your Scholarship Application Has Been Received',
      bodyHtml,
      ctaLabel: 'Track Your Application Status',
      ctaUrl: trackUrl,
    }),
    text: `Dear ${app.full_name},\n\nYour application to the ${cycle?.name || 'Walewale Constituency MP Scholarship Fund'} has been received securely.\nReference ID: ${app.reference_id}\nInstitution: ${app.institution}\nElectoral Area: ${app.electoral_area}\nAmount Requested: ${formatCurrency(app.amount_requested_ghs)}\n\nTrack status online: ${trackUrl}\n\nOffice of Hon. Dr. Abdul Kabiru Tiah Mahama`,
  };
}

function buildApprovalEmail(app, cycle, feedback) {
  const trackUrl = `${config.APP_BASE_URL}/status?ref=${encodeURIComponent(app.reference_id)}&email=${encodeURIComponent(app.email)}`;
  const awardFormatted = formatCurrency(app.awarded_amount_ghs || app.amount_requested_ghs);
  const bodyHtml = `
    <p style="margin:0 0 16px;">Dear <strong>${escapeHtml(app.full_name)}</strong>,</p>
    <p style="margin:0 0 16px;">Congratulations! On behalf of <strong>Hon. Dr. Abdul Kabiru Tiah Mahama</strong>, Member of Parliament for the Walewale Constituency, and the Scholarship Education Committee, we are pleased to inform you that your application for the <strong>${escapeHtml(cycle?.name || 'MP Scholarship Fund')}</strong> has been <strong style="color:#047857;">APPROVED</strong>.</p>
    <div style="background:linear-gradient(135deg,#0B3D2E,#145842);border-radius:10px;padding:22px 24px;margin:22px 0;color:#FFFFFF;border:2px solid #C4922A;">
      <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#F0D68A;font-weight:700;">Official Scholarship Award</div>
      <div style="font-family:Georgia,serif;font-size:30px;font-weight:700;margin:6px 0;">${escapeHtml(awardFormatted)}</div>
      <div style="font-size:13px;color:#DCECE5;">Reference ID: <strong style="font-family:'Courier New',monospace;">${escapeHtml(app.reference_id)}</strong> · ${escapeHtml(app.institution_short)}</div>
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;border-collapse:collapse;margin:16px 0;">
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;width:42%;">Beneficiary</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${escapeHtml(app.full_name)} (${escapeHtml(app.student_id)})</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;">Electoral Area</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${escapeHtml(app.electoral_area)} · ${escapeHtml(app.community)}</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;color:#626E69;">Program</td><td style="padding:8px 0;border-bottom:1px solid #ECE8DF;font-weight:600;">${escapeHtml(app.program_of_study)}</td></tr>
      <tr><td style="padding:8px 0;color:#626E69;">Disbursement Channel</td><td style="padding:8px 0;font-weight:600;">${escapeHtml(cycle?.disbursement_venue || 'Walewale Municipal Social Centre')} / Institutional Fee Account</td></tr>
    </table>
    ${
      feedback
        ? `<div style="background:#FAF8F4;border-left:3px solid #C4922A;padding:12px 16px;margin:18px 0;font-size:14px;"><strong>Note from the Committee:</strong><br/>${escapeHtml(feedback)}</div>`
        : ''
    }
    <p style="margin:14px 0 0;">Please click below to view and print your <strong>Official Scholarship Award Letter</strong> with your verification code. Bring or present a digital copy when confirming disbursement details with your institution or the Constituency Secretariat.</p>
  `;
  return {
    subject: `🎉 Scholarship Approved (${awardFormatted}) — ${app.reference_id} | Walewale MP Scholarship Fund`,
    templateType: 'scholarship_approved',
    html: baseEmailLayout({
      eyebrow: 'Official Award Notification',
      title: 'Congratulations — Scholarship Approved!',
      bodyHtml,
      ctaLabel: 'View & Print Official Award Letter',
      ctaUrl: trackUrl,
      accentColor: '#074230',
    }),
    text: `CONGRATULATIONS ${app.full_name}!\n\nYour application (${app.reference_id}) to the ${cycle?.name || 'Walewale Constituency MP Scholarship Fund'} has been APPROVED.\n\nAward Amount: ${awardFormatted}\nInstitution: ${app.institution}\nElectoral Area: ${app.electoral_area}\n${feedback ? `Committee Note: ${feedback}\n` : ''}\nView & print your official Award Letter: ${trackUrl}\n\nOffice of Hon. Dr. Abdul Kabiru Tiah Mahama`,
  };
}

function buildStatusUpdateEmail(app, cycle, status, feedback) {
  if (status === 'approved') return buildApprovalEmail(app, cycle, feedback);

  const trackUrl = `${config.APP_BASE_URL}/status?ref=${encodeURIComponent(app.reference_id)}&email=${encodeURIComponent(app.email)}`;
  const copyMap = {
    under_review: {
      eyebrow: 'Status Update',
      title: 'Your Application Is Under Review',
      subject: `Application Under Review — ${app.reference_id}`,
      accent: '#92400E',
      intro: 'Your submitted documents and academic details are now actively being verified by the Walewale Constituency Education Committee.',
    },
    changes_requested: {
      eyebrow: 'Action Required',
      title: 'Please Re-upload or Clarify Your Documents',
      subject: `Action Needed: Document Clarification — ${app.reference_id}`,
      accent: '#9A3412',
      intro: 'Our review team needs an updated or clearer document before finalizing your assessment. Please log into the status tracker to upload the requested item without needing to travel to Walewale.',
    },
    waitlisted: {
      eyebrow: 'Review Update',
      title: 'Your Application Has Been Waitlisted',
      subject: `Application Waitlisted — ${app.reference_id}`,
      accent: '#5B21B6',
      intro: 'Your application met core eligibility standards and has been placed on our priority waitlist pending any supplemental slot allocations across electoral areas.',
    },
    rejected: {
      eyebrow: 'Cycle Decision',
      title: 'Scholarship Application Outcome',
      subject: `Application Update — ${app.reference_id}`,
      accent: '#7F1D1D',
      intro: 'Thank you for applying to the Walewale Constituency MP Scholarship Fund. Due to the high volume of deserving applicants and limited funding slots for this phase, we regret that we are unable to offer an award in this cycle.',
    },
  };
  const cfg = copyMap[status] || copyMap.under_review;

  const bodyHtml = `
    <p style="margin:0 0 16px;">Dear <strong>${escapeHtml(app.full_name)}</strong>,</p>
    <p style="margin:0 0 16px;">${cfg.intro}</p>
    <div style="background:#FAF8F4;border:1px solid #E5E0D6;border-radius:8px;padding:14px 18px;margin:18px 0;">
      <div style="font-size:12px;color:#66716D;">Reference ID</div>
      <div style="font-family:'Courier New',monospace;font-size:18px;font-weight:700;color:#0B3D2E;">${escapeHtml(app.reference_id)}</div>
    </div>
    ${
      feedback
        ? `<div style="background:#FFFBF2;border-left:3px solid #C4922A;padding:14px 16px;margin:18px 0;font-size:14px;"><strong>Message from the Review Committee:</strong><br/>${escapeHtml(feedback)}</div>`
        : ''
    }
    <p style="margin:14px 0 0;">You can check your full document checklist and latest status anytime using the button below.</p>
  `;

  return {
    subject: `${cfg.subject} | Walewale MP Scholarship Fund`,
    templateType: `status_${status}`,
    html: baseEmailLayout({
      eyebrow: cfg.eyebrow,
      title: cfg.title,
      bodyHtml,
      ctaLabel: status === 'changes_requested' ? 'Upload Requested Document' : 'View Application Status',
      ctaUrl: trackUrl,
      accentColor: cfg.accent,
    }),
    text: `Dear ${app.full_name},\n\n${cfg.title} (${app.reference_id}).\n${cfg.intro}\n${feedback ? `\nCommittee Note: ${feedback}\n` : ''}\nCheck status online: ${trackUrl}\n\nOffice of Hon. Dr. Abdul Kabiru Tiah Mahama`,
  };
}

/**
 * Send an email via configured SMTP or log cleanly in Safe Demo Outbox mode.
 */
async function sendEmail(db, { applicationId = null, toEmail, toName, subject, templateType, html, text, sentBy = 'system' }) {
  let deliveryMode = 'queued_outbox';
  let messageId = null;
  let errorMessage = null;

  const transporter = getTransporter();
  if (transporter) {
    try {
      const info = await transporter.sendMail({
        from: config.SMTP.from,
        to: `"${String(toName || '').replace(/"/g, '')}" <${toEmail}>`,
        subject,
        text,
        html,
      });
      deliveryMode = 'smtp_sent';
      messageId = info.messageId || null;
    } catch (err) {
      deliveryMode = 'smtp_failed';
      errorMessage = err.message || 'SMTP send failed';
      console.error('[EMAIL_SEND_FAILED]', errorMessage);
    }
  } else {
    messageId = `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  const result = db.prepare(`
    INSERT INTO email_logs (application_id, recipient_email, recipient_name, subject, template_type, html_body, text_body, delivery_mode, message_id, error_message, sent_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    applicationId,
    toEmail,
    toName,
    subject,
    templateType,
    html,
    text,
    deliveryMode,
    messageId,
    errorMessage,
    sentBy
  );

  return {
    id: Number(result.lastInsertRowid),
    deliveryMode,
    messageId,
    errorMessage,
  };
}

module.exports = {
  isSmtpConfigured,
  buildSubmissionEmail,
  buildApprovalEmail,
  buildStatusUpdateEmail,
  sendEmail,
  formatCurrency,
};
