document.addEventListener('DOMContentLoaded', async () => {
  const { escapeHtml, formatGhs, formatDate, formatFileSize, fetchPublicConfig, initMobileNav } = window.WSF;
  initMobileNav();

  let portalConfig = null;
  let currentStep = 1;
  const totalSteps = 5;

  const form = document.getElementById('applicationForm');
  const prevBtn = document.getElementById('prevStepBtn');
  const nextBtn = document.getElementById('nextStepBtn');
  const submitBtn = document.getElementById('submitAppBtn');
  const stepCounter = document.getElementById('stepCounterLabel');
  const globalError = document.getElementById('formGlobalError');

  const docInputs = ['admission_letter', 'fee_evidence', 'nomination_letter', 'academic_transcript'];

  try {
    portalConfig = await fetchPublicConfig();
    if (portalConfig.activeCycle) {
      const c = portalConfig.activeCycle;
      document.getElementById('applyCycleHeading').textContent = c.name;
      document.getElementById('applyCycleSub').textContent = `Academic Year ${c.academic_year} · Deadline: ${formatDate(c.deadline)} · Minimum ${c.min_slots_per_area} slots guaranteed per electoral area.`;
      if (c.status !== 'open') {
        const banner = document.getElementById('portalClosedBanner');
        banner.textContent = `The application portal for ${c.name} is currently ${c.status.toUpperCase()}. New submissions are disabled.`;
        banner.classList.remove('hidden');
        submitBtn.disabled = true;
      }
    }
    document.getElementById('maxMbLabel').textContent = String(portalConfig.maxFileSizeMb || 5);

    const eaSelect = document.getElementById('electoral_area');
    eaSelect.innerHTML += portalConfig.electoralAreas
      .map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`)
      .join('');

    const instSelect = document.getElementById('institution');
    instSelect.innerHTML += portalConfig.institutions
      .map((i) => `<option value="${escapeHtml(i.name)}">${escapeHtml(i.name)}${i.distanceKm ? ` (${i.distanceKm} km saved)` : ''}</option>`)
      .join('');

    const roleSelect = document.getElementById('nominator_role');
    roleSelect.innerHTML += portalConfig.nominatorRoles
      .map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`)
      .join('');

    // Auto-fill if student is signed in to their account
    try {
      const meRes = await fetch('/api/applicant/me', { cache: 'no-store' });
      if (meRes.ok) {
        const { applicant } = await meRes.json();
        const banner = document.getElementById('accountBanner');
        if (banner) {
          banner.className = 'alert alert-success';
          banner.innerHTML = `Signed in as <strong>${escapeHtml(applicant.full_name)}</strong> (${escapeHtml(applicant.email)}). This application will automatically be linked to your <a href="/portal" style="text-decoration:underline;font-weight:700;">Student Portal</a>.`;
        }
        const navBtn = document.getElementById('navAccountBtn');
        if (navBtn) navBtn.textContent = 'My Account';

        const fill = (id, val) => {
          const el = document.getElementById(id);
          if (el && val && !el.value) el.value = val;
        };
        fill('full_name', applicant.full_name);
        fill('email', applicant.email);
        fill('phone', applicant.phone);
        fill('alt_phone', applicant.alt_phone);
        fill('date_of_birth', applicant.date_of_birth);
        fill('gender', applicant.gender);
        fill('national_id', applicant.national_id);
        fill('electoral_area', applicant.electoral_area);
        fill('community', applicant.community);
        fill('residential_address', applicant.residential_address);
        fill('institution', applicant.institution);
        fill('program_of_study', applicant.program_of_study);
        fill('student_id', applicant.student_id);
      }
    } catch {
      // guest mode
    }
  } catch (err) {
    showGlobalError('Unable to load application settings. Please refresh the page.');
  }

  // Toggle custom institution field
  document.getElementById('institution').addEventListener('change', (e) => {
    const wrap = document.getElementById('customInstitutionWrap');
    wrap.classList.toggle('hidden', e.target.value !== 'Other Accredited Tertiary Institution');
  });

  // Fee balance live helper
  function updateFeeHint() {
    const total = Number(document.getElementById('fees_total_ghs').value || 0);
    const paid = Number(document.getElementById('fees_paid_ghs').value || 0);
    const bal = Math.max(total - paid, 0);
    const hint = document.getElementById('feeBalanceHint');
    if (total > 0) {
      hint.textContent = `Calculated Outstanding Balance: ${formatGhs(bal)}. Typical Phase 2 awards ranged between GH¢1,500 and GH¢5,000.`;
    }
  }
  document.getElementById('fees_total_ghs').addEventListener('input', updateFeeHint);
  document.getElementById('fees_paid_ghs').addEventListener('input', updateFeeHint);

  document.getElementById('statement_of_need').addEventListener('input', (e) => {
    const len = e.target.value.trim().length;
    document.getElementById('needCharCount').textContent = len < 40
      ? `${len}/40 minimum characters entered.`
      : `${len} characters — looks great!`;
  });

  // File upload UI feedback
  docInputs.forEach((key) => {
    const input = document.getElementById(key);
    const box = document.querySelector(`.upload-box[data-upload="${key}"]`);
    const status = document.getElementById(`status_${key}`);
    const allowedExt = /\.(pdf|jpe?g|png)$/i;

    const updateDisplay = () => {
      const file = input.files?.[0];
      if (!file) {
        box.classList.remove('has-file');
        status.textContent = key === 'academic_transcript' ? 'Optional — click or drag file here' : 'Click or drag file here (PDF, JPG, PNG)';
        return;
      }
      const maxBytes = (portalConfig?.maxFileSizeMb || 5) * 1024 * 1024;
      if (!allowedExt.test(file.name)) {
        input.value = '';
        box.classList.remove('has-file');
        status.textContent = '⚠ Only PDF, JPG, or PNG files are allowed.';
        status.style.color = 'var(--danger)';
        return;
      }
      if (file.size > maxBytes) {
        input.value = '';
        box.classList.remove('has-file');
        status.textContent = `⚠ File exceeds ${portalConfig?.maxFileSizeMb || 5} MB limit.`;
        status.style.color = 'var(--danger)';
        return;
      }
      box.classList.add('has-file');
      status.style.color = 'var(--success)';
      status.textContent = `✓ ${file.name} (${formatFileSize(file.size)})`;
    };

    input.addEventListener('change', updateDisplay);
    ['dragenter', 'dragover'].forEach((evt) => box.addEventListener(evt, () => box.classList.add('dragover')));
    ['dragleave', 'drop'].forEach((evt) => box.addEventListener(evt, () => box.classList.remove('dragover')));
  });

  function clearErrors() {
    globalError.classList.add('hidden');
    document.querySelectorAll('.field-error').forEach((el) => { el.textContent = ''; });
    document.querySelectorAll('.form-control.invalid').forEach((el) => el.classList.remove('invalid'));
  }

  function showGlobalError(msg) {
    globalError.textContent = msg;
    globalError.classList.remove('hidden');
    globalError.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function setFieldError(name, msg) {
    const errEl = document.querySelector(`[data-err="${name}"]`);
    if (errEl) errEl.textContent = msg;
    const input = form.elements[name];
    if (input && input.classList) input.classList.add('invalid');
  }

  function validateStep(step) {
    clearErrors();
    let ok = true;
    const requireVal = (name, label) => {
      const val = String(form.elements[name]?.value || '').trim();
      if (!val) { setFieldError(name, `${label} is required.`); ok = false; }
      return val;
    };

    if (step === 1) {
      if (requireVal('full_name', 'Full name').length < 3) { setFieldError('full_name', 'Enter your full name.'); ok = false; }
      requireVal('date_of_birth', 'Date of birth');
      requireVal('gender', 'Gender');
      const email = requireVal('email', 'Email');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setFieldError('email', 'Enter a valid email address.'); ok = false; }
      const phone = requireVal('phone', 'Phone number').replace(/[\s\-()]/g, '');
      if (phone && !/^(?:\+?233|0)[2-5]\d{8}$/.test(phone)) { setFieldError('phone', 'Use valid Ghana format (e.g., 0241234567).'); ok = false; }
    } else if (step === 2) {
      requireVal('electoral_area', 'Electoral area');
      requireVal('community', 'Community / town');
    } else if (step === 3) {
      const inst = requireVal('institution', 'Institution');
      if (inst === 'Other Accredited Tertiary Institution') requireVal('institution_custom', 'Institution name');
      requireVal('program_of_study', 'Program of study');
      requireVal('student_id', 'Student ID');
      requireVal('academic_level', 'Academic level');
      const scale = Number(form.elements.cgpa_scale.value);
      const cgpaRaw = requireVal('cgpa', 'CGPA / CWA');
      const cgpa = Number(cgpaRaw);
      if (cgpaRaw && (Number.isNaN(cgpa) || cgpa < 0 || cgpa > scale)) {
        setFieldError('cgpa', `Value must be between 0 and ${scale}.`);
        ok = false;
      }
      requireVal('fees_total_ghs', 'Total fees');
      requireVal('fees_paid_ghs', 'Amount paid');
      const reqAmt = Number(requireVal('amount_requested_ghs', 'Requested amount'));
      if (reqAmt && (reqAmt < 100 || reqAmt > 25000)) {
        setFieldError('amount_requested_ghs', 'Enter between GH¢100 and GH¢25,000.');
        ok = false;
      }
      const need = requireVal('statement_of_need', 'Statement of need');
      if (need.length < 40) { setFieldError('statement_of_need', 'Write at least 40 characters.'); ok = false; }
    } else if (step === 4) {
      requireVal('nominator_name', 'Nominator full name');
      requireVal('nominator_role', 'Nominator role');
      const np = requireVal('nominator_phone', 'Nominator phone').replace(/[\s\-()]/g, '');
      if (np && !/^(?:\+?233|0)[2-5]\d{8}$/.test(np)) { setFieldError('nominator_phone', 'Use valid Ghana format.'); ok = false; }
      requireVal('nominator_community', 'Nominator community');

      for (const reqDoc of ['admission_letter', 'fee_evidence', 'nomination_letter']) {
        if (!document.getElementById(reqDoc).files?.[0]) {
          showGlobalError('Please attach all 3 mandatory documents (Admission Letter, Fee Evidence, and Community Nomination Letter).');
          ok = false;
          break;
        }
      }
    } else if (step === 5) {
      if (!document.getElementById('declaration').checked) {
        setFieldError('declaration', 'Please confirm the declaration before submitting.');
        ok = false;
      }
    }
    return ok;
  }

  function renderSummary() {
    const val = (n) => form.elements[n]?.value || '—';
    const instDisplay = val('institution') === 'Other Accredited Tertiary Institution' ? val('institution_custom') : val('institution');
    const docSummary = docInputs
      .map((k) => {
        const f = document.getElementById(k).files?.[0];
        return `<div><span>${escapeHtml(window.WSF.DOC_LABELS[k])}</span><strong>${f ? escapeHtml(f.name) : 'Not attached'}</strong></div>`;
      })
      .join('');

    document.getElementById('reviewSummary').innerHTML = `
      <div class="summary-block">
        <h4>Personal Details</h4>
        <div class="summary-kv">
          <div><span>Full Name</span><strong>${escapeHtml(val('full_name'))}</strong></div>
          <div><span>Email</span><strong>${escapeHtml(val('email'))}</strong></div>
          <div><span>Phone</span><strong>${escapeHtml(val('phone'))}</strong></div>
          <div><span>Gender / DOB</span><strong>${escapeHtml(val('gender'))} · ${escapeHtml(val('date_of_birth'))}</strong></div>
        </div>
      </div>
      <div class="summary-block">
        <h4>Origin &amp; Community</h4>
        <div class="summary-kv">
          <div><span>Electoral Area</span><strong>${escapeHtml(val('electoral_area'))}</strong></div>
          <div><span>Community</span><strong>${escapeHtml(val('community'))}</strong></div>
          <div><span>Nominator</span><strong>${escapeHtml(val('nominator_name'))}</strong></div>
          <div><span>Role</span><strong>${escapeHtml(val('nominator_role'))}</strong></div>
        </div>
      </div>
      <div class="summary-block">
        <h4>Academic &amp; Fee Profile</h4>
        <div class="summary-kv">
          <div><span>Institution</span><strong>${escapeHtml(instDisplay)}</strong></div>
          <div><span>Program</span><strong>${escapeHtml(val('program_of_study'))} (L${escapeHtml(val('academic_level'))})</strong></div>
          <div><span>CGPA / CWA</span><strong>${escapeHtml(val('cgpa'))} / ${escapeHtml(val('cgpa_scale'))}</strong></div>
          <div><span>Amount Requested</span><strong>${formatGhs(val('amount_requested_ghs'))}</strong></div>
        </div>
      </div>
      <div class="summary-block">
        <h4>Attached Documents</h4>
        <div class="summary-kv">${docSummary}</div>
      </div>
    `;
  }

  function goToStep(step) {
    currentStep = Math.min(Math.max(step, 1), totalSteps);
    document.querySelectorAll('.step-panel').forEach((p) => {
      p.classList.toggle('hidden', Number(p.dataset.panel) !== currentStep);
    });
    document.querySelectorAll('.step-item').forEach((item) => {
      const s = Number(item.dataset.step);
      item.classList.toggle('active', s === currentStep);
      item.classList.toggle('done', s < currentStep);
    });
    prevBtn.style.visibility = currentStep === 1 ? 'hidden' : 'visible';
    nextBtn.classList.toggle('hidden', currentStep === totalSteps);
    submitBtn.classList.toggle('hidden', currentStep !== totalSteps);
    stepCounter.textContent = `Step ${currentStep} of ${totalSteps}`;
    if (currentStep === 5) renderSummary();
    window.scrollTo({ top: 180, behavior: 'smooth' });
  }

  prevBtn.addEventListener('click', () => goToStep(currentStep - 1));
  nextBtn.addEventListener('click', () => {
    if (validateStep(currentStep)) goToStep(currentStep + 1);
  });

  document.querySelectorAll('.step-item').forEach((item) => {
    item.addEventListener('click', () => {
      const target = Number(item.dataset.step);
      if (target < currentStep || validateStep(currentStep)) goToStep(target);
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateStep(5)) return;

    const formData = new FormData(form);
    formData.set('declaration', document.getElementById('declaration').checked ? 'true' : 'false');

    submitBtn.disabled = true;
    submitBtn.textContent = 'Encrypting & Uploading…';
    clearErrors();

    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.fieldErrors) {
          Object.entries(data.fieldErrors).forEach(([k, msg]) => setFieldError(k, msg));
        }
        showGlobalError(data.error || 'Submission failed. Please review your details.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit Secure Application ✓';
        return;
      }

      // Show confirmation card
      form.classList.add('hidden');
      document.getElementById('stepper').classList.add('hidden');
      const card = document.getElementById('submissionSuccessCard');
      card.classList.remove('hidden');
      document.getElementById('successApplicantName').textContent = data.applicantName;
      document.getElementById('successRefId').textContent = data.referenceId;
      document.getElementById('successEmailNote').textContent =
        data.emailMode === 'smtp_sent'
          ? `A confirmation email has been sent to ${data.email}. Once the Education Committee completes verification, your decision and Award Letter will be emailed there.`
          : `Confirmation email recorded for ${data.email} (currently running in Demo Outbox mode — admins can inspect the rendered HTML confirmation email inside /admin → Email Outbox).`;
      document.getElementById('successTrackLink').href = `/status?ref=${encodeURIComponent(data.referenceId)}&email=${encodeURIComponent(data.email)}`;
      window.scrollTo({ top: 80, behavior: 'smooth' });
    } catch (err) {
      showGlobalError('Network error while uploading documents. Please check your connection and try again.');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Secure Application ✓';
    }
  });

  goToStep(1);
});
