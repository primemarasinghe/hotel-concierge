'use client';
import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import MyBookingList from '../../components/MyBookingList';

const EMAIL_KEY = 'lv_guest_email';

export default function MyBookingPage() {
  const { data: session, status } = useSession();
  const [guestEmail, setGuestEmail] = useState(null);
  const [input,      setInput]      = useState('');
  const [err,        setErr]        = useState('');
  const [ready,      setReady]      = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(EMAIL_KEY);
    if (saved) { setGuestEmail(saved); setInput(saved); }
    setReady(true);
  }, []);

  function handleSubmit(e) {
    e.preventDefault();
    const val = input.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
      setErr('Please enter a valid email address.');
      return;
    }
    localStorage.setItem(EMAIL_KEY, val);
    setGuestEmail(val);
  }

  const displayEmail = status === 'authenticated' ? session.user?.email : guestEmail;

  return (
    <>
      {/* Hero */}
      <div style={{
        paddingTop: 100, paddingBottom: 48,
        background: 'linear-gradient(160deg, #1A0F02 0%, #2D1F0A 40%, #5C3D1E 80%, #8B6914 100%)',
        textAlign: 'center',
        position: 'relative',
        overflow: 'hidden',
      }}>
        <div style={{ position: 'absolute', top: -60, right: -60, width: 240, height: 240, borderRadius: '50%', background: 'rgba(212,168,67,0.08)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: -40, left: -40, width: 180, height: 180, borderRadius: '50%', background: 'rgba(255,255,255,0.04)', pointerEvents: 'none' }} />
        <div style={{ maxWidth: 540, margin: '0 auto', padding: '0 24px', position: 'relative', zIndex: 1 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 14px', background: 'rgba(212,168,67,0.18)', borderRadius: 20, border: '1px solid rgba(212,168,67,0.3)', marginBottom: 14 }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="#D4A843" stroke="none"><rect x="3" y="4" width="18" height="18" rx="2"/></svg>
            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#D4A843', letterSpacing: '0.15em', textTransform: 'uppercase' }}>My Reservations</span>
          </div>
          <h1 style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: 'clamp(2rem, 5vw, 2.8rem)', fontWeight: 700, color: '#FFFFFF', margin: '0 0 12px', textShadow: '0 2px 12px rgba(0,0,0,0.3)' }}>
            Your Bookings
          </h1>
          {status === 'authenticated' && session.user && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', background: 'rgba(255,255,255,0.1)', borderRadius: 20, border: '1px solid rgba(255,255,255,0.15)' }}>
              {session.user.image ? (
                <img src={session.user.image} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
              ) : (
                <div style={{ width: 20, height: 20, borderRadius: '50%', background: '#D4A843', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.65rem', fontWeight: 700, color: '#2D1F0A' }}>
                  {(session.user.name ?? 'U')[0].toUpperCase()}
                </div>
              )}
              <span style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.8)', fontWeight: 500 }}>
                {session.user.name ?? session.user.email}
              </span>
            </div>
          )}
          {status !== 'authenticated' && guestEmail && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', background: 'rgba(255,255,255,0.1)', borderRadius: 20, border: '1px solid rgba(255,255,255,0.15)' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                <polyline points="22,6 12,13 2,6"/>
              </svg>
              <span style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.8)', fontWeight: 500 }}>{guestEmail}</span>
              <button
                onClick={() => { setGuestEmail(null); setInput(''); localStorage.removeItem(EMAIL_KEY); }}
                style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', fontSize: '0.75rem', padding: 0, lineHeight: 1 }}
                title="Change email"
              >
                ✕
              </button>
            </div>
          )}
          {!displayEmail && ready && (
            <p style={{ fontSize: '0.95rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.7, margin: 0 }}>
              Enter your booking email to view and manage your reservations.
            </p>
          )}
        </div>
      </div>

      <div style={{ background: '#FAF7F2', padding: '40px 24px 100px' }}>
        {!ready || status === 'loading' ? (
          <div style={{ maxWidth: 480, margin: '0 auto', textAlign: 'center', padding: '40px 0' }}>
            <div style={{ width: 36, height: 36, border: '3px solid #E8DCC8', borderTopColor: '#8B6914', borderRadius: '50%', margin: '0 auto 16px', animation: 'spin 0.8s linear infinite' }} />
            <p style={{ fontSize: '0.9rem', color: '#8A7A6A' }}>Loading…</p>
          </div>
        ) : displayEmail ? (
          <MyBookingList email={displayEmail} />
        ) : (
          <div style={{ maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
            <div style={{ background: '#fff', borderRadius: 20, boxShadow: '0 4px 32px rgba(45,31,10,0.10)', padding: '44px 36px' }}>
              <div style={{ width: 60, height: 60, borderRadius: '50%', background: '#F5EDD9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                  <polyline points="22,6 12,13 2,6"/>
                </svg>
              </div>
              <h2 style={{ fontFamily: '"Playfair Display", Georgia, serif', fontSize: '1.5rem', fontWeight: 700, color: '#2D1F0A', margin: '0 0 8px' }}>Find your bookings</h2>
              <p style={{ fontSize: '0.88rem', color: '#6B7280', lineHeight: 1.6, margin: '0 0 28px' }}>
                Enter the email address you used when booking to view your reservations.
              </p>
              <form onSubmit={handleSubmit}>
                <input
                  type="email"
                  autoComplete="email"
                  value={input}
                  onChange={e => { setInput(e.target.value); setErr(''); }}
                  placeholder="you@example.com"
                  autoFocus
                  style={{
                    width: '100%', boxSizing: 'border-box',
                    padding: '13px 16px',
                    border: `1.5px solid ${err ? '#F87171' : '#E0D5C5'}`,
                    borderRadius: 10, fontSize: '0.95rem', outline: 'none',
                    color: '#2D1F0A', marginBottom: err ? 6 : 16, fontFamily: 'inherit',
                  }}
                  onFocus={e => !err && (e.target.style.borderColor = '#8B6914')}
                  onBlur={e => !err && (e.target.style.borderColor = '#E0D5C5')}
                />
                {err && <p style={{ fontSize: '0.78rem', color: '#DC2626', margin: '0 0 12px', textAlign: 'left' }}>{err}</p>}
                <button
                  type="submit"
                  style={{
                    width: '100%', padding: '13px 20px',
                    background: 'linear-gradient(135deg, #2D1F0A, #5C3D1E)',
                    color: '#fff', border: 'none', borderRadius: 10,
                    fontSize: '0.95rem', fontWeight: 600, cursor: 'pointer',
                  }}
                  onMouseEnter={e => e.currentTarget.style.opacity = '0.88'}
                  onMouseLeave={e => e.currentTarget.style.opacity = '1'}
                >
                  View my bookings
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
