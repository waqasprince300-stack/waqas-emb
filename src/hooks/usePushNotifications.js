import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import apiService from '../services/api';
import { useAuth } from '../context/AuthContext';

const PUBLIC_VAPID_KEY =
  (typeof process !== 'undefined' && process.env?.REACT_APP_VAPID_PUBLIC_KEY) ||
  'BAqcRBMh_MAzF9thiFb-PwhcpdZq22AdVkNDnR-Ci7CDiNpfiFXXHVBZQaer_1rgXQJxzmwWIH9UO9vmVj5xqNo';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const PushNotificationsContext = createContext(null);

function usePushNotificationsInternal({ isAuthenticated = false, userId = '', userRole = '', autoSyncIfGranted = true } = {}) {
  const isSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const [permission, setPermission] = useState(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const syncedUserKeyRef = useRef('');

  const getCurrentPushSubscription = useCallback(async () => {
    if (!isSupported) return { registration: null, subscription: null };
    try {
      if ('Notification' in window) {
        setPermission(Notification.permission);
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      setIsSubscribed(Boolean(subscription));
      return { registration, subscription };
    } catch (e) {
      console.warn('[usePushNotifications] check error:', e);
      return { registration: null, subscription: null };
    }
  }, [isSupported]);

  // Check existing push subscription status
  const checkSubscription = useCallback(async () => {
    const { subscription } = await getCurrentPushSubscription();
    return Boolean(subscription);
  }, [getCurrentPushSubscription]);

  // Request permission & subscribe to push notifications
  const subscribeToPush = useCallback(async () => {
    if (!isSupported) {
      const msg = 'Push notifications is browser par supported nahi hain.';
      setError(msg);
      throw new Error(msg);
    }

    setLoading(true);
    setError(null);

    try {
      // Ensure service worker is registered
      let registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        registration = await navigator.serviceWorker.register('/sw.js');
      }
      await navigator.serviceWorker.ready;

      // Request browser permission
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm !== 'granted') {
        setLoading(false);
        if (perm === 'denied') {
          const deniedErr = 'Notifications block hain. Browser k lock icon (🔒) se allow karein.';
          setError(deniedErr);
          throw new Error(deniedErr);
        }
        return { success: false, reason: 'dismissed' };
      }

      // Subscribe to PushManager
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY),
        });
      }

      // Send subscription object to backend API
      const subPayload = subscription.toJSON ? subscription.toJSON() : subscription;
      await apiService.subscribePushNotification(subPayload);
      try {
        const userKey = String(userId || 'auth');
        if (subscription?.endpoint) {
          sessionStorage.setItem(`push_synced_ep_${userKey}`, subscription.endpoint);
        }
      } catch {
        /* ignore sessionStorage errors */
      }

      setIsSubscribed(true);
      setLoading(false);
      return { success: true };
    } catch (err) {
      setLoading(false);
      const errMsg = err?.message || 'Push notification subscribe karne mein masla aaya.';
      setError(errMsg);
      throw err;
    }
  }, [isSupported, userId]);

  // If user already granted permission, ensure backend has their active push token silently once per user session
  useEffect(() => {
    const isPushRoleEligible = !userRole || userRole === 'admin' || userRole === 'party';
    if (!isAuthenticated || !isSupported || !isPushRoleEligible) {
      syncedUserKeyRef.current = '';
      return undefined;
    }
    const userKey = String(userId || 'auth');
    if (syncedUserKeyRef.current === userKey) return undefined;

    let cancelled = false;
    getCurrentPushSubscription().then(async ({ registration, subscription }) => {
      if (cancelled) return;
      if (Notification.permission === 'granted' && autoSyncIfGranted && registration) {
        syncedUserKeyRef.current = userKey;
        try {
          let sub = subscription;
          if (!sub) {
            sub = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY),
            });
          }
          if (cancelled) return;
          const endpoint = String(sub?.endpoint || '');
          let alreadySynced = false;
          try {
            alreadySynced = Boolean(endpoint && sessionStorage.getItem(`push_synced_ep_${userKey}`) === endpoint);
          } catch {
            /* ignore */
          }
          if (alreadySynced) {
            setIsSubscribed(true);
            return;
          }
          const payload = sub.toJSON ? sub.toJSON() : sub;
          await apiService.subscribePushNotification(payload);
          try {
            if (endpoint) sessionStorage.setItem(`push_synced_ep_${userKey}`, endpoint);
          } catch {
            /* ignore */
          }
          setIsSubscribed(true);
        } catch (e) {
          syncedUserKeyRef.current = '';
          console.warn('[usePushNotifications] Auto-sync quiet error:', e);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, userId, userRole, isSupported, autoSyncIfGranted, getCurrentPushSubscription]);

  return useMemo(
    () => ({
      isSupported,
      permission,
      isSubscribed,
      loading,
      error,
      subscribeToPush,
      checkSubscription,
    }),
    [isSupported, permission, isSubscribed, loading, error, subscribeToPush, checkSubscription]
  );
}

export function PushNotificationsProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const value = usePushNotificationsInternal({
    isAuthenticated,
    userId: user?._id || user?.id || '',
    userRole: user?.role || '',
    autoSyncIfGranted: true,
  });
  return (
    <PushNotificationsContext.Provider value={value}>
      {children}
    </PushNotificationsContext.Provider>
  );
}

export function usePushNotifications({ isAuthenticated = false, autoSyncIfGranted = true } = {}) {
  const shared = useContext(PushNotificationsContext);
  if (shared) return shared;
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return usePushNotificationsInternal({ isAuthenticated, autoSyncIfGranted });
}

export default usePushNotifications;
