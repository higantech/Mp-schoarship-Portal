# Walewale Constituency MP Scholarship Fund Portal

> **Digital Application, Verification & Administration Platform** for the **Walewale Constituency MP Scholarship Fund** (West Mamprusi Municipal Assembly, North East Region, Ghana), initiated by **Hon. Dr. Abdul Kabiru Tiah Mahama**.

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13-0B3D2E?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-19684F)](https://expressjs.com/)
[![Database](https://img.shields.io/badge/Database-SQLite%20%7C%20PostgreSQL%20Ready-C4922A)](db/schema.postgres.sql)
[![Security](https://img.shields.io/badge/Security-Hardened%20Uploads%20%2B%20CSRF%20%2B%20scrypt-047857)](#security-architecture)

---

## Why This Platform Exists

Students from the **Walewale Constituency** attend tertiary institutions all across Ghana — including **UG Legon (~632 km)**, **KNUST (~468 km)**, **UCC (~718 km)**, **UHAS (~615 km)**, **UEW (~675 km)**, **UDS (~108 km)**, **Nursing & Midwifery Training Colleges**, **Colleges of Education (Teacher Training)**, and **Colleges of Agriculture**.

Previously, applicants had to **travel physically to Walewale** to drop off paper copies of their admission letter, fee payment receipts, and community nomination letter, then wait for a phone call to know if they were selected.

This portal replaces that costly travel burden with a **secure, transparent, end-to-end digital workflow**:
- Apply remotely from any phone or laptop in minutes.
- Track progress online with an account or Reference ID + Email.
- Enable the Education Committee to verify documents, score fairly across all **31 electoral areas**, and trigger **automated HTML approval emails**.
- Provide approved scholars with a printable **Official Scholarship Award Letter** carrying an HMAC verification code.

---

## Key Features

### Public Website (`/`)
- Clean civic-heritage design featuring the **official portrait of Hon. Dr. Abdul Kabiru Tiah Mahama** (top-right hero logo, navbar brand mark, and biography profile).
- Full MP profile with academic and career timelines (`UDS`, `Hiroshima University`, `Mountcrest University College`, `9th Parliament of Ghana`).
- Walewale Constituency profile (population, demographics, economy, boundaries, spoken languages, and all **31 electoral areas**).
- Interactive visual diagrams:
  - **Before vs. After** digital transformation comparison
  - **End-to-End 5-Step Workflow** diagram
  - **Digital Connectivity Map** (`Universities & Colleges → Walewale Hub`)
  - **Phase 1 (148 scholars) vs. Phase 2 (278 scholars · GH¢385,150)** growth chart
  - **Equitable Slot Allocation Model** (minimum 7 guaranteed slots per electoral area)
- Real documentary photography via the **Parliament of Ghana** and **Wikimedia Commons**.
- Required documents checklist and FAQ.
- **Admin Dashboard is intentionally hidden** from all public navigation bars and footers.

### Student Account Portal (`/portal`)
- Create a free student account and sign in (isolated `HttpOnly` session cookie + CSRF token).
- Auto-links any past applications submitted using the same email address.
- Saved student profile automatically pre-fills `/apply` for future cycles.
- View all applications across cycles, document verification statuses, committee messages, and archived email notifications.
- Change password anytime.

### 5-Step Online Application (`/apply`)
Open to **ALL accredited tertiary institutions in Ghana** — public & private universities, technical universities, **Nursing & Midwifery Training Colleges (NMTC)**, Health Training Institutions, **Colleges of Education (Teacher Training)**, and Colleges of Agriculture.
1. **Personal & Contact Details** (validated Ghana phone numbers)
2. **Constituency Origin & Electoral Area** (all 31 electoral areas)
3. **Academic Profile & Financial Need** (`4.0`, `5.0`, or `100%` CWA scales, fee balance helper, statement of need)
4. **Community Nominator & Document Uploads** (Admission Letter, Fee Evidence, Community Nomination Letter + optional Transcript/ID)
5. **Review, Declaration & Submit** (instant Reference ID + confirmation email)

### Self-Service Status Tracker (`/status`)
- Dual-key lookup (**Reference ID + registered email**) prevents unauthorized enumeration.
- Visual 4-stage progress tracker (`Submitted → Verification → Committee Review → Decision`).
- Secure **document re-upload** when a reviewer flags an item as `Changes Requested`.
- Print-ready **Official Scholarship Award Letter** with a unique `WM-...` HMAC verification code for approved scholars.

### Private Admin Dashboard (`/admin` — direct URL only)
- **Overview & Analytics:** Live KPIs, status breakdown, institution chart, gender distribution, and email delivery summary.
- **Applications Queue:** Search, filter (status, electoral area, institution), sort, and server-side pagination.
- **Review Modal:** Authenticated inline PDF/image document viewer (`Open PDF ↗`, download, verify/flag with applicant note), **100-point scoring rubric** (`Need 35% · Merit 30% · Origin 20% · Equity 15%`), internal notes, live HTML email preview, and decision trigger.
- **Electoral Areas (31):** Progress tracker against the guaranteed minimum slot floor per area.
- **Email Outbox:** Full archive & HTML preview of every confirmation, update, and approval email (`Safe Demo Outbox` or `Live SMTP`).
- **Cycles & Settings (Super Admin):** Edit active cycle, create/switch scholarship cycles, update announcements, upload a replacement MP portrait photo, manage committee reviewer accounts, and change passwords.
- **Audit Log (Super Admin):** Immutable trail of logins, document views, scoring updates, approval decisions, exports, and setting changes.
- **Filtered CSV Export:** Formula-injection-safe export honoring current queue filters.

---

## System Architecture

```mermaid
flowchart LR
    S["Students (Any Campus)<br/>Universities · NMTC · CoE"] -->|HTTPS / FormData| E["Express 4 Server<br/>Helmet · Rate Limit · Zod"]
    A["Education Committee<br/>/admin (Direct URL)"] -->|HttpOnly Cookie + CSRF| E
    E --> DB[("SQLite (WAL Mode)<br/>or PostgreSQL 15+")]
    E --> FS["private_uploads/<br/>UUID Files · Magic-Byte Verified"]
    E --> M["Nodemailer Email Engine<br/>Live SMTP or Demo Outbox"]
```

---

## Project Structure

```text
walewale-scholarship-portal/
├── server.js                    # Express app, REST APIs, security middleware & routes
├── package.json                 # Dependencies & npm scripts
├── .env.example                 # Environment configuration template (copy to .env)
├── .gitignore                   # Excludes node_modules, .env, DB files & private uploads
├── db/
│   └── schema.postgres.sql      # Production PostgreSQL 15+ schema for high-scale deploys
├── src/
│   ├── config.js                # Env loader, upload limits & persistent local secret
│   ├── constants.js             # 31 electoral areas, institutions, MP bio & phase stats
│   ├── db.js                    # Hardened SQLite WAL setup, schema & safe migrations
│   ├── auth.js                  # Isolated Admin & Applicant session + CSRF middleware
│   ├── security.js              # scrypt hashing, magic-byte file checks, CSV escaping
│   ├── email.js                 # HTML email templates, SMTP sender & Demo Outbox logger
│   └── seed.js                  # Seeds default staff, active cycle & sample applications
├── public/
│   ├── index.html               # Public landing page, MP bio, constituency & diagrams
│   ├── portal.html              # Student account registration, login & dashboard
│   ├── apply.html               # 5-step remote application form
│   ├── status.html              # Status tracker, re-upload & printable Award Letter
│   ├── admin.html               # Private secretariat admin dashboard
│   ├── css/styles.css           # Unified civic-heritage responsive design system
│   ├── js/                      # Frontend logic (common, home, portal, apply, status, admin)
│   └── images/                  # Official MP portrait & real documentary photographs
├── data/                        # Auto-created SQLite DB (gitignored)
└── private_uploads/             # Private student document storage (gitignored)
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js `>= 22.13.0`** (required for built-in `node:sqlite`) — tested on Node.js `v26 LTS`.

### Setup Steps
```powershell
# 1. Clone the repository
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>

# 2. Copy the environment template
copy .env.example .env

# 3. Install dependencies
npm install          # Windows PowerShell with restricted scripts: npm.cmd install

# 4. Start the server (auto-creates SQLite DB, admin accounts & demo records)
npm start            # or: node server.js
```

### Portal URLs
| Page | URL | Access |
|---|---|---|
| Public Homepage | `http://localhost:3000/` | Public |
| Student Account Portal | `http://localhost:3000/portal` | Students |
| Online Application | `http://localhost:3000/apply` | Students (guest or signed in) |
| Status Tracker & Award Letter | `http://localhost:3000/status` | Reference ID + Email |
| Admin Dashboard | `http://localhost:3000/admin` | Direct URL only (staff login) |

### Default Local Demo Accounts
> **Important:** Rotate all default passwords and set a strong `SESSION_SECRET` in `.env` before deploying publicly!

| Role | Email | Password / Lookup |
|---|---|---|
| **Super Admin** | `admin@walewalescholarship.gh` | `Walewale@2026!ChangeMe` |
| **Committee Reviewer** | `reviewer@walewalescholarship.gh` | `Reviewer@2026!ChangeMe` |
| **Sample Approved Scholar** | `amina.braimah@example.edu.gh` | Ref ID: `WSF-2026-A7K2M9` |

---

## Configuration (`.env`)

Copy `.env.example` to `.env` and customize:

| Variable | Description | Default |
|---|---|---|
| `PORT` | Server listening port | `3000` |
| `NODE_ENV` | Set `production` when deployed behind HTTPS (`secure` cookies) | `development` |
| `APP_BASE_URL` | Public URL used inside email links | `http://localhost:3000` |
| `SESSION_SECRET` | 64-char random hex secret (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) | Auto-persisted in `data/.local_secret` for local dev |
| `MAX_FILE_SIZE_MB` | Max upload size per document (1–15 MB) | `5` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Optional SMTP settings (Gmail App Password, Brevo, Resend, Mailgun, cPanel) | Blank = **Safe Demo Outbox Mode** |
| `EMAIL_FROM` | Sender header for automated emails | `"Walewale MP Scholarship Fund <noreply@walewalescholarship.gh>"` |

### Enabling Live Approval Emails
When `SMTP_*` variables are blank, every confirmation and approval email is still generated and stored safely in **Admin Dashboard → Email Outbox**. To deliver real emails to student inboxes, configure `.env`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-account@gmail.com
SMTP_PASS=your-16-char-app-password
EMAIL_FROM="Walewale MP Scholarship Fund <your-account@gmail.com>"
```

---

## Security Architecture

- **Authentication & Passwords:** `crypto.scryptSync` (`N=16384`, random 16-byte salt) with `crypto.timingSafeEqual` verification.
- **Session Isolation:** Admin (`wsf_session`) and Student (`wsf_applicant_session`) use completely separate tables, cookies (`HttpOnly`, `SameSite=Lax`, `Secure` in production), and hashed opaque tokens.
- **CSRF Protection:** Per-session `X-CSRF-Token` required on all state-changing admin and student API requests.
- **Hardened File Uploads:** Files are stored outside `public/` in `private_uploads/`, renamed to random UUIDs, inspected by **binary magic bytes** (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47` only), and streamed exclusively to authenticated admins with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
- **Input & Output Safety:** Strict **Zod** validation, parameterized SQL queries, **Helmet CSP** headers, HTML escaping in UI and emails, formula-injection-safe CSV exports, and dual-key (`Reference ID + Email`) public lookups.
- **Abuse & Accountability:** Rate limiting on login, registration, application submission, and status lookup endpoints, plus immutable `audit_logs`.

---

## Scaling for Production (PostgreSQL + Cloud Storage)

Local mode uses hardened **`node:sqlite`** (`WAL` journal mode, `synchronous = NORMAL`, `64 MB` cache, `temp_store = MEMORY`, and composite indexes on `(cycle_id, status, created_at)`, `(cycle_id, electoral_area, status)`, `(applicant_id, created_at)`, and `(email, cycle_id)`).

When deploying for **multi-server high traffic nationwide**:
1. Provision **PostgreSQL 15+** (Supabase, Neon, AWS RDS, or Railway Postgres) and apply [`db/schema.postgres.sql`](db/schema.postgres.sql).
2. Store uploaded documents in private **S3 / Cloudflare R2 / Supabase Storage** buckets using signed, short-lived URLs.
3. Run behind HTTPS (Nginx, Caddy, Cloudflare, or platform TLS) with `NODE_ENV=production` and a strong `SESSION_SECRET`.
4. Never commit `.env`, `data/*.sqlite*`, `data/.local_secret`, or files in `private_uploads/`.

---

## Deploying on Vercel

This repository includes [`vercel.json`](vercel.json) and [`api/index.js`](api/index.js) and automatically detects serverless environments (`VERCEL`, `AWS_LAMBDA_FUNCTION_NAME`, `NETLIFY`):
- Writable paths (`SQLite`, `private_uploads`, runtime-uploaded portraits/photos) are automatically placed in `os.tmpdir()/wsf-portal` (`/tmp`) so the read-only `/var/task` filesystem never throws `unable to open database file`.
- `APP_BASE_URL` automatically falls back to `https://$VERCEL_URL` when unset.
- Runtime-uploaded MP portraits and beneficiary photos are served via `/media/:filename`.
- Set Vercel's **Node.js Version** to **22.x** or **24.x** (required for built-in `node:sqlite`), and set a strong `SESSION_SECRET` environment variable in Vercel Project Settings.

> **Important Production Note:** On Vercel serverless functions, `/tmp` is **ephemeral** (data resets on cold starts and redeploys). It works great for live previews and demos — for permanent real-world student records and uploaded PDFs, either:
> 1. Migrate the DB layer to **PostgreSQL 15+** (Supabase, Neon, AWS RDS, or Railway) using [`db/schema.postgres.sql`](db/schema.postgres.sql) + private object storage (S3 / Cloudflare R2 / Supabase Storage), **or**
> 2. Host this Express server on a platform with persistent disk storage (e.g., **Render**, **Railway**, **Fly.io**, or a VPS).

---

## Pushing This Project to GitHub

```powershell
# 1. Initialize Git (if not already initialized)
git init
git branch -M main

# 2. Check that .env, DB files, node_modules, and private_uploads are ignored!
git status

# 3. Stage and commit
git add .
git commit -m "Initial commit: Walewale Constituency MP Scholarship Fund Portal"

# 4. Link your empty GitHub repo and push
git remote add origin https://github.com/<your-username>/<your-repo-name>.git
git push -u origin main
```

---

## Credits & Attribution
- **Official MP Portrait:** Hon. Dr. Abdul Kabiru Tiah Mahama — courtesy of the [Parliament of Ghana](https://www.parliament.gh/).
- **Documentary Photography:** Real photographs of Ghanaian tertiary institutions, Northern Ghana road corridor, students, and nursing/tertiary graduation ceremonies via [Wikimedia Commons](https://commons.wikimedia.org/).

## License
Created for the **Office of Hon. Dr. Abdul Kabiru Tiah Mahama — Walewale Constituency MP Scholarship Fund** (West Mamprusi Municipal Assembly, North East Region, Ghana). Update licensing terms as required before open-source distribution.
