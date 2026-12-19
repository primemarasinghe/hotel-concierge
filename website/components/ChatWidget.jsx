'use client';
import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';

const ChatPanel  = dynamic(() => import('./ChatPanel'),  { ssr: false });
const VoiceAgent = dynamic(() => import('./VoiceAgent'), { ssr: false });

const SLUG          = 'leisureville-sigiriya';
const PROPERTY_PHONE = '+94 66 228 6241';

export default function ChatWidget() {
  const pathname = usePathname();
  const [open,        setOpen]      = useState(false);
  const [voiceOpen,   setVoiceOpen] = useState(false);
  const [pendingMsg,  setPendingMsg] = useState("");
  const [chatKey,     setChatKey]   = useState(0);
  const [startFresh,  setStartFresh] = useState(false);
  const [paymentRef,  setPaymentRef] = useState("");
  const [callTooltip, setCallTooltip] = useState(false);

  // Clear any stale guest email that may have been saved by older versions
  useEffect(() => {
    localStorage.removeItem('lv_guest_email');
  }, []);

  // Auto-open if returning from PayHere with ?payment_ref=
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('chat') === 'open') {
      setOpen(true);
      params.delete('chat');
    }
    const ref = params.get('payment_ref') || params.get('order_id') || params.get('ref');
    if (ref && ref.startsWith('LV-')) {
      setPaymentRef(ref);
      setOpen(true);
      params.delete('payment_ref');
      params.delete('order_id');
      params.delete('ref');
      params.delete('payment_id');
      params.delete('status_code');
      params.delete('method');
    }
    const q = params.toString();
    window.history.replaceState({}, '', window.location.pathname + (q ? '?' + q : ''));
  }, []);

  // Open on custom event (from "Book Now" or "Ask about this" buttons)
  useEffect(() => {
    const handler = (e) => {
      const msg = e.detail?.message || "";
      setPendingMsg(msg);
      if (msg) {
        // Force a fresh session so the message doesn't land in an old conversation
        setChatKey(k => k + 1);
        setStartFresh(true);
      }
      setOpen(true);
    };
    window.addEventListener('openChatWidget', handler);
    return () => window.removeEventListener('openChatWidget', handler);
  }, []);

  // Full-page chat already on /book
  if (pathname === '/book') return null;

  return (
    <>
      {/* Floating launcher */}
      {!open && !voiceOpen && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          {/* Call button */}
          <div style={{ position: 'relative' }}>
            <a
              href={`tel:${PROPERTY_PHONE.replace(/\s/g, '')}`}
              aria-label="Call us"
              title="Call us"
              onClick={() => setCallTooltip(v => !v)}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: 46, height: 46, borderRadius: '50%',
                background: '#fff',
                boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
                border: '2px solid #E2E8F0',
                cursor: 'pointer', textDecoration: 'none',
                transition: 'transform 0.15s, box-shadow 0.15s',
                color: '#16A34A',
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.1)'; e.currentTarget.style.boxShadow = '0 4px 18px rgba(22,163,74,0.3)'; setCallTooltip(true); }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)';   e.currentTarget.style.boxShadow = '0 2px 12px rgba(0,0,0,0.15)'; setCallTooltip(false); }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 11.5a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 6 6l.96-1.84a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21.99 15l-.07.92z"/>
              </svg>
            </a>
            {callTooltip && (
              <div style={{
                position: 'absolute', right: 54, top: '50%', transform: 'translateY(-50%)',
                background: '#1e293b', color: '#fff', fontSize: '0.78rem', fontWeight: 500,
                padding: '6px 12px', borderRadius: 8, whiteSpace: 'nowrap',
                boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
                pointerEvents: 'none',
              }}>
                {PROPERTY_PHONE}
                <div style={{ position: 'absolute', right: -6, top: '50%', transform: 'translateY(-50%)', borderLeft: '6px solid #1e293b', borderTop: '5px solid transparent', borderBottom: '5px solid transparent', width: 0, height: 0 }} />
              </div>
            )}
          </div>

          {/* Chat button */}
          <button
            onClick={() => setOpen(true)}
            aria-label="AI Concierge"
            title="AI Concierge"
            style={{
              width: 60, height: 60, borderRadius: '50%',
              background: 'linear-gradient(135deg, #8B6914, #B8921C)',
              boxShadow: '0 4px 20px rgba(139,105,20,0.45)',
              border: 'none', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'transform 0.2s, box-shadow 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.08)'; e.currentTarget.style.boxShadow = '0 6px 28px rgba(139,105,20,0.55)'; }}
            onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)';    e.currentTarget.style.boxShadow = '0 4px 20px rgba(139,105,20,0.45)'; }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
          </button>
        </div>
      )}

      {/* Widget popup */}
      {open && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 300 }}>
          <ChatPanel
            key={chatKey}
            slug={SLUG}
            onClose={() => { setOpen(false); setPendingMsg(""); setStartFresh(false); }}
            fill={false}
            onOpenVoice={() => { setOpen(false); setVoiceOpen(true); }}
            guestEmail={null}
            initialMessage={pendingMsg}
            startFresh={startFresh}
            paymentRef={paymentRef}
          />
        </div>
      )}

      {voiceOpen && (
        <VoiceAgent
          slug={SLUG}
          onClose={() => { setVoiceOpen(false); setOpen(true); }}
          guestEmail={null}
        />
      )}
    </>
  );
}
