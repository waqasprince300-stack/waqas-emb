import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Routes, Route, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AppProvider, useApp, useAppStatus, useBackgroundRefreshing } from './context/AppContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import LoaderDashboard from './components/LoaderDashboard';
import NotificationBell, { LotNotificationListener } from './components/NotificationBell';
import ErrorBoundary from './components/ErrorBoundary';
import { ThemeProvider } from './context/ThemeContext';
import ThemeToggle from './components/ThemeToggle';
import { PushNotificationsProvider } from './hooks/usePushNotifications';
import IosInstallPrompt from './components/IosInstallPrompt';
import MarqueeBanner from './components/MarqueeBanner';
import PartyMotivationBanner from './components/PartyMotivationBanner';
import PartyPushNotificationBanner from './components/PartyPushNotificationBanner';
import OfflineBanner from './components/OfflineBanner';
import { preloadCoreRoutes } from './utils/routePreloader';

const BroadcastModal = lazy(() =>
  import(/* webpackChunkName: "broadcast-modal" */ './components/BroadcastModal')
);
const GlobalQuickSearch = lazy(() =>
  import(/* webpackChunkName: "global-quick-search" */ './components/GlobalQuickSearch')
);

const Dashboard = lazy(() => import('./pages/Dashboard'));
const GhausiaCollection = lazy(() => import('./pages/GhausiaCollection'));
const PartyLedger = lazy(() => import('./pages/PartyLedger'));
const Parties = lazy(() => import('./pages/Parties'));
const Payments = lazy(() => import('./pages/Payments'));
const RateCalculations = lazy(() => import('./pages/RateCalculations'));
const Login = lazy(() => import('./pages/Login'));
const Signup = lazy(() => import('./pages/Signup'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const UserApprovals = lazy(() => import('./pages/UserApprovals'));
const SuperAdminApprovals = lazy(() => import('./pages/SuperAdminApprovals'));
const ReviewLots = lazy(() => import('./pages/ReviewLots'));
const PersonalKhata = lazy(() => import('./pages/PersonalKhata'));
const PersonalKhataAccount = lazy(() => import('./pages/PersonalKhataAccount'));
const PersonalKhataShared = lazy(() => import('./pages/PersonalKhataShared'));
const UpgradeAccount = lazy(() => import('./pages/UpgradeAccount'));

function PersonalKhataPage() {
  const { isAuthenticated } = useAuth();
  return <PersonalKhata standalone={!isAuthenticated} />;
}

function AppShellRoute({ sidebarOpen, setSidebarOpen }) {
  const { isAuthenticated } = useAuth();
  const { pathname } = useLocation();
  const isKhataRoute = pathname.startsWith('/personal-khata');

  if (!isAuthenticated) {
    if (isKhataRoute) {
      return (
        <div className="pk-standalone-shell">
          <OfflineBanner />
          <Outlet />
        </div>
      );
    }
    return <Navigate to="/login" replace />;
  }

  return (
    <Layout sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen}>
      <Outlet />
    </Layout>
  );
}

function Layout({ children, sidebarOpen, setSidebarOpen }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { refreshData } = useApp();
  const [broadcastModalOpen, setBroadcastModalOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        if (typeof document !== 'undefined' && document.querySelector('.swal2-container')) {
          return;
        }
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
        return;
      }

      const activeElement = document.activeElement;
      if (activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA')) {
        return;
      }
      
      if (isAdmin && e.altKey) {
        if (e.code === 'KeyA') {
          e.preventDefault();
          if (location.pathname === '/ghausia') {
            window.dispatchEvent(new Event('open-new-lot'));
          } else {
            navigate(`/ghausia?action=new&t=${Date.now()}`);
          }
        } else if (e.code === 'KeyP' || e.code === 'KeyR') {
          e.preventDefault();
          if (location.pathname === '/payments') {
            window.dispatchEvent(new Event('open-new-payment'));
          } else {
            navigate(`/payments?action=new&t=${Date.now()}`);
          }
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isAdmin, location.pathname, navigate]);





  useEffect(() => {
    if (window.matchMedia('(max-width: 768px)').matches) {
      setSidebarOpen(false);
    }
  }, [location.pathname, setSidebarOpen]);

  useEffect(() => {
    document.body.style.overflow =
      sidebarOpen && window.matchMedia('(max-width: 768px)').matches ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [sidebarOpen]);

  const isKhataRoute = location.pathname.startsWith('/personal-khata');

  return (
    <div className={`app-shell${sidebarOpen ? ' sidebar-open' : ''}`}>
      <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div
        className="app-sidebar-overlay"
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
      />

      <div className="app-mobile-topbar-backdrop" aria-hidden="true" />

      <button
        type="button"
        className="app-menu-btn"
        aria-label={sidebarOpen ? 'Close menu' : 'Open menu'}
        onClick={() => setSidebarOpen(!sidebarOpen)}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          {sidebarOpen ? (
            <path d="M6 18L18 6M6 6l12 12" />
          ) : (
            <>
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </>
          )}
        </svg>
      </button>

      <div
        className="app-top-actions"
        style={{ position: 'fixed', top: 'max(12px, env(safe-area-inset-top, 12px))', right: 'max(16px, env(safe-area-inset-right, 16px))', zIndex: 120, display: 'flex', alignItems: 'center', gap: '8px' }}
      >
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setQuickSearchOpen(true)}
          title="Quick Search (Ctrl + K)"
          aria-label="Quick Search"
          style={{
            borderRadius: '20px',
            padding: '6px 10px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <span
            className="hide-mobile"
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              padding: '1px 5px',
              borderRadius: 4,
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
              lineHeight: 1.3,
            }}
          >
            Ctrl K
          </span>
        </button>
        {isAdmin && (
          <button 
            type="button" 
            className="btn btn-primary" 
            onClick={() => setBroadcastModalOpen(true)}
            title="Broadcast Message"
            style={{ borderRadius: '20px', padding: '6px 14px' }}
          >
            📢 <span className="hide-mobile">Broadcast</span>
          </button>
        )}
        <ThemeToggle />
        <NotificationBell />
      </div>

      {quickSearchOpen && (
        <Suspense fallback={null}>
          <GlobalQuickSearch isOpen={quickSearchOpen} onClose={() => setQuickSearchOpen(false)} />
        </Suspense>
      )}

      {broadcastModalOpen && (
        <Suspense fallback={null}>
          <BroadcastModal isOpen={broadcastModalOpen} onClose={() => setBroadcastModalOpen(false)} />
        </Suspense>
      )}

      <main className={`app-main${isKhataRoute ? ' app-main--khata' : ''}`}>
        <OfflineBanner onReconnect={() => refreshData?.({ force: true })} />
        <div className="app-main-inner">
          <PartyPushNotificationBanner />
          <PartyMotivationBanner />
          <Suspense
            fallback={
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  minHeight: '60vh',
                }}
              >
                <LoaderDashboard height={30} width={30} />
              </div>
            }
          >
            <div key={location.pathname} className="route-page-transition">
              {children}
            </div>
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function RequireAuth({ children, adminOnly = false }) {
  const { isAuthenticated, isAdmin, isSuperAdmin, isPersonalKhata } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (isPersonalKhata) {
    return <Navigate to="/personal-khata" replace />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (isSuperAdmin && location.pathname === '/') {
    return <Navigate to="/super-admin/pending-admins" replace />;
  }

  return children;
}

function RequireSuperAdminAuth({ children }) {
  const { isAuthenticated, isSuperAdmin } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!isSuperAdmin) {
    return <Navigate to="/" replace />;
  }

  return children;
}

/** Super admins only use the approval console (and auth / personal khata pages). */
function SuperAdminShell({ children }) {
  const location = useLocation();
  const { user, isSuperAdmin } = useAuth();

  if (user?.status === 'approved' && isSuperAdmin) {
    const p = location.pathname;
    const allowed =
      p.startsWith('/super-admin') ||
      p.startsWith('/login') ||
      p.startsWith('/signup') ||
      p.startsWith('/forgot-password') ||
      p.startsWith('/reset-password') ||
      p.startsWith('/personal-khata');
    if (!allowed) {
      return <Navigate to="/super-admin/pending-admins" replace />;
    }
  }

  return children;
}

/** On each page navigation, refresh app data in the background so pages show the latest
 *  server state without a manual full-page reload. The first render is skipped (initial
 *  bootstrap already loads the data). refreshData is throttled + role-guarded internally. */
function RouteChangeRefresher() {
  const { pathname } = useLocation();
  const { refreshData } = useApp();
  const firstRef = useRef(true);

  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    // Refresh row data (text) in the background — bill images load lazily per visible row,
    // so navigation stays instant and we never bulk-download receipts on page change.
    refreshData();
  }, [pathname, refreshData]);

  return null;
}

/** Automatically mark notifications as read when their corresponding tab/page is opened. */
function RouteChangeNotificationClearer() {
  const { pathname, search } = useLocation();
  const { isAdmin, isParty, isAuthenticated } = useAuth();
  const { markNotificationsReadByContext } = useAppStatus();

  useEffect(() => {
    if (!isAuthenticated || !markNotificationsReadByContext) return;
    const params = new URLSearchParams(search);
    const lotId = params.get('lotId') || '';

    if (isAdmin && pathname === '/review-lots') {
      markNotificationsReadByContext({ category: 'review_lots', lotId });
    } else if (isAdmin && pathname === '/party-ledger' && params.get('billReview') === '1') {
      markNotificationsReadByContext({ category: 'bill_revision', lotId });
    } else if (isParty && pathname === '/party-ledger') {
      markNotificationsReadByContext({ category: 'party_ledger', lotId });
    } else if (isParty && pathname === '/payments') {
      markNotificationsReadByContext({ category: 'payments', lotId });
    } else if (lotId) {
      markNotificationsReadByContext({ lotId });
    }
  }, [pathname, search, isAdmin, isParty, isAuthenticated, markNotificationsReadByContext]);

  return null;
}

/** Subtle, non-blocking indicator shown while a background data refresh is in flight. */
function BootstrapErrorBanner() {
  const { bootstrapLoadError, refreshData, initialDataLoading } = useApp();
  if (!bootstrapLoadError || initialDataLoading) return null;
  return (
    <div
      role="alert"
      className="bootstrap-error-banner"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 500,
        background: 'var(--danger, #7f1d1d)',
        color: '#fff',
        padding: '10px 16px',
        fontSize: 13,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        flexWrap: 'wrap',
      }}
    >
      <span>Could not load app data. Check your connection.</span>
      <button
        type="button"
        onClick={() => refreshData({ force: true })}
        style={{
          background: '#fff',
          color: 'var(--danger, #7f1d1d)',
          border: 'none',
          borderRadius: 6,
          padding: '4px 12px',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        Retry
      </button>
    </div>
  );
}

function BackgroundRefreshIndicator() {
  const backgroundRefreshing = useBackgroundRefreshing();
  if (!backgroundRefreshing) return null;
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 400,
        background: 'var(--text-primary, #1e293b)',
        color: 'var(--body-bg, #fff)',
        fontSize: 12,
        fontWeight: 600,
        padding: '6px 14px',
        borderRadius: 999,
        boxShadow: '0 6px 20px rgba(15,23,42,0.25)',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        pointerEvents: 'none',
      }}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: 999,
          background: 'var(--primary-light, #38bdf8)',
          display: 'inline-block',
        }}
      />
      Updating…
    </div>
  );
}

function AppRoutes() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { isAuthenticated, user } = useAuth();

  useEffect(() => {
    if (isAuthenticated) {
      preloadCoreRoutes(user?.role);
    }
  }, [isAuthenticated, user?.role]);

  return (
    <SuperAdminShell>
      <MarqueeBanner />
      <RouteChangeRefresher />
      <RouteChangeNotificationClearer />
      <BootstrapErrorBanner />
      <BackgroundRefreshIndicator />
      <LotNotificationListener />
      <IosInstallPrompt />
      <Suspense
        fallback={
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              minHeight: '100vh',
            }}
          >
            <LoaderDashboard height={30} width={30} />
          </div>
        }
      >
        <ErrorBoundary>
          <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/personal-khata/account" element={<PersonalKhataAccount />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password/:token" element={<ResetPassword />} />
          <Route path="/personal-khata/shared" element={<PersonalKhataShared />} />
          <Route path="/personal-khata/upgrade" element={<UpgradeAccount />} />
          <Route element={<AppShellRoute sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />}>
            <Route
              path="/"
              element={
                <RequireAuth>
                  <Dashboard />
                </RequireAuth>
              }
            />
            <Route
              path="/ghausia"
              element={
                <RequireAuth adminOnly>
                  <GhausiaCollection />
                </RequireAuth>
              }
            />
            <Route
              path="/party-ledger"
              element={
                <RequireAuth>
                  <PartyLedger />
                </RequireAuth>
              }
            />
            <Route
              path="/parties"
              element={
                <RequireAuth adminOnly>
                  <Parties />
                </RequireAuth>
              }
            />
            <Route
              path="/payments"
              element={
                <RequireAuth>
                  <Payments />
                </RequireAuth>
              }
            />
            <Route
              path="/rate-calculations"
              element={
                <RequireAuth>
                  <RateCalculations />
                </RequireAuth>
              }
            />
            <Route
              path="/users"
              element={
                <RequireAuth adminOnly>
                  <UserApprovals />
                </RequireAuth>
              }
            />
            <Route
              path="/review-lots"
              element={
                <RequireAuth adminOnly>
                  <ReviewLots />
                </RequireAuth>
              }
            />
            <Route
              path="/super-admin/pending-admins"
              element={
                <RequireSuperAdminAuth>
                  <SuperAdminApprovals />
                </RequireSuperAdminAuth>
              }
            />
            <Route path="/personal-khata" element={<PersonalKhataPage />} />
            <Route path="/personal-khata/contact/:contactId" element={<PersonalKhataPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </Suspense>
    </SuperAdminShell>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <PushNotificationsProvider>
          <AppProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </AppProvider>
        </PushNotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
