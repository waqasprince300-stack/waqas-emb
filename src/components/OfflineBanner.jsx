import React, { useEffect, useRef, useState } from 'react';

export default function OfflineBanner({ onReconnect }) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showBackOnline, setShowBackOnline] = useState(false);
  const wasOfflineRef = useRef(false);
  const onReconnectRef = useRef(onReconnect);
  onReconnectRef.current = onReconnect;

  useEffect(() => {
    let timer = null;

    const handleOffline = () => {
      wasOfflineRef.current = true;
      setShowBackOnline(false);
      setIsOnline(false);
      if (timer) clearTimeout(timer);
    };

    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setShowBackOnline(true);
        try {
          onReconnectRef.current?.();
        } catch {
          /* ignore */
        }
        timer = setTimeout(() => {
          setShowBackOnline(false);
        }, 3000);
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (isOnline && !showBackOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`app-offline-banner hide-print${isOnline ? ' is-online' : ' is-offline'}`}
    >
      {isOnline
        ? 'Internet wapas aa gaya — Data sync ho raha hai...'
        : 'Internet connection nahi hai — Offline mode active (changes device par save honge)'}
    </div>
  );
}
