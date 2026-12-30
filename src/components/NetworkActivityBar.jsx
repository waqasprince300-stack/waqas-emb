import React, { useEffect, useState } from 'react';
import { useBackgroundRefreshing } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  getNetworkActivitySnapshot,
  subscribeNetworkActivity,
} from '../services/api';

/**
 * Non-blocking GPU-accelerated 2.5px top shimmer progress ribbon + floating slow-net sync pill.
 * Keeps the entire UI 100% clickable (pointer-events: none) and never triggers AppContext re-renders.
 */
export default function NetworkActivityBar() {
  const backgroundRefreshing = useBackgroundRefreshing();
  const { isAuthenticated } = useAuth();
  const [netState, setNetState] = useState(getNetworkActivitySnapshot);
  const [debouncedReadActive, setDebouncedReadActive] = useState(false);
  const [debouncedWriteActive, setDebouncedWriteActive] = useState(false);

  useEffect(() => {
    return subscribeNetworkActivity((snap) => {
      setNetState(snap);
    });
  }, []);

  useEffect(() => {
    if (netState.activeRequests <= 0) {
      setDebouncedReadActive(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedReadActive(true);
    }, 160);
    return () => clearTimeout(timer);
  }, [netState.activeRequests]);

  useEffect(() => {
    if (netState.activeWriteRequests <= 0) {
      setDebouncedWriteActive(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedWriteActive(true);
    }, 300);
    return () => clearTimeout(timer);
  }, [netState.activeWriteRequests]);

  const showTopRibbon =
    backgroundRefreshing ||
    netState.activeWriteRequests > 0 ||
    netState.isSlowNetwork ||
    debouncedReadActive;

  const showSyncPill =
    isAuthenticated &&
    (backgroundRefreshing || debouncedWriteActive || netState.isSlowNetwork);

  if (!showTopRibbon && !showSyncPill) return null;

  let pillLabel = 'Syncing…';
  if (netState.isSlowNetwork) {
    pillLabel = 'Slow net — background mein sync ho raha hai…';
  } else if (netState.activeWriteRequests > 0) {
    pillLabel = 'Saving…';
  }

  return (
    <>
      {showTopRibbon && (
        <div
          className={`net-top-ribbon hide-print${netState.isSlowNetwork ? ' is-slow' : ''}`}
          aria-hidden="true"
        >
          <span className="net-top-ribbon-bar" />
        </div>
      )}
      {showSyncPill && (
        <div
          className={`net-sync-pill hide-print${netState.isSlowNetwork ? ' is-slow' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span className="net-sync-dot" aria-hidden="true" />
          <span className="net-sync-text">{pillLabel}</span>
        </div>
      )}
    </>
  );
}
