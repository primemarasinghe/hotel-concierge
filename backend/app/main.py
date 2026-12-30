import asyncio
import calendar as cal
import hashlib
import hmac as _hmac
import json
import re
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import bcrypt
import jwt as pyjwt
from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from openai import AsyncOpenAI
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.orm import Session

from . import email_service as em
from . import rag
from . import services as svc
from .agent import ConciergeAgent
from .config import settings
from .db import SessionLocal, get_db, init_db
from .models import (BlockedDate, Booking, Conversation, Experience, KnowledgeChunk, Message,
                     Property, RoomType, ServiceRequest, TransferOption, TransferRequest)
from .ratelimit import ip_limiter, login_limiter, lookup_limiter, session_limiter, view_limiter, wa_limiter

try:
    from google.oauth2 import id_token as _google_id_token
    from google.auth.transport import requests as _google_requests
    _GOOGLE_AUTH_AVAILABLE = True
except ImportError:
    _GOOGLE_AUTH_AVAILABLE = False

async def _cleanup_limiters():
    while True:
        await asyncio.sleep(3600)
        session_limiter.cleanup()
        ip_limiter.cleanup()
        lookup_limiter.cleanup()
        wa_limiter.cleanup()


def _dispatch_review_emails() -> int:
    """Find confirmed bookings that checked out before today and haven't had a review email yet.
    Sends review request emails and marks them sent. Returns the count sent."""
    sent = 0
    try:
        with SessionLocal() as db:
            props = db.scalars(select(Property)).all()
            for prop in props:
                today = svc.today_at(prop)
                cutoff = today - timedelta(days=30)
                rows = db.scalars(
                    select(Booking).where(
                        Booking.property_id == prop.id,
                        Booking.status == "confirmed",
                        Booking.check_out < today,
                        Booking.check_out >= cutoff,
                        Booking.review_email_sent.is_(False),
                    )
                ).all()
                pd = _prop_email_data(prop)
                for b in rows:
                    em.review_request(_booking_email_data(b), pd)
                    b.review_email_sent = True
                    sent += 1
                if rows:
                    db.commit()
    except Exception as exc:
        print(f"[review-scheduler] error: {exc}")
    return sent


def _dispatch_pre_arrival_emails() -> int:
    """Find confirmed bookings checking in within 48h that haven't had a pre-arrival email.
    Sends pre-arrival emails and marks them sent. Returns the count sent."""
    sent = 0
    try:
        with SessionLocal() as db:
            props = db.scalars(select(Property)).all()
            for prop in props:
                today = svc.today_at(prop)
                window_end = today + timedelta(days=2)
                rows = db.scalars(
                    select(Booking).where(
                        Booking.property_id == prop.id,
                        Booking.status == "confirmed",
                        Booking.check_in > today,
                        Booking.check_in <= window_end,
                        Booking.pre_arrival_email_sent.is_(False),
                    )
                ).all()
                pd = _prop_email_data(prop)
                for b in rows:
                    em.pre_arrival(_booking_email_data(b), pd)
                    b.pre_arrival_email_sent = True
                    sent += 1
                if rows:
                    db.commit()
    except Exception as exc:
        print(f"[pre-arrival-scheduler] error: {exc}")
    return sent


async def _review_email_scheduler():
    while True:
        await asyncio.sleep(3600)  # check every hour
        n = _dispatch_review_emails()
        if n:
            print(f"[review-scheduler] sent {n} review request email(s)")
        n2 = _dispatch_pre_arrival_emails()
        if n2:
            print(f"[pre-arrival-scheduler] sent {n2} pre-arrival email(s)")


_WEAK_SECRETS = {"change-me", "change-me-jwt-secret", "secret", "password", "admin", ""}
_KB_UPLOAD_MAX      = 10 * 1024 * 1024   # 10 MB — KB file uploads
_AUDIO_UPLOAD_MAX   = 25 * 1024 * 1024   # 25 MB — Whisper API hard limit
_RECEIPT_UPLOAD_MAX = 10 * 1024 * 1024   # 10 MB — payment receipt uploads
_RECEIPT_UPLOAD_DIR = Path("/app/uploads/receipts")


def _wa_normalize_number(phone: str) -> str:
    """Normalize a phone number for the ADA gateway.
    Local Sri Lankan format (07X / 06X) → international format (94X).
    Numbers already in international format are returned as-is.
    """
    p = phone.strip().replace(" ", "").replace("-", "").lstrip("+")
    if p.startswith("0") and len(p) >= 9:
        p = "94" + p[1:]
    return p


def _wa_send_proactive(to_phone: str, message: str) -> bool:
    """Send an outbound WhatsApp text message. No-op if WA credentials not set."""
    if not all([settings.wa_send_url, settings.wa_project_code, settings.wa_project_key, to_phone]):
        return False
    try:
        _wa_send(_wa_normalize_number(to_phone), {"type": "text", "text": message})
        return True
    except Exception:
        return False

def _check_secrets() -> None:
    errors = []
    if settings.admin_token in _WEAK_SECRETS or len(settings.admin_token) < 16:
        errors.append("ADMIN_TOKEN is not set or is too weak (minimum 16 characters).")
    if settings.jwt_secret in _WEAK_SECRETS or len(settings.jwt_secret) < 16:
        errors.append("JWT_SECRET is not set or is too weak (minimum 16 characters).")
    if errors:
        for msg in errors:
            print(f"[startup] SECURITY ERROR: {msg}")
        print("[startup] Set strong secrets in your .env file before starting the server.")
        raise RuntimeError("Refusing to start with insecure default secrets.")
    if settings.cors_origins.strip() == "*":
        print("[startup] WARNING: CORS_ORIGINS=* allows requests from any origin.")
        print("[startup] Set CORS_ORIGINS=https://your-domain.com in production.")


@asynccontextmanager
async def lifespan(_app):
    _check_secrets()
    init_db()
    task1 = asyncio.create_task(_cleanup_limiters())
    task2 = asyncio.create_task(_review_email_scheduler())
    yield
    for t in (task1, task2):
        t.cancel()
        try:
            await t
        except asyncio.CancelledError:
            pass


app = FastAPI(title="AI Hotel Concierge & Booking Agent", lifespan=lifespan)
app.add_middleware(CORSMiddleware,
                   allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
                   allow_methods=["*"], allow_headers=["*"])


def _prop_email_data(prop: Property) -> dict:
    contact = prop.contact or {}
    return {
        "name": prop.name, "location": prop.location, "kind": prop.kind,
        "check_in_time": prop.check_in_time, "check_out_time": prop.check_out_time,
        "accent": contact.get("accent", "#2f5d3a"),
        "phone": contact.get("phone", ""),
        "contact_email": contact.get("email", ""),
        "contact_review_url": contact.get("review_url", ""),
    }


def _booking_email_data(b: Booking) -> dict:
    return {
        "reference": b.reference, "email": b.email, "guest_name": b.guest_name,
        "phone": b.phone, "room": b.room_type.name,
        "check_in": b.check_in.isoformat(), "check_out": b.check_out.isoformat(),
        "nights": (b.check_out - b.check_in).days,
        "adults": b.adults, "children": b.children, "units": b.units,
        "meal_plan": b.meal_plan, "total": b.total_amount, "currency": b.currency,
        "special_requests": b.special_requests or "",
    }


def get_property(slug: str, db: Session = Depends(get_db)) -> Property:
    prop = db.scalar(select(Property).where(Property.slug == slug))
    if not prop:
        raise HTTPException(404, "Property not found")
    return prop


class LoginBody(BaseModel):
    email: str
    password: str


class SetCredentialsBody(BaseModel):
    email: str
    password: str


def require_admin(
    request: Request,
    x_admin_token: str = Header(default=""),
    authorization: str = Header(default=""),
):
    # Super-admin: global shared token
    if x_admin_token and x_admin_token == settings.admin_token:
        return
    # Property admin: JWT scoped to this property slug
    if authorization.startswith("Bearer "):
        raw = authorization[7:]
        try:
            payload = pyjwt.decode(raw, settings.jwt_secret, algorithms=["HS256"])
            token_slug = payload.get("sub")
            route_slug = request.path_params.get("slug")
            if route_slug and token_slug != route_slug:
                raise HTTPException(403, "Token not valid for this property")
            return
        except pyjwt.ExpiredSignatureError:
            raise HTTPException(401, "Session expired — please sign in again")
        except pyjwt.InvalidTokenError:
            raise HTTPException(401, "Invalid token")
    raise HTTPException(401, "Unauthorized")


def _client_ip(request: Request) -> str:
    """Real client IP from X-Real-IP (nginx sets this to $remote_addr — not client-controllable).
    X-Forwarded-For is not set by our proxy and can be forged by clients, so it is ignored."""
    real_ip = request.headers.get("X-Real-IP", "").strip()
    if real_ip:
        return real_ip
    return request.client.host if request.client else "unknown"


def _rate_check_chat(request: Request, body: "ChatIn"):
    """Raise 429 if per-session or per-IP chat limits are exceeded."""
    ok, retry = session_limiter.check(body.session_id)
    if not ok:
        raise HTTPException(
            429,
            "You're sending messages too quickly. Please wait a moment before trying again.",
            headers={"Retry-After": str(retry)},
        )
    ok, retry = ip_limiter.check(_client_ip(request))
    if not ok:
        raise HTTPException(
            429,
            "Too many requests from your network. Please try again shortly.",
            headers={"Retry-After": str(retry)},
        )


# ---------------- public (guest widget) ----------------

@app.get("/")
def root():
    """Root health check — required by the WhatsApp gateway Health button."""
    return {"ok": True}


@app.get("/api/health")
def health():
    return {"ok": True, "llm_configured": bool(settings.openai_api_key)}


@app.get("/api/properties")
def list_properties(db: Session = Depends(get_db)):
    return [{"slug": p.slug, "name": p.name, "kind": p.kind, "location": p.location,
             "currency": p.currency, "assistant_name": p.assistant_name,
             "accent": (p.contact or {}).get("accent", "#2f5d3a")}
            for p in db.scalars(select(Property).order_by(Property.name))]


def _default_greeting(prop: Property) -> str:
    return f"Hello! I'm {prop.assistant_name} 🙏 your AI concierge at {prop.name}. How can I help you today?"


def _default_suggestions(prop: Property) -> list[str]:
    return [
        "Check available rooms",
        "Book airport transfer",
        f"Things to do in {prop.location.split(',')[0]}",
        "View my booking",
    ]


@app.get("/api/properties/{slug}")
def property_public(prop: Property = Depends(get_property)):
    contact = prop.contact or {}
    return {
        "slug": prop.slug, "name": prop.name, "kind": prop.kind, "location": prop.location,
        "assistant_name": prop.assistant_name, "currency": prop.currency,
        "accent": contact.get("accent", "#2f5d3a"),
        "image_url": prop.image_url,
        "greeting": prop.greeting or _default_greeting(prop),
        "suggestions": prop.suggestions or _default_suggestions(prop),
    }


@app.get("/api/properties/{slug}/rooms")
def public_rooms(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    return [_room_out(r) for r in db.scalars(
        select(RoomType).where(RoomType.property_id == prop.id).order_by(RoomType.id)
    )]


@app.get("/api/properties/{slug}/experiences")
def public_experiences(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    def _public(e: Experience) -> dict:
        return {
            "id": e.id, "name": e.name, "category": e.category,
            "description": e.description, "duration": e.duration,
            "tags": e.tags or [], "family_friendly": e.family_friendly,
        }
    return [_public(e) for e in db.scalars(
        select(Experience).where(Experience.property_id == prop.id)
        .order_by(Experience.category, Experience.name)
    )]


class ChatIn(BaseModel):
    session_id: str = Field(min_length=32, max_length=64)
    message: str = Field(min_length=1, max_length=2000)
    guest_email: str | None = Field(None, max_length=200)
    session_start: int | None = Field(None, ge=0)  # number of messages in DB at widget-open time


@app.post("/api/properties/{slug}/chat")
def chat(request: Request, body: ChatIn, background_tasks: BackgroundTasks,
         prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    _rate_check_chat(request, body)
    if not settings.openai_api_key:
        raise HTTPException(503, "OPENAI_API_KEY is not configured on the server.")
    conv = db.get(Conversation, body.session_id)
    if conv and conv.property_id != prop.id:
        raise HTTPException(400, "Session belongs to another property")
    if not conv:
        conv = Conversation(id=body.session_id, property_id=prop.id)
        db.add(conv)
        db.commit()
    if body.guest_email and not conv.guest_email:
        conv.guest_email = body.guest_email.lower().strip()
        db.commit()

    agent = ConciergeAgent(db, prop, conv, session_start=body.session_start)
    try:
        reply = agent.run(body.message)
    except Exception as e:  # LLM/network failure: don't lose the guest
        db.rollback()
        reply = ("Sorry, I'm having trouble right now. Please try again in a moment, or contact us at "
                 f"{(prop.contact or {}).get('phone', 'the front desk')}.")
        agent.tools_used.append(f"error:{type(e).__name__}")

    # Calendar fallback: if LLM mentioned calendar but forgot to call the tool, inject it
    if (re.search(r'\bcalendar\b', reply, re.IGNORECASE)
            and not any(e["type"] == "date_picker" for e in agent.events)):
        agent._show_date_picker()

    db.add_all([Message(conversation_id=conv.id, role="user", content=body.message),
                Message(conversation_id=conv.id, role="assistant", content=reply,
                        tools_used=agent.tools_used, events=agent.events)])
    conv.last_at = datetime.now(timezone.utc)
    db.commit()

    # Fire emails after commit (data is safely persisted)
    pd = _prop_email_data(prop)
    for event in agent.events:
        if event["type"] == "booking_created":
            ref = event["data"]["reference"]
            b = db.scalar(select(Booking).where(Booking.reference == ref))
            if b:
                bd = _booking_email_data(b)
                if not settings.payhere_merchant_id:
                    # Non-PayHere flow only: manual staff confirmation.
                    background_tasks.add_task(em.booking_received, bd, pd)
                    background_tasks.add_task(em.staff_new_booking, bd, pd)

    return {"reply": reply, "events": agent.events, "session_id": conv.id}


@app.post("/api/properties/{slug}/chat/stream")
async def chat_stream(request: Request, body: ChatIn, background_tasks: BackgroundTasks,
                      prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """SSE streaming endpoint — yields token/event/done/error frames."""
    _rate_check_chat(request, body)
    if not settings.openai_api_key:
        async def _cfg_err():
            yield f"data: {json.dumps({'type': 'error', 'message': 'OPENAI_API_KEY is not configured on the server.'})}\n\n"
        return StreamingResponse(_cfg_err(), media_type="text/event-stream")

    conv = db.get(Conversation, body.session_id)
    if conv and conv.property_id != prop.id:
        raise HTTPException(400, "Session belongs to another property")
    if not conv:
        conv = Conversation(id=body.session_id, property_id=prop.id)
        db.add(conv)
        db.commit()
    if body.guest_email and not conv.guest_email:
        conv.guest_email = body.guest_email.lower().strip()
        db.commit()

    agent = ConciergeAgent(db, prop, conv, session_start=body.session_start)
    pd = _prop_email_data(prop)

    async def generate():
        reply_parts: list[str] = []
        try:
            async for ev in agent.arun_stream(body.message):
                if ev["type"] == "token":
                    reply_parts.append(ev["content"])
                yield f"data: {json.dumps(ev)}\n\n"
        except Exception as e:
            db.rollback()
            agent.tools_used.append(f"error:{type(e).__name__}")
            contact = (prop.contact or {}).get("phone", "the front desk")
            msg = (f"Sorry, I'm having trouble right now. "
                   f"Please try again in a moment, or contact us at {contact}.")
            yield f"data: {json.dumps({'type': 'error', 'message': msg})}\n\n"
            return

        # Calendar fallback: if LLM mentioned calendar/dates but forgot to call the tool, inject it now
        reply = "".join(reply_parts)
        if (re.search(r'\bcalendar\b', reply, re.IGNORECASE)
                and not any(e["type"] == "date_picker" for e in agent.events)):
            agent._show_date_picker()
            yield f"data: {json.dumps({'type': 'event', 'event': {'type': 'date_picker', 'data': {}}})}\n\n"

        # Persist to DB then signal done
        db.add_all([
            Message(conversation_id=conv.id, role="user", content=body.message),
            Message(conversation_id=conv.id, role="assistant", content=reply,
                    tools_used=agent.tools_used, events=agent.events),
        ])
        conv.last_at = datetime.now(timezone.utc)
        db.commit()

        yield f"data: {json.dumps({'type': 'done', 'session_id': body.session_id})}\n\n"

        # Emails scheduled as background tasks — run after stream closes, never block the generator
        for event in agent.events:
            if event["type"] == "booking_created":
                ref = event["data"]["reference"]
                b = db.scalar(select(Booking).where(Booking.reference == ref))
                if b:
                    bd = _booking_email_data(b)
                    if settings.payhere_merchant_id:
                        # PayHere flow: no email at creation — confirmation email sent after IPN.
                        pass
                    else:
                        # Non-PayHere flow: manual staff confirmation.
                        background_tasks.add_task(em.booking_received, bd, pd)
                        background_tasks.add_task(em.staff_new_booking, bd, pd)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


class LookupIn(BaseModel):
    reference: str = Field(min_length=3, max_length=20)
    email: str = Field(min_length=3, max_length=200)


class GuestCancelIn(BaseModel):
    email: str = Field(min_length=3, max_length=200)


def _booking_public(b: Booking, prop: Property) -> dict:
    contact = prop.contact or {}
    return {
        **svc.booking_summary(b),
        "guest_name": b.guest_name,
        "phone": b.phone,
        "created_at": b.created_at.isoformat(),
        "property_name": prop.name,
        "property_slug": prop.slug,
        "property_kind": prop.kind,
        "property_location": prop.location,
        "property_accent": contact.get("accent", "#2f5d3a"),
        "check_in_time": prop.check_in_time,
        "check_out_time": prop.check_out_time,
        "free_cancellation_days": prop.free_cancellation_days,
        "contact_phone": contact.get("phone", ""),
        "contact_email": contact.get("email", ""),
    }


@app.get("/api/booking/by-guest")
def bookings_by_guest(request: Request, email: str, db: Session = Depends(get_db)):
    ok, retry = view_limiter.check(_client_ip(request))
    if not ok:
        raise HTTPException(429, "Too many requests", headers={"Retry-After": str(retry)})
    email = email.lower().strip()
    from sqlalchemy import case as sql_case
    status_order = sql_case(
        (Booking.status == "pending", 0),
        (Booking.status == "confirmed", 1),
        (Booking.status == "checked_in", 2),
        else_=3,
    )
    bookings = db.scalars(
        select(Booking).where(Booking.email == email)
        .order_by(status_order, Booking.created_at.desc())
    ).all()
    results = []
    for b in bookings:
        prop = db.get(Property, b.property_id)
        if prop:
            results.append(_booking_public(b, prop))
    return {"bookings": results}


@app.post("/api/booking/lookup")
def guest_lookup_booking(request: Request, body: LookupIn, db: Session = Depends(get_db)):
    ok, retry = lookup_limiter.check(_client_ip(request))
    if not ok:
        raise HTTPException(
            429,
            "Too many lookup attempts. Please wait a few minutes before trying again.",
            headers={"Retry-After": str(retry)},
        )
    b = db.scalar(select(Booking).where(
        func.upper(Booking.reference) == body.reference.strip().upper()
    ))
    if not b or b.email != body.email.strip().lower():
        raise HTTPException(404, "No booking found with that reference and email address.")
    prop = db.get(Property, b.property_id)
    return _booking_public(b, prop)


@app.post("/api/booking/{reference}/cancel")
def guest_cancel_booking(reference: str, body: GuestCancelIn,
                         background_tasks: BackgroundTasks,
                         db: Session = Depends(get_db)):
    b = db.scalar(select(Booking).where(
        func.upper(Booking.reference) == reference.strip().upper()
    ))
    if not b or b.email != body.email.strip().lower():
        raise HTTPException(404, "No booking found with that reference and email address.")
    if b.status == "cancelled":
        raise HTTPException(400, "This booking is already cancelled.")
    prop = db.get(Property, b.property_id)
    if b.check_in <= svc.today_at(prop):
        raise HTTPException(400, "Stays that have already started can only be cancelled by contacting us directly.")
    # Snapshot data before commit (avoids DetachedInstanceError in background task)
    bd, pd = _booking_email_data(b), _prop_email_data(prop)
    out = svc.cancel_booking(db, prop, b)
    background_tasks.add_task(em.booking_cancelled, bd, pd)
    return out


@app.delete("/api/booking/{reference}")
def guest_delete_booking(reference: str, body: GuestCancelIn, db: Session = Depends(get_db)):
    b = db.scalar(select(Booking).where(
        func.upper(Booking.reference) == reference.strip().upper()
    ))
    if not b or b.email != body.email.strip().lower():
        raise HTTPException(404, "No booking found with that reference and email address.")
    if b.status != "cancelled":
        raise HTTPException(400, "Only cancelled bookings can be deleted.")
    db.delete(b)
    db.commit()
    return {"deleted": True}


# ── PayHere ───────────────────────────────────────────────────────────────────

def _payhere_hash(merchant_id: str, order_id: str, amount: str, currency: str, secret: str) -> str:
    secret_md5 = hashlib.md5(secret.encode()).hexdigest().upper()
    raw = f"{merchant_id}{order_id}{amount}{currency}{secret_md5}"
    return hashlib.md5(raw.encode()).hexdigest().upper()


def _payhere_redirect_urls(reference: str) -> tuple[str, str]:
    base = settings.app_url.rstrip("/")
    ret = settings.payhere_return_url or (f"{base}/payment/return" if base else "")
    can = settings.payhere_cancel_url or (f"{base}/payment/cancel" if base else "")
    if not ret or not can:
        raise HTTPException(
            500,
            "Payment redirect URLs not configured. "
            "Set APP_URL (or PAYHERE_RETURN_URL / PAYHERE_CANCEL_URL) in .env",
        )
    return f"{ret}?payment_ref={reference}", f"{can}?payment_ref={reference}"


def _confirm_token(reference: str) -> str:
    """HMAC-SHA256 token that only this server can generate. Ties a booking reference
    to our jwt_secret so the confirm-payment endpoint can't be called by anyone who
    only knows the reference."""
    return _hmac.new(
        settings.jwt_secret.encode(),
        f"confirm:{reference}".encode(),
        hashlib.sha256,
    ).hexdigest()


@app.get("/api/properties/{slug}/bookings/{reference}/pay")
def booking_pay_data(reference: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """Return payment data for a pending booking (guest-facing, no auth required).
    Includes PayHere form fields (when configured) and bank transfer details."""
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.status != "pending":
        raise HTTPException(400, f"Booking is already {b.status}")

    contact = prop.contact or {}
    bt = contact.get("bank_transfer", {})
    bank_transfer = {
        "bank":           bt.get("bank", ""),
        "branch":         bt.get("branch", ""),
        "account_name":   bt.get("account_name", ""),
        "account_number": bt.get("account_number", ""),
        "swift":          bt.get("swift", ""),
    }
    has_bank_transfer = bool(bank_transfer.get("account_number"))

    base: dict = {
        "order_id":           reference,
        "items":              f"Stay at {prop.name}",
        "currency":           b.currency,
        "amount":             f"{b.total_amount:.2f}",
        "first_name":         b.guest_name.strip().split(" ", 1)[0],
        "last_name":          (b.guest_name.strip().split(" ", 1)[1] if " " in b.guest_name.strip() else "."),
        "has_payhere":        False,
        "has_bank_transfer":  has_bank_transfer,
        "bank_transfer":      bank_transfer,
        "receipt_uploaded":   bool(b.payment_receipt_name),
        "property_name":      prop.name,
    }

    if settings.payhere_merchant_id:
        amount_str = base["amount"]
        return_url, cancel_url = _payhere_redirect_urls(reference)
        base.update({
            "has_payhere":    True,
            "sandbox":        settings.payhere_sandbox,
            "merchant_id":    settings.payhere_merchant_id,
            "return_url":     return_url,
            "cancel_url":     cancel_url,
            "notify_url":     settings.payhere_notify_url,
            "email":          b.email,
            "phone":          b.phone,
            "address":        prop.location,
            "city":           "Sigiriya",
            "country":        "Sri Lanka",
            "hash":           _payhere_hash(settings.payhere_merchant_id, reference, amount_str, b.currency, settings.payhere_merchant_secret),
            "confirm_token":  _confirm_token(reference),
        })

    if not base["has_payhere"] and not has_bank_transfer:
        raise HTTPException(503, "Payment not configured")

    return base


@app.post("/api/properties/{slug}/bookings/{reference}/receipt")
async def guest_upload_receipt(
    reference: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Guest-uploaded bank transfer receipt (no auth required)."""
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.status not in ("pending",):
        raise HTTPException(400, "Receipt can only be uploaded for pending bookings")

    allowed_types = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}
    ct = (file.content_type or "").lower().split(";")[0].strip()
    fname = file.filename or ""
    ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
    if ct not in allowed_types and ext not in ("jpg", "jpeg", "png", "webp", "gif", "pdf"):
        raise HTTPException(400, "Only images (JPEG, PNG, WebP) and PDF files are accepted")

    data = await file.read(_RECEIPT_UPLOAD_MAX + 1)
    if len(data) > _RECEIPT_UPLOAD_MAX:
        raise HTTPException(413, "File too large — maximum 10 MB")

    dest_dir = _RECEIPT_UPLOAD_DIR / prop.slug
    dest_dir.mkdir(parents=True, exist_ok=True)
    safe_ext = ext if ext in ("jpg", "jpeg", "png", "webp", "gif", "pdf") else "bin"
    dest_name = f"{reference}.{safe_ext}"
    (dest_dir / dest_name).write_bytes(data)

    b.payment_receipt_path = str(dest_dir / dest_name)
    b.payment_receipt_name = fname or dest_name
    b.payment_receipt_at = datetime.now(timezone.utc)
    db.commit()

    summary = {**svc.booking_summary(b), "email": b.email, "phone": b.phone}
    prop_dict = {"name": prop.name, "contact": prop.contact or {}, "slug": prop.slug,
                 "contact_email": (prop.contact or {}).get("contact_email")}
    background_tasks.add_task(em.staff_web_receipt_received, summary, prop_dict)

    return {"ok": True, "filename": b.payment_receipt_name}


@app.post("/api/properties/{slug}/bookings/{reference}/confirm-payment")
def booking_confirm_payment(
    reference: str,
    request: Request,
    background_tasks: BackgroundTasks,
    token: str = Query(...),
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Called by the frontend immediately after PayHere popup onCompleted.
    Requires a server-issued HMAC token (returned from /pay) to prevent
    unauthenticated callers from confirming bookings without paying.
    No rate limit needed — the HMAC is reference-specific and unforgeable."""
    if not _hmac.compare_digest(_confirm_token(reference), token):
        raise HTTPException(403, "Invalid confirmation token")
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.status == "confirmed":
        return {"ok": True, "reference": reference, "status": "confirmed", "already": True}
    if b.status != "pending":
        raise HTTPException(400, f"Booking is {b.status} — cannot confirm")
    b.status = "confirmed"
    b.payment_status = "paid"
    db.commit()
    bd = _booking_email_data(b)
    pd = _prop_email_data(prop)
    background_tasks.add_task(em.booking_confirmed, bd, pd, b.payment_id or "")
    background_tasks.add_task(em.staff_booking_confirmed, bd, pd)
    # WhatsApp confirmation for WA-originated bookings
    if b.source == "whatsapp":
        sid = b.session_id or ""
        wa_number = sid[3:] if sid.startswith("wa:") else b.phone
        if wa_number:
            room_name = b.room_type.name if b.room_type else "your room"
            confirmation_text = (
                f"💳 *Payment Successful!*\n"
                f"✅ *Booking Confirmed!*\n\n"
                f"Dear {b.guest_name}, your payment has been received and your booking at *{prop.name}* is confirmed.\n\n"
                f"📋 *Reference:* {b.reference}\n"
                f"🏠 *Room:* {room_name}\n"
                f"📅 *Check-in:* {b.check_in.strftime('%d %b %Y')}\n"
                f"📅 *Check-out:* {b.check_out.strftime('%d %b %Y')}\n"
                f"💰 *Total Paid:* {b.currency} {b.total_amount:,.0f}\n\n"
                f"A confirmation email has been sent to you. We look forward to welcoming you! 🌟"
            )
            _wa_send(wa_number, {"type": "text", "text": confirmation_text})
            # Save to conversation history so admin chat panel shows it.
            # Conversation ID is "wa:{number}" or "wa:{number}:{timestamp}" —
            # pick the most recent matching conversation.
            wa_conv = db.scalar(
                select(Conversation)
                .where(or_(
                    Conversation.id == f"wa:{wa_number}",
                    Conversation.id.like(f"wa:{wa_number}:%"),
                ))
                .order_by(Conversation.id.desc())
                .limit(1)
            )
            if wa_conv:
                db.add(Message(conversation_id=wa_conv.id, role="assistant", content=confirmation_text))
                db.commit()
    return {"ok": True, "reference": reference, "status": "confirmed"}


@app.post("/api/payhere/notify")
async def payhere_notify(request: Request, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """PayHere IPN (Instant Payment Notification) — called by PayHere servers after payment."""
    if not settings.payhere_merchant_id or not settings.payhere_merchant_secret:
        return Response(content="NOT_CONFIGURED", status_code=200)

    form = await request.form()
    merchant_id    = form.get("merchant_id", "")
    order_id       = form.get("order_id", "")        # = booking reference
    payhere_amount = form.get("payhere_amount", "")
    payhere_curr   = form.get("payhere_currency", "")
    status_code    = form.get("status_code", "")
    md5sig         = form.get("md5sig", "")

    # IPN hash: MD5(merchant_id + order_id + payhere_amount + payhere_currency + status_code + strtoupper(MD5(secret)))
    secret_md5 = hashlib.md5(settings.payhere_merchant_secret.encode()).hexdigest().upper()
    local_sig = hashlib.md5(
        f"{merchant_id}{order_id}{payhere_amount}{payhere_curr}{status_code}{secret_md5}".encode()
    ).hexdigest().upper()

    if local_sig != md5sig.upper():
        print(f"[IPN] HASH_MISMATCH order={order_id} status={status_code} local={local_sig} remote={md5sig.upper()}")
        return Response(content="HASH_MISMATCH", status_code=200)

    print(f"[IPN] payment received order={order_id} status={status_code} amount={payhere_amount} {payhere_curr}")

    if status_code == "2":  # Payment successful
        b = db.scalar(select(Booking).where(Booking.reference == order_id))
        if b and b.status == "pending":
            b.status = "confirmed"
            b.payment_id = str(form.get("payment_id", ""))
            b.payment_status = "paid"
            db.commit()
            prop = db.get(Property, b.property_id)
            if prop:
                bd = _booking_email_data(b)
                pd = _prop_email_data(prop)
                background_tasks.add_task(em.booking_confirmed, bd, pd, b.payment_id or "")  # guest
                background_tasks.add_task(em.staff_booking_confirmed, bd, pd)                # admin
                # WhatsApp confirmation for WA-originated bookings
                wa_number = None
                if b.source == "whatsapp":
                    sid = b.session_id or ""
                    wa_number = sid[3:] if sid.startswith("wa:") else b.phone
                    print(f"[IPN] WA booking {order_id}: source=whatsapp session_id={b.session_id!r} wa_number={wa_number!r}")
                if wa_number:
                    room_name = b.room_type.name if b.room_type else "your room"
                    confirmation_text = (
                        f"💳 *Payment Successful!*\n"
                        f"✅ *Booking Confirmed!*\n\n"
                        f"Dear {b.guest_name}, your payment has been received and your booking at *{prop.name}* is confirmed.\n\n"
                        f"📋 *Reference:* {b.reference}\n"
                        f"🏠 *Room:* {room_name}\n"
                        f"📅 *Check-in:* {b.check_in.strftime('%d %b %Y')}\n"
                        f"📅 *Check-out:* {b.check_out.strftime('%d %b %Y')}\n"
                        f"💰 *Total Paid:* {b.currency} {b.total_amount:,.0f}\n\n"
                        f"We look forward to welcoming you! 🌟"
                    )
                    _wa_send(wa_number, {"type": "text", "text": confirmation_text})
                    # Save to conversation history so admin chat panel shows it
                    wa_conv = db.scalar(
                        select(Conversation)
                        .where(or_(
                            Conversation.id == f"wa:{wa_number}",
                            Conversation.id.like(f"wa:{wa_number}:%"),
                        ))
                        .order_by(Conversation.id.desc())
                        .limit(1)
                    )
                    if wa_conv:
                        db.add(Message(conversation_id=wa_conv.id, role="assistant", content=confirmation_text))
                        db.commit()

    return Response(content="OK", status_code=200)


@app.get("/api/properties/{slug}/rooms/{room_code}/unavailable-dates")
def room_unavailable_dates(room_code: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """Return dates within the next 14 days where this specific room type has 0 units available."""
    rt = db.scalar(select(RoomType).where(RoomType.property_id == prop.id, RoomType.code == room_code.upper()))
    if not rt:
        raise HTTPException(status_code=404, detail="Room type not found")
    today = svc.today_at(prop)
    unavailable = []
    current = today
    while current <= today + timedelta(days=13):
        next_day = current + timedelta(days=1)
        if svc.units_available(db, rt, current, next_day) == 0:
            unavailable.append(current.isoformat())
        current = next_day
    return {"unavailable": unavailable}


@app.get("/api/properties/{slug}/blocked-dates")
def public_blocked_dates(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """Return property-wide blocked dates within the next 14 days for the guest calendar."""
    today = svc.today_at(prop)
    max_date = today + timedelta(days=13)
    dates = db.scalars(
        select(BlockedDate.date).where(
            BlockedDate.property_id == prop.id,
            BlockedDate.room_type_id == None,  # noqa: E711 — property-wide blocks only
            BlockedDate.date >= today,
            BlockedDate.date <= max_date,
        )
    ).all()
    return {"blocked": [d.isoformat() for d in dates]}


@app.get("/api/properties/{slug}/fully-booked-dates")
def fully_booked_dates(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """Return dates within the next 14 days where every room type has zero availability."""
    today = svc.today_at(prop)
    room_types = db.scalars(
        select(RoomType).where(RoomType.property_id == prop.id)
    ).all()
    if not room_types:
        return {"fully_booked": []}
    fully_booked = []
    current = today
    while current <= today + timedelta(days=13):
        next_day = current + timedelta(days=1)
        total_free = sum(svc.units_available(db, rt, current, next_day) for rt in room_types)
        if total_free == 0:
            fully_booked.append(current.isoformat())
        current = next_day
    return {"fully_booked": fully_booked}


@app.get("/api/properties/{slug}/chat/by-guest")
def chat_by_guest(request: Request, email: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """Return the most recent conversation session_id for a logged-in guest, or null."""
    ok, retry = lookup_limiter.check(_client_ip(request))
    if not ok:
        raise HTTPException(429, "Too many requests", headers={"Retry-After": str(retry)})
    conv = db.scalar(
        select(Conversation)
        .where(Conversation.property_id == prop.id, Conversation.guest_email == email.lower().strip())
        .order_by(Conversation.last_at.desc())
        .limit(1)
    )
    return {"session_id": conv.id if conv else None}


@app.get("/api/properties/{slug}/chat/{session_id}")
def chat_history(request: Request, session_id: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    ok, retry = lookup_limiter.check(_client_ip(request))
    if not ok:
        raise HTTPException(429, "Too many requests", headers={"Retry-After": str(retry)})
    conv = db.get(Conversation, session_id)
    if not conv or conv.property_id != prop.id:
        return {"messages": []}
    return {"messages": [{"role": m.role, "content": m.content, "events": m.events or []}
                         for m in conv.messages]}


# ---------------- auth ----------------

@app.post("/api/auth/{slug}/login")
def auth_login(request: Request, slug: str, body: LoginBody, db: Session = Depends(get_db)):
    ok, retry = login_limiter.check(_client_ip(request))
    if not ok:
        raise HTTPException(
            429,
            "Too many login attempts. Please wait before trying again.",
            headers={"Retry-After": str(retry)},
        )
    prop = db.scalar(select(Property).where(Property.slug == slug))
    if not prop or not prop.admin_email or not prop.admin_password_hash:
        raise HTTPException(401, "Invalid credentials")
    if prop.admin_email.lower() != body.email.lower():
        raise HTTPException(401, "Invalid credentials")
    if not bcrypt.checkpw(body.password.encode(), prop.admin_password_hash.encode()):
        raise HTTPException(401, "Invalid credentials")
    payload = {"sub": slug, "exp": datetime.now(timezone.utc) + timedelta(hours=24)}
    token = pyjwt.encode(payload, settings.jwt_secret, algorithm="HS256")
    return {"token": token, "slug": slug, "property": prop.name}


@app.post("/api/auth/{slug}/refresh")
def auth_refresh(slug: str, authorization: str = Header(default="")):
    """Issue a new 24-hour token from a still-valid token (silent session extension)."""
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Bearer token required")
    raw = authorization[7:]
    try:
        payload = pyjwt.decode(raw, settings.jwt_secret, algorithms=["HS256"])
    except pyjwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired — please sign in again")
    except pyjwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
    if payload.get("sub") != slug:
        raise HTTPException(403, "Token not valid for this property")
    new_payload = {"sub": slug, "exp": datetime.now(timezone.utc) + timedelta(hours=24)}
    new_token = pyjwt.encode(new_payload, settings.jwt_secret, algorithm="HS256")
    return {"token": new_token}


# ---------------- admin Google OAuth ----------------

class GoogleLoginBody(BaseModel):
    credential: str

@app.post("/api/admin/auth/google")
def admin_google_login(body: GoogleLoginBody):
    if not settings.google_client_id:
        raise HTTPException(400, "Google login is not configured (GOOGLE_CLIENT_ID not set).")
    if not _GOOGLE_AUTH_AVAILABLE:
        raise HTTPException(500, "google-auth package not installed on server.")
    try:
        idinfo = _google_id_token.verify_oauth2_token(
            body.credential,
            _google_requests.Request(),
            settings.google_client_id,
        )
    except ValueError as exc:
        raise HTTPException(401, f"Invalid Google token: {exc}")

    allowed = {e.strip().lower() for e in settings.allowed_admin_emails.split(",") if e.strip()}
    if not allowed:
        raise HTTPException(400, "ALLOWED_ADMIN_EMAILS is not configured.")
    email = (idinfo.get("email") or "").lower().strip()
    if email not in allowed:
        raise HTTPException(403, f"Google account {email} is not authorised as admin.")

    return {"token": settings.admin_token, "email": email}


# ---------------- super-admin (cross-property management) ----------------

def require_super_admin(x_admin_token: str = Header(default="")):
    if not x_admin_token or x_admin_token != settings.admin_token:
        raise HTTPException(401, "Super-admin access required")

super_admin = Depends(require_super_admin)


class CreatePropertyBody(BaseModel):
    name: str
    slug: str
    kind: str = "hotel"
    location: str
    currency: str = "USD"
    timezone: str = "Asia/Colombo"
    reference_prefix: str = "BK"
    check_in_time: str = "14:00"
    check_out_time: str = "11:00"
    assistant_name: str = "Chatbot"
    tone: str = "warm, concise and professional"
    free_cancellation_days: int = 7
    contact: dict = {}
    admin_email: str
    admin_password: str


@app.get("/api/super/properties", dependencies=[super_admin])
def super_list_properties(db: Session = Depends(get_db)):
    props = db.scalars(select(Property)).all()
    return [
        {
            "id": p.id,
            "slug": p.slug,
            "name": p.name,
            "kind": p.kind,
            "location": p.location,
            "currency": p.currency,
            "admin_email": p.admin_email,
            "has_credentials": bool(p.admin_email and p.admin_password_hash),
        }
        for p in props
    ]


@app.post("/api/super/properties", dependencies=[super_admin])
def super_create_property(body: CreatePropertyBody, db: Session = Depends(get_db)):
    slug = body.slug.lower().strip().replace(" ", "-")
    existing = db.scalar(select(Property).where(Property.slug == slug))
    if existing:
        raise HTTPException(400, f"Slug '{slug}' is already in use")
    prop = Property(
        slug=slug,
        name=body.name.strip(),
        kind=body.kind,
        location=body.location.strip(),
        currency=body.currency,
        timezone=body.timezone,
        reference_prefix=body.reference_prefix.upper()[:6],
        check_in_time=body.check_in_time,
        check_out_time=body.check_out_time,
        assistant_name=body.assistant_name.strip() or "Chatbot",
        tone=body.tone.strip(),
        free_cancellation_days=body.free_cancellation_days,
        contact=body.contact,
        meal_plans={"RO": 0},
        admin_email=body.admin_email.lower().strip(),
        admin_password_hash=bcrypt.hashpw(body.admin_password.encode(), bcrypt.gensalt()).decode(),
    )
    db.add(prop)
    db.commit()
    db.refresh(prop)
    return {"ok": True, "slug": prop.slug, "id": prop.id, "name": prop.name}


# ---------------- admin (staff dashboard) ----------------

admin = Depends(require_admin)


@app.get("/api/admin/{slug}/summary", dependencies=[admin])
def admin_summary(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    today = svc.today_at(prop)
    active = select(Booking).where(Booking.property_id == prop.id, Booking.status != "cancelled")
    bookings = db.scalars(active.where(Booking.check_out >= today,
                                       Booking.check_in <= today + timedelta(days=14))).all()
    total_units = sum(r.total_units for r in prop.room_types)
    occupancy = []
    for i in range(14):
        d = today + timedelta(days=i)
        used = sum(b.units for b in bookings if b.check_in <= d < b.check_out)
        occupancy.append({"date": d.isoformat(), "occupied": used, "total": total_units})
    now = svc.now_at(prop)

    # Revenue — three fast SUM queries ----------------------------------------
    first_of_month = today.replace(day=1)
    next_month_first = (today.replace(day=28) + timedelta(days=4)).replace(day=1)
    revenue_mtd = float(db.scalar(
        select(func.coalesce(func.sum(Booking.total_amount), 0)).where(
            Booking.property_id == prop.id, Booking.status == "confirmed",
            Booking.check_in >= first_of_month, Booking.check_in < next_month_first,
        )
    ) or 0)
    revenue_next30 = float(db.scalar(
        select(func.coalesce(func.sum(Booking.total_amount), 0)).where(
            Booking.property_id == prop.id,
            Booking.status.in_(["confirmed", "pending"]),
            Booking.check_in >= today,
            Booking.check_in <= today + timedelta(days=30),
        )
    ) or 0)
    forecast_bks = db.scalars(
        select(Booking).where(
            Booking.property_id == prop.id,
            Booking.status.in_(["confirmed", "pending"]),
            Booking.check_in >= today,
            Booking.check_in < today + timedelta(days=14),
        )
    ).all()
    revenue_forecast = [
        {"date": (today + timedelta(days=i)).isoformat(),
         "revenue": float(sum(b.total_amount for b in forecast_bks
                              if b.check_in == today + timedelta(days=i))),
         "bookings": sum(1 for b in forecast_bks if b.check_in == today + timedelta(days=i))}
        for i in range(14)
    ]

    # ADR / RevPAR / occupancy % (month-to-date)
    days_elapsed = max((today - first_of_month).days, 1)
    available_room_nights_mtd = total_units * days_elapsed
    mtd_bks = db.scalars(select(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_in < today,
        Booking.check_out > first_of_month,
    )).all()
    occupied_room_nights_mtd = sum(
        (min(b.check_out, today) - max(b.check_in, first_of_month)).days * b.units
        for b in mtd_bks
        if min(b.check_out, today) > max(b.check_in, first_of_month)
    )
    adr_mtd = round(revenue_mtd / occupied_room_nights_mtd, 2) if occupied_room_nights_mtd else 0
    revpar_mtd = round(revenue_mtd / available_room_nights_mtd, 2) if available_room_nights_mtd else 0
    occupancy_pct_mtd = round(occupied_room_nights_mtd / available_room_nights_mtd * 100, 1) if available_room_nights_mtd else 0

    # 6-month revenue trend
    _M_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
    _M_FULL  = ["January","February","March","April","May","June","July","August","September","October","November","December"]
    revenue_trend = []
    for i in range(5, -1, -1):
        tm = today.month - i
        ty = today.year
        while tm <= 0:
            tm += 12
            ty -= 1
        _, tndays = cal.monthrange(ty, tm)
        mfirst = date(ty, tm, 1)
        mnext = mfirst + timedelta(days=tndays)
        rev = float(db.scalar(
            select(func.coalesce(func.sum(Booking.total_amount), 0)).where(
                Booking.property_id == prop.id,
                Booking.status == "confirmed",
                Booking.check_in >= mfirst,
                Booking.check_in < mnext,
            )
        ) or 0)
        revenue_trend.append({
            "month": _M_SHORT[tm - 1],
            "month_full": f"{_M_FULL[tm - 1]} {ty}",
            "is_current": ty == today.year and tm == today.month,
            "revenue": rev,
        })

    open_service_requests = db.scalar(select(func.count()).select_from(ServiceRequest).where(
        ServiceRequest.property_id == prop.id,
        ServiceRequest.status.in_(["open", "in_progress"]),
    )) or 0

    return {
        "today": today.isoformat(), "currency": prop.currency,
        "arrivals_today": sum(1 for b in bookings if b.check_in == today),
        "departures_today": sum(1 for b in bookings if b.check_out == today),
        "in_house": sum(1 for b in bookings if b.check_in <= today < b.check_out),
        "pending": db.scalar(select(func.count()).select_from(Booking).where(
            Booking.property_id == prop.id, Booking.status == "pending")),
        "transfers_48h": db.scalar(select(func.count()).select_from(TransferRequest).where(
            TransferRequest.property_id == prop.id, TransferRequest.status != "cancelled",
            TransferRequest.pickup_at.between(now, now + timedelta(hours=48)))),
        "open_handoffs": db.scalar(select(func.count()).select_from(Conversation).where(
            Conversation.property_id == prop.id, Conversation.handoff_requested.is_(True))),
        "open_service_requests": open_service_requests,
        "occupancy": occupancy,
        "revenue_mtd": revenue_mtd,
        "revenue_next30": revenue_next30,
        "revenue_forecast": revenue_forecast,
        "adr_mtd": adr_mtd,
        "revpar_mtd": revpar_mtd,
        "occupancy_pct_mtd": occupancy_pct_mtd,
        "revenue_trend": revenue_trend,
    }


@app.get("/api/admin/{slug}/bookings", dependencies=[admin])
def admin_bookings(
    status: str | None = None,
    search: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    page_size: int = 50,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    page = max(1, page)
    page_size = max(1, min(page_size, 200))
    q = select(Booking).where(Booking.property_id == prop.id)
    if status:
        q = q.where(Booking.status == status)
    if search:
        term = f"%{search.strip()}%"
        q = q.where(or_(
            Booking.guest_name.ilike(term),
            Booking.email.ilike(term),
            Booking.reference.ilike(term),
        ))
    if date_from:
        q = q.where(Booking.check_in >= date_from)
    if date_to:
        q = q.where(Booking.check_in <= date_to)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(Booking.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()

    # Auto-confirm any bookings that were paid but left as pending (e.g. IPN not configured)
    changed = False
    for b in rows:
        if b.status == "pending" and b.payment_status == "paid":
            b.status = "confirmed"
            changed = True
    if changed:
        db.commit()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": max(1, -(-total // page_size)),
        "items": [{**svc.booking_summary(b), "email": b.email, "phone": b.phone, "source": b.source,
                   "wa_number": (b.session_id[3:] if (b.session_id or "").startswith("wa:") else None),
                   "created_at": b.created_at.isoformat(), "review_email_sent": b.review_email_sent,
                   "pre_arrival_email_sent": b.pre_arrival_email_sent,
                   "payment_receipt_name": b.payment_receipt_name,
                   "payment_receipt_at": b.payment_receipt_at.isoformat() if b.payment_receipt_at else None,
                   } for b in rows],
    }


class StatusIn(BaseModel):
    status: str


@app.patch("/api/admin/{slug}/bookings/{reference}", dependencies=[admin])
def admin_set_booking(reference: str, body: StatusIn, background_tasks: BackgroundTasks,
                      prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    if body.status not in ("pending", "confirmed", "cancelled"):
        raise HTTPException(400, "Invalid status")
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.status == "cancelled" and body.status != "cancelled":
        if svc.units_available(db, b.room_type, b.check_in, b.check_out, exclude_booking_id=b.id) < b.units:
            raise HTTPException(409, "Room no longer available for those dates")
    prev_status = b.status
    b.status = body.status
    db.commit()

    # Notify guest when staff confirm or cancel (but not for pending re-opens)
    if prev_status != body.status and body.status in ("confirmed", "cancelled"):
        bd = _booking_email_data(b)
        pd = _prop_email_data(prop)
        if body.status == "confirmed":
            background_tasks.add_task(em.booking_confirmed, bd, pd)
        else:
            background_tasks.add_task(em.booking_cancelled, bd, pd)

    return svc.booking_summary(b)


@app.get("/api/admin/{slug}/transfers", dependencies=[admin])
def admin_transfers(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    rows = db.scalars(select(TransferRequest).where(TransferRequest.property_id == prop.id)
                      .order_by(TransferRequest.pickup_at.desc()).limit(500)).all()
    return [{"reference": t.reference, "status": t.status, "route": t.option.route, "vehicle": t.option.vehicle,
             "guest_name": t.guest_name, "phone": t.phone, "pickup_at": t.pickup_at.isoformat(timespec="minutes"),
             "flight_number": t.flight_number, "passengers": t.passengers, "bags": t.bags,
             "price": t.price, "notes": t.notes} for t in rows]


@app.patch("/api/admin/{slug}/transfers/{reference}", dependencies=[admin])
def admin_set_transfer(reference: str, body: StatusIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    if body.status not in ("requested", "confirmed", "cancelled"):
        raise HTTPException(400, "Invalid status")
    t = db.scalar(select(TransferRequest).where(TransferRequest.property_id == prop.id, TransferRequest.reference == reference))
    if not t:
        raise HTTPException(404, "Transfer not found")
    t.status = body.status
    db.commit()
    return {"reference": t.reference, "status": t.status}


@app.get("/api/admin/{slug}/conversations", dependencies=[admin])
def admin_conversations(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    convs = db.scalars(select(Conversation).where(Conversation.property_id == prop.id)
                       .order_by(Conversation.handoff_requested.desc(), Conversation.last_at.desc()).limit(100)).all()
    out = []
    for c in convs:
        last = c.messages[-1] if c.messages else None
        out.append({"id": c.id, "handoff_requested": c.handoff_requested, "handoff_reason": c.handoff_reason,
                    "booking_reference": c.booking_reference, "guest_email": c.guest_email,
                    "source": getattr(c, "source", "chat"),
                    "messages": len(c.messages), "started_at": c.started_at.isoformat(),
                    "last_at": c.last_at.isoformat(),
                    "preview": (last.content.replace("**", "")[:120] if last else "")})
    return out


@app.get("/api/admin/{slug}/conversations/{conv_id}", dependencies=[admin])
def admin_conversation(conv_id: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    c = db.get(Conversation, conv_id)
    if not c or c.property_id != prop.id:
        raise HTTPException(404, "Conversation not found")
    return {"id": c.id, "handoff_requested": c.handoff_requested, "handoff_reason": c.handoff_reason,
            "booking_reference": c.booking_reference, "guest_email": c.guest_email,
            "started_at": c.started_at.isoformat(), "last_at": c.last_at.isoformat(),
            "messages": [{"role": m.role, "content": m.content, "tools_used": m.tools_used, "events": m.events or [],
                          "at": m.created_at.isoformat()} for m in c.messages]}


@app.post("/api/admin/{slug}/conversations/{conv_id}/resolve", dependencies=[admin])
def admin_resolve(conv_id: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    c = db.get(Conversation, conv_id)
    if not c or c.property_id != prop.id:
        raise HTTPException(404, "Conversation not found")
    c.handoff_requested = False
    db.commit()
    return {"ok": True}


def _room_out(r: RoomType) -> dict:
    return {
        "id": r.id, "code": r.code, "name": r.name, "description": r.description,
        "beds": r.beds, "size_sqm": r.size_sqm, "max_adults": r.max_adults,
        "max_children": r.max_children, "amenities": r.amenities or [],
        "base_rate": r.base_rate, "total_units": r.total_units,
        "image_url": r.image_url,
    }



class RoomTypeIn(BaseModel):
    code: str = Field(..., min_length=1, max_length=32)
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="")
    beds: str = Field(..., min_length=1, max_length=120)
    size_sqm: int | None = None
    max_adults: int = Field(..., ge=1)
    max_children: int = Field(0, ge=0)
    amenities: list[str] = Field(default_factory=list)
    base_rate: float = Field(..., gt=0)
    total_units: int = Field(..., ge=1)
    image_url: str | None = None


@app.get("/api/admin/{slug}/rooms", dependencies=[admin])
def admin_rooms(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    return [_room_out(r) for r in db.scalars(
        select(RoomType).where(RoomType.property_id == prop.id).order_by(RoomType.id)
    )]


@app.post("/api/admin/{slug}/rooms", dependencies=[admin])
def admin_create_room(body: RoomTypeIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    code = body.code.strip().upper()
    if db.scalar(select(RoomType).where(RoomType.property_id == prop.id, RoomType.code == code)):
        raise HTTPException(409, f"Room code '{code}' already exists for this property")
    r = RoomType(
        property_id=prop.id, code=code,
        name=body.name, description=body.description, beds=body.beds,
        size_sqm=body.size_sqm, max_adults=body.max_adults,
        max_children=body.max_children, amenities=body.amenities,
        base_rate=body.base_rate, total_units=body.total_units,
        image_url=body.image_url or None,
    )
    db.add(r)
    db.commit()
    db.refresh(r)
    return _room_out(r)


@app.patch("/api/admin/{slug}/rooms/{room_id}", dependencies=[admin])
def admin_update_room(room_id: int, body: RoomTypeIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    r = db.scalar(select(RoomType).where(RoomType.id == room_id, RoomType.property_id == prop.id))
    if not r:
        raise HTTPException(404, "Room type not found")
    code = body.code.strip().upper()
    conflict = db.scalar(select(RoomType).where(
        RoomType.property_id == prop.id, RoomType.code == code, RoomType.id != room_id
    ))
    if conflict:
        raise HTTPException(409, f"Room code '{code}' is already used by another room type")
    r.code = code
    r.name = body.name
    r.description = body.description
    r.beds = body.beds
    r.size_sqm = body.size_sqm
    r.max_adults = body.max_adults
    r.max_children = body.max_children
    r.amenities = body.amenities
    r.base_rate = body.base_rate
    r.total_units = body.total_units
    r.image_url = body.image_url or None
    db.commit()
    return _room_out(r)


@app.delete("/api/admin/{slug}/rooms/{room_id}", dependencies=[admin])
def admin_delete_room(room_id: int, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    r = db.scalar(select(RoomType).where(RoomType.id == room_id, RoomType.property_id == prop.id))
    if not r:
        raise HTTPException(404, "Room type not found")
    has_bookings = db.scalar(select(func.count()).select_from(Booking).where(Booking.room_type_id == room_id)) or 0
    if has_bookings:
        raise HTTPException(409, f"Cannot delete — {has_bookings} booking(s) reference this room type")
    db.delete(r)
    db.commit()
    return {"ok": True}


@app.get("/api/admin/{slug}/rooms-availability", dependencies=[admin])
def admin_rooms_availability(
    check_in: str,
    check_out: str,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Return availability status for each room type over a date range (admin booking form)."""
    try:
        ci = date.fromisoformat(check_in)
        co = date.fromisoformat(check_out)
    except ValueError:
        raise HTTPException(400, "Invalid date format — use YYYY-MM-DD")
    if ci >= co:
        raise HTTPException(400, "check_out must be after check_in")
    room_types = db.scalars(select(RoomType).where(RoomType.property_id == prop.id)).all()
    # Also collect property-wide blocked dates in range
    blocked_dates = set(
        d.isoformat() for d in db.scalars(
            select(BlockedDate.date).where(
                BlockedDate.property_id == prop.id,
                BlockedDate.date >= ci,
                BlockedDate.date < co,
            )
        ).all()
    )
    result = []
    for rt in room_types:
        free = svc.units_available(db, rt, ci, co)
        result.append({"code": rt.code, "name": rt.name, "available": free > 0, "units_free": free})
    return {"rooms": result, "blocked_dates": sorted(blocked_dates)}


@app.get("/api/admin/{slug}/month-occupancy", dependencies=[admin])
def admin_month_occupancy(
    year: int,
    month: int,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Return per-day occupancy flags for a month (for the booking form calendar)."""
    import calendar as cal_mod
    first = date(year, month, 1)
    last  = date(year, month, cal_mod.monthrange(year, month)[1])
    room_types = db.scalars(select(RoomType).where(RoomType.property_id == prop.id)).all()
    blocked = set(
        d.isoformat() for d in db.scalars(
            select(BlockedDate.date).where(
                BlockedDate.property_id == prop.id,
                BlockedDate.date >= first,
                BlockedDate.date <= last,
            )
        ).all()
    )
    days = {}
    cur = first
    while cur <= last:
        nxt = cur + timedelta(days=1)
        total = sum(rt.units for rt in room_types)
        free  = sum(svc.units_available(db, rt, cur, nxt) for rt in room_types)
        days[cur.isoformat()] = "blocked" if cur.isoformat() in blocked else ("full" if free == 0 else ("partial" if free < total else "free"))
        cur = nxt
    return {"days": days}


# ── Blocked dates (SLT internal / manual) ───────────────────────────────────

def _bd_out(bd: BlockedDate) -> dict:
    return {
        "id": bd.id,
        "date": bd.date.isoformat(),
        "room_type_id": bd.room_type_id,
        "reason": bd.reason,
        "source": bd.source,
        "created_at": bd.created_at.isoformat(),
    }


class BlockedDateIn(BaseModel):
    dates: list[str] = Field(..., min_length=1, max_length=366)
    room_type_id: int | None = None
    reason: str = Field("manual", pattern="^(slt_internal|maintenance|manual)$")


class SltSyncIn(BaseModel):
    dates: list[str] = Field(..., max_length=1000)
    room_type_id: int | None = None


@app.get("/api/admin/{slug}/blocked-dates", dependencies=[admin])
def admin_blocked_dates(
    from_date: str | None = Query(None),
    to_date:   str | None = Query(None),
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    q = select(BlockedDate).where(BlockedDate.property_id == prop.id).order_by(BlockedDate.date)
    if from_date:
        q = q.where(BlockedDate.date >= date.fromisoformat(from_date))
    if to_date:
        q = q.where(BlockedDate.date <= date.fromisoformat(to_date))
    return [_bd_out(bd) for bd in db.scalars(q).all()]


@app.post("/api/admin/{slug}/blocked-dates", dependencies=[admin])
def admin_add_blocked_dates(body: BlockedDateIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    added = []
    for d_str in body.dates:
        try:
            d = date.fromisoformat(d_str)
        except ValueError:
            continue
        exists = db.scalar(select(BlockedDate).where(
            BlockedDate.property_id == prop.id,
            BlockedDate.date == d,
            BlockedDate.room_type_id == body.room_type_id,
            BlockedDate.source == "manual",
        ))
        if exists:
            continue
        db.add(BlockedDate(
            property_id=prop.id, room_type_id=body.room_type_id,
            date=d, reason=body.reason, source="manual",
        ))
        added.append(d_str)
    db.commit()
    return {"added": len(added), "dates": added}


@app.delete("/api/admin/{slug}/blocked-dates/{bd_id}", dependencies=[admin])
def admin_delete_blocked_date(bd_id: int, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    bd = db.scalar(select(BlockedDate).where(BlockedDate.id == bd_id, BlockedDate.property_id == prop.id))
    if not bd:
        raise HTTPException(404, "Blocked date not found")
    db.delete(bd)
    db.commit()
    return {"ok": True}


@app.post("/api/admin/{slug}/blocked-dates/sync", dependencies=[admin])
def admin_sync_blocked_dates(body: SltSyncIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    """Replace all slt_sync blocked dates for this property/room with the new list."""
    db.execute(delete(BlockedDate).where(
        BlockedDate.property_id == prop.id,
        BlockedDate.source == "slt_sync",
        BlockedDate.room_type_id == body.room_type_id,
    ))
    added = []
    for d_str in body.dates:
        try:
            d = date.fromisoformat(d_str)
        except ValueError:
            continue
        db.add(BlockedDate(
            property_id=prop.id, room_type_id=body.room_type_id,
            date=d, reason="slt_internal", source="slt_sync",
        ))
        added.append(d_str)
    db.commit()
    return {"synced": len(added), "dates": added}


class ExperienceIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(..., min_length=1, max_length=40)
    description: str = Field(..., min_length=1, max_length=2000)
    duration: str = Field(..., min_length=1, max_length=40)
    price: float | None = Field(None, ge=0)
    tags: list[str] = Field(default_factory=list)
    family_friendly: bool = True


def _experience_out(e: Experience) -> dict:
    return {
        "id": e.id, "name": e.name, "category": e.category,
        "description": e.description, "duration": e.duration,
        "price": e.price, "tags": e.tags or [],
        "family_friendly": e.family_friendly,
    }


@app.get("/api/admin/{slug}/experiences", dependencies=[admin])
def admin_experiences(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    exps = db.scalars(
        select(Experience).where(Experience.property_id == prop.id)
        .order_by(Experience.category, Experience.name)
    ).all()
    return [_experience_out(e) for e in exps]


@app.post("/api/admin/{slug}/experiences", dependencies=[admin])
def admin_create_experience(body: ExperienceIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    e = Experience(
        property_id=prop.id,
        name=body.name.strip(),
        category=body.category.strip().lower(),
        description=body.description.strip(),
        duration=body.duration.strip(),
        price=body.price,
        tags=[t.strip().lower() for t in body.tags if t.strip()],
        family_friendly=body.family_friendly,
    )
    db.add(e)
    db.commit()
    db.refresh(e)
    return _experience_out(e)


@app.patch("/api/admin/{slug}/experiences/{exp_id}", dependencies=[admin])
def admin_update_experience(exp_id: int, body: ExperienceIn,
                             prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    e = db.scalar(select(Experience).where(Experience.id == exp_id, Experience.property_id == prop.id))
    if not e:
        raise HTTPException(404, "Experience not found")
    e.name = body.name.strip()
    e.category = body.category.strip().lower()
    e.description = body.description.strip()
    e.duration = body.duration.strip()
    e.price = body.price
    e.tags = [t.strip().lower() for t in body.tags if t.strip()]
    e.family_friendly = body.family_friendly
    db.commit()
    return _experience_out(e)


@app.delete("/api/admin/{slug}/experiences/{exp_id}", dependencies=[admin])
def admin_delete_experience(exp_id: int, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    e = db.scalar(select(Experience).where(Experience.id == exp_id, Experience.property_id == prop.id))
    if not e:
        raise HTTPException(404, "Experience not found")
    db.delete(e)
    db.commit()
    return {"ok": True}


# ── Pre-arrival emails ────────────────────────────────────────────────────────

@app.get("/api/admin/{slug}/pre-arrival/pending", dependencies=[admin])
def admin_pre_arrival_pending(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    today = svc.today_at(prop)
    window_end = today + timedelta(days=2)
    count = db.scalar(select(func.count()).select_from(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_in > today,
        Booking.check_in <= window_end,
        Booking.pre_arrival_email_sent.is_(False),
    )) or 0
    return {"pending": count}


@app.get("/api/admin/{slug}/notifications", dependencies=[admin])
def admin_notifications(
    since: datetime | None = Query(None),
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    cutoff = since or (datetime.now(timezone.utc) - timedelta(hours=48))
    rows = db.scalars(
        select(Booking)
        .where(Booking.property_id == prop.id, Booking.created_at >= cutoff)
        .order_by(Booking.created_at.desc())
        .limit(20)
    ).all()
    return [{
        "reference":  b.reference,
        "guest_name": b.guest_name,
        "status":     b.status,
        "amount":     float(b.total_amount),
        "currency":   b.currency,
        "created_at": b.created_at.isoformat(),
        "check_in":   b.check_in.isoformat(),
        "room":       b.room_type.name if b.room_type else "",
    } for b in rows]


@app.post("/api/admin/{slug}/pre-arrival/send", dependencies=[admin])
def admin_send_pre_arrival(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    today = svc.today_at(prop)
    window_end = today + timedelta(days=2)
    rows = db.scalars(select(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_in > today,
        Booking.check_in <= window_end,
        Booking.pre_arrival_email_sent.is_(False),
    )).all()
    pd = _prop_email_data(prop)
    for b in rows:
        em.pre_arrival(_booking_email_data(b), pd)
        b.pre_arrival_email_sent = True
    db.commit()
    return {"sent": len(rows)}


# ── Analytics ────────────────────────────────────────────────────────────────

@app.get("/api/admin/{slug}/analytics", dependencies=[admin])
def admin_analytics(
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
    from_dt: date | None = Query(None, alias="from"),
    to_dt:   date | None = Query(None, alias="to"),
):
    today       = svc.today_at(prop)
    total_units = sum(r.total_units for r in prop.room_types)
    pid         = prop.id

    _SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
    _FULL  = ["January","February","March","April","May","June","July","August","September","October","November","December"]

    # Optional date filter appended to every confirmed-booking query
    df, dp = "", {"pid": pid}
    if from_dt:
        df += " AND check_in >= :from_dt"
        dp["from_dt"] = from_dt
    if to_dt:
        df += " AND check_in <= :to_dt"
        dp["to_dt"] = to_dt

    # ── Summary KPIs ──────────────────────────────────────────────────────────
    kpi = db.execute(text(f"""
        SELECT
            COUNT(*)                                                        AS total_bks,
            COALESCE(SUM(total_amount), 0)                                  AS total_rev,
            COALESCE(AVG(total_amount), 0)                                  AS avg_value,
            COALESCE(AVG((check_out - check_in)::int), 0)                   AS avg_nights,
            COALESCE(AVG(GREATEST((check_in - created_at::date)::int, 0)),0) AS avg_lead
        FROM bookings
        WHERE property_id = :pid AND status = 'confirmed' {df}
    """), dp).mappings().one()

    all_count = db.execute(text(f"""
        SELECT COUNT(*) AS n FROM bookings WHERE property_id = :pid {df}
    """), dp).mappings().one()["n"] or 0
    cancelled = db.execute(text(f"""
        SELECT COUNT(*) AS n FROM bookings
        WHERE property_id = :pid AND status = 'cancelled' {df}
    """), dp).mappings().one()["n"] or 0

    total_bks   = kpi["total_bks"] or 0
    total_rev   = float(kpi["total_rev"])
    avg_value   = round(float(kpi["avg_value"]), 2)
    avg_nights  = round(float(kpi["avg_nights"]), 1)
    avg_lead    = round(float(kpi["avg_lead"]))
    cancel_rate = round(cancelled / all_count * 100, 1) if all_count else 0

    # ── Revenue trend (12 months default; custom range max 24 months) ─────────
    if from_dt or to_dt:
        rev_start = date((from_dt or today).year, (from_dt or today).month, 1)
        rev_end   = to_dt or today
    else:
        _m12, _y12 = today.month - 11, today.year
        while _m12 <= 0:
            _m12 += 12; _y12 -= 1
        rev_start = date(_y12, _m12, 1)
        rev_end   = today

    rev_rows = {
        row["ym"]: row for row in db.execute(text("""
            SELECT
                TO_CHAR(DATE_TRUNC('month', check_in), 'YYYY-MM') AS ym,
                COALESCE(SUM(total_amount), 0)                     AS revenue,
                COUNT(*)                                           AS bookings
            FROM bookings
            WHERE property_id = :pid
              AND status = 'confirmed'
              AND check_in >= :start
              AND check_in <= :end
            GROUP BY DATE_TRUNC('month', check_in)
        """), {"pid": pid, "start": rev_start, "end": rev_end}).mappings().all()
    }
    revenue_12m = []
    tm, ty, _n = rev_start.month, rev_start.year, 0
    while (ty < rev_end.year or (ty == rev_end.year and tm <= rev_end.month)) and _n < 24:
        ym  = f"{ty}-{tm:02d}"
        row = rev_rows.get(ym, {})
        revenue_12m.append({
            "month":      _SHORT[tm - 1],
            "month_full": f"{_FULL[tm - 1]} {ty}",
            "is_current": ty == today.year and tm == today.month,
            "revenue":    float(row.get("revenue", 0)),
            "bookings":   int(row.get("bookings", 0)),
        })
        tm += 1
        if tm > 12:
            tm = 1; ty += 1
        _n += 1

    # ── Occupancy (6 months default; custom range max 12 months) ─────────────
    if from_dt or to_dt:
        occ_start = date((from_dt or today).year, (from_dt or today).month, 1)
        occ_end   = to_dt or today
    else:
        occ_start = date(today.year, today.month, 1)
        for _ in range(5):
            m = occ_start.month - 1 or 12
            y = occ_start.year - (1 if occ_start.month == 1 else 0)
            occ_start = date(y, m, 1)
        occ_end = today

    occ_bookings = db.execute(text("""
        SELECT check_in, check_out, units
        FROM bookings
        WHERE property_id = :pid
          AND status = 'confirmed'
          AND check_out  > :start
          AND check_in   < :end
    """), {"pid": pid, "start": occ_start,
           "end": date(occ_end.year, occ_end.month, 1) + timedelta(days=32)}).mappings().all()

    occupancy_6m = []
    tm, ty, _n = occ_start.month, occ_start.year, 0
    while (ty < occ_end.year or (ty == occ_end.year and tm <= occ_end.month)) and _n < 12:
        _, tndays = cal.monthrange(ty, tm)
        mfirst    = date(ty, tm, 1)
        mnext     = mfirst + timedelta(days=tndays)
        available = total_units * tndays
        occupied  = sum(
            (min(b["check_out"], mnext) - max(b["check_in"], mfirst)).days * b["units"]
            for b in occ_bookings
            if b["check_in"] < mnext and b["check_out"] > mfirst
        )
        occupancy_6m.append({
            "month":         _SHORT[tm - 1],
            "month_full":    f"{_FULL[tm - 1]} {ty}",
            "is_current":    ty == today.year and tm == today.month,
            "occupancy_pct": round(occupied / available * 100, 1) if available else 0,
            "room_nights":   occupied,
            "available":     available,
        })
        tm += 1
        if tm > 12:
            tm = 1; ty += 1
        _n += 1

    # ── Bookings by source ────────────────────────────────────────────────────
    SOURCE_LABELS = {"chat": "AI Concierge", "system": "SLT SYSTEM", "direct": "Direct", "walk-in": "Walk-in", "phone": "Phone", "ota": "OTA"}
    src_rows = db.execute(text(f"""
        SELECT COALESCE(source, 'chat') AS source,
               COUNT(*)                AS count,
               SUM(total_amount)       AS revenue
        FROM bookings
        WHERE property_id = :pid AND status = 'confirmed' {df}
        GROUP BY COALESCE(source, 'chat')
        ORDER BY count DESC
    """), dp).mappings().all()
    total_src = sum(r["count"] for r in src_rows) or 1
    by_source = [{
        "source":  r["source"],
        "label":   SOURCE_LABELS.get(r["source"], r["source"].title()),
        "count":   int(r["count"]),
        "revenue": float(r["revenue"]),
        "pct":     round(int(r["count"]) / total_src * 100),
    } for r in src_rows]

    # ── Room type performance ─────────────────────────────────────────────────
    room_rows = db.execute(text(f"""
        SELECT rt.id, rt.code, rt.name,
               COUNT(b.id)                              AS bookings,
               COALESCE(SUM(b.total_amount), 0)         AS revenue,
               COALESCE(SUM((b.check_out - b.check_in) * b.units), 0) AS nights
        FROM bookings b
        JOIN room_types rt ON rt.id = b.room_type_id
        WHERE b.property_id = :pid AND b.status = 'confirmed' {df.replace('check_in', 'b.check_in')}
        GROUP BY rt.id, rt.code, rt.name
        ORDER BY revenue DESC
    """), dp).mappings().all()
    by_room = [{
        "code":     r["code"], "name": r["name"],
        "bookings": int(r["bookings"]),
        "revenue":  float(r["revenue"]),
        "nights":   int(r["nights"]),
        "avg_rate": round(float(r["revenue"]) / int(r["bookings"]), 2) if r["bookings"] else 0,
    } for r in room_rows]

    # ── Lead time distribution ────────────────────────────────────────────────
    lt_rows = db.execute(text(f"""
        SELECT
            CASE
                WHEN GREATEST((check_in - created_at::date)::int, 0) = 0  THEN 0
                WHEN GREATEST((check_in - created_at::date)::int, 0) <= 7  THEN 1
                WHEN GREATEST((check_in - created_at::date)::int, 0) <= 28 THEN 2
                WHEN GREATEST((check_in - created_at::date)::int, 0) <= 90 THEN 3
                ELSE 4
            END AS bucket,
            COUNT(*) AS count
        FROM bookings
        WHERE property_id = :pid AND status = 'confirmed' {df}
        GROUP BY bucket
        ORDER BY bucket
    """), dp).mappings().all()
    lt_map  = {int(r["bucket"]): int(r["count"]) for r in lt_rows}
    labels  = ["Same day", "1–7 days", "1–4 weeks", "1–3 months", "3+ months"]
    total_lead = sum(lt_map.values()) or 1
    buckets = [{"label": lbl, "count": lt_map.get(i, 0),
                "pct": round(lt_map.get(i, 0) / total_lead * 100)}
               for i, lbl in enumerate(labels)]

    return {
        "currency": prop.currency,
        "summary": {
            "total_bookings":    total_bks,
            "cancellation_rate": cancel_rate,
            "total_revenue":     total_rev,
            "avg_booking_value": avg_value,
            "avg_nights":        avg_nights,
            "avg_lead_days":     avg_lead,
        },
        "revenue_12m":  revenue_12m,
        "occupancy_6m": occupancy_6m,
        "by_source":    by_source,
        "by_room":      by_room,
        "lead_time":    buckets,
        "date_range":   {
            "from": from_dt.isoformat() if from_dt else None,
            "to":   to_dt.isoformat()   if to_dt   else None,
        },
    }


# ── Service requests ──────────────────────────────────────────────────────────

def _sr_out(sr: ServiceRequest) -> dict:
    return {
        "reference": sr.reference, "category": sr.category, "details": sr.details,
        "status": sr.status, "guest_name": sr.guest_name, "session_id": sr.session_id,
        "assigned_to": sr.assigned_to or "", "staff_notes": sr.staff_notes or "",
        "created_at": sr.created_at.isoformat(), "updated_at": sr.updated_at.isoformat(),
    }


@app.get("/api/admin/{slug}/service-requests", dependencies=[admin])
def admin_service_requests(status: str | None = None, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    q = select(ServiceRequest).where(ServiceRequest.property_id == prop.id)
    if status:
        q = q.where(ServiceRequest.status == status)
    rows = db.scalars(q.order_by(ServiceRequest.created_at.desc()).limit(200)).all()
    return [_sr_out(sr) for sr in rows]


class ServiceRequestUpdateIn(BaseModel):
    status: str | None = None
    assigned_to: str | None = None
    staff_notes: str | None = None


@app.patch("/api/admin/{slug}/service-requests/{reference}", dependencies=[admin])
def admin_set_service_request(reference: str, body: ServiceRequestUpdateIn,
                               prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    sr = db.scalar(select(ServiceRequest).where(
        ServiceRequest.property_id == prop.id, ServiceRequest.reference == reference))
    if not sr:
        raise HTTPException(404, "Service request not found")
    if body.status is not None:
        if body.status not in ("open", "in_progress", "done"):
            raise HTTPException(400, "Invalid status")
        sr.status = body.status
    if body.assigned_to is not None:
        sr.assigned_to = body.assigned_to.strip() or None
    if body.staff_notes is not None:
        sr.staff_notes = body.staff_notes.strip() or None
    db.commit()
    return _sr_out(sr)


# ── Booking calendar ──────────────────────────────────────────────────────────

@app.get("/api/admin/{slug}/calendar", dependencies=[admin])
def admin_calendar(year: int | None = None, month: int | None = None,
                   prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    today = svc.today_at(prop)
    y = year or today.year
    m = month or today.month
    _, ndays = cal.monthrange(y, m)
    first = date(y, m, 1)
    last = date(y, m, ndays)
    room_types = sorted(prop.room_types, key=lambda r: r.base_rate)
    total_units = sum(r.total_units for r in room_types)

    bookings = db.scalars(select(Booking).where(
        Booking.property_id == prop.id,
        Booking.status != "cancelled",
        Booking.check_in <= last,
        Booking.check_out > first,
    )).all()

    def _bk(b):
        return {"reference": b.reference, "guest_name": b.guest_name,
                "room": b.room_type.name, "room_code": b.room_type.code,
                "nights": (b.check_out - b.check_in).days, "status": b.status}

    days = []
    for i in range(ndays):
        d = date(y, m, i + 1)
        rt_occ = []
        for rt in room_types:
            occ = sum(b.units for b in bookings if b.room_type_id == rt.id and b.check_in <= d < b.check_out)
            rt_occ.append({"code": rt.code, "occupied": occ, "total": rt.total_units,
                           "pct": round(occ / rt.total_units * 100) if rt.total_units else 0})
        occupied = sum(x["occupied"] for x in rt_occ)
        days.append({
            "date": d.isoformat(),
            "occupied": occupied,
            "room_types": rt_occ,
            "arrivals":   [_bk(b) for b in bookings if b.check_in == d],
            "departures": [_bk(b) for b in bookings if b.check_out == d],
            "inhouse":    [_bk(b) for b in bookings if b.check_in < d < b.check_out],
            "occupancy_pct": round(occupied / total_units * 100) if total_units else 0,
        })

    rt_index = [{"code": rt.code, "name": rt.name, "total": rt.total_units} for rt in room_types]
    return {"year": y, "month": m, "total_units": total_units, "room_type_index": rt_index, "days": days}


# ── Review email scheduler ────────────────────────────────────────────────────

def _pending_reviews_count(db, prop: Property) -> int:
    today = svc.today_at(prop)
    cutoff = today - timedelta(days=30)
    return db.scalar(select(func.count()).select_from(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_out < today,
        Booking.check_out >= cutoff,
        Booking.review_email_sent.is_(False),
    )) or 0


@app.get("/api/admin/{slug}/reviews/pending", dependencies=[admin])
def admin_reviews_pending(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    return {"pending": _pending_reviews_count(db, prop)}


@app.post("/api/admin/{slug}/reviews/send", dependencies=[admin])
def admin_send_reviews(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    today = svc.today_at(prop)
    cutoff = today - timedelta(days=30)
    rows = db.scalars(select(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_out < today,
        Booking.check_out >= cutoff,
        Booking.review_email_sent.is_(False),
    )).all()
    pd = _prop_email_data(prop)
    for b in rows:
        em.review_request(_booking_email_data(b), pd)
        b.review_email_sent = True
    db.commit()
    return {"sent": len(rows)}


# ── Notifications dashboard ───────────────────────────────────────────────────

@app.get("/api/admin/{slug}/notifications", dependencies=[admin])
def admin_notifications(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    today      = svc.today_at(prop)
    window_end = today + timedelta(days=2)
    cutoff_30  = today - timedelta(days=30)

    pre_rows = db.scalars(select(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_in > today,
        Booking.check_in <= window_end,
        Booking.pre_arrival_email_sent.is_(False),
    ).order_by(Booking.check_in)).all()

    rev_rows = db.scalars(select(Booking).where(
        Booking.property_id == prop.id,
        Booking.status == "confirmed",
        Booking.check_out < today,
        Booking.check_out >= cutoff_30,
        Booking.review_email_sent.is_(False),
    ).order_by(Booking.check_out.desc())).all()

    pre_sent = db.scalar(select(func.count()).select_from(Booking).where(
        Booking.property_id == prop.id,
        Booking.pre_arrival_email_sent.is_(True),
        Booking.check_in >= cutoff_30,
    )) or 0
    rev_sent = db.scalar(select(func.count()).select_from(Booking).where(
        Booking.property_id == prop.id,
        Booking.review_email_sent.is_(True),
        Booking.check_out >= cutoff_30,
    )) or 0

    def _mini(b):
        return {
            "reference": b.reference, "guest_name": b.guest_name, "email": b.email,
            "check_in": b.check_in.isoformat(), "check_out": b.check_out.isoformat(),
        }

    smtp_ok = bool(settings.smtp_host and settings.smtp_user and settings.smtp_pass and settings.email_enabled)
    return {
        "smtp_configured": smtp_ok,
        "pre_arrival_pending": [_mini(b) for b in pre_rows],
        "reviews_pending":     [_mini(b) for b in rev_rows],
        "stats": {"pre_arrival_sent_30d": pre_sent, "reviews_sent_30d": rev_sent},
    }


@app.post("/api/admin/{slug}/notifications/test", dependencies=[admin])
def admin_test_email(prop: Property = Depends(get_property)):
    if not settings.smtp_host or not settings.smtp_user or not settings.smtp_pass:
        raise HTTPException(400, "SMTP not configured — add SMTP_HOST, SMTP_USER and SMTP_PASS to .env")
    target = settings.staff_email or settings.smtp_user
    pd = _prop_email_data(prop)
    try:
        em._send(
            target,
            f"[Test] SMTP working — {prop.name}",
            em._template(pd,
                title="SMTP test successful ✓",
                subtitle=f"Email notifications are correctly configured for {prop.name}.",
                rows=[
                    ("From",      pd.get("contact_email") or settings.email_from or settings.smtp_user),
                    ("Host",      f"{settings.smtp_host}:{settings.smtp_port}"),
                    ("Recipient", target),
                ],
                note="This is a test email sent from the admin panel. No action required.",
            ),
            from_name=prop.name,
            from_addr=pd.get("contact_email"),
        )
        return {"sent_to": target}
    except Exception as exc:
        raise HTTPException(500, f"SMTP error: {exc}")


@app.post("/api/admin/{slug}/bookings/{reference}/resend", dependencies=[admin])
def admin_resend_confirmation(reference: str, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    bd = _booking_email_data(b)
    pd = _prop_email_data(prop)
    fn = em.booking_confirmed if b.status == "confirmed" else em.booking_received
    try:
        fn(bd, pd)
        return {"sent_to": b.email}
    except Exception as exc:
        raise HTTPException(500, f"Email error: {exc}")


class AdminCreateBookingBody(BaseModel):
    guest_name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3)
    phone: str = Field(..., min_length=6, max_length=40)
    check_in: date
    check_out: date
    room_type_code: str = Field(..., min_length=1)
    adults: int = Field(..., ge=1, le=20)
    children: int = Field(0, ge=0, le=20)
    meal_plan: str = Field("RO", max_length=8)
    special_requests: str = Field("", max_length=1000)


@app.post("/api/admin/{slug}/bookings", dependencies=[admin])
def admin_create_booking(
    body: AdminCreateBookingBody,
    background_tasks: BackgroundTasks,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Create a booking manually (phone / call booking)."""
    try:
        b = svc.create_booking(
            db, prop,
            room_type_code=body.room_type_code,
            check_in=body.check_in,
            check_out=body.check_out,
            adults=body.adults,
            children=body.children,
            units=1,
            meal_plan=body.meal_plan,
            guest_name=body.guest_name,
            email=body.email,
            phone=body.phone,
            special_requests=body.special_requests,
            source="phone",
        )
    except svc.BookingError as e:
        raise HTTPException(400, str(e))

    bd = _booking_email_data(b)
    pd = _prop_email_data(prop)
    background_tasks.add_task(em.booking_received, bd, pd)
    background_tasks.add_task(em.staff_new_booking, bd, pd)

    return {
        **svc.booking_summary(b),
        "email": b.email, "phone": b.phone, "source": b.source,
        "created_at": b.created_at.isoformat(),
        "payment_receipt_name": None, "payment_receipt_at": None,
    }


@app.post("/api/admin/{slug}/bookings/{reference}/receipt", dependencies=[admin])
async def admin_upload_receipt(
    reference: str,
    file: UploadFile = File(...),
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Upload a payment receipt (image or PDF) for a call booking."""
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")

    allowed_types = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}
    ct = (file.content_type or "").lower().split(";")[0].strip()
    fname = file.filename or ""
    ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
    if ct not in allowed_types and ext not in ("jpg", "jpeg", "png", "webp", "gif", "pdf"):
        raise HTTPException(400, "Only images (JPEG, PNG, WebP) and PDF files are accepted")

    if file.size is not None and file.size > _RECEIPT_UPLOAD_MAX:
        raise HTTPException(413, "File too large — maximum 10 MB")
    data = await file.read(_RECEIPT_UPLOAD_MAX + 1)
    if len(data) > _RECEIPT_UPLOAD_MAX:
        raise HTTPException(413, "File too large — maximum 10 MB")

    dest_dir = _RECEIPT_UPLOAD_DIR / prop.slug
    dest_dir.mkdir(parents=True, exist_ok=True)
    safe_ext = ext if ext in ("jpg", "jpeg", "png", "webp", "gif", "pdf") else "bin"
    dest_name = f"{reference}.{safe_ext}"
    (dest_dir / dest_name).write_bytes(data)

    b.payment_receipt_path = str(dest_dir / dest_name)
    b.payment_receipt_name = fname or dest_name
    b.payment_receipt_at = datetime.now(timezone.utc)
    db.commit()

    return {"ok": True, "filename": b.payment_receipt_name}


@app.get("/api/admin/{slug}/bookings/{reference}/receipt", dependencies=[admin])
def admin_get_receipt(
    reference: str,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Download / view the uploaded payment receipt."""
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b or not b.payment_receipt_path:
        raise HTTPException(404, "No receipt uploaded for this booking")
    p = Path(b.payment_receipt_path)
    if not p.exists():
        raise HTTPException(404, "Receipt file not found on disk")
    ext = p.suffix.lower()
    mime = "application/pdf" if ext == ".pdf" else f"image/{ext.lstrip('.') or 'jpeg'}"
    return Response(p.read_bytes(), media_type=mime,
                    headers={"Content-Disposition": f'inline; filename="{b.payment_receipt_name}"'})


@app.post("/api/admin/{slug}/bookings/{reference}/send-payment-whatsapp", dependencies=[admin])
def admin_send_payment_whatsapp(
    reference: str,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Send bank-transfer payment details to the guest via WhatsApp."""
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    # For WA bookings use the ADA customer number stored in session_id; fall back to b.phone
    sid = b.session_id or ""
    wa_to = sid[3:] if sid.startswith("wa:") else b.phone
    if not wa_to:
        raise HTTPException(400, "No phone number on this booking")

    contact = prop.contact or {}
    bt = contact.get("bank_transfer", {})
    lines = [
        f"*{prop.name} — Booking Payment Request*",
        "",
        f"Dear {b.guest_name},",
        "",
        "Thank you for your reservation. Please find your booking details below:",
        "",
        f"📋 *Reference:* {b.reference}",
        f"📅 *Check-in:* {b.check_in.strftime('%d %b %Y')}",
        f"📅 *Check-out:* {b.check_out.strftime('%d %b %Y')}",
        f"🏠 *Room:* {b.room_type.name}",
        f"👥 *Guests:* {b.adults} adult(s)" + (f", {b.children} child(ren)" if b.children else ""),
        f"💰 *Total:* {b.currency} {b.total_amount:,.0f}",
        "",
    ]
    if bt.get("account_number"):
        lines += [
            "Please transfer the full amount to:",
            "",
            f"🏦 *Bank:* {bt.get('bank', '')}",
            f"🔖 *Branch:* {bt.get('branch', '')}",
            f"👤 *Account Name:* {bt.get('account_name', '')}",
            f"🔢 *Account No:* {bt.get('account_number', '')}",
        ]
        if bt.get("swift"):
            lines.append(f"🌐 *SWIFT:* {bt.get('swift')}")
        lines += [
            "",
            "After payment, please send us a photo or screenshot of your receipt via WhatsApp.",
            "Your booking will be confirmed once payment is verified.",
        ]
    else:
        lines += ["Please contact us to arrange payment."]

    if contact.get("phone"):
        lines += ["", f"📞 {contact['phone']}"]

    sent = _wa_send_proactive(wa_to, "\n".join(lines))
    return {"sent": sent, "reason": "ok" if sent else "not_configured", "to": wa_to}


@app.post("/api/admin/{slug}/bookings/{reference}/mark-paid", dependencies=[admin])
def admin_mark_paid(
    reference: str,
    background_tasks: BackgroundTasks,
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    """Mark payment received, confirm booking, and notify guest."""
    b = db.scalar(select(Booking).where(Booking.property_id == prop.id, Booking.reference == reference))
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.status == "cancelled":
        raise HTTPException(400, "Cannot confirm a cancelled booking")

    b.status = "confirmed"
    b.payment_status = "paid"
    db.commit()

    bd = _booking_email_data(b)
    pd = _prop_email_data(prop)
    background_tasks.add_task(em.booking_confirmed, bd, pd)

    if b.source == "whatsapp":
        sid = b.session_id or ""
        wa_number = _wa_normalize_number(sid[3:] if sid.startswith("wa:") else b.phone)
        if wa_number:
            room_name = b.room_type.name if b.room_type else "your room"
            _wa_send(wa_number, {"type": "text", "text": (
                f"✅ *Booking Confirmed!*\n\n"
                f"Dear {b.guest_name}, your payment has been verified and your booking at *{prop.name}* is confirmed.\n\n"
                f"📋 *Reference:* {b.reference}\n"
                f"🏠 *Room:* {room_name}\n"
                f"📅 *Check-in:* {b.check_in.strftime('%d %b %Y')} from {prop.check_in_time}\n"
                f"📅 *Check-out:* {b.check_out.strftime('%d %b %Y')} by {prop.check_out_time}\n"
                f"💰 *Total:* {b.currency} {b.total_amount:,.0f}\n\n"
                f"We look forward to welcoming you! 🌟"
            )})

    return {
        **svc.booking_summary(b),
        "email": b.email, "phone": b.phone, "source": b.source,
        "payment_receipt_name": b.payment_receipt_name,
        "payment_receipt_at": b.payment_receipt_at.isoformat() if b.payment_receipt_at else None,
    }


@app.post("/api/admin/{slug}/set-credentials", dependencies=[admin])
def admin_set_credentials(slug: str, body: SetCredentialsBody, db: Session = Depends(get_db)):
    prop = db.scalar(select(Property).where(Property.slug == slug))
    if not prop:
        raise HTTPException(404, "Property not found")
    prop.admin_email = body.email.lower().strip()
    prop.admin_password_hash = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
    db.commit()
    return {"ok": True, "slug": slug, "email": prop.admin_email}


# ── Property settings (customise) ─────────────────────────────────────────────

class SettingsBody(BaseModel):
    tone: str = Field(..., min_length=1, max_length=200)
    greeting: str = Field(default="", max_length=500)
    suggestions: list[str] = Field(default_factory=list)
    accent: str = Field(default="#2f5d3a", pattern="^#[0-9a-fA-F]{6}$")
    widget_label: str = Field(default="Chat with us", max_length=50)
    widget_position: str = Field(default="right", pattern="^(left|right)$")
    image_url: str = Field(default="", max_length=500)


def _settings_out(prop: Property) -> dict:
    contact = prop.contact or {}
    return {
        "tone": prop.tone,
        "greeting": prop.greeting or "",
        "suggestions": prop.suggestions or _default_suggestions(prop),
        "accent": contact.get("accent", "#2f5d3a"),
        "widget_label": contact.get("widget_label", "Chat with us"),
        "widget_position": contact.get("widget_position", "right"),
        "image_url": prop.image_url or "",
    }


@app.get("/api/admin/{slug}/settings", dependencies=[admin])
def admin_get_settings(prop: Property = Depends(get_property)):
    return _settings_out(prop)


@app.patch("/api/admin/{slug}/settings", dependencies=[admin])
def admin_update_settings(body: SettingsBody, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    prop.tone = body.tone.strip()
    prop.greeting = body.greeting.strip() or None
    prop.suggestions = [s.strip() for s in body.suggestions if s.strip()] or None
    prop.image_url = body.image_url.strip() or None
    contact = prop.contact or {}
    contact["accent"] = body.accent
    contact["widget_label"] = body.widget_label.strip()
    contact["widget_position"] = body.widget_position
    prop.contact = contact
    db.commit()
    return _settings_out(prop)


# ── Property operational settings ─────────────────────────────────────────────

def _validate_iana_tz(v: str) -> str:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    try:
        ZoneInfo(v)
    except (ZoneInfoNotFoundError, KeyError):
        raise ValueError(f"'{v}' is not a valid IANA timezone")
    return v


class PropertySettingsBody(BaseModel):
    check_in_time: str = Field("14:00", pattern=r"^\d{2}:\d{2}$")
    check_out_time: str = Field("11:00", pattern=r"^\d{2}:\d{2}$")
    timezone: str = Field("Asia/Colombo", min_length=1, max_length=64)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, v: str) -> str:
        return _validate_iana_tz(v)
    weekend_uplift_pct: float = Field(0, ge=0, le=100)
    weekend_days: list[int] = Field(default_factory=lambda: [4, 5])
    meal_plans: dict = Field(default_factory=lambda: {"RO": 0})
    free_cancellation_days: int = Field(7, ge=0, le=365)
    max_stay_nights: int = Field(30, ge=1, le=365)
    max_advance_days: int | None = Field(None, ge=1, le=365)


def _property_settings_out(prop: Property) -> dict:
    return {
        "check_in_time": prop.check_in_time,
        "check_out_time": prop.check_out_time,
        "timezone": prop.timezone,
        "weekend_uplift_pct": prop.weekend_uplift_pct,
        "weekend_days": prop.weekend_days or [4, 5],
        "meal_plans": prop.meal_plans or {"RO": 0},
        "free_cancellation_days": prop.free_cancellation_days,
        "max_stay_nights": prop.max_stay_nights,
        "max_advance_days": prop.max_advance_days,
    }


@app.get("/api/admin/{slug}/property-settings", dependencies=[admin])
def admin_get_property_settings(prop: Property = Depends(get_property)):
    return _property_settings_out(prop)


@app.patch("/api/admin/{slug}/property-settings", dependencies=[admin])
def admin_update_property_settings(body: PropertySettingsBody,
                                    prop: Property = Depends(get_property),
                                    db: Session = Depends(get_db)):
    invalid_days = [d for d in body.weekend_days if d not in range(7)]
    if invalid_days:
        raise HTTPException(422, "weekend_days values must be 0–6 (Mon=0 … Sun=6)")
    invalid_plans = [k for k in body.meal_plans if not k.strip()]
    if invalid_plans:
        raise HTTPException(422, "Meal plan codes cannot be empty")
    if len(body.meal_plans) > 10:
        raise HTTPException(422, "Maximum 10 meal plans allowed")
    for v in body.meal_plans.values():
        if not isinstance(v, (int, float)) or v < 0:
            raise HTTPException(422, "Meal plan prices must be >= 0")

    prop.check_in_time = body.check_in_time
    prop.check_out_time = body.check_out_time
    prop.timezone = body.timezone.strip()
    prop.weekend_uplift_pct = body.weekend_uplift_pct
    prop.weekend_days = sorted(set(body.weekend_days))
    prop.meal_plans = {k.strip().upper(): float(v) for k, v in body.meal_plans.items() if k.strip()}
    prop.free_cancellation_days = body.free_cancellation_days
    prop.max_stay_nights = body.max_stay_nights
    prop.max_advance_days = body.max_advance_days
    db.commit()
    return _property_settings_out(prop)


# ── Bank transfer settings ────────────────────────────────────────────────────

class BankTransferBody(BaseModel):
    bank: str = Field(default="", max_length=100)
    branch: str = Field(default="", max_length=100)
    account_name: str = Field(default="", max_length=100)
    account_number: str = Field(default="", max_length=50)
    swift: str = Field(default="", max_length=20)


def _bank_transfer_out(prop: Property) -> dict:
    bt = (prop.contact or {}).get("bank_transfer", {})
    return {
        "bank":           bt.get("bank", ""),
        "branch":         bt.get("branch", ""),
        "account_name":   bt.get("account_name", ""),
        "account_number": bt.get("account_number", ""),
        "swift":          bt.get("swift", ""),
    }


@app.get("/api/admin/{slug}/bank-transfer", dependencies=[admin])
def admin_get_bank_transfer(prop: Property = Depends(get_property)):
    return _bank_transfer_out(prop)


@app.patch("/api/admin/{slug}/bank-transfer", dependencies=[admin])
def admin_update_bank_transfer(body: BankTransferBody,
                                prop: Property = Depends(get_property),
                                db: Session = Depends(get_db)):
    contact = dict(prop.contact or {})
    contact["bank_transfer"] = {
        "bank":           body.bank.strip(),
        "branch":         body.branch.strip(),
        "account_name":   body.account_name.strip(),
        "account_number": body.account_number.strip(),
        "swift":          body.swift.strip(),
    }
    prop.contact = contact
    db.commit()
    return _bank_transfer_out(prop)


# ── Knowledge base CRUD ───────────────────────────────────────────────────────

class KBChunkIn(BaseModel):
    source: str = Field(..., min_length=1, max_length=120)
    content: str = Field(..., min_length=1)


@app.get("/api/admin/{slug}/kb", dependencies=[admin])
def admin_kb_list(prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(KnowledgeChunk)
        .where(KnowledgeChunk.property_id == prop.id)
        .order_by(KnowledgeChunk.id)
    ).all()
    return [{"id": r.id, "source": r.source, "content": r.content} for r in rows]


@app.post("/api/admin/{slug}/kb", dependencies=[admin])
def admin_kb_create(body: KBChunkIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    vec = rag.embed_documents([body.content])[0]
    chunk = KnowledgeChunk(property_id=prop.id, source=body.source, content=body.content, embedding=vec)
    db.add(chunk)
    db.commit()
    db.refresh(chunk)
    return {"id": chunk.id, "source": chunk.source, "content": chunk.content}


@app.patch("/api/admin/{slug}/kb/{chunk_id}", dependencies=[admin])
def admin_kb_update(chunk_id: int, body: KBChunkIn, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    chunk = db.scalar(
        select(KnowledgeChunk).where(
            KnowledgeChunk.id == chunk_id,
            KnowledgeChunk.property_id == prop.id,
        )
    )
    if not chunk:
        raise HTTPException(404, "Chunk not found")
    chunk.source = body.source
    chunk.content = body.content
    chunk.embedding = rag.embed_documents([body.content])[0]
    db.commit()
    return {"id": chunk.id, "source": chunk.source, "content": chunk.content}


@app.delete("/api/admin/{slug}/kb/{chunk_id}", dependencies=[admin])
def admin_kb_delete(chunk_id: int, prop: Property = Depends(get_property), db: Session = Depends(get_db)):
    chunk = db.scalar(
        select(KnowledgeChunk).where(
            KnowledgeChunk.id == chunk_id,
            KnowledgeChunk.property_id == prop.id,
        )
    )
    if not chunk:
        raise HTTPException(404, "Chunk not found")
    db.delete(chunk)
    db.commit()
    return {"ok": True}


def _extract_text(data: bytes, filename: str) -> str:
    """Extract plain text from a PDF or DOCX file."""
    fname = (filename or "").lower()
    if fname.endswith(".pdf"):
        import io
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data))
        pages = [page.extract_text() or "" for page in reader.pages]
        return "\n\n".join(p.strip() for p in pages if p.strip())
    if fname.endswith(".docx"):
        import io
        from docx import Document
        doc = Document(io.BytesIO(data))
        return "\n\n".join(p.text.strip() for p in doc.paragraphs if p.text.strip())
    raise HTTPException(400, "Unsupported file type — upload a PDF or DOCX file")


@app.post("/api/admin/{slug}/kb/upload", dependencies=[admin])
async def admin_kb_upload(
    file: UploadFile = File(...),
    source: str = Form(...),
    prop: Property = Depends(get_property),
    db: Session = Depends(get_db),
):
    if not file.filename:
        raise HTTPException(400, "No file provided")
    if file.size is not None and file.size > _KB_UPLOAD_MAX:
        raise HTTPException(413, "File too large — maximum 10 MB")
    data = await file.read(_KB_UPLOAD_MAX + 1)
    if len(data) > _KB_UPLOAD_MAX:
        raise HTTPException(413, "File too large — maximum 10 MB")
    text = _extract_text(data, file.filename)
    if not text.strip():
        raise HTTPException(422, "No readable text found in the file")
    chunks = rag.chunk_markdown(text)
    if not chunks:
        raise HTTPException(422, "Could not split file into chunks")
    vectors = rag.embed_documents(chunks)
    for content, vec in zip(chunks, vectors):
        db.add(KnowledgeChunk(property_id=prop.id, source=source.strip(), content=content, embedding=vec))
    db.commit()
    return {"ok": True, "chunks_added": len(chunks), "source": source.strip()}


# ── Voice: speech-to-text (Whisper) ──────────────────────────────────────────
@app.post("/api/properties/{slug}/voice/stt")
async def voice_stt(slug: str, audio: UploadFile = File(...)):
    if not settings.openai_api_key:
        raise HTTPException(503, "OPENAI_API_KEY not configured")
    if audio.size is not None and audio.size > _AUDIO_UPLOAD_MAX:
        raise HTTPException(413, "Audio file too large — maximum 25 MB")
    data = await audio.read(_AUDIO_UPLOAD_MAX + 1)
    if len(data) > _AUDIO_UPLOAD_MAX:
        raise HTTPException(413, "Audio file too large — maximum 25 MB")
    if len(data) < 500:
        raise HTTPException(400, "Audio too short")
    client = AsyncOpenAI(api_key=settings.openai_api_key)
    filename = audio.filename or "recording.webm"
    mime = audio.content_type or "audio/webm"
    transcript = await client.audio.transcriptions.create(
        model="gpt-4o-transcribe",
        file=(filename, data, mime),
    )
    return {"text": transcript.text}


# ── Voice: text-to-speech (OpenAI TTS) ───────────────────────────────────────
@app.post("/api/properties/{slug}/voice/tts")
async def voice_tts(slug: str, body: dict):
    if not settings.openai_api_key:
        raise HTTPException(503, "OPENAI_API_KEY not configured")
    text = (body.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "text is required")
    client = AsyncOpenAI(api_key=settings.openai_api_key)
    response = await client.audio.speech.create(
        model="tts-1",
        voice="nova",
        input=text[:1500],
    )
    audio_bytes = await response.aread()
    return Response(content=audio_bytes, media_type="audio/mpeg")


# ── Voice: OpenAI Realtime WebSocket proxy ───────────────────────────────────

_VOICE_TOOLS = [
    {
        "type": "function",
        "name": "check_availability",
        "description": "Check room availability for given dates and guest count. Call this as soon as the guest provides dates.",
        "parameters": {
            "type": "object",
            "properties": {
                "check_in":   {"type": "string",  "description": "Check-in date YYYY-MM-DD"},
                "check_out":  {"type": "string",  "description": "Check-out date YYYY-MM-DD"},
                "adults":     {"type": "integer", "description": "Number of adults"},
                "children":   {"type": "integer", "description": "Number of children"},
                "meal_plan":  {"type": "string",  "description": "Meal plan code, default RO"},
            },
            "required": ["check_in", "check_out", "adults"],
        },
    },
    {
        "type": "function",
        "name": "get_quote",
        "description": "Get a price quote for a specific room type after the guest selects one.",
        "parameters": {
            "type": "object",
            "properties": {
                "room_type_code": {"type": "string"},
                "check_in":       {"type": "string"},
                "check_out":      {"type": "string"},
                "adults":         {"type": "integer"},
                "children":       {"type": "integer"},
                "meal_plan":      {"type": "string"},
            },
            "required": ["room_type_code", "check_in", "check_out", "adults"],
        },
    },
    {
        "type": "function",
        "name": "create_reservation",
        "description": "Create a confirmed reservation after the guest approves the quote.",
        "parameters": {
            "type": "object",
            "properties": {
                "room_type_code": {"type": "string"},
                "check_in":       {"type": "string"},
                "check_out":      {"type": "string"},
                "adults":         {"type": "integer"},
                "children":       {"type": "integer"},
                "meal_plan":      {"type": "string"},
                "guest_name":     {"type": "string"},
                "guest_email":    {"type": "string"},
                "guest_phone":    {"type": "string"},
                "guest_confirmed":{"type": "boolean"},
            },
            "required": ["room_type_code", "check_in", "check_out", "adults", "guest_name", "guest_email", "guest_confirmed"],
        },
    },
    {
        "type": "function",
        "name": "request_guest_details",
        "description": "Show the guest a form to collect name, email, and phone. Call this after the guest selects a room.",
        "parameters": {"type": "object", "properties": {}, "required": []},
    },
    {
        "type": "function",
        "name": "prefill_guest_details",
        "description": "Pre-fill the guest details form with the name and phone you heard spoken. The email is already known and will be filled automatically — do NOT ask for it. Call this as soon as the guest provides their name or phone verbally.",
        "parameters": {
            "type": "object",
            "properties": {
                "name":  {"type": "string", "description": "Guest full name as heard"},
                "phone": {"type": "string", "description": "Guest phone number as heard"},
            },
            "required": ["name", "phone"],
        },
    },
    {
        "type": "function",
        "name": "show_date_picker",
        "description": "MANDATORY: Show a date picker calendar on screen. You MUST call this before asking the guest for any dates. Never ask for check-in or check-out dates without calling this first.",
        "parameters": {"type": "object", "properties": {}, "required": []},
    },
]


@app.get("/api/properties/{slug}/voice/busy-dates")
def voice_busy_dates(slug: str, from_date: str = None, to_date: str = None, db: Session = Depends(get_db)):
    """Return fully-booked dates for the voice agent date picker (all room types at 0 units)."""
    prop = db.scalar(select(Property).where(Property.slug == slug))
    if not prop:
        raise HTTPException(404)
    if not prop.room_types:
        return {"busy": []}
    today = svc.today_at(prop)
    ci = date.fromisoformat(from_date) if from_date else today
    co = date.fromisoformat(to_date) if to_date else today + timedelta(days=90)
    busy = []
    d = ci
    while d < co:
        if all(svc.units_available(db, rt, d, d + timedelta(days=1)) == 0 for rt in prop.room_types):
            busy.append(d.isoformat())
        d += timedelta(days=1)
    return {"busy": busy}


@app.websocket("/api/properties/{slug}/voice/realtime")
async def voice_realtime_ws(websocket: WebSocket, slug: str, db: Session = Depends(get_db)):
    """Proxy WebSocket between browser and OpenAI Realtime API.
    Intercepts function calls, executes them via ConciergeAgent, and forwards
    resulting events to the browser as agent.event messages."""
    import websockets as ws_lib
    from uuid import uuid4

    await websocket.accept()

    if not settings.openai_api_key:
        await websocket.send_text(json.dumps({"type": "error", "error": {
            "message": "OPENAI_API_KEY not configured."
        }}))
        await websocket.close()
        return

    prop = db.scalar(select(Property).where(Property.slug == slug))
    if not prop:
        await websocket.send_text(json.dumps({"type": "error", "error": {"message": "Property not found."}}))
        await websocket.close()
        return

    guest_email = websocket.query_params.get("email", "").strip()

    temp_conv = Conversation(id=str(uuid4()), property_id=prop.id)
    agent = ConciergeAgent(db, prop, temp_conv)
    _chat_name = prop.assistant_name
    prop.assistant_name = "AI Voice Agent"
    _dp = "name and phone number" if guest_email else "name, email and phone number"
    instructions = agent.system_prompt() + f"""

VOICE SESSION RULES — you are speaking aloud, not texting. These override the text-chat rules above:
1. Keep EVERY reply under 2 sentences. No bullet points, no lists, no markdown.
2. After showing availability say: "You can tap Select on a room, or just tell me which one you'd like."
3. CRITICAL: When the guest names a room verbally (e.g. "master bedroom", "room 2", "the first one"), you MUST immediately call get_quote with that room_type_code and the dates/adults/children from the availability results. NEVER skip get_quote — the form cannot appear without it.
4. After get_quote returns, a guest details form appears on screen automatically. Say only: "The form is on screen — fill it in, or just tell me your {_dp}."
5. When the guest provides their {_dp} verbally: IMMEDIATELY call prefill_guest_details with what you heard. Then say: "I've filled in the form — check it and edit anything I got wrong, then tap Continue." Do NOT ask "Is that correct?" and do NOT call create_reservation until the guest taps Continue on the form.
6. ONLY call prefill_guest_details when the guest has CLEARLY and INTENTIONALLY stated their personal details ({_dp}). Do NOT call it for background noise, unclear audio, unrelated speech, or partial words. If you are not certain the guest is giving you their details, say "Could you tell me your {_dp}?" and wait.
7. Never say "fill in your details below" — always say "the form is on screen".
8. PAYMENT REQUIRED: When create_reservation returns payment_required=true, you MUST say exactly: "Your booking is reserved. To confirm it, please complete the payment using the button on screen — your booking will be confirmed automatically once payment is done." Say nothing else about the booking until payment is complete.
9. FORM SUBMITTED: When you receive a message starting with [FORM_SUBMITTED], the guest has already filled the form themselves. Do NOT call prefill_guest_details. Do NOT say anything about editing or checking details. IMMEDIATELY and SILENTLY call create_reservation with the name, email and phone from that message. Your only spoken response after create_reservation succeeds is about the booking confirmation (or payment if required).
10. BOOKING INTENT — CRITICAL: The instant a guest says ANYTHING about making a NEW booking, reserving, staying, or checking availability — AND they are NOT asking about an existing reservation — your VERY FIRST action before saying a single word must be to call show_date_picker. Do not ask about room type first. Do not greet them again. Call show_date_picker FIRST, then say: "The calendar is on screen — pick your dates, or just tell me when you'd like to check in and out." After receiving dates (verbally or via [DATE_SELECTED]), confirm: "That's [N] nights, checking in [day] and checking out [day] — shall I check availability?" Wait for yes before calling check_availability. If no rooms available, call show_date_picker again and say: "No rooms for those dates — the calendar is back, please pick different dates." IMPORTANT: Do NOT call show_date_picker when the guest is asking about an existing booking (lookup, modify, cancel, questions about their reservation).
11. PAYMENT COMPLETED: When you receive a message starting with [PAYMENT_COMPLETED], immediately say: "Your payment is done and your booking is confirmed! You'll receive a confirmation email shortly. Is there anything else I can help you with?"
""" + (f'\n12. GUEST EMAIL: The guest\'s email is "{guest_email}". It is pre-filled automatically and CANNOT be changed. NEVER ask the guest for their email address. Only ask for their full name and phone number.' if guest_email else "")
    prop.assistant_name = _chat_name  # restore

    oai_url = "wss://api.openai.com/v1/realtime?model=gpt-realtime"
    oai_headers = [("Authorization", f"Bearer {settings.openai_api_key}")]

    try:
        async with ws_lib.connect(oai_url, additional_headers=oai_headers) as oai_ws:
            await oai_ws.send(json.dumps({
                "type": "session.update",
                "session": {
                    "type": "realtime",
                    "instructions": instructions,
                    "tools": _VOICE_TOOLS,
                    "tool_choice": "auto",
                },
            }))
            # Accumulates a single in-flight function call
            pending_call: dict | None = None

            async def _execute_tool(call: dict):
                name = call["name"]
                call_id = call["call_id"]
                try:
                    args = json.loads(call.get("arguments", "{}"))
                except Exception:
                    args = {}

                prev = len(agent.events)
                result: dict = {}
                try:
                    if name == "check_availability":
                        result = agent._check_availability(**args)
                        if not result.get("rooms"):
                            agent.events.append({"type": "date_picker"})
                    elif name == "get_quote":
                        result = agent._get_quote(**args)
                        # Always show the guest details form after a quote — don't rely on the AI
                        # calling request_guest_details separately (it often forgets in voice mode).
                        if "error" not in result:
                            agent.events.append({"type": "guest_details_form"})
                    elif name == "create_reservation":
                        # Always enforce the locked session email — never trust AI-extracted value
                        if guest_email:
                            args["guest_email"] = guest_email
                        result = agent._create_reservation(**{**args, "guest_confirmed": args.get("guest_confirmed", True)})
                        if result.get("reference"):
                            try:
                                b = db.scalar(select(Booking).where(
                                    Booking.property_id == prop.id,
                                    Booking.reference == result["reference"],
                                ))
                                if b:
                                    if settings.payhere_merchant_id:
                                        # PayHere flow: inject payment data into booking_created event,
                                        # no email at creation — confirmation email fires after payment.
                                        amount_str = f"{b.total_amount:.2f}"
                                        parts = b.guest_name.strip().split(" ", 1)
                                        _ret_url, _can_url = _payhere_redirect_urls(b.reference)
                                        ph = {
                                            "sandbox":       settings.payhere_sandbox,
                                            "merchant_id":   settings.payhere_merchant_id,
                                            "return_url":    _ret_url,
                                            "cancel_url":    _can_url,
                                            "notify_url":    settings.payhere_notify_url,
                                            "order_id":      b.reference,
                                            "items":         f"Stay at {prop.name}",
                                            "currency":      b.currency,
                                            "amount":        amount_str,
                                            "first_name":    parts[0],
                                            "last_name":     parts[1] if len(parts) > 1 else ".",
                                            "email":         b.email,
                                            "phone":         b.phone,
                                            "address":       prop.location,
                                            "city":          "Sigiriya",
                                            "country":       "Sri Lanka",
                                            "hash":          _payhere_hash(
                                                settings.payhere_merchant_id, b.reference,
                                                amount_str, b.currency, settings.payhere_merchant_secret,
                                            ),
                                            "confirm_token": _confirm_token(b.reference),
                                        }
                                        for ev in agent.events:
                                            if ev.get("type") == "booking_created" and \
                                               ev.get("data", {}).get("reference") == b.reference:
                                                ev["data"]["payhere"] = ph
                                                break
                                        result["payment_required"] = True
                                    else:
                                        # No PayHere: send booking-received + staff alert emails
                                        bd, pd = _booking_email_data(b), _prop_email_data(prop)
                                        _loop = asyncio.get_event_loop()
                                        async def _send_voice_emails(_bd=bd, _pd=pd):
                                            try:
                                                await _loop.run_in_executor(None, em.booking_received, _bd, _pd)
                                                await _loop.run_in_executor(None, em.staff_new_booking, _bd, _pd)
                                            except Exception as _e:
                                                print(f"[VOICE] email error: {_e}")
                                        asyncio.create_task(_send_voice_emails())
                            except Exception as mail_exc:
                                print(f"[VOICE] email error: {mail_exc}")
                    elif name == "request_guest_details":
                        result = agent._request_guest_details()
                    elif name == "prefill_guest_details":
                        result = agent._prefill_guest_details(**args)
                    elif name == "show_date_picker":
                        agent.events.append({"type": "date_picker"})
                        result = {"ok": True, "message": "Date picker is now visible on screen."}
                    else:
                        result = {"error": f"Unknown tool: {name}"}
                except Exception as exc:
                    print(f"[VOICE] tool '{name}' error: {exc}")
                    result = {"error": str(exc)}

                # Forward any events the agent emitted to the browser
                for ev in agent.events[prev:]:
                    try:
                        await websocket.send_text(json.dumps({"type": "agent.event", "event": ev}))
                    except Exception:
                        pass

                # Return result to OpenAI and trigger continuation
                await oai_ws.send(json.dumps({
                    "type": "conversation.item.create",
                    "item": {
                        "type": "function_call_output",
                        "call_id": call_id,
                        "output": json.dumps(result),
                    },
                }))
                # Small delay so any in-flight response.cancel from the client
                # is processed before we request a new response — avoids the
                # "already has an active response" race condition.
                await asyncio.sleep(0.05)
                await oai_ws.send(json.dumps({"type": "response.create"}))

            async def _from_browser():
                try:
                    while True:
                        msg = await websocket.receive_text()
                        await oai_ws.send(msg)
                except (WebSocketDisconnect, Exception):
                    pass

            async def _from_openai():
                nonlocal pending_call
                try:
                    async for msg in oai_ws:
                        text = msg if isinstance(msg, str) else msg.decode()
                        try:
                            ev = json.loads(text)
                        except Exception:
                            await websocket.send_text(text)
                            continue

                        t = ev.get("type", "")

                        # Accumulate function call arguments — don't forward raw deltas
                        if t == "response.function_call_arguments.delta":
                            if pending_call is None:
                                pending_call = {
                                    "name": ev.get("name", ""),
                                    "call_id": ev.get("call_id", ""),
                                    "arguments": "",
                                }
                            pending_call["arguments"] += ev.get("delta", "")
                            continue

                        if t == "response.function_call_arguments.done":
                            if pending_call is None:
                                pending_call = {"name": "", "call_id": ev.get("call_id", ""), "arguments": ""}
                            pending_call["name"] = ev.get("name", pending_call.get("name", ""))
                            pending_call["arguments"] = ev.get("arguments", pending_call["arguments"])
                            call = pending_call
                            pending_call = None
                            await _execute_tool(call)
                            continue

                        await websocket.send_text(text)

                except Exception:
                    pass

            t1 = asyncio.create_task(_from_browser())
            t2 = asyncio.create_task(_from_openai())
            _, pending = await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
                try:
                    await t
                except asyncio.CancelledError:
                    pass

    except Exception as e:
        try:
            await websocket.send_text(json.dumps({"type": "error", "error": {"message": str(e)}}))
        except Exception:
            pass
    finally:
        try:
            await websocket.close()
        except Exception:
            pass


# ---------------- WhatsApp Gateway (ADA SLTMobitel) ----------------

# In-memory idempotency store — retries from the gateway carry the same
# Idempotency-Key; we skip them so the guest doesn't get duplicate replies.
# Capped at 2000 entries; oldest entries are dropped when the cap is reached.
from collections import deque as _deque

_WA_SEEN_KEYS: set[str]   = set()
_WA_SEEN_QUEUE: _deque     = _deque(maxlen=2000)

def _wa_seen(key: str) -> bool:
    """Return True (duplicate) and do nothing, or record the key and return False."""
    if key in _WA_SEEN_KEYS:
        return True
    if len(_WA_SEEN_QUEUE) == _WA_SEEN_QUEUE.maxlen:
        evict = _WA_SEEN_QUEUE[0]       # oldest entry (deque will drop it on append)
        _WA_SEEN_KEYS.discard(evict)
    _WA_SEEN_QUEUE.append(key)
    _WA_SEEN_KEYS.add(key)
    return False


def _wa_send(to_number: str, body: dict) -> None:
    """POST a single message to the WA Send API."""
    import httpx
    if not all([settings.wa_send_url, settings.wa_project_code, settings.wa_project_key, to_number]):
        return
    headers = {
        "X-Project-Code": settings.wa_project_code,
        "X-Project-Key": settings.wa_project_key,
        "Content-Type": "application/json",
    }
    try:
        resp = httpx.post(settings.wa_send_url, json={"to_number": to_number, **body}, headers=headers, timeout=10)
        if not resp.is_success:
            print(f"[WA send] {resp.status_code}: {resp.text[:200]}")
    except Exception as exc:
        print(f"[WA send] error: {exc}")


def _wa_find_pending_booking_ref(db, conv_id: str):
    """Return the reference of the most recent pending booking from this conversation."""
    msgs = db.scalars(
        select(Message)
        .where(Message.conversation_id == conv_id)
        .order_by(Message.created_at.desc())
        .limit(20)
    ).all()
    for msg in msgs:
        evs = msg.events if isinstance(msg.events, list) else []
        for ev in evs:
            if ev.get("type") == "booking_created":
                ref = ev["data"]["reference"]
                b = db.scalar(select(Booking).where(
                    Booking.reference == ref,
                    Booking.status == "pending",
                ))
                if b:
                    return ref
    return None


def _wa_bank_transfer_msg(prop: "Property", ref: str | None = None) -> str:
    """Build a bank transfer details WhatsApp message."""
    contact = prop.contact or {}
    bt      = contact.get("bank_transfer", {})
    bank         = bt.get("bank")           or "Bank of Ceylon"
    branch       = bt.get("branch")         or "Colombo Main"
    account_name = bt.get("account_name")   or "Leisureville Holdings (Pvt) Ltd"
    account_no   = bt.get("account_number") or "0012345678"
    lines = ["🏦 *Bank Transfer Details*", ""]
    if ref:
        lines += [f"📋 *Booking:* {ref}", ""]
    lines += [
        "Please transfer the full amount to:",
        "",
        f"🏦 *Bank:* {bank}",
        f"🔖 *Branch:* {branch}",
        f"👤 *Account Name:* {account_name}",
        f"🔢 *Account No:* {account_no}",
    ]
    if bt.get("swift"):
        lines.append(f"🌐 *SWIFT:* {bt['swift']}")
    lines += [
        "",
        "After payment, please send us a photo of your receipt via WhatsApp.",
        "Your booking will be confirmed once payment is verified.",
    ]
    if contact.get("phone"):
        lines += ["", f"📞 {contact['phone']}"]
    return "\n".join(lines)


def _wa_process_receipt_image(conv_id: str, prop_slug: str, booking_ref: str, image_url: str) -> None:
    """Background: download WA receipt image, store it, and notify staff."""
    db = SessionLocal()
    try:
        import httpx as _httpx
        prop = db.scalar(select(Property).where(Property.slug == prop_slug))
        b = db.scalar(select(Booking).where(
            Booking.reference == booking_ref,
            Booking.status == "pending",
        ))
        conv = db.get(Conversation, conv_id)
        if not b or not prop or not conv:
            return

        img_resp = _httpx.get(image_url, timeout=15, follow_redirects=True)
        if not img_resp.is_success:
            print(f"[WA receipt] download failed {img_resp.status_code}: {image_url[:80]}")
            return

        content_type = (img_resp.headers.get("content-type") or "image/jpeg").lower()
        if "png" in content_type:    ext = "png"
        elif "webp" in content_type: ext = "webp"
        elif "pdf" in content_type:  ext = "pdf"
        else:                        ext = "jpg"

        dest_dir = _RECEIPT_UPLOAD_DIR / prop.slug
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest_name = f"{booking_ref}_wa.{ext}"
        (dest_dir / dest_name).write_bytes(img_resp.content)

        b.payment_receipt_path = str(dest_dir / dest_name)
        b.payment_receipt_name = dest_name
        b.payment_receipt_at = datetime.now(timezone.utc)

        db.add_all([
            Message(conversation_id=conv_id, role="user",      content="[receipt image sent via WhatsApp]"),
            Message(conversation_id=conv_id, role="assistant", content=f"[receipt saved for {booking_ref}]"),
        ])
        conv.last_at = datetime.now(timezone.utc)
        db.commit()

        bd = _booking_email_data(b)
        pd = _prop_email_data(prop)
        em.staff_wa_receipt_received(bd, pd)
    except Exception as exc:
        print(f"[WA receipt] error: {exc}")
    finally:
        db.close()


def _wa_deliver(to_number: str, reply: str, events: list, prop=None) -> None:
    """Deliver the agent reply via WA Send API, using interactive messages where appropriate."""
    events_by_type = {e["type"]: e for e in events}

    if "booking_created" in events_by_type:
        _wa_send(to_number, {"type": "text", "text": reply})
        if settings.payhere_merchant_id:
            _wa_send(to_number, {
                "type": "button",
                "text": "How would you like to complete payment?",
                "buttons": ["Pay Online", "Bank Transfer", "Call us"],
            })
        else:
            # No PayHere — send bank details directly
            ref = events_by_type["booking_created"]["data"].get("reference")
            _wa_send(to_number, {"type": "text", "text": _wa_bank_transfer_msg(prop, ref) if prop else "Please contact us to arrange payment."})

    elif "availability_results" in events_by_type:
        data  = events_by_type["availability_results"]["data"]
        rooms = data.get("rooms", [])
        currency = data.get("currency", "LKR")
        nights   = data.get("nights", 1)
        # Build intro with room details (name + price)
        if rooms:
            lines = ["🏡 *Available rooms for your dates:*", ""]
            for r in rooms:
                rate = r.get("avg_per_night") or r.get("total", 0)
                lines.append(f"🛏️ *{r['name']}* — {currency} {rate:,.0f}/night")
            lines += ["", "Tap below to choose your room:"]
            intro = "\n".join(lines)
        else:
            intro = reply.split("\n")[0].strip() or "🏡 Available rooms for your dates:"
        _wa_send(to_number, {"type": "text", "text": intro})
        if rooms:
            if len(rooms) <= 3:
                _wa_send(to_number, {
                    "type": "button",
                    "text": "Choose your room:",
                    "buttons": [r["name"][:20] for r in rooms[:3]],
                })
            else:
                # More than 3 rooms: show first 3 as buttons, rest by typing
                _wa_send(to_number, {
                    "type": "button",
                    "text": f"Choose a room (or type the name for {', '.join(r['name'] for r in rooms[3:])}):",
                    "buttons": [r["name"][:20] for r in rooms[:3]],
                })

    elif "quote_result" in events_by_type:
        # Strip any trailing confirmation question the LLM added — buttons handle that
        import re as _re
        clean = _re.sub(r"\n*(Shall I|Would you like|Ready to|Shall I go ahead)[^\n]*\??\s*$", "", reply, flags=_re.IGNORECASE).rstrip()
        _wa_send(to_number, {"type": "text", "text": clean or reply})
        _wa_send(to_number, {
            "type": "button",
            "text": "Shall I go ahead and confirm this booking?",
            "buttons": ["Confirm booking", "Change details", "Cancel"],
        })

    else:
        _wa_send(to_number, {"type": "text", "text": reply})


def _wa_process(conv_id: str, prop_id: int, user_text: str, to_number: str, contact: str) -> None:
    """Background task: run agent, persist messages, deliver reply via WA Send API."""
    db = SessionLocal()
    try:
        conv = db.get(Conversation, conv_id)
        prop = db.get(Property, prop_id)

        # ── Payment choice intercept (before LLM) ────────────────────────────
        txt_norm = user_text.strip().lower()
        if txt_norm == "pay online":
            ref = _wa_find_pending_booking_ref(db, conv_id)
            if ref and settings.payhere_merchant_id and settings.app_url:
                pay_url = f"{settings.app_url.rstrip('/')}/pay/{prop.slug}/{ref}"
                _wa_send(to_number, {"type": "text", "text": (
                    f"💳 *Secure Payment Link*\n\n"
                    f"Tap the link below to pay for booking *{ref}*:\n\n"
                    f"{pay_url}\n\n"
                    f"Your booking will be confirmed immediately after payment. ✅"
                )})
                reply_text = f"[payment link sent for {ref}]"
            else:
                _wa_send(to_number, {"type": "text", "text": (
                    "Sorry, online payment is not available right now. "
                    "Please use bank transfer or contact us directly."
                )})
                reply_text = "[online payment unavailable]"
            db.add_all([
                Message(conversation_id=conv.id, role="user",      content=user_text),
                Message(conversation_id=conv.id, role="assistant", content=reply_text),
            ])
            conv.last_at = datetime.now(timezone.utc)
            db.commit()
            return

        elif txt_norm == "bank transfer":
            ref = _wa_find_pending_booking_ref(db, conv_id)
            msg = _wa_bank_transfer_msg(prop, ref)
            _wa_send(to_number, {"type": "text", "text": msg})
            db.add_all([
                Message(conversation_id=conv.id, role="user",      content=user_text),
                Message(conversation_id=conv.id, role="assistant", content="[bank transfer details sent]"),
            ])
            conv.last_at = datetime.now(timezone.utc)
            db.commit()
            return
        # ─────────────────────────────────────────────────────────────────────

        import re as _re

        # ── WA context helpers ──────────────────────────────────────────────────
        _msgs = conv.messages  # already loaded
        _last_asst = next((m for m in reversed(_msgs) if m.role == "assistant"), None)
        _last_asst_text = _last_asst.content if _last_asst else ""

        # Intercept 1: user is asking about rooms/availability after check_availability
        # already ran — the LLM would treat this as new booking intent and reset.
        _has_avail_event = any(
            e.get("type") == "availability_results"
            for m in _msgs[-6:] if m.role == "assistant"
            for e in (m.events or [])
        )
        if _has_avail_event:
            # Find the most recent availability_results event data
            _avail_data = None
            for _am in reversed(_msgs[-6:]):
                if _am.role == "assistant":
                    for _ae in (_am.events or []):
                        if _ae.get("type") == "availability_results":
                            _avail_data = _ae.get("data", {})
                            break
                if _avail_data:
                    break


            # Intercept A: user selected a room name — bypass LLM, call quote directly
            if _avail_data:
                _avail_room_names = {r["name"].lower(): r for r in _avail_data.get("rooms", [])}
                _ut_lower = user_text.strip().lower()
                _matched_room = _avail_room_names.get(_ut_lower) or next(
                    (v for k, v in _avail_room_names.items() if _ut_lower in k or k in _ut_lower), None
                )
                if _matched_room:
                    try:
                        from datetime import date as _date_cls
                        _ci = _date_cls.fromisoformat(_avail_data["check_in"])
                        _co = _date_cls.fromisoformat(_avail_data["check_out"])
                        _n_adults = _avail_data.get("adults", 2)
                        _rt = next((r for r in prop.room_types if r.name.lower() == _matched_room["name"].lower()), None)
                        if _rt:
                            _needed = svc.units_needed(_rt, _n_adults, 0) or 1
                            _q = svc.quote(db, prop, _rt, _ci, _co, _n_adults, 0, _needed, "RO")
                            _nights = _q["nights"]
                            _currency = _q["currency"]
                            _quote_reply = (
                                f"Here's your quote:\n\n"
                                f"🏡 *{_rt.name}*\n"
                                f"📅 *Check-in:* {_ci.strftime('%d %b %Y')}\n"
                                f"📅 *Check-out:* {_co.strftime('%d %b %Y')}\n"
                                f"🌙 {_nights} night{'s' if _nights != 1 else ''} × {_currency} {_q['avg_per_night']:,.0f}\n"
                                f"💳 *Total: {_currency} {_q['total']:,.0f}*"
                            )
                            _quote_event = [{"type": "quote_result", "data": {
                                "room_type": _rt.code, "room_name": _rt.name,
                                "check_in": str(_ci), "check_out": str(_co),
                                "adults": _n_adults, "total": _q["total"],
                                "currency": _currency, "nights": _nights,
                            }}]
                            db.add_all([
                                Message(conversation_id=conv.id, role="user", content=user_text),
                                Message(conversation_id=conv.id, role="assistant",
                                        content=_quote_reply, events=_quote_event),
                            ])
                            conv.last_at = datetime.now(timezone.utc)
                            db.commit()
                            _wa_deliver(to_number, _quote_reply, _quote_event, prop)
                            db.close()
                            return
                    except Exception:
                        pass  # fall through to LLM

            # Intercept B: user asking about availability again — rooms already shown
            if _re.search(r"what.*avail|show.*room|which.*room|any.*room|see.*room|availab", user_text, _re.I):
                _avail_reply = "The available rooms are shown above. Please choose a room by typing its name."
                _wa_send(to_number, {"type": "text", "text": _avail_reply})
                db.add_all([
                    Message(conversation_id=conv.id, role="user",      content=user_text),
                    Message(conversation_id=conv.id, role="assistant", content=_avail_reply),
                ])
                conv.last_at = datetime.now(timezone.utc)
                db.commit()
                db.close()
                return

        # ───────────────────────────────────────────────────────────────────────

        agent = ConciergeAgent(db, prop, conv, whatsapp_mode=True)
        try:
            reply = agent.run(user_text)
        except Exception as exc:
            db.rollback()
            reply = f"Sorry, I'm having trouble right now. Please try again or contact us at {contact}."
            agent.tools_used.append(f"error:{type(exc).__name__}")

        db.add_all([
            Message(conversation_id=conv.id, role="user",      content=user_text),
            Message(conversation_id=conv.id, role="assistant", content=reply,
                    tools_used=agent.tools_used, events=agent.events),
        ])
        conv.last_at = datetime.now(timezone.utc)
        db.commit()

        # Tag WA bookings + send notification emails
        pd = _prop_email_data(prop)
        for event in agent.events:
            if event["type"] == "booking_created":
                ref = event["data"]["reference"]
                b = db.scalar(select(Booking).where(Booking.reference == ref))
                if b:
                    # Mark the booking as whatsapp-originated so IPN can send WA confirmation
                    if b.source != "whatsapp":
                        b.source = "whatsapp"
                    # Store WA sender number (international format from gateway)
                    # so IPN/confirm-payment can send to the right WA number.
                    b.session_id = f"wa:{to_number}"
                    db.commit()
                    if not settings.payhere_merchant_id:
                        bd = _booking_email_data(b)
                        try:
                            em.booking_received(bd, pd)
                            em.staff_new_booking(bd, pd)
                        except Exception:
                            pass
        db.close()

        _wa_deliver(to_number, reply, agent.events, prop)
    except Exception as exc:
        print(f"[WA process] unhandled error: {exc}")
    finally:
        try:
            db.close()
        except Exception:
            pass


@app.post("/whatsapp/inbound")
def whatsapp_inbound(
    request: Request,
    payload: dict,
    background_tasks: BackgroundTasks,
    x_gateway_secret: str = Header(default="", alias="X-Gateway-Secret"),
    idempotency_key: str  = Header(default="", alias="Idempotency-Key"),
    db: Session = Depends(get_db),
):
    """Inbound webhook for the ADA WhatsApp Gateway (SLTMobitel) — Webhook mode.

    Returns 200 immediately; the agent runs in the background and sends replies
    via the WA Send API (interactive buttons/lists where appropriate).
    Set WA_GATEWAY_SECRET, WA_PROJECT_CODE, WA_PROJECT_KEY and WA_SLUG in .env.
    """
    if not settings.wa_gateway_secret:
        raise HTTPException(503, "WhatsApp integration is not configured.")

    if not _hmac.compare_digest(x_gateway_secret, settings.wa_gateway_secret):
        raise HTTPException(401, "Invalid gateway secret.")

    # Skip already-processed retries
    if idempotency_key and _wa_seen(idempotency_key):
        return {}  # 200 OK, no duplicate processing

    to_number = payload.get("customer_number", "")

    # Rate limit per customer — 20 messages / hour
    customer_key = to_number or _client_ip(request)
    ok, retry_after = wa_limiter.check(customer_key)
    if not ok:
        _wa_send(to_number, {"type": "text", "text": f"You're sending messages too quickly. Please wait {retry_after // 60 + 1} minute(s) before trying again."})
        return {}

    message_type = payload.get("message_type", "text")

    # Button/list replies come back as "button", "interactive", "button_reply", or "list_reply".
    # The selected label is in `message` / `text`, or nested under button_reply.title / list_reply.title.
    interactive_types = ("button", "interactive", "button_reply", "list_reply", "quick_reply")
    if message_type in interactive_types:
        # Prefer the button's own title/id — the top-level "message" field often
        # contains the full "Header\n\nButton label" display text which confuses the LLM.
        btn = payload.get("button_reply") or payload.get("list_reply") or {}
        user_text = (
            btn.get("title")
            or btn.get("id")
            or payload.get("message")
            or payload.get("text")
            or ""
        ).strip()
        # ADA gateway includes the button header in the reply, e.g.:
        #   "Number of adults staying:\n\n2 adults"
        # Strip the header by taking only the last non-empty line.
        if "\n" in user_text:
            lines = [l.strip() for l in user_text.split("\n") if l.strip()]
            if lines:
                user_text = lines[-1]
    else:
        user_text = (payload.get("message") or payload.get("text") or "").strip()

    # Image messages — could be a payment receipt or a random photo
    if message_type == "image":
        image_url = (
            payload.get("url") or
            payload.get("image_url") or
            payload.get("media_url") or
            payload.get("link") or
            (payload.get("media") or {}).get("url") or
            ""
        )
        # Find the conversation so we can link the image to a pending booking
        _img_conv_key = payload.get("conversation_key", payload.get("customer_number", "unknown"))
        _img_base_id  = f"wa:{_img_conv_key}"[:60]
        _img_conv = db.scalar(
            select(Conversation)
            .where(or_(
                Conversation.id == _img_base_id,
                Conversation.id.like(f"{_img_base_id}:%"),
            ))
            .order_by(Conversation.id.desc())
            .limit(1)
        )
        _img_booking_ref = _wa_find_pending_booking_ref(db, _img_conv.id) if _img_conv else None

        if _img_booking_ref and image_url:
            _wa_send(to_number, {"type": "text", "text": (
                f"📸 *Receipt received!*\n\n"
                f"Thank you for sending your payment receipt for booking *{_img_booking_ref}*.\n\n"
                "Our team will verify your payment and send you a WhatsApp confirmation shortly. 🙏"
            )})
            background_tasks.add_task(
                _wa_process_receipt_image,
                conv_id=_img_conv.id,
                prop_slug=settings.wa_slug,
                booking_ref=_img_booking_ref,
                image_url=image_url,
            )
        else:
            _wa_send(to_number, {"type": "text", "text": (
                "📸 We've received your image.\n\n"
                "If this is a *payment receipt*, our team will verify it and confirm your booking shortly.\n\n"
                "For any questions, please type your message. 🙏"
            )})
        return {}

    allowed_types = ("text", "voice") + interactive_types
    if message_type not in allowed_types or not user_text:
        _wa_send(to_number, {"type": "text", "text": "Sorry, I can only handle text messages right now. Please type your question."})
        return {}

    prop = db.scalar(select(Property).where(Property.slug == settings.wa_slug))
    if not prop:
        raise HTTPException(503, f"Property '{settings.wa_slug}' not found in database.")

    # Find or create conversation (2-hour inactivity = new session)
    conv_key = payload.get("conversation_key", payload.get("customer_number", "unknown"))
    base_id  = f"wa:{conv_key}"[:60]
    # Use LIKE so we find timestamped sessions (wa:KEY:TS) not just the stale base row.
    conv = db.scalar(
        select(Conversation)
        .where(or_(
            Conversation.id == base_id,
            Conversation.id.like(f"{base_id}:%"),
        ))
        .order_by(Conversation.id.desc())
        .limit(1)
    )
    session_gap = timedelta(hours=2)
    now_utc     = datetime.now(timezone.utc)

    if conv:
        _last = conv.last_at.replace(tzinfo=conv.last_at.tzinfo or timezone.utc)
        if (now_utc - _last) > session_gap:
            ts   = str(int(now_utc.timestamp()))
            conv = Conversation(id=f"{base_id}:{ts}"[:64], property_id=prop.id, source="whatsapp")
            db.add(conv)
        # Stamp immediately so the next webhook sees a fresh timestamp even if
        # the background _wa_process hasn't committed yet.
        conv.last_at = now_utc
        db.commit()
    else:
        conv = Conversation(id=base_id, property_id=prop.id, source="whatsapp")
        conv.last_at = now_utc
        db.add(conv)
        db.commit()

    contact = (prop.contact or {}).get("phone", "the front desk")
    background_tasks.add_task(_wa_process, conv.id, prop.id, user_text, to_number, contact)
    return {}
