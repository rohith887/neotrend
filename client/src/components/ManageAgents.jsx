import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, DialogActions, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import HistoryIcon from '@mui/icons-material/History';
import PageHeader from '../ui/PageHeader.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { AppDialog, FilterSelect, PrimaryButton, SearchField, SecondaryButton } from '../ui/mui';
import { createPartnerAgent, fetchPartnerAgents, fetchPartnerConsultancies } from '../api/partnerAgents.js';
import AgentProfile from './partnerAgents/AgentProfile.jsx';
import ImportAgentsDialog from './partnerAgents/ImportAgentsDialog.jsx';
import { AgentStatusChip, dash, errorText, fmtDate } from './partnerAgents/agentUi.jsx';

/* ═══════════════════════════════════════════════════════════════════
   Manage Agents: external recruitment / partner agents (supervisor only).
   Not the internal call-centre AGENT role, which is managed under Users.
   ═══════════════════════════════════════════════════════════════════ */

const STATUS_OPTIONS = [{ label: 'All statuses', value: '' }, { label: 'Active', value: 'active' }, { label: 'Inactive', value: 'inactive' }];


function AddAgentDialog({ onClose, onCreated }) {
  const { push } = useToast();
  const [form, setForm] = useState({ name: '', email: '', phone: '', companyName: '' });
  const [saving, setSaving] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const valid = form.name.trim() && /^\S+@\S+\.\S+$/.test(form.email.trim());
  const save = async () => {
    setSaving(true);
    try { const agent = await createPartnerAgent(form); push(`${agent.name} added as ${agent.agentCode}`, 'success'); onCreated(agent); }
    catch (err) { push(errorText(err, 'Could not add agent'), 'danger'); setSaving(false); }
  };
  return (
    <AppDialog open onClose={saving ? undefined : onClose} size="sm" title="Add new agent" subtitle="You can add commission, universities and agreements after creating the profile."
      footer={<DialogActions><SecondaryButton size="small" onClick={onClose} disabled={saving}>Cancel</SecondaryButton><PrimaryButton size="small" loading={saving} disabled={!valid} onClick={save}>Create agent</PrimaryButton></DialogActions>}>
      <Box sx={{ display: 'grid', gap: 1.75, pt: 1.25 }}>
        <TextField size="small" label="Full name" value={form.name} onChange={set('name')} required autoFocus />
        <TextField size="small" label="Email" type="email" value={form.email} onChange={set('email')} required error={!!form.email && !/^\S+@\S+\.\S+$/.test(form.email.trim())} />
        <TextField size="small" label="Phone" value={form.phone} onChange={set('phone')} />
        <TextField size="small" label="Company / agency" value={form.companyName} onChange={set('companyName')} />
      </Box>
    </AppDialog>
  );
}

export default function ManageAgents() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [consultancy, setConsultancy] = useState('');
  const [consultancies, setConsultancies] = useState([]);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [data, setData] = useState({ agents: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null); // { id, tab }
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(null); // null | 'new' | 'history'
  const requestRef = useRef(0);

  useEffect(() => { const t = setTimeout(() => { setDebounced(search.trim()); setPage(0); }, 300); return () => clearTimeout(t); }, [search]);

  const load = useCallback(async () => {
    const mine = ++requestRef.current;
    setLoading(true);
    try {
      const result = await fetchPartnerAgents({ search: debounced || undefined, status: status || undefined, consultancy: consultancy || undefined, page: page + 1, limit: rowsPerPage });
      if (mine === requestRef.current) { setData(result); setError(''); }
    } catch (err) { if (mine === requestRef.current) setError(errorText(err, 'Could not load agents')); }
    finally { if (mine === requestRef.current) setLoading(false); }
  }, [debounced, status, consultancy, page, rowsPerPage]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetchPartnerConsultancies().then(setConsultancies).catch(() => setConsultancies([])); }, []);

  if (selected) {
    return <AgentProfile agentId={selected.id} initialTab={selected.tab} onBack={() => setSelected(null)} onChanged={load} />;
  }

  const filtered = !!(debounced || status || consultancy);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ flexShrink: 0 }}>
        <PageHeader title="Manage Agents" subtitle="External recruitment and partner agents: profile, consultancies, universities, commission terms, documents and agreements"
          actions={<Box sx={{ display: 'flex', gap: 1 }}><SecondaryButton size="small" startIcon={<HistoryIcon />} onClick={() => setImporting('history')}>Import history</SecondaryButton><SecondaryButton size="small" startIcon={<UploadFileIcon />} onClick={() => setImporting('new')}>Import data</SecondaryButton><PrimaryButton size="small" startIcon={<AddIcon />} onClick={() => setAdding(true)}>Add new agent</PrimaryButton></Box>} />
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', mb: 1.5, alignItems: 'center' }}>
          <Box sx={{ flex: '1 1 260px', maxWidth: 420 }}><SearchField value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, agent ID, email or phone" /></Box>
          <FilterSelect label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} options={STATUS_OPTIONS} sx={{ minWidth: 150 }} />
                    <FilterSelect label="Consultancy" value={consultancy} onChange={(e) => { setConsultancy(e.target.value); setPage(0); }} options={[{ label: 'All consultancies', value: '' }, ...consultancies.map((c) => ({ label: c.name, value: c._id }))]} sx={{ minWidth: 170 }} />
          {filtered && <Button size="small" onClick={() => { setSearch(''); setStatus(''); setConsultancy(''); setPage(0); }}>Clear filters</Button>}
        </Box>
        {error && <Alert severity="error" sx={{ mb: 1.5 }} action={<Button color="inherit" size="small" onClick={load}>Retry</Button>}>{error}</Alert>}
      </Box>

      <TableContainer sx={{ flex: 1, minHeight: 0, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper' }}>
        <Table size="small" stickyHeader aria-label="Partner agents">
          <TableHead>
            <TableRow>
              {['Agent', 'Contact', 'Universities', 'Consultancies', 'Commission (ref.)', 'Onboarded', 'Status', 'Actions'].map((h) => <TableCell key={h} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading && data.agents.length === 0 && [1, 2, 3, 4, 5].map((i) => <TableRow key={i}><TableCell colSpan={8}><Skeleton height={28} /></TableCell></TableRow>)}
            {!loading && data.agents.length === 0 && (
              <TableRow><TableCell colSpan={8} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
                {filtered ? 'No agents match these filters.' : 'No agents yet. Use "Add new agent" to onboard the first one.'}
              </TableCell></TableRow>
            )}
            {data.agents.map((agent) => (
              <TableRow key={agent._id} hover sx={{ cursor: 'pointer' }} onClick={() => setSelected({ id: agent._id, tab: 'overview' })}>
                <TableCell><Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{agent.name}</Typography><Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{agent.agentCode}{agent.companyName ? ` · ${agent.companyName}` : ''}</Typography></TableCell>
                <TableCell sx={{ maxWidth: 230 }}><Typography noWrap sx={{ fontSize: 12.5 }}>{agent.email}</Typography><Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{dash(agent.phone)}</Typography></TableCell>
                <TableCell sx={{ maxWidth: 220 }}>
                  {agent.universities.length === 0 ? <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>None</Typography> : (
                    <Tooltip title={agent.universities.map((u) => u.institutionName).join(', ')}>
                      <Typography noWrap sx={{ fontSize: 12.5 }}>{agent.universities[0].institutionName}{agent.universities.length > 1 ? ` +${agent.universities.length - 1}` : ''}</Typography>
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell sx={{ fontSize: 12.5 }}>{agent.consultancies.length ? agent.consultancies.map((c) => c.code).join(', ') : <Typography component="span" sx={{ fontSize: 12, color: 'text.disabled' }}>None</Typography>}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{agent.commissionSummary.label}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{fmtDate(agent.onboardedAt)}</TableCell>
                <TableCell><AgentStatusChip status={agent.status} /></TableCell>
                
                <TableCell sx={{ whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                  <Button size="small" onClick={() => setSelected({ id: agent._id, tab: 'overview' })}>View</Button>
                  <Button size="small" onClick={() => setSelected({ id: agent._id, tab: 'personal' })}>Edit</Button>
                  <Button size="small" onClick={() => setSelected({ id: agent._id, tab: 'documents' })}>Docs</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination component="div" sx={{ flexShrink: 0 }} count={data.total} page={page} onPageChange={(_, p) => setPage(p)}
        rowsPerPage={rowsPerPage} onRowsPerPageChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(0); }} rowsPerPageOptions={[10, 25, 50]} />

      {importing && <ImportAgentsDialog initialView={importing} onClose={() => setImporting(null)} onImported={load} />}
      {adding && <AddAgentDialog onClose={() => setAdding(false)} onCreated={(agent) => { setAdding(false); setSelected({ id: agent._id, tab: 'overview' }); load(); }} />}
    </Box>
  );
}
