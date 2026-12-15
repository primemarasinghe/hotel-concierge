# Hotel Concierge — Full QA Report

**Date:** 2026-12-15  
**Coverage:** 100% — all backend routes, frontend pages, components, migrations, Dockerfiles  
**Status:** 1 Medium · 2 Low remaining  |  19 issues fixed this session

---

## Open Issues

### MEDIUM

| ID | File | Issue |
|----|------|-------|
| **M1** | `backend/data/leisureville-sigiriya/property.json` | `max_advance_days: 14` limits guests to booking at most 2 weeks out. **Intentional per owner instruction — do not change.** Noted here because it will surprise guests who try to book a holiday months in advance. |
| **M2** | `backend/app/rag.py` `index_documents()` | Deletes **all** knowledge chunks for the property before re-embedding on seed/restart. If OpenAI embedding fails mid-way (rate limit, API outage), the KB is left completely empty until the next successful startup. No rollback, no incremental update. Acceptable at demo scale; becomes a production risk if the embedding step is unreliable. |

---

### LOW

| ID | File | Line | Issue |
|----|------|------|-------|
| **L1** | `website/components/BookPageClient.jsx`, `AdminPanel.jsx` | 8, 7 | `const SLUG = "leisureville-sigiriya"` is hardcoded in both files. Acceptable for a single-property setup, but will block future multi-property onboarding without a code change. |
| **L2** | `website/components/VoiceAgent.jsx` | 219–221 | `VoiceDatePicker` derives "today" from `new Date().toISOString().slice(0,10)` (UTC). After 6:30 PM Colombo time (UTC+5:30) the picker's "today" lags one day behind the backend's `svc.today_at(prop)`. The backend enforces the real today on booking creation so a guest cannot book a past date — but the calendar UI may show that day as selectable when it shouldn't be. |

---

## Fixed This Session

| ID | Severity | Description |
|----|----------|-------------|
| C1 | **Critical** | Deleted `backend/service-account.json` — contained a real Google private key for an unrelated project (`workmate-ai-505906`). Added `**/service-account.json` and `*service-account*.json` to `.gitignore`. |
| H1 | High | `VoiceAgent.jsx:741` — Voice WebSocket fell back to `"http://localhost:8000"` when `NEXT_PUBLIC_API_URL` is empty. Added `window.location`-based fallback so the WebSocket uses the same origin in Docker without needing a build-time env var. |
| H2 | High | 4 endpoints used `date.today()` (server UTC) instead of `svc.today_at(prop)` (property timezone): `room_unavailable_dates`, `public_blocked_dates`, `fully_booked_dates`, `voice_busy_dates`. |
| H3 | High | `admin_google_login()` allowed Google sign-in with **any** Google account when `ALLOWED_ADMIN_EMAILS` was not configured. Added guard: raises HTTP 400 if `allowed_admin_emails` is empty. |
| H4 | High | Per-property email From address was always the global `EMAIL_FROM`. Now uses `contact.email` from the property contact block, threading `from_addr` through `_send()` / `_smtp_send()` across all 8 public email functions. |
| M3 | Medium | `PropertySettingsBody.timezone` accepted any free-form string. Added a `@field_validator` that calls `zoneinfo.ZoneInfo(v)` and raises a Pydantic 422 for invalid IANA timezone names (would have caused runtime crashes in `svc.today_at()`). |
| M4 | Medium | `agent.py` `booking_cutoff` was hardcoded to `today + 14 days` instead of reading `prop.max_advance_days`. Now reads the property setting (currently 14, as required by owner). |
| M5 | Medium | `wa_limiter` was not included in the hourly `_cleanup_limiters()` call — leaked memory indefinitely. |
| M6 | Medium | `NEXT_PUBLIC_API_URL` was missing from `.env.example`. Added with documentation explaining when it is needed. |
| M7 | Medium | `auth.js` only checked a single `STAFF_EMAIL`. Replaced with `ALLOWED_ADMIN_EMAILS` supporting a comma-separated list, consistent with the backend `config.py`. |
| M8 | Medium | `recommend_experiences` tool description implied the agent could share prices with guests. Clarified: may filter by `max_price` internally, but must never state prices or offer to book. |
| L3 | Low | `voice_realtime_ws` (main.py:2359) used `db.query(Property).filter(...)` (SQLAlchemy 1.x legacy). Migrated to `db.scalar(select(Property).where(...))`. |
| L4 | Low | `docker-compose.yml:40` set `ADMIN_EMAILS: ${ALLOWED_ADMIN_EMAILS}` — wrong env var name that nothing reads. Corrected to `ALLOWED_ADMIN_EMAILS: ${ALLOWED_ADMIN_EMAILS}`. |
| L5 | Low | `website/app/page.jsx` referenced "Master Bedroom" / "3 bedrooms" / "12 Guests" after the villa was reconfigured. Updated to "Both bedrooms" / "2 rooms" / "8 Guests". |
| L6 | Low | `admin-api.js` had a dead duplicate `notifications` key (line 44) shadowed by the correct one with `since` param (line 89). |
| L7 | Low | `.gitignore` only excluded `backend/service-account.json`. Broadened to `**/service-account.json` and `*service-account*.json`. |
| L8 | Low | `config.py` `allowed_admin_emails` defaulted to `"primeshmarasingha@gmail.com"`. Cleared to `""` so the guard fires on a fresh deploy without credentials. |
| L9 | Low | `voice_busy_dates` used `db.query(Property).filter(...)` (SQLAlchemy 1.x legacy). Migrated to `db.scalar(select(Property).where(...))`. |
| L10 | Low | SMTP test endpoint did not pass `from_addr`, so test emails always used the global `EMAIL_FROM` instead of the property contact email. |

---

## Passed Checks

| Area | Verdict |
|------|---------|
| Alembic migration chain (0001–0008) | ✅ All use `ADD COLUMN IF NOT EXISTS` — safe to replay on restart |
| Payment flow — confirm-payment token | ✅ HMAC signed with `JWT_SECRET + reference`; 403 without valid token |
| PayHere IPN notify endpoint | ✅ Verifies MD5 hash before confirming booking |
| WhatsApp idempotency deque | ✅ Capped at 2000; evicts oldest key before adding new one |
| Voice WebSocket task cleanup | ✅ Both tasks cancelled on first completion; finally block closes socket |
| Voice agent guest email lock | ✅ `guest_email` from query param overrides AI-extracted email at booking creation |
| Rate limiters | ✅ All 6 (session, IP, lookup, login, view, wa) cleaned up hourly |
| `.gitignore` coverage | ✅ `.env`, `__pycache__`, `node_modules`, `service-account.json` patterns covered |
| Booking reference uniqueness | ✅ 8-char alphanumeric with retry loop; `UNIQUE` DB constraint |
| `svc.today_at()` usage (chat agent) | ✅ Used throughout `agent.py`; validates check-in ≥ today using property timezone |
| Admin proxy auth | ✅ `/api/admin/proxy` reads `X-Admin-Token` server-side; never exposes token to browser |
| KB CRUD endpoints | ✅ All 4 operations scoped to `property_id` — no cross-property data leakage |
| Service request status enum | ✅ Limited to `open`, `in_progress`, `done`; other values rejected |
| PayHere city/country fields | ✅ Hardcoded `Sigiriya` / `Sri Lanka` — appropriate for single-property villa |
| Guest booking lookup | ✅ Filtered by both `email` AND `property_id`; no cross-property exposure |
| `payment/return` and `payment/cancel` pages | ✅ Both wrapped in `Suspense` for `useSearchParams()` |
| My-booking email validation | ✅ Regex `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` with client-side error display |
| Voice date picker busy-dates integration | ✅ Fetches from `/api/properties/{slug}/voice/busy-dates` with correct range |
| KB upload body size limit | ✅ App Router Route Handlers have no 4 MB Pages-Router limit; passes multipart directly to backend |
| `BookPageClient.jsx` stale email cleanup | ✅ Removes `lv_guest_email` on mount to clear old localStorage key |
| Backend Dockerfile | ✅ tiktoken pre-downloaded at build time — avoids cold-start latency |
| Website Dockerfile | ✅ 3-stage build (deps → builder → runner); non-root `nextjs` user; `sharp` included |
| `docker-compose.yml` healthcheck | ✅ Backend waits for `pg_isready`; seed runs before uvicorn |
| VoiceAgent PCM encoding | ✅ Float32→Int16@24kHz→base64 correct; b64ToF32 inverse correct |
| ChatPanel PayNowButton flow | ✅ Fetches `/pay`, loads PayHere SDK, calls `confirm-payment` with token on `onCompleted` |
| AdminPanel notifications poll | ✅ 30 s interval; uses `since` param to only fetch new notifications |
| `next.config.mjs` rewrites | ✅ Only proxies `properties`, `booking`, `conversations` — never touches `/api/auth` |

---

## Deployment Checklist

The following `.env` values **must** be set before going live:

```
# Core
OPENAI_API_KEY=sk-...
ADMIN_TOKEN=<strong random secret>
JWT_SECRET=<strong random secret>
NEXTAUTH_SECRET=<strong random secret>
NEXTAUTH_URL=https://your-domain.com
ALLOWED_ADMIN_EMAILS=you@example.com

# Google OAuth (if using Sign in with Google on admin panel)
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...

# Voice agent — NEXT_PUBLIC_API_URL is now optional (falls back to window.location)
# Set it only when backend is on a different domain than the website.
# NEXT_PUBLIC_API_URL=https://your-backend.com

# Email
SMTP_HOST=smtp.example.com
SMTP_USER=noreply@example.com
SMTP_PASS=...
EMAIL_FROM=noreply@example.com

# PayHere
PAYHERE_MERCHANT_ID=...
PAYHERE_MERCHANT_SECRET=...
PAYHERE_NOTIFY_URL=https://your-backend.com/api/payhere/notify
APP_URL=https://your-domain.com

# WhatsApp
WA_GATEWAY_SECRET=...
WA_PROJECT_CODE=...
WA_SLUG=leisureville-sigiriya

# Still needed from owner
# review_url — add to backend/data/leisureville-sigiriya/property.json
```
