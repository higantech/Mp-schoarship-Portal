document.addEventListener('DOMContentLoaded', () => {
  const { escapeHtml, formatGhs, formatDate, formatDateTime, formatFileSize, statusBadgeHtml, STATUS_LABELS, DOC_LABELS, brandLogoSvg } = window.WSF;

  document.getElementById('loginLogo').innerHTML = brandLogoSvg(22);
  document.getElementById('sideLogo').innerHTML = brandLogoSvg(20);

  let state = {
    user: null,
    csrfToken: null,
    smtpConfigured: false,
    activeCycleId: null,
    currentTab: 'overview',
    electoralAreas: [],
    currentApp: null,
  };

  function showMsg(text, type = 'success') {
    const box = document.getElementById('adminGlobalMsg');
    box.className = `alert alert-${type}`;
    box.textContent = text;
    box.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => box.classList.add('hidden'), 6000);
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
    if (res.status === 401 && !url.includes('/login')) {
      showLoginView();
      throw new Error('Session expired');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function showLoginView() {
    document.getElementById('loginView').classList.remove('hidden');
    document.getElementById('dashboardShell').classList.add('hidden');
  }

  function showDashboardView() {
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('dashboardShell').classList.remove('hidden');
    document.getElementById('sidebarUserName').textContent = state.user.name;
    document.getElementById('sidebarUserRole').textContent = state.user.role === 'super_admin' ? 'Super Administrator' : 'Committee Reviewer';

    const badge = document.getElementById('smtpBadge');
    badge.className = `status-badge ${state.smtpConfigured ? 'status-approved' : 'status-under_review'}`;
    badge.textContent = state.smtpConfigured ? 'Live SMTP Active' : 'Demo Outbox Mode';

    const isSuper = state.user.role === 'super_admin';
    document.getElementById('navSettingsBtn').classList.toggle('hidden', !isSuper);
    document.getElementById('navAuditBtn').classList.toggle('hidden', !isSuper);
  }

  async function initSession() {
    try {
      const cfg = await fetch('/api/public/config').then((r) => r.json());
      state.electoralAreas = cfg.electoralAreas || [];
      const areaFilter = document.getElementById('filterArea');
      areaFilter.innerHTML = `<option value="">All Electoral Areas</option>` +
        state.electoralAreas.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');

      const instFilter = document.getElementById('filterInstitution');
      const instShorts = (cfg.institutions || []).filter((i) => i.short !== 'Other').map((i) => i.short);
      instFilter.innerHTML = `<option value="">All Institutions</option>` +
        instShorts.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');

      const me = await api('/api/admin/me');
      state.user = me.user;
      state.csrfToken = me.csrfToken;
      state.smtpConfigured = me.smtpConfigured;
      showDashboardView();
      await loadTab('overview');
    } catch {
      showLoginView();
    }
  }

  // Login & Logout
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('loginError');
    err.classList.add('hidden');
    const btn = document.getElementById('loginBtn');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const data = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('loginEmail').value.trim(),
          password: document.getElementById('loginPassword').value,
        }),
      });
      state.user = data.user;
      state.csrfToken = data.csrfToken;
      state.smtpConfigured = data.smtpConfigured;
      showDashboardView();
      await loadTab('overview');
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In Securely';
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    state.user = null;
    state.csrfToken = null;
    showLoginView();
  });

  // Tab Switching
  const tabMeta = {
    overview: ['Overview & Analytics', 'Real-time applications, disbursement progress, and equity reach.'],
    applications: ['Applications Review Queue', 'Search, filter, verify uploaded documents, score, and approve applicants.'],
    quotas: ['Electoral Areas Quota Tracker', 'Monitor progress against the guaranteed minimum slots across all 31 areas.'],
    emails: ['Email Notification Outbox', 'Audit every automated submission, status update, and approval email.'],
    settings: ['Cycles & Portal Settings', 'Manage application deadlines, budgets, announcements, and MP portrait.'],
    audit: ['Security & Action Audit Log', 'Immutable log of logins, document views, scoring, and approval decisions.'],
  };

  async function loadTab(tab) {
    state.currentTab = tab;
    document.querySelectorAll('.admin-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.admin-tab').forEach((t) => t.classList.toggle('hidden', t.id !== `tab-${tab}`));
    const [h, s] = tabMeta[tab] || tabMeta.overview;
    document.getElementById('tabHeading').textContent = h;
    document.getElementById('tabSubheading').textContent = s;
    syncCsvExportHref();

    try {
      if (tab === 'overview') await loadOverview();
      else if (tab === 'applications') await loadApplications();
      else if (tab === 'quotas') await loadOverview(true);
      else if (tab === 'emails') await loadEmails();
      else if (tab === 'settings') await loadSettings();
      else if (tab === 'audit') await loadAudit();
    } catch (err) {
      if (err.message !== 'Session expired') showMsg(err.message, 'error');
    }
  }

  document.querySelectorAll('.admin-nav-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => loadTab(btn.dataset.tab));
  });
  document.getElementById('jumpToQueueBtn').addEventListener('click', () => loadTab('applications'));

  // TAB 1 & 3: Overview + Quotas
  async function loadOverview(renderQuotasOnly = false) {
    const data = await api('/api/admin/overview');
    const k = data.kpis;
    state.activeCycleId = data.cycle?.id || null;

    if (!renderQuotasOnly) {
      document.getElementById('overviewKpis').innerHTML = `
        <div class="kpi-card">
          <div class="k-label">Active Cycle Apps</div>
          <div class="k-val">${k.totalApplications}</div>
          <div class="k-sub">${k.submitted} new · ${k.underReview} in review</div>
        </div>
        <div class="kpi-card">
          <div class="k-label">Approved Scholars</div>
          <div class="k-val" style="color:var(--success);">${k.approved}</div>
          <div class="k-sub">${k.waitlisted} waitlisted · ${k.changesRequested} awaiting fix</div>
        </div>
        <div class="kpi-card">
          <div class="k-label">Total Awarded (GH¢)</div>
          <div class="k-val" style="color:var(--gold-600);">${formatGhs(k.totalAwardedGhs)}</div>
          <div class="k-sub">Budget left: ${formatGhs(k.budgetRemainingGhs)}</div>
        </div>
        <div class="kpi-card">
          <div class="k-label">Electoral Reach</div>
          <div class="k-val">${k.areasWithApps}/${k.totalAreas}</div>
          <div class="k-sub">Avg CGPA (4.0): ${k.avgCgpa4 ? k.avgCgpa4.toFixed(2) : '—'}</div>
        </div>
      `;

      const statusOrder = ['submitted', 'under_review', 'changes_requested', 'waitlisted', 'approved', 'rejected'];
      const maxS = Math.max(k.totalApplications, 1);
      document.getElementById('statusChartBars').innerHTML = statusOrder
        .map((st) => {
          const cnt = data.statusBreakdown[st] || 0;
          const pct = Math.round((cnt / maxS) * 100);
          return `<div class="bar-row">
            <div class="bar-row-top"><span>${escapeHtml(STATUS_LABELS[st])}</span><span class="mono">${cnt} (${pct}%)</span></div>
            <div class="bar-track"><div class="bar-fill ${st === 'under_review' || st === 'waitlisted' ? 'gold' : ''}" style="width:${pct}%;"></div></div>
          </div>`;
        })
        .join('');

      const maxI = Math.max(...data.byInstitution.map((i) => i.count), 1);
      document.getElementById('institutionChartBars').innerHTML = data.byInstitution.length
        ? data.byInstitution
            .slice(0, 7)
            .map((i) => {
              const pct = Math.round((i.count / maxI) * 100);
              return `<div class="bar-row">
                <div class="bar-row-top"><span>${escapeHtml(i.label)}</span><span class="mono">${i.count} apps · ${i.approved} approved</span></div>
                <div class="bar-track"><div class="bar-fill" style="width:${pct}%;"></div></div>
              </div>`;
            })
            .join('')
        : '<p class="text-muted">No institution records yet.</p>';

      const gRows = data.genderBreakdown || [];
      const totalG = gRows.reduce((s, r) => s + r.count, 0) || 1;
      document.getElementById('genderChartBars').innerHTML = gRows.length
        ? gRows
            .map((g) => {
              const pct = Math.round((g.count / totalG) * 100);
              return `<div class="bar-row">
                <div class="bar-row-top"><span>${escapeHtml(g.gender)}</span><span class="mono">${g.count} (${pct}%)</span></div>
                <div class="bar-track"><div class="bar-fill ${g.gender === 'Female' ? 'gold' : ''}" style="width:${pct}%;"></div></div>
              </div>`;
            })
            .join('')
        : '<p class="text-muted">No data yet.</p>';

      const emMap = { smtp_sent: 0, queued_outbox: 0, smtp_failed: 0 };
      (data.emailStats || []).forEach((es) => { emMap[es.delivery_mode] = es.count; });
      document.getElementById('emailSummaryCards').innerHTML = `
        <div style="background:var(--success-bg);border:1px solid #a7f3d0;border-radius:10px;padding:12px;">
          <div style="font-size:0.72rem;font-weight:700;color:var(--success);text-transform:uppercase;">SMTP Sent</div>
          <div style="font-family:var(--font-serif);font-size:1.5rem;font-weight:700;color:var(--emerald-950);">${emMap.smtp_sent}</div>
        </div>
        <div style="background:var(--warning-bg);border:1px solid #fde68a;border-radius:10px;padding:12px;">
          <div style="font-size:0.72rem;font-weight:700;color:var(--warning);text-transform:uppercase;">Outbox</div>
          <div style="font-family:var(--font-serif);font-size:1.5rem;font-weight:700;color:var(--emerald-950);">${emMap.queued_outbox}</div>
        </div>
        <div style="background:var(--danger-bg);border:1px solid #fecdca;border-radius:10px;padding:12px;">
          <div style="font-size:0.72rem;font-weight:700;color:var(--danger);text-transform:uppercase;">Failed</div>
          <div style="font-family:var(--font-serif);font-size:1.5rem;font-weight:700;color:var(--emerald-950);">${emMap.smtp_failed}</div>
        </div>
      `;

      document.getElementById('recentAppsBody').innerHTML = data.recentApps
        .map(
          (r) => `<tr>
            <td class="mono">${escapeHtml(r.reference_id)}</td>
            <td><strong>${escapeHtml(r.full_name)}</strong></td>
            <td>${escapeHtml(r.institution_short)}</td>
            <td>${escapeHtml(r.electoral_area)}</td>
            <td>${formatGhs(r.amount_requested_ghs)}</td>
            <td>${statusBadgeHtml(r.status)}</td>
            <td><button class="btn btn-outline btn-sm" data-open-app="${r.id}">Review</button></td>
          </tr>`
        )
        .join('');
    }

    // Electoral areas table
    const minSlots = data.cycle?.min_slots_per_area || 7;
    document.getElementById('quotaMinLabel').textContent = String(minSlots);
    document.getElementById('quotasTableBody').innerHTML = data.electoralCoverage
      .map((ea) => {
        const pct = Math.min(Math.round((ea.approved / ea.guaranteed_slots) * 100), 100);
        return `<tr>
          <td><strong>${escapeHtml(ea.electoral_area)}</strong></td>
          <td>${ea.applications}</td>
          <td><strong>${ea.approved}</strong></td>
          <td>${ea.guaranteed_slots} slots</td>
          <td style="min-width:160px;">
            <div class="bar-track" style="height:8px;"><div class="bar-fill" style="width:${pct}%;"></div></div>
            <span class="text-muted" style="font-size:0.74rem;">${ea.remaining_slots} left to reach floor</span>
          </td>
          <td>${formatGhs(ea.awarded_ghs)}</td>
        </tr>`;
      })
      .join('');

    bindOpenAppButtons();
  }

  function getQueueFilterParams() {
    return new URLSearchParams({
      search: document.getElementById('filterSearch').value.trim(),
      status: document.getElementById('filterStatus').value,
      electoral_area: document.getElementById('filterArea').value,
      institution: document.getElementById('filterInstitution').value,
      sort: document.getElementById('filterSort').value,
    });
  }

  function syncCsvExportHref() {
    const csvBtn = document.getElementById('exportCsvBtn');
    if (!csvBtn) return;
    const q = state.currentTab === 'applications' ? getQueueFilterParams() : new URLSearchParams();
    q.delete('sort');
    const qs = q.toString();
    csvBtn.href = qs ? `/api/admin/export/csv?${qs}` : '/api/admin/export/csv';
  }

  // TAB 2: Applications Queue
  async function loadApplications() {
    const q = getQueueFilterParams();
    syncCsvExportHref();
    const data = await api(`/api/admin/applications?${q.toString()}`);
    const tbody = document.getElementById('appsTableBody');
    if (!data.applications.length) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:28px;" class="text-muted">No applications match your current filter.</td></tr>`;
      return;
    }
    tbody.innerHTML = data.applications
      .map(
        (r) => `<tr>
          <td><strong>${escapeHtml(r.full_name)}</strong><div class="mono text-muted" style="font-size:0.73rem;">${escapeHtml(r.reference_id)} · ${escapeHtml(r.program_of_study)}</div></td>
          <td>${escapeHtml(r.electoral_area)}<div class="text-muted" style="font-size:0.74rem;">${escapeHtml(r.community)}</div></td>
          <td style="white-space:nowrap;">${escapeHtml(r.institution_short)} <span class="text-muted" style="font-size:0.74rem;">L${escapeHtml(r.academic_level)}</span></td>
          <td class="mono" style="white-space:nowrap;">${escapeHtml(r.cgpa)}/${escapeHtml(r.cgpa_scale)}</td>
          <td style="white-space:nowrap;">${formatGhs(r.amount_requested_ghs)}${r.awarded_amount_ghs ? `<div style="color:var(--success);font-size:0.73rem;font-weight:700;">Award: ${formatGhs(r.awarded_amount_ghs)}</div>` : ''}</td>
          <td class="mono" style="font-size:0.78rem;white-space:nowrap;">${r.verified_doc_count}/${r.doc_count} ✓</td>
          <td class="mono" style="white-space:nowrap;">${r.total_score !== null ? `<strong>${r.total_score}</strong>/100` : '—'}</td>
          <td>${statusBadgeHtml(r.status)}</td>
          <td style="text-align:right;white-space:nowrap;"><button class="btn btn-primary btn-sm" data-open-app="${r.id}">Review</button></td>
        </tr>`
      )
      .join('');
    bindOpenAppButtons();
  }

  document.getElementById('applyFiltersBtn').addEventListener('click', loadApplications);
  document.getElementById('filterSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); loadApplications(); }
  });
  ['filterStatus', 'filterArea', 'filterInstitution', 'filterSort'].forEach((id) => {
    document.getElementById(id).addEventListener('change', loadApplications);
  });

  function bindOpenAppButtons() {
    document.querySelectorAll('[data-open-app]').forEach((btn) => {
      btn.addEventListener('click', () => openReviewModal(btn.dataset.openApp));
    });
  }

  // APPLICATION REVIEW MODAL (destroy iframe contents cleanly on close to avoid compositor bleed)
  const modal = document.getElementById('reviewModal');
  function closeReviewModal() {
    modal.classList.add('hidden');
    document.getElementById('modalBodyContent').innerHTML = '';
    state.currentApp = null;
  }
  document.getElementById('closeModalBtn').addEventListener('click', closeReviewModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeReviewModal(); });

  async function openReviewModal(appId) {
    try {
      const data = await api(`/api/admin/applications/${appId}`);
      state.currentApp = data;
      const a = data.application;
      const docs = data.documents || [];

      document.getElementById('modalRefId').textContent = `REFERENCE ID: ${a.reference_id} · SUBMITTED ${formatDateTime(a.created_at)}`;
      document.getElementById('modalAppName').textContent = a.full_name;
      document.getElementById('modalStatusBadge').innerHTML = statusBadgeHtml(a.status);

      const firstDoc = docs[0];
      const docsButtonsHtml = docs
        .map(
          (d, idx) => `<div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:${idx === 0 ? 'var(--emerald-50)' : '#fff'};">
            <div class="flex-between">
              <div>
                <strong style="font-size:0.86rem;color:var(--emerald-900);">${escapeHtml(DOC_LABELS[d.doc_type] || d.doc_type)}</strong>
                <div class="text-muted" style="font-size:0.75rem;">${escapeHtml(d.original_name)} (${formatFileSize(d.file_size)})</div>
              </div>
              ${statusBadgeHtml(d.verification_status)}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="btn btn-outline btn-sm" data-preview-doc="${d.id}" data-mime="${escapeHtml(d.mime_type)}">Preview</button>
              <a class="btn btn-outline btn-sm" href="/api/admin/documents/${d.id}?download=1">Download</a>
              <button type="button" class="btn btn-sm" style="background:var(--success-bg);color:var(--success);border:1px solid #a7f3d0;" data-doc-status="${d.id}" data-next="verified">Mark Verified</button>
              <button type="button" class="btn btn-sm" style="background:var(--danger-bg);color:var(--danger);border:1px solid #fecdca;" data-doc-status="${d.id}" data-next="needs_reupload">Flag Re-upload</button>
            </div>
          </div>`
        )
        .join('');

      const initAcad = a.score_academic ?? 20;
      const initNeed = a.score_need ?? 25;
      const initComm = a.score_community ?? 15;
      const initEquity = a.score_equity ?? 10;
      const initTotal = initAcad + initNeed + initComm + initEquity;
      const totalLabel = a.total_score !== null ? `Total: ${a.total_score}/100` : `Draft: ${initTotal}/100 (unsaved)`;

      const initialPreview = firstDoc
        ? firstDoc.mime_type === 'application/pdf'
          ? `<div class="flex-between" style="background:var(--ivory);border:1px solid var(--border);border-radius:10px 10px 0 0;padding:8px 12px;border-bottom:none;">
              <span class="text-muted" style="font-size:0.77rem;">${escapeHtml(firstDoc.original_name)}</span>
              <a class="btn btn-outline btn-sm" href="/api/admin/documents/${firstDoc.id}" target="_blank" rel="noopener">Open PDF ↗</a>
            </div>
            <iframe class="doc-preview-frame" id="docPreviewEl" style="border-radius:0 0 10px 10px;" src="/api/admin/documents/${firstDoc.id}#view=FitH"></iframe>`
          : `<img class="doc-preview-frame" id="docPreviewEl" src="/api/admin/documents/${firstDoc.id}" style="object-fit:contain;background:#f5f3ee;" alt="Document preview" />`
        : '<div class="doc-preview-frame" style="display:grid;place-items:center;">No documents uploaded</div>';

      document.getElementById('modalBodyContent').innerHTML = `
        <div class="grid-2" style="gap:20px;align-items:start;">
          <!-- Left: Profile + Documents -->
          <div style="display:grid;gap:16px;">
            <div class="summary-block">
              <h4>Applicant &amp; Academic Profile</h4>
              <div class="summary-kv">
                <div><span>Email</span><strong>${escapeHtml(a.email)}</strong></div>
                <div><span>Phone</span><strong>${escapeHtml(a.phone)}</strong></div>
                <div><span>Electoral Area</span><strong>${escapeHtml(a.electoral_area)} (${escapeHtml(a.community)})</strong></div>
                <div><span>Institution</span><strong>${escapeHtml(a.institution)}</strong></div>
                <div><span>Program</span><strong>${escapeHtml(a.program_of_study)} · Level ${escapeHtml(a.academic_level)}</strong></div>
                <div><span>Student ID</span><strong class="mono">${escapeHtml(a.student_id)}</strong></div>
                <div><span>CGPA / CWA</span><strong class="mono">${escapeHtml(a.cgpa)} / ${escapeHtml(a.cgpa_scale)}</strong></div>
                <div><span>Total / Paid Fees</span><strong>${formatGhs(a.fees_total_ghs)} / ${formatGhs(a.fees_paid_ghs)}</strong></div>
                <div><span>Amount Requested</span><strong style="color:var(--emerald-900);">${formatGhs(a.amount_requested_ghs, 2)}</strong></div>
              </div>
            </div>

            <div class="summary-block">
              <h4>Community Endorsement (Nominator)</h4>
              <div class="summary-kv">
                <div><span>Name</span><strong>${escapeHtml(a.nominator_name)}</strong></div>
                <div><span>Title / Role</span><strong>${escapeHtml(a.nominator_role)}</strong></div>
                <div><span>Phone</span><strong class="mono">${escapeHtml(a.nominator_phone)}</strong></div>
                <div><span>Community</span><strong>${escapeHtml(a.nominator_community)}</strong></div>
              </div>
            </div>

            <div class="summary-block">
              <h4>Statement of Financial Need</h4>
              <p style="margin:0;font-size:0.86rem;line-height:1.6;color:var(--ink-soft);">${escapeHtml(a.statement_of_need)}</p>
            </div>

            <div>
              <h4 style="font-size:0.82rem;text-transform:uppercase;letter-spacing:0.08em;color:var(--emerald-900);margin:0 0 8px;">Uploaded Supporting Documents (${docs.length})</h4>
              <div style="display:grid;gap:8px;">${docsButtonsHtml}</div>
            </div>
          </div>

          <!-- Right: Preview + Rubric + Decision -->
          <div style="display:grid;gap:16px;">
            <div>
              <h4 style="font-size:0.82rem;text-transform:uppercase;letter-spacing:0.08em;color:var(--emerald-900);margin:0 0 8px;">Authenticated Document Preview</h4>
              <div id="docPreviewWrap">${initialPreview}</div>
            </div>

            <form id="rubricForm" class="summary-block">
              <div class="flex-between" style="margin-bottom:10px;">
                <h4 style="margin:0;">100-Point Scoring Rubric</h4>
                <span class="mono" style="font-weight:700;color:var(--emerald-900);font-size:0.8rem;" id="rubricTotalBadge">${escapeHtml(totalLabel)}</span>
              </div>
              <div class="form-grid" style="gap:10px;">
                <div class="form-group"><label>Academic Merit (0–30)</label><input class="form-control" id="scAcademic" type="number" min="0" max="30" value="${initAcad}" /></div>
                <div class="form-group"><label>Financial Need (0–35)</label><input class="form-control" id="scNeed" type="number" min="0" max="35" value="${initNeed}" /></div>
                <div class="form-group"><label>Community Origin (0–20)</label><input class="form-control" id="scComm" type="number" min="0" max="20" value="${initComm}" /></div>
                <div class="form-group"><label>Regional Equity (0–15)</label><input class="form-control" id="scEquity" type="number" min="0" max="15" value="${initEquity}" /></div>
                <div class="form-group full"><label>Internal Committee Notes (Private)</label><textarea class="form-control" id="scNotes" style="min-height:66px;">${escapeHtml(a.reviewer_notes || '')}</textarea></div>
              </div>
              <button type="submit" class="btn btn-outline btn-sm mt-2">Save Score &amp; Notes</button>
            </form>

            <form id="decisionForm" class="card" style="border:2px solid var(--emerald-800);background:var(--emerald-50);padding:18px;">
              <h4 style="margin:0 0 10px;font-family:var(--font-serif);color:var(--emerald-950);font-size:1.08rem;">Committee Decision &amp; Automated Email</h4>
              <div class="form-grid" style="gap:10px;">
                <div class="form-group">
                  <label>Decision Status</label>
                  <select class="form-control" id="decStatus">
                    <option value="under_review" ${a.status === 'under_review' ? 'selected' : ''}>Under Review</option>
                    <option value="changes_requested" ${a.status === 'changes_requested' ? 'selected' : ''}>Request Changes / Re-upload</option>
                    <option value="waitlisted" ${a.status === 'waitlisted' ? 'selected' : ''}>Waitlisted</option>
                    <option value="approved" ${a.status === 'approved' ? 'selected' : ''}>Approve &amp; Grant Scholarship</option>
                    <option value="rejected" ${a.status === 'rejected' ? 'selected' : ''}>Not Selected</option>
                  </select>
                </div>
                <div class="form-group" id="decAmountWrap">
                  <label>Approved Award (GH¢)</label>
                  <input class="form-control" id="decAmount" type="number" min="0" max="25000" step="50" value="${a.awarded_amount_ghs || Math.min(a.amount_requested_ghs, 3000)}" />
                </div>
                <div class="form-group full">
                  <label>Message to Applicant (Included in Email &amp; Status Portal)</label>
                  <textarea class="form-control" id="decFeedback" style="min-height:76px;" placeholder="e.g., Congratulations! Your documents were verified and your award has been approved.">${escapeHtml(a.applicant_feedback || '')}</textarea>
                </div>
              </div>
              <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;margin:12px 0;">
                <input type="checkbox" id="decSendEmail" checked />
                <span>Send automated HTML email notification to <strong>${escapeHtml(a.email)}</strong></span>
              </label>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline btn-sm" id="previewDecisionEmailBtn">Preview Email HTML</button>
                <button type="submit" class="btn btn-primary" id="saveDecisionBtn">Save Decision &amp; Notify →</button>
              </div>
            </form>
          </div>
        </div>
      `;

      modal.classList.remove('hidden');

      // Live preview switching for docs
      modal.querySelectorAll('[data-preview-doc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const wrap = document.getElementById('docPreviewWrap');
          const mime = btn.dataset.mime;
          const url = `/api/admin/documents/${btn.dataset.previewDoc}`;
          wrap.innerHTML = mime === 'application/pdf'
            ? `<div class="flex-between" style="background:var(--ivory);border:1px solid var(--border);border-radius:10px 10px 0 0;padding:8px 12px;border-bottom:none;">
                <span class="text-muted" style="font-size:0.77rem;">Authenticated PDF View</span>
                <a class="btn btn-outline btn-sm" href="${url}" target="_blank" rel="noopener">Open PDF ↗</a>
              </div>
              <iframe class="doc-preview-frame" style="border-radius:0 0 10px 10px;" src="${url}#view=FitH"></iframe>`
            : `<img class="doc-preview-frame" src="${url}" style="object-fit:contain;background:#f5f3ee;" alt="Document preview" />`;
        });
      });

      // Document verification buttons (prompt note when flagging re-upload + refresh table)
      modal.querySelectorAll('[data-doc-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            let note = '';
            if (btn.dataset.next === 'needs_reupload') {
              const entered = window.prompt('Optional note explaining what the applicant should re-upload (shown on Status Tracker):', 'Please upload a clearer, legible scan.');
              if (entered === null) return;
              note = entered.trim();
            }
            await api(`/api/admin/documents/${btn.dataset.docStatus}`, {
              method: 'PATCH',
              body: JSON.stringify({ verification_status: btn.dataset.next, verification_note: note }),
            });
            showMsg(`Document marked as ${STATUS_LABELS[btn.dataset.next]}.`);
            await openReviewModal(a.id);
            if (state.currentTab === 'applications') loadApplications();
          } catch (ex) { showMsg(ex.message, 'error'); }
        });
      });

      // Rubric live total
      const updateRubricTotal = () => {
        const total = ['scAcademic', 'scNeed', 'scComm', 'scEquity']
          .reduce((sum, id) => sum + (parseInt(document.getElementById(id).value, 10) || 0), 0);
        document.getElementById('rubricTotalBadge').textContent = `Total: ${total}/100`;
      };
      ['scAcademic', 'scNeed', 'scComm', 'scEquity'].forEach((id) => {
        document.getElementById(id).addEventListener('input', updateRubricTotal);
      });

      document.getElementById('rubricForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await api(`/api/admin/applications/${a.id}/score`, {
            method: 'PATCH',
            body: JSON.stringify({
              score_academic: document.getElementById('scAcademic').value,
              score_need: document.getElementById('scNeed').value,
              score_community: document.getElementById('scComm').value,
              score_equity: document.getElementById('scEquity').value,
              reviewer_notes: document.getElementById('scNotes').value,
            }),
          });
          showMsg(`Score saved (${res.total_score}/100).`);
          if (state.currentTab === 'applications') loadApplications();
        } catch (ex) { showMsg(ex.message, 'error'); }
      });

      // Toggle award amount enabled/visibility based on status
      const toggleAmt = () => {
        const isApproved = document.getElementById('decStatus').value === 'approved';
        const decAmtInput = document.getElementById('decAmount');
        decAmtInput.disabled = !isApproved;
        document.getElementById('decAmountWrap').style.opacity = isApproved ? '1' : '0.45';
      };
      document.getElementById('decStatus').addEventListener('change', toggleAmt);
      toggleAmt();

      // Preview email HTML
      document.getElementById('previewDecisionEmailBtn').addEventListener('click', async () => {
        try {
          const prev = await api(`/api/admin/applications/${a.id}/email-preview`, {
            method: 'POST',
            body: JSON.stringify({
              status: document.getElementById('decStatus').value,
              awarded_amount_ghs: document.getElementById('decAmount').value,
              applicant_feedback: document.getElementById('decFeedback').value,
            }),
          });
          openEmailPreview(prev.subject, prev.html);
        } catch (ex) { showMsg(ex.message, 'error'); }
      });

      // Commit decision & send email
      document.getElementById('decisionForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const saveBtn = document.getElementById('saveDecisionBtn');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving…';
        try {
          const status = document.getElementById('decStatus').value;
          const res = await api(`/api/admin/applications/${a.id}/decision`, {
            method: 'POST',
            body: JSON.stringify({
              status,
              awarded_amount_ghs: status === 'approved' ? Number(document.getElementById('decAmount').value) : undefined,
              applicant_feedback: document.getElementById('decFeedback').value,
              reviewer_notes: document.getElementById('scNotes').value,
              send_email: document.getElementById('decSendEmail').checked,
            }),
          });
          closeReviewModal();
          const emMsg = res.emailResult
            ? res.emailResult.deliveryMode === 'smtp_sent'
              ? ' Email sent via live SMTP.'
              : ' Email logged in Demo Outbox (inspect under Email Outbox tab).'
            : '';
          showMsg(`Application ${a.reference_id} updated to ${STATUS_LABELS[status]}.${emMsg}`);
          await loadTab(state.currentTab);
        } catch (ex) {
          showMsg(ex.message, 'error');
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Decision & Notify →';
        }
      });
    } catch (ex) {
      showMsg(ex.message, 'error');
    }
  }

  // Email preview modal
  const emailModal = document.getElementById('emailPreviewModal');
  function closeEmailPreview() {
    emailModal.classList.add('hidden');
    document.getElementById('emailPreviewFrame').srcdoc = '';
  }
  document.getElementById('closeEmailModalBtn').addEventListener('click', closeEmailPreview);
  emailModal.addEventListener('click', (e) => { if (e.target === emailModal) closeEmailPreview(); });
  function openEmailPreview(subject, html) {
    document.getElementById('emailPreviewSubject').textContent = subject;
    document.getElementById('emailPreviewFrame').srcdoc = html;
    emailModal.classList.remove('hidden');
  }

  // TAB 4: Emails
  async function loadEmails() {
    const q = new URLSearchParams({
      search: document.getElementById('emailSearch').value.trim(),
      mode: document.getElementById('emailModeFilter').value,
    });
    const data = await api(`/api/admin/emails?${q.toString()}`);
    const notice = document.getElementById('emailModeNotice');
    if (data.smtpConfigured) {
      notice.className = 'alert alert-success';
      notice.textContent = 'Live SMTP is configured and actively delivering real emails to applicants.';
    } else {
      notice.className = 'alert alert-warning';
      notice.innerHTML = 'Running in <strong>Safe Demo Outbox Mode</strong>: every automated email is generated, rendered, and archived here for inspection. Add <code>SMTP_HOST</code>, <code>SMTP_USER</code>, and <code>SMTP_PASS</code> to <code>.env</code> to send live emails.';
    }

    document.getElementById('emailsTableBody').innerHTML = data.emails
      .map((em) => {
        const badgeClass = em.delivery_mode === 'smtp_sent' ? 'status-approved' : em.delivery_mode === 'smtp_failed' ? 'status-rejected' : 'status-under_review';
        const badgeLabel = em.delivery_mode === 'smtp_sent' ? 'SMTP Sent' : em.delivery_mode === 'smtp_failed' ? 'Failed' : 'Outbox Preview';
        return `<tr>
          <td style="font-size:0.76rem;white-space:nowrap;">${escapeHtml(formatDateTime(em.created_at))}<div class="mono text-muted" style="font-size:0.71rem;">${escapeHtml(em.reference_id || '—')}</div></td>
          <td><strong>${escapeHtml(em.recipient_name)}</strong><div class="text-muted" style="font-size:0.74rem;word-break:break-word;">${escapeHtml(em.recipient_email)}</div></td>
          <td style="max-width:250px;"><strong>${escapeHtml(em.subject)}</strong><div class="mono text-muted" style="font-size:0.71rem;">${escapeHtml(em.template_type)}</div></td>
          <td><span class="status-badge ${badgeClass}">${badgeLabel}</span></td>
          <td style="text-align:right;white-space:nowrap;">
            <button class="btn btn-outline btn-sm" data-email-idx="${em.id}">Preview</button>
            <button class="btn btn-outline btn-sm" data-email-resend="${em.id}">Resend</button>
          </td>
        </tr>`;
      })
      .join('');

    const byId = new Map(data.emails.map((e) => [String(e.id), e]));
    document.querySelectorAll('[data-email-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const em = byId.get(b.dataset.emailIdx);
        if (em) openEmailPreview(em.subject, em.html_body);
      });
    });
    document.querySelectorAll('[data-email-resend]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const r = await api(`/api/admin/emails/${b.dataset.emailResend}/resend`, { method: 'POST' });
          showMsg(`Email processed (${r.result.deliveryMode}).`);
          loadEmails();
        } catch (ex) { showMsg(ex.message, 'error'); }
      });
    });
  }
  document.getElementById('emailRefreshBtn').addEventListener('click', loadEmails);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!emailModal.classList.contains('hidden')) closeEmailPreview();
    else if (!modal.classList.contains('hidden')) closeReviewModal();
  });

  // TAB 5: Settings (Cycles + Announcement + Portrait + Staff Users)
  async function loadSettings() {
    const [cyclesData, settingsData, usersData, tmData] = await Promise.all([
      api('/api/admin/cycles'),
      api('/api/admin/settings'),
      api('/api/admin/users'),
      api('/api/admin/testimonials'),
    ]);
    const active = cyclesData.cycles.find((c) => c.is_active) || cyclesData.cycles[0];
    if (active) {
      document.getElementById('cycleIdInput').value = active.id;
      document.getElementById('cycleNameInput').value = active.name;
      document.getElementById('cycleYearInput').value = active.academic_year;
      document.getElementById('cycleStatusInput').value = active.status;
      document.getElementById('cycleDeadlineInput').value = active.deadline;
      document.getElementById('cycleBudgetInput').value = active.budget_ghs;
      document.getElementById('cycleSlotsInput').value = active.target_slots;
      document.getElementById('cycleMinSlotsInput').value = active.min_slots_per_area;
      document.getElementById('cycleVenueInput').value = active.disbursement_venue;
    }
    document.getElementById('announcementInput').value = settingsData.portal_announcement || '';

    document.getElementById('cyclesListBody').innerHTML = cyclesData.cycles
      .map(
        (c) => `<tr>
          <td><strong>${escapeHtml(c.name)}</strong><div class="text-muted" style="font-size:0.74rem;">${escapeHtml(c.academic_year)} · Deadline ${escapeHtml(formatDate(c.deadline))}</div></td>
          <td>${c.is_active ? '<span class="status-badge status-approved">Active</span>' : statusBadgeHtml(c.status)}</td>
          <td class="mono">${c.app_count} (${c.approved_count} ✓)</td>
          <td style="text-align:right;white-space:nowrap;">${
            c.is_active
              ? '<span class="text-muted" style="font-size:0.76rem;">Current</span>'
              : `<button type="button" class="btn btn-outline btn-sm" data-activate-cycle="${c.id}">Activate</button>`
          }</td>
        </tr>`
      )
      .join('');

    document.querySelectorAll('[data-activate-cycle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/cycles/${btn.dataset.activateCycle}/activate`, { method: 'POST' });
          showMsg('Active scholarship cycle switched.');
          loadSettings();
        } catch (ex) { showMsg(ex.message, 'error'); }
      });
    });

    document.getElementById('usersListBody').innerHTML = (usersData.users || [])
      .map(
        (u) => `<tr>
          <td><strong>${escapeHtml(u.name)}</strong><div class="text-muted" style="font-size:0.74rem;">${escapeHtml(u.email)}</div></td>
          <td style="font-size:0.78rem;">${u.role === 'super_admin' ? 'Super Admin' : 'Reviewer'}</td>
          <td>${u.is_active ? '<span class="status-badge status-approved">Active</span>' : '<span class="status-badge status-rejected">Disabled</span>'}</td>
          <td style="text-align:right;white-space:nowrap;">${
            u.id === state.user.id
              ? '<span class="text-muted" style="font-size:0.76rem;">You</span>'
              : `<button type="button" class="btn btn-outline btn-sm" data-toggle-user="${u.id}" data-active="${u.is_active ? '0' : '1'}">${u.is_active ? 'Disable' : 'Enable'}</button>`
          }</td>
        </tr>`
      )
      .join('');

    document.querySelectorAll('[data-toggle-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/users/${btn.dataset.toggleUser}`, {
            method: 'PATCH',
            body: JSON.stringify({ is_active: btn.dataset.active === '1' }),
          });
          showMsg('Staff account status updated.');
          loadSettings();
        } catch (ex) { showMsg(ex.message, 'error'); }
      });
    });

    // Beneficiary Reviews table
    const tmBody = document.getElementById('testimonialsListBody');
    if (tmBody) {
      tmBody.innerHTML = (tmData.testimonials || [])
        .map(
          (t) => `<tr>
            <td style="min-width:190px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <div class="review-avatar" style="width:36px;height:36px;font-size:0.78rem;">${
                  t.photo_url ? `<img src="${escapeHtml(t.photo_url)}" alt="" />` : escapeHtml((t.full_name || 'S').slice(0, 2).toUpperCase())
                }</div>
                <div>
                  <strong>${escapeHtml(t.full_name)}</strong>
                  <div class="text-muted" style="font-size:0.73rem;">${escapeHtml(t.institution)} · ${escapeHtml(t.electoral_area)}</div>
                </div>
              </div>
            </td>
            <td style="max-width:300px;font-size:0.8rem;">${escapeHtml(t.quote)}</td>
            <td>${t.is_sample ? '<span class="status-badge status-under_review">Sample</span>' : '<span class="status-badge status-approved">Verified</span>'}</td>
            <td style="text-align:right;white-space:nowrap;">
              <button type="button" class="btn btn-outline btn-sm" data-tm-toggle="${t.id}" data-pub="${t.is_published ? '0' : '1'}">${t.is_published ? 'Hide' : 'Publish'}</button>
              <button type="button" class="btn btn-outline btn-sm" style="color:var(--danger);" data-tm-del="${t.id}">Delete</button>
            </td>
          </tr>`
        )
        .join('');

      tmBody.querySelectorAll('[data-tm-toggle]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await api(`/api/admin/testimonials/${b.dataset.tmToggle}`, {
              method: 'PATCH',
              body: JSON.stringify({ is_published: b.dataset.pub === '1' }),
            });
            showMsg('Beneficiary story visibility updated.');
            loadSettings();
          } catch (ex) { showMsg(ex.message, 'error'); }
        });
      });

      tmBody.querySelectorAll('[data-tm-del]').forEach((b) => {
        b.addEventListener('click', async () => {
          if (!window.confirm('Delete this beneficiary review?')) return;
          try {
            await api(`/api/admin/testimonials/${b.dataset.tmDel}`, { method: 'DELETE' });
            showMsg('Beneficiary review removed.');
            loadSettings();
          } catch (ex) { showMsg(ex.message, 'error'); }
        });
      });
    }
  }

  document.getElementById('newTestimonialForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('full_name', document.getElementById('tmName').value.trim());
    fd.append('institution', document.getElementById('tmInst').value.trim());
    fd.append('program', document.getElementById('tmProgram').value.trim());
    fd.append('electoral_area', document.getElementById('tmArea').value.trim());
    fd.append('phase_label', document.getElementById('tmPhase').value.trim() || 'Phase 2 (2026)');
    fd.append('award_label', document.getElementById('tmAward').value.trim());
    fd.append('quote', document.getElementById('tmQuote').value.trim());
    fd.append('is_sample', 'false');
    fd.append('is_published', 'true');
    const photo = document.getElementById('tmPhoto').files?.[0];
    if (photo) fd.append('photo', photo);
    try {
      await api('/api/admin/testimonials', { method: 'POST', body: fd });
      document.getElementById('newTestimonialForm').reset();
      document.getElementById('tmPhase').value = 'Phase 2 (2026)';
      showMsg('Verified beneficiary review added to the homepage carousel!');
      loadSettings();
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  document.getElementById('toggleNewCycleBtn').addEventListener('click', () => {
    document.getElementById('newCycleForm').classList.toggle('hidden');
  });

  document.getElementById('newCycleForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/cycles', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('ncName').value.trim(),
          phase_label: document.getElementById('ncPhase').value.trim(),
          academic_year: document.getElementById('ncYear').value.trim(),
          deadline: document.getElementById('ncDeadline').value,
          budget_ghs: Number(document.getElementById('ncBudget').value),
          target_slots: Number(document.getElementById('ncSlots').value),
          min_slots_per_area: 7,
          set_active: document.getElementById('ncSetActive').checked,
        }),
      });
      document.getElementById('newCycleForm').reset();
      document.getElementById('newCycleForm').classList.add('hidden');
      showMsg('New scholarship cycle created.');
      loadSettings();
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  document.getElementById('newUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('nuName').value.trim(),
          email: document.getElementById('nuEmail').value.trim(),
          password: document.getElementById('nuPassword').value,
          role: document.getElementById('nuRole').value,
        }),
      });
      document.getElementById('newUserForm').reset();
      showMsg('New committee member account created.');
      loadSettings();
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  document.getElementById('cycleSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cycleIdInput').value;
    try {
      await api(`/api/admin/cycles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: document.getElementById('cycleNameInput').value.trim(),
          academic_year: document.getElementById('cycleYearInput').value.trim(),
          status: document.getElementById('cycleStatusInput').value,
          deadline: document.getElementById('cycleDeadlineInput').value,
          budget_ghs: Number(document.getElementById('cycleBudgetInput').value),
          target_slots: Number(document.getElementById('cycleSlotsInput').value),
          min_slots_per_area: Number(document.getElementById('cycleMinSlotsInput').value),
          disbursement_venue: document.getElementById('cycleVenueInput').value.trim(),
        }),
      });
      showMsg('Cycle settings updated successfully.');
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  document.getElementById('announcementForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ portal_announcement: document.getElementById('announcementInput').value.trim() }),
      });
      showMsg('Public homepage announcement updated.');
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  document.getElementById('portraitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('portraitFile').files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('portrait', file);
    try {
      await api('/api/admin/settings/portrait', { method: 'POST', body: fd });
      showMsg('Official MP portrait uploaded and live on the homepage.');
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  document.getElementById('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: document.getElementById('currPass').value,
          newPassword: document.getElementById('newPass').value,
        }),
      });
      document.getElementById('passwordForm').reset();
      showMsg('Password changed securely.');
    } catch (ex) { showMsg(ex.message, 'error'); }
  });

  // TAB 6: Audit Log
  async function loadAudit() {
    const data = await api('/api/admin/audit');
    document.getElementById('auditTableBody').innerHTML = data.logs
      .map(
        (l) => `<tr>
          <td style="font-size:0.78rem;white-space:nowrap;">${escapeHtml(formatDateTime(l.created_at))}</td>
          <td>${escapeHtml(l.actor_email)}</td>
          <td class="mono" style="font-size:0.78rem;"><strong>${escapeHtml(l.action)}</strong></td>
          <td style="font-size:0.8rem;">${escapeHtml(l.entity_type)} ${l.entity_id ? `(${escapeHtml(l.entity_id)})` : ''}</td>
          <td class="mono text-muted" style="font-size:0.74rem;max-width:280px;word-break:break-word;">${escapeHtml(l.details_json || '—')}</td>
          <td class="mono" style="font-size:0.75rem;">${escapeHtml(l.ip_address || '—')}</td>
        </tr>`
      )
      .join('');
  }

  initSession();
});
