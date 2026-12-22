import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, DialogActions, FormControlLabel, LinearProgress, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useToast } from '../../context/ToastContext.jsx';
import { AppDialog, PrimaryButton, SecondaryButton } from '../../ui/mui';
import {
  downloadPartnerAgentTemplate, fetchPartnerAgentImport, fetchPartnerAgentImportHistory, fetchPartnerAgentImportRows,
  previewPartnerAgentImport, startPartnerAgentImport,
} from '../../api/partnerAgents.js';
import { errorText, fmtBytes, fmtDateTime } from './agentUi.jsx';

/* Bulk import as a background job: choose a file, see every row checked (nothing is saved), confirm, watch
   progress. The run continues on the server if this window is closed, and the History view shows every run. */

const ACTION = {
  create: { label: 'New agent', color: 'success' }, update: { label: 'Add associations', color: 'info' },
  skip: { label: 'No change', color: 'default' }, error: { label: 'Error', color: 'error' },
};
const STATE = { done: { label: 'Done', color: 'success' }, failed: { label: 'Failed', color: 'error' }, skipped: { label: 'Skipped', color: 'default' }, pending: { label: 'Pending', color: 'default' } };
const JOB = { previewed: { label: 'Not started', color: 'default' }, running: { label: 'Running', color: 'info' }, interrupted: { label: 'Interrupted', color: 'warning' }, completed: { label: 'Completed', color: 'success' }, failed: { label: 'Failed', color: 'error' } };
const PREVIEW_FILTERS = [['issues', 'Errors and warnings'], ['errors', 'Errors only'], ['warnings', 'Warnings only'], ['create', 'New agents'], ['update', 'Existing agents'], ['all', 'All rows']];
const RUN_FILTERS = [['failed', 'Failed rows'], ['skipped', 'Skipped rows'], ['all', 'All rows']];

function RowsTable({ importId, filters, initialFilter, running }) {
  const [filter, setFilter] = useState(initialFilter);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setPage(1); }, [filter, importId]);
  useEffect(() => {
    let live = true;
    fetchPartnerAgentImportRows(importId, { filter, page, limit: 50 }).then((d) => { if (live) { setData(d); setError(''); } }).catch((err) => { if (live) setError(errorText(err, 'Could not load rows')); });
    return () => { live = false; };
  }, [importId, filter, page, running]);
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <TextField select size="small" label="Show" value={filter} onChange={(e) => setFilter(e.target.value)} sx={{ minWidth: 190 }}>
          {filters.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
        </TextField>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>{data ? `${data.total.toLocaleString('en-IN')} row${data.total === 1 ? '' : 's'}` : ''}</Typography>
        <Box sx={{ flex: 1 }} />
        <SecondaryButton size="small" disabled={!data || page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</SecondaryButton>
        <Typography sx={{ fontSize: 12.5 }}>{data ? `Page ${data.page} of ${data.pages}` : ''}</Typography>
        <SecondaryButton size="small" disabled={!data || page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next</SecondaryButton>
      </Box>
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      <TableContainer sx={{ maxHeight: 340, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
        <Table size="small" stickyHeader aria-label="Import rows">
          <TableHead><TableRow>{['Row', 'Agent', 'Result', 'Associations', 'Issues / outcome'].map((h) => <TableCell key={h} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {data && data.rows.length === 0 && <TableRow><TableCell colSpan={5} sx={{ py: 3, textAlign: 'center', color: 'text.secondary' }}>No rows to show for this filter.</TableCell></TableRow>}
            {(data?.rows || []).map((r) => (
              <TableRow key={r.rowNumber} sx={r.action === 'error' || r.state === 'failed' ? { bgcolor: 'rgba(220,38,38,0.05)' } : undefined}>
                <TableCell>{r.rowNumber}</TableCell>
                <TableCell sx={{ maxWidth: 190 }}><Typography noWrap sx={{ fontSize: 12.5, fontWeight: 600 }}>{r.name || '—'}</Typography><Typography noWrap sx={{ fontSize: 11.5, color: 'text.secondary' }}>{r.email || '—'}</Typography></TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <Chip size="small" color={ACTION[r.action].color} label={ACTION[r.action].label} />
                  {r.state !== 'pending' && <Chip size="small" sx={{ ml: 0.5 }} variant="outlined" color={STATE[r.state].color} label={STATE[r.state].label} />}
                </TableCell>
                <TableCell sx={{ fontSize: 12 }}>
                  {r.universities.length ? r.universities.map((u) => u.name + (u.isDirect ? ' (direct)' : '')).join(', ') : ''}
                  {r.consultancies.length ? <Box sx={{ color: 'text.secondary' }}>{r.consultancies.join(', ')}</Box> : null}
                  {!r.universities.length && !r.consultancies.length ? '—' : null}
                </TableCell>
                <TableCell sx={{ fontSize: 12, minWidth: 220 }}>
                  {r.errors.map((e, i) => <Box key={`e${i}`} sx={{ color: 'error.main' }}>{e}</Box>)}
                  {r.warnings.map((w, i) => <Box key={`w${i}`} sx={{ color: 'text.secondary' }}>{w}</Box>)}
                  {r.result && <Box sx={{ color: r.state === 'failed' ? 'error.main' : 'text.secondary' }}>{r.result.agentCode ? `${r.result.agentCode}: ` : ''}{r.result.message}</Box>}
                  {!r.errors.length && !r.warnings.length && !r.result && '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

const Counts = ({ job }) => {
  const p = job.progress || {};
  return (
    <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
      <Chip size="small" color="success" label={`${p.created || 0} created`} />
      <Chip size="small" color="info" label={`${p.updated || 0} updated`} />
      <Chip size="small" label={`${p.skipped || 0} skipped`} />
      <Chip size="small" color={p.failed ? 'error' : 'default'} label={`${p.failed || 0} failed`} />
      {job.totals?.errors > 0 && <Chip size="small" variant="outlined" color="error" label={`${job.totals.errors} invalid rows`} />}
    </Box>
  );
};

export default function ImportAgentsDialog({ initialView = 'new', onClose, onImported }) {
  const { push } = useToast();
  const inputRef = useRef(null);
  const [view, setView] = useState(initialView === 'history' ? 'history' : 'new');
  const [file, setFile] = useState(null);
  const [job, setJob] = useState(null);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState(null);
  const [detail, setDetail] = useState(null);

  const limits = job?.limits || { maxRows: 5000, maxFileMb: 10 };
  const running = job?.status === 'running';

  const choose = async (event) => {
    const picked = event.target.files?.[0]; event.target.value = '';
    if (!picked) return;
    setError(''); setJob(null); setSkipInvalid(false);
    if (!/\.(xlsx|csv)$/i.test(picked.name)) { setError('Upload a .xlsx or .csv file.'); return; }
    if (picked.size > 10 * 1024 * 1024) { setError(`That file is ${fmtBytes(picked.size)}. The limit is 10 MB: split it into smaller files.`); return; }
    setFile(picked); setBusy('preview');
    try { const result = await previewPartnerAgentImport(picked); setJob(result.import); }
    catch (err) { setError(errorText(err, 'Could not read the file')); setFile(null); }
    finally { setBusy(''); }
  };
  const template = async () => {
    try { const url = URL.createObjectURL(await downloadPartnerAgentTemplate()); const a = document.createElement('a'); a.href = url; a.download = 'partner-agents-import-template.xlsx'; a.click(); URL.revokeObjectURL(url); }
    catch { push('Could not download the template', 'danger'); }
  };
  const start = async (target = job, invalidOk = skipInvalid) => {
    setBusy('start'); setError('');
    try { const next = await startPartnerAgentImport(target._id, { skipInvalid: invalidOk }); setJob(next); setView('new'); setDetail(null); }
    catch (err) { setError(errorText(err, 'Could not start the import')); }
    finally { setBusy(''); }
  };

  // Progress: poll the job while it runs. The server keeps going if this window is closed.
  useEffect(() => {
    if (!running) return undefined;
    let live = true;
    const timer = setInterval(async () => {
      try {
        const next = await fetchPartnerAgentImport(job._id);
        if (!live) return;
        setJob(next);
        if (next.status === 'completed') { onImported?.(); push(`Import finished: ${next.progress.created} created, ${next.progress.updated} updated, ${next.progress.failed} failed`, next.progress.failed ? 'warning' : 'success'); }
      } catch { /* keep polling; a transient error must not stop the display */ }
    }, 1500);
    return () => { live = false; clearInterval(timer); };
  }, [running, job?._id, onImported, push]);

  const loadHistory = useCallback(async () => {
    setError('');
    try { setHistory(await fetchPartnerAgentImportHistory({ limit: 30 })); } catch (err) { setError(errorText(err, 'Could not load import history')); }
  }, []);
  useEffect(() => { if (view === 'history') loadHistory(); }, [view, loadHistory]);

  const s = job?.totals; const p = job?.progress;
  const writable = s ? s.create + s.update : 0;
  const finished = job && ['completed'].includes(job.status);
  const canConfirm = job?.status === 'previewed' && writable > 0 && (s.errors === 0 || skipInvalid);
  const percent = s && s.rows ? Math.min(100, Math.round(((p.processed || 0) / s.rows) * 100)) : 0;

  const renderNew = () => (
    <Box>
      {!job && busy !== 'preview' && (
        <Box sx={{ textAlign: 'center', py: 4, border: 2, borderStyle: 'dashed', borderColor: 'divider', borderRadius: 2 }}>
          <Typography sx={{ fontSize: 13, color: 'text.secondary', mb: 0.5 }}>Up to {limits.maxRows.toLocaleString('en-IN')} agents and {limits.maxFileMb} MB per file (.xlsx or .csv).</Typography>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1.25 }}>Only Name and Email are required. An email that already exists is never duplicated or overwritten: only new university and consultancy associations are added.</Typography>
          <SecondaryButton size="small" startIcon={<UploadFileIcon />} onClick={() => inputRef.current?.click()}>Choose file</SecondaryButton>
        </Box>
      )}
      {busy === 'preview' && <Box sx={{ py: 3 }}><Typography sx={{ textAlign: 'center', fontSize: 13, color: 'text.secondary', mb: 1 }}>Checking {file?.name}…</Typography><LinearProgress /></Box>}

      {job && (
        <Box>
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center', mb: 1.25 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600, mr: 0.5 }}>{job.fileName}</Typography>
            <Chip size="small" label={`${job.fileSize ? fmtBytes(job.fileSize) : ''}`} />
            <Chip size="small" label={`${s.rows.toLocaleString('en-IN')} rows`} />
            <Chip size="small" color="success" label={`${s.create} new`} />
            <Chip size="small" color="info" label={`${s.update} to update`} />
            <Chip size="small" label={`${s.skip} no change`} />
            <Chip size="small" color={s.errors ? 'error' : 'default'} label={`${s.errors} with errors`} />
            <Chip size="small" color={s.warnings ? 'warning' : 'default'} label={`${s.warnings} with warnings`} />
            <Chip size="small" color={JOB[job.status].color} label={JOB[job.status].label} />
            {job.status === 'previewed' && <><Box sx={{ flex: 1 }} /><SecondaryButton size="small" onClick={() => inputRef.current?.click()} disabled={!!busy}>Choose another file</SecondaryButton></>}
          </Box>
          {job.previousImport && job.status === 'previewed' && <Alert severity="info" sx={{ mb: 1.25 }}>This exact file was already imported{job.previouslyImportedAt ? ` on ${fmtDateTime(job.previouslyImportedAt)}` : ''}. Agents that exist are not duplicated, so importing again only adds what is missing.</Alert>}

          {job.status === 'previewed' && s.errors > 0 && (
            <Alert severity="warning" sx={{ mb: 1.25 }}>
              Rows with errors are never imported. Fix them in the file and upload it again, or import the valid rows only.
              <FormControlLabel sx={{ display: 'block', ml: 0 }} control={<Checkbox size="small" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />} label="Import the valid rows only" />
            </Alert>
          )}
          {job.status === 'previewed' && s.errors === 0 && writable === 0 && <Alert severity="info" sx={{ mb: 1.25 }}>Nothing new to import: every agent in this file already exists with these associations.</Alert>}

          {(running || finished || job.status === 'interrupted' || job.status === 'failed') && (
            <Box sx={{ mb: 1.5 }}>
              {running && <><Typography sx={{ fontSize: 13, mb: 0.75 }}>Importing: {p.processed.toLocaleString('en-IN')} of {s.rows.toLocaleString('en-IN')} rows ({percent}%). You can close this window; the import keeps running.</Typography><LinearProgress variant="determinate" value={percent} sx={{ mb: 1 }} /></>}
              {finished && <Alert severity={p.failed ? 'warning' : 'success'} sx={{ mb: 1 }}>Import completed: {p.created} created, {p.updated} updated, {p.mappingsAdded} university and {p.consultanciesAdded} consultancy association(s) added, {p.skipped} skipped{p.failed ? `, ${p.failed} failed` : ''}.</Alert>}
              {(job.status === 'interrupted' || job.status === 'failed') && (
                <Alert severity="warning" sx={{ mb: 1 }} action={<Button color="inherit" size="small" disabled={!!busy} onClick={() => start(job, job.skipInvalid)}>Resume</Button>}>
                  {job.status === 'interrupted' ? 'This import stopped before it finished.' : `This import failed${job.error ? `: ${job.error}` : '.'}`} Resuming continues with the remaining rows and never creates an agent twice.
                </Alert>
              )}
              <Counts job={job} />
            </Box>
          )}
          <RowsTable importId={job._id} running={running} filters={job.status === 'previewed' ? PREVIEW_FILTERS : RUN_FILTERS} initialFilter={job.status === 'previewed' ? 'issues' : 'failed'} key={`${job._id}-${job.status === 'previewed'}`} />
        </Box>
      )}
    </Box>
  );

  const renderHistory = () => (
    <Box>
      {!history && !error && <Typography sx={{ py: 3, textAlign: 'center', fontSize: 13, color: 'text.secondary' }}>Loading…</Typography>}
      {history && history.imports.length === 0 && <Typography sx={{ py: 3, textAlign: 'center', fontSize: 13, color: 'text.secondary' }}>No imports yet.</Typography>}
      {history && history.imports.length > 0 && (
        <TableContainer sx={{ maxHeight: 420, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
          <Table size="small" stickyHeader aria-label="Import history">
            <TableHead><TableRow>{['File', 'Started by', 'When', 'Status', 'Results', ''].map((h) => <TableCell key={h} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</TableCell>)}</TableRow></TableHead>
            <TableBody>
              {history.imports.map((h) => (
                <TableRow key={h._id} hover sx={{ cursor: 'pointer' }} onClick={() => { setDetail(h); setView('detail'); }}>
                  <TableCell sx={{ maxWidth: 220 }}><Typography noWrap sx={{ fontSize: 12.5, fontWeight: 600 }}>{h.fileName}</Typography><Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{h.totals.rows.toLocaleString('en-IN')} rows · {fmtBytes(h.fileSize)}</Typography></TableCell>
                  <TableCell sx={{ fontSize: 12.5 }}>{h.createdBy?.name || '—'}</TableCell>
                  <TableCell sx={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{fmtDateTime(h.createdAt)}</TableCell>
                  <TableCell><Chip size="small" color={JOB[h.status].color} label={JOB[h.status].label} /></TableCell>
                  <TableCell><Counts job={h} /></TableCell>
                  <TableCell><Button size="small">Details</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );

  const renderDetail = () => (detail && (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.25 }}>
        <Button size="small" onClick={() => { setView('history'); loadHistory(); }}>Back to history</Button>
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{detail.fileName}</Typography>
        <Chip size="small" color={JOB[detail.status].color} label={JOB[detail.status].label} />
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{fmtDateTime(detail.createdAt)} · {detail.createdBy?.name || '—'}</Typography>
        <Box sx={{ flex: 1 }} />
        {['interrupted', 'failed'].includes(detail.status) && <PrimaryButton size="small" loading={busy === 'start'} onClick={() => { setJob(detail); start(detail, detail.skipInvalid); }}>Resume</PrimaryButton>}
      </Box>
      <Box sx={{ mb: 1.25 }}><Counts job={detail} /></Box>
      <RowsTable importId={detail._id} filters={RUN_FILTERS} initialFilter="failed" running={false} />
    </Box>
  ));

  const title = view === 'history' ? 'Import history' : view === 'detail' ? 'Import details' : 'Import agents';
  return (
    <AppDialog open onClose={busy ? undefined : onClose} size="lg" title={title}
      subtitle={view === 'new' ? 'Upload a .xlsx or .csv file. Every row is checked first; nothing is saved until you confirm.' : undefined}
      footer={<DialogActions>
        <SecondaryButton size="small" startIcon={<DownloadIcon sx={{ fontSize: 15 }} />} onClick={template} disabled={!!busy}>Download template</SecondaryButton>
        <SecondaryButton size="small" onClick={() => { setView(view === 'new' ? 'history' : 'new'); setDetail(null); }} disabled={!!busy}>{view === 'new' ? 'Import history' : 'New import'}</SecondaryButton>
        <Box sx={{ flex: 1 }} />
        <SecondaryButton size="small" onClick={onClose} disabled={!!busy}>Close</SecondaryButton>
        {view === 'new' && job?.status === 'previewed' && <PrimaryButton size="small" loading={busy === 'start'} disabled={!canConfirm || !!busy} onClick={() => start()}>{`Import ${writable.toLocaleString('en-IN')} row${writable === 1 ? '' : 's'}`}</PrimaryButton>}
      </DialogActions>}>
      <input ref={inputRef} type="file" accept=".xlsx,.csv" hidden onChange={choose} />
      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
      {view === 'new' && renderNew()}
      {view === 'history' && renderHistory()}
      {view === 'detail' && renderDetail()}
    </AppDialog>
  );
}
