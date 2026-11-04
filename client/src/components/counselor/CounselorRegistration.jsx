import { useCallback, useEffect, useState } from 'react';
import { Box, Skeleton, Typography } from '@mui/material';
import { DataTable, SearchField, FilterSelect, StatusChip } from '../../ui/mui/index.js';
import { useCachedFetch } from '../../context/CacheContext.jsx';
import { fetchRegistrationQueue } from '../../api/counselor.js';
import QueueStudentJourney from '../journey/QueueStudentJourney.jsx';
import { CountryLabel } from '../../utils/flag.jsx';

const REG_STATUS_OPTIONS = [
  { label: 'All Statuses', value: '' },
  { label: 'Not Started', value: 'not-started' },
  { label: 'Registration Pending', value: 'registration-pending' },
  { label: 'Agreement Pending', value: 'agreement-pending' },
  { label: 'Fee Pending', value: 'fee-pending' },
  { label: 'Fee Received', value: 'fee-received' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Completed', value: 'completed' },
  { label: 'Failed', value: 'failed' },
  { label: 'Cancelled', value: 'cancelled' },
];

const REG_STATUS_LABELS = {
  'not-started': 'Not Started',
  'registration-pending': 'Registration Pending',
  'agreement-pending': 'Agreement Pending',
  'fee-pending': 'Fee Pending',
  'fee-received': 'Fee Received',
  submitted: 'Submitted',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const REG_STATUS_TONES = {
  'not-started': 'neutral',
  'registration-pending': 'warning',
  'agreement-pending': 'warning',
  'fee-pending': 'warning',
  'fee-received': 'info',
  submitted: 'info',
  completed: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

const STAGE_CHIP_SX = { height: 22, fontSize: 11, fontWeight: 500, '& .MuiChip-label': { px: 0.75 } };

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const formatStatusLabel = (raw) => {
  if (!raw) return 'Not Started';
  return raw.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const buildServerSort = (key, dir) => {
  if (!key) return undefined;
  return `${key}:${dir === 'asc' ? 'asc' : 'desc'}`;
};

const columns = [
  {
    key: 'studentName',
    label: 'Student',
    sortable: true,
    width: 190,
    render: (v, row) => (
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'text.primary' }}>
          {v || '—'}
        </Typography>
        {row.referenceId && (
          <Typography sx={{ fontSize: 10.5, color: 'text.disabled', fontFamily: 'monospace', lineHeight: 1.4, letterSpacing: '0.02em' }}>
            {row.referenceId}
          </Typography>
        )}
      </Box>
    ),
  },
  {
    key: 'registrationStatus',
    label: 'Status',
    sortable: true,
    width: 130,
    render: (v) => (
      <StatusChip
        status={REG_STATUS_LABELS[v] || 'Not Started'}
        tone={REG_STATUS_TONES[v] || 'neutral'}
        variant="outlined"
        dot={false}
        sx={STAGE_CHIP_SX}
      />
    ),
  },
  {
    key: 'agreementStatus',
    label: 'Agreement',
    sortable: true,
    width: 110,
    render: (v) => {
      const tone = v === 'signed' ? 'success' : v === 'pending' ? 'warning' : 'neutral';
      return <StatusChip status={formatStatusLabel(v)} tone={tone} variant="outlined" dot={false} sx={STAGE_CHIP_SX} />;
    },
  },
  {
    key: 'feeStatus',
    label: 'Fee',
    sortable: true,
    width: 100,
    render: (v) => {
      const tone = v === 'received' ? 'success' : v === 'pending' ? 'warning' : 'neutral';
      return <StatusChip status={formatStatusLabel(v)} tone={tone} variant="outlined" dot={false} sx={STAGE_CHIP_SX} />;
    },
  },
  { key: 'intake', label: 'Intake', width: 80, render: (v) => <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{v || '—'}</Typography> },
  {
    key: 'countryPreferred',
    label: 'Country',
    sortable: true,
    width: 110,
    accessor: (row) => row.countryPreferred?.name || '—',
    render: (v, row) => <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary' }}><CountryLabel value={row?.countryPreferred ?? v} fallback="—" /></Typography>,
  },
  {
    key: 'registrationDate',
    label: 'Reg. Date',
    sortable: true,
    width: 95,
    render: (v) => <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{fmtDate(v)}</Typography>,
  },
];

export default function CounselorRegistration({ onNavigate, routePayload }) {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [sortKey, setSortKey] = useState('createdAt');
  const [sortDir, setSortDir] = useState('desc');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const listParamsKey = `page=${page + 1}&limit=${pageSize}&search=${search}&status=${statusFilter}&sort=${sortKey}:${sortDir}`;

  const fetchList = useCallback(async () => {
    const params = { page: page + 1, limit: pageSize };
    if (search) params.search = search;
    if (statusFilter) params.registrationStatus = statusFilter;
    const sort = buildServerSort(sortKey, sortDir);
    if (sort) params.sort = sort;
    const data = await fetchRegistrationQueue(params);
    return data;
  }, [page, pageSize, search, statusFilter, sortKey, sortDir]);

  const { data: listData, error: listError, loading: listLoading } = useCachedFetch(`counselor-registration:${listParamsKey}`, fetchList, { refetchInterval: 30000 });

  const students = listData?.students || [];
  const total = listData?.total || 0;
  const loading = listLoading && students.length === 0;

  useEffect(() => { setPage(0); }, [search, statusFilter]);

  const handleSortChange = useCallback((key, dir) => {
    setSortKey(key);
    setSortDir(dir);
  }, []);

  // A chosen student opens in the student journey, on this queue's stage.
  const handleSelectStudent = useCallback((row) => {
    onNavigate?.('registration', { _id: row._id || row.id });
  }, [onNavigate]);

  if (routePayload?._id) {
    return <QueueStudentJourney leadId={routePayload._id} stage="registration" queueId="registration" queueLabel="Registrations" onNavigate={onNavigate} />;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' }}>
      <Box sx={{ flexShrink: 0, pt: 2, pb: 1.5, px: 0.5 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 700, color: 'text.primary', lineHeight: 1.2 }}>
          Registration
        </Typography>
      </Box>
      {listError && <Typography role="alert" sx={{ mx: 0.5, mb: 1, fontSize: 12.5, color: 'error.main' }}>{String(listError)}</Typography>}
      {loading && students.length === 0 ? (
        <Box sx={{ p: 3 }}>{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={40} sx={{ mb: 0.5 }} />)}</Box>
      ) : (
        <DataTable
          columns={columns}
          data={students}
          keyField="_id"
          dense
          sortable
          emptyTitle="No registrations yet"
          emptyText="Students will appear here once counseling is completed."
          onRowClick={handleSelectStudent}
          toolbar={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', width: '100%', pb: 1.25, borderBottom: 1, borderColor: 'divider' }}>
              <SearchField placeholder="Search by name or ref ID..." sx={{ minWidth: 220, flex: '1 1 220px' }} value={search} onChange={(e) => setSearch(e.target.value)} />
              <FilterSelect label="Status" options={REG_STATUS_OPTIONS} sx={{ minWidth: 140 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} />
            </Box>
          }
          controlledPage={page}
          onPageChange={(_, p) => setPage(p)}
          controlledPageSize={pageSize}
          onPageSizeChange={(newSize) => { setPageSize(newSize); setPage(0); }}
          controlledSortKey={sortKey}
          controlledSortDir={sortDir}
          onSortChange={handleSortChange}
          totalCount={total}
          pageSizeOptions={[10, 25, 50, 100]}
        />
      )}
    </Box>
  );
}
