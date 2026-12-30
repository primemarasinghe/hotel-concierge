'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';

export default function PayPage() {
  const { slug, reference } = useParams();
  const [data, setData]       = useState(null);
  const [error, setError]     = useState(null);
  const [section, setSection] = useState('payhere'); // 'payhere' | 'bank'
  const formRef               = useRef(null);

  // Bank transfer upload state
  const [file, setFile]           = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded]   = useState(false);
  const [uploadErr, setUploadErr] = useState(null);
  const fileRef                   = useRef(null);

  useEffect(() => {
    if (!slug || !reference) return;
    fetch(`/api/properties/${slug}/bookings/${reference}/pay`)
      .then(r => r.ok ? r.json() : r.json().then(e => Promise.reject(e.detail || 'Error')))
      .then(d => {
        setData(d);
        // Default to bank transfer if PayHere not configured
        if (!d.has_payhere && d.has_bank_transfer) setSection('bank');
        // If receipt already uploaded, show bank tab
        if (d.receipt_uploaded) { setSection('bank'); setUploaded(true); }
      })
      .catch(msg => setError(typeof msg === 'string' ? msg : 'Unable to load payment details.'));
  }, [slug, reference]);

  function pay() {
    if (data?.confirm_token) {
      try {
        sessionStorage.setItem('ph_confirm', JSON.stringify({ slug, reference, token: data.confirm_token }));
      } catch (_) {}
    }
    formRef.current?.submit();
  }

  async function uploadReceipt() {
    if (!file) return;
    setUploading(true);
    setUploadErr(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/properties/${slug}/bookings/${reference}/receipt`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.detail || 'Upload failed');
      }
      setUploaded(true);
      setFile(null);
    } catch (e) {
      setUploadErr(e.message || 'Upload failed — please try again.');
    } finally {
      setUploading(false);
    }
  }

  const payUrl = data?.sandbox
    ? 'https://sandbox.payhere.lk/pay/checkout'
    : 'https://www.payhere.lk/pay/checkout';

  const HIDDEN = ['sandbox', 'confirm_token', 'has_payhere', 'has_bank_transfer',
                  'bank_transfer', 'receipt_uploaded', 'property_name'];

  const bt = data?.bank_transfer || {};
  const showTabs = data?.has_payhere && data?.has_bank_transfer;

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
          <p style={styles.sub}>{data?.property_name || 'Secure checkout'}</p>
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
            {data.has_payhere && (
              <form ref={formRef} method="POST" action={payUrl} style={{ display: 'none' }}>
                {Object.entries(data)
                  .filter(([k]) => !HIDDEN.includes(k))
                  .map(([k, v]) => (
                    <input key={k} type="hidden" name={k} value={v ?? ''} />
                  ))}
              </form>
            )}

            {/* Payment method tabs */}
            {showTabs && (
              <div style={styles.tabs}>
                <button
                  style={{ ...styles.tab, ...(section === 'payhere' ? styles.tabActive : {}) }}
                  onClick={() => setSection('payhere')}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
                  Card / Online
                </button>
                <button
                  style={{ ...styles.tab, ...(section === 'bank' ? styles.tabActive : {}) }}
                  onClick={() => setSection('bank')}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 10v11M12 10v11M16 10v11"/></svg>
                  Bank Transfer
                </button>
              </div>
            )}

            {/* PayHere section */}
            {section === 'payhere' && data.has_payhere && (
              <div style={styles.section}>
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
              </div>
            )}

            {/* Bank transfer section */}
            {section === 'bank' && data.has_bank_transfer && (
              <div style={styles.section}>
                <div style={styles.bankBox}>
                  <p style={styles.bankTitle}>Bank Transfer Details</p>
                  <p style={styles.bankInstr}>
                    Please transfer the exact amount to the account below and upload your receipt.
                  </p>
                  <div style={styles.bankGrid}>
                    {bt.bank           && <><span style={styles.bankLabel}>Bank</span><span style={styles.bankVal}>{bt.bank}</span></>}
                    {bt.branch         && <><span style={styles.bankLabel}>Branch</span><span style={styles.bankVal}>{bt.branch}</span></>}
                    {bt.account_name   && <><span style={styles.bankLabel}>Account Name</span><span style={styles.bankVal}>{bt.account_name}</span></>}
                    {bt.account_number && <><span style={styles.bankLabel}>Account No.</span><span style={styles.bankVal}><strong>{bt.account_number}</strong></span></>}
                    {bt.swift          && <><span style={styles.bankLabel}>SWIFT / BIC</span><span style={styles.bankVal}>{bt.swift}</span></>}
                    <span style={styles.bankLabel}>Reference</span><span style={styles.bankVal}><strong>{reference}</strong></span>
                    <span style={styles.bankLabel}>Amount</span><span style={styles.bankVal}><strong style={{ color: '#8B6914' }}>{data.currency} {Number(data.amount).toLocaleString()}</strong></span>
                  </div>
                </div>

                {/* Receipt upload */}
                {uploaded ? (
                  <div style={styles.uploadedBox}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                    <div>
                      <p style={styles.uploadedTitle}>Receipt uploaded successfully</p>
                      <p style={styles.uploadedSub}>Our team will verify your payment and confirm your booking shortly.</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <p style={styles.uploadLabel}>Upload your payment receipt</p>
                    <div
                      style={{ ...styles.dropzone, ...(file ? styles.dropzoneActive : {}) }}
                      onClick={() => fileRef.current?.click()}
                      onDragOver={e => { e.preventDefault(); }}
                      onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}
                    >
                      {file ? (
                        <span style={styles.fileName}>{file.name}</span>
                      ) : (
                        <>
                          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8A7A6A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                          <span style={styles.dropText}>Tap to select or drop file here</span>
                          <span style={styles.dropHint}>JPEG, PNG, PDF — max 10 MB</span>
                        </>
                      )}
                      <input ref={fileRef} type="file" accept="image/*,.pdf" style={{ display: 'none' }}
                        onChange={e => { const f = e.target.files?.[0]; if (f) setFile(f); }} />
                    </div>
                    {uploadErr && (
                      <div style={styles.uploadError}>{uploadErr}</div>
                    )}
                    <button
                      style={{ ...styles.payBtn, ...((!file || uploading) ? styles.payBtnDisabled : {}) }}
                      onClick={uploadReceipt}
                      disabled={!file || uploading}
                    >
                      {uploading
                        ? <><span style={styles.spinner}/> Uploading…</>
                        : <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg> Submit Receipt</>
                      }
                    </button>
                  </>
                )}
              </div>
            )}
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
    maxWidth: 440,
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
  tabs: {
    display: 'flex',
    margin: '16px 24px 0',
    border: '1px solid #E8DCC8',
    borderRadius: 10,
    overflow: 'hidden',
  },
  tab: {
    flex: 1,
    padding: '10px 12px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    fontSize: '0.83rem',
    fontWeight: 500,
    color: '#8A7A6A',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  tabActive: {
    background: '#2D1F0A',
    color: '#F5EDD8',
    fontWeight: 600,
  },
  section: {
    padding: '16px 24px 24px',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  payBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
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
  payBtnDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
    boxShadow: 'none',
  },
  sandboxNote: {
    textAlign: 'center',
    fontSize: '0.75rem',
    color: '#D97706',
    margin: 0,
  },
  secureNote: {
    textAlign: 'center',
    fontSize: '0.72rem',
    color: '#94A3B8',
    margin: 0,
    lineHeight: 1.5,
  },
  bankBox: {
    background: '#FAFAF7',
    border: '1px solid #E8DCC8',
    borderRadius: 12,
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  bankTitle: {
    margin: 0,
    fontWeight: 700,
    fontSize: '0.9rem',
    color: '#2D1F0A',
  },
  bankInstr: {
    margin: 0,
    fontSize: '0.8rem',
    color: '#8A7A6A',
    lineHeight: 1.5,
  },
  bankGrid: {
    display: 'grid',
    gridTemplateColumns: 'auto 1fr',
    gap: '7px 16px',
    alignItems: 'baseline',
  },
  bankLabel: {
    fontSize: '0.75rem',
    color: '#8A7A6A',
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  bankVal: {
    fontSize: '0.88rem',
    color: '#2D1F0A',
    wordBreak: 'break-all',
  },
  uploadLabel: {
    margin: 0,
    fontWeight: 600,
    fontSize: '0.85rem',
    color: '#2D1F0A',
  },
  dropzone: {
    border: '2px dashed #E8DCC8',
    borderRadius: 12,
    padding: '20px 16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
    cursor: 'pointer',
    transition: 'border-color 0.15s, background 0.15s',
    background: '#FAFAF7',
  },
  dropzoneActive: {
    borderColor: '#8B6914',
    background: '#FDF9EF',
  },
  dropText: {
    fontSize: '0.85rem',
    color: '#2D1F0A',
    fontWeight: 500,
  },
  dropHint: {
    fontSize: '0.75rem',
    color: '#8A7A6A',
  },
  fileName: {
    fontSize: '0.85rem',
    color: '#2D1F0A',
    fontWeight: 600,
    wordBreak: 'break-all',
    textAlign: 'center',
  },
  uploadError: {
    background: '#FEF2F2',
    border: '1px solid #FECACA',
    borderRadius: 8,
    padding: '8px 12px',
    color: '#DC2626',
    fontSize: '0.82rem',
  },
  uploadedBox: {
    background: '#F0FDF4',
    border: '1px solid #BBF7D0',
    borderRadius: 12,
    padding: '16px',
    display: 'flex',
    alignItems: 'flex-start',
    gap: 12,
  },
  uploadedTitle: {
    margin: '0 0 4px',
    fontWeight: 700,
    fontSize: '0.9rem',
    color: '#059669',
  },
  uploadedSub: {
    margin: 0,
    fontSize: '0.8rem',
    color: '#065F46',
    lineHeight: 1.5,
  },
};
