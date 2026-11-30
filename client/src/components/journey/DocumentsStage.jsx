import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  LinearProgress,
  MenuItem,
  Skeleton,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditIcon from '@mui/icons-material/Edit';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { DataTable, StatusChip, PrimaryButton, SecondaryButton } from '../../ui/mui/index.js';
import { useCache } from '../../context/CacheContext.jsx';
import { fetchLeadById, updateCounselorStatus } from '../../api/leads.js';
import {
  fetchLeadDocuments,
  fetchDocumentSummary,
  createDocument,
  bulkCreateDocuments,
  updateDocument,
  deleteDocument,
} from '../../api/documents.js';
import StageNotices, { isStageReadOnly } from './StageNotices.jsx';

/* Documents stage of the student journey: checklist table with immediate
   status changes, add/edit/delete, checklist initialisation, completion
   summary and the stage hand-off to Payments. */

const DOC_TYPES = [
  'Passport', 'Academic Transcripts', 'Degree Certificate',
  'GRE Score', 'GMAT Score', 'IELTS Score', 'TOEFL Score', 'PTE Score',
  'SOP', 'LOR', 'Resume / CV', 'Financial Documents', 'Bank Statements',
  'Medical Reports', 'Other',
];

const DOC_CATEGORIES = [
  'identity', 'academic', 'financial', 'test-score', 'application', 'visa', 'other',
];

const DOC_STATUS_OPTIONS = [
  { label: 'Missing', value: 'missing' },
  { label: 'Received', value: 'received' },
  { label: 'Under Review', value: 'under-review' },
  { label: 'Verified', value: 'verified' },
  { label: 'Rejected', value: 'rejected' },
];

// A document must be received (or under review) before it can be verified.
const canVerifyFrom = (status) => ['received', 'under-review', 'verified'].includes(status || 'missing');

const STATUS_TONE = {
  missing: 'warning',
  received: 'info',
  'under-review': 'primary',
  verified: 'success',
  rejected: 'danger',
};

const INITIAL_CHECKLIST = [
  { documentType: 'Passport', category: 'identity', required: true },
  { documentType: 'Academic Transcripts', category: 'academic', required: true },
  { documentType: 'Degree Certificate', category: 'academic', required: true },
  { documentType: 'SOP', category: 'application', required: true },
  { documentType: 'LOR', category: 'application', required: true },
  { documentType: 'Resume / CV', category: 'application', required: true },
  { documentType: 'Financial Documents', category: 'financial', required: true },
  { documentType: 'Bank Statements', category: 'financial', required: true },
];

const STAGE_CHIP_SX = { height: 22, fontSize: 11, fontWeight: 500, '& .MuiChip-label': { px: 0.75 } };

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/* ── Detail document columns ────────────────────────────────────────── */
function buildDocColumns({ onStatusChange, onEdit, onDelete, disabled, viewOnly }) {
  const columns = [
    { key: 'documentType', label: 'Document', sortable: true, strong: true, width: 150 },
    { key: 'documentName', label: 'Name', sortable: true, render: (v) => <Typography sx={{ fontSize: 12, color: v ? 'text.primary' : 'text.disabled' }}>{v || '—'}</Typography> },
    {
      key: 'category',
      label: 'Category',
      sortable: true,
      width: 100,
      render: (v) => <StatusChip status={v || 'other'} variant="outlined" dot={false} sx={STAGE_CHIP_SX} />,
    },
    {
      key: 'required',
      label: 'Req.',
      align: 'center',
      width: 50,
      render: (v) => v ? <CheckCircleIcon sx={{ fontSize: 15, color: 'success.main' }} /> : <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>—</Typography>,
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      width: 140,
      render: (v, row) => viewOnly ? (
        <StatusChip status={(DOC_STATUS_OPTIONS.find((opt) => opt.value === (v || 'missing')) || {}).label || 'Missing'} size="small" tone={STATUS_TONE[v || 'missing']} />
      ) : (
        <TextField
          select size="small" value={v || 'missing'} disabled={disabled}
          onChange={(e) => onStatusChange(row._id, e.target.value)}
          sx={{ minWidth: 130, fontSize: 12 }}
          slotProps={{ select: { sx: { fontSize: 12, py: 0 } } }}
        >
          {DOC_STATUS_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value} disabled={opt.value === 'verified' && !canVerifyFrom(v)} sx={{ fontSize: 13 }}>
              <StatusChip status={opt.label} size="small" tone={STATUS_TONE[opt.value]} />
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'uploadedAt',
      label: 'Uploaded',
      sortable: true,
      width: 95,
      render: (v) => <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{fmtDate(v)}</Typography>,
    },
    {
      key: 'verifiedAt',
      label: 'Verified',
      sortable: true,
      width: 95,
      render: (v) => <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{fmtDate(v)}</Typography>,
    },
    {
      key: 'rejectionReason',
      label: 'Rejection',
      render: (v) => v
        ? (
          <Tooltip title={v} arrow placement="top">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, maxWidth: 140 }}>
              <InfoOutlinedIcon sx={{ fontSize: 13, color: 'error.main', flexShrink: 0 }} />
              <Typography sx={{ fontSize: 11, color: 'error.main', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {v}
              </Typography>
            </Box>
          </Tooltip>
        )
        : <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>—</Typography>,
    },
    {
      key: '_actions',
      label: '',
      width: 70,
      render: (_, row) => (
        <Box sx={{ display: 'flex', gap: 0.25 }}>
          <IconButton size="small" onClick={(e) => { e.stopPropagation(); onEdit(row); }}>
            <EditIcon sx={{ fontSize: 14 }} />
          </IconButton>
          <IconButton size="small" onClick={(e) => { e.stopPropagation(); onDelete(row._id); }} color="error">
            <DeleteOutlineIcon sx={{ fontSize: 14 }} />
          </IconButton>
        </Box>
      ),
    },
  ];
  return viewOnly ? columns.filter((column) => column.key !== '_actions') : columns;
}

/* ── Add Document Dialog ────────────────────────────────────────────── */
function AddDocumentDialog({ open, onClose, onSubmit, loading }) {
  const [form, setForm] = useState({ documentType: '', documentName: '', category: 'other', required: true, remarks: '' });
  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  useEffect(() => {
    if (open) setForm({ documentType: '', documentName: '', category: 'other', required: true, remarks: '' });
  }, [open]);

  const valid = form.documentType.trim().length > 0;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 15, fontWeight: 700 }}>Add Document</DialogTitle>
      <DialogContent sx={{ pt: '16px !important' }}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12 }}>
            <TextField
              select fullWidth size="small" label="Document Type"
              value={form.documentType} onChange={(e) => set('documentType', e.target.value)}
            >
              {DOC_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth size="small" label="Document Name (optional)"
              value={form.documentName} onChange={(e) => set('documentName', e.target.value)}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth size="small" label="Remarks (optional)"
              value={form.remarks} onChange={(e) => set('remarks', e.target.value)}
            />
          </Grid>
          <Grid size={{ xs: 8 }}>
            <TextField
              select fullWidth size="small" label="Category"
              value={form.category} onChange={(e) => set('category', e.target.value)}
            >
              {DOC_CATEGORIES.map((c) => <MenuItem key={c} value={c} sx={{ textTransform: 'capitalize' }}>{c}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 4 }} sx={{ display: 'flex', alignItems: 'center' }}>
            <Button
              variant={form.required ? 'contained' : 'outlined'}
              color={form.required ? 'primary' : 'inherit'}
              size="small"
              fullWidth
              onClick={() => set('required', !form.required)}
              sx={{ height: 40 }}
            >
              {form.required ? 'Required' : 'Optional'}
            </Button>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        <PrimaryButton disabled={!valid || loading} loading={loading} onClick={() => onSubmit(form)}>
          Add
        </PrimaryButton>
      </DialogActions>
    </Dialog>
  );
}

/* ── Edit Document Dialog ───────────────────────────────────────────── */
function EditDocumentDialog({ open, doc, onClose, onSubmit, loading }) {
  const [form, setForm] = useState({ documentType: '', documentName: '', category: 'other', required: true, remarks: '' });
  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  useEffect(() => {
    if (doc) setForm({
      documentType: doc.documentType || '',
      documentName: doc.documentName || '',
      category: doc.category || 'other',
      required: doc.required ?? true,
      remarks: doc.remarks || '',
    });
  }, [doc]);

  const valid = form.documentType.trim().length > 0;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 15, fontWeight: 700 }}>Edit Document</DialogTitle>
      <DialogContent sx={{ pt: '16px !important' }}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12 }}>
            <TextField
              select fullWidth size="small" label="Document Type"
              value={form.documentType} onChange={(e) => set('documentType', e.target.value)}
            >
              {DOC_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth size="small" label="Document Name (optional)"
              value={form.documentName} onChange={(e) => set('documentName', e.target.value)}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth size="small" label="Remarks (optional)"
              value={form.remarks} onChange={(e) => set('remarks', e.target.value)}
            />
          </Grid>
          <Grid size={{ xs: 8 }}>
            <TextField
              select fullWidth size="small" label="Category"
              value={form.category} onChange={(e) => set('category', e.target.value)}
            >
              {DOC_CATEGORIES.map((c) => <MenuItem key={c} value={c} sx={{ textTransform: 'capitalize' }}>{c}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 4 }} sx={{ display: 'flex', alignItems: 'center' }}>
            <Button
              variant={form.required ? 'contained' : 'outlined'}
              color={form.required ? 'primary' : 'inherit'}
              size="small"
              fullWidth
              onClick={() => set('required', !form.required)}
              sx={{ height: 40 }}
            >
              {form.required ? 'Required' : 'Optional'}
            </Button>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        <PrimaryButton disabled={!valid || loading} loading={loading} onClick={() => onSubmit(doc._id, form)}>
          Save
        </PrimaryButton>
      </DialogActions>
    </Dialog>
  );
}

/* ── Stage component ────────────────────────────────────────────────── */
export default function DocumentsStage({ lead, onLeadUpdated, onContinue, readOnly: viewOnly = false }) {
  const { invalidate } = useCache();
  const leadId = lead?._id ?? lead?.id;
  const [stageStatus, setStageStatus] = useState(lead?.documentStatus || 'pending');
  const [stageSaving, setStageSaving] = useState(false);
  const [stageSuccess, setStageSuccess] = useState('');
  const stageLock = useRef(false);
  const [error, setError] = useState(null);
  const [docs, setDocs] = useState([]);
  const [docSummary, setDocSummary] = useState(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState(false);
  const detailRequest = useRef(0);
  const leadUpdatedRef = useRef(onLeadUpdated); leadUpdatedRef.current = onLeadUpdated;
  const readOnly = viewOnly || isStageReadOnly(lead);

  const createKey = useRef(null);
  const checklistKey = useRef(null);
  const submittingRef = useRef(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editDoc, setEditDoc] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => { setStageStatus(lead?.documentStatus || 'pending'); }, [lead?.documentStatus]);

  const loadDetail = useCallback(async () => {
    const request = ++detailRequest.current;
    setDetailLoading(true);
    setDetailError(false); setError(null);
    try {
      const [docsRes, sumRes, freshLead] = await Promise.all([
        fetchLeadDocuments(leadId),
        fetchDocumentSummary(leadId),
        fetchLeadById(leadId),
      ]);
      if (request !== detailRequest.current) return;
      setDocs(docsRes || []);
      setDocSummary(sumRes || null);
      if (freshLead) leadUpdatedRef.current?.(freshLead);
      invalidate(key => key.startsWith('counselor-'));
    } catch (err) {
      if (request !== detailRequest.current) return;
      setDetailError(true);
      setError(err?.response?.data?.message || err?.message || 'Failed to load documents');
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  }, [leadId, invalidate]);

  useEffect(() => {
    if (leadId) loadDetail();
    return () => { detailRequest.current += 1; };
  }, [leadId, loadDetail]);

  const busy = stageSaving || detailLoading || detailError || readOnly || submitting || addOpen || editOpen;

  const saveStage = async (continueToPayments = false, status = stageStatus) => {
    if (stageLock.current || readOnly || detailError || submitting || addOpen || editOpen) return;
    stageLock.current = true; setStageSaving(true); setError(null); setStageSuccess('');
    let committed = false;
    try {
      await updateCounselorStatus(leadId, { documentStatus: status });
      committed = true;
      invalidate(key => key.startsWith('counselor-'));
      const fresh = await fetchLeadById(leadId);
      leadUpdatedRef.current?.(fresh); setStageStatus(fresh.documentStatus || 'pending');
      if (continueToPayments) onContinue?.();
      else setStageSuccess(status === 'verified' ? 'Document collection completed.' : 'Document stage saved.');
    } catch (err) {
      setError(`${committed ? 'Document stage saved; refresh could not be confirmed. ' : ''}${err.response?.data?.message || err.message || 'Could not save document stage.'}`);
    } finally { stageLock.current = false; setStageSaving(false); }
  };

  const handleStatusChange = useCallback(async (docId, status) => {
    if (readOnly || detailError || submittingRef.current || stageLock.current) return;
    if (status === 'verified' && !canVerifyFrom(docs.find((d) => d._id === docId)?.status)) {
      setError('Mark the document Received or Under Review before verifying it.'); return;
    }
    submittingRef.current = true; setSubmitting(true);
    try {
      const saved = await updateDocument(docId, { status });
      setDocs((prev) => prev.map((d) => d._id === docId ? { ...d, status } : d));
      await loadDetail();
      if (saved.propagation?.status === 'pending') setError('Document saved; audit delivery pending.');
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update status');
    } finally { submittingRef.current = false; setSubmitting(false); }
  }, [loadDetail, readOnly, detailError, docs]);

  const handleAddDocument = useCallback(async (form) => {
    if (submittingRef.current || readOnly || detailError) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      createKey.current ||= crypto.randomUUID();
      const saved = await createDocument({ lead: leadId, ...form }, createKey.current);
      createKey.current = null;
      setAddOpen(false);
      await loadDetail();
      if (saved.propagation?.status === 'pending') setError('Document saved; audit delivery pending.');
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to add document');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [leadId, loadDetail, readOnly, detailError]);

  const handleEditDocument = useCallback(async (docId, form) => {
    if (readOnly || detailError || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const saved = await updateDocument(docId, form);
      setEditOpen(false);
      setEditDoc(null);
      await loadDetail();
      if (saved.propagation?.status === 'pending') setError('Document saved; audit delivery pending.');
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update document');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [loadDetail, readOnly, detailError]);

  const handleDeleteDocument = useCallback(async () => {
    if (!confirmDelete || readOnly || detailError || submittingRef.current) return;
    submittingRef.current = true; setSubmitting(true);
    try {
      await deleteDocument(confirmDelete);
      setConfirmDelete(null);
      await loadDetail();
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to delete document');
    } finally { submittingRef.current = false; setSubmitting(false); }
  }, [confirmDelete, loadDetail, readOnly, detailError]);

  const handleInitializeChecklist = useCallback(async () => {
    if (submittingRef.current || readOnly || detailError) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      checklistKey.current ||= crypto.randomUUID();
      const result = await bulkCreateDocuments(leadId, INITIAL_CHECKLIST.map(item => ({ ...item, status: 'missing' })), checklistKey.current);
      checklistKey.current = null;
      await loadDetail();
      if (result.documents?.some(doc => doc.propagation?.status === 'pending')) setError('Documents saved; audit delivery pending.');
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to initialize checklist');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [leadId, loadDetail, readOnly, detailError]);

  const docColumns = useMemo(
    () => buildDocColumns({
      disabled: readOnly || detailError || submitting || stageSaving,
      viewOnly,
      onStatusChange: handleStatusChange,
      onEdit: (doc) => { setEditDoc(doc); setEditOpen(true); },
      onDelete: (docId) => setConfirmDelete(docId),
    }),
    [handleStatusChange, readOnly, viewOnly, detailError, submitting, stageSaving]
  );

  const pct = docSummary?.completionPct ?? 0;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
      <StageNotices lead={lead} stage="documents" />
      {docSummary && (
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
          <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{docSummary.total ?? 0} docs</Typography>
          <Box sx={{ width: '1px', height: 12, bgcolor: 'divider' }} />
          <Typography sx={{ fontSize: 11.5, color: 'success.main', fontWeight: 600 }}>{docSummary.verified ?? 0} verified</Typography>
          <Box sx={{ width: '1px', height: 12, bgcolor: 'divider' }} />
          <Typography sx={{ fontSize: 11.5, color: 'warning.main', fontWeight: 600 }}>{docSummary.missing ?? 0} missing</Typography>
          <Box sx={{ width: '1px', height: 12, bgcolor: 'divider' }} />
          <Typography sx={{ fontSize: 11.5, color: 'error.main', fontWeight: 600 }}>{docSummary.rejected ?? 0} rejected</Typography>
          <Box sx={{ width: 60, ml: 0.5 }}>
            <LinearProgress variant="determinate" value={pct} sx={{ height: 4, borderRadius: 3, bgcolor: 'grey.200' }} color={pct >= 80 ? 'success' : pct >= 50 ? 'warning' : 'error'} />
          </Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700 }}>{pct}%</Typography>
        </Box>
      )}

      {error && (
        <Box sx={{ p: 1, border: 1, borderColor: 'error.light', borderRadius: 1, display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'error.soft' }}>
          <ErrorOutlineIcon sx={{ fontSize: 18, color: 'error.main' }} />
          <Typography sx={{ fontSize: 12.5, color: 'error.main', flex: 1 }}>{error}</Typography>
          {detailError && <Button onClick={loadDetail}>Retry documents</Button>}
          <IconButton size="small" onClick={() => setError(null)}>
            <Typography sx={{ fontSize: 11, color: 'error.main' }}>Dismiss</Typography>
          </IconButton>
        </Box>
      )}

      {detailLoading && docs.length === 0 ? (
        <Box>{[1, 2, 3, 4].map((i) => <Skeleton key={i} height={40} sx={{ mb: 0.5 }} />)}</Box>
      ) : (
        <Box component="fieldset" disabled={readOnly || detailError || submitting || stageSaving} sx={{ border: 0, p: 0, m: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <DataTable
            columns={docColumns}
            data={docs}
            keyField="_id"
            dense
            sortable
            initialPageSize={25}
            pageSizeOptions={[10, 25, 50]}
            emptyTitle="No documents yet"
            emptyText="Add documents or initialize the checklist to get started."
            toolbar={viewOnly ? undefined : (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', pb: 1, borderBottom: 1, borderColor: 'divider' }}>
                <PrimaryButton size="small" startIcon={<AddIcon />} onClick={() => { createKey.current = crypto.randomUUID(); setAddOpen(true); }}>
                  Add Document
                </PrimaryButton>
                {docs.length === 0 && (
                  <PrimaryButton size="small" loading={submitting} onClick={handleInitializeChecklist}>
                    Initialize Checklist
                  </PrimaryButton>
                )}
              </Box>
            )}
          />
        </Box>
      )}

      {!viewOnly && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <TextField select size="small" label="Document collection status" value={stageStatus} onChange={event => setStageStatus(event.target.value)} disabled={stageSaving || readOnly} sx={{ minWidth: 180 }}>
          {['pending', 'gathering', 'submitted', 'verified'].map(status => <MenuItem key={status} value={status}>{status}</MenuItem>)}
        </TextField>
        <SecondaryButton disabled={busy} onClick={() => saveStage()}>Save</SecondaryButton>
        <SecondaryButton disabled={busy} onClick={() => saveStage(false, 'verified')}>Complete document collection</SecondaryButton>
        <PrimaryButton disabled={busy || !onContinue} onClick={() => saveStage(true)}>Save &amp; Continue to Payments</PrimaryButton>
      </Box>}
      {viewOnly && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Document collection status: <b>{lead.documentStatus || 'pending'}</b></Typography>}
      {lead.processingStages?.documents?.completionReason && <Typography role="status" color="warning.main">{lead.processingStages.documents.completionReason}</Typography>}
      {stageSuccess && <Typography role="status" color="success.main">{stageSuccess}</Typography>}

      {!viewOnly && <>
      <AddDocumentDialog open={addOpen} onClose={() => setAddOpen(false)} onSubmit={handleAddDocument} loading={submitting} />
      <EditDocumentDialog open={editOpen} doc={editDoc} onClose={() => { setEditOpen(false); setEditDoc(null); }} onSubmit={handleEditDocument} loading={submitting} />
      <Dialog open={!!confirmDelete} onClose={() => setConfirmDelete(null)}>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 700 }}>Delete Document</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 13 }}>Are you sure you want to delete this document? This action cannot be undone.</Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <SecondaryButton onClick={() => setConfirmDelete(null)}>Cancel</SecondaryButton>
          <PrimaryButton color="error" onClick={handleDeleteDocument}>Delete</PrimaryButton>
        </DialogActions>
      </Dialog>
      </>}
    </Box>
  );
}
