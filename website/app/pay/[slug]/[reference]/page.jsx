'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';

export default function PayPage() {
  const { slug, reference } = useParams();
  const [data, setData]     = useState(null);
  const [error, setError]   = useState(null);
  const formRef             = useRef(null);

  useEffect(() => {
    if (!slug || !reference) return;
    fetch(`/api/properties/${slug}/bookings/${reference}/pay`)
      .then(r => r.ok ? r.json() : r.json().then(e => Promise.reject(e.detail || 'Error')))
      .then(setData)
      .catch(msg => setError(typeof msg === 'string' ? msg : 'Unable to load payment details.'));
  }, [slug, reference]);

  function pay() {
    // Store token in sessionStorage so the return page can confirm server-side
    // (PayHere sandbox IPN is unreliable; this is the fallback)
    if (data?.confirm_token) {
      try {
        sessionStorage.setItem('ph_confirm', JSON.stringify({
          slug, reference, token: data.confirm_token,
        }));
      } catch (_) {}
    }
    formRef.current?.submit();
  }

  const payUrl = data?.sandbox
    ? 'https://sandbox.payhere.lk/pay/checkout'
    : 'https://www.payhere.lk/pay/checkout';

  const HIDDEN = ['sandbox', 'confirm_token'];

  return (
    <div style={styles.page}>
      <div style={styles.card}>

        {/* Header */}
        <div style={styles.header}>
          <div style={styles.logo}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
          </div>
          <h1 style={styles.title}>Complete Payment</h1>
          <p style={styles.sub}>Secure checkout via PayHere</p>
        </div>

        {/* Body */}
        {!data && !error && (
          <div style={styles.loading}>
            <span style={styles.spinner}/>
            Loading booking details…
          </div>
        )}

        {error && (
          <div style={styles.errorBox}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            {error}
          </div>
        )}

        {data && (
          <>
            {/* Booking summary */}
            <div style={styles.summary}>
              <div style={styles.summaryRow}>
                <span style={styles.summaryLabel}>Booking</span>
                <span style={styles.summaryVal}>{data.order_id}</span>
              </div>
              <div style={styles.summaryRow}>
                <span style={styles.summaryLabel}>Guest</span>
                <span style={styles.summaryVal}>{data.first_name} {data.last_name !== '.' ? data.last_name : ''}</span>
              </div>
              <div style={styles.summaryRow}>
                <span style={styles.summaryLabel}>Description</span>
                <span style={styles.summaryVal}>{data.items}</span>
              </div>
              <div style={styles.summaryDivider}/>
              <div style={styles.summaryRow}>
                <span style={{ ...styles.summaryLabel, fontWeight: 700, color: '#2D1F0A' }}>Total</span>
                <span style={styles.amount}>{data.currency} {Number(data.amount).toLocaleString()}</span>
              </div>
            </div>

            {/* Hidden PayHere form */}
            <form ref={formRef} method="POST" action={payUrl} style={{ display: 'none' }}>
              {Object.entries(data)
                .filter(([k]) => !HIDDEN.includes(k))
                .map(([k, v]) => (
                  <input key={k} type="hidden" name={k} value={v ?? ''} />
                ))}
            </form>

            {/* Pay button */}
            <button onClick={pay} style={styles.payBtn}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
              Pay {data.currency} {Number(data.amount).toLocaleString()}
            </button>

            {data.sandbox && (
              <p style={styles.sandboxNote}>⚠️ Sandbox mode — no real payment will be charged</p>
            )}

            <p style={styles.secureNote}>
              🔒 Payments are processed securely by PayHere. We never store your card details.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100dvh',
    background: '#FAF7F2',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px 16px',
    fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
  },
  card: {
    background: '#fff',
    borderRadius: 20,
    boxShadow: '0 8px 40px rgba(45,31,10,0.12)',
    border: '1px solid #E8DCC8',
    width: '100%',
    maxWidth: 420,
    overflow: 'hidden',
  },
  header: {
    background: 'linear-gradient(135deg, #2D1F0A 0%, #4A3010 100%)',
    padding: '28px 24px 24px',
    textAlign: 'center',
  },
  logo: {
    width: 52,
    height: 52,
    borderRadius: '50%',
    background: 'rgba(212,168,67,0.2)',
    border: '1.5px solid rgba(212,168,67,0.4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 12px',
  },
  title: {
    margin: 0,
    fontSize: '1.25rem',
    fontWeight: 700,
    color: '#F5EDD8',
    letterSpacing: '-0.02em',
  },
  sub: {
    margin: '4px 0 0',
    fontSize: '0.8rem',
    color: 'rgba(245,237,216,0.65)',
  },
  loading: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '32px 24px',
    color: '#8A7A6A',
    fontSize: '0.9rem',
    justifyContent: 'center',
  },
  spinner: {
    width: 18,
    height: 18,
    borderRadius: '50%',
    border: '2.5px solid #E8DCC8',
    borderTopColor: '#8B6914',
    animation: 'spin 0.8s linear infinite',
    display: 'inline-block',
    flexShrink: 0,
  },
  errorBox: {
    margin: '20px 24px',
    background: '#FEF2F2',
    border: '1px solid #FECACA',
    borderRadius: 10,
    padding: '12px 16px',
    color: '#DC2626',
    fontSize: '0.88rem',
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  summary: {
    padding: '20px 24px 0',
  },
  summaryRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    padding: '6px 0',
    gap: 12,
  },
  summaryLabel: {
    fontSize: '0.82rem',
    color: '#8A7A6A',
    flexShrink: 0,
  },
  summaryVal: {
    fontSize: '0.88rem',
    color: '#2D1F0A',
    fontWeight: 500,
    textAlign: 'right',
  },
  summaryDivider: {
    height: 1,
    background: '#E8DCC8',
    margin: '10px 0',
  },
  amount: {
    fontSize: '1.2rem',
    fontWeight: 700,
    color: '#8B6914',
    letterSpacing: '-0.02em',
  },
  payBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: 'calc(100% - 48px)',
    margin: '20px 24px 0',
    padding: '14px 20px',
    background: 'linear-gradient(135deg, #8B6914 0%, #C49A28 100%)',
    color: '#fff',
    border: 'none',
    borderRadius: 12,
    fontSize: '1rem',
    fontWeight: 700,
    cursor: 'pointer',
    letterSpacing: '-0.01em',
    boxShadow: '0 4px 16px rgba(139,105,20,0.35)',
  },
  sandboxNote: {
    textAlign: 'center',
    fontSize: '0.75rem',
    color: '#D97706',
    margin: '10px 24px 0',
  },
  secureNote: {
    textAlign: 'center',
    fontSize: '0.72rem',
    color: '#94A3B8',
    margin: '12px 24px 20px',
    lineHeight: 1.5,
  },
};
