import { Alert } from '@mui/material';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';

// Shown inside a form when one of its drop-down lists (countries, universities, lead types) failed to load,
// so an empty list is never mistaken for "no options".
export default function LookupErrorNotice({ show, onRetry }) {
  if (!show) return null;
  return (
    <Alert
      severity="error"
      sx={{ mx: 1.5, my: 1, flexShrink: 0 }}
      action={<SecondaryButton size="small" onClick={onRetry}>Retry</SecondaryButton>}
    >
      Some drop-down lists could not be loaded. Retry before saving.
    </Alert>
  );
}
