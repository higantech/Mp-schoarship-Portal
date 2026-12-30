document.addEventListener('DOMContentLoaded', async () => {
  const { escapeHtml, formatGhs, formatDateTime, statusBadgeHtml, DOC_LABELS, fetchPublicConfig, initMobileNav } = window.WSF;
  initMobileNav();

  let state = {
    applicant: null,
    csrfToken: null,
    config: null,
  };

  function showMsg(text, type = 'success') {
    const el = document.getElementById('portalMsg');
    el.className = `alert alert-${type}`;
    el.textContent = text;
    el.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => el.classList.add('hidden'), 6000);
  }

  function showAuthErr(text) {
    const el = document.getElementById('authError');
    el.textContent = text;
    el.classList.remove('hidden');
  }

  async function api(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (state.csrfToken && ['POST', 'PATCH', 'PUT', 'DELETE'].includes((options.method || 'GET').toUpperCase())) {
      headers['X-CSRF-Token'] = state.csrfToken;
    }
    if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, Object.assign({}, options, { headers }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // Load config dropdowns
  try {
    state.config = await fetchPublicConfig();
    const areas = state.config.electoralAreas || [];
    const areaOpts = areas.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
    document.getElementById('regArea').innerHTML += areaOpts;
    document.getElementById('pArea').innerHTML += areaOpts;

    const instOpts = (state.config.institutions || []).map((i) => `<option value="${escapeHtml(i.name)}">${escapeHtml(i.name)}</option>`).join('');
    document.getElementById('pInstitution').innerHTML += instOpts;
  } catch (e) {
    console.error('[PORTAL_CFG]', e);
  }

  // Auth tab toggle
  const loginTab = document.getElementById('showLoginTab');
  const regTab = document.getElementById('showRegisterTab');
  const loginForm = document.getElementById('applicantLoginForm');
  const regForm = document.getElementById('applicantRegisterForm');

  function setAuthMode(mode) {
    document.getElementById('authError').classList.add('hidden');
    loginTab.classList.toggle('active', mode === 'login');
    regTab.classList.toggle('active', mode === 'register');
    loginForm.classList.toggle('hidden', mode !== 'login');
    regForm.classList.toggle('hidden', mode !== 'register');
  }
  loginTab.addEventListener('click', () => setAuthMode('login'));
  regTab.addEventListener('click', () => setAuthMode('register'));

  if (new URLSearchParams(window.location.search).get('tab') === 'register') {
    setAuthMode('register');
  }

  function showSignedIn() {
    document.getElementById('authSection').classList.add('hidden');
    document.getElementById('portalDashboard').classList.remove('hidden');
    document.getElementById('portalLogoutBtn').classList.remove('hidden');
    document.getElementById('dashUserName').textContent = state.applicant.full_name;
    document.getElementById('dashUserEmail').textContent = `${state.applicant.email} · ${state.applicant.phone || ''}`;

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    setVal('pName', state.applicant.full_name);
    setVal('pPhone', state.applicant.phone);
    setVal('pDob', state.applicant.date_of_birth);
    setVal('pGender', state.applicant.gender);
    setVal('pArea', state.applicant.electoral_area);
    setVal('pCommunity', state.applicant.community);
    setVal('pStudentId', state.applicant.student_id);
    setVal('pInstitution', state.applicant.institution);
    setVal('pProgram', state.applicant.program_of_study);
  }

  function showSignedOut() {
    document.getElementById('authSection').classList.remove('hidden');
    document.getElementById('portalDashboard').classList.add('hidden');
    document.getElementById('portalLogoutBtn').classList.add('hidden');
  }

  async function loadDashboardData() {
    const data = await api('/api/applicant/applications');
    const apps = data.applications || [];
    const notifs = data.notifications || [];

    const appsEl = document.getElementById('myAppsContainer');
    if (!apps.length) {
      appsEl.innerHTML = `<div style="text-align:center;padding:34px;border:1.5px dashed var(--border-strong);border-radius:12px;background:var(--ivory);">
        <h3 style="font-family:var(--font-serif);color:var(--emerald-900);margin:0 0 8px;">No Applications Submitted Yet</h3>
        <p class="text-muted" style="margin:0 0 18px;font-size:0.9rem;">Start your online application now—your saved details will auto-fill automatically.</p>
        <a href="/apply" class="btn btn-primary">Start Scholarship Application →</a>
      </div>`;
    } else {
      appsEl.innerHTML = apps
        .map((a) => {
          const trackUrl = `/status?ref=${encodeURIComponent(a.reference_id)}&email=${encodeURIComponent(state.applicant.email)}`;
          const docs = (a.documents || [])
            .map((d) => `<span class="chip" style="font-size:0.75rem;">${escapeHtml(DOC_LABELS[d.doc_type] || d.doc_type)}: ${escapeHtml(d.verification_status)}</span>`)
            .join('');
          return `<div class="card" style="background:var(--ivory);">
            <div class="flex-between">
              <div>
                <div class="mono text-muted" style="font-size:0.78rem;">${escapeHtml(a.reference_id)} · ${escapeHtml(a.cycle?.academic_year || '')}</div>
                <h3 style="font-family:var(--font-serif);font-size:1.25rem;margin:3px 0;color:var(--emerald-950);">${escapeHtml(a.institution)}</h3>
                <div class="text-muted" style="font-size:0.86rem;">${escapeHtml(a.program_of_study)} (Level ${escapeHtml(a.academic_level)}) · ${escapeHtml(a.electoral_area)}</div>
              </div>
              <div style="text-align:right;">
                ${statusBadgeHtml(a.status)}
                <div style="font-size:0.82rem;margin-top:6px;font-weight:600;">
                  ${a.awarded_amount_ghs ? `Awarded: <span style="color:var(--success);">${formatGhs(a.awarded_amount_ghs, 2)}</span>` : `Requested: ${formatGhs(a.amount_requested_ghs, 2)}`}
                </div>
              </div>
            </div>
            ${a.applicant_feedback ? `<div class="alert ${a.status === 'approved' ? 'alert-success' : a.status === 'changes_requested' ? 'alert-warning' : 'alert-info'} mt-2" style="margin-bottom:10px;">${escapeHtml(a.applicant_feedback)}</div>` : ''}
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;">${docs}</div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
              <a href="${trackUrl}" class="btn btn-primary btn-sm">${a.status === 'approved' ? 'View & Print Award Letter' : a.status === 'changes_requested' ? 'Re-upload Requested Doc' : 'Open Full Tracker'} →</a>
              <span class="text-muted" style="font-size:0.78rem;align-self:center;">Submitted ${escapeHtml(formatDateTime(a.created_at))}</span>
            </div>
          </div>`;
        })
        .join('');
    }

    const notifsEl = document.getElementById('myNotifsContainer');
    if (!notifs.length) {
      notifsEl.innerHTML = `<p class="text-muted" style="padding:18px;text-align:center;">No email notifications recorded yet.</p>`;
    } else {
      notifsEl.innerHTML = notifs
        .map(
          (n) => `<div style="padding:14px 16px;border:1px solid var(--border);border-radius:10px;background:var(--ivory);">
            <div class="flex-between">
              <strong style="color:var(--emerald-950);font-size:0.92rem;">${escapeHtml(n.subject)}</strong>
              <span class="text-muted" style="font-size:0.76rem;">${escapeHtml(formatDateTime(n.created_at))}</span>
            </div>
            <p class="text-muted" style="font-size:0.84rem;margin:6px 0 0;white-space:pre-line;">${escapeHtml((n.text_body || '').slice(0, 320))}</p>
          </div>`
        )
        .join('');
    }
  }

  // Dashboard sub-tabs
  document.querySelectorAll('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.ptab;
      document.querySelectorAll('[data-ptab]').forEach((b) => b.classList.toggle('active', b.dataset.ptab === target));
      ['apps', 'notifications', 'profile'].forEach((id) => {
        document.getElementById(`ptab-${id}`).classList.toggle('hidden', id !== target);
      });
    });
  });

  // Login submit
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    document.getElementById('authError').classList.add('hidden');
    const btn = document.getElementById('aLoginBtn');
    btn.disabled = true;
    try {
      const data = await api('/api/applicant/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('aLoginEmail').value.trim(),
          password: document.getElementById('aLoginPass').value,
        }),
      });
      state.applicant = data.applicant;
      state.csrfToken = data.csrfToken;
      showSignedIn();
      await loadDashboardData();
    } catch (ex) {
      showAuthErr(ex.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Register submit
  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    document.getElementById('authError').classList.add('hidden');
    const btn = document.getElementById('regBtn');
    btn.disabled = true;
    try {
      const data = await api('/api/applicant/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: document.getElementById('regName').value.trim(),
          email: document.getElementById('regEmail').value.trim(),
          phone: document.getElementById('regPhone').value.trim(),
          electoral_area: document.getElementById('regArea').value,
          community: document.getElementById('regCommunity').value.trim(),
          password: document.getElementById('regPassword').value,
        }),
      });
      state.applicant = data.applicant;
      state.csrfToken = data.csrfToken;
      showSignedIn();
      showMsg('Welcome! Your student account has been created.');
      await loadDashboardData();
    } catch (ex) {
      showAuthErr(ex.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Logout (header + dashboard buttons)
  async function performLogout() {
    await fetch('/api/applicant/logout', { method: 'POST' });
    state.applicant = null;
    state.csrfToken = null;
    showSignedOut();
  }
  document.getElementById('portalLogoutBtn').addEventListener('click', performLogout);
  const dashLogoutBtn = document.getElementById('dashLogoutBtn');
  if (dashLogoutBtn) dashLogoutBtn.addEventListener('click', performLogout);

  // Save profile
  document.getElementById('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/applicant/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: document.getElementById('pName').value.trim(),
          phone: document.getElementById('pPhone').value.trim(),
          date_of_birth: document.getElementById('pDob').value,
          gender: document.getElementById('pGender').value,
          electoral_area: document.getElementById('pArea').value,
          community: document.getElementById('pCommunity').value.trim(),
          student_id: document.getElementById('pStudentId').value.trim(),
          institution: document.getElementById('pInstitution').value,
          program_of_study: document.getElementById('pProgram').value.trim(),
        }),
      });
      state.applicant = res.applicant;
      showSignedIn();
      showMsg('Profile updated! Future applications will auto-fill these details.');
    } catch (ex) {
      showMsg(ex.message, 'error');
    }
  });

  // Change password
  document.getElementById('studentPassForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/applicant/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: document.getElementById('spCurr').value,
          newPassword: document.getElementById('spNew').value,
        }),
      });
      document.getElementById('studentPassForm').reset();
      showMsg('Your password has been updated.');
    } catch (ex) {
      showMsg(ex.message, 'error');
    }
  });

  // Check existing session on load
  try {
    const me = await api('/api/applicant/me');
    state.applicant = me.applicant;
    state.csrfToken = me.csrfToken;
    showSignedIn();
    await loadDashboardData();
  } catch {
    showSignedOut();
  }
});
