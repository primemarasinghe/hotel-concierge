'use client';
import { signIn } from 'next-auth/react';
import { useState } from 'react';

export default function AdminLoginGate({ unauthorized = false }) {
  const [email,       setEmail]       = useState('');
  const [password,    setPassword]    = useState('');
  const [showPw,      setShowPw]      = useState(false);
  const [credErr,     setCredErr]     = useState('');
  const [credLoading, setCredLoading] = useState(false);
  const [gLoading,    setGLoading]    = useState(false);

  async function handleCredentials(e) {
    e.preventDefault();
    if (!email || !password) { setCredErr('Please enter your email and password.'); return; }
    setCredErr('');
    setCredLoading(true);
    const res = await signIn('credentials', { email, password, redirect: false });
    if (res?.ok) {
      window.location.href = '/admin';
    } else {
      setCredErr('Invalid email or password.');
      setCredLoading(false);
    }
  }

  function handleGoogle() {
    setGLoading(true);
    signIn('google', { callbackUrl: '/admin' }, { prompt: 'select_account' });
  }

  return (
    <>
      <style>{`
        @keyframes alg-fadeUp {
          from { opacity: 0; transform: translateY(24px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes alg-fadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes alg-pulse {
          0%, 100% { box-shadow: 0 0 0 0   rgba(212,168,67,0.4); }
          50%       { box-shadow: 0 0 0 10px rgba(212,168,67,0); }
        }
        @keyframes alg-shake {
          0%,100% { transform: translateX(0); }
          20%      { transform: translateX(-6px); }
          40%      { transform: translateX(6px); }
          60%      { transform: translateX(-4px); }
          80%      { transform: translateX(4px); }
        }
        @keyframes alg-spin {
          to { transform: rotate(360deg); }
        }
        @keyframes alg-orb {
          0%,100% { transform: translate(0,0); }
          40%      { transform: translate(30px,-40px); }
          70%      { transform: translate(-20px,25px); }
        }
        .alg-wrap {
          display: flex; min-height: 100dvh;
          font-family: var(--ui, system-ui, sans-serif);
        }
        /* LEFT panel */
        .alg-left {
          flex: 1;
          position: relative;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          padding: 48px;
          animation: alg-fadeIn 0.8s ease both;
        }
        .alg-left-img {
          position: absolute; inset: 0;
          background: url('/images/sigiriya-hero.png') center/cover no-repeat;
        }
        .alg-left-overlay {
          position: absolute; inset: 0;
          background: linear-gradient(to top, rgba(5,15,8,0.92) 0%, rgba(5,15,8,0.55) 50%, rgba(5,15,8,0.3) 100%);
        }
        .alg-left-content { position: relative; z-index: 1; }
        .alg-badge {
          display: inline-flex; align-items: center; gap: 7px;
          background: rgba(212,168,67,0.14);
          border: 1px solid rgba(212,168,67,0.3);
          border-radius: 100px;
          padding: 5px 14px;
          font-size: 0.72rem; font-weight: 700;
          letter-spacing: 0.14em; text-transform: uppercase;
          color: #D4A843; margin-bottom: 20px;
        }
        .alg-left h2 {
          font-family: "Playfair Display", Georgia, serif;
          font-size: clamp(2rem, 3vw, 2.9rem);
          font-weight: 700; color: #fff;
          margin: 0 0 14px; line-height: 1.18;
          letter-spacing: -0.02em;
        }
        .alg-left p {
          color: rgba(255,255,255,0.55);
          font-size: 0.95rem; line-height: 1.65;
          max-width: 380px; margin: 0 0 32px;
        }
        .alg-stats {
          display: flex; gap: 32px;
          border-top: 1px solid rgba(255,255,255,0.1);
          padding-top: 24px;
        }
        .alg-stat-val {
          font-family: "Playfair Display", Georgia, serif;
          font-size: 1.5rem; font-weight: 700; color: #D4A843;
        }
        .alg-stat-label {
          font-size: 0.75rem; color: rgba(255,255,255,0.4);
          letter-spacing: 0.05em; margin-top: 2px;
        }
        /* RIGHT panel */
        .alg-right {
          width: 460px; flex-shrink: 0;
          background: #0A1510;
          display: flex; align-items: center; justify-content: center;
          padding: 48px 44px;
          position: relative; overflow: hidden;
        }
        .alg-right-orb {
          position: absolute; border-radius: 50%; pointer-events: none;
          animation: alg-orb 20s ease-in-out infinite;
        }
        .alg-form-wrap {
          width: 100%; max-width: 340px;
          position: relative; z-index: 1;
          animation: alg-fadeUp 0.55s cubic-bezier(0.22,1,0.36,1) 0.15s both;
        }
        .alg-logo {
          width: 56px; height: 56px;
          background: linear-gradient(135deg, rgba(212,168,67,0.2), rgba(212,168,67,0.07));
          border: 1px solid rgba(212,168,67,0.25);
          border-radius: 15px;
          display: flex; align-items: center; justify-content: center;
          margin: 0 0 24px;
          animation: alg-pulse 3s ease-in-out 1s infinite;
        }
        .alg-form-wrap h1 {
          font-family: "Playfair Display", Georgia, serif;
          font-size: 1.55rem; font-weight: 700;
          color: #fff; margin: 0 0 6px;
          letter-spacing: -0.01em;
        }
        .alg-form-wrap > p {
          color: rgba(255,255,255,0.35);
          font-size: 0.84rem; line-height: 1.6;
          margin: 0 0 32px;
        }
        /* Inputs */
        .alg-field { margin-bottom: 14px; }
        .alg-field label {
          display: block; font-size: 0.78rem; font-weight: 600;
          color: rgba(255,255,255,0.5); letter-spacing: 0.04em;
          margin-bottom: 7px;
        }
        .alg-input-wrap { position: relative; }
        .alg-input {
          width: 100%; box-sizing: border-box;
          background: rgba(255,255,255,0.05);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 9px; padding: 12px 14px;
          font-size: 0.9rem; color: #fff;
          outline: none;
          transition: border-color 0.18s, background 0.18s;
        }
        .alg-input::placeholder { color: rgba(255,255,255,0.2); }
        .alg-input:focus {
          border-color: rgba(212,168,67,0.5);
          background: rgba(255,255,255,0.07);
        }
        .alg-input-pw { padding-right: 44px; }
        .alg-pw-toggle {
          position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
          background: none; border: none; cursor: pointer; padding: 4px;
          color: rgba(255,255,255,0.3); line-height: 0;
          transition: color 0.15s;
        }
        .alg-pw-toggle:hover { color: rgba(255,255,255,0.65); }
        /* Error */
        .alg-err {
          display: flex; align-items: flex-start; gap: 8px;
          background: rgba(239,68,68,0.08);
          border: 1px solid rgba(239,68,68,0.22);
          border-radius: 9px; padding: 11px 14px;
          margin-bottom: 16px;
          color: #FCA5A5; font-size: 0.82rem; line-height: 1.55;
          animation: alg-shake 0.4s ease-in-out;
        }
        /* Submit btn */
        .alg-submit {
          width: 100%; padding: 13px;
          background: linear-gradient(135deg, #B8921C, #D4A843);
          color: #fff; border: none; border-radius: 9px;
          font-size: 0.92rem; font-weight: 700;
          cursor: pointer; letter-spacing: 0.02em;
          display: flex; align-items: center; justify-content: center; gap: 8px;
          transition: opacity 0.18s, transform 0.18s, box-shadow 0.18s;
          box-shadow: 0 4px 18px rgba(184,146,28,0.3);
        }
        .alg-submit:hover:not(:disabled) {
          opacity: 0.92; transform: translateY(-1px);
          box-shadow: 0 7px 24px rgba(184,146,28,0.4);
        }
        .alg-submit:active:not(:disabled) { transform: translateY(0); }
        .alg-submit:disabled { opacity: 0.6; cursor: default; }
        /* Divider */
        .alg-or {
          display: flex; align-items: center; gap: 10px;
          margin: 20px 0; color: rgba(255,255,255,0.18);
          font-size: 0.75rem; letter-spacing: 0.05em;
        }
        .alg-or::before, .alg-or::after {
          content: ''; flex: 1; height: 1px;
          background: rgba(255,255,255,0.08);
        }
        /* Google btn */
        .alg-google {
          width: 100%; padding: 12px;
          background: #fff; color: #1a1a1a;
          border: none; border-radius: 9px;
          font-size: 0.88rem; font-weight: 600;
          cursor: pointer;
          display: flex; align-items: center; justify-content: center; gap: 9px;
          transition: background 0.15s, transform 0.18s, box-shadow 0.18s;
          box-shadow: 0 2px 10px rgba(0,0,0,0.25);
        }
        .alg-google:hover:not(:disabled) {
          background: #f2f2f2; transform: translateY(-1px);
          box-shadow: 0 6px 20px rgba(0,0,0,0.3);
        }
        .alg-google:disabled { opacity: 0.65; cursor: default; }
        .alg-spinner {
          width: 15px; height: 15px; flex-shrink: 0;
          border: 2px solid rgba(255,255,255,0.25);
          border-top-color: #fff;
          border-radius: 50%;
          animation: alg-spin 0.65s linear infinite;
        }
        .alg-spinner-dark {
          border-color: rgba(26,26,26,0.2);
          border-top-color: #1a1a1a;
        }
        /* Responsive */
        @media (max-width: 768px) {
          .alg-wrap { flex-direction: column; }
          .alg-left { flex: none; min-height: 240px; padding: 32px 24px; }
          .alg-left h2 { font-size: 1.6rem; }
          .alg-stats { gap: 20px; }
          .alg-right { width: 100%; padding: 36px 24px; }
        }
      `}</style>

      <div className="alg-wrap">

        {/* ── LEFT: hero image panel ── */}
        <div className="alg-left">
          <div className="alg-left-img" />
          <div className="alg-left-overlay" />
          <div className="alg-left-content">
            <div className="alg-badge">
              <svg width="8" height="8" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#D4A843"/></svg>
              Sigiriya, Sri Lanka
            </div>
            <h2>Where Luxury<br />Meets Heritage</h2>
            <p>
              Nestled at the foot of Sigiriya Rock, Leisureville offers an intimate
              escape where ancient wonder and modern comfort exist in perfect harmony.
            </p>
            <div className="alg-stats">
              <div>
                <div className="alg-stat-val">14+</div>
                <div className="alg-stat-label">Luxury Rooms</div>
              </div>
              <div>
                <div className="alg-stat-val">5★</div>
                <div className="alg-stat-label">Guest Rating</div>
              </div>
              <div>
                <div className="alg-stat-val">2km</div>
                <div className="alg-stat-label">To Sigiriya Rock</div>
              </div>
            </div>
          </div>
        </div>

        {/* ── RIGHT: login form panel ── */}
        <div className="alg-right">
          {/* Ambient orbs */}
          <div className="alg-right-orb" style={{ width:300, height:300, top:'-10%', right:'-10%', background:'radial-gradient(circle, rgba(212,168,67,0.07) 0%, transparent 65%)' }} />
          <div className="alg-right-orb" style={{ width:250, height:250, bottom:'5%', left:'-8%', background:'radial-gradient(circle, rgba(50,110,65,0.08) 0%, transparent 65%)', animationDelay:'8s', animationDuration:'26s' }} />

          <div className="alg-form-wrap">
            <div className="alg-logo">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 22V10l9-7 9 7v12M9 22v-7h6v7"/>
              </svg>
            </div>

            <h1>Staff Dashboard</h1>
            <p>Sign in to manage bookings, rooms, and guest experiences at Leisureville Sigiriya.</p>

            {/* Unauthorized error */}
            {unauthorized && (
              <div className="alg-err">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0,marginTop:1}}>
                  <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="0.6" fill="currentColor"/>
                </svg>
                That Google account is not authorised as an admin. Please sign in with the correct admin account.
              </div>
            )}

            {/* Credentials form */}
            <form onSubmit={handleCredentials} noValidate>
              <div className="alg-field">
                <label htmlFor="alg-email">Email Address</label>
                <input
                  id="alg-email" type="email" className="alg-input"
                  placeholder="admin@example.com"
                  value={email} onChange={e => { setEmail(e.target.value); setCredErr(''); }}
                  autoComplete="email"
                />
              </div>
              <div className="alg-field">
                <label htmlFor="alg-pw">Password</label>
                <div className="alg-input-wrap">
                  <input
                    id="alg-pw" type={showPw ? 'text' : 'password'} className="alg-input alg-input-pw"
                    placeholder="••••••••"
                    value={password} onChange={e => { setPassword(e.target.value); setCredErr(''); }}
                    autoComplete="current-password"
                  />
                  <button type="button" className="alg-pw-toggle" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                    {showPw ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
                        <line x1="1" y1="1" x2="23" y2="23"/>
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                        <circle cx="12" cy="12" r="3"/>
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {credErr && (
                <div className="alg-err">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0,marginTop:1}}>
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="0.6" fill="currentColor"/>
                  </svg>
                  {credErr}
                </div>
              )}

              <button type="submit" className="alg-submit" disabled={credLoading || gLoading}>
                {credLoading ? <><div className="alg-spinner" /> Signing in…</> : 'Sign In'}
              </button>
            </form>

            <div className="alg-or">or continue with</div>

            <button className="alg-google" disabled={gLoading || credLoading} onClick={handleGoogle}>
              {gLoading ? (
                <><div className="alg-spinner alg-spinner-dark" /> Redirecting…</>
              ) : (
                <>
                  <svg width="17" height="17" viewBox="0 0 48 48">
                    <path fill="#FFC107" d="M43.6 20H24v8h11.3C33.6 33.1 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.5 29.3 4.5 24 4.5 12.7 4.5 3.5 13.7 3.5 25S12.7 45.5 24 45.5c10.7 0 20-7.8 20-20.5 0-1.4-.1-2.7-.4-4z"/>
                    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.5 29.3 4.5 24 4.5c-7.6 0-14.1 4.4-17.7 10.2z"/>
                    <path fill="#4CAF50" d="M24 45.5c5.2 0 9.9-1.9 13.5-5l-6.2-5.2C29.3 37.1 26.8 38 24 38c-5.2 0-9.6-3.5-11.2-8.2l-6.6 5.1C9.9 41.1 16.5 45.5 24 45.5z"/>
                    <path fill="#1976D2" d="M43.6 20H24v8h11.3c-.8 2.3-2.4 4.2-4.4 5.5l6.2 5.2c3.6-3.3 5.9-8.3 5.9-13.7 0-1.4-.1-2.7-.4-4z"/>
                  </svg>
                  Continue with Google
                </>
              )}
            </button>

            <p style={{color:'rgba(255,255,255,0.12)', fontSize:'0.7rem', marginTop:28, textAlign:'center', lineHeight:1.6}}>
              Access restricted to authorised staff only.<br/>All activity is logged and monitored.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
