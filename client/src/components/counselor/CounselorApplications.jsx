import { useCallback, useState } from 'react';
import { Box, Button, Link, Skeleton, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import InventoryIcon from '@mui/icons-material/Inventory';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import PageHeader from '../../ui/PageHeader.jsx';
import { AppCard, DataTable, SearchField, StatusChip } from '../../ui/mui/index.js';
import { useCachedFetch } from '../../context/CacheContext.jsx';
import { CountryLabel } from '../../utils/flag.jsx';
import { fetchMyStudents } from '../../api/counselor.js';
import QueueStudentJourney from '../journey/QueueStudentJourney.jsx';

const APP_STATUSES = {
  'not-started': 'Not Started',
  draft: 'Draft',
  submitted: 'Submitted',
  'under-review': 'Under Review',
  'offer-received': 'Offer Received',
  accepted: 'Accepted',
  rejected: 'Rejected',
};

const columns = [
  {
    key: 'studentName',
    label: 'Student',
    sortable: true,
    strong: true,
    render: (v, row) => (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
        <Box sx={{ width: 26, height: 26, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10.5, fontWeight: 700, bgcolor: 'primary.soft', color: 'primary.main' }}>
          {String(v || '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')}
        </Box>
        <Link component={RouterLink} to={`/counselor/applications?student=${encodeURIComponent(row._id)}`}
          state={{ _id: row._id }} underline="always"
          sx={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>
          {v}
        </Link>
      </Box>
    ),
  },
  { key: 'referenceId', label: 'Ref ID', sortable: true },
  {
    key: 'countryPreferred',
    label: 'Country',
    sortable: true,
    render: (_, row) => <Typography component="span" sx={{ fontSize: 12.5 }}><CountryLabel value={row.countryPreferred} fallback="—" /></Typography>,
  },
  { key: 'intake', label: 'Intake' },
  {
    key: 'applicationStatus',
    label: 'Application Status',
    sortable: true,
    render: (v) => <StatusChip status={APP_STATUSES[v] || 'Not Started'} size="small" />,
  },
  { key: 'status', label: 'Lead Status', sortable: true },
];

export default function CounselorApplications({ onNavigate, routePayload }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);

  const fetcher = useCallback(async () => {
    const data = await fetchMyStudents({ area: 'applications', search, page: page + 1, limit: pageSize });
    return data;
  }, [search, page, pageSize]);

  const { data: allRows, error, loading, refetch } = useCachedFetch(`counselor-applications:${search}:${page}:${pageSize}`, fetcher, { refetchInterval: 30000 });

  const rows = allRows?.students ?? [];

  if (routePayload?._id) {
    return <QueueStudentJourney leadId={routePayload._id} stage="applications" queueId="applications" queueLabel="Applications" onNavigate={onNavigate} />;
  }

  return (
    <Box>
      <PageHeader title="Applications" subtitle="University Applications — track and manage student applications" />

      {error && (
        <Box sx={{ mb: 2, p: 1.5, border: 1, borderColor: 'error.light', borderRadius: 1, display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'error.soft' }}>
          <ErrorOutlineIcon sx={{ fontSize: 18, color: 'error.main' }} />
          <Typography sx={{ fontSize: 13, color: 'error.main' }}>{error}</Typography><Button onClick={() => refetch().catch(() => {})}>Retry</Button>
        </Box>
      )}

      <AppCard
        title="Application Tracker"
        subtitle="View student applications and continue with document collection."
        icon={<InventoryIcon sx={{ fontSize: 16, color: 'primary.main' }} />}
        contentSx={{ p: 0 }}
      >
        {loading ? (
          <Box sx={{ p: 3 }}>{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={40} sx={{ mb: 0.5 }} />)}</Box>
        ) : (
          <DataTable
            columns={[...columns, { key: 'open', label: 'Action', render: (_, row) => (
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button size="small" disabled={!onNavigate}
                  aria-label={`Open applications for ${row.studentName || row.referenceId || 'student'}`}
                  onClick={() => onNavigate('applications', { _id: row._id })}>
                  Open applications
                </Button>
              </Box>
            ) }]}
            data={rows}
          controlledPage={page} controlledPageSize={pageSize} totalCount={allRows?.total || 0}
          onPageChange={(_, next) => setPage(next)} onPageSizeChange={size => { setPageSize(size); setPage(0); }}
            keyField="_id"
            dense
            initialPageSize={25}
            pageSizeOptions={[10, 25, 50]}
            emptyTitle="No applications yet"
            emptyText="Complete counseling and start registration to enter this workflow. Create university applications explicitly from the student's confirmed shortlist."
            toolbar={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', width: '100%' }}>
                <SearchField placeholder="Search by student or reference ID..." fullWidth sx={{ minWidth: 0 }} value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
              </Box>
            }
            containerSx={{ maxHeight: 480 }}
          />
        )}
      </AppCard>
    </Box>
  );
}
