import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { lockBodyScroll, unlockBodyScroll, registerModalEscape } from './UI';
import { partyFacingLotStatusLabel } from '../utils/partyFacingLabels';

function formatSearchLotNo(l) {
  const raw = String(l?.lotNo || l?.lotNumber || '').trim();
  if (!raw) return '';
  if (l?.suitComponent === 'dupatta' && !/-d$/i.test(raw) && !/\(d\)$/i.test(raw)) {
    return `${raw}-D`;
  }
  return raw;
}

export default function GlobalQuickSearch({ isOpen, onClose }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin, isParty, isSuperAdmin, isPersonalKhata } = useAuth();
  const {
    reportingLots = [],
    ghausiaLots = [],
    partyCrossLots = [],
    partyCrossPartyEdits = {},
    parties = [],
    reportingOwnerBills = [],
    getPartyName,
  } = useApp();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const itemRefs = useRef({});

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      lockBodyScroll();
      const unregisterEscape = registerModalEscape(() => onCloseRef.current?.());
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => {
        clearTimeout(t);
        unregisterEscape();
        unlockBodyScroll();
      };
    }
    return undefined;
  }, [isOpen]);

  const results = useMemo(() => {
    const q = String(query || '').trim().toLowerCase();
    const items = [];

    if (isAdmin) {
      // Quick actions
      const adminActions = [
        { key: 'act-lot', group: 'Quick Actions', icon: '➕', title: 'Add New Lot', subtitle: 'Open new lot form in Work Spaces', actionEvent: 'open-new-lot', actionPath: '/ghausia' },
        { key: 'act-pay', group: 'Quick Actions', icon: '💵', title: 'Record Payment', subtitle: 'Add Received / Paid payment', actionEvent: 'open-new-payment', actionPath: '/payments' },
        { key: 'act-ledger', group: 'Quick Actions', icon: '📒', title: 'Party Ledger', subtitle: 'View all party lots and status', to: '/party-ledger' },
        { key: 'act-review', group: 'Quick Actions', icon: '✅', title: 'Review Lots', subtitle: 'Pending completions & revisions', to: '/review-lots' },
        { key: 'act-rates', group: 'Quick Actions', icon: '🧮', title: 'Rate Calculations', subtitle: 'Stitch & embroidery rate calculator', to: '/rate-calculations' },
        { key: 'act-khata', group: 'Quick Actions', icon: '📓', title: 'Personal Khata', subtitle: 'Private synced cash ledger', to: '/personal-khata' },
      ];

      if (!q) {
        items.push(...adminActions);
      } else {
        // Admin Lots
        const lotPool = reportingLots.length > 0 ? reportingLots : ghausiaLots;
        let lotHits = 0;
        for (const l of lotPool) {
          if (lotHits >= 6) break;
          const lotNo = String(l.lotNo || l.lotNumber || '');
          const displayLotNo = formatSearchLotNo(l);
          const designNo = String(l.designNo || '');
          const fabric = String(l.itemType || l.fabric || l.customFabric || '');
          const desc = String(l.description || l.itemDescription || '');
          const pName = String(getPartyName?.(l.partyId) || l.partyName || '');
          const hay = `${lotNo} ${displayLotNo} ${designNo} ${fabric} ${desc} ${pName}`.toLowerCase();
          if (hay.includes(q)) {
            const isComp =
              String(l.status || '').trim().toLowerCase() === 'completed' ||
              Boolean(l.ownerBillId || l.billedInBillNo);
            const compTag = l.suitComponent === 'dupatta' ? ' • Dupatta' : l.isRework ? ' • Rework' : '';
            const searchToken = lotNo || designNo;
            items.push({
              key: `lot-${l.id || l._id}`,
              group: 'Lots',
              icon: l.suitComponent === 'dupatta' ? '🧣' : '📦',
              title: displayLotNo
                ? `Lot #${displayLotNo}${designNo ? ` — ${designNo}` : ''}`
                : `Design #${designNo || '—'} (No Lot #)`,
              subtitle: `${pName || 'Unassigned'}${compTag} • ${l.status || 'pending'}`,
              to: `/ghausia?search=${encodeURIComponent(searchToken)}&viewAll=1&tab=${isComp ? 'completed' : 'others'}&resetFilters=1`,
            });
            lotHits += 1;
          }
        }

        // Admin Parties
        let partyHits = 0;
        for (const p of parties) {
          if (partyHits >= 5) break;
          const hay = `${p.name || ''} ${p.phone || ''} ${p.address || ''} ${p.city || ''}`.toLowerCase();
          if (hay.includes(q)) {
            items.push({
              key: `party-${p.id || p._id}`,
              group: 'Parties',
              icon: '👤',
              title: p.name || 'Party',
              subtitle: [p.phone, p.city || p.address].filter(Boolean).join(' • ') || 'Open party ledger statement',
              to: `/parties?partyId=${encodeURIComponent(p.id || p._id)}`,
            });
            partyHits += 1;
          }
        }

        // Admin Owner Bills (Strictly Admin-only)
        let billHits = 0;
        for (const b of reportingOwnerBills) {
          if (billHits >= 5) break;
          const lotNos = (Array.isArray(b.lots) ? b.lots : []).map((x) => x.lotNo || '').join(' ');
          const hay = `bill #${b.billNo} ${b.billNo} book ${b.bookNo} ${b.ownerName || ''} ${lotNos}`.toLowerCase();
          if (hay.includes(q)) {
            items.push({
              key: `bill-${b.id || b._id}`,
              group: 'Owner Bills',
              icon: '🧾',
              title: `Bill #${b.billNo} (Book ${b.bookNo || 1})`,
              subtitle: `${b.ownerName || 'Owner'} • Baqaya Rs ${Number(b.grandTotalBaqaya || 0).toLocaleString()}`,
              to: `/ghausia?openBillId=${encodeURIComponent(b.id || b._id)}&billOwnerId=${encodeURIComponent(b.businessOwnerId || '')}`,
            });
            billHits += 1;
          }
        }

        for (const a of adminActions) {
          if (`${a.title} ${a.subtitle}`.toLowerCase().includes(q)) {
            items.push(a);
          }
        }
      }
    } else if (isParty) {
      // Strictly party-scoped: ONLY own lots & party routes (never bills or other parties!)
      const partyActions = [
        { key: 'p-home', group: 'Quick Navigation', icon: '🏠', title: 'Dashboard', subtitle: 'Summary and active work', to: '/' },
        { key: 'p-ledger', group: 'Quick Navigation', icon: '📒', title: 'Party Ledger', subtitle: 'View your allotted lots', to: '/party-ledger' },
        { key: 'p-pay', group: 'Quick Navigation', icon: '💳', title: 'Payments', subtitle: 'Your bills & received payments', to: '/payments' },
        { key: 'p-khata', group: 'Quick Navigation', icon: '📓', title: 'Personal Khata', subtitle: 'Your private khata book', to: '/personal-khata' },
      ];
      if (!q) {
        items.push(...partyActions);
      } else {
        const partyPool = partyCrossLots.length > 0 ? partyCrossLots : ghausiaLots;
        let lotHits = 0;
        for (const l of partyPool) {
          if (lotHits >= 8) break;
          const lotNo = String(l.lotNo || l.lotNumber || '');
          const displayLotNo = formatSearchLotNo(l);
          const designNo = String(l.designNo || '');
          const fabric = String(l.itemType || l.fabric || l.customFabric || '');
          const hay = `${lotNo} ${displayLotNo} ${designNo} ${fabric}`.toLowerCase();
          if (hay.includes(q)) {
            const st = String(l.status || '').trim().toLowerCase();
            const pe =
              partyCrossPartyEdits?.[l.id] ||
              partyCrossPartyEdits?.[String(l._id || '')] ||
              {};
            const ov = String(pe.overrideStatus || '').trim().toLowerCase();
            const isComp =
              st === 'completed' ||
              st === 'complete' ||
              st === 'received back' ||
              st === 'billable' ||
              (st !== 'pending approval' &&
                st !== 'rejected' &&
                (ov === 'completed' || ov === 'complete' || ov === 'received back' || ov === 'billable'));
            const partyStatus =
              st === 'pending approval' || ov === 'pending review' || ov === 'pending approval'
                ? 'Submitted for review'
                : st === 'rejected' || ov === 'rejected'
                  ? 'Needs rework'
                  : partyFacingLotStatusLabel(isComp ? 'completed' : l.status || 'in progress');
            const searchToken = lotNo || designNo;
            items.push({
              key: `p-lot-${l.id || l._id}`,
              group: 'My Lots',
              icon: l.suitComponent === 'dupatta' ? '🧣' : '📦',
              title: displayLotNo
                ? `Lot #${displayLotNo}${designNo ? ` — ${designNo}` : ''}`
                : `Design #${designNo || '—'} (No Lot #)`,
              subtitle: `${fabric || 'Lot'} • ${partyStatus}`,
              to: `/party-ledger?search=${encodeURIComponent(searchToken)}&tab=${isComp ? 'completed' : 'other'}&resetFilters=1`,
            });
            lotHits += 1;
          }
        }
        for (const a of partyActions) {
          if (`${a.title} ${a.subtitle}`.toLowerCase().includes(q)) {
            items.push(a);
          }
        }
      }
    } else if (isSuperAdmin) {
      const saItems = [
        { key: 'sa-approvals', group: 'Navigation', icon: '🛡️', title: 'Super Admin Approvals', subtitle: 'Manage organizations & admins', to: '/super-admin/pending-admins' },
        { key: 'sa-khata', group: 'Navigation', icon: '📓', title: 'Personal Khata', subtitle: 'Your personal ledger', to: '/personal-khata' },
      ];
      items.push(...(!q ? saItems : saItems.filter((a) => `${a.title} ${a.subtitle}`.toLowerCase().includes(q))));
    } else if (isPersonalKhata) {
      const pkItems = [
        { key: 'pk-home', group: 'Navigation', icon: '📓', title: 'Personal Khata', subtitle: 'Your personal synced ledger', to: '/personal-khata' },
        { key: 'pk-acc', group: 'Navigation', icon: '⚙️', title: 'Account Settings', subtitle: 'Manage your account', to: '/personal-khata/account' },
      ];
      items.push(...(!q ? pkItems : pkItems.filter((a) => `${a.title} ${a.subtitle}`.toLowerCase().includes(q))));
    }

    return items;
  }, [
    query,
    isAdmin,
    isParty,
    isSuperAdmin,
    isPersonalKhata,
    reportingLots,
    ghausiaLots,
    partyCrossLots,
    partyCrossPartyEdits,
    parties,
    reportingOwnerBills,
    getPartyName,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [results.length, query]);

  const handleSelect = (item) => {
    if (!item) return;
    onClose?.();
    if (item.actionEvent && item.actionPath) {
      if (location.pathname === item.actionPath) {
        window.dispatchEvent(new Event(item.actionEvent));
      } else {
        navigate(`${item.actionPath}?action=new&t=${Date.now()}`);
      }
      return;
    }
    if (item.to) navigate(item.to);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      handleSelect(results[activeIndex]);
    }
  };

  if (!isOpen) return null;

  // Group results while keeping flat index for keyboard nav
  const grouped = [];
  let flatIdx = 0;
  for (const item of results) {
    let g = grouped.find((x) => x.label === item.group);
    if (!g) {
      g = { label: item.group, items: [] };
      grouped.push(g);
    }
    g.items.push({ ...item, flatIdx });
    flatIdx += 1;
  }

  const overlay = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Quick Search"
      className="hide-print"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        background: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: 'max(48px, 10vh) 14px 20px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{
          width: '100%',
          maxWidth: 620,
          background: 'var(--card-bg, #ffffff)',
          color: 'var(--text-primary, #0f172a)',
          border: '1px solid var(--border, #e2e8f0)',
          borderRadius: 14,
          boxShadow: '0 24px 60px rgba(0,0,0,0.28)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderBottom: '1px solid var(--border, #e2e8f0)',
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            style={{ color: 'var(--text-muted, #64748b)', flexShrink: 0 }}
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isAdmin
                ? 'Lot#, Design#, Party, ya Bill# search karein...'
                : 'Lot#, Design#, ya page search karein...'
            }
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: 'var(--text-primary, #0f172a)',
              fontSize: 15,
              minWidth: 0,
            }}
          />
          <button
            type="button"
            onClick={onClose}
            style={{
              border: '1px solid var(--border, #e2e8f0)',
              background: 'var(--body-bg, #f8fafc)',
              color: 'var(--text-secondary, #475569)',
              borderRadius: 6,
              padding: '3px 8px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ESC
          </button>
        </div>

        <div style={{ maxHeight: '62vh', overflowY: 'auto', padding: '8px' }}>
          {grouped.length === 0 ? (
            <div style={{ padding: '28px 14px', textAlign: 'center', color: 'var(--text-muted, #64748b)', fontSize: 13.5 }}>
              &quot;{query}&quot; ke liye koi result nahi mila.
            </div>
          ) : (
            grouped.map((g) => (
              <div key={g.label} style={{ marginBottom: 8 }}>
                <div
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: 'var(--text-muted, #64748b)',
                    padding: '6px 10px 4px',
                  }}
                >
                  {g.label}
                </div>
                {g.items.map((item) => {
                  const selected = item.flatIdx === activeIndex;
                  return (
                    <button
                      key={item.key}
                      ref={(el) => {
                        if (el) itemRefs.current[item.flatIdx] = el;
                        else delete itemRefs.current[item.flatIdx];
                      }}
                      type="button"
                      onMouseEnter={() => setActiveIndex(item.flatIdx)}
                      onClick={() => handleSelect(item)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '9px 10px',
                        borderRadius: 9,
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                        background: selected ? 'var(--primary-bg, rgba(37, 99, 235, 0.12))' : 'transparent',
                        color: 'var(--text-primary, #0f172a)',
                      }}
                    >
                      <span style={{ fontSize: 16, width: 24, textAlign: 'center', flexShrink: 0 }}>
                        {item.icon}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748b)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.subtitle}
                        </div>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-muted, #94a3b8)', flexShrink: 0 }}>
                        ↵
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '7px 14px',
            borderTop: '1px solid var(--border, #e2e8f0)',
            background: 'var(--body-bg, rgba(0,0,0,0.02))',
            fontSize: 11,
            color: 'var(--text-muted, #64748b)',
          }}
        >
          <span>↑↓ Navigate • ↵ Open • Esc Close</span>
          <span className="hide-mobile">Shortcut: Ctrl + K</span>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay;
}
