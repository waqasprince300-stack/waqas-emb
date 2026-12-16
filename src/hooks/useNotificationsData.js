import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { apiService } from '../services/api';

const NOTIFICATION_REFRESH_COOLDOWN_MS = 5000;

const PARTY_LEDGER_NOTIFICATION_TYPES = new Set([
  'lot_rejected',
  'lot_approved',
  'lot_dispatched',
  'lot_assigned',
  'lot_updated',
  'lot_deleted',
  'bill_revision_approved',
  'bill_revision_rejected',
]);

function sameNotificationsList(prev, next) {
  if (prev === next) return true;
  if (!Array.isArray(prev) || !Array.isArray(next) || prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (String(a?.id || a?._id || '') !== String(b?.id || b?._id || '')) return false;
    if ((a?.readAt || null) !== (b?.readAt || null)) return false;
    if ((a?.updatedAt || null) !== (b?.updatedAt || null)) return false;
    if ((a?.title || '') !== (b?.title || '')) return false;
    if ((a?.message || '') !== (b?.message || '')) return false;
  }
  return true;
}

function sameAnnouncement(prev, next) {
  if (prev === next) return true;
  if (!prev && !next) return true;
  if (!prev || !next) return false;
  return (
    String(prev.id || prev._id || '') === String(next.id || next._id || '') &&
    (prev.title || '') === (next.title || '') &&
    (prev.body || '') === (next.body || '') &&
    (prev.severity || '') === (next.severity || '') &&
    Boolean(prev.isActive) === Boolean(next.isActive) &&
    (prev.updatedAt || null) === (next.updatedAt || null)
  );
}

export function matchesNotificationContext(n, { category, type, types, lotId } = {}) {
  if (!n) return false;
  if (lotId && String(n.lotId || '').trim() === String(lotId).trim()) return true;
  const nType = String(n.type || '');
  if (type && nType === type) return true;
  if (Array.isArray(types) && types.includes(nType)) return true;
  if (category === 'review_lots' && nType === 'lot_pending_review') return true;
  if (category === 'party_ledger' && PARTY_LEDGER_NOTIFICATION_TYPES.has(nType)) return true;
  if (category === 'bill_revision' && nType === 'bill_revision_request') return true;
  if (category === 'payments' && ['payment_recorded', 'payment_updated', 'payment_deleted'].includes(nType)) return true;
  return false;
}

export function useNotificationsData({ isAuthenticated, userRole, userId = '' }) {
  const [notifications, setNotifications] = useState([]);
  const notificationsRef = useRef([]);
  notificationsRef.current = notifications;
  const [notificationUnreadCount, setNotificationUnreadCount] = useState(0);
  const [pendingLotNotice, setPendingLotNotice] = useState(null);
  const [activeAnnouncement, setActiveAnnouncement] = useState(null);
  const [partyMotivation, setPartyMotivation] = useState(null);
  const hasFetchedOnceRef = useRef(false);
  const inFlightRef = useRef(null);
  const lastFetchedAtRef = useRef(0);

  const refreshNotifications = useCallback(
    async ({ force = false } = {}) => {
      if (!isAuthenticated) return undefined;
      if (userRole !== 'admin' && userRole !== 'party') return undefined;
      if (inFlightRef.current) return inFlightRef.current;
      if (
        !force &&
        lastFetchedAtRef.current > 0 &&
        Date.now() - lastFetchedAtRef.current < NOTIFICATION_REFRESH_COOLDOWN_MS
      ) {
        return undefined;
      }

      const promise = (async () => {
        try {
          const [list, countRes, broadcasts] = await Promise.all([
            apiService.getNotifications(),
            apiService.getNotificationUnreadCount(),
            apiService.getActiveBroadcasts(),
          ]);
          hasFetchedOnceRef.current = true;
          lastFetchedAtRef.current = Date.now();
          const nextList = Array.isArray(list) ? list : [];
          const nextCount = Number(countRes?.count) || 0;
          const nextAnn = Array.isArray(broadcasts) && broadcasts.length > 0 ? broadcasts[0] : null;

          setNotifications((prev) => (sameNotificationsList(prev, nextList) ? prev : nextList));
          setNotificationUnreadCount((prev) => (prev === nextCount ? prev : nextCount));
          setActiveAnnouncement((prev) => (sameAnnouncement(prev, nextAnn) ? prev : nextAnn));
        } catch (err) {
          console.warn('Notifications refresh failed', err);
        } finally {
          if (inFlightRef.current === promise) {
            inFlightRef.current = null;
          }
        }
      })();

      inFlightRef.current = promise;
      return promise;
    },
    [isAuthenticated, userRole]
  );

  const refreshPartyMotivation = useCallback(async () => {
    if (!isAuthenticated || userRole !== 'party') return;
    try {
      const result = await apiService.getPartyMotivation();
      setPartyMotivation(result || null);
    } catch (err) {
      console.warn('Party motivation fetch failed', err);
    }
  }, [isAuthenticated, userRole]);

  const markNotificationRead = useCallback(async (id) => {
    if (!id) return;
    const now = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) =>
        String(n.id || n._id) === String(id)
          ? { ...n, readAt: n.readAt || now }
          : n
      )
    );
    setNotificationUnreadCount((c) => Math.max(0, c - 1));
    try {
      await apiService.markNotificationRead(id);
    } catch (err) {
      console.warn('Mark notification read failed', err);
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));
    setNotificationUnreadCount(0);
    setPendingLotNotice(null);
    try {
      await apiService.markAllNotificationsRead();
    } catch (err) {
      console.warn('Mark all notifications read failed', err);
    }
  }, []);

  const applyLocalNotificationsReadByContext = useCallback((criteria = {}) => {
    const now = new Date().toISOString();
    const matchedCount = notificationsRef.current.reduce(
      (count, n) => (!n.readAt && matchesNotificationContext(n, criteria) ? count + 1 : count),
      0
    );

    if (matchedCount > 0) {
      setNotifications((prev) =>
        prev.map((n) => (!n.readAt && matchesNotificationContext(n, criteria) ? { ...n, readAt: now } : n))
      );
      setNotificationUnreadCount((c) => Math.max(0, c - matchedCount));
    }
    return matchedCount;
  }, []);

  const markNotificationsReadByContext = useCallback(
    async ({ category, type, types, lotId } = {}) => {
      if (!isAuthenticated) return;
      const matchedCount = applyLocalNotificationsReadByContext({ category, type, types, lotId });
      if (hasFetchedOnceRef.current && matchedCount === 0) return;

      try {
        await apiService.markNotificationsReadByContext({ category, type, types, lotId });
      } catch (err) {
        console.warn('markNotificationsReadByContext failed', err);
      }
    },
    [isAuthenticated, applyLocalNotificationsReadByContext]
  );

  const clearPendingLotNotice = useCallback(() => setPendingLotNotice(null), []);

  useEffect(() => {
    hasFetchedOnceRef.current = false;
    lastFetchedAtRef.current = 0;
    inFlightRef.current = null;
    setNotifications([]);
    setNotificationUnreadCount(0);
    setPendingLotNotice(null);
    setActiveAnnouncement(null);
    setPartyMotivation(null);
    if (!isAuthenticated || (userRole !== 'admin' && userRole !== 'party')) {
      return undefined;
    }
    void refreshNotifications({ force: true });
    if (userRole === 'party') {
      void refreshPartyMotivation();
    }
    return undefined;
  }, [isAuthenticated, userRole, userId, refreshNotifications, refreshPartyMotivation]);

  return useMemo(
    () => ({
      notifications,
      setNotifications,
      notificationUnreadCount,
      setNotificationUnreadCount,
      pendingLotNotice,
      setPendingLotNotice,
      activeAnnouncement,
      setActiveAnnouncement,
      partyMotivation,
      setPartyMotivation,
      refreshNotifications,
      refreshPartyMotivation,
      markNotificationRead,
      markAllNotificationsRead,
      markNotificationsReadByContext,
      applyLocalNotificationsReadByContext,
      clearPendingLotNotice,
    }),
    [
      notifications,
      notificationUnreadCount,
      pendingLotNotice,
      activeAnnouncement,
      partyMotivation,
      refreshNotifications,
      refreshPartyMotivation,
      markNotificationRead,
      markAllNotificationsRead,
      markNotificationsReadByContext,
      applyLocalNotificationsReadByContext,
      clearPendingLotNotice,
    ]
  );
}
