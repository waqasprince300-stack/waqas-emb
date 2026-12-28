/**
 * Deterministic 3-way ID-based merge for Personal Khata multi-device conflict resolution.
 * Preserves concurrent additions/edits from both devices and avoids resurrecting
 * items that were deleted on one device while untouched on the other.
 */

function itemTimestamp(item) {
  if (!item || typeof item !== 'object') return 0;
  const raw = item.updatedAt || item.date || item.createdAt || '';
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function stableEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function preserveEntryImages(chosen, fallback) {
  if (!chosen || !fallback || typeof chosen !== 'object' || typeof fallback !== 'object') {
    return chosen;
  }
  let next = chosen;
  if (!chosen.billImage && fallback.billImage) {
    next = next === chosen ? { ...chosen } : next;
    next.billImage = fallback.billImage;
  }
  if (!chosen.imageUrl && fallback.imageUrl) {
    next = next === chosen ? { ...chosen } : next;
    next.imageUrl = fallback.imageUrl;
  }
  return next;
}

function mergeListById(baseList, localList, remoteList, { isEntries = false } = {}) {
  const hasBase = Array.isArray(baseList);
  const baseMap = new Map();
  if (hasBase) {
    for (const item of baseList) {
      if (item && item.id != null) baseMap.set(String(item.id), item);
    }
  }

  const localMap = new Map();
  const orderedIds = [];
  const seenIds = new Set();

  for (const item of Array.isArray(localList) ? localList : []) {
    if (!item || item.id == null) continue;
    const id = String(item.id);
    localMap.set(id, item);
    if (!seenIds.has(id)) {
      seenIds.add(id);
      orderedIds.push(id);
    }
  }

  const remoteMap = new Map();
  for (const item of Array.isArray(remoteList) ? remoteList : []) {
    if (!item || item.id == null) continue;
    const id = String(item.id);
    remoteMap.set(id, item);
    if (!seenIds.has(id)) {
      seenIds.add(id);
      orderedIds.push(id);
    }
  }

  const merged = [];
  for (const id of orderedIds) {
    const baseItem = baseMap.get(id);
    const localItem = localMap.get(id);
    const remoteItem = remoteMap.get(id);

    if (localItem && remoteItem) {
      let chosen;
      let other;
      if (baseItem) {
        const localChanged = !stableEqual(localItem, baseItem);
        const remoteChanged = !stableEqual(remoteItem, baseItem);
        if (localChanged && !remoteChanged) {
          chosen = localItem;
          other = remoteItem;
        } else if (!localChanged && remoteChanged) {
          chosen = remoteItem;
          other = localItem;
        } else {
          const localTs = itemTimestamp(localItem);
          const remoteTs = itemTimestamp(remoteItem);
          if (remoteTs > localTs) {
            chosen = remoteItem;
            other = localItem;
          } else {
            chosen = localItem;
            other = remoteItem;
          }
        }
      } else {
        const localTs = itemTimestamp(localItem);
        const remoteTs = itemTimestamp(remoteItem);
        if (remoteTs > localTs) {
          chosen = remoteItem;
          other = localItem;
        } else {
          chosen = localItem;
          other = remoteItem;
        }
      }
      merged.push(isEntries ? preserveEntryImages(chosen, other) : chosen);
    } else if (localItem) {
      // Present locally only: if untouched from base, it was deleted remotely.
      if (hasBase && baseItem && stableEqual(localItem, baseItem)) {
        continue;
      }
      merged.push(localItem);
    } else if (remoteItem) {
      // Present remotely only: if untouched from base, it was deleted locally.
      if (hasBase && baseItem && stableEqual(remoteItem, baseItem)) {
        continue;
      }
      merged.push(remoteItem);
    }
  }

  return merged;
}

export function mergeKhataStates(baseState, localState, remoteState) {
  const local = localState && typeof localState === 'object' ? localState : {};
  const remote = remoteState && typeof remoteState === 'object' ? remoteState : {};
  const base = baseState && typeof baseState === 'object' ? baseState : null;

  const businesses = mergeListById(base?.businesses, local.businesses, remote.businesses);
  const contacts = mergeListById(base?.contacts, local.contacts, remote.contacts);
  const entries = mergeListById(base?.entries, local.entries, remote.entries, { isEntries: true });

  const bizIds = new Set(businesses.map((b) => String(b.id)));
  let activeBusinessId = '';
  if (local.activeBusinessId && bizIds.has(String(local.activeBusinessId))) {
    activeBusinessId = String(local.activeBusinessId);
  } else if (remote.activeBusinessId && bizIds.has(String(remote.activeBusinessId))) {
    activeBusinessId = String(remote.activeBusinessId);
  } else if (businesses[0]?.id != null) {
    activeBusinessId = String(businesses[0].id);
  }

  return {
    businesses,
    activeBusinessId,
    contacts,
    entries,
  };
}
