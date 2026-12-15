# AI Hotel Concierge & Booking System

A full-stack AI-powered concierge and booking platform for hotels, villas, guesthouses, and holiday apartments. Guests chat through an embeddable widget on the property website; staff manage everything from a warm-themed admin dashboard.

**The AI concierge can:** answer room and policy questions (RAG over each property's knowledge base) · check live availability · quote exact rates (weekends, meal plans) · create, look up, modify and cancel reservations · arrange airport transfers · recommend nearby experiences · log in-stay service requests · hand off to a human agent.

**Channels:** Embeddable chat widget · Full-page chat · Voice agent (WebRTC) · WhatsApp (via ADA Gateway)

**Live property:** Leisureville Sigiriya — a holiday bungalow in Kimbissa, Sigiriya, Sri Lanka.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Website** | Next.js 14 (App Router) + NextAuth 4 |
| **Admin panel** | Single-file React component inside Next.js |
| **AI Agent** | LangChain + OpenAI GPT-4o-mini (tool-calling) |
| **Knowledge / RAG** | pgvector + OpenAI text-embedding-3-small |
| **Backend API** | FastAPI + Alembic migrations |
| **Database** | PostgreSQL 16 + pgvector |
| **Email** | stdlib smtplib (STARTTLS) via FastAPI BackgroundTasks |
| **Auth** | Per-property JWT (24 h) + Google OAuth + global admin token |
| **WhatsApp** | ADA WhatsApp Gateway (SLTMobitel) — `POST /whatsapp/inbound` |
| **Deployment** | Docker Compose |

---

## Quick Start (Docker)

```bash
cp .env.example .env
# Set: OPENAI_API_KEY, ADMIN_TOKEN (≥16 chars), JWT_SECRET (≥16 chars)
# Optional: GOOGLE_CLIENT_ID (enables Google sign-in on admin panel)

docker compose up --build
```

| Service | URL |
|---|---|
| **Property website** | http://localhost:3001 |
| **Admin dashboard** | http://localhost:3001/admin |
| **Backend API + docs** | http://localhost:8000/docs |

> The backend seeds the database on every start (`app.seed`). Seeding is idempotent — room types and transfers upsert by code/route so existing bookings are never affected.

---

## Project Structure

```
hotel-concierge/
├── backend/
│   ├── app/
│   │   ├── main.py          # All FastAPI routes
│   │   ├── agent.py         # ConciergeAgent — LangChain tool-calling loop
│   │   ├── services.py      # Availability, pricing, booking logic
│   │   ├── email_service.py # Guest + staff email templates
│   │   ├── rag.py           # pgvector indexing + similarity search
│   │   ├── models.py        # SQLAlchemy ORM models
│   │   ├── config.py        # Pydantic settings (reads .env)
│   │   └── seed.py          # Idempotent DB seeder from data/
│   ├── data/properties/
│   │   └── leisureville-sigiriya/
│   │       ├── property.json        # Rooms, transfers, experiences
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
│   │   └── admin/           # Admin dashboard (requires auth)
│   ├── components/
│   │   ├── AdminPanel.jsx   # Full admin dashboard (single component)
│   │   ├── ChatWidget.jsx   # Floating chat launcher + panel
│   │   ├── ChatPanel.jsx    # SSE streaming chat UI + all event cards
│   │   └── VoiceAgent.jsx   # Voice concierge (WebSocket)
│   └── lib/
│       ├── concierge-api.js # Guest-facing API client
│       ├── admin-api.js     # Admin API client
│       └── experiences-data.js  # Static nearby attractions
│
└── docker-compose.yml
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
           FastAPI  →  ConciergeAgent  (LangChain, tools scoped to ONE property)
                          │
                          ├── show_date_picker        list_room_types
                          ├── check_availability      get_quote
                          ├── create_reservation      lookup_reservation
                          ├── modify_reservation      cancel_reservation
                          ├── list_transfer_options   book_transfer
                          ├── search_knowledge ──►  pgvector
                          ├── request_guest_details   prefill_guest_details
                          ├── recommend_experiences   log_service_request
                          └── request_human
                          │
                          ▼
                      services.py  (availability check, pricing, booking lock)
                          │
                          ▼
                      PostgreSQL
```

**Key design decisions:**

- **The LLM never calculates prices or decides availability.** It only relays what `services.py` returns — no hallucinated rates or phantom rooms.
- **Prices are exact.** Flat base rate per room per night; optional weekend uplift configurable per property. No hidden taxes or charges.
- **Write actions require consent.** Bookings, modifications, cancellations, and transfers require `guest_confirmed=true`; the tool refuses otherwise.
- **No overbooking.** A PostgreSQL advisory lock (`pg_advisory_xact_lock`) is acquired per room type inside each booking transaction.
- **New bookings are `pending`.** Staff confirm in the admin dashboard. The agent never accepts payment details.
- **Booking window.** The online system accepts reservations for stays beginning within the next 14 days only.
- **Tenant isolation.** Every query filters by `property_id`; knowledge search is scoped per property.
- **Rate limiting.** Per-session and per-IP token-bucket limits on `/chat`; login limited to 5 attempts / 15 min per IP.
- **Calendar fallback.** If the LLM responds with the word "calendar" but forgets to call `show_date_picker`, the backend detects this and injects the event automatically — the calendar always appears.
- **Guest form is always blank.** The chat widget never pre-fills guest details from any login session. Guests enter their own name, email and phone each time.

---

## Booking Flow

```
1. Guest says "I want to book a room"
   → Agent calls show_date_picker → inline calendar appears in chat

2. Guest selects dates from calendar
   → Sends "Check-in: DD Mon YYYY, Check-out: DD Mon YYYY (N nights)"
   → Agent asks for adult count

3. Guest states adults (+ children if any)
   → Agent calls check_availability → AvailabilityCard shows rooms with prices

4. Guest selects a room (Select → button)
   → Sends "I'd like to book the [Room] (room type: XX) — dates, N adults, RO"
   → Agent calls request_guest_details → GuestDetailsCard form appears

5. Guest fills name, email, phone → Continue
   → Agent calls get_quote → QuoteCard shows full price breakdown
   → Agent asks "Shall I confirm this booking?"

6. Guest says yes
   → Agent calls create_reservation → BookingConfirmationCard appears
   → Confirmation email sent to guest; alert sent to staff
```

---

## Security Requirements

The backend **refuses to start** with weak secrets:

| Variable | Minimum | Description |
|---|---|---|
| `ADMIN_TOKEN` | 16 characters | Super-admin master token |
| `JWT_SECRET` | 16 characters | Signs per-property login JWTs |

---

## Admin Dashboard

Access at `/admin`. Supports Google OAuth (`GOOGLE_CLIENT_ID`) or email + password per property.

> **Note:** The admin Google login is for staff only. It never pre-fills the guest chat widget or guest booking lookup form.

| Tab | What it does |
|---|---|
| **Overview** | Today's arrivals / departures / in-house · Revenue MTD · ADR · RevPAR · Occupancy % · 14-day revenue forecast · Pending bookings alert |
| **Bookings** | Full bookings list with status filter, search, date range · Confirm / cancel · Resend confirmation email |
| **Transfers** | Airport transfer requests · Confirm / cancel |
| **Calendar** | Month grid with occupancy bars and blocked-date stripes · Day detail panel (arrivals, in-house, departures) |
| **Conversations** | Chat transcripts with handoff flag · Mark resolved |
| **Knowledge Base** | Upload markdown docs · Create / edit / delete KB chunks · Re-indexed automatically on backend restart |
| **Rooms** | Room type CRUD — name, rate, inventory, amenities, image |
| **Analytics** | Total revenue hero · KPI cards (lead time, avg stay, cancellation rate) · 12-month revenue trend · 6-month occupancy · Booking sources · Lead-time distribution · Room performance |
| **Experiences** | Nearby attractions CRUD — category, description, price, tags, family-friendly |
| **Promo Codes** | Percentage or fixed-amount discount codes · Expiry, min nights, max uses |
| **Transfer Options** | Vehicle options (route, vehicle type, capacity, price, duration) |
| **Blocked Dates** | Block single days or date ranges with an inline calendar picker · Per-room or all-rooms scope · Reason tags (SLT Internal / Maintenance / Manual) · Already-blocked dates highlighted in picker · Blocked dates shown as red stripes in Calendar tab and in guest calendar |
| **Service Requests** | In-stay guest requests · Status management (open → in progress → done) |
| **Emails** | Manually trigger pre-arrival batch or review request batch |
| **Settings** | AI assistant name, tone, greeting, suggestions · Check-in/out times, meal plans, cancellation policy, weekend uplift · Credentials |

---

## Blocked Dates

Blocked dates prevent guest bookings on specific nights. They appear as:
- **Red diagonal stripes** with a "Blocked" label in the admin Calendar tab
- **Red cells** in the guest booking calendar (unselectable as check-in; selectable as check-out only — checkout morning does not occupy the blocked night)

**Adding blocks via admin panel (Blocked Dates tab):**
1. Click **Block dates**
2. Use the inline calendar — click once for a single day, click a second date for a range
3. Choose **Applies to** (all rooms or a specific room type)
4. Choose **Reason** (SLT Internal / Maintenance / Manual)
5. Click **Confirm block**

**Adding blocks via API (SLT sync):**
```bash
POST /api/admin/{slug}/blocked-dates/sync
Authorization: Bearer <admin_token>
Content-Type: application/json

{
  "dates": ["2026-12-26", "2026-12-27"],
  "room_type_id": null,
  "reason": "slt_internal"
}
```

---

## Automated Emails

The backend runs an hourly background task that dispatches:

| Trigger | Timing | Recipient |
|---|---|---|
| **Booking received** | Immediately after booking | Guest — pending confirmation notice |
| **Booking confirmed** | When staff confirm | Guest — confirmation with details |
| **Booking cancelled** | When staff cancel | Guest — cancellation notice |
| **Pre-arrival** | ~48 h before check-in | Guest — reminder + directions CTA |
| **Review request** | After checkout (within 30 days) | Guest — link to review page |
| **New booking alert** | Immediately | Staff (`STAFF_EMAIL`) |

All emails are silent no-ops when `SMTP_HOST` is not configured.

---

## Adding a Property

1. Create `backend/data/properties/<slug>/property.json` — see `leisureville-sigiriya/property.json` for the full schema.
2. Add `backend/data/properties/<slug>/knowledge/*.md` — FAQs, policies, facilities.
3. Rebuild and restart the backend: `docker compose build backend && docker compose up -d backend`

Key `property.json` fields:

| Field | Description |
|---|---|
| `slug` | URL-safe identifier, e.g. `my-villa` |
| `name` | Property display name |
| `kind` | e.g. `villa`, `hotel`, `bungalow` |
| `currency` | e.g. `LKR`, `USD` |
| `timezone` | e.g. `Asia/Colombo` |
| `check_in_time` / `check_out_time` | e.g. `"14:00"` / `"11:00"` |
| `weekend_days` | Array of weekday ints (0=Mon … 6=Sun) counted as weekend |
| `weekend_uplift_pct` | Extra % on weekend nights (0 to disable) |
| `meal_plans` | Object: `{"RO": 0, "BB": 500}` (cost per adult per night above RO) |
| `free_cancellation_days` | Days before arrival for penalty-free cancel |
| `max_stay_nights` | Maximum nights per booking |
| `max_advance_days` | How far ahead guests can book |
| `assistant_name` | Concierge AI name shown in chat |
| `tone` | Personality tone, e.g. `"warm and professional"` |
| `contact.phone` | Staff contact phone |
| `contact.email` | Staff contact email |
| `contact.accent` | Chat widget accent colour (hex) |
| `contact.review_url` | Link used in post-checkout review email |

> Pricing is flat base rate per night with optional weekend uplift. There are no seasonal rate multipliers.

---

## WhatsApp Integration (ADA Gateway)

The backend includes a WhatsApp inbound endpoint that connects to the SLTMobitel ADA gateway. When configured, customers can chat with the AI concierge over WhatsApp — the same booking flow works via text, with no UI widgets needed.

**Endpoint:** `POST /whatsapp/inbound`
**Health check:** `GET /` → returns `{"ok": true}` (required by the gateway Health button)

**Setup (after receiving credentials from gateway admin):**

1. Add to `.env`:
   ```
   WA_GATEWAY_SECRET=<secret from portal>
   WA_PROJECT_CODE=<project code>
   WA_SLUG=leisureville-sigiriya
   ```
2. Deploy the backend to a public HTTPS URL (the gateway cannot reach localhost)
3. In the developer portal → **Connect agent**:
   - **Base URL:** `https://your-backend-domain`
   - **Inbound path:** `/whatsapp/inbound`
   - **Reply mode:** Agent
4. Use the portal **Test message** button to verify the connection

**How it works:**
- Each customer WhatsApp number gets its own conversation thread (keyed by `conversation_key`)
- The same `ConciergeAgent` runs in WhatsApp mode: no calendar/form widgets — it asks for dates and guest details as plain text
- Conversations appear in the admin **Conversations** tab alongside web chat sessions (prefixed `wa:`)
- Bookings created via WhatsApp trigger the same confirmation emails as web bookings

---

## Database Migrations

Migrations run automatically on startup via `init_db()`.

```bash
# After a model change:
cd backend
alembic revision --autogenerate -m "describe the change"
# Applied automatically on next container restart
```

---

## Running Tests

```bash
cd backend
DATABASE_URL=postgresql+psycopg://hotel:hotel@localhost:5432/hotel_test pytest -q
```

Tests reset the target database on each run — point them at a separate one.

Coverage includes: pricing maths, weekend uplift, overbooking protection, occupancy calculations, modify/cancel flows, transfer validation, RAG tenant isolation, booking confirmation guard, and the full chat + admin API.

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | Yes | GPT-4o-mini chat + embeddings |
| `ADMIN_TOKEN` | Yes | ≥16 chars — super-admin token |
| `JWT_SECRET` | Yes | ≥16 chars — signs property JWTs |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `GOOGLE_CLIENT_ID` | No | Enables Google sign-in on admin panel (staff only) |
| `ALLOWED_ADMIN_EMAILS` | No | Comma-separated emails allowed via Google OAuth |
| `SMTP_HOST` | No | Leave empty to disable all email |
| `SMTP_PORT` | No | Default 587 (STARTTLS) |
| `SMTP_USER` | No | SMTP login |
| `SMTP_PASS` | No | SMTP password |
| `EMAIL_FROM` | No | Sender address (falls back to `SMTP_USER`) |
| `STAFF_EMAIL` | No | Where new-booking alerts are sent |
| `CORS_ORIGINS` | No | Comma-separated origins; default `*` |
| `HISTORY_TURNS` | No | Past messages fed to agent; default 20 |
| `PAYHERE_MERCHANT_ID` | No | PayHere merchant ID (enables Pay Now button in chat) |
| `PAYHERE_MERCHANT_SECRET` | No | PayHere merchant secret (hash verification) |
| `PAYHERE_SANDBOX` | No | `true` for sandbox, `false` for live; default `true` |
| `PAYHERE_NOTIFY_URL` | No | Publicly reachable URL for PayHere IPN callbacks |
| `PAYHERE_RETURN_URL` | No | Where PayHere redirects after successful payment |
| `PAYHERE_CANCEL_URL` | No | Where PayHere redirects on payment cancel |
| `WA_GATEWAY_SECRET` | No | ADA WhatsApp Gateway secret (enables WhatsApp integration) |
| `WA_PROJECT_CODE` | No | Gateway project code assigned by admin |
| `WA_SLUG` | No | Property slug this WhatsApp number serves (default: `leisureville-sigiriya`) |
