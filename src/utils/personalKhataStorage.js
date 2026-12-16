const STORAGE_KEY_V1 = 'ghausia_personal_khata_v1';
const STORAGE_KEY = 'ghausia_personal_khata_v2';

/** Local persistence key: anonymous device khata vs logged-in Personal Khata account (per user id). */
export function getKhataStorageKey(scopeUserId) {
  const id = scopeUserId != null ? String(scopeUserId).trim() : '';
  return id ? `${STORAGE_KEY}::user::${id}` : STORAGE_KEY;
}

export function nowIso() {
  return new Date().toISOString();
}

export function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function migrateV1ContactsEntries(defaultBizId, contacts = [], entries = []) {
  return {
    contacts: contacts.map((c) => ({
      ...c,
      businessId: c.businessId || defaultBizId,
    })),
    entries: entries.map((e) => ({
      ...e,
      businessId: e.businessId || defaultBizId,
    })),
  };
}

/** Load raw state shape { businesses, activeBusinessId, contacts, entries } */
export function loadKhataState(scopeUserId) {
  const storageKey = getKhataStorageKey(scopeUserId);
  try {
    const rawNew = localStorage.getItem(storageKey);
    if (rawNew) {
      const data = JSON.parse(rawNew);
      const businesses =
        Array.isArray(data.businesses) && data.businesses.length
          ? data.businesses
          : [{ id: newId(), name: 'Default', createdAt: nowIso() }];
      let activeBusinessId = String(data.activeBusinessId || '').trim() || businesses[0].id;
      if (!businesses.some((b) => b.id === activeBusinessId)) {
        activeBusinessId = businesses[0].id;
      }
      return {
        businesses,
        activeBusinessId,
        contacts: Array.isArray(data.contacts) ? data.contacts : [],
        entries: Array.isArray(data.entries) ? data.entries : [],
      };
    }

    const rawOld = localStorage.getItem(STORAGE_KEY_V1);
    if (rawOld) {
      const legacy = JSON.parse(rawOld);
      const contactsLegacy = Array.isArray(legacy.contacts) ? legacy.contacts : [];
      const entriesLegacy = Array.isArray(legacy.entries) ? legacy.entries : [];
      const defaultBizId = newId();
      const businesses = [
        {
          id: defaultBizId,
          name: 'Main business',
          createdAt: nowIso(),
        },
      ];
      const { contacts, entries } = migrateV1ContactsEntries(
        defaultBizId,
        contactsLegacy,
        entriesLegacy
      );
      const migrated = {
        businesses,
        activeBusinessId: defaultBizId,
        contacts,
        entries,
      };
      saveKhataState(migrated, scopeUserId);
      try {
        localStorage.removeItem(STORAGE_KEY_V1);
      } catch {
        /* ignore */
      }
      return migrated;
    }
  } catch {
    /* fall through */
  }

  const firstId = newId();
  return {
    businesses: [
      {
        id: firstId,
        name: 'Main business',
        createdAt: nowIso(),
      },
    ],
    activeBusinessId: firstId,
    contacts: [],
    entries: [],
  };
}

/** Read any non-empty anonymous local khata (v2 or v1) without modifying storage. */
export function peekAnonymousKhataState() {
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY);
    if (rawV2) {
      const data = JSON.parse(rawV2);
      const contacts = Array.isArray(data.contacts) ? data.contacts : [];
      const entries = Array.isArray(data.entries) ? data.entries : [];
      if (contacts.length > 0 || entries.length > 0) {
        return {
          businesses: Array.isArray(data.businesses) ? data.businesses : [],
          activeBusinessId: String(data.activeBusinessId || '').trim(),
          contacts,
          entries,
        };
      }
    }
    const rawV1 = localStorage.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const legacy = JSON.parse(rawV1);
      const contactsLegacy = Array.isArray(legacy.contacts) ? legacy.contacts : [];
      const entriesLegacy = Array.isArray(legacy.entries) ? legacy.entries : [];
      if (contactsLegacy.length > 0 || entriesLegacy.length > 0) {
        const defaultBizId = newId();
        const { contacts, entries } = migrateV1ContactsEntries(
          defaultBizId,
          contactsLegacy,
          entriesLegacy
        );
        return {
          businesses: [{ id: defaultBizId, name: 'Main business', createdAt: nowIso() }],
          activeBusinessId: defaultBizId,
          contacts,
          entries,
        };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function isKhataCacheTrimmed(scopeUserId) {
  try {
    return localStorage.getItem(`${getKhataStorageKey(scopeUserId)}::trimmed`) === '1';
  } catch {
    return false;
  }
}

function stripEntryImagesForCache(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => {
    if (!e || (!e.billImage && !e.imageUrl)) return e;
    const { billImage: _b, imageUrl: _i, ...rest } = e;
    return rest;
  });
}

export function saveKhataState(state, scopeUserId) {
  const storageKey = getKhataStorageKey(scopeUserId);
  const trimmedKey = `${storageKey}::trimmed`;
  const payload = {
    businesses: state.businesses,
    activeBusinessId: state.activeBusinessId,
    contacts: state.contacts,
    entries: state.entries,
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(payload));
    try {
      localStorage.removeItem(trimmedKey);
    } catch {
      /* ignore */
    }
    return { ok: true, trimmed: false };
  } catch (err) {
    // For cloud-synced logged-in accounts, fall back to caching text/accounting entries without
    // base64 bill images so localStorage quota limits never abort React hydration or lose numbers.
    // For anonymous local-only accounts, never strip images from localStorage silently.
    if (scopeUserId) {
      try {
        const slimPayload = {
          ...payload,
          entries: stripEntryImagesForCache(payload.entries),
        };
        localStorage.setItem(storageKey, JSON.stringify(slimPayload));
        try {
          localStorage.setItem(trimmedKey, '1');
        } catch {
          /* ignore */
        }
        return { ok: true, trimmed: true };
      } catch {
        return { ok: false, trimmed: false, error: err };
      }
    }
    return { ok: false, trimmed: false, error: err };
  }
}

export function contactBalance(contactId, entries) {
  const list = entries.filter((e) => e.contactId === contactId);
  let given = 0;
  let received = 0;
  for (const e of list) {
    const n = Number(e.amount) || 0;
    if (e.type === 'given') given += n;
    else received += n;
  }
  return { given, received, net: given - received };
}

export function entriesChronological(entries, contactId) {
  return entries
    .filter((e) => e.contactId === contactId)
    .sort((a, b) => {
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
      if (tb !== ta) return tb - ta;
      return String(b.id).localeCompare(String(a.id));
    });
}

/** Oldest first for running balance from start */
export function entriesForRunningBalance(entries, contactId) {
  return entries
    .filter((e) => e.contactId === contactId)
    .sort((a, b) => {
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      if (ta !== tb) return ta - tb;
      return String(a.id).localeCompare(String(b.id));
    });
}

export function runningBalances(entries, contactId) {
  const sorted = entriesForRunningBalance(entries, contactId);
  const map = new Map();
  let bal = 0;
  for (const e of sorted) {
    const n = Number(e.amount) || 0;
    if (e.type === 'given') bal += n;
    else bal -= n;
    map.set(e.id, bal);
  }
  return map;
}

/** Snapshot of one business for share links (read-only view). */
export function buildBusinessShareSnapshot(state, businessId) {
  const bid = String(businessId || '').trim();
  const biz = state.businesses.find((b) => b.id === bid);
  if (!biz) return null;
  const contacts = state.contacts.filter((c) => String(c.businessId || bid) === bid);
  const ids = new Set(contacts.map((c) => c.id));
  const entries = state.entries.filter((e) => ids.has(e.contactId));
  return {
    v: 2,
    readOnly: true,
    business: { id: biz.id, name: biz.name },
    contacts,
    entries,
  };
}

/** Read-only snapshot for a single contact’s ledger (share link). */
export function buildContactShareSnapshot(state, contactId) {
  const cid = String(contactId || '').trim();
  const contact = state.contacts.find((c) => c.id === cid);
  if (!contact) return null;
  const bid = String(contact.businessId || state.activeBusinessId || '').trim();
  const biz = state.businesses.find((b) => b.id === bid);
  if (!biz) return null;
  const entries = state.entries.filter((e) => e.contactId === cid);
  return {
    v: 2,
    readOnly: true,
    business: { id: biz.id, name: biz.name },
    contacts: [contact],
    entries,
    shareScope: 'contact',
    sharedContactId: cid,
  };
}
