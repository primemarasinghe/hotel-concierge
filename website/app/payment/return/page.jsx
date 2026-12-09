'use client';
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";

function ReturnContent() {
  const params = useSearchParams();
  const ref = params.get("payment_ref") || params.get("ref") || "";

  return (
    <div className="pay-result-wrap">
      <div className="pay-result-card">
        <div className="pay-result-icon pay-result-icon--success" aria-hidden="true">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="M8 12l3 3 5-5" />
          </svg>
        </div>
        <h1 className="pay-result-title">Booking confirmed</h1>
        {ref && <p className="pay-result-ref">Booking reference: <strong>{ref}</strong></p>}
        <p className="pay-result-body">
          Your payment was received and your booking is confirmed. A confirmation email is on its way to you.
        </p>
        <div className="pay-result-actions">
          <Link href="/my-booking" className="pay-result-btn">View my booking</Link>
          <Link href="/" className="pay-result-link">Back to home</Link>
        </div>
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
