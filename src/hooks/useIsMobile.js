import { useState, useEffect } from 'react';

const DEFAULT_BREAKPOINT = 768;

function readMatches(maxWidth) {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(`(max-width: ${maxWidth}px)`).matches;
  }
  return window.innerWidth <= maxWidth;
}

/**
 * Tracks whether the viewport matches `(max-width: ${maxWidth}px)` (default 768px, matching index.css).
 * Lets heavy pages mount ONLY desktop tables OR mobile cards instead of rendering both trees into the DOM.
 */
export default function useIsMobile(maxWidth = DEFAULT_BREAKPOINT) {
  const [isMobile, setIsMobile] = useState(() => readMatches(maxWidth));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mql = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = (e) => setIsMobile(Boolean(e.matches));
    setIsMobile(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(update);
      return () => mql.removeListener(update);
    }
    return undefined;
  }, [maxWidth]);

  return isMobile;
}
