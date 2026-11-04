import { useCallback, useEffect, useRef, useState } from 'react';
import { useCache, useCachedFetch } from '../context/CacheContext.jsx';
import {
  fetchApplications,
  createApplication,
  updateApplicationStatus,
  submitApplication,
  withdrawApplication,
} from '../api/applications.js';

const PAGE_SIZE = 10;

/**
 * useApplications — paginated application list for one student.
 *
 * Server-side pagination/filtering (never loads everything). Each page /
 * filter combination is cached under its own key so revisits are instant;
 * inflight requests are deduplicated by CacheContext (StrictMode safe).
 * Mutations return the fresh application (and, where relevant, an updated
 * lead) and refresh the cache.
 */
export function useApplications(leadId, { enabled = true } = {}) {
  const { invalidate } = useCache();
  const [operations, setOperations] = useState([]);
  const receipts = useRef(new Map());
  const publish = useCallback(() => setOperations([...receipts.current.values()].map(({ intent, state, error }) => ({ intent, state, error }))), []);
  useEffect(() => { receipts.current.clear(); setOperations([]); }, [leadId]);
  const invalidateRelated = useCallback(() => invalidate(key => key.startsWith(`applications-${leadId}-`) ||
    /^counselor-(applications:|documents:|my-students:|registration:|visa:|payments-|queue-dashboard:|my-tasks$)/.test(key)), [invalidate, leadId]);
  const perform = useCallback(async (intent, payload, fn) => {
    const fingerprint = JSON.stringify(payload, Object.keys(payload).sort());
    let receipt = receipts.current.get(intent);
    if (receipt && receipt.fingerprint !== fingerprint) throw new Error('Resolve the previous save for this application before changing its payload.');
    if (receipt?.inflight) return receipt.inflight;
    receipt = receipt || { intent, fingerprint, key: crypto.randomUUID() };
    receipts.current.set(intent, receipt);
    receipt.retry = () => perform(intent, payload, fn);
    receipt.state = 'saving'; receipt.error = null;
    receipt.inflight = fn(receipt.key).then(out => {
      if (out?.propagation?.status === 'pending') receipt.state = 'pending';
      else receipts.current.delete(intent);
      invalidateRelated();
      return out;
    })
      .catch(error => {
        const status = error.response?.status, code = error.response?.data?.code;
        if (status && status < 500 && !['IDEMPOTENCY_IN_PROGRESS', 'IDEMPOTENCY_PREVIOUS_PENDING'].includes(code)) receipts.current.delete(intent);
        else { receipt.state = 'uncertain'; receipt.error = error.response?.data?.message || error.message; }
        throw error;
      }).finally(() => { receipt.inflight = null; publish(); });
    publish();
    return receipt.inflight;
  }, [invalidateRelated, publish]);
  const retryPending = useCallback(async () => {
    const recovered = [];
    for (const receipt of [...receipts.current.values()]) {
      const result = await receipt.retry();
      if (result?.propagation?.status === 'pending') throw new Error('Application committed; related updates are still pending. Retry recovery shortly.');
      recovered.push({ intent: receipt.intent, result });
    }
    return recovered;
  }, []);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  // Debounce search input → query.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Any filter change resets pagination.
  useEffect(() => { setPage(1); }, [statusFilter, search]);

  const key = `applications-${leadId || 'none'}-${enabled ? 'on' : 'off'}-${page}-${statusFilter}-${search}`;

  const fetcher = useCallback(async () => {
    if (!leadId || !enabled) {
      return { applications: [], total: 0, page: 1, pages: 0, limit: PAGE_SIZE };
    }
    return fetchApplications(leadId, {
      page,
      limit: PAGE_SIZE,
      sort: '-createdAt',
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
      ...(search ? { search } : {}),
    });
  }, [leadId, enabled, page, statusFilter, search]);

  const { data, loading, error, refetch } = useCachedFetch(key, fetcher, { staleTime: 15_000 });

  const result = data ?? { applications: [], total: 0, page: 1, pages: 0, limit: PAGE_SIZE };

  /** Start an application from a confirmed shortlist entry. */
  const start = useCallback(
    async (shortlistId) => {
      const out = await perform(`create:${leadId}:${shortlistId}`, { shortlistId }, key => createApplication(leadId, shortlistId, key));
      await refetch().catch(() => {}); // A failed refresh does not undo a committed mutation.
      return out;
    },
    [leadId, refetch, perform]
  );

  /** PATCH status / nextAction. */
  const update = useCallback(
    async (applicationId, payload) => {
      const snapshot = { ...payload };
      const out = await perform(`update:${applicationId}`, snapshot, key => updateApplicationStatus(applicationId, snapshot, key));
      await refetch().catch(() => {}); // A failed refresh does not undo a committed mutation.
      return out;
    },
    [refetch, perform]
  );

  const submit = useCallback(
    async (applicationId) => {
      const out = await perform(`submit:${applicationId}`, {}, key => submitApplication(applicationId, key));
      await refetch().catch(() => {}); // A failed refresh does not undo a committed mutation.
      return out;
    },
    [refetch, perform]
  );

  const withdraw = useCallback(
    async (applicationId, reason) => {
      const out = await perform(`withdraw:${applicationId}`, { reason }, key => withdrawApplication(applicationId, reason, key));
      await refetch().catch(() => {}); // A failed refresh does not undo a committed mutation.
      return out;
    },
    [refetch, perform]
  );

  return {
    applications: result.applications ?? [],
    propagationPending: Boolean(result.propagationPending) || operations.some(op => op.state === 'pending'),
    mutationBusy: operations.some(op => op.state === 'saving'),
    unresolved: operations.length > 0,
    operations,
    retryPending,
    invalidateRelated,
    total: result.total ?? 0,
    page: result.page ?? page,
    pages: result.pages ?? 0,
    filters: {
      statusFilter,
      setStatusFilter,
      searchInput,
      setSearchInput,
      setPage,
      page,
    },
    loading,
    error,
    refetch,
    start,
    update,
    submit,
    withdraw,
  };
}
