import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, LinearProgress, Skeleton, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import { DataTable, SearchField, FilterSelect, StatusChip, PrimaryButton } from '../../ui/mui/index.js';
import { useCachedFetch } from '../../context/CacheContext.jsx';
import { fetchDocumentQueue } from '../../api/documents.js';
import QueueStudentJourney from '../journey/QueueStudentJourney.jsx';

const QUEUE_STATUS_OPTIONS = [
  { label: 'All', value: '' },
  { label: 'Pending', value: 'pending' },
  { label: 'Under Review', value: 'underReview' },
  { label: 'Verified', value: 'verified' },
  { label: 'Rejected', value: 'rejected' },
];

const STAGE_CHIP_SX = { height: 22, fontSize: 11, fontWeight: 500, '& .MuiChip-label': { px: 0.75 } };

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/* ── Queue columns ──────────────────────────────────────────────────── */
function buildQueueColumns({ onView }) {
  return [
    {
      key: 'studentName',
      label: 'Student',
      sortable: true,
      width: 190,
      render: (v, row) => (
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'text.primary' }}>
            {v || row.lead?.studentName || '—'}
          </Typography>
          {row.lead?.referenceId && (
            <Typography sx={{ fontSize: 10.5, color: 'text.disabled', fontFamily: 'monospace', lineHeight: 1.4, letterSpacing: '0.02em' }}>
              {row.lead.referenceId}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      key: 'completionPct',
      label: 'Completion',
      sortable: true,
      width: 130,
      render: (v) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 110 }}>
          <LinearProgress
            variant="determinate"
            value={v || 0}
            sx={{ flex: 1, height: 5, borderRadius: 3, bgcolor: 'grey.200' }}
            color={v >= 80 ? 'success' : v >= 50 ? 'warning' : 'error'}
          />
          <Typography sx={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', fontWeight: 600, minWidth: 28, textAlign: 'right' }}>
            {v ?? 0}%
          </Typography>
        </Box>
      ),
    },
    {
      key: 'missingDocuments',
      label: 'Missing',
      sortable: true,
      width: 85,
      align: 'center',
      render: (v) => v > 0
        ? <StatusChip status={`${v} Missing`} tone="warning" variant="outlined" dot={false} sx={STAGE_CHIP_SX} />
        : <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>0</Typography>,
    },
    {
      key: 'underReviewDocuments',
      label: 'Review',
      sortable: true,
      width: 85,
      align: 'center',
      render: (v) => v > 0
        ? <StatusChip status={`${v} Review`} tone="info" variant="outlined" dot={false} sx={STAGE_CHIP_SX} />
        : <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>0</Typography>,
    },
    {
      key: 'verifiedDocuments',
      label: 'Verified',
      sortable: true,
      width: 85,
      align: 'center',
      render: (v) => <Typography sx={{ fontSize: 12, fontWeight: 600, color: v > 0 ? 'success.main' : 'text.disabled' }}>{v ?? 0}</Typography>,
    },
    {
      key: 'rejectedDocuments',
      label: 'Rejected',
      sortable: true,
      width: 85,
      align: 'center',
      render: (v) => v > 0
        ? <StatusChip status={`${v} Rejected`} tone="danger" variant="outlined" dot={false} sx={STAGE_CHIP_SX} />
        : <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>0</Typography>,
    },
    {
      key: 'lastUpdated',
      label: 'Updated',
      sortable: true,
      width: 90,
      render: (v) => <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{fmtDate(v)}</Typography>,
    },
    {
      key: '_action',
      label: '',
      width: 64,
      render: (_, row) => (
        <PrimaryButton size="small" onClick={(e) => { e.stopPropagation(); onView(row); }} sx={{ minWidth: 0, px: 1.5, fontSize: 11.5 }}>
          View
        </PrimaryButton>
      ),
    },
  ];
}

export default function CounselorDocuments({ routePayload, onNavigate }) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  /* debounce search */
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(t);
  }, [search]);

  /* fetch queue */
  const queueParamsKey = `search=${debouncedSearch}&status=${statusFilter}`;

  const fetchQueue = useCallback(async () => {
    const params = {};
    if (debouncedSearch) params.search = debouncedSearch;
    if (statusFilter) params.status = statusFilter;
    const res = await fetchDocumentQueue(params);
    return res;
  }, [debouncedSearch, statusFilter]);

  const { data: queueData, error: queueError, loading: queueLoading, refetch: refetchQueue } = useCachedFetch(`counselor-documents:${queueParamsKey}`, fetchQueue, { refetchInterval: 30000 });

  const queue = queueData?.students || [];

  // A chosen student opens in the student journey, on this queue's stage.
  const handleSelectStudent = useCallback((row) => {
    onNavigate?.('documents', { _id: row.lead._id });
  }, [onNavigate]);

  const queueColumns = useMemo(
    () => buildQueueColumns({ onView: handleSelectStudent }),
    [handleSelectStudent]
  );

  if (routePayload?._id) {
    return <QueueStudentJourney leadId={routePayload._id} stage="documents" queueId="documents" queueLabel="Documents" onNavigate={onNavigate} />;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' }}>
      <Box sx={{ flexShrink: 0, pt: 2, pb: 1.5, px: 0.5 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 700, color: 'text.primary', lineHeight: 1.2 }}>
          Documents
        </Typography>
      </Box>

      {queueError && (
        <Box sx={{ mx: 0.5, mb: 1.5, p: 1.25, border: 1, borderColor: 'error.light', borderRadius: 1, display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'error.soft' }}>
          <ErrorOutlineIcon sx={{ fontSize: 18, color: 'error.main' }} />
          <Typography sx={{ fontSize: 12.5, color: 'error.main' }}>{queueError}</Typography>
          <Button onClick={() => refetchQueue().catch(() => {})}>Retry</Button>
        </Box>
      )}

      {queueLoading && queue.length === 0 ? (
        <Box sx={{ p: 3 }}>{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={40} sx={{ mb: 0.5 }} />)}</Box>
      ) : (
        <DataTable
          columns={queueColumns}
          data={queue}
          keyField="_id"
          dense
          sortable
          initialPageSize={25}
          pageSizeOptions={[10, 25, 50]}
          emptyTitle="No students found"
          emptyText="Document tracking will appear here once students are assigned to you."
          onRowClick={handleSelectStudent}
          toolbar={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', width: '100%', pb: 1.25, borderBottom: 1, borderColor: 'divider' }}>
              <SearchField placeholder="Search by name or ref ID..." sx={{ minWidth: 220, flex: '1 1 220px' }} value={search} onChange={(e) => setSearch(e.target.value)} />
              <FilterSelect label="Status" options={QUEUE_STATUS_OPTIONS} sx={{ minWidth: 130 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} />
            </Box>
          }
        />
      )}
    </Box>
  );
}
