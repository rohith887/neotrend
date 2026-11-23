// Build-time feature switches (Vite inlines import.meta.env at build time).

// Student assessments: off unless the build sets VITE_ASSESSMENT_ENABLED=true. While off, every assessment
// entry point is hidden and /student/assessment shows a "not available yet" message without calling the API.
export const isAssessmentEnabled = () => import.meta.env.VITE_ASSESSMENT_ENABLED === 'true';
