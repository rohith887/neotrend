import { Alert, Box, Button } from '@mui/material';

/* Frame for a journey stage that is shown view-only (Home, after Fetch Student).
   The stage itself is the same shared screen, rendered with its `readOnly`
   switch on so it has no save, add, edit or delete controls. This frame only
   explains that and offers the way to the screen where changes are made. */
export default function ReadOnlyStage({ stage, label, onOpenInMyStudents, children }) {
  return (
    <Box data-readonly-stage={stage} sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
      <Alert severity="info" sx={{ py: 0 }}
        action={onOpenInMyStudents && (
          <Button color="inherit" size="small" data-open-in-my-students onClick={() => onOpenInMyStudents(stage)}>Open in My Students</Button>
        )}>
        View only here. Make changes to {label} in My Students.
      </Alert>
      {children}
    </Box>
  );
}
