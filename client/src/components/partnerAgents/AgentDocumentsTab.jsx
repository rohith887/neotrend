import { useRef, useState } from 'react';
import { Alert, Box, Button, DialogActions, MenuItem, TextField, Typography } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { AppDialog, PrimaryButton, SecondaryButton, StatusChip } from '../../ui/mui';
import {
  addPartnerAgentDocument, fetchPartnerAgentDocumentFile, removePartnerAgentDocument, updatePartnerAgentDocument,
} from '../../api/partnerAgents.js';
import { EmptyNote, Section, errorText, fmtBytes, fmtDate, toInputDate } from './agentUi.jsx';

// KYC, application-related records, and anything else. None is mandatory. (IDP and PTE are consultancies, not documents.)
const CATEGORIES = { kyc: 'KYC', application: 'Application records', other: 'Other' };
const STATUSES = { pending: 'Pending', received: 'Received', verified: 'Verified', rejected: 'Rejected' };
const TONE = { pending: 'neutral', received: 'info', verified: 'success', rejected: 'danger' };
const MAX_BYTES = 8 * 1024 * 1024;
const blank = (category = 'kyc') => ({ category, title: '', referenceNo: '', status: 'pending', issuedDate: '', expiryDate: '', documentUrl: '', notes: '' });
const fromDoc = (d) => ({ ...blank(), ...d, issuedDate: toInputDate(d.issuedDate), expiryDate: toInputDate(d.expiryDate) });

function DocumentDialog({ initial, saving, onClose, onSave }) {
  const [d, setD] = useState(initial);
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const input = useRef(null);
  const set = (key) => (event) => setD((s) => ({ ...s, [key]: event.target.value }));
  const pick = (event) => {
    const picked = event.target.files?.[0]; event.target.value = '';
    if (!picked) return;
    if (!/\.(pdf|jpe?g|png|webp)$/i.test(picked.name)) { setFile(null); setFileError('Only PDF, JPEG, PNG or WebP files can be uploaded.'); return; }
    if (picked.size > MAX_BYTES) { setFile(null); setFileError(`That file is ${fmtBytes(picked.size)}. The limit is ${fmtBytes(MAX_BYTES)}.`); return; }
    setFileError(''); setFile(picked);
  };
  return (
    <AppDialog open onClose={onClose} size="md" title={initial._id ? 'Edit document' : 'Add document'}
      footer={<DialogActions><SecondaryButton size="small" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton size="small" loading={saving} disabled={!d.title.trim()} onClick={() => onSave(d, file)}>Save</PrimaryButton></DialogActions>}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.75, pt: 1.25 }}>
        <TextField select size="small" label="Document type" value={d.category} onChange={set('category')}>{Object.entries(CATEGORIES).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
        <TextField select size="small" label="Status" value={d.status} onChange={set('status')}>{Object.entries(STATUSES).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
        <TextField size="small" label="Title" value={d.title} onChange={set('title')} required sx={{ gridColumn: { md: '1 / -1' } }} />
        <TextField size="small" label="Reference number" value={d.referenceNo} onChange={set('referenceNo')} />
        <TextField size="small" label="External link (optional)" value={d.documentUrl} onChange={set('documentUrl')} placeholder="https://…" />
        <TextField size="small" type="date" label="Issued on" value={d.issuedDate} onChange={set('issuedDate')} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField size="small" type="date" label="Expires on" value={d.expiryDate} onChange={set('expiryDate')} slotProps={{ inputLabel: { shrink: true } }} />
        <Box sx={{ gridColumn: { md: '1 / -1' }, p: 1.25, border: 1, borderStyle: 'dashed', borderColor: fileError ? 'error.main' : 'divider', borderRadius: 1.5 }}>
          <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" hidden onChange={pick} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
            <SecondaryButton size="small" onClick={() => input.current?.click()}>{initial.hasFile || file ? 'Replace file' : 'Upload file'}</SecondaryButton>
            <Typography sx={{ fontSize: 12.5, color: 'text.secondary', flex: 1, minWidth: 160 }}>
              {file ? `${file.name} (${fmtBytes(file.size)}) will be saved` : initial.hasFile ? `Current file: ${initial.file.filename} (${fmtBytes(initial.file.size)})` : 'PDF, JPEG, PNG or WebP, up to 8 MB. Stored privately; only supervisors can open it.'}
            </Typography>
          </Box>
          {fileError && <Typography sx={{ mt: 0.75, fontSize: 12, color: 'error.main' }}>{fileError}</Typography>}
        </Box>
        <TextField size="small" multiline minRows={2} label="Notes" value={d.notes} onChange={set('notes')} sx={{ gridColumn: { md: '1 / -1' } }} />
      </Box>
    </AppDialog>
  );
}

export default function AgentDocumentsTab({ agent, onSaved }) {
  const { push } = useToast();
  const [dialog, setDialog] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const docs = agent.documents || [];

  const save = async (d, file) => {
    setSaving(true);
    const payload = { ...d, issuedDate: d.issuedDate || '', expiryDate: d.expiryDate || '' };
    try {
      onSaved(d._id ? await updatePartnerAgentDocument(agent._id, d._id, payload, file) : await addPartnerAgentDocument(agent._id, payload, file));
      push(d._id ? 'Document updated' : 'Document added', 'success'); setDialog(null);
    } catch (err) { push(errorText(err, 'Could not save document'), 'danger'); }
    finally { setSaving(false); }
  };
  const remove = async (d) => {
    if (!window.confirm(`Remove "${d.title}"${d.hasFile ? ' and delete its uploaded file' : ''}?`)) return;
    try { onSaved(await removePartnerAgentDocument(agent._id, d._id)); push('Document removed', 'success'); }
    catch (err) { push(errorText(err, 'Could not remove document'), 'danger'); }
  };
  // The file is fetched with the supervisor's session and handed to the browser as a blob. There is no public URL.
  const open = async (d, inline) => {
    setBusy(d._id);
    try {
      const blob = await fetchPartnerAgentDocumentFile(agent._id, d._id, { inline });
      const url = URL.createObjectURL(blob);
      if (inline) { window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000); }
      else { const a = document.createElement('a'); a.href = url; a.download = d.file.filename; a.click(); URL.revokeObjectURL(url); }
    } catch (err) { push(errorText(err, 'Could not open the file'), 'danger'); }
    finally { setBusy(''); }
  };

  return (
    <Section title="Documents" hint="KYC, application-related and other records. Nothing is mandatory; keep what the agent actually provides."
      actions={<PrimaryButton size="small" onClick={() => setDialog(blank())}>Add document</PrimaryButton>}>
      <Alert severity="info" sx={{ mb: 1.5 }}>Uploaded files are stored privately and are only available to supervisors through this screen. Each view or download is recorded in the system log.</Alert>
      {docs.length === 0 ? <EmptyNote>No documents yet.</EmptyNote> : (
        <Box sx={{ display: 'grid', gap: 1.75 }}>
          {Object.entries(CATEGORIES).map(([category, label]) => {
            const items = docs.filter((d) => d.category === category);
            if (!items.length) return null;
            return (
              <Box key={category}>
                <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.disabled', mb: 0.75 }}>{label} · {items.length}</Typography>
                <Box sx={{ display: 'grid', gap: 0.75 }}>
                  {items.map((d) => (
                    <Box key={d._id} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1.3fr auto' }, gap: 1, alignItems: 'center', p: 1.1, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{d.title}</Typography>
                        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                          {d.referenceNo || 'No reference'}{d.hasFile ? ` · ${d.file.filename} (${fmtBytes(d.file.size)})` : ''}{d.notes ? ` · ${d.notes}` : ''}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <StatusChip status={STATUSES[d.status]} tone={TONE[d.status]} />
                        {d.isExpired && <StatusChip status="Expired" tone="warning" dot={false} />}
                        {!d.hasFile && !d.documentUrl && <StatusChip status="No file" tone="neutral" dot={false} />}
                        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{d.expiryDate ? `expires ${fmtDate(d.expiryDate)}` : d.issuedDate ? `issued ${fmtDate(d.issuedDate)}` : ''}</Typography>
                      </Box>
                      <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        {d.hasFile && <Button size="small" disabled={busy === d._id} onClick={() => open(d, true)}>View</Button>}
                        {d.hasFile && <Button size="small" disabled={busy === d._id} onClick={() => open(d, false)}>Download</Button>}
                        {d.documentUrl && <Button size="small" component="a" href={d.documentUrl} target="_blank" rel="noopener noreferrer">Link</Button>}
                        <Button size="small" onClick={() => setDialog(fromDoc(d))}>Edit</Button>
                        <Button size="small" color="error" onClick={() => remove(d)}>Remove</Button>
                      </Box>
                    </Box>
                  ))}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
      {dialog && <DocumentDialog initial={dialog} saving={saving} onClose={() => setDialog(null)} onSave={save} />}
    </Section>
  );
}
