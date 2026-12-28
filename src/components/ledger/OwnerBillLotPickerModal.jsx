import React, { useState, useMemo } from 'react';
import Swal from 'sweetalert2';
import { Modal } from '../UI';
import { LotKindBadge } from '../lots/LotVisuals';
import { lotStatusTone, adminStatusShortLabel, pairLinkedLots } from '../../utils/lotStatusVisuals';
import {
  STANDARD_BILL_LOTS_LIMIT,
  resolveCandidateBillableAmount,
} from './ownerBillHelpers';

export default function LotPickerModal({
  availableLots,
  currentlySelectedLotIds,
  existingBillId = '',
  manualLotsCount = 0,
  currentBillNo = 1,
  onClose,
  onConfirm,
}) {
  const [selectedIds, setSelectedIds] = useState(new Set(currentlySelectedLotIds));
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [showDirectCompleted, setShowDirectCompleted] = useState(false);
  const maxSelectable = Math.max(0, STANDARD_BILL_LOTS_LIMIT - Number(manualLotsCount || 0));

  const directCompletedCount = useMemo(
    () => (availableLots || []).filter((l) => l._isDirectCompletedUnbilled).length,
    [availableLots]
  );

  const unbilledLots = useMemo(() => {
    const selectedSet = new Set(currentlySelectedLotIds || []);
    return (availableLots || []).filter((l) => {
      const id = String(l.id || l._id);
      if (selectedSet.has(id)) return true;
      if (existingBillId && String(l.ownerBillId || '') === String(existingBillId)) return true;
      if (l._isDirectCompletedUnbilled) return showDirectCompleted;
      const isReceivedBack = l.status === 'received back' || !l.status;
      return isReceivedBack && !l.ownerBillId && !l.billedInBillNo;
    });
  }, [availableLots, currentlySelectedLotIds, existingBillId, showDirectCompleted]);

  const filtered = useMemo(() => {
    let list = unbilledLots;
    if (kindFilter === 'dupatta') {
      list = list.filter((l) => l.suitComponent === 'dupatta');
    } else if (kindFilter === 'main') {
      list = list.filter((l) => l.suitComponent !== 'dupatta');
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (l) =>
          String(l.lotNumber || l.lotNo || '').toLowerCase().includes(q) ||
          String(l.designNo || '').toLowerCase().includes(q)
      );
    }
    return pairLinkedLots(list);
  }, [unbilledLots, search, kindFilter]);

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= maxSelectable) {
          Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'info',
            title: `Standard Bill Capacity: Maximum ${STANDARD_BILL_LOTS_LIMIT} lots!`,
            text:
              manualLotsCount > 0
                ? `${manualLotsCount} manual row pehle se add hai, is liye ${maxSelectable} inventory lots select ho sakti hain.`
                : `Ek standard physical bill par ${STANDARD_BILL_LOTS_LIMIT} lots aati hain. Baqi lots ka agla bill banayein.`,
            timer: 3200,
            showConfirmButton: false,
          });
          return prev;
        }
        next.add(id);
      }
      return next;
    });
  };

  const selectFirstBatch = () => {
    const first = filtered.slice(0, maxSelectable).map((l) => String(l.id || l._id));
    setSelectedIds(new Set(first));
  };

  const selectNextBatch = () => {
    const next = filtered.slice(maxSelectable, maxSelectable * 2).map((l) => String(l.id || l._id));
    setSelectedIds(new Set(next));
  };

  const clearAll = () => setSelectedIds(new Set());

  const handleApply = () => {
    const chosen = availableLots.filter((l) => selectedIds.has(String(l.id || l._id)));
    onConfirm(chosen);
  };

  return (
    <Modal title={`📦 Select Lots from Inventory (Standard Bill: ${STANDARD_BILL_LOTS_LIMIT} Lots)`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {unbilledLots.length > STANDARD_BILL_LOTS_LIMIT && (
          <div
            style={{
              background: 'rgba(59, 130, 246, 0.1)',
              border: '1px solid rgba(59, 130, 246, 0.25)',
              borderRadius: 8,
              padding: '7px 12px',
              fontSize: 12,
              color: 'var(--primary, #1d4ed8)',
              lineHeight: 1.4,
            }}
          >
            ℹ️ <strong>Standard Bill Book Size ({STANDARD_BILL_LOTS_LIMIT} Lots/Page):</strong> Total {unbilledLots.length} billable lots hain. Pehle {STANDARD_BILL_LOTS_LIMIT} lots ka Bill #{currentBillNo || 1} banayein, baqi lots agle bill mein jayeingi.
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="Search Lot# ya Design#..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="form-input"
            style={{ flex: 1, minWidth: 160, padding: '6px 10px', fontSize: 13 }}
          />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={selectFirstBatch}
              style={{ fontWeight: 700, color: 'var(--primary, #1d4ed8)', borderColor: 'var(--border)' }}
            >
              ⚡ Pehle {maxSelectable} Lots (Bill #{currentBillNo || 1})
            </button>
            {filtered.length > maxSelectable && maxSelectable > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={selectNextBatch}
                style={{ fontWeight: 700, color: 'var(--purple, #7c3aed)', borderColor: 'var(--border)' }}
              >
                ⚡ Agle Lots (Lots {maxSelectable + 1}-{Math.min(maxSelectable * 2, filtered.length)})
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-xs" onClick={clearAll}>
              Clear
            </button>
          </div>
        </div>

        <div className="lot-status-chips hide-scrollbar" style={{ padding: '2px 0' }}>
          {[
            { value: 'all', label: `All (${unbilledLots.length})` },
            { value: 'main', label: `Main / Single (${unbilledLots.filter((x) => x.suitComponent !== 'dupatta').length})` },
            { value: 'dupatta', label: `Dupatta (${unbilledLots.filter((x) => x.suitComponent === 'dupatta').length})` },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`lot-status-chip lot-tone--all${kindFilter === opt.value ? ' is-active' : ''}`}
              onClick={() => setKindFilter(opt.value)}
            >
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        {directCompletedCount > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              padding: '6px 10px',
              borderRadius: 8,
              background: 'var(--body-bg, #f8fafc)',
              border: '1px solid var(--border)',
              fontSize: 11.5,
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              <strong>{directCompletedCount}</strong> direct-completed {directCompletedCount === 1 ? 'lot' : 'lots'} baghair Bill# ke maujood hain.
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => setShowDirectCompleted((v) => !v)}
              style={{ fontWeight: 700 }}
            >
              {showDirectCompleted ? 'Hide Direct-Completed' : `Show Direct-Completed (${directCompletedCount})`}
            </button>
          </div>
        )}

        <div style={{ maxHeight: '340px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card-bg)' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
              Koi lot nahi mili.
            </div>
          ) : (
            filtered.map((l, lIdx) => {
              const id = String(l.id || l._id);
              const checked = selectedIds.has(id);
              const qty = Number(l.suitQuantity || l.pieces || l.quantity || 0);
              const settledAlready = Number(l._ownerSettledAmount || 0);
              const amt = resolveCandidateBillableAmount(l);
              let rate = settledAlready > 0 ? 0 : Number(l.ownerRate || l.rate || 0);
              if (!rate && qty > 0 && amt > 0) {
                const rawRate = amt / qty;
                rate = rawRate % 1 === 0 ? rawRate : Math.round(rawRate * 100) / 100;
              }

              return (
                <div
                  key={id}
                  onClick={() => toggle(id)}
                  className={l.suitComponent === 'dupatta' ? 'lot-row-dupatta' : ''}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderBottom: '1px solid var(--border)',
                    cursor: 'pointer',
                    background: checked ? 'var(--primary-bg, #eff6ff)' : undefined,
                    transition: 'background 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      style={{ width: 16, height: 16, cursor: 'pointer' }}
                    />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>#{lIdx + 1}</span>
                        <span>Lot #{l.lotNumber || l.lotNo || '—'}</span>
                        <LotKindBadge lot={l} compact />
                        <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>(Design: {l.designNo || '—'})</span>
                        <span className={`lot-tone-pill lot-tone--${lotStatusTone(l.status || 'received back')}`}>
                          {adminStatusShortLabel(l.status || 'received back')}
                        </span>
                        {l._isDirectCompletedUnbilled && (
                          <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                            Direct Complete (No Bill#)
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {qty} pcs {rate > 0 ? `@ Rs ${rate}` : ''} {l.fabric ? `• ${l.fabric}` : ''}
                        {settledAlready > 0 ? ` • Already billed: Rs ${settledAlready.toLocaleString()}` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 13, color: 'var(--primary, #1e40af)' }}>
                    Rs {amt.toLocaleString()}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: selectedIds.size === STANDARD_BILL_LOTS_LIMIT ? 'var(--success, #15803d)' : 'var(--text-primary)' }}>
            Selected: {selectedIds.size} / {STANDARD_BILL_LOTS_LIMIT} Lots {selectedIds.size === STANDARD_BILL_LOTS_LIMIT ? ' (Standard Bill Full)' : ''}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleApply}
              disabled={selectedIds.size === 0}
            >
              Bill mein Shamil Karein ({selectedIds.size})
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
