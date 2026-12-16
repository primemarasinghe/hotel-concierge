# AI Hotel Concierge & Booking System

A full-stack AI-powered concierge and booking platform for hotels, villas, and holiday apartments. Guests chat (or speak) with an AI agent that answers questions, checks availability, quotes exact rates, and creates reservations. Staff manage everything from a warm-themed admin dashboard.

**Live property:** Leisureville Sigiriya — a holiday bungalow in Kimbissa, Sigiriya, Sri Lanka.

---

## Features

**Guest channels**
- Floating chat widget (embeds on any page)
- Full-page AI concierge chat
- Voice agent (speak to book — WebRTC + OpenAI Realtime)
- WhatsApp (via ADA Gateway / SLTMobitel)

**What the AI concierge can do**
- Answer room, policy and facilities questions (RAG over the property knowledge base)
- Check live availability and quote exact rates (weekends, meal plans, taxes)
- Create, look up, modify and cancel reservations
- Collect guest details via an inline form (name, email, phone)
- Process online payment via PayHere (optional)
- Arrange airport transfers
- Recommend nearby experiences
- Log in-stay service requests
- Hand off to a human agent

**Admin dashboard** (`/admin`)
- Bookings, Transfers, Calendar, Conversations, Knowledge Base, Rooms, Analytics, Experiences, Blocked Dates, Service Requests, Emails, Settings

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Website** | Next.js 14 (App Router) + NextAuth 4 |
| **AI Agent** | LangChain + OpenAI GPT-4o-mini (tool-calling) |
| **Knowledge / RAG** | pgvector + OpenAI text-embedding-3-small |
| **Voice** | OpenAI Realtime API (WebSocket proxy) + Whisper STT + TTS |
| **Backend API** | FastAPI + Alembic migrations (auto-applied on startup) |
| **Database** | PostgreSQL 16 + pgvector |
| **Email** | SMTP via FastAPI BackgroundTasks (STARTTLS) |
| **Auth** | NextAuth (website) · Per-property JWT (24 h) · Google OAuth · Global admin token |
| **Payments** | PayHere (sandbox + live) |
| **WhatsApp** | ADA WhatsApp Gateway (SLTMobitel) — `POST /whatsapp/inbound` |
| **Deployment** | Docker Compose |

---

## Quick Start (Docker — local dev)

```bash
cp .env.example .env
# Fill in at minimum: OPENAI_API_KEY, ADMIN_TOKEN, JWT_SECRET, NEXTAUTH_SECRET
# See "Environment Variables" below for the full list.

docker compose up --build
```

| Service | URL |
|---|---|
| **Property website** | http://localhost:3001 |
| **Admin dashboard** | http://localhost:3001/admin |
| **Backend API + docs** | http://localhost:8000/docs |

> The backend seeds the database on every start (`app.seed`). Seeding is idempotent — room types upsert by code so existing bookings are never affected.

---

## Production Deployment

The project ships as a three-service Docker Compose stack (`db` · `backend` · `website`). Deploy it on any host that supports Docker Compose — Railway, Render, a VPS with Docker, etc.

### Step-by-step

**1. Set environment variables**

Create a `.env` file (or set variables in your hosting platform's dashboard) with at minimum:

```
OPENAI_API_KEY=sk-...

# Generate with: openssl rand -hex 32
ADMIN_TOKEN=<strong-random-secret-min-16-chars>
JWT_SECRET=<strong-random-secret-min-16-chars>

# Generate with: openssl rand -base64 32
NEXTAUTH_SECRET=<strong-random-secret>
NEXTAUTH_URL=https://your-domain.com

ALLOWED_ADMIN_EMAILS=you@yourdomain.com
CORS_ORIGINS=https://your-domain.com
APP_URL=https://your-domain.com
```

> The backend **refuses to start** if `ADMIN_TOKEN` or `JWT_SECRET` are missing or shorter than 16 characters.

**2. Deploy**

```bash
docker compose up --build -d
```

**3. Verify**

- `GET https://your-backend-domain/` → `{"ok": true}`
- `GET https://your-backend-domain/docs` → FastAPI Swagger UI
- `https://your-domain.com` → property website
- `https://your-domain.com/admin` → admin dashboard

### Voice Agent note

The voice agent uses a WebSocket that connects **directly from the browser to the backend** (Next.js rewrites cannot proxy WebSockets). When the website and backend are on the **same domain** (behind a reverse proxy routing `/api` → backend), it works automatically. If the backend is on a **different domain**, set `NEXT_PUBLIC_API_URL` to the backend's public URL in your `.env` and rebuild the website image.

### WhatsApp note

After deploying, give the supervisor your backend's public URL as the **Agent base URL** in the gateway portal. The full inbound path will be `https://your-backend-domain/whatsapp/inbound`.

---

## Project Structure

```
hotel-concierge/
├── backend/
│   ├── app/
│   │   ├── main.py          # All FastAPI routes (~2600 lines)
│   │   ├── agent.py         # ConciergeAgent — LangChain tool-calling loop
│   │   ├── services.py      # Availability, pricing, booking logic
│   │   ├── email_service.py # Guest + staff email templates
│   │   ├── rag.py           # pgvector indexing + similarity search
│   │   ├── models.py        # SQLAlchemy ORM models
│   │   ├── config.py        # Pydantic settings (reads .env)
│   │   └── seed.py          # Idempotent DB seeder from data/
│   ├── data/properties/
│   │   └── leisureville-sigiriya/
│   │       ├── property.json        # Rooms, experiences, settings
│   │       └── knowledge/*.md       # FAQ, facilities, location — fed into RAG
│   ├── alembic/versions/    # DB migrations (auto-applied on startup)
│   └── tests/               # pytest — pricing, availability, booking, RAG
│
├── website/
│   ├── app/                 # Next.js App Router pages
│   │   ├── page.jsx         # Homepage
│   │   ├── rooms/           # Rooms listing
│   │   ├── experiences/     # Nearby attractions
│   │   ├── location/        # Getting here
│   │   ├── book/            # Full-page AI concierge chat
│   │   ├── my-booking/      # Guest booking lookup by email
│   │   ├── payment/         # PayHere return / cancel pages
│   │   └── admin/           # Admin dashboard (requires auth)
│   ├── components/
│   │   ├── AdminPanel.jsx   # Full admin dashboard
│   │   ├── ChatWidget.jsx   # Floating chat launcher
│   │   ├── ChatPanel.jsx    # SSE streaming chat UI + all event cards
│   │   └── VoiceAgent.jsx   # Voice concierge (WebSocket + audio)
│   └── lib/
│       ├── concierge-api.js # Guest-facing API client
│       ├── admin-api.js     # Admin API client
│       └── auth.js          # NextAuth config
│
├── frontend/                # Legacy embeddable Vite widget (not used by website)
│   └── public/embed.js      # Drop-in script for embedding chat on external sites
│
├── docker-compose.yml
└── .env.example
```

---

## How It Works

```
Web / Voice                              WhatsApp
──────────────────────────────           ───────────────────────────
Guest types / speaks a message           Customer sends WhatsApp message
   │                                        │
   ▼                                        ▼
ChatPanel.jsx / VoiceAgent.jsx           ADA WhatsApp Gateway (SLTMobitel)
POST /api/properties/{slug}/chat/stream     │
   │                                     POST /whatsapp/inbound
   └────────────────────┬────────────────────┘
                        ▼
           FastAPI  →  ConciergeAgent  (LangChain, scoped to ONE property)
                          │
                          ├── show_date_picker      list_room_types
                          ├── check_availability    get_quote
                          ├── create_reservation    lookup_reservation
                          ├── modify_reservation    cancel_reservation
                          ├── search_knowledge ──► pgvector
                          ├── request_guest_details  prefill_guest_details
                          ├── recommend_experiences  log_service_request
                          └── request_human
                          │
                          ▼
                      services.py  (availability, pricing, booking lock)
                          │
                          ▼
                      PostgreSQL 16 + pgvector
```

**Key design decisions**

- **LLM never calculates prices or decides availability.** It only relays what `services.py` returns — no hallucinated rates or phantom rooms.
- **No overbooking.** A PostgreSQL advisory lock is acquired per room type inside every booking transaction.
- **Write actions require consent.** Bookings, modifications, and cancellations require `guest_confirmed=true`; the tool refuses otherwise.
- **New bookings start as `pending`.** Staff confirm in the admin dashboard. Confirmation email goes to guest only after staff confirm.
- **Tenant isolation.** Every query filters by `property_id`; knowledge search is scoped per property.
- **Rate limiting.** Per-session and per-IP token-bucket limits on `/chat`; login throttled to 5 attempts / 15 min per IP.

---

## Booking Flow

```
1. Guest says "I want to book"
   → Agent calls show_date_picker → inline calendar appears in chat

2. Guest picks dates
   → Agent asks for adult count

3. Guest states guest count
   → Agent calls check_availability → room cards with prices appear

4. Guest selects a room
   → Guest details form appears (name, email, phone)

5. Guest fills the form → Continue
   → Agent calls get_quote → price breakdown shown
   → Agent asks for confirmation

6. Guest confirms
   → Reservation created → Confirmation card with reference number
   → If PayHere is configured: Pay Now button appears
   → Booking received email sent to guest; alert sent to staff
```

---

## Admin Dashboard

Access at `/admin`. Sign in with Google OAuth or email + password (set via Settings → Credentials).

| Tab | Description |
|---|---|
| **Overview** | Today's arrivals / departures / in-house · Revenue MTD · ADR · RevPAR · Occupancy · 14-day forecast · Pending bookings alert |
| **Bookings** | Full list · Search / filter by status and date range · Confirm / cancel · Resend confirmation email |
| **Transfers** | Airport transfer requests · Confirm / cancel |
| **Calendar** | Month grid with occupancy bars · Blocked-date stripes · Day detail panel |
| **Conversations** | Chat and WhatsApp transcripts · Handoff flag · Mark resolved |
| **Knowledge Base** | Upload PDF / DOCX · Create / edit / delete KB chunks |
| **Rooms** | Room type CRUD — name, rate, inventory, amenities, image |
| **Analytics** | Revenue trend · Occupancy · Booking sources · Lead-time distribution · Room performance · Custom date range |
| **Experiences** | Nearby attractions CRUD |
| **Blocked Dates** | Block single days or ranges · Per-room or all-rooms · Reason tags · Inline calendar picker |
| **Service Requests** | In-stay guest requests · Status flow (open → in progress → done) |
| **Emails** | Manually trigger pre-arrival batch or review request batch · Send test email |
| **Settings** | AI name, tone, greeting · Check-in/out times, meal plans, cancellation policy, weekend uplift · Admin credentials |

---

## Automated Emails

Background task runs hourly:

| Trigger | Recipient |
|---|---|
| Booking received | Guest — pending confirmation notice (immediate) |
| Booking confirmed | Guest — confirmation with full details |
| Booking cancelled | Guest — cancellation notice |
| Pre-arrival | Guest — reminder ~48 h before check-in |
| Review request | Guest — review link after checkout |
| New booking alert | Staff (`STAFF_EMAIL`) — immediate |

All emails are silent no-ops when `SMTP_HOST` is not set.

---

## WhatsApp Integration (ADA Gateway)

**Endpoint:** `POST /whatsapp/inbound`  
**Health check:** `GET /` → `{"ok": true}` (required by the gateway)

**Setup:**

1. Add to `.env`:
   ```
   WA_GATEWAY_SECRET=<gateway secret from portal>
   WA_PROJECT_CODE=<project code from portal>
   WA_SLUG=leisureville-sigiriya
   ```
2. Deploy backend to a public HTTPS URL.
3. In the gateway portal → **Onboard / Connect agent**:
   - **Agent base URL:** `https://your-backend-domain` *(just the domain, no path)*
   - **Inbound path:** `/whatsapp/inbound` *(pre-filled)*
   - **Reply mode:** Agent
4. Use the portal **Test message** button to verify.

**How it works:** Each customer WhatsApp number gets its own conversation thread. The same `ConciergeAgent` runs in text mode — no calendar widgets, asks for dates as plain text. Conversations appear in the admin **Conversations** tab (prefixed `wa:`).

---

## Blocked Dates

Block nights so guests cannot book them (e.g. for maintenance or private events).

**Via admin panel (Blocked Dates tab):**
1. Click **Block dates**
2. Select a day or range on the inline calendar
3. Choose scope (all rooms or specific room) and reason
4. Click **Confirm block**

**Via API (programmatic / SLT sync):**
```bash
POST /api/admin/{slug}/blocked-dates/sync
X-Admin-Token: <your-admin-token>
Content-Type: application/json

{
  "dates": ["2026-12-26", "2026-12-27"],
  "room_type_id": null,
  "reason": "slt_internal"
}
```

---

## Adding a Property

1. Create `backend/data/properties/<slug>/property.json` — use `leisureville-sigiriya/property.json` as the template.
2. Add `backend/data/properties/<slug>/knowledge/*.md` — FAQs, policies, facilities.
3. Restart the backend: `docker compose up --build -d backend`

Key `property.json` fields:

| Field | Example | Description |
|---|---|---|
| `slug` | `"my-villa"` | URL-safe identifier |
| `name` | `"My Villa"` | Display name |
| `currency` | `"LKR"` | ISO 4217 currency code |
| `timezone` | `"Asia/Colombo"` | IANA timezone |
| `max_advance_days` | `90` | How far ahead guests can book |
| `max_stay_nights` | `14` | Maximum nights per booking |
| `weekend_days` | `[4, 5]` | 0=Mon…6=Sun; affects weekend uplift |
| `weekend_uplift_pct` | `10` | % added to base rate on weekend nights |
| `meal_plans` | `{"RO": 0, "BB": 500}` | Extra cost per adult per night above RO |
| `free_cancellation_days` | `7` | Days before arrival for penalty-free cancel |
| `contact.email` | `"villa@example.com"` | Used as the From address in guest emails |
| `contact.review_url` | `"https://g.page/..."` | Link in post-checkout review email |

---

## Running Tests

```bash
cd backend
DATABASE_URL=postgresql+psycopg://hotel:hotel@localhost:5432/hotel_test pytest -q
```

Tests reset the target database on each run — point them at a **separate test database**.

Coverage: pricing maths, weekend uplift, overbooking protection, occupancy, modify/cancel flows, transfer validation, RAG tenant isolation, booking confirmation guard, full chat and admin API.

---

## Database Migrations

Migrations run automatically on every startup via `init_db()`. To create a new migration after a model change:

```bash
cd backend
alembic revision --autogenerate -m "describe the change"
# Applied automatically on next container restart
```

---

## Environment Variables

### Required (backend refuses to start without these)

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | GPT-4o-mini chat agent + text-embedding-3-small |
| `ADMIN_TOKEN` | ≥ 16 chars — super-admin token for the dashboard |
| `JWT_SECRET` | ≥ 16 chars — signs per-property login tokens |
| `NEXTAUTH_SECRET` | ≥ 32 chars — signs NextAuth session cookies |
| `NEXTAUTH_URL` | Public URL of the website, e.g. `https://your-domain.com` |

### Admin access

| Variable | Description |
|---|---|
| `ALLOWED_ADMIN_EMAILS` | Comma-separated emails allowed to access `/admin` |
| `GOOGLE_CLIENT_ID` | Enables Google OAuth sign-in on admin panel |
| `GOOGLE_CLIENT_SECRET` | Required alongside `GOOGLE_CLIENT_ID` |

### Production settings

| Variable | Default | Description |
|---|---|---|
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins — set to your domain in production |
| `APP_URL` | `http://localhost:3001` | Public website URL — used for PayHere redirect URLs |
| `NEXT_PUBLIC_API_URL` | *(empty)* | Backend public URL for the voice agent WebSocket — only needed if backend is on a different domain than the website |

### Email (optional — all silent if `SMTP_HOST` is empty)

| Variable | Description |
|---|---|
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | Default `587` (STARTTLS) |
| `SMTP_USER` | SMTP login |
| `SMTP_PASS` | SMTP password |
| `EMAIL_FROM` | Sender address (falls back to `SMTP_USER`) |
| `STAFF_EMAIL` | Where new-booking alerts are sent |

### PayHere (optional)

| Variable | Description |
|---|---|
| `PAYHERE_MERCHANT_ID` | Enables Pay Now button in chat after booking |
| `PAYHERE_MERCHANT_SECRET` | Used for hash verification |
| `PAYHERE_SANDBOX` | `true` for sandbox, `false` for live (default `true`) |
| `PAYHERE_NOTIFY_URL` | Publicly reachable URL for IPN callbacks |

### WhatsApp (optional)

| Variable | Description |
|---|---|
| `WA_GATEWAY_SECRET` | Sent by gateway in `X-Gateway-Secret` header — we reject mismatches |
| `WA_PROJECT_CODE` | Project code assigned in the gateway portal |
| `WA_SLUG` | Property slug this WhatsApp number serves |
