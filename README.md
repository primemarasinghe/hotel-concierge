# AI Hotel Concierge & Booking System

> An AI-powered concierge and booking platform for hotels, villas, and holiday apartments. Guests chat or speak with an AI agent that answers questions, checks live availability, quotes exact rates, and creates reservations. Staff manage everything from a purpose-built admin dashboard.

**Status:** Production-ready · Live at `https://159-223-59-103.sslip.io`  
**Stack:** Next.js 14 · FastAPI · PostgreSQL 16 + pgvector · OpenAI GPT-4o-mini · Docker Compose

---

## 1. Project Overview

**Problem:** Small hotels and holiday villas lose bookings because they cannot respond to guest enquiries around the clock. Phone calls go unanswered after hours, WhatsApp messages pile up, and guests move on to competitors.

**Solution:** An always-on AI concierge that handles the full booking journey — from the first "what rooms do you have?" message through to a confirmed reservation — across web chat, voice, and WhatsApp. Property staff get a clean admin dashboard to review bookings, manage inventory, track conversations, and handle manual (phone/walk-in) bookings.

**Live property:** Leisureville Sigiriya — 3-bedroom holiday bungalow in Kimbissa, Sigiriya, Sri Lanka.

**Who uses it:**
- **Guests** — book and manage stays through web chat, voice, or WhatsApp
- **Property staff** — confirm bookings, upload receipts, manage rooms and content
- **Property owners** — analytics, settings, knowledge base management

---

## 2. Key Features

### Guest channels
- Floating chat widget — embeds on any website with one `<script>` tag
- Full-page AI concierge chat (`/book`)
- Voice agent — speak to book via WebRTC + OpenAI Realtime API
- WhatsApp via ADA Gateway (SLTMobitel) — full booking flow, payment details, confirmations
- Phone call button with tooltip on the chat widget

### AI concierge capabilities
- Answers room, policy, and facilities questions (RAG over property knowledge base)
- Checks live availability and quotes exact rates (weekday/weekend uplift, meal plans, taxes)
- Creates, looks up, modifies, and cancels reservations
- Collects guest details via inline form (name, email, phone)
- Processes online payments via PayHere (optional)
- Shows fully booked dates proactively in WhatsApp flow; enforces 14-day advance booking limit
- Arranges airport transfers (sedan/van, CMB airport, Kandy)
- Recommends nearby experiences (Sigiriya, Pidurangala, Minneriya, Dambulla, etc.)
- Logs in-stay service requests
- Hands off to a human agent

### Payment flows
- **Online:** PayHere card gateway — guest pays from the `/pay/{slug}/{ref}` page
- **Bank transfer:** Admin sends bank details via WhatsApp → guest transfers → uploads receipt photo/PDF on the payment page → staff verifies and confirms
- **WhatsApp receipts:** When a guest sends a receipt photo in WhatsApp chat, it is auto-downloaded and stored against the booking
- **Admin upload:** Staff can manually upload a receipt from the booking action panel

### Admin dashboard (`/admin`)
- **Today** — arrivals, departures, in-house count, and revenue at a glance
- **Bookings** — full list with search, filter by status and date range, expandable action panel
- **Manual Booking** — create bookings taken by phone or walk-in with custom date picker and live occupancy
- **Payment flow (phone/WA bookings)** — 3-step panel: Send bank details via WhatsApp → Upload receipt → Mark as paid & confirm
- **View Receipt** — available on any booking that has a receipt (pending, confirmed, or cancelled)
- **Calendar** — month grid with occupancy bars, blocked-date stripes, day detail panel
- **Conversations** — chat and WhatsApp transcripts, handoff flag, resolve
- **Knowledge Base** — upload PDF/DOCX, create/edit/delete KB entries
- **Rooms** — room type CRUD (name, rate, inventory, amenities, image)
- **Analytics** — revenue trend, occupancy, booking sources, lead-time distribution, custom date range
- **Experiences** — nearby attractions CRUD
- **Blocked Dates** — block single days or ranges, per-room or property-wide
- **Service Requests** — in-stay guest requests (open → in progress → done)
- **Notifications** — pre-arrival batch, review request batch, test email
- **Settings (Config)** — AI tone/greeting, check-in/out times, meal plans, cancellation policy, admin credentials
- **Bank Transfer Details** — configure bank name, branch, account name, account number, SWIFT — these appear in every payment WhatsApp message

### Reliability & safety
- No overbooking — PostgreSQL advisory lock per room type on every booking transaction
- LLM never calculates prices or decides availability — all figures come from `services.py`
- Write actions require explicit guest confirmation (`guest_confirmed=true`)
- Rate limiting on chat and login endpoints
- Tenant isolation — every query filters by `property_id`
- Backend refuses to start if `ADMIN_TOKEN` or `JWT_SECRET` are missing or shorter than 16 characters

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
| Email | SMTP via BackgroundTasks | Guest confirmations, pre-arrival, review requests, staff alerts |
| Payments | PayHere | Optional online card payment at checkout |
| WhatsApp | ADA Gateway (SLTMobitel) | Inbound messages → agent · Outbound payment/confirmation/receipts |

**Typical booking flow (web):**
Guest message → Next.js → FastAPI → ConciergeAgent → tool call → services.py → PostgreSQL → response streamed back → guest sees confirmation card.

**Typical booking flow (WhatsApp):**
Guest message → ADA Gateway → `POST /whatsapp/inbound` → ConciergeAgent (same agent, different system prompt rules) → up to 3 ADA button replies → booking created → payment options (online / bank transfer / call) sent → guest uploads receipt on the web payment page → staff marks as paid → WhatsApp confirmation sent to the ADA chat number.

**Manual booking (phone/walk-in):**
Admin → Manual Booking → fill guest details + visual calendar → select available room → Create Booking → Send Payment WhatsApp → upload receipt → Mark as Paid & Confirm → guest receives confirmation email.

---

## 4. Project Structure

```text
hotel-concierge/
├── backend/
│   ├── app/
│   │   ├── main.py              # All FastAPI routes — 80+ endpoints
│   │   ├── agent.py             # ConciergeAgent — LangChain tool-calling loop + WhatsApp rules
│   │   ├── services.py          # Availability, pricing, booking, advisory lock
│   │   ├── email_service.py     # Guest + staff HTML email templates (12 functions)
│   │   ├── rag.py               # pgvector indexing and similarity search
│   │   ├── models.py            # SQLAlchemy ORM models (11 tables)
│   │   ├── config.py            # Pydantic settings — reads .env
│   │   └── seed.py              # Idempotent DB seeder from data/
│   ├── alembic/
│   │   └── versions/            # 10 migration files — auto-applied on startup
│   ├── data/
│   │   └── properties/
│   │       └── leisureville-sigiriya/
│   │           ├── property.json        # 3 rooms, pricing, meal plans, contacts, bank details
│   │           └── knowledge/
│   │               ├── faq.md           # Booking policy, check-in, cancellation
│   │               ├── facilities.md    # Rooms, amenities, pool, garden
│   │               └── location.md      # Getting here, nearby attractions
│   ├── tests/
│   │   └── test_core.py         # pytest — pricing, availability, booking logic
│   ├── Dockerfile
│   └── requirements.txt
│
├── website/
│   ├── app/                     # Next.js App Router pages
│   │   ├── page.jsx             # Property homepage
│   │   ├── rooms/               # Room listing with rates
│   │   ├── experiences/         # Nearby attractions
│   │   ├── location/            # Getting here / map
│   │   ├── book/                # Full-page AI concierge chat
│   │   ├── my-booking/          # Guest booking lookup by email + reference
│   │   ├── pay/[slug]/[ref]/    # Payment page — PayHere card OR bank transfer + receipt upload
│   │   ├── payment/return|cancel/ # PayHere redirect handlers
│   │   ├── admin/               # Admin dashboard (requires NextAuth)
│   │   └── api/
│   │       ├── admin/proxy/     # JSON proxy — adds X-Admin-Token server-side
│   │       ├── admin/upload/    # KB file upload proxy (multipart)
│   │       ├── admin/receipt/   # Payment receipt upload/download proxy
│   │       └── auth/[...nextauth]/ # NextAuth — Google OAuth + email/password
│   ├── components/
│   │   ├── AdminPanel.jsx       # Full admin dashboard (~4 400 lines, all tabs)
│   │   ├── ChatWidget.jsx       # Floating chat + call button launcher
│   │   ├── ChatPanel.jsx        # SSE streaming chat UI + event cards
│   │   └── VoiceAgent.jsx       # Voice concierge (WebSocket + audio)
│   ├── lib/
│   │   ├── admin-api.js         # Typed API client — 40+ methods
│   │   └── auth.js              # NextAuth config
│   ├── middleware.js             # Auth-guard on /admin routes
│   ├── Dockerfile
│   └── package.json
│
├── frontend/                    # Embeddable Vite widget (drop-in for external sites)
│   ├── src/                     # Widget source
│   └── public/embed.js          # Built output — referenced in embed snippet
│
├── docker-compose.yml           # db · backend · website (+ receipts volume)
├── .env.example                 # All variables documented with examples
└── README.md
```

---

## 5. Database Models

| Model | Key fields | Notes |
|---|---|---|
| `Property` | slug, name, timezone, meal_plans, contact (JSON), tone | Per-property config; `contact` stores bank_transfer, accent, widget settings |
| `RoomType` | code, name, base_rate, total_units, max_adults, amenities | Rates in property currency |
| `Booking` | reference, guest_name, check_in, check_out, status, source, payment_receipt_path | source: chat / phone / whatsapp |
| `TransferOption` | route, vehicle, price, max_pax | Seed data from property.json |
| `TransferRequest` | booking_id, option_id, pickup_at, status | Linked to booking |
| `Experience` | name, category, price, duration, tags | Editable from admin |
| `KnowledgeChunk` | source, content, embedding (vector) | RAG — pgvector cosine search |
| `Conversation` | id (session key), source (chat / whatsapp), last_at | session_id = `wa:{number}` for WhatsApp |
| `Message` | conversation_id, role, content | Full transcript per conversation |
| `BlockedDate` | date, room_type_id (null = all), reason | Prevents booking on blocked days |
| `ServiceRequest` | reference, category, details, status | In-stay requests (open → done) |

---

## 6. Setup Guide

### Prerequisites

- Docker Desktop (Mac/Windows) or Docker Engine + Compose (Linux)
- Git
- An OpenAI API key (`sk-...`)

### Local development (Docker — recommended)

**1. Clone**

```bash
git clone https://github.com/primemarasinghe/hotel-concierge.git
cd hotel-concierge
```

**2. Configure**

```bash
cp .env.example .env
```

Fill in the minimum required values:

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

**3. Start**

```bash
docker compose up --build -d
```

Runs Alembic migrations, seeds the database (rooms, knowledge, experiences), and starts all services. First build: 3–5 minutes.

**4. Access**

| Service | URL |
|---|---|
| Property website | http://localhost:3001 |
| Admin dashboard | http://localhost:3001/admin |
| Backend API + Swagger | http://localhost:8000/docs |

**5. Admin sign-in**

Go to `/admin` and sign in with Google (matching `ALLOWED_ADMIN_EMAILS`) or use Email/Password (set a password first via Settings → Credentials in the admin panel).

### Local development (without Docker)

Requires Python 3.11+, Node.js 20+, PostgreSQL 16 + pgvector.

```bash
# Backend
cd backend
pip install -r requirements.txt
DATABASE_URL=postgresql+psycopg://hotel:hotel@localhost:5432/hotel \
  python -m app.seed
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

> Tests reset the target database on each run — use a **separate** test database.

---

## 7. Deployment Guide

Three-service Docker Compose stack (`db` · `backend` · `website`). Runs on any Linux VPS with Docker.

### Production environment variables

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

# WhatsApp (optional)
WA_GATEWAY_SECRET=<from-portal>
WA_PROJECT_CODE=<from-portal>
WA_SLUG=leisureville-sigiriya
WA_PROJECT_KEY=<from-supervisor>
WA_SEND_URL=<from-supervisor>
```

### Deploy

```bash
git pull origin main
docker compose build backend && docker compose up -d backend
docker compose build website && docker compose up -d website
```

> Always rebuild the image after Python or frontend changes — `docker compose restart` alone does **not** rebuild.

### Nginx reverse proxy

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;

    # Website
    location / {
        proxy_pass http://localhost:3001;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }

    # Backend API + WhatsApp webhook
    location /api/ { proxy_pass http://localhost:8000; }
    location /whatsapp/ { proxy_pass http://localhost:8000; }
}
```

### Register WhatsApp webhook (ADA Gateway portal)

- **Agent base URL:** `https://your-backend-domain` (no trailing path)
- **Inbound path:** `/whatsapp/inbound`
- **Reply mode:** Agent

### Useful operations

```bash
docker compose ps                        # container status
docker compose logs --tail=100 -f        # live logs (all services)
docker compose logs backend --tail=50    # backend only
docker compose down                      # stop
docker compose down -v                   # stop + wipe all data volumes (destructive)
```

### Database migrations

Applied automatically on every startup. To create a new migration after a model change:

```bash
cd backend
alembic revision --autogenerate -m "describe the change"
# Commit the new file — applied on next container start
```

### Security checklist

- Never commit `.env` files or secrets to Git
- Do not expose PostgreSQL port 5432 to the internet
- Set `CORS_ORIGINS` to your exact domain in production — never `*`
- Use HTTPS with a valid certificate
- Rotate `ADMIN_TOKEN` and `JWT_SECRET` immediately if either is ever exposed

---

## 8. API Reference

**Interactive docs:** `http://localhost:8000/docs`  
**Auth:** `X-Admin-Token: <ADMIN_TOKEN>` on all `/api/admin/` endpoints

### Public guest endpoints (no auth)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Health check |
| GET | `/api/health` | Detailed health |
| GET | `/api/properties` | List all properties |
| GET | `/api/properties/{slug}` | Property details, rooms, settings |
| GET | `/api/properties/{slug}/rooms` | Room types |
| GET | `/api/properties/{slug}/experiences` | Nearby experiences |
| POST | `/api/properties/{slug}/chat` | Chat (non-streaming) |
| POST | `/api/properties/{slug}/chat/stream` | Chat — SSE stream |
| GET | `/api/properties/{slug}/chat/by-guest` | Guest's conversation by email |
| GET | `/api/properties/{slug}/chat/{session_id}` | Conversation by session |
| GET | `/api/properties/{slug}/rooms/{code}/unavailable-dates` | Unavailable dates for a room |
| GET | `/api/properties/{slug}/blocked-dates` | Property-wide blocked dates |
| GET | `/api/properties/{slug}/fully-booked-dates` | Fully booked dates (next 14 days) |
| GET | `/api/properties/{slug}/bookings/{ref}/pay` | Payment data (PayHere fields + bank details) |
| POST | `/api/properties/{slug}/bookings/{ref}/receipt` | Guest uploads bank transfer receipt |
| POST | `/api/properties/{slug}/bookings/{ref}/confirm-payment` | Confirm after PayHere popup |
| POST | `/api/payhere/notify` | PayHere IPN callback |
| GET | `/api/booking/by-guest` | Guest looks up own bookings by email |
| POST | `/api/booking/lookup` | Lookup booking by reference + email |
| POST | `/api/booking/{ref}/cancel` | Guest cancels own booking |
| DELETE | `/api/booking/{ref}` | Delete draft booking |
| POST | `/api/properties/{slug}/voice/stt` | Speech-to-text |
| POST | `/api/properties/{slug}/voice/tts` | Text-to-speech |
| GET | `/api/properties/{slug}/voice/busy-dates` | Voice agent busy dates |
| WS | `/api/properties/{slug}/voice/realtime` | OpenAI Realtime WebSocket |
| POST | `/api/auth/{slug}/login` | Email/password login (returns JWT) |
| POST | `/api/auth/{slug}/refresh` | Refresh JWT |
| POST | `/api/admin/auth/google` | Google OAuth exchange |
| POST | `/whatsapp/inbound` | ADA WhatsApp Gateway inbound (Gateway-Secret verified) |

### Super-admin endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/super/properties` | List all properties |
| POST | `/api/super/properties` | Create a new property |

### Admin endpoints (all require `X-Admin-Token`)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/admin/{slug}/summary` | Today's overview stats |
| GET | `/api/admin/{slug}/bookings` | List bookings (filter: status, date, search, page) |
| POST | `/api/admin/{slug}/bookings` | Create manual booking |
| PATCH | `/api/admin/{slug}/bookings/{ref}` | Update booking status |
| POST | `/api/admin/{slug}/bookings/{ref}/resend` | Resend confirmation email |
| POST | `/api/admin/{slug}/bookings/{ref}/receipt` | Upload payment receipt (staff) |
| GET | `/api/admin/{slug}/bookings/{ref}/receipt` | Download/view payment receipt |
| POST | `/api/admin/{slug}/bookings/{ref}/send-payment-whatsapp` | Send bank details to guest via WhatsApp |
| POST | `/api/admin/{slug}/bookings/{ref}/mark-paid` | Mark paid, confirm, send WA confirmation |
| GET | `/api/admin/{slug}/transfers` | List transfer requests |
| PATCH | `/api/admin/{slug}/transfers/{ref}` | Update transfer status |
| GET | `/api/admin/{slug}/rooms` | List room types |
| POST | `/api/admin/{slug}/rooms` | Create room type |
| PATCH | `/api/admin/{slug}/rooms/{id}` | Update room type |
| DELETE | `/api/admin/{slug}/rooms/{id}` | Delete room type |
| GET | `/api/admin/{slug}/rooms-availability` | Available rooms for a date range |
| GET | `/api/admin/{slug}/month-occupancy` | Per-day occupancy for a month |
| GET | `/api/admin/{slug}/conversations` | List conversations |
| GET | `/api/admin/{slug}/conversations/{id}` | Full conversation transcript |
| POST | `/api/admin/{slug}/conversations/{id}/resolve` | Resolve / close conversation |
| GET | `/api/admin/{slug}/kb` | List knowledge base entries |
| POST | `/api/admin/{slug}/kb` | Create KB entry |
| PATCH | `/api/admin/{slug}/kb/{id}` | Update KB entry |
| DELETE | `/api/admin/{slug}/kb/{id}` | Delete KB entry |
| POST | `/api/admin/{slug}/kb/upload` | Upload PDF/DOCX to KB |
| GET | `/api/admin/{slug}/analytics` | Revenue, occupancy, source breakdown |
| GET | `/api/admin/{slug}/calendar` | Month calendar — arrivals / departures |
| GET | `/api/admin/{slug}/blocked-dates` | List blocked dates |
| POST | `/api/admin/{slug}/blocked-dates` | Add blocked dates |
| POST | `/api/admin/{slug}/blocked-dates/sync` | Bulk sync (SLT internal) |
| DELETE | `/api/admin/{slug}/blocked-dates/{id}` | Remove blocked date |
| GET | `/api/admin/{slug}/experiences` | List experiences |
| POST | `/api/admin/{slug}/experiences` | Create experience |
| PATCH | `/api/admin/{slug}/experiences/{id}` | Update experience |
| DELETE | `/api/admin/{slug}/experiences/{id}` | Delete experience |
| GET | `/api/admin/{slug}/service-requests` | List service requests |
| PATCH | `/api/admin/{slug}/service-requests/{ref}` | Update service request status |
| GET | `/api/admin/{slug}/reviews/pending` | Bookings due a review request |
| POST | `/api/admin/{slug}/reviews/send` | Send review request batch |
| GET | `/api/admin/{slug}/pre-arrival/pending` | Bookings due pre-arrival email |
| POST | `/api/admin/{slug}/pre-arrival/send` | Send pre-arrival batch |
| GET | `/api/admin/{slug}/notifications` | Recent notifications |
| POST | `/api/admin/{slug}/notifications/test` | Send test email |
| GET | `/api/admin/{slug}/settings` | AI + widget settings |
| PATCH | `/api/admin/{slug}/settings` | Update AI + widget settings |
| GET | `/api/admin/{slug}/property-settings` | Operational settings |
| PATCH | `/api/admin/{slug}/property-settings` | Update operational settings |
| GET | `/api/admin/{slug}/bank-transfer` | Bank transfer details |
| PATCH | `/api/admin/{slug}/bank-transfer` | Update bank transfer details |
| POST | `/api/admin/{slug}/set-credentials` | Set admin email/password |

### Example: Create a manual booking

```http
POST /api/admin/leisureville-sigiriya/bookings
Content-Type: application/json
X-Admin-Token: your-admin-token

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

```json
{
  "reference": "LV-378Y6T",
  "guest_name": "Priya Sharma",
  "status": "pending",
  "check_in": "2026-12-27",
  "check_out": "2026-12-29",
  "total": 20000,
  "currency": "LKR"
}
```

**Common status codes:** `200` success · `201` created · `400` invalid input · `401` unauthenticated · `404` not found · `409` conflict (overbook) · `413` file too large · `500` server error

---

## 9. Usage Guide

### Guests — web chat

1. Click the chat bubble (bottom-right corner of the property website).
2. Ask anything — room types, prices, availability, facilities.
3. The AI guides you: dates → room → guest details → price confirmation.
4. Confirm and receive a booking reference. Confirmation email follows once staff approve.
5. To pay online, the AI provides a **Pay Now** link (PayHere) or bank transfer instructions.
6. To upload a bank transfer receipt, go to the payment link and use the **Bank Transfer** tab.
7. For voice — click the microphone icon inside the chat panel.
8. For phone — click the phone icon above the chat bubble.

### Guests — WhatsApp

Send any message to the property's WhatsApp number. The AI concierge replies exactly as it does on the web. When booking:
1. Tell the bot your dates — it checks availability immediately without asking "do you confirm?"
2. Select a room from the button menu.
3. Confirm the booking.
4. Choose Bank Transfer → bank details are sent in chat.
5. Make the transfer, then upload the receipt at the link provided, or reply with a photo in WhatsApp.

### Staff — managing bookings

1. Go to `/admin` and sign in.
2. **Today** tab shows arrivals, departures, and revenue at a glance.
3. **Bookings** tab lists all reservations. Use status filter tabs and the search box.
4. Click **Actions** on any booking to expand the action panel:
   - **Standard (chat/web):** Confirm, cancel, or resend confirmation email.
   - **Phone/WhatsApp bookings:** Follow the 3-step payment flow — Send WhatsApp → Upload receipt → Mark as Paid.
   - **View Receipt** appears on any booking that has an uploaded receipt.

### Staff — manual booking (phone/walk-in)

1. Click **Manual Booking** (top-right of Bookings/Calendar header).
2. Fill in guest name, email, and phone.
3. Pick check-in and check-out on the visual calendar — yellow = partial availability, red = full or blocked.
4. Select from the available rooms shown in the dropdown.
5. Click **Create Booking** — creates a `pending` booking with `source: phone`.
6. Use the payment flow in the booking action panel to send bank details and upload the receipt.

### Staff — configuring bank transfer details

1. Go to **Settings** (Config → Settings in the sidebar).
2. Fill in Bank Name, Branch, Account Name, Account Number, and SWIFT/BIC.
3. Click **Save Details**.
4. These details now appear in every "Send Payment WhatsApp" message sent to guests.

### Staff — blocking dates

1. Go to **Blocked Dates** tab.
2. Click **Block dates**, select a range, choose scope (all rooms or specific room), add a reason.
3. Those dates immediately become unavailable for booking.

### Staff — knowledge base

1. Go to **Knowledge** tab.
2. Upload a PDF or DOCX, or create a text entry manually.
3. Content is embedded into pgvector automatically — the AI can answer from it immediately.

### Adding a new property

1. Create `backend/data/properties/<slug>/property.json` using `leisureville-sigiriya/property.json` as the template.
2. Add knowledge files: `backend/data/properties/<slug>/knowledge/*.md`.
3. Set `WA_SLUG=<slug>` in `.env` if this property will use WhatsApp.
4. Rebuild: `docker compose build backend && docker compose up -d backend`.
5. The seeder registers the property and re-embeds all knowledge automatically.

---

## 10. Environment Variables Reference

### Required

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | GPT-4o-mini agent + text-embedding-3-small |
| `ADMIN_TOKEN` | ≥ 16 chars — `X-Admin-Token` header on all admin endpoints |
| `JWT_SECRET` | ≥ 16 chars — signs per-property JWT tokens |
| `NEXTAUTH_SECRET` | ≥ 32 chars — signs NextAuth session cookies |
| `NEXTAUTH_URL` | Public website URL e.g. `https://your-domain.com` |
| `ALLOWED_ADMIN_EMAILS` | Comma-separated emails allowed to access `/admin` |

### Optional — model

| Variable | Default | Description |
|---|---|---|
| `OPENAI_MODEL` | `gpt-4o-mini` | Agent LLM model |
| `EMBEDDING_MODEL` | `text-embedding-3-small` | RAG embedding model |
| `HISTORY_TURNS` | `20` | Past messages fed to agent per request |
| `MAX_TOOL_ROUNDS` | `8` | Max tool-call iterations per agent response |

### Optional — Google OAuth

| Variable | Description |
|---|---|
| `GOOGLE_CLIENT_ID` | Enables "Sign in with Google" on the admin panel |
| `GOOGLE_CLIENT_SECRET` | Required alongside `GOOGLE_CLIENT_ID` |

### Optional — Email

| Variable | Default | Description |
|---|---|---|
| `SMTP_HOST` | *(empty — disables email)* | SMTP server hostname |
| `SMTP_PORT` | `587` | STARTTLS port |
| `SMTP_USER` | | SMTP login |
| `SMTP_PASS` | | SMTP password / app password |
| `SMTP_TLS` | `true` | STARTTLS on port 587 |
| `EMAIL_FROM` | `SMTP_USER` | Sender address |
| `EMAIL_FROM_NAME` | `Hotel Concierge` | Sender display name |
| `STAFF_EMAIL` | | Where new-booking and receipt alerts are sent |
| `EMAIL_ENABLED` | `true` | Set `false` to suppress all email |

### Optional — PayHere

| Variable | Default | Description |
|---|---|---|
| `PAYHERE_MERCHANT_ID` | *(empty)* | Enables Pay Now on the payment page |
| `PAYHERE_MERCHANT_SECRET` | | IPN hash verification |
| `PAYHERE_SANDBOX` | `true` | `false` for live payments |
| `PAYHERE_NOTIFY_URL` | | Publicly reachable URL for IPN callbacks |
| `PAYHERE_RETURN_URL` | `APP_URL/payment/return` | Override success redirect |
| `PAYHERE_CANCEL_URL` | `APP_URL/payment/cancel` | Override cancel redirect |

### Optional — WhatsApp (ADA Gateway / SLTMobitel)

| Variable | Description |
|---|---|
| `WA_GATEWAY_SECRET` | `X-Gateway-Secret` header value — requests that don't match are rejected |
| `WA_PROJECT_CODE` | Project code assigned in the gateway portal |
| `WA_SLUG` | Property slug this WhatsApp number serves |
| `WA_PROJECT_KEY` | Project key for outbound ADA Send API |
| `WA_SEND_URL` | Full outbound send endpoint URL (provided by supervisor) |

### Optional — Production tuning

| Variable | Default | Description |
|---|---|---|
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins — set your domain in production |
| `APP_URL` | `http://localhost:3001` | Public URL for PayHere redirect URLs |
| `NEXT_PUBLIC_API_URL` | *(empty)* | Backend public URL — only needed if backend is on a different domain |

---

## 11. Email Notifications

| Trigger | Recipient | Template |
|---|---|---|
| Booking created (pending) | Guest | Booking reference + summary |
| Booking confirmed | Guest | Confirmation + check-in details |
| Booking cancelled | Guest | Cancellation notice |
| New booking created | Staff | Alert with full booking details |
| Booking confirmed (staff view) | Staff | Confirmation copy |
| Payment pending | Guest | Bank transfer instructions |
| WhatsApp receipt received | Staff | Alert with booking details + "Mark as Paid" reminder |
| Web receipt uploaded | Staff | Alert with booking details + "Mark as Paid" reminder |
| Pre-arrival (sent in batch) | Guest | Arrival reminder with check-in info |
| Review request (sent in batch) | Guest | Post-stay review link |

---

**Maintainer:** Primesh Marasingha  
**Last updated:** 2026-12-30  
**GitHub:** https://github.com/primemarasinghe/hotel-concierge  
**SLT repo:** https://github.com/SLTDigitalLab/bookingAgent-SLTbungalow
