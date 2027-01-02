import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { useAppStatus } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { formatDisplayDateTime } from '../utils/dateFilters';
import usePushNotifications from '../hooks/usePushNotifications';
import { playPaymentSuccessChime } from '../utils/paymentFeedback';

function formatWhen(iso) {
  return formatDisplayDateTime(iso, '');
}

function resolveLinkPath(n) {
  const path = String(n?.linkPath || '').trim();
  if (path.startsWith('/')) return path;
  const lotId = String(n?.lotId || '').trim();
  if (!lotId) return '';
  const type = String(n?.type || '').trim();
  if (type === 'lot_pending_review') {
    return `/review-lots?lotId=${encodeURIComponent(lotId)}`;
  }
  if (type === 'bill_revision_request') {
    return `/party-ledger?lotId=${encodeURIComponent(lotId)}&billReview=1`;
  }
  if (
    type === 'lot_rejected' ||
    type === 'bill_revision_approved' ||
    type === 'bill_revision_rejected' ||
    type === 'lot_dispatched' ||
    type === 'lot_assigned' ||
    type === 'lot_approved'
  ) {
    return `/party-ledger?lotId=${encodeURIComponent(lotId)}`;
  }
  if (type === 'payment_recorded') {
    return '/payments';
  }
  return '';
}

/** Bell + dropdown inbox for lot reject / pending-review notifications. */
export default function NotificationBell() {
  const { isAuthenticated, isAdmin, isParty, isSuperAdmin, isPersonalKhata } = useAuth();
  const {
    notifications,
    notificationUnreadCount,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAppStatus();
  const {
    isSupported: pushSupported,
    isSubscribed: pushSubscribed,
    subscribeToPush,
    loading: pushLoading,
  } = usePushNotifications({ isAuthenticated });
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const panelRef = useRef(null);

  const show = isAuthenticated && !isSuperAdmin && !isPersonalKhata && (isAdmin || isParty);

  useEffect(() => {
    if (!show || !open) return undefined;
    const onDoc = (e) => {
      const t = e.target;
      if (wrapRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    // Use click (not mousedown) so item/button handlers run first.
    document.addEventListener('click', onDoc);
    return () => document.removeEventListener('click', onDoc);
  }, [show, open]);

  if (!show) return null;

  const unread = Number(notificationUnreadCount) || 0;
  const list = Array.isArray(notifications) ? notifications : [];
  // Inbox shows unread only — once read (or mark-all), they leave the bell list.
  const visibleList = list.filter((n) => !n.readAt);

  const openItem = async (n, e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const id = n?.id || n?._id;
    const path = resolveLinkPath(n);
    setOpen(false);
    if (!n?.readAt && id) {
      void markNotificationRead(id);
    }
    if (path.startsWith('/')) {
      navigate(path);
    }
  };

  const onMarkAll = async (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    await markAllNotificationsRead();
    setOpen(false);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="app-notif-bell"
        aria-label={unread ? `${unread} unread notifications` : 'Notifications'}
        title="Notifications"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => {
            const next = !v;
            if (!v) void refreshNotifications();
            return next;
          });
        }}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 40,
          height: 40,
          borderRadius: 10,
          border: '1px solid var(--border, #e2e8f0)',
          background: 'var(--card-bg, #fff)',
          color: 'var(--text-secondary, #334155)',
          cursor: 'pointer',
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: 4,
              right: 4,
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              borderRadius: 999,
              background: 'var(--danger, #ef4444)',
              color: 'var(--on-danger-text, #ffffff)',
              fontSize: 10,
              fontWeight: 700,
              lineHeight: '16px',
              textAlign: 'center',
            }}
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="app-notif-panel"
            role="dialog"
            aria-label="Notifications"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: 'calc(52px + env(safe-area-inset-top, 0px))',
              right: 'max(16px, env(safe-area-inset-right, 16px))',
              width: 'min(360px, calc(100vw - 24px))',
              maxHeight: 'min(70vh, 420px)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--card-bg, #fff)',
              border: '1px solid var(--border, #e2e8f0)',
              borderRadius: 12,
              boxShadow: '0 12px 40px rgba(15,23,42,0.18)',
              zIndex: 500,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '12px 14px',
                borderBottom: '1px solid var(--border, #e2e8f0)',
              }}
            >
              <strong style={{ fontSize: 14 }}>Notifications</strong>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={(e) => void onMarkAll(e)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--primary-light, #2563eb)',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Mark all read
                </button>
              )}
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {visibleList.length === 0 ? (
                <p style={{ padding: 16, margin: 0, fontSize: 13, color: 'var(--text-muted, #64748b)' }}>
                  {list.length === 0
                    ? 'No notifications yet.'
                    : 'All caught up — no unread notifications.'}
                </p>
              ) : (
                visibleList.map((n) => (
                  <button
                    key={n.id || n._id}
                    type="button"
                    onClick={(e) => void openItem(n, e)}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      border: 'none',
                      borderBottom: '1px solid var(--primary-bg, #f1f5f9)',
                      background: 'var(--primary-bg, #eff6ff)',
                      padding: '12px 14px',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: 'var(--text-primary, #0f172a)',
                        marginBottom: 4,
                      }}
                    >
                      {n.title}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', lineHeight: 1.4 }}>{n.body}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted, #94a3b8)', marginTop: 6 }}>
                      {formatWhen(n.createdAt)}
                    </div>
                  </button>
                ))
              )}
            </div>

            {pushSupported && (
              <div
                style={{
                  padding: '9px 14px',
                  borderTop: '1px solid var(--border, #e2e8f0)',
                  background: 'var(--primary-bg, #f8fafc)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 12,
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                  <span>🔔</span>
                  <span style={{ fontWeight: 600 }}>Phone Push Alerts:</span>
                  <span
                    style={{
                      fontWeight: 700,
                      color: pushSubscribed ? 'var(--success, #16a34a)' : 'var(--warning, #d97706)',
                    }}
                  >
                    {pushSubscribed ? 'Active ✅' : 'Off'}
                  </span>
                </div>
                {!pushSubscribed && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await subscribeToPush();
                      } catch {
                        /* ignore */
                      }
                    }}
                    disabled={pushLoading}
                    style={{
                      border: 'none',
                      background: 'var(--primary, #3b82f6)',
                      color: 'var(--primary-text, #ffffff)',
                      borderRadius: 6,
                      padding: '4px 10px',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: pushLoading ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {pushLoading ? '...' : 'Turn On'}
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

/**
 * Shows a toast when realtime payload has lot_rejected / pending review / bill revision for this role.
 * Must render inside BrowserRouter.
 */
export function LotNotificationListener() {
  const { isAdmin, isParty, user } = useAuth();
  const { pendingLotNotice, clearPendingLotNotice, refreshNotifications } = useAppStatus();
  const navigate = useNavigate();
  const shownRef = useRef('');
  const chimePlayedRef = useRef(new Set());
  const ownToastOpenRef = useRef(false);

  useEffect(() => {
    if (!pendingLotNotice) {
      if (ownToastOpenRef.current && typeof Swal !== 'undefined' && Swal.isVisible()) {
        Swal.close();
      }
      ownToastOpenRef.current = false;
      return;
    }
    const key = `${pendingLotNotice.action}:${pendingLotNotice.lotId}:${pendingLotNotice.at || ''}`;
    if (shownRef.current === key) return;

    const action = String(pendingLotNotice.action || '');
    const noticePartyId = String(pendingLotNotice.partyId || '').trim();
    const userPartyId = String(user?.partyId || '').trim();
    const partyMatches = Boolean(noticePartyId && userPartyId && noticePartyId === userPartyId);

    const forParty =
      (action === 'lot_rejected' ||
        action === 'bill_revision_approved' ||
        action === 'bill_revision_rejected' ||
        action === 'payment_recorded' ||
        action === 'payment_updated' ||
        action === 'payment_deleted' ||
        action === 'lot_dispatched' ||
        action === 'lot_assigned' ||
        action === 'lot_approved') &&
      isParty &&
      partyMatches;
    const forAdmin =
      (action === 'lot_pending_review' || action === 'bill_revision_request') && isAdmin;
    if (!forParty && !forAdmin) {
      clearPendingLotNotice?.();
      return;
    }

    shownRef.current = key;
    void refreshNotifications?.();

    if (isParty && forParty && action === 'payment_recorded') {
      const paymentChimeKey = String(pendingLotNotice.lotId || key);
      if (!chimePlayedRef.current.has(paymentChimeKey)) {
        chimePlayedRef.current.add(paymentChimeKey);
        if (chimePlayedRef.current.size > 60) {
          const oldest = chimePlayedRef.current.values().next().value;
          if (oldest !== undefined) chimePlayedRef.current.delete(oldest);
        }
        playPaymentSuccessChime();
      }
    }

    const title =
      action === 'lot_dispatched'
        ? 'New lot dispatched'
        : action === 'lot_assigned'
          ? 'New lot assigned'
          : action === 'lot_approved'
            ? 'Lot approved'
            : action === 'lot_rejected'
              ? 'Lot rejected'
              : action === 'bill_revision_request'
                ? 'Bill change request'
                : action === 'bill_revision_approved'
                  ? 'Bill change approved'
                  : action === 'bill_revision_rejected'
                    ? 'Bill change rejected'
                    : action === 'payment_recorded'
                      ? 'New payment'
                      : action === 'payment_updated'
                        ? 'Payment updated'
                        : action === 'payment_deleted'
                          ? 'Payment removed'
                          : 'Lot awaiting your review';
    const text =
      action === 'lot_dispatched'
        ? 'The business dispatched a new lot to you. Open My Lots to view details and start work.'
        : action === 'lot_assigned'
          ? 'A lot has been assigned to you. Open My Lots to view details.'
          : action === 'lot_approved'
            ? 'The business approved your completed lot. Open My Lots to view.'
            : action === 'lot_rejected'
              ? isParty
                ? 'A lot was rejected. Open it from My Lots to fix and resubmit.'
                : 'A lot was rejected. Open it from Party Ledger to fix and resubmit.'
              : action === 'bill_revision_request'
                ? 'A party requested a bill change. Open Party Ledger to review that lot.'
                : action === 'bill_revision_approved'
                  ? 'The business approved your bill change. Open My Lots to see the updated amount.'
                  : action === 'bill_revision_rejected'
                    ? 'The business rejected your bill change. Open My Lots to review.'
                    : action === 'payment_recorded'
                      ? 'The business recorded a payment for your account. Open My Payments to review.'
                      : action === 'payment_updated'
                        ? 'A payment entry was updated. Open My Payments to review.'
                        : action === 'payment_deleted'
                          ? 'A payment entry was removed from your ledger.'
                          : 'A party submitted a lot for completion approval.';
    const linkPath =
      String(pendingLotNotice.linkPath || '').trim() ||
      (action === 'payment_recorded' || action === 'payment_updated'
        ? '/payments'
        : pendingLotNotice.lotId
          ? `/party-ledger?lotId=${encodeURIComponent(pendingLotNotice.lotId)}`
          : '');

    ownToastOpenRef.current = true;
    Swal.fire({
      toast: true,
      position: 'top-end',
      icon:
        action === 'lot_rejected' || action === 'bill_revision_rejected' || action === 'payment_deleted'
          ? 'warning'
          : action === 'bill_revision_approved' ||
              action === 'payment_recorded' ||
              action === 'payment_updated' ||
              action === 'lot_dispatched' ||
              action === 'lot_approved'
            ? 'success'
            : 'info',
      title,
      text,
      showConfirmButton: Boolean(linkPath),
      confirmButtonText: 'Open',
      showCancelButton: true,
      cancelButtonText: 'Dismiss',
      timer: 12000,
      timerProgressBar: true,
    }).then((result) => {
      ownToastOpenRef.current = false;
      clearPendingLotNotice?.();
      if (result.isConfirmed && linkPath.startsWith('/')) {
        navigate(linkPath);
      }
    });
  }, [pendingLotNotice, isAdmin, isParty, user?.partyId, navigate, clearPendingLotNotice, refreshNotifications]);

  return null;
}
