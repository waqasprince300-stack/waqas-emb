import { useState, useCallback, useMemo, useRef } from 'react';
import { apiService } from '../services/api';
import { normalizeParty } from '../utils/lotNormalizer';
import { createRecentWriteRegistry } from '../utils/recentWrites';

export const INITIAL_PARTIES = [];

export function usePartiesData({ trackWrite } = {}) {
  const [parties, setParties] = useState(INITIAL_PARTIES);
  const recentWritesRef = useRef(null);
  if (!recentWritesRef.current) recentWritesRef.current = createRecentWriteRegistry();

  const runTracked = useCallback(
    (promise) => (typeof trackWrite === 'function' ? trackWrite(promise) : promise),
    [trackWrite]
  );

  const reconcileServerParties = useCallback(
    (list) => recentWritesRef.current.reconcile(list),
    []
  );
  const resetRecentPartyWrites = useCallback(() => recentWritesRef.current.clear(), []);

  const addParty = useCallback(
    async (p) => {
      const created = normalizeParty(await runTracked(apiService.createParty(p)));
      recentWritesRef.current.recordUpsert(created);
      const cid = String(created.id);
      setParties((arr) =>
        arr.some((x) => String(x.id) === cid)
          ? arr.map((x) => (String(x.id) === cid ? created : x))
          : [...arr, created]
      );
      return created;
    },
    [runTracked]
  );

  const updateParty = useCallback(
    async (id, p) => {
      const updated = normalizeParty(await runTracked(apiService.updateParty(id, p)));
      recentWritesRef.current.recordUpsert(updated);
      const idStr = String(id);
      setParties((arr) => arr.map((x) => (String(x.id) === idStr ? updated : x)));
      return updated;
    },
    [runTracked]
  );

  const deleteParty = useCallback(
    async (id) => {
      await runTracked(apiService.deleteParty(id));
      const idStr = String(id);
      recentWritesRef.current.recordDelete(idStr);
      setParties((arr) => arr.filter((x) => String(x.id) !== idStr));
    },
    [runTracked]
  );

  const partiesById = useMemo(() => {
    const map = new Map();
    for (const p of parties) map.set(String(p.id), p);
    return map;
  }, [parties]);

  const getPartyById = useCallback(
    (id) => {
      if (id == null || id === '') return undefined;
      return partiesById.get(String(id));
    },
    [partiesById]
  );

  const getPartyName = useCallback((id) => getPartyById(id)?.name || '', [getPartyById]);

  return useMemo(
    () => ({
      parties,
      setParties,
      addParty,
      updateParty,
      deleteParty,
      getPartyById,
      getPartyName,
      reconcileServerParties,
      resetRecentPartyWrites,
    }),
    [
      parties,
      addParty,
      updateParty,
      deleteParty,
      getPartyById,
      getPartyName,
      reconcileServerParties,
      resetRecentPartyWrites,
    ]
  );
}
