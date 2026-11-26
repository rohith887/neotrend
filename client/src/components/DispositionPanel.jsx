import AppCard from '../ui/mui/AppCard.jsx';
import DispositionForm from './DispositionForm.jsx';
import RemarkHistory from './RemarkHistory.jsx';
import CounselorHandoffButton from './CounselorHandoffButton.jsx';
import useLeadNotes from '../hooks/useLeadNotes.js';

/* ==========================================================================
   DISPOSITION PANEL — LEFT 35% workspace.
   A Disposition & Notes workspace:
     DISPOSITION     → Disposition select + Priority (etc.) via DispositionForm
     REMARKS / CALL NOTES → notes text area (inside DispositionForm)
     REMARK HISTORY  → compact chronological list of past remarks
   Discard / Submit Disposition live at the bottom-right of the Student
   (right) panel, not here.
   Presentation only — all behaviour reuses the existing disposition form.
   ========================================================================== */

export default function DispositionPanel({
  profileForm,
  profileDirty,
  onSaveProfile,
  onDispositionChange,
  dispoFormRef,
  onDispoStateChange,
  interactions = [],
  leadId = null,
}) {
  // Supervisor comments / counselor notes are stored apart from call interactions; show them here too.
  const notes = useLeadNotes(leadId);
  return (
    <AppCard
      sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', border: 'none', boxShadow: 'none', borderRadius: 0, overflow: 'hidden' }}
      contentSx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', p: 0, overflow: 'hidden' }}
    >
      {/* "Call outcome" heads the picker; Hand off to counselor is a separate
          action below the outcome fields, not part of the outcome itself. */}
      <DispositionForm
        ref={dispoFormRef}
        profileForm={profileForm}
        profileDirty={profileDirty}
        onSaveProfile={onSaveProfile}
        onDispositionChange={onDispositionChange}
        onFormStateChange={onDispoStateChange}
        heading="Call outcome"
        quickRemarks
        rnrAttemptLabel
        afterFields={<CounselorHandoffButton />}
      >
        <RemarkHistory interactions={notes.length ? [...interactions, ...notes] : interactions} fill />
      </DispositionForm>
    </AppCard>
  );
}
