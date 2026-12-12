'use client';
import { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import dynamic from 'next/dynamic';

const ChatPanel  = dynamic(() => import('./ChatPanel'),  { ssr: false });
const VoiceAgent = dynamic(() => import('./VoiceAgent'), { ssr: false });

const SLUG      = 'leisureville-sigiriya';
const EMAIL_KEY = 'lv_guest_email'; // pre-fill only — not required to open chat

export default function ChatWidget() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const [open,       setOpen]      = useState(false);
  const [voiceOpen,  setVoiceOpen] = useState(false);
  const [pendingMsg, setPendingMsg] = useState("");
  const [chatKey,    setChatKey]   = useState(0);
  const [startFresh, setStartFresh] = useState(false);
  const [paymentRef, setPaymentRef] = useState("");
  const [guestEmail, setGuestEmail] = useState(null);

  // Redirect admin users to the admin panel immediately after login
  useEffect(() => {
    if (session?.user?.isAdmin) {
      router.push('/admin');
    }
  }, [session]);

  // Load saved guest email from localStorage
  useEffect(() => {
    const saved = localStorage.getItem(EMAIL_KEY);
    if (saved) setGuestEmail(saved);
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

  // Google session email takes priority, then any previously saved guest email
  const effectiveEmail = session?.user?.email ?? guestEmail ?? null;

  return (
    <>
      {/* Floating launcher */}
      {!open && !voiceOpen && (
        <button
          onClick={() => setOpen(true)}
          aria-label="AI Concierge"
          title="AI Concierge"
          style={{
            position: 'fixed', bottom: 24, right: 24,
            width: 60, height: 60, borderRadius: '50%',
            background: 'linear-gradient(135deg, #8B6914, #B8921C)',
            boxShadow: '0 4px 20px rgba(139,105,20,0.45)',
            border: 'none', cursor: 'pointer', zIndex: 200,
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
            guestEmail={effectiveEmail}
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
          guestEmail={effectiveEmail}
        />
      )}
    </>
  );
}
