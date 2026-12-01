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
function getToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function bookingCategory(b) {
  if (b.status === 'cancelled') return 'cancelled';
  if (new Date(b.check_out) < getToday()) return 'past';
  if (b.status === 'pending') return 'pending';
  return 'upcoming';
}

/* ─── status config ─── */
const STATUS_CFG = {
  confirmed:  { dot: '#10B981', strip: '#10B981', bg: '#ECFDF5', text: '#065F46', label: 'Confirmed'    },
  pending:    { dot: '#F59E0B', strip: '#F59E0B', bg: '#FFFBEB', text: '#92400E', label: 'Pending'      },
  cancelled:  { dot: '#EF4444', strip: '#EF4444', bg: '#FEF2F2', text: '#991B1B', label: 'Cancelled'    },
  checked_in: { dot: '#3B82F6', strip: '#3B82F6', bg: '#EFF6FF', text: '#1E40AF', label: 'Checked In'   },
};
const CAT_STRIP = { upcoming: '#10B981', pending: '#F59E0B', past: '#94A3B8', cancelled: '#EF4444' };

function StatusBadge({ status, small = false }) {
  const s = STATUS_CFG[status] || { dot: '#94A3B8', bg: '#F8FAFC', text: '#475569', label: status };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: small ? '3px 9px' : '5px 12px', borderRadius: 20, background: s.bg, color: s.text, fontSize: small ? '0.72rem' : '0.78rem', fontWeight: 700, letterSpacing: '0.03em', flexShrink: 0 }}>
      <span style={{ width: small ? 6 : 7, height: small ? 6 : 7, borderRadius: '50%', background: s.dot, flexShrink: 0 }} />
      {s.label}
    </span>
  );
}

function Chip({ icon, label, mono = false }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', background: '#F5EDD9', borderRadius: 20, fontSize: mono ? '0.78rem' : '0.8rem', fontWeight: 600, color: '#6B4F0F', fontFamily: mono ? 'monospace' : undefined, letterSpacing: mono ? '0.04em' : undefined }}>
      {icon}{label}
    </span>
  );
}

/* ─── icons ─── */
const refIcon   = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="6"/><path d="M9 2H5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-4"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="15" y2="16"/></svg>;
const guestIcon = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
const mealIcon  = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>;
const calIcon   = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>;
const trashIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>;
const chatIcon  = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>;
const closeIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6B4F0F" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;

/* ═══════════════════════════════════════════════════════════
   COMPACT ROW — shown in the list
═══════════════════════════════════════════════════════════ */
function BookingRow({ booking, onClick }) {
  const nights   = booking.nights ?? Math.round((new Date(booking.check_out) - new Date(booking.check_in)) / 86400000);
  const roomName = booking.room || booking.room_name || '—';
  const total    = booking.total ?? booking.total_price;
  const strip    = CAT_STRIP[bookingCategory(booking)] || '#94A3B8';
  const isCancelled = booking.status === 'cancelled';

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onClick()}
      onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 6px 24px rgba(45,31,10,0.13)'; e.currentTarget.style.borderColor = '#C4A97A'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 2px 10px rgba(45,31,10,0.06)'; e.currentTarget.style.borderColor = isCancelled ? '#FECACA' : '#E8DCC8'; e.currentTarget.style.transform = 'translateY(0)'; }}
      style={{
        display: 'flex', alignItems: 'stretch',
        background: '#FFFDF9',
        borderRadius: 14,
        border: `1.5px solid ${isCancelled ? '#FECACA' : '#E8DCC8'}`,
        overflow: 'hidden',
        cursor: 'pointer',
        transition: 'box-shadow 0.15s, border-color 0.15s, transform 0.15s',
        boxShadow: '0 2px 10px rgba(45,31,10,0.06)',
        opacity: isCancelled ? 0.75 : 1,
        outline: 'none',
      }}
    >
      {/* Left status stripe */}
      <div style={{ width: 5, background: strip, flexShrink: 0 }} />

      {/* Content */}
      <div style={{ flex: 1, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
        {/* Left: room + dates */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1rem', fontWeight: 700, color: '#2D1F0A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: 5 }}>
            {roomName}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <StatusBadge status={booking.status} small />
            <span style={{ fontSize: '0.78rem', color: '#8A7A6A', whiteSpace: 'nowrap' }}>
              {fmtDate(booking.check_in, { day: 'numeric', month: 'short' })}
              {' → '}
              {fmtDate(booking.check_out, { day: 'numeric', month: 'short', year: 'numeric' })}
              {' · '}
              {nights} night{nights !== 1 ? 's' : ''}
            </span>
          </div>
        </div>

        {/* Right: price + chevron */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {total != null && (
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#2D1F0A', letterSpacing: '-0.01em' }}>{fmtMoney(total, booking.currency)}</div>
            </div>
          )}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#C4A97A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18l6-6-6-6"/>
          </svg>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   DETAIL MODAL — shown when a row is clicked
═══════════════════════════════════════════════════════════ */
function BookingDetailModal({ booking, email, onClose, onRemoved }) {
  const [deleting, setDeleting]           = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const nights   = booking.nights ?? Math.round((new Date(booking.check_out) - new Date(booking.check_in)) / 86400000);
  const roomName = booking.room || booking.room_name || '—';
  const total    = booking.total ?? booking.total_price;
  const isCancelled = booking.status === 'cancelled';
  const isPending   = booking.status === 'pending';

  // Lock body scroll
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

  const mealLabel = { RO: 'Room only', BB: 'Bed & Breakfast', HB: 'Half Board', FB: 'Full Board' };

  return (
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(45,31,10,0.55)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px 16px', animation: 'fadeIn 0.18s ease-out' }}
    >
      <div style={{ background: '#FFFDF9', borderRadius: 22, width: '100%', maxWidth: 480, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 24px 60px rgba(45,31,10,0.3)', animation: 'msgIn 0.22s ease-out' }}>

        {/* ── Modal header ── */}
        <div style={{ position: 'sticky', top: 0, zIndex: 1, background: '#FFFDF9', padding: '18px 20px 14px', borderBottom: '1px solid #F0E8D8', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#8A7A6A', marginBottom: 4 }}>Booking Reference</div>
            <div style={{ fontFamily: 'monospace', fontSize: '1.15rem', fontWeight: 800, color: '#2D1F0A', letterSpacing: '0.08em' }}>{booking.reference}</div>
          </div>
          <button
            onClick={onClose}
            style={{ width: 36, height: 36, borderRadius: '50%', border: '1.5px solid #E0D5C5', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
          >
            {closeIcon}
          </button>
        </div>

        <div style={{ padding: '20px 20px 24px' }}>

          {/* Status + price row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap', gap: 10 }}>
            <StatusBadge status={booking.status} />
            {total != null && (
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#2D1F0A', letterSpacing: '-0.01em' }}>{fmtMoney(total, booking.currency)}</div>
                <div style={{ fontSize: '0.68rem', color: '#8A7A6A', marginTop: 1 }}>total incl. tax</div>
              </div>
            )}
          </div>

          {/* Room name */}
          <div style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.4rem', fontWeight: 700, color: '#2D1F0A', marginBottom: 3 }}>{roomName}</div>
          <div style={{ fontSize: '0.78rem', color: '#8A7A6A', marginBottom: 18 }}>Leisureville Sigiriya</div>

          {/* Pending notice */}
          {isPending && (
            <div style={{ marginBottom: 16, padding: '10px 14px', background: '#FFFBEB', borderRadius: 10, border: '1px solid #FDE68A', fontSize: '0.81rem', color: '#92400E', display: 'flex', alignItems: 'center', gap: 8 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              Our team will email you to confirm this booking shortly.
            </div>
          )}

          {/* Date journey */}
          <div style={{ display: 'flex', alignItems: 'stretch', background: '#FAF7F2', borderRadius: 14, overflow: 'hidden', marginBottom: 18 }}>
            <div style={{ flex: 1, padding: '14px 16px' }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 6 }}>Check-in</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#2D1F0A' }}>{fmtDate(booking.check_in, { day: 'numeric', month: 'short' })}</div>
              <div style={{ fontSize: '0.78rem', color: '#8A7A6A', marginTop: 2 }}>{fmtDate(booking.check_in, { year: 'numeric' })}</div>
              {booking.check_in_time && <div style={{ fontSize: '0.75rem', color: '#B8921C', fontWeight: 600, marginTop: 4 }}>From {booking.check_in_time}</div>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 14px', borderLeft: '1px dashed #DDD0BC', borderRight: '1px dashed #DDD0BC' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#C4A97A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#8B6914', marginTop: 6, whiteSpace: 'nowrap' }}>{nights} night{nights !== 1 ? 's' : ''}</div>
            </div>
            <div style={{ flex: 1, padding: '14px 16px', textAlign: 'right' }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8A7A6A', marginBottom: 6 }}>Check-out</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#2D1F0A' }}>{fmtDate(booking.check_out, { day: 'numeric', month: 'short' })}</div>
              <div style={{ fontSize: '0.78rem', color: '#8A7A6A', marginTop: 2 }}>{fmtDate(booking.check_out, { year: 'numeric' })}</div>
              {booking.check_out_time && <div style={{ fontSize: '0.75rem', color: '#B8921C', fontWeight: 600, marginTop: 4 }}>By {booking.check_out_time}</div>}
            </div>
          </div>

          {/* Detail chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 10px', paddingBottom: 16, borderBottom: '1px solid #F0E8D8', marginBottom: 16 }}>
            <Chip icon={refIcon} label={booking.reference} mono />
            {booking.adults != null && (
              <Chip icon={guestIcon} label={`${booking.adults} adult${booking.adults > 1 ? 's' : ''}${booking.children ? ` + ${booking.children} child${booking.children > 1 ? 'ren' : ''}` : ''}`} />
            )}
            {booking.meal_plan && <Chip icon={mealIcon} label={mealLabel[booking.meal_plan] || booking.meal_plan} />}
            {booking.created_at && <Chip icon={calIcon} label={`Booked ${fmtDate(booking.created_at)}`} />}
          </div>

          {/* Special requests */}
          {booking.special_requests && (
            <div style={{ marginBottom: 18, padding: '10px 14px', background: '#FDF8EE', borderRadius: 10, fontSize: '0.83rem', color: '#6B5D4F', borderLeft: '3px solid #D4A843', lineHeight: 1.6 }}>
              <span style={{ fontWeight: 700, color: '#8B6914', display: 'block', marginBottom: 2, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Special requests</span>
              {booking.special_requests}
            </div>
          )}

          {/* Action */}
          {isCancelled ? (
            !confirmDelete ? (
              <button
                onClick={() => setConfirmDelete(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 18px', border: '1.5px solid #FECACA', borderRadius: 10, background: '#FFF5F5', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, color: '#991B1B' }}
              >
                {trashIcon} Remove from list
              </button>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: '#FEF2F2', borderRadius: 12, border: '1px solid #FECACA', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', color: '#7F1D1D', flex: 1 }}>Remove this cancelled booking?</span>
                <button onClick={handleDelete} disabled={deleting} style={{ padding: '7px 16px', background: '#DC2626', border: 'none', borderRadius: 8, fontSize: '0.8rem', fontWeight: 700, color: '#fff', cursor: deleting ? 'default' : 'pointer', opacity: deleting ? 0.7 : 1 }}>
                  {deleting ? 'Removing…' : 'Yes, remove'}
                </button>
                <button onClick={() => setConfirmDelete(false)} disabled={deleting} style={{ padding: '7px 14px', background: '#fff', border: '1px solid #E0D5C5', borderRadius: 8, fontSize: '0.8rem', fontWeight: 600, color: '#6B4F0F', cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
            )
          ) : (
            <button
              onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('openChatWidget', { detail: { message: `I have a question about my booking ${booking.reference} (email: ${email})` } })); }}
              style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '13px 20px', border: 'none', borderRadius: 12, background: 'linear-gradient(135deg, #2D1F0A, #5C3D1E)', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600, color: '#fff', letterSpacing: '0.01em' }}
              onMouseEnter={e => e.currentTarget.style.opacity = '0.88'}
              onMouseLeave={e => e.currentTarget.style.opacity = '1'}
            >
              {chatIcon} Need help with this booking?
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
  { key: 'all',       label: 'All',       color: '#2D1F0A' },
  { key: 'upcoming',  label: 'Upcoming',  color: '#065F46' },
  { key: 'pending',   label: 'Pending',   color: '#92400E' },
  { key: 'past',      label: 'Past',      color: '#1E3A5F' },
  { key: 'cancelled', label: 'Cancelled', color: '#7F1D1D' },
];

const TAB_EMPTY = {
  all:       { icon: '📋', title: 'No bookings yet',       desc: "You haven't made any reservations yet. Chat with our concierge to book your stay." },
  upcoming:  { icon: '🏨', title: 'No upcoming stays',     desc: 'You have no confirmed upcoming reservations. Ready to plan your next escape?' },
  pending:   { icon: '⏳', title: 'No pending bookings',   desc: 'All your bookings have been confirmed. Nothing is waiting for review.' },
  past:      { icon: '🗓️', title: 'No past stays',         desc: "Your stay history will appear here after you've checked out." },
  cancelled: { icon: '🚫', title: 'No cancelled bookings', desc: 'None of your reservations have been cancelled.' },
};

function FilterTabs({ tabs, active, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, marginBottom: 20, scrollbarWidth: 'none' }}>
      {tabs.map(t => {
        const on = t.key === active;
        return (
          <button key={t.key} onClick={() => onChange(t.key)} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 16px', borderRadius: 20, border: `1.5px solid ${on ? t.color : '#E0D5C5'}`, background: on ? t.color : '#FFFDF9', color: on ? '#fff' : '#6B4F0F', fontSize: '0.83rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, transition: 'all 0.15s' }}>
            {t.label}
            <span style={{ minWidth: 20, padding: '1px 6px', borderRadius: 10, background: on ? 'rgba(255,255,255,0.22)' : '#F0E4C8', color: on ? '#fff' : '#8B6914', fontSize: '0.74rem', fontWeight: 700 }}>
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
  return (
    <div style={{ textAlign: 'center', padding: '32px 16px' }}>
      <div style={{ fontSize: '2.5rem', marginBottom: 14 }}>{e.icon}</div>
      <h3 style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.2rem', fontWeight: 700, color: '#2D1F0A', margin: '0 0 10px' }}>{e.title}</h3>
      <p style={{ fontSize: '0.88rem', color: '#8A7A6A', lineHeight: 1.7, margin: 0, maxWidth: 320, marginLeft: 'auto', marginRight: 'auto' }}>{e.desc}</p>
      {(tabKey === 'all' || tabKey === 'upcoming') && (
        <button onClick={() => window.dispatchEvent(new CustomEvent('openChatWidget'))} style={{ marginTop: 20, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 20px', border: 'none', borderRadius: 12, background: 'linear-gradient(135deg, #2D1F0A, #5C3D1E)', color: '#fff', fontSize: '0.88rem', fontWeight: 600, cursor: 'pointer' }}>
          {chatIcon} Chat with concierge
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
  const [bookings, setBookings]         = useState(null);
  const [lastUpdated, setLastUpdated]   = useState(null);
  const [refreshing, setRefreshing]     = useState(false);
  const [activeTab, setActiveTab]       = useState('all');
  const [selected, setSelected]         = useState(null);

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

  if (bookings === null) {
    return (
      <div style={{ maxWidth: 480, margin: '0 auto', textAlign: 'center', padding: '40px 0' }}>
        <div style={{ width: 36, height: 36, border: '3px solid #E8DCC8', borderTopColor: '#8B6914', borderRadius: '50%', margin: '0 auto 16px', animation: 'spin 0.8s linear infinite' }} />
        <p style={{ fontSize: '0.9rem', color: '#8A7A6A' }}>Loading your bookings…</p>
      </div>
    );
  }

  if (bookings.length === 0) {
    return (
      <div style={{ maxWidth: 480, margin: '0 auto', textAlign: 'center', padding: '20px 0' }}>
        <div style={{ width: 72, height: 72, borderRadius: '50%', background: '#F5EDD9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        </div>
        <h2 style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.4rem', fontWeight: 700, color: '#2D1F0A', margin: '0 0 10px' }}>No bookings yet</h2>
        <p style={{ fontSize: '0.9rem', color: '#8A7A6A', lineHeight: 1.7, margin: '0 0 28px' }}>
          You haven't made any reservations yet. Chat with our concierge to check availability and book your stay.
        </p>
        <MyBookingSignIn mode="chat" />
      </div>
    );
  }

  // Per-tab counts
  const counts = { all: bookings.length, upcoming: 0, pending: 0, past: 0, cancelled: 0 };
  bookings.forEach(b => { const c = bookingCategory(b); if (counts[c] != null) counts[c]++; });
  const tabs = TAB_CONFIG.map(t => ({ ...t, count: counts[t.key] ?? 0 }));

  const visible = activeTab === 'all' ? bookings : bookings.filter(b => bookingCategory(b) === activeTab);

  return (
    <div style={{ maxWidth: 640, margin: '0 auto' }}>
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap', gap: 8 }}>
        <p style={{ fontSize: '0.82rem', color: '#8A7A6A', margin: 0 }}>
          {lastUpdated && <>Updated {lastUpdated.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</>}
        </p>
        <button
          onClick={() => fetchBookings(true)}
          disabled={refreshing}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 14px', border: '1.5px solid #E0D5C5', borderRadius: 8, background: '#fff', cursor: refreshing ? 'default' : 'pointer', fontSize: '0.82rem', fontWeight: 600, color: '#6B4F0F', opacity: refreshing ? 0.6 : 1 }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: refreshing ? 'spin 0.8s linear infinite' : 'none' }}><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {/* Filter tabs */}
      <FilterTabs tabs={tabs} active={activeTab} onChange={setActiveTab} />

      {/* Rows */}
      {visible.length === 0 ? (
        <TabEmptyState tabKey={activeTab} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visible.map(b => (
            <BookingRow key={b.reference} booking={b} onClick={() => setSelected(b)} />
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
