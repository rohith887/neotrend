import { Navigate, useLocation } from 'react-router-dom';

/* The standalone Counseling page was replaced by the shared student journey.
   Old links and bookmarks land on My Students; if they named a student
   (?student=ID, or router state from an old in-app link) that student's
   journey opens on its Counseling stage. */
export default function CounselingRedirect() {
  const location = useLocation();
  const student = new URLSearchParams(location.search).get('student') || location.state?._id || location.state?.id || null;
  return <Navigate to="/counselor/students" replace state={student ? { _id: student, tab: 'counseling' } : null} />;
}
