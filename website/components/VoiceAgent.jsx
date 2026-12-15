'use client';
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/concierge-api.js";
import VoiceOrb from "./VoiceOrb.jsx";

// Float32 PCM → base64 Int16 PCM (24kHz mono)
function f32ToB64(f32arr) {
  const i16 = new Int16Array(f32arr.length);
  for (let i = 0; i < f32arr.length; i++) {
    i16[i] = Math.max(-32768, Math.min(32767, Math.round(f32arr[i] * 32767)));
  }
  const bytes = new Uint8Array(i16.buffer);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

// base64 Int16 PCM → Float32 for AudioBuffer playback
function b64ToF32(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const i16 = new Int16Array(bytes.buffer);
  const f32 = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
  return f32;
}

function fmt(n) { return n?.toLocaleString() ?? "—"; }

// ── Card components (displayed in the right panel) ────────────────────────────

function fmtD(iso) {
  if (!iso) return iso;
  try {
    return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  } catch { return iso; }
}

function VoiceAvailabilityCard({ data, accent, onSelect }) {
  const nights = data.check_in && data.check_out
    ? Math.round((new Date(data.check_out) - new Date(data.check_in)) / 86400000)
    : null;
  return (
    <div className="va-avail-wrap">
      <div className="va-avail-header">
        <p className="va-avail-title">Available Rooms</p>
        <p className="va-avail-meta">
          {fmtD(data.check_in)} – {fmtD(data.check_out)}
          {nights ? ` · ${nights} night${nights !== 1 ? "s" : ""}` : ""}
          {data.adults ? ` · ${data.adults} adult${data.adults !== 1 ? "s" : ""}` : ""}
          {data.children ? ` · ${data.children} child${data.children !== 1 ? "ren" : ""}` : ""}
        </p>
      </div>
      <div className="va-room-grid">
        {(data.rooms || []).map((r) => (
          <div key={r.room_type} className="va-room-tile">
            {r.image_url
              ? <img src={r.image_url} alt={r.name} className="va-room-tile-img" loading="lazy" />
              : <div className="va-room-tile-placeholder" />
            }
            <div className="va-room-tile-body">
              <p className="va-room-tile-name">{r.name}</p>
              <p className="va-room-tile-rate">
                {data.currency} {fmt(r.avg_per_night)}<span>/night</span>
              </p>
              {r.sleeps && <p className="va-room-tile-sleeps">{r.sleeps}</p>}
              <button className="va-room-tile-btn" style={{ background: accent }} onClick={() => onSelect(r, data)}>
                Select this room
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function VoiceQuoteCard({ data, accent, onConfirm }) {
  const nights = data.nights || 1;
  return (
    <div className="va-event-card">
      <p className="va-event-card-title">Booking Quote</p>
      <div className="va-quote-rows">
        <div className="va-quote-row"><span>Room</span><span>{data.room_name}</span></div>
        <div className="va-quote-row"><span>Check-in</span><span>{data.check_in}</span></div>
        <div className="va-quote-row"><span>Check-out</span><span>{data.check_out}</span></div>
        <div className="va-quote-row"><span>Nights</span><span>{nights}</span></div>
        <div className="va-quote-row va-quote-total">
          <span>Total</span>
          <span>{data.currency} {fmt(data.total)}</span>
        </div>
      </div>
      <button
        className="va-confirm-btn"
        style={{ background: accent }}
        onClick={() => onConfirm(data)}
      >
        Confirm Booking
      </button>
    </div>
  );
}

function VoiceGuestForm({ accent, onSubmit, prefill = {}, lockedEmail = null }) {
  const [name,         setName]         = useState(prefill.name  || "");
  const [email,        setEmail]        = useState(prefill.email || "");
  const [emailConfirm, setEmailConfirm] = useState("");
  const [phone,        setPhone]        = useState(prefill.phone || "");
  const [errs,         setErrs]         = useState({});
  const [done,         setDone]         = useState(false);

  // Sync when new prefill data arrives (AI heard more details) — email is never updated from prefill
  useEffect(() => {
    if (prefill.name)  setName(prefill.name);
    if (prefill.phone) setPhone(prefill.phone);
  }, [prefill.name, prefill.phone]);

  function validate() {
    const e = {};
    if (name.trim().length < 2) e.name = "Enter your full name";
    if (!lockedEmail) {
      if (!/\S+@\S+\.\S+/.test(email)) e.email = "Enter a valid email address";
      else if (email !== emailConfirm)  e.emailConfirm = "Emails do not match";
    }
    if (phone.trim().replace(/\D/g, "").length < 7) e.phone = "Enter a valid phone number";
    return e;
  }

  function handleSubmit() {
    const e = validate();
    setErrs(e);
    if (Object.keys(e).length) return;
    setDone(true);
    onSubmit(name.trim(), lockedEmail || email.trim(), phone.trim());
  }

  if (done) {
    return (
      <div className="va-event-card">
        <div className="va-booking-done-icon">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke={accent}
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <p className="va-event-card-title" style={{ color: accent, textAlign: "center" }}>Details submitted</p>
      </div>
    );
  }

  return (
    <div className="va-event-card">
      <p className="va-event-card-title">Your Details</p>
      <div className="va-form-field">
        <label htmlFor="va-name">Full Name</label>
        <input id="va-name" value={name} onChange={e => setName(e.target.value)}
          placeholder="Jane Smith" autoComplete="name" />
        {errs.name && <span className="va-form-err">{errs.name}</span>}
      </div>
      {lockedEmail ? (
        <div className="va-form-field">
          <label>Email</label>
          <div className="va-locked-email">{lockedEmail}</div>
        </div>
      ) : (
        <>
          <div className="va-form-field">
            <label htmlFor="va-email">Email Address</label>
            <input id="va-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com" autoComplete="email" />
            {errs.email && <span className="va-form-err">{errs.email}</span>}
          </div>
          <div className="va-form-field">
            <label htmlFor="va-email-confirm">Confirm Email</label>
            <input id="va-email-confirm" type="email" value={emailConfirm} onChange={e => setEmailConfirm(e.target.value)}
              placeholder="Re-enter your email" autoComplete="off" />
            {errs.emailConfirm && <span className="va-form-err">{errs.emailConfirm}</span>}
          </div>
        </>
      )}
      <div className="va-form-field">
        <label htmlFor="va-phone">Phone</label>
        <input id="va-phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)}
          placeholder="+94 77 123 4567" autoComplete="tel" />
        {errs.phone && <span className="va-form-err">{errs.phone}</span>}
      </div>
      <button className="va-confirm-btn" style={{ background: accent }} onClick={handleSubmit}>
        Continue
      </button>
    </div>
  );
}

function loadPayHereScript() {
  return new Promise((resolve, reject) => {
    if (window.payhere) { resolve(); return; }
    const s = document.createElement("script");
    s.src = "https://www.payhere.lk/lib/payhere.js";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Could not load PayHere"));
    document.head.appendChild(s);
  });
}

const _CAL_MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const _CAL_DOWS   = ["Su","Mo","Tu","We","Th","Fr","Sa"];
function _buildCal(year, month) {
  const firstDow = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array(firstDow).fill(null);
  for (let d = 1; d <= days; d++)
    cells.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  return cells;
}

function VoiceDatePicker({ accent, onDateSelect, slug }) {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const maxDate  = new Date(now); maxDate.setDate(now.getDate() + 13);
  const maxIso   = maxDate.toISOString().slice(0, 10);

  const [vy, setVy] = useState(now.getFullYear());
  const [vm, setVm] = useState(now.getMonth());
  const [start,     setStart]     = useState(null);
  const [end,       setEnd]       = useState(null);
  const [hover,     setHover]     = useState(null);
  const [busyDates, setBusyDates] = useState(new Set());

  useEffect(() => {
    if (!slug) return;
    fetch(`/api/properties/${slug}/voice/busy-dates?from_date=${todayIso}&to_date=${maxIso}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.busy) setBusyDates(new Set(data.busy)); })
      .catch(() => {});
  }, [slug]); // eslint-disable-line

  const maxDateObj = new Date(maxIso);
  const canPrev = vy > now.getFullYear() || (vy === now.getFullYear() && vm > now.getMonth());
  const canNext = vy < maxDateObj.getFullYear() || (vy === maxDateObj.getFullYear() && vm < maxDateObj.getMonth());
  function prevMonth() { if (vm === 0) { setVm(11); setVy(vy - 1); } else setVm(vm - 1); }
  function nextMonth() { if (vm === 11) { setVm(0);  setVy(vy + 1); } else setVm(vm + 1); }

  function pick(iso) {
    if (!start || end) { setStart(iso); setEnd(null); }
    else {
      if (iso === start) { setStart(null); return; }
      const [ci, co] = iso < start ? [iso, start] : [start, iso];
      setEnd(co);
      onDateSelect(ci, co);
    }
  }

  const cells  = _buildCal(vy, vm);
  const effEnd = end || hover;
  const rLo = start && effEnd ? (start < effEnd ? start : effEnd) : null;
  const rHi = start && effEnd ? (start < effEnd ? effEnd : start) : null;

  function fmtD(iso) {
    return new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  return (
    <div className="va-event-card" style={{ "--accent": accent }}>
      <div className="drp" style={{ padding: 0, background: "none" }}>
        <div className="drp-nav">
          <button type="button" className="drp-nav-btn" onClick={prevMonth} disabled={!canPrev} aria-label="Previous month">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
          </button>
          <span className="drp-month-label">{_CAL_MONTHS[vm]} {vy}</span>
          <button type="button" className="drp-nav-btn" onClick={nextMonth} disabled={!canNext} aria-label="Next month">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>
          </button>
        </div>
        <div className="drp-grid">
          {_CAL_DOWS.map(d => <div key={d} className="drp-dow">{d}</div>)}
          {cells.map((iso, idx) => {
            if (!iso) return <div key={`e${idx}`} className="drp-empty" />;
            const isFull    = busyDates.has(iso) && iso >= todayIso && iso <= maxIso;
            const disabled  = iso < todayIso || iso > maxIso || isFull;
            const isSel     = iso === start || iso === end;
            const inRng     = rLo && rHi && iso > rLo && iso < rHi;
            return (
              <button
                key={iso}
                type="button"
                disabled={disabled}
                className={`drp-day${disabled && !isFull ? " drp-past" : ""}${isFull ? " drp-full" : ""}${isSel ? " drp-sel" : ""}${inRng ? " drp-rng" : ""}`}
                onClick={() => !disabled && pick(iso)}
                onMouseEnter={() => start && !end && !disabled && setHover(iso)}
                onMouseLeave={() => setHover(null)}
                aria-label={iso}
                aria-pressed={isSel}
              >
                {parseInt(iso.slice(8), 10)}
              </button>
            );
          })}
        </div>
        <div className="drp-legend">
          <span className="drp-legend-item"><span className="drp-legend-dot drp-legend-full" />Fully booked</span>
        </div>
        <div className="drp-footer">
          <span className="drp-hint">
            {!start
              ? "Select check-in date"
              : !end
                ? `${fmtD(start)} → select check-out`
                : `${fmtD(start)} – ${fmtD(end)}`}
          </span>
        </div>
      </div>
    </div>
  );
}

function VoiceBookingDone({ data, accent, slug, onPaymentComplete }) {
  const [paid,       setPaid]       = useState(false);
  const [payLoading, setPayLoading] = useState(false);
  const [payError,   setPayError]   = useState("");

  const hasPayhere = !!data.payhere;
  const confirmed  = paid || !hasPayhere;

  async function handlePay() {
    setPayLoading(true);
    setPayError("");
    try {
      await loadPayHereScript();
      const ph = data.payhere;
      window.payhere.onCompleted = async function() {
        try {
          const confirmRes = await fetch(
            `/api/properties/${slug}/bookings/${data.reference}/confirm-payment?token=${encodeURIComponent(data.payhere?.confirm_token || "")}`,
            { method: "POST" },
          );
          if (!confirmRes.ok) {
            const j = await confirmRes.json().catch(() => ({}));
            setPayLoading(false);
            setPayError(`Payment received but confirmation failed (${j.detail || confirmRes.status}). Reference: ${data.reference} — please contact us if you don't receive a confirmation email.`);
            return;
          }
        } catch {
          setPayLoading(false);
          setPayError(`Payment received but couldn't reach the server. Reference: ${data.reference} — please contact us if you don't receive a confirmation email.`);
          return;
        }
        setPayLoading(false);
        setPaid(true);
        onPaymentComplete?.();
      };
      window.payhere.onDismissed = function() { setPayLoading(false); };
      window.payhere.onError = function(err) {
        setPayLoading(false);
        setPayError("Payment failed — please try again.");
        console.error("[PayHere] error:", err);
      };
      window.payhere.startPayment({
        sandbox:     ph.sandbox,
        merchant_id: ph.merchant_id,
        return_url:  ph.return_url,
        cancel_url:  ph.cancel_url,
        notify_url:  ph.notify_url,
        order_id:    ph.order_id,
        items:       ph.items,
        amount:      ph.amount,
        currency:    ph.currency,
        hash:        ph.hash,
        first_name:  ph.first_name,
        last_name:   ph.last_name,
        email:       ph.email,
        phone:       ph.phone,
        address:     ph.address,
        city:        ph.city,
        country:     ph.country,
      });
    } catch {
      setPayLoading(false);
      setPayError("Could not load payment — please try again.");
    }
  }

  return (
    <div className="va-event-card">
      <div className="va-booking-done-icon">
        {confirmed ? (
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke={accent}
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#D97706"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
          </svg>
        )}
      </div>
      <p className="va-event-card-title" style={{ color: confirmed ? accent : "#D97706", textAlign: "center" }}>
        {confirmed ? "Booking Confirmed" : "Complete Your Payment"}
      </p>
      <div className="va-quote-rows">
        <div className="va-quote-row">
          <span>Reference</span>
          <span style={{ fontWeight: 700, color: accent }}>{data.reference}</span>
        </div>
        <div className="va-quote-row"><span>Room</span><span>{data.room}</span></div>
        <div className="va-quote-row"><span>Check-in</span><span>{data.check_in}</span></div>
        <div className="va-quote-row"><span>Check-out</span><span>{data.check_out}</span></div>
        {hasPayhere && !paid && data.total && (
          <div className="va-quote-row va-quote-total">
            <span>Total</span>
            <span>{data.currency} {Number(data.total).toLocaleString()}</span>
          </div>
        )}
      </div>
      {hasPayhere && !paid && (
        <>
          <button
            className="va-confirm-btn"
            style={{ background: "#2563EB", marginTop: 14 }}
            onClick={handlePay}
            disabled={payLoading}
          >
            {payLoading ? "Loading…" : "Pay Now"}
          </button>
          {payError && <p className="va-form-err" style={{ marginTop: 6, textAlign: "center" }}>{payError}</p>}
        </>
      )}
      {paid && (
        <p style={{ textAlign: "center", fontSize: "0.8rem", color: "#6B7280", marginTop: 10, lineHeight: 1.5 }}>
          Payment received. A confirmation email will be sent to you shortly.
        </p>
      )}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function VoiceAgent({ slug, onClose, guestEmail = null }) {
  const [prop,       setProp]       = useState(null);
  const [status,     setStatus]     = useState("idle");
  const [messages,   setMessages]   = useState([]);
  const [activeCard, setActiveCard] = useState(null);
  const [error,      setError]      = useState("");
  const [audioLevel, setAudioLevel] = useState(0);

  const wsRef           = useRef(null);
  const audioCtxRef     = useRef(null);
  const playCtxRef      = useRef(null);
  const streamRef       = useRef(null);
  const processorRef    = useRef(null);
  const analyserRef     = useRef(null);
  const nextStartRef    = useRef(0);
  const animFrameRef    = useRef(null);
  const transcriptRef   = useRef(null);
  const pendingAsstRef  = useRef("");
  const isRespondingRef = useRef(false); // true while OAI is streaming a response
  const seenItemsRef    = useRef(new Set()); // dedup user audio transcripts

  useEffect(() => {
    api.property(slug).then(setProp).catch(() => setError("Could not load property."));
  }, [slug]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => () => { _disconnect(); }, []); // eslint-disable-line

  // ── Audio helpers ─────────────────────────────────────────────────────────

  function _enqueue(b64) {
    const ctx = playCtxRef.current;
    if (!ctx) return;
    const f32 = b64ToF32(b64);
    if (!f32.length) return;
    const buf = ctx.createBuffer(1, f32.length, 24000);
    buf.copyToChannel(f32, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    const at  = Math.max(now + 0.05, nextStartRef.current);
    src.start(at);
    nextStartRef.current = at + buf.duration;
  }

  function _stopAudio() {
    cancelAnimationFrame(animFrameRef.current);
    setAudioLevel(0);
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    playCtxRef.current?.close().catch(() => {});
    playCtxRef.current = null;
    nextStartRef.current = 0;
  }

  // Stop AI audio mid-playback (user speaks or card button pressed)
  function _cancelPlayback() {
    playCtxRef.current?.close().catch(() => {});
    playCtxRef.current = null;
    nextStartRef.current = 0;
    // Recreate immediately so the next response has a fresh context
    const pc = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    playCtxRef.current = pc;
  }

  function _disconnect() {
    const ws = wsRef.current;
    wsRef.current = null;
    ws?.close(1000);
    _stopAudio();
    setStatus("idle");
  }

  // ── Send text to OpenAI (card button interactions) ────────────────────────

  function sendText(text) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    _cancelPlayback();
    // Only cancel if OAI is actively streaming — avoids spurious cancel errors
    if (isRespondingRef.current) {
      ws.send(JSON.stringify({ type: "response.cancel" }));
      isRespondingRef.current = false;
    }
    setMessages(m => [...m, { role: "user", text }]);
    ws.send(JSON.stringify({
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text }],
      },
    }));
    ws.send(JSON.stringify({ type: "response.create" }));
  }

  // ── Event handler ─────────────────────────────────────────────────────────

  function _handleEvent(raw) {
    let ev;
    try { ev = JSON.parse(raw); } catch { return; }

    switch (ev.type) {
      case "session.created":
      case "session.updated":
        setStatus("ready");
        break;

      case "input_audio_buffer.speech_started":
        // Flush any partial assistant transcript before clearing — avoids dropping interrupted replies
        if (pendingAsstRef.current.trim()) {
          setMessages(m => [...m, { role: "assistant", text: pendingAsstRef.current.trim() }]);
        }
        pendingAsstRef.current = "";
        setStatus("listening");
        // Clear our audio queue; server-side VAD cancels the OAI response automatically
        _cancelPlayback();
        isRespondingRef.current = false;
        break;

      case "input_audio_buffer.speech_stopped":
        setStatus("thinking");
        break;

      // Primary event for user voice transcripts (requires input_audio_transcription in session)
      case "conversation.item.input_audio_transcription.completed":
        if (ev.transcript?.trim() && !seenItemsRef.current.has(ev.item_id)) {
          seenItemsRef.current.add(ev.item_id);
          setMessages(m => [...m, { role: "user", text: ev.transcript.trim() }]);
          // If the user is asking to book / check availability and no card is showing yet,
          // proactively show the date picker — don't wait for the AI to call show_date_picker.
          if (/\b(book|reserv|availab|check.?in|check.?out|stay|room|night)\b/i.test(ev.transcript)) {
            setActiveCard(prev => {
              if (prev) return prev;
              return { type: "date_picker" };
            });
          }
        }
        break;

      case "conversation.item.done":
        if (ev.item?.role === "user") {
          const content = ev.item?.content?.[0];
          // input_text: sendText() already added it — skip to avoid duplicate
          // input_audio: pick up transcript only if the model returns one
          if (content?.type === "input_audio" && content.transcript?.trim()) {
            if (!seenItemsRef.current.has(ev.item?.id)) {
              seenItemsRef.current.add(ev.item?.id);
              setMessages(m => [...m, { role: "user", text: content.transcript.trim() }]);
            }
          }
        }
        break;

      case "response.output_audio.delta":
        if (ev.delta) {
          isRespondingRef.current = true;
          setStatus("speaking");
          _enqueue(ev.delta);
        }
        break;

      case "response.audio_transcript.delta":
        pendingAsstRef.current += ev.delta || "";
        break;

      case "response.audio_transcript.done": {
        const doneText = (ev.transcript || "").trim();
        if (doneText && /calendar|pick.*date|select.*date|choose.*date|check.?in|check.?out|what dates|your dates|travel dates|when.*(?:stay|visit|arrive|check)|dates.*(?:work|suit|prefer)/i.test(doneText)) {
          setActiveCard(prev => {
            const blocking = ["availability", "quote", "guest_form", "booking_done"];
            if (prev && blocking.includes(prev.type)) return prev;
            return { type: "date_picker" };
          });
        }
        break;
      }

      case "response.done": {
        isRespondingRef.current = false;
        setStatus("ready");
        nextStartRef.current = 0;
        const transcript = pendingAsstRef.current.trim();
        if (transcript) {
          setMessages(m => [...m, { role: "assistant", text: transcript }]);
          // Safety net: if AI mentions calendar/dates but didn't call show_date_picker, show it
          if (/calendar|pick.*date|select.*date|choose.*date|check.?in|check.?out|what dates|your dates|travel dates|when.*(?:stay|visit|arrive|check)|dates.*(?:work|suit|prefer)/i.test(transcript)) {
            setActiveCard(prev => {
              const blocking = ["availability", "quote", "guest_form", "booking_done"];
              if (prev && blocking.includes(prev.type)) return prev;
              return { type: "date_picker" };
            });
          }
        }
        pendingAsstRef.current = "";
        break;
      }

      case "agent.event": {
        const aev = ev.event;
        if (!aev) break;
        if (aev.type === "availability_results")
          setActiveCard({ type: "availability", data: aev.data });
        else if (aev.type === "quote_result")
          setActiveCard({ type: "quote", data: aev.data });
        else if (aev.type === "guest_details_form")
          setActiveCard(prev =>
            prev?.type === "guest_form"
              ? prev  // already showing — don't reset prefill
              : { type: "guest_form", data: { prefill: {} } }
          );
        else if (aev.type === "guest_details_prefill")
          setActiveCard(() => ({
            type: "guest_form",
            data: { prefill: { ...aev.data, email: guestEmail || aev.data.email || "" } },
          }));
        else if (aev.type === "booking_created")
          setActiveCard({ type: "booking_done", data: aev.data });
        else if (aev.type === "date_picker")
          setActiveCard({ type: "date_picker" });
        break;
      }

      case "error": {
        const msg = ev.error?.message || "";
        // Suppress transient race-condition errors — session continues fine
        if (msg.toLowerCase().includes("no active response")) break;
        if (msg.toLowerCase().includes("already has an active response")) break;
        setError(msg || "Something went wrong.");
        setStatus("idle");
        break;
      }

      default:
        break;
    }
  }

  // ── Connect ───────────────────────────────────────────────────────────────

  async function connect() {
    if (wsRef.current || !prop) return;
    setError("");
    setActiveCard(null);
    setMessages([]);
    seenItemsRef.current.clear();
    setStatus("connecting");

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    } catch {
      setError("Microphone access denied.");
      setStatus("idle");
      return;
    }
    streamRef.current = stream;

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    if (audioCtx.state === "suspended") await audioCtx.resume();
    audioCtxRef.current = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);

    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.6;
    analyserRef.current = analyser;
    source.connect(analyser);

    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    processorRef.current = processor;
    source.connect(processor);
    processor.connect(audioCtx.destination);

    const dataArr = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      animFrameRef.current = requestAnimationFrame(tick);
      analyser.getByteFrequencyData(dataArr);
      let sum = 0;
      for (let i = 0; i < dataArr.length; i++) sum += (dataArr[i] / 255) ** 2;
      setAudioLevel(Math.min(Math.sqrt(sum / dataArr.length) * 3.5, 1));
    };
    tick();

    const playCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    playCtxRef.current = playCtx;

    // Connect directly to backend — Next.js rewrites don't proxy WebSockets
    const apiBase = process.env.NEXT_PUBLIC_API_URL ||
      (typeof window !== "undefined"
        ? `${window.location.protocol}//${window.location.host}`
        : "http://localhost:8000");
    const wsBase = apiBase.replace(/^https:\/\//, "wss://").replace(/^http:\/\//, "ws://");
    const emailParam = guestEmail ? `?email=${encodeURIComponent(guestEmail)}` : "";
    const ws = new WebSocket(`${wsBase}/api/properties/${slug}/voice/realtime${emailParam}`);
    wsRef.current = ws;

    ws.onopen = () => {
      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify({
          type: "input_audio_buffer.append",
          audio: f32ToB64(e.inputBuffer.getChannelData(0)),
        }));
      };
    };

    ws.onmessage = (evt) => _handleEvent(evt.data);

    ws.onerror = () => {
      setError("Connection failed. Please try again.");
      _disconnect();
    };

    ws.onclose = (ev) => {
      if (ev.code !== 1000 && ev.code !== 1001 && wsRef.current) {
        setError("Session ended unexpectedly.");
      }
      wsRef.current = null;
      _stopAudio();
      setStatus("idle");
    };
  }

  // ── Card interaction handlers ─────────────────────────────────────────────

  function handleSelectRoom(room, data) {
    // Show the guest form immediately — don't wait for the AI to call get_quote
    setActiveCard({ type: "guest_form", data: { prefill: {} } });
    sendText(
      `Please get me the price quote for ${room.name} (room type: ${room.room_type}), ` +
      `${data.check_in} to ${data.check_out}, ` +
      `${data.adults} adult${data.adults !== 1 ? "s" : ""}` +
      `${data.children ? ` and ${data.children} child${data.children !== 1 ? "ren" : ""}` : ""}, ` +
      `meal plan ${data.meal_plan || "RO"}.`
    );
  }

  function handleConfirmBooking(data) {
    setActiveCard(null);
    sendText(`Yes, please confirm my booking for ${data.room_name}, ` +
      `${data.check_in} to ${data.check_out}. Total: ${data.currency} ${fmt(data.total)}.`);
  }

  function handleGuestSubmit(name, email, phone) {
    sendText(`[FORM_SUBMITTED] Name: ${name}, Email: ${email}, Phone: ${phone}`);
  }

  function handleDateSelect(checkIn, checkOut) {
    const nights = Math.round((new Date(checkOut + "T00:00:00") - new Date(checkIn + "T00:00:00")) / 86400000);
    const fmt2 = iso => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long" });
    sendText(`[DATE_SELECTED] Check-in: ${checkIn}, Check-out: ${checkOut} (${nights} night${nights !== 1 ? "s" : ""}, ${fmt2(checkIn)} to ${fmt2(checkOut)})`);
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const connected     = status !== "idle" && status !== "connecting";
  const accent        = prop?.accent || "#2f5d3a";
  const assistantName = "AI Voice Agent";

  const orbLevel =
    status === "listening" ? audioLevel :
    status === "speaking"  ? 0.45 :
    status === "thinking"  ? 0.15 : 0;

  const statusLabel = {
    idle:       "Tap mic to start",
    connecting: "Connecting...",
    ready:      "Listening for your voice...",
    listening:  "Listening...",
    thinking:   "Thinking...",
    speaking:   "Speaking...",
  }[status] || " ";

  return (
    <div
      className="va-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog" aria-modal="true" aria-label="Voice concierge"
    >
      <div className="va-modal">

        {/* ── LEFT: voice panel ── */}
        <div className="va-left">
          <button className="va-close" onClick={onClose} aria-label="Close voice agent">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
              strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>

          <div className="va-orb-wrap" aria-hidden="true">
            <VoiceOrb audioLevel={orbLevel} hue={status === "speaking" ? 40 : 0} />
          </div>

          <p className="va-name">{assistantName}</p>
          <p className="va-hotel">{prop?.name || "\xa0"}</p>
          <p className={`va-status${status !== "idle" ? " va-status-active" : ""}`}>
            {statusLabel}
          </p>

          <div className="va-transcript" ref={transcriptRef} aria-live="polite">
            {messages.length === 0 ? (
              <p className="va-transcript-empty">Your conversation will appear here</p>
            ) : (
              messages.filter(m => m.text?.trim()).map((m, i) => (
                <div key={i} className={`va-msg va-msg-${m.role}`}>
                  <span className="va-msg-text">{m.text}</span>
                </div>
              ))
            )}
          </div>

          {error && <p className="va-error" role="alert">{error}</p>}

          <div className="va-controls">
            <button
              className={`va-mic${connected ? " va-mic-recording" : ""}${status === "connecting" ? " va-mic-busy" : ""}`}
              onClick={() => connected ? _disconnect() : connect()}
              disabled={status === "connecting" || !prop}
              aria-label={connected ? "End voice session" : "Start voice session"}
            >
              {status === "connecting" ? (
                <span className="va-spinner" aria-hidden="true" />
              ) : connected ? (
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" stroke="none" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="9" y="2" width="6" height="13" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0M12 19v3M9 22h6" />
                </svg>
              )}
            </button>
            <p className="va-hint" aria-live="polite">
              {connected ? "Tap to end session" : "Tap to start voice session"}
            </p>
          </div>
        </div>

        {/* ── RIGHT: card panel ── */}
        <div className="va-right">
          {!activeCard ? (
            <div
              className="va-hero"
              style={prop?.image_url ? { backgroundImage: `url(${prop.image_url})` } : {}}
            >
              <div className="va-hero-overlay" />
              <div className="va-hero-content">
                <p className="va-hero-name">{prop?.name || "AI Concierge"}</p>
                <p className="va-hero-sub">{prop?.location || "Ask me anything about your stay"}</p>
                <div className="va-hero-tips">
                  {[
                    { icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z", label: "Check Availability", desc: "\"Are rooms available from Dec 20 to Dec 25?\"" },
                    { icon: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", label: "Get a Price Quote", desc: "\"How much would the master bedroom cost?\"" },
                    { icon: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-2.99", label: "Book Instantly", desc: "\"I'd like to book 2 nights for 2 adults.\"" },
                  ].map(tip => (
                    <div key={tip.label} className="va-hero-tip">
                      <div className="va-hero-tip-icon" style={{ background: accent }}>
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
                          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d={tip.icon} />
                        </svg>
                      </div>
                      <div>
                        <p className="va-hero-tip-label">{tip.label}</p>
                        <p className="va-hero-tip-desc">{tip.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="va-card-panel">
              {activeCard.type === "availability" && (
                <VoiceAvailabilityCard
                  data={activeCard.data}
                  accent={accent}
                  onSelect={handleSelectRoom}
                />
              )}
              {activeCard.type === "quote" && (
                <VoiceQuoteCard
                  data={activeCard.data}
                  accent={accent}
                  onConfirm={handleConfirmBooking}
                />
              )}
              {activeCard.type === "guest_form" && (
                <VoiceGuestForm
                  accent={accent}
                  onSubmit={handleGuestSubmit}
                  prefill={activeCard.data?.prefill || {}}
                  lockedEmail={guestEmail}
                />
              )}
              {activeCard.type === "date_picker" && (
                <VoiceDatePicker accent={accent} onDateSelect={handleDateSelect} slug={slug} />
              )}
              {activeCard.type === "booking_done" && (
                <VoiceBookingDone
                  data={activeCard.data}
                  accent={accent}
                  slug={slug}
                  onPaymentComplete={() => sendText("[PAYMENT_COMPLETED] The guest has just completed payment successfully.")}
                />
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
