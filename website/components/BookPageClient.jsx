'use client';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';

const ChatPanel  = dynamic(() => import('./ChatPanel'),  { ssr: false });
const VoiceAgent = dynamic(() => import('./VoiceAgent'), { ssr: false });

const SLUG = 'leisureville-sigiriya';

export default function BookPageClient() {
  const [voiceOpen, setVoiceOpen] = useState(false);

  // Clear any stale guest email that may have been saved by older versions
  useEffect(() => {
    localStorage.removeItem('lv_guest_email');
  }, []);

  return (
    <>
      <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '24px' }}>
        <div style={{ width: '100%', maxWidth: 720, height: 'calc(100dvh - 240px)', minHeight: 480 }}>
          <ChatPanel
            slug={SLUG}
            fill={true}
            onOpenVoice={() => setVoiceOpen(true)}
            guestEmail={null}
          />
        </div>
      </div>

      {voiceOpen && (
        <VoiceAgent
          slug={SLUG}
          onClose={() => setVoiceOpen(false)}
          guestEmail={null}
        />
      )}
    </>
  );
}
