# AI Hotel Concierge & Booking System

> An AI-powered concierge and booking platform for hotels, villas, and holiday apartments. Guests chat or speak with an AI agent that answers questions, checks live availability, quotes exact rates, and creates reservations. Staff manage everything from a purpose-built admin dashboard.

**Status:** Production-ready  
**Technology stack:** Next.js 14 · FastAPI · PostgreSQL 16 + pgvector · OpenAI · Docker Compose

---

## 1. Project Overview

**Problem:** Small hotels and holiday villas lose bookings because they cannot respond to guest enquiries around the clock. Phone calls go unanswered after hours, WhatsApp messages pile up, and guests move on to competitors.

**Solution:** An always-on AI concierge that handles the full booking journey — from the first "what rooms do you have?" message through to a confirmed reservation — across web chat, voice, and WhatsApp. Property staff get a clean admin dashboard to review bookings, manage inventory, track conversations, and handle manual (phone/walk-in) bookings.

**Live property:** Leisureville Sigiriya — holiday bungalow in Kimbissa, Sigiriya, Sri Lanka.

**Intended users:**
- **Guests** — book and manage their stays through chat, voice, or WhatsApp
- **Property staff** — confirm bookings, upload receipts, manage rooms and content
- **Property owners** — analytics, settings, knowledge base management

---

## 2. Key Features

### Guest channels
- Floating chat widget (embeds on any page)
- Full-page AI concierge chat (`/book`)
- Voice agent — speak to book via WebRTC + OpenAI Realtime API
- WhatsApp via ADA Gateway (SLTMobitel)
- Phone call button with number tooltip on the chat widget

### AI concierge capabilities
- Answers room, policy, and facilities questions (RAG over property knowledge base)
- Checks live availability and quotes exact rates (weekday/weekend, meal plans, taxes)
- Creates, looks up, modifies, and cancels reservations
- Collects guest details via inline form (name, email, phone)
- Processes online payments via PayHere (optional)
- Arranges airport transfers
- Recommends nearby experiences
- Logs in-stay service requests
- Hands off to a human agent

### Admin dashboard (`/admin`)
- **Bookings** — full list with search, filter by status and date range, expandable action panel
- **Manual Booking** — create bookings taken by phone or walk-in with custom date picker and live room availability
- **Phone payment flow** — 3-step panel: Send payment details via WhatsApp → Upload receipt → Mark as paid & confirm
- **Calendar** — month grid with occupancy bars, blocked-date stripes, day detail panel
- **Conversations** — chat and WhatsApp transcripts, handoff flag, resolve
- **Knowledge Base** — upload PDF/DOCX, create/edit/delete KB entries
- **Rooms** — room type CRUD (name, rate, inventory, amenities, image)
- **Analytics** — revenue trend, occupancy, booking sources, lead-time distribution, custom date range
- **Experiences** — nearby attractions CRUD
- **Blocked Dates** — block single days or ranges, per-room or property-wide
- **Service Requests** — in-stay guest requests (open → in progress → done)
- **Emails** — trigger pre-arrival batch, review request batch, send test email
- **Settings** — AI name/tone/greeting, check-in/out times, meal plans, cancellation policy, admin credentials

### Reliability & safety
- No overbooking — PostgreSQL advisory lock per room type on every booking transaction
- LLM never calculates prices or decides availability — all figures come from `services.py`
- Write actions require explicit guest confirmation (`guest_confirmed=true`)
- Rate limiting on chat and login endpoints
- Tenant isolation — every query filters by `property_id`

---

## 3. System Architecture

```mermaid
flowchart TD
    G[Guest — Browser / Voice / WhatsApp] --> W[Next.js Website\nPort 3001]
    W -->|SSE stream / REST| B[FastAPI Backend\nPort 8000]
    WA[ADA WhatsApp Gateway\nSLTMobitel] -->|POST /whatsapp/inbound| B
    B --> AG[ConciergeAgent\nLangChain + GPT-4o-mini]
    AG -->|tool calls| SV[services.py\nAvailability · Pricing · Booking]
    AG -->|search_knowledge| VEC[(pgvector\nEmbeddings)]
    SV --> DB[(PostgreSQL 16)]
    VEC --> DB
    B -->|SMTP background task| EMAIL[Guest & Staff Emails]
    B -->|outbound API| WAO[WhatsApp Outbound\nADA Send API]
    ADM[Admin Browser] --> W
    W -->|X-Admin-Token proxy| B
```

**Component responsibilities**

| Component | Technology | Responsibility |
|---|---|---|
| Website | Next.js 14 App Router | Guest UI, voice agent, admin dashboard, NextAuth |
| Backend API | FastAPI + Uvicorn | All REST endpoints, agent orchestration, email, WhatsApp |
| AI Agent | LangChain + GPT-4o-mini | Tool-calling loop scoped per property |
| Knowledge / RAG | pgvector + text-embedding-3-small | Property FAQ and policy search |
| Voice | OpenAI Realtime API (WebSocket) | Speech-to-text, AI response, text-to-speech |
| Database | PostgreSQL 16 + pgvector | All data, bookings, conversations, embeddings |
| Email | SMTP via BackgroundTasks | Guest confirmations, pre-arrival, review requests |
| Payments | PayHere | Optional online payment at checkout |
| WhatsApp | ADA Gateway (SLTMobitel) | Inbound messages → agent · Outbound payment/confirmation |

**Typical booking flow:**
Guest message → Next.js → FastAPI → ConciergeAgent → tool call → services.py → PostgreSQL → response streamed back → guest sees confirmation card.

**Manual booking (phone/walk-in):**
Admin opens Manual Booking → fills guest details + selects dates on the custom calendar (shows live occupancy) → selects from available rooms only → creates booking → (if payment by bank transfer) sends WhatsApp with bank details → uploads receipt photo/PDF → marks as paid & confirms → guest receives confirmation email.

---

## 4. Project Structure

```text
hotel-concierge/
├── backend/
│   ├── app/
│   │   ├── main.py              # All FastAPI routes — booking, admin, agent, WhatsApp
│   │   ├── agent.py             # ConciergeAgent — LangChain tool-calling loop
│   │   ├── services.py          # Availability, pricing, booking, advisory lock
│   │   ├── email_service.py     # Guest + staff email templates
│   │   ├── rag.py               # pgvector indexing and similarity search
│   │   ├── models.py            # SQLAlchemy ORM models
│   │   ├── config.py            # Pydantic settings (reads .env)
│   │   └── seed.py              # Idempotent DB seeder from data/
│   ├── alembic/
│   │   └── versions/            # DB migrations (auto-applied on startup)
│   ├── data/
│   │   └── properties/
│   │       └── leisureville-sigiriya/
│   │           ├── property.json        # Rooms, pricing, meal plans, settings
│   │           └── knowledge/*.md       # FAQ, facilities, location — fed into RAG
│   ├── tests/                   # pytest — pricing, availability, booking, RAG
│   ├── Dockerfile
│   └── requirements.txt
│
├── website/
│   ├── app/                     # Next.js App Router pages
│   │   ├── page.jsx             # Homepage
│   │   ├── rooms/               # Room listing
│   │   ├── experiences/         # Nearby attractions
│   │   ├── location/            # Getting here / map
│   │   ├── book/                # Full-page AI concierge chat
│   │   ├── my-booking/          # Guest booking lookup by email
│   │   ├── payment/             # PayHere return / cancel pages
│   │   ├── admin/               # Admin dashboard (requires auth)
│   │   └── api/
│   │       └── admin/
│   │           ├── proxy/       # JSON proxy — adds X-Admin-Token server-side
│   │           ├── upload/      # KB file upload proxy (multipart)
│   │           └── receipt/     # Payment receipt upload/download proxy
│   ├── components/
│   │   ├── AdminPanel.jsx       # Full admin dashboard (all tabs)
│   │   ├── ChatWidget.jsx       # Floating chat + call button launcher
│   │   ├── ChatPanel.jsx        # SSE streaming chat UI + event cards
│   │   └── VoiceAgent.jsx       # Voice concierge (WebSocket + audio)
│   ├── lib/
│   │   ├── admin-api.js         # Admin API client
│   │   └── auth.js              # NextAuth config
│   ├── Dockerfile
│   └── package.json
│
├── frontend/                    # Embeddable Vite widget (external site drop-in)
│   └── public/embed.js
│
├── docker-compose.yml
├── .env.example                 # All variables documented with examples
└── README.md
```

---

## 5. Setup Guide

### Prerequisites

- Docker Desktop (Mac/Windows) or Docker Engine + Docker Compose (Linux)
- Git
- An OpenAI API key (`sk-...`)

### Local development (Docker — recommended)

**1. Clone the repository**

```bash
git clone https://github.com/primemarasinghe/hotel-concierge.git
cd hotel-concierge
```

**2. Create the environment file**

```bash
cp .env.example .env
```

Open `.env` and fill in at minimum:

```dotenv
OPENAI_API_KEY=sk-...

# Generate: openssl rand -hex 32
ADMIN_TOKEN=your-strong-secret-min-16-chars
JWT_SECRET=your-strong-secret-min-16-chars

# Generate: openssl rand -base64 32
NEXTAUTH_SECRET=your-strong-secret-min-32-chars
NEXTAUTH_URL=http://localhost:3001

ALLOWED_ADMIN_EMAILS=your@email.com
```

> The backend **refuses to start** if `ADMIN_TOKEN` or `JWT_SECRET` are missing or shorter than 16 characters.

**3. Start all services**

```bash
docker compose up --build -d
```

This builds all images, runs Alembic migrations automatically, seeds the database, and starts everything. First build takes 3–5 minutes (npm install + Next.js build).

**4. Verify**

| Service | URL |
|---|---|
| Property website | http://localhost:3001 |
| Admin dashboard | http://localhost:3001/admin |
| Backend API + Swagger docs | http://localhost:8000/docs |

**5. Admin sign-in**

Go to `http://localhost:3001/admin` and sign in with the Google account matching `ALLOWED_ADMIN_EMAILS`, or use **Email/Password** (set a password first via Settings → Credentials).

### Local development (without Docker)

Requires Python 3.11+, Node.js 20+, and a running PostgreSQL 16 instance with pgvector.

```bash
# Backend
cd backend
pip install -r requirements.txt
DATABASE_URL=postgresql+psycopg://hotel:hotel@localhost:5432/hotel \
  uvicorn app.main:app --reload --port 8000

# Website (separate terminal)
cd website
npm install
NEXTAUTH_SECRET=dev-secret NEXTAUTH_URL=http://localhost:3001 \
  npm run dev -- --port 3001
```

### Running tests

```bash
cd backend
DATABASE_URL=postgresql+psycopg://hotel:hotel@localhost:5432/hotel_test \
  pytest -q
```

> Tests reset the target database on each run — point them at a **separate** test database, never the development database.

---

## 6. Deployment Guide

The project ships as a three-service Docker Compose stack (`db` · `backend` · `website`). Deploy it on any host that supports Docker Compose — a Linux VPS, Railway, Render, or similar.

### Production prerequisites

- Linux VM or cloud host with Docker Engine and Docker Compose
- Domain name with HTTPS certificate
- Environment variables set securely (not committed to Git)
- Outbound SMTP access (for guest emails)
- Publicly reachable backend URL (required for WhatsApp and PayHere callbacks)

### Step-by-step deployment

**1. Set production environment variables**

Create `.env` on the server (or use your platform's secret manager):

```dotenv
OPENAI_API_KEY=sk-...

ADMIN_TOKEN=<strong-random-min-16-chars>
JWT_SECRET=<strong-random-min-16-chars>
NEXTAUTH_SECRET=<strong-random-min-32-chars>
NEXTAUTH_URL=https://your-domain.com

ALLOWED_ADMIN_EMAILS=staff@your-domain.com
CORS_ORIGINS=https://your-domain.com
APP_URL=https://your-domain.com

# Email
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@gmail.com
SMTP_PASS=your-app-password
STAFF_EMAIL=staff@your-domain.com

# WhatsApp (when credentials are provided)
WA_GATEWAY_SECRET=<from-portal>
WA_PROJECT_CODE=<from-portal>
WA_SLUG=leisureville-sigiriya
WA_PROJECT_KEY=<from-supervisor>
WA_SEND_URL=<from-supervisor>
```

**2. Build and start**

```bash
docker compose up --build -d
```

**3. Configure reverse proxy (Nginx example)**

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;

    location / {
        proxy_pass http://localhost:3001;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }

    location /api/ {
        proxy_pass http://localhost:8000;
    }

    location /whatsapp/ {
        proxy_pass http://localhost:8000;
    }
}
```

**4. Verify**

```bash
curl https://your-backend-domain/          # → {"ok": true}
curl https://your-backend-domain/docs      # → Swagger UI
```

Then open `https://your-domain.com` and `https://your-domain.com/admin`.

**5. Register WhatsApp webhook**

In the ADA Gateway portal → Onboard / Connect agent:
- **Agent base URL:** `https://your-backend-domain` (no path)
- **Inbound path:** `/whatsapp/inbound`
- **Reply mode:** Agent

### Useful operations

```bash
# Container status
docker compose ps

# Live logs
docker compose logs --tail=100 -f

# Restart a single service
docker compose restart backend

# Stop everything
docker compose down

# Stop and delete all data volumes (destructive)
docker compose down -v
```

### Database migrations

Migrations run automatically on every startup. To create a new migration after a model change:

```bash
cd backend
alembic revision --autogenerate -m "describe the change"
# Applied automatically on next container restart
```

### Security checklist

- Never commit `.env` files, passwords, or API keys
- Do not expose PostgreSQL port 5432 to the public internet
- Set `CORS_ORIGINS` to your exact domain in production (not `*`)
- Use HTTPS with a valid certificate
- Rotate `ADMIN_TOKEN` and `JWT_SECRET` immediately if either is ever exposed

---

## 7. API Documentation

**Interactive Swagger UI:** `http://localhost:8000/docs` (or your backend URL in production)

**Base URL:** `http://localhost:8000`  
**Format:** JSON  
**Authentication:** `X-Admin-Token: <ADMIN_TOKEN>` header on all `/api/admin/` endpoints

### Core guest endpoints

| Method | Endpoint | Description | Auth |
|---|---|---|---|
| GET | `/` | Health check | No |
| GET | `/api/properties` | List all properties | No |
| GET | `/api/properties/{slug}` | Property details, rooms, settings | No |
| POST | `/api/properties/{slug}/chat/stream` | Chat with the AI concierge (SSE stream) | No |
| GET | `/api/properties/{slug}/rooms` | Available room types | No |
| GET | `/api/properties/{slug}/blocked-dates` | Property-wide blocked dates (next 14 days) | No |
| GET | `/api/properties/{slug}/fully-booked-dates` | Fully booked dates (next 14 days) | No |
| POST | `/api/payhere/notify` | PayHere IPN callback | Signed hash |
| POST | `/whatsapp/inbound` | ADA WhatsApp Gateway inbound | Gateway secret |

### Admin endpoints (all require `X-Admin-Token`)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/admin/{slug}/summary` | Today's overview stats |
| GET | `/api/admin/{slug}/bookings` | List bookings (filter by status, date, search, page) |
| POST | `/api/admin/{slug}/bookings` | Create manual booking (phone/walk-in) |
| PATCH | `/api/admin/{slug}/bookings/{ref}` | Update booking status |
| POST | `/api/admin/{slug}/bookings/{ref}/resend` | Resend confirmation email |
| POST | `/api/admin/{slug}/bookings/{ref}/receipt` | Upload payment receipt |
| GET | `/api/admin/{slug}/bookings/{ref}/receipt` | Download payment receipt |
| POST | `/api/admin/{slug}/bookings/{ref}/send-payment-whatsapp` | Send bank transfer details to guest via WhatsApp |
| POST | `/api/admin/{slug}/bookings/{ref}/mark-paid` | Mark booking as paid and confirm |
| GET | `/api/admin/{slug}/rooms` | List room types |
| POST | `/api/admin/{slug}/rooms` | Create room type |
| PATCH | `/api/admin/{slug}/rooms/{id}` | Update room type |
| DELETE | `/api/admin/{slug}/rooms/{id}` | Delete room type |
| GET | `/api/admin/{slug}/rooms-availability` | Available rooms for a date range |
| GET | `/api/admin/{slug}/month-occupancy` | Per-day occupancy status for a month |
| GET | `/api/admin/{slug}/conversations` | List conversations |
| GET | `/api/admin/{slug}/conversations/{id}` | Full conversation transcript |
| POST | `/api/admin/{slug}/conversations/{id}/resolve` | Mark conversation resolved |
| GET | `/api/admin/{slug}/kb` | List knowledge base entries |
| POST | `/api/admin/{slug}/kb` | Create KB entry |
| PATCH | `/api/admin/{slug}/kb/{id}` | Update KB entry |
| DELETE | `/api/admin/{slug}/kb/{id}` | Delete KB entry |
| GET | `/api/admin/{slug}/analytics` | Revenue, occupancy, source breakdown |
| GET | `/api/admin/{slug}/calendar` | Month calendar with arrivals/departures |
| GET | `/api/admin/{slug}/blocked-dates` | List blocked dates |
| POST | `/api/admin/{slug}/blocked-dates` | Add blocked dates |
| POST | `/api/admin/{slug}/blocked-dates/sync` | Bulk sync blocked dates (SLT internal) |
| DELETE | `/api/admin/{slug}/blocked-dates/{id}` | Remove a blocked date |
| GET | `/api/admin/{slug}/settings` | Property AI + policy settings |
| PATCH | `/api/admin/{slug}/settings` | Update settings |

### Example: Create a manual booking

**Request**

```http
POST /api/admin/leisureville-sigiriya/bookings
Content-Type: application/json
X-Admin-Token: your-admin-token
```

```json
{
  "guest_name": "Priya Sharma",
  "email": "priya@example.com",
  "phone": "+94771234567",
  "check_in": "2026-12-27",
  "check_out": "2026-12-29",
  "room_type_code": "BR2",
  "adults": 2,
  "children": 0,
  "meal_plan": "RO",
  "special_requests": "Late check-in around 10 PM"
}
```

**Response — `201 Created`**

```json
{
  "reference": "LV-378Y6T",
  "guest_name": "Priya Sharma",
  "status": "pending",
  "check_in": "2026-12-27",
  "check_out": "2026-12-29",
  "total": 10000,
  "currency": "LKR"
}
```

### Example: Check room availability

```http
GET /api/admin/leisureville-sigiriya/rooms-availability?check_in=2026-12-27&check_out=2026-12-29
X-Admin-Token: your-admin-token
```

```json
{
  "rooms": [
    { "code": "BR1", "name": "Bedroom 1", "available": true,  "units_free": 1 },
    { "code": "BR2", "name": "Bedroom 2", "available": false, "units_free": 0 },
    { "code": "BR3", "name": "Bedroom 3", "available": true,  "units_free": 1 }
  ],
  "blocked_dates": []
}
```

**Common status codes:** `200` success, `201` created, `400` invalid input, `401` unauthenticated, `404` not found, `409` conflict (overbook / locked), `500` server error.

---

## 8. Usage Guide

### For guests — using the AI concierge

1. Open the property website and click the **chat bubble** (bottom-right corner).
2. Ask anything — room types, prices, availability, facilities.
3. When ready to book, the AI will guide you through dates → room selection → guest details → price confirmation.
4. Confirm the booking and you will receive a reference number. A confirmation email follows once staff approve.
5. To pay online, click **Pay Now** after confirming (if PayHere is enabled).
6. For voice — click the **microphone** icon inside the chat panel and speak naturally.
7. For phone enquiries — click the **phone icon** above the chat bubble to call the property directly.

### For guests — WhatsApp

Send any message to the property's WhatsApp number. The AI concierge replies exactly as it does on the web — ask about rooms, check availability, or make a booking, all in WhatsApp.

### For staff — managing bookings

1. Go to `/admin` and sign in.
2. The **Overview** tab shows today's arrivals, departures, and revenue at a glance.
3. Click **Bookings** to see all reservations. Use the status filter tabs and search box.
4. Click **Actions** on any booking row to expand the action panel:
   - **Standard bookings:** Confirm, cancel, or resend the confirmation email.
   - **Phone bookings:** Follow the 3-step payment flow — send WhatsApp → upload receipt → mark as paid.

### For staff — taking a manual booking (phone/walk-in)

1. Click **Manual Booking** (top-right of the Calendar / Bookings header).
2. Fill in guest name, email, and phone.
3. Select check-in and check-out dates on the visual calendar — yellow days have partial availability, red days are full or blocked.
4. Only available rooms appear in the dropdown once dates are selected.
5. Click **Create Booking** — the booking is created as `pending` with source `phone`.
6. Follow the phone payment flow in the booking's expanded action panel.

### For staff — blocking dates

1. Go to **Blocked Dates** tab.
2. Click **Block dates**, select a day or range, choose scope (all rooms or specific room), add a reason, and confirm.
3. Those dates immediately become unavailable for guest booking.

### For staff — managing the knowledge base

1. Go to **Knowledge Base** tab.
2. Upload a PDF or DOCX, or create a text entry manually.
3. The content is embedded into pgvector automatically and the AI concierge can answer questions from it immediately.

### Adding a new property

1. Create `backend/data/properties/<slug>/property.json` using `leisureville-sigiriya/property.json` as the template.
2. Add knowledge files: `backend/data/properties/<slug>/knowledge/*.md`.
3. Rebuild the backend: `docker compose up --build -d backend`.
4. The seeder runs on startup and registers the new property automatically.

### Using the API

```bash
# Health check
curl http://localhost:8000/

# List bookings (admin)
curl http://localhost:8000/api/admin/leisureville-sigiriya/bookings \
  -H "X-Admin-Token: your-admin-token"

# Sync blocked dates (SLT internal)
curl -X POST http://localhost:8000/api/admin/leisureville-sigiriya/blocked-dates/sync \
  -H "X-Admin-Token: your-admin-token" \
  -H "Content-Type: application/json" \
  -d '{"dates": ["2026-12-26", "2026-12-27"], "room_type_id": null, "reason": "slt_internal"}'
```

---

## Environment Variables Reference

### Required

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | GPT-4o-mini agent + text-embedding-3-small |
| `ADMIN_TOKEN` | ≥ 16 chars — super-admin token (`X-Admin-Token` header) |
| `JWT_SECRET` | ≥ 16 chars — signs per-property login tokens |
| `NEXTAUTH_SECRET` | ≥ 32 chars — signs NextAuth session cookies |
| `NEXTAUTH_URL` | Public website URL e.g. `https://your-domain.com` |
| `ALLOWED_ADMIN_EMAILS` | Comma-separated emails allowed to access `/admin` |

### Optional — Google OAuth

| Variable | Description |
|---|---|
| `GOOGLE_CLIENT_ID` | Enables Google sign-in on the admin panel |
| `GOOGLE_CLIENT_SECRET` | Required alongside `GOOGLE_CLIENT_ID` |

### Optional — Email

| Variable | Default | Description |
|---|---|---|
| `SMTP_HOST` | *(empty — disables email)* | SMTP server hostname |
| `SMTP_PORT` | `587` | STARTTLS port |
| `SMTP_USER` | | SMTP login |
| `SMTP_PASS` | | SMTP password / app password |
| `EMAIL_FROM` | `SMTP_USER` | Sender address |
| `STAFF_EMAIL` | | Where new-booking alerts are sent |

### Optional — PayHere

| Variable | Description |
|---|---|
| `PAYHERE_MERCHANT_ID` | Enables Pay Now button in chat |
| `PAYHERE_MERCHANT_SECRET` | Used for IPN hash verification |
| `PAYHERE_SANDBOX` | `true` for sandbox, `false` for live (default `true`) |
| `PAYHERE_NOTIFY_URL` | Publicly reachable URL for IPN callbacks |

### Optional — WhatsApp (ADA Gateway / SLTMobitel)

| Variable | Description |
|---|---|
| `WA_GATEWAY_SECRET` | `X-Gateway-Secret` header value — requests that don't match are rejected |
| `WA_PROJECT_CODE` | Project code assigned in the gateway portal |
| `WA_SLUG` | Property slug this WhatsApp number serves |
| `WA_PROJECT_KEY` | Project key for outbound Send API (provided by supervisor) |
| `WA_SEND_URL` | Full outbound send endpoint URL (provided by supervisor) |

### Optional — Production tuning

| Variable | Default | Description |
|---|---|---|
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins — set to your domain in production |
| `APP_URL` | `http://localhost:3001` | Public website URL for PayHere redirect URLs |
| `NEXT_PUBLIC_API_URL` | *(empty)* | Backend public URL — only needed if backend is on a different domain |
| `HISTORY_TURNS` | `20` | Past messages fed to the agent per request |
| `MAX_TOOL_ROUNDS` | `8` | Max tool-call iterations per agent response |

---

**Maintainer:** Primesh Marasingha  
**Last updated:** 2026-12-28  
**GitHub:** https://github.com/primemarasinghe/hotel-concierge  
**SLT repo:** https://github.com/SLTDigitalLab/bookingAgent-SLTbungalow
