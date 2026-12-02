'use client';
import { useState, useEffect, useCallback } from 'react';
import MyBookingSignIn from './MyBookingSignIn';

/* ─── helpers ─── */
function fmtDate(d, opts) {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('en-GB', opts || { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch { return d; }
}
function fmtMoney(n, currency = 'LKR') {
  if (n == null) return '—';
  try { return new Intl.NumberFormat('en-LK', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n); }
  catch { return `${currency} ${n}`; }
}
function fmtDay(d) {
  if (!d) return '';
  try { return new Date(d).toLocaleDateString('en-GB', { weekday: 'short' }); }
  catch { return ''; }
}
function getToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function daysUntil(dateStr) {
  if (!dateStr) return null;
  return Math.round((new Date(dateStr) - getToday()) / 86400000);
}
function bookingCategory(b) {
  if (b.status === 'cancelled') return 'cancelled';
  if (new Date(b.check_out) < getToday()) return 'past';
  if (b.status === 'pending') return 'pending';
  return 'upcoming';
}

/* ─── card gradient / theme per category ─── */
const CAT_THEME = {
  upcoming: {
    grad:    'linear-gradient(135deg, #2D1F0A 0%, #5C3D1E 55%, #8B6914 100%)',
    accent:  '#D4A843',
    dot:     '#4ADE80',
    dotLabel:'#ECFDF5',
  },
  pending: {
    grad:    'linear-gradient(135deg, #3D2800 0%, #7C5209 55%, #B8921C 100%)',
    accent:  '#F9C74F',
    dot:     '#FCD34D',
    dotLabel:'#FFFBEB',
  },
  past: {
    grad:    'linear-gradient(135deg, #1E293B 0%, #334155 55%, #64748B 100%)',
    accent:  '#94A3B8',
    dot:     '#94A3B8',
    dotLabel:'#F1F5F9',
  },
  cancelled: {
    grad:    'linear-gradient(135deg, #1C0A0A 0%, #3B1515 55%, #6B2020 100%)',
    accent:  '#F87171',
    dot:     '#F87171',
    dotLabel:'#FEF2F2',
  },
};

const STATUS_LABEL = { confirmed: 'Confirmed', pending: 'Pending', cancelled: 'Cancelled', checked_in: 'Checked In' };
const MEAL_LABEL   = { RO: 'Room Only', BB: 'Bed & Breakfast', HB: 'Half Board', FB: 'Full Board' };

/* ─── icons ─── */
const IcUser    = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
const IcPhone   = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.37 2 2 0 0 1 3.6 1.18h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L7.91 8.96a16 16 0 0 0 6 6l.96-.96a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 21.73 16.92z"/></svg>;
const IcCal     = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>;
const IcClock   = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;
const IcMeal    = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>;
const IcRef     = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>;
const IcTrash   = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>;
const IcChat    = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>;
const IcClose   = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const IcRefresh = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>;
const IcChevron = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>;

/* ═══════════════════════════════════════════════════════════
   BOOKING CARD
═══════════════════════════════════════════════════════════ */
function BookingCard({ booking, onClick }) {
  const nights   = booking.nights ?? Math.round((new Date(booking.check_out) - new Date(booking.check_in)) / 86400000);
  const roomName = booking.room || booking.room_name || '—';
  const total    = booking.total ?? booking.total_price;
  const cat      = bookingCategory(booking);
  const theme    = CAT_THEME[cat] || CAT_THEME.upcoming;
  const days     = daysUntil(booking.check_in);
  const isCancelled = booking.status === 'cancelled';
  const isPast      = cat === 'past';
  const statusLabel = STATUS_LABEL[booking.status] || booking.status;

  let countdownText = null;
  if (cat === 'upcoming' && days != null) {
    if      (days === 0)  countdownText = 'Check-in Today';
    else if (days === 1)  countdownText = 'Tomorrow';
    else if (days <= 30)  countdownText = `In ${days} days`;
  }

  return (
    <div
      className="bk-card"
      onClick={onClick}
      onKeyDown={e => e.key === 'Enter' && onClick()}
      role="button"
      tabIndex={0}
      style={{
        borderRadius: 20,
        overflow: 'hidden',
        boxShadow: isCancelled || isPast
          ? '0 2px 10px rgba(0,0,0,0.08)'
          : '0 4px 20px rgba(45,31,10,0.12)',
        opacity: isCancelled ? 0.72 : 1,
      }}
    >
      {/* ── Gradient header ── */}
      <div style={{ background: theme.grad, padding: '20px 22px 18px', position: 'relative', overflow: 'hidden' }}>
        {/* Decorative circle */}
        <div style={{ position: 'absolute', top: -32, right: -32, width: 110, height: 110, borderRadius: '50%', background: 'rgba(255,255,255,0.05)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: -20, left: 60, width: 70, height: 70, borderRadius: '50%', background: 'rgba(255,255,255,0.04)', pointerEvents: 'none' }} />

        {/* Top row: status pill + price */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '4px 11px', background: 'rgba(255,255,255,0.14)', borderRadius: 20, border: '1px solid rgba(255,255,255,0.22)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: theme.dot, flexShrink: 0, boxShadow: `0 0 6px ${theme.dot}` }} />
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#fff', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{statusLabel}</span>
          </div>
          {total != null && (
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#fff', letterSpacing: '-0.02em', textShadow: '0 1px 4px rgba(0,0,0,0.3)' }}>
                {fmtMoney(total, booking.currency)}
              </div>
              <div style={{ fontSize: '0.63rem', color: 'rgba(255,255,255,0.6)', marginTop: 1, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Total</div>
            </div>
          )}
        </div>

        {/* Room name */}
        <div style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.35rem', fontWeight: 700, color: '#fff', marginBottom: 3, lineHeight: 1.2, textShadow: '0 1px 6px rgba(0,0,0,0.25)' }}>
          {roomName}
        </div>
        <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.65)', marginBottom: countdownText ? 14 : 0 }}>
          {booking.property_name || 'Leisureville Sigiriya'}
        </div>

        {/* Countdown badge */}
        {countdownText && (
          <div className="bk-countdown">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            {countdownText}
          </div>
        )}
      </div>

      {/* ── Perforation divider ── */}
      <div style={{ background: '#F7F3ED', display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: 2 }}>
        <div style={{ width: 20, height: 20, borderRadius: '0 50% 50% 0', background: '#FAF7F2', flexShrink: 0 }} />
        <div style={{ flex: 1, borderTop: '2px dashed #DDD0BC', margin: '0 2px' }} />
        <div style={{ width: 20, height: 20, borderRadius: '50% 0 0 50%', background: '#FAF7F2', flexShrink: 0 }} />
      </div>

      {/* ── Card body ── */}
      <div style={{ background: '#FFFDF9', padding: '18px 22px 20px' }}>

        {/* Date journey */}
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, marginBottom: 16 }}>
          {/* Check-in */}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 5 }}>Check-in</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#2D1F0A', letterSpacing: '-0.02em', lineHeight: 1 }}>
              {fmtDate(booking.check_in, { day: 'numeric', month: 'short' })}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#8A7A6A', marginTop: 3 }}>
              {fmtDay(booking.check_in)} · {fmtDate(booking.check_in, { year: 'numeric' })}
            </div>
            {booking.check_in_time && (
              <div style={{ marginTop: 5, display: 'inline-flex', alignItems: 'center', gap: 4, background: '#F5EDD9', borderRadius: 6, padding: '2px 7px', fontSize: '0.72rem', fontWeight: 600, color: '#8B6914' }}>
                <IcClock /> From {booking.check_in_time}
              </div>
            )}
          </div>

          {/* Nights middle */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 16px', gap: 4 }}>
            <svg width="80" height="16" viewBox="0 0 80 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <line x1="0" y1="8" x2="68" y2="8" stroke="#DDD0BC" strokeWidth="1.5" strokeDasharray="4 3"/>
              <path d="M68 3L76 8L68 13" stroke="#C4A97A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#8B6914', background: '#F5EDD9', padding: '2px 8px', borderRadius: 10, whiteSpace: 'nowrap' }}>
              {nights} night{nights !== 1 ? 's' : ''}
            </div>
          </div>

          {/* Check-out */}
          <div style={{ flex: 1, textAlign: 'right' }}>
            <div style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 5 }}>Check-out</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#2D1F0A', letterSpacing: '-0.02em', lineHeight: 1 }}>
              {fmtDate(booking.check_out, { day: 'numeric', month: 'short' })}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#8A7A6A', marginTop: 3 }}>
              {fmtDay(booking.check_out)} · {fmtDate(booking.check_out, { year: 'numeric' })}
            </div>
            {booking.check_out_time && (
              <div style={{ marginTop: 5, display: 'inline-flex', alignItems: 'center', gap: 4, background: '#F5EDD9', borderRadius: 6, padding: '2px 7px', fontSize: '0.72rem', fontWeight: 600, color: '#8B6914', marginLeft: 'auto' }}>
                <IcClock /> By {booking.check_out_time}
              </div>
            )}
          </div>
        </div>

        {/* Footer row: chips + ref + chevron */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {booking.adults != null && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', background: '#F5EDD9', borderRadius: 20, fontSize: '0.75rem', fontWeight: 600, color: '#6B4F0F' }}>
                <IcUser /> {booking.adults} adult{booking.adults > 1 ? 's' : ''}{booking.children ? ` +${booking.children}` : ''}
              </span>
            )}
            {booking.meal_plan && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', background: '#F5EDD9', borderRadius: 20, fontSize: '0.75rem', fontWeight: 600, color: '#6B4F0F' }}>
                <IcMeal /> {MEAL_LABEL[booking.meal_plan] || booking.meal_plan}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', fontWeight: 700, color: '#8B6914', letterSpacing: '0.06em' }}>
              {booking.reference}
            </span>
            <span style={{ color: '#C4A97A' }}><IcChevron /></span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   DETAIL MODAL (bottom sheet on mobile, centered on desktop)
═══════════════════════════════════════════════════════════ */
function BookingDetailModal({ booking, email, onClose, onRemoved }) {
  const [deleting,       setDeleting]       = useState(false);
  const [confirmDelete,  setConfirmDelete]  = useState(false);

  const nights      = booking.nights ?? Math.round((new Date(booking.check_out) - new Date(booking.check_in)) / 86400000);
  const roomName    = booking.room || booking.room_name || '—';
  const total       = booking.total ?? booking.total_price;
  const cat         = bookingCategory(booking);
  const theme       = CAT_THEME[cat] || CAT_THEME.upcoming;
  const isCancelled = booking.status === 'cancelled';
  const isPending   = booking.status === 'pending';

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  async function handleDelete() {
    setDeleting(true);
    try {
      const res = await fetch(`/api/booking/${booking.reference}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) { onRemoved(booking.reference); onClose(); return; }
    } catch {}
    setDeleting(false);
    setConfirmDelete(false);
  }

  return (
    <div className="bk-modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bk-modal-sheet">

        {/* Drag handle (mobile) */}
        <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0 0' }}>
          <div style={{ width: 40, height: 4, borderRadius: 2, background: '#DDD0BC' }} />
        </div>

        {/* Modal header — gradient */}
        <div style={{ background: theme.grad, margin: '12px 16px 0', borderRadius: 16, padding: '20px', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: -20, right: -20, width: 90, height: 90, borderRadius: '50%', background: 'rgba(255,255,255,0.06)', pointerEvents: 'none' }} />

          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px', background: 'rgba(255,255,255,0.14)', borderRadius: 20, border: '1px solid rgba(255,255,255,0.22)', marginBottom: 10 }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: theme.dot, boxShadow: `0 0 6px ${theme.dot}` }} />
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#fff', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{STATUS_LABEL[booking.status] || booking.status}</span>
              </div>
              <div style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.3rem', fontWeight: 700, color: '#fff', lineHeight: 1.2 }}>{roomName}</div>
              <div style={{ fontSize: '0.76rem', color: 'rgba(255,255,255,0.65)', marginTop: 3 }}>{booking.property_name || 'Leisureville Sigiriya'}</div>
            </div>
            <button
              onClick={onClose}
              style={{ width: 34, height: 34, borderRadius: '50%', border: '1.5px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0, color: '#fff' }}
            >
              <IcClose />
            </button>
          </div>

          {/* Price */}
          {total != null && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'rgba(255,255,255,0.1)', borderRadius: 10, border: '1px solid rgba(255,255,255,0.15)' }}>
              <span style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.7)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Total amount</span>
              <span style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fff', letterSpacing: '-0.02em' }}>{fmtMoney(total, booking.currency)}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div style={{ padding: '20px 16px 24px' }}>

          {/* Pending notice */}
          {isPending && (
            <div style={{ marginBottom: 16, padding: '10px 14px', background: '#FFFBEB', borderRadius: 10, border: '1px solid #FDE68A', fontSize: '0.81rem', color: '#92400E', display: 'flex', alignItems: 'center', gap: 8 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              Our team will email you to confirm this booking shortly.
            </div>
          )}

          {/* Date section */}
          <div style={{ background: '#FAF7F2', borderRadius: 14, overflow: 'hidden', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'stretch' }}>
              <div style={{ flex: 1, padding: '14px 16px' }}>
                <div style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 6 }}>Check-in</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#2D1F0A' }}>{fmtDate(booking.check_in, { day: 'numeric', month: 'short' })}</div>
                <div style={{ fontSize: '0.75rem', color: '#8A7A6A', marginTop: 2 }}>{fmtDay(booking.check_in)}, {fmtDate(booking.check_in, { year: 'numeric' })}</div>
                {booking.check_in_time && <div style={{ fontSize: '0.72rem', color: '#8B6914', fontWeight: 600, marginTop: 5 }}>From {booking.check_in_time}</div>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 12px', borderLeft: '1px dashed #DDD0BC', borderRight: '1px dashed #DDD0BC' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#C4A97A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#8B6914', marginTop: 5, whiteSpace: 'nowrap' }}>{nights} night{nights !== 1 ? 's' : ''}</div>
              </div>
              <div style={{ flex: 1, padding: '14px 16px', textAlign: 'right' }}>
                <div style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 6 }}>Check-out</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#2D1F0A' }}>{fmtDate(booking.check_out, { day: 'numeric', month: 'short' })}</div>
                <div style={{ fontSize: '0.75rem', color: '#8A7A6A', marginTop: 2 }}>{fmtDay(booking.check_out)}, {fmtDate(booking.check_out, { year: 'numeric' })}</div>
                {booking.check_out_time && <div style={{ fontSize: '0.72rem', color: '#8B6914', fontWeight: 600, marginTop: 5 }}>By {booking.check_out_time}</div>}
              </div>
            </div>
          </div>

          {/* Info grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
            {[
              { icon: <IcRef />,   label: 'Reference',  val: booking.reference,   mono: true },
              booking.adults != null && { icon: <IcUser />, label: 'Guests', val: `${booking.adults} adult${booking.adults > 1 ? 's' : ''}${booking.children ? ` + ${booking.children} child` : ''}` },
              booking.meal_plan  && { icon: <IcMeal />,  label: 'Meal plan',  val: MEAL_LABEL[booking.meal_plan] || booking.meal_plan },
              booking.created_at && { icon: <IcCal />,   label: 'Booked on',  val: fmtDate(booking.created_at) },
            ].filter(Boolean).map((item, i) => (
              <div key={i} style={{ padding: '10px 12px', background: '#FAF7F2', borderRadius: 10, border: '1px solid #F0E8D8' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4, color: '#8A7A6A' }}>{item.icon}<span style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{item.label}</span></div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#2D1F0A', fontFamily: item.mono ? 'monospace' : undefined, letterSpacing: item.mono ? '0.04em' : undefined }}>{item.val}</div>
              </div>
            ))}
          </div>

          {/* Guest details */}
          {(booking.guest_name || booking.phone) && (
            <div style={{ marginBottom: 16, padding: '12px 14px', background: '#FAF7F2', borderRadius: 12, border: '1px solid #F0E8D8' }}>
              <div style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 10 }}>Guest details</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {booking.guest_name && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#2D1F0A' }}>
                    <span style={{ color: '#8A7A6A' }}><IcUser /></span>
                    <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>{booking.guest_name}</span>
                  </div>
                )}
                {booking.phone && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ color: '#8A7A6A' }}><IcPhone /></span>
                    <span style={{ fontSize: '0.88rem', color: '#2D1F0A' }}>{booking.phone}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Special requests */}
          {booking.special_requests && (
            <div style={{ marginBottom: 16, padding: '10px 14px', background: '#FDF8EE', borderRadius: 10, fontSize: '0.83rem', color: '#6B5D4F', borderLeft: '3px solid #D4A843', lineHeight: 1.6 }}>
              <span style={{ fontWeight: 700, color: '#8B6914', display: 'block', marginBottom: 4, fontSize: '0.63rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Special requests</span>
              {booking.special_requests}
            </div>
          )}

          {/* Actions */}
          {isCancelled ? (
            !confirmDelete ? (
              <button
                onClick={() => setConfirmDelete(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '10px 18px', border: '1.5px solid #FECACA', borderRadius: 10, background: '#FFF5F5', cursor: 'pointer', fontSize: '0.83rem', fontWeight: 600, color: '#991B1B' }}
              >
                <IcTrash /> Remove from list
              </button>
            ) : (
              <div style={{ padding: '12px 14px', background: '#FEF2F2', borderRadius: 12, border: '1px solid #FECACA' }}>
                <p style={{ margin: '0 0 12px', fontSize: '0.83rem', color: '#7F1D1D' }}>Remove this cancelled booking from your list?</p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={handleDelete} disabled={deleting} style={{ flex: 1, padding: '10px', background: '#DC2626', border: 'none', borderRadius: 8, fontSize: '0.83rem', fontWeight: 700, color: '#fff', cursor: deleting ? 'default' : 'pointer', opacity: deleting ? 0.7 : 1 }}>
                    {deleting ? 'Removing…' : 'Yes, remove'}
                  </button>
                  <button onClick={() => setConfirmDelete(false)} disabled={deleting} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #E0D5C5', borderRadius: 8, fontSize: '0.83rem', fontWeight: 600, color: '#6B4F0F', cursor: 'pointer' }}>
                    Cancel
                  </button>
                </div>
              </div>
            )
          ) : (
            <button
              onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('openChatWidget', { detail: { message: `I have a question about my booking ${booking.reference} (email: ${email})` } })); }}
              style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '14px 20px', border: 'none', borderRadius: 14, background: 'linear-gradient(135deg, #2D1F0A, #5C3D1E)', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600, color: '#fff', letterSpacing: '0.01em', transition: 'opacity 0.15s' }}
              onMouseEnter={e => e.currentTarget.style.opacity = '0.88'}
              onMouseLeave={e => e.currentTarget.style.opacity = '1'}
            >
              <IcChat /> Need help with this booking?
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   FILTER TABS
═══════════════════════════════════════════════════════════ */
const TAB_CONFIG = [
  { key: 'all',       label: 'All',       activeColor: '#2D1F0A', activeBg: '#2D1F0A' },
  { key: 'upcoming',  label: 'Upcoming',  activeColor: '#065F46', activeBg: '#065F46' },
  { key: 'pending',   label: 'Pending',   activeColor: '#7C5209', activeBg: '#7C5209' },
  { key: 'past',      label: 'Past',      activeColor: '#1E3A5F', activeBg: '#1E3A5F' },
  { key: 'cancelled', label: 'Cancelled', activeColor: '#7F1D1D', activeBg: '#7F1D1D' },
];

const TAB_EMPTY = {
  all:       { title: 'No bookings yet',     desc: "You haven't made any reservations yet." },
  upcoming:  { title: 'No upcoming stays',   desc: 'No confirmed reservations ahead. Ready to plan your next escape?' },
  pending:   { title: 'No pending bookings', desc: 'All your bookings have been confirmed.' },
  past:      { title: 'No past stays',       desc: "Your stay history will appear here after you've checked out." },
  cancelled: { title: 'No cancellations',    desc: 'None of your reservations have been cancelled.' },
};

function FilterTabs({ tabs, active, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6, marginBottom: 24, scrollbarWidth: 'none' }}>
      {tabs.map(t => {
        const on = t.key === active;
        return (
          <button
            key={t.key}
            className="bk-filter-pill"
            onClick={() => onChange(t.key)}
            style={{
              background: on ? t.activeBg : '#FFFDF9',
              color:      on ? '#fff' : '#6B4F0F',
              borderColor: on ? t.activeBg : '#E0D5C5',
              boxShadow: on ? '0 2px 8px rgba(0,0,0,0.15)' : 'none',
            }}
          >
            {t.label}
            <span style={{
              minWidth: 20, padding: '1px 6px', borderRadius: 10, textAlign: 'center',
              background: on ? 'rgba(255,255,255,0.22)' : '#F0E4C8',
              color:      on ? '#fff' : '#8B6914',
              fontSize: '0.73rem', fontWeight: 700,
            }}>
              {t.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function TabEmptyState({ tabKey }) {
  const e = TAB_EMPTY[tabKey] || TAB_EMPTY.all;
  const isActionable = tabKey === 'all' || tabKey === 'upcoming';
  return (
    <div style={{ textAlign: 'center', padding: '48px 20px' }}>
      <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'linear-gradient(135deg, #F5EDD9, #EDD9B5)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
      </div>
      <h3 style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.2rem', fontWeight: 700, color: '#2D1F0A', margin: '0 0 8px' }}>{e.title}</h3>
      <p style={{ fontSize: '0.88rem', color: '#8A7A6A', lineHeight: 1.7, margin: '0 0 20px', maxWidth: 300, marginLeft: 'auto', marginRight: 'auto' }}>{e.desc}</p>
      {isActionable && (
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('openChatWidget'))}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 24px', border: 'none', borderRadius: 12, background: 'linear-gradient(135deg, #2D1F0A, #5C3D1E)', color: '#fff', fontSize: '0.88rem', fontWeight: 600, cursor: 'pointer' }}
        >
          <IcChat /> Chat with concierge
        </button>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════════════════════════ */
const POLL_INTERVAL = 60000;

export default function MyBookingList({ email }) {
  const [bookings,    setBookings]    = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshing,  setRefreshing]  = useState(false);
  const [activeTab,   setActiveTab]   = useState('all');
  const [selected,    setSelected]    = useState(null);

  const fetchBookings = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const res = await fetch(`/api/booking/by-guest?email=${encodeURIComponent(email)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setBookings(data.bookings || []);
        setLastUpdated(new Date());
      }
    } catch {}
    if (showSpinner) setRefreshing(false);
  }, [email]);

  useEffect(() => {
    fetchBookings();
    const timer = setInterval(() => fetchBookings(), POLL_INTERVAL);
    return () => clearInterval(timer);
  }, [fetchBookings]);

  /* ── Loading ── */
  if (bookings === null) {
    return (
      <div style={{ maxWidth: 480, margin: '0 auto', textAlign: 'center', padding: '60px 0' }}>
        <div style={{ width: 40, height: 40, border: '3px solid #E8DCC8', borderTopColor: '#8B6914', borderRadius: '50%', margin: '0 auto 16px', animation: 'spin 0.8s linear infinite' }} />
        <p style={{ fontSize: '0.9rem', color: '#8A7A6A' }}>Loading your bookings…</p>
      </div>
    );
  }

  /* ── Empty ── */
  if (bookings.length === 0) {
    return (
      <div style={{ maxWidth: 480, margin: '0 auto', textAlign: 'center', padding: '40px 0' }}>
        <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'linear-gradient(135deg, #F5EDD9, #EDD9B5)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 22 }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
        </div>
        <h2 style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.5rem', fontWeight: 700, color: '#2D1F0A', margin: '0 0 10px' }}>No bookings yet</h2>
        <p style={{ fontSize: '0.9rem', color: '#8A7A6A', lineHeight: 1.7, margin: '0 0 28px', maxWidth: 320, marginLeft: 'auto', marginRight: 'auto' }}>
          Chat with our AI concierge to check availability and book your stay.
        </p>
        <MyBookingSignIn mode="chat" />
      </div>
    );
  }

  /* ── Tabs ── */
  const counts = { all: bookings.length, upcoming: 0, pending: 0, past: 0, cancelled: 0 };
  bookings.forEach(b => { const c = bookingCategory(b); if (counts[c] != null) counts[c]++; });
  const tabs    = TAB_CONFIG.map(t => ({ ...t, count: counts[t.key] ?? 0 }));
  const visible = activeTab === 'all' ? bookings : bookings.filter(b => bookingCategory(b) === activeTab);

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>

      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 8 }}>
        <p style={{ fontSize: '0.8rem', color: '#8A7A6A', margin: 0 }}>
          {lastUpdated && `Updated ${lastUpdated.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
        </p>
        <button
          onClick={() => fetchBookings(true)}
          disabled={refreshing}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 16px', border: '1.5px solid #E0D5C5', borderRadius: 20, background: '#fff', cursor: refreshing ? 'default' : 'pointer', fontSize: '0.82rem', fontWeight: 600, color: '#6B4F0F', opacity: refreshing ? 0.6 : 1, transition: 'opacity 0.15s' }}
        >
          <span style={{ display: 'inline-block', animation: refreshing ? 'spin 0.8s linear infinite' : 'none' }}><IcRefresh /></span>
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {/* Filter tabs */}
      <FilterTabs tabs={tabs} active={activeTab} onChange={setActiveTab} />

      {/* Cards */}
      {visible.length === 0 ? (
        <TabEmptyState tabKey={activeTab} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {visible.map(b => (
            <BookingCard key={b.reference} booking={b} onClick={() => setSelected(b)} />
          ))}
        </div>
      )}

      {/* Detail modal */}
      {selected && (
        <BookingDetailModal
          booking={selected}
          email={email}
          onClose={() => setSelected(null)}
          onRemoved={(ref) => {
            setBookings(prev => prev.filter(x => x.reference !== ref));
            setSelected(null);
          }}
        />
      )}
    </div>
  );
}
