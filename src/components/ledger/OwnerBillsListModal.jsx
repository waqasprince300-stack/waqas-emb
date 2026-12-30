import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Swal from 'sweetalert2';
import apiService from '../../services/api';
import { useApp } from '../../context/AppContext';
import Loader from '../Loader';
import { Modal } from '../UI';
import { formatDisplayDate } from '../../utils/dateFilters';
import { clearOwnerBillsSessionCache } from '../../utils/ownerBillCache';
import { billBelongsToWorkspace, sortOwnerBillsNewestFirst } from '../../utils/ownerBillDefaults';
import { exportOwnerBillsCsv } from '../../utils/csvExport';

/**
 * OwnerBillsListModal
 * Shows past saved bills history for an owner with view, print, and delete actions.
 * Optimized with zero horizontal scroll ("no slide system"):
 * - Fits 100% within the modal on desktop with clean, fixed proportions
 * - Automatic responsive cards layout on mobile screens
 */
export default function OwnerBillsListModal({
  ownerId,
  ownerName,
  workspaceOptions = [],
  onSwitchOwner = null,
  onClose,
  onSelectBill,
  onCreateNew,
  onBillDeleted,
}) {
  const {
    reportingOwnerBills = [],
    businessOwners = [],
    applyOwnerBillDeletedLocally,
    replaceWorkspaceOwnerBills,
  } = useApp();
  const primaryOwnerId = String(businessOwners?.[0]?.id ?? businessOwners?.[0]?._id ?? '').trim();
  const isPrimaryOwner = !primaryOwnerId || String(ownerId || '').trim() === primaryOwnerId;
  const contextBills = useMemo(
    () =>
      sortOwnerBillsNewestFirst(
        (reportingOwnerBills || []).filter((b) =>
          billBelongsToWorkspace(b, ownerId, { isPrimary: isPrimaryOwner })
        )
      ),
    [reportingOwnerBills, ownerId, isPrimaryOwner]
  );
  const [bills, setBills] = useState(contextBills);
  const [loading, setLoading] = useState(() => contextBills.length === 0);
  const [deletingId, setDeletingId] = useState(null);
  const deletingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const prevOwnerIdRef = useRef(ownerId);
  const contextBillsCountRef = useRef(contextBills.length);
  contextBillsCountRef.current = contextBills.length;

  useEffect(() => {
    const ownerSwitched = String(prevOwnerIdRef.current || '') !== String(ownerId || '');
    prevOwnerIdRef.current = ownerId;
    if (ownerSwitched) {
      setBills(contextBills);
      setLoading(contextBills.length === 0);
    } else if (contextBills.length > 0) {
      setBills(contextBills);
    }
  }, [ownerId, contextBills]);

  const loadBills = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading((prev) => prev && contextBillsCountRef.current === 0);
    try {
      const res = await apiService.getOwnerBills(ownerId);
      if (seq !== loadSeqRef.current) return;
      const fetched = res?.bills || [];
      setBills(fetched);
      if (Array.isArray(res?.bills)) {
        replaceWorkspaceOwnerBills?.(ownerId, fetched);
      }
    } catch (err) {
      if (seq === loadSeqRef.current) {
        console.warn('Could not load owner bills:', err.message);
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [ownerId, replaceWorkspaceOwnerBills]);

  useEffect(() => {
    loadBills();
  }, [loadBills]);

  const handleDelete = async (b) => {
    const billId = String(b?.id || b?._id || '');
    if (deletingId || deletingRef.current || !billId) return;
    const hasNewerBills = bills.some(
      (other) =>
        Number(other.bookNo || 1) > Number(b.bookNo || 1) ||
        (Number(other.bookNo || 1) === Number(b.bookNo || 1) && Number(other.billNo || 1) > Number(b.billNo || 1))
    );

    const res = await Swal.fire({
      title: `Delete Bill #${b.billNo}?`,
      html: hasNewerBills
        ? `<div style="font-size:13px; color:#f87171; margin-bottom:8px; line-height:1.4;">⚠️ <strong>Tawajjo:</strong> Is bill ke baad agle bills ban chuke hain. Isay delete karne se hisab ki chain toot sakti hai.</div>Kya aap waqai is bill ko delete karna chahte hain?`
        : 'Kya aap waqai is saved bill record ko delete karna chahte hain?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Haan, delete karein',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#dc2626',
    });

    if (res.isConfirmed) {
      if (deletingRef.current) return;
      deletingRef.current = true;
      setDeletingId(billId);
      try {
        const delRes = await apiService.deleteOwnerBill(billId, ownerId);
        clearOwnerBillsSessionCache(ownerId);
        setBills((prev) => prev.filter((item) => String(item.id || item._id) !== billId));
        applyOwnerBillDeletedLocally?.(billId);
        const cascadedList = Array.isArray(delRes?.cascadedBillNos) ? delRes.cascadedBillNos : [];
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: `Bill #${b.billNo} deleted`,
          ...(cascadedList.length > 0
            ? { text: `Agle ${cascadedList.length} chained bills (#${cascadedList.join(', #')}) ka Sabqa Baqaya update ho gaya.` }
            : {}),
          showConfirmButton: false,
          timer: cascadedList.length > 0 ? 3200 : 2000,
        });
        loadBills();
        onBillDeleted?.(b, ownerId);
      } catch (err) {
        Swal.fire({
          icon: 'error',
          title: 'Could not delete bill',
          text: err?.message || 'Please try again.',
        });
      } finally {
        deletingRef.current = false;
        setDeletingId(null);
      }
    }
  };

  return (
    <Modal
      wide
      maxWidth="min(96vw, 980px)"
      title={`Saved Bills History — ${ownerName || 'Owner'}`}
      onClose={onClose}
    >
      <div style={{ padding: '0 0 8px' }}>
        {workspaceOptions.length > 1 && onSwitchOwner && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              padding: '8px 12px',
              marginBottom: 12,
              borderRadius: 8,
              background: 'var(--primary-bg, rgba(59, 130, 246, 0.08))',
              border: '1px solid var(--border)',
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
              Workspace / Owner Bill Book:
            </span>
            <select
              className="form-select"
              value={String(ownerId || '')}
              onChange={(e) => onSwitchOwner(e.target.value)}
              style={{
                width: 'auto',
                minWidth: 190,
                padding: '4px 28px 4px 10px',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              {workspaceOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Total <strong>{bills.length}</strong> bills recorded
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {bills.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => exportOwnerBillsCsv(bills, ownerName)}
                style={{ fontWeight: 600, borderRadius: 6 }}
              >
                Export CSV
              </button>
            )}
            {onCreateNew && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  onClose();
                  onCreateNew();
                }}
                style={{ fontWeight: 600, borderRadius: 6 }}
              >
                + Create New Bill
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '40px' }}>
            <Loader />
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>Loading bills...</div>
          </div>
        ) : bills.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>📄</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
              Abhi koi saved bill nahi hai.
            </div>
            <div style={{ fontSize: 12, marginBottom: 16 }}>
              Jab aap pehla bill banayein ge to uska record yahan mehfooz rahega.
            </div>
            {onCreateNew && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  onClose();
                  onCreateNew();
                }}
              >
                Create First Bill
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop / Tablet: Horizontally scrollable inside bordered wrapper on narrow tablets */}
            <div className="bills-history-desktop-table" style={{ border: '1px solid var(--border)', borderRadius: 10, overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <table className="table" style={{ width: '100%', minWidth: 720, tableLayout: 'auto', fontSize: 12, marginBottom: 0 }}>
                <thead>
                  <tr style={{ background: 'var(--primary-bg, #f8fafc)' }}>
                    <th style={{ width: '14%', padding: '10px 8px' }}>Bill #</th>
                    <th style={{ width: '12%', padding: '10px 8px' }}>Tareekh</th>
                    <th style={{ width: '8%', padding: '10px 8px' }}>Lots</th>
                    <th style={{ width: '15%', textAlign: 'right', padding: '10px 8px' }}>Kaam (Rs)</th>
                    <th style={{ width: '15%', textAlign: 'right', padding: '10px 8px' }}>Sabqa (Rs)</th>
                    <th style={{ width: '15%', textAlign: 'right', padding: '10px 8px' }}>Wasooli (Rs)</th>
                    <th style={{ width: '15%', textAlign: 'right', padding: '10px 8px' }}>Kul Baqaya (Rs)</th>
                    <th style={{ width: '60px', textAlign: 'center', padding: '10px 4px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bills.map((b) => (
                    <tr
                      key={b.id || b._id}
                      style={{ cursor: 'pointer', transition: 'background 0.15s' }}
                      onClick={() => {
                        onClose();
                        onSelectBill?.(b);
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--hover-bg, rgba(0,0,0,0.02))'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = ''; }}
                    >
                      <td style={{ padding: '10px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <span style={{ fontWeight: 700, color: 'var(--primary, #2563eb)' }}>
                          Bill #{b.billNo}
                        </span>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginLeft: 4 }}>
                          (Bk {b.bookNo})
                        </span>
                        {Array.isArray(b.auditLog) && b.auditLog.length > 1 && (
                          <span
                            title={`Last change: ${b.auditLog[b.auditLog.length - 1]?.summary || 'Edited'}`}
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              marginLeft: 5,
                              padding: '1px 5px',
                              borderRadius: 99,
                              background: 'rgba(37, 99, 235, 0.1)',
                              color: 'var(--primary, #2563eb)',
                            }}
                          >
                            🕒 {b.auditLog.length}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>{formatDisplayDate(b.date)}</td>
                      <td style={{ padding: '10px 8px', fontWeight: 600 }}>{b.lots?.length || 0}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, padding: '10px 8px', fontVariantNumeric: 'tabular-nums' }}>
                        Rs {Number(b.currentBillTotal || 0).toLocaleString()}
                        {Number(b.unpaidPreviousBillsTotal || 0) > 0 && (
                          <div style={{ fontSize: 10, color: '#38bdf8', fontWeight: 500 }}>
                            +Pichla: Rs {Number(b.unpaidPreviousBillsTotal).toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--warning, #d97706)', padding: '10px 8px', fontVariantNumeric: 'tabular-nums' }}>
                        Rs {Number(b.sabqaBaqaya || 0).toLocaleString()}
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--success, #059669)', padding: '10px 8px', fontVariantNumeric: 'tabular-nums' }}>
                        Rs {Number(b.totalPaymentsReceived || 0).toLocaleString()}
                        {Number(b.totalDeductions || 0) > 0 && (
                          <div style={{ fontSize: 10, color: '#f87171', fontWeight: 500 }}>
                            Katoti: -Rs {Number(b.totalDeductions).toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 800, color: 'var(--primary, #1e40af)', padding: '10px 8px', fontVariantNumeric: 'tabular-nums' }}>
                        <div>Rs {Number(b.grandTotalBaqaya || 0).toLocaleString()}</div>
                        {Number(b.totalPostBillSettled || 0) > 0 && (
                          <div style={{ fontSize: 10, color: 'var(--success, #059669)', fontWeight: 600 }}>
                            Issued Rs {Number(b.issuedNetPayable ?? (Number(b.grandTotalBaqaya || 0) + Number(b.totalPostBillSettled || 0))).toLocaleString()} · Bill Par −Rs {Number(b.totalPostBillSettled).toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', padding: '10px 4px' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          {b.status !== 'draft' && (
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => {
                                onClose();
                                onSelectBill?.(b, { focusPostBill: true });
                              }}
                              title="Bill Par Cash Wasooli / Claim Darj Karein"
                              style={{ color: 'var(--success, #15803d)', cursor: 'pointer', background: 'transparent', border: 'none', padding: '2px 4px' }}
                            >
                              💵
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => {
                              onClose();
                              onSelectBill?.(b);
                            }}
                            title="View / Print Bill"
                            style={{ color: 'var(--primary, #2563eb)', cursor: 'pointer', background: 'transparent', border: 'none', padding: '2px 4px' }}
                          >
                            👁️
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            disabled={Boolean(deletingId)}
                            onClick={() => handleDelete(b)}
                            title="Delete Bill"
                            style={{
                              color: 'var(--danger, #dc2626)',
                              cursor: deletingId ? 'not-allowed' : 'pointer',
                              opacity: deletingId ? 0.5 : 1,
                              background: 'transparent',
                              border: 'none',
                              padding: '2px 4px',
                            }}
                          >
                            {deletingId === String(b.id || b._id) ? '…' : '🗑️'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile View: Clean stacked cards (No horizontal slide) */}
            <div className="bills-history-mobile-cards" style={{ display: 'none', flexDirection: 'column', gap: 10 }}>
              {bills.map((b) => (
                <div
                  key={b.id || b._id}
                  style={{
                    background: 'var(--card-bg, #ffffff)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '12px 14px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                    <div>
                      <strong style={{ color: 'var(--primary, #2563eb)', fontSize: 14 }}>
                        Bill #{b.billNo}
                      </strong>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>
                        Book {b.bookNo} · {b.lots?.length || 0} lots
                      </span>
                      {Array.isArray(b.auditLog) && b.auditLog.length > 1 && (
                        <span
                          title={`Last change: ${b.auditLog[b.auditLog.length - 1]?.summary || 'Edited'}`}
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            marginLeft: 6,
                            padding: '1px 5px',
                            borderRadius: 99,
                            background: 'rgba(37, 99, 235, 0.1)',
                            color: 'var(--primary, #2563eb)',
                          }}
                        >
                          🕒 {b.auditLog.length}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {formatDisplayDate(b.date)}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px', fontSize: 12, marginBottom: 10 }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Kaam:</span>{' '}
                      <strong>Rs {Number(b.currentBillTotal || 0).toLocaleString()}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Sabqa:</span>{' '}
                      <strong style={{ color: 'var(--warning, #d97706)' }}>Rs {Number(b.sabqaBaqaya || 0).toLocaleString()}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Wasooli:</span>{' '}
                      <strong style={{ color: 'var(--success, #059669)' }}>Rs {Number(b.totalPaymentsReceived || 0).toLocaleString()}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Kul Baqaya:</span>{' '}
                      <strong style={{ color: 'var(--primary, #1e40af)', fontSize: 13 }}>Rs {Number(b.grandTotalBaqaya || 0).toLocaleString()}</strong>
                      {Number(b.totalPostBillSettled || 0) > 0 && (
                        <div style={{ fontSize: 10.5, color: 'var(--success, #059669)', fontWeight: 600 }}>
                          Issued Rs {Number(b.issuedNetPayable ?? (Number(b.grandTotalBaqaya || 0) + Number(b.totalPostBillSettled || 0))).toLocaleString()} · Bill Par −Rs {Number(b.totalPostBillSettled).toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 8, flexWrap: 'wrap' }}>
                    {b.status !== 'draft' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          onClose();
                          onSelectBill?.(b, { focusPostBill: true });
                        }}
                        style={{ fontSize: 12, padding: '4px 10px', color: 'var(--success, #15803d)', fontWeight: 700 }}
                      >
                        💵 Wasooli / Claim
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        onClose();
                        onSelectBill?.(b);
                      }}
                      style={{ fontSize: 12, padding: '4px 10px' }}
                    >
                      👁️ View / Print
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={Boolean(deletingId)}
                      onClick={() => handleDelete(b)}
                      style={{ fontSize: 12, padding: '4px 10px' }}
                    >
                      {deletingId === String(b.id || b._id) ? 'Deleting…' : '🗑️ Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <style>{`
        @media (max-width: 680px) {
          .bills-history-desktop-table {
            display: none !important;
          }
          .bills-history-mobile-cards {
            display: flex !important;
          }
        }
      `}</style>
    </Modal>
  );
}
