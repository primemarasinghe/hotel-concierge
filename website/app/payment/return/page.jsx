'use client';
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

function ReturnContent() {
  const params     = useSearchParams();
  const ref        = params.get("payment_ref") || params.get("ref") || params.get("order_id") || "";
  const statusCode = params.get("status_code") || "2";
  const success    = statusCode === "2";
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!success || !ref) return;
    // Client-side confirmation fallback: PayHere sandbox rarely sends IPN.
    // We stored the HMAC token before the form submit; use it now.
    try {
      const raw = sessionStorage.getItem('ph_confirm');
      if (!raw) return;
      const { slug, reference, token } = JSON.parse(raw);
      if (reference !== ref) return;
      sessionStorage.removeItem('ph_confirm');
      fetch(`/api/properties/${slug}/bookings/${reference}/confirm-payment?token=${encodeURIComponent(token)}`, {
        method: 'POST',
      })
        .then(r => r.ok ? r.json() : null)
        .then(d => { if (d?.ok) setConfirmed(true); })
        .catch(() => {});
    } catch (_) {}
  }, [success, ref]);

  return (
    <div style={styles.page}>
      <div style={styles.card}>

        {/* Icon */}
        <div style={{ ...styles.iconWrap, background: success ? "linear-gradient(135deg, #22C55E 0%, #16A34A 100%)" : "linear-gradient(135deg, #EF4444 0%, #DC2626 100%)" }}>
          {success ? (
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-5"/>
            </svg>
          ) : (
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
            </svg>
          )}
        </div>

        <h1 style={styles.title}>{success ? "Payment Successful!" : "Payment Not Completed"}</h1>
        {success && <p style={styles.subtitle}>Your booking is confirmed.</p>}

        {ref && (
          <div style={styles.refBox}>
            <span style={styles.refLabel}>Booking Reference</span>
            <span style={styles.refVal}>{ref}</span>
          </div>
        )}

        <p style={styles.body}>
          {success
            ? "Your payment has been received and a confirmation email will be sent to you shortly."
            : "Your payment was cancelled or not completed. Your booking is still pending — you can try again or contact us."}
        </p>

        {success && (
          <div style={styles.waNote}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="#25D366" stroke="none" aria-hidden="true">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
              <path d="M11.994 1.001C5.971 1.001 1.001 5.971 1.001 11.994c0 1.95.504 3.785 1.388 5.38L1 23l5.772-1.37c1.555.843 3.33 1.325 5.222 1.325 6.023 0 10.993-4.97 10.993-10.993S18.017 1 11.994 1zm0 20.065a9.082 9.082 0 0 1-4.63-1.265l-.332-.197-3.428.812.826-3.344-.216-.343a9.059 9.059 0 0 1-1.388-4.84c0-5.015 4.08-9.095 9.092-9.095 5.015 0 9.096 4.08 9.096 9.095 0 5.011-4.08 9.077-9.02 9.077z"/>
            </svg>
            <span>If you booked via WhatsApp, a confirmation message will be sent to you shortly.</span>
          </div>
        )}

        <p style={styles.closeHint}>
          {success ? "You can now close this tab and return to WhatsApp." : "You can close this tab."}
        </p>

        <button onClick={() => window.close()} style={styles.closeBtn}>
          Close Tab
        </button>

      </div>
    </div>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense>
      <ReturnContent />
    </Suspense>
  );
}

const styles = {
  page: {
    minHeight: "100dvh",
    background: "#FAF7F2",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px 16px",
    fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
  },
  card: {
    background: "#fff",
    borderRadius: 20,
    boxShadow: "0 8px 40px rgba(45,31,10,0.12)",
    border: "1px solid #E8DCC8",
    width: "100%",
    maxWidth: 400,
    padding: "36px 28px 32px",
    textAlign: "center",
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: "50%",
    background: "linear-gradient(135deg, #22C55E 0%, #16A34A 100%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    margin: "0 auto 20px",
    boxShadow: "0 8px 24px rgba(34,197,94,0.3)",
  },
  title: {
    margin: "0 0 16px",
    fontSize: "1.4rem",
    fontWeight: 800,
    color: "#2D1F0A",
    letterSpacing: "-0.03em",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: "0.95rem",
    fontWeight: 600,
    color: "#16A34A",
    margin: "0 0 16px",
  },
  refBox: {
    background: "#FAF7F2",
    border: "1px solid #E8DCC8",
    borderRadius: 10,
    padding: "10px 16px",
    marginBottom: 16,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  refLabel: {
    fontSize: "0.72rem",
    color: "#8A7A6A",
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
  },
  refVal: {
    fontSize: "1rem",
    fontWeight: 700,
    color: "#8B6914",
    letterSpacing: "0.04em",
  },
  body: {
    fontSize: "0.9rem",
    color: "#5A4535",
    lineHeight: 1.6,
    margin: "0 0 20px",
  },
  waNote: {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    background: "#F0FDF4",
    border: "1px solid #BBF7D0",
    borderRadius: 10,
    padding: "12px 14px",
    textAlign: "left",
    fontSize: "0.83rem",
    color: "#166534",
    lineHeight: 1.5,
    marginBottom: 16,
  },
  closeHint: {
    fontSize: "0.8rem",
    color: "#8A7A6A",
    margin: "0 0 20px",
  },
  closeBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "12px 32px",
    background: "linear-gradient(135deg, #8B6914 0%, #C49A28 100%)",
    color: "#fff",
    border: "none",
    borderRadius: 10,
    fontSize: "0.95rem",
    fontWeight: 700,
    cursor: "pointer",
    boxShadow: "0 4px 14px rgba(139,105,20,0.3)",
  },
};
