import { useCallback, useEffect, useState } from 'react';
import { Box, ButtonBase, Skeleton, Typography, alpha, useMediaQuery } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLongOutlined';
import ScheduleIcon from '@mui/icons-material/Schedule';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import { DataTable, SearchField, StatusChip } from '../../ui/mui/index.js';
import { useCachedFetch } from '../../context/CacheContext.jsx';
import { fetchPaymentQueue } from '../../api/counselor.js';

// Student payment queue: one row per student. Every category and amount comes
// from GET /counselor/payment-queue; this file only displays it. Payments are
// added or edited in the shared student journey, never here.

const CATEGORY = {
  'needs-payment': { label: 'Needs Payment', tone: 'danger', color: 'error.main' },
  pending: { label: 'Pending', tone: 'warning', color: 'warning.main' },
  paid: { label: 'Paid', tone: 'success', color: 'success.main' },
  'no-payment-due': { label: 'No Payment Due', tone: 'neutral', color: 'text.disabled' },
};

const RECORD_LABELS = {
  pending: 'pending', 'link-sent': 'link sent', 'partially-paid': 'partially paid', paid: 'paid', failed: 'failed', refunded: 'refunded',
};

const EMPTY = {
  '': ['No payment activity yet', 'Students who owe a registration fee, or have payments in progress or complete, appear here.'],
  'needs-payment': ['No students need payment', 'No student currently has a registration fee due.'],
  pending: ['No pending payments', 'Nothing is awaiting completion right now.'],
  paid: ['No fully paid students', 'Students appear here once all of their payments are paid.'],
};

const money = (value, currency) => {
  if (value == null) return '—';
  const symbol = !currency || currency === 'INR' ? '₹' : `${currency} `;
  return `${symbol}${Number(value).toLocaleString('en-IN')}`;
};
const fmtDate = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
};
const stageLabel = (raw) => String(raw || '—').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const CHIP_SX = { height: 22, fontSize: 11, fontWeight: 600, '& .MuiChip-label': { px: 0.75 } };

// "2 records: 1 paid, 1 link sent" — the underlying record statuses.
const recordSummary = (records = []) => {
  if (!records.length) return null;
  const counts = {};
  records.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
  const parts = Object.entries(counts).map(([status, n]) => `${n} ${RECORD_LABELS[status] || status}`);
  return `${records.length} ${records.length === 1 ? 'record' : 'records'}: ${parts.join(', ')}`;
};

function PaymentCell({ row, compact }) {
  const meta = CATEGORY[row.paymentCategory] || CATEGORY['no-payment-due'];
  const summary = recordSummary(row.records);
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
        <StatusChip status={meta.label} tone={meta.tone} variant="outlined" dot={false} sx={CHIP_SX} />
        {row.partiallyPaid && <StatusChip status="Partially Paid" tone="info" variant="outlined" dot={false} sx={CHIP_SX} />}
      </Box>
      {row.paymentCategory === 'needs-payment' && !summary
        ? <Typography sx={{ fontSize: 10.5, color: 'text.secondary', mt: 0.25 }}>Registration fee due</Typography>
        : summary && <Typography sx={{ fontSize: 10.5, color: 'text.secondary', mt: 0.25, whiteSpace: compact ? 'normal' : 'nowrap', lineHeight: 1.3 }}>{summary}</Typography>}
    </Box>
  );
}

const buildColumns = (onOpen, compact) => {
  const student = {
    key: 'studentName',
    label: 'Student',
    width: compact ? undefined : 210,
    render: (v, row) => (
      <Box sx={{ minWidth: 0, maxWidth: compact ? 150 : 260 }}>
        <Box
          component="button"
          type="button"
          onClick={() => onOpen(row)}
          sx={{
            display: 'block', maxWidth: '100%', p: 0, m: 0, border: 0, bgcolor: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
            fontSize: 13, fontWeight: 600, lineHeight: 1.3, textAlign: 'left', color: 'text.primary', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            '&:hover': { color: 'primary.main' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2, borderRadius: 0.5 },
          }}
        >
          {v || '—'}
        </Box>
        <Typography sx={{ fontSize: 10.5, color: 'text.disabled', fontFamily: 'monospace', lineHeight: 1.3, letterSpacing: '0.02em' }}>{row.referenceId || ''}</Typography>
        {compact && <Typography noWrap sx={{ fontSize: 10.5, color: 'text.secondary', lineHeight: 1.3 }}>{stageLabel(row.counselorStage)}</Typography>}
      </Box>
    ),
  };
  const payment = { key: 'paymentCategory', label: 'Payment', width: compact ? undefined : 220, render: (_v, row) => (
    <Box sx={compact ? { maxWidth: 150, whiteSpace: 'normal' } : undefined}>
      <PaymentCell row={row} compact={compact} />
      {compact && row.amount != null && <Typography sx={{ fontSize: 12, fontWeight: 600, mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>{money(row.amount, row.currency)}</Typography>}
    </Box>
  ) };
  if (compact) return [student, payment];
  return [
    student,
    { key: 'counselorName', label: 'Counselor', width: 130, render: (v) => <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>{v || '—'}</Typography> },
    { key: 'counselorStage', label: 'Stage', width: 120, render: (v) => <StatusChip status={stageLabel(v)} variant="outlined" dot={false} sx={CHIP_SX} /> },
    payment,
    { key: 'amount', label: 'Amount', align: 'right', width: 110, render: (v, row) => (
      <Typography sx={{ fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{money(v, row.currency)}</Typography>
    ) },
    { key: 'date', label: 'Date', align: 'right', width: 130, render: (v, row) => (v ? (
      <Typography sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        <Box component="span" sx={{ color: 'text.disabled' }}>{row.dateKind === 'paid' ? 'Paid ' : 'Due '}</Box>{fmtDate(v)}
      </Typography>
    ) : <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>—</Typography>) },
  ];
};

// One summary tile. The three status tiles are also the filters (toggle).
function Tile({ label, hint, value, color, icon: Icon, active, onClick, testId }) {
  const body = (
    <>
      <Box aria-hidden="true" sx={{ width: 34, height: 34, borderRadius: '10px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: (t) => alpha(t.palette[color].main, 0.12), color: `${color}.main` }}>
        <Icon sx={{ fontSize: 19 }} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography data-testid={testId} sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.1, color: 'text.primary', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</Typography>
        <Typography sx={{ fontSize: 12, fontWeight: 600, color: 'text.primary', mt: 0.25, whiteSpace: 'nowrap' }}>{label}</Typography>
        <Typography sx={{ fontSize: 10.5, color: 'text.secondary', lineHeight: 1.3 }}>{hint}</Typography>
      </Box>
    </>
  );
  const sx = {
    display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 1.25, minWidth: 0, textAlign: 'left', borderRadius: 1.5,
    border: '1px solid', borderColor: active ? `${color}.main` : 'divider', bgcolor: active ? (t) => alpha(t.palette[color].main, 0.06) : 'background.paper',
  };
  return onClick ? (
    <ButtonBase onClick={onClick} aria-pressed={active} sx={{ ...sx, justifyContent: 'flex-start', transition: 'border-color 120ms ease, box-shadow 120ms ease', '&:hover': { borderColor: `${color}.main`, boxShadow: 1 }, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>{body}</ButtonBase>
  ) : <Box sx={sx}>{body}</Box>;
}

// Shown instead of an empty table when the counselor has nothing in any group.
function EmptyQueue({ onShowRecords }) {
  const legend = [
    ['needs-payment', 'A student whose registration fee is due and not yet requested.'],
    ['pending', 'A payment has been requested or part-paid and is awaiting completion.'],
    ['paid', 'Every payment for the student is complete.'],
  ];
  return (
    <Box sx={{ py: { xs: 4, sm: 5 }, px: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <Box aria-hidden="true" sx={{ width: 48, height: 48, borderRadius: '14px', mb: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'primary.soft', color: 'primary.main' }}>
        <ReceiptLongIcon />
      </Box>
      <Typography sx={{ fontSize: 15, fontWeight: 700 }}>Nothing needs payment right now</Typography>
      <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5, maxWidth: 440 }}>
        Students show up here when they owe a registration fee, have a payment in progress, or have paid in full.
      </Typography>
      <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 0.75, width: '100%', maxWidth: 460, textAlign: 'left' }}>
        {legend.map(([key, text]) => (
          <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <Box sx={{ width: 108, flexShrink: 0, display: 'flex', justifyContent: 'flex-end' }}>
              <StatusChip status={CATEGORY[key].label} tone={CATEGORY[key].tone} variant="outlined" dot={false} sx={CHIP_SX} />
            </Box>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{text}</Typography>
          </Box>
        ))}
      </Box>
      {onShowRecords && (
        <Box component="button" type="button" onClick={onShowRecords} sx={{ mt: 2.5, height: 32, px: 1.75, borderRadius: 1, cursor: 'pointer', border: 1, borderColor: 'divider', bgcolor: 'background.paper', color: 'primary.main', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, '&:hover': { borderColor: 'primary.main' } }}>
          View Payment Records
        </Box>
      )}
    </Box>
  );
}

export default function StudentPaymentQueue({ onNavigate, onShowRecords }) {
  const compact = useMediaQuery('(max-width:760px)');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);

  const fetchList = useCallback(() => fetchPaymentQueue({
    page: page + 1, limit: pageSize, ...(search ? { search } : {}), ...(category ? { category } : {}),
  }), [page, pageSize, search, category]);
  // staleTime 0: coming back from a student's Payments stage re-reads the queue.
  const { data, error, loading: fetching } = useCachedFetch(`counselor-payment-queue:${page}:${pageSize}:${search}:${category}`, fetchList, { refetchInterval: 30000, staleTime: 0 });

  useEffect(() => { setPage(0); }, [search, category]);

  const students = data?.students || [];
  const total = data?.total || 0;
  const counts = data?.counts || {};
  const loading = fetching && students.length === 0;
  const toggle = (value) => setCategory((current) => (current === value ? '' : value));
  const open = useCallback((row) => onNavigate?.('payments', { _id: String(row._id) }), [onNavigate]);
  const columns = buildColumns(open, compact);
  const [emptyTitle, emptyText] = search ? ['No matching students', 'Try changing or clearing your search.'] : (EMPTY[category] || EMPTY['']);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25, flexShrink: 0, mb: 1.5 }}>
        <Tile label="Needs Payment" hint="Registration fee due" value={counts.needsPayment ?? 0} color="error" icon={PriorityHighIcon} active={category === 'needs-payment'} onClick={() => toggle('needs-payment')} testId="pq-count-needs" />
        <Tile label="Pending" hint="Awaiting completion" value={counts.pending ?? 0} color="warning" icon={ScheduleIcon} active={category === 'pending'} onClick={() => toggle('pending')} testId="pq-count-pending" />
        <Tile label="Paid" hint="Fully paid students" value={counts.paid ?? 0} color="success" icon={CheckCircleOutlineIcon} active={category === 'paid'} onClick={() => toggle('paid')} testId="pq-count-paid" />
        <Tile label="Total Collected" hint="Fully paid records only" value={money(data?.totalCollected ?? 0, data?.currency)} color="primary" icon={PaymentsOutlinedIcon} testId="pq-collected" />
      </Box>

      {error && (
        <Box sx={{ mb: 1.5, p: 1.25, border: 1, borderColor: 'error.light', borderRadius: 1, display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'error.soft' }}>
          <ErrorOutlineIcon sx={{ fontSize: 18, color: 'error.main' }} />
          <Typography sx={{ fontSize: 12.5, color: 'error.main' }}>{error}</Typography>
        </Box>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', overflow: 'hidden', boxShadow: 1 }}>
        {loading ? (
          <Box sx={{ p: 2 }}>{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={40} sx={{ mb: 0.5 }} />)}</Box>
        ) : !error && total === 0 && !search && !category ? (
          <EmptyQueue onShowRecords={onShowRecords} />
        ) : (
          <DataTable
            columns={columns}
            data={students}
            keyField="_id"
            dense
            sortable={false}
            emptyTitle={emptyTitle}
            emptyText={emptyText}
            emptyCellSx={{ py: 5 }}
            onRowClick={open}
            containerSx={{ maxHeight: 'max(320px, calc(100vh - 340px))', ...(compact ? { '& th, & td': { px: 1 } } : {}) }}
            toolbar={(
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', width: '100%', py: 1.25, px: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: 'grey.50' }}>
                <SearchField placeholder="Search by student, ref ID or phone..." sx={{ flex: '1 1 240px', maxWidth: 480, minWidth: { xs: '100%', sm: 210 } }} value={search} onChange={(e) => setSearch(e.target.value)} />
                {category && (
                  <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                    Showing <b>{CATEGORY[category].label}</b>{' '}
                    <Box component="button" type="button" onClick={() => setCategory('')} sx={{ border: 0, bgcolor: 'transparent', p: 0, color: 'primary.main', cursor: 'pointer', font: 'inherit', textDecoration: 'underline' }}>Show all</Box>
                  </Typography>
                )}
                <Typography data-testid="pq-total" sx={{ ml: 'auto', fontSize: 12, color: 'text.disabled', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                  {total} {total === 1 ? 'student' : 'students'}
                </Typography>
              </Box>
            )}
            controlledPage={page}
            onPageChange={(_, p) => setPage(p)}
            controlledPageSize={pageSize}
            onPageSizeChange={(size) => { setPageSize(size); setPage(0); }}
            totalCount={total}
            pageSizeOptions={[10, 25, 50, 100]}
          />
        )}
      </Box>
    </Box>
  );
}
