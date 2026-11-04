import StudentDetailView from '../counselor/StudentDetailView.jsx';

/* What a cross-student queue shows once a student is chosen: that student's
   journey, opened on the queue's own stage. Back returns to the queue. */
export default function QueueStudentJourney({ leadId, stage, queueId, queueLabel, onNavigate }) {
  return (
    <StudentDetailView
      key={leadId}
      leadId={leadId}
      initialStage={stage}
      backLabel={`Back to ${queueLabel}`}
      onBack={() => onNavigate?.(queueId)}
      onNavigate={onNavigate}
    />
  );
}
