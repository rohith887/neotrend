import { Alert } from '@mui/material';

/* Read-only rule shared by every journey stage. `strict` stages (applications,
   documents, visa) are read-only unless the server says this counselor may act;
   registration and payments only lock when the server says they may not. */
export const isStageReadOnly = (lead, strict = true) => {
  const canAct = lead?.processingAccess?.canAct;
  return strict ? canAct !== true : canAct === false;
};

/* The notices every stage shows in the same place: not assigned to you, and the
   server's own reason when the stage is not yet eligible. */
export default function StageNotices({ lead, stage, strict = true, children }) {
  const gate = lead?.processingStages?.[stage];
  return (
    <>
      {isStageReadOnly(lead, strict) && <Alert severity="info" sx={{ py: 0 }}>This student is not assigned to you for processing.</Alert>}
      {gate && gate.eligible === false && gate.reason && <Alert severity="warning" sx={{ py: 0 }}>{gate.reason}</Alert>}
      {children}
    </>
  );
}
