import { useCallback, useEffect, useRef, useState } from 'react';
import { createStudyCycle, fetchStudyCycles, studyCycleAction, updateStudyCycle } from '../api/studyCycles.js';

/* Study cycles for one student. `enabled` is false when the server feature
   flag is off (the panel then renders nothing). Writes keep one idempotency
   key per identical payload so a retry after a lost response is safe. */
// Once the server says the feature is off, stop asking for the rest of this
// page session (each refused request logs a 404 in the browser console).
let featureDisabled = false;

const errorMessage = (error) => error?.response?.data?.message || error?.message || 'Request failed';

export function useStudyCycles(leadId, { enabled: wanted = true } = {}) {
  const [state, setState] = useState({ status: 'loading', cycles: [], canWrite: false, ownership: null, error: '' });
  const receipts = useRef(new Map());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refetch = useCallback(async () => {
    if (!leadId || !wanted) return null;
    if (featureDisabled) {
      if (alive.current) setState({ status: 'disabled', cycles: [], canWrite: false, ownership: null, error: '' });
      return null;
    }
    try {
      const data = await fetchStudyCycles(leadId);
      if (alive.current) setState({ status: 'ready', cycles: data.cycles || [], canWrite: Boolean(data.canWrite), ownership: data.ownership || null, error: '' });
      return data;
    } catch (error) {
      if (!alive.current) return null;
      if (error?.response?.data?.code === 'FEATURE_DISABLED') featureDisabled = true;
      if (featureDisabled) setState({ status: 'disabled', cycles: [], canWrite: false, ownership: null, error: '' });
      else setState(previous => ({ ...previous, status: previous.status === 'ready' ? 'ready' : 'error', error: errorMessage(error) }));
      return null;
    }
  }, [leadId, wanted]);

  useEffect(() => { setState({ status: 'loading', cycles: [], canWrite: false, ownership: null, error: '' }); refetch(); }, [refetch]);

  const write = useCallback(async (intent, payload, send) => {
    const signature = JSON.stringify(payload);
    let receipt = receipts.current.get(intent);
    if (!receipt || receipt.signature !== signature) { receipt = { signature, key: crypto.randomUUID() }; receipts.current.set(intent, receipt); }
    const result = await send(receipt.key);
    receipts.current.delete(intent);
    await refetch();
    return result;
  }, [refetch]);

  const create = useCallback((body) => write(`create:${leadId}`, body, key => createStudyCycle(leadId, body, key)), [leadId, write]);
  const act = useCallback((cycleId, action, body = {}) =>
    write(`${action}:${cycleId}`, body, key => studyCycleAction(leadId, cycleId, action, body, key)), [leadId, write]);
  const update = useCallback((cycleId, body) =>
    write(`update:${cycleId}`, body, key => updateStudyCycle(leadId, cycleId, body, key)), [leadId, write]);
  // Notes are append-only: POST /study-cycles/:cycleId/notes { text }.
  const addNote = useCallback((cycleId, text) =>
    write(`note:${cycleId}`, { text }, key => studyCycleAction(leadId, cycleId, 'notes', { text }, key)), [leadId, write]);


  return { ...state, enabled: state.status === 'ready', refetch, create, act, update, addNote, openCycles: state.cycles.filter(cycle => cycle.status === 'Open') };
}
