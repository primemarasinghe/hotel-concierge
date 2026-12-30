"""Email notifications for guest and staff.

Uses stdlib smtplib (no extra dependencies) via FastAPI BackgroundTasks so
emails are sent after the HTTP response returns and never delay bookings.
All public functions silently no-op when SMTP is not configured.
"""
import smtplib
from datetime import date
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from .config import settings

# ── Helpers ───────────────────────────────────────────────────────────────────

def _ready() -> bool:
    return (settings.email_enabled
            and bool(settings.smtp_host)
            and bool(settings.smtp_user)
            and bool(settings.smtp_pass))


def _money(amount: float, currency: str) -> str:
    symbols = {"USD": "$", "LKR": "Rs ", "EUR": "€", "GBP": "£", "AUD": "A$"}
    sym = symbols.get(currency, f"{currency} ")
    return f"{sym}{amount:,.0f}" if currency == "LKR" else f"{sym}{amount:,.2f}"


def _fmt_date(iso: str) -> str:
    d = date.fromisoformat(iso[:10])
    return d.strftime("%A, %d %B %Y")


def _guests(adults: int, children: int) -> str:
    s = f"{adults} adult{'s' if adults != 1 else ''}"
    if children:
        s += f" + {children} child{'ren' if children != 1 else ''}"
    return s


def _smtp_send(to: str, subject: str, html: str, from_name: str | None = None, from_addr: str | None = None) -> None:
    from_addr = from_addr or settings.email_from or settings.smtp_user
    name = from_name or settings.email_from_name
    from_hdr = (f"{name} <{from_addr}>" if name else from_addr)
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = from_hdr
    msg["To"] = to
    msg.attach(MIMEText(html, "html", "utf-8"))

    if settings.smtp_port == 465:
        with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.login(settings.smtp_user, settings.smtp_pass)
            s.sendmail(from_addr, to, msg.as_string())
    else:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as s:
            s.ehlo()
            if settings.smtp_tls:
                s.starttls()
                s.ehlo()
            s.login(settings.smtp_user, settings.smtp_pass)
            s.sendmail(from_addr, to, msg.as_string())


def _send(to: str, subject: str, html: str, from_name: str | None = None, from_addr: str | None = None) -> None:
    if not _ready() or not to:
        return
    try:
        _smtp_send(to, subject, html, from_name, from_addr)
    except Exception as exc:
        print(f"[email] ✗ → {to}: {exc}")


# ── HTML template engine ──────────────────────────────────────────────────────

def _template(prop: dict, title: str, subtitle: str,
              rows: list[tuple[str, str]],
              ref: str | None = None,
              note: str | None = None,
              note_color: str | None = None,
              cta_url: str | None = None,
              cta_text: str | None = None) -> str:
    accent = prop["accent"]

    # Reference badge
    badge_html = ""
    if ref:
        badge_html = f"""
        <tr>
          <td style="padding:0 32px 22px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td align="center" style="background:#f6f7f6;border:1.5px dashed #cfd3ce;border-radius:8px;padding:16px;">
                  <div style="font-size:11px;color:#aaa;text-transform:uppercase;letter-spacing:.09em;margin-bottom:6px;">Booking Reference</div>
                  <div style="font-size:28px;font-weight:800;color:{accent};letter-spacing:.12em;font-family:Courier,'Courier New',monospace;">{ref}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>"""

    # Detail rows
    rows_html = ""
    for i, (label, value) in enumerate(rows):
        sep = "" if i == len(rows) - 1 else "border-bottom:1px solid #f0f0ee;"
        rows_html += f"""
              <tr>
                <td style="padding:10px 0;font-size:13px;color:#999;{sep}width:36%;vertical-align:top;">{label}</td>
                <td style="padding:10px 0;font-size:13px;color:#1a1a1a;font-weight:500;{sep}">{value}</td>
              </tr>"""

    # CTA button
    cta_html = ""
    if cta_url and cta_text:
        cta_html = f"""
        <tr>
          <td style="padding:4px 32px 28px;text-align:center;">
            <a href="{cta_url}"
               style="display:inline-block;background:{accent};color:#fff;font-weight:700;
                      font-size:15px;padding:14px 36px;border-radius:8px;text-decoration:none;
                      letter-spacing:.01em;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
              {cta_text} &rarr;
            </a>
          </td>
        </tr>"""

    # Note block
    note_html = ""
    if note:
        nc = note_color or accent
        note_html = f"""
        <tr>
          <td style="padding:0 32px 28px;">
            <p style="margin:0;font-size:13px;color:#4a5568;background:#f7f9f7;border-left:3px solid {nc};padding:12px 16px;border-radius:0 5px 5px 0;line-height:1.65;">{note}</p>
          </td>
        </tr>"""

    # Footer
    parts = [prop["name"]]
    if prop.get("phone"): parts.append(prop["phone"])
    if prop.get("contact_email"): parts.append(prop["contact_email"])
    footer = " &nbsp;&middot;&nbsp; ".join(parts)

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>{title}</title>
</head>
<body style="margin:0;padding:0;background:#edf0ec;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:36px 16px;">
      <table width="560" cellpadding="0" cellspacing="0"
        style="background:#fff;border-radius:10px;overflow:hidden;
               box-shadow:0 2px 16px rgba(0,0,0,.1);max-width:560px;width:100%;">
        <!-- Property header -->
        <tr>
          <td style="background:{accent};padding:26px 32px 22px;">
            <div style="font-size:10px;font-weight:700;color:rgba(255,255,255,.6);text-transform:uppercase;letter-spacing:.12em;margin-bottom:5px;">{prop.get('kind','hotel').upper()}&nbsp;&nbsp;CONCIERGE</div>
            <div style="font-size:21px;font-weight:700;color:#fff;letter-spacing:-.01em;">{prop['name']}</div>
            <div style="font-size:13px;color:rgba(255,255,255,.72);margin-top:4px;">{prop['location']}</div>
          </td>
        </tr>
        <!-- Title block -->
        <tr>
          <td style="padding:28px 32px 20px;">
            <h1 style="margin:0;font-size:21px;font-weight:700;color:#111;letter-spacing:-.02em;">{title}</h1>
            <p style="margin:8px 0 0;font-size:14px;color:#666;line-height:1.55;">{subtitle}</p>
          </td>
        </tr>
        {badge_html}
        <!-- Detail rows -->
        <tr>
          <td style="padding:0 32px 24px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              {rows_html}
            </table>
          </td>
        </tr>
        {cta_html}
        {note_html}
        <!-- Footer -->
        <tr>
          <td style="padding:18px 32px;background:#f7f8f7;border-top:1px solid #eee;">
            <p style="margin:0;font-size:12px;color:#bbb;text-align:center;line-height:1.7;">{footer}</p>
            <p style="margin:5px 0 0;font-size:11px;color:#d4d4d4;text-align:center;">Sent by the AI concierge system &mdash; please do not reply to this email.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""


# ── Data builders (from dicts — no ORM objects) ───────────────────────────────

def _stay_rows(d: dict, prop: dict) -> list[tuple[str, str]]:
    room = f"{d['units']} &times; {d['room']}" if d["units"] > 1 else d["room"]
    nights = d["nights"]
    rows: list[tuple[str, str]] = [
        ("Room",      room),
        ("Check-in",  f"{_fmt_date(d['check_in'])}&nbsp; "
                      f"<span style='color:#aaa;font-weight:400;font-size:12px;'>from {prop['check_in_time']}</span>"),
        ("Check-out", f"{_fmt_date(d['check_out'])}&nbsp; "
                      f"<span style='color:#aaa;font-weight:400;font-size:12px;'>by {prop['check_out_time']}</span>"),
        ("Duration",  f"{nights} night{'s' if nights != 1 else ''}"),
        ("Guests",    f"{_guests(d['adults'], d['children'])}&nbsp;&middot;&nbsp;{d['meal_plan']}"),
    ]
    if d.get("special_requests"):
        rows.append(("Requests", d["special_requests"]))
    rows.append(("Total",
        f"<span style='font-size:18px;font-weight:700;color:#111;'>{_money(d['total'], d['currency'])}</span>"))
    return rows


# ── Public API (called from BackgroundTasks — must be sync, no ORM objects) ───

def booking_received(d: dict, prop: dict) -> None:
    """Guest: booking request received, awaiting staff confirmation."""
    first = d["guest_name"].split()[0]
    html = _template(
        prop,
        title="Booking request received",
        subtitle=f"Hi {first}, we've received your booking request and will confirm it shortly.",
        rows=_stay_rows(d, prop),
        ref=d["reference"],
        note=(f"Your reservation is currently <strong>awaiting confirmation</strong>. "
              f"Our reservations team will review and confirm your booking by email &mdash; "
              f"usually within a few hours. "
              f"Your reference is <strong>{d['reference']}</strong> &mdash; please keep it handy."),
    )
    _send(d["email"],
          f"Booking received — {d['reference']} | {prop['name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def booking_confirmed(d: dict, prop: dict, payment_id: str = "") -> None:
    """Guest: booking confirmed (after payment or staff confirmation)."""
    if not _ready():
        return
    first = d["guest_name"].split()[0]
    rows = _stay_rows(d, prop)
    if payment_id:
        rows.append(("Payment", (
            f"<span style='color:#14532D;font-weight:600;'>&#10003; Payment received</span>"
            f"<span style='color:#666;font-size:12px;'>&nbsp;&nbsp;Ref: {payment_id}</span>"
        )))
    html = _template(
        prop,
        title="Your booking is confirmed ✓",
        subtitle=f"Great news, {first}! Your payment has been received and your reservation is confirmed. We look forward to welcoming you.",
        rows=rows,
        ref=d["reference"],
        note=(f"Check-in is from <strong>{prop['check_in_time']}</strong> "
              f"on {_fmt_date(d['check_in'])}. "
              f"Please quote your reference <strong>{d['reference']}</strong> on arrival. "
              f"If you have any questions before your stay, please don't hesitate to contact us."),
    )
    _send(d["email"],
          f"Booking confirmed ✓ — {d['reference']} | {prop['name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def booking_cancelled(d: dict, prop: dict) -> None:
    """Guest: booking cancelled."""
    first = d["guest_name"].split()[0]
    html = _template(
        prop,
        title="Booking cancelled",
        subtitle=f"Hi {first}, your booking has been cancelled.",
        rows=[
            ("Reference", f"<strong>{d['reference']}</strong>"),
            ("Room",      d["room"]),
            ("Was due",   f"{_fmt_date(d['check_in'])} – {_fmt_date(d['check_out'])}"),
            ("Guests",    _guests(d["adults"], d["children"])),
        ],
        note=("If you didn't request this cancellation or have any questions, "
              "please contact us using the details below."),
        note_color="#c0392b",
    )
    _send(d["email"],
          f"Booking cancelled — {d['reference']} | {prop['name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def review_request(d: dict, prop: dict) -> None:
    """Guest: post-stay review request, sent ~1 day after check-out."""
    first = d["guest_name"].split()[0]
    nights = d["nights"]
    review_url = prop.get("contact_review_url", "")
    html = _template(
        prop,
        title=f"How was your stay, {first}?",
        subtitle=(f"Thank you for choosing {prop['name']}. We hope your {nights}-night stay was everything you hoped for. "
                  f"Your feedback means a great deal to our team."),
        rows=[
            ("Room",      d["room"]),
            ("Stay",      f"{_fmt_date(d['check_in'])} &ndash; {_fmt_date(d['check_out'])}"),
            ("Duration",  f"{nights} night{'s' if nights != 1 else ''}"),
            ("Reference", f"<span style='font-family:monospace;letter-spacing:.05em;'>{d['reference']}</span>"),
        ],
        cta_url=review_url or None,
        cta_text="Leave a Review" if review_url else None,
        note=("Reviews take less than 2 minutes and help other travellers discover us. "
              "We read every one personally and use your feedback to keep improving."),
    )
    _send(d["email"],
          f"How was your stay? — {prop['name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def pre_arrival(d: dict, prop: dict) -> None:
    """Guest: pre-arrival email sent ~48h before check-in."""
    first = d["guest_name"].split()[0]
    nights = d["nights"]
    html = _template(
        prop,
        title=f"We're looking forward to welcoming you, {first}!",
        subtitle=f"Your stay at {prop['name']} is just 2 days away. Here's a quick reminder of your booking.",
        rows=[
            ("Room",      d["room"]),
            ("Check-in",  f"{_fmt_date(d['check_in'])}&nbsp; "
                          f"<span style='color:#aaa;font-weight:400;font-size:12px;'>from {prop['check_in_time']}</span>"),
            ("Check-out", f"{_fmt_date(d['check_out'])}&nbsp; "
                          f"<span style='color:#aaa;font-weight:400;font-size:12px;'>by {prop['check_out_time']}</span>"),
            ("Duration",  f"{nights} night{'s' if nights != 1 else ''}"),
            ("Reference", f"<span style='font-family:monospace;letter-spacing:.05em;'>{d['reference']}</span>"),
        ],
        note=(f"Have any questions, special requests, or need directions to the villa? "
              f"Reply to this email or call us on {prop.get('phone', '')} — we're looking forward to welcoming you."),
    )
    _send(d["email"], f"Your stay is coming up — {prop['name']}", html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def staff_new_booking(d: dict, prop: dict) -> None:
    """Staff alert: new booking arrived via chat."""
    if not settings.staff_email:
        return
    nights = d["nights"]
    rows: list[tuple[str, str]] = [
        ("Reference", f"<strong>{d['reference']}</strong>"),
        ("Guest",     f"{d['guest_name']}"),
        ("Email",     d["email"]),
        ("Phone",     d.get("phone") or "&mdash;"),
        ("Room",      f"{d['units']} &times; {d['room']}" if d["units"] > 1 else d["room"]),
        ("Check-in",  _fmt_date(d["check_in"])),
        ("Check-out", _fmt_date(d["check_out"])),
        ("Duration",  f"{nights} night{'s' if nights != 1 else ''}"),
        ("Guests",    f"{_guests(d['adults'], d['children'])} &middot; {d['meal_plan']}"),
        ("Total",     f"<strong>{_money(d['total'], d['currency'])}</strong>"),
    ]
    if d.get("special_requests"):
        rows.append(("Requests", f"<em>{d['special_requests']}</em>"))

    html = _template(
        prop,
        title="New booking request",
        subtitle="A guest has submitted a booking via the concierge chat. Log in to the staff dashboard to confirm or cancel.",
        rows=rows,
        note="Action required: confirm or cancel this booking in the admin dashboard. "
             "The guest is awaiting confirmation.",
    )
    _send(settings.staff_email,
          f"New booking: {d['reference']} — {d['guest_name']} (check-in {d['check_in'][:10]})",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def booking_pending_payment(d: dict, prop: dict) -> None:
    """Guest: booking created but awaiting payment via PayHere."""
    if not _ready():
        return
    first = d["guest_name"].split()[0]
    html = _template(
        prop,
        title="Complete your payment to confirm",
        subtitle=f"Hi {first}, your booking is reserved and awaiting payment. Complete payment to confirm your stay.",
        rows=_stay_rows(d, prop),
        ref=d["reference"],
        note=(f"Your booking reference is <strong>{d['reference']}</strong>. "
              f"Return to the chat and click <strong>Pay Now</strong> to complete your payment. "
              f"Your reservation will be confirmed automatically once payment is received."),
    )
    _send(d["email"],
          f"Complete payment to confirm — {d['reference']} | {prop['name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def staff_booking_confirmed(d: dict, prop: dict) -> None:
    """Staff alert: booking confirmed after successful payment."""
    if not settings.staff_email:
        return
    nights = d["nights"]
    rows: list[tuple[str, str]] = [
        ("Reference",  f"<strong>{d['reference']}</strong>"),
        ("Guest",      d["guest_name"]),
        ("Email",      d["email"]),
        ("Phone",      d.get("phone") or "&mdash;"),
        ("Room",       f"{d['units']} &times; {d['room']}" if d["units"] > 1 else d["room"]),
        ("Check-in",   _fmt_date(d["check_in"])),
        ("Check-out",  _fmt_date(d["check_out"])),
        ("Duration",   f"{nights} night{'s' if nights != 1 else ''}"),
        ("Guests",     f"{_guests(d['adults'], d['children'])} &middot; {d['meal_plan']}"),
        ("Total",      f"<strong>{_money(d['total'], d['currency'])}</strong>"),
        ("Payment",    "<span style='color:#14532D;font-weight:600;'>&#10003; Paid via PayHere</span>"),
    ]
    if d.get("special_requests"):
        rows.append(("Requests", f"<em>{d['special_requests']}</em>"))
    html = _template(
        prop,
        title="Booking confirmed — payment received ✓",
        subtitle=f"Payment received for {d['guest_name']}. The booking is now confirmed.",
        rows=rows,
        note="No action required. The guest has been sent a confirmation email automatically.",
    )
    _send(settings.staff_email,
          f"Booking confirmed: {d['reference']} — {d['guest_name']} (check-in {d['check_in'][:10]})",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def staff_wa_receipt_received(d: dict, prop: dict) -> None:
    """Staff alert: guest sent a bank-transfer receipt photo via WhatsApp."""
    if not settings.staff_email:
        return
    rows: list[tuple[str, str]] = [
        ("Reference", f"<strong>{d['reference']}</strong>"),
        ("Guest",     d["guest_name"]),
        ("Phone",     d.get("phone") or "&mdash;"),
        ("Room",      d["room"]),
        ("Check-in",  _fmt_date(d["check_in"])),
        ("Check-out", _fmt_date(d["check_out"])),
        ("Total",     f"<strong>{_money(d['total'], d['currency'])}</strong>"),
        ("Status",    "<span style='color:#92400E;font-weight:600;'>&#9654; Pending verification</span>"),
    ]
    html = _template(
        prop,
        title="Receipt received via WhatsApp 📸",
        subtitle=f"{d['guest_name']} has sent a payment receipt via WhatsApp for booking {d['reference']}.",
        rows=rows,
        note="Action required: open the admin dashboard, view the receipt, and click <strong>Mark as Paid</strong> to confirm the booking and notify the guest.",
    )
    _send(settings.staff_email,
          f"Receipt received: {d['reference']} — {d['guest_name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))


def staff_web_receipt_received(d: dict, prop: dict) -> None:
    """Staff alert: guest uploaded a bank-transfer receipt via the payment page."""
    if not settings.staff_email:
        return
    rows: list[tuple[str, str]] = [
        ("Reference", f"<strong>{d['reference']}</strong>"),
        ("Guest",     d["guest_name"]),
        ("Email",     d.get("email") or "&mdash;"),
        ("Phone",     d.get("phone") or "&mdash;"),
        ("Room",      d["room"]),
        ("Check-in",  _fmt_date(d["check_in"])),
        ("Check-out", _fmt_date(d["check_out"])),
        ("Total",     f"<strong>{_money(d['total'], d['currency'])}</strong>"),
        ("Status",    "<span style='color:#92400E;font-weight:600;'>&#9654; Pending verification</span>"),
    ]
    html = _template(
        prop,
        title="Receipt uploaded via payment page 📎",
        subtitle=f"{d['guest_name']} has uploaded a bank transfer receipt for booking {d['reference']}.",
        rows=rows,
        note="Action required: open the admin dashboard, view the receipt, and click <strong>Mark as Paid</strong> to confirm the booking and notify the guest.",
    )
    _send(settings.staff_email,
          f"Receipt uploaded: {d['reference']} — {d['guest_name']}",
          html, from_name=prop["name"], from_addr=prop.get("contact_email"))
