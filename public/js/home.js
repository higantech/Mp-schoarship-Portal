document.addEventListener('DOMContentLoaded', async () => {
  const { escapeHtml, formatGhs, formatDate, fetchPublicConfig, initMobileNav } = window.WSF;
  initMobileNav();

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const setHtml = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };

  // Start Hero Background Carousel immediately on Home
  initHeroCarousel();
  // Start MP Portrait Switcher on About MP page
  initMpPortraitGallery();

  try {
    const data = await fetchPublicConfig();

    // Active cycle hero card (Home)
    const c = data.activeCycle;
    if (c) {
      setText('heroCyclePhase', `${c.phase_label} · Active Cycle`);
      setText('heroCycleName', c.name);
      setText('heroAcademicYear', c.academic_year);
      const st = document.getElementById('heroCycleStatus');
      if (st) {
        st.textContent = c.status.toUpperCase();
        st.style.color = c.status === 'open' ? '#86EFAC' : '#FCA5A5';
      }
      setText('heroDeadline', formatDate(c.deadline));
      setText('heroMinSlots', `${c.min_slots_per_area} Slots`);
    }
    setText('heroLiveApps', `${data.stats.currentCycleApplications} submitted`);

    // Impact stats (Home / Impact)
    setText('statTotalScholars', data.stats.historicalBeneficiaries.toLocaleString());
    setText('statTotalDisbursed', `${formatGhs(data.stats.historicalDisbursedGhs)}+`);
    setText('statElectoralAreas', String(data.stats.electoralAreas));

    // Official MP Portrait (wherever present)
    if (data.mpPortraitUrl) {
      ['heroMpLogoImg', 'patronQuoteImg'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.src = data.mpPortraitUrl;
      });
      // Only override primary portrait slot if an admin uploaded a custom portrait photo
      const isCustomPortrait = !data.mpPortraitUrl.startsWith('/images/dr-kabiru-mp.jpg');
      if (isCustomPortrait) {
        const mainPortrait = document.getElementById('mpPortraitImg');
        if (mainPortrait) mainPortrait.src = data.mpPortraitUrl;
        const firstThumb = document.querySelector('#mpPortraitThumbs .portrait-thumb');
        if (firstThumb) {
          firstThumb.dataset.src = data.mpPortraitUrl;
          const thumbImg = firstThumb.querySelector('img');
          if (thumbImg) thumbImg.src = data.mpPortraitUrl;
        }
      }
      setText('portraitHint', 'Official portraits — Hon. Dr. Abdul Kabiru Tiah Mahama (Parliament of Ghana).');
    }

    // MP Profile (/about-mp)
    const mp = data.mpProfile;
    if (mp && document.getElementById('mpBioParagraphs')) {
      setText('mpFullName', mp.fullName);
      setText('mpShortTitle', mp.shortTitle);
      setHtml('mpBioParagraphs', mp.biography.map((p) => `<p style="margin:0;">${escapeHtml(p)}</p>`).join(''));
      setHtml(
        'mpEducationTimeline',
        mp.education
          .map(
            (ed) => `<div class="timeline-item">
              <div class="timeline-year">${escapeHtml(ed.year)}</div>
              <div class="timeline-title">${escapeHtml(ed.qualification)}</div>
              <div class="timeline-sub">${escapeHtml(ed.institution)}</div>
            </div>`
          )
          .join('')
      );
      setHtml(
        'mpCareerTimeline',
        mp.career
          .map(
            (cr) => `<div class="timeline-item">
              <div class="timeline-year">${escapeHtml(cr.period)}</div>
              <div class="timeline-title">${escapeHtml(cr.role)}</div>
              <div class="timeline-sub">${escapeHtml(cr.org)}</div>
            </div>`
          )
          .join('')
      );
    }

    // Constituency details (/walewale)
    const info = data.constituencyInfo;
    if (info && document.getElementById('economyList')) {
      setHtml(
        'economyList',
        info.economy
          .map(
            (item) => `<div>
              <strong style="color:var(--emerald-900);display:block;font-size:0.95rem;">${escapeHtml(item.title)}</strong>
              <span style="font-size:0.88rem;color:var(--muted);">${escapeHtml(item.detail)}</span>
            </div>`
          )
          .join('')
      );
      setHtml('languagesChips', info.languages.map((lang) => `<span class="chip">${escapeHtml(lang)}</span>`).join(''));
    }

    if (document.getElementById('electoralAreasCloud')) {
      const major = new Set(['Walewale Central', 'Wungu', 'Nasia', 'Gbimsi', 'Janga', 'Kparigu', 'Wulugu', 'Kpasenkpe', 'Duu', 'Tinguri']);
      setHtml(
        'electoralAreasCloud',
        data.electoralAreas
          .map((area) => `<span class="area-pill ${major.has(area) ? 'highlight' : ''}">${escapeHtml(area)}</span>`)
          .join('')
      );
    }

    if (info && document.getElementById('boundariesList')) {
      setHtml(
        'boundariesList',
        info.boundaries
          .map(
            (b) => `<div style="display:flex;gap:12px;align-items:flex-start;padding:10px 12px;background:var(--ivory);border:1px solid var(--border);border-radius:9px;">
              <span style="min-width:58px;font-family:var(--font-mono);font-size:0.75rem;font-weight:700;color:var(--gold-700);background:var(--gold-100);padding:3px 7px;border-radius:5px;text-align:center;">${escapeHtml(b.dir)}</span>
              <span style="font-size:0.88rem;color:var(--ink-soft);">${escapeHtml(b.label)}</span>
            </div>`
          )
          .join('')
      );
    }

    // Required documents checklist cards (/requirements)
    if (document.getElementById('docsChecklistGrid')) {
      const icons = {
        admission_letter: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>`,
        fee_evidence: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>`,
        nomination_letter: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/></svg>`,
        academic_transcript: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
      };
      setHtml(
        'docsChecklistGrid',
        data.docTypes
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
          .join('')
      );
    }

    // Gallery Carousel (/impact)
    if (document.getElementById('galleryTrack')) {
      initGalleryCarousel(data.gallerySlides || []);
    }

    // Beneficiary Reviews Carousel & Grid (/stories)
    if (document.getElementById('reviewsTrack')) {
      initReviewsCarousel(data.testimonials || []);
    }
    if (document.getElementById('reviewsFullGrid')) {
      const grid = document.getElementById('reviewsFullGrid');
      const items = data.testimonials || [];
      grid.innerHTML = items
        .map((t) => {
          const avatarHtml = t.photo_url
            ? `<img src="${escapeHtml(t.photo_url)}" alt="${escapeHtml(t.full_name)}" />`
            : escapeHtml(initialsOf(t.full_name));
          return `<article class="review-card">
            <div class="review-head">
              <div class="review-avatar">${avatarHtml}</div>
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong style="color:var(--emerald-950);font-size:0.97rem;">${escapeHtml(t.full_name)}</strong>
                  ${t.is_sample ? '<span class="review-sample-tag">Sample</span>' : ''}
                </div>
                <div style="font-size:0.8rem;color:var(--emerald-800);font-weight:600;">${escapeHtml(t.institution)}</div>
                <div style="font-size:0.75rem;color:var(--muted);">${escapeHtml(t.program)}</div>
              </div>
            </div>
            <div class="review-stars">${escapeHtml(t.phase_label)}${t.award_label ? ` · ${escapeHtml(t.award_label)}` : ''}</div>
            <p class="review-quote">“${escapeHtml(t.quote)}”</p>
            <div class="review-meta">
              <span><strong>Area:</strong> ${escapeHtml(t.electoral_area)}</span>
              <span style="color:var(--emerald-800);font-weight:600;">${t.is_sample ? 'Demo Entry' : '✓ Verified Scholar'}</span>
            </div>
          </article>`;
        })
        .join('');
    }
  } catch (err) {
    console.error('[PAGE_INIT_ERROR]', err);
  }

  function initMpPortraitGallery() {
    const imgEl = document.getElementById('mpPortraitImg');
    const thumbs = Array.from(document.querySelectorAll('#mpPortraitThumbs .portrait-thumb'));
    const container = document.getElementById('mpPortraitCarousel');
    const prevBtn = document.getElementById('mpPortraitPrevBtn');
    const nextBtn = document.getElementById('mpPortraitNextBtn');
    const counterEl = document.getElementById('mpPortraitCounter');
    const hintEl = document.getElementById('portraitHint');
    if (!imgEl || !thumbs.length) return;

    let idx = 0;
    let timer = null;
    let switchTimeout = null;

    function show(nextIdx) {
      idx = (nextIdx + thumbs.length) % thumbs.length;
      const t = thumbs[idx];
      const nextSrc = t.dataset.src;
      const nextPos = t.dataset.pos || 'center 12%';
      const nextAlt = t.dataset.alt || 'Hon. Dr. Abdul Kabiru Tiah Mahama';
      const nextCaption = t.dataset.caption || '';

      thumbs.forEach((btn, i) => {
        const active = i === idx;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      if (counterEl) counterEl.textContent = `${idx + 1} / ${thumbs.length}`;
      if (hintEl && nextCaption) hintEl.textContent = nextCaption;

      if (switchTimeout) clearTimeout(switchTimeout);
      imgEl.classList.add('is-switching');
      switchTimeout = setTimeout(() => {
        if (nextSrc) imgEl.src = nextSrc;
        imgEl.style.objectPosition = nextPos;
        imgEl.alt = nextAlt;
        imgEl.classList.remove('is-switching');
      }, 150);
    }

    function start() {
      stop();
      timer = setInterval(() => show(idx + 1), 6000);
    }
    function stop() {
      if (timer) clearInterval(timer);
      timer = null;
    }

    thumbs.forEach((btn, i) => btn.addEventListener('click', () => { show(i); start(); }));
    if (prevBtn) prevBtn.addEventListener('click', () => { show(idx - 1); start(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { show(idx + 1); start(); });
    if (container) {
      container.addEventListener('mouseenter', stop);
      container.addEventListener('mouseleave', start);
      let startX = null;
      container.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
      container.addEventListener('touchend', (e) => {
        if (startX === null) return;
        const dx = e.changedTouches[0].clientX - startX;
        if (Math.abs(dx) > 40) { show(dx < 0 ? idx + 1 : idx - 1); start(); }
        startX = null;
      });
    }
    start();
  }

  function initHeroCarousel() {
    const slides = Array.from(document.querySelectorAll('#heroCarousel .hero-slide'));
    const dotsWrap = document.getElementById('heroDots');
    const captionEl = document.getElementById('heroSlideCaption');
    const prevBtn = document.getElementById('heroPrevBtn');
    const nextBtn = document.getElementById('heroNextBtn');
    const heroSection = document.getElementById('heroSection');
    if (!slides.length || !dotsWrap) return;

    let idx = 0;
    let timer = null;

    dotsWrap.innerHTML = slides
      .map((_, i) => `<button type="button" class="carousel-dot ${i === 0 ? 'active' : ''}" aria-label="Show hero image ${i + 1}"></button>`)
      .join('');
    const dots = Array.from(dotsWrap.querySelectorAll('.carousel-dot'));

    function show(nextIdx) {
      idx = (nextIdx + slides.length) % slides.length;
      slides.forEach((s, i) => s.classList.toggle('active', i === idx));
      dots.forEach((d, i) => d.classList.toggle('active', i === idx));
      if (captionEl) captionEl.textContent = slides[idx].dataset.caption || '';
    }

    function start() {
      stop();
      timer = setInterval(() => show(idx + 1), 5200);
    }
    function stop() {
      if (timer) clearInterval(timer);
      timer = null;
    }

    dots.forEach((d, i) => d.addEventListener('click', () => { show(i); start(); }));
    if (prevBtn) prevBtn.addEventListener('click', () => { show(idx - 1); start(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { show(idx + 1); start(); });
    if (heroSection) {
      heroSection.addEventListener('mouseenter', stop);
      heroSection.addEventListener('mouseleave', start);
    }
    start();
  }

  function initGalleryCarousel(slides) {
    const track = document.getElementById('galleryTrack');
    const thumbsWrap = document.getElementById('galleryThumbs');
    const dotsWrap = document.getElementById('galleryDots');
    const counterEl = document.getElementById('galleryCounter');
    const progressEl = document.getElementById('galleryProgressFill');
    const prevBtn = document.getElementById('galleryPrevBtn');
    const nextBtn = document.getElementById('galleryNextBtn');
    const playPauseBtn = document.getElementById('galleryPlayPauseBtn');
    const carousel = document.getElementById('galleryCarousel');
    if (!track || !slides.length) return;

    track.innerHTML = slides
      .map(
        (s) => `<div class="gallery-slide">
          <img src="${escapeHtml(s.src)}" alt="${escapeHtml(s.title)}" loading="lazy" />
          <div class="gallery-slide-overlay">
            <div>
              <strong>${escapeHtml(s.title)}</strong>
              <span>${escapeHtml(s.caption)}</span>
            </div>
          </div>
        </div>`
      )
      .join('');

    thumbsWrap.innerHTML = slides
      .map(
        (s, i) => `<button type="button" class="gallery-thumb ${i === 0 ? 'active' : ''}" aria-label="View photo: ${escapeHtml(s.title)}">
          <img src="${escapeHtml(s.src)}" alt="" />
        </button>`
      )
      .join('');

    dotsWrap.innerHTML = slides
      .map((_, i) => `<button type="button" class="carousel-dot ${i === 0 ? 'active' : ''}" aria-label="Gallery slide ${i + 1}"></button>`)
      .join('');

    const thumbs = Array.from(thumbsWrap.querySelectorAll('.gallery-thumb'));
    const dots = Array.from(dotsWrap.querySelectorAll('.carousel-dot'));

    const intervalMs = 4600;
    let idx = 0;
    let elapsed = 0;
    let paused = false;
    let hovered = false;

    function go(nextIdx) {
      idx = (nextIdx + slides.length) % slides.length;
      track.style.transform = `translateX(-${idx * 100}%)`;
      thumbs.forEach((t, i) => t.classList.toggle('active', i === idx));
      dots.forEach((d, i) => d.classList.toggle('active', i === idx));
      if (counterEl) counterEl.textContent = `${idx + 1} / ${slides.length}`;
      elapsed = 0;
      if (progressEl) progressEl.style.width = '0%';
    }

    setInterval(() => {
      if (paused || hovered) return;
      elapsed += 100;
      if (progressEl) progressEl.style.width = `${Math.min((elapsed / intervalMs) * 100, 100)}%`;
      if (elapsed >= intervalMs) go(idx + 1);
    }, 100);

    thumbs.forEach((t, i) => t.addEventListener('click', () => go(i)));
    dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
    if (prevBtn) prevBtn.addEventListener('click', () => go(idx - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => go(idx + 1));
    if (playPauseBtn) {
      playPauseBtn.addEventListener('click', () => {
        paused = !paused;
        playPauseBtn.textContent = paused ? 'Resume Auto-Slide' : 'Pause Auto-Slide';
      });
    }
    if (carousel) {
      carousel.addEventListener('mouseenter', () => { hovered = true; });
      carousel.addEventListener('mouseleave', () => { hovered = false; });

      // Touch swipe support for mobile visitors
      let startX = null;
      carousel.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
      carousel.addEventListener('touchend', (e) => {
        if (startX === null) return;
        const dx = e.changedTouches[0].clientX - startX;
        if (Math.abs(dx) > 45) go(dx < 0 ? idx + 1 : idx - 1);
        startX = null;
      });
    }
    go(0);
  }

  function initialsOf(name) {
    return String(name || 'S')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
  }

  function initReviewsCarousel(items) {
    const track = document.getElementById('reviewsTrack');
    const dotsWrap = document.getElementById('reviewsDots');
    const prevBtn = document.getElementById('reviewsPrevBtn');
    const nextBtn = document.getElementById('reviewsNextBtn');
    const viewport = document.getElementById('reviewsViewport');
    const subNote = document.getElementById('reviewsSubNote');
    if (!track || !items.length) return;

    const allVerified = items.every((t) => !t.is_sample);
    if (subNote && allVerified) {
      subNote.textContent = 'Verified stories from Walewale MP Scholarship beneficiaries.';
    }

    track.innerHTML = items
      .map((t) => {
        const avatarHtml = t.photo_url
          ? `<img src="${escapeHtml(t.photo_url)}" alt="${escapeHtml(t.full_name)}" />`
          : escapeHtml(initialsOf(t.full_name));
        return `<article class="review-card">
          <div class="review-head">
            <div class="review-avatar">${avatarHtml}</div>
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong style="color:var(--emerald-950);font-size:0.97rem;">${escapeHtml(t.full_name)}</strong>
                ${t.is_sample ? '<span class="review-sample-tag">Sample</span>' : ''}
              </div>
              <div style="font-size:0.8rem;color:var(--emerald-800);font-weight:600;">${escapeHtml(t.institution)}</div>
              <div style="font-size:0.75rem;color:var(--muted);">${escapeHtml(t.program)}</div>
            </div>
          </div>
          <div class="review-stars" aria-label="Beneficiary award highlight">${escapeHtml(t.phase_label)}${t.award_label ? ` · ${escapeHtml(t.award_label)}` : ''}</div>
          <p class="review-quote">“${escapeHtml(t.quote)}”</p>
          <div class="review-meta">
            <span><strong>Area:</strong> ${escapeHtml(t.electoral_area)}</span>
            <span style="color:var(--emerald-800);font-weight:600;">${t.is_sample ? 'Demo Entry' : '✓ Verified Scholar'}</span>
          </div>
        </article>`;
      })
      .join('');

    let idx = 0;
    let timer = null;

    function perView() {
      if (window.innerWidth <= 760) return 1;
      if (window.innerWidth <= 1024) return 2;
      return 3;
    }

    function maxIndex() {
      return Math.max(items.length - perView(), 0);
    }

    function renderDots() {
      const count = maxIndex() + 1;
      dotsWrap.innerHTML = Array.from({ length: count })
        .map((_, i) => `<button type="button" class="carousel-dot ${i === idx ? 'active' : ''}" aria-label="Show reviews group ${i + 1}"></button>`)
        .join('');
      dotsWrap.querySelectorAll('.carousel-dot').forEach((d, i) => d.addEventListener('click', () => { go(i); start(); }));
    }

    function go(nextIdx) {
      const max = maxIndex();
      if (max === 0) {
        idx = 0;
        track.style.transform = 'translateX(0)';
        renderDots();
        return;
      }
      idx = nextIdx > max ? 0 : nextIdx < 0 ? max : nextIdx;
      const card = track.querySelector('.review-card');
      const stepPx = card ? card.getBoundingClientRect().width + 22 : 0;
      track.style.transform = `translateX(-${idx * stepPx}px)`;
      renderDots();
    }

    function start() {
      stop();
      if (maxIndex() > 0) timer = setInterval(() => go(idx + 1), 6200);
    }
    function stop() {
      if (timer) clearInterval(timer);
      timer = null;
    }

    if (prevBtn) prevBtn.addEventListener('click', () => { go(idx - 1); start(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { go(idx + 1); start(); });
    if (viewport) {
      viewport.addEventListener('mouseenter', stop);
      viewport.addEventListener('mouseleave', start);
    }
    window.addEventListener('resize', () => go(Math.min(idx, maxIndex())));
    go(0);
    start();
  }
});
