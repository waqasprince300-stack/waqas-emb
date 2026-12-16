import React from 'react';
import {
  lotKind,
  lotStatusTone,
  dispatchAgeInfo,
  dispatchAgeLabel,
  isPendingWithoutParty,
} from '../../utils/lotStatusVisuals';

/**
 * Quick status filter chips (one tap, with counts). Scrolls sideways on mobile.
 * options: [{ value, label, count }] — value 'All' clears the status filter.
 */
export const LotStatusChips = React.memo(function LotStatusChips({ options = [], value = 'All', onChange, ariaLabel = 'Filter lots by status' }) {
  return (
    <div className="lot-status-chips hide-scrollbar" role="toolbar" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = String(value) === String(opt.value);
        const tone = opt.value === 'All' ? 'all' : lotStatusTone(opt.value);
        const empty = !active && Number(opt.count || 0) === 0;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            className={`lot-status-chip lot-tone--${tone}${active ? ' is-active' : ''}${empty ? ' is-empty' : ''}`}
            onClick={() => onChange?.(active && opt.value !== 'All' ? 'All' : opt.value)}
          >
            {opt.value !== 'All' && <span className="lot-status-chip-dot" aria-hidden="true" />}
            <span>{opt.label}</span>
            <span className="lot-status-chip-count">{Number(opt.count || 0)}</span>
          </button>
        );
      })}
    </div>
  );
});

/** Solid Main Lot / Dupatta badge for 3-piece suits. Renders nothing for plain lots. */
export const LotKindBadge = React.memo(function LotKindBadge({ lot, onClick, compact = false }) {
  const kind = lotKind(lot);
  if (!kind) return null;
  const label = kind === 'dupatta' ? 'Dupatta' : 'Main Lot';
  const className = `lot-kind-badge lot-kind-badge--${kind}${compact ? ' lot-kind-badge--compact' : ''}`;
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} title={`${label} — edit`}>
        {label}
      </button>
    );
  }
  return <span className={className}>{label}</span>;
});

/**
 * Attention tags: how long a lot has been with the party (red after the overdue limit)
 * and pending lots that still need a party.
 */
export const LotAlertTags = React.memo(function LotAlertTags({ lot, withPartyStatus = null, partyView = false, showMissingParty = true }) {
  const age = dispatchAgeInfo(lot, { withPartyStatus });
  const missingParty = showMissingParty && !partyView && isPendingWithoutParty(lot);
  if (!age && !missingParty) return null;
  return (
    <div className="lot-alert-tags">
      {age && (
        <span
          className={`lot-alert-tag${age.overdue ? ' lot-alert-tag--danger' : ' lot-alert-tag--info'}`}
          title={age.overdue ? 'Bohat din se party ke paas hai' : 'Dispatch ke baad guzre din'}
        >
          {age.overdue ? '⚠ ' : '⏱ '}
          {partyView
            ? age.days === 0
              ? 'Aaj mila'
              : `${age.days} din se aapke paas`
            : dispatchAgeLabel(age.days)}
        </span>
      )}
      {missingParty && (
        <span className="lot-alert-tag lot-alert-tag--danger" title="Dispatch se pehle party chunein">
          ⚠ Party select karein
        </span>
      )}
    </div>
  );
});
