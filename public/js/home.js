document.addEventListener('DOMContentLoaded', async () => {
  const { escapeHtml, formatGhs, formatDate, fetchPublicConfig, initMobileNav, brandLogoSvg } = window.WSF;
  initMobileNav();

  try {
    const data = await fetchPublicConfig();

    // Active cycle hero card
    const c = data.activeCycle;
    if (c) {
      document.getElementById('heroCyclePhase').textContent = `${c.phase_label} · Active Cycle`;
      document.getElementById('heroCycleName').textContent = c.name;
      document.getElementById('heroAcademicYear').textContent = c.academic_year;
      const st = document.getElementById('heroCycleStatus');
      st.textContent = c.status.toUpperCase();
      st.style.color = c.status === 'open' ? '#86EFAC' : '#FCA5A5';
      document.getElementById('heroDeadline').textContent = formatDate(c.deadline);
      document.getElementById('heroMinSlots').textContent = `${c.min_slots_per_area} Slots`;
    }
    document.getElementById('heroLiveApps').textContent = `${data.stats.currentCycleApplications} submitted`;

    // Impact stats
    document.getElementById('statTotalScholars').textContent = data.stats.historicalBeneficiaries.toLocaleString();
    document.getElementById('statTotalDisbursed').textContent = `${formatGhs(data.stats.historicalDisbursedGhs)}+`;
    document.getElementById('statElectoralAreas').textContent = String(data.stats.electoralAreas);

    // Official MP Portrait (both biography frame and top-right hero logo)
    if (data.mpPortraitUrl) {
      const img = document.getElementById('mpPortraitImg');
      if (img) img.src = data.mpPortraitUrl;
      const heroLogo = document.getElementById('heroMpLogoImg');
      if (heroLogo) heroLogo.src = data.mpPortraitUrl;
      const hint = document.getElementById('portraitHint');
      if (hint) hint.textContent = 'Official portrait — Hon. Dr. Abdul Kabiru Tiah Mahama (courtesy of Parliament of Ghana).';
    }

    // MP Profile
    const mp = data.mpProfile;
    document.getElementById('mpFullName').textContent = mp.fullName;
    document.getElementById('mpShortTitle').textContent = mp.shortTitle;

    document.getElementById('mpBioParagraphs').innerHTML = mp.biography
      .map((p) => `<p style="margin:0;">${escapeHtml(p)}</p>`)
      .join('');

    document.getElementById('mpEducationTimeline').innerHTML = mp.education
      .map(
        (ed) => `<div class="timeline-item">
          <div class="timeline-year">${escapeHtml(ed.year)}</div>
          <div class="timeline-title">${escapeHtml(ed.qualification)}</div>
          <div class="timeline-sub">${escapeHtml(ed.institution)}</div>
        </div>`
      )
      .join('');

    document.getElementById('mpCareerTimeline').innerHTML = mp.career
      .map(
        (cr) => `<div class="timeline-item">
          <div class="timeline-year">${escapeHtml(cr.period)}</div>
          <div class="timeline-title">${escapeHtml(cr.role)}</div>
          <div class="timeline-sub">${escapeHtml(cr.org)}</div>
        </div>`
      )
      .join('');

    // Constituency details
    const info = data.constituencyInfo;
    document.getElementById('economyList').innerHTML = info.economy
      .map(
        (item) => `<div>
          <strong style="color:var(--emerald-900);display:block;font-size:0.95rem;">${escapeHtml(item.title)}</strong>
          <span style="font-size:0.88rem;color:var(--muted);">${escapeHtml(item.detail)}</span>
        </div>`
      )
      .join('');

    document.getElementById('languagesChips').innerHTML = info.languages
      .map((lang) => `<span class="chip">${escapeHtml(lang)}</span>`)
      .join('');

    const major = new Set(['Walewale Central', 'Wungu', 'Nasia', 'Gbimsi', 'Janga', 'Kparigu', 'Wulugu', 'Kpasenkpe', 'Duu', 'Tinguri']);
    document.getElementById('electoralAreasCloud').innerHTML = data.electoralAreas
      .map((area) => `<span class="area-pill ${major.has(area) ? 'highlight' : ''}">${escapeHtml(area)}</span>`)
      .join('');

    document.getElementById('boundariesList').innerHTML = info.boundaries
      .map(
        (b) => `<div style="display:flex;gap:12px;align-items:flex-start;padding:10px 12px;background:var(--ivory);border:1px solid var(--border);border-radius:9px;">
          <span style="min-width:58px;font-family:var(--font-mono);font-size:0.75rem;font-weight:700;color:var(--gold-700);background:var(--gold-100);padding:3px 7px;border-radius:5px;text-align:center;">${escapeHtml(b.dir)}</span>
          <span style="font-size:0.88rem;color:var(--ink-soft);">${escapeHtml(b.label)}</span>
        </div>`
      )
      .join('');

    // Required documents checklist cards
    const icons = {
      admission_letter: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>`,
      fee_evidence: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>`,
      nomination_letter: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/></svg>`,
      academic_transcript: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
    };
    document.getElementById('docsChecklistGrid').innerHTML = data.docTypes
      .map(
        (doc) => `<div class="card card-hover doc-card ${doc.required ? '' : 'optional'}">
          <div class="doc-icon">${icons[doc.key] || ''}</div>
          <span style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${doc.required ? 'var(--emerald-800)' : 'var(--gold-700)'};">
            ${doc.required ? 'Mandatory Document' : 'Optional Attachment'}
          </span>
          <h3 style="font-family:var(--font-serif);font-size:1.08rem;margin:0;color:var(--emerald-950);">${escapeHtml(doc.label)}</h3>
          <p style="font-size:0.86rem;color:var(--muted);margin:0;">${escapeHtml(doc.description)}</p>
          <span style="font-family:var(--font-mono);font-size:0.74rem;color:var(--subtle);margin-top:auto;">PDF · JPG · PNG (Max ${data.maxFileSizeMb} MB)</span>
        </div>`
      )
      .join('');
  } catch (err) {
    console.error('[HOME_INIT_ERROR]', err);
  }
});
