'use client';
import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import dynamic from 'next/dynamic';

const ChatPanel  = dynamic(() => import('./ChatPanel'),  { ssr: false });
const VoiceAgent = dynamic(() => import('./VoiceAgent'), { ssr: false });

const SLUG      = 'leisureville-sigiriya';
const EMAIL_KEY = 'lv_guest_email';

export default function BookPageClient() {
  const { data: session } = useSession();
  const [voiceOpen,  setVoiceOpen]  = useState(false);
  const [guestEmail, setGuestEmail] = useState(null);

  // Load previously saved email from localStorage as a convenience pre-fill
  useEffect(() => {
    const saved = localStorage.getItem(EMAIL_KEY);
    if (saved) setGuestEmail(saved);
  }, []);

  const effectiveEmail = session?.user?.email ?? guestEmail ?? null;

  return (
    <>
      <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '24px' }}>
        <div style={{ width: '100%', maxWidth: 720, height: 'calc(100dvh - 240px)', minHeight: 480 }}>
          <ChatPanel
            slug={SLUG}
            fill={true}
            onOpenVoice={() => setVoiceOpen(true)}
            guestEmail={effectiveEmail}
          />
        </div>
      </div>

      {voiceOpen && (
        <VoiceAgent
          slug={SLUG}
          onClose={() => setVoiceOpen(false)}
          guestEmail={effectiveEmail}
        />
      )}
    </>
  );
}
