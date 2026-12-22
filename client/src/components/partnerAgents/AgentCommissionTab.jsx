import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, DialogActions, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { AppDialog, PrimaryButton, SecondaryButton } from '../../ui/mui';
import { savePartnerAgentCommission } from '../../api/partnerAgents.js';
import { EmptyNote, Section, errorText, fmtDate, toInputDate } from './agentUi.jsx';

const TYPE_LABEL = { percentage: 'Percentage', flat: 'Flat amount', slab: 'Slabs' };
const BASIS_LABEL = { 'students-enrolled': 'Students enrolled', 'tuition-amount': 'Tuition amount' };
const blankRule = () => ({ university: '', label: '', type: 'percentage', rate: '', flatAmount: '', currency: 'INR', slabBasis: 'students-enrolled', slabs: [{ from: 1, to: '', rate: '' }], conditions: '', paymentTerms: '', effectiveFrom: toInputDate(new Date()), effectiveTo: '', isActive: true });
const universityId = (value) => (value && typeof value === 'object' ? value._id : value) || '';
const toForm = (rule) => ({ ...blankRule(), ...rule, university: universityId(rule.university), rate: rule.rate ?? '', flatAmount: rule.flatAmount ?? '', slabBasis: rule.slabBasis || 'students-enrolled', slabs: rule.slabs?.length ? rule.slabs.map((s) => ({ from: s.from, to: s.to ?? '', rate: s.rate })) : blankRule().slabs, effectiveFrom: toInputDate(rule.effectiveFrom), effectiveTo: toInputDate(rule.effectiveTo) });
const toPayload = (rule) => ({ ...rule, university: rule.university || null, effectiveTo: rule.effectiveTo || null });

function RuleDialog({ initial, universities, onClose, onSave }) {
  const [rule, setRule] = useState(initial);
  const set = (key) => (event) => setRule((r) => ({ ...r, [key]: event.target.value }));
  const setSlab = (i, key) => (event) => setRule((r) => ({ ...r, slabs: r.slabs.map((s, j) => (j === i ? { ...s, [key]: event.target.value } : s)) }));
  const ready = rule.effectiveFrom && (rule.type === 'percentage' ? rule.rate !== '' : rule.type === 'flat' ? rule.flatAmount !== '' : rule.slabs.length && rule.slabs.every((s) => s.from !== '' && s.rate !== ''));
  return (
    <AppDialog open onClose={onClose} size="md" title={initial._id ? 'Edit commission rule' : 'Add commission rule'}
      footer={<DialogActions><SecondaryButton size="small" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton size="small" disabled={!ready} onClick={() => onSave(rule)}>Apply</PrimaryButton></DialogActions>}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.75, pt: 1.25 }}>
        <TextField select size="small" label="Applies to" value={rule.university} onChange={set('university')} helperText="Only the agent's active partner universities">
          <MenuItem value="">All partner universities</MenuItem>
          {universities.map((u) => <MenuItem key={u._id} value={u._id}>{u.institutionName}</MenuItem>)}
        </TextField>
        <TextField size="small" label="Label (optional)" value={rule.label} onChange={set('label')} />
        <TextField select size="small" label="Commission type" value={rule.type} onChange={set('type')}>
          {Object.entries(TYPE_LABEL).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
        {rule.type === 'percentage' && <TextField size="small" type="number" label="Rate (%)" value={rule.rate} onChange={set('rate')} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.1 } }} />}
        {rule.type === 'flat' && <TextField size="small" type="number" label={`Amount (${rule.currency})`} value={rule.flatAmount} onChange={set('flatAmount')} slotProps={{ htmlInput: { min: 0 } }} />}
        {rule.type === 'slab' && <TextField select size="small" label="Slabs are based on" value={rule.slabBasis} onChange={set('slabBasis')}>
          {Object.entries(BASIS_LABEL).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>}
        {rule.type === 'slab' && (
          <Box sx={{ gridColumn: '1 / -1' }}>
            <Typography sx={{ fontSize: 12, color: 'text.secondary', mb: 0.75 }}>Slabs: leave "To" empty on the last slab for no upper limit.</Typography>
            {rule.slabs.map((s, i) => (
              <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 1, mb: 1 }}>
                <TextField size="small" type="number" label="From" value={s.from} onChange={setSlab(i, 'from')} slotProps={{ htmlInput: { min: 0 } }} />
                <TextField size="small" type="number" label="To" value={s.to} onChange={setSlab(i, 'to')} slotProps={{ htmlInput: { min: 0 } }} />
                <TextField size="small" type="number" label="Rate (%)" value={s.rate} onChange={setSlab(i, 'rate')} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.1 } }} />
                <Button size="small" color="error" disabled={rule.slabs.length === 1} onClick={() => setRule((r) => ({ ...r, slabs: r.slabs.filter((_, j) => j !== i) }))}>Remove</Button>
              </Box>
            ))}
            <Button size="small" onClick={() => setRule((r) => ({ ...r, slabs: [...r.slabs, { from: '', to: '', rate: '' }] }))}>Add slab</Button>
          </Box>
        )}
        <TextField size="small" type="date" label="Effective from" value={rule.effectiveFrom} onChange={set('effectiveFrom')} slotProps={{ inputLabel: { shrink: true } }} required />
        <TextField size="small" type="date" label="Effective to (optional)" value={rule.effectiveTo} onChange={set('effectiveTo')} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField size="small" label="Payment terms for this rule" value={rule.paymentTerms} onChange={set('paymentTerms')} sx={{ gridColumn: { md: '1 / -1' } }} />
        <TextField size="small" multiline minRows={2} label="Applicable conditions" value={rule.conditions} onChange={set('conditions')} sx={{ gridColumn: { md: '1 / -1' } }} />
        <FormControlLabel control={<Switch checked={rule.isActive} onChange={(e) => setRule((r) => ({ ...r, isActive: e.target.checked }))} />} label="Rule is active" />
      </Box>
    </AppDialog>
  );
}

const ruleValue = (rule) => (rule.type === 'percentage' ? `${rule.rate}%` : rule.type === 'flat' ? `${rule.currency} ${rule.flatAmount}` : `${(rule.slabs || []).length} slabs (${BASIS_LABEL[rule.slabBasis] || ''})`);

export default function AgentCommissionTab({ agent, onSaved }) {
  const { push } = useToast();
  const savedRules = useMemo(() => (agent.commissionRules || []).map(toForm), [agent.commissionRules]);
  const [rules, setRules] = useState(savedRules);
  const [terms, setTerms] = useState({ paymentTerms: agent.commissionTerms?.paymentTerms || '', currency: agent.commissionTerms?.currency || 'INR', notes: agent.commissionTerms?.notes || '' });
  const [dialog, setDialog] = useState(null); // { index, rule }
  const [saving, setSaving] = useState(false);
  useEffect(() => { setRules(savedRules); setTerms({ paymentTerms: agent.commissionTerms?.paymentTerms || '', currency: agent.commissionTerms?.currency || 'INR', notes: agent.commissionTerms?.notes || '' }); }, [savedRules, agent.commissionTerms]);

  const universities = (agent.universities || []).filter((u) => u.status === 'active' && u.university).map((u) => u.university);
  const nameOf = (id) => universities.find((u) => u._id === id)?.institutionName || (agent.commissionRules.find((r) => universityId(r.university) === id)?.university?.institutionName) || 'University';
  const dirty = JSON.stringify(rules) !== JSON.stringify(savedRules)
    || terms.paymentTerms !== (agent.commissionTerms?.paymentTerms || '') || terms.currency !== (agent.commissionTerms?.currency || 'INR') || terms.notes !== (agent.commissionTerms?.notes || '');

  const apply = (rule) => {
    setRules((list) => (dialog.index === null ? [...list, rule] : list.map((r, i) => (i === dialog.index ? rule : r))));
    setDialog(null);
  };
  const save = async () => {
    setSaving(true);
    try { onSaved(await savePartnerAgentCommission(agent._id, { commissionTerms: terms, commissionRules: rules.map(toPayload) })); push('Commission arrangements saved', 'success'); }
    catch (err) { push(errorText(err, 'Could not save commission'), 'danger'); }
    finally { setSaving(false); }
  };
  const current = (agent.commissionRules || []);

  return (
    <Box>
      {universities.length === 0 && <Alert severity="info" sx={{ mb: 1.5 }}>No partner universities yet. An all-university rule can be added now; university-specific rules need the university to be associated first.</Alert>}
      <Alert severity="info" sx={{ mb: 1.5 }}>Reference information. These are the commission terms agreed with the agent, recorded for the team to look up. TASA does not calculate commission, create payable amounts or process payments from them.</Alert>
      <Section title="Payment terms (agreed)" hint="Applies to every rule unless a rule sets its own.">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 1.75, mb: 1.75 }}>
          <TextField size="small" fullWidth label="Payment terms" value={terms.paymentTerms} onChange={(e) => setTerms((t) => ({ ...t, paymentTerms: e.target.value }))} placeholder="e.g. Paid within 45 days of student enrolment" />
          <TextField size="small" fullWidth label="Currency" value={terms.currency} onChange={(e) => setTerms((t) => ({ ...t, currency: e.target.value.toUpperCase().slice(0, 3) }))} />
        </Box>
        <TextField size="small" fullWidth multiline minRows={2} label="Notes" value={terms.notes} onChange={(e) => setTerms((t) => ({ ...t, notes: e.target.value }))} />
      </Section>
      <Section title="Agreed commission terms" hint="Rates, slabs, conditions and effective dates, per university or for all. Reference only."
        actions={<SecondaryButton size="small" onClick={() => setDialog({ index: null, rule: blankRule() })}>Add rule</SecondaryButton>}>
        {rules.length === 0 ? <EmptyNote>No commission rules yet.</EmptyNote> : (
          <Box sx={{ display: 'grid', gap: 1 }}>
            {rules.map((rule, index) => {
              const saved = current.find((r) => r._id === rule._id);
              return (
                <Box key={rule._id || `new-${index}`} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1.2fr auto' }, gap: 1, alignItems: 'center', p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5, opacity: rule.isActive ? 1 : 0.6 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{rule.label || (rule.university ? nameOf(rule.university) : 'All partner universities')}</Typography>
                    <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{rule.university ? nameOf(rule.university) : 'Every partner university'} · {TYPE_LABEL[rule.type]}</Typography>
                  </Box>
                  <Box><Typography sx={{ fontSize: 14, fontWeight: 700 }}>{ruleValue(rule)}</Typography>{rule.paymentTerms && <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{rule.paymentTerms}</Typography>}</Box>
                  <Box sx={{ fontSize: 12, color: 'text.secondary' }}>
                    {fmtDate(rule.effectiveFrom)} – {rule.effectiveTo ? fmtDate(rule.effectiveTo) : 'open'}
                    {rule.conditions && <Box sx={{ mt: 0.25 }}>{rule.conditions}</Box>}
                  </Box>
                  <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', justifyContent: 'flex-end' }}>
                    {saved && <Chip size="small" color={saved.isCurrent ? 'success' : 'default'} label={!rule.isActive ? 'Inactive' : saved.isCurrent ? 'Current' : 'Not current'} />}
                    <Button size="small" onClick={() => setDialog({ index, rule })}>Edit</Button>
                    <Button size="small" color="error" onClick={() => setRules((list) => list.filter((_, i) => i !== index))}>Remove</Button>
                  </Box>
                </Box>
              );
            })}
          </Box>
        )}
      </Section>
      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
        <SecondaryButton size="small" disabled={!dirty || saving} onClick={() => { setRules(savedRules); setTerms({ paymentTerms: agent.commissionTerms?.paymentTerms || '', currency: agent.commissionTerms?.currency || 'INR', notes: agent.commissionTerms?.notes || '' }); }}>Discard changes</SecondaryButton>
        <PrimaryButton size="small" loading={saving} disabled={!dirty} onClick={save}>Save commission terms</PrimaryButton>
      </Box>
      {dialog && <RuleDialog initial={dialog.rule} universities={universities} onClose={() => setDialog(null)} onSave={apply} />}
    </Box>
  );
}
