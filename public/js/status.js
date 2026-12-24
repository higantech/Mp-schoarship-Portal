document.addEventListener('DOMContentLoaded', () => {
  const { escapeHtml, formatGhs, formatDate, formatDateTime, formatFileSize, statusBadgeHtml, DOC_LABELS, initMobileNav } = window.WSF;
  initMobileNav();

  const form = document.getElementById('lookupForm');
  const refInput = document.getElementById('lookupRef');
  const emailInput = document.getElementById('lookupEmail');
  const errBox = document.getElementById('lookupError');
  const resultBox = document.getElementById('statusResult');

  // Pre-fill from URL query parameters (from email links!)
  const params = new URLSearchParams(window.location.search);
  if (params.get('ref')) refInput.value = params.get('ref');
  if (params.get('email')) emailInput.value = params.get('email');

  async function lookup(ref, email) {
    errBox.classList.add('hidden');
    resultBox.classList.add('hidden');
    const btn = document.getElementById('lookupBtn');
    btn.disabled = true;
    btn.textContent = 'Checking…';

    try {
      const res = await fetch('/api/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceId: ref, email }),
      });
      const data = await res.json();
      if (!res.ok) {
        errBox.textContent = data.error || 'Could not locate application.';
        errBox.classList.remove('hidden');
        return;
      }
      renderApplication(data.application, ref, email);
    } catch {
      errBox.textContent = 'Network error while verifying status. Please try again.';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Check Status →';
    }
  }

  function renderApplication(app, ref, email) {
    const stageIdx = {
      submitted: 1,
      under_review: 2,
      changes_requested: 2,
      waitlisted: 3,
      approved: 4,
      rejected: 4,
    }[app.status] || 1;

    const stepClass = (n) => (n < stageIdx ? 'done' : n === stageIdx ? 'current' : '');

    const feedbackHtml = app.applicant_feedback
      ? `<div class="alert ${app.status === 'approved' ? 'alert-success' : app.status === 'changes_requested' ? 'alert-warning' : 'alert-info'} mt-3">
          <strong>Message from the Education Committee:</strong><br/>${escapeHtml(app.applicant_feedback)}
        </div>`
      : '';

    const docsHtml = app.documents
      .map((d) => {
        const allowReupload = app.status === 'changes_requested';
        return `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:10px;background:var(--ivory);">
          <div>
            <strong style="font-size:0.9rem;color:var(--emerald-950);">${escapeHtml(DOC_LABELS[d.doc_type] || d.doc_type)}</strong>
            <div class="text-muted" style="font-size:0.78rem;">${escapeHtml(d.original_name)} · ${formatFileSize(d.file_size)}</div>
            ${d.verification_note ? `<div style="font-size:0.79rem;color:var(--warning);margin-top:3px;">Note: ${escapeHtml(d.verification_note)}</div>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            ${statusBadgeHtml(d.verification_status)}
            ${
              allowReupload
                ? `<label class="btn btn-outline btn-sm" style="cursor:pointer;">
                    Replace File
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png" data-reupload-type="${escapeHtml(d.doc_type)}" style="display:none;" />
                  </label>`
                : ''
            }
          </div>
        </div>`;
      })
      .join('');

    const awardLetterHtml = app.status === 'approved'
      ? `<section class="award-letter" id="awardLetterSection">
          <div class="award-header">
            <div style="font-size:0.76rem;letter-spacing:0.14em;text-transform:uppercase;color:var(--gold-700);font-weight:700;">Office of the Member of Parliament · Walewale Constituency</div>
            <h2>Official Scholarship Award Letter</h2>
            <div class="text-muted" style="font-size:0.86rem;">West Mamprusi Municipal Assembly · North East Region, Ghana</div>
          </div>
          <div class="flex-between" style="font-size:0.86rem;margin-bottom:16px;">
            <div><strong>Date Approved:</strong> ${escapeHtml(formatDate(app.approved_at || app.reviewed_at))}</div>
            <div><strong>Ref ID:</strong> <span class="mono">${escapeHtml(app.reference_id)}</span></div>
          </div>
          <p style="margin:0 0 12px;">Dear <strong>${escapeHtml(app.full_name)}</strong>,</p>
          <p style="margin:0 0 12px;">On behalf of <strong>Hon. Dr. Abdul Kabiru Tiah Mahama</strong>, Member of Parliament for the Walewale Constituency, and the Scholarship Education Committee, I am pleased to formally notify you that you have been selected as a beneficiary of the <strong>${escapeHtml(app.cycle?.name || 'MP Scholarship Fund')}</strong> (${escapeHtml(app.cycle?.academic_year || '2026/2027')}).</p>
          <div class="award-amount-box">
            <div style="font-size:0.78rem;text-transform:uppercase;letter-spacing:0.12em;color:var(--muted);font-weight:700;">Approved Scholarship Amount</div>
            <div class="amt">${formatGhs(app.awarded_amount_ghs, 2)}</div>
            <div class="mono" style="font-size:0.8rem;color:var(--emerald-800);margin-top:4px;">Verification Code: ${escapeHtml(app.verification_code || 'VERIFIED')}</div>
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:0.89rem;margin-top:16px;">
            <tr><td style="padding:7px 0;border-bottom:1px solid #ece7dc;color:var(--muted);width:38%;">Student Name / ID</td><td style="padding:7px 0;border-bottom:1px solid #ece7dc;font-weight:600;">${escapeHtml(app.full_name)} · ${escapeHtml(app.student_id)}</td></tr>
            <tr><td style="padding:7px 0;border-bottom:1px solid #ece7dc;color:var(--muted);">Institution</td><td style="padding:7px 0;border-bottom:1px solid #ece7dc;font-weight:600;">${escapeHtml(app.institution)}</td></tr>
            <tr><td style="padding:7px 0;border-bottom:1px solid #ece7dc;color:var(--muted);">Program &amp; Level</td><td style="padding:7px 0;border-bottom:1px solid #ece7dc;font-weight:600;">${escapeHtml(app.program_of_study)} (Level ${escapeHtml(app.academic_level)})</td></tr>
            <tr><td style="padding:7px 0;border-bottom:1px solid #ece7dc;color:var(--muted);">Electoral Area / Community</td><td style="padding:7px 0;border-bottom:1px solid #ece7dc;font-weight:600;">${escapeHtml(app.electoral_area)} · ${escapeHtml(app.community)}</td></tr>
            <tr><td style="padding:7px 0;color:var(--muted);">Disbursement Centre</td><td style="padding:7px 0;font-weight:600;">${escapeHtml(app.cycle?.disbursement_venue || 'Walewale Municipal Social Centre')}</td></tr>
          </table>
          <div class="award-signoff">
            <div>
              <div style="border-bottom:1.5px solid var(--ink);height:32px;margin-bottom:6px;width:210px;"></div>
              <strong>Hon. Dr. Abdul Kabiru Tiah Mahama</strong><br/>
              <span class="text-muted">Member of Parliament, Walewale Constituency</span>
            </div>
            <div style="text-align:right;">
              <div style="border-bottom:1.5px solid var(--ink);height:32px;margin:0 0 6px auto;width:210px;"></div>
              <strong>Scholarship Education Committee</strong><br/>
              <span class="text-muted">Verified Digital Award Record</span>
            </div>
          </div>
          <div class="no-print" style="text-align:center;margin-top:26px;">
            <button type="button" class="btn btn-primary" onclick="window.print()">Print / Save Official Award Letter PDF</button>
          </div>
        </section>`
      : '';

    resultBox.innerHTML = `
      <div class="card no-print">
        <div class="flex-between">
          <div>
            <div class="mono text-muted" style="font-size:0.8rem;">REFERENCE ID: ${escapeHtml(app.reference_id)}</div>
            <h2 style="font-family:var(--font-serif);font-size:1.6rem;color:var(--emerald-950);margin:4px 0;">${escapeHtml(app.full_name)}</h2>
            <div class="text-muted" style="font-size:0.89rem;">${escapeHtml(app.institution)} · ${escapeHtml(app.program_of_study)} (Level ${escapeHtml(app.academic_level)})</div>
          </div>
          <div style="text-align:right;">
            ${statusBadgeHtml(app.status)}
            <div class="text-muted" style="font-size:0.78rem;margin-top:6px;">Updated: ${escapeHtml(formatDateTime(app.updated_at || app.created_at))}</div>
          </div>
        </div>

        <div class="tracker-steps">
          <div class="tracker-step ${stepClass(1)}"><strong>1. Submitted</strong><br/>Received online</div>
          <div class="tracker-step ${stepClass(2)}"><strong>2. Verification</strong><br/>Docs &amp; origin check</div>
          <div class="tracker-step ${stepClass(3)}"><strong>3. Committee Review</strong><br/>Rubric scoring</div>
          <div class="tracker-step ${stepClass(4)}"><strong>4. Decision</strong><br/>${app.status === 'approved' ? 'Approved & Emailed' : app.status === 'rejected' ? 'Cycle Decision' : 'Pending Final'}</div>
        </div>

        ${feedbackHtml}

        <div class="grid-3 mt-3" style="gap:12px;">
          <div style="background:var(--ivory);padding:12px 14px;border-radius:10px;border:1px solid var(--border);">
            <div class="text-muted" style="font-size:0.74rem;text-transform:uppercase;font-weight:700;">Electoral Area</div>
            <strong>${escapeHtml(app.electoral_area)}</strong>
            <div class="text-muted" style="font-size:0.8rem;">${escapeHtml(app.community)}</div>
          </div>
          <div style="background:var(--ivory);padding:12px 14px;border-radius:10px;border:1px solid var(--border);">
            <div class="text-muted" style="font-size:0.74rem;text-transform:uppercase;font-weight:700;">Amount Requested</div>
            <strong>${formatGhs(app.amount_requested_ghs, 2)}</strong>
            <div class="text-muted" style="font-size:0.8rem;">${app.awarded_amount_ghs ? `Awarded: ${formatGhs(app.awarded_amount_ghs, 2)}` : 'Decision pending'}</div>
          </div>
          <div style="background:var(--ivory);padding:12px 14px;border-radius:10px;border:1px solid var(--border);">
            <div class="text-muted" style="font-size:0.74rem;text-transform:uppercase;font-weight:700;">Community Nominator</div>
            <strong>${escapeHtml(app.nominator_name)}</strong>
            <div class="text-muted" style="font-size:0.8rem;">${escapeHtml(app.nominator_role)}</div>
          </div>
        </div>

        <h3 style="font-family:var(--font-serif);font-size:1.15rem;color:var(--emerald-900);margin:24px 0 10px;">Document Verification Checklist</h3>
        <div style="display:grid;gap:10px;" id="statusDocsList">${docsHtml}</div>
        <div id="reuploadMsg" class="alert alert-success mt-2 hidden"></div>
      </div>
      ${awardLetterHtml}
    `;
    resultBox.classList.remove('hidden');

    // Bind secure re-upload handlers if status === changes_requested
    resultBox.querySelectorAll('input[data-reupload-type]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('referenceId', ref);
        fd.append('email', email);
        fd.append('docType', input.dataset.reuploadType);
        fd.append('document', file);

        const msgBox = document.getElementById('reuploadMsg');
        try {
          const res = await fetch('/api/status/reupload', { method: 'POST', body: fd });
          const data = await res.json();
          if (!res.ok) {
            errBox.textContent = data.error || 'Re-upload failed.';
            errBox.classList.remove('hidden');
            return;
          }
          msgBox.textContent = data.message;
          msgBox.classList.remove('hidden');
          setTimeout(() => lookup(ref, email), 900);
        } catch {
          errBox.textContent = 'Network error during file upload.';
          errBox.classList.remove('hidden');
        }
      });
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    lookup(refInput.value.trim(), emailInput.value.trim());
  });

  if (refInput.value && emailInput.value) {
    lookup(refInput.value.trim(), emailInput.value.trim());
  }
});
