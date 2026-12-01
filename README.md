# AI Hotel Concierge & Booking System

A full-stack AI-powered concierge and booking platform for hotels, villas, guesthouses, and holiday apartments. Guests chat through an embeddable widget on the property website; staff manage everything from a warm-themed admin dashboard.

**The AI concierge can:** answer room and policy questions (RAG over each property's knowledge base) · check live availability · quote exact rates (seasons, weekends, meal plans) · create, look up, modify and cancel reservations · arrange airport transfers · recommend nearby experiences · validate promo codes · log in-stay service requests · hand off to a human agent.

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
| **Deployment** | Docker Compose |

---

## Quick Start (Docker)

```bash
cp .env.example .env
# Set: OPENAI_API_KEY, ADMIN_TOKEN (≥16 chars), JWT_SECRET (≥16 chars)
# Set: GOOGLE_CLIENT_ID (optional — enables Google sign-in on admin panel)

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
│   │   ├── main.py          # All FastAPI routes (~2400 lines)
│   │   ├── agent.py         # ConciergeAgent — LangChain tool-calling loop
│   │   ├── services.py      # Availability, pricing, booking logic
│   │   ├── email_service.py # Guest + staff email templates
│   │   ├── rag.py           # pgvector indexing + similarity search
│   │   ├── models.py        # SQLAlchemy ORM models
│   │   ├── config.py        # Pydantic settings (reads .env)
│   │   └── seed.py          # Idempotent DB seeder from data/
│   ├── data/properties/
│   │   └── leisureville-sigiriya/
│   │       ├── property.json        # Rooms, seasons, transfers, experiences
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
│   │   ├── book/            # AI concierge booking page (requires login)
│   │   ├── my-booking/      # Guest booking lookup
│   │   └── admin/           # Admin dashboard (requires auth)
│   ├── components/
│   │   ├── AdminPanel.jsx   # Full admin dashboard
│   │   ├── ChatWidget.jsx   # Floating chat button + panel
│   │   ├── ChatPanel.jsx    # SSE streaming chat UI
│   │   └── VoiceAgent.jsx   # Voice concierge (WebSocket)
│   └── lib/
│       ├── admin-api.js     # Admin API client
│       └── experiences-data.js  # Static nearby attractions
│
└── docker-compose.yml
```

---

## How It Works

```
Guest types a message
   │
   ▼
ChatPanel.jsx  →  POST /api/properties/{slug}/chat/stream  (SSE)
   │
   ▼
FastAPI  →  ConciergeAgent (LangChain, tools scoped to ONE property)
              │
              ├── check_availability      list_transfer_options
              ├── get_quote               book_transfer
              ├── create_reservation      log_service_request
              ├── lookup_reservation      search_knowledge ──► pgvector
              ├── modify_reservation      request_human
              ├── cancel_reservation      request_guest_details
              └── prefill_guest_details
              │
              ▼
          services.py  (availability check, pricing, booking lock)
              │
              ▼
          PostgreSQL
```

**Key design decisions:**
- **The LLM never calculates prices or decides availability.** It only relays what `services.py` returns — no hallucinated rates or phantom rooms.
- **Prices are exact.** No taxes or service charges added on top of the room rate.
- **Write actions require consent.** Bookings, modifications, cancellations, and transfers require `guest_confirmed=true`; the tool refuses otherwise.
- **No overbooking.** A PostgreSQL advisory lock (`pg_advisory_xact_lock`) is acquired per room type inside each booking transaction.
- **New bookings are `pending`.** Staff confirm in the admin dashboard. The agent never accepts payment details.
- **Booking window.** The online system accepts reservations for stays beginning within the next 14 days only.
- **Tenant isolation.** Every query filters by `property_id`; knowledge search is scoped per property.
- **Rate limiting.** Per-session and per-IP token-bucket limits on `/chat`; login limited to 5 attempts / 15 min per IP.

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

| Tab | What it does |
|---|---|
| **Overview** | Today's arrivals / departures / in-house · Revenue MTD · ADR · RevPAR · Occupancy % · 14-day revenue forecast · Pending bookings alert |
| **Bookings** | Full bookings list with status filter, search, date range · Confirm / cancel · Resend confirmation email |
| **Transfers** | Airport transfer requests · Confirm / cancel |
| **Calendar** | Month grid with occupancy bars · Day detail panel (arrivals, in-house, departures) |
| **Conversations** | Chat transcripts with handoff flag · Mark resolved |
| **Knowledge Base** | Upload markdown docs · Create / edit / delete KB chunks · Re-indexed automatically on backend restart |
| **Rooms** | Room type CRUD — name, rate, inventory, amenities, image |
| **Seasons** | Date-range pricing seasons with rate multipliers and min-night rules |
| **Analytics** | Total revenue hero · KPI cards (lead time, avg stay, cancellation rate) · 12-month revenue trend · 6-month occupancy · Booking sources · Lead-time distribution · Room performance |
| **Experiences** | Nearby attractions CRUD — category, description, price, tags, family-friendly |
| **Promo Codes** | Percentage or fixed-amount discount codes · Expiry, min nights, max uses |
| **Transfer Options** | Vehicle options (route, vehicle type, capacity, price, duration) |
| **Blocked Dates** | Manual blocks + SLT sync · Prevents availability on blocked nights |
| **Service Requests** | In-stay guest requests · Status management (open → in progress → done) |
| **Emails** | Manually trigger pre-arrival batch or review request batch |
| **Settings** | AI assistant name, tone, greeting, suggestions · Check-in/out times, meal plans, cancellation policy, weekend uplift · Credentials |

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
3. Restart the backend. Seeding is idempotent.

Key `property.json` fields: `slug`, `name`, `kind`, `currency`, `timezone`, `check_in_time`, `check_out_time`, `weekend_uplift_pct`, `weekend_days` (0=Mon … 6=Sun), `meal_plans`, `free_cancellation_days`, `max_stay_nights`, `max_advance_days`, `assistant_name`, `tone`, `contact.phone`, `contact.email`, `contact.accent` (widget colour), `contact.review_url`.

---

## Database Migrations

Migrations run automatically on startup via `init_db()`.

```bash
# After a model change:
cd backend
alembic revision --autogenerate -m "describe the change"
# Applied automatically on next restart
```

---

## Running Tests

```bash
cd backend
DATABASE_URL=postgresql+psycopg://hotel:hotel@localhost:5432/hotel_test pytest -q
```

Tests reset the target database on each run — point them at a separate one. Coverage includes: pricing maths, seasonal rates, min-stay rules, overbooking protection, occupancy calculations, modify/cancel flows, transfer validation, RAG tenant isolation, the booking confirmation guard, and the full chat + admin API.

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | Yes | GPT-4o-mini chat + embeddings |
| `ADMIN_TOKEN` | Yes | ≥16 chars — super-admin token |
| `JWT_SECRET` | Yes | ≥16 chars — signs property JWTs |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `GOOGLE_CLIENT_ID` | No | Enables Google sign-in on admin panel |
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
| `PAYHERE_MERCHANT_SECRET` | No | PayHere merchant secret (used for hash verification) |
| `PAYHERE_SANDBOX` | No | `true` for sandbox, `false` for live; default `true` |
| `PAYHERE_NOTIFY_URL` | No | Publicly reachable URL for PayHere IPN — use ngrok for local dev |
| `PAYHERE_RETURN_URL` | No | Where PayHere redirects after successful payment |
| `PAYHERE_CANCEL_URL` | No | Where PayHere redirects on payment cancel |
