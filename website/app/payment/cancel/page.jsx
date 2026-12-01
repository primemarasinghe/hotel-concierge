'use client';
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";

function CancelContent() {
  const params = useSearchParams();
  const ref = params.get("ref") || "";

  return (
    <div className="pay-result-wrap">
      <div className="pay-result-card">
        <div className="pay-result-icon pay-result-icon--cancel" aria-hidden="true">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="M15 9l-6 6M9 9l6 6" />
          </svg>
        </div>
        <h1 className="pay-result-title">Payment cancelled</h1>
        {ref && <p className="pay-result-ref">Booking reference: <strong>{ref}</strong></p>}
        <p className="pay-result-body">
          Your payment was not completed. Your booking reference is still reserved — you can retry payment from the chat window.
        </p>
        <div className="pay-result-actions">
          <Link href="/" className="pay-result-btn">Return to website</Link>
          <Link href="/my-booking" className="pay-result-link">Check booking status</Link>
        </div>
      </div>
    </div>
  );
}

export default function PaymentCancelPage() {
  return (
    <Suspense>
      <CancelContent />
    </Suspense>
  );
}
