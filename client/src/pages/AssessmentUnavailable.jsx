import { Alert, Box } from '@mui/material';
import '../features/assessment/assessment.css';

// Shown at /student/assessment while the assessment feature is switched off (see utils/featureFlags.js).
// Same look as the student page's own message; makes no API call.
export default function AssessmentUnavailable() {
  return (
    <Box className="student-assessment assessment-loading">
      <Alert severity="info">The student assessment is not available yet. Please check back later or contact your counselor.</Alert>
    </Box>
  );
}
