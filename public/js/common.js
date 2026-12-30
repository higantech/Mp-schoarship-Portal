// Shared safe utilities for all pages (zero unescaped HTML injection)

window.WSF = (function () {
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatGhs(amount, decimals = 0) {
    const n = Number(amount || 0);
    return `GH¢${n.toLocaleString('en-GH', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  }

  function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + (dateStr.length <= 10 ? '' : 'Z'));
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatDateTime(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function formatFileSize(bytes) {
    const b = Number(bytes || 0);
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  }

  const STATUS_LABELS = {
    submitted: 'Submitted',
    under_review: 'Under Review',
    changes_requested: 'Changes Requested',
    waitlisted: 'Waitlisted',
    approved: 'Approved',
    rejected: 'Not Selected',
    pending: 'Pending Review',
    verified: 'Verified',
    needs_reupload: 'Needs Re-upload',
  };

  function statusBadgeHtml(status) {
    const key = String(status || 'pending');
    const label = STATUS_LABELS[key] || key;
    return `<span class="status-badge status-${escapeHtml(key)}">${escapeHtml(label)}</span>`;
  }

  const DOC_LABELS = {
    admission_letter: 'Admission Letter',
    fee_evidence: 'Fee Statement / Receipt',
    nomination_letter: 'Community Nomination Letter',
    academic_transcript: 'Academic Transcript / ID',
  };

  async function fetchPublicConfig() {
    const res = await fetch('/api/public/config', { cache: 'no-store' });
    if (!res.ok) throw new Error('Unable to load portal configuration');
    return res.json();
  }

  function initMobileNav() {
    const toggle = document.getElementById('mobileMenuBtn');
    const nav = document.getElementById('mainNavLinks');
    if (toggle && nav) {
      toggle.addEventListener('click', () => {
        const isOpen = nav.classList.toggle('open');
        toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
      nav.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => {
          nav.classList.remove('open');
          toggle.setAttribute('aria-expanded', 'false');
        });
      });
    }
  }

  function brandLogoSvg(size = 24) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M22 10L12 5 2 10l10 5 10-5z"/>
      <path d="M6 12.5v4.5c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.5"/>
      <path d="M22 10v5"/>
    </svg>`;
  }

  return {
    escapeHtml,
    formatGhs,
    formatDate,
    formatDateTime,
    formatFileSize,
    statusBadgeHtml,
    STATUS_LABELS,
    DOC_LABELS,
    fetchPublicConfig,
    initMobileNav,
    brandLogoSvg,
  };
})();
