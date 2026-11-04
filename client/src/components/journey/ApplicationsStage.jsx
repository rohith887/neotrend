import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Typography } from '@mui/material';
import { useBlocker } from 'react-router-dom';
import { PrimaryButton, SecondaryButton } from '../../ui/mui/index.js';
import AppDialog from '../../ui/mui/AppDialog.jsx';
import { updateCounselorStatus } from '../../api/leads.js';
import { useStudyCycles } from '../../hooks/useStudyCycles.js';
import StudyCyclePanel from '../application/StudyCyclePanel.jsx';
import ApplicationsPanel from '../application/ApplicationsPanel.jsx';
import StageNotices, { isStageReadOnly } from './StageNotices.jsx';

/* Applications stage of the student journey: study cycles, the application
   list with batched status/next-action drafts, and the hand-off to Documents.
   The student, the shared `apps` hook and the shortlist guard are owned by the
   journey parent, so this keeps its context while the viewer moves between
   stages. */
export default function ApplicationsStage({ lead, apps, shortlistGuard, onLeadUpdated, onOpenStage, onContinue, readOnly: viewOnly = false }) {
  const leadId = lead._id ?? lead.id;
  const cycles = useStudyCycles(leadId, { enabled: true });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [drafts, setDrafts] = useState({});
  const [errors, setErrors] = useState({});
  const continuing = useRef(false);
  const leadRef = useRef(lead); leadRef.current = lead;
  const readOnly = viewOnly || isStageReadOnly(lead);
  const shortlistBusy = Boolean(shortlistGuard?.busy);
  const shortlistUnresolved = Boolean(shortlistGuard?.unresolved);
  const busy = saving || apps.mutationBusy || shortlistBusy;
  const unsafeToLeave = Object.keys(drafts).length > 0 || apps.unresolved || shortlistUnresolved || busy;
  const blocker = useBlocker(() => unsafeToLeave);
  useEffect(() => {
    if (!unsafeToLeave) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsafeToLeave]);

  const reloadStudent = () => onLeadUpdated?.();
  const mergeLead = fresh => onLeadUpdated?.({ ...leadRef.current, ...fresh, counselorQueue: fresh?.counselorQueue || leadRef.current?.counselorQueue });

  const editDraft = (application, patch) => {
    setDrafts(previous => {
      const next = { ...previous };
      const draft = { status: application.status, nextAction: application.nextAction || '', ...previous[application._id], ...patch };
      if (draft.status === application.status && draft.nextAction === (application.nextAction || '')) delete next[application._id];
      else next[application._id] = draft;
      return next;
    });
  };
  const saveDraft = async id => {
    const payload = drafts[id];
    if (!payload) return null;
    try {
      const result = await apps.update(id, { ...payload });
      if (result.lead) mergeLead(result.lead);
      setDrafts(previous => { const next = { ...previous }; delete next[id]; return next; });
      setErrors(previous => { const next = { ...previous }; delete next[id]; return next; });
      return result;
    } catch (error) {
      setErrors(previous => ({ ...previous, [id]: error.response?.data?.message || error.message || 'Save failed' }));
      if ([403, 409].includes(error.response?.status)) reloadStudent();
      throw error;
    }
  };
  const saveAll = async () => {
    if (shortlistBusy || shortlistUnresolved) throw new Error('Resolve the shortlist application action before continuing.');
    const recovered = await apps.retryPending();
    const recoveredIds = new Set();
    for (const { intent, result } of recovered) {
      const app = result.application;
      if (intent.startsWith('update:') && app && drafts[app._id]?.status === app.status && drafts[app._id]?.nextAction === app.nextAction) {
        recoveredIds.add(app._id);
        setDrafts(previous => { const next = { ...previous }; delete next[app._id]; return next; });
      }
    }
    for (const id of Object.keys(drafts)) if (!recoveredIds.has(id)) await saveDraft(id);
    // Check student-wide propagation, including applications hidden by filters.
    const latest = await apps.refetch();
    if (latest?.propagationPending) throw new Error('Applications saved; related updates are pending. Retry recovery before continuing.');
  };
  const saveAndContinue = async () => {
    if (!onContinue || continuing.current || busy || readOnly) return;
    continuing.current = true; setSaving(true); setSaveError('');
    let applicationsSaved = false;
    try {
      await saveAll(); applicationsSaved = true;
      const savedLead = await updateCounselorStatus(leadId, {
        documentStatus: 'gathering', expectedDocumentStatus: leadRef.current.documentStatus || null,
      });
      if (!savedLead) throw new Error('Document collection was not confirmed. Retry the handoff.');
      mergeLead(savedLead); apps.invalidateRelated();
      onContinue();
    } catch (error) {
      const uncertain = !error.response || error.response.status >= 500;
      setSaveError(`${applicationsSaved ? uncertain ? 'Applications saved; document collection could not be confirmed. Retry to check the handoff. ' : 'Applications saved; document collection not started. ' : ''}${error.response?.data?.message || error.message || 'Save failed'}`);
      if ([403, 409].includes(error.response?.status)) reloadStudent();
    } finally { continuing.current = false; setSaving(false); }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
      {saveError && <Alert severity="error">{saveError}</Alert>}
      <StageNotices lead={lead} stage="applications" />
      <StudyCyclePanel lead={lead} cycles={cycles} onLeadUpdated={mergeLead} readOnly={readOnly} />
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography sx={{ fontSize: 13, fontWeight: 700 }}>Application Workflow</Typography>
        {!viewOnly && <SecondaryButton size="small" onClick={() => onOpenStage?.('shortlist')}>Manage Shortlist</SecondaryButton>}
      </Box>
      <ApplicationsPanel lead={lead} apps={apps} cycles={cycles} onLeadUpdated={mergeLead} readOnly={viewOnly}
        editor={viewOnly ? undefined : { drafts, editDraft, saveDraft, errors, disabled: busy || readOnly }} />
      {!viewOnly && <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, borderTop: 1, borderColor: 'divider', pt: 1 }}>
        <Typography role="status" sx={{ fontSize: 12, color: 'text.secondary' }}>
          {Object.keys(drafts).length ? `${Object.keys(drafts).length} application(s) with unsaved changes` : apps.unresolved || apps.propagationPending || shortlistUnresolved ? 'Application saves need recovery' : 'No unsaved application changes'}
        </Typography>
        <PrimaryButton onClick={saveAndContinue} loading={saving} disabled={!onContinue || busy || readOnly || apps.loading || Boolean(apps.error)}>
          Save &amp; Continue to Documents
        </PrimaryButton>
      </Box>}
      {!viewOnly && <AppDialog open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} title="Unsaved application work">
        <Typography sx={{ mb: 2 }}>Save your application changes before leaving, or discard unsaved drafts. Committed saves are retained.</Typography>
        {saveError && <Alert severity="error">{saveError}</Alert>}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <SecondaryButton disabled={busy} onClick={() => blocker.reset?.()}>Stay</SecondaryButton>
          <SecondaryButton disabled={busy || apps.unresolved || shortlistUnresolved} onClick={() => { setDrafts({}); blocker.proceed?.(); }}>Discard drafts</SecondaryButton>
          <PrimaryButton disabled={busy || readOnly} onClick={async () => {
            setSaving(true); setSaveError('');
            try { await saveAll(); blocker.proceed?.(); }
            catch (error) { setSaveError(error.response?.data?.message || error.message); }
            finally { setSaving(false); }
          }}>Save and leave</PrimaryButton>
        </Box>
      </AppDialog>}
    </Box>
  );
}
