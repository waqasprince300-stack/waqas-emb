import React, { useEffect, useState } from 'react';
import { subscribePaymentCelebration } from '../utils/paymentFeedback';

/**
 * Non-blocking, GPU-animated JazzCash-style payment/bill confirmation pill with self-drawing SVG checkmark.
 */
export default function PaymentCelebrationToast() {
  const [active, setActive] = useState(null);

  useEffect(() => {
    let clearTimer = null;
    const unsub = subscribePaymentCelebration((evt) => {
      if (clearTimer) clearTimeout(clearTimer);
      setActive(evt);
      clearTimer = setTimeout(() => {
        setActive(null);
        clearTimer = null;
      }, 2650);
    });
    return () => {
      unsub();
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, []);

  if (!active) return null;

  const isAmber = active.tone === 'amber';

  return (
    <div
      key={active.id}
      className={`sg-pay-celebrate hide-print${isAmber ? ' sg-pay-celebrate--amber' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="sg-pay-celebrate-icon" aria-hidden="true">
        <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
          <circle
            className="sg-pay-celebrate-ring"
            cx="14"
            cy="14"
            r="12"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <path
            className="sg-pay-celebrate-tick"
            d="M8.5 14.5L12.3 18.2L19.8 10.5"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <div className="sg-pay-celebrate-copy">
        <div className="sg-pay-celebrate-title">{active.title}</div>
        {active.subtitle ? (
          <div className="sg-pay-celebrate-sub">{active.subtitle}</div>
        ) : null}
      </div>
    </div>
  );
}
