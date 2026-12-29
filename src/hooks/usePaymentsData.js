import { useState, useCallback, useMemo, useRef } from 'react';
import { apiService } from '../services/api';
import { businessOwnerIdToString } from '../utils/lotNormalizer';
import { createRecentWriteRegistry } from '../utils/recentWrites';

export const INITIAL_PAYMENTS = [];

export function usePaymentsData({ trackWrite, userRole, activeBusinessOwnerId }) {
  const [adminReportingPayments, setAdminReportingPayments] = useState(INITIAL_PAYMENTS);
  const [partyCrossPayments, setPartyCrossPayments] = useState(INITIAL_PAYMENTS);
  /** Recent local payment writes, re-applied over stale bootstrap snapshots (prevents old totals flashing). */
  const recentWritesRef = useRef(null);
  if (!recentWritesRef.current) recentWritesRef.current = createRecentWriteRegistry();

  const reconcileServerPayments = useCallback(
    (list) => recentWritesRef.current.reconcile(list),
    []
  );
  const resetRecentPaymentWrites = useCallback(() => recentWritesRef.current.clear(), []);

  const payments = useMemo(() => {
    if (userRole === 'admin') {
      const active = String(activeBusinessOwnerId ?? '').trim();
      if (!active) return adminReportingPayments;
      return adminReportingPayments.filter((p) => {
        const target = businessOwnerIdToString(p?.businessOwnerId);
        return !target || target === active;
      });
    }
    if (userRole === 'party') {
      return partyCrossPayments;
    }
    return INITIAL_PAYMENTS;
  }, [userRole, activeBusinessOwnerId, adminReportingPayments, partyCrossPayments]);

  const addPayment = useCallback(
    async (p, opts = {}) => {
      const { businessOwnerId } = opts;
      const payment = await trackWrite(
        apiService.createPayment({ ...p, amount: Number(p.amount) }, businessOwnerId)
      );
      const hasLocalSlip = typeof p?.receipt === 'string' && p.receipt.trim() !== '';
      const hydrated = hasLocalSlip
        ? { ...payment, receipt: p.receipt, hasReceipt: true }
        : payment;
      recentWritesRef.current.recordUpsert(hydrated);
      if (userRole === 'admin') {
        setAdminReportingPayments((arr) => [...arr, hydrated]);
      }
      if (userRole === 'party') {
        setPartyCrossPayments((arr) => [...arr, hydrated]);
      }
      return hydrated;
    },
    [trackWrite, userRole]
  );

  const updatePayment = useCallback(
    async (id, patch, opts = {}) => {
      const { businessOwnerId } = opts;
      const updated = await trackWrite(
        apiService.updatePayment(id, patch, businessOwnerId)
      );
      const idStr = String(id);
      const sentReceipt = Object.prototype.hasOwnProperty.call(patch || {}, 'receipt');
      const hydrated = sentReceipt
        ? {
            ...updated,
            receipt: patch.receipt ?? '',
            hasReceipt: Boolean(patch.receipt && String(patch.receipt).trim() !== ''),
          }
        : updated;
      recentWritesRef.current.recordUpsert({ ...hydrated, id: idStr });
      const applyUpdate = (arr) =>
        arr.map((x) => (String(x.id || x._id) === idStr ? { ...x, ...hydrated } : x));
      if (userRole === 'admin') {
        setAdminReportingPayments(applyUpdate);
      }
      if (userRole === 'party') {
        setPartyCrossPayments(applyUpdate);
      }
      return hydrated;
    },
    [trackWrite, userRole]
  );

  const deletePayment = useCallback(
    async (id, opts = {}) => {
      const { businessOwnerId } = opts;
      await trackWrite(apiService.deletePayment(id, businessOwnerId));
      const idStr = String(id);
      recentWritesRef.current.recordDelete(idStr);
      if (userRole === 'admin') {
        setAdminReportingPayments((arr) => arr.filter((x) => String(x.id || x._id) !== idStr));
      }
      if (userRole === 'party') {
        setPartyCrossPayments((arr) => arr.filter((x) => String(x.id || x._id) !== idStr));
      }
    },
    [trackWrite, userRole]
  );

  const applyPaymentPatchedLocally = useCallback(
    (rawPayment) => {
      if (!rawPayment || typeof rawPayment !== 'object') return;
      const idStr = String(rawPayment.id || rawPayment._id || '').trim();
      if (!idStr) return;
      const normalized = { ...rawPayment, id: idStr };
      recentWritesRef.current.recordUpsert(normalized);
      if (userRole === 'admin') {
        setAdminReportingPayments((arr) => {
          const exists = arr.some((x) => String(x.id || x._id || '') === idStr);
          return exists
            ? arr.map((x) => (String(x.id || x._id || '') === idStr ? { ...x, ...normalized } : x))
            : [...arr, normalized];
        });
      }
    },
    [userRole]
  );

  return useMemo(
    () => ({
      payments,
      adminReportingPayments,
      setAdminReportingPayments,
      partyCrossPayments,
      setPartyCrossPayments,
      addPayment,
      updatePayment,
      deletePayment,
      applyPaymentPatchedLocally,
      reconcileServerPayments,
      resetRecentPaymentWrites,
    }),
    [
      payments,
      adminReportingPayments,
      partyCrossPayments,
      addPayment,
      updatePayment,
      deletePayment,
      applyPaymentPatchedLocally,
      reconcileServerPayments,
      resetRecentPaymentWrites,
    ]
  );
}
