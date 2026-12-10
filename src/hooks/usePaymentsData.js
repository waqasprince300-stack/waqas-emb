import { useState, useCallback, useMemo } from 'react';
import { apiService } from '../services/api';
import { businessOwnerIdToString } from '../utils/lotNormalizer';

export const INITIAL_PAYMENTS = [];

export function usePaymentsData({ trackWrite, userRole, activeBusinessOwnerId }) {
  const [adminReportingPayments, setAdminReportingPayments] = useState(INITIAL_PAYMENTS);
  const [partyCrossPayments, setPartyCrossPayments] = useState(INITIAL_PAYMENTS);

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
      if (userRole === 'admin') {
        setAdminReportingPayments((arr) => [...arr, payment]);
      }
      if (userRole === 'party') {
        setPartyCrossPayments((arr) => [...arr, payment]);
      }
      return payment;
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
      const applyUpdate = (arr) =>
        arr.map((x) => (String(x.id || x._id) === idStr ? { ...x, ...updated } : x));
      if (userRole === 'admin') {
        setAdminReportingPayments(applyUpdate);
      }
      if (userRole === 'party') {
        setPartyCrossPayments(applyUpdate);
      }
      return updated;
    },
    [trackWrite, userRole]
  );

  const deletePayment = useCallback(
    async (id, opts = {}) => {
      const { businessOwnerId } = opts;
      await trackWrite(apiService.deletePayment(id, businessOwnerId));
      const idStr = String(id);
      if (userRole === 'admin') {
        setAdminReportingPayments((arr) => arr.filter((x) => String(x.id || x._id) !== idStr));
      }
      if (userRole === 'party') {
        setPartyCrossPayments((arr) => arr.filter((x) => String(x.id || x._id) !== idStr));
      }
    },
    [trackWrite, userRole]
  );

  return {
    payments,
    adminReportingPayments,
    setAdminReportingPayments,
    partyCrossPayments,
    setPartyCrossPayments,
    addPayment,
    updatePayment,
    deletePayment,
  };
}
