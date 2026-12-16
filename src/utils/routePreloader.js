// Route Preloader Utility for instant, zero-delay page navigation
// Downloads dynamic module chunks in the background during idle time and on hover/touch

const routeLoaders = {
  '/': () => import('../pages/Dashboard'),
  '/ghausia': () => import('../pages/GhausiaCollection'),
  '/party-ledger': () => import('../pages/PartyLedger'),
  '/parties': () => import('../pages/Parties'),
  '/payments': () => import('../pages/Payments'),
  '/rate-calculations': () => import('../pages/RateCalculations'),
  '/review-lots': () => import('../pages/ReviewLots'),
  '/personal-khata': () => import('../pages/PersonalKhata'),
  '/users': () => import('../pages/UserApprovals'),
  '/super-admin/pending-admins': () => import('../pages/SuperAdminApprovals'),
  '/personal-khata/upgrade': () => import('../pages/UpgradeAccount'),
  '/personal-khata/shared': () => import('../pages/PersonalKhataShared'),
};

const preloadedSet = new Set();

function getConnectionInfo() {
  if (typeof navigator === 'undefined') return null;
  return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
}

/** True when Data Saver is enabled or network effectiveType is 2g / slow-2g. */
export function shouldSkipBackgroundPreload() {
  const conn = getConnectionInfo();
  if (!conn) return false;
  if (conn.saveData) return true;
  const eff = String(conn.effectiveType || '').toLowerCase();
  return eff === 'slow-2g' || eff === '2g';
}

/**
 * Preload a specific route chunk by path.
 * Safe to call multiple times; executes only once per path.
 * @param {string} path - Target route path, e.g. '/ghausia'
 */
export function preloadRoute(path) {
  if (!path || typeof path !== 'string') return;
  if (getConnectionInfo()?.saveData) return;

  // Extract path without query parameters or hash
  const cleanPath = path.split('?')[0].split('#')[0];
  const loader = routeLoaders[cleanPath];

  if (loader && !preloadedSet.has(cleanPath)) {
    preloadedSet.add(cleanPath);
    loader().catch(() => {
      // Allow retry if chunk fetch failed due to temporary network blip
      preloadedSet.delete(cleanPath);
    });
  }
}

/**
 * Preload role-appropriate application routes during browser idle time so tab switches feel instantaneous.
 */
export function preloadCoreRoutes(role = '') {
  if (shouldSkipBackgroundPreload()) return;

  const corePaths =
    role === 'super_admin'
      ? ['/super-admin/pending-admins', '/personal-khata']
      : role === 'party'
        ? ['/party-ledger', '/payments', '/rate-calculations', '/personal-khata']
        : [
            '/ghausia',
            '/party-ledger',
            '/payments',
            '/parties',
            '/review-lots',
            '/rate-calculations',
            '/users',
            '/personal-khata',
          ];

  const schedulePreload = () => {
    if (shouldSkipBackgroundPreload()) return;
    let index = 0;
    const loadNext = () => {
      if (shouldSkipBackgroundPreload()) return;
      if (index >= corePaths.length) return;
      const path = corePaths[index++];
      preloadRoute(path);
      // Stagger slightly (150ms) to ensure zero interference with any active API calls
      setTimeout(loadNext, 150);
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      window.requestIdleCallback(() => loadNext(), { timeout: 3000 });
    } else {
      setTimeout(loadNext, 1200);
    }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'complete') {
      setTimeout(schedulePreload, 1500);
    } else {
      window.addEventListener('load', () => setTimeout(schedulePreload, 1500), { once: true });
    }
  }
}
