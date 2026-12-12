/**
 * Guards local state against stale server snapshots right after a write.
 *
 * After the user adds / edits / deletes a row, a background refresh can still return an
 * older snapshot (request already in flight, another server process, replica lag). Applying
 * that snapshot blindly makes the UI briefly jump back to old numbers before the next refresh
 * fixes it. This registry remembers recent local writes for a short window and re-applies
 * them on top of incoming server lists until the server catches up.
 */
const DEFAULT_WINDOW_MS = 30_000;

const rowIdOf = (row) => String(row?.id ?? row?._id ?? '').trim();

const updatedMsOf = (row) => {
  const t = Date.parse(row?.updatedAt || '');
  return Number.isFinite(t) ? t : 0;
};

export function createRecentWriteRegistry(windowMs = DEFAULT_WINDOW_MS) {
  const upserts = new Map(); // id -> { row, at }
  const deletes = new Map(); // id -> at

  const prune = () => {
    const cutoff = Date.now() - windowMs;
    for (const [id, entry] of upserts) {
      if (entry.at < cutoff) upserts.delete(id);
    }
    for (const [id, at] of deletes) {
      if (at < cutoff) deletes.delete(id);
    }
  };

  return {
    recordUpsert(rows) {
      const list = Array.isArray(rows) ? rows : [rows];
      const now = Date.now();
      for (const row of list) {
        const id = rowIdOf(row);
        if (!id) continue;
        deletes.delete(id);
        const prev = upserts.get(id)?.row;
        upserts.set(id, { row: prev ? { ...prev, ...row } : row, at: now });
      }
    },

    recordDelete(ids) {
      const list = Array.isArray(ids) ? ids : [ids];
      const now = Date.now();
      for (const raw of list) {
        const id = String(raw ?? '').trim();
        if (!id) continue;
        upserts.delete(id);
        deletes.set(id, now);
      }
    },

    /** Returns `serverRows` with recent local writes re-applied where the server is still behind. */
    reconcile(serverRows) {
      if (!Array.isArray(serverRows)) return serverRows;
      prune();
      if (upserts.size === 0 && deletes.size === 0) return serverRows;

      const seen = new Set();
      const out = [];
      for (const row of serverRows) {
        const id = rowIdOf(row);
        if (id && deletes.has(id)) continue;
        if (id) seen.add(id);
        const local = id ? upserts.get(id) : null;
        if (local && updatedMsOf(local.row) > updatedMsOf(row)) {
          out.push({ ...row, ...local.row });
          continue;
        }
        out.push(row);
      }
      for (const [id, entry] of upserts) {
        if (!seen.has(id)) out.push(entry.row); // server snapshot predates the create
      }
      return out;
    },

    clear() {
      upserts.clear();
      deletes.clear();
    },
  };
}
