# What to build next

## Deferred (need external API / credentials)

| Feature | Notes |
|---|---|
| **Payment integration** | PayHere (LKR) or Stripe; generate a payment link on booking confirmation; mark booking `paid` on webhook |
| **WhatsApp channel** | Reuse `ConciergeAgent.run`; map phone number → session id via Twilio / Meta Cloud API |
| **OTA sync** | Two-way sync with a channel manager (Siteminder, Cloudbeds) so inventory and bookings flow both ways |

---

## High priority — no external dependency

### 1. JWT token auto-refresh in admin panel
- Current 24-hour JWT is not silently refreshed in the browser
- `/api/auth/{slug}/refresh` endpoint exists but is not wired to the frontend
- Admin gets logged out mid-session after 24 hours

### 2. Bookings pagination in admin
- Backend supports `page` / `page_size` / `pages` but the frontend loads all 50 per page with no next-page button
- Needs pagination controls in the Bookings tab

### 3. Booking search and date filter
- Backend already supports `search`, `date_from`, `date_to` query params
- Frontend has the search box and date inputs but they may need wiring verification

### 4. Conversation ↔ booking link in admin
- Conversations that led to a booking show `booking_reference` in the API
- Admin panel doesn't link from a conversation to its booking record

### 5. Service request notes from staff
- `staff_notes` field exists on `ServiceRequest` model
- No UI to write or display staff notes in the admin panel

### 6. Analytics date range filter
- Analytics tab currently shows all-time / last 12 months fixed window
- Needs a date range selector to slice by custom period

### 7. Per-property email From address
- All emails send from the global `email_from` / `smtp_user` config
- Each property should ideally send from its own address

### 8. Review URL
- `property.json` has `review_url: ""` — needs a real Google or TripAdvisor review link
- Used in review-request emails sent to guests after checkout

---

## Medium priority

### 9. Weekend uplift UX
- `weekend_uplift_pct` and `weekend_days` are configurable in settings
- The settings UI needs clearer labelling (which days count as "weekend")

### 10. Multi-image room gallery
- Replace the single `image_url` per room type with an array of images
- Carousel in the chat widget when the agent shows room options

### 11. CSV export of bookings
- One-click export from the Bookings tab

### 12. KB RAM usage
- Each chat turn re-fetches the top-k knowledge chunks from pgvector
- Could cache the embeddings for the property in memory to reduce DB round trips

---

## Already implemented (for reference)
- ✅ Staff JWT login (email + password, 24h token) + Google OAuth
- ✅ Room / rate / season CRUD in admin panel
- ✅ Knowledge doc editor (upload markdown, create/edit/delete chunks)
- ✅ Rate limiter on `/chat` (per-session + per-IP token bucket)
- ✅ Availability calendar with blocked dates + SLT sync
- ✅ Transfer options management
- ✅ Promo codes
- ✅ Service requests (in-stay)
- ✅ Pre-arrival and review emails (auto-dispatch every hour)
- ✅ Analytics tab (revenue, occupancy, sources, lead time, room performance)
- ✅ Pricing with no tax/service charge (exact room rate)
