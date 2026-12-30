const DB_NAME = 'seam_grace_fast_boot_v1';
const STORE_NAME = 'snapshots';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function hasIdb() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function makeKey(userId, role) {
  const uid = String(userId || '').trim();
  const r = String(role || '').trim();
  if (!uid || !r) return '';
  return `boot_v1:${uid}:${r}`;
}

function openBootDb() {
  return new Promise((resolve, reject) => {
    if (!hasIdb()) {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function readBootstrapIdbCache(userId, role) {
  const key = makeKey(userId, role);
  if (!key || !hasIdb()) return null;
  let db = null;
  try {
    db = await openBootDb();
    if (!db) return null;
    const entry = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!entry || entry.uid !== String(userId) || entry.role !== String(role)) {
      return null;
    }
    if (!entry.savedAt || Date.now() - entry.savedAt > MAX_AGE_MS) {
      return null;
    }
    return entry.payload || null;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
  }
}

export async function writeBootstrapIdbCache(userId, role, payload) {
  const key = makeKey(userId, role);
  if (!key || !payload || typeof payload !== 'object' || !hasIdb()) return;
  let db = null;
  try {
    db = await openBootDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(
        {
          uid: String(userId),
          role: String(role),
          savedAt: Date.now(),
          payload,
        },
        key
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    /* best-effort cache write */
  } finally {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
  }
}

export async function clearBootstrapIdbCache() {
  if (!hasIdb()) return;
  let db = null;
  try {
    db = await openBootDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  } finally {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
  }
}
